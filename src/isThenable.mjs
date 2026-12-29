/**
 * 判斷是否為可用await等出結果之值(thenable)
 *
 * 判定同語言之await：物件或函數，且其then為函數。故除原生Promise外，自訂之thenable、資料庫查詢建構器、第三方Promise函式庫之物件皆為true；ispm只認原生Promise之標籤，上述三者為false
 *
 * 可直接await者不必先判斷(await一般值即得原值)；本函數供不能直接等待之處使用：對方回傳一般值時須維持同步、不等待結果但須接住其拒絕、只支援同步而須拒收非同步之結果
 *
 * then只讀取一次且不呼叫；讀取即拋錯之值(如已撤銷之Proxy、會拋錯之getter)回傳false，此與await不同(await會因該錯誤而拒絕)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isThenable.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值，任何輸入皆回傳布林值
 * @example
 *
 * console.log(isThenable(Promise.resolve(1)))
 * // => true
 *
 * console.log(isThenable({ then: (resolve) => resolve(1) }))
 * // => true
 *
 * console.log(isThenable({ then: 1 }))
 * // => false
 *
 * console.log(isThenable('abc'))
 * // => false
 *
 * console.log(isThenable(null))
 * // => false
 *
 */
function isThenable(v) {

    //check, 原始值不看其原型上之then(await亦同)
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) {
        return false
    }

    try {
        return typeof v.then === 'function'
    }
    catch (err) {
        return false
    }
}


export default isThenable
