import tz from './_tz.mjs'
import toInstantMs from './_instant.mjs'


/**
 * 時刻(Date物件或毫秒數)轉本機毫秒時間字串，含時區偏移
 *
 * v為必須參數：須為有效之Date物件(以內部槽判定)或有限之原始數字(epoch毫秒；小數依內建Date截去)，無效回傳''；數字字串與時間字串皆無效，同date2str(排程第868項起；修前數字字串當毫秒)
 *
 * 回傳'YYYY-MM-DDTHH:mm:ss.SSS±HH:mm'，為執行環境之本機時區之時間，年份為4位數(0000~9999，超出時回傳'')；偏移之取法同date2str(不經dayjs，含秒之偏移取最接近之整分且時刻欄位依該偏移換算)
 *
 * 須指定時區者用datems2strTZ；現在時間用nowms2str
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/datems2str.test.mjs Github}
 * @memberOf wsemi
 * @param {Date|Number} v 輸入Date物件或epoch毫秒數
 * @returns {String} 回傳毫秒時間字串，含時區偏移，輸入無效或年份超出0000~9999時回傳''
 * @example
 *
 * //以下為本機時區Asia/Taipei之結果
 *
 * console.log(datems2str(new Date('2019-01-01T00:00:00.123Z')))
 * // => '2019-01-01T08:00:00.123+08:00'
 *
 * console.log(datems2str(1546300800123))
 * // => '2019-01-01T08:00:00.123+08:00'
 *
 * console.log(datems2str('1546300800123'))
 * // => '' (數字字串無效)
 *
 * console.log(datems2str(null))
 * // => ''
 *
 */
function datems2str(v) {

    //check, v為必須參數
    let ms = toInstantMs(v)
    if (ms === null) {
        return ''
    }

    let { offM } = tz.zoneWall(ms)
    return tz.instantIso(ms, offM, true)
}


export default datems2str
