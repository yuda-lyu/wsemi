import iseint from './iseint.mjs'
import getOptReader from './getOptReader.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import fsDeleteFileCore from './fsDeleteFileCore.mjs'
import fsDeleteFolderCore from './fsDeleteFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import { fsSplitEntry } from './_fsParentDir.mjs'
import { rePipe, kindByLstat } from './_fsLink.mjs'


//fs之Safe系(fsCopyFileSafeCore、fsRenameFileSafeCore、fsCopyFolderSafeCore、fsRenameFolderSafeCore)共用之占用類重試、暫存名、opt讀取、目標種類、清除與資料夾就位, 內部共用不對外(R-FS-SAFE-01)
//  占用類錯誤碼、重試間隔、暫存名、retries之讀取亦為fsWriteTextAtomicCore(R-FS-ATOMIC-01規則2)所用, 單一實作: 占用類錯誤碼EPERM、EBUSY、EACCES才重試, 間隔依序50、100、150…毫秒(Atomics.wait同步阻塞); 非占用類錯誤立即停止; 重試用盡即失敗, 不退回就地覆寫(fsWriteTextAtomicCore之opt.fallbackOverwrite為其呼叫端之選擇)


//BUSY_CODES, 占用類錯誤碼: Windows下目標檔被任何行程開著(即使只讀), 或資料夾內有檔被開著時, rename暫時失敗
let BUSY_CODES = ['EPERM', 'EBUSY', 'EACCES']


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


//retryBusy, 執行op, 遇占用類錯誤重試至多retries次(第n次嘗試前等待50*(n-1)毫秒), 其餘錯誤立即停止; 成功回傳undefined, 失敗拋出最後一次之錯誤(原值)
//  占用類之重試規則之單一擁有者: Safe系4個Core與fsWriteTextAtomicCore(R-FS-ATOMIC-01規則2)皆經此, 不各寫一份
//  trace事件: 每次嘗試前'attempt'{ step, n }, 每次等待前'retry'{ step, n, ms, code }(n為即將進行之嘗試序號, code為上次錯誤碼); 未給step者(fsWriteTextAtomicCore)事件不帶step欄位, 為{ n }、{ n, ms, code }
function retryBusy(op, { retries, trace, step }) {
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
            op()
            return
        }
        catch (err) {
            errLast = err
            if (!BUSY_CODES.includes(codeOf(err))) {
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


//isListedLink, 目標於其上層之列舉中是否為連結(Dirent之isSymbolicLink: libuv對全部重解析點皆是, 含lstat回報為資料夾之掛載點型目錄連結)
//  補R-FS-REALDIR-01規則3之缺口(指向同一上層資料夾內他項之掛載點型目錄連結, 實際上層相同而判不出): 取代目標前只判此一目錄項, 每次至多多一次列舉; 名稱依平台比對(Windows不分大小寫), 列舉中找不到(如8.3短名)者依lstat與實際路徑之判定; fs未提供readdirSync者不核對
function isListedLink(fp, { fs, opt }) {
    if (typeof fs.readdirSync !== 'function') {
        return false
    }
    let { dir, name } = fsSplitEntry(fp, opt)
    if (name === '' || name === '.' || name === '..') {
        return false
    }
    for (let ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent && typeof ent.name === 'string' && fsSplitEntry(ent.name, opt).name === name) {
            return typeof ent.isSymbolicLink === 'function' && ent.isSymbolicLink() === true
        }
    }
    return false
}


//targetKind, 寫入目標之種類(不跟進連結): 'none'(不存在)、'file'(一般檔案, 含硬連結)、'dir'(實體資料夾)、'link'(符號連結、junction、lstat為資料夾而實際位於他處者, R-FS-REALDIR-01, 及其上層之列舉回報為連結者)、'other'(FIFO、socket、裝置檔; Windows具名管道不取狀態亦歸此類; 既存而最末段為''、'.'、'..'者(根、磁碟根、目前或上層資料夾)亦歸此類: 不得被移開或取代); 判定之ENOENT、ENOTDIR以外之錯誤照拋
function targetKind(fp, { fs, opt }) {
    if (rePipe.test(fp)) {
        return 'other'
    }
    let k = kindByLstat(fp, { fs })
    if (k !== 'none') {
        let { name } = fsSplitEntry(fp, opt)
        if (name === '' || name === '.' || name === '..') {
            return 'other'
        }
    }
    if (k === 'other') {
        return fsIsFileCore(fp, { fs }) ? 'file' : 'other'
    }
    if (k === 'dir' && isListedLink(fp, { fs, opt })) {
        return 'link'
    }
    return k
}


//addLeftover, 記錄無法清除之暫存或移開之舊目標: 結果物件之leftovers({ fp, error }; error不帶路徑, R-FS-ERRMSG-01)與trace('leftover'{ step, code })
function addLeftover(st, fp, err, step) {
    st.leftovers.push({ fp, error: toResultError(err) })
    if (st.trace) {
        st.trace('leftover', { step, code: codeOf(err) })
    }
}


//removeOwned, 清除本次建立之暫存檔(isDir為false, 經fsDeleteFileCore: 只刪一般檔案)或暫存資料夾、移開之舊目標(isDir為true, 經fsDeleteFolderCore: 只刪實體資料夾, 連結不刪), 已不存在視為完成; 占用類錯誤重試(step 'cleanup'), 失敗不拋錯而記入leftovers
function removeOwned(fp, isDir, st) {
    try {
        retryBusy(() => {
            let r = isDir ? fsDeleteFolderCore(fp, { fs: st.fs }) : fsDeleteFileCore(fp, { fs: st.fs })
            if (r.error) {
                throw r.error
            }
        }, { retries: st.retries, trace: st.trace, step: 'cleanup' })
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
//  ③成功後刪除移開者(step 'cleanup', 經fsDeleteFolderCore, 不進入其內之連結), 刪除失敗不視為失敗(新內容已就位), 記入leftovers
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


//newState, Core之共享狀態: fs、trace、retries供收尾使用; tmp為已建立而尚未取代目標之暫存檔, stage為已建立之暫存資料夾(moved為true代表已就位), 空字串代表無須清除; why為trace('done')之reason; leftovers為無法清除者
function newState() {
    return { fs: null, trace: null, retries: 3, tmp: '', stage: '', moved: false, why: 'prepare', leftovers: [] }
}


export {
    BUSY_CODES,
    codeOf,
    retryBusy,
    trimSep,
    tmpPathOf,
    readRetries,
    readBool,
    optView,
    readSafeOpt,
    targetKind,
    removeOwned,
    commitFolder,
    finish,
    newState
}
