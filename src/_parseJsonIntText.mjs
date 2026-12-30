import { endOfStr } from './_isJsonTextNodesOver.mjs'


//本檔為內部使用, 不由index匯出: j2o之opt.useUnsafeIntText, 解析JSON文字而保留超過安全範圍之整數之原文(R-JSON-INT-01)
//  不用JSON.parse還原函數之context.source: 執行環境不一定提供, 且每個值皆呼叫一次還原函數; 改為先將此類整數之文字加上引號再解析, 各環境走同一條路徑


//LEN_MIN, 不安全整數之最少字元數: 9007199254740992為16位
let LEN_MIN = 16


//isNumChar, 是否為數字文字之字元(0至9、負號、正號、小數點、e、E)
function isNumChar(c) {
    return (c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46 || c === 101 || c === 69
}


//quoteUnsafeInts, 字串以外、無小數點與指數而Number.isSafeInteger為否之整數加上引號, 其餘不動; s須為合法之JSON文字(物件鍵必為字串, 數字之前後必非數字文字之字元)
function quoteUnsafeInts(s) {
    let rs = []
    let from = 0
    let len = s.length
    for (let i = 0; i < len; i++) {
        let c = s.charCodeAt(i)
        if (c === 34) { //雙引號, 跳至字串結尾
            i = endOfStr(s, i + 1, len)
        }
        else if (c === 45 || (c >= 48 && c <= 57)) {
            let j = i + 1
            while (j < len && isNumChar(s.charCodeAt(j))) {
                j++
            }
            let t = j - i < LEN_MIN ? '' : s.slice(i, j)
            if (/^-?\d+$/.test(t) && !Number.isSafeInteger(Number(t))) {
                rs.push(s.slice(from, i), '"', t, '"')
                from = j
            }
            i = j - 1
        }
    }
    return from === 0 ? s : rs.join('') + s.slice(from)
}


/**
 * 解析JSON文字，超過安全範圍之整數以其原文字串回傳，內部共用不對外
 *
 * 先照原文解析一次：不合法者於此拋錯(錯誤同JSON.parse)，加上引號後才合法者(如以數字為物件鍵)不會被放行
 *
 * @param {String} s 輸入JSON文字
 * @returns {*} 回傳解析結果
 */
function parseJsonIntText(s) {
    let r = JSON.parse(s)
    let t = quoteUnsafeInts(s)
    return t === s ? r : JSON.parse(t)
}


export default parseJsonIntText
