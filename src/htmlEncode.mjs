import isestr from './isestr.mjs'
import pickOpt from './_pickOpt.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import { encode } from 'he'


//RE_SYMBOLS, HTML之特殊字元(同he.escape與he之unsafe symbols): & < > " ' `
let RE_SYMBOLS = /[&<>"'`]/g


/**
 * Html特殊字元(Html entities)字串編碼
 *
 * 預設把非ASCII字元與HTML特殊字元皆轉為實體；opt.onlySymbols為true時只轉HTML特殊字元& < > " ' `(6個)，其餘字元(含中文、全形字、emoji)原樣保留，輸出可安全置於元素內容與加引號之屬性值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/htmlEncode.test.mjs Github}
 * @memberOf wsemi
 * @param {String} str 輸入html字串
 * @param {Object} [opt={}] 輸入設定物件，傳給he套件之encode(可用鍵為allowUnsafeSymbols、encodeEverything、strict、useNamedReferences、decimal，見he套件說明；同he只認自有鍵)，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.onlySymbols=false] 輸入是否只轉HTML特殊字元& < > " ' `布林值，須恰為true才生效(讀一般物件之自有屬性，非布林視為false即照預設全部轉換)；為true時各特殊字元依useNamedReferences、decimal之寫法轉換，opt.allowUnsafeSymbols與opt.encodeEverything不採用(否則即與「只轉特殊字元」矛盾)，opt.strict只對特殊字元有意義而無影響，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.onlySymbols為非預期之輸入而改用預設時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳編碼後html字串
 * @example
 *
 * console.log(htmlEncode('foo&bar'))
 * // => oo&#x26;bar
 *
 * console.log(htmlEncode('foo © bar ≠ baz 𝌆 qux'))
 * // => foo &#xA9; bar &#x2260; baz &#x1D306; qux
 *
 * console.log(htmlEncode('<img src="x"" onerror="prompt(1)">'))
 * // => &#x3C;img src=&#x22;x&#x22;&#x22; onerror=&#x22;prompt(1)&#x22;&#x3E;
 *
 * console.log(htmlEncode('中文<a href="x">', { onlySymbols: true }))
 * // => 中文&#x3C;a href=&#x22;x&#x22;&#x3E;
 *
 * console.log(htmlEncode('A&B © 中', { onlySymbols: true, useNamedReferences: true }))
 * // => A&amp;B © 中
 *
 */
function htmlEncode(str, opt = {}) {

    //check
    if (!isestr(str)) {
        return ''
    }

    //opt, 取快照: 只含he之可用鍵(同he以自有鍵判定), 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(he以Object.hasOwn讀opt, 對已撤銷之Proxy會拋錯)
    let optSnap = pickOpt(opt, ['allowUnsafeSymbols', 'encodeEverything', 'strict', 'useNamedReferences', 'decimal'], [], true)

    //onlySymbols(排程第895項B12): 只轉HTML特殊字元; 非預期改用預設(全部轉換, 轉得較多)
    let rd = getOptReader('wsemi htmlEncode', opt)
    if (rd('onlySymbols', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true) {
        let optSym = { ...optSnap, allowUnsafeSymbols: false, encodeEverything: false, strict: false }
        return str.replace(RE_SYMBOLS, (c) => encode(c, optSym))
    }

    //encode
    let r = encode(str, optSnap)

    return r
}


export default htmlEncode
