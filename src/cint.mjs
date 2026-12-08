import cintBase from './_cintBase.mjs'
import diagIfAsked from './_diagIfAsked.mjs'


/**
 * 數字或字串四捨五入轉整數
 * 若輸入非數字則回傳0
 * 轉型函數照舊拆包: 包裝物件new Number(1)、new String('1')先取出原始值再轉換(判斷函數isnum只收原始值，轉型函數不受影響)
 *
 * 注意: 超出安全整數範圍(絕對值大於Number.MAX_SAFE_INTEGER)之數值轉換後會失真(如cint(2 ** 60)為1152921504606847000，已非原值；字串'9007199254740993'轉為9007199254740992)，本函數行為不改。
 * 要精確、可安全計算之整數，請先以iseint判斷(iseint(v)為true者其安全整數轉換無損，字串並檢查精度遺失)，再以cint轉換；亦可用opt.useClampSafe鉗制或opt.useLimitSafe視為錯誤
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cint.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} v 輸入數字或字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useClampSafe=false] 輸入是否鉗制至安全整數範圍布林值，若為true則四捨五入後之整數超出安全整數範圍時取邊界值，大於Number.MAX_SAFE_INTEGER者取Number.MAX_SAFE_INTEGER、小於Number.MIN_SAFE_INTEGER者取Number.MIN_SAFE_INTEGER，預設false
 * @param {Boolean} [opt.useLimitSafe=false] 輸入是否限制須為安全整數布林值，若為true則四捨五入後之整數超出安全整數範圍(即Number.isSafeInteger為false，含Infinity、-Infinity與絕對值大於Number.MAX_SAFE_INTEGER者)時視為錯誤，預設false。與opt.useClampSafe同時為true時因已先鉗制至安全整數範圍故不會觸發
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串，預設false。預設false時錯誤仍以拋出錯誤表達，行為不變
 * @param {Boolean} [opt.logDetail=false] 輸入轉換失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，msg(含預設模式拋出之Error之訊息)為固定詞彙(不含原生錯誤之文字)，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入轉換失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它(label為'[wsemi cint] can not convert v to integer'，同getDiag)，預設null
 * @returns {Integer} 回傳四捨五入後整數；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * @example
 *
 * console.log(cint('1.5'))
 * // => 2
 *
 * console.log(cint('-1.5'))
 * // => -1
 *
 * console.log(cint(Infinity))
 * // => 1.7976931348623157e+308
 *
 * console.log(cint(Infinity, { useClampSafe: true }))
 * // => 9007199254740991
 *
 * console.log(cint(-Infinity, { useClampSafe: true }))
 * // => -9007199254740991
 *
 * try {
 *     cint(Infinity, { useLimitSafe: true })
 * }
 * catch (err) {
 *     console.log(err.message)
 *     // => invalid v: must be a safe integer
 * }
 *
 * console.log(cint(Infinity, { useLimitSafe: true, returnWithStateAndMsg: true }))
 * // => { state: 'error', msg: 'invalid v: must be a safe integer' }
 *
 * console.log(cint('1.5', { returnWithStateAndMsg: true }))
 * // => { state: 'success', msg: 2 }
 *
 */
function cint(v, opt = {}) {
    //本體為_cintBase(不含診斷出口, 供不需診斷之內部呼叫端), 本函數加上診斷出口: 轉換失敗之細節經原opt之logDetail、funLog(預設靜默; 排程第920項子項3)
    return cintBase(v, opt, (err) => {
        diagIfAsked(opt, '[wsemi cint] can not convert v to integer', err)
    })
}


export default cint
