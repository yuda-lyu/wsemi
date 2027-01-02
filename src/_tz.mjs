import strdelright from './strdelright.mjs'
import strright from './strright.mjs'


//RE_OFFSET, 有效之UTC偏移(ISO 8601、RFC 3339之time-numoffset): '±HH:mm', HH為00~23、mm為00~59; 不收'±HHmm'、'±HH'與小寫'z'(排程第864項; 修前以/[+|-]\d\d:\d\d/只檢後6字元有無此形, 致'|08:00'、'+99:99'、'+24:00'皆被收錄)
let RE_OFFSET = /^[+-](?:[01]\d|2[0-3]):[0-5]\d$/


/**
 * 判斷字串是否恰為有效之UTC偏移('Z'或'±HH:mm', HH為00~23、mm為00~59; 排程第864項)
 *
 * @param {*} s 輸入任意資料
 * @returns {Boolean} 回傳是否為有效偏移
 */
function isOffset(s) {
    return s === 'Z' || (typeof s === 'string' && RE_OFFSET.test(s))
}


/**
 * 有效偏移字串轉分鐘數('Z'為0; 呼叫端須先以isOffset判定)
 *
 * @param {String} s 輸入有效偏移字串
 * @returns {Number} 回傳偏移分鐘數(東為正)
 */
function offsetMin(s) {
    if (s === 'Z') {
        return 0
    }
    let m = Number(s.slice(1, 3)) * 60 + Number(s.slice(4, 6))
    return s[0] === '-' ? -m : m
}


function checkTZ(t) {

    //Z
    if (strright(t, 1) === 'Z') {
        return true
    }

    //±HH:mm, 後6字元須恰為有效偏移(排程第864項)
    return RE_OFFSET.test(strright(t, 6))
}


function delTZ(t) {
    let tz

    //Z
    tz = strright(t, 1)
    if (tz === 'Z') {
        return strdelright(t, 1)
    }

    return strdelright(t, 6)
}


function normTZ(t) {
    let tz

    //Z
    tz = strright(t, 1)
    if (tz === 'Z') {
        t = strdelright(t, 1)
        return `${t}+00:00`
    }

    return t
}


function sepTZ(t) {
    let nt = normTZ(t)
    let tn = strdelright(nt, 6)
    let tz = strright(nt, 6)
    return {
        t: tn,
        tz,
    }
}


let RE_WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/
let RE_WALL_MS = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/


/**
 * 解析已去除時區之時刻字串(牆鐘時刻之有效定義與取值之單一出處, 供isWallTime、parseTimeTZ): 須為標準寫法'YYYY-MM-DDTHH:mm:ss'(withMs為true時'YYYY-MM-DDTHH:mm:ss.SSS'),
 * 年0000~9999、月、日(依格里曆之閏年)、時、分、秒、毫秒皆在範圍內; 以其時區之固定偏移解析(以UTC建立並逐欄比對, 固定偏移無夏令時間), 不經本機時間往返比對,
 * 故不受執行環境之時區(含夏令空窗)影響(使用者2026-11-15, 排程第430項第三批裁定表〈十四〉)
 *
 * @param {String} t 輸入已去除時區之時刻字串
 * @param {Boolean} withMs 輸入是否含毫秒
 * @returns {Number|null} 回傳牆鐘時刻視為UTC之毫秒數, 無效回傳null
 */
function parseWall(t, withMs) {
    let m = (withMs ? RE_WALL_MS : RE_WALL).exec(t)
    if (m === null) {
        return null
    }
    let y = Number(m[1])
    let mo = Number(m[2])
    let d = Number(m[3])
    let h = Number(m[4])
    let mi = Number(m[5])
    let s = Number(m[6])
    let ms = withMs ? Number(m[7]) : 0
    let dt = new Date(0)
    dt.setUTCFullYear(y, mo - 1, d) //setUTCFullYear不將0~99對映為1900~1999
    dt.setUTCHours(h, mi, s, ms)
    let b = dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === mo - 1 &&
        dt.getUTCDate() === d &&
        dt.getUTCHours() === h &&
        dt.getUTCMinutes() === mi &&
        dt.getUTCSeconds() === s &&
        dt.getUTCMilliseconds() === ms
    return b ? dt.getTime() : null
}


/**
 * 判斷已去除時區之時刻字串是否為有效之日曆時刻(供不帶時區之istime、istimems等; 有效之定義見parseWall)
 *
 * @param {String} t 輸入已去除時區之時刻字串
 * @param {Boolean} withMs 輸入是否含毫秒
 * @returns {Boolean} 回傳是否有效
 */
function isWallTime(t, withMs) {
    return parseWall(t, withMs) !== null
}


/**
 * 解析帶時區之秒時間或毫秒時間字串(istimeTZ、istimemsTZ、timeTZ2ms共用之單一出處, 一個字串只解析一次): 字尾須為有效偏移(isOffset), 其前須為有效之牆鐘時刻(parseWall)
 *
 * @param {*} t 輸入任意資料
 * @returns {Object|null} 回傳{ wall, offStr, withMs }: wall為牆鐘時刻視為UTC之毫秒數、offStr為偏移字串(分鐘數由需要者以offsetMin取得)、withMs為是否含毫秒; 無效回傳null, 永不拋錯
 */
function parseTimeTZ(t) {
    if (typeof t !== 'string') {
        return null
    }
    let offStr = t.endsWith('Z') ? 'Z' : t.substring(t.length - 6) //以substring取段而不用slice(offsetMin亦用slice): 各轉換函數之故障注入測試以try內第一次slice為觸發點, 此處在其try之外
    if (!isOffset(offStr)) {
        return null
    }
    let base = t.substring(0, t.length - offStr.length)
    let withMs = base.length !== 19 //秒時間恰為19字元, 其餘長度只可能為毫秒時間
    let wall = parseWall(base, withMs)
    if (wall === null) {
        return null
    }
    return { wall, offStr, withMs }
}


/**
 * 判斷日字串是否為有效之日曆日(供isday): 須為標準寫法'YYYY-MM-DD', 年0000~9999、月、日(依格里曆之閏年)皆在範圍內;
 * 同isWallTime逐欄比對, 不經本機時間往返比對, 故不受執行環境之時區影響(原以本機時間往返比對, 於整日被跳過之時區如Pacific/Apia之2011-12-30誤判無效; 排程第428項)
 *
 * @param {String} t 輸入日字串
 * @returns {Boolean} 回傳是否有效
 */
function isWallDay(t) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) {
        return false
    }
    return isWallTime(`${t}T00:00:00`, false)
}


/**
 * 判斷月字串是否為有效之日曆月(供ismonth): 須為標準寫法'YYYY-MM', 年0000~9999、月01~12;
 * 同isWallTime逐欄比對, 不經本機時間往返比對, 故不受執行環境之時區影響(排程第428項)
 *
 * @param {String} t 輸入月字串
 * @returns {Boolean} 回傳是否有效
 */
function isWallMonth(t) {
    if (!/^\d{4}-\d{2}$/.test(t)) {
        return false
    }
    return isWallTime(`${t}-01T00:00:00`, false)
}


/**
 * 依單位逐欄驗證不含時區之時間字串並取出各欄位(供getTimeObj、getTimeBetween; 排程第675項): 字串須為該單位之標準寫法
 * (years為'YYYY'、months為'YYYY-MM'、days為'YYYY-MM-DD'、hours為'YYYY-MM-DDTHH'、minutes為'YYYY-MM-DDTHH:mm'、seconds為'YYYY-MM-DDTHH:mm:ss'),
 * 補齊至秒後以isWallTime逐欄驗證(年0000~9999、月、日依格里曆之閏年、時、分、秒皆在範圍內), 不經本機時間往返比對, 故不受執行環境之時區(含夏令空窗與整日跳過)影響;
 * 另回傳牆鐘時刻視為UTC之毫秒數ms(以setUTCFullYear建立, 年份0~99不對映為1900~1999), 供日曆運算(牆鐘時刻之加減於UTC進行, 無夏令時間)
 *
 * @param {String} t 輸入時間字串
 * @param {String} unit 輸入單位字串，須為'years'、'months'、'days'、'hours'、'minutes'、'seconds'之一(呼叫端已正規化)
 * @returns {Object} 回傳{ y, mo, d, h, mi, s, ms }，字串無效或單位不在可選集合時回傳null
 */
function parseWallUnit(t, unit) {
    let e = null
    if (unit === 'years') {
        e = '-01-01T00:00:00'
    }
    else if (unit === 'months') {
        e = '-01T00:00:00'
    }
    else if (unit === 'days') {
        e = 'T00:00:00'
    }
    else if (unit === 'hours') {
        e = ':00:00'
    }
    else if (unit === 'minutes') {
        e = ':00'
    }
    else if (unit === 'seconds') {
        e = ''
    }
    if (e === null || typeof t !== 'string') {
        return null
    }
    let full = t + e
    if (!isWallTime(full, false)) {
        return null
    }
    let m = RE_WALL.exec(full)
    let y = Number(m[1])
    let mo = Number(m[2])
    let d = Number(m[3])
    let h = Number(m[4])
    let mi = Number(m[5])
    let s = Number(m[6])
    let dt = new Date(0)
    dt.setUTCFullYear(y, mo - 1, d)
    dt.setUTCHours(h, mi, s, 0)
    return { y, mo, d, h, mi, s, ms: dt.getTime() }
}


/**
 * 以年、月、日欄位取日曆日字串(供addDay、addYear、getMonthLastDay; 排程第846項): 以setUTCFullYear(y, mo - 1, d)建立UTC之Date(年份0~99不對映為1900~1999),
 * 月、日超出範圍者由內建Date依格里曆進位(如d為0即前一月之末日、d為32即次月),不經本機時間,故結果不受執行環境之時區影響;
 * 結果年份須在0000~9999,超出(或欄位非有限數、超出Date可表示之範圍)回傳''
 *
 * @param {Number} y 輸入年
 * @param {Number} mo 輸入月(1起算)
 * @param {Number} d 輸入日(1起算, 可超出該月天數或為0、負數, 依格里曆進位)
 * @returns {String} 回傳日字串'YYYY-MM-DD',結果年份超出0000~9999或無效時回傳''
 */
function utcDay(y, mo, d) {
    let dt = new Date(0)
    dt.setUTCFullYear(y, mo - 1, d)
    let yr = dt.getUTCFullYear()
    if (!(yr >= 0 && yr <= 9999)) { //NaN亦不通過
        return ''
    }
    return dt.toISOString().slice(0, 10) //年份0000~9999之toISOString為4位數年份
}


//isValidOffset(判斷時區是否為有效偏移)已移除: 排程第428項起istimeTZ、istimemsTZ對checkTZ所收之全部時區皆以isWallTime逐欄驗證; 排程第864項起checkTZ只收有效偏移(isOffset)


//以下為排程第864項新增之時刻輔助(單一擁有者): 牆鐘時刻一律以「視為UTC之毫秒數」(wall)表示並以UTC方法運算(年份0~99不對映為1900~1999), 不經本機時間;
//時刻(instant)為epoch毫秒數; 時區偏移以分鐘數(東為正)表示


/**
 * 以牆鐘欄位取「牆鐘時刻視為UTC」之毫秒數(以setUTCFullYear建立, 年份0~99不對映為1900~1999; 欄位超出範圍者由內建Date依格里曆進位)
 *
 * @param {Number} y 輸入年
 * @param {Number} mo 輸入月(1起算)
 * @param {Number} d 輸入日
 * @param {Number} [h=0] 輸入時
 * @param {Number} [mi=0] 輸入分
 * @param {Number} [s=0] 輸入秒
 * @param {Number} [ms=0] 輸入毫秒
 * @returns {Number} 回傳毫秒數, 欄位無效或超出Date可表示之範圍時為NaN
 */
function wallMs(y, mo, d, h = 0, mi = 0, s = 0, ms = 0) {
    let dt = new Date(0)
    dt.setUTCFullYear(y, mo - 1, d)
    dt.setUTCHours(h, mi, s, ms)
    return dt.getTime()
}


/**
 * 「牆鐘時刻視為UTC」之毫秒數轉牆鐘字串'YYYY-MM-DDTHH:mm:ss'(withMs為true時'YYYY-MM-DDTHH:mm:ss.SSS'), 年份須在0000~9999
 *
 * @param {Number} w 輸入毫秒數
 * @param {Boolean} withMs 輸入是否含毫秒
 * @returns {String} 回傳牆鐘字串, 年份超出0000~9999或w無效時回傳''
 */
function fmtWall(w, withMs) {
    let dt = new Date(w)
    let y = dt.getUTCFullYear()
    if (!(y >= 0 && y <= 9999)) { //NaN亦不通過
        return ''
    }
    let s = dt.toISOString() //年份0000~9999之toISOString為4位數年份
    return withMs ? s.slice(0, 23) : s.slice(0, 19)
}


/**
 * 偏移分鐘數轉'±HH:mm'(0為'+00:00'), 須在-23:59~+23:59
 *
 * @param {Number} m 輸入偏移分鐘數(整數)
 * @returns {String} 回傳偏移字串, 超出範圍回傳''
 */
function fmtOffset(m) {
    let a = Math.abs(m)
    if (!(a < 24 * 60)) {
        return ''
    }
    let hh = String(Math.floor(a / 60)).padStart(2, '0')
    let mm = String(a % 60).padStart(2, '0')
    return `${m < 0 ? '-' : '+'}${hh}:${mm}`
}


/**
 * 偏移毫秒數取最接近之整分(半分遠離0), 供ISO 8601之'±HH:mm'(地方平時等偏移含秒者, 如Asia/Kathmandu於1920年前之+05:41:16)
 *
 * @param {Number} offMs 輸入偏移毫秒數
 * @returns {Number} 回傳偏移分鐘數(整數, 無-0)
 */
function roundOffMin(offMs) {
    let m = Math.round(Math.abs(offMs) / 60000)
    if (m === 0) {
        return 0
    }
    return offMs < 0 ? -m : m
}


/**
 * 時刻依偏移(分鐘)轉ISO 8601字串: 牆鐘欄位為「時刻加偏移」, 故字串所表之時刻即輸入之時刻(秒以下依精度截去)
 *
 * @param {Number} ms 輸入時刻(epoch毫秒, 整數)
 * @param {Number} offM 輸入偏移分鐘數(整數)
 * @param {Boolean} withMs 輸入是否含毫秒
 * @returns {String} 回傳'YYYY-MM-DDTHH:mm:ss±HH:mm'(withMs為true時含'.SSS'), 年份超出0000~9999時回傳''
 */
function instantIso(ms, offM, withMs) {
    let w = fmtWall(ms + offM * 60000, withMs)
    let o = fmtOffset(offM)
    if (w === '' || o === '') {
        return ''
    }
    return w + o
}


/**
 * 取時刻於執行環境之本機時區之偏移毫秒數: 以本機getter之牆鐘欄位(getFullYear不對映年份)視為UTC減去時刻, 故含秒之偏移(地方平時)亦精確
 * (不用getTimezoneOffset: V8對含秒之偏移回傳截去秒之整分, 如Europe/Amsterdam於1800年實為+00:17:30而getTimezoneOffset得-17)
 *
 * @param {Number} ms 輸入時刻(epoch毫秒, 整數, 須為有效Date之時間值)
 * @returns {Number} 回傳偏移毫秒數(東為正)
 */
function localOffsetMs(ms) {
    let d = new Date(ms)
    return wallMs(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()) - ms
}


//dtfs, IANA時區名稱 → Intl.DateTimeFormat(或null: 執行環境不接受之名稱)之快取; 鍵數至多1000, 超過即清空(避免任意字串使快取無界增長)
let dtfs = new Map()


/**
 * 取IANA時區之格式器(供zoneOffsetMs): 時區名稱須為非空原始字串且為執行環境之Intl所接受(是否接受取決於執行環境之ICU資料), 語系固定'en-US'(不受使用端語系影響)、時制h23、含紀元(年份0000之Intl年為西元前1年)
 *
 * @param {*} timeZone 輸入時區名稱
 * @returns {Object|null} 回傳Intl.DateTimeFormat, 無效回傳null
 */
function zoneFormatter(timeZone) {
    if (typeof timeZone !== 'string' || timeZone === '') {
        return null
    }
    let f = dtfs.get(timeZone)
    if (f !== undefined) {
        return f
    }
    try {
        f = new Intl.DateTimeFormat('en-US', {
            timeZone,
            hourCycle: 'h23',
            era: 'short',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        })
    }
    catch (err) {
        f = null
    }
    if (dtfs.size >= 1000) {
        dtfs.clear()
    }
    dtfs.set(timeZone, f)
    return f
}


/**
 * 取時刻於IANA時區之偏移毫秒數: 以Intl取該時區之牆鐘欄位(至秒; 紀元為BC者年=1-Intl年)視為UTC, 減去時刻(取至整秒), 不經本機時間, 年份0~99不對映
 *
 * @param {Object} f 輸入zoneFormatter之回傳(非null)
 * @param {Number} ms 輸入時刻(epoch毫秒)
 * @returns {Number} 回傳偏移毫秒數(東為正; 地方平時等含秒之偏移亦精確)
 */
function zoneOffsetMs(f, ms) {
    let s0 = Math.floor(ms / 1000) * 1000
    let o = {}
    for (let p of f.formatToParts(s0)) {
        o[p.type] = p.value
    }
    let y = Number(o.year)
    if (o.era === 'BC') {
        y = 1 - y
    }
    return wallMs(y, Number(o.month), Number(o.day), Number(o.hour), Number(o.minute), Number(o.second), 0) - s0
}


/**
 * 解析時間字串(供getTimeDiff、time2msTZ、addHour、addMinute、addSecond、timeTZ2offset; 排程第864項): 收秒時間'YYYY-MM-DDTHH:mm:ss'、毫秒時間'YYYY-MM-DDTHH:mm:ss.SSS'
 * 及其帶有效偏移('Z'或'±HH:mm')者(同istime、istimems、istimeTZ、istimemsTZ之逐欄驗證), allowDay為true時另收日時間'YYYY-MM-DD'(同isday, 視為00:00:00); 不經本機時間
 *
 * @param {*} t 輸入任意資料
 * @param {Boolean} allowDay 輸入是否收日時間
 * @returns {Object|null} 回傳{ wall, offStr, offM, withMs, isDay }: wall為牆鐘時刻視為UTC之毫秒數、offStr為偏移字串(無偏移者為'')、offM為偏移分鐘數(無偏移者為null)、withMs為是否含毫秒、isDay為是否為日時間; 無效回傳null
 */
function parseTimeAny(t, allowDay) {
    if (typeof t !== 'string' || t === '') {
        return null
    }
    let base = t
    let offStr = ''
    if (checkTZ(t)) {
        offStr = strright(t, 1) === 'Z' ? 'Z' : strright(t, 6)
        base = delTZ(t)
    }
    let withMs = false
    let isDay = false
    let full = base
    if (RE_WALL.test(base)) {
        withMs = false
    }
    else if (RE_WALL_MS.test(base)) {
        withMs = true
    }
    else if (allowDay && offStr === '' && /^\d{4}-\d{2}-\d{2}$/.test(base)) {
        isDay = true
        full = `${base}T00:00:00`
    }
    else {
        return null
    }
    if (!isWallTime(full, withMs)) {
        return null
    }
    let m = (withMs ? RE_WALL_MS : RE_WALL).exec(full)
    let wall = wallMs(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), withMs ? Number(m[7]) : 0)
    return {
        wall,
        offStr,
        offM: offStr === '' ? null : offsetMin(offStr),
        withMs,
        isDay,
    }
}


/**
 * 取時刻於本機時區(f未給)或IANA時區(f為zoneFormatter之回傳)之牆鐘與偏移(供date2str系、now2str系、genClockTZ; 排程第864項):
 * wall為該時區之真實牆鐘(時刻加精確偏移, 含秒之偏移亦不捨入), 供不含偏移之輸出(日、時間戳);
 * offM為偏移取最接近之整分(roundOffMin), isoWall為「時刻加該整分偏移」, 供含偏移之ISO字串(牆鐘加偏移所表之時刻即輸入之時刻);
 * 偏移為整分者(1900年代以後之各時區)wall即isoWall, 地方平時等含秒之偏移者兩者相差不足30秒(外審sol第1條: 日界附近之日期須取真實牆鐘)
 *
 * @param {Number} ms 輸入時刻(epoch毫秒, 整數)
 * @param {Object} [f] 輸入zoneFormatter之回傳(非null), 未給為本機時區
 * @returns {Object} 回傳{ wall, isoWall, offM }
 */
function zoneWall(ms, f) {
    let offMs = f === undefined ? localOffsetMs(ms) : zoneOffsetMs(f, ms)
    let offM = roundOffMin(offMs)
    return {
        wall: ms + offMs,
        isoWall: ms + offM * 60000,
        offM,
    }
}


let tz = {
    checkTZ,
    delTZ,
    normTZ,
    sepTZ,
    isWallTime,
    isWallDay,
    isWallMonth,
    parseTimeTZ,
    parseWallUnit,
    utcDay,
    parseTimeAny,
    isOffset,
    offsetMin,
    wallMs,
    fmtWall,
    fmtOffset,
    roundOffMin,
    instantIso,
    localOffsetMs,
    zoneFormatter,
    zoneOffsetMs,
    zoneWall,
}


export default tz
