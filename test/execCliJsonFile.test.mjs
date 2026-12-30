import fs from 'fs'
import assert from 'assert'
import { fileURLToPath } from 'url'
import { dirname, join, relative } from 'path'
import execCliJsonFile from '../src/execCliJsonFile.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'execCliJsonFile') //測試夾具(子行程腳本與結果檔), after刪除
let runner = join(__dirname, 'tools', 'execCliJsonFileRunner.mjs')
let node = process.execPath


//子行程腳本: 約定以[...args, outputPath]接收參數, 結果寫入outputPath
let scripts = {

    //回報收到之參數(不含outputPath)與工作目錄
    'echo.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
fs.writeFileSync(a[a.length - 1], JSON.stringify({ args: a.slice(0, -1), cwd: process.cwd(), last: a[a.length - 1] }))
`,

    //stdout與stderr各有進度行(含雜訊行、跨寫入之半行、無換行結尾之殘行); 半行以30ms間隔分兩次寫入,父行程是否收成兩個chunk取決於系統,斷言對兩種情形皆成立(不閃爍);確定性之跨chunk覆蓋見_makeLineEmitter.test.mjs
    'progress.mjs': `
import fs from 'fs'
let out = process.argv[process.argv.length - 1]
fs.writeSync(1, '[p] step1\\nnoise-out\\n[p] sp')
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30)
fs.writeSync(1, 'lit\\n\\n')
fs.writeSync(2, '[p] e1\\nnoise-err\\n[p] tail-no-newline')
fs.writeFileSync(out, JSON.stringify({ ok: 1 }))
`,

    //進度行帶前後空白與Windows式行尾\r\n, 另有空白行與純空白行(切行器逐行trim, 見_makeLineEmitter.test.mjs)
    'progressWs.mjs': `
import fs from 'fs'
let out = process.argv[process.argv.length - 1]
fs.writeSync(1, '  [p] indented \\r\\n   \\n\\t\\n[p] b\\r\\n\\u00a0\\n')
fs.writeSync(2, '  \\n [p] e \\n')
fs.writeSync(1, '   [p] tail  ')
fs.writeFileSync(out, JSON.stringify({ ok: 1 }))
`,

    //執行殼原測試 unit-runner.test.mjs:301-310 之腳本(逐字): 半行跨兩次寫入、雜訊行、stderr行、mode為fail時失敗
    'verbatim299.mjs': `
import fs from 'node:fs';
const out = process.argv[process.argv.length - 1];
const mode = process.argv[2];
process.stdout.write('[fetchWeb] try curl\\n[noise] ignore\\n[fetchWeb] ha');
process.stdout.write('lf-line\\n');
process.stderr.write('[fetchWeb] blocked\\n');
if (mode === 'fail') { console.error('ENOENT: script missing'); process.exit(1); }
fs.writeFileSync(out, JSON.stringify({ status: 'ok', mode, len: 3 }));
`,

    //失敗: stderr多行, 離開碼1
    'fail.mjs': `
console.error('boom\\nline2')
process.exit(1)
`,

    //第一次嘗試(無標記檔)輸出無換行之半行並失敗, 第二次嘗試成功
    'failOnce.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
let marker = a[0]
let out = a[a.length - 1]
if (!fs.existsSync(marker)) {
    fs.writeFileSync(marker, '1')
    fs.writeSync(1, '[p] first-half')
    process.exit(1)
}
fs.writeSync(1, '[p] second\\n')
fs.writeFileSync(out, JSON.stringify({ attempt: 2 }))
`,

    //永不結束(逾時用), 先把自己的pid寫入第1個參數所指之檔案
    'hang.mjs': `
import fs from 'fs'
fs.writeFileSync(process.argv[2], String(process.pid))
setInterval(() => {}, 1000)
`,

    'badjson.mjs': `
import fs from 'fs'
fs.writeFileSync(process.argv[process.argv.length - 1], 'not json{')
`,

    'empty.mjs': `
import fs from 'fs'
fs.writeFileSync(process.argv[process.argv.length - 1], '')
`,

    //結果檔含BOM(U+FEFF), 內容由第1個參數決定
    'bom.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
let b = String.fromCharCode(0xFEFF)
let vals = { one: b + '{"str":"測試中文","v":"' + b + '"}', two: b + b + '{"a":1}', space: ' ' + b + '{"a":1}', tail: '{"a":1}' + b, only: b }
fs.writeFileSync(a[a.length - 1], vals[a[0]], 'utf8')
`,

    //離開碼0但不寫結果檔
    'nowrite.mjs': `
console.log('nothing written')
`,

    //結果內容由第1個參數決定
    'types.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
let vals = { array: [1, 'a', null], null: null, num: 5, str: 's', obj: { status: 'error', message: 'from-script' } }
fs.writeFileSync(a[a.length - 1], JSON.stringify(vals[a[0]]))
`,

    //寫入標記檔(證明有被啟動), 再寫結果
    'marker.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
fs.writeFileSync(a[0], '1')
fs.writeFileSync(a[a.length - 1], JSON.stringify({ ok: 1 }))
`,

    //每次執行於計數檔加1, 結果寫入{ n }; 第1個參數為計數檔, 第2個為失敗之次數上限(前k次以離開碼1結束, 仍寫結果檔)
    'count.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
let fc = a[0]
let failFirst = Number(a[1])
let n = fs.existsSync(fc) ? Number(fs.readFileSync(fc, 'utf8')) + 1 : 1
fs.writeFileSync(fc, String(n))
fs.writeFileSync(a[a.length - 1], JSON.stringify({ n }))
if (n <= failFirst) { process.exit(1) }
`,

    //回報子進程收到之環境變數(未設定者為null)
    'env.mjs': `
import fs from 'fs'
let a = process.argv.slice(2)
let pick = (k) => (process.env[k] === undefined ? null : process.env[k])
fs.writeFileSync(a[a.length - 1], JSON.stringify({ A: pick('WSEMI_T_A'), B: pick('WSEMI_T_B'), E: pick('WSEMI_T_E') }))
`,

}


describe(`execCliJsonFile`, function() {

    this.timeout(120000)

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(join(fdFix, '空 格 dir'), { recursive: true })
        for (let [fn, c] of Object.entries(scripts)) {
            fs.writeFileSync(join(fdFix, fn), c, 'utf8')
        }
        fs.writeFileSync(join(fdFix, '空 格 dir', '中文 echo.mjs'), scripts['echo.mjs'], 'utf8')
    })

    after(function() {
        fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    let sc = (fn) => join(fdFix, fn)
    let outp = (name) => join(fdFix, name)

    it(`should be exported by index from its own module, while the line splitter stays internal (not exported)`, function() {
        //R-SCOPE-01: 公開面只收execCliJsonFile; makeLineEmitter為內部模組(底線檔不進index); index於Node內無法整份載入, 故檢查匯出行
        let c = fs.readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8')
        assert.strict.deepStrictEqual(c.includes(`export { default as execCliJsonFile } from './execCliJsonFile.mjs'`), true)
        assert.strict.deepStrictEqual(c.includes('makeLineEmitter'), false)
    })

    //第862項: opt.env原樣轉交execCli, 語意同execCli.env(併入process.env之後、僅作用於子進程; undefined值移除變數; 非物件視為未給; 讀取拋錯以結構化失敗回報)
    describe(`環境變數 env(第862項)`, function() {

        let run = async (name, extra) => {
            let out = outp(`env-${name}.json`)
            return execCliJsonFile({ script: sc('env.mjs'), outputPath: out, exe: node, timeoutMs: 20000, ...extra })
        }

        it(`env之變數只進子進程(併入process.env之後, 同名以env為準), 不改本進程process.env`, async function() {
            process.env.WSEMI_T_B = 'parent-b'
            try {
                let r = await run('merge', { env: { WSEMI_T_A: 'child-a', WSEMI_T_B: 'child-b' } })
                assert.deepStrictEqual(r, { A: 'child-a', B: 'child-b', E: null })
                assert.strictEqual(process.env.WSEMI_T_A, undefined)
                assert.strictEqual(process.env.WSEMI_T_B, 'parent-b')
            }
            finally {
                delete process.env.WSEMI_T_B
            }
        })

        it(`env值為undefined移除繼承之變數; 未給env與env為非物件時子進程照舊繼承本進程`, async function() {
            process.env.WSEMI_T_E = 'inherit'
            try {
                assert.deepStrictEqual(await run('undef', { env: { WSEMI_T_E: undefined } }), { A: null, B: null, E: null })
                assert.deepStrictEqual(await run('none', {}), { A: null, B: null, E: 'inherit' })
                for (let v of [null, 'x', 5, ['a'], true]) {
                    assert.deepStrictEqual(await run('bad', { env: v }), { A: null, B: null, E: 'inherit' }, `env=${JSON.stringify(v)}`)
                }
            }
            finally {
                delete process.env.WSEMI_T_E
            }
        })

        it(`env讀取拋錯(存取器)以結構化失敗物件回報且不啟動子進程之寫入`, async function() {
            let env = {}
            Object.defineProperty(env, 'WSEMI_T_A', {
                enumerable: true,
                get: () => {
                    throw new Error('secret-env-value')
                },
            })
            let r = await run('throw', { env })
            assert.strictEqual(r.status, 'error')
            assert.ok(r.message.startsWith('invalid opt.env: must be a readable object'), r.message)
            assert.ok(!r.message.includes('secret-env-value'), r.message)
            assert.strictEqual(fs.existsSync(outp('env-throw.json')), false)
        })

    })

    //第867項: validate、stopRetryIf、beforeRetry、debug、funLog原樣轉交execCli(語意同execCli); validate檢子進程stdout、每次嘗試時判定、先於結果檔讀取
    describe(`轉交execCli之選項(第867項)`, function() {

        let run = (name, failFirst, extra) => {
            let fc = outp(`opt-${name}.count`)
            fs.rmSync(fc, { force: true })
            fs.rmSync(outp(`opt-${name}.json`), { force: true })
            return execCliJsonFile({ script: sc('count.mjs'), args: [fc, String(failFirst)], outputPath: outp(`opt-${name}.json`), exe: node, timeoutMs: 20000, retryDelayMs: 1, ...extra })
        }
        let count = (name) => Number(fs.readFileSync(outp(`opt-${name}.count`), 'utf8'))

        it(`validate字串規則作用於stdout: 不通過回OUTPUT_VALIDATION_FAILED而不讀結果檔, 依maxRetries重試`, async function() {
            let r = await run('vstr', 0, { validate: 'nonempty', maxRetries: 1 })
            assert.strictEqual(r.status, 'error')
            assert.ok(r.message.startsWith('OUTPUT_VALIDATION_FAILED'), r.message)
            assert.strictEqual(count('vstr'), 2)
        })

        it(`validate函數收到stdout, 可讀outputPath依結果內容重試; 通過後回該次之結果`, async function() {
            let seen = []
            let r = await run('vfun', 0, {
                maxRetries: 3,
                validate: (stdout) => {
                    seen.push(stdout)
                    return JSON.parse(fs.readFileSync(outp('opt-vfun.json'), 'utf8')).n >= 2
                },
            })
            assert.deepStrictEqual(r, { n: 2 })
            assert.deepStrictEqual(seen, ['', ''])
        })

        it(`stopRetryIf回true即中止重試, 結果之嘗試次數為1`, async function() {
            let infos = []
            let r = await run('stop', 9, {
                maxRetries: 3,
                stopRetryIf: (res, info) => {
                    infos.push([res.code, info.n, info.maxRetries])
                    return true
                },
            })
            assert.strictEqual(r.status, 'error')
            assert.strictEqual(count('stop'), 1)
            assert.deepStrictEqual(infos, [[1, 1, 3]])
        })

        it(`beforeRetry於每次重試前呼叫(可清除殘留之結果檔), 回{ stop: true }即不再啟動`, async function() {
            let ns = []
            let r = await run('before', 1, {
                maxRetries: 3,
                beforeRetry: (info) => {
                    ns.push(info.n)
                    fs.rmSync(outp('opt-before.json'), { force: true })
                },
            })
            assert.deepStrictEqual(r, { n: 2 })
            assert.deepStrictEqual(ns, [2])
            let s = await run('before2', 9, { maxRetries: 3, beforeRetry: () => ({ stop: true }) })
            assert.strictEqual(s.status, 'error')
            assert.strictEqual(count('before2'), 1)
        })

        it(`debug與funLog: 非預期之數值選項經funLog警告(不含值), 未給debug時不警告`, async function() {
            let msgs = []
            let funLog = (m) => msgs.push(m)
            let r = await run('dbg', 0, { maxRetries: 'abc-x', debug: true, funLog })
            assert.deepStrictEqual(r, { n: 1 })
            assert.ok(msgs.some((m) => m.includes('opt.maxRetries')), msgs.join('|'))
            assert.ok(!msgs.some((m) => m.includes('abc-x')))
            msgs = []
            await run('dbg2', 0, { retryDelayMs: 'abc-y', funLog })
            assert.deepStrictEqual(msgs, [])
        })

        it(`選項讀取拋錯(validate之存取器)回固定之不可讀訊息, 不啟動子進程`, async function() {
            let opt = { script: sc('count.mjs'), args: [outp('opt-throw.count'), '0'], outputPath: outp('opt-throw.json'), exe: node }
            Object.defineProperty(opt, 'validate', {
                enumerable: true,
                get: () => {
                    throw new Error('secret-validate')
                },
            })
            let r = await execCliJsonFile(opt)
            assert.deepStrictEqual(r, { status: 'error', message: 'invalid opt: must be a readable object', failReason: 'params' })
            assert.strictEqual(fs.existsSync(outp('opt-throw.count')), false)
        })

        it(`input與maxBuffer不收(守門): 子進程stdin無內容`, async function() {
            let fp = outp('opt-in.mjs')
            fs.writeFileSync(fp, `
import fs from 'fs'
let s = ''
process.stdin.on('data', (c) => { s += c })
process.stdin.on('end', () => fs.writeFileSync(process.argv[process.argv.length - 1], JSON.stringify({ s })))
`)
            let r = await execCliJsonFile({ script: fp, outputPath: outp('opt-in.json'), exe: node, timeoutMs: 20000, input: 'hello' })
            assert.deepStrictEqual(r, { s: '' })
        })

        it(`maxBuffer、onStdout、onStderr不收(守門): validate收到之stdout不依所給之maxBuffer截止, 回調不被呼叫`, async function() {
            let fp = outp('opt-out.mjs')
            //stdout分兩段寫入: execCli之maxBuffer以收到之片段為單位截止, 第二段方受影響
            fs.writeFileSync(fp, `
import fs from 'fs'
fs.writeSync(1, 'x'.repeat(2000))
fs.writeSync(2, 'y'.repeat(2000))
setTimeout(() => {
    fs.writeSync(1, 'z'.repeat(2000))
    fs.writeFileSync(process.argv[process.argv.length - 1], JSON.stringify({ ok: 1 }))
}, 300)
`)
            let calls = 0
            let f = () => {
                calls++
            }
            let len = 0
            let validate = (stdout) => {
                len = stdout.length
                return true
            }
            let r = await execCliJsonFile({ script: fp, outputPath: outp('opt-out.json'), exe: node, timeoutMs: 20000, validate, maxBuffer: 10, onStdout: f, onStderr: f })
            assert.deepStrictEqual(r, { ok: 1 })
            assert.strictEqual(len, 4000)
            assert.strictEqual(calls, 0)
        })

        it(`beforeRetry回{ timeoutMs }時該次重試改用其逾時`, async function() {
            this.timeout(120000)
            let fp = outp('opt-slow.mjs')
            let fc = outp('opt-slow.count')
            fs.rmSync(fc, { force: true })
            //第1次不結束(逾時), 第2次於逾原逾時之後才寫結果
            fs.writeFileSync(fp, `
import fs from 'fs'
let fc = process.argv[2]
let n = fs.existsSync(fc) ? Number(fs.readFileSync(fc, 'utf8')) + 1 : 1
fs.writeFileSync(fc, String(n))
if (n === 1) { setInterval(() => {}, 1000) }
else { setTimeout(() => fs.writeFileSync(process.argv[process.argv.length - 1], JSON.stringify({ n })), 4000) }
`)
            let r = await execCliJsonFile({ script: fp, args: [fc], outputPath: outp('opt-slow.json'), exe: node, timeoutMs: 3000, maxRetries: 1, retryDelayMs: 1, beforeRetry: () => ({ timeoutMs: 60000 }) })
            assert.deepStrictEqual(r, { n: 2 })
        })

        it(`相對路徑之讀取基準於啟動前定案(opt.cwd為相對路徑與未給皆然): 回調改變本進程工作目錄不影響`, async function() {
            let cwd0 = process.cwd()
            let fdWork = join(fdFix, 'base-work')
            let fdOther = join(fdFix, 'base-other')
            let fp = outp('opt-base.mjs')
            fs.mkdirSync(fdWork, { recursive: true })
            //子進程先印一行進度再寫結果
            fs.writeFileSync(fp, `
import fs from 'fs'
console.log('go')
setTimeout(() => fs.writeFileSync(process.argv[process.argv.length - 1], JSON.stringify({ from: 'child' })), 200)
`)
            let relCwd = relative(cwd0, fdWork)
            let relOut = relative(cwd0, join(fdWork, 'nocwd.json'))
            let cases = [
                ['相對cwd', { cwd: relCwd, outputPath: 'out.json' }, join(fdOther, relCwd, 'out.json')],
                ['未給cwd', { outputPath: relOut }, join(fdOther, relOut)],
            ]
            for (let [name, extra, fpDecoy] of cases) {
                fs.mkdirSync(dirname(fpDecoy), { recursive: true })
                fs.writeFileSync(fpDecoy, JSON.stringify({ from: 'other' }))
                let r = null
                try {
                    r = await execCliJsonFile({
                        script: fp,
                        exe: node,
                        timeoutMs: 20000,
                        onProgress: () => {
                            process.chdir(fdOther)
                        },
                        ...extra,
                    })
                }
                finally {
                    process.chdir(cwd0)
                }
                assert.deepStrictEqual(r, { from: 'child' }, name)
            }
        })

    })

    //規格(建議檔§2): 參數排列固定為[script, ...args, outputPath]; 成功回JSON.parse之結果
    describe(`成功`, function() {

        it(`should run the script with [script, ...args, outputPath] and return the parsed JSON of the output file`, async function() {
            let o = outp('o-echo.json')
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: o, exe: node, args: ['a', '中文', 'c d'] })
            assert.strict.deepStrictEqual({ args: r.args, last: r.last }, { args: ['a', '中文', 'c d'], last: o })
        })

        it(`should pass only outputPath when args is not given`, async function() {
            let o = outp('o-echo0.json')
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: o, exe: node })
            assert.strict.deepStrictEqual({ args: r.args, last: r.last }, { args: [], last: o })
        })

        it(`should work with a script path and output path containing spaces and Chinese characters`, async function() {
            let o = join(fdFix, '空 格 dir', '結果 輸出.json')
            let r = await execCliJsonFile({ script: join(fdFix, '空 格 dir', '中文 echo.mjs'), outputPath: o, exe: node, args: ['參 數'] })
            assert.strict.deepStrictEqual({ args: r.args, last: r.last }, { args: ['參 數'], last: o })
        })

        it(`should run in opt.cwd`, async function() {
            let dir = join(fdFix, '空 格 dir')
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-cwd.json'), exe: node, cwd: dir })
            assert.strict.deepStrictEqual(fs.realpathSync(r.cwd), fs.realpathSync(dir))
        })

        it(`should use 'node' as exe when exe is not given`, async function() {
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-exe.json'), args: ['x'] })
            assert.strict.deepStrictEqual(r.args, ['x'])
        })

        it(`should return the JSON value as is, whatever its type (array, null, number, string); a status key written by the script is returned untouched`, async function() {
            let rs = {}
            for (let k of ['array', 'null', 'num', 'str', 'obj']) {
                rs[k] = await execCliJsonFile({ script: sc('types.mjs'), outputPath: outp(`o-${k}.json`), exe: node, args: [k] })
            }
            assert.strict.deepStrictEqual(rs, { array: [1, 'a', null], null: null, num: 5, str: 's', obj: { status: 'error', message: 'from-script' } })
        })

    })

    //規格(建議檔§2): 失敗也回結構化物件而非拋錯; message=error字串+共試次數+stderr前段(壓單行)
    describe(`失敗以結構化物件回報(不reject)`, function() {

        it(`should return { status: 'error', message, failReason } with attempts and the one-line stderr when the script exits non-zero`, async function() {
            let r = await execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-fail.json'), exe: node })
            assert.strict.deepStrictEqual(r, { status: 'error', message: 'Exit code 1，共試 1 次 → boom line2', failReason: 'exit' })
        })

        it(`should count the attempts when maxRetries is given`, async function() {
            let r = await execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-fail2.json'), exe: node, maxRetries: 2, retryDelayMs: 1 })
            assert.strict.deepStrictEqual(r, { status: 'error', message: 'Exit code 1，共試 3 次 → boom line2', failReason: 'exit' })
        })

        it(`should return a structured error when the script does not exist (node cannot find the module)`, async function() {
            let r = await execCliJsonFile({ script: outp('no-such-script.mjs'), outputPath: outp('o-nos.json'), exe: node })
            assert.strict.deepStrictEqual(Object.keys(r), ['status', 'message', 'failReason'])
            assert.strict.deepStrictEqual([r.status, r.failReason], ['error', 'exit'])
            assert.ok(r.message.startsWith('Exit code 1，共試 1 次 → '), r.message)
            assert.ok(r.message.includes('Cannot find module'), r.message)
        })

        it(`should return a structured error when the executable does not exist`, async function() {
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-noexe.json'), exe: 'no-such-exe-wsemi41' })
            assert.strict.deepStrictEqual([r.status, r.failReason, r.errorCode], ['error', 'error', 'ENOENT']) //未能啟動: 另帶錯誤碼(同execCli)
            assert.ok(r.message.includes('ENOENT'), r.message)
        })

        it(`should return a structured error with TIMEOUT when the script runs longer than timeoutMs, and not leave the process behind`, async function() {
            let pidFile = outp('hang.pid')
            fs.rmSync(pidFile, { force: true })
            let r = await execCliJsonFile({ script: sc('hang.mjs'), outputPath: outp('o-hang.json'), exe: node, args: [pidFile], timeoutMs: 1000 })
            assert.strict.deepStrictEqual([r.status, r.failReason, Object.keys(r)], ['error', 'timeout', ['status', 'message', 'failReason']])
            assert.ok(r.message.startsWith('TIMEOUT after '), r.message)
            let pid = Number(fs.readFileSync(pidFile, 'utf8'))
            assert.ok(pid > 0, 'the script must have started')
            let code = ''
            try {
                process.kill(pid, 0)
            }
            catch (err) {
                code = err.code
            }
            assert.strict.deepStrictEqual(code, 'ESRCH') //逾時後子進程已被終止(不殘留)
        })

        it(`should return 'JSON parse failed: ...' when the output file is not valid JSON`, async function() {
            let r = await execCliJsonFile({ script: sc('badjson.mjs'), outputPath: outp('o-bad.json'), exe: node })
            assert.strict.deepStrictEqual(r.status, 'error')
            assert.ok(r.message.startsWith('JSON parse failed: '), r.message)
            assert.ok(r.message.length > 'JSON parse failed: '.length)
            //第559項④(V20): 冒號後為固定詞彙, 不含檔案內容片段('not json{')與路徑(原為JSON.parse之SyntaxError原文, 帶內容片段)
            assert.strict.deepStrictEqual(r.message, 'JSON parse failed: invalid output file: must be a valid JSON text')
        })

        it(`should not put the output path or the file content into the 'JSON parse failed' message (read failure and parse failure)`, async function() {
            let o = outp('o-nowrite-559.json')
            fs.rmSync(o, { force: true })
            let r = await execCliJsonFile({ script: sc('nowrite.mjs'), outputPath: o, exe: node })
            assert.strict.deepStrictEqual(r, { status: 'error', message: 'JSON parse failed: operation failed (code ENOENT)', failReason: 'validate' })
            assert.strict.deepStrictEqual(r.message.includes('o-nowrite-559'), false)
            let r2 = await execCliJsonFile({ script: sc('badjson.mjs'), outputPath: outp('o-bad-559.json'), exe: node })
            assert.strict.deepStrictEqual([r2.message.includes('not json'), r2.message.includes('o-bad-559')], [false, false])
        })

        it(`should return 'JSON parse failed: ...' when the output file is empty`, async function() {
            let r = await execCliJsonFile({ script: sc('empty.mjs'), outputPath: outp('o-empty.json'), exe: node })
            assert.strict.deepStrictEqual(r.status, 'error')
            assert.ok(r.message.startsWith('JSON parse failed: '), r.message)
        })

        //第1030項續(2026-12-09 ft1209c): 結果檔檔首之BOM(U+FEFF)於解析前移除恰一個(同fsReadJson); 其他位置之U+FEFF不處理
        it(`should read a result file that starts with a BOM, removing exactly one leading U+FEFF (ft1209c)`, async function() {
            let bom = String.fromCharCode(0xFEFF)
            let r = await execCliJsonFile({ script: sc('bom.mjs'), outputPath: outp('o-bom-one.json'), args: ['one'], exe: node })
            assert.strict.deepStrictEqual(r, { str: '測試中文', v: bom }) //字串值內之U+FEFF保留
        })

        it(`should still fail on a U+FEFF that is not the single leading one (two BOMs, after a space, trailing, BOM only) (ft1209c)`, async function() {
            for (let k of ['two', 'space', 'tail', 'only']) {
                let r = await execCliJsonFile({ script: sc('bom.mjs'), outputPath: outp(`o-bom-${k}.json`), args: [k], exe: node })
                assert.strict.deepStrictEqual(r, { status: 'error', message: 'JSON parse failed: invalid output file: must be a valid JSON text', failReason: 'validate' }, k)
            }
        })

        it(`should return 'JSON parse failed: ...' when the script exits 0 without writing the output file`, async function() {
            let o = outp('o-nowrite.json')
            fs.rmSync(o, { force: true })
            let r = await execCliJsonFile({ script: sc('nowrite.mjs'), outputPath: o, exe: node })
            assert.strict.deepStrictEqual(r.status, 'error')
            assert.ok(r.message.startsWith('JSON parse failed: '), r.message)
            assert.ok(r.message.includes('ENOENT'), r.message)
        })

        it(`should carry the failReason of execCli as it is: validate (opt.validate fails) and params (args with NUL, nothing started) (R-EXEC-REASON-01)`, async function() {
            //JSDoc @returns: failReason詞彙同execCli; opt.validate判定失敗者與結果檔無效者同為'validate', 以message區分
            let o = outp('o-reason.json')
            fs.rmSync(o, { force: true })
            let r1 = await execCliJsonFile({ script: sc('nowrite.mjs'), outputPath: o, exe: node, validate: () => false })
            assert.strict.deepStrictEqual([r1.status, r1.failReason, r1.message.startsWith('JSON parse failed: ')], ['error', 'validate', false])
            let r2 = await execCliJsonFile({ script: sc('nowrite.mjs'), outputPath: o, exe: node, args: ['a\0b'] })
            assert.strict.deepStrictEqual([r2.status, r2.failReason, 'errorCode' in r2], ['error', 'params', false])
        })

        it(`should never reject for any of the failures above (the promise resolves)`, async function() {
            let ps = [
                execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-n1.json'), exe: node }),
                execCliJsonFile({ script: sc('badjson.mjs'), outputPath: outp('o-n2.json'), exe: node }),
                execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-n3.json'), exe: 'no-such-exe-wsemi41' }),
            ]
            let rs = await Promise.allSettled(ps)
            assert.strict.deepStrictEqual(rs.map((v) => v.status), ['fulfilled', 'fulfilled', 'fulfilled'])
        })

    })

    //規格(建議檔§2): onProgress(line,isErr)經兩個行切分器分流; progressPrefix只回以其開頭之行; 半行跨chunk仍拼成整行
    describe(`進度回調 onProgress`, function() {

        let run = async (opt) => {
            let lines = []
            let r = await execCliJsonFile({
                script: sc('progress.mjs'),
                outputPath: outp('o-progress.json'),
                exe: node,
                onProgress: (line, isErr) => {
                    lines.push([line, isErr])
                },
                ...opt,
            })
            return { r, out: lines.filter((v) => v[1] === false).map((v) => v[0]), err: lines.filter((v) => v[1] === true).map((v) => v[0]) }
        }

        it(`should call onProgress(line, isErr) per complete line, separating stdout (false) and stderr (true), and a line split across writes stays one line`, async function() {
            let { r, out, err } = await run({})
            assert.strict.deepStrictEqual(r, { ok: 1 })
            assert.strict.deepStrictEqual(out, ['[p] step1', 'noise-out', '[p] split']) //空行不回報
            assert.strict.deepStrictEqual(err, ['[p] e1', 'noise-err', '[p] tail-no-newline']) //無換行之殘行於結束後補回報
        })

        it(`should pass only the lines starting with progressPrefix (both streams)`, async function() {
            let { out, err } = await run({ progressPrefix: '[p]' })
            assert.strict.deepStrictEqual(out, ['[p] step1', '[p] split'])
            assert.strict.deepStrictEqual(err, ['[p] e1', '[p] tail-no-newline'])
        })

        it(`should treat a non-string progressPrefix as '' (every line)`, async function() {
            for (let p of [5, null, {}, [], true]) {
                let { out } = await run({ progressPrefix: p })
                assert.strict.deepStrictEqual(out, ['[p] step1', 'noise-out', '[p] split'], String(typeof p))
            }
        })

        //規格(執行殼原契約, 逐行trim): onProgress收到之行已去前後空白(含\r), 純空白行不回報, 前綴比對用trim後之字串, 殘行亦同
        it(`should call onProgress with trimmed lines (leading and trailing whitespace including \\r removed), skip whitespace-only lines, and trim the left-over half line too`, async function() {
            let { r, out, err } = await run({ script: sc('progressWs.mjs') })
            assert.strict.deepStrictEqual(r, { ok: 1 })
            assert.strict.deepStrictEqual(out, ['[p] indented', '[p] b', '[p] tail'])
            assert.strict.deepStrictEqual(err, ['[p] e'])
        })

        it(`should match progressPrefix against the trimmed line (an indented prefixed line is passed, without its indent)`, async function() {
            let { out, err } = await run({ script: sc('progressWs.mjs'), progressPrefix: '[p]' })
            assert.strict.deepStrictEqual(out, ['[p] indented', '[p] b', '[p] tail'])
            assert.strict.deepStrictEqual(err, ['[p] e'])
        })

        it(`should ignore a non-function onProgress (no progress, result still returned)`, async function() {
            for (let f of ['x', 5, {}, [], true, null]) {
                let r = await execCliJsonFile({ script: sc('progress.mjs'), outputPath: outp('o-progress2.json'), exe: node, onProgress: f })
                assert.strict.deepStrictEqual(r, { ok: 1 }, String(typeof f))
            }
        })

        it(`should report progress lines of a failed run too (stderr before the failure)`, async function() {
            let lines = []
            let r = await execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-failp.json'), exe: node, onProgress: (l, e) => lines.push([l, e]) })
            assert.strict.deepStrictEqual(r.status, 'error')
            assert.strict.deepStrictEqual(lines, [['boom', true], ['line2', true]])
        })

        it(`should flush the half line left by a failed attempt before the next attempt starts (not glued to the next attempt's first output)`, async function() {
            let marker = outp('marker-failonce')
            fs.rmSync(marker, { force: true })
            let lines = []
            let r = await execCliJsonFile({
                script: sc('failOnce.mjs'),
                outputPath: outp('o-failonce.json'),
                exe: node,
                args: [marker],
                maxRetries: 1,
                retryDelayMs: 1,
                progressPrefix: '[p]',
                onProgress: (l, e) => lines.push([l, e]),
            })
            assert.strict.deepStrictEqual(r, { attempt: 2 })
            assert.strict.deepStrictEqual(lines.filter((v) => v[1] === false).map((v) => v[0]), ['[p] first-half', '[p] second'])
        })

        it(`should report the half line of an attempt when that attempt settles (before the retry wait), not only when the next attempt starts`, async function() {
            let marker = outp('marker-failonce2')
            fs.rmSync(marker, { force: true })
            let timeline = []
            let r = await execCliJsonFile({
                script: sc('failOnce.mjs'),
                outputPath: outp('o-failonce2.json'),
                exe: node,
                args: [marker],
                maxRetries: 1,
                retryDelayMs: 1,
                progressPrefix: '[p]',
                onProgress: (l) => timeline.push(`line:${l}`),
                onTrace: (e) => timeline.push(`trace:${e.type}`),
            })
            assert.strict.deepStrictEqual(r, { attempt: 2 })
            //事件順序(不依時間): 第1次嘗試之殘行須在其settle之後、第2次嘗試之retry事件之前即回報
            let iFirst = timeline.indexOf('line:[p] first-half')
            let iSettle = timeline.indexOf('trace:settle')
            let iRetry = timeline.indexOf('trace:retry')
            assert.ok(iFirst >= 0 && iSettle >= 0 && iRetry >= 0, JSON.stringify(timeline))
            assert.ok(iFirst < iRetry, JSON.stringify(timeline))
            assert.ok(iFirst < iSettle, JSON.stringify(timeline)) //補回報先於使用者看到settle事件
        })

    })

    //原測試移植: 執行殼之 runJsonCli 原測試(unit-runner.test.mjs:299-323)的斷言逐字相同(onProgress行集、失敗訊息、缺漏拋錯); 僅函數名runJsonCli→execCliJsonFile, 路徑改本測試夾具, 加exe: node(process.execPath)
    describe(`原契約逐字(執行殼 unit-runner.test.mjs:299-323)`, function() {

        it(`runJsonCli：子進程寫 JSON 檔讀回；進度行依前綴過濾、stdout/stderr 分流、半行緩衝；失敗回 {status:error} 含共試次數與 stderr 前段 (unit-runner.test.mjs:299-319)`, async function() {
            const script = sc('verbatim299.mjs')
            const lines = []
            const r = await execCliJsonFile({ script, args: ['okmode'], outputPath: outp('out1.json'), exe: node, timeoutMs: 30000, progressPrefix: '[fetchWeb]', onProgress: (l, isErr) => lines.push(`${isErr ? 'E' : 'O'}:${l}`) })
            assert.strict.deepEqual(r, { status: 'ok', mode: 'okmode', len: 3 })
            assert.strict.deepEqual(lines.sort(), ['E:[fetchWeb] blocked', 'O:[fetchWeb] half-line', 'O:[fetchWeb] try curl'])
            const bad = await execCliJsonFile({ script, args: ['fail'], outputPath: outp('out2.json'), exe: node, timeoutMs: 30000, maxRetries: 1 })
            assert.strict.equal(bad.status, 'error')
            assert.match(bad.message, /共試 \d+ 次 → .*ENOENT: script missing/)
            await assert.rejects(() => execCliJsonFile({ outputPath: 'x' }), { name: 'Error', message: 'invalid opt.script: must be a non-empty string' })
            await assert.rejects(() => execCliJsonFile({ script }), { name: 'Error', message: 'invalid opt.outputPath: must be a non-empty string' })
        })

    })

    //規格(建議檔§2/§0 順手補): retryDelayMs透傳(execCli本就支援); 觀察回調onTrace轉交execCli(R-TRACE-01: 以事件同步, 不以延時)
    describe(`重試與觀察回調 onTrace`, function() {

        it(`should pass retryDelayMs to execCli (retry intervals are retryDelayMs * n)`, async function() {
            let evs = []
            let r = await execCliJsonFile({
                script: sc('fail.mjs'),
                outputPath: outp('o-retry.json'),
                exe: node,
                maxRetries: 2,
                retryDelayMs: 3,
                onTrace: (e) => evs.push(e),
            })
            assert.strict.deepStrictEqual(r.status, 'error')
            let retries = evs.filter((e) => e.type === 'retry').map((e) => ({ n: e.n, ms: e.ms }))
            assert.strict.deepStrictEqual(retries, [{ n: 2, ms: 3 }, { n: 3, ms: 6 }])
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'attempt').map((e) => e.n), [1, 2, 3])
            let done = evs.filter((e) => e.type === 'done')
            assert.strict.deepStrictEqual(done.map((e) => ({ n: e.n, ok: e.ok, reason: e.reason })), [{ n: 3, ok: false, reason: 'exhausted' }])
        })

        it(`should pass maxRetries to execCli (default 0: a single attempt, no retry event)`, async function() {
            let evs = []
            await execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-retry0.json'), exe: node, onTrace: (e) => evs.push(e) })
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'attempt').map((e) => e.n), [1])
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'retry').length, 0)
        })

        it(`should ignore an unexpected maxRetries/retryDelayMs/timeoutMs (use defaults, no crash)`, async function() {
            for (let v of [-1, 1.5, 'x', null, NaN, {}]) {
                let r = await execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-bad-opt.json'), exe: node, maxRetries: v, retryDelayMs: v, timeoutMs: v })
                assert.strict.deepStrictEqual(r, { status: 'error', message: 'Exit code 1，共試 1 次 → boom line2', failReason: 'exit' }, String(v))
            }
        })

        it(`should keep working when the onTrace callback throws or returns a rejected promise`, async function() {
            let r1 = await execCliJsonFile({
                script: sc('echo.mjs'),
                outputPath: outp('o-tr1.json'),
                exe: node,
                onTrace: () => {
                    throw new Error('trace-boom')
                }
            })
            let r2 = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-tr2.json'), exe: node, onTrace: () => Promise.reject(new Error('trace-rej')) })
            assert.strict.deepStrictEqual([r1.last, r2.last], [outp('o-tr1.json'), outp('o-tr2.json')])
        })

        it(`should behave the same with a non-function onTrace (5 kinds: undefined, null, number, string, object)`, async function() {
            for (let t of [undefined, null, 5, 'x', {}]) {
                let r = await execCliJsonFile({ script: sc('fail.mjs'), outputPath: outp('o-tr-nf.json'), exe: node, onTrace: t })
                assert.strict.deepStrictEqual(r, { status: 'error', message: 'Exit code 1，共試 1 次 → boom line2', failReason: 'exit' }, String(typeof t))
            }
        })

    })

    //規格: 輸入參數之檢測機制 K2(必須參數不合即拋: 此為回傳Promise者, 故reject, 不同步throw) / K3(opt非預期輸入改用預設)
    describe(`輸入檢測(K2/K3)`, function() {

        it(`should reject with 'invalid opt.script: must be a non-empty string' when opt is not an object or script is missing or not a non-empty string`, async function() {
            let marker = outp('marker-nospawn')
            fs.rmSync(marker, { force: true })
            let opts = [undefined, null, 'x', 5, true, [], () => 1, {}, { outputPath: 'o.json' }]
            for (let s of [undefined, null, '', 5, true, {}, [], ['a.mjs'], Object(sc('marker.mjs'))]) {
                //String包裝物件亦拒收(傳給spawn者只收原始字串)
                opts.push({ script: s, outputPath: outp('o-k2.json'), exe: node, args: [marker] })
            }
            for (let o of opts) {
                await assert.rejects(execCliJsonFile(o), { name: 'Error', message: 'invalid opt.script: must be a non-empty string' }, JSON.stringify(o))
            }
            assert.strict.deepStrictEqual(fs.existsSync(marker), false)
        })

        it(`should reject with 'invalid opt.outputPath: must be a non-empty string' when outputPath is missing or not a non-empty string, without starting the process`, async function() {
            let marker = outp('marker-nospawn2')
            fs.rmSync(marker, { force: true })
            for (let p of [undefined, null, '', 5, true, {}, [], ['o.json'], Object(outp('o.json'))]) {
                await assert.rejects(execCliJsonFile({ script: sc('marker.mjs'), outputPath: p, exe: node, args: [marker] }), { name: 'Error', message: 'invalid opt.outputPath: must be a non-empty string' })
            }
            assert.strict.deepStrictEqual(fs.existsSync(marker), false)
        })

        it(`should not throw synchronously (an async function: invalid input becomes a rejection)`, function() {
            let p
            assert.doesNotThrow(() => {
                p = execCliJsonFile()
            })
            assert.ok(p instanceof Promise)
            return assert.rejects(p, { name: 'Error', message: 'invalid opt.script: must be a non-empty string' })
        })

        it(`should treat a non-array args as not given (no crash, only outputPath is passed)`, async function() {
            for (let a of [null, 'abc', {}, 5, true, { length: 1, 0: 'x' }]) {
                let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-args.json'), exe: node, args: a })
                assert.strict.deepStrictEqual(r.args, [], String(typeof a))
            }
        })

        it(`should use 'node' when exe is not a non-empty string`, async function() {
            for (let e of ['', 5, null, true, {}, [], Object(node)]) {
                let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-exe2.json'), exe: e, args: ['x'] })
                assert.strict.deepStrictEqual(r.args, ['x'], String(typeof e))
            }
        })

        //審查發現: 相對outputPath搭配opt.cwd時, 子進程寫入cwd下, 本函數須讀同一位置(原讀本進程工作目錄)
        it(`should read a relative outputPath relative to opt.cwd (the folder the script writes it in), and relative to the current folder when cwd is not given`, async function() {
            let dir = join(fdFix, '空 格 dir')
            let rel = 'rel-out.json'
            fs.rmSync(join(dir, rel), { force: true })
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: rel, exe: node, cwd: dir, args: ['a'] })
            assert.strict.deepStrictEqual({ args: r.args, last: r.last }, { args: ['a'], last: rel }) //腳本收到之outputPath原樣
            assert.strict.deepStrictEqual(fs.existsSync(join(dir, rel)), true)
            assert.strict.deepStrictEqual(fs.existsSync(join(process.cwd(), rel)), false) //沒有寫到本進程工作目錄
            //未給cwd: 相對於本進程工作目錄(以相對於repo根之路徑)
            let rel2 = join('test', '_tmp', 'execCliJsonFile', 'rel-out2.json')
            let r2 = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: rel2, exe: node })
            assert.strict.deepStrictEqual(r2.last, rel2)
        })

        //審查發現: 輸入不可讀時原為reject(與execCli之入口不可讀以結果物件回報不一致)
        it(`should return a structured error (not reject) when opt or an option value is unreadable (revoked Proxy, throwing getter)`, async function() {
            let p = Proxy.revocable({}, {})
            p.revoke()
            let g = (k) => {
                let o = { script: sc('echo.mjs'), outputPath: outp('o-unread.json'), exe: node }
                Object.defineProperty(o, k, {
                    get() {
                        throw new Error(`getter-${k}`)
                    },
                    enumerable: true
                })
                return o
            }
            let revArgs = Proxy.revocable([], {})
            revArgs.revoke()
            let cases = [p.proxy, g('script'), g('outputPath'), g('timeoutMs'), g('cwd'), g('onProgress'), g('onTrace'), g('args'), g('exe')]
            for (let o of cases) {
                let r = await execCliJsonFile(o)
                assert.strict.deepStrictEqual(Object.keys(r), ['status', 'message', 'failReason'])
                assert.strict.deepStrictEqual(r.status, 'error')
                assert.strict.deepStrictEqual(r.failReason, 'params')
                assert.strict.deepStrictEqual(r.message, 'invalid opt: must be a readable object') //第559項①: V19固定訊息, 不含getter所拋之文字(如'getter-script')與錯誤碼
            }

            //args為已撤銷之Proxy(批6裁定③: isarr對其回false而不拋錯): 非陣列, 依K3視為未給(不帶引數), 腳本照常執行並回傳其輸出(修前isarr拋TypeError而以結構化錯誤回報)
            let r2 = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-unread2.json'), exe: node, args: revArgs.proxy })
            assert.strict.deepStrictEqual(r2.status, undefined)
            assert.strict.deepStrictEqual(r2.args, [])
        })

        it(`should use opt.cwd only when it is an existing folder (the execCli rule), else report a structured error`, async function() {
            let r = await execCliJsonFile({ script: sc('echo.mjs'), outputPath: outp('o-cwd2.json'), exe: node, cwd: outp('no-such-folder') })
            assert.strict.deepStrictEqual(r.status, 'error')
            assert.ok(r.message.startsWith('ENOENT: invalid cwd: must be an existing folder'), r.message)
            assert.ok(r.message.includes('no-such-folder') === false, r.message) //V20: 訊息不含cwd之值
        })

    })

    //onProgress拋錯: 同execCli之onStdout(不影響輸出累積與結果, 錯誤原樣重拋為未捕捉例外); 於子行程執行以免污染mocha
    describe(`onProgress拋錯(子行程)`, function() {

        //stdout側與stderr側各自驗(只在一側拋錯), 以免一側被吞而另一側仍拋致整體斷言通過
        for (let which of ['progressThrowsOut', 'progressThrowsErr']) {
            it(`should keep the result and the other progress lines, and rethrow the callback error as an uncaught exception (same as execCli onStdout), case ${which}`, function() {
                let { r } = runChildCase(runner, which, { env: { ...process.env, WSEMI41_FIXTURE_DIR: fdFix } })
                assert.strict.deepStrictEqual(r.result, { ok: 1 })
                assert.strict.deepStrictEqual(r.out, ['[p] step1', 'noise-out', '[p] split'])
                assert.strict.deepStrictEqual(r.err, ['[p] e1', 'noise-err', '[p] tail-no-newline'])
                assert.ok(r.uncaught.length >= 1, 'the callback error must surface as an uncaught exception')
                assert.strict.deepStrictEqual([...new Set(r.uncaught)], ['cb-boom'])
            })
        }

    })

})
