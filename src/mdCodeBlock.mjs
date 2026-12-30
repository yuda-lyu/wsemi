import getOptReader from './_getOptReaderBase.mjs'
import textOf from './_textOf.mjs'


/**
 * 多行文字逐字顯示為markdown之程式碼區塊
 *
 * 用於放入指令輸出、原始碼、JSON等文字：圍欄之反引號個數大於內容中任何一段連續反引號(至少3個)，故內容本身含程式碼區塊時也不會提前結束
 *
 * ①值轉文字：字串原樣，布林為true、false，數字依原值，null、undefined、NaN、一般物件、陣列等為空字串；規則同getCsvStrFromData之儲存格
 * ②換行之\r\n與單獨之\r統一成\n；結尾已有換行者不多出一個空行
 * ③沒有內容者回傳空的程式碼區塊(不是空字串)，要不要顯示由呼叫端決定
 *
 * 輸出之結尾沒有換行；其後之文字須另起一行，由呼叫端加
 *
 * 已知限制：內容之NUL字元(U+0000)會被解析器顯示為替代字元
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/mdCodeBlock.test.mjs Github}
 * @memberOf wsemi
 * @param {*} text 輸入文字，非字串者依上述規則轉為文字
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.lang=''] 輸入語言標記字串，如'json'，不可含空白與反引號，非預期之輸入視為未給，預設''(不標語言)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，預設false
 * @param {Function} [opt.funLog=null] 輸入接收警告之函數，未給則用console.warn，預設null
 * @returns {String} 回傳程式碼區塊文字，結尾沒有換行
 * @example
 *
 * console.log(mdCodeBlock('a\nb'))
 * // => ```
 * //    a
 * //    b
 * //    ```
 *
 * console.log(mdCodeBlock('```\nx\n```', { lang: 'json' }))
 * // => ````json
 * //    ```
 * //    x
 * //    ```
 * //    ````
 *
 * console.log(mdCodeBlock(null))
 * // => ```
 * //    ```
 *
 */
function mdCodeBlock(text, opt = {}) {

    //lang
    let rd = getOptReader('wsemi mdCodeBlock', opt, { keys: ['lang'] })
    let lang = rd('lang', '', (v) => typeof v === 'string' && /^[^\s`]*$/.test(v), 'a string without whitespace or backticks', `''`)

    //s
    let s = textOf(text).replace(/\r\n?/g, '\n')
    if (s !== '' && !s.endsWith('\n')) {
        s += '\n'
    }

    //q, 比內容中最長之連續反引號多1個, 至少3個
    let n = 3
    for (let m of s.matchAll(/`+/g)) {
        n = Math.max(n, m[0].length + 1)
    }
    let q = '`'.repeat(n)

    return `${q}${lang}\n${s}${q}`
}


export default mdCodeBlock
