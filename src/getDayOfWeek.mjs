import tz from './_tz.mjs'
import isestr from './isestr.mjs'


/**
 * 取日時間字串之星期
 *
 * g為必須參數：須為有效之日時間字串(標準寫法'YYYY-MM-DD'，年份0000~9999，日依格里曆之閏年，同isday)，無效回傳null
 *
 * 回傳0~6之整數，0為星期日、1為星期一、…、6為星期六(同內建Date之getDay與dayjs之day())
 *
 * 計算方式：日期為不含時區之日曆日(proleptic Gregorian，年份0000~0099不對映為1900~1999)，以日曆欄位於UTC運算，不經本機時間，故結果不受執行環境之時區影響(整日被跳過之日如Pacific/Apia之2011-12-30仍為星期五)；不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getDayOfWeek.test.mjs Github}
 * @memberOf wsemi
 * @param {String} g 輸入日時間字串，格式'YYYY-MM-DD'
 * @returns {Integer|null} 回傳星期整數(0為星期日~6為星期六)，輸入無效時回傳null
 * @example
 *
 * console.log(getDayOfWeek('2026-12-04'))
 * // => 5 (星期五)
 *
 * console.log(getDayOfWeek('2000-01-01'))
 * // => 6 (星期六)
 *
 * console.log(getDayOfWeek('0000-01-01'))
 * // => 6 (西元前1年1月1日, 依proleptic Gregorian)
 *
 * console.log(getDayOfWeek('2019-02-29'))
 * // => null (不存在之日)
 *
 */
function getDayOfWeek(g) {

    //check, g為必須參數, 須為有效日時間(同isday之逐欄驗證)
    if (!isestr(g) || !tz.isWallDay(g)) {
        return null
    }

    //w, 牆鐘日之UTC星期
    let w = new Date(tz.wallMs(Number(g.slice(0, 4)), Number(g.slice(5, 7)), Number(g.slice(8, 10)))).getUTCDay()

    return w
}


export default getDayOfWeek
