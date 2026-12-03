//civilDays.mjs: 格里曆(proleptic Gregorian)日曆之純整數參考解, 不經Date、不經dayjs, 供addDay、addYear、getMonthLastDay之測試作獨立參考(排程第846項)
//  daysFromCivil、civilFromDays: Howard Hinnant〈chrono-Compatible Low-Level Date Algorithms〉之days_from_civil／civil_from_days(以3月為年首之整數算法, 0日為1970-01-01)
//  isLeap、daysInMonth: 格里曆之閏年規則(4年一閏、百年不閏、四百年再閏)與各月天數表
//  refAddDay、refAddYear、refMonthLastDay: 依上列組成之期望值(結果年份超出0000~9999時回'')
//    定義域: 只供已驗證之輸入——g為字串'YYYY-MM-DD'、n為整數(number)、月為1~12; 超出定義域之輸入(數字字串之n、非字串之g、13月等)結果無意義,
//    入口檢測(無效回'')不以本檔為準, 一律以各測試檔之手寫期望驗證(外審sol第5條)
//  本檔之正確性另以不變量自驗(test/dayCalc846.test.mjs〈參考解自驗〉: 往返、相鄰日差1、每年天數、已知日數)


let DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


function isLeap(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
}


function daysInMonth(y, m) {
    if (m === 2) {
        return isLeap(y) ? 29 : 28
    }
    return DIM[m - 1]
}


function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0
    let era = Math.floor(y / 400)
    let yoe = y - era * 400 //[0, 399]
    let mp = (m + 9) % 12 //3月為0
    let doy = Math.floor((153 * mp + 2) / 5) + d - 1 //[0, 365]
    let doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy //[0, 146096]
    return era * 146097 + doe - 719468
}


function civilFromDays(z) {
    z += 719468
    let era = Math.floor(z / 146097)
    let doe = z - era * 146097
    let yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
    let doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
    let mp = Math.floor((5 * doy + 2) / 153)
    let d = doy - Math.floor((153 * mp + 2) / 5) + 1
    let m = mp < 10 ? mp + 3 : mp - 9
    let y = yoe + era * 400 + (m <= 2 ? 1 : 0)
    return { y, m, d }
}


function fmt(y, m, d) {
    if (!(y >= 0 && y <= 9999)) {
        return ''
    }
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}


function parse(g) {
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(g)
    if (m === null) {
        return null
    }
    let y = Number(m[1])
    let mo = Number(m[2])
    let d = Number(m[3])
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) {
        return null
    }
    return { y, m: mo, d }
}


function refAddDay(g, n) {
    let p = parse(g)
    if (p === null) {
        return ''
    }
    let c = civilFromDays(daysFromCivil(p.y, p.m, p.d) + n)
    return fmt(c.y, c.m, c.d)
}


function refAddYear(g, n) {
    let p = parse(g)
    if (p === null) {
        return ''
    }
    let y2 = p.y + n
    if (!(y2 >= 0 && y2 <= 9999)) {
        return ''
    }
    return fmt(y2, p.m, Math.min(p.d, daysInMonth(y2, p.m)))
}


function refMonthLastDay(y, m) {
    return fmt(y, m, daysInMonth(y, m))
}


//allDays, 逐日列舉[y0, y1]年之全部日期字串(以各月天數表逐日遞增, 不經daysFromCivil, 作為第二種獨立算法)
function allDays(y0, y1) {
    let r = []
    for (let y = y0; y <= y1; y++) {
        for (let m = 1; m <= 12; m++) {
            let n = daysInMonth(y, m)
            for (let d = 1; d <= n; d++) {
                r.push(fmt(y, m, d))
            }
        }
    }
    return r
}


export { isLeap, daysInMonth, daysFromCivil, civilFromDays, fmt, parse, refAddDay, refAddYear, refMonthLastDay, allDays }
