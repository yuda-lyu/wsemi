//reAttr, RFC 5987(RFC 8187)之attr-char: ALPHA、DIGIT與! # $ & + - . ^ _ ` | ~
let reAttr = /^[A-Za-z0-9!#$&+\-.^_`|~]$/


/**
 * 把字串編為RFC 5987(RFC 8187)之ext-value值部分，用於HTTP標頭Content-Disposition之filename*=UTF-8''…
 *
 * attr-char(A-Z a-z 0-9與! # $ & + - . ^ _ ` | ~)原樣保留，其餘(含' ( ) * %與空白、控制字元、非ASCII)一律以其UTF-8位元組逐一寫為%XX(大寫十六進位)，孤立之代理碼元(未成對之U+D800~U+DFFF)先換為U+FFFD(即%EF%BF%BD)
 * 與encodeURIComponent不同：本函數會編碼' ( ) *(encodeURIComponent保留之，RFC 5987不允許)而保留# $ & + ^ ` |，遇孤立之代理碼元不拋錯
 * 只回傳值部分，完整標頭由呼叫端組成，如`attachment; filename*=UTF-8''${encodeRfc5987(name)}`
 * 輸入非原始字串(含String包裝物件、數字)回傳空字串
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/encodeRfc5987.test.mjs Github}
 * @memberOf wsemi
 * @param {String} s 輸入字串，非原始字串回傳空字串
 * @returns {String} 回傳編碼後字串(只含attr-char與%XX)
 * @example
 *
 * console.log(encodeRfc5987('a(1)\'*.txt'))
 * // => a%281%29%27%2A.txt
 *
 * console.log(encodeRfc5987('中 文.pdf'))
 * // => %E4%B8%AD%20%E6%96%87.pdf
 *
 * console.log(encodeRfc5987('a\uD800b'))
 * // => a%EF%BF%BDb
 *
 * console.log(JSON.stringify(encodeRfc5987(123)))
 * // => ""
 *
 */
function encodeRfc5987(s) {

    //check, 只收原始字串
    if (typeof s !== 'string') {
        return ''
    }

    //逐位元組(TextEncoder將孤立代理碼元換為U+FFFD)
    let r = ''
    for (let b of new TextEncoder().encode(s)) {
        let c = String.fromCharCode(b)
        r += reAttr.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`
    }

    return r
}


export default encodeRfc5987
