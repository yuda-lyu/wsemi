//本檔為內部使用, 不由index匯出: 以code point取字串之前段、後段(不切開代理對; 孤立代理碼元算1個, 同Array.from之切分), 供strTruncate之opt.byCodePoint


//isHigh, isLow, 代理對之高位、低位碼元
let isHigh = (c) => c >= 0xd800 && c <= 0xdbff
let isLow = (c) => c >= 0xdc00 && c <= 0xdfff


//headCp, 前n個code point之字串; n超過總數者回原字串
let headCp = (s, n) => {
    let i = 0
    for (let k = 0; k < n && i < s.length; k++) {
        i += isHigh(s.charCodeAt(i)) && isLow(s.charCodeAt(i + 1)) ? 2 : 1
    }
    return s.slice(0, i)
}


//tailCp, 後n個code point之字串; n超過總數者回原字串
let tailCp = (s, n) => {
    let i = s.length
    for (let k = 0; k < n && i > 0; k++) {
        i -= i >= 2 && isLow(s.charCodeAt(i - 1)) && isHigh(s.charCodeAt(i - 2)) ? 2 : 1
    }
    return s.slice(i)
}


export { headCp, tailCp }
