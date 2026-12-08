import o2jBase from './_o2jBase.mjs'
import diagIfAsked from './_diagIfAsked.mjs'


/**
 * 任意資料轉json文字
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/o2j.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料；Error依JSON原生只保留可列舉自有欄位(一般Error為{})，記錄錯誤請先以getErrorMessage轉字串
 * @param {Boolean} [bFormat=false] 輸入是否格式化布林值，預設為false
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串(序列化失敗為固定訊息'invalid v: must be serializable to JSON'，不含原生錯誤之文字：循環參照之原生訊息帶構造器名與屬性名，toJSON所拋之文字亦可能含輸入內容)，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入序列化失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入序列化失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它(label為'[wsemi o2j] can not serialize')，同getDiag，預設null
 * @returns {String|Object} 回傳json格式字串，輸入為undefined或序列化失敗(如含BigInt、循環參照)時回傳空字串；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * 失敗之辨識：預設模式於本函數所偵測之失敗(輸入無效或轉換失敗)時不拋錯而回傳空字串''；須可靠辨識失敗時請設opt.returnWithStateAndMsg為true，以回傳之state === 'error'判定(只涵蓋本函數所偵測之失敗，msg為錯誤訊息)
 * @example
 *
 * console.log(o2j([1, '3', 'abc']))
 * // => '[1,"3","abc"]'
 *
 * console.log(o2j({ a: 12.34, b: 'abc' }))
 * // => '{"a":12.34,"b":"abc"}'
 *
 * console.log(o2j({ a: 12.34, b: 'abc' }, true))
 * // => {
 *   "a": 12.34,
 *   "b": "abc"
 * }
 *
 * //取回序列化失敗之原生錯誤並接為Error.cause: 狀態模式之msg為固定訊息(不含原生錯誤之文字)，原生錯誤只經opt.funLog(label, safe, detail)交出，detail為經getDiag遮罩後之副本；
 * //以旗標而非cause是否為null判斷有無取回(拋出值可為null、undefined等任意值)；此funLog只為取回原因，不給logDetail，故不會另輸出至console
 * let hasCause = false
 * let cause = null
 * let circ = {}
 * circ.self = circ
 * let r = o2j(circ, false, {
 *     returnWithStateAndMsg: true,
 *     funLog: (label, safe, detail) => {
 *         hasCause = true
 *         cause = detail
 *     },
 * })
 * console.log(r)
 * // => { state: 'error', msg: 'invalid v: must be serializable to JSON' }
 * let err = hasCause ? new Error(r.msg, { cause }) : new Error(r.msg)
 * console.log(err.message, err.cause instanceof TypeError)
 * // => invalid v: must be serializable to JSON true
 *
 */
function o2j(v, bFormat = false, opt = {}) {
    //本體為_o2jBase(不含診斷出口, 供不需診斷之內部呼叫端), 本函數加上診斷出口: 序列化失敗之細節經opt之logDetail、funLog(預設靜默; 排程第920項子項3)
    return o2jBase(v, bFormat, opt, (err) => {
        diagIfAsked(opt, '[wsemi o2j] can not serialize', err)
    })
}


export default o2j
