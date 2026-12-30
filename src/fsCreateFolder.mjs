import fs from 'fs'
import { createFolderWith } from './fsCreateFolderCore.mjs'


/**
 * 後端nodejs建立資料夾
 *
 * Windows上，fd之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fd: must not contain a name that is reserved on Windows or ends with a dot or space'，已存在者亦同，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fd: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fd: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，固定使用內建fs(不讀opt.fs)，預設{}
 * @param {Boolean} [opt.followLink=false] 輸入既有之連結是否跟進判定布林值，true時路徑為指向資料夾之連結(符號連結、junction)者視為資料夾已存在(回傳success，不建立)，非預期之輸入視為未給，預設false(連結一律為error，message為'invalid fd: must be a folder or not exist'、code為'ENOTDIR')
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入建立失敗(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：建立失敗之診斷(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCreateFolder] can not create folder'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，opt.debug之警告以(msg, { fn, reason, key })呼叫；給予時皆只交給它而不寫console，未給則診斷不輸出、警告寫console.warn；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(只讀自有屬性，每鍵只讀一次，警告與診斷共用)，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息('done: <fd>'，資料夾已存在者為'input folder is already exists: <fd>')，提供鍵error代表錯誤：引數無效(路徑須為非空字串且不含NUL字元，無效時如'invalid <參數名>: must be a non-empty string'，不帶輸入值)與相依無效為說明字串，其餘為帶code之Error物件。資料夾之狀態只取一次：路徑已存在但不是資料夾(檔案、連結或特殊項目；opt.followLink為true者指向資料夾之連結除外)時error之message為'invalid fd: must be a folder or not exist'、code為'ENOTDIR'；狀態讀不到(如無權限、開啟之檔案過多)時不視為不存在，不建立任何資料夾，error之code為系統錯誤碼。Node原生錯誤(如EPERM)之訊息帶出路徑，error之message改為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得。由error.code可判斷再試是否有用：EBUSY、EPERM、EACCES可能為暫時，ENOTDIR代表該路徑或其中某一段不是資料夾；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsCreateFolder'
 *
 *     let b1 = fsIsFolder(fdt)
 *     console.log('fsCreateFolder(before)', b1)
 *     ms.push({ 'fsCreateFolder(before)': b1 })
 *
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let b2 = fsIsFolder(fdt)
 *     console.log('fsCreateFolder(after)', b2)
 *     ms.push({ 'fsCreateFolder(after)': b2 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsCreateFolder(before) false
 * // fsCreateFolder(after) true
 * // ms [
 * //   { 'fsCreateFolder(before)': false },
 * //   { 'fsCreateFolder(after)': true }
 * // ]
 *
 */
function fsCreateFolder(fd, opt = {}) {
    return createFolderWith(fd, opt, fs)
}


export default fsCreateFolder
