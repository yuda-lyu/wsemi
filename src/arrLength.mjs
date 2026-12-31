import { readLength, typedLen } from './_arrayLength.mjs'


/**
 * 取得陣列可用於走訪之長度，不可用者回傳null，不拋錯
 *
 * 供收下外來之陣列後照長度走訪之函數：陣列之代理物件(Proxy)可回報任意之length，直接使用會使走訪略過元素、不執行或拋出引擎之錯誤。長度只讀一次，走訪時使用回傳值而不再讀length
 *
 * 真陣列(含其代理物件)與型別陣列(含Buffer)回傳0至4294967295之整數。下列回傳null：
 * ① 字串、{ length }物件、arguments、DataView、null等不是陣列者
 * ② 已撤銷之代理物件，以及讀取length或其屬性描述時拋錯者
 * ③ length不是上述範圍之整數，或小於實際長度(少報)者
 *
 * 型別陣列之長度取自其內部資料，不受自訂之length屬性影響。length大於實際長度(多報)者與含空位之陣列無從分辨，照所報之值回傳，走訪時取得之元素為undefined；代理物件連屬性描述一併造假者亦無從得知
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/arrLength.test.mjs Github}
 * @memberOf wsemi
 * @param {Array|TypedArray} v 輸入陣列或型別陣列
 * @returns {Integer|null} 回傳長度，不可用者為null
 * @example
 *
 * console.log(arrLength([1, 2, 3]))
 * // => 3
 *
 * console.log(arrLength([]))
 * // => 0
 *
 * console.log(arrLength(new Array(5)))
 * // => 5
 *
 * console.log(arrLength(new Uint8Array(4)))
 * // => 4
 *
 * console.log(arrLength('abc'))
 * // => null
 *
 * console.log(arrLength({ length: 3 }))
 * // => null
 *
 * let p = new Proxy([1, 2, 3], { get: (o, k) => (k === 'length' ? 1 : o[k]) })
 * console.log(p.length, arrLength(p))
 * // => 1 null
 *
 */
function arrLength(v) {
    try {
        if (Array.isArray(v)) {
            return readLength(v)
        }
        return ArrayBuffer.isView(v) ? typedLen.call(v) : null
    }
    catch (err) {
        return null //已撤銷之代理物件、DataView
    }
}


export default arrLength
