import getOptReader from './_getOptReaderBase.mjs'
import { readLength } from './_arrayLength.mjs'
import mdCell from './_mdCell.mjs'


//SEP, 各對齊方式之分隔列寫法
let SEP = new Map([['left', ':---'], ['center', ':---:'], ['right', '---:']])


//isArray, 是否為陣列, 已撤銷之Proxy為false(不拋錯)
function isArray(v) {
    try {
        return Array.isArray(v)
    }
    catch (err) {
        return false
    }
}


//lengthOf, 讀陣列之長度, 長度不可信或讀取拋錯即拋錯
function lengthOf(arr, name) {
    let n = readLength(arr)
    if (n === null) {
        throw new Error(`invalid ${name}: must be a readable array`)
    }
    return n
}


//itemOf, 讀陣列之一個元素(每個元素只讀一次), 讀取拋錯即拋錯
function itemOf(arr, i, name) {
    try {
        return arr[i]
    }
    catch (err) {
        throw new Error(`invalid ${name}: must be a readable array`)
    }
}


/**
 * 欄名與各列之值組成一個markdown表格
 *
 * 任何值都不會多出欄、斷列，或影響表格以外之內容；此以markdown-it第14版(不論是否允許HTML、是否自動連結網址)核對成立，marked第4版、marked第18版、lute(vditor所用)亦同，惟marked第4版與lute分別有已知限制③、④所列之例外
 *
 * 每格視為行內markdown：粗體、連結、行內程式碼照留；要逐字顯示者先以mdCode包住再放入
 *
 * 各格之處理：
 * ①值轉文字：字串原樣，布林為true、false，數字依原值(要幾位小數由呼叫端先處理)，null、undefined、NaN、一般物件、陣列、Date等為空格；規則同getCsvStrFromData之儲存格
 * ②換行(\r\n、\r、\n、U+2028、U+2029，含其前後之空白)壓成一個半形空格，故以標籤表示之換行亦不能使用
 * ③直線字元補反斜線，已跳脫者不重複補；行內程式碼內亦補，表格分欄時會還原
 * ④標籤起首之小於符號(其後為英文字母、斜線、驚嘆號、問號)寫成HTML實體，顯示為原文而不成為標籤；單獨以小於與大於符號包住之網址因此顯示為文字，要成為連結者用方括號與圓括號之寫法。行內程式碼內者不動，例外見已知限制②
 * ⑤連結或圖片之網址(圓括號內者)以小於與大於符號包住，且以上列四類字元起首者，改寫為不包住：空白寫成%20，連結之網址不變；不改寫者見已知限制⑤
 * 輸出之各格再放入一次，結果不變
 *
 * 輸出之結尾沒有換行；表格前後須各留一個空行，由呼叫端加(緊接其後之文字會被當成下一列)
 *
 * 已知限制：
 * ①行內程式碼內之直線字元其前已有奇數個反斜線者，顯示時少一個反斜線；此為表格語法之限制，沒有各解析器共通之寫法
 * ②同格有下列情形之一者，反引號是否為程式碼之起點隨解析器而異；為不影響表格，該格之行內程式碼內標籤起首之小於符號亦寫成HTML實體，而程式碼會照字面顯示該實體：
 * (a)有「](」而其後不是單純之網址(如含反引號、單引號、方括號、未成對之圓括號)，或為以小於與大於符號包住且以上列四類字元起首者；
 * (b)有未成對之反引號，且另有左方括號，或某段行內程式碼之內容含反引號；
 * (c)左方括號之後，某段行內程式碼之內容含「](」，或含「][」而該段以兩個以上之反引號包住或其內容含反引號；
 * (d)網址(含「://」或「www.」者)與其後之反引號之間沒有空白，中間隔著文字亦算；於網址之後留一個空白即可避免。已寫成連結(方括號與圓括號之寫法)之http、https網址不在此限，惟連結緊接在另一個網址或右方括號之後，方括號內另有方括號、波浪號或連續之反引號，圓括號內有波浪號、二層之圓括號或標題內另有網址者仍算；
 * (e)其前有星號、底線或波浪號，而程式碼之內容含同一記號，且屬下列之一：其前之連結之標題內有未成對之左圓括號，而程式碼之內容含右圓括號；該段或其前之某段程式碼以兩個以上之反引號包住，內容含左方括號，其後緊接「][」
 * ③marked第4版對下列行內程式碼判讀不同，其內之HTML標籤會生效而使表格提早結束：緊接在波浪號之後、或與成對之波浪號交錯；其前有以星號或底線起首之強調，而程式碼之內容含同一記號，且以兩個以上之反引號包住，或其前另有單獨之小於符號
 * ④lute於下列情形判讀不同，表格會多出欄或提早結束：錢號與反引號之數學寫法，其內有HTML標籤；落單之代理字元(只有半個之字元)後緊接直線字元、反引號等語法記號，該記號會被吃掉；與號(&)後緊接行內程式碼，其內有HTML實體與標籤；以小於與大於符號包住之自動連結寫法，其內有反引號
 * ⑤連結或圖片之網址以小於與大於符號包住，且以英文字母、斜線、驚嘆號或問號起首，而屬下列之一者，其小於符號依上列④改寫，連結會指到錯誤之網址或成為純文字，表格不受影響：網址含引號、反引號、方括號、反斜線、控制字元、未成對或二層以上之圓括號；網址以javascript:、vbscript:、file:、data:起首；標題不以雙引號包住，或標題內含反引號、方括號、反斜線；連結之文字內另有方括號(含圖片)；連結緊接在另一個網址或右方括號之後。改為不包住而將空白等字元以百分號編碼即可避免
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/mdTable.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} heads 輸入欄名陣列，須為非空陣列，否則拋錯
 * @param {Array} rows 輸入各列之陣列，每列為各格之值之陣列，可為空陣列(只有欄名)；格數少於欄名者右側補空格，多於欄名者拋錯而不丟資料
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Array} [opt.aligns=[]] 輸入各欄之對齊方式陣列，元素為'left'、'center'、'right'，其餘值為不指定；非陣列視為未給，預設[]
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，預設false
 * @param {Function} [opt.funLog=null] 輸入接收警告之函數，未給則用console.warn，預設null
 * @returns {String} 回傳表格文字，結尾沒有換行
 * @example
 *
 * console.log(mdTable(['名稱', '數量'], [['甲', 3], ['乙', 0]], { aligns: ['left', 'right'] }))
 * // => | 名稱 | 數量 |
 * //    | :--- | ---: |
 * //    | 甲 | 3 |
 * //    | 乙 | 0 |
 *
 * console.log(mdTable(['a', 'b', 'c'], [['x | y\nz', null, true], ['Array<T> x < y']]))
 * // => | a | b | c |
 * //    | --- | --- | --- |
 * //    | x \| y z |  | true |
 * //    | Array&lt;T> x < y |  |  |
 *
 * console.log(mdTable(['a'], []))
 * // => | a |
 * //    | --- |
 *
 * try {
 *     mdTable(['a'], [[1, 2]])
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid rows[0]: must not have more cells than heads
 *
 */
function mdTable(heads, rows, opt = {}) {

    //check
    let n = isArray(heads) ? lengthOf(heads, 'heads') : 0
    if (n === 0) {
        throw new Error('invalid heads: must be a non-empty array')
    }
    if (!isArray(rows)) {
        throw new Error('invalid rows: must be an array')
    }
    let nr = lengthOf(rows, 'rows')

    //aligns, 取檢測當下之副本(只讀欄數內者)
    let desc = `'left', 'center', 'right'`
    let rd = getOptReader('wsemi mdTable', opt, { keys: ['aligns'] })
    let aligns = rd.arr('aligns', [], { take: n }, `an array of ${desc}`, 'no alignment')
    let jBad = aligns.findIndex((v) => v !== undefined && v !== null && v !== '' && !SEP.has(v))
    if (jBad >= 0) {
        rd.warn(`aligns[${jBad}]`, `one of ${desc}`)
    }

    //line, 各格之文字組成一列
    let line = (cs) => `| ${cs.join(' | ')} |`

    //lineOf, 一列之值組成一列, 不足之格為空
    let lineOf = (arr, na, name) => line(Array.from({ length: n }, (_, j) => (j < na ? mdCell(itemOf(arr, j, name)) : '')))

    //out, 欄名列、分隔列、各列
    let out = [
        lineOf(heads, n, 'heads'),
        line(Array.from({ length: n }, (_, j) => SEP.get(aligns[j]) || '---')),
    ]
    for (let i = 0; i < nr; i++) {
        let name = `rows[${i}]`
        let row = itemOf(rows, i, 'rows')
        if (!isArray(row)) {
            throw new Error(`invalid ${name}: must be an array`)
        }
        let na = lengthOf(row, name)
        if (na > n) {
            throw new Error(`invalid ${name}: must not have more cells than heads`)
        }
        out.push(lineOf(row, na, name))
    }

    return out.join('\n')
}


export default mdTable
