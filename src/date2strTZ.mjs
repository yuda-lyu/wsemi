import tz from './_tz.mjs'
import toInstantMs from './_instant.mjs'


/**
 * 時刻(Date物件或毫秒數)轉指定IANA時區之秒時間字串，含時區偏移
 *
 * v與timeZone皆為必須參數：
 * v須為有效之Date物件(以內部槽判定)或有限之原始數字(epoch毫秒；小數依內建Date截去)；數字字串(如'2026')與時間字串皆無效(排程第868項起；修前數字字串當毫秒)；
 * timeZone須為非空原始字串且為執行環境之Intl所接受之時區名稱(如'Asia/Taipei'、'UTC'、'America/New_York'；是否接受取決於執行環境之ICU資料，同genClockTZ)；
 * 任一無效回傳''
 *
 * 回傳'YYYY-MM-DDTHH:mm:ss±HH:mm'，為該時區於該時刻之牆鐘時間與UTC偏移(夏令時間依該時區之規則)，年份為4位數(0000~9999，超出時回傳'')，秒以下截去
 *
 * 計算方式：牆鐘欄位與偏移取自執行環境內建之Intl.DateTimeFormat(語系固定，不經本機時間與dayjs，故不受執行環境之時區、使用端dayjs全域語系與外掛影響，年份0000~0099不對映為1900~1999)；
 * 偏移含秒者(約1900年以前之地方平時，如Asia/Kathmandu之+05:41:16)取最接近之整分，時刻欄位依該偏移換算，故字串解析回之時刻即輸入之時刻(至秒)
 *
 * 反向：本函數之字串以Date.parse即得原時刻(至秒)；牆鐘時間與時區轉時刻用time2msTZ(以真實偏移解讀，故偏移含秒之時期，取本函數字串之牆鐘欄位再經time2msTZ者與原時刻相差不足30秒)；只取日期用date2dayTZ；本機時區用date2str
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/date2strTZ.test.mjs Github}
 * @memberOf wsemi
 * @param {Date|Number} v 輸入Date物件或epoch毫秒數
 * @param {String} timeZone 輸入IANA時區字串，例如'Asia/Taipei'
 * @returns {String} 回傳秒時間字串，含時區偏移，輸入無效或年份超出0000~9999時回傳''
 * @example
 *
 * console.log(date2strTZ(new Date('2019-01-01T00:00:00Z'), 'Asia/Taipei'))
 * // => '2019-01-01T08:00:00+08:00'
 *
 * console.log(date2strTZ(1774677600000, 'America/New_York'))
 * // => '2026-03-28T02:00:00-04:00' (夏令時間)
 *
 * console.log(date2strTZ(1546300800000, 'Asia/Kathmandu'))
 * // => '2019-01-01T05:45:00+05:45'
 *
 * console.log(date2strTZ(1546300800000, 'Asia/Taipeii'))
 * // => '' (時區無效)
 *
 * console.log(date2strTZ('1546300800000', 'Asia/Taipei'))
 * // => '' (數字字串無效)
 *
 */
function date2strTZ(v, timeZone) {

    //check, v為必須參數
    let ms = toInstantMs(v)
    if (ms === null) {
        return ''
    }

    //check, timeZone為必須參數, 驗證用之格式器即使用之格式器
    let f = tz.zoneFormatter(timeZone)
    if (f === null) {
        return ''
    }

    let { offM } = tz.zoneWall(ms, f)
    return tz.instantIso(ms, offM, false)
}


export default date2strTZ
