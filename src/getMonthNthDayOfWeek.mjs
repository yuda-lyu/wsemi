import tz from './_tz.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'


/**
 * 取某月第n個星期幾之日，n為負數時由月末倒數(-1即最後一個)
 *
 * g、n、w皆為必須參數：
 * g須為有效之月時間字串'YYYY-MM'(同ismonth)或日時間字串'YYYY-MM-DD'(同isday，只取其年月)，年份0000~9999；
 * n須為整數1~5(第n個)或-1~-5(倒數第n個，-1為最後一個)，數字字串亦可(iseint，去頭尾空白後取值)；
 * w須為整數0~6(0為星期日~6為星期六，同getDayOfWeek)，數字字串亦可；
 * 任一無效回傳''，該月無第n個(如第5個星期一不存在)亦回傳''
 *
 * 計算方式：以日曆欄位於UTC運算(proleptic Gregorian，年份0000~0099不對映為1900~1999)，不經本機時間，故結果不受執行環境之時區影響；不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getMonthNthDayOfWeek.test.mjs Github}
 * @memberOf wsemi
 * @param {String} g 輸入月時間字串'YYYY-MM'或日時間字串'YYYY-MM-DD'
 * @param {Integer|String} n 輸入第幾個，1~5或-1~-5(-1為最後一個)
 * @param {Integer|String} w 輸入星期，0~6(0為星期日)
 * @returns {String} 回傳日時間字串'YYYY-MM-DD'，輸入無效或該月無第n個時回傳''
 * @example
 *
 * console.log(getMonthNthDayOfWeek('2026-11', 4, 4))
 * // => '2026-11-26' (2026年11月第4個星期四)
 *
 * console.log(getMonthNthDayOfWeek('2026-05', -1, 1))
 * // => '2026-05-25' (2026年5月最後一個星期一)
 *
 * console.log(getMonthNthDayOfWeek('2026-12-15', 1, 5))
 * // => '2026-12-04' (只取年月, 12月第1個星期五)
 *
 * console.log(getMonthNthDayOfWeek('2026-02', 5, 1))
 * // => '' (2026年2月無第5個星期一)
 *
 * console.log(getMonthNthDayOfWeek('2026-02', 0, 1))
 * // => '' (n無效)
 *
 */
function getMonthNthDayOfWeek(g, n, w) {

    //check, g為必須參數, 須為有效月時間或日時間(同ismonth、isday之逐欄驗證)
    if (!isestr(g) || !(tz.isWallMonth(g) || tz.isWallDay(g))) {
        return ''
    }

    //check, n為必須參數, 須為1~5或-1~-5之整數(數字字串亦可), 其後只用轉換後之值
    if (!iseint(n, { min: -5, max: 5 })) {
        return ''
    }
    n = Number(n)
    if (n === 0) {
        return ''
    }

    //check, w為必須參數, 須為0~6之整數(數字字串亦可)
    if (!iseint(w, { min: 0, max: 6 })) {
        return ''
    }
    w = Number(w)

    let y = Number(g.slice(0, 4))
    let mo = Number(g.slice(5, 7))

    //dLast, 該月末日(次月之第0日)
    let dLast = Number(tz.utcDay(y, mo + 1, 0).slice(8, 10))

    let d
    if (n > 0) {
        //w1, 該月1日之星期; 第1個w為1日加(w-w1+7)%7日, 其後每7日一個
        let w1 = new Date(tz.wallMs(y, mo, 1)).getUTCDay()
        d = 1 + ((w - w1 + 7) % 7) + (n - 1) * 7
    }
    else {
        //wL, 該月末日之星期; 最後一個w為末日減(wL-w+7)%7日, 其前每7日一個
        let wL = new Date(tz.wallMs(y, mo, dLast)).getUTCDay()
        d = dLast - ((wL - w + 7) % 7) + (n + 1) * 7
    }

    //該月無第n個
    if (d < 1 || d > dLast) {
        return ''
    }

    return tz.utcDay(y, mo, d)
}


export default getMonthNthDayOfWeek
