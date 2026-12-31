import assert from 'assert'
import fs from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import execCli from '../src/execCli.mjs'
import execCliJsonFile from '../src/execCliJsonFile.mjs'
import { traceRec, useFakeClock } from './tools/timeKit.mjs'
import { scHolder, gpidOf, waitGone, killPid, badProp } from './tools/execCliTraceKit.mjs'
import { resetWarned, capture } from './tools/numOptKit.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


//execCliFailReason.test.mjs: 第1186項②③(R-EXEC-REASON-01)
//  ②opt.failOnTruncated: 離開碼0而輸出被maxBuffer丟棄時是否視為失敗(預設false維持現狀)
//  ③ok為false之結果之機器可判讀欄位failReason(固定詞彙)與errorCode(作業系統之錯誤碼), 詞彙與settle事件之reason共用單一出處
//  被訊號終止(failReason為'signal')於Windows之真實子行程產生不了(close之signal恆為null), 經子行程執行器execSignalRunner以假行程驗證


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'execCliFailReason') //測試夾具(子行程腳本與結果檔), after刪除
let signalRunner = join(__dirname, 'tools', 'execSignalRunner.mjs')
let nodeBin = process.execPath
let run = (code, opt) => execCli(nodeBin, ['-e', code], opt)

//兩個10字元之片段(間隔300ms), maxBuffer為10時第二片段被丟棄(以片段為單位截止, 同execCli.test.mjs之作法)
let two = 'process.stdout.write("a".repeat(10));setTimeout(()=>process.stdout.write("b".repeat(10)),300)'
let twoErr = 'process.stderr.write("a".repeat(10));setTimeout(()=>process.stderr.write("b".repeat(10)),300)'

//規格之固定詞彙(與src/_execFailReason.mjs之匯出於「單一出處」案逐項核對; 以案內動態匯入取得該內部模組, 修前版無此模組時只使該案載入失敗)
let VOCAB_FAIL = ['error', 'params', 'timeout', 'stuck', 'exit', 'signal', 'validate', 'truncated'] //failReason之全部取值
let VOCAB_SETTLE = ['ok', 'exit', 'timeout', 'validate', 'error', 'stuck', 'truncated', 'abort'] //settle事件reason之全部取值(signal不是settle之reason, params無事件; abort以reject回報而非failReason)

//stripVar, 去掉每次不同之欄位(耗時、pid)後之鍵值, 供整體比對
let stripVar = (r) => {
    let o = { ...r }
    delete o.durationMs
    delete o.pid
    return o
}


describe(`execCli opt.failOnTruncated (第1186項②, R-EXEC-REASON-01)`, function() {

    this.timeout(120000)

    it(`should keep ok true and truncated true by default and for every value other than the boolean true (JSDoc: 須恰為true才生效)`, async function() {
        //spec: failOnTruncated預設false, false時維持現狀(ok為true且結果帶truncated為true); 非布林視為false
        let base = await run(two, { maxBuffer: 10 })
        assert.strict.deepStrictEqual(stripVar(base), { ok: true, stdout: 'a'.repeat(10), stderr: '', code: 0, error: '', truncated: true, attempts: 1 })
        for (let v of [false, 'true', 1, 0, {}, [], null, NaN, 'yes', () => true]) {
            let r = await run(two, { maxBuffer: 10, failOnTruncated: v })
            assert.strict.deepStrictEqual(stripVar(r), stripVar(base), String(typeof v))
        }
    })

    it(`should fail with OUTPUT_TRUNCATED, code 0, failReason truncated and truncated true when exit code 0 and stdout was dropped (true)`, async function() {
        //spec: true時離開碼0且任一串流被丟棄 => ok:false, code:0, error:'OUTPUT_TRUNCATED', truncated:true
        let r = await run(two, { maxBuffer: 10, failOnTruncated: true })
        assert.strict.deepStrictEqual(stripVar(r), { ok: false, stdout: 'a'.repeat(10), stderr: '', code: 0, error: 'OUTPUT_TRUNCATED', failReason: 'truncated', truncated: true, attempts: 1 })
        assert.strict.deepStrictEqual(typeof r.pid, 'number')
    })

    it(`should fail the same way when only stderr was dropped, and when both were`, async function() {
        let r = await run(twoErr, { maxBuffer: 10, failOnTruncated: true })
        assert.strict.deepStrictEqual(stripVar(r), { ok: false, stdout: '', stderr: 'a'.repeat(10), code: 0, error: 'OUTPUT_TRUNCATED', failReason: 'truncated', truncated: true, attempts: 1 })
        let both = 'process.stdout.write("o".repeat(10));process.stderr.write("e".repeat(10));setTimeout(()=>{process.stdout.write("x");process.stderr.write("y")},300)'
        let r2 = await run(both, { maxBuffer: 10, failOnTruncated: true })
        assert.strict.deepStrictEqual(stripVar(r2), { ok: false, stdout: 'o'.repeat(10), stderr: 'e'.repeat(10), code: 0, error: 'OUTPUT_TRUNCATED', failReason: 'truncated', truncated: true, attempts: 1 })
    })

    it(`should stay ok when nothing was dropped (true): output within maxBuffer, or one single chunk larger than maxBuffer (kept whole, nothing dropped)`, async function() {
        //spec: 只有「被丟棄」才算截斷; 單一片段超過上限仍整段累積而無丟棄(同truncated鍵之規格)
        let r = await run(two, { maxBuffer: 100, failOnTruncated: true })
        assert.strict.deepStrictEqual(stripVar(r), { ok: true, stdout: 'a'.repeat(10) + 'b'.repeat(10), stderr: '', code: 0, error: '', attempts: 1 })
        assert.strict.deepStrictEqual('truncated' in r, false)
        let r2 = await run('process.stdout.write("a".repeat(10))', { maxBuffer: 5, failOnTruncated: true })
        assert.strict.deepStrictEqual([r2.ok, r2.stdout.length, 'truncated' in r2, 'failReason' in r2], [true, 10, false, false])
    })

    it(`should clip stdout and stderr like the other failures (500 chars), and keep them whole when keepFailOutput is true`, async function() {
        //spec: stdout、stderr之截取同其他失敗結果(隨keepFailOutput); 第一片段整段累積(單片段超過上限整段留下), 第二片段被丟棄
        let big = 'process.stdout.write("o".repeat(2000));process.stderr.write("e".repeat(2000));setTimeout(()=>{process.stdout.write("x");process.stderr.write("y")},300)'
        let r = await run(big, { maxBuffer: 1000, failOnTruncated: true })
        assert.strict.deepStrictEqual([r.ok, r.error, r.truncated], [false, 'OUTPUT_TRUNCATED', true])
        assert.strict.deepStrictEqual([r.stdout.startsWith('o'.repeat(500) + '...'), r.stderr.startsWith('e'.repeat(500) + '...'), r.stdout.length < 600, r.stderr.length < 600], [true, true, true, true]) //截取為前500字元加'...'(同execCli.test.mjs之失敗輸出案)
        let r2 = await run(big, { maxBuffer: 1000, failOnTruncated: true, keepFailOutput: true })
        assert.strict.deepStrictEqual([r2.stdout, r2.stderr], ['o'.repeat(2000), 'e'.repeat(2000)])
        //未丟棄之成功結果不受clip影響(成功不截取)
        let r3 = await run('process.stdout.write("o".repeat(2000))', { maxBuffer: 5000, failOnTruncated: true })
        assert.strict.deepStrictEqual([r3.ok, r3.stdout.length], [true, 2000])
    })

    it(`should not retry (deterministic failure) and notify settle reason truncated and done reason truncated; without the option the settle reason stays ok`, async function() {
        //spec: 確定性失敗不重試; 觀察回調settle之reason為'truncated', done之reason為'truncated'
        let tr = traceRec()
        let r = await run(two, { maxBuffer: 10, failOnTruncated: true, maxRetries: 3, retryDelayMs: 1, onTrace: tr.on })
        let ev = tr.events
        assert.strict.deepStrictEqual([r.ok, r.attempts, r.error], [false, 1, 'OUTPUT_TRUNCATED'])
        assert.strict.deepStrictEqual(ev.filter((e) => e.type === 'attempt').length, 1)
        assert.strict.deepStrictEqual(ev.filter((e) => e.type === 'retry').length, 0)
        assert.strict.deepStrictEqual(ev.slice(-2), [{ type: 'settle', reason: 'truncated', code: 0, signal: null }, { type: 'done', n: 1, ok: false, reason: 'truncated' }])
        let tr2 = traceRec()
        await run(two, { maxBuffer: 10, maxRetries: 3, retryDelayMs: 1, onTrace: tr2.on })
        assert.strict.deepStrictEqual(tr2.events.slice(-2), [{ type: 'settle', reason: 'ok', code: 0, signal: null }, { type: 'done', n: 1, ok: true, reason: 'ok' }])
    })

    it(`should decide before validate: validate is not called when the output was truncated (true), and is called as before when the option is off`, async function() {
        //spec: 判定先於validate(不呼叫validate)
        let calls = []
        let validate = (s) => {
            calls.push(s)
            return true
        }
        let r = await run(two, { maxBuffer: 10, failOnTruncated: true, validate })
        assert.strict.deepStrictEqual([r.ok, r.error, calls.length], [false, 'OUTPUT_TRUNCATED', 0])
        let r2 = await run(two, { maxBuffer: 10, validate })
        assert.strict.deepStrictEqual([r2.ok, calls], [true, ['a'.repeat(10)]])
        //validate必不通過者(json): 選項開時為截斷失敗而非驗證失敗, 選項關時為驗證失敗
        let r3 = await run(two, { maxBuffer: 10, failOnTruncated: true, validate: 'json' })
        let r4 = await run(two, { maxBuffer: 10, validate: 'json' })
        assert.strict.deepStrictEqual([r3.error, r3.failReason, r4.error, r4.failReason], ['OUTPUT_TRUNCATED', 'truncated', 'OUTPUT_VALIDATION_FAILED', 'validate'])
    })

    it(`should keep the original error of a non-zero exit code (with truncated true) and of a timeout, whatever failOnTruncated is`, async function() {
        //spec: 非零離開碼、逾時、被訊號終止者維持原本之error(仍帶truncated為true)
        let ex = 'process.stdout.write("a".repeat(10));setTimeout(()=>{process.stdout.write("b".repeat(10));process.exitCode=2},300)'
        for (let v of [true, false]) {
            let r = await run(ex, { maxBuffer: 10, failOnTruncated: v })
            assert.strict.deepStrictEqual([r.ok, r.code, r.error, r.failReason, r.truncated], [false, 2, 'Exit code 2', 'exit', true], String(v))
        }
        //逾時: 假時鐘下以advance越過門檻(子進程之輸出與樹殺為真實I/O, 以data事件為同步點)
        let clock = useFakeClock()
        try {
            let tr = traceRec()
            let p = execCli(nodeBin, ['-e', `${two};setTimeout(()=>{},30000)`], { maxBuffer: 10, failOnTruncated: true, timeoutMs: 5000, onTrace: tr.on })
            await tr.wait((e) => e.type === 'data' && e.kept === false) //第二片段已被丟棄
            await clock.advance(5000)
            let r = await p
            assert.strict.deepStrictEqual([r.ok, r.error, r.failReason, r.truncated], [false, 'TIMEOUT after 5s', 'timeout', true])
            assert.strict.deepStrictEqual(tr.events.find((e) => e.type === 'settle').reason, 'timeout')
        }
        finally {
            clock.restore()
        }
    })

    it(`should warn for a non-boolean value only when opt.debug is true (fixed wording, no value), never for a boolean, and report an unreadable option as params`, async function() {
        resetWarned()
        let cap = capture()
        let r = await run(two, { maxBuffer: 10, failOnTruncated: 'secret-value', debug: true, funLog: cap.funLog })
        assert.strict.deepStrictEqual([r.ok, r.truncated], [true, true]) //視為false
        assert.strict.deepStrictEqual(cap.logs.map((l) => l.msg), ['[wsemi execCli] invalid opt.failOnTruncated: must be a boolean, using default false'])
        assert.strict.deepStrictEqual(cap.logs[0].info, { fn: 'wsemi execCli', reason: 'invalid', key: 'failOnTruncated' })
        assert.strict.deepStrictEqual(JSON.stringify(cap.logs).includes('secret-value'), false)
        //debug未開不警告; 布林(true、false)不警告
        resetWarned()
        let cap2 = capture()
        await run('1', { failOnTruncated: 'x', funLog: cap2.funLog })
        await run('1', { failOnTruncated: true, debug: true, funLog: cap2.funLog })
        await run('1', { failOnTruncated: false, debug: true, funLog: cap2.funLog })
        assert.strict.deepStrictEqual(cap2.logs.length, 0)
        resetWarned()
        //讀取拋錯: 以固定訊息之結果物件回報(同其他選項, 不含getter所拋之文字)
        let u = await run('1', badProp({}, 'failOnTruncated', 'getter-secret'))
        assert.strict.deepStrictEqual([u.ok, u.error, u.failReason], [false, 'invalid opt: must be a readable object', 'params'])
    })

    describe(`execCliJsonFile不轉交failOnTruncated(結果來自結果檔而非stdout)`, function() {

        let out = (name) => join(fdFix, name)

        before(function() {
            fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
            fs.mkdirSync(fdFix, { recursive: true })
            //噪音腳本: 向stdout寫出約12MiB(超過預設maxBuffer 10MiB, 其後被丟棄), 另把結果寫入最後一個引數之路徑
            fs.writeFileSync(join(fdFix, 'noisy.mjs'), [
                `import fs from 'fs'`,
                `let o = process.argv[process.argv.length - 1]`,
                `for (let i = 0; i < 12; i++) { process.stdout.write('x'.repeat(1024 * 1024)) }`,
                `fs.writeFileSync(o, JSON.stringify({ done: 1 }))`,
            ].join('\n'), 'utf8')
        })

        after(function() {
            fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        })

        it(`should return the result file content although stdout exceeds maxBuffer and failOnTruncated is true (the option is not forwarded)`, async function() {
            //對照: 同一腳本直接以execCli執行且failOnTruncated為true, 確為截斷失敗(證明夾具確實使輸出被丟棄)
            let c = await execCli(nodeBin, [join(fdFix, 'noisy.mjs'), out('c.json')], { failOnTruncated: true, timeoutMs: 60000 })
            assert.strict.deepStrictEqual([c.ok, c.error, c.failReason, c.truncated], [false, 'OUTPUT_TRUNCATED', 'truncated', true])
            //spec: execCliJsonFile之結果來自結果檔, stdout被丟棄與否不影響結果, 故不轉交
            let r = await execCliJsonFile({ script: join(fdFix, 'noisy.mjs'), outputPath: out('r.json'), exe: nodeBin, timeoutMs: 60000, failOnTruncated: true })
            assert.strict.deepStrictEqual(r, { done: 1 })
        })

    })

})


describe(`execCli failReason與errorCode (第1186項③, R-EXEC-REASON-01)`, function() {

    this.timeout(120000)

    it(`should export the fixed vocabulary from a single place: 8 failReason values, settle reasons, and failFields for them`, async function() {
        //spec: failReason之取值為error、params、timeout、stuck、exit、signal、validate、truncated; settle事件reason與之共用同一詞彙(signal不是settle之reason, params無事件)
        let { EXEC_REASON, FAIL_REASONS, SETTLE_REASONS, failFields } = await import('../src/_execFailReason.mjs')
        assert.strict.deepStrictEqual([...FAIL_REASONS], VOCAB_FAIL)
        assert.strict.deepStrictEqual([...SETTLE_REASONS], VOCAB_SETTLE)
        assert.strict.deepStrictEqual(Object.values(EXEC_REASON).sort(), [...new Set([...VOCAB_FAIL, ...VOCAB_SETTLE])].sort())
        assert.strict.deepStrictEqual(Object.isFrozen(EXEC_REASON) && Object.isFrozen(FAIL_REASONS) && Object.isFrozen(SETTLE_REASONS), true)
        for (let k of VOCAB_FAIL.filter((x) => x !== 'error')) {
            assert.strict.deepStrictEqual(failFields(k, Object.assign(new Error('x'), { code: 'ENOENT' })), { failReason: k }, k) //errorCode只屬'error'
        }
    })

    it(`should take errorCode from a real Error with an alphanumeric code (not the package's E_ codes, not other values), and never throw`, async function() {
        let { failFields } = await import('../src/_execFailReason.mjs')
        let mk = (code) => Object.assign(new Error('x'), { code })
        assert.strict.deepStrictEqual(failFields('error', mk('ENOENT')), { failReason: 'error', errorCode: 'ENOENT' })
        assert.strict.deepStrictEqual(failFields('error', mk('ERR_INVALID_ARG_VALUE')), { failReason: 'error', errorCode: 'ERR_INVALID_ARG_VALUE' })
        //取不到者不帶errorCode鍵: 非Error、無code、code非字串、含空白或特殊字元、本套件之E_起頭碼、過長
        for (let e of [undefined, null, 'ENOENT', { code: 'ENOENT' }, new Error('x'), mk(5), mk('a b'), mk('E_FOO'), mk('X'.repeat(65)), mk('')]) {
            assert.strict.deepStrictEqual(failFields('error', e), { failReason: 'error' }, String(typeof e))
        }
        let p = Proxy.revocable(new Error('x'), {})
        p.revoke()
        assert.strict.deepStrictEqual(failFields('error', p.proxy), { failReason: 'error' })
        assert.strict.deepStrictEqual(failFields('error'), { failReason: 'error' })
        //code: execSpawnError所得者(cwd無效者一律ENOENT), 只於取得到錯誤碼時採用
        assert.strict.deepStrictEqual(failFields('error', mk('ENOTDIR'), 'ENOENT'), { failReason: 'error', errorCode: 'ENOENT' })
        assert.strict.deepStrictEqual(failFields('error', new Error('x'), 'UNKNOWN'), { failReason: 'error' })
        assert.strict.deepStrictEqual(failFields('params', mk('ENOTDIR'), 'ENOENT'), { failReason: 'params' })
    })

    //table, 各失敗情境: [名稱, 執行之函數(回傳{ r, events }), 預期failReason, 預期errorCode(無則null), 預期settle之reason(無事件則null)]
    //  失敗情境全集依execCli之失敗出口: 無法啟動(sync拋錯、'error'事件、cwd不存在)、輸入無效(command、opt不可讀)、逾時(close與stuck)、非零離開碼、驗證失敗、截斷; 被訊號終止見子行程案
    let ev = async (command, args, opt = {}) => {
        let tr = traceRec()
        let r = await execCli(command, args, { ...opt, onTrace: tr.on })
        return { r, events: tr.events }
    }
    let table = [
        ['spawn ENOENT(命令不存在)', () => ev('non_existent_command_xyz_12345', ['arg']), 'error', 'ENOENT', 'error'],
        ['cwd不存在', () => ev(nodeBin, ['-e', '1'], { cwd: join(fdFixBase(), 'no-such-folder-zz') }), 'error', 'ENOENT', 'error'],
        ['cwd為檔案(Linux、macOS之系統錯誤碼為ENOTDIR, 與error文字同改為ENOENT)', () => ev(nodeBin, ['-e', '1'], { cwd: fileURLToPath(import.meta.url) }), 'error', 'ENOENT', 'error'],
        //node自身之參數檢查失敗(ERR_INVALID_ARG_VALUE、ERR_INVALID_ARG_TYPE)源於使用端輸入而非作業系統之啟動失敗: failReason為params且不帶errorCode, error文字不變, settle事件不改(仍為error; 第1215d項F7)
        ['spawn同步拋錯(args含NUL, node參數檢查)', () => ev(nodeBin, ['-e', '1', 'a\u0000x']), 'params', null, 'error'],
        ['spawn同步拋錯(env值含NUL, node參數檢查)', () => ev(nodeBin, ['-e', '1'], { env: { WSEMI_F7: 'a\u0000x' } }), 'params', null, 'error'],
        ['command為空字串', () => ev('', []), 'params', null, null],
        ['command含NUL', () => ev('a\u0000b', []), 'params', null, null],
        ['非零離開碼', () => ev(nodeBin, ['-e', 'process.exit(3)']), 'exit', null, 'exit'],
        ['驗證失敗', () => ev(nodeBin, ['-e', 'process.stdout.write("  ")'], { validate: 'nonempty' }), 'validate', null, 'validate'],
        ['驗證函數拋錯', () => ev(nodeBin, ['-e', '1'], {
            validate: () => {
                throw new Error('v')
            }
        }), 'validate', null, 'validate'],
        ['截斷(failOnTruncated)', () => ev(nodeBin, ['-e', two], { maxBuffer: 10, failOnTruncated: true }), 'truncated', null, 'truncated'],
    ]
    function fdFixBase() {
        return join(__dirname, '_tmp')
    }

    for (let [name, f, reason, code, settle] of table) {
        it(`should report failReason ${reason}${code ? ` and errorCode ${code}` : ''} for: ${name}`, async function() {
            let { r, events } = await f()
            assert.strict.deepStrictEqual(r.ok, false)
            assert.strict.deepStrictEqual(r.failReason, reason)
            assert.strict.deepStrictEqual('errorCode' in r ? r.errorCode : null, code) //errorCode只於'error'且取得到時才有此鍵
            //詞彙單一出處: settle事件之reason同failReason(params無事件)
            let st = events.filter((e) => e.type === 'settle')
            assert.strict.deepStrictEqual(st.map((e) => e.reason), settle === null ? [] : [settle])
            if (settle !== null) {
                assert.strict.deepStrictEqual(VOCAB_SETTLE.includes(st[0].reason), true)
                if (reason !== 'params') {
                    assert.strict.deepStrictEqual(st[0].reason, r.failReason) //signal與params(spawn之node參數檢查拋錯, 事件不改仍為error)以外, 兩者逐字相同
                }
            }
            assert.strict.deepStrictEqual(VOCAB_FAIL.includes(r.failReason), true)
            //error文字不變(failReason是另加之欄位, 不取代error)
            assert.strict.deepStrictEqual(typeof r.error, 'string')
            assert.strict.deepStrictEqual(r.error.length > 0, true)
        })
    }

    it(`should report params for an option value whose getter throws (fixed message, no errorCode), without any event`, async function() {
        for (let opt of [badProp({}, 'timeoutMs', 'x'), badProp({}, 'maxBuffer', 'x'), badProp({}, 'cwd', 'x'), badProp({}, 'env', 'x')]) {
            let r = await execCli(nodeBin, ['-e', '1'], opt)
            assert.strict.deepStrictEqual([r.ok, r.error, r.failReason, 'errorCode' in r], [false, 'invalid opt: must be a readable object', 'params', false])
        }
    })

    it(`should treat an opt that is a revoked Proxy as not given (batch 6 ruling 3, pinned by execCli.test.mjs): the call runs and the success result has no failReason`, async function() {
        let p = Proxy.revocable({}, {})
        p.revoke()
        let r = await execCli(nodeBin, ['-e', '1'], p.proxy)
        assert.strict.deepStrictEqual([r.ok, r.error, 'failReason' in r, 'errorCode' in r], [true, '', false, false])
    })

    it(`should not add failReason or errorCode to a successful result (the success shape is unchanged)`, async function() {
        let r = await run('process.stdout.write("hi")')
        assert.strict.deepStrictEqual(Object.keys(r).sort(), ['attempts', 'code', 'durationMs', 'error', 'ok', 'pid', 'stderr', 'stdout'])
        let r2 = await run(two, { maxBuffer: 10 }) //截斷而成功: 只多truncated
        assert.strict.deepStrictEqual(Object.keys(r2).sort(), ['attempts', 'code', 'durationMs', 'error', 'ok', 'pid', 'stderr', 'stdout', 'truncated'])
    })

    it(`should carry the failReason of the last attempt after retries (exit), and keep a non-retryable error failReason error`, async function() {
        let r = await run('process.exit(3)', { maxRetries: 2, retryDelayMs: 1 })
        assert.strict.deepStrictEqual([r.ok, r.code, r.attempts, r.failReason], [false, 3, 3, 'exit'])
        let r2 = await execCli('non_existent_command_xyz_12345', [], { maxRetries: 2, retryDelayMs: 1 })
        assert.strict.deepStrictEqual([r2.attempts, r2.failReason, r2.errorCode], [1, 'error', 'ENOENT'])
    })

    it(`should report failReason timeout when the child is killed by the timeout and close follows`, async function() {
        let clock = useFakeClock()
        try {
            let tr = traceRec()
            let p = execCli(nodeBin, ['-e', 'setTimeout(() => {}, 30000)'], { timeoutMs: 5000, onTrace: tr.on })
            await tr.wait((e) => e.type === 'spawn')
            await clock.advance(5000)
            let r = await p
            assert.strict.deepStrictEqual([r.ok, r.error, r.failReason, 'errorCode' in r], [false, 'TIMEOUT after 5s', 'timeout', false])
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'settle').map((e) => e.reason), ['timeout'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should report failReason stuck when the pipe is held by an orphan and close never comes (3000ms after the kill)`, async function() {
        let clock = useFakeClock()
        let gpid = null
        try {
            let tr = traceRec()
            let p = execCli(nodeBin, ['-e', scHolder], {
                timeoutMs: 5000,
                onStdout: (chunk) => {
                    gpid = gpidOf(chunk) || gpid
                },
                onTrace: tr.on,
            })
            let sp = await tr.wait((e) => e.type === 'spawn')
            await tr.wait((e) => e.type === 'data') //孫行程pid已輸出
            assert.strict.deepStrictEqual(gpid > 0, true)
            assert.strict.deepStrictEqual(await waitGone(sp.pid), true) //子進程已結束, 孫行程握住管線
            await clock.advance(5000)
            await clock.advance(3000)
            let r = await p
            assert.strict.deepStrictEqual([r.ok, r.code, r.error, r.failReason, 'errorCode' in r], [false, null, 'TIMEOUT after 5s(子進程未能結束)', 'stuck', false])
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'settle').map((e) => e.reason), ['stuck'])
        }
        finally {
            clock.restore()
            assert.strict.deepStrictEqual(await killPid(gpid), true)
        }
    })

    it(`should leave no pending 3000ms stuck fallback timer after the timeout kill is followed by close (1215d F9)`, async function() {
        //外審F9: 逾時樹殺後之3秒強制定案計時器於close正常到達時須清除(同execCliSession之killTimer); 只計execCli.mjs所建之3000ms計時器(以建立處之堆疊辨識, 不計相依模組)
        let made = []
        let cleared = new Set()
        let st = globalThis.setTimeout
        let ct = globalThis.clearTimeout
        globalThis.setTimeout = function(fn, ms, ...a) {
            let h = st(fn, ms, ...a)
            if (ms === 3000 && /execCli\.mjs/.test(new Error().stack)) {
                made.push(h)
            }
            return h
        }
        globalThis.clearTimeout = function(h) {
            cleared.add(h)
            return ct(h)
        }
        try {
            let r = await execCli(nodeBin, ['-e', 'setTimeout(() => {}, 30000)'], { timeoutMs: 300 })
            assert.strict.deepStrictEqual([r.ok, r.failReason], [false, 'timeout'])
            assert.strict.deepStrictEqual(made.length, 1) //前提: 逾時樹殺確實建立了備援計時器
            assert.strict.deepStrictEqual(made.every((h) => cleared.has(h)), true) //結果落定時已清除
        }
        finally {
            globalThis.setTimeout = st
            globalThis.clearTimeout = ct
        }
    })

    it(`should clear the 3000ms stuck fallback timer when an error event follows the timeout kill (1215d F9, error path; fake process without pid)`, function() {
        //子行程內以假行程驗證: 逾時殺樹後才發'error'事件(如殺樹失敗之回報), 落定(failReason error)時備援計時器須清除; 假行程無pid, 樹殺不殺任何程序
        let { r } = runChildCase(signalRunner, 'errorAfterTimeout')
        assert.strict.deepStrictEqual([r.r.ok, r.r.failReason, r.r.errorCode, r.settle], [false, 'error', 'EPERM', ['error']])
        assert.strict.deepStrictEqual([r.made, r.allCleared], [1, true])
    })

    describe(`被訊號終止(failReason signal, 子行程以假行程驗證)`, function() {

        it(`should report failReason signal with code null and the Signal error text, while the settle event keeps reason exit with the signal`, function() {
            //spec: 被訊號終止 => failReason為'signal'; 事件不變(settle之reason維持'exit'並帶signal); error文字不變
            let { r } = runChildCase(signalRunner, 'signal')
            assert.strict.deepStrictEqual(r.spawnedCount, 1) //假spawn確實生效(證明未起真實子進程)
            assert.strict.deepStrictEqual([r.r.ok, r.r.code, r.r.error, r.r.failReason, 'errorCode' in r.r], [false, null, 'Signal: SIGTERM', 'signal', false])
            assert.strict.deepStrictEqual(r.settle, { type: 'settle', reason: 'exit', code: null, signal: 'SIGTERM' })
        })

        it(`should keep failReason exit for a non-zero exit code without a signal, and add nothing to a success (controls of the fake process)`, function() {
            let { r } = runChildCase(signalRunner, 'exit')
            assert.strict.deepStrictEqual([r.r.ok, r.r.code, r.r.error, r.r.failReason], [false, 3, 'Exit code 3', 'exit'])
            assert.strict.deepStrictEqual(r.settle, { type: 'settle', reason: 'exit', code: 3, signal: null })
            let { r: o } = runChildCase(signalRunner, 'ok')
            assert.strict.deepStrictEqual([o.r.ok, 'failReason' in o.r], [true, false])
        })

        it(`should retry a signal-ended attempt like any other failure and report signal for the last attempt`, function() {
            let { r } = runChildCase(signalRunner, 'signalRetry')
            assert.strict.deepStrictEqual([r.attempts, r.spawnedCount, r.r.attempts, r.r.error, r.r.failReason], [3, 3, 3, 'Signal: SIGKILL', 'signal'])
            assert.strict.deepStrictEqual(r.done, { type: 'done', n: 3, ok: false, reason: 'exhausted' })
        })

    })

})
