import j2oBase from './_j2oBase.mjs'
import diagIfAsked from './_diagIfAsked.mjs'
import readMaxNodes, { MSG_MAX_NODES } from './_readMaxNodes.mjs'
import isJsonTextNodesOver from './_isJsonTextNodesOver.mjs'
import parseJsonIntText from './_parseJsonIntText.mjs'
import pickOpt from './_pickOpt.mjs'


//MSG_OVER_NODES, 元素數超過opt.maxNodes之訊息(不帶輸入值)
let MSG_OVER_NODES = 'invalid v: must not have more than opt.maxNodes elements'


//chkMaxNodes, 依opt.maxNodes檢查v之元素數, 回傳錯誤訊息字串, 未給上限或未超過則回傳空字串
function chkMaxNodes(v, opt) {
    let maxNodes = readMaxNodes(opt) //null為不限制, 0為給了而無效
    if (maxNodes === null) {
        return ''
    }
    if (maxNodes === 0) {
        return MSG_MAX_NODES
    }
    return isJsonTextNodesOver(v, maxNodes) ? MSG_OVER_NODES : ''
}


/**
 * json文字轉任意資料
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/j2o.test.mjs Github}
 * @memberOf wsemi
 * @param {String} v 輸入json格式字串
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串，預設false
 * @param {Integer} [opt.maxNodes=null] 輸入元素數之上限正整數(數字字串亦可)，預設null為不限制。元素數為v中字串以外之「{」「[」「,」之個數，字串內容不計；超過者於JSON.parse之前即失敗，訊息為'invalid v: must not have more than opt.maxNodes elements'，不經診斷出口。解析遠端送來之文字者請給予：只限制文字長度時，內容為大量極小元素之文字解析後之記憶體可為文字之數十倍。給了而無效(0、負數、小數、NaN、Infinity、非數字字串、布林、物件等)或讀取拋錯時亦失敗，訊息為'invalid opt.maxNodes: must be a positive integer'，不會當成不限制；無從得知有無此鍵之opt(已撤銷之Proxy、getOwnPropertyDescriptor陷阱拋錯等)視為未給。計數規則同u8arr2obj之opt.maxNodes
 * @param {Boolean} [opt.useUnsafeIntText=false] 輸入超過安全範圍之整數是否以原文字串回傳布林值，須恰為true才生效(只認opt之自有屬性)，預設false。JSON內之整數超過正負9007199254740991者(如資料庫之64位元流水號)解析為數字時尾數會改變而不報錯；本項為true時，字串以外、無小數點與指數且Number.isSafeInteger為否之整數改回傳其原文字串(含負號，如'12345678901234567890')，安全範圍內之整數、含小數點或指數之數字與物件之鍵皆不變。同一欄位之值因此可能有數字亦有字串，由使用端依欄位處理。可與opt.maxNodes並用(元素數依原文字計)
 * @param {Boolean} [opt.logDetail=false] 輸入解析失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，狀態模式之msg為固定詞彙(不含原生錯誤之文字，SyntaxError之位置與片段亦只經此出口)，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入解析失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它(label為'[wsemi j2o] can not parse'，同getDiag；detail為遮罩後之副本，非原錯誤物件)，預設null
 * @returns {*} 回傳任意資料，輸入非有效字串、opt.maxNodes無效、元素數超過上限或解析失敗時回傳空物件；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * 失敗之辨識：預設模式於本函數所偵測之失敗(輸入無效或轉換失敗)時不拋錯而回傳空物件{}，而空物件{}亦為合法輸入之結果(如j2o('{}')，與解析失敗之j2o('{bad')同為{})，故不可由回傳值判斷成敗；須辨識失敗時請設opt.returnWithStateAndMsg為true，以回傳之state === 'error'判定(只涵蓋本函數所偵測之失敗，msg為錯誤訊息)
 * @example
 *
 * console.log(j2o('[1,"3","abc"]'))
 * // => [1, '3', 'abc']
 *
 * console.log(j2o('{"a":12.34,"b":"abc"}'))
 * // => { a: 12.34, b: 'abc' }
 *
 * console.log(j2o('[1,"3","abc"]', { returnWithStateAndMsg: true, maxNodes: 3 }))
 * // => { state: 'success', msg: [1, '3', 'abc'] }
 *
 * console.log(j2o('[1,"3","abc"]', { returnWithStateAndMsg: true, maxNodes: 2 }))
 * // => { state: 'error', msg: 'invalid v: must not have more than opt.maxNodes elements' }
 *
 * console.log(j2o('{"id":12345678901234567890,"n":12}'))
 * // => { id: 12345678901234567000, n: 12 }
 *
 * console.log(j2o('{"id":12345678901234567890,"n":12}', { useUnsafeIntText: true }))
 * // => { id: '12345678901234567890', n: 12 }
 *
 */
function j2o(v, opt = {}) {

    //useUnsafeIntText, 讀取拋錯者視為未給
    let useUnsafeIntText = pickOpt(opt, ['useUnsafeIntText'], [], true).useUnsafeIntText === true

    //本體為_j2oBase(不含診斷出口, 供不需診斷之內部呼叫端), 本函數加上診斷出口: 解析失敗之細節經opt之logDetail、funLog(預設靜默; 排程第920項子項3)
    //  另加opt.maxNodes之檢查(解析前; 為v之內容或opt之設定問題而非解析失敗, 不經診斷出口, 同u8arr2obj)
    return j2oBase(v, opt, (err) => {
        diagIfAsked(opt, '[wsemi j2o] can not parse', err)
    }, () => {
        return chkMaxNodes(v, opt)
    }, useUnsafeIntText ? parseJsonIntText : null)
}


export default j2o
