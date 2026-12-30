import { fsDiagCtxRd, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import { fsStateErr, fsErrAs } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import { rePipe } from './_fsLink.mjs'
import { codeOf, entryOf, wantErr } from './_fsSafe.mjs'


//固定訊息(不帶路徑, V20): 路徑已存在而不是資料夾
let MSG_KIND = 'invalid fd: must be a folder or not exist'


/**
 * 後端nodejs建立資料夾
 *
 * Windows上，fd之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fd: must not contain a name that is reserved on Windows or ends with a dot or space'，已存在者亦同，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fd: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fd: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、mkdirSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync'(不帶輸入值)
 * @param {Object} [opt.path] 選配之path物件，只用以決定平台語意：sep為反斜線者視為Windows(名稱之限制見上)，未給或不提供sep者依執行平台
 * @param {Boolean} [opt.followLink=false] 輸入既有之連結是否跟進判定布林值，true時路徑為指向資料夾之連結(符號連結、junction)者視為資料夾已存在(回傳success為'input folder is already exists: <fd>'，不建立)，判定同fsIsFolderCore之opt.followLink；須為原始布林，非預期之輸入(含'true'、1、包裝物件)視為未給(取預設false)，預設false(連結一律為error，code為'ENOTDIR')
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入建立失敗(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：建立失敗之診斷(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCreateFolder] can not create folder'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，opt.debug之警告以(msg, { fn, reason, key })呼叫；給予時皆只交給它而不寫console，未給則診斷不輸出、警告寫console.warn；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(只讀自有屬性，每鍵只讀一次，警告與診斷共用)，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息('done: <fd>'，資料夾已存在者為'input folder is already exists: <fd>')，提供鍵error代表錯誤：引數無效(路徑須為非空字串且不含NUL字元，無效時如'invalid <參數名>: must be a non-empty string'，不帶輸入值)與相依無效為說明字串，其餘為帶code之Error物件。資料夾之狀態只取一次：路徑已存在但不是資料夾(檔案、連結或特殊項目；opt.followLink為true者指向資料夾之連結除外)時error之message為'invalid fd: must be a folder or not exist'、code為'ENOTDIR'；狀態讀不到(如無權限、開啟之檔案過多)時不視為不存在，不建立任何資料夾，error之code為系統錯誤碼。Node原生錯誤(如EPERM)之訊息帶出路徑，error之message改為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得。由error.code可判斷再試是否有用：EBUSY、EPERM、EACCES可能為暫時，ENOTDIR代表該路徑或其中某一段不是資料夾；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsCreateFolder
 *
 */
function fsCreateFolderCore(fd, opt = {}) {
    return createFolderWith(fd, opt, null)
}


//createFolderWith, fsCreateFolderCore與對外fsCreateFolder共用之單一實作: fsFixed為對外函數固定之內建fs(不讀opt.fs), Core為null(取opt.fs)
function createFolderWith(fd, opt, fsFixed) {
    //rd, opt只判定一次(同readCoreOpt: 經同一份getOptReader, 非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7; ws1043c外審B F07: 原先fsDepsOpt與getOptReader各判定一次, 第二次判定拋錯者失去診斷出口); 對外函數之fs固定不讀opt.fs與opt.path
    //  警告與診斷共用同一次讀取(R-FS-DIAG-01規則7, ws1043c B04): 入口依序預讀fs(Core)、funLog、logDetail、path(Core)、followLink, 其後讀debug(getOptReader於建立時讀), debug為true時之警告沿用已讀之funLog, getter只呼叫一次; 皆先於路徑與相依之檢查(破壞性變更第125項②)
    //  followLink於入口快照(其後讀debug等鍵之存取器改寫之亦不影響), 其檢測與警告於下方原位置(路徑無效者不檢測、不警告)
    let rd = getOptReader('wsemi fsCreateFolder', opt, { keys: fsFixed !== null ? ['funLog', 'logDetail', 'followLink'] : ['fs', 'funLog', 'logDetail', 'path', 'followLink'] })
    let dctx = fsDiagCtxRd(rd, 'fsCreateFolder', 'create folder')

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fd, 'fd')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    try {

        //fs
        let fs = fsFixed !== null ? fsFixed : rd.read('fs')

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01), 已存在者亦同; opt.path只供平台語意
        let msgName = chkFsWinName(fd, 'fd', fsFixed !== null ? {} : { path: rd.read('path') }, true)
        if (msgName) {
            return {
                error: msgName,
            }
        }

        //followLink(排程第917項, dp916回饋#12; K3寬鬆: 非預期視為未給; 只讀一般物件之自有屬性, 不拋錯; 經入口之rd, 警告之出口同診斷)
        let followLink = rd('followLink', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

        //entryOf, 狀態只取一次, 依其種類分流(R-FS-STATE-01): 讀不到狀態者不當成不存在, 不建立; followLink為true者指向資料夾之連結亦為'dir'; 置於try內: 不合者之錯誤一律拋至下方之單一出口(讀不到狀態者出診斷, 種類不合者不出)
        let e = entryOf(fd, { fs, followLink })

        //check, 資料夾已存在視為成功
        if (e.kind === 'dir') {
            return {
                success: 'input folder is already exists: ' + fd
            }
        }

        //check, 已存在而不是資料夾(檔案、連結、特殊項目)或讀不到狀態
        if (e.kind !== 'none') {
            throw wantErr(e, 'folder', MSG_KIND)
        }

        //mkdirSync, 不存在則自動建立(含上層); EEXIST代表取狀態之後該路徑本身出現檔案, 屬種類不合(同上之訊息與代碼), 其餘原樣(上層為檔案者系統即回ENOTDIR); 不經mkdirDeep: 兩者之訊息不同
        try {
            fs.mkdirSync(fd, { recursive: true })
        }
        catch (err) {
            if (codeOf(err) === 'EEXIST') {
                throw fsStateErr(MSG_KIND, 'ENOTDIR')
            }
            throw err
        }

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error(含狀態不合)或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fd
    }
}


//createFolderRaw, createFolderWith之拋原錯誤模式(內部; R-FS-MKDIR-CHK-01): 供以「該資料夾須可用」為前提之內部呼叫(寫檔、複製、改名之上層資料夾, 複製之目標子資料夾, 清空時建立目標)
//  沒有要建立之資料夾(fd為''或無效: 上層推導為工作目錄、磁碟根、UNC共用根等, R-FS-PARENT-01規則3)者不動, 同修前經createFolderWith之路徑檢查而不建立
//  已為資料夾者(entryOf跟進連結: 指向資料夾之連結視為可用, 經連結寫入)不動; 其餘(不存在、種類不符、懸空或互相指向之連結、讀不到狀態)一律交mkdirDeep, 以建立之結果為準, 不自行判定; mkdirSync用到時才檢查(缺漏拋與createFolderWith相同之說明字串)
//  錯誤原樣拋出(不轉結果物件、不淨化), 惟該路徑或其上層某一段為檔案者一律為ENOTDIR(mkdirDeep), 由呼叫端之單一淨化點處理(錯誤碼正確、可出診斷)
//  Windows具名管道之命名空間(輸出為本機具名管道者之上層, 如'\\.\pipe\'、名稱含'\'者'\\.\pipe\a')不是檔案系統, 不建立(修前之建立結果被丟棄, 照常寫入管道; mkdir於名稱含'\'者得EPERM)
function createFolderRaw(fd, fs) {
    if (chkFsPath(fd, 'fd') !== null) {
        return
    }
    if (rePipe.test(fd)) {
        return
    }
    if (entryOf(fd, { fs, followLink: true }).kind === 'dir') {
        return
    }
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync'] })
    if (msgDeps) {
        throw msgDeps
    }
    mkdirDeep(fd, fs)
}


//mkdirDeep, 建立上層資料夾(含其上層)之單一實作(R-FS-MKDIR-CHK-01): mkdirSync(recursive), 已存在之資料夾與指向資料夾之連結不視為錯誤
//  錯誤碼EEXIST(該路徑本身已是檔案)改拋ENOTDIR(經fsErrAs登記原錯誤, 診斷與cause仍交出原錯誤), 其餘原樣拋出: 上層路徑中某一段為檔案者因而一律為ENOTDIR, 對外之EEXIST只表示「新路徑之名稱已被占用」
//  供createFolderRaw與自行推導上層之Safe系、原子寫入家族(已檢查mkdirSync者); createFolderWith須分辨路徑本身與其上層, 不經此
function mkdirDeep(fd, fs) {
    try {
        fs.mkdirSync(fd, { recursive: true })
    }
    catch (err) {
        throw codeOf(err) === 'EEXIST' ? fsErrAs(err, 'ENOTDIR') : err
    }
}


export { createFolderWith, createFolderRaw, mkdirDeep }
export default fsCreateFolderCore
