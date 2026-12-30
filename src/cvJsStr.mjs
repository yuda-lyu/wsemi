import chkValue from './chkValue.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//產生JS原始碼檔(模型檔、設定檔等)時, 外來文字(資料庫之表名、欄名、註解等)寫成字串字面值之單一擁有者, 規則見sgud/rule/rulebook_helper.md R-CVJS-01
//
//註: 本檔之正則一律以\u{XXXX}(帶u旗標)與\xHH表示, 不用\uXXXX(部分編輯工具於寫入時會解碼為字元本身)


//QUOTES, opt.quote可用之引號
let QUOTES = ['\'', '"']


//RE_ESC, 單一碼元須跳脫者: 反斜線、控制字元(C0含NUL與換行、DEL、C1)、雙向控制字元(U+061C、U+200E、U+200F、U+202A~U+202E、U+2066~U+2069, 即Unicode之Bidi_Control全部)、行分隔與段分隔(U+2028、U+2029); 無g旗標故不帶狀態
// eslint-disable-next-line no-control-regex
let RE_ESC = /[\\\x00-\x1f\x7f-\x9f\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u


//NAMED, 有簡寫之跳脫(碼元 -> 寫法); NUL不用\0, 以免其後接數字時成為八進位跳脫
let NAMED = new Map([[8, '\\b'], [9, '\\t'], [10, '\\n'], [11, '\\v'], [12, '\\f'], [13, '\\r'], [92, '\\\\']])


//esc, 單一碼元(n)之跳脫寫法: 有簡寫者用簡寫, 其餘<=0xff為\xHH, 以上為\uHHHH(小寫十六進位)
function esc(n) {
    let s = NAMED.get(n)
    if (s !== undefined) {
        return s
    }
    return n <= 0xff ? `\\x${n.toString(16).padStart(2, '0')}` : `\\u${n.toString(16).padStart(4, '0')}`
}


/**
 * 文字轉為JS原始碼內之字串字面值(含起訖引號)
 *
 * 用於產生JS原始碼檔時，把外來文字(如資料庫之表名、欄名、註解)寫入原始碼：其內容永遠只是字串，不會提前結束字串而成為程式碼，執行後之值與輸入逐字相同
 *
 * 跳脫規則：
 * ①反斜線與所用之引號(另一種引號原樣)
 * ②控制字元：U+0000~U+001F(含NUL、換行)、U+007F、U+0080~U+009F
 * ③行分隔U+2028與段分隔U+2029
 * ④雙向控制字元U+061C、U+200E、U+200F、U+202A~U+202E、U+2066~U+2069(原樣寫入時，編輯器所顯示之原始碼與實際內容不同)
 * ⑤孤立之代理碼元(未成對之U+D800~U+DFFF，原樣寫成UTF-8檔會被改寫為U+FFFD)
 * 有簡寫者用簡寫(\b \t \n \v \f \r \\)，其餘U+00FF以下為\xHH、以上為\uHHHH；不含上列字元之文字(英數、底線、空白、中文、成對之代理碼元如表情符號)原樣置於引號內
 *
 * 不處理：輸出置於HTML之script標籤內時，</script>與<!--須由呼叫端另行處理；輸出不是JSON(單引號與\xHH為JSON所不收)，要JSON請用JSON.stringify
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cvJsStr.test.mjs Github}
 * @memberOf wsemi
 * @param {String} v 輸入文字，須為原始字串(可空)，否則拋錯'invalid v: must be a string'
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.quote='\''] 輸入所用之引號，可用單引號或雙引號，未給或非預期之輸入用預設單引號
 * @returns {String} 回傳字串字面值之原始碼(含起訖引號)
 * @example
 *
 * console.log(cvJsStr('users'))
 * // => 'users'
 *
 * console.log(cvJsStr('it\'s'))
 * // => 'it\'s'
 *
 * console.log(cvJsStr('it\'s', { quote: '"' }))
 * // => "it's"
 *
 * console.log(cvJsStr('a\nb\\c'))
 * // => 'a\nb\\c'
 *
 * console.log(cvJsStr('a\u0000b\u2028c'))
 * // => 'a\x00b\u2028c'
 *
 * console.log(cvJsStr('使用者'))
 * // => '使用者'
 *
 * try {
 *     cvJsStr(123)
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid v: must be a string
 *
 */
function cvJsStr(v, opt = {}) {

    //check
    let r = chkValue(v, 'S2', 'v')
    if (!r.ok) {
        throw new Error(r.msg)
    }

    //q
    let q = getOptReader('wsemi cvJsStr', opt, { keys: ['quote'] }).enum('quote', '\'', QUOTES)

    //out, 逐碼元
    let out = ''
    for (let i = 0; i < v.length; i++) {
        let c = v[i]
        let n = v.charCodeAt(i)
        if (c === q) {
            out += `\\${c}`
        }
        else if (n >= 0xd800 && n <= 0xdfff) {
            //代理碼元: 高代理其後接低代理者成對保留, 其餘為孤立者而跳脫
            let m = n <= 0xdbff && i + 1 < v.length ? v.charCodeAt(i + 1) : 0
            if (m >= 0xdc00 && m <= 0xdfff) {
                out += c + v[i + 1]
                i++
            }
            else {
                out += esc(n)
            }
        }
        else if (RE_ESC.test(c)) {
            out += esc(n)
        }
        else {
            out += c
        }
    }

    return `${q}${out}${q}`
}


export default cvJsStr
