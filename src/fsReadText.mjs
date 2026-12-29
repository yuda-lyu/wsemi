import fs from 'fs'
import fsReadTextCore from './fsReadTextCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs由檔案讀取utf-8文字
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsReadText.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入讀檔失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsReadTextCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，讀檔失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsReadText] can not read file'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsReadTextCore
 * @returns {Object} 回傳結果物件，提供鍵success代表檔案內容utf-8字串，提供鍵error代表錯誤訊息(讀檔之Error物件，其message為固定詞彙加錯誤碼如'operation failed (code ENOENT)'，檔案超過字串長度上限(Node約512MB)者其code為'ERR_STRING_TOO_LONG')，讀檔之原錯誤另附於不可列舉之cause(含路徑，只供程式內使用，不可原樣寫入記錄或回應)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsReadText'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsIsFile(before)', b1)
 *     ms.push({ 'fsIsFile(before)': b1 })
 *
 *     let rw = fsWriteText(fp, 'abc')
 *     console.log('fsWriteText', rw)
 *     ms.push({ 'fsWriteText': rw })
 *
 *     let b2 = fsIsFile(fp)
 *     console.log('fsIsFile(after)', b2)
 *     ms.push({ 'fsIsFile(after)': b2 })
 *
 *     let rr = fsReadText(fp, 'abc')
 *     console.log('fsReadText', rr)
 *     ms.push({ 'fsReadText': rr })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsIsFile(before) false
 * // fsWriteText { success: './_test_fsReadText/abc/t1.txt' }
 * // fsIsFile(after) true
 * // fsReadText { success: 'abc' }
 * // ms [
 * //   { 'fsIsFile(before)': false },
 * //   { fsWriteText: { success: './_test_fsReadText/abc/t1.txt' } },
 * //   { 'fsIsFile(after)': true },
 * //   { fsReadText: { success: 'abc' } }
 * // ]
 *
 */
function fsReadText(fp, opt = {}) {
    return fsReadTextCore(fp, { fs, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs固定
}


export default fsReadText
