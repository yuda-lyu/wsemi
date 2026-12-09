import path from 'path'
import fs from 'fs'
import fsCleanFolderCore from './fsCleanFolderCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs清空資料夾
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCleanFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲清空資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs、path固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsCleanFolderCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsCleanFolder] can not clean folder'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsCleanFolderCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)；資料夾不存在時自動建立；資料夾內之連結(符號連結、junction，含目標已不存在者)只移除連結本身不跟隨；目標本身為連結時不清空並回傳error，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等，見fsCleanFolderCore)不查狀態即回傳error說明字串'invalid fd: must be a folder or not exist'，不清空亦不建立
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
 */
function fsCleanFolder(fd, opt = {}) {
    return fsCleanFolderCore(fd, { path, fs, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs、path固定
}


export default fsCleanFolder
