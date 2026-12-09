import assert from 'assert'
import fs from 'fs'
import path from 'path'
import vm from 'vm'


//limit0、prep0, 載入本檔當下之Error.stackTraceLimit與Error.prepareStackTrace: w-package-tools之rollupFile打包時會改動且不還原(同getUserAgentUmd.test.mjs)
let limit0 = Error.stackTraceLimit
let prep0 = Error.prepareStackTrace


//R-BUNDLE-LOWER-01: toolparfor/dist/wpf_evEmit.umd.js供低於wsemi層級之套件使用, 以evEmit.mjs直接為進入點
//  進入點只能有預設匯出(rollupFile之建置檢查), 不得帶入fs、path、child_process等Node內建, 於無Node內建之環境可用
//  以toolparfor/gDistRollup.mjs之同一進入點與external設定(回傳程式碼模式)打包後於vm之新環境執行, 另載入入版控之產物
describe(`evEmit in UMD build for packages below wsemi`, function() {

    let umd = ''
    let eeCode = ''

    before(async function() {
        this.timeout(180000)
        try {
            let { default: rollupFile } = await import('w-package-tools/src/rollupFile.mjs')
            umd = await rollupFile({
                fn: 'evEmit.mjs',
                fdSrc: path.resolve('./src'),
                hookNameDist: () => 'wpf_evEmit',
                bBanner: false,
                bLog: false,
                bMinify: false,
                globals: { 'path': 'path', 'fs': 'fs', 'child_process': 'child_process' },
                external: ['path', 'fs', 'child_process'],
            })
        }
        finally {
            Error.stackTraceLimit = limit0
            Error.prepareStackTrace = prep0
        }
        eeCode = fs.readFileSync(path.resolve('./node_modules/eventemitter3/dist/eventemitter3.umd.js'), 'utf8')
    })

    it(`should keep the entry of the third build in toolparfor/gDistRollup.mjs`, function() {
        let c = fs.readFileSync(path.resolve('./toolparfor/gDistRollup.mjs'), 'utf8')
        assert.strict.deepStrictEqual([c.includes(`fn: '../../src/evEmit.mjs'`), c.includes(`hookNameDist: () => 'wpf_evEmit'`)], [true, true])
    })

    it(`should have a committed dist file that loads and dispatches listener by listener`, function() {
        //入版控之產物即使用端複製引用之檔: 缺檔或不可載入須能發現(不比對位元組, 版號與重建由發布流程處理)
        let code = fs.readFileSync(path.resolve('./toolparfor/dist/wpf_evEmit.umd.js'), 'utf8')
        assert.strict.deepStrictEqual(/require\(['"](node:)?(fs|path|child_process)['"]\)/.test(code), false)
        let env = vm.createContext({ setTimeout, console: { error: () => {} } })
        vm.runInContext('var self = globalThis; var window = globalThis', env)
        vm.runInContext(eeCode, env)
        vm.runInContext(code, env)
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
        //UMD之factory無引數即無external相依; 有Node內建者會成為factory(require('fs'), ...)
        assert.strict.deepStrictEqual(/module\.exports = factory\(\)/.test(umd), true)
        assert.strict.deepStrictEqual(/require\(['"](node:)?(fs|path|child_process)['"]\)/.test(umd), false)
    })

    it(`should dispatch listener by listener and catch throws and rejections in an environment without Node built-ins`, async function() {
        let logs = []
        let env = vm.createContext({ setTimeout, console: { error: (...a) => logs.push(a) } })
        vm.runInContext('var self = globalThis; var window = globalThis', env)
        vm.runInContext(eeCode, env)
        vm.runInContext(umd, env)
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

})
