import get from 'lodash-es/get.js'
import iseint from './iseint.mjs'
import getOptReader from './getOptReader.mjs'
import getTrace from './getTrace.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { rePipe, isMissing, statOrNull, isRedirectDir, isProtectedPath, isProtectedFilePath, rmTree } from './_fsLink.mjs'


//fs之Safe系(fsCopyFileSafeCore、fsRenameFileSafeCore、fsCopyFolderSafeCore、fsRenameFolderSafeCore、fsDeleteFileSafeCore、fsDeleteFolderSafeCore)共用之占用類重試、暫存名、opt讀取、目標種類、刪除與清除、資料夾就位, 內部共用不對外(R-FS-SAFE-01)
//  占用類錯誤碼、重試間隔、暫存名、retries之讀取亦為fsWriteTextAtomicCore(R-FS-ATOMIC-01規則2)所用, 單一實作: 占用類錯誤碼EPERM、EBUSY、EACCES(資料夾之刪除另含ENOTEMPTY)才重試, 間隔依序50、100、150…毫秒(Atomics.wait同步阻塞); 非占用類錯誤立即停止; 重試用盡即失敗, 不退回就地覆寫(fsWriteTextAtomicCore之opt.fallbackOverwrite為其呼叫端之選擇)


//BUSY_CODES, 占用類錯誤碼: Windows下目標檔被任何行程開著(即使只讀), 或資料夾內有檔被開著時, rename暫時失敗; 被開著之檔(持有者不共用刪除)之unlinkSync回EBUSY、rmSync回EPERM
let BUSY_CODES = ['EPERM', 'EBUSY', 'EACCES']


//BUSY_CODES_DIR, 資料夾之刪除之可重試碼: 占用類另含ENOTEMPTY(遞迴刪除中他方於其內新增項目, 或Windows之刪除待決項目使資料夾暫時非空); 資料夾之刪除(fsDeleteFolderSafeCore)與清除(removeOwned)共用
let BUSY_CODES_DIR = [...BUSY_CODES, 'ENOTEMPTY']


//固定訊息(不帶路徑): 刪除之標的種類不合(同fsDeleteFileCore、fsDeleteFolderCore)
let MSG_DEL_FILE = 'invalid fp: must be a file or not exist'
let MSG_DEL_DIR = 'invalid fd: must be a folder or not exist'


//codeOf, 取錯誤碼字串, 讀取不可靠之錯誤值(null、無原型物件、已撤銷之Proxy)不拋錯, 無碼為''
function codeOf(err) {
    let c = ''
    try {
        c = err.code
    }
    catch (e) {}
    return typeof c === 'string' ? c : ''
}


//sleepSync, 同步小睡(Atomics.wait, 不佔CPU)
function sleepSync(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}


//retryBusy, 執行op(n)(n為由1起算之嘗試序號), 遇可重試碼(codes, 預設BUSY_CODES)之錯誤重試至多retries次(第n次嘗試前等待50*(n-1)毫秒), 其餘錯誤立即停止; 成功回傳undefined, 失敗拋出最後一次之錯誤(原值)
//  占用類之重試規則之單一擁有者: Safe系6個Core與fsWriteTextAtomicCore(R-FS-ATOMIC-01規則2)皆經此, 不各寫一份
//  trace事件: 每次嘗試前'attempt'{ step, n }, 每次等待前'retry'{ step, n, ms, code }(n為即將進行之嘗試序號, code為上次錯誤碼); 未給step者(fsWriteTextAtomicCore)事件不帶step欄位, 為{ n }、{ n, ms, code }
function retryBusy(op, { retries, trace, step, codes = BUSY_CODES }) {
    let withStep = step !== undefined
    let errLast = null
    for (let n = 1; n <= retries + 1; n++) {
        if (n > 1) {
            let ms = 50 * (n - 1)
            if (trace) {
                let code = codeOf(errLast)
                trace('retry', withStep ? { step, n, ms, code } : { n, ms, code })
            }
            sleepSync(ms)
        }
        if (trace) {
            trace('attempt', withStep ? { step, n } : { n })
        }
        try {
            op(n)
            return
        }
        catch (err) {
            errLast = err
            if (!codes.includes(codeOf(err))) {
                break
            }
        }
    }
    throw errLast
}


//trimSep, 去除路徑尾端之分隔字元(資料夾之暫存名與更名以去除後之路徑為準, 否則暫存名會落在目標之內); 分隔字元依path.sep(反斜線者'/'與'\'皆是, 其餘只有'/': posix之反斜線為合法之檔名字元), 取不到sep者依執行平台; 去除後為空或以冒號結尾(根、磁碟根)者原樣
function trimSep(fp, path) {
    let sep = ''
    try {
        sep = path.sep
    }
    catch (err) {}
    let win32 = typeof sep === 'string' && sep !== '' ? sep === '\\' : (typeof process !== 'undefined' && process.platform === 'win32')
    let r = fp.replace(win32 ? /[\\/]+$/ : /\/+$/, '')
    if (r === '' || r.endsWith(':')) {
        return fp
    }
    return r
}


//tmpPathOf, 與目標同資料夾之暫存名「目標.行程pid-時間戳base36-隨機4碼.tmp」(同fsWriteTextAtomicCore, 使用端既有之暫存檔過濾仍適用); 資料夾版之呼叫端先以trimSep去除尾端分隔字元; avoid為同一次呼叫內已用之暫存名
function tmpPathOf(fp, avoid = '') {
    let r = ''
    do {
        r = `${fp}.${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.tmp`
    } while (r === avoid)
    return r
}


//readRetries, 以getOptReader之讀取函數取opt.retries: 非負整數(數字字串轉換後使用, K4), 未給或非預期者為3(K3; opt.debug為true時之警告由rd輸出); Safe系與fsWriteTextAtomicCore共用之單一規則
function readRetries(rd) {
    return Number(rd('retries', 3, (v) => iseint(v, { min: 0 }), 'a non-negative integer', '3'))
}


//readBool, 以getOptReader之讀取函數取布林旗標: 只有原始布林true才為true('true'、1、new Boolean(true)等為非預期而取false), 未給為false
function readBool(rd, key) {
    return rd(key, false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true
}


//optView, 供getOptReader讀取之opt檢視: 呼叫端已先讀出之鍵以vals之值為準(讀取拋錯之處置由呼叫端決定), debug與funLog於getOptReader讀取時才自opt讀取(讀取拋錯、opt非物件者由getOptReader之讀取視為未給)
function optView(opt, vals) {
    return {
        ...vals,
        get debug() {
            return opt.debug
        },
        get funLog() {
            return opt.funLog
        },
    }
}


//readSafeOpt, 讀取Safe系之opt類參數(K3、V5、V11、K9; 經getOptReader: 讀取拋錯與非預期之輸入視為未給而改用預設, opt.debug為true時另輸出固定詞彙之警告, 不含輸入值)
//  retries: 見readRetries; overwrite: 只有原始布林true才為true(會取代既有目標), withOverwrite為false者不讀亦不警告
function readSafeOpt(fn, opt, withOverwrite) {
    let rd = getOptReader(`wsemi ${fn}`, opt)
    let retries = readRetries(rd)
    let overwrite = false
    if (withOverwrite) {
        overwrite = readBool(rd, 'overwrite')
    }
    return { retries, overwrite }
}


//kindOne, 以單一lstatSync判種類(不跟進連結): 'none'(不存在)、'file'(一般檔案, 含硬連結)、'dir'(實體資料夾)、'link'(符號連結、junction、lstat為資料夾而實際位於他處者, 含指向同一上層資料夾內他項之掛載點型目錄連結: R-FS-REALDIR-01之單一判定isRedirectDir)、'other'(FIFO、socket、裝置檔); ENOENT、ENOTDIR以外之錯誤照拋(占用類由呼叫端之重試接手)
function kindOne(fp, fs) {
    let s = statOrNull(fp, { fs })
    if (s === null) {
        return 'none'
    }
    if (s.isSymbolicLink()) {
        return 'link'
    }
    if (s.isDirectory()) {
        return isRedirectDir(fp, { fs }) ? 'link' : 'dir'
    }
    return s.isFile() ? 'file' : 'other'
}


//targetKind, 寫入目標之種類(不跟進連結), 同kindOne; 受保護路徑(R-FS-PROTECTED-01之isProtectedPath: 根、磁碟根、UNC分享根、裝置命名空間、最末段為'.'或'..'等, 不論存在與否)與Windows具名管道不取狀態, 歸'other'(不得被移開或取代); 判定之ENOENT、ENOTDIR以外之錯誤照拋
function targetKind(fp, { fs }) {
    if (isProtectedPath(fp) || rePipe.test(fp)) {
        return 'other'
    }
    return kindOne(fp, fs)
}


//removeEntry, 刪除單一標的之「判種類＋刪除＋可重試碼之重試」之單一實作(fsDeleteFileSafeCore、fsDeleteFolderSafeCore與removeOwned共用): 一次嘗試為「以kindOne判種類, 種類相符者刪除」, 經retryBusy(資料夾之可重試碼為BUSY_CODES_DIR)
//  isDir為false者只刪一般檔案(unlinkSync), 為true者只刪實體資料夾(_fsLink之rmTree: 不進入其內之連結); 種類不合者不刪除
//  回傳'deleted'(已刪除)、'absent'(第1次嘗試即不存在, 未刪除任何東西)、'vanished'(其後之嘗試時已不存在, 或刪除拋ENOENT、ENOTDIR而重判為不存在: 他方已刪)、'kind'(種類不合); 刪除失敗拋出最後一次之錯誤(原值; 標的仍在而拋ENOENT者照拋)
function removeEntry(fp, { isDir, fs, join, retries, trace, step }) {
    let out = ''
    retryBusy((n) => {
        let k = kindOne(fp, fs)
        if (k === 'none') {
            out = n === 1 ? 'absent' : 'vanished'
            return
        }
        if (k !== (isDir ? 'dir' : 'file')) {
            out = 'kind'
            return
        }
        try {
            if (isDir) {
                rmTree(fp, { fs, join })
            }
            else {
                fs.unlinkSync(fp)
            }
            out = 'deleted'
        }
        catch (err) {
            if (isMissing(err) && kindOne(fp, fs) === 'none') {
                out = 'vanished'
                return
            }
            throw err
        }
    }, { retries, trace, step, codes: isDir ? BUSY_CODES_DIR : BUSY_CODES })
    return out
}


//deleteSafe, fsDeleteFileSafeCore(isDir為false)、fsDeleteFolderSafeCore(isDir為true)之單一實作, 回傳結果物件, 不拋錯:
//  ①讀opt(fs、onTrace、retries; 資料夾版另path)→②路徑(chkFsPath)→③受保護路徑(isProtectedPath; 檔案版另拒以分隔字元結尾者)→④相依(R-FS-DEPS-01, 一次檢查全部方法)→⑤removeEntry(step 'delete'; 資料夾版以trimSep去除尾端分隔字元後之同一路徑判種類與刪除)
//  ③之拒收為種類不合之固定訊息, 不查狀態、不刪除; trace('done'{ ok, reason })恰一次: 成功為'deleted'、'absent'、'vanished', 失敗為'prepare'(opt、路徑、受保護路徑、相依)、'kind'、'delete'
function deleteSafe(p, opt, isDir) {
    let msgKind = isDir ? MSG_DEL_DIR : MSG_DEL_FILE
    let trace = null
    let why = 'prepare'
    let res = null
    try {

        //opt, 讀取置於try內: opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出
        let fs = get(opt, 'fs')
        trace = getTrace(opt)
        let { retries } = readSafeOpt(isDir ? 'fsDeleteFolderSafe' : 'fsDeleteFileSafe', opt, false)
        let path = isDir ? get(opt, 'path') : null

        //check, 路徑須為非空字串(不回顯輸入值, R-FS-INVALID-PATH-01)
        let msg = chkFsPath(p, isDir ? 'fd' : 'fp')

        //check, 受保護路徑(R-FS-PROTECTED-01)不查狀態即拒收; 檔案版另拒以分隔字元結尾者(isProtectedFilePath, 與fsDeleteFileCore同一判定: Windows之lstat把'a.txt/'當成a.txt, posix之'link/'會解析至指向處)
        if (!msg && (isDir ? isProtectedPath(p) : isProtectedFilePath(p))) {
            msg = msgKind
        }

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何查詢與刪除; 資料夾版之readdirSync、realpathSync供判定其內之連結(缺漏時掛載點型目錄連結會被當成實體資料夾), rmdirSync供只移除連結本身
        if (!msg) {
            msg = isDir ? chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', 'readdirSync', 'realpathSync', 'rmdirSync', 'rmSync'], path: ['join'] }) : chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'unlinkSync'] })
        }

        if (msg) {
            res = { error: msg }
        }
        else {
            let tar = isDir ? trimSep(p, path) : p
            why = 'delete'
            let out = removeEntry(tar, { isDir, fs, join: isDir ? (a, b) => path.join(a, b) : null, retries, trace, step: 'delete' })
            why = out
            if (out === 'kind') {
                res = { error: msgKind }
            }
            else if (out === 'deleted') {
                res = { success: 'done: ' + p }
            }
            else {
                res = { success: `${isDir ? 'folder' : 'file'} does not exist: ${p}`, absent: true }
            }
        }
    }
    catch (err) {
        res = {
            error: toResultError(err), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }
    if (trace) {
        trace('done', { ok: res.error === undefined, reason: why })
    }
    return res
}


//addLeftover, 記錄無法清除之暫存或移開之舊目標: 結果物件之leftovers({ fp, error }; error不帶路徑, R-FS-ERRMSG-01)與trace('leftover'{ step, code })
function addLeftover(st, fp, err, step) {
    st.leftovers.push({ fp, error: toResultError(err) })
    if (st.trace) {
        st.trace('leftover', { step, code: codeOf(err) })
    }
}


//removeOwned, 清除本次建立之暫存檔(isDir為false: 只刪一般檔案)或暫存資料夾、移開之舊目標(isDir為true: 只刪實體資料夾, 不進入其內之連結, 連結本身不刪), 經removeEntry(同fsDeleteFileSafeCore、fsDeleteFolderSafeCore之判種類、刪除與重試; step 'cleanup'), 已不存在視為完成; 種類不合或失敗不拋錯而記入leftovers
//  資料夾者以st.join組其內之路徑(資料夾版之Core設定)
function removeOwned(fp, isDir, st) {
    try {
        let out = removeEntry(fp, { isDir, fs: st.fs, join: st.join, retries: st.retries, trace: st.trace, step: 'cleanup' })
        if (out === 'kind') {
            throw isDir ? MSG_DEL_DIR : MSG_DEL_FILE
        }
        return true
    }
    catch (err) {
        addLeftover(st, fp, err, 'cleanup')
        return false
    }
}


//commitFolder, 以資料夾from改名取代資料夾to(fsCopyFolderSafeCore、fsRenameFolderSafeCore共用), 各步之rename與刪除皆經retryBusy:
//  ①exists(to為既存之實體資料夾且呼叫端已同意取代)時先把to改名移開至同資料夾之暫存名(step 'backup'), 失敗即拋錯(to不動)
//  ②from改名為to(step 'commit'); 失敗時把移開者改名移回to(step 'restore')再拋出commit之錯誤; 移回亦失敗者舊內容留在暫存名, 不刪除, 記入leftovers(step 'restore')
//  ③成功後刪除移開者(step 'cleanup', 經removeOwned, 不進入其內之連結), 刪除失敗不視為失敗(新內容已就位), 記入leftovers
//  st.why依步驟更新('backup'、'rename'、'restore'), 成功為'replaced'(取代既有)或'renamed'; st.moved於from已成為to時設為true
function commitFolder(from, to, { exists, avoid }, st) {
    let { fs, retries, trace } = st

    //backup, 既有目標先移開
    let bak = ''
    if (exists) {
        st.why = 'backup'
        let b = tmpPathOf(to, avoid)
        retryBusy(() => fs.renameSync(to, b), { retries, trace, step: 'backup' })
        bak = b
    }

    //commit, 失敗則restore
    st.why = 'rename'
    try {
        retryBusy(() => fs.renameSync(from, to), { retries, trace, step: 'commit' })
    }
    catch (err) {
        if (bak !== '') {
            try {
                retryBusy(() => fs.renameSync(bak, to), { retries, trace, step: 'restore' })
            }
            catch (errRestore) {
                st.why = 'restore'
                addLeftover(st, bak, errRestore, 'restore') //舊內容留在此處, 不得清除
            }
        }
        throw err
    }
    st.moved = true
    st.why = exists ? 'replaced' : 'renamed'

    //cleanup, 刪除移開之舊目標
    if (bak !== '') {
        removeOwned(bak, true, st)
    }
}


//finish, Core之收尾: 清除尚未就位之暫存(st.tmp檔案或st.stage資料夾), 有無法清除者於結果物件附leftovers, 通知trace('done'{ ok, reason }); 不拋錯
function finish(res, st) {
    if (st.tmp !== '') {
        removeOwned(st.tmp, false, st)
    }
    if (st.stage !== '' && !st.moved) {
        removeOwned(st.stage, true, st)
    }
    if (st.leftovers.length > 0) {
        res = { ...res, leftovers: st.leftovers }
    }
    if (st.trace) {
        st.trace('done', { ok: res.error === undefined, reason: st.why })
    }
    return res
}


//newState, Core之共享狀態: fs、trace、retries、join(資料夾之清除組其內之路徑)供收尾使用; tmp為已建立而尚未取代目標之暫存檔, stage為已建立之暫存資料夾(moved為true代表已就位), 空字串代表無須清除; why為trace('done')之reason; leftovers為無法清除者
function newState() {
    return { fs: null, trace: null, retries: 3, join: null, tmp: '', stage: '', moved: false, why: 'prepare', leftovers: [] }
}


export {
    BUSY_CODES,
    BUSY_CODES_DIR,
    codeOf,
    retryBusy,
    trimSep,
    tmpPathOf,
    readRetries,
    readBool,
    optView,
    readSafeOpt,
    targetKind,
    removeEntry,
    deleteSafe,
    removeOwned,
    commitFolder,
    finish,
    newState
}
