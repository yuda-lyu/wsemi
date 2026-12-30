//killDecodeRunner.mjs: taskkill錯誤輸出解碼之子行程執行器(約定同runChildCase: node <runner> <caseName> [exitMode], 結果一行'@@R@@'JSON)
//  每案一個全新行程: 系統字碼頁以模組變數快取, 須自未查過之狀態起算
//  替身: child_process之spawn、spawnSync、execFile全部換成假函數並記錄呼叫, 一律不呼叫真實函數, 故不可能起taskkill、chcp或結束任何行程; process.kill亦換成無動作
//  win32之路徑以process.platform='win32'驗證(非Windows主機亦同); 環境變數WSEMI_KILLDEC_SRC指定被測src資料夾(修前紅用), 未給為本檔往上兩層之src/
import cp from 'child_process'
import path from 'path'
import { EventEmitter } from 'events'
import { fileURLToPath, pathToFileURL } from 'url'


let implDir = process.env.WSEMI_KILLDEC_SRC ? path.resolve(process.env.WSEMI_KILLDEC_SRC) : fileURLToPath(new URL('../../src/', import.meta.url))
let imp = async (name) => (await import(pathToFileURL(path.join(implDir, name)).href)).default

//CP950, '錯誤: 找不到處理程序 "999".\r\n'之cp950(big5)位元組
let CP950 = Buffer.from('bff9bb7e3a20a7e4a4a3a8ecb342b27ab57ba7c72022393939222e0d0a', 'hex')
//UTF8, 同一訊息之utf-8位元組
let UTF8 = Buffer.from('錯誤: 找不到處理程序 "999".\r\n', 'utf8')

let calls = [] //{ fn, prog, windowsHide, timeout, encoding }
let killStderr = CP950
let killStatus = 128
let chcp = { mode: 'ok', delay: 0, out: 'Active code page: 950\r\n' } //mode: 'ok'|'fail'|'nodigits'|'throw'|'timeout'

let rec = (fn, prog, o) => calls.push({ fn, prog, windowsHide: o ? o.windowsHide : null, timeout: o ? o.timeout : null, encoding: o ? o.encoding : null })
let nChcp = (fn) => calls.filter((c) => c.fn === fn && /chcp/i.test(c.prog)).length

cp.spawn = (prog, args, o) => {
    rec('spawn', prog, o)
    let child = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdout = null
    child.kill = () => {
        calls.push({ fn: 'childKill', prog, windowsHide: null, timeout: null, encoding: null })
        return true
    }
    setImmediate(() => {
        //切成兩個chunk, 切點落於cp950雙位元組字元之中間(第7位元組為'找'之前導位元組)
        child.stderr.emit('data', killStderr.subarray(0, 7))
        child.stderr.emit('data', killStderr.subarray(7))
        child.emit('close', killStatus)
    })
    return child
}

cp.spawnSync = (prog, args, o) => {
    rec('spawnSync', prog, o)
    if (/chcp/i.test(prog)) {
        if (chcp.mode === 'throw') {
            throw new Error('spawn EPERM')
        }
        if (chcp.mode === 'timeout') {
            return { error: Object.assign(new Error('spawnSync chcp.com ETIMEDOUT'), { code: 'ETIMEDOUT' }), status: null, stdout: '' }
        }
        if (chcp.mode === 'fail') {
            return { status: 1, stdout: chcp.out } //離開碼非0: 即使輸出可解析亦不採用
        }
        return { status: 0, stdout: chcp.mode === 'nodigits' ? '???\r\n' : chcp.out }
    }
    return { status: killStatus, stderr: killStderr, stdout: Buffer.alloc(0) }
}

cp.execFile = (prog, args, o, cb) => {
    rec('execFile', prog, o)
    let err = chcp.mode === 'ok' || chcp.mode === 'nodigits' ? null : new Error('chcp failed')
    let out = chcp.mode === 'nodigits' ? '???\r\n' : chcp.out
    if (chcp.mode === 'throw') {
        throw new Error('spawn EPERM')
    }
    setTimeout(() => cb(err, out, ''), chcp.delay)
}

process.kill = () => true
Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })


//asyncKill, 執行一次execProcessKillPid並回傳{ ok, v }(v為resolve值或reject值)
let asyncKill = async (opt) => {
    let kill = await imp('execProcessKillPid.mjs')
    return await kill(999, opt).then((v) => ({ ok: true, v }), (v) => ({ ok: false, v }))
}

//syncKill, 以同步模式執行一次execProcessKillPid並回傳明細
let syncKill = async (opt = {}) => {
    let kill = await imp('execProcessKillPid.mjs')
    return kill(999, { useSync: true, returnDetail: true, ...opt })
}


let cases = {

    //asyncCp950, cp950之錯誤輸出: 以系統字碼頁解碼; 第二次呼叫沿用快取
    async asyncCp950() {
        let detail = await asyncKill({ returnDetail: true })
        let n1 = nChcp('execFile')
        let rejected = await asyncKill()
        let n2 = nChcp('execFile')
        return { detail: detail.v, rejected, n1, n2, chcpCall: calls.find((c) => c.fn === 'execFile'), sysRoot: process.env.SystemRoot || 'C:\\Windows' }
    },

    //asyncUtf8, 合法utf-8者原樣且不查字碼頁
    async asyncUtf8() {
        killStderr = UTF8
        let detail = await asyncKill({ returnDetail: true })
        return { detail: detail.v, n: nChcp('execFile') }
    },

    //asyncChcpFail, 查字碼頁失敗回退utf-8, 且失敗不快取
    async asyncChcpFail() {
        chcp.mode = 'fail'
        let detail = await asyncKill({ returnDetail: true })
        let rejected = await asyncKill()
        return { detail: detail.v, rejected, n: nChcp('execFile'), fallback: CP950.toString('utf8') }
    },

    //asyncChcpThrow, execFile同步拋錯亦回退utf-8, 不外拋
    async asyncChcpThrow() {
        chcp.mode = 'throw'
        let detail = await asyncKill({ returnDetail: true })
        return { detail: detail.v, fallback: CP950.toString('utf8') }
    },

    //asyncSlowChcp, 字碼頁查詢晚於opt.timeout: 離開碼已取得即定案, 不得改判為逾時、不得結束taskkill
    async asyncSlowChcp() {
        chcp.delay = 600
        let events = []
        let detail = await asyncKill({ returnDetail: true, timeout: 200, onTrace: (e) => events.push(e.type) })
        await new Promise((resolve) => setTimeout(resolve, 50))
        return { detail: detail.v, events, childKill: calls.filter((c) => c.fn === 'childKill').length }
    },

    //asyncAccessDenied, 離開碼1(非找不到行程)
    async asyncAccessDenied() {
        killStatus = 1
        let detail = await asyncKill({ returnDetail: true })
        return { detail: detail.v }
    },

    //asyncCode0, 成功時不解碼、不查字碼頁
    async asyncCode0() {
        killStatus = 0
        let detail = await asyncKill({ returnDetail: true })
        let resolved = await asyncKill()
        return { detail: detail.v, resolved, n: nChcp('execFile') }
    },

    //syncCp950, cp950之錯誤輸出: 同步查詢系統字碼頁並解碼; 第二次呼叫沿用快取
    async syncCp950() {
        let detail = await syncKill()
        let n1 = nChcp('spawnSync')
        let ok = (await syncKill()).ok
        let n2 = nChcp('spawnSync')
        return { detail, ok, n1, n2, chcpCall: calls.find((c) => /chcp/i.test(c.prog)), sysRoot: process.env.SystemRoot || 'C:\\Windows' }
    },

    //syncUtf8, 合法utf-8者原樣且不查字碼頁
    async syncUtf8() {
        killStderr = UTF8
        let detail = await syncKill()
        return { detail, n: nChcp('spawnSync') }
    },

    //syncNoStderr, 無錯誤輸出(res.stderr為null)
    async syncNoStderr() {
        killStderr = null
        let detail = await syncKill()
        return { detail, n: nChcp('spawnSync') }
    },

    //syncTimeoutSmall, 查詢之逾時取opt.timeout與10000之小者
    async syncTimeoutSmall() {
        await syncKill({ timeout: 1234 })
        return { chcpCall: calls.find((c) => /chcp/i.test(c.prog)) }
    },

    async syncTimeoutLarge() {
        await syncKill({ timeout: 60000 })
        return { chcpCall: calls.find((c) => /chcp/i.test(c.prog)) }
    },

    //syncChcpFail、syncChcpThrow、syncChcpNoDigits、syncChcpTimeout: 查詢失敗回退utf-8, 結果欄位不變, 失敗不快取
    async syncChcpFail() {
        chcp.mode = 'fail'
        let detail = await syncKill()
        await syncKill()
        return { detail, n: nChcp('spawnSync'), fallback: CP950.toString('utf8') }
    },

    async syncChcpThrow() {
        chcp.mode = 'throw'
        let detail = await syncKill()
        return { detail, fallback: CP950.toString('utf8') }
    },

    async syncChcpNoDigits() {
        chcp.mode = 'nodigits'
        let detail = await syncKill()
        await syncKill()
        return { detail, n: nChcp('spawnSync'), fallback: CP950.toString('utf8') }
    },

    async syncChcpTimeout() {
        chcp.mode = 'timeout'
        let detail = await syncKill()
        return { detail, fallback: CP950.toString('utf8') }
    },

    //syncThenAsync、asyncThenSync: 兩版共用同一快取
    async syncThenAsync() {
        let s = await syncKill()
        let a = await asyncKill({ returnDetail: true })
        return { s, a: a.v, nSync: nChcp('spawnSync'), nAsync: nChcp('execFile') }
    },

    async asyncThenSync() {
        let a = await asyncKill({ returnDetail: true })
        let s = await syncKill()
        return { s, a: a.v, nSync: nChcp('spawnSync'), nAsync: nChcp('execFile') }
    },

    //syncRelativeSystemRoot, SystemRoot為相對路徑時查字碼頁仍以絕對路徑起chcp.com(R-EXEC-ABSPATH-01)
    async syncRelativeSystemRoot() {
        process.env.SystemRoot = '.'
        await syncKill()
        return { chcpCall: calls.find((c) => /chcp/i.test(c.prog)) }
    },

    //syncDirectFail, 不帶參數直接呼叫同步查詢而查詢失敗: 回utf-8, 逾時取預設
    async syncDirectFail() {
        chcp.mode = 'fail'
        let codec = await imp('_execProcessCodec.mjs')
        let label = codec.getSystemCodePageSync()
        return { label, chcpCall: calls.find((c) => /chcp/i.test(c.prog)) }
    },

    //codecNonWin32,非win32之同步查詢恆為utf-8且不起任何子指令
    async codecNonWin32() {
        Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
        let codec = await imp('_execProcessCodec.mjs')
        let label = codec.getSystemCodePageSync()
        return { label, n: calls.length }
    },

}


let name = process.argv[2]
let r = null
if (typeof cases[name] !== 'function') {
    r = { error: `unknown case: ${name}` }
}
else {
    try {
        r = await cases[name]()
    }
    catch (err) {
        r = { error: err instanceof Error ? err.stack : String(err) }
    }
}
console.log('@@R@@' + JSON.stringify(r))
process.exit(0)
