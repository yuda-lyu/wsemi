import tz from './_tz.mjs'
import toInstantMs from './_instant.mjs'


/**
 * 時刻(Date物件或毫秒數)轉指定IANA時區之日時間字串
 *
 * v與timeZone皆為必須參數，有效輸入同date2strTZ(v須為Date物件或原始數字，數字字串無效，如'2026'修前當毫秒，於負偏移時區得1969-12-31)，任一無效回傳''
 *
 * 回傳'YYYY-MM-DD'，為該時區於該時刻之日期(如台北日期)，年份為4位數(0000~9999，超出時回傳'')；計算方式同date2strTZ(Intl，不經本機時間與dayjs)，偏移為整分者(1900年代以後之各時區)即date2strTZ之前10字元；
 * 偏移含秒者(約1900年以前之地方平時)取該時區之真實牆鐘之日期(偏移不捨入)，日界前後不足30秒內可能與date2strTZ之前10字元不同(後者之牆鐘依整分偏移換算)
 *
 * timeZone恰為字串'UTC'時以getUTC*取日(不經Intl，成本遠低於一般路徑)，輸出與一般路徑(如'Etc/UTC')逐位相同(含年份0000~9999之界、1970年以前、年份0~99、無效輸入)；'utc'、'Etc/UTC'、'GMT'等他種寫法走一般路徑
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/date2dayTZ.test.mjs Github}
 * @memberOf wsemi
 * @param {Date|Number} v 輸入Date物件或epoch毫秒數
 * @param {String} timeZone 輸入IANA時區字串，例如'Asia/Taipei'
 * @returns {String} 回傳日時間字串'YYYY-MM-DD'，輸入無效或年份超出0000~9999時回傳''
 * @example
 *
 * console.log(date2dayTZ(new Date('2019-01-01T16:00:00Z'), 'Asia/Taipei'))
 * // => '2019-01-02'
 *
 * console.log(date2dayTZ(1546358400000, 'America/New_York'))
 * // => '2019-01-01'
 *
 * console.log(date2dayTZ(NaN, 'Asia/Taipei'))
 * // => ''
 *
 * console.log(date2dayTZ('2026', 'America/New_York'))
 * // => '' (數字字串無效, 修前得'1969-12-31')
 *
 */
function date2dayTZ(v, timeZone) {

    //check, v為必須參數
    let ms = toInstantMs(v)
    if (ms === null) {
        return ''
    }

    //timeZone恰為'UTC'(第1215c項第4項): 偏移恆為0, 牆鐘即時刻, 以getUTC*取日(經tz.fmtWall), 不經Intl(逐位同下方一般路徑; 'Etc/UTC'、'utc'、'GMT'等他種寫法仍走一般路徑)
    if (timeZone === 'UTC') {
        return tz.fmtWall(ms, false).slice(0, 10)
    }

    //check, timeZone為必須參數
    let f = tz.zoneFormatter(timeZone)
    if (f === null) {
        return ''
    }

    let { wall } = tz.zoneWall(ms, f)
    return tz.fmtWall(wall, false).slice(0, 10)
}


export default date2dayTZ
