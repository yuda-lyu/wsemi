import isestr from './isestr.mjs'
import pickOpt from './_pickOpt.mjs'
import { decode } from 'he'


//RE_TERMINATED, 以分號結尾之完整參照(具名、十進位、十六進位): 各段之字元互斥且不含&, 掃描為線性
const RE_TERMINATED = /&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g


/**
 * Html特殊字元(Html entities)字串反編碼
 *
 * 預設同瀏覽器解讀網頁內文之規則，未以分號結尾之舊式名稱(如&copy、&reg、&lt、&para、&times等106個)與數值參照亦解碼，故會改寫網址之查詢參數：'?a=1&copy=2'得'?a=1©=2'、'?b=1&region=tw'得'?b=1®ion=tw'。
 * 文字可能含網址或程式碼者給opt.onlyTerminated為true：只解以分號結尾之完整參照，其餘(未以分號結尾者、未知名稱、'&#;'等不完整者)原樣保留
 *
 * opt.onlyTerminated為true時，已知名稱與數值參照之結果同he對完整參照之處置：超出Unicode範圍與代理碼元(如&#x110000;、&#xD800;)及&#0;為U+FFFD，&#x80;至&#x9F;依windows-1252對照(如&#x80;為€)；未知名稱整個保留(預設則把開頭恰為舊式名稱者拆開，如'&notit;'得'¬it;')；
 * 只解一次，解出之字元不再解讀('&amp;lt;'得'&lt;')。此時opt.isAttributeValue無作用(只影響未以分號結尾者)；opt.strict為true者，完整參照之名稱未知或數值不合法時照樣拋錯，未以分號結尾者不是參照而不拋錯。
 * 網址之查詢參數名稱恰為實體名稱而其後緊接分號者(如'?a=1&copy;b=2')與實體無從分辨，仍會解碼
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/htmlDecode.test.mjs Github}
 * @memberOf wsemi
 * @param {String} str 輸入編碼後html字串
 * @param {Object} [opt={}] 輸入設定物件，isAttributeValue與strict傳給he套件之decode(見he套件說明)；各鍵同he只認自有鍵，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.onlyTerminated=false] 輸入是否只解以分號結尾之完整參照布林值，須恰為true才生效，預設false
 * @returns {String} 回傳html字串，輸入非有效字串者回傳空字串
 * @example
 *
 * console.log(htmlDecode('foo&#x26;bar'))
 * // => foo&bar
 *
 * console.log(htmlDecode('foo &#xA9; bar &#x2260; baz &#x1D306; qux'))
 * // => foo © bar ≠ baz 𝌆 qux
 *
 * console.log(htmlDecode('&#x3C;img src=&#x22;x&#x22;&#x22; onerror=&#x22;prompt(1)&#x22;&#x3E;'))
 * // => <img src="x"" onerror="prompt(1)">
 *
 * let t = 'A &amp; B https://h.example/?a=1&copy=2&region=tw &notit; &#x20AC;'
 * console.log(htmlDecode(t))
 * // => A & B https://h.example/?a=1©=2®ion=tw ¬it; €
 * console.log(htmlDecode(t, { onlyTerminated: true }))
 * // => A & B https://h.example/?a=1&copy=2&region=tw &notit; €
 *
 */
function htmlDecode(str, opt = {}) {

    //check
    if (!isestr(str)) {
        return ''
    }

    //opt, 取快照: 只含he之可用鍵與onlyTerminated(同he以自有鍵判定), 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(he以Object.hasOwn讀opt, 對已撤銷之Proxy會拋錯)
    let optSnap = pickOpt(opt, ['isAttributeValue', 'strict', 'onlyTerminated'], [], true)

    //onlyTerminated, 逐一解各完整參照: isAttributeValue為true使he不拆開開頭恰為舊式名稱之未知名稱; strict時反之須為false, 該類名稱才照未知名稱拋錯
    if (optSnap.onlyTerminated === true) {
        let optRef = { strict: optSnap.strict, isAttributeValue: !optSnap.strict }
        return str.replace(RE_TERMINATED, (m) => decode(m, optRef))
    }

    //decode
    let r = decode(str, optSnap)

    return r
}


export default htmlDecode
