//本檔為內部使用, 不由index匯出: 取字串之前段、後段而不切開代理對(R-STR-CUT-01), 兩種計法
//  headCp, tailCp: 以code point計(孤立代理碼元算1個, 同Array.from之切分), 供strTruncate之opt.byCodePoint等
//  headCu, tailCu: 以UTF-16碼元計, 切點落在一對代理碼元中間時該對整個不取(故短1個碼元, 不超過n), 供以碼元計長之截斷
//輸入本來就有之孤立代理碼元, 四者皆照留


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


//splitsPair, 在位置i切開s是否會切開代理對(i-1為高位碼元且i為低位碼元; 只比對碼元範圍, 非檢核)
let splitsPair = (s, i) => i > 0 && i < s.length && isHigh(s.charCodeAt(i - 1)) && isLow(s.charCodeAt(i))


//headCu, 前n個碼元之字串(n為非負整數); n達總長者回原字串
let headCu = (s, n) => s.slice(0, splitsPair(s, n) ? n - 1 : n)


//tailCu, 後n個碼元之字串(n為非負整數, 0回空字串); n達總長者回原字串
let tailCu = (s, n) => {
    let i = Math.max(0, s.length - n)
    return s.slice(splitsPair(s, i) ? i + 1 : i)
}


export { headCp, tailCp, splitsPair, headCu, tailCu }
