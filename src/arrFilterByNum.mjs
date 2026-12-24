import map from 'lodash-es/map.js'
import filter from 'lodash-es/filter.js'
import cloneDeep from 'lodash-es/cloneDeep.js'
import isearr from './isearr.mjs'
import isnum from './isnum.mjs'
import cdbl from './cdbl.mjs'


/**
 * 過濾陣列內元素僅保留數字，並且自動轉數值
 *
 * 以isnum判定、以cdbl取值：Infinity、'Infinity'、'1e400'會保留並成為Number.MAX_VALUE(負者為-Number.MAX_VALUE)，'0x10'等寫法亦保留並轉為十進位值。供計算(平均、統計)者請用arrFilterByENum，其只保留有限之有效數字
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/arrFilterByNum.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} arr 輸入原始陣列
 * @returns {Array} 回傳新陣列
 * @example
 *
 * let arr
 *
 * arr = ['abc', '-2.2', '-1.1', -1.1, -1, -0.5, 0, '0', 0.5, 1, 1.1, '1.1', '2.2', 'xyz']
 * console.log(arrFilterByNum(arr))
 * // => [ -2.2, -1.1, -1.1, -1, -0.5, 0, 0, 0.5, 1, 1.1, 1.1, 2.2 ]
 *
 * arr = ['-2.2', '-1.1', -1.1, -1, -0.5, 0, '0']
 * console.log(arrFilterByNum(arr))
 * // => [ -2.2, -1.1, -1.1, -1, -0.5, 0, 0 ]
 *
 * //無窮大與溢位之字串保留為Number.MAX_VALUE或其負值, 十六進位寫法轉為十進位值; 供計算者改用arrFilterByENum
 * arr = [1, Infinity, '1e400', '0x10', -Infinity]
 * console.log(arrFilterByNum(arr))
 * // => [ 1, 1.7976931348623157e+308, 1.7976931348623157e+308, 16, -1.7976931348623157e+308 ]
 *
 */
function arrFilterByNum(arr) {

    //check
    if (!isearr(arr)) {
        return []
    }

    //cloneDeep
    arr = cloneDeep(arr)

    //filter
    arr = filter(arr, isnum)

    //map
    arr = map(arr, cdbl)

    return arr
}


export default arrFilterByNum
