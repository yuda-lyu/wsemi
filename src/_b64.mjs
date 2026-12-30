import chkOrmStr from './chkOrmStr.mjs'


//本檔為內部使用, 不由index匯出: base64與位元組、base64與UTF-8字串互轉之計算之單一實作, 供u8arr2b64、b642u8arr、str2b64、b642str共用(R-B64-CALC-01); 直接以Uint8Array計算, 不使用Node之Buffer(打包工具會因此帶入墊片), 亦不依賴Uint8Array.fromBase64、toBase64(執行環境不一定提供, 且遇字母表外之字元即拋錯, 與decodeB64之語意不同)
//  原經crypto-js之字組陣列轉換, 每4個位元組占一個陣列元素、每個base64字元占一個陣列元素, 中間資料達內容之十餘倍; 改後之結果、失敗之判定與錯誤之種類皆與其相同(crypto-js之enc-base64、enc-utf8、lib-typedarrays), 惟其他領域(jest之vm、iframe)所建之Uint8Array改為得其內容之base64(crypto-js以instanceof辨識, 不符者把每個元素寫成4個位元組)


//CHARS, 字母表(RFC 4648第4節)
let CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

//PAD, 補齊字元
let PAD = '='

//CODES, 6位元值對應之字元碼; VALUES, 字元碼對應之6位元值, 字母表外者為0或undefined(位元運算時皆當成0)
let CODES = Uint8Array.from(CHARS, (c) => c.charCodeAt(0))
let VALUES = new Uint8Array(128)
CODES.forEach((c, i) => {
    VALUES[c] = i
})


//utf8Encode, 字串(已確認無孤立代理)轉UTF-8位元組; 執行環境沒有全域TextEncoder者(如部分模擬瀏覽器之測試環境)改由encodeURIComponent取得, 結果相同
function utf8Encode(str) {
    if (typeof TextEncoder === 'function') {
        return new TextEncoder().encode(str)
    }
    let t = encodeURIComponent(str)
    let r = new Uint8Array(t.length)
    let n = 0
    for (let i = 0; i < t.length; i++) {
        if (t[i] === '%') {
            r[n++] = parseInt(t.slice(i + 1, i + 3), 16)
            i += 2
        }
        else {
            r[n++] = t.charCodeAt(i)
        }
    }
    return r.subarray(0, n)
}


//utf8Decode, UTF-8位元組轉字串, 保留開頭之BOM, 非合法UTF-8者拋錯; 執行環境沒有全域TextDecoder者改由decodeURIComponent取得, 結果相同
function utf8Decode(u8a) {
    if (typeof TextDecoder === 'function') {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(u8a)
    }
    let ts = []
    u8a.forEach((v) => {
        ts.push((v < 16 ? '%0' : '%') + v.toString(16))
    })
    return decodeURIComponent(ts.join(''))
}


/**
 * Uint8Array轉base64字串，內部共用不對外
 *
 * 只依索引取值，不判定所屬之領域：其他領域(jest之vm、iframe)所建者結果相同
 *
 * @param {Uint8Array} u8a 輸入Uint8Array(呼叫端已檢核)
 * @returns {String} 回傳base64字串，有補齊字元；記憶體不足或超過字串長度上限者拋錯
 */
function encodeB64(u8a) {
    let n = u8a.byteLength
    let codes = new Uint8Array(Math.ceil(n / 3) * 4)
    let j = 0
    for (let i = 0; i < n; i += 3) {
        let t = (u8a[i] << 16) | (u8a[i + 1] << 8) | u8a[i + 2] //超出範圍者為undefined, 位元運算時當成0
        codes[j++] = CODES[t >>> 18]
        codes[j++] = CODES[(t >>> 12) & 63]
        codes[j++] = CODES[(t >>> 6) & 63]
        codes[j++] = CODES[t & 63]
    }
    codes.fill(PAD.charCodeAt(0), j - (3 - n % 3) % 3)
    return utf8Decode(codes)
}


/**
 * base64字串轉Uint8Array，內部共用不對外
 *
 * 不驗證格式：於第一個補齊字元處截斷，字母表外之字元(含空白)占一個字元之位置而值當成0，末段只有1字元者不產出位元組，末段多餘之位元捨去。須驗證者由呼叫端先以_b64Fault檢核
 *
 * @param {String} b64 輸入base64字串(呼叫端已檢核為字串)
 * @returns {Uint8Array} 回傳Uint8Array；記憶體不足者拋錯
 */
function decodeB64(b64) {
    let iPad = b64.indexOf(PAD)
    let len = iPad < 0 ? b64.length : iPad
    let u8a = new Uint8Array(Math.floor(len * 0.75))
    let bits = 0
    let j = 0
    for (let i = 0; i < len; i++) {
        let k = i % 4
        bits = (bits << 6) | VALUES[b64.charCodeAt(i)] //只用到低12位元, 更高者溢出不影響
        if (k > 0) {
            u8a[j++] = bits >>> (6 - k * 2) //寫入時只留低8位元
        }
    }
    return u8a
}


/**
 * 字串以UTF-8編碼後轉base64字串，內部共用不對外
 *
 * @param {String} str 輸入字串(呼叫端已檢核)
 * @returns {String} 回傳base64字串；含孤立之代理碼元者拋URIError(同encodeURIComponent)
 */
function strToB64(str) {
    if (chkOrmStr(str, { nul: false }) !== null) {
        throw new URIError('URI malformed') //TextEncoder會靜默換成U+FFFD而改變資料
    }
    return encodeB64(utf8Encode(str))
}


/**
 * base64字串轉位元組後以UTF-8解碼為字串，內部共用不對外
 *
 * @param {String} b64 輸入base64字串(格式不驗證，同decodeB64)
 * @returns {String} 回傳字串，保留開頭之BOM；非合法UTF-8者拋Error
 */
function b64ToStr(b64) {
    let u8a = decodeB64(b64)
    try {
        return utf8Decode(u8a)
    }
    catch (err) {
        throw new Error('Malformed UTF-8 data')
    }
}


export { encodeB64, decodeB64, strToB64, b64ToStr }
