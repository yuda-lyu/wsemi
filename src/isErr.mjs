import isError from 'lodash-es/isError.js'
import getOptReader from './_getOptReaderBase.mjs'
import isRealError from './_isRealError.mjs'


//slotIsError, 以內部槽判定錯誤之內建函數(載入時取得), 執行環境未提供者為null
let slotIsError = typeof Error.isError === 'function' ? Error.isError : null


/**
 * 判斷是否為錯誤
 *
 * 委派lodash之isError(內部標籤為[object Error]或[object DOMException]，或非一般物件而具字串之message與name)，非內部槽判定：設有不可寫之偽標籤'Error'之物件、具字串message與name之類別實例(鴨子型別)可通過(回傳true)(下游依現行語意者眾，本函數維持現行判定)
 *
 * opt.useStrict為true時只認真正之錯誤：以內建之Error.isError(內部槽)判定，含子類別、DOMException與他執行環境(vm、iframe)之錯誤；恰有message與name之物件、偽標籤之物件、以Error.prototype為原型之一般物件、包住錯誤之Proxy皆為false。執行環境未提供Error.isError者改以原型(instanceof Error)與內部標籤判定，此時後兩者亦為true
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，判定拋錯者回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isErr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @param {Object} [opt={}] 輸入設定物件，非一般物件者(如直接交給陣列之filter時所收到之索引)視為未給，預設{}
 * @param {Boolean} [opt.useStrict=false] 輸入是否只認真正之錯誤布林值，恰為true才生效，預設false
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isErr(new Error))
 * // => true
 *
 * class Msg {
 *     constructor() {
 *         this.name = 'n'
 *         this.message = 'm'
 *     }
 * }
 * console.log(isErr(new Msg()), isErr(new Msg(), { useStrict: true }))
 * // => true false
 *
 * console.log(isErr(new TypeError('x'), { useStrict: true }))
 * // => true
 *
 */
function isErr(v, opt) {

    //useStrict, 有給物件才讀取(本函數常於大量資料逐一呼叫, 建立讀取器較判定本身慢約40倍)
    let useStrict = false
    if (typeof opt === 'object' && opt !== null) {
        let rd = getOptReader('wsemi isErr', opt, { keys: ['useStrict'] })
        useStrict = rd('useStrict', false, (x) => typeof x === 'boolean', 'a boolean', 'false')
    }

    try {
        if (useStrict) {
            return slotIsError !== null ? slotIsError(v) === true : isRealError(v)
        }
        return isError(v) === true
    }
    catch (err) {
        return false
    }
}


export default isErr
