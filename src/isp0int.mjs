import isint from './isint.mjs'
import cint from './_cintBase.mjs' //不需診斷輸出, 用不含診斷出口之本體(排程第920項子項3)


/**
 * 判斷是否為大於等於0整數(非負整數)
 * 非負整數包含0
 * 依數學定義判斷(同isint)，故isp0int(Infinity)為true、isp0int('0x10')為true；要判可用、可計算之整數(如計算類參數、opt之數值)用iseint。
 * 實測: isp0int(Infinity)、isp0int('Infinity')、isp0int('+Infinity')、isp0int('0x10')皆為true，isp0int(-Infinity)、isp0int('-Infinity')為false(負)；其後以cdbl或cint轉值時，Infinity與'Infinity'皆得Number.MAX_VALUE(1.7976931348623157e+308)，'0x10'得16；需有限整數請用iseint，有限數(含小數)請用isenum；opt.useLimitSafe為true時Infinity與'Infinity'為false，但'0x10'(16為安全整數)仍為true。
 *
 * 只收原始數字與數字字串，包裝物件new Number(5)、new String('5')為false(判斷函數只收原始值)；對任何輸入皆不拋錯
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isp0int.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useLimitSafe=false] 輸入是否限制須為安全整數布林值，原樣傳遞給isint，若為true則超出安全整數範圍者(即Number.isSafeInteger為false，含Infinity、-Infinity與絕對值大於Number.MAX_SAFE_INTEGER者)判定為false，預設false
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isp0int(0))
 * // => true
 *
 * console.log(isp0int('0'))
 * // => true
 *
 * console.log(isp0int(125))
 * // => true
 *
 * console.log(isp0int(1.25))
 * // => false
 *
 * console.log(isp0int('125'))
 * // => true
 *
 * console.log(isp0int('1.25'))
 * // => false

 * console.log(isp0int(-125))
 * // => false
 *
 * console.log(isp0int(-1.25))
 * // => false
 *
 * console.log(isp0int('-125'))
 * // => false
 *
 * console.log(isp0int('-1.25'))
 * // => false
 *
 */
function isp0int(v, opt = {}) {

    //check, opt原樣傳遞, 安全整數之判定統一由isint負責, 不於此重複實作
    if (!isint(v, opt)) {
        return false
    }

    //cint無須傳入opt, 因已通過isint之檢查, 此處v必為安全整數, cint不會有超出安全整數範圍之情形
    let r = cint(v) >= 0

    return r
}


export default isp0int
