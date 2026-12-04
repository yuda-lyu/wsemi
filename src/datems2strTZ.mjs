import tz from './_tz.mjs'
import toInstantMs from './_instant.mjs'


/**
 * 時刻(Date物件或毫秒數)轉指定IANA時區之毫秒時間字串，含時區偏移
 *
 * v與timeZone皆為必須參數，有效輸入同date2strTZ(v須為Date物件或原始數字，數字字串無效)，任一無效回傳''
 *
 * 回傳'YYYY-MM-DDTHH:mm:ss.SSS±HH:mm'，為該時區於該時刻之牆鐘時間與UTC偏移，年份為4位數(0000~9999，超出時回傳'')；計算方式同date2strTZ(Intl，不經本機時間與dayjs；含秒之偏移取最接近之整分且時刻欄位依該偏移換算)
 *
 * 反向：本函數之字串以Date.parse即得原時刻；牆鐘時間與時區轉時刻用time2msTZ(偏移含秒之時期，取本函數字串之牆鐘欄位再經time2msTZ者與原時刻相差不足30秒，同date2strTZ)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/datems2strTZ.test.mjs Github}
 * @memberOf wsemi
 * @param {Date|Number} v 輸入Date物件或epoch毫秒數
 * @param {String} timeZone 輸入IANA時區字串，例如'Asia/Taipei'
 * @returns {String} 回傳毫秒時間字串，含時區偏移，輸入無效或年份超出0000~9999時回傳''
 * @example
 *
 * console.log(datems2strTZ(1546300800123, 'Asia/Taipei'))
 * // => '2019-01-01T08:00:00.123+08:00'
 *
 * console.log(datems2strTZ(new Date('2019-01-01T00:00:00.123Z'), 'UTC'))
 * // => '2019-01-01T00:00:00.123+00:00'
 *
 * console.log(datems2strTZ(1546300800123, ''))
 * // => ''
 *
 * console.log(datems2strTZ('1546300800123', 'Asia/Taipei'))
 * // => '' (數字字串無效)
 *
 */
function datems2strTZ(v, timeZone) {

    //check, v為必須參數
    let ms = toInstantMs(v)
    if (ms === null) {
        return ''
    }

    //check, timeZone為必須參數
    let f = tz.zoneFormatter(timeZone)
    if (f === null) {
        return ''
    }

    let { offM } = tz.zoneWall(ms, f)
    return tz.instantIso(ms, offM, true)
}


export default datems2strTZ
