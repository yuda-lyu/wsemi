// import fs from 'fs'
import get from 'lodash-es/get.js'
import { fsOptOrNone } from './_fsDepsOpt.mjs'
import isestr from './isestr.mjs'
import isfun from './isfun.mjs'
import optVal from './_optVal.mjs'
import cst from './_const.mjs'
import getTrace from './getTrace.mjs'
import getDiagSecrets from './getDiagSecrets.mjs'
import maskDiagErr from './maskDiagErr.mjs'
import maskDiagHttpUrl from './maskDiagHttpUrl.mjs'
import { maskUrlCred } from './_diagKit.mjs'
import { fsErrCode, fsErrCause, fsErrSan } from './_fsErrMsg.mjs'
import { isProtectedFilePath, fileId } from './_fsLink.mjs'
import { modeToKeep, setFdMode, applyMode } from './_fsKeepMode.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { tmpNameOf } from './_tmpName.mjs'
import { watchClose, waitClose, destroyStream } from './_fsStreamDone.mjs'


//maxAttempts: opt類參數, 有效整數且為個數(iseint, use: 'count', min: 1), 非預期(含0、負數、小數、Infinity、超出個數範圍、'0x10'、包裝物件等)視為未給、改用預設3, 不報錯
let RULE_MAX_ATTEMPTS = { fn: 'fsDownloadFileVerify', name: 'opt.maxAttempts', kind: 'eint', chk: { use: 'count', min: 1 } }

//retryDelayMs: opt類參數, 有效數字且為計時毫秒(isenum, use: 'timer', 0~2147483647, 可帶小數), 非預期(含負數、Infinity、超過計時器上限、'0x10'、包裝物件等)視為未給、改用預設1000, 不報錯、不夾至上限
let RULE_RETRY_DELAY_MS = { fn: 'fsDownloadFileVerify', name: 'opt.retryDelayMs', kind: 'enum', chk: { use: 'timer' } }

//stallMs, totalMs: opt類參數, 有效數字且為大於0之計時毫秒(isenum, use: 'timer', gt: 0, 可帶小數), 非預期(含0、負數、Infinity、超過計時器上限、'0x10'、包裝物件等)視為未給、改用預設30000與600000, 不報錯、不夾至上限
let RULE_STALL_MS = { fn: 'fsDownloadFileVerify', name: 'opt.stallMs', kind: 'enum', chk: { use: 'timer', gt: 0 } }
let RULE_TOTAL_MS = { fn: 'fsDownloadFileVerify', name: 'opt.totalMs', kind: 'enum', chk: { use: 'timer', gt: 0 } }


//同程序內進行中之下載, 鍵為正式檔之絕對路徑(Windows不分大小寫), 值為進行中工作之陣列(同一檔可有期望值或選項不同之多個工作)
let _inflight = new Map()

//本函數自建之錯誤(mkErr所建), 錯誤代碼為E_ARG、E_EXPECTED、E_HTTP、E_NETWORK、E_TIMEOUT、E_TIMEOUT_TOTAL、E_SIZE_MISMATCH、E_HASH_MISMATCH、E_FS、E_RENAME
//以身分判定而非以code判定: 傳入元件(fetch、fs、串流)所拋值可能帶同名code, 不可被當成本函數自建之錯誤
let _own = new WeakSet()

//暫時性檔案占用之錯誤代碼(Windows下防毒掃描常見), 更名與刪除暫存檔時重試
let codesBusy = ['EPERM', 'EBUSY', 'EACCES']

//所需之fs方法, 於入口取出並綁定, 之後不再讀取opt.fs之屬性(檢查之值即使用之值)
let fnsFs = ['mkdirSync', 'realpathSync', 'openSync', 'closeSync', 'createWriteStream', 'createReadStream', 'renameSync', 'unlinkSync', 'statSync']

//選配之fs成員, 供沿用既有檔之權限位元(R-FS-ATOMIC-05); 缺漏或讀取拋錯者不設定權限, 照常下載
let fnsFsMode = ['fstatSync', 'fchmodSync']


function mkErr(code, msg, extra = {}) {
    let err = new Error(msg)
    err.code = code
    Object.assign(err, extra)
    _own.add(err)
    return err
}


function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, Math.min(ms, cst.TIMER_TIME_MAX))
    })
}


function now() {
    return performance.now() //單調時計, 不受系統校時影響
}


//hide, 外來值(傳入之fetch、期望值函數、fs與串流所拋之值, 回應之狀態文字)之憑證移除: 於其併入訊息或附為cause之前處理, 使重試通知(opt.onRetry)與最終錯誤之各層皆不帶出; 本函數自己之固定詞彙不經此處理(查詢值可為一般單字)
//  mk為{ urls, ss }: urls為本次呼叫之網址與轉址後之網址, ss為其秘密清單(帳密與每個查詢值; 主機與路徑不列, 仍可辨認), 只於失敗時建立
function hide(mk, v) {
    if (mk.ss === null) {
        mk.ss = getDiagSecrets({ urls: mk.urls }, { queryValues: 'all', keepHttpHost: true })
    }
    return maskDiagErr(v, mk.ss)
}


//noteUrl, 登記轉址後之網址(回應之url), 其查詢值亦為秘密(如轉至預簽網址); 讀取拋錯者略過
function noteUrl(mk, res) {
    try {
        let u = get(res, 'url')
        if (typeof u === 'string' && u !== '' && !mk.urls.includes(u)) {
            mk.urls.push(u)
            mk.ss = null
        }
    }
    catch (err) {}
}


//causeOf, 取可附於cause之錯誤(fsErrCause: 固定詞彙加錯誤碼), 無錯誤碼者其文字為外來者另經hide
function causeOf(err, mk) {
    let e = fsErrCause(err)
    return fsErrCode(err) === null ? hide(mk, e) : e
}


//sanOf, 使用端自拋之值附為cause: Node原生錯誤(帶code)改為固定詞彙加錯誤碼之新Error(V20), 其餘經hide(不含憑證者為原物件)
function sanOf(err, mk) {
    return fsErrCode(err) === null ? hide(mk, err) : fsErrSan(err)
}


//errMsg, 任意拋出值之訊息字串(外來者經hide); 本函數自建之錯誤(身分判定)取其message(已不含路徑、網址與輸入值); Node原生錯誤(帶code之真Error, 如ENOENT、EPERM)之message帶出路徑與網址, 改回固定詞彙加錯誤碼'operation failed (code ENOENT)'(R-FS-ERRMSG-01, V20)
function errMsg(err, mk) {
    try {
        let m = get(err, 'message')
        if (isOwnErr(err) && isestr(m)) {
            return m
        }
        let c = fsErrCode(err)
        if (c !== null) {
            return `operation failed (code ${c})`
        }
        return hide(mk, isestr(m) ? m : String(err))
    }
    catch (e) {
        return 'unknown error'
    }
}


//describeNet, 網路層錯誤(undici之TypeError: fetch failed/terminated, 原因在cause)轉為簡短說明: 只附原因之錯誤碼(如ECONNREFUSED), 不附原因之訊息(帶出主機與埠)
function describeNet(err, mk) {
    let msg = errMsg(err, mk)
    let d = ''
    try {
        let c = fsErrCode(get(err, 'cause'))
        if (c !== null) {
            d = c
        }
    }
    catch (e) {}
    return d ? `${msg} (code ${d})` : msg
}


//isOwnErr, 是否為本函數自建之錯誤(身分判定, 不讀取其屬性, 不會拋錯)
function isOwnErr(err) {
    return _own.has(err)
}


//codeOf, 取傳入元件所拋值之code; 該值之code getter拋錯時視為無code, 不讓原錯誤漏出
function codeOf(err) {
    try {
        return get(err, 'code')
    }
    catch (e) {
        return undefined
    }
}


//maskUrl, 文字內之網址若帶帳密(scheme://user:pass@host)則遮蔽之(全部出現處, 前面可有空白等其他文字), 用於錯誤訊息與錯誤物件, 不讓帳密落入log; 用診斷遮罩共用之網址步驟(R-DIAG-01)
function maskUrl(s) {
    return maskUrlCred(s)
}


//parseSize, 位元組數須為非負安全整數(數值)或十進位整數字串(前後空白可): 小數、指數、十六進位、超過安全整數者回傳-1(轉數字會失真或非整數); 回傳非負安全整數或-1
function parseSize(v) {
    if (typeof v === 'number') {
        return Number.isSafeInteger(v) && v >= 0 ? v + 0 : -1 //+0使-0成為0
    }
    if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) {
        let n = Number(v)
        return Number.isSafeInteger(n) ? n : -1
    }
    return -1
}


//dropBody, 取消回應本體以釋放連線; 不等待其落定(底層cancel可能永不落定), 失敗不影響結果
function dropBody(res) {
    try {
        let p = res.body.cancel()
        if (p && isfun(p.catch)) {
            p.catch(() => {})
        }
    }
    catch (err) {}
}


//statusOf, 觀察回調用: 取回應之status(數字, 讀取失敗或非數字為null); 只在傳了onTrace時才呼叫, 讀取之拋錯不外洩
function statusOf(res) {
    try {
        let s = get(res, 'status')
        return typeof s === 'number' ? s : null
    }
    catch (err) {
        return null
    }
}


//normExpected, 檢核期望值, 回傳{ sha256(小寫), size(未給或null則null) }或{ err }
//各值只讀取一次; 包裝物件(new String、new Number)無效(安全相關之校驗值, 給了而無效即拒絕, 不解包後接受; W-09、W-20): 檢查之值即使用之值
function normExpected(v) {
    let sha256 = get(v, 'sha256')
    let size = get(v, 'size')
    if (typeof sha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(sha256)) {
        return { err: `invalid expected.sha256: must be a string of 64 hexadecimal characters` }
    }
    if (size === undefined || size === null) {
        size = null
    }
    else {
        size = parseSize(size)
        if (size < 0) {
            return { err: `invalid expected.size: must be a non-negative integer` }
        }
    }
    return { sha256: sha256.toLowerCase(), size }
}


//splitPath, 拆出所在資料夾與檔名; 以最後一個分隔符切分(保留UNC之前置雙反斜線), 根目錄保留分隔符
//Windows之分隔符為/與\, 其他系統只有/(反斜線為合法檔名字元, 不可當分隔符)
//Windows之磁碟相對路徑('C:a.bin')之資料夾為'C:'(該磁碟之目前資料夾), 不可把'C:a.bin'當檔名(冒號會成為替代資料流)
function splitPath(fp, win32) {
    let i = win32 ? Math.max(fp.lastIndexOf('/'), fp.lastIndexOf('\\')) : fp.lastIndexOf('/')
    if (i < 0) {
        if (win32 && /^[A-Za-z]:/.test(fp)) {
            return { fd: fp.slice(0, 2), name: fp.slice(2) }
        }
        return { fd: '', name: fp }
    }
    let fd = fp.slice(0, i)
    if (fd === '' || (win32 && /^[A-Za-z]:$/.test(fd))) {
        fd = fp.slice(0, i + 1) //'/'、'C:\'
    }
    return { fd, name: fp.slice(i + 1) }
}


//remainMs, 整體截止前之剩餘毫秒, 已用盡即拋E_TIMEOUT_TOTAL
function remainMs(ctx, step) {
    let remain = ctx.deadline - now()
    if (remain <= 0) {
        if (ctx.trace) {
            ctx.trace('timeout', { n: ctx.n, kind: 'total', where: 'budget', ms: ctx.totalMs })
        }
        throw mkErr('E_TIMEOUT_TOTAL', 'the total time budget (opt.totalMs) is used up', { step })
    }
    return Math.min(remain, cst.TIMER_TIME_MAX)
}


//openReq, 單一請求之計時: 連續stallMs沒有資料(touch)中止, 整體超過截止時間中止, 中止原因存於reason
//guard包住請求期間之每個等待(fetch、pipeline), 中止時即落定, 不依賴被等待者是否響應signal; close時中止請求, 釋放未讀完之本體與連線
function openReq(ctx, step) {
    let remain = remainMs(ctx, step)
    let n = ctx.n
    let ac = new AbortController()
    let reason = null
    let pmAbort = new Promise((resolve, reject) => {
        ac.signal.addEventListener('abort', () => {
            reject(reason !== null ? reason : ac.signal.reason)
        }, { once: true })
    })
    pmAbort.catch(() => {})
    let abort = (err) => {
        if (reason === null && !ac.signal.aborted) {
            if (ctx.trace) {
                ctx.trace('abort', { n, why: err.code })
            }
            reason = err
            ac.abort(err)
        }
    }
    let timerTotal = setTimeout(() => {
        if (ctx.trace) {
            ctx.trace('timeout', { n, kind: 'total', where: 'request', ms: ctx.totalMs })
        }
        abort(mkErr('E_TIMEOUT_TOTAL', 'the total time budget (opt.totalMs) is used up'))
    }, remain)
    let timerStall = null
    let timerFb = null
    let touch = (from) => {
        clearTimeout(timerStall)
        timerStall = setTimeout(() => {
            if (ctx.trace) {
                ctx.trace('timeout', { n, kind: 'stall', where: 'request', ms: ctx.stallMs })
            }
            abort(mkErr('E_TIMEOUT', 'no data received within the stall time (opt.stallMs)'))
        }, ctx.stallMs)
        if (ctx.trace) {
            ctx.trace('touch', { n, from, ms: ctx.stallMs })
        }
    }
    if (ctx.trace) {
        ctx.trace('request', { n, stallMs: ctx.stallMs, remainMs: remain })
    }
    touch('request')
    return {
        signal: ac.signal,
        touch,
        reason: () => reason,
        guard: (pm) => {
            return Promise.race([pm, pmAbort])
        },
        stop: (fallbackMs) => {
            //網路階段結束(本體已讀完並寫出, 或某一端已先出錯), 停止停滯與整體計時, 之後之等待各自設上限, 其錯誤不得被計時器之中止原因取代
            //給fallbackMs者(某一端已先出錯): 若傳入之pipeline仍不落定, 於該時間後以不帶原因之abort使guard落定(原因不寫入reason, 不取代先出錯之一端)
            clearTimeout(timerTotal)
            clearTimeout(timerStall)
            if (fallbackMs !== undefined && !ac.signal.aborted) {
                clearTimeout(timerFb)
                timerFb = setTimeout(() => {
                    if (ctx.trace && !ac.signal.aborted) {
                        ctx.trace('abort', { n, why: 'fallback' })
                    }
                    ac.abort()
                }, fallbackMs)
            }
        },
        close: () => {
            clearTimeout(timerTotal)
            clearTimeout(timerStall)
            clearTimeout(timerFb)
            if (!ac.signal.aborted) {
                if (ctx.trace) {
                    ctx.trace('abort', { n, why: 'close' })
                }
                ac.abort()
            }
        },
    }
}


//tagErr, 整理請求過程之錯誤: 計時器中止的以中止原因為準, 非本函數定義之錯誤視為網路錯誤
function tagErr(ctx, err, req, step) {
    let e = req.reason() || err
    if (!isOwnErr(e)) {
        e = mkErr('E_NETWORK', describeNet(e, ctx.mk), { cause: causeOf(e, ctx.mk) }) //cause不附原錯誤(其message、path、input帶出路徑與網址), 改附固定詞彙加錯誤碼之Error
    }
    if (!e.step) {
        e.step = step
    }
    return e
}


//getExpected, 取得本次嘗試之期望值; 期望值為函數時每次嘗試前呼叫, 以整體截止時間為上限(逾時以signal通知該函數)
async function getExpected(ctx, attempt) {
    if (ctx.expFn === null) {
        return ctx.expStatic
    }
    let remain = remainMs(ctx, 'expected')
    let ac = new AbortController()
    let timer = null
    let errTimeout = mkErr('E_TIMEOUT_TOTAL', 'the total time budget (opt.totalMs) is used up while getting the expected value', { step: 'expected' })
    let pmTimeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            if (ctx.trace) {
                ctx.trace('timeout', { n: ctx.n, kind: 'total', where: 'expected', ms: ctx.totalMs })
            }
            ac.abort(errTimeout)
            reject(errTimeout)
        }, remain)
    })
    let v
    try {
        //以不帶接收者之方式呼叫(this不為內部脈絡), 呼叫端之函數不得取得或改寫內部狀態
        let fn = ctx.expFn
        let pmFn = Promise.resolve().then(() => {
            return fn({ attempt, signal: ac.signal })
        })
        v = await Promise.race([pmFn, pmTimeout])
    }
    catch (err) {
        if (err === errTimeout) {
            throw err
        }
        let retryable = false
        try {
            retryable = get(err, 'retryable') === true
        }
        catch (e) {}
        throw mkErr('E_EXPECTED', `the expected function failed: ${errMsg(err, ctx.mk)}`, { step: 'expected', retryable, cause: hide(ctx.mk, err) })
    }
    finally {
        clearTimeout(timer)
    }
    let r
    try {
        r = normExpected(v)
    }
    catch (err) {
        r = { err: `can not be read (${errMsg(err, ctx.mk)})` }
    }
    if (r.err) {
        throw mkErr('E_EXPECTED', `the expected function returned an invalid value: ${r.err}`, { step: 'expected' })
    }
    return r
}


//hashFile, 讀檔計算SHA-256與大小, 至多ms毫秒(逾時拋E_TIMEOUT_TOTAL, 並銷毀讀取串流)
async function hashFile(ctx, fp, ms, step) {
    let rs = null
    let timer = null
    try {
        let pmRead = (async () => {
            let hash = ctx.crypto.createHash('sha256')
            let size = 0
            rs = ctx.fs.createReadStream(fp)
            for await (let chunk of rs) {
                size += chunk.length
                hash.update(chunk)
            }
            return { sha256: hash.digest('hex'), size }
        })()
        let pmTimeout = new Promise((resolve, reject) => {
            timer = setTimeout(() => {
                if (ctx.trace) {
                    ctx.trace('timeout', { n: ctx.n, kind: 'total', where: 'read', ms: Math.max(ms, 1) })
                }
                reject(mkErr('E_TIMEOUT_TOTAL', 'reading the file did not finish within the time budget', { step }))
            }, Math.max(ms, 1))
        })
        return await Promise.race([pmRead, pmTimeout])
    }
    finally {
        clearTimeout(timer)
        if (rs !== null) {
            try {
                rs.destroy()
            }
            catch (err) {}
        }
    }
}


//matchFile, 檔案內容是否即為期望值(大小與SHA-256皆相符), 相符回傳其大小; 不存在、不符、讀取失敗或逾ms毫秒皆回傳-1
async function matchFile(ctx, fp, exp, ms) {
    try {
        let st = ctx.fs.statSync(fp)
        if (!st.isFile()) {
            return -1
        }
        if (exp.size !== null && st.size !== exp.size) {
            return -1
        }
        let r = await hashFile(ctx, fp, ms, 'verify')
        if (r.sha256 !== exp.sha256 || (exp.size !== null && r.size !== exp.size)) {
            return -1
        }
        return r.size
    }
    catch (err) {
        return -1
    }
}


//idOfFd, 本次所開之暫存檔之識別鍵(供就位前依路徑改權限時確認仍為本次建立者), 取不到為null
function idOfFd(ctx, fd) {
    try {
        return fileId(ctx.fs.fstatSync(fd, { bigint: true }))
    }
    catch (err) {
        return null
    }
}


//fetchToTemp, 串流下載至暫存檔並同時計算SHA-256與大小, 再重讀暫存檔核對, 相符才回傳, 不符拋錯(暫存檔由呼叫端清除)
//tmp為{ fp, owned, mode, id }: mode為沿用之權限位元(無者null), id為暫存檔之識別鍵; 暫存檔由本次以排他方式建立成功後owned為true(之後須由本次清除); 建立失敗(含同名檔已存在)者不屬於本次, 不得刪除
async function fetchToTemp(ctx, exp, tmp) {
    let step = 'request'
    let req = openReq(ctx, step)
    let ws = null
    let side = '' //最先出錯之一端: 'src'(網路)或'ws'(寫檔)
    let errWs = null
    let res = null
    let pmFetch = null
    let bodyTaken = false //回應本體是否已交給串流(之後由串流之銷毀負責取消)
    let closeWaited = false //是否已等過寫入串流關閉而未關閉(失敗清理不重複等待)
    try {

        //fetch, 放棄等待後才落定之回應(傳入之fetch不響應中止時)由finally取消其本體; 以不帶接收者之方式呼叫(this不為內部脈絡)
        let fnFetch = ctx.fetch
        pmFetch = Promise.resolve().then(() => {
            return fnFetch(ctx.urlIn, { signal: req.signal })
        })
        res = await req.guard(pmFetch)
        noteUrl(ctx.mk, res)
        req.touch('headers')
        let isOk = get(res, 'ok')
        if (ctx.trace) {
            ctx.trace('headers', { n: ctx.n, ok: !!isOk, status: statusOf(res) })
        }
        if (!isOk) {
            let status = get(res, 'status')
            let statusText = get(res, 'statusText', '') || ''
            dropBody(res)
            throw mkErr('E_HTTP', `HTTP ${hide(ctx.mk, `${status} ${statusText}`)}`.trim(), { status, step })
        }

        //回應宣告之大小與期望不同(且未經內容編碼與分塊傳輸)即不必下載, 常見於期望值與檔案因快取而不同步
        //  content-encoding(gzip等)時fetch自動解壓而標頭為壓縮後大小, transfer-encoding存在時依RFC須忽略content-length, 兩者皆不核對
        if (exp.size !== null) {
            let cl = res.headers.get('content-length')
            let ce = res.headers.get('content-encoding')
            let te = res.headers.get('transfer-encoding')
            if (isestr(cl) && /^\d+$/.test(cl.trim()) && (!isestr(ce) || ce.trim().toLowerCase() === 'identity') && !isestr(te) && Number(cl.trim()) !== exp.size) {
                dropBody(res)
                throw mkErr('E_SIZE_MISMATCH', 'size mismatch: the size announced by the server differs from expected.size', { step: 'verify', actual: { sha256: null, size: Number(cl.trim()) } })
            }
        }

        //暫存檔, 以排他方式(wx)同步建立: 建立成功才屬於本次; 同名檔已存在(EEXIST)或其他開檔失敗皆非本次建立之檔, 不得刪除
        step = 'download'
        let fd = null
        try {
            tmp.mode = modeToKeep(ctx.fpAbs, { fs: ctx.fs, path: { sep: ctx.win32 ? '\\' : '/' }, followLink: true }) //取代既有檔時沿用其權限位元(R-FS-ATOMIC-05); 讀不到狀態者失敗, 不以預設之較寬權限就位
            fd = tmp.mode === null ? ctx.fs.openSync(tmp.fp, 'wx') : ctx.fs.openSync(tmp.fp, 'wx', tmp.mode | 0o400) //另帶擁有者之讀取位元, 供重讀核對, 就位前才去除
        }
        catch (err) {
            dropBody(res)
            let msg = codeOf(err) === 'EEXIST' ? 'the temporary file already exists and does not belong to this call' : `can not create the temporary file: ${errMsg(err, ctx.mk)}`
            throw mkErr('E_FS', msg, { step, cause: causeOf(err, ctx.mk) })
        }
        tmp.owned = true
        if (tmp.mode !== null) {
            setFdMode(fd, tmp.mode | 0o400, ctx.fs) //補回建立時被umask拿掉之位元
            tmp.id = idOfFd(ctx, fd)
        }
        if (ctx.trace) {
            ctx.trace('temp', { n: ctx.n, act: 'create', ok: true })
        }
        try {
            ws = watchClose(ctx.fs.createWriteStream(tmp.fp, { fd }))
        }
        catch (err) {
            let noteClose = ''
            try {
                ctx.fs.closeSync(fd)
            }
            catch (e) {
                noteClose = `; closing its descriptor also failed: ${errMsg(e, ctx.mk)}`
            }
            dropBody(res)
            throw mkErr('E_FS', `can not write the temporary file: ${errMsg(err, ctx.mk)}${noteClose}`, { step, cause: causeOf(err, ctx.mk) })
        }

        //錯誤之歸屬: pipeline因一端出錯而銷毀其他端時, 其他端亦以同一錯誤emit error, 故以最先出錯之一端判定(寫入端最先者為磁碟錯誤, 不論有無syscall)
        //  最先出錯後即停止停滯與整體計時(其後關閉較慢時, 晚到之計時中止不得取代先出錯之一端), 若傳入之pipeline仍不落定則5秒後使guard落定
        ws.on('error', (err) => {
            if (side === '') {
                side = 'ws'
                errWs = err
                req.stop(5000)
            }
        })

        //串流寫入暫存檔並計算雜湊, 超過期望大小即中止, 不讓異常回應寫滿磁碟
        let hash = ctx.crypto.createHash('sha256')
        let size = 0
        let cap = exp.size
        let src = null
        if (res.body) {
            try {
                src = ctx.Readable.fromWeb(res.body)
            }
            catch (err) {
                //回應本體不是WHATWG ReadableStream(如傳入之fetch回傳Node之Readable本體): 確定性之介面不相容, 不是暫時性之網路錯誤, 不重試(本體由finally取消)
                throw mkErr('E_ARG', `opt.fetch must return a Response whose body is a WHATWG ReadableStream: ${errMsg(err, ctx.mk)}`, { step, cause: causeOf(err, ctx.mk) })
            }
            bodyTaken = true
        }
        else {
            src = ctx.Readable.from([])
        }
        src.on('error', () => {
            if (side === '') {
                side = 'src'
                req.stop(5000)
            }
        })
        let check = async function* (source) {
            for await (let chunk of source) {
                size += chunk.length
                if (cap !== null && size > cap) {
                    throw mkErr('E_SIZE_MISMATCH', 'size mismatch: received more than expected.size', { step: 'verify', actual: { sha256: null, size: null } })
                }
                hash.update(chunk)
                if (ctx.trace) {
                    ctx.trace('data', { n: ctx.n, bytes: size })
                }
                req.touch('data')
                yield chunk
            }
        }

        //pipeline帶入signal: 停滯或整體時間用盡時連同寫入端(含本文已讀完後等待寫出與關閉的階段)一併中止; guard使不響應中止之傳入串流亦不致懸置
        let fnPipeline = ctx.pipeline
        await req.guard(fnPipeline(src, check, ws, { signal: req.signal }))
        req.stop()

        //等檔案控制代碼關閉(R-FS-STREAM-DONE-01), 才能重讀與更名
        if (!(await waitClose(ws))) {
            closeWaited = true
            throw mkErr('E_FS', 'the temporary file was not closed within 5s', { step })
        }

        //verify
        let sha256 = hash.digest('hex')
        let actual = { sha256, size }
        if (ctx.trace) {
            ctx.trace('verify', { n: ctx.n, phase: 'stream', size, sizeOk: cap === null || size === cap, hashOk: sha256 === exp.sha256 })
        }
        if (cap !== null && size !== cap) {
            throw mkErr('E_SIZE_MISMATCH', 'size mismatch: the received size differs from expected.size', { step: 'verify', actual })
        }
        if (sha256 !== exp.sha256) {
            throw mkErr('E_HASH_MISMATCH', 'sha256 mismatch: the received content does not match expected.sha256', { step: 'verify', actual })
        }

        //重讀暫存檔核對: 寫入後至此暫存檔被改動(防毒處置、同資料夾之其他寫入者)即失敗而不更名
        step = 'verify'
        let disk = null
        try {
            disk = await hashFile(ctx, tmp.fp, remainMs(ctx, step), step)
        }
        catch (err) {
            if (isOwnErr(err)) {
                throw err
            }
            throw mkErr('E_FS', `can not read back the temporary file: ${errMsg(err, ctx.mk)}`, { step, cause: causeOf(err, ctx.mk) })
        }
        if (ctx.trace) {
            ctx.trace('verify', { n: ctx.n, phase: 'disk', size: disk.size, sizeOk: disk.size === size, hashOk: disk.sha256 === sha256 })
        }
        if (disk.sha256 !== sha256 || disk.size !== size) {
            throw mkErr('E_HASH_MISMATCH', 'the temporary file changed after it was written (the content on disk differs from the received one)', { step, actual: disk })
        }

        return actual
    }
    catch (err) {

        //bWs, 最先出錯者是否為寫入端, 先於銷毀判定: 銷毀可使寫入流同步再發出錯誤, 不得取代真正之原因
        let bWs = side === 'ws'

        //確保暫存檔之檔案控制代碼已關閉, 呼叫端才能刪除
        if (ws !== null && !ws.closed) {
            destroyStream(ws)
            if (!closeWaited) {
                await waitClose(ws)
            }
        }

        if (req.reason() === null && !isOwnErr(err) && bWs) {
            throw mkErr('E_FS', `can not write the temporary file: ${errMsg(errWs, ctx.mk)}`, { step: 'download', cause: causeOf(errWs, ctx.mk) })
        }
        throw tagErr(ctx, err, req, step)
    }
    finally {
        req.close()
        if (res === null && pmFetch !== null) {
            pmFetch.then(dropBody, () => {})
        }
        else if (res !== null && !bodyTaken) {
            dropBody(res) //已收到回應但本體未交給串流(失敗於交出之前): 取消之, 不依賴傳入之fetch響應中止
        }
    }
}


//renameFinal, 暫存檔經驗證後更名為正式檔名(覆蓋舊檔), 回傳是否由本次更名; Windows下剛寫入之執行檔偶遭防毒掃描占用而更名失敗, 故有界重試;
//更名失敗但正式檔名已是期望內容(他方已完成同一下載)視為成功(回傳false, 暫存檔仍屬本次)
async function renameFinal(ctx, fpTmp, exp) {
    let lastErr = null
    for (let i = 1; i <= ctx.renameAttempts; i++) {
        try {
            ctx.fs.renameSync(fpTmp, ctx.fpAbs)
            if (ctx.trace) {
                ctx.trace('rename', { n: ctx.n, i, ok: true })
            }
            return true
        }
        catch (err) {
            lastErr = err
            if (ctx.trace) {
                ctx.trace('rename', { n: ctx.n, i, ok: false })
            }
            if (await matchFile(ctx, ctx.fpAbs, exp, ctx.stallMs) >= 0) {
                return false
            }
            if (!codesBusy.includes(codeOf(lastErr))) {
                break
            }
            if (i < ctx.renameAttempts) {
                await sleep(Math.min(ctx.retryDelayMs, 200) * i)
            }
        }
    }
    throw mkErr('E_RENAME', `the verified temporary file can not be renamed to the output path: ${errMsg(lastErr, ctx.mk)}`, { step: 'rename', cause: causeOf(lastErr, ctx.mk) })
}


//removeTemp, 刪除暫存檔(已不存在視為成功), 暫時性占用重試, 回傳最後的錯誤(成功回傳null), 由呼叫端如實呈現
//檔案以unlinkSync刪除(R-FS-RESULT-01規則3)
async function removeTemp(ctx, fpTmp) {
    let lastErr = null
    for (let i = 1; i <= 3; i++) {
        try {
            ctx.fs.unlinkSync(fpTmp)
            return null
        }
        catch (err) {
            if (codeOf(err) === 'ENOENT') {
                return null
            }
            lastErr = err
            if (!codesBusy.includes(codeOf(err))) {
                break
            }
            if (i < 3) {
                await sleep(Math.min(ctx.retryDelayMs, 200) * i)
            }
        }
    }
    return lastErr === null ? new Error('unknown error') : lastErr
}


//attemptOnce, 一次完整嘗試: 取期望值, 下載至暫存檔並驗證, 更名; 不論成敗皆清本次之暫存檔, 正式檔名只在驗證通過後才以更名寫入
async function attemptOnce(ctx, attempt) {
    let exp = await getExpected(ctx, attempt)
    ctx.expLast = exp

    //正式檔已是期望內容時不下載; 既有檔無法讀取或讀取逾時者視為不符
    if (ctx.useSkipIfMatch) {
        let size = await matchFile(ctx, ctx.fpAbs, exp, remainMs(ctx, 'verify'))
        if (size >= 0) {
            if (ctx.trace) {
                ctx.trace('skip', { n: attempt, size })
            }
            return { sha256: exp.sha256, size, downloaded: false }
        }
    }

    //暫存檔名帶pid與亂數, 同程序或跨程序之並行下載各寫各的暫存檔; 以排他方式建立, 名稱碰撞時失敗而不覆寫
    //最末段超過255個UTF-8位元組者截短目標名之部分(同Safe系與原子寫入家族之暫存名, _tmpName之tmpNameOf; 排程第917項b輪), 仍以「.<pid>.<亂數>.part」結尾; 平台取ctx.win32(無全域process時亦可用), 截短後與目標名相同者再少保留一個字元(外審ws917b-sol#1、#3)
    let rnd = `${Math.random().toString(16).slice(2)}000000000000`.slice(0, 12)
    let tmp = {
        fp: tmpNameOf(ctx.fpAbs, `.${ctx.pid}.${rnd}.part`, ctx.win32),
        owned: false,
        mode: null,
        id: null,
    }
    let errMain = null
    let actual = null
    try {
        actual = await fetchToTemp(ctx, exp, tmp)
        if (tmp.mode !== null && (tmp.mode & 0o400) === 0) {
            applyMode(tmp.fp, tmp.mode, tmp.id, ctx.fs, tmp.mode | 0o400) //原檔沒有擁有者讀取位元者, 重讀核對完才去除
        }
        if (await renameFinal(ctx, tmp.fp, exp)) {
            tmp.owned = false //暫存檔已成為正式檔, 舊名稱不再屬於本次, 不得再依名稱刪除
        }
    }
    catch (err) {
        errMain = err
    }

    //清本次建立之暫存檔
    if (tmp.owned) {
        let errClean = await removeTemp(ctx, tmp.fp)
        if (ctx.trace) {
            ctx.trace('temp', { n: attempt, act: 'remove', ok: errClean === null })
        }
        if (errClean !== null) {
            ctx.leftovers.push({ fp: tmp.fp, error: causeOf(errClean, ctx.mk) }) //error不附原錯誤(其message、path帶出路徑), 位置見fp欄位
        }
    }

    if (errMain !== null) {
        throw errMain
    }
    return { sha256: actual.sha256, size: actual.size, downloaded: true }
}


//isRetryable, 暫時性錯誤(含快取不同步造成之雜湊/大小不符)才重試, 參數、磁碟、更名、其他4xx與時間用盡不重試
function isRetryable(err, ctx) {
    let code = get(err, 'code')
    if (code === 'E_NETWORK' || code === 'E_TIMEOUT') {
        return true
    }
    if (code === 'E_HASH_MISMATCH' || code === 'E_SIZE_MISMATCH') {
        return ctx.retryOnMismatch
    }
    if (code === 'E_HTTP') {
        let s = get(err, 'status')
        return (s >= 500 && s <= 599) || s === 408 || s === 429
    }
    if (code === 'E_EXPECTED') {
        return get(err, 'retryable') === true
    }
    return false
}


//codeStr, 觀察回調用: 取錯誤之code(字串, 否則null); 本函數自建之錯誤其code恆為字串
function codeStr(err) {
    let c = get(err, 'code')
    return typeof c === 'string' ? c : null
}


//hintOf, 依錯誤類別給可據以處置之建議
function hintOf(err, ctx) {
    let code = get(err, 'code')
    let status = get(err, 'status')
    if (code === 'E_HASH_MISMATCH' || code === 'E_SIZE_MISMATCH') {
        return `hint: the file on the server is not the expected one; a cache may serve an older or newer file for a few minutes after an update, or the content was altered in transit; retry later, check the expected value, proxy and antivirus`
    }
    if (code === 'E_EXPECTED') {
        return `hint: the expected value can not be obtained; check its source (e.g. the manifest) and retry`
    }
    if (code === 'E_HTTP') {
        if (status === 429) {
            return `hint: the server is limiting the request rate (HTTP 429), retry later`
        }
        if (status === 408) {
            return `hint: the server timed out waiting for the request (HTTP 408), retry later; check the network and proxy`
        }
        if (status >= 500 && status <= 599) {
            return `hint: the server has a temporary problem, retry later`
        }
        return `hint: the file does not exist at the url or access is denied, check the url`
    }
    if (code === 'E_NETWORK' || code === 'E_TIMEOUT') {
        return `hint: check the network and proxy, and retry later`
    }
    if (code === 'E_TIMEOUT_TOTAL') {
        return `hint: the connection is too slow for the total time budget(opt.totalMs), check the network or raise opt.totalMs`
    }
    if (code === 'E_FS') {
        return 'hint: check the free disk space and the write permission of the folder of the output file'
    }
    if (code === 'E_RENAME') {
        return 'hint: the output file may be in use or locked by antivirus, close the programs using it and retry'
    }
    return ''
}


//finalErr, 帶出哪一步失敗、預期與實際、建議、刪不掉之暫存檔
function finalErr(ctx, errLast, nAttempt, noteStop) {
    let code = get(errLast, 'code')
    let step = get(errLast, 'step') || 'unknown'
    let lines = [`failed to download (code ${code}, step ${step}, attempt ${nAttempt}): ${errMsg(errLast, ctx.mk)}`] //訊息不帶網址與檔案路徑(V20); 網址(只含來源與路徑)與檔案路徑見錯誤物件之url、fp欄位
    let hint = hintOf(errLast, ctx)
    if (hint) {
        lines.push(hint)
    }
    if (noteStop) {
        lines.push(noteStop)
    }
    if (step === 'share') {
        lines.push('note: the shared download is still in progress and may replace the output file later')
    }
    else {
        lines.push('note: the output file was not modified by this call')
    }
    for (let v of ctx.leftovers) {
        lines.push(`note: a temporary file could not be removed (${errMsg(v.error, ctx.mk)}), it is not a verified file, remove it manually (see leftovers)`)
    }
    let err = mkErr(code, maskUrl(lines.join('\n')), { //訊息內任何出現處之網址帳密皆遮蔽(含底層錯誤文字帶回之網址)
        step,
        attempts: nAttempt,
        url: ctx.urlShow,
        fp: ctx.fp,
        expected: ctx.expLast,
        actual: get(errLast, 'actual', null),
        leftovers: ctx.leftovers,
        cause: errLast,
    })
    let status = get(errLast, 'status')
    if (status !== undefined) {
        err.status = status
    }
    if (ctx.leftovers.length > 0) {
        err.cleanupError = ctx.leftovers[0].error
    }
    return err
}


//run, 依序嘗試至成功、不可重試之錯誤、次數用盡或整體時間不足以再等待
async function run(ctx) {
    ctx.deadline = now() + ctx.totalMs
    let errLast = null
    let nAttempt = 0
    let noteStop = ''
    for (let i = 1; i <= ctx.maxAttempts; i++) {
        nAttempt = i
        ctx.n = i
        if (ctx.trace) {
            ctx.trace('attempt', { n: i, max: ctx.maxAttempts })
        }
        try {
            let r = await attemptOnce(ctx, i)
            if (ctx.trace) {
                ctx.trace('settle', { ok: true, code: null, attempts: i })
            }
            return {
                fp: ctx.fp,
                sha256: r.sha256,
                size: r.size,
                attempts: i,
                downloaded: r.downloaded,
                leftovers: ctx.leftovers,
            }
        }
        catch (err) {
            errLast = err
        }
        if (!isRetryable(errLast, ctx)) {
            if (ctx.trace) {
                ctx.trace('stop', { n: i, why: 'fatal', code: codeStr(errLast) })
            }
            break
        }
        if (i >= ctx.maxAttempts) {
            if (ctx.trace) {
                ctx.trace('stop', { n: i, why: 'max', code: codeStr(errLast) })
            }
            break
        }
        let delay = ctx.retryDelayMs * i
        if (now() + delay >= ctx.deadline) {
            noteStop = 'retry stopped: waiting for the next attempt would exceed the total time budget (opt.totalMs)'
            if (ctx.trace) {
                ctx.trace('stop', { n: i, why: 'budget', code: codeStr(errLast) })
            }
            break
        }
        if (ctx.trace) {
            ctx.trace('retry', { n: i, ms: delay })
        }
        if (ctx.onRetry !== null) {
            try {
                let fnRetry = ctx.onRetry //不帶接收者呼叫(this不為內部脈絡)
                let r = fnRetry({ attempt: i, maxAttempts: ctx.maxAttempts, delayMs: delay, error: errLast })
                if (r && isfun(r.catch)) {
                    r.catch(() => {})
                }
            }
            catch (err) {}
        }
        await sleep(delay)
    }
    let errFinal = finalErr(ctx, errLast, nAttempt, noteStop)
    if (ctx.trace) {
        ctx.trace('settle', { ok: false, code: codeStr(errFinal), attempts: nAttempt })
    }
    throw errFinal
}


//takeFsMode, 取出選配之fs成員(fnsFsMode與constants)置入o.fs, 缺漏或讀取拋錯者略過
function takeFsMode(o) {
    for (let k of fnsFsMode) {
        try {
            let f = get(o.fsRaw, k)
            if (isfun(f)) {
                o.refs.push(f)
                o.fs[k] = f.bind(o.fsRaw)
            }
        }
        catch (err) {}
    }
    try {
        o.fs.constants = get(o.fsRaw, 'constants')
    }
    catch (err) {}
}


//buildCtx, 檢核參數並建立執行脈絡, 不通過者拋E_ARG; 呼叫端傳入之模組與函數於此取出並綁定, 之後不再讀取opt
function buildCtx(urlIn, fpOut, expected, opt) {
    let mk = { urls: typeof urlIn === 'string' ? [urlIn] : [], ss: null } //外來文字之遮罩(見hide)
    let bad = (msg, cause) => {
        let extra = { step: 'argument', attempts: 0 }
        if (cause !== undefined) {
            extra.cause = cause
        }
        return mkErr('E_ARG', msg, extra)
    }

    //check urlIn, fpOut, 須為原始字串(下載來源與輸出位置屬安全相關, 包裝字串new String無效, 不解包後接受; W-09、W-20), 其後之檢查、切分、請求、更名皆用同一個值
    if (typeof urlIn !== 'string' || urlIn === '') {
        throw bad(`invalid urlIn: must be a non-empty string`)
    }

    //平台, 決定路徑分隔符(Windows為/與\, 其他為/)與檔名限制
    let pid = 0
    let win32 = false
    try {
        pid = get(globalThis, 'process.pid', 0) || 0
        win32 = get(globalThis, 'process.platform') === 'win32'
    }
    catch (err) {}

    //check fpOut, 結尾為路徑分隔符者為資料夾, 非檔案路徑; 檔名不得為空、'.'、'..', Windows下檔名內不得有冒號(替代資料流或磁碟代號而無檔名)
    if (typeof fpOut !== 'string' || fpOut === '' || fpOut.includes('\0')) { //含NUL者無效(R-FS-INVALID-PATH-01)
        throw bad(`invalid fpOut: must be a non-empty file path without NUL that does not end with a path separator`)
    }
    //  受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath; 原自寫依平台之尾端判定, posix只判'/')不查狀態即拒收, 先於其他判定、請求與寫檔
    if (isProtectedFilePath(fpOut)) {
        throw bad(`invalid fpOut: must be a file path`)
    }
    let nameOut = splitPath(fpOut, win32).name
    if (nameOut === '' || nameOut === '.' || nameOut === '..') {
        throw bad(`invalid fpOut: must have a file name that is not empty, '.' or '..'`)
    }
    if (win32 && nameOut.includes(':')) {
        throw bad(`invalid fpOut: must have a file name that does not contain ':'`)
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態、建立與送出請求之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fpOut, 'fpOut')
    if (msgName) {
        throw bad(msgName)
    }

    //expected
    let expFn = null
    let expStatic = null
    if (isfun(expected)) {
        expFn = expected
    }
    else {
        let r
        try {
            r = normExpected(expected)
        }
        catch (err) {
            throw bad(`invalid expected: must be a readable value`, sanOf(err, mk)) //cause: 見sanOf
        }
        if (r.err) {
            throw bad(r.err)
        }
        expStatic = r
    }

    //opt, 讀取置於try內: opt本身或其屬性(含所傳模組之方法)不可讀(getter拋錯、已撤銷之Proxy)時以參數錯誤reject
    let o = {}
    o.refs = [] //所取出之原始方法(綁定前), 供共用判定: 同一模組物件於兩次呼叫間被換了方法者不共用
    let col = optVal.defer() //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①); 其後之鍵讀取拋錯而以參數錯誤回報時亦於回報前警告(同修前)
    try {

        //fs
        o.fsRaw = get(opt, 'fs')
        o.fs = {}
        for (let k of fnsFs) {
            let f = get(o.fsRaw, k)
            if (!isfun(f)) {
                throw bad(`invalid opt.fs: must be an object providing ${fnsFs.join(', ')}`)
            }
            o.refs.push(f)
            o.fs[k] = f.bind(o.fsRaw)
        }
        takeFsMode(o)

        //crypto
        o.cryptoRaw = get(opt, 'crypto')
        let createHash = get(o.cryptoRaw, 'createHash')
        if (!isfun(createHash)) {
            throw bad(`invalid opt.crypto: must be an object providing createHash`)
        }
        o.refs.push(createHash)
        o.crypto = { createHash: createHash.bind(o.cryptoRaw) }

        //Readable
        o.ReadableRaw = get(opt, 'Readable')
        let fromWeb = get(o.ReadableRaw, 'fromWeb')
        let from = get(o.ReadableRaw, 'from')
        if (!isfun(fromWeb) || !isfun(from)) {
            throw bad(`invalid opt.Readable: must be an object providing fromWeb and from`)
        }
        o.refs.push(fromWeb, from)
        o.Readable = { fromWeb: fromWeb.bind(o.ReadableRaw), from: from.bind(o.ReadableRaw) }

        //pipeline
        o.pipeline = get(opt, 'pipeline')
        if (!isfun(o.pipeline)) {
            throw bad(`invalid opt.pipeline: must be a function`)
        }

        //fetch, 未給(undefined或null)才用全域fetch, 給了卻不是函數者為參數錯誤(不靜默改用全域fetch)
        o.fetchRaw = get(opt, 'fetch')
        if (o.fetchRaw !== undefined && o.fetchRaw !== null && !isfun(o.fetchRaw)) {
            throw bad(`invalid opt.fetch: must be a function`)
        }
        o.maxAttempts = col.take(get(opt, 'maxAttempts', null), 3, RULE_MAX_ATTEMPTS)
        o.retryDelayMs = col.take(get(opt, 'retryDelayMs', null), 1000, RULE_RETRY_DELAY_MS)
        o.stallMs = col.take(get(opt, 'stallMs', null), 30000, RULE_STALL_MS)
        o.totalMs = col.take(get(opt, 'totalMs', null), 600000, RULE_TOTAL_MS)
        o.retryOnMismatch = get(opt, 'retryOnMismatch') //布林類opt: 非原始布林(含包裝布林new Boolean, W-20)視為未給, 改用預設(K3)
        o.useShare = get(opt, 'useShare')
        o.useSkipIfMatch = get(opt, 'useSkipIfMatch')
        o.onRetry = get(opt, 'onRetry')

        //trace, 觀察回調(opt.onTrace), 未給時為null; 置於其他選項之讀取之後, 使opt不可讀之既有失敗路徑不變
        o.trace = getTrace(opt)

        //opt之讀取皆已完成, 至多讀一次debug
        col.flush(opt)
    }
    catch (err) {
        col.flush(opt) //已收集之數值鍵警告(flush只讀debug、funLog, 讀取拋錯一律視為未給, 不外拋)
        if (isOwnErr(err)) {
            throw err
        }
        throw bad(`invalid opt: must be a readable object`, sanOf(err, mk)) //cause: 見sanOf
    }

    //fetch, 未給時於每次請求時取用全域fetch; 此時網址須可解析且為http或https(其餘為參數錯誤, 不視為可重試之網路錯誤)
    let fetchFn = null
    let fetchRaw = null
    if (isfun(o.fetchRaw)) {
        fetchFn = o.fetchRaw
        fetchRaw = o.fetchRaw
    }
    else if (isfun(globalThis.fetch)) {
        let u = null
        try {
            u = new URL(urlIn)
        }
        catch (err) {
            throw bad(`invalid urlIn: must be a valid url`, fsErrCause(err))
        }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
            throw bad('invalid urlIn: must be an http or https url when opt.fetch is not given')
        }
        if (u.username !== '' || u.password !== '') {
            throw bad(`invalid urlIn: must not contain credentials when opt.fetch is not given (give opt.fetch to handle authentication)`)
        }
        fetchFn = (u, init) => {
            return globalThis.fetch(u, init)
        }
    }
    else {
        throw bad(`fetch is not available, give opt.fetch or use Node.js 18 or later`)
    }

    return {
        urlIn,
        urlShow: maskDiagHttpUrl(urlIn, { keepPath: true }), //只留來源與路徑: 帳密、查詢與#片段(其內常含權杖)皆不交出
        mk,
        fp: fpOut,
        fpAbs: '',
        expFn,
        expStatic,
        expLast: expStatic,
        fsRaw: o.fsRaw,
        cryptoRaw: o.cryptoRaw,
        ReadableRaw: o.ReadableRaw,
        refs: o.refs,
        fs: o.fs,
        crypto: o.crypto,
        Readable: o.Readable,
        pipeline: o.pipeline,
        fetch: fetchFn,
        fetchRaw,
        maxAttempts: o.maxAttempts,
        retryDelayMs: o.retryDelayMs,
        stallMs: o.stallMs,
        totalMs: o.totalMs,
        renameAttempts: 5,
        retryOnMismatch: typeof o.retryOnMismatch === 'boolean' ? o.retryOnMismatch : true,
        useShare: typeof o.useShare === 'boolean' ? o.useShare : true,
        useSkipIfMatch: typeof o.useSkipIfMatch === 'boolean' ? o.useSkipIfMatch : false,
        onRetry: isfun(o.onRetry) ? o.onRetry : null,
        trace: o.trace,
        n: 0,
        pid,
        win32,
        leftovers: [],
        deadline: 0,
    }
}


//sameJob, 進行中之工作是否與本次呼叫同一工作, 才可共用: 同網址、同期望值、同一所傳入之模組與fetch、同樣之重試與略過設定
function sameJob(job, ctx) {
    if (job.urlIn !== ctx.urlIn || job.fsRaw !== ctx.fsRaw || job.fetchRaw !== ctx.fetchRaw) {
        return false
    }
    if (job.cryptoRaw !== ctx.cryptoRaw || job.ReadableRaw !== ctx.ReadableRaw || job.pipeline !== ctx.pipeline) {
        return false
    }
    if (job.refs.length !== ctx.refs.length || job.refs.some((f, i) => f !== ctx.refs[i])) {
        return false //同一模組物件但取出之方法不同(兩次呼叫之間被換了方法)
    }
    if (job.maxAttempts !== ctx.maxAttempts || job.retryOnMismatch !== ctx.retryOnMismatch || job.useSkipIfMatch !== ctx.useSkipIfMatch) {
        return false
    }
    if (job.expFn !== null || ctx.expFn !== null) {
        return job.expFn === ctx.expFn
    }
    return job.expStatic.sha256 === ctx.expStatic.sha256 && job.expStatic.size === ctx.expStatic.size
}


//joinJob, 加入進行中之同一工作: 結果與錯誤與該工作相同(同一物件), 惟以本次呼叫之totalMs為等待上限
function joinJob(job, ctx) {
    let timer = null
    let pmTimeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            if (ctx.trace) {
                ctx.trace('timeout', { n: 0, kind: 'total', where: 'share', ms: ctx.totalMs })
            }
            let e = mkErr('E_TIMEOUT_TOTAL', 'the total time budget (opt.totalMs) is used up while waiting for the shared download', { step: 'share' })
            reject(finalErr(ctx, e, 0, ''))
        }, ctx.totalMs)
    })
    let pm = Promise.race([job.pm, pmTimeout])
        .finally(() => {
            clearTimeout(timer)
        })
    if (ctx.trace) {
        //共用者自己的落定通知(先於呼叫端的續行): 另掛一條不改變pm之落定的分支, 兩個處理器皆不拋錯故不產生未處理之rejection
        pm.then((r) => {
            ctx.trace('settle', { ok: true, code: null, attempts: r.attempts })
        }, (err) => {
            let a = get(err, 'attempts')
            ctx.trace('settle', { ok: false, code: codeStr(err), attempts: typeof a === 'number' ? a : 0 })
        })
    }
    return pm
}


/**
 * 後端nodejs下載網址成為檔案並驗證完整性(SHA-256與大小), 可傳入fs與fetch
 *
 * 用於下載執行檔或二進位資產: 內容先串流寫入同資料夾之暫存檔`<fpOut之絕對路徑>.<pid>.<亂數>.part`(最末段超過255個UTF-8位元組者只保留fpOut之檔名部分之開頭(截去其後)至合計不超過255, 仍以`.<pid>.<亂數>.part`結尾, 截短後與fpOut之檔名相同者(不分大小寫)再少保留一個字元, 暫存檔不會是正式檔; 以排他方式同步建立, 不覆寫亦不刪除既有同名檔),同時計算SHA-256與大小(驗證fetch解碼content-encoding後之內容, fetch不支援之編碼則為原始內容), 與期望值相符且重讀暫存檔仍相符才更名為fpOut(覆蓋舊檔)。任何失敗路徑皆不在fpOut留下未驗證或不完整之檔, 舊檔原樣保留; 每次嘗試後清除本次建立之暫存檔, 刪不掉時如實回報(不稱已清除)。
 *
 * fpOut於呼叫當下即依當時之工作路徑解析為絕對路徑(其所在資料夾不存在時先建立; Windows之磁碟相對路徑如'C:a.bin'依該磁碟之目前資料夾), 之後之檔案操作皆用該絕對路徑; 回傳之fp為呼叫端所給之字串。fpOut以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01, 只依字面, 兩種分隔字元之解讀取聯集, 其他系統之名稱以反斜線結尾者亦拒收)不查狀態即拋E_ARG, message為'invalid fpOut: must be a file path'(先於其他判定、請求與寫檔); fpOut之檔名不得為空、'.'或'..'(E_ARG), Windows下檔名內不得有冒號(替代資料流, 或只有磁碟代號而無檔名, E_ARG); Windows以/與\為路徑分隔符, 其他系統只有/(反斜線為合法之檔名字元); 暫存檔名之長度依上述截短, 不因fpOut之檔名長而失敗; fpOut之檔名本身或整條路徑超過系統之限制者, 建立暫存檔或更名時失敗(E_FS或E_RENAME)。
 *
 * 期望值expected為物件{ sha256, size }(sha256為64碼十六進位、大小寫不拘, size為位元組數、選填, undefined或null視為未給), 或為函數(可為async), 於每次嘗試前呼叫並回傳該物件(供每次重取清單之用法), 函數收到{ attempt, signal }, signal於整體時間用盡時中止; 函數拋錯時錯誤代碼為E_EXPECTED, 所拋錯誤帶retryable為true者重試, 否則不重試。
 *
 * 給size時: 回應之content-length(未經內容編碼與分塊傳輸者)與size不符即不下載, 內容超過size即中止, 正常結束而短少亦失敗(E_SIZE_MISMATCH); 傳輸中斷造成之短少為E_NETWORK。
 *
 * 可重試之錯誤: 連線錯誤(E_NETWORK)、HTTP 5xx、408、429(E_HTTP)、停滯(E_TIMEOUT)、雜湊或大小不符(E_HASH_MISMATCH、E_SIZE_MISMATCH, opt.retryOnMismatch為false時不重試); 不可重試: 其他HTTP狀態、參數錯誤(E_ARG, 使用全域fetch時網址須為可解析之http或https)、磁碟錯誤(E_FS)、更名失敗(E_RENAME)、整體時間用盡(E_TIMEOUT_TOTAL)。第n次重試前等待retryDelayMs*n毫秒, 等待會超過整體時間上限時即停止。整體時間上限以單調時計(performance.now)計算, 約束取期望值、網路、寫入暫存檔與重讀核對階段(各等待點皆以此為上限, 不依賴fetch或串流是否響應中止); 驗證通過後之更名與清理不計入: 其退避另加至多約3秒, 更名失敗時比對fpOut內容之讀取每次至多stallMs。
 *
 * 更名失敗(EPERM、EBUSY、EACCES, Windows下常為防毒掃描占用)時最多共嘗試5次; 更名失敗但fpOut已是期望內容(他方已完成)視為成功。
 *
 * 取代既有檔時保留其權限位元(R-FS-ATOMIC-05, 只於非Windows; setuid、setgid、sticky不沿用): fpOut為連結者以所指之檔為準; fpOut不存在、為懸空連結, 或傳入之fs取不到mode者依系統預設。權限於暫存檔建立時即帶上, 不先寬後窄(原檔沒有擁有者讀取位元者, 暫存檔先帶該位元供重讀核對, 更名前才去除); 檔案系統不支援設定權限者照常下載; 讀不到fpOut之狀態者為E_FS而不下載。擁有者與其他屬性不沿用。opt.useSkipIfMatch為true而未下載者不變更權限。
 *
 * 同程序內對同一fpOut(以其絕對路徑判定, Windows不分大小寫)、同一網址、同一期望值(物件比對sha256與size, 函數比對是否同一函數)、同一opt.fs、opt.crypto、opt.Readable、opt.pipeline與opt.fetch、同樣之maxAttempts、retryOnMismatch與useSkipIfMatch之併發呼叫共用同一次下載, 共用者收到同一個結果物件或錯誤物件(其中fp為最先呼叫者所給之字串), 等待以各自之totalMs為上限(逾時者E_TIMEOUT_TOTAL, step為'share', 共用之下載續行且其後仍可能更新fpOut); 其餘選項(stallMs、retryDelayMs、onRetry)依最先呼叫者。不符上述條件者各自下載, 同一fpOut之期望值不同時以最後完成更名者為最終內容。opt.useShare為false時各自下載。
 *
 * 網址與請求: 未給opt.fetch而使用全域fetch時, 網址須為可解析之http或https且不得帶帳密(user:password@, E_ARG), 需要認證時請傳入自訂之opt.fetch; 錯誤物件之url只含來源(協定、主機與埠)與路徑，不含帳密、查詢參數與#片段(同maskDiagHttpUrl給keepPath: 無法解析之網址為'(invalid-url)', http、https以外者只有協定如'ftp:'); 傳入之函數與模組所拋值之文字(及其所附之cause)、回應之狀態文字, 其內之網址帳密與網址(含轉址後者)之查詢參數值以***取代, 主機與路徑照留, 不含應遮者為原值; opt.onRetry收到之error同此。傳入之opt.fetch須回傳本體(body)為WHATWG ReadableStream之Response(如undici之fetch), 回傳Node之Readable本體者不支援(E_ARG, step為download, 不重試); opt.fetch給了卻不是函數者為E_ARG(只有undefined或null才使用全域fetch)。傳入之函數(期望值函數、fetch、pipeline、onRetry)皆不帶接收者呼叫(this為undefined)。共用之下載以最先呼叫者之totalMs計時, totalMs較長之後到者亦收到該次下載因其totalMs用盡之失敗。本體寫完後等待暫存檔寫入串流關閉至多5秒(同時輪詢串流之closed屬性, 以emitClose:false建立而不發出close事件者亦可判定), 失敗清理時不重複等待; 該等待不受totalMs約束。
 *
 * 安全相關之參數(影響下載來源、校驗與輸出位置者: urlIn、fpOut、expected之sha256與size、opt.fetch與注入之fs、crypto、Readable、pipeline)給了而無效即E_ARG拒絕(fail-closed), 不改用預設; 包裝物件(new String、new Number、new Boolean)一律無效, 不解包後接受(檢查之值即使用之值); opt.retryOnMismatch、opt.useShare、opt.useSkipIfMatch之非原始布林(含包裝布林)視為未給而改用預設。size為非負安全整數, 或十進位整數字串(前後空白可); 小數、指數、十六進位、帶正負號、超過安全整數之字串為E_ARG。本函數自建之錯誤以身分判定(傳入元件所拋值即使帶同名code, 亦不視為本函數之錯誤: 傳入fs之getter拋出者為E_ARG, 傳入fetch拋出者為E_NETWORK, 先出錯之寫入端為E_FS)。錯誤訊息一律不帶網址、檔案路徑、期望值與實際值(V20), Node原生錯誤(如ENOENT、EPERM)與網路錯誤之訊息帶出路徑、網址或主機, 改為固定詞彙加錯誤碼(如'operation failed (code ENOENT)'、'TypeError: fetch failed (code ECONNREFUSED)'), cause亦為只含固定詞彙與錯誤碼之Error(不保留原錯誤之path、input、cause鏈); 網址(只含來源與路徑)、路徑與期望值、實際值、刪不掉之暫存檔位置見錯誤物件之url、fp、expected、actual、leftovers欄位。
 *
 * Windows上，fpOut之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject帶code為'E_ARG'之Error，訊息為'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpOut: must be a file path'，上層資料夾名之訊息為'invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限(依執行平台判定)。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpOut: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDownloadFileVerify.test.mjs Github}
 * @memberOf wsemi
 * @param {String} urlIn 輸入下載網址字串
 * @param {String} fpOut 輸入儲存檔案路徑字串, 所在資料夾不存在時自動建立
 * @param {Object|Function} expected 輸入期望值物件{ sha256, size }, 或回傳該物件之函數(可為async, 每次嘗試前呼叫, 收到{ attempt, signal })
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt非一般物件(陣列、函數、類別實例等)者視為未給任何鍵(同{}，R-FS-DEPS-01規則7)，不可讀(已撤銷之Proxy、鍵之存取器拋錯)者維持以固定訊息回報opt須可讀
 * @param {Object} opt.fs 輸入fs，Core不自行匯入須由呼叫端注入(對外函數fsDownloadFileVerify預設傳入Node內建，給undefined視為未給而取預設)，須有mkdirSync、realpathSync、openSync、closeSync、createWriteStream、createReadStream、renameSync、unlinkSync、statSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject E_ARG(不下載)
 * @param {Object} opt.crypto 輸入crypto，須有createHash；缺漏同opt.fs，reject E_ARG
 * @param {Function} opt.Readable 輸入stream之Readable，須有fromWeb、from；缺漏同opt.fs，reject E_ARG
 * @param {Function} opt.pipeline 輸入stream/promises之pipeline，須為函數；缺漏同opt.fs，reject E_ARG
 * @param {Function} [opt.fetch=null] 輸入fetch函數，未給時於每次請求時取用全域fetch，預設null
 * @param {Integer} [opt.maxAttempts=3] 輸入最多嘗試次數，有效整數且為1至4294967295(可為數字字串)，非預期之輸入(0、負數、小數、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設3
 * @param {Number} [opt.retryDelayMs=1000] 輸入重試間隔基數毫秒，第n次重試前等待retryDelayMs*n，亦為更名與刪除暫存檔重試間隔之基數(上限200)，有效數字且為0至2147483647(計時器上限)(可帶小數、數字字串)，非預期之輸入(負數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設，不報錯、不夾至上限，預設1000
 * @param {Number} [opt.stallMs=30000] 輸入連續沒收到資料(含等待回應標頭)視為停滯之毫秒數，有效數字且大於0至2147483647(計時器上限)(可帶小數、數字字串)，非預期之輸入(0、負數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設，不報錯、不夾至上限，預設30000
 * @param {Number} [opt.totalMs=600000] 輸入整體時間上限毫秒數，規則同stallMs，預設600000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.maxAttempts、opt.retryDelayMs、opt.stallMs、opt.totalMs為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Boolean} [opt.retryOnMismatch=true] 輸入雜湊或大小不符時是否重試，預設true
 * @param {Boolean} [opt.useShare=true] 輸入同程序內併發呼叫是否共用同一次下載，預設true
 * @param {Boolean} [opt.useSkipIfMatch=false] 輸入每次嘗試取得期望值後，fpOut已是期望內容時是否不下載直接成功(回傳downloaded為false)，既有檔無法讀取視為不符，預設false
 * @param {Function} [opt.onRetry=null] 輸入重試前之通知函數，收到{ attempt, maxAttempts, delayMs, error }，其拋錯或回傳之rejection皆忽略，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，與給使用者之進度通知opt.onRetry是兩回事(互不影響)；n為由1起算之嘗試序號(共用等待者與參數通過後之準備失敗為0)；type為'attempt'時為第n次嘗試開始(含n、max為maxAttempts)，'skip'時為opt.useSkipIfMatch成立而fpOut已是期望內容故不下載(含n、size)，'request'時為即將送出請求且整體時限計時器與停滯計時器已設定(含n、stallMs、remainMs為整體時限剩餘毫秒數)，'touch'時為停滯計時器剛重設(自此起連續stallMs沒有資料即停滯；含n、from為'request'|'headers'|'data'、ms為stallMs)，'headers'時為回應標頭已到(含n、ok、status為數字或null)，'data'時為本體又收到一塊資料(含n、bytes為本次嘗試累計位元組數；其後隨即重設停滯計時器)，'temp'時為暫存檔建立(act為'create')或清除(act為'remove'；含n、act、ok為是否成功)，'verify'時為校驗結果(phase為'stream'代表本體讀完之大小與SHA-256比對、'disk'代表重讀暫存檔核對；含n、phase、size、sizeOk、hashOk，皆為布林或數字，不含雜湊內容)，'rename'時為第i次更名嘗試(含n、i、ok)，'timeout'時為時限計時器觸發(kind為'stall'代表停滯、'total'代表整體時限；where為'request'代表請求階段之計時器、'expected'代表取期望值階段、'read'代表重讀檔案比對階段、'share'代表共用等待者逾時、'budget'代表檢查時整體時限已用盡；含n、kind、where、ms)，'abort'時為請求之中止實際執行(why為中止原因代碼'E_TIMEOUT'|'E_TIMEOUT_TOTAL'、'fallback'代表一端先出錯後5秒仍未落定而放手、'close'代表本次嘗試結束時釋放未讀完之本體與連線；含n、why)，'retry'時為第n次嘗試失敗而即將等待ms毫秒後重試(含n、ms；與opt.onRetry同一時點但不論有無給onRetry皆通知)，'stop'時為不再重試(why為'fatal'代表不可重試之錯誤、'max'代表次數用盡、'budget'代表等待會超過整體時限；含n、why、code為該錯誤代碼)，'share'時為同程序共用之登記(act為'own'代表本次為進行中之工作、'join'代表加入進行中之同一工作、'off'代表opt.useShare為false而各自下載；含act)，'settle'時為本次呼叫即將resolve(ok為true)或reject(含ok、code為錯誤代碼或null、attempts)；入口之參數錯誤(E_ARG)不通知任何事件；事件皆於resolve或reject之前通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響下載，預設null
 * @returns {Promise} 回傳Promise，resolve回傳結果物件{ fp, sha256, size, attempts, downloaded, leftovers }，sha256為小寫，leftovers為先前嘗試刪不掉之暫存檔陣列[{ fp, error }]；reject回傳Error物件，其code為'E_ARG'、'E_EXPECTED'、'E_HTTP'、'E_NETWORK'、'E_TIMEOUT'、'E_TIMEOUT_TOTAL'、'E_SIZE_MISMATCH'、'E_HASH_MISMATCH'、'E_FS'、'E_RENAME'之一，另帶step('argument'、'prepare'、'expected'、'request'、'download'、'verify'、'rename'、'share')、attempts(已嘗試次數，參數錯誤、建立資料夾錯誤與共用等待逾時為0)；E_ARG以外另帶url、fp、expected(最後使用之期望值)、actual(已計算之實際值或null)、leftovers、cleanupError(有刪不掉之暫存檔時為第一個之錯誤)、status(HTTP錯誤時)、cause，message含失敗步驟、失敗原因、建議與是否有刪不掉之暫存檔(不含網址、路徑、期望值與實際值，見上);E_ARG(入口之參數錯誤)只另帶cause(有時); 下載途中之E_ARG(回應本體不是WHATWG ReadableStream)與其他代碼同帶上述欄位
 * @example
 * //need test in nodejs
 *
 * //see fsDownloadFileVerify
 *
 */
async function fsDownloadFileVerifyCore(urlIn, fpOut, expected, opt = {}) {

    //opt, 可讀而非一般物件(陣列、函數、類別實例等)者各鍵視為未給(R-FS-DEPS-01規則7); 不可讀者由buildCtx回報
    opt = fsOptOrNone(opt)

    //ctx
    let ctx = null
    try {
        ctx = buildCtx(urlIn, fpOut, expected, opt)
    }
    catch (err) {
        return Promise.reject(err)
    }

    //mkdir, realpath: 於入口同步完成, 以呼叫當下之工作路徑固定正式檔之絕對路徑(之後await期間工作路徑改變不影響)
    //資料夾已存在者不呼叫mkdirSync(Windows下對磁碟根'C:\'以recursive建立會拋EPERM)
    let { fd, name } = splitPath(ctx.fp, ctx.win32)
    try {
        if (fd !== '') {
            let isDir = false
            try {
                isDir = ctx.fs.statSync(fd).isDirectory()
            }
            catch (err) {}
            if (!isDir) {
                ctx.fs.mkdirSync(fd, { recursive: true })
            }
        }
        let real = ctx.fs.realpathSync(fd === '' ? '.' : fd)
        if (!isestr(real)) {
            throw new Error(`realpathSync returned a non-string`)
        }
        //realpath結尾已有分隔符(根目錄)則不再補; 分隔符依平台(其他系統之反斜線為資料夾名稱的一部分, 不是分隔符)
        ctx.fpAbs = (ctx.win32 ? /[\\/]$/ : /\/$/).test(real) ? `${real}${name}` : `${real}${ctx.win32 ? '\\' : '/'}${name}`
    }
    catch (err) {
        let e = mkErr('E_FS', `can not prepare the output folder: ${errMsg(err, ctx.mk)}`, { step: 'prepare', attempts: 0, cause: causeOf(err, ctx.mk) })
        let errFinal = finalErr(ctx, e, 0, '')
        if (ctx.trace) {
            ctx.trace('settle', { ok: false, code: codeStr(errFinal), attempts: 0 })
        }
        return Promise.reject(errFinal)
    }

    //useShare
    if (!ctx.useShare) {
        if (ctx.trace) {
            ctx.trace('share', { act: 'off' })
        }
        return run(ctx)
    }
    let key = ctx.win32 ? ctx.fpAbs.toLowerCase() : ctx.fpAbs
    let jobs = _inflight.get(key)
    if (jobs === undefined) {
        jobs = []
        _inflight.set(key, jobs)
    }
    let cur = jobs.find((job) => {
        return sameJob(job, ctx)
    })
    if (cur !== undefined) {
        if (ctx.trace) {
            ctx.trace('share', { act: 'join' })
        }
        return joinJob(cur, ctx)
    }
    if (ctx.trace) {
        ctx.trace('share', { act: 'own' })
    }
    let job = {
        urlIn: ctx.urlIn,
        expFn: ctx.expFn,
        expStatic: ctx.expStatic,
        fsRaw: ctx.fsRaw,
        cryptoRaw: ctx.cryptoRaw,
        ReadableRaw: ctx.ReadableRaw,
        refs: ctx.refs,
        pipeline: ctx.pipeline,
        fetchRaw: ctx.fetchRaw,
        maxAttempts: ctx.maxAttempts,
        retryOnMismatch: ctx.retryOnMismatch,
        useSkipIfMatch: ctx.useSkipIfMatch,
        pm: null,
    }
    job.pm = run(ctx)
        .finally(() => {
            let l = _inflight.get(key)
            if (l !== undefined) {
                let i = l.indexOf(job)
                if (i >= 0) {
                    l.splice(i, 1)
                }
                if (l.length === 0) {
                    _inflight.delete(key)
                }
            }
        })
    jobs.push(job)
    return job.pm
}


export default fsDownloadFileVerifyCore
