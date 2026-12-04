import tz from './_tz.mjs'
import isestr from './isestr.mjs'


/**
 * 取兩日時間字串之曆日差(gEnd減gStart之日數)
 *
 * gStart與gEnd皆為必須參數：須為有效之日時間字串(標準寫法'YYYY-MM-DD'，年份0000~9999，日依格里曆之閏年，同isday)，任一無效回傳null
 *
 * 回傳整數日數，gEnd晚於gStart為正、早於為負、相同為0；以兩日之日曆欄位直接相減(O(1)，不展開日序列)
 *
 * 計算方式：日期為不含時區之日曆日，以日曆欄位於UTC運算(每日恰為86400000毫秒，無夏令時間)，不經本機時間，故結果不受執行環境之時區(含夏令時間、整日被跳過之日如Pacific/Apia之2011-12-30)影響，各時區之結果皆相同；不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getDayDiff.test.mjs Github}
 * @memberOf wsemi
 * @param {String} gStart 輸入開始日時間字串，格式'YYYY-MM-DD'
 * @param {String} gEnd 輸入結束日時間字串，格式'YYYY-MM-DD'
 * @returns {Integer|null} 回傳曆日差整數，輸入無效時回傳null
 * @example
 *
 * console.log(getDayDiff('2019-01-01', '2019-03-01'))
 * // => 59
 *
 * console.log(getDayDiff('2020-03-01', '2020-02-28'))
 * // => -2 (閏年)
 *
 * console.log(getDayDiff('1974-04-01', '1974-04-02'))
 * // => 1 (不受本機時區之夏令時間影響)
 *
 * console.log(getDayDiff('2019-01-01', '2019-02-30'))
 * // => null
 *
 */
function getDayDiff(gStart, gEnd) {

    //check, gStart、gEnd為必須參數, 須為有效日時間(同isday之逐欄驗證)
    if (!isestr(gStart) || !isestr(gEnd)) {
        return null
    }
    let a = tz.parseWallUnit(gStart, 'days')
    let b = tz.parseWallUnit(gEnd, 'days')
    if (a === null || b === null) {
        return null
    }

    //r, 兩日之牆鐘毫秒數(UTC日曆)相減, 每日恰為86400000毫秒
    let r = (b.ms - a.ms) / 86400000

    return r === 0 ? 0 : r //-0視為0
}


export default getDayDiff
