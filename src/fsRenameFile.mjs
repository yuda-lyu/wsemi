import fs from 'fs'
import fsRenameFileCore from './fsRenameFileCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs重新命名檔案
 *
 * Windows上，fpNew之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpNew: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpNew: must be a file path'，上層資料夾名之訊息為'invalid fpNew: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpNew: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpOld 輸入檔案原本路徑字串
 * @param {String} fpNew 輸入檔案更名路徑字串
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsRenameFileCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsRenameFile] can not rename file'，detail為原錯誤，其path、dest遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsRenameFileCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fpOld: must be a file path'或'invalid fpNew: must be a file path'，不建立資料夾亦不改名；fpNew已存在時error之訊息為'invalid fpNew: must not already exist'(code：'EEXIST')，惟fpNew為fpOld同一目錄項之另一寫法(如Windows之只差大小寫)且無其他硬連結者直接改名(細節見fsRenameFileCore)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsRenameFile'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fpSrc = `${fdt}/abc/${fn}`
 *     let fpTar = `${fdt}/def/ijk/${fn}`
 *
 *     fsWriteText(fpSrc, 'xyz')
 *
 *     let b1 = fsIsFile(fpSrc)
 *     console.log('fsRenameFile(src)(before)', b1)
 *     ms.push({ 'fsRenameFile(src)(before)': b1 })
 *
 *     let b2 = fsIsFile(fpTar)
 *     console.log('fsRenameFile(tar)(before)', b2)
 *     ms.push({ 'fsRenameFile(tar)(before)': b2 })
 *
 *     let r = fsRenameFile(fpSrc, fpTar)
 *     console.log('fsRenameFile', r)
 *     ms.push({ 'fsRenameFile': r })
 *
 *     let b3 = fsIsFile(fpSrc)
 *     console.log('fsRenameFile(src)(after)', b3)
 *     ms.push({ 'fsRenameFile(src)(after)': b3 })
 *
 *     let b4 = fsIsFile(fpTar)
 *     console.log('fsRenameFile(tar)(after)', b4)
 *     ms.push({ 'fsRenameFile(tar)(after)': b4 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsRenameFile(src)(before) true
 * // fsRenameFile(tar)(before) false
 * // fsRenameFile { success: 'done: ./_test_fsRenameFile/def/ijk/t1.txt' }
 * // fsRenameFile(src)(after) false
 * // fsRenameFile(tar)(after) true
 * // ms [
 * //   { 'fsRenameFile(src)(before)': true },
 * //   { 'fsRenameFile(tar)(before)': false },
 * //   {
 * //     fsRenameFile: { success: 'done: ./_test_fsRenameFile/def/ijk/t1.txt' }
 * //   },
 * //   { 'fsRenameFile(src)(after)': false },
 * //   { 'fsRenameFile(tar)(after)': true }
 * // ]
 *
 */
function fsRenameFile(fpOld, fpNew, opt = {}) {
    return fsRenameFileCore(fpOld, fpNew, { fs, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs固定
}


export default fsRenameFile
