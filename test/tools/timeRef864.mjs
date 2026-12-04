//timeRef864.mjs: 排程第864項之時間函數之獨立參考解(不經內建Date之日曆運算), 供getDayOfWeek、getMonthNthDayOfWeek、getDayDiff、getTimeDiff、addHour、addMinute、addSecond、
//  timeTZ2offset、date2str系、time2msTZ、istimeTZ之測試作期望值
//  sakamoto: Tomohiko Sakamoto之星期算法(格里曆, 0為星期日), 與被測之「Date之getUTCDay」不同算法
//  wallMsRef、wallStrRef: 以civilDays.mjs之Hinnant整數算法(daysFromCivil、civilFromDays)換算牆鐘與「視為UTC之毫秒數」, 不經Date
//  offsetMsRef: 以Intl.DateTimeFormat之timeZoneName 'longOffset'(如'GMT+05:41:16')取偏移, 與被測之「牆鐘欄位相減」不同取法
//  isOffsetRef: 逐字元判定有效偏移('Z'或'±HH:mm', HH≤23、mm≤59), 與被測之正則不同寫法
//  zoneIsoRef: 時刻於IANA時區之ISO字串(偏移取最接近之整分且半分遠離0, 牆鐘為時刻加該整分偏移), 或不含偏移之真實牆鐘與日期(外審sol第1條)
//  time2msRef: 牆鐘轉時刻之窮舉參考(取牆鐘前後各36小時逐小時之偏移為候選, 以offsetMsRef回驗; 空窗以前後36小時之偏移解讀), 與被測之「前後各1日」取樣窗不同
//  定義域: 只供已驗證之輸入(字串格式正確、年份0000~9999); 入口檢測不以本檔為準
import { daysFromCivil, civilFromDays, daysInMonth } from './civilDays.mjs'


let pad = (n, l = 2) => String(n).padStart(l, '0')


function sakamoto(y, m, d) {
    let t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
    if (m < 3) {
        y -= 1
    }
    let r = y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[m - 1] + d
    return ((r % 7) + 7) % 7
}


//nthDayOfWeekRef, 逐日列舉該月之日, 取星期為w者之第n個(n<0倒數), 無則''
function nthDayOfWeekRef(y, m, n, w) {
    let ds = []
    for (let d = 1; d <= daysInMonth(y, m); d++) {
        if (sakamoto(y, m, d) === w) {
            ds.push(d)
        }
    }
    let d = n > 0 ? ds[n - 1] : ds[ds.length + n]
    if (d === undefined) {
        return ''
    }
    return `${pad(y, 4)}-${pad(m)}-${pad(d)}`
}


function wallMsRef(y, mo, d, h = 0, mi = 0, s = 0, ms = 0) {
    return daysFromCivil(y, mo, d) * 86400000 + h * 3600000 + mi * 60000 + s * 1000 + ms
}


//parseRef, 'YYYY-MM-DD'、'YYYY-MM-DDTHH:mm:ss'、'YYYY-MM-DDTHH:mm:ss.SSS'(可帶偏移)之欄位(只供已驗證之輸入)
function parseRef(t) {
    let m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?)?(Z|[+-]\d{2}:\d{2})?$/.exec(t)
    let off = null
    if (m[8] === 'Z') {
        off = 0
    }
    else if (m[8] !== undefined) {
        off = (m[8][0] === '-' ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(4, 6)))
    }
    let n = (i) => (m[i] === undefined ? 0 : Number(m[i]))
    return {
        wall: wallMsRef(n(1), n(2), n(3), n(4), n(5), n(6), n(7)),
        withMs: m[7] !== undefined,
        offStr: m[8] === undefined ? '' : m[8],
        off,
    }
}


//wallStrRef, 視為UTC之毫秒數轉牆鐘字串, 年份超出0000~9999回''
function wallStrRef(w, withMs) {
    let days = Math.floor(w / 86400000)
    let rem = w - days * 86400000
    let c = civilFromDays(days)
    if (!(c.y >= 0 && c.y <= 9999)) {
        return ''
    }
    let h = Math.floor(rem / 3600000)
    let mi = Math.floor((rem % 3600000) / 60000)
    let s = Math.floor((rem % 60000) / 1000)
    let ms = rem % 1000
    let r = `${pad(c.y, 4)}-${pad(c.m)}-${pad(c.d)}T${pad(h)}:${pad(mi)}:${pad(s)}`
    return withMs ? `${r}.${pad(ms, 3)}` : r
}


let fmts = new Map()
function offsetMsRef(timeZone, ms) {
    let f = fmts.get(timeZone)
    if (f === undefined) {
        f = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
        fmts.set(timeZone, f)
    }
    let s0 = Math.floor(ms / 1000) * 1000
    let p = f.formatToParts(s0).find((x) => x.type === 'timeZoneName').value //'GMT'或'GMT+05:41:16'
    if (p === 'GMT') {
        return 0
    }
    let m = /^GMT([+-])(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?$/.exec(p)
    if (m === null) {
        throw new Error(`unexpected longOffset: ${p}`)
    }
    let v = (Number(m[2]) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0)) * 1000
    return m[1] === '-' ? -v : v
}


let isDigit = (c) => c >= '0' && c <= '9'
function isOffsetRef(s) {
    if (s === 'Z') {
        return true
    }
    if (typeof s !== 'string' || s.length !== 6) {
        return false
    }
    if (!(s[0] === '+' || s[0] === '-') || s[3] !== ':') {
        return false
    }
    if (!isDigit(s[1]) || !isDigit(s[2]) || !isDigit(s[4]) || !isDigit(s[5])) {
        return false
    }
    return Number(s[1] + s[2]) <= 23 && Number(s[4] + s[5]) <= 59
}


function fmtOffRef(m) {
    let a = Math.abs(m)
    return `${m < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
}


function roundMinRef(offMs) {
    let a = Math.abs(offMs)
    let m = Math.floor(a / 60000) + ((a % 60000) >= 30000 ? 1 : 0) //半分遠離0
    return m === 0 ? 0 : (offMs < 0 ? -m : m)
}


//zoneIsoRef, 時刻(整數毫秒)於時區(timeZone)之字串; mode為'sec'、'ms'(ISO含偏移: 偏移取整分, 牆鐘為時刻加該整分偏移)、
//  'day'、'wall'(不含偏移: 真實牆鐘, 即時刻加精確偏移〔含秒〕; 'day'為其日期, 'wall'為'YYYY-MM-DDTHH:mm:ss.SSS')
function zoneIsoRef(timeZone, ms, mode) {
    let off = offsetMsRef(timeZone, ms)
    if (mode === 'day' || mode === 'wall') {
        let w = wallStrRef(ms + off, true)
        return mode === 'day' ? w.slice(0, 10) : w
    }
    let offM = roundMinRef(off)
    let w = wallStrRef(ms + offM * 60000, mode === 'ms')
    if (w === '') {
        return ''
    }
    return w + fmtOffRef(offM)
}


//time2msRef, 牆鐘字串(不帶偏移)於時區之時刻, dis同time2msTZ之opt.disambiguation
function time2msRef(t, timeZone, dis = 'compatible') {
    let W = parseRef(t).wall
    let offs = new Set()
    for (let k = -36; k <= 36; k++) {
        offs.add(offsetMsRef(timeZone, W + k * 3600000))
    }
    let cs = [...offs].map((o) => W - o).filter((c) => offsetMsRef(timeZone, c) === W - c)
    cs = [...new Set(cs)].sort((a, b) => a - b)
    if (cs.length === 1) {
        return cs[0]
    }
    if (dis === 'reject') {
        return null
    }
    if (cs.length >= 2) {
        return dis === 'later' ? cs[cs.length - 1] : cs[0]
    }
    let offB = offsetMsRef(timeZone, W - 36 * 3600000)
    let offA = offsetMsRef(timeZone, W + 36 * 3600000)
    return dis === 'earlier' ? W - offA : W - offB
}


export {
    pad,
    sakamoto,
    nthDayOfWeekRef,
    wallMsRef,
    parseRef,
    wallStrRef,
    offsetMsRef,
    isOffsetRef,
    fmtOffRef,
    roundMinRef,
    zoneIsoRef,
    time2msRef,
}
