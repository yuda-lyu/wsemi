//本檔為內部使用, 不由index匯出: _isJsonNodesOver之文字版, 供收字串之j2o於JSON.parse之前估算元素數(opt.maxNodes)
//  與位元組版分開: 兩者之逐一讀取(charCodeAt與索引)不同, 併為一個函數須每字元多一次函數呼叫; 兩版之計數相同由test/j2oMaxNodes.test.mjs對拍釘住


//NEAR, 字串內先逐字元檢查之長度, 同位元組版
let NEAR = 32


//endOfStr, 由字串內之位置i起找結尾之引號, 回傳其位置, 未結束者回傳len; i不為跳脫字元之後半
function endOfStr(s, i, len) {
    while (i < len) {

        //逐字元, 反斜線與其後一個字元為跳脫, 一併略過
        let near = Math.min(i + NEAR, len)
        while (i < near) {
            let c = s.charCodeAt(i)
            if (c === 34) {
                return i
            }
            i += c === 92 ? 2 : 1
        }

        //indexOf, 引號之前連續之反斜線為奇數個者為跳脫之引號
        let q = s.indexOf('"', i)
        if (q === -1) {
            return len
        }
        let k = q - 1
        while (k >= i && s.charCodeAt(k) === 92) {
            k--
        }
        if ((q - 1 - k) % 2 === 0) {
            return q
        }
        i = q + 1

    }
    return len
}


/**
 * 判斷JSON文字內，字串以外之「{」「[」「,」之個數是否超過上限，內部共用不對外
 *
 * 計數之規則同位元組版之_isJsonNodesOver，兩者對同一段文字之結果相同；
 * 字串內容(含跳脫之引號與反斜線)不計；不驗證JSON是否合法(由其後之JSON.parse判定)，一超過即停止
 *
 * @param {String} s 輸入JSON文字
 * @param {Integer} max 輸入上限正整數
 * @returns {Boolean} 回傳是否超過上限布林值
 */
function isJsonTextNodesOver(s, max) {
    let n = 0
    let len = s.length
    for (let i = 0; i < len; i++) {
        let c = s.charCodeAt(i)
        if (c === 34) { //雙引號, 跳至字串結尾
            i = endOfStr(s, i + 1, len)
        }
        else if (c === 44 || c === 123 || c === 91) { //逗號、左大括號、左中括號
            n++
            if (n > max) {
                return true
            }
        }
    }
    return false
}


export { endOfStr }
export default isJsonTextNodesOver
