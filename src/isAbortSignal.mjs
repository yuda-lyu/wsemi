import { isAbortSignalSlot } from './_slotKind.mjs'


/**
 * 判斷是否為AbortSignal
 *
 * 以載入時取得之AbortSignal.prototype.aborted存取器判定(內部槽)，不看形狀：具aborted與addEventListener之鴨子物件、AbortController、EventTarget、Object.create(AbortSignal.prototype)、已撤銷之Proxy皆為false；
 * 另排除原型為Object.prototype或null者與以真signal為原型之物件(其監聽收不到中止通知)。對任何輸入皆不拋錯
 *
 * 判true者可addEventListener('abort', fn)且中止時收到通知、可讀aborted與reason
 *
 * 跨realm：瀏覽器之iframe之真signal為true(實測：可於其上addEventListener、中止時收到、reason可讀)；Node之vm新context預設沒有AbortController與AbortSignal，主realm之signal傳入vm再傳回為同一物件故仍為true
 *
 * 執行環境之差異：瀏覽器依內部槽，Proxy包裝之真signal為false(經Proxy呼叫其方法本會拋錯)；Node之AbortSignal以實例之自有Symbol屬性判定而非內部槽，Proxy包裝之真signal為true(可正常使用)，
 * 把真signal之自有屬性複製到另一個原型非Object.prototype、null之物件(含以AbortSignal.prototype為原型者)亦為true(已知限制)。polyfill之signal非全域AbortSignal之實例者為false；執行環境無AbortSignal者一律為false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isAbortSignal.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * let ac = new AbortController()
 * console.log(isAbortSignal(ac.signal), isAbortSignal(AbortSignal.timeout(1000)))
 * // => true true
 *
 * console.log(isAbortSignal(ac), isAbortSignal({ aborted: false, addEventListener() {} }))
 * // => false false
 *
 * console.log(isAbortSignal(Object.create(AbortSignal.prototype)), isAbortSignal(null))
 * // => false false
 *
 */
function isAbortSignal(v) {
    return isAbortSignalSlot(v)
}


export default isAbortSignal
