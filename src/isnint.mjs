import isint from './isint.mjs'
import cint from './_cintBase.mjs' //不需診斷輸出, 用不含診斷出口之本體(排程第920項子項3)


/**
 * 判斷是否為負整數
 * 負整數不包含0，為小於0的整數
 * 依數學定義判斷(同isint)，故isnint(-Infinity)為true；要判可用、可計算之整數(如計算類參數、opt之數值)用iseint。
 *
 * 只收原始數字與數字字串，包裝物件new Number(5)、new String('5')為false(判斷函數只收原始值)；對任何輸入皆不拋錯
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isnint.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isnint(0))
 * // => false
 *
 * console.log(isnint('0'))
 * // => false
 *
 * console.log(isnint(125))
 * // => false
 *
 * console.log(isnint(1.25))
 * // => false
 *
 * console.log(isnint('125'))
 * // => false
 *
 * console.log(isnint('1.25'))
 * // => false

 * console.log(isnint(-125))
 * // => true
 *
 * console.log(isnint(-1.25))
 * // => false
 *
 * console.log(isnint('-125'))
 * // => true
 *
 * console.log(isnint('-1.25'))
 * // => false
 *
 */
function isnint(v) {

    //check
    if (!isint(v)) {
        return false
    }

    let r = cint(v) < 0

    return r
}


export default isnint
