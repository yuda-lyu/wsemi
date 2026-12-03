import tz from './_tz.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'


/**
 * 輸入日時間字串並增加/減少日數
 *
 * g與n為必須參數：g須為有效之日時間字串(標準寫法'YYYY-MM-DD'，年份0000~9999，日依格里曆之閏年，同isday)，n須為有效整數(iseint，安全整數，數字字串亦可，去頭尾空白後取值，可為正負值)；無效(含Infinity、小數、'0x10'、包裝物件)回傳''，計算後年份超出0000~9999(如'9999-12-31'加1日)亦回傳''
 *
 * 計算方式：日期為不含時區之日曆日，以日曆欄位運算(於UTC進行，同getTimeBetween)，不經本機時間，故結果不受執行環境之時區(含夏令時間、整日被跳過之日如Pacific/Apia之2011-12-30)影響，各時區之結果皆相同；不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/addDay.test.mjs Github}
 * @memberOf wsemi
 * @param {String} g 輸入日時間字串，格式'YYYY-MM-DD'
 * @param {Integer|String} n 輸入要增加的日數整數，可為正負值，須為有效整數(安全整數，數字字串亦可)，無效回傳''
 * @returns {String} 回傳新的日時間字串'YYYY-MM-DD'，輸入無效或計算後年份超出0000~9999時回傳''
 * @example
 *
 * console.log(addDay('2019-01-31', 1))
 * // => '2019-02-01'
 *
 * console.log(addDay('2020-03-01', -1))
 * // => '2020-02-29'
 *
 * console.log(addDay('2019-12-31', '1'))
 * // => '2020-01-01'
 *
 * console.log(addDay('2019-01-01', 1.5))
 * // => ''
 *
 * console.log(addDay('9999-12-31', 1))
 * // => '' (計算後年份10000超出0000~9999)
 *
 */
function addDay(g, n) {

    //check, g為必須參數, 須為有效日時間(同isday之逐欄驗證; 本函數不經dayjs, 故不呼叫isday之assertDayjs)
    if (!isestr(g) || !tz.isWallDay(g)) {
        return ''
    }

    //check, n為必須參數, 須為安全整數(數字字串亦可), 其後只用轉換後之值
    if (!iseint(n, { use: 'safe' })) {
        return ''
    }
    n = Number(n)

    //日欄位加n日, 由內建Date依格里曆進位至月與年(UTC, 不經本機時間); 結果年份超出0000~9999回傳''
    let y = Number(g.slice(0, 4))
    let mo = Number(g.slice(5, 7))
    let d = Number(g.slice(8, 10))
    let r = tz.utcDay(y, mo, d + n)

    return r
}


export default addDay
