import fs from 'fs'
import fsReadJsonCore, { pickParse } from './fsReadJsonCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs由檔案讀取JSON格式文字成為物件或陣列
 *
 * 檔案以UTF-8讀取；檔首有BOM(U+FEFF)者移除恰一個後解析(同Node之require讀JSON)，其他位置之U+FEFF不處理(位於字串值內者原樣保留，位於JSON語法處者為解析失敗)
 *
 * 失敗之種類由state分辨：讀設定檔或狀態檔者只有'missing'可當成沒有資料而用預設值；'corrupt'與'unreadable'(如暫時被占用)若亦用預設值，下一次存檔會覆寫原檔
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsReadJson.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入JSON檔案名稱
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.parse=null] 輸入自給之解析函數(text)=>值，供讀JSON5等格式(如JSON5.parse，本函數不內附)，須為同步函數，text為檔案之文字(檔首之BOM已移除)，以此一引數、不帶接收者呼叫一次，讀檔失敗者不呼叫；未給(undefined、null)以JSON.parse解析。給了而非函數或讀取拋錯者不讀檔，回傳error為'invalid opt.parse: must be a function'、state為'invalid'，不改用JSON.parse；回傳Promise者(不等待，其後失敗不成unhandledRejection)state亦為'invalid'。拋錯或回傳undefined為解析失敗：state為'corrupt'，error為SyntaxError，其message固定為'invalid content: must be a text accepted by opt.parse'、code固定為'E_PARSE'，另以lineNumber與columnNumber(皆為自1起之整數)表示錯誤位置，取自原錯誤之同名鍵(JSON5)或其訊息結尾之'(line 1 column 6)'(Node之JSON.parse)，取不到者沒有該鍵；原錯誤之訊息多帶檔案內容，故不附cause，只交給下列診斷出口(label與JSON解析失敗者相同)。其他回傳值(含null)皆為解析結果，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入讀檔失敗(Node原生錯誤被改為固定詞彙時)或JSON解析失敗時是否於console.log輸出遮罩後之細節(讀檔之原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)；解析之原SyntaxError之位置與堆疊)布林值(經getDiag之出口)，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, safe, detail)=>{}(同getDiag；safe為{ errType, errCode })，給予時診斷只交給它而不寫console：讀檔失敗(Node原生錯誤被改為固定詞彙時)之label為'[wsemi fsReadJson] can not read file'(detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，JSON解析失敗之label為'[wsemi fsReadJson] can not parse json'；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表解析後之物件或陣列，提供鍵error代表錯誤訊息並提供鍵state代表失敗之種類(讀檔之錯誤：Node原生錯誤(如ENOENT)改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code)；JSON解析失敗為固定訊息'invalid json: must be a valid JSON text'之SyntaxError，不帶檔案內容片段)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；state為'missing'(檔案或其上層不存在，或上層是檔案)、'corrupt'(讀得內容而不是合法JSON，含空檔)、'invalid'(路徑參數無效：非字串、空字串或含NUL，為呼叫端之程式錯誤，不是檔案之狀態)或'unreadable'(其餘：路徑為資料夾、權限不足、被占用等)，成功之結果不含state；讀檔失敗(Node原生錯誤)與JSON解析失敗者，原錯誤另附於不可列舉之cause(JSON.stringify與展開不含；含路徑或檔案內容片段，只供程式內使用，不可原樣寫入記錄或回應)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsReadJson'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.json'
 *     let fp = `${fdt}/${fn}`
 *
 *     fsWriteText(fp, JSON.stringify({ str: '測試中文', val: 123.45, int: 5 }))
 *
 *     let r = fsReadJson(fp)
 *     console.log('fsReadJson', r)
 *     ms.push({ 'fsReadJson': JSON.stringify(r) })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsReadJson { success: { str: '測試中文', val: 123.45, int: 5 } }
 * // ms [ { fsReadJson: '{"success":{"str":"測試中文","val":123.45,"int":5}}' } ]
 *
 * //設定檔不存在才用預設值
 * let readCfg = (fp) => {
 *     let r = fsReadJson(fp)
 *     if (r.state === 'missing') {
 *         return {}
 *     }
 *     if (r.error) {
 *         throw new Error(`can not read config (${r.state})`)
 *     }
 *     return r.success
 * }
 * console.log(readCfg('./_test_none.json'))
 * // => {}
 *
 * //讀JSON5之設定檔(含註解、尾逗號), 內容錯誤時只取得固定訊息與位置
 * import JSON5 from 'json5'
 * fsWriteText('./_test_a.json', '{ a: 1, } //note')
 * console.log(fsReadJson('./_test_a.json', { parse: JSON5.parse }))
 * // => { success: { a: 1 } }
 * fsWriteText('./_test_a.json', '{\n  key: abc,\n}')
 * let { error, state } = fsReadJson('./_test_a.json', { parse: JSON5.parse })
 * console.log(state, error.message, error.code, error.lineNumber, error.columnNumber)
 * // => corrupt invalid content: must be a text accepted by opt.parse E_PARSE 2 8
 *
 */
function fsReadJson(fp, opt = {}) {
    return fsReadJsonCore(fp, { fs, ...pickDiagOpt(opt), ...pickParse(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7)與opt.parse, fs固定
}


export default fsReadJson
