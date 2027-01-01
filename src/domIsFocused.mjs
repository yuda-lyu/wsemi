import isEle from './isEle.mjs'
import getDiag from './getDiag.mjs'


/**
 * 前端檢測DOM元素是否為聚焦狀態
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domIsFocused.test.mjs Github}
 * @memberOf wsemi
 * @param {Element} ele 輸入Element元素，非元素則視為沒有焦點而回傳false
 * @returns {Boolean} 回傳判斷布林值，ele為聚焦狀態則為true，其餘(含ele非元素、無法取得焦點元素)皆為false
 * @example
 * need test in browser
 *
 * let ele = document.querySelector('#id')
 * console.log(domIsFocused(ele))
 * // => true or false
 *
 * console.log(domIsFocused(null))
 * // => false
 *
 */
function domIsFocused(ele) {

    //check ele
    if (!isEle(ele)) {
        return false
    }

    //r
    let r = false
    try {
        r = (document.activeElement === ele)
    }
    catch (err) {
        let diag = getDiag()
        diag('[wsemi domIsFocused] can not read document.activeElement', diag.brief(err)) //只出固定詞彙與安全摘要(R-DIAG-01規則14)
    }

    return r
}


export default domIsFocused

