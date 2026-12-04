import tz from './_tz.mjs'
import getOptReader from './getOptReader.mjs'


//DIS, opt.disambiguation之可選值
let DIS = ['compatible', 'earlier', 'later', 'reject']


/**
 * 指定IANA時區之牆鐘時間字串轉時刻(epoch毫秒數)
 *
 * t與timeZone皆為必須參數：
 * t須為不帶時區之日時間'YYYY-MM-DD'(視為00:00:00)、秒時間'YYYY-MM-DDTHH:mm:ss'或毫秒時間'YYYY-MM-DDTHH:mm:ss.SSS'(同isday、istime、istimems，年份0000~9999)，為該時區之牆鐘時間；
 * timeZone須為非空原始字串且為執行環境之Intl所接受之時區名稱(同date2strTZ)；任一無效回傳null
 *
 * 該牆鐘時間於該時區不存在(夏令時間開始之空窗、整日被跳過之日如Pacific/Apia之2011-12-30)或出現兩次(夏令時間結束之重疊時段)時，依opt.disambiguation(同TC39 Temporal之ZonedDateTime)：
 * 1. 'compatible'(預設)：空窗者以空窗前之偏移解讀(即往後推移空窗之長度，如America/New_York之2026-03-08T02:30:00得03:30:00-04:00之時刻)，重疊者取較早之時刻
 * 2. 'earlier'：空窗者以空窗後之偏移解讀(往前推移空窗之長度)，重疊者取較早之時刻
 * 3. 'later'：空窗者同'compatible'，重疊者取較晚之時刻
 * 4. 'reject'：空窗或重疊者回傳null
 * 非上列之值視為未給，用'compatible'
 *
 * 計算方式：各時刻之偏移取自執行環境內建之Intl.DateTimeFormat(不經本機時間與dayjs，故不受執行環境之時區影響，年份0000~0099不對映為1900~1999)，地方平時等含秒之偏移亦精確；
 * 以該牆鐘時間前後各1日之偏移為候選，回驗候選時刻之牆鐘是否即所給者而判定唯一、空窗或重疊
 *
 * 年份0000~9999限所給之牆鐘時間，換算後之時刻可在UTC之0000年前或9999年後(如'0000-01-01'於Asia/Taipei為UTC之西元前1年12月31日)，照樣回傳其毫秒數(同Temporal)
 *
 * 正向(時刻轉該時區之字串)用date2strTZ、datems2strTZ；帶偏移之字串(如'2019-01-01T08:00:00+08:00')可直接以Date.parse取時刻
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/time2msTZ.test.mjs Github}
 * @memberOf wsemi
 * @param {String} t 輸入牆鐘時間字串(不帶時區)
 * @param {String} timeZone 輸入IANA時區字串，例如'Asia/Taipei'
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {String} [opt.disambiguation='compatible'] 輸入不存在或出現兩次之牆鐘時間之處置字串，可選'compatible'、'earlier'、'later'、'reject'，預設'compatible'
 * @returns {Number|null} 回傳epoch毫秒數，輸入無效(或'reject'遇空窗、重疊)時回傳null
 * @example
 *
 * console.log(time2msTZ('2019-01-01T08:00:00', 'Asia/Taipei'))
 * // => 1546300800000
 *
 * console.log(time2msTZ('2019-01-01T08:00:00.123', 'Asia/Taipei'))
 * // => 1546300800123
 *
 * console.log(time2msTZ('2026-03-08T02:30:00', 'America/New_York'))
 * // => 1772955000000 (空窗, 即2026-03-08T03:30:00-04:00)
 *
 * console.log(time2msTZ('2026-11-01T01:30:00', 'America/New_York'))
 * // => 1793511000000 (重疊, 較早者即2026-11-01T01:30:00-04:00)
 *
 * console.log(time2msTZ('2026-11-01T01:30:00', 'America/New_York', { disambiguation: 'later' }))
 * // => 1793514600000 (2026-11-01T01:30:00-05:00)
 *
 * console.log(time2msTZ('2026-03-08T02:30:00', 'America/New_York', { disambiguation: 'reject' }))
 * // => null
 *
 * console.log(time2msTZ('2019-01-01T08:00:00+08:00', 'Asia/Taipei'))
 * // => null (t不可帶時區)
 *
 */
function time2msTZ(t, timeZone, opt) {

    //check, t為必須參數, 須為不帶時區之日時間、秒時間或毫秒時間
    let p = tz.parseTimeAny(t, true)
    if (p === null || p.offM !== null) {
        return null
    }

    //check, timeZone為必須參數, 驗證用之格式器即使用之格式器
    let f = tz.zoneFormatter(timeZone)
    if (f === null) {
        return null
    }

    //disambiguation, 非預期之值視為未給(K3)
    let rd = getOptReader('wsemi time2msTZ', opt)
    let dis = rd('disambiguation', 'compatible', (v) => DIS.indexOf(v) >= 0, `'compatible', 'earlier', 'later' or 'reject'`, `'compatible'`)

    let w = p.wall

    //offB, offA: 牆鐘前後各1日之偏移(偏移之絕對值小於1日, 故其間至多含該牆鐘附近之一次轉換; 同Temporal之GetPossibleEpochNanoseconds)
    let offB = tz.zoneOffsetMs(f, w - 86400000)
    let offA = tz.zoneOffsetMs(f, w + 86400000)

    //cs, 候選時刻: 以候選偏移解讀後, 該時刻之偏移須即候選偏移(即其牆鐘為所給者)
    let cs = []
    for (let off of offB === offA ? [offB] : [offB, offA]) {
        let c = w - off
        if (tz.zoneOffsetMs(f, c) === off && cs.indexOf(c) < 0) {
            cs.push(c)
        }
    }
    cs.sort((a, b) => a - b)

    let r = null
    if (cs.length === 1) {
        r = cs[0]
    }
    else if (cs.length >= 2) {
        //重疊: 出現兩次
        if (dis === 'reject') {
            return null
        }
        r = dis === 'later' ? cs[cs.length - 1] : cs[0]
    }
    else {
        //空窗: 不存在
        if (dis === 'reject') {
            return null
        }
        r = dis === 'earlier' ? w - offA : w - offB
    }

    if (!Number.isFinite(r)) {
        return null
    }
    return r === 0 ? 0 : r
}


export default time2msTZ
