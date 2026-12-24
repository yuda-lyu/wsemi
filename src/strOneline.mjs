import iseint from './iseint.mjs'
import strTruncate from './strTruncate.mjs'


/**
 * 字串壓成單行，可再截斷至指定長度並補上刪節號
 *
 * 壓行：連續之空白字元(含換行、Tab及JavaScript之\s所含之Unicode空白，如不換行空格、全形空格)壓成單一半形空格，再去除頭尾空白
 * 截斷：maxLen有給且為有效整數(iseint，0~4294967295，數字字串亦可，去頭尾空白後取值)時，壓行後之結果委派strTruncate截斷(以UTF-16碼元計長，同strTruncate之預設；超長者保留前maxLen字並補刪節號'...'，未超長者原樣，可分辨「訊息就這麼短」與「被切掉了」；切點落在代理對中間時該對整個不取，不留半個字元)
 * maxLen未給(undefined、null)只壓行不截斷；非預期之輸入(負數、小數、Infinity、'0x3'、包裝物件、非數字字串等)視為未給而不截斷(K3)，不拋錯
 * 輸入非原始字串(含String包裝物件)回傳空字串；本函數永不拋錯
 * execCliFailDetail之stderr摘要即以本函數產生
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/strOneline.test.mjs Github}
 * @memberOf wsemi
 * @param {String} s 輸入字串，非原始字串回傳空字串
 * @param {Integer|String} [maxLen] 輸入壓行後之最大保留長度(不含刪節號)，有效整數(0~4294967295，數字字串亦可)才截斷，未給或非預期之輸入不截斷
 * @returns {String} 回傳單行字串
 * @example
 *
 * console.log(strOneline('line1\nline2\r\n  line3\t end '))
 * // => line1 line2 line3 end
 *
 * console.log(strOneline('line1\nline2\nline3', 8))
 * // => line1 li...
 *
 * console.log(strOneline('a𝌆b', 2))
 * // => a...
 *
 * console.log(strOneline('  short  ', 8))
 * // => short
 *
 * console.log(strOneline('a\nb', -1))
 * // => a b
 *
 * console.log(JSON.stringify(strOneline(null)))
 * // => ""
 *
 */
function strOneline(s, maxLen) {

    //check, 只收原始字串
    if (typeof s !== 'string') {
        return ''
    }

    //t, 連續空白壓成單一空格並去頭尾空白
    let t = s.replace(/\s+/g, ' ').trim()

    //maxLen, 未給或非預期不截斷(K3)
    if (!iseint(maxLen, { use: 'count' })) {
        return t
    }

    //截斷委派strTruncate(maxLen已驗為有效整數, 不會拋錯), 超長補'...'
    return strTruncate(t, Number(maxLen))
}


export default strOneline
