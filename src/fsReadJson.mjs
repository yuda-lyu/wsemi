import fs from 'fs'
import { readTextWith } from './fsReadTextCore.mjs'
import diagIfAsked from './_diagIfAsked.mjs'
import { fsDiagCtx } from './_fsDiag.mjs'


/**
 * 後端nodejs由檔案讀取JSON格式文字成為物件或陣列
 *
 * 檔案以UTF-8讀取；檔首有BOM(U+FEFF)者移除恰一個後解析(同Node之require讀JSON)，其他位置之U+FEFF不處理(位於字串值內者原樣保留，位於JSON語法處者為解析失敗)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsReadJson.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入JSON檔案名稱
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入讀檔失敗(Node原生錯誤被改為固定詞彙時)或JSON解析失敗時是否於console.log輸出遮罩後之細節(讀檔之原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)；解析之原SyntaxError之位置與堆疊)布林值(經getDiag之出口)，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, safe, detail)=>{}(同getDiag；safe為{ errType, errCode })，給予時診斷只交給它而不寫console：讀檔失敗(Node原生錯誤被改為固定詞彙時)之label為'[wsemi fsReadJson] can not read file'(detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，JSON解析失敗之label為'[wsemi fsReadJson] can not parse json'；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表解析後之物件或陣列，提供鍵error代表錯誤訊息(讀檔之錯誤：Node原生錯誤(如ENOENT)改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code)；JSON解析失敗為固定訊息'invalid json: must be a valid JSON text'之SyntaxError，不帶檔案內容片段)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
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
 */
function fsReadJson(fp, opt = {}) {
    let errTemp = null

    //dctx, 診斷出口之快照(R-FS-DIAG-01), 入口取一次, 讀檔失敗與解析失敗共用(讀取拋錯同未給)
    let dctx = fsDiagCtx(opt, 'fsReadJson', 'read file')

    //rj, 讀檔失敗之診斷以本函數之label出一次(R-FS-DIAG-01規則6)
    let rj = readTextWith(fp, { fs }, dctx)

    //check
    if (rj.error) {
        return rj
    }

    //j
    let j = rj.success

    //BOM, 檔首之U+FEFF(如Windows之編輯器存UTF-8時所加)移除恰一個再解析, 同Node之require讀JSON; 其他位置者不處理(第1037項②)
    if (j.charCodeAt(0) === 0xFEFF) {
        j = j.slice(1)
    }

    //parse
    let r = null
    try {
        r = JSON.parse(j)
    }
    catch (err) {
        errTemp = new SyntaxError('invalid json: must be a valid JSON text') //JSON.parse之SyntaxError訊息帶有檔案內容片段(V20), 改為固定訊息
        diagIfAsked(dctx.diag, '[wsemi fsReadJson] can not parse json', err) //原SyntaxError(位置、堆疊)之細節經opt之診斷出口(預設靜默; 用入口之快照)
    }

    if (errTemp !== null) {
        return {
            error: errTemp,
        }
    }
    return {
        success: r,
    }
}


export default fsReadJson
