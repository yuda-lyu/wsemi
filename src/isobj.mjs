import tagOf from './_tagOf.mjs'


/**
 * 判斷是否為物件
 *
 * 以內部標籤(Object.prototype.toString之結果為[object Object])判定，非內部槽判定：自設Symbol.toStringTag為'Object'之任何物件(如Map、陣列)可通過(回傳true)，自設他種標籤之一般物件與類別實例為false；物件之種類無單一內部槽可判，須判一般物件者請用isPlainObj(下游依現行語意者眾，本函數維持標籤判型)
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，判定拋錯者回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isobj.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isobj({}))
 * // => true
 *
 * console.log(isobj({ a: 123 }))
 * // => true
 *
 */
function isobj(v) {
    let c = tagOf(v)
    return c === '[object Object]'
}


export default isobj
