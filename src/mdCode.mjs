import textOf from './_textOf.mjs'


/**
 * 一段文字逐字顯示為markdown之行內程式碼
 *
 * 用於放入檔案路徑、名稱、指令、樣式等含底線、星號、反引號之文字：依內容決定要用幾個反引號，內容不會提前結束，也不會變成粗體等語法
 *
 * ①值轉文字：字串原樣，布林為true、false，數字依原值，null、undefined、NaN、一般物件、陣列等為空字串；規則同getCsvStrFromData之儲存格
 * ②每一個換行(\r\n、\r、\n、U+2028、U+2029)換成一個半形空格
 * ③反引號之個數取內容中沒有出現過之最短長度
 * ④內容之頭或尾為反引號，或頭尾皆為半形空格者，前後各補一個半形空格，顯示時會去掉
 * ⑤沒有內容或只有空白者回傳空字串，不輸出兩個相連之反引號
 *
 * 要放進表格者直接交給mdTable，其內之直線字元由mdTable補反斜線；要截短者先截短再交給本函數，反過來會切掉結尾之反引號
 *
 * 已知限制：內容之NUL字元(U+0000)會被解析器顯示為替代字元
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/mdCode.test.mjs Github}
 * @memberOf wsemi
 * @param {*} text 輸入文字，非字串者依上述規則轉為文字
 * @returns {String} 回傳行內程式碼文字，沒有內容者回傳空字串
 * @example
 *
 * console.log(mdCode('src/__tests__/a.mjs'))
 * // => `src/__tests__/a.mjs`
 *
 * console.log(mdCode('a``b`c'))
 * // => ```a``b`c```
 *
 * console.log(mdCode('`a`'))
 * // => `` `a` ``
 *
 * console.log(mdCode('a\r\nb'))
 * // => `a b`
 *
 * console.log(mdCode(null) === '')
 * // => true
 *
 */
function mdCode(text) {

    //s, 換行換成空格
    let s = textOf(text).replace(/\r\n|[\r\n\u{2028}\u{2029}]/gu, ' ')

    //check
    if (s.trim() === '') {
        return ''
    }

    //q, 內容中沒有出現過之最短長度之反引號
    let ns = new Set()
    for (let m of s.matchAll(/`+/g)) {
        ns.add(m[0].length)
    }
    let n = 1
    while (ns.has(n)) {
        n++
    }
    let q = '`'.repeat(n)

    //p, 顯示時會自前後各去掉一個空格之情形須先補
    let p = s.startsWith('`') || s.endsWith('`') || (s.startsWith(' ') && s.endsWith(' ')) ? ' ' : ''

    return `${q}${p}${s}${p}${q}`
}


export default mdCode
