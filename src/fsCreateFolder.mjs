import fs from 'fs'
import { createFolderWith } from './fsCreateFolderCore.mjs'


/**
 * 後端nodejs建立資料夾
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，固定使用內建fs(不讀opt.fs)，預設{}
 * @param {Boolean} [opt.followLink=false] 輸入既有之連結是否跟進判定布林值，true時路徑為指向資料夾之連結(符號連結、junction)者視為資料夾已存在(回傳success，不建立)，非預期之輸入視為未給，預設false(連結一律回傳error為'invalid fd: must be a folder or not exist')
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入建立失敗(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：建立失敗之診斷(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCreateFolder] can not create folder'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，opt.debug之警告以(msg, { fn, reason, key })呼叫；給予時皆只交給它而不寫console，未給則診斷不輸出、警告寫console.warn；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(只讀自有屬性，每鍵只讀一次，警告與診斷共用)，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；Node原生錯誤(如EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得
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
