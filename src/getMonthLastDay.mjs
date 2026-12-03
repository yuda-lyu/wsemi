import tz from './_tz.mjs'
import isestr from './isestr.mjs'


/**
 * 輸入月時間或日時間字串，回傳該月之末日
 *
 * g為必須參數，須為有效之月時間字串(標準寫法'YYYY-MM'，同ismonth)或有效之日時間字串(標準寫法'YYYY-MM-DD'，同isday，以其所在之月計算)，年份0000~9999；無效(含'2019-02-29'等不存在之日、非標準寫法、非字串、包裝物件)回傳''
 *
 * 計算方式：該月之天數依格里曆之閏年(2月於閏年為29日，含年份0000~0099，如0000年為閏年、1900年非閏年)，以日曆欄位運算(於UTC進行)，不經本機時間，故結果不受執行環境之時區影響，各時區之結果皆相同；不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getMonthLastDay.test.mjs Github}
 * @memberOf wsemi
 * @param {String} g 輸入月時間字串'YYYY-MM'或日時間字串'YYYY-MM-DD'
 * @returns {String} 回傳該月末日之日時間字串'YYYY-MM-DD'，輸入無效時回傳''
 * @example
 *
 * console.log(getMonthLastDay('2019-02'))
 * // => '2019-02-28'
 *
 * console.log(getMonthLastDay('2020-02'))
 * // => '2020-02-29'
 *
 * console.log(getMonthLastDay('2019-04-10'))
 * // => '2019-04-30'
 *
 * console.log(getMonthLastDay('2019-02-29'))
 * // => '' (不存在之日)
 *
 */
function getMonthLastDay(g) {

    //check, g為必須參數, 須為有效月時間或日時間(同ismonth、isday之逐欄驗證; 本函數不經dayjs, 故不呼叫其assertDayjs)
    if (!isestr(g)) {
        return ''
    }
    let ym = ''
    if (tz.isWallMonth(g)) {
        ym = g
    }
    else if (tz.isWallDay(g)) {
        ym = g.slice(0, 7)
    }
    else {
        return ''
    }

    //次月之第0日即該月末日, 由內建Date依格里曆判斷閏年(UTC, 不經本機時間)
    let y = Number(ym.slice(0, 4))
    let mo = Number(ym.slice(5, 7))
    let r = tz.utcDay(y, mo + 1, 0)

    return r
}


export default getMonthLastDay
