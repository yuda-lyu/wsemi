/**
 * 判斷是否為Promise
 *
 * 以內部標籤(Object.prototype.toString之結果為[object Promise])判定，另收標籤為[object Function]且具then方法者，非內部槽判定：偽造Symbol.toStringTag為'Promise'之一般物件可通過(回傳true)，自設他種標籤之真Promise為false(下游依現行語意者眾，本函數維持標籤判型)
 *
 * 只有then方法之物件(thenable，如資料庫之查詢建構器)為false，帶then方法之函數為true；兩者皆不呼叫其then。await與Promise.resolve則對兩者都會呼叫then，故是否須等待不可只依本函數
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/ispm.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值，任何輸入皆回傳布林值，讀取即拋錯之值(如已撤銷之Proxy、會拋錯之getter)回傳false
 * @example
 *
 * console.log(ispm('1.25'))
 * // => false
 *
 * console.log(ispm(new Promise(function() {})))
 * // => true
 *
 */
function ispm(v) {
    let b

    //c, Object.prototype.toString.call會觸發Symbol.toStringTag之getter與Proxy之陷阱(已撤銷之Proxy亦拋錯), 拋錯者無法判定為Promise故回傳false, 與下方讀取then之try一致, 使本函數於任何輸入皆回傳布林值
    let c
    try {
        c = Object.prototype.toString.call(v)
    }
    catch (err) {
        return false
    }
    b = c === '[object Promise]'
    if (b) {
        return true //若為[object Promise]則直接回傳true
    }

    if (c !== '[object Function]') {
        return false //若不是[object Promise]也不是[object Function]則直接回傳false
    }

    try {
        b = typeof v.subscribe !== 'function' && typeof v.then === 'function' //可偵測async function
    }
    catch (err) {}

    return b
}


export default ispm
