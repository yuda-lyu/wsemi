//本檔為內部使用, 不由index匯出: 英數亂數字串之單一實作, 亂數位元組之來源由呼叫端注入(_tmpPath以node之crypto.randomBytes, genID以globalThis.crypto.getRandomValues)


//CHARS, 亂數字串之字元(英數62種)
let CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'


/**
 * 產生n個英數字元之亂數字串
 *
 * 以位元組對62取餘數, 拒絕取樣(位元組 >= 248 捨棄, 248為62之最大倍數)免除模偏差, 故各字元機率相同
 *
 * @param {Integer} n 輸入字元數
 * @param {Function} randomBytes 輸入取亂數位元組之函數(m)=>陣列樣物件(各元素0至255), m為希望之位元組數, 可回較少者(不足時續取), 至少須回1個
 * @returns {String} 回傳字串, 長度為n
 */
function randStr(n, randomBytes) {
    let r = ''
    while (r.length < n) {
        let b = randomBytes(n * 2)
        for (let i = 0; i < b.length && r.length < n; i++) {
            if (b[i] < 248) {
                r += CHARS[b[i] % 62]
            }
        }
    }
    return r
}


export default randStr
