import fsExistsCore from './fsExistsCore.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import { fsDiagCtxRd, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import getOptReader from './getOptReader.mjs'
import { rePipe } from './_fsLink.mjs'


/**
 * 後端nodejs建立資料夾
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFolderCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、mkdirSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync'(不帶輸入值)
 * @param {Boolean} [opt.followLink=false] 輸入既有之連結是否跟進判定布林值，true時路徑為指向資料夾之連結(符號連結、junction)者視為資料夾已存在(回傳success為'input folder is already exists: <fd>'，不建立)，判定同fsIsFolderCore之opt.followLink；須為原始布林，非預期之輸入(含'true'、1、包裝物件)視為未給(取預設false)，預設false(連結一律為error)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入建立失敗(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：建立失敗之診斷(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCreateFolder] can not create folder'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，opt.debug之警告以(msg, { fn, reason, key })呼叫；給予時皆只交給它而不寫console，未給則診斷不輸出、警告寫console.warn；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(只讀自有屬性，每鍵只讀一次，警告與診斷共用)，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑已存在但不是資料夾(檔案或連結；opt.followLink為true者指向資料夾之連結除外)時error為說明字串'invalid fd: must be a folder or not exist'；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)；成功訊息('done: <fd>'、資料夾已存在之'input folder is already exists: <fd>')維持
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
    //rd, opt只判定一次(同readCoreOpt: 經同一份getOptReader, 非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7; ws1043c外審B F07: 原先fsDepsOpt與getOptReader各判定一次, 第二次判定拋錯者失去診斷出口); 對外函數之fs固定不讀opt.fs
    //  警告與診斷共用同一次讀取(R-FS-DIAG-01規則7, ws1043c B04): 入口依序預讀fs(Core)、funLog、logDetail、followLink, 其後讀debug(getOptReader於建立時讀), debug為true時之警告沿用已讀之funLog, getter只呼叫一次; 皆先於路徑與相依之檢查(破壞性變更第125項②)
    //  followLink於入口快照(其後讀debug等鍵之存取器改寫之亦不影響), 其檢測與警告於下方原位置(路徑無效者不檢測、不警告)
    let rd = getOptReader('wsemi fsCreateFolder', opt, { keys: fsFixed !== null ? ['funLog', 'logDetail', 'followLink'] : ['fs', 'funLog', 'logDetail', 'followLink'] })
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

        //followLink(排程第917項, dp916回饋#12; K3寬鬆: 非預期視為未給; 只讀一般物件之自有屬性, 不拋錯; 經入口之rd, 警告之出口同診斷)
        let followLink = rd('followLink', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

        //check, 需先判斷; 前置檢查置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯; followLink為true者指向資料夾之連結亦視為已存在
        if (fsIsFolderCore(fd, { fs, followLink })) {
            return {
                success: 'input folder is already exists: ' + fd //若資料夾存在則視為成功, 故需先判斷
            }
        }

        //check
        if (fsExistsCore(fd, { fs })) {
            return {
                error: 'invalid fd: must be a folder or not exist' //若存在但又不是資料夾, 可能是檔案或符號連結, 則一律視為錯誤(訊息不帶路徑, V20)
            }
        }

        //mkdirSync
        fs.mkdirSync(fd, { recursive: true }) //不存在則自動建立

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fd
    }
}


//createFolderRaw, createFolderWith之拋原錯誤模式(內部; R-FS-MKDIR-CHK-01): 供以「該資料夾須可用」為前提之內部呼叫(寫檔、複製、改名之上層資料夾, 複製之目標子資料夾, 清空時建立目標)
//  沒有要建立之資料夾(fd為''或無效: 上層推導為工作目錄、磁碟根、UNC共用根等, R-FS-PARENT-01規則3)者不動, 同修前經createFolderWith之路徑檢查而不建立
//  已為資料夾者不動: 先以實體資料夾判定(同修前之第一道判定, 只用lstatSync), 再以跟進連結判定(指向資料夾之連結視為可用, 同修前經連結寫入之行為); 否則以mkdirSync(recursive)建立, mkdirSync用到時才檢查(缺漏拋與createFolderWith相同之說明字串)
//  任何錯誤原樣拋出(不轉結果物件、不淨化; 路徑為檔案得EEXIST、上層為檔案得ENOTDIR), 由呼叫端之單一淨化點處理(錯誤碼正確、可出診斷)
//  Windows具名管道之命名空間(輸出為本機具名管道者之上層, 如'\\.\pipe\'、名稱含'\'者'\\.\pipe\a')不是檔案系統, 不建立(修前之建立結果被丟棄, 照常寫入管道; mkdir於名稱含'\'者得EPERM)
function createFolderRaw(fd, fs) {
    if (chkFsPath(fd, 'fd') !== null) {
        return
    }
    if (rePipe.test(fd)) {
        return
    }
    if (fsIsFolderCore(fd, { fs })) {
        return
    }
    if (fsIsFolderCore(fd, { fs, followLink: true })) {
        return
    }
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync'] })
    if (msgDeps) {
        throw msgDeps
    }
    fs.mkdirSync(fd, { recursive: true })
}


export { createFolderWith, createFolderRaw }
export default fsCreateFolderCore
