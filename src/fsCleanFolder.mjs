import path from 'path'
import fs from 'fs'
import fsCleanFolderCore from './fsCleanFolderCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import { readKeeps } from './_fsKeepNames.mjs'


/**
 * 後端nodejs清空資料夾
 *
 * Windows上不建立名稱以點或半形空白結尾、或為不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)之資料夾(路徑之任一段皆同)，其不存在時回傳error為說明字串'invalid fd: must not contain a name that is reserved on Windows or ends with a dot or space'；任一段含控制字元或<>:"|?*者(磁碟代號、UNC之伺服器名與分享名、\\?\前綴除外)同，訊息為'invalid fd: must not contain a parent folder name with control characters or <>:"|?*'；含孤立代理碼元之路徑(各平台)同，訊息為'invalid fd: must not contain a lone surrogate'；既存者仍可清空。其他平台不受此限
 *
 * 非Windows之系統上，路徑於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準，與其他程式一致
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCleanFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲清空資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，只讀取其keeps、logDetail與funLog鍵(fs、path固定為Node內建)，logDetail與funLog讀取拋錯或opt非物件者視為未給，預設{}
 * @param {Array} [opt.keeps] 輸入保留不刪之項目名稱字串陣列，只比對資料夾內第1層之名稱(全名，不是樣式)，相符之項目(檔案、連結本身，或資料夾含其內全部)原樣保留；未給(undefined)或空陣列者沒有要保留者，全部清除；清單內而不存在之名稱不算錯；名稱於Windows與macOS不分大小寫，其他平台逐字元。給了而無效者(非陣列、null、空位、非字串、空字串、'.'、'..'、含'/'、反斜線或NUL字元、讀取拋錯)不取預設：回傳error為說明字串'invalid opt.keeps: must be an array of single names without path separators, not '.' or '..''，不刪除任何項目；Windows上名稱不可能存在於磁碟者(以點或空白結尾、保留裝置名如'NUL'、含控制字元或<>:"|?*)亦同，error為'invalid opt.keeps: must not contain a name that is not allowed on Windows'；細節見fsCleanFolderCore
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsCleanFolderCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsCleanFolder] can not clean folder'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsCleanFolderCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))；資料夾不存在時自動建立；資料夾內之連結(符號連結、junction，含目標已不存在者)只移除連結本身不跟隨；目標存在而不是實體資料夾(檔案、連結等)時不清空並回傳error，其訊息為'invalid fd: must be a folder or not exist'(code：'ENOTDIR')，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等，見fsCleanFolderCore)不查狀態即回傳error說明字串'invalid fd: must be a folder or not exist'，不清空亦不建立；資料夾為目前之工作目錄本身或其任一上層者(不論絕對、相對、大小寫、\\?\、8.3短名、網路分享或經連結之寫法，以實際位置與檔案識別判定)回傳error說明字串'invalid fd: must not be the working directory or contain it'，不清空；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsCleanFolder'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     fsCreateFolder(`${fdt}/abc1`)
 *     fsCreateFolder(`${fdt}/def1/def2/def3`)
 *     fsCreateFile(`${fdt}/zzz.txt`, 'zzz')
 *     fsCreateFile(`${fdt}/def1/def2/def3/def3.txt`, 'def')
 *
 *     let b1 = fsIsFile(`${fdt}/zzz.txt`)
 *     console.log('fsIsFile1(before)', b1)
 *     ms.push({ 'fsIsFile1(before)': b1 })
 *
 *     let b2 = fsIsFile(`${fdt}/def1/def2/def3/def3.txt`)
 *     console.log('fsIsFile2(before)', b2)
 *     ms.push({ 'fsIsFile2(before)': b2 })
 *
 *     let b3 = fsIsFolder(`${fdt}/abc1`)
 *     console.log('fsIsFolder1(before)', b3)
 *     ms.push({ 'fsIsFolder1(before)': b3 })
 *
 *     let b4 = fsIsFolder(`${fdt}/def1/def2/def3`)
 *     console.log('fsIsFolder2(before)', b4)
 *     ms.push({ 'fsIsFolder2(before)': b4 })
 *
 *     let r = fsCleanFolder(fdt)
 *     ms.push({ 'fsCleanFolder': r })
 *
 *     let b5 = fsIsFile(`${fdt}/zzz.txt`)
 *     console.log('fsIsFile1(after)', b5)
 *     ms.push({ 'fsIsFile1(after)': b5 })
 *
 *     let b6 = fsIsFile(`${fdt}/def1/def2/def3/def3.txt`)
 *     console.log('fsIsFile2(after)', b6)
 *     ms.push({ 'fsIsFile2(after)': b6 })
 *
 *     let b7 = fsIsFolder(`${fdt}/abc1`)
 *     console.log('fsIsFolder1(after)', b7)
 *     ms.push({ 'fsIsFolder1(after)': b7 })
 *
 *     let b8 = fsIsFolder(`${fdt}/def1/def2/def3`)
 *     console.log('fsIsFolder2(after)', b8)
 *     ms.push({ 'fsIsFolder2(after)': b8 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsIsFile1(before) true
 * // fsIsFile2(before) true
 * // fsIsFolder1(before) true
 * // fsIsFolder2(before) true
 * // fsIsFile1(after) false
 * // fsIsFile2(after) false
 * // fsIsFolder1(after) false
 * // fsIsFolder2(after) false
 * // ms [
 * //   { 'fsIsFile1(before)': true },
 * //   { 'fsIsFile2(before)': true },
 * //   { 'fsIsFolder1(before)': true },
 * //   { 'fsIsFolder2(before)': true },
 * //   { fsCleanFolder: { success: 'done: ./_test_fsCleanFolder' } },
 * //   { 'fsIsFile1(after)': false },
 * //   { 'fsIsFile2(after)': false },
 * //   { 'fsIsFolder1(after)': false },
 * //   { 'fsIsFolder2(after)': false }
 * // ]
 *
 * //opt.keeps, 只保留指定名稱之項目
 * let testKeeps = () => {
 *
 *     let fdt = './_test_fsCleanFolder_keeps'
 *     fsCreateFolder(`${fdt}/logs/a`)
 *     fsCreateFolder(`${fdt}/old`)
 *     fsCreateFile(`${fdt}/conf.json`, '{}')
 *     fsCreateFile(`${fdt}/x.txt`, 'x')
 *
 *     console.log(fsCleanFolder(fdt, { keeps: ['conf.json', 'logs', 'none'] }))
 *     console.log(fs.readdirSync(fdt))
 *     console.log(fsCleanFolder(fdt, { keeps: ['logs/a'] }))
 *
 *     fsDeleteFolder(fdt)
 * }
 * testKeeps()
 * // { success: 'done: ./_test_fsCleanFolder_keeps' }
 * // [ 'conf.json', 'logs' ]
 * // {
 * //   error: "invalid opt.keeps: must be an array of single names without path separators, not '.' or '..'"
 * // }
 *
 */
function fsCleanFolder(fd, opt = {}) {
    let { err, names } = readKeeps(opt) //給了而無效者拒絕(R-FS-CLEAN-KEEPS-01)
    if (err !== null) {
        return {
            error: err,
        }
    }
    return fsCleanFolderCore(fd, { path, fs, ...pickDiagOpt(opt), ...(names === null ? {} : { keeps: names }) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs、path固定
}


export default fsCleanFolder
