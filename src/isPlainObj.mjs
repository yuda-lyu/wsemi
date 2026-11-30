import plainKind from './_plainKind.mjs'


/**
 * 判斷是否為一般物件(原型為Object.prototype或null，含他realm之原生Object原型)
 *
 * 判定只看原型：不讀Symbol.toStringTag(帶偽標籤之一般物件仍為true)，不寫入受檢物，不呼叫存取器；故陣列、函數、Date、Map、類別實例、Object.create(類別實例)為false，arguments物件與模組命名空間物件(原型為Object.prototype或null)為true
 * 他realm之原生Object原型以「原型之原型為null，且原型之自有constructor為資料屬性、其值為原生之Object函數」辨識；故以結構相同之物件(無原型且自有constructor為Object)作原型而刻意建立者亦為true
 * Proxy依其getPrototypeOf陷阱之結果判定(包裝一般物件之Proxy為true)；判型時拋錯(已撤銷之Proxy、getPrototypeOf陷阱拋錯)回傳false，對任何輸入皆不拋錯
 * 與lodash之isPlainObject不同：後者以Symbol.toStringTag判種類，且判定時會暫時寫入並刪除受檢物之屬性(對Proxy觸發set與deleteProperty陷阱)
 * 為dspec〈輸入參數之檢測機制〉表O1「一般物件」與§4 V4「opt須為一般物件」之單一判定(getOptReader亦經此判定)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isPlainObj.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isPlainObj({ a: 1 }))
 * // => true
 *
 * console.log(isPlainObj(Object.create(null)))
 * // => true
 *
 * console.log(isPlainObj({ [Symbol.toStringTag]: 'Array' }))
 * // => true
 *
 * console.log(isPlainObj([]))
 * // => false
 *
 * console.log(isPlainObj(new Map()))
 * // => false
 *
 * class C {}
 * console.log(isPlainObj(new C()))
 * // => false
 *
 * let p = Proxy.revocable({}, {})
 * p.revoke()
 * console.log(isPlainObj(p.proxy))
 * // => false
 *
 */
function isPlainObj(v) {
    return plainKind(v) === 'plain'
}


export default isPlainObj
