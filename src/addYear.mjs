import tz from './_tz.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'


/**
 * 輸入日時間字串並增加/減少年數
 *
 * g與n為必須參數：g須為有效之日時間字串(標準寫法'YYYY-MM-DD'，年份0000~9999，日依格里曆之閏年，同isday)，n須為有效整數(iseint，安全整數，數字字串亦可，去頭尾空白後取值，可為正負值)；無效(含Infinity、小數、'0x10'、包裝物件)回傳''，計算後年份超出0000~9999亦回傳''
 *
 * 計算方式：月、日不變，只改年份；2月29日加減後落在非閏年時取該年2月28日(與dayjs之add(n, 'year')相同之夾取，但年份0000~0099依格里曆判斷閏年，如0000年為閏年)。日期為不含時區之日曆日，以日曆欄位運算(於UTC進行)，不經本機時間，故結果不受執行環境之時區影響，各時區之結果皆相同；不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/addYear.test.mjs Github}
 * @memberOf wsemi
 * @param {String} g 輸入日時間字串，格式'YYYY-MM-DD'
 * @param {Integer|String} n 輸入要增加的年數整數，可為正負值，須為有效整數(安全整數，數字字串亦可)，無效回傳''
 * @returns {String} 回傳新的日時間字串'YYYY-MM-DD'，輸入無效或計算後年份超出0000~9999時回傳''
 * @example
 *
 * console.log(addYear('2019-03-15', 2))
 * // => '2021-03-15'
 *
 * console.log(addYear('2020-02-29', 1))
 * // => '2021-02-28'
 *
 * console.log(addYear('2020-02-29', 4))
 * // => '2024-02-29'
 *
 * console.log(addYear('2020-02-29', '-1'))
 * // => '2019-02-28'
 *
 * console.log(addYear('9999-01-01', 1))
 * // => '' (計算後年份10000超出0000~9999)
 *
 */
function addYear(g, n) {

    //check, g為必須參數, 須為有效日時間(同isday之逐欄驗證; 本函數不經dayjs, 故不呼叫isday之assertDayjs)
    if (!isestr(g) || !tz.isWallDay(g)) {
        return ''
    }

    //check, n為必須參數, 須為安全整數(數字字串亦可), 其後只用轉換後之值
    if (!iseint(n, { use: 'safe' })) {
        return ''
    }
    n = Number(n)

    let y = Number(g.slice(0, 4))
    let mo = Number(g.slice(5, 7))
    let d = Number(g.slice(8, 10))

    //y2, 計算後年份須在0000~9999
    let y2 = y + n
    if (!(y2 >= 0 && y2 <= 9999)) {
        return ''
    }

    //dLast, 計算後年份之該月末日(次月之第0日, 由內建Date依格里曆判斷閏年), 日超出者夾至末日(只有2月29日落在非閏年時發生)
    let dLast = Number(tz.utcDay(y2, mo + 1, 0).slice(8, 10))
    let r = tz.utcDay(y2, mo, Math.min(d, dLast))

    return r
}


export default addYear
