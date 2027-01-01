import isarr from './isarr.mjs'
import iser from './iser.mjs'


/**
 * 判斷是否為有效陣列：長度至少大於等於1，且只有一個空元素之陣列為無效(如[{}]、['']、[null])；只需判斷長度者請用arrLength
 *
 * 長度為1時才判該元素是否有效(同iser，如[{}]、['']、[null]為false)；長度大於等於2之陣列不逐一檢查各元素(如[{}, {}]、[{ a: 123 }, {}]皆為true)，須逐一檢查者請用isarr1(只看長度)加元素判定
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取長度或元素即拋錯者)，判定拋錯者回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isearr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isearr([{}]))
 * // => false
 *
 * console.log(isearr([{ a: 123 }]))
 * // => true
 *
 * console.log(isearr([{}, {}]))
 * // => true
 *
 */
function isearr(v) {

    //check
    if (!isarr(v)) {
        return false
    }

    //讀取length與v[0]可能觸發Proxy之陷阱或存取器而拋錯, 無法判定者回傳false
    try {

        //check length
        if (v.length === 0) {
            return false
        }

        //check length=1
        if (v.length === 1) {
            if (iser(v[0])) {
                return false
            }
        }

    }
    catch (err) {
        return false
    }

    return true
}


export default isearr
