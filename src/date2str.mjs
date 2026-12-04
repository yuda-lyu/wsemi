import tz from './_tz.mjs'
import toInstantMs from './_instant.mjs'


/**
 * 時刻(Date物件或毫秒數)轉本機秒時間字串，含時區偏移
 *
 * v為必須參數：須為有效之Date物件(以內部槽判定)或有限之原始數字(epoch毫秒；小數依內建Date截去)，無效回傳''；數字字串(如'2026'、'1546300800000')與時間字串皆無效，由字串取得毫秒者請先自行轉為數字或Date(排程第868項起；修前數字字串當毫秒)
 *
 * 回傳'YYYY-MM-DDTHH:mm:ss±HH:mm'，為執行環境之本機時區之時間(本機時區依執行環境，如Node.js之TZ環境變數)，年份為4位數(0000~9999，超出時回傳'')，秒以下截去
 *
 * 偏移：取自本機時間之牆鐘與時刻之差，不經dayjs之format(dayjs將偏移捨入至15分，如Asia/Kathmandu於1920年前之+05:41:16寫為+05:45)，不受使用端dayjs全域語系與外掛影響；偏移含秒者(約1900年以前之地方平時)取最接近之整分，時刻欄位依該偏移換算，故字串解析回之時刻即輸入之時刻(至秒)
 *
 * 須指定時區者用date2strTZ；現在時間用now2str
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/date2str.test.mjs Github}
 * @memberOf wsemi
 * @param {Date|Number} v 輸入Date物件或epoch毫秒數
 * @returns {String} 回傳秒時間字串，含時區偏移，輸入無效或年份超出0000~9999時回傳''
 * @example
 *
 * //以下為本機時區Asia/Taipei之結果
 *
 * console.log(date2str(new Date('2019-01-01T00:00:00Z')))
 * // => '2019-01-01T08:00:00+08:00'
 *
 * console.log(date2str(1546300800000))
 * // => '2019-01-01T08:00:00+08:00'
 *
 * console.log(date2str(new Date('invalid')))
 * // => ''
 *
 * console.log(date2str('1546300800000'))
 * // => '' (數字字串無效)
 *
 */
function date2str(v) {

    //check, v為必須參數
    let ms = toInstantMs(v)
    if (ms === null) {
        return ''
    }

    let { offM } = tz.zoneWall(ms)
    return tz.instantIso(ms, offM, false)
}


export default date2str
