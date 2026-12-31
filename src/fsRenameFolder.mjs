import fs from 'fs'
import path from 'path'
import fsRenameFolderCore from './fsRenameFolderCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs重新命名資料夾
 *
 * Windows上，fdNew之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fdNew: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fdNew: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fdNew: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdOld 輸入資料夾原本路徑字串
 * @param {String} fdNew 輸入資料夾更名路徑字串
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsRenameFolderCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsRenameFolder] can not rename folder'，detail為原錯誤，其path、dest遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsRenameFolderCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fdNew已存在時error之訊息為'invalid fdNew: must not already exist'(code：'EEXIST')，惟fdNew為fdOld同一目錄項之另一寫法(如Windows之只差大小寫)者直接改名；fdNew尚不存在而位於fdOld之內(含經連結到達)者error之訊息為'invalid fdNew: must not be the same as, inside, or contain fdOld'(code：'EINVAL')，不建立任何資料夾(細節見fsRenameFolderCore)；非Windows上fdNew於'..'之前有一段不存在或為檔案者(如'不存在/../a'，作業系統拒絕整個路徑)，error之訊息為'invalid fdNew: must be a folder or not exist'(code：'ENOENT'、'ENOTDIR')，不建立任何資料夾；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsRenameFolder'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fdSrc = `${fdt}/abc`
 *     let fpSrc = `${fdt}/abc/${fn}`
 *     let fdTar = `${fdt}/def/abc`
 *     let fpTar = `${fdt}/def/abc/${fn}`
 *
 *     fsWriteText(fpSrc, 'xyz')
 *
 *     let b1 = fsIsFile(fpSrc)
 *     console.log('fsIsFile(before)', b1)
 *     ms.push({ 'fsIsFile(before)': b1 })
 *
 *     let b2 = fsIsFolder(fdSrc)
 *     console.log('fsIsFolder(before)', b2)
 *     ms.push({ 'fsIsFolder(before)': b2 })
 *
 *     let b3 = fsIsFile(fpTar)
 *     console.log('fsIsFile(before)', b3)
 *     ms.push({ 'fsIsFile(before)': b3 })
 *
 *     let b4 = fsIsFolder(fdTar)
 *     console.log('fsIsFolder(before)', b4)
 *     ms.push({ 'fsIsFolder(before)': b4 })
 *
 *     let r = fsRenameFolder(fdSrc, fdTar)
 *     console.log('fsRenameFolder', r)
 *     ms.push({ 'fsRenameFolder': r })
 *
 *     let b5 = fsIsFile(fpSrc)
 *     console.log('fsIsFile(after)', b5)
 *     ms.push({ 'fsIsFile(after)': b5 })
 *
 *     let b6 = fsIsFolder(fdSrc)
 *     console.log('fsIsFolder(after)', b6)
 *     ms.push({ 'fsIsFolder(after)': b6 })
 *
 *     let b7 = fsIsFile(fpTar)
 *     console.log('fsIsFile(after)', b7)
 *     ms.push({ 'fsIsFile(after)': b7 })
 *
 *     let b8 = fsIsFolder(fdTar)
 *     console.log('fsIsFolder(after)', b8)
 *     ms.push({ 'fsIsFolder(after)': b8 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsIsFile(before) true
 * // fsIsFolder(before) true
 * // fsIsFile(before) false
 * // fsIsFolder(before) false
 * // fsRenameFolder { success: 'done: ./_test_fsRenameFolder/def/abc' }
 * // fsIsFile(after) false
 * // fsIsFolder(after) false
 * // fsIsFile(after) true
 * // fsIsFolder(after) true
 * // ms [
 * //   { 'fsIsFile(before)': true },
 * //   { 'fsIsFolder(before)': true },
 * //   { 'fsIsFile(before)': false },
 * //   { 'fsIsFolder(before)': false },
 * //   { fsRenameFolder: { success: 'done: ./_test_fsRenameFolder/def/abc' } },
 * //   { 'fsIsFile(after)': false },
 * //   { 'fsIsFolder(after)': false },
 * //   { 'fsIsFile(after)': true },
 * //   { 'fsIsFolder(after)': true }
 * // ]
 *
 */
function fsRenameFolder(fdOld, fdNew, opt = {}) {
    return fsRenameFolderCore(fdOld, fdNew, { fs, path, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs、path固定
}


export default fsRenameFolder
