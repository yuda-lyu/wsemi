import fs from 'fs'
import fsDeleteFileCore from './fsDeleteFileCore.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs刪除檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @param {Object} [opt={}] 輸入設定物件，只讀取其deleteLink、logDetail與funLog鍵(fs固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.deleteLink=false] 輸入目標為連結(符號連結含懸空者、junction、掛載點型目錄連結)時是否刪除該連結布林值，須為true才生效(非預期之輸入視為未給)；生效時只移除連結本身，不動其所指之檔案或資料夾；實體之資料夾與特殊項目仍回傳error；預設false(連結回傳error)
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsDeleteFileCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsDeleteFile] can not delete file'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsDeleteFileCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息(返回前以一次lstat確認檔案已不存在；仍在者(如網路分享上被其他程式開著而刪除擱置)不算成功，error之訊息為'not removed: the entry still exists'(code：'E_NOT_REMOVED')，此時稍後可能自行消失，須待其消失才可重建同名項目)，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等，見fsDeleteFileCore)與以分隔字元('/'或'\')結尾之路徑不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否)，不刪除；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsDeleteFile'
 *
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 'abc.txt'
 *     let fp = `${fdt}/${fn}`
 *
 *     fsCreateFile(fp, 'abc', { encoding: 'utf8' })
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsDeleteFile(before)', b1)
 *     ms.push({ 'fsDeleteFile(before)': b1 })
 *
 *     fsDeleteFile(fp)
 *
 *     let b2 = fsIsFile(fp)
 *     console.log('fsDeleteFile(after)', b2)
 *     ms.push({ 'fsDeleteFile(after)': b2 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsDeleteFile(before) true
 * // fsDeleteFile(after) false
 * // ms [ { 'fsDeleteFile(before)': true }, { 'fsDeleteFile(after)': false } ]
 *
 */
function fsDeleteFile(fp, opt = {}) {
    return fsDeleteFileCore(fp, { fs, deleteLink: fsDepsOpt(opt, ['deleteLink']).deleteLink, ...pickDiagOpt(opt) }) //只取deleteLink與診斷出口之快照(R-FS-DIAG-01規則7), fs固定
}


export default fsDeleteFile
