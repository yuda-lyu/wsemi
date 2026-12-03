import tagOf from './_tagOf.mjs'


/**
 * 判斷是否為陣列
 *
 * 以內部標籤(Object.prototype.toString之結果為[object Array])判定，非內部槽判定：偽造Symbol.toStringTag為'Array'之一般物件可通過(回傳true)，自設他種標籤之真陣列為false，陣列之Proxy為true；須不受偽造標籤影響者請改用語言原生之Array.isArray(下游依現行語意者眾，本函數維持標籤判型)
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，判定拋錯者回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isarr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isarr([]))
 * // => true
 *
 * console.log(isarr([{}]))
 * // => true
 *
 */
function isarr(v) {
    let c = tagOf(v)
    return c === '[object Array]'
}


export default isarr
