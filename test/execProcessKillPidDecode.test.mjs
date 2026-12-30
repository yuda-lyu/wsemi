import assert from 'assert'
import { fileURLToPath } from 'url'
import { runChildCase } from './tools/runChildCase.mjs'


//taskkill之錯誤輸出解碼(issue #338): 同execProcess之codeCmd: 'auto'; 每案一個全新子行程(字碼頁快取自未查過起算), 全部替身, 不起taskkill與chcp
let runner = fileURLToPath(new URL('./tools/killDecodeRunner.mjs', import.meta.url))
let run = (name) => {
    let { r } = runChildCase(runner, name)
    assert.strict.deepStrictEqual(r.error, undefined, r.error)
    return r
}

//BIG5_MSG, cp950錯誤輸出解碼後之完整失敗訊息(taskkillFail之格式)
let msgOf = (text) => `pid[999] kill failed: Command failed: taskkill /pid 999 /T /F\n${text}`
let ZH = '錯誤: 找不到處理程序 "999".\r\n'

//fieldsOf, 結果欄位(解碼不得改變者)
let fieldsOf = (d) => [d.ok, d.pid, d.code, d.notFound, d.timedOut]
let NOT_FOUND = [false, 999, 128, true, false]


describe(`execProcessKillPid 錯誤輸出之解碼`, function() {
    this.timeout(65000) //一案至多依序3個子行程, 各15000(runChildCase之預設), 加20000(R-TEST-PERF-01規則6)

    it(`should decode cp950 output of taskkill with the system code page and query it only once`, function() {
        let r = run('asyncCp950')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(ZH))
        assert.strict.ok(r.detail.msg.includes('找不到處理程序'))
        assert.strict.ok(!r.detail.msg.includes('�'))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.rejected, { ok: false, v: msgOf(ZH) })
        assert.strict.deepStrictEqual([r.n1, r.n2], [1, 1])
        //同步版相同: 以絕對路徑起chcp.com(不經shell與PATH), 不開視窗
        assert.strict.deepStrictEqual([r.chcpCall.prog, r.chcpCall.windowsHide, r.chcpCall.timeout, r.chcpCall.encoding], [`${r.sysRoot}\\System32\\chcp.com`, true, 10000, 'latin1'])
    })

    it(`should keep utf-8 output as it is without querying the code page`, function() {
        let r = run('asyncUtf8')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(ZH))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.n, 0)
    })

    it(`should fall back to utf-8 when the code page query fails, keep the result fields, and retry next time`, function() {
        let r = run('asyncChcpFail')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(r.fallback))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.rejected, { ok: false, v: msgOf(r.fallback) })
        assert.strict.deepStrictEqual(r.n, 2)
    })

    it(`should fall back to utf-8 when the code page query throws synchronously`, function() {
        let r = run('asyncChcpThrow')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(r.fallback))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
    })

    it(`should settle by the exit code even when the code page query is slower than opt.timeout`, function() {
        let r = run('asyncSlowChcp')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(ZH))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.events, ['start', 'fail'])
        assert.strict.deepStrictEqual(r.childKill, 0)
    })

    it(`should report code 1 as not notFound with the decoded message`, function() {
        let r = run('asyncAccessDenied')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(ZH))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), [false, 999, 1, false, false])
    })

    it(`should not decode or query anything when taskkill succeeds`, function() {
        let r = run('asyncCode0')
        assert.strict.deepStrictEqual(fieldsOf(r.detail), [true, 999, 0, false, false])
        assert.strict.deepStrictEqual(r.detail.msg, '')
        assert.strict.deepStrictEqual(r.resolved, { ok: true, v: 'pid[999] killed' })
        assert.strict.deepStrictEqual(r.n, 0)
    })

})


describe(`execProcessKillPid opt.useSync 錯誤輸出之解碼`, function() {
    this.timeout(65000) //一案至多依序3個子行程, 各15000(runChildCase之預設), 加20000(R-TEST-PERF-01規則6)

    it(`should decode cp950 output of taskkill with the system code page queried synchronously and only once`, function() {
        let r = run('syncCp950')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(ZH))
        assert.strict.ok(!r.detail.msg.includes('�'))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.ok, false)
        assert.strict.deepStrictEqual([r.n1, r.n2], [1, 1])
        //以絕對路徑起chcp.com(不經shell與PATH), 不開視窗, 逾時取預設10000, 輸出以latin1取(只取結尾之ASCII編號)
        assert.strict.deepStrictEqual([r.chcpCall.prog, r.chcpCall.windowsHide, r.chcpCall.timeout, r.chcpCall.encoding], [`${r.sysRoot}\\System32\\chcp.com`, true, 10000, 'latin1'])
    })

    it(`should answer utf-8 with the default time limit when the query fails and no argument is given`, function() {
        let r = run('syncDirectFail')
        assert.strict.deepStrictEqual([r.label, r.chcpCall.timeout], ['utf-8', 10000])
    })

    it(`should start chcp.com by an absolute path even when SystemRoot is relative`, function() {
        assert.strict.deepStrictEqual(run('syncRelativeSystemRoot').chcpCall.prog, 'C:\\Windows\\System32\\chcp.com')
    })

    it(`should keep utf-8 output as it is without querying the code page`, function() {
        let r = run('syncUtf8')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(ZH))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.n, 0)
    })

    it(`should give an empty detail text when taskkill has no error output`, function() {
        let r = run('syncNoStderr')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(''))
        assert.strict.deepStrictEqual(r.n, 0)
    })

    it(`should bound the code page query by the smaller of opt.timeout and 10000`, function() {
        assert.strict.deepStrictEqual(run('syncTimeoutSmall').chcpCall.timeout, 1234)
        assert.strict.deepStrictEqual(run('syncTimeoutLarge').chcpCall.timeout, 10000)
    })

    it(`should fall back to utf-8 when the code page query fails, keep the result fields, and retry next time`, function() {
        let r = run('syncChcpFail')
        assert.strict.deepStrictEqual(r.detail.msg, msgOf(r.fallback))
        assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND)
        assert.strict.deepStrictEqual(r.n, 2)
    })

    it(`should fall back to utf-8 when the code page query throws, outputs no code page, or times out`, function() {
        for (let name of ['syncChcpThrow', 'syncChcpNoDigits', 'syncChcpTimeout']) {
            let r = run(name)
            assert.strict.deepStrictEqual(r.detail.msg, msgOf(r.fallback), name)
            //查詢之逾時不得被回報為taskkill逾時
            assert.strict.deepStrictEqual(fieldsOf(r.detail), NOT_FOUND, name)
            if (name === 'syncChcpNoDigits') {
                assert.strict.deepStrictEqual(r.n, 2, name)
            }
        }
    })

    it(`should share the code page cache with the asynchronous version in both orders`, function() {
        let a = run('syncThenAsync')
        assert.strict.deepStrictEqual([a.s.msg, a.a.msg], [msgOf(ZH), msgOf(ZH)])
        assert.strict.deepStrictEqual([a.nSync, a.nAsync], [1, 0])
        let b = run('asyncThenSync')
        assert.strict.deepStrictEqual([b.s.msg, b.a.msg], [msgOf(ZH), msgOf(ZH)])
        assert.strict.deepStrictEqual([b.nSync, b.nAsync], [0, 1])
    })

    it(`should answer utf-8 without running anything on non-win32 platforms`, function() {
        let r = run('codecNonWin32')
        assert.strict.deepStrictEqual([r.label, r.n], ['utf-8', 0])
    })

})
