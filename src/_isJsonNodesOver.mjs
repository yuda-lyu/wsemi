//本檔為內部使用, 不由index匯出: 於JSON.parse之前以位元組估算其產生之元素數, 供拒收「位元組數不大而元素極多」之封包(u8arr2obj之opt.maxNodes)


//NEAR, 字串內先逐位元組檢查之長度: 較短之字串於此長度內即結束, 較長者改以indexOf找下一個引號(逐位元組掃長字串之耗時可達解碼之三分之一; 跳脫之引號很密者則反之, 故每遇一個即回到逐位元組)
let NEAR = 32


//endOfStr, 由字串內之位置i起找結尾之引號, 回傳其位置, 未結束者回傳len; i不為跳脫字元之後半
function endOfStr(u8a, i, len) {
    while (i < len) {

        //逐位元組, 反斜線與其後一個字元為跳脫, 一併略過
        let near = Math.min(i + NEAR, len)
        while (i < near) {
            let c = u8a[i]
            if (c === 34) {
                return i
            }
            i += c === 92 ? 2 : 1
        }

        //indexOf, 引號之前連續之反斜線為奇數個者為跳脫之引號
        let q = u8a.indexOf(34, i)
        if (q === -1) {
            return len
        }
        let k = q - 1
        while (k >= i && u8a[k] === 92) {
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
 * 判斷UTF-8之JSON位元組內，字串以外之「{」「[」「,」之個數是否超過上限，內部共用不對外
 *
 * 每個物件與陣列各有一個起始字元，同層第2個起之成員各有一個逗號，故此數與解析後之元素數同階；
 * 直接掃位元組而不先解碼：UTF-8多位元組字元之各位元組皆不小於0x80，不會與這些字元相混；字串內容(含跳脫之引號與反斜線)不計；
 * 不驗證JSON是否合法(由其後之JSON.parse判定)，一超過即停止
 *
 * @param {Uint8Array} u8a 輸入UTF-8之JSON位元組
 * @param {Integer} max 輸入上限正整數
 * @returns {Boolean} 回傳是否超過上限布林值
 */
function isJsonNodesOver(u8a, max) {
    let n = 0
    let len = u8a.length
    for (let i = 0; i < len; i++) {
        let c = u8a[i]
        if (c === 34) { //雙引號, 跳至字串結尾
            i = endOfStr(u8a, i + 1, len)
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


export default isJsonNodesOver
