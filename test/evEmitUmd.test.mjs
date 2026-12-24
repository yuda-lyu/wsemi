import assert from 'assert'
import fs from 'fs'
import path from 'path'
import vm from 'vm'
import { createRequire } from 'module'
import evEmit from '../src/evEmit.mjs'
import cint from '../src/cint.mjs'
import importClosure, { sourcesOf } from './tools/importClosure.mjs'


//limit0、prep0, 載入本檔當下之Error.stackTraceLimit與Error.prepareStackTrace: w-package-tools之rollupFile打包時會改動且不還原(同getUserAgentUmd.test.mjs)
let limit0 = Error.stackTraceLimit
let prep0 = Error.prepareStackTrace


//R-BUNDLE-LOWER-01: toolparfor/dist之wpf_evEmit.umd.js、wpf.umd.js供低於wsemi層級之套件使用, 全文內嵌於其worker產物, 故只帶必要模組
//  wpf_evEmit以toolparfor/src/evEmitBrief.mjs為進入點: 與src/evEmit.mjs共用派發與診斷發送之程式, 只差不附細節之遮罩(logDetail無作用, funLog只得(label, safe)); wpf以toolparfor/src/index.mjs為進入點
//  進入點只能有預設匯出(rollupFile之建置檢查), 不得帶入fs、path、child_process等Node內建, 於無Node內建之環境可用
//  以toolparfor/gDistRollup.mjs之同一進入點與external設定(回傳程式碼模式)打包後於vm之新環境執行, 另載入入版控之產物
describe(`evEmit in UMD build for packages below wsemi`, function() {

    let umd = '' //wpf_evEmit(同發布之產物: 壓縮)
    let wpf = '' //wpf(同上)
    let eeCode = ''

    before(async function() {
        this.timeout(360000) //打包兩份, 每份180秒
        try {
            let { default: rollupFile } = await import('w-package-tools/src/rollupFile.mjs')
            let build = (fn, name) => rollupFile({
                fn,
                fdSrc: path.resolve('./toolparfor/src'),
                hookNameDist: () => name,
                bBanner: false,
                bLog: false,
                bMinify: true,
                bSourcemap: false,
                globals: { 'path': 'path', 'fs': 'fs', 'child_process': 'child_process' },
                external: ['path', 'fs', 'child_process'],
            })
            umd = await build('evEmitBrief.mjs', 'wpf_evEmit')
            wpf = await build('index.mjs', 'wpf')
        }
        finally {
            Error.stackTraceLimit = limit0
            Error.prepareStackTrace = prep0
        }
        //自模組解析取eventemitter3之位置(其exports未開放dist, 以package.json定位), 不依賴工作目錄下恰有node_modules
        let fdEe = path.dirname(createRequire(import.meta.url).resolve('eventemitter3/package.json'))
        eeCode = fs.readFileSync(path.join(fdEe, 'dist/eventemitter3.umd.js'), 'utf8')
    })

    //mkEnv, 無Node內建之vm新環境, 載入eventemitter3與指定之產物; logs收console.error之引數
    let mkEnv = (code) => {
        let logs = []
        let env = vm.createContext({ setTimeout, console: { error: (...a) => logs.push(a) } })
        vm.runInContext('var self = globalThis; var window = globalThis', env)
        vm.runInContext(eeCode, env)
        vm.runInContext(code, env)
        return { env, logs }
    }

    //toPlain, 他realm之值轉為本realm之純資料
    let toPlain = (v) => JSON.parse(JSON.stringify(v))

    it(`should keep the entries of the builds in toolparfor/gDistRollup.mjs`, function() {
        let c = fs.readFileSync(path.resolve('./toolparfor/gDistRollup.mjs'), 'utf8')
        let rs = [...c.matchAll(/fn: '([^']+)',\s+fdSrc,\s+fdTar,\s+hookNameDist: \(\) => '([^']+)'/g)].map((m) => [m[1], m[2]])
        assert.strict.deepStrictEqual(rs, [['index.mjs', 'wpf'], ['../../src/pmSeries.mjs', 'wpf_pmSeries'], ['evEmitBrief.mjs', 'wpf_evEmit']])
        assert.strict.deepStrictEqual(c.includes(`let fdSrc = './toolparfor/src'`), true)
    })

    it(`should have a committed dist file that loads and dispatches listener by listener`, function() {
        //入版控之產物即使用端複製引用之檔: 缺檔或不可載入須能發現(不比對位元組, 版號與重建由發布流程處理)
        let code = fs.readFileSync(path.resolve('./toolparfor/dist/wpf_evEmit.umd.js'), 'utf8')
        assert.strict.deepStrictEqual(/require\(['"](node:)?(fs|path|child_process)['"]\)/.test(code), false)
        let { env } = mkEnv(code)
        let r = vm.runInContext(`(function() {
            let ev = new EventEmitter3()
            let got = []
            ev.on('x', () => {
                throw new Error('x')
            })
            ev.on('x', (v) => got.push(v))
            return JSON.stringify([wpf_evEmit(ev, 'x', [1], {}), got])
        })()`, env, { timeout: 20000 })
        assert.strict.deepStrictEqual(JSON.parse(r), [false, [1]])
    })

    it(`should be built without any external dependency`, function() {
        //UMD之factory無相依引數即無external相依(預設匯出者為factory(), 具名匯出者為factory(exports)); 有Node內建者會成為factory(require('fs'), ...)
        for (let code of [umd, wpf]) {
            assert.strict.deepStrictEqual(/"undefined"!=typeof module\?(?:module\.exports=\w+\(\)|\w+\(exports\)):/.test(code), true, code.slice(0, 300))
            assert.strict.deepStrictEqual(/require\(['"](node:)?(fs|path|child_process)['"]\)/.test(code), false)
        }
    })

    //規則5: 供內嵌之產物有大小上限(bytes, 壓縮後; 2026-12-24實測wpf_evEmit 22,960、wpf 21,259, 帶入細節拷貝或診斷出口者為4.5萬以上)
    it(`should keep each embedded build not larger than 26000 bytes`, function() {
        let ns = [Buffer.byteLength(umd, 'utf8'), Buffer.byteLength(wpf, 'utf8')]
        assert.ok(ns.every((n) => n > 5000 && n <= 26000), JSON.stringify(ns))
    })

    //規則5: 進入點之相依不含診斷細節用之模組; 先斷言確有走訪到已知模組, 避免空走訪恆綠
    it(`should not reach the modules for diagnostic details from the entries`, function() {
        let heavy = ['getDiag.mjs', '_getDiagEmit.mjs', 'maskDiagCopy.mjs', 'maskDiagErr.mjs', 'maskDiagText.mjs', 'getDiagSecrets.mjs', 'getDiagShape.mjs']
        let a = importClosure(['./toolparfor/src/evEmitBrief.mjs'])
        assert.strict.deepStrictEqual(['_evEmitCore.mjs', '_diagEmitCore.mjs', 'getDiagBriefErr.mjs', '_diagKit.mjs', '_evDispatch.mjs'].filter((n) => !a.has(n)), [])
        assert.strict.deepStrictEqual(heavy.filter((n) => a.has(n)), [])
        let b = importClosure(['./toolparfor/src/index.mjs'])
        assert.strict.deepStrictEqual(['_cintBase.mjs', 'pmMap.mjs', 'isnum.mjs', 'cdbl.mjs'].filter((n) => !b.has(n)), [])
        assert.strict.deepStrictEqual([...heavy, '_diagIfAsked.mjs', '_diagEmitCore.mjs', '_diagKit.mjs'].filter((n) => b.has(n)), [])
        //對照: 同一走訪自src/evEmit.mjs、src/cint.mjs走得到細節之遮罩
        assert.strict.deepStrictEqual(['./src/evEmit.mjs', './src/cint.mjs'].map((fp) => importClosure([fp]).has('maskDiagCopy.mjs')), [true, true])
    })

    it(`should collect every form of static dependency in importClosure`, function() {
        //走訪工具本身之正例(含CRLF、跨列、只有副作用者); 註解與字串內之字樣不算
        let code = [
            `import a from './a.mjs'`,
            `import {`,
            `    b,`,
            `} from '../b.mjs'`,
            `import './c.mjs'`,
            `export { default as d } from '../../src/d.mjs'`,
            `export * from './e.mjs'`,
            `let f = () => import('./f.mjs')`,
            `//import g from './g.mjs'`,
            `let h = "import h from './h.mjs'"`,
            `export default [a, b, f, h]`,
        ].join('\r\n')
        assert.strict.deepStrictEqual(sourcesOf(code), ['./a.mjs', '../b.mjs', './c.mjs', '../../src/d.mjs', './e.mjs', './f.mjs'])
    })

    it(`should dispatch listener by listener and catch throws and rejections in an environment without Node built-ins`, async function() {
        let { env, logs } = mkEnv(umd)
        assert.strict.deepStrictEqual(vm.runInContext('[typeof require, typeof process, typeof module, typeof wpf_evEmit].join()', env), 'undefined,undefined,undefined,function')
        let r = await vm.runInContext(`(async function() {
            let ev = new EventEmitter3()
            let got = []
            let errs = []
            ev.on('x', (v) => got.push('a' + v))
            ev.on('x', () => {
                throw new Error('token=abc123')
            })
            ev.on('x', (v) => got.push('c' + v))
            ev.on('x', async () => {
                throw new Error('later')
            })
            let r1 = wpf_evEmit(ev, 'x', [1], { funError: (e) => errs.push(e.message) })
            let r2 = wpf_evEmit(ev, 'x', [2], { tag: 'demo' })
            await new Promise((resolve) => setTimeout(resolve, 0))
            return JSON.stringify([r1, r2, got, errs])
        })()`, env, { timeout: 20000 })
        assert.strict.deepStrictEqual(JSON.parse(r), [false, false, ['a1', 'c1', 'a2', 'c2'], ['token=abc123', 'later']])
        //預設通報只出安全摘要(不含拋出值), 同步拋錯與拒絕各一次
        assert.strict.deepStrictEqual(JSON.parse(JSON.stringify(logs)), [['[wsemi demo] listener threw', { errType: 'Error' }], ['[wsemi demo] listener threw', { errType: 'Error' }]])
    })

    //以下為wpf_evEmit之行為表(規則5): 監聽器拋出帶代碼與憑證字樣之錯誤, 給不同之opt
    //diagCase, 於vm環境執行一次派發, 回傳{ logs: console.error之引數, r: optCode內所收集之out }
    let diagCase = async (optCode) => {
        let { env, logs } = mkEnv(umd)
        let r = await vm.runInContext(`(async function() {
            let out = []
            let ev = new EventEmitter3()
            ev.on('x', () => {
                let e = new TypeError('token=abc123')
                e.code = 'ENOENT'
                throw e
            })
            wpf_evEmit(ev, 'x', [1], ${optCode})
            await new Promise((resolve) => setTimeout(resolve, 0))
            return JSON.stringify(out)
        })()`, env, { timeout: 20000 })
        return { logs: toPlain(logs), out: JSON.parse(r) }
    }
    let LB = '[wsemi demo] listener threw'
    let SAFE = { errType: 'TypeError', errCode: 'ENOENT' }

    it(`should still print only the safe summary when opt.logDetail is true`, async function() {
        let a = await diagCase(`{ tag: 'demo' }`)
        let b = await diagCase(`{ tag: 'demo', logDetail: true }`)
        assert.strict.deepStrictEqual([a.logs, b.logs], [[[LB, SAFE]], [[LB, SAFE]]])
    })

    it(`should call opt.funLog with label and safe only, and print nothing`, async function() {
        let r = await diagCase(`{ tag: 'demo', logDetail: true, funLog: (...a) => out.push(a) }`)
        assert.strict.deepStrictEqual([r.logs, r.out], [[], [[LB, SAFE]]])
    })

    it(`should treat a non-function opt.funLog as not given`, async function() {
        let r = await diagCase(`{ tag: 'demo', funLog: 'x' }`)
        assert.strict.deepStrictEqual(r.logs, [[LB, SAFE]])
    })

    it(`should ignore a throw and a rejection of opt.funLog`, async function() {
        let seen = []
        let onRej = (e) => {
            seen.push(e && e.message)
        }
        process.on('unhandledRejection', onRej)
        try {
            let a = await diagCase(`{ tag: 'demo', funLog: (...a) => { out.push(a.length); throw new Error('sink down') } }`)
            let b = await diagCase(`{ tag: 'demo', funLog: (...a) => { out.push(a.length); return Promise.reject(new Error('sink down later')) } }`)
            vm.runInContext(`Promise.reject(new Error('control'))`, mkEnv('').env) //對照: vm環境內未處理之拒絕確會被收到
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual([a, b], [{ logs: [], out: [2] }, { logs: [], out: [2] }])
        }
        finally {
            process.removeListener('unhandledRejection', onRej)
        }
        assert.strict.deepStrictEqual([...new Set(seen)], ['control'])
    })

    //scene, 同一批監聽器情境(只給tag或通報類回調, 不給logDetail、funLog), 回傳回傳值、監聽器所收與console.error之輸出
    let scene = `(async function(EE, emit, con) {
        let out = []
        let raw = con.error
        con.error = (...a) => out.push(['console', ...a])
        try {
            let bad = (T, msg, code) => () => {
                let e = new T(msg)
                if (code) {
                    e.code = code
                }
                throw e
            }
            let mk = (o) => {
                let ev = new EE()
                Object.keys(o).forEach((k) => o[k].forEach((f) => ev.on(k, f)))
                return ev
            }
            let push = (nm) => (...a) => {
                out.push([nm, ...a.map((x) => (x instanceof Error ? x.message : (x && x.msg instanceof Error ? [x.fun, x.name, x.msg.message, x.args] : x)))])
            }
            let ro = (r) => out.push(['r', r])
            //監聽器拋錯、拒絕, 無error監聽者
            ro(emit(mk({ x: [push('a'), bad(Error, 'token=abc123', 'ENOENT'), push('c'), async () => bad(RangeError, 'later')()] }), 'x', [1], { tag: 'demo' }))
            //未給opt、tag為空
            ro(emit(mk({ x: [bad(TypeError, 'm')] }), 'x'))
            ro(emit(mk({ x: [bad(TypeError, 'm')] }), 'x', [], { tag: '' }))
            //有error監聽者
            ro(emit(mk({ x: [bad(Error, 'e1')], error: [push('error')] }), 'x', [1, 2], { tag: 'demo' }))
            //error監聽者自身拋錯: label加註, 摘要含原錯誤之類型與代碼
            ro(emit(mk({ x: [bad(TypeError, 'e1', 'EACCES')], error: [bad(RangeError, 'e2', 'ENOENT')] }), 'x', [1], { tag: 'demo' }))
            //派發error事件而其監聽者拋錯
            ro(emit(mk({ error: [bad(Error, 'e3')] }), 'error', [1], { tag: 'demo' }))
            //funSettle(回覆型)、funError、funEmit
            ro(emit(mk({ x: [bad(Error, 'e4'), push('not called')] }), 'x', [1], { tag: 'demo', funSettle: push('settle') }))
            ro(emit(mk({ x: [bad(Error, 'e5'), push('called')] }), 'x', [1], { tag: 'demo', funError: push('funError') }))
            ro(emit(mk({}), 'x', [1], { tag: 'demo', funEmit: push('funEmit') }))
            ro(emit(mk({}), 'x', [1], { tag: 'demo', funEmit: bad(SyntaxError, 'e6') }))
            //非物件之拋出值
            ro(emit(mk({ x: [() => {
                throw null // eslint-disable-line no-throw-literal
            }] }), 'x', [1], { tag: 'demo' }))
            await new Promise((resolve) => setTimeout(resolve, 0))
        }
        finally {
            con.error = raw
        }
        return JSON.stringify(out)
    })`

    it(`should report exactly as src/evEmit.mjs does when neither logDetail nor funLog is given`, async function() {
        let { env } = mkEnv(umd)
        let a = JSON.parse(await vm.runInContext(`${scene}(EventEmitter3, wpf_evEmit, console)`, env, { timeout: 20000 }))
        let { default: EE } = await import('eventemitter3')
        let b = JSON.parse(await vm.runInThisContext(scene)(EE, evEmit, console))
        assert.strict.deepStrictEqual(a, b)
        //對照: 各情境確有輸出(兩版皆空亦會相同)
        let cs = a.filter((v) => v[0] === 'console').map((v) => [v[1], v[2]])
        assert.strict.deepStrictEqual(cs, [
            ['[wsemi demo] listener threw', { errType: 'Error', errCode: 'ENOENT' }],
            ['[wsemi evem] listener threw', { errType: 'TypeError' }],
            ['[wsemi evem] listener threw', { errType: 'TypeError' }],
            ['[wsemi demo] listener threw, and reporting it also threw', { errType: 'RangeError', errCode: 'ENOENT', origErrType: 'TypeError', origErrCode: 'EACCES' }],
            ['[wsemi demo] listener threw', { errType: 'Error' }],
            ['[wsemi demo] listener threw', { errType: 'Error' }],
            ['[wsemi demo] listener threw', { errType: 'SyntaxError' }],
            ['[wsemi demo] listener threw', { errType: 'null' }],
            ['[wsemi demo] listener threw', { errType: 'RangeError' }],
        ])
    })

    it(`should export the same names in wpf and give the same integers as src/cint.mjs`, function() {
        //wpf之cint取自_cintBase(不含診斷出口), 樣板只以單一引數呼叫
        let { env, logs } = mkEnv(wpf)
        assert.strict.deepStrictEqual(vm.runInContext('Object.keys(wpf).sort().join()', env), 'cint,isbol,isearr,iseobj,isfun,ispint,pmMap')
        let src = `(cint) => {
            let vs = [0, -0, 1, 1.4, 1.5, -1.5, -0.4, 2147483648, 9007199254740993, 1e300, NaN, Infinity, -Infinity, '3', ' 4.6 ', '-7.5', '0x10', 'abc', '', null, undefined, true, {}, [], [5], () => 1, new Number(3.5), new String('8.6'), Symbol('s')]
            return vs.map((v) => {
                let r = cint(v)
                return Object.is(r, -0) ? '-0' : typeof r + ':' + String(r)
            })
        }`
        let a = toPlain(vm.runInContext(`(${src})(wpf.cint)`, env))
        let b = vm.runInThisContext(`(${src})`)(cint)
        assert.strict.deepStrictEqual(a, b)
        assert.strict.deepStrictEqual([a.length, a[3], a[4], a[14], logs], [29, 'number:1', 'number:2', 'number:5', []])
    })

})
