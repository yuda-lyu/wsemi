import isestr from './isestr.mjs'
import optVal from './_optVal.mjs'
import utf8Len from './_utf8Len.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//n: 類opt參數(預設即整串), 有效整數且為個數(iseint, use: 'count'), 非預期(含Infinity、負數、小數、'0x2'、包裝物件、超出個數範圍)改用預設即第一參數之長度(整串); 位置參數無opt物件可帶debug, 故不警告
let RULE_N = { fn: 'strleft', name: 'n', kind: 'eint', chk: { use: 'count' } }


//isBolPrim, opt.byUtf8Bytes之種類檢測(原始值; K3非預期改用預設)
let isBolPrim = (v) => typeof v === 'boolean'


//headUtf8, 自頭保留之最長前段, 其UTF-8位元組數不超過max(依碼位, 不拆代理對; 孤立代理碼元以3位元組計); 依碼位之截短僅此一處(暫存名之_tmpName.headBytes亦呼叫本函數)
function headUtf8(c, max) {
    let len = 0
    let bytes = 0
    for (let ch of c) {
        let k = utf8Len(ch)
        if (bytes + k > max) {
            break
        }
        bytes += k
        len += ch.length
    }
    return c.substring(0, len)
}


/**
 * 取字串左邊n個字元
 *
 * n為類opt參數(預設即整串)，須為有效整數(iseint，數字字串亦可，去頭尾空白後取值)且為個數(0~4294967295)，非預期之輸入(未給、null、負數、小數、Infinity、'0x2'、包裝物件等)視為未給而改用預設，即取整串，不報錯
 *
 * opt.byUtf8Bytes為true時n改為位元組上限：回傳自頭保留之最長前段，其UTF-8位元組數不超過n(依碼位，不拆代理對；孤立代理碼元以3位元組計)；n之檢測與預設同上(非預期取整串)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/strleft.test.mjs Github}
 * @memberOf wsemi
 * @param {String} c 輸入要被取的字串，非有效字串回傳''
 * @param {Integer|String} [n=c.length] 輸入取左邊n個字元(opt.byUtf8Bytes為true時為UTF-8位元組上限)，類opt參數(有效整數，0~4294967295，數字字串亦可)，非預期之輸入視為未給而改用預設，預設為c之長度(整串)
 * @param {Object} [opt={}] 輸入設定物件，只讀一般物件之自有屬性(getOptReader)，非預期之輸入視為未給而改用預設
 * @param {Boolean} [opt.byUtf8Bytes=false] 輸入n是否改為UTF-8位元組上限布林值，須恰為true才生效；false時n以UTF-16碼元計(可能切開代理對)，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於byUtf8Bytes為非預期之輸入而改用預設時輸出警告布林值，須恰為true才生效(警告為固定詞彙，不含輸入值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳處理後字串
 * @example
 *
 * console.log(strleft('test中文', 2))
 * // => 'te'
 *
 * console.log(strleft('test中文', '2'))
 * // => 'te'
 *
 * console.log(strleft('test中文', 0))
 * // => ''
 *
 * console.log(strleft('test中文', Infinity))
 * // => 'test中文'
 *
 * console.log(strleft('test中文', -1))
 * // => 'test中文'
 *
 * console.log(strleft('test中文', 7, { byUtf8Bytes: true }))
 * // => 'test中'
 *
 * console.log(strleft('a😀b', 4, { byUtf8Bytes: true }))
 * // => 'a'
 *
 */
function strleft(c, n, opt = undefined) {

    //check
    if (!isestr(c)) {
        return ''
    }

    //byUtf8Bytes, 一般物件之自有屬性, 須恰為true; 未給opt者不建立讀取器
    let byUtf8Bytes = false
    if (opt !== undefined) {
        let rd = getOptReader('wsemi strleft', opt)
        byUtf8Bytes = rd('byUtf8Bytes', false, isBolPrim, 'a boolean', 'false') === true
    }
    if (byUtf8Bytes) {
        let max = optVal(n, -1, RULE_N) //-1代表未給或非預期, 取整串
        return max < 0 ? c : headUtf8(c, max)
    }

    //n為類opt參數, 非預期改用預設(整串), 有效則取轉換值
    n = optVal(n, c.length, RULE_N)

    //check
    if (n === 0) {
        return ''
    }

    return c.substring(0, n)
}


export default strleft
