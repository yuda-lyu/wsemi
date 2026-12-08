import istimeTZ from './istimeTZ.mjs'
import istimemsTZ from './istimemsTZ.mjs'
import tz from './_tz.mjs'


/**
 * 帶時區之秒時間或毫秒時間字串轉時刻(epoch毫秒數)
 *
 * t須為istimeTZ或istimemsTZ為true之字串(秒時間'YYYY-MM-DDTHH:mm:ss'或毫秒時間'YYYY-MM-DDTHH:mm:ss.SSS'，加時區'Z'或'±HH:mm'，年份0000~9999)，其他(不帶時區、只有日期、其他小數位數、時區無效如'+24:00'、非字串、String包裝物件)回傳null，永不拋錯
 * 計算方式：取字串中之牆鐘欄位減去所帶之偏移(逐欄解析，不經本機時間與Date.parse)，故結果不受執行環境之時區影響；年份0000~0099不對映為1900~1999
 * 無效回傳null(同time2msTZ之{Number|null})；有效輸入之結果必為有限數字(含0與負數)，故可以 === null 判定失敗
 * 不帶時區之牆鐘時間須指定IANA時區者用time2msTZ；反向(時刻轉帶時區之字串)用datems2strTZ、date2strTZ
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/timeTZ2ms.test.mjs Github}
 * @memberOf wsemi
 * @param {String} t 輸入帶時區之秒時間或毫秒時間字串
 * @returns {Number|null} 回傳epoch毫秒數，輸入無效回傳null
 * @example
 *
 * console.log(timeTZ2ms('2019-01-01T08:00:00+08:00'))
 * // => 1546300800000
 *
 * console.log(timeTZ2ms('2019-01-01T00:00:00.123Z'))
 * // => 1546300800123
 *
 * console.log(timeTZ2ms('2019-01-01T00:00:00-05:30'))
 * // => 1546320600000
 *
 * console.log(timeTZ2ms('1970-01-01T00:00:00Z'))
 * // => 0
 *
 * console.log(timeTZ2ms('2019-01-01T08:00:00'))
 * // => null (不帶時區)
 *
 * console.log(timeTZ2ms('2019-01-01'))
 * // => null
 *
 * console.log(timeTZ2ms('2019-01-01T08:00:00+24:00'))
 * // => null
 *
 */
function timeTZ2ms(t) {

    //check, 有效之定義即istimeTZ、istimemsTZ(判斷函數為單一出處)
    if (!istimeTZ(t) && !istimemsTZ(t)) {
        return null
    }

    //p, 逐欄解析(同istimeTZ、istimemsTZ之解析); 已經判定為有效, 防禦性處置解析不到或無偏移者
    let p = tz.parseTimeAny(t, false)
    if (p === null || p.offM === null) {
        return null
    }

    //r, 牆鐘減偏移; -0正規化為0
    let r = p.wall - p.offM * 60000
    if (!Number.isFinite(r)) {
        return null
    }
    return r === 0 ? 0 : r
}


export default timeTZ2ms
