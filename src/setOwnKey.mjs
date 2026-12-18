/**
 * 以鍵值寫入物件之自有欄位：鍵'__proto__'為自有之一般資料欄位(不改原型)，其餘鍵同一般賦值
 *
 * 規則：鍵'__proto__'以Object.defineProperty設為自有之可列舉、可寫、可設定之資料屬性；其餘鍵以o[k]=v寫入。用於由外部資料之鍵組裝結果物件(如自JSON取得之欄位名)，使'__proto__'欄位不致改掉原型而消失
 *
 * 與相近寫法之差異：
 * ①與一般賦值o[k]=v之差異只在'__proto__'一鍵(一般賦值會改o之原型而不新增欄位)；
 * ②不採「一律Object.defineProperty」：該寫法略過原型上之setter、把Vue 2之響應鍵換成一般欄位而失去通知、對陣列length拋TypeError；
 * ③與lodash set(o,k,v)之差異：k一律照字面為單一鍵('a.b'、'a[0]'不拆路徑)，且'__proto__'、'constructor'、'prototype'照寫(lodash set對'__proto__'靜默不寫)
 *
 * 寫入本身之失敗(凍結或不可擴充之物件、唯讀屬性、setter拋錯)照拋原生錯誤
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/setOwnKey.test.mjs Github}
 * @memberOf wsemi
 * @param {Object|Array|Function} o 輸入要寫入之物件(含陣列、函數、類別實例)；null、undefined與原始型別同步拋出Error('invalid o: must be an object')
 * @param {String|Symbol} k 輸入鍵，只收字串與Symbol(含空字串)；數字、包裝String物件等其他型別同步拋出Error('invalid k: must be a string or a symbol')
 * @param {*} v 輸入值，任意(含undefined)
 * @returns {undefined} 回傳undefined
 * @example
 *
 * let o = {}
 * setOwnKey(o, '__proto__', 1)
 * setOwnKey(o, 'a.b', 2)
 * console.log(Object.keys(o), Object.getPrototypeOf(o) === Object.prototype)
 * // => [ '__proto__', 'a.b' ] true
 *
 * let a = [1, 2, 3]
 * setOwnKey(a, 'length', 1)
 * console.log(a)
 * // => [ 1 ]
 *
 */
function setOwnKey(o, k, v) {

    //check, o須為物件(含陣列、函數)
    if (o === null || (typeof o !== 'object' && typeof o !== 'function')) {
        throw new Error('invalid o: must be an object')
    }

    //check, k只收字串與Symbol
    if (typeof k !== 'string' && typeof k !== 'symbol') {
        throw new Error('invalid k: must be a string or a symbol')
    }

    if (k === '__proto__') {
        Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
    }
    else {
        o[k] = v
    }

}


export default setOwnKey
