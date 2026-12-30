import getOptReader from './_getOptReaderBase.mjs'
import b64Fault from './_b64Fault.mjs'


/**
 * 判斷是否為base64字串(RFC 4648 §4之標準字母表)
 *
 * 判斷類：回傳布林值、永不拋錯、不轉換輸入
 * 須為原始字串，只含字母表A-Z、a-z、0-9、+、/，補齊字元=只可出現於末端且至多2個；不收空白(含換行，折行之base64請先自行剝除空白，b642u8arr解碼時則會忽略ASCII空白)、不收URL安全字母表(-、_，RFC 4648 §5)、不收String包裝物件
 * 預設(opt.padded未給)之語意同b642u8arr之驗證與TC39之Uint8Array.fromBase64之預設模式(lastChunkHandling: 'loose')：末段可不補齊(末段2或3字元)，但長度模4為1者(末段僅1字元)不可能為合法base64而為false；有補齊者須補齊正確(1個=時末段3字元、2個=時末段2字元)
 * opt.padded為true時另要求長度為4之倍數(即以=補齊之標準寫法，RFC 4648 §3.2)
 * 空字串為base64(空資料之編碼，RFC 4648 §10)而回傳true；需非空者另以isestr判定
 * 只判格式，不檢查末段未用之位元是否為0(RFC 4648 §3.5之canonical要求，b642u8arr亦不檢查)
 * 與b642u8arr之關係：不含空白之字串s，isb64(s)為true若且唯若b642u8arr(s, { returnWithStateAndMsg: true }).state為'success'(規則同一份實作)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isb64.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.padded=false] 輸入是否要求以=補齊(長度為4之倍數)布林值，須恰為true才生效，其他值(含false、'true'、包裝物件)同未給，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.padded為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Boolean} 回傳是否為base64字串布林值
 * @example
 *
 * console.log(isb64('YWJj'))
 * // => true
 *
 * console.log(isb64('YWI='))
 * // => true
 *
 * console.log(isb64('YWI'))
 * // => true (末段未補齊)
 *
 * console.log(isb64('YWI', { padded: true }))
 * // => false
 *
 * console.log(isb64('YWJjZ'))
 * // => false (末段僅1字元)
 *
 * console.log(isb64('YW=I'))
 * // => false
 *
 * console.log(isb64('YW Jj'))
 * // => false (含空白)
 *
 * console.log(isb64('-_8'))
 * // => false (URL安全字母表)
 *
 * console.log(isb64(''))
 * // => true
 *
 * console.log(isb64(123))
 * // => false
 *
 */
function isb64(v, opt = {}) {

    //check, 只收原始字串
    if (typeof v !== 'string') {
        return false
    }

    //padded, 須恰為true(K3: 非預期之輸入視為未給, 不拋錯)
    let rd = getOptReader('wsemi isb64', opt, { keys: ['padded'] })
    let padded = rd('padded', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true

    //check, 字母表、padding位置與末段長度(與b642u8arr共用之規則)
    if (b64Fault(v) !== null) {
        return false
    }

    //check, 要求補齊者長度須為4之倍數
    if (padded && v.length % 4 !== 0) {
        return false
    }

    return true
}


export default isb64
