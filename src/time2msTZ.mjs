import tz from './_tz.mjs'
import getOptReader from './_getOptReaderBase.mjs'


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
 * 以該牆鐘時間前後各1日之偏移解讀為候選，回驗候選時刻之牆鐘是否即所給者而判定唯一、空窗或重疊(disambiguation語意同TC39 Temporal)；前提為該前後各1日之間至多一次轉換，
 * 空窗之推移亦以推移後時刻之牆鐘回讀驗證。取樣所得之偏移與前提不符者(其間兩次以上轉換)，四種disambiguation皆回傳null(排程第874項起；修前可回傳錯誤之時刻)。
 * 限制：僅取4個時刻之偏移，其間兩次以上轉換而取樣看不出者無從偵測，仍可能回傳值——如重疊判為唯一、或存在之時刻判為空窗而回推移值；
 * 另空窗之推移後牆鐘若又因下一次轉換而出現兩次，本函數回其中與推移相應者，不另依Temporal取最早或最晚。
 * 以每6小時取樣掃描IANA全部時區1850~2100年(Node 24、tzdata 2026e)，所見相鄰轉換之間隔最短167小時(短於6小時之往返該掃描看不到)
 *
 * 常見組合(以前提成立、或取樣能識別其不成立為準)：
 * 1. 空窗拒收、重疊取較早者(如資料匯入不接受不存在之時間)：'earlier'與預設('compatible')之結果相同即採用，不同即為空窗
 *    let e = time2msTZ(t, timeZone, { disambiguation: 'earlier' })
 *    let ms = e === time2msTZ(t, timeZone) ? e : null //唯一者二者同值; 重疊者二者同為較早時刻; 空窗者二者必異; 無效輸入與前提不符者二者皆null
 * 2. 'reject'回傳null時分辨原因：'earlier'與預設皆為null者為無效輸入或前提不符；二者同值(非null)者為重疊；二者異者為空窗
 *
 * 單次成本：有效輸入每次呼叫取Intl偏移(formatToParts)3次(前後各1日偏移相同)或4次，約0.01~0.02毫秒(Node 24實測)；格式器依時區名稱快取，未命中(首次使用，或快取滿1000筆清空後)另建一次(約0.05毫秒)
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
 * @returns {Number|null} 回傳epoch毫秒數，輸入無效、'reject'遇空窗或重疊、或該牆鐘時間前後各1日之偏移取樣與至多一次轉換之前提不符時回傳null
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
 * //空窗拒收、重疊取較早者
 * let strict = (t, z) => {
 *     let e = time2msTZ(t, z, { disambiguation: 'earlier' })
 *     return e === time2msTZ(t, z) ? e : null
 * }
 * console.log(strict('2026-03-08T02:30:00', 'America/New_York'), strict('2026-11-01T01:30:00', 'America/New_York'))
 * // => null 1793511000000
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

    //offB, offA: 牆鐘前後各1日之偏移(偏移之絕對值小於1日, 故候選時刻必在其間); 前提為其間至多一次轉換, 由下方四個取樣之型別檢核
    let offB = tz.zoneOffsetMs(f, w - 86400000)
    let offA = tz.zoneOffsetMs(f, w + 86400000)

    //cB、cA: 以offB、offA解讀之候選時刻; sB、sA: 該時刻之偏移. 偏移即解讀所用者, 其牆鐘即所給者(逐欄相符; 偏移為整秒, 毫秒不受影響)
    let cB = w - offB
    let sB = tz.zoneOffsetMs(f, cB)
    let cA = cB
    let sA = sB
    if (offA !== offB) {
        cA = w - offA
        sA = tz.zoneOffsetMs(f, cA)
    }

    //前提: 前後各1日之間至多一次轉換. 依此, 四個取樣(offB、offA、sB、sA)只可能為下列各型; 不符者(兩次以上轉換)無從判定唯一、空窗或重疊, 回null(排程第874項, fail-closed)
    let r = null
    if (sB === sA && (sB === offB || sB === offA)) {
        //唯一: 兩候選時刻同在轉換之一側, 取回讀相符者
        r = sB === offB ? cB : cA
    }
    else if (offB > offA && sB === offB && sA === offA) {
        //重疊: 出現兩次(偏移減少, cB為較早者), 兩者皆回讀相符
        if (dis === 'reject') {
            return null
        }
        r = dis === 'later' ? cA : cB
    }
    else if (offA > offB && sB === offA && sA === offB) {
        //空窗: 不存在(偏移增加). 'compatible'與'later'往後推移得cB, 其偏移offA, 牆鐘即所給者加空窗長度; 'earlier'往前推移得cA, 其偏移offB, 牆鐘即減空窗長度(推移後之時刻已由本列之sB、sA回讀)
        if (dis === 'reject') {
            return null
        }
        r = dis === 'earlier' ? cA : cB
    }

    if (!Number.isFinite(r)) {
        return null
    }
    return r === 0 ? 0 : r
}


export default time2msTZ
