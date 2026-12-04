import addTime from './_addTime.mjs'


/**
 * 輸入時間字串並增加/減少分鐘數
 *
 * t與n為必須參數：
 * t須為秒時間'YYYY-MM-DDTHH:mm:ss'、毫秒時間'YYYY-MM-DDTHH:mm:ss.SSS'，或其帶有效時區偏移者('Z'或'±HH:mm'，HH為00~23、mm為00~59)，年份0000~9999(同istime、istimems、istimeTZ、istimemsTZ)；
 * n須為有效整數(iseint，安全整數，數字字串亦可，去頭尾空白後取值，可為正負值)；
 * 任一無效(含小數、Infinity、包裝物件)回傳''，計算後年份超出0000~9999亦回傳''
 *
 * 回傳與輸入同格式之字串(毫秒時間仍含毫秒；帶偏移者偏移不變，'Z'仍為'Z')
 *
 * 計算方式：所給之時間視為固定偏移(不帶時區者為同一固定時區)之牆鐘時刻，每分鐘固定60000毫秒，跨日、月、年依格里曆進位(同addDay)，於UTC進行，不經本機時間與dayjs，故結果不受執行環境之時區(含夏令時間)影響；固定偏移下牆鐘之加減即時刻之加減
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/addMinute.test.mjs Github}
 * @memberOf wsemi
 * @param {String} t 輸入時間字串，不帶時區或帶時區偏移
 * @param {Integer|String} n 輸入要增加的分鐘數整數，可為正負值，須為有效整數(安全整數，數字字串亦可)，無效回傳''
 * @returns {String} 回傳新的時間字串(與輸入同格式)，輸入無效或計算後年份超出0000~9999時回傳''
 * @example
 *
 * console.log(addMinute('2019-01-01T23:59:00', 1))
 * // => '2019-01-02T00:00:00'
 *
 * console.log(addMinute('2020-02-28T23:30:00+05:45', 30))
 * // => '2020-02-29T00:00:00+05:45'
 *
 * console.log(addMinute('2019-01-01T00:00:00', -1))
 * // => '2018-12-31T23:59:00'
 *
 * console.log(addMinute('9999-12-31T23:59:00', 1))
 * // => '' (計算後年份10000超出0000~9999)
 *
 */
function addMinute(t, n) {
    return addTime(t, n, 60000)
}


export default addMinute
