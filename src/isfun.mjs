/**
 * 判斷是否為函數
 *
 * 以語言原生之typeof判定(可呼叫者即為函數)：一般函數、箭頭函數、async函數、generator函數、async generator函數(async function*)、class、bound函數、內建函數與函數之Proxy皆為true；不讀Symbol.toStringTag
 *
 * 與以內部標籤判型(如lodash之isFunction)之差：async generator函數為true；已撤銷之函數Proxy之typeof仍為'function'故為true(呼叫時才拋TypeError，使用端須自行承接呼叫之錯誤)；設有不可寫之偽標籤之函數仍為true；偽造標籤([object Function]等)之非函數物件為false
 *
 * 對任何輸入皆不拋錯(typeof不觸發Proxy之陷阱，已撤銷之物件Proxy為false)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isfun.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isfun('1.25'))
 * // => false
 *
 * console.log(isfun(function() {}))
 * // => true
 *
 * console.log(isfun(async function* () {}))
 * // => true
 *
 * let r = Proxy.revocable(function() {}, {})
 * r.revoke()
 * console.log(isfun(r.proxy))
 * // => true (已撤銷之函數Proxy, typeof仍為'function', 不拋錯)
 *
 */
function isfun(v) {
    return typeof v === 'function'
}


export default isfun
