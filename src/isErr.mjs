import isError from 'lodash-es/isError.js'


/**
 * 判斷是否為錯誤
 *
 * 委派lodash之isError(內部標籤為[object Error]或[object DOMException]，或非一般物件而具字串之message與name)，非內部槽判定：設有不可寫之偽標籤'Error'之物件、具字串message與name之類別實例(鴨子型別)可通過(回傳true)(下游依現行語意者眾，本函數維持現行判定)
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，lodash之isError判定拋錯者回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isErr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isErr(new Error))
 * // => true
 *
 */
function isErr(v) {
    try {
        return isError(v) === true
    }
    catch (err) {
        return false
    }
}


export default isErr
