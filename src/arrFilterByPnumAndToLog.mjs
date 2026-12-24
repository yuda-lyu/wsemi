import map from 'lodash-es/map.js'
import isearr from './isearr.mjs'
import arrFilterByPnum from './arrFilterByPnum.mjs'


/**
 * 過濾陣列內元素僅保留正數(不含0)，並且自動轉數值，再轉自然對數(Math.log)
 *
 * 正數之取法同arrFilterByPnum：Infinity、'Infinity'、'1e400'會保留並以Number.MAX_VALUE計算，得約709.78；'0x10'等寫法亦保留並轉為十進位值計算。需只收有限正數者改用arrFilterByENum(arr).filter((v) => v > 0)後自行取對數
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/arrFilterByPnumAndToLog.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} arr 輸入原始陣列
 * @returns {Array} 回傳新陣列
 * @example
 *
 * let arr
 *
 * arr = ['abc', '-2.2', '-1.1', -1.1, -1, -0.5, 0, '0', 0.5, 1, 1.1, '1.1', '2.2', 'xyz']
 * console.log(arrFilterByPnumAndToLog(arr))
 * // => [
 * //   -0.6931471805599453,
 * //   0,
 * //   0.09531017980432493,
 * //   0.09531017980432493,
 * //   0.7884573603642703
 * // ]
 *
 * arr = ['-2.2', '-1.1', -1.1, -1, -0.5, 0, '0']
 * console.log(arrFilterByPnumAndToLog(arr))
 * // => []
 *
 * //無窮大與溢位之字串保留為Number.MAX_VALUE後取對數, 十六進位寫法轉為十進位值; 供計算者改用arrFilterByENum
 * arr = [1, Infinity, '1e400', '0x10', -Infinity]
 * console.log(arrFilterByPnumAndToLog(arr))
 * // => [ 0, 709.782712893384, 709.782712893384, 2.772588722239781 ]
 *
 */
function arrFilterByPnumAndToLog(arr) {

    //check
    if (!isearr(arr)) {
        return []
    }

    //不用cloneDeep

    //arrFilterByPnum, 有使用cloneDeep
    arr = arrFilterByPnum(arr)

    //map
    arr = map(arr, Math.log)

    return arr
}


export default arrFilterByPnumAndToLog
