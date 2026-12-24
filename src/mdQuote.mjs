import textOf from './_textOf.mjs'


/**
 * 可能多行之文字放進一個markdown引用區塊
 *
 * 用於放入外來文字(可能含標題、清單、程式碼區塊)：每一行皆加上引用記號，故其中之標題不成為文件之章節，沒有關閉之程式碼區塊也只到引用結束為止；仍會影響引用以外者見已知限制。引用內之markdown語法照留，已是引用者成為兩層引用
 *
 * ①值轉文字：字串原樣，布林為true、false，數字依原值，null、undefined、NaN、一般物件、陣列等為空字串；規則同getCsvStrFromData之儲存格
 * ②換行(\r\n、\r、\n、U+2028、U+2029)統一成\n；去掉前後之空行與最後一行之尾端空白，第一個有字之行之縮排照留
 * ③中間之空行寫成單獨之引用記號，仍是同一個引用
 * ④沒有內容者回傳空字串，不產生單獨之引用記號
 *
 * 輸出之結尾沒有換行；其後須留一個空行，由呼叫端加(緊接其後之文字會被各解析器併入引用)
 *
 * 已知限制(要完全隔開者用mdCodeBlock)：
 * ①文字含連結定義(如[名稱]: 網址)者，對整份文件生效：引用以外之[名稱]會變成該連結，並優先於文件後面之同名定義；閱讀端支援註腳者，註腳定義亦同
 * ②文字含沒有關閉之HTML標籤或註解，而閱讀端允許HTML時，仍會影響後面之內容
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/mdQuote.test.mjs Github}
 * @memberOf wsemi
 * @param {*} text 輸入文字，非字串者依上述規則轉為文字
 * @returns {String} 回傳引用區塊文字，結尾沒有換行，沒有內容者回傳空字串
 * @example
 *
 * console.log(mdQuote('甲\n\n乙'))
 * // => > 甲
 * //    >
 * //    > 乙
 *
 * console.log(mdQuote('# x\r\n- y'))
 * // => > # x
 * //    > - y
 *
 * console.log(mdQuote('> 已引用'))
 * // => > > 已引用
 *
 * console.log(mdQuote(' \n') === '')
 * // => true
 *
 */
function mdQuote(text) {

    //ls, 各行
    let ls = textOf(text).replace(/\r\n?|[\u{2028}\u{2029}]/gu, '\n').split('\n')

    //去前後空行
    let isBlank = (l) => l.trim() === ''
    let a = 0
    let b = ls.length
    while (a < b && isBlank(ls[a])) {
        a++
    }
    while (b > a && isBlank(ls[b - 1])) {
        b--
    }

    return ls.slice(a, b).map((l) => (isBlank(l) ? '>' : `> ${l}`)).join('\n').trimEnd()
}


export default mdQuote
