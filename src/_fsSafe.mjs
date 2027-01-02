import getOptReader from './_getOptReaderBase.mjs'
import getTrace from './getTrace.mjs'
import isfun from './isfun.mjs'
import isFileName from './isFileName.mjs'
import isWinDevName from './_winDevName.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { fsDiagCtxRd, fsDiagFlush, toResultErrorStep, withCause } from './_fsDiag.mjs'
import { fsStateErr, fsErrSan } from './_fsErrMsg.mjs'
import { opFailedErr } from './_opFailed.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import safeText from './_safeText.mjs'
import { realPathWith } from './fsRealPathCore.mjs'
import { rePipe, isMissing, statOrNull, dirKind, isProtectedPath, isProtectedFilePath, rmTree, fileId } from './_fsLink.mjs'
import { fsLastName } from './_fsParentDir.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import holdsCwd, { MSG_CWD } from './_fsHoldsCwd.mjs'
import { realUpExist } from './_fsUpSeg.mjs'
import { tmpNameOf, genTmpSuffix } from './_tmpName.mjs'
import sleepSync from './_sleepSync.mjs'
import delay from './delay.mjs'


//fs之Safe系(fsCopyFileSafeCore、fsRenameFileSafeCore、fsCopyFolderSafeCore、fsRenameFolderSafeCore、fsDeleteFileSafeCore、fsDeleteFolderSafeCore)共用之占用類重試、暫存名、opt讀取、目標種類、刪除與清除、資料夾就位, 內部共用不對外(R-FS-SAFE-01)
//  原子寫入家族(_fsWriteAtomic: fsWriteTextAtomicCore、fsWriteBufferAtomicCore, R-FS-ATOMIC-01、R-FS-ATOMIC-02)亦經此, 單一實作: 占用類錯誤碼EPERM、EBUSY、EACCES(資料夾之刪除另含ENOTEMPTY)才重試, 間隔依序50、100、150…毫秒(Atomics.wait同步阻塞; Safe系之opt.useSync為false者以計時器等待); 非占用類錯誤立即停止; 重試用盡即失敗, 不退回就地覆寫


//BUSY_CODES, 占用類錯誤碼: Windows下目標檔被任何行程開著(即使只讀), 或資料夾內有檔被開著時, rename暫時失敗; 被開著之檔(持有者不共用刪除)之unlinkSync回EBUSY、rmSync回EPERM
let BUSY_CODES = ['EPERM', 'EBUSY', 'EACCES']


//BUSY_CODES_DIR, 資料夾之刪除之可重試碼: 占用類另含ENOTEMPTY(遞迴刪除中他方於其內新增項目, 或Windows之刪除待決項目使資料夾暫時非空); 資料夾之刪除(fsDeleteFolderSafeCore)與清除(removeOwned)共用
let BUSY_CODES_DIR = [...BUSY_CODES, 'ENOTEMPTY']


//固定訊息(不帶路徑): 刪除之標的種類不合(同fsDeleteFileCore、fsDeleteFolderCore)
let MSG_DEL_FILE = 'invalid fp: must be a file or not exist'
let MSG_FILE_PATH = 'invalid fp: must be a file path'
let MSG_DEL_DIR = 'invalid fd: must be a folder or not exist'


//固定訊息(不帶路徑; 非輸入錯誤, 不用'invalid <名>'): 暫存檔已非本次建立者(dev與ino不同, 或已非一般檔案〔被換成資料夾、連結等, 第805項〕: 被他方換掉)——清除時不刪除而記入leftovers(MSG_NOT_OWNED), 就位前不改名而失敗(MSG_TMP_REPLACED); 取不到暫存檔之識別(lstatSync拋錯、無ino)者清除時亦不刪除而記入leftovers(MSG_NO_ID, fail-closed, 第802項③: 與資料夾一致)
let MSG_NOT_OWNED = 'not removed: the temporary file was replaced by another entry'
let MSG_TMP_REPLACED = 'not committed: the temporary file was replaced by another entry'
let MSG_NO_ID = 'not removed: the temporary file identity is unavailable'


//固定訊息(不帶路徑; 非輸入錯誤): 資料夾之清除(暫存資料夾、移開之舊目標)一律比對建立或移開時所記之識別(dev與ino, 第793項)——已非本次建立或移開者不刪除(MSG_DIR_NOT_OWNED: 被他方換成另一實體資料夾〔dev或ino不同〕, 或換成連結、檔案等種類不同者〔第805項③: 原為刪除之種類訊息'invalid fd: must be a folder or not exist', 改為同一訊息〕), 取不到識別(lstatSync拋錯、無ino)者亦不刪除(MSG_DIR_NO_ID, fail-closed), 皆記入leftovers
let MSG_DIR_NOT_OWNED = 'not removed: the folder was replaced by another entry'
let MSG_DIR_NO_ID = 'not removed: the folder identity is unavailable'


//固定訊息(不帶路徑; 非輸入錯誤): 資料夾之就位(commit: 暫存資料夾或原資料夾改名為目標)與移回(restore: 移開之舊目標改名回目標)前比對所記之識別(第802項②、第805項①, 比照commitTmp)——已被他方換成另一項目者不改名(不把他方之項目搬到目標), 就位者失敗(MSG_DIR_NOT_COMMITTED), 移回者記入leftovers(MSG_DIR_NOT_RESTORED)
let MSG_DIR_NOT_COMMITTED = 'not committed: the folder was replaced by another entry'
let MSG_DIR_NOT_RESTORED = 'not restored: the folder was replaced by another entry'


//固定訊息(不帶路徑; 非輸入錯誤): 移回(restore)前重判目標之種類(第805項②)——目標已被他方放入項目(檔案、資料夾、連結等)者不移回(Windows之rename可把資料夾改名蓋掉既存之檔案), 移開之舊目標留在其暫存名而記入leftovers
let MSG_DIR_RESTORE_TAKEN = 'not restored: the target already exists'


//固定訊息(不帶路徑; 非輸入錯誤): 檔案版之就位與移回(fsRenameFileSafeCore之覆蓋退路, 第1342項①), 同資料夾版之MSG_DIR_NOT_COMMITTED、MSG_DIR_NOT_RESTORED
let MSG_FILE_NOT_COMMITTED = 'not committed: the file was replaced by another entry'
let MSG_FILE_NOT_RESTORED = 'not restored: the file was replaced by another entry'


//固定訊息(不帶路徑; 非輸入錯誤)與其代碼: 刪除之呼叫已返回, 或刪除前判為不存在, 而確認時項目仍存在(chkRemoved)
let MSG_NOT_REMOVED = 'not removed: the entry still exists'
let CODE_NOT_REMOVED = 'E_NOT_REMOVED'


//固定訊息(不帶路徑): opt.backupName回傳值之檢查(第1342項②; 非函數之訊息由rd.strict產生)
let MSG_BAK_FN = 'invalid opt.backupName: must be a function'
let MSG_BAK_NAME = 'invalid opt.backupName: must return a file name'
let MSG_BAK_TAKEN = 'invalid opt.backupName: must return the name of a non-existing entry'


//ACT, 診斷之label之動作詞彙(R-FS-DIAG-01規則3): 鍵為readCoreOpt之fn(對外函數名), label為'[wsemi <fn>] can not <動作>'
let ACT = {
    fsCopyFolderSafe: 'copy folder',
    fsCopyFileSafe: 'copy file',
    fsDeleteFileSafe: 'delete file',
    fsDeleteFolderSafe: 'delete folder',
    fsRenameFileSafe: 'rename file',
    fsRenameFolderSafe: 'rename folder',
    fsWriteTextAtomic: 'write file',
    fsWriteBufferAtomic: 'write file',
}


//DIAG_NONE, 取得快照之前之診斷情境(不出診斷; newState之初值): readCoreOpt為work之第一步且不拋錯, 其後即換為入口之快照
let DIAG_NONE = Object.freeze({ diag: Object.freeze({ logDetail: false, funLog: null }), label: '' })


//stepOf, 主錯誤之步驟(R-FS-DIAG-01規則5): st.why → detail.step; 'rename'(就位中)與'restore'(就位失敗而移回亦失敗: 主錯誤仍為就位之錯誤)皆為'commit', 其餘('prepare'、'copy'、'verify'、'write'、'backup'、'delete')同名
function stepOf(why) {
    return why === 'rename' || why === 'restore' ? 'commit' : why
}


//codeOf, 取錯誤碼字串, 讀取不可靠之錯誤值(null、無原型物件、已撤銷之Proxy)不拋錯, 無碼為''
function codeOf(err) {
    let c = ''
    try {
        c = err.code
    }
    catch (e) {}
    return typeof c === 'string' ? c : ''
}


//codeOnce, 同一錯誤物件只取一次錯誤碼(retryBusy之是否重試與retry事件、removeEntry之不存在判定、leftover事件共用; 錯誤之code為存取器者不被重讀, 774b外審sol R15): 物件(含函數)以WeakMap記其首次之值, 原始值為''
let codeMemo = new WeakMap()
function codeOnce(err) {
    if (err === null || (typeof err !== 'object' && typeof err !== 'function')) {
        return ''
    }
    if (codeMemo.has(err)) {
        return codeMemo.get(err)
    }
    let c = codeOf(err)
    codeMemo.set(err, c)
    return c
}


//driveSync、driveAsync, 執行「步驟」(產生器, 每次yield為須等待之毫秒數)至結束, 回傳其回傳值, 拋錯照拋(driveAsync為reject); r為已先執行到之位置, 未給者自首步起
//  判斷邏輯只有步驟一份, 兩者只差等待之方式: driveSync為同步阻塞, driveAsync不阻塞(同一行程內正在讀取該檔者才得以於等待期間關閉)
//  環境不能同步等待(瀏覽器主執行緒、無SharedArrayBuffer)者不等待而立即再試, 次數不變: 等待失敗不得蓋掉占用之錯誤(用盡時仍拋出原錯誤, 其碼與診斷不變)
function driveSync(steps, r = steps.next()) {
    while (!r.done) {
        try {
            sleepSync(r.value)
        }
        catch (err) {} //不能等待者立即再試
        r = steps.next()
    }
    return r.value
}
async function driveAsync(steps, r = steps.next()) {
    while (!r.done) {
        await delay(r.value)
        r = steps.next()
    }
    return r.value
}


//drive, Safe系6個Core之執行(opt.useSync, R-SYNC-ASYNC-01): 先於呼叫當下執行到第一次等待(opt已讀取, 非同步者之路徑已定案為絕對路徑), 其後依st.useSync擇一; 回傳結果物件或resolve該物件之Promise
function drive(steps, st) {
    let r = steps.next()
    return st.useSync ? driveSync(steps, r) : driveAsync(steps, r)
}


//busySteps, 執行op(n)(n為由1起算之嘗試序號), 遇可重試碼(codes, 預設BUSY_CODES)之錯誤重試至多retries次(第n次嘗試前等待50*(n-1)毫秒), 其餘錯誤立即停止; 失敗拋出最後一次之錯誤(原值)
//  占用類之重試規則之單一擁有者: Safe系6個Core、原子寫入家族(_fsWriteAtomic, R-FS-ATOMIC-01規則2)、資料夾同步之就位(_fsCopyAtomic)與fsEvem皆經之, 不各寫一份; retryBusy為其同步執行者
//  每次失敗只取一次錯誤碼(codeOnce: 與op內已讀者共用), 是否重試與其後'retry'事件之code共用該次之值(錯誤之code為存取器者不被重讀)
//  trace事件: 每次嘗試前'attempt'{ step, n }, 每次等待前'retry'{ step, n, ms, code }(n為即將進行之嘗試序號, code為上次錯誤碼)
function* busySteps(op, { retries, trace, step, codes = BUSY_CODES }) {
    let errLast = null
    let codeLast = ''
    for (let n = 1; n <= retries + 1; n++) {
        if (n > 1) {
            let ms = 50 * (n - 1)
            if (trace) {
                trace('retry', { step, n, ms, code: codeLast })
            }
            yield ms
        }
        if (trace) {
            trace('attempt', { step, n })
        }
        try {
            op(n)
            return
        }
        catch (err) {
            errLast = err
            codeLast = codeOnce(err)
            if (!codes.includes(codeLast)) {
                break
            }
        }
    }
    throw errLast
}
function retryBusy(op, cfg) {
    driveSync(busySteps(op, cfg))
}


//isWin32Sep, 分隔字元是否依Windows(反斜線者'/'與'\'皆是, 其餘只有'/': posix之反斜線為合法之檔名字元): 依path.sep, 取不到sep者依執行平台
function isWin32Sep(path) {
    let sep = ''
    try {
        sep = path.sep
    }
    catch (err) {}
    return typeof sep === 'string' && sep !== '' ? sep === '\\' : (typeof process !== 'undefined' && process.platform === 'win32')
}


//trimSep, 去除路徑尾端之分隔字元(資料夾之暫存名與更名以去除後之路徑為準, 否則暫存名會落在目標之內); 分隔字元同isWin32Sep; 去除後為空或以冒號結尾(根、磁碟根)者原樣
function trimSep(fp, path) {
    let r = fp.replace(isWin32Sep(path) ? /[\\/]+$/ : /\/+$/, '')
    if (r === '' || r.endsWith(':')) {
        return fp
    }
    return r
}


//siblingOf, 與fp同一上層資料夾之另一項目之路徑(以name取代fp之最末段; 分隔字元同isWin32Sep, Windows之'C:x'保留磁碟代號)
function siblingOf(fp, name, path) {
    let win32 = isWin32Sep(path)
    let i = win32 ? Math.max(fp.lastIndexOf('/'), fp.lastIndexOf('\\')) : fp.lastIndexOf('/')
    if (i >= 0) {
        return fp.slice(0, i + 1) + name
    }
    let m = win32 ? /^[A-Za-z]:/.exec(fp) : null
    return (m ? m[0] : '') + name
}


//tmpNameOf(暫存名之最末段長度上限, R-FS-SAFE-01規則14)之單一實作在_tmpName.mjs(fsDownloadFileVerifyCore之.part暫存名同用; 排程第917項b輪自本檔移出, 內容不變)


//tmpPathOf, 與目標同資料夾之暫存名「目標.行程pid-時間戳base36-隨機4碼.tmp」(同fsWriteTextAtomicCore, 使用端既有之暫存檔過濾仍適用); 最末段超過255位元組者截短目標名之部分(tmpNameOf), 仍以「.行程pid-時間戳base36-隨機4碼.tmp」結尾; 資料夾版之呼叫端先以trimSep去除尾端分隔字元; avoid為同一次呼叫內已用之暫存名; 尾段由_tmpName之TMP_PATTERN產生, 與genTmpNameRule()之預設規則為同一份(R-FS-TMPRULE-01)
//  沒有全域process之環境(注入fs而非於Node執行)行程pid以0代之(同fsDownloadFileVerifyCore), 名稱仍由時間戳與隨機碼區分
function tmpPathOf(fp, avoid = '') {
    let r = ''
    do {
        r = tmpNameOf(fp, genTmpSuffix())
    } while (r === avoid)
    return r
}


//readRetries, 以getOptReader之讀取函數取opt.retries: 非負整數(數字字串轉換後使用, K4; rd.int), 未給或非預期者為3(K3; opt.debug為true時之警告由rd輸出); Safe系與原子寫入家族共用之單一規則
function readRetries(rd) {
    return rd.int('retries', 3, { min: 0 }, 'a non-negative integer')
}


//readBool, 以getOptReader之讀取函數取布林旗標: 只有原始布林true才為true('true'、1、new Boolean(true)等為非預期而取false), 未給為false
function readBool(rd, key) {
    return rd(key, false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true
}


//readCodes, 以getOptReader之讀取函數取opt.backupFallbackCodes(第1369項⓪之四): 非空字串之陣列(檢測當下即取副本, 其後改寫原陣列無效), 未給為空陣列, 非預期取空陣列(K3)
function readCodes(rd) {
    return rd.arr('backupFallbackCodes', [], { check: (e) => typeof e === 'string' && e !== '' }, 'an array of non-empty strings', '[]')
}


//readCoreOpt, Safe系6個Core與原子寫入家族之opt讀取之單一實作(K3、V4丙、V5、V11、K9): 經同一份getOptReader(只讀一般物件之自有屬性、每鍵只取一次描述子、不拋錯; opt非一般物件或不可讀時各鍵視為未給)於入口依序預讀fs、path、onTrace、retries(與overwrite、backupName、createParent)、funLog、logDetail, 其後debug(funLog已讀而不重讀)
//  useBackupFallback: withFallback為true(檔案改名版)者才讀, 只有原始布林true才為true(覆蓋退路之開關, 未給或非預期者為false); 同時讀backupFallbackCodes(退路另容許之錯誤碼, 見readCodes)
//  backupName: withBackup為true(改名版)且overwrite為true者才判定, 檔案版另須useBackupFallback為true(第1342項②, 決定既有目標移往何處之寫入目標參數: 給了而非函數或讀取拋錯即拒收, K3例外): 回傳backupName(函數或null)與backupErr(訊息字串, 無誤為'')
//  fixed為對外函數固定之{ fs, path }(Node內建): 給定時不讀opt.fs、opt.path(存取器亦不被呼叫), Core為null(fs、path取自opt; withPath為false者不讀path而為null)
//  retries: 見readRetries; overwrite: withOverwrite為true者才讀, 只有原始布林true才為true(會取代既有目標); onTrace經getTrace之規則(非函數為null)
//  createParent: withCreate為true者(原子寫入家族, 排程第917項)才讀, 只有原始布林false才為false(不建立上層資料夾), 未給或非預期者為true(預設自動建立, 同前版)
//  names: 原子寫入家族與檔案改名版給訊息所用之參數名稱之鍵與預設名(如{ name: 'fp' }), 給定時於createParent之後另讀followLink(只有原始布林true才為true: 目標為連結時寫入其所指之檔)與各名稱鍵(經safeText淨化, 同chkPath之name; 非非空字串者取預設名), 皆放入回傳物件; 其餘為null而不讀
//  useSync: 原子寫入家族(withCreate為true)以外者才讀, 於其餘各鍵之後; 未給或非預期者為true(同步, R-SYNC-ASYNC-01); 為false而withPath為false者另讀path(選配, 只供相對路徑定案: R-FS-CWD-01)
//  dctx: 診斷出口之快照(R-FS-DIAG-01規則7, 主控裁示2): funLog、logDetail與opt.debug之警告共用同一次讀取(funLog兼收警告與診斷), label為'[wsemi <fn>] can not <ACT[fn]>'
//  回傳{ fs, path, trace, retries, overwrite, createParent, useSync, dctx }(withBackup者另有backupName、backupErr, withFallback者另有useBackupFallback); 讀取拋錯與非預期之輸入視為未給而改用預設, opt.debug為true時另輸出固定詞彙之警告(不含輸入值)
function readCoreOpt(fn, opt, fixed, withOverwrite, withPath = true, withCreate = false, withBackup = false, withFallback = false, names = null) {
    let keys = fixed ? [] : (withPath ? ['fs', 'path'] : ['fs'])
    keys.push('onTrace', 'retries')
    if (withOverwrite) {
        keys.push('overwrite')
    }
    if (withFallback) {
        keys.push('useBackupFallback', 'backupFallbackCodes')
    }
    if (withBackup) {
        keys.push('backupName')
    }
    if (withCreate) {
        keys.push('createParent')
    }
    if (names !== null) {
        keys.push('followLink', ...Object.keys(names))
    }
    keys.push('funLog', 'logDetail')
    if (!withCreate) {
        keys.push('useSync')
    }
    let rd = getOptReader(`wsemi ${fn}`, opt, { keys })
    let fs = fixed ? fixed.fs : rd.read('fs')
    let path = fixed ? fixed.path : (withPath ? rd.read('path') : null)
    let trace = getTrace({ onTrace: rd.read('onTrace') })
    let retries = readRetries(rd)
    let overwrite = withOverwrite ? readBool(rd, 'overwrite') : false
    let useBackupFallback = withFallback ? readBool(rd, 'useBackupFallback') : false
    let backupFallbackCodes = withFallback ? readCodes(rd) : []
    let createParent = withCreate ? rd('createParent', true, (v) => typeof v === 'boolean', 'a boolean', 'true') !== false : true
    let useSync = withCreate ? true : rd('useSync', true, (v) => typeof v === 'boolean', 'a boolean', 'true') !== false
    if (!useSync && !withPath && !fixed) {
        path = rd.read('path')
    }
    let dctx = fsDiagCtxRd(rd, fn, ACT[fn], true) //延後送出: 收尾(finish、deleteSafe)於結果物件定稿後依序送出(R-FS-DIAG-01規則8, 外審B F05)
    let r = { fs, path, trace, retries, overwrite, createParent, useSync, dctx }
    if (names !== null) {
        r.followLink = readBool(rd, 'followLink')
        for (let k of Object.keys(names)) {
            r[k] = safeText(rd.read(k), 64, names[k])
        }
    }
    if (withFallback) {
        r.useBackupFallback = useBackupFallback
        r.backupFallbackCodes = backupFallbackCodes
    }
    if (withBackup) {
        r.backupName = null
        r.backupErr = ''
        if (overwrite && (!withFallback || useBackupFallback)) {
            try {
                r.backupName = rd.strict('backupName', null, isfun, 'a function')
            }
            catch (err) {
                r.backupErr = MSG_BAK_FN //rd.strict之拋錯僅此一種可能(overwrite為true時opt必為可讀之一般物件), 以固定詞彙回傳不取捕捉之文字(R-CATCH-TEXT-01)
            }
        }
    }
    return r
}


//kindOne, 以單一lstatSync判種類(不跟進連結): 'none'(不存在)、'file'(一般檔案, 含硬連結)、'dir'(實體資料夾)、'link'(符號連結、junction、lstat為資料夾而實際位於他處者, 含指向同一上層資料夾內他項之掛載點型目錄連結: R-FS-REALDIR-01)、'other'(FIFO、socket、裝置檔)
//  ENOENT、ENOTDIR以外之錯誤照拋, lstat為資料夾而核對實際位置出錯者亦拋出其原因, 不歸為'link'(R-FS-STATE-01, 經_fsLink之dirKind): 刪除與取代皆因而不進行, 位於retryBusy之內者依其錯誤碼重試
//  tooLongAsNone為true: 取項目本身之狀態即得ENAMETOOLONG(名稱或路徑過長, 不可能存在於該檔案系統)者為'none'; 狀態取得到而核對實際位置得此碼者仍拋出
function kindOne(fp, fs, tooLongAsNone = false) {
    let s = null
    try {
        s = statOrNull(fp, { fs })
    }
    catch (err) {
        if (!tooLongAsNone || codeOf(err) !== 'ENAMETOOLONG') {
            throw err
        }
    }
    if (s === null) {
        return 'none'
    }
    if (s.isSymbolicLink()) {
        return 'link'
    }
    if (s.isDirectory()) {
        return dirKind(fp, { fs })
    }
    return s.isFile() ? 'file' : 'other'
}


//CODES_BROKEN, 連結之statSync得此類錯誤碼者為懸空(ENOENT、ENOTDIR)或互相指向(ELOOP)之連結: 種類即為連結, 不屬讀不到狀態
let CODES_BROKEN = ['ENOENT', 'ENOTDIR', 'ELOOP']


//entryOf, 取路徑之狀態而不把「讀不到」當成不存在或種類不符(R-FS-STATE-01之單一實作), 不拋錯, 回傳{ kind, err }
//  kind為'none'(不存在: ENOENT、ENOTDIR)、'file'、'dir'、'link'、'other'(FIFO、裝置等特殊項目, 含Windows具名管道)、'unknown'(讀不到狀態); err只於'unknown'時為該錯誤(原值), 其餘為null
//  Windows具名管道(rePipe)為'other', 不取任何狀態(取狀態會連上管道並耗用一個連線)
//  followLink不為true: 以項目本身判定(kindOne: lstatSync一次, 資料夾另核對實際位置)
//  followLink為true: lstatSync一次; 為資料夾者即'dir'而不核對實際位置(同fsIsFolder之opt.followLink), 為連結者再取statSync一次, 依所指為'dir'、'file'、'other', 懸空與互相指向者仍為'link'
function entryOf(fp, { fs, followLink = false }) {
    if (rePipe.test(fp)) {
        return { kind: 'other', err: null }
    }
    try {
        return { kind: followLink === true ? kindFollow(fp, fs) : kindOne(fp, fs), err: null }
    }
    catch (err) {
        return { kind: 'unknown', err }
    }
}


//kindFollow, entryOf之跟進連結者
function kindFollow(fp, fs) {
    let s = statOrNull(fp, { fs })
    if (s === null) {
        return 'none'
    }
    if (s.isSymbolicLink()) {
        try {
            s = fs.statSync(fp)
        }
        catch (err) {
            if (CODES_BROKEN.includes(codeOf(err))) {
                return 'link'
            }
            throw err
        }
    }
    if (s.isDirectory()) {
        return 'dir'
    }
    return s.isFile() ? 'file' : 'other'
}


//wantErr, 種類不合時須交出之錯誤(R-FS-STATE-01、R-FS-STATEERR-01): e為entryOf之結果(或只有kind之物件), want為所需之種類('file'或'folder'), msg為該函數之固定訊息
//  讀不到狀態('unknown')者回原錯誤e.err, 由呼叫端拋入既有之catch(經原診斷出口, 對外為'operation failed (code X)')
//  其餘回帶code之狀態不合: 需檔案者, 不存在ENOENT、資料夾EISDIR、連結與特殊項目EINVAL; 需資料夾者, 不存在ENOENT、其餘ENOTDIR
function wantErr(e, want, msg) {
    if (e.kind === 'unknown') {
        return e.err
    }
    let code = want === 'folder' ? 'ENOTDIR' : 'EINVAL'
    if (e.kind === 'none') {
        code = 'ENOENT'
    }
    else if (want === 'file' && e.kind === 'dir') {
        code = 'EISDIR'
    }
    return fsStateErr(msg, code)
}


//GONE_KEY, 列舉與雜湊途中略去項目之內部回調(R-FS-LIST-01規則7)之鍵, 為模組內之Symbol, 只供套件內部於opt附上(使用端之opt無此鍵, 不入公開文件): 值為函數(fp), 於列舉核心或雜湊略去已消失之項目fp時呼叫
//  附上者由呼叫端負責處置(可於其內拋錯而中止); 未附者各函數於回傳前自行以chkGone核對
const GONE_KEY = Symbol('fsGone')


//HASHED_KEY, 同GONE_KEY之內部回調: 值為函數(vs), 於fsGetFolderBasicHashCore回傳前以其納入雜湊之檔案項目(fsTreeFolderCore之項目, level自該資料夾起算)呼叫一次, 供外層核對與其清單相同
const HASHED_KEY = Symbol('fsHashed')


//SKIP_KEY, 同GONE_KEY之內部回調: 值為函數(name)=>Boolean, 列舉根資料夾之第1層時以各項目名稱呼叫, 回true者不取狀態、不列入亦不走入(fsSyncFolderCore之opt.keepNames)
const SKIP_KEY = Symbol('fsSkip')


//BROKEN_KEY, 同GONE_KEY之內部回調: 值為函數(fp), fsGetFilesWithHashInFolderCore遇懸空或互相指向之連結fp(無從計算雜湊)時呼叫並略過該項; 未附者照舊使整次失敗(fsTask使用)
const BROKEN_KEY = Symbol('fsBroken')


//LINK_KEY, 同GONE_KEY之內部選項: 值為true者, 單一檔案之雜湊函數對指向檔案之連結以其所指檔案計算(未附者照舊拒絕連結); 供列舉並計算雜湊之函數使用, 列舉已把此種連結列為檔案(R-FS-LIST-01規則13)
const LINK_KEY = Symbol('fsLink')


//goneErr, 項目於列舉或雜湊途中消失而不得略過時之錯誤, 訊息與代碼同系統錯誤之對外形式('operation failed (code ENOENT)')
function goneErr() {
    return opFailedErr('ENOENT')
}


//listedReader, 項目(路徑fp, 為其上層以path.resolve接上所列名稱者)之名稱是否仍在其上層之列舉內之判定函數(R-FS-LIST-01規則11): 取不到狀態(不存在)而仍列有該名者不是已消失, 而是名稱無法以字串還原(名稱不是有效Unicode, Node以U+FFFD代替)
//  連結不計(目標已刪除之掛載點型目錄連結, Windows之lstatSync亦為不存在); 每一上層只列舉一次; 上層已不存在者為否, 上層讀不到者拋出該錯誤(固定詞彙加錯誤碼)
function listedReader({ fs, path }) {
    let memo = new Map()
    return (fp) => {
        let name = path.basename(fp)
        let fdUp = path.resolve(fp.slice(0, fp.length - name.length))
        if (!memo.has(fdUp)) {
            let names = new Set()
            try {
                for (let ent of fs.readdirSync(fdUp, { withFileTypes: true })) {
                    if (ent && typeof ent.isSymbolicLink === 'function' && !ent.isSymbolicLink()) {
                        names.add(ent.name)
                    }
                }
            }
            catch (err) {
                if (!isMissing(err)) {
                    throw fsErrSan(err)
                }
            }
            memo.set(fdUp, names)
        }
        return memo.get(fdUp).has(name)
    }
}


//chkGone, 有略去之項目fps時於回傳前核對清單仍完整(R-FS-LIST-01規則7), 不完整即拋錯: 根資料夾fd仍為資料夾 → 各略去之項目仍不存在且其上層已不列有該名 → 根資料夾仍為資料夾(前後各判一次: 根於逐項核對之間移開者, 各項亦皆不存在)
//  根不是資料夾者同各函數入口檢查之固定訊息; 略去之項目又出現(含換成他種)或仍列有該名(listedReader)者為goneErr; 讀不到狀態者為該錯誤(固定詞彙加錯誤碼); 沒有略去者不取任何狀態
function chkGone(fd, fps, { fs, path }) {
    if (fps.length === 0) {
        return
    }
    let chkRoot = () => {
        let e = entryOf(fd, { fs })
        if (e.kind !== 'dir') {
            throw fsErrSan(wantErr(e, 'folder', 'invalid fd: must be an existing folder'))
        }
    }
    chkRoot()
    let isListed = listedReader({ fs, path })
    for (let fp of fps) {
        let e = entryOf(fp, { fs })
        if (e.kind === 'unknown') {
            throw fsErrSan(e.err)
        }
        if (e.kind !== 'none' || isListed(fp)) {
            throw goneErr()
        }
    }
    chkRoot()
}


//targetKind, 寫入目標之種類(不跟進連結), 同kindOne; 受保護路徑(R-FS-PROTECTED-01之isProtectedPath: 根、磁碟根、UNC分享根、裝置命名空間、最末段為'.'或'..'等, 不論存在與否)與Windows具名管道不取狀態, 歸'other'(不得被移開或取代); 判定之ENOENT、ENOTDIR以外之錯誤照拋
//  受保護路徑、具名管道與其他特殊項目皆回'other', 故不得以本函數之結果判斷是否為受保護路徑(需分辨者先以isProtectedPath判定)
function targetKind(fp, { fs }) {
    if (isProtectedPath(fp) || rePipe.test(fp)) {
        return 'other'
    }
    return kindOne(fp, fs)
}


//followTarget, opt.followLink為true時之實際寫入位置(R-FS-ATOMIC-03): fp本身為連結(種類'link')者回其所指之實際位置(逐層解析; 所指尚不存在者為其將建立之處, 同一般寫入), 其餘回原值; 解不出者(連結循環、指向具名管道、解析途中無權限)回null而由呼叫端拒收
//  只解一次, 其後之種類判定、暫存檔、就位與就位前之重判皆以此位置為準(連結於其間改指他處者不跟著改)
function followTarget(fp, { fs, path }) {
    return targetKind(fp, { fs }) === 'link' ? realPathWith(fp, null, { fs, path }) : fp
}


//FOLLOW_FS、FOLLOW_PATH, followTarget所需之相依方法(供呼叫端於相依檢查一次檢完, R-FS-DEPS-01)
let FOLLOW_FS = ['realpathSync', 'readlinkSync']
let FOLLOW_PATH = ['resolve', 'dirname', 'basename', 'join']


//sameEntryId, 新舊路徑是否為同一目錄項之兩種寫法(如Windows之只差大小寫、8.3短名與長名; R-FS-SAFE-01規則18, 改名類四函數共用): 是者回傳其識別鍵(供就位前比對), 否者回null
//  四項皆成立: ①兩者之最末段(去尾端分隔字元, fsLastName)字面不同, ②種類相同且為isDir所指者(targetKind經kindOne: 一般檔案或實體資料夾, 連結不算), ③lstatSync({ bigint: true })之dev與非0之ino相同(fileId), ④檔案之nlink為1(大於1者可能是另一名稱之硬連結, 分不出即不放行; 資料夾不看)
//  不以大小寫轉換比對名稱: 與檔案系統之規則不同, 且區分大小寫者兩名稱為兩個項目(ino不同)
//  受保護路徑(最末段為'.'、'..'等)與具名管道不取狀態(targetKind)回null; 取狀態拋錯者亦回null: 只供放行之判定, 判不出者照原流程處理(由其回報錯誤)
//  ss為選配之[原路徑, 新路徑]之bigint狀態(呼叫端已取得者交入而不另取: 檢查之值即使用之值), 未給者自取
function sameEntryId(fpOld, fpNew, isDir, { fs, path }, ss = null) {
    if (fsLastName(fpOld, { path }) === fsLastName(fpNew, { path })) {
        return null
    }
    let ps = [fpOld, fpNew]
    try {
        if (!ps.every((p) => targetKind(p, { fs }) === (isDir ? 'dir' : 'file'))) {
            return null
        }
        ss = ss || ps.map((p) => statOrNull(p, { fs }, { bigint: true }))
        let ids = ss.map((s) => (s !== null && (isDir || s.nlink === BigInt(1)) ? fileId(s) : null))
        return ids[0] === ids[1] ? ids[0] : null
    }
    catch (err) {
        return null
    }
}


//renameSameEntrySteps, 同一目錄項(sameEntryId所判定者)之改名: 直接改名(step 'commit', 經busySteps之占用類重試), 不移開舊目標、不走覆蓋退路(目標即來源, 移開等於把來源搬走), 重試用盡即拋最後一次之錯誤; 每次嘗試前以id比對兩路徑, 其間被換成他項者不改名而拋「not committed」之訊息(同commitReplace)
function* renameSameEntrySteps(fpOld, fpNew, isDir, id, st) {
    let { fs, retries, trace } = st
    let msg = isDir ? MSG_DIR_NOT_COMMITTED : MSG_FILE_NOT_COMMITTED
    st.why = 'rename'
    yield * busySteps(() => {
        chkMoveId(fpOld, id, isDir, fs, msg)
        chkMoveId(fpNew, id, isDir, fs, msg)
        fs.renameSync(fpOld, fpNew)
    }, { retries, trace, step: 'commit' })
    st.why = 'renamed'
}


//chkRemoved, 刪除之確認(R-FS-SAFE-01規則20; fsDeleteFileCore、fsDeleteFolderCore與removeEntrySteps之confirm共用): 刪除之呼叫返回後, 或刪除前判為不存在時, 以一次lstatSync確認項目已不存在(ENOENT、ENOTDIR)
//  仍存在者拋代碼E_NOT_REMOVED之狀態不合, 讀不到狀態者拋該錯誤(原值; 不當成已刪除, R-FS-STATE-01)
//  呼叫之成功不足以為據: 檔案系統可回報成功而項目仍在(如網路分享上被他行程開著之檔案, 至其關閉才消失), 取狀態亦可誤回不存在
function chkRemoved(fp, fs) {
    if (statOrNull(fp, { fs }) !== null) {
        throw fsStateErr(MSG_NOT_REMOVED, CODE_NOT_REMOVED)
    }
}


//removeEntrySteps, 刪除單一標的之「判種類＋刪除＋可重試碼之重試」之單一實作(fsDeleteFileSafeCore、fsDeleteFolderSafeCore與removeOwned共用; removeEntry為其同步執行者): 一次嘗試為「以kindOne判種類, 種類相符者刪除」, 經busySteps(資料夾之可重試碼為BUSY_CODES_DIR)
//  isDir為false者只刪一般檔案(unlinkSync), 為true者只刪實體資料夾(_fsLink之rmTree: 不進入其內之連結); 種類不合者不刪除
//  link為true者(fsDeleteByRule)只刪連結本身而不看isDir: 符號連結與junction以unlinkSync, lstat為資料夾之掛載點型目錄連結以rmdirSync(同fsCleanFolderCore), 不進入指向處
//  回傳{ out, kind }: out為'kind'時kind為所見之種類(kindOne之結果), 其餘kind為''; out為'deleted'(已刪除)、'absent'(第1次嘗試即不存在, 未刪除任何東西)、'vanished'(其後之嘗試時已不存在, 或刪除拋ENOENT、ENOTDIR而重判為不存在: 他方已刪)、'kind'(種類不合)、'foreign'(給了id而標的之dev與ino已非本次建立者: 不刪除)、'noid'(requireId為true而id為null: 無從比對, 不刪除); 刪除失敗拋出最後一次之錯誤(原值; 標的仍在而拋ENOENT者照拋)
//  id為本次建立之暫存檔或暫存資料夾、移開之舊目標之識別鍵(_fsLink之fileId, 建立或移開後以lstatSync之bigint取得; null為無從比對), 每次嘗試於刪除前以lstatSync重取比對; requireId為true者(removeOwned之清除: 資料夾第793項、暫存檔第802項③)id為null即不刪除(fail-closed), 為false者(deleteSafe: 呼叫端指定之刪除, 無本次建立之識別)只依種類刪除
//  guard(選配, 刪除資料夾之函數之工作目錄判定)為種類相符而即將刪除時呼叫之函數, 回true者不刪除而out為'guard'
//  confirm為true者(deleteSafe)以chkRemoved確認, E_NOT_REMOVED亦為可重試碼: 刪除之呼叫已返回者, 其後各次嘗試只再確認而不再刪除(其間同名之項目可能是他方新建者; 刪除擱置中之項目其種類亦可能誤報); 判為不存在而確認仍在者尚未刪除過, 下次嘗試照常判種類與刪除
function* removeEntrySteps(fp, { isDir, link = false, fs, join, retries, trace, step, id = null, requireId = false, guard = null, confirm = false }) {
    let out = ''
    let kind = ''
    let removed = false
    let codes = isDir ? BUSY_CODES_DIR : BUSY_CODES
    yield * busySteps((n) => {
        if (removed) {
            chkRemoved(fp, fs)
            return
        }
        let k = kindOne(fp, fs)
        if (k === 'none') {
            if (confirm) {
                chkRemoved(fp, fs)
            }
            out = n === 1 ? 'absent' : 'vanished'
            return
        }
        if (k !== (link ? 'link' : isDir ? 'dir' : 'file')) {
            out = 'kind'
            kind = k
            return
        }
        if (id !== null) {
            let s = statOrNull(fp, { fs }, { bigint: true })
            if (s === null) {
                out = 'vanished'
                return
            }
            if (fileId(s) !== id) {
                out = 'foreign'
                return
            }
        }
        else if (requireId) {
            out = 'noid'
            return
        }
        if (guard !== null && guard()) {
            out = 'guard'
            return
        }
        try {
            if (link && !fs.lstatSync(fp).isDirectory()) {
                fs.unlinkSync(fp)
            }
            else if (link) {
                fs.rmdirSync(fp) //對非空之實體資料夾必失敗(ENOTEMPTY), 不會誤刪內容
            }
            else if (isDir) {
                rmTree(fp, { fs, join })
            }
            else {
                fs.unlinkSync(fp)
            }
            out = 'deleted'
        }
        catch (err) {
            let code = codeOnce(err) //與busySteps共用同一次取得之碼
            if ((code === 'ENOENT' || code === 'ENOTDIR') && kindOne(fp, fs) === 'none') {
                out = 'vanished' //上列之重判即為刪除後之確認
                return
            }
            throw err
        }
        if (confirm) {
            removed = true
            chkRemoved(fp, fs)
        }
    }, { retries, trace, step, codes: confirm ? [...codes, CODE_NOT_REMOVED] : codes })
    return { out, kind }
}
function removeEntry(fp, cfg) {
    return driveSync(removeEntrySteps(fp, cfg))
}


//deleteSafe, fsDeleteFileSafeCore(isDir為false)、fsDeleteFolderSafeCore(isDir為true)與其對外函數之單一實作, 回傳結果物件, 不拋錯:
//  ①讀opt(readCoreOpt: fs、onTrace、retries; 資料夾版另path; fixed為對外函數固定之{ fs, path })→②路徑(chkFsPath)→③受保護路徑(isProtectedPath; 檔案版另拒以分隔字元結尾者)→④相依(R-FS-DEPS-01, 一次檢查全部方法)→⑤removeEntry(step 'delete'; 資料夾版以trimSep去除尾端分隔字元後之同一路徑判種類與刪除)
//  資料夾版於⑤判種類後、刪除前另拒工作目錄本身或其上層(holdsCwd, R-FS-PROTECTED-02), 訊息MSG_CWD
//  ③之拒收為固定訊息(資料夾版為種類不合之訊息, 檔案版為'invalid fp: must be a file path'), 不查狀態、不刪除; trace('done'{ ok, reason })恰一次: 成功為'deleted'、'absent'、'vanished', 失敗為'prepare'(路徑、受保護路徑、相依)、'kind'、'delete'
//  刪除與判為不存在皆經確認(removeEntrySteps之confirm); opt.useSync為false者回傳resolve同一結果物件之Promise(drive), 所用之路徑於第一次等待前定案為絕對路徑(R-FS-CWD-01), 結果之訊息維持所給之路徑
function deleteSafe(p, opt, isDir, fixed) {
    let st = newState()
    return drive(deleteSteps(p, opt, isDir, fixed, st), st)
}
function* deleteSteps(p, opt, isDir, fixed, st) {
    let msgKind = isDir ? MSG_DEL_DIR : MSG_DEL_FILE
    let trace = null
    let dctx = DIAG_NONE
    let why = 'prepare'
    let res = null
    try {

        //opt, 經readCoreOpt(不拋錯; opt非一般物件或不可讀者各鍵視為未給)
        let o = readCoreOpt(isDir ? 'fsDeleteFolderSafe' : 'fsDeleteFileSafe', opt, fixed, false, isDir)
        let fs = o.fs
        trace = o.trace
        dctx = o.dctx
        st.useSync = o.useSync
        let retries = o.retries
        let path = isDir ? o.path : null

        //check, 路徑須為非空字串(不回顯輸入值, R-FS-INVALID-PATH-01)
        let msg = chkFsPath(p, isDir ? 'fd' : 'fp')

        //check, 受保護路徑(R-FS-PROTECTED-01)不查狀態即拒收; 檔案版另拒以分隔字元結尾者(isProtectedFilePath, 與fsDeleteFileCore同一判定: Windows之lstat把'a.txt/'當成a.txt, posix之'link/'會解析至指向處)
        //  資料夾版回種類錯誤; 檔案版回'invalid fp: must be a file path'(不依存在與否; c774起與各寫入類函數之入口一致, 原為種類錯誤)
        if (!msg && (isDir ? isProtectedPath(p) : isProtectedFilePath(p))) {
            msg = isDir ? msgKind : MSG_FILE_PATH
        }

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何查詢與刪除; 資料夾版之readdirSync、realpathSync供判定其內之連結(缺漏時掛載點型目錄連結會被當成實體資料夾), rmdirSync供只移除連結本身
        if (!msg) {
            msg = isDir ? chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', 'readdirSync', 'realpathSync', 'rmdirSync', 'rmSync'], path: ['join'] }) : chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'unlinkSync'] })
        }

        if (msg) {
            res = { error: msg }
        }
        else {
            let pAt = st.useSync ? p : fsPathAbs(p, o.path)
            let tar = isDir ? realUpExist(trimSep(pAt, path), { fs, path }) : pAt //資料夾版: posix之路徑含'..'者先展開為實際位置(R-FS-OVERLAP-01規則6, 同fsDeleteFolderCore)
            why = 'delete'
            let { out, kind } = isDir && isProtectedPath(tar) ? { out: 'kind', kind: 'other' } : yield * removeEntrySteps(tar, { isDir, fs, join: isDir ? (a, b) => path.join(a, b) : null, retries, trace, step: 'delete', guard: isDir ? () => holdsCwd(tar, { fs, path }) : null, confirm: true })
            why = out
            if (out === 'guard') {
                why = 'prepare' //工作目錄本身或其上層(R-FS-PROTECTED-02), 同受保護路徑
                res = { error: MSG_CWD }
            }
            else if (out === 'kind') {
                res = { error: wantErr({ kind }, isDir ? 'folder' : 'file', msgKind) }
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
            error: toResultErrorStep(err, dctx, stepOf(why)), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤經診斷出口(R-FS-DIAG-01, step為'delete'或'prepare')
        }
    }
    fsDiagFlush(dctx) //延後之診斷於結果物件定稿後送出(R-FS-DIAG-01規則8)
    if (trace) {
        trace('done', { ok: res.error === undefined, reason: why })
    }
    return withCause(res)
}


//addLeftover, 記錄無法清除之暫存或移開之舊目標: 結果物件之leftovers({ fp, error }; error不帶路徑, R-FS-ERRMSG-01)與trace('leftover'{ step, code }); 原生錯誤經診斷出口, 每項一則(R-FS-DIAG-01規則5, detail為{ step, err }, 不含fp)
function addLeftover(st, fp, err, step) {
    st.leftovers.push({ fp, error: toResultErrorStep(err, st.dctx, step) })
    if (st.trace) {
        st.trace('leftover', { step, code: codeOnce(err) })
    }
}


//removeOwnedSteps, 清除本次建立之暫存檔(isDir為false: 只刪一般檔案)或暫存資料夾、移開之舊目標(isDir為true: 只刪實體資料夾, 不進入其內之連結, 連結本身不刪; removeOwned為其同步執行者), 經removeEntrySteps(同fsDeleteFileSafeCore、fsDeleteFolderSafeCore之判種類、刪除與重試; step 'cleanup'), 已不存在視為完成; 種類不合、已非本次建立或移開者(id不符)、識別取不到(id為null)或失敗不拋錯而記入leftovers
//  資料夾者以st.join組其內之路徑(資料夾版之Core設定); id見removeEntry; 一律須比對識別(requireId): 資料夾第793項(只依種類判定時, 其間被換成另一實體資料夾者會被遞迴刪除), 暫存檔第802項③(原只依種類清除: 774b之已知限制; 取不到識別者改為不刪而記入leftovers, 與資料夾一致)
//  種類不合(本次建立之暫存檔或暫存資料夾、移開之舊目標已成為連結、資料夾、檔案等: 即被他方換掉)與識別不符同一訊息: 資料夾MSG_DIR_NOT_OWNED(第805項③)、暫存檔MSG_NOT_OWNED(第805項主控裁定需裁示1⇒A: 原為刪除之種類訊息MSG_DEL_FILE, 原子寫入家族與fsCopyFileSafeCore)
function* removeOwnedSteps(fp, isDir, st, id = null) {
    try {
        let { out } = yield * removeEntrySteps(fp, { isDir, fs: st.fs, join: st.join, retries: st.retries, trace: st.trace, step: 'cleanup', id, requireId: true })
        if (out === 'kind' || out === 'foreign') {
            throw fsStateErr(isDir ? MSG_DIR_NOT_OWNED : MSG_NOT_OWNED, 'E_REPLACED')
        }
        if (out === 'noid') {
            throw fsStateErr(isDir ? MSG_DIR_NO_ID : MSG_NO_ID, 'E_NO_ID')
        }
        return true
    }
    catch (err) {
        addLeftover(st, fp, err, 'cleanup')
        return false
    }
}
function removeOwned(fp, isDir, st, id = null) {
    return driveSync(removeOwnedSteps(fp, isDir, st, id))
}
function removeOwnedAsync(fp, isDir, st, id = null) {
    return driveAsync(removeOwnedSteps(fp, isDir, st, id))
}


//isOwned, 狀態s(bigint, 非null)是否仍為本次所記之項目: 識別鍵(dev與ino)相同且種類未變(isDir為true者須為資料夾, false者須為一般檔案)
//  種類須併看: 刪除後立即新建者可取得同一ino(Linux之ext4、overlayfs等), 只比dev與ino分不出檔案已被換成資料夾; 同種類而取得同一ino者仍分不出(R-FS-SAFE-01之已知限制)
//  s由注入之fs回傳而無該判定方法者只比識別鍵
function isOwned(s, id, isDir) {
    if (fileId(s) !== id) {
        return false
    }
    let m = isDir ? 'isDirectory' : 'isFile'
    return typeof s[m] !== 'function' || s[m]()
}


//chkMoveId, 資料夾就位(commit)與移回(restore)之每次嘗試於rename之前(該次'attempt'事件之後)比對所記之識別(第802項②, 比照commitTmp之暫存檔識別): id非null而項目仍在且dev與ino不同或種類已變者(isOwned; 已被他方換成另一項目)拋訊息msg、代碼E_REPLACED之狀態不合(非占用類, retryBusy不重試); id為null(取不到)者不比對; 已不存在者交由rename回報; 只縮小而不能消除路徑式操作之競態(比對與rename之間)
function chkMoveId(fp, id, isDir, fs, msg) {
    if (id === null) {
        return
    }
    let s = statOrNull(fp, { fs }, { bigint: true })
    if (s !== null && !isOwned(s, id, isDir)) {
        throw fsStateErr(msg, 'E_REPLACED')
    }
}


//guardDevName, 目標之最末段與opt.backupName回傳之名稱皆為Windows保留裝置名(如目標'con.zip'之備份名'con.zip.bak')而名稱與目標不同者, 前加'_'(第1369項⓪之四): 目標名本身即為保留名者, 以目標名衍生之備份名本不通過嚴格檔名檢查而整筆拒收
//  與目標同名(不分大小寫)者、目標非保留名者原樣交下一步檢查
function guardDevName(name, to, path) {
    if (!isWinDevName(name)) {
        return name
    }
    let base = to.slice(siblingOf(to, '', path).length)
    if (!isWinDevName(base) || name.toLowerCase() === base.toLowerCase()) {
        return name
    }
    return `_${name}`
}


//backupPathOf, opt.backupName之呼叫與檢查(第1342項②): 以fn(to)取備份之檔名, 置於to之同一上層資料夾; 回傳{ bak }或{ error }(回傳值無效為說明字串, 該名稱已被占用為代碼EEXIST之狀態不合); 函數拋錯照拋
//  檔名須為原始字串且過Windows之嚴格檔名規則(同chkPath之segment, 不依執行平台: 不含分隔字元、不為'.'與'..'、不為保留裝置名等; 目標名為保留裝置名者先經guardDevName), 且該名稱之項目須不存在(含原資料夾、原檔與目標本身)
//  回傳值由本庫消費: async函數等回傳之原生Promise非字串而拒收, 其拒絕另標記已處理(R-CALLBACK-01規則4)
//  toGiven為交給fn之路徑, 預設同to; 非同步模式之to已定案為絕對路徑, 交給fn者仍為同步模式所交之寫法
function backupPathOf(fn, to, { fs, path }, toGiven = to) {
    let name = fn(toGiven)
    pmMarkHandled(name)
    if (typeof name === 'string') {
        name = guardDevName(name, to, path)
    }
    if (typeof name !== 'string' || !isFileName(name, { platform: 'win32', win32Strict: true })) {
        return { error: MSG_BAK_NAME }
    }
    let bak = siblingOf(to, name, path)
    if (targetKind(bak, { fs }) !== 'none') {
        return { error: fsStateErr(MSG_BAK_TAKEN, 'EEXIST') }
    }
    return { bak }
}


//commitReplaceSteps(commitReplace為其同步執行者), 以from改名取代to(資料夾: fsCopyFolderSafeCore、fsRenameFolderSafeCore; 檔案: fsRenameFileSafeCore之覆蓋退路, 第1342項①; isDir為true者from與to為資料夾, 預設true), 各步之rename與刪除皆經busySteps:
//  ①exists(to為既存之實體資料夾或一般檔案且呼叫端已同意取代)時先把to改名移開(step 'backup'): 至bakPath(呼叫端之opt.backupName; 每次嘗試前重判該名稱不存在, 已存在者拋MSG_BAK_TAKEN而不移開), 未給('')則至同資料夾之暫存名; 失敗即拋錯(to不動)
//  ②from改名為to(step 'commit'; 每次嘗試前先以targetKind重判to之種類, 非'none'者拋tarErr(種類)而不就位〔第805項②, 比照commitTmp: Windows之rename可把資料夾改名蓋掉其間出現之檔案, 其他平台可取代其間出現之空資料夾〕, 再比對fromId, 已被換成他項者拋「not committed」之訊息而不就位); 失敗時把移開者改名移回to(step 'restore'; 每次嘗試前比對bakId, 已被換成他項者不移回; 再重判to之種類, 非'none'者〔他方於其間放入項目〕不移回而記MSG_DIR_RESTORE_TAKEN〔第805項②: 否則移回會蓋掉他方之檔案〕)再拋出commit之錯誤; 移回失敗或不移回者, 移開之位置之項目不刪除, 記入leftovers(step 'restore')
//  ③成功後刪除移開者(step 'cleanup', 經removeOwned; 資料夾不進入其內之連結; 比對expectId, 已被換成他項或識別取不到者不刪), 刪除失敗不視為失敗(新內容已就位), 記入leftovers
//  兩項重判與比對皆為狀態不合(代碼EEXIST、ENOTDIR、EISDIR、EINVAL、E_REPLACED, 非占用類, retryBusy不重試), 只縮小而不能消除路徑式操作之競態(重判與rename之間)
//  expectId為呼叫端判定目標種類時所記之識別(ownedId; 第793項): 判定之後、移回或清除之前(含移開之前, 如複製至暫存資料夾之期間)目標被換成他項者, 移開之物與之不符而不移回(第802項②)、不刪; null為取不到(移回時不比對, 清除時不刪: fail-closed只用於不可回復之刪除)
//  fromId為from之識別(fsCopyFolderSafeCore之暫存資料夾於建立後所記之st.stageId, 第802項②; fsRenameFolderSafeCore、fsRenameFileSafeCore之原資料夾、原檔於入口判定種類時所記者, 第805項①), null為取不到而不比對(改名不刪除內容)
//  tarErr為(種類)=>呼叫端之目標錯誤(就位前目標已非'none'時之error; 呼叫端以入口判定同一組訊息: 未同意取代或其間出現之同種項目為「不得已存在」, 同意取代而為他種項目為種類訊息)
//  st.why依步驟更新('backup'、'rename'、'restore'), 成功為'replaced'(取代既有)或'renamed'; st.moved於from已成為to時設為true
function* commitReplaceSteps(from, to, { isDir = true, exists, avoid = '', bakPath = '', expectId = null, fromId = null, tarErr }, st) {
    let { fs, retries, trace } = st
    let msgNotCommitted = isDir ? MSG_DIR_NOT_COMMITTED : MSG_FILE_NOT_COMMITTED
    let msgNotRestored = isDir ? MSG_DIR_NOT_RESTORED : MSG_FILE_NOT_RESTORED

    //backup, 既有目標先移開; 移回與清除時比對判定種類時所記之識別(檢查之值即使用之值)
    let bak = ''
    let bakId = null
    if (exists) {
        st.why = 'backup'
        let b = bakPath !== '' ? bakPath : tmpPathOf(to, avoid)
        yield * busySteps(() => {
            if (bakPath !== '' && targetKind(b, { fs }) !== 'none') {
                throw fsStateErr(MSG_BAK_TAKEN, 'EEXIST') //呼叫端命名之備份名於其間出現項目者不移開(rename會蓋掉之)
            }
            fs.renameSync(to, b)
        }, { retries, trace, step: 'backup' })
        bak = b
        bakId = expectId
    }

    //commit, 就位前重判目標之種類(不蓋掉他方其間放入之項目)並比對from之識別(不把他方之資料夾搬到目標), 失敗則restore
    st.why = 'rename'
    try {
        yield * busySteps(() => {
            let k = targetKind(to, { fs })
            if (k !== 'none') {
                throw tarErr(k)
            }
            chkMoveId(from, fromId, isDir, fs, msgNotCommitted)
            fs.renameSync(from, to)
        }, { retries, trace, step: 'commit' })
    }
    catch (err) {
        if (bak !== '') {
            try {
                yield * busySteps(() => {
                    chkMoveId(bak, bakId, isDir, fs, msgNotRestored) //移開者已被他方換掉者不移回(他方之項目不得被搬到目標)
                    if (targetKind(to, { fs }) !== 'none') {
                        throw fsStateErr(MSG_DIR_RESTORE_TAKEN, 'EEXIST') //目標已被他方放入項目者不移回(不蓋掉他方之項目)
                    }
                    fs.renameSync(bak, to)
                }, { retries, trace, step: 'restore' })
            }
            catch (errRestore) {
                st.why = 'restore'
                addLeftover(st, bak, errRestore, 'restore') //舊內容(或他方之項目)留在此處, 不得清除
            }
        }
        throw err
    }
    st.moved = true
    st.why = exists ? 'replaced' : 'renamed'

    //cleanup, 刪除移開之舊目標(只刪識別與移開時相同者)
    if (bak !== '') {
        yield * removeOwnedSteps(bak, isDir, st, bakId)
    }
}
function commitReplace(from, to, cfg, st) {
    driveSync(commitReplaceSteps(from, to, cfg, st))
}


//commitTmpSteps, 以本次建立之暫存檔改名取代目標檔(原子寫入家族、fsCopyFileSafeCore與fsBuildWriteStreamText之opt.atomic共用; step 'commit', 經busySteps之占用類重試),每次嘗試於rename之前(該次'attempt'事件之後)重判(774b外審sol R11):
//  ①目標種類(targetKind, 不跟進連結): 'none'、'file'以外(資料夾、連結、特殊項目)拋訊息msgKind之狀態不合(wantErr; msgKind為函數者以(種類)取得錯誤), 不重試(Windows之rename遇資料夾、junction亦回EPERM, 不得當成占用而重試: EPERM兼指種類不合)
//  ②暫存檔之識別: 已非本次建立者(被他方換掉; 含種類已非一般檔案, isOwned)拋MSG_TMP_REPLACED(代碼E_REPLACED), 不就位他方之內容(其後之清除依removeOwned之比對不刪而記入leftovers); 已不存在者交由rename回報
//    取不到暫存檔之狀態者(lstatSync拋錯)拋該錯誤而不就位, 占用類重試後仍取不到即失敗; 建立後未取得識別(st.tmpId為null)者亦須取得狀態, 以該次之識別補記, 檔案系統不提供ino者無從比對而照常就位
//  兩項只縮小而不能消除路徑式操作之競態(重判與rename之間)
//  chk(選配, fsCopyFileSafeCore之opt.expected): 同樣於每次嘗試之rename之前呼叫, 拋錯即不改名(內容之驗證緊接改名, 觀察回調或重試等候期間之原地改寫亦擋下)
//  chkCommit為其每次嘗試之重判(①②); commitTmp為其同步執行者, commitTmpAsync則等待不阻塞(資料夾同步、串流寫檔用)
function chkCommit(tmp, fp, st, msgKind) {
    let fs = st.fs
    let k = targetKind(fp, { fs })
    if (k !== 'none' && k !== 'file') {
        throw typeof msgKind === 'function' ? msgKind(k) : wantErr({ kind: k }, 'file', msgKind)
    }
    let s = statOrNull(tmp, { fs }, { bigint: true })
    if (st.tmpId === null) {
        st.tmpId = fileId(s)
    }
    else if (s !== null && !isOwned(s, st.tmpId, false)) {
        throw fsStateErr(MSG_TMP_REPLACED, 'E_REPLACED')
    }
}
function* commitTmpSteps(tmp, fp, st, msgKind, chk = null) {
    yield * busySteps(() => {
        chkCommit(tmp, fp, st, msgKind)
        if (chk !== null) {
            chk()
        }
        st.fs.renameSync(tmp, fp)
    }, { retries: st.retries, trace: st.trace, step: 'commit' })
}
function commitTmp(tmp, fp, st, msgKind, chk = null) {
    driveSync(commitTmpSteps(tmp, fp, st, msgKind, chk))
}
async function commitTmpAsync(tmp, fp, st, msgKind) {
    await driveAsync(commitTmpSteps(tmp, fp, st, msgKind))
}


//finishSteps, Core之收尾: 清除尚未就位之暫存(st.tmp檔案或st.stage資料夾), 有無法清除者於結果物件附leftovers, 通知trace('done'{ ok, reason }); 不拋錯; finish為其同步執行者(原子寫入家族用)
function* finishSteps(res, st) {
    if (st.tmp !== '') {
        yield * removeOwnedSteps(st.tmp, false, st, st.tmpId)
    }
    if (st.stage !== '' && !st.moved) {
        yield * removeOwnedSteps(st.stage, true, st, st.stageId)
    }
    if (st.leftovers.length > 0) {
        res = { ...res, leftovers: st.leftovers }
    }
    fsDiagFlush(st.dctx) //主錯誤與leftovers之診斷於清除與結果物件定稿後依序送出(R-FS-DIAG-01規則8, 外審B F05: 出口不得改變同次操作之結果)
    if (st.trace) {
        st.trace('done', { ok: res.error === undefined, reason: st.why })
    }
    return withCause(res) //置於展開leftovers之後(展開不帶不列舉屬性)
}
function finish(res, st) {
    return driveSync(finishSteps(res, st))
}


//runWork, 複製與改名4個Core之共用外框: work為主流程之步驟(產生器函數, 依序收兩路徑、opt、st、fixed; 成功與輸入無效回傳結果物件, 失敗拋錯), 拋出之錯誤於此轉為結果物件(單一淨化點resultErrorOf), 其後收尾; 回傳結果物件, opt.useSync為false者為resolve該物件之Promise(不reject)
function runWork(work, a, b, opt, fixed) {
    let st = newState()
    return drive(workSteps(work, a, b, opt, fixed, st), st)
}
function* workSteps(work, a, b, opt, fixed, st) {
    let res = null
    try {
        res = yield * work(a, b, opt, st, fixed)
    }
    catch (err) {
        res = {
            error: resultErrorOf(err, st), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤經診斷出口一次(R-FS-DIAG-01, label依對外函數名, detail.step依st.why)
        }
    }
    return yield * finishSteps(res, st)
}


//newState, Core之共享狀態: useSync(讀得opt.useSync之前為true)、fs、trace、retries、join(資料夾之清除組其內之路徑)供收尾使用; tmp為已建立而尚未取代目標之暫存檔(tmpId為其建立後〔或建立中途失敗時〕之識別鍵, null為取不到: 就位時不比對, 清除時不刪除〔第802項③〕), stage為已建立之暫存資料夾(stageId為其建立後之識別鍵, null為取不到而清除時不刪除; moved為true代表已就位), 空字串代表無須清除; why為trace('done')之reason; leftovers為無法清除者
//  dctx為診斷出口之快照(readCoreOpt之dctx, 其前為DIAG_NONE), at為複製資料夾出錯處之相對路徑({ rel }; fsCopyFolderSafeCore之copy步設定, 其餘為null)
function newState() {
    return { useSync: true, fs: null, trace: null, retries: 3, join: null, tmp: '', tmpId: null, stage: '', stageId: null, moved: false, why: 'prepare', leftovers: [], dctx: DIAG_NONE, at: null }
}


//resultErrorOf, Safe系(runCore)與原子寫入家族(fsWriteAtomic)之主錯誤之單一淨化點(R-FS-DIAG-01規則6, 主控裁示3、4): 回傳同toResultError; 原生錯誤經診斷出口一次, label依對外函數名, detail為{ step, err }(step由st.why對應), copy步而有st.at者另帶rel
function resultErrorOf(err, st) {
    let step = stepOf(st.why)
    return toResultErrorStep(err, st.dctx, step, step === 'copy' && st.at !== null ? st.at.rel : undefined)
}


//ownedId, 本次以排他方式建立之暫存檔、暫存資料夾或本次移開之舊目標(資料夾)之識別鍵(lstatSync之bigint取得之dev與ino, _fsLink之fileId); 取不到(不存在、無ino、lstatSync拋錯)為null(清除時不刪除: removeOwned之requireId, 暫存檔與資料夾皆然〔第802項③〕; 就位與移回時不比對)
function ownedId(fp, fs) {
    try {
        return fileId(statOrNull(fp, { fs }, { bigint: true }))
    }
    catch (err) {
        return null
    }
}


export {
    BUSY_CODES,
    BUSY_CODES_DIR,
    codeOf,
    codeOnce,
    busySteps,
    retryBusy,
    drive,
    trimSep,
    siblingOf,
    tmpPathOf,
    readRetries,
    readBool,
    readCoreOpt,
    kindOne,
    entryOf,
    wantErr,
    GONE_KEY,
    HASHED_KEY,
    SKIP_KEY,
    BROKEN_KEY,
    LINK_KEY,
    goneErr,
    listedReader,
    chkGone,
    targetKind,
    followTarget,
    FOLLOW_FS,
    FOLLOW_PATH,
    sameEntryId,
    renameSameEntrySteps,
    chkRemoved,
    removeEntry,
    removeEntrySteps,
    deleteSafe,
    removeOwned,
    removeOwnedAsync,
    backupPathOf,
    commitReplaceSteps,
    commitReplace,
    commitTmpSteps,
    commitTmp,
    commitTmpAsync,
    finish,
    runWork,
    newState,
    resultErrorOf,
    ownedId
}
