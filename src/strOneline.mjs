import iseint from './iseint.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import strTruncate from './strTruncate.mjs'


//RE_CTL, 控制字元(Cc: C0、DEL、C1)與雙向控制字元(Bidi_Control: U+061C、U+200E、U+200F、U+202A~202E、U+2066~2069)
const RE_CTL = /[\p{Cc}\p{Bidi_Control}]/gu

//isBolPrim, useCleanCtl之種類檢測(原始值; K3非預期改用預設)
let isBolPrim = (v) => typeof v === 'boolean'


/**
 * 字串壓成單行，可再截斷至指定長度並補上刪節號
 *
 * 壓行：連續之空白字元(含換行、Tab及JavaScript之\s所含之Unicode空白，如不換行空格、全形空格)壓成單一半形空格，再去除頭尾空白
 * 截斷：maxLen有給且為有效整數(iseint，0~4294967295，數字字串亦可，去頭尾空白後取值)時，壓行後之結果委派strTruncate截斷(以UTF-16碼元計長，同strTruncate之預設；超長者保留前maxLen字並補刪節號'...'，未超長者原樣，可分辨「訊息就這麼短」與「被切掉了」；切點落在代理對中間時該對整個不取，不留半個字元)
 * maxLen未給(undefined、null)只壓行不截斷；非預期之輸入(負數、小數、Infinity、'0x3'、包裝物件、非數字字串等)視為未給而不截斷(K3)，不拋錯
 * 控制字元：opt.useCleanCtl為true時，先把控制字元與雙向控制字元各換為空白再壓行，供顯示給使用者之訊息使用(不會有不可見字元或文字方向被改動)；其他格式字元(如組成表情符號之U+200D)不動。要寫入日誌而須看得出原有控制字元者改用maskDiagCtrl或maskDiagText之opt.oneline(換為?)
 * 輸入非原始字串(含String包裝物件)回傳空字串；本函數永不拋錯
 * execCliFailDetail之stderr摘要即以本函數產生
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/strOneline.test.mjs Github}
 * @memberOf wsemi
 * @param {String} s 輸入字串，非原始字串回傳空字串
 * @param {Integer|String} [maxLen] 輸入壓行後之最大保留長度(不含刪節號)，有效整數(0~4294967295，數字字串亦可)才截斷，未給或非預期之輸入不截斷
 * @param {Object} [opt={}] 輸入設定物件，只讀一般物件之自有屬性，讀取拋錯者視為未給，預設{}
 * @param {Boolean} [opt.useCleanCtl=false] 輸入是否把控制字元與雙向控制字元換為空白布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於useCleanCtl為非預期之輸入而改用預設時輸出警告布林值，須恰為true才生效(警告為固定詞彙，不含輸入值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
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
 * console.log(strOneline('a\u0007b \u202Ecba\u202C end', undefined, { useCleanCtl: true }))
 * // => a b cba end
 *
 * console.log(JSON.stringify(strOneline(null)))
 * // => ""
 *
 */
function strOneline(s, maxLen, opt) {

    //check, 只收原始字串
    if (typeof s !== 'string') {
        return ''
    }

    //useCleanCtl, 控制字元與雙向控制字元換為空白
    if (opt !== undefined && getOptReader('wsemi strOneline', opt)('useCleanCtl', false, isBolPrim, 'a boolean', 'false') === true) {
        s = s.replace(RE_CTL, ' ')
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
