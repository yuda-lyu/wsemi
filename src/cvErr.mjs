import isErr from './isErr.mjs'
import getErrorMessage from './getErrorMessage.mjs'
import maskDiagErr from './maskDiagErr.mjs'


//UNKNOWN, 得不到任何文字時之固定詞彙
let UNKNOWN = 'unknown error'


//FUNC, 函數(含類別)之固定詞彙: 不輸出函數原始碼
let FUNC = '[Function]'


//CHAIN_MAX, 查cause鏈之層數上限(同getErrorMessage之預設levelCauseMax; 其後之cause不被展開)
let CHAIN_MAX = 8


//safeGet, 讀取一個屬性, 讀取拋錯(存取器、已撤銷之Proxy)回undefined
function safeGet(o, k) {
    try {
        return o[k]
    }
    catch (err) {
        return undefined
    }
}


//maskText, 輸出字串再經一次遮罩(第一次遮罩看不到toJSON、toString產出之文字); maskDiagErr對字串回遮罩後字串
function maskText(s) {
    let r = maskDiagErr(s)
    return typeof r === 'string' ? r : UNKNOWN
}


//hasFunc, 非錯誤之物件經getErrorMessage取文字時, 其所讀之message與cause鏈上是否有函數(getErrorMessage對函數取String, 會輸出原始碼)
function hasFunc(v) {
    let cur = v
    for (let i = 0; i <= CHAIN_MAX; i++) {
        if (typeof cur === 'function' || typeof safeGet(cur, 'message') === 'function') {
            return true
        }
        if (cur === null || (typeof cur !== 'object')) {
            return false
        }
        cur = safeGet(cur, 'cause')
    }
    return false
}


//textOf, 非錯誤之值轉文字(getErrorMessage; 其結果為空且為原始值者取String(值), 如NaN、undefined、null); 仍得不到文字回UNKNOWN
function textOf(v) {
    let isPrim = v === null || (typeof v !== 'object' && typeof v !== 'function')
    if (!isPrim && hasFunc(v)) {
        return FUNC
    }
    let s = getErrorMessage(v)
    if (s === '' && isPrim) {
        s = String(v)
    }
    return s === '' ? UNKNOWN : s
}


//cvOfErr, 錯誤轉物件: err取message(非空字串), 否則name, 皆無為UNKNOWN; name、code只在有效時才有鍵; 不讀stack與cause
function cvOfErr(e) {
    let msg = safeGet(e, 'message')
    let name = safeGet(e, 'name')
    let code = safeGet(e, 'code')
    let hasName = typeof name === 'string' && name !== ''
    let r = { err: typeof msg === 'string' && msg !== '' ? msg : (hasName ? name : UNKNOWN) }
    if (hasName) {
        r.name = name
    }
    if ((typeof code === 'string' && code !== '') || (typeof code === 'number' && Number.isFinite(code))) {
        r.code = code === 0 ? 0 : code //-0經JSON傳輸為0, 先轉為0使傳輸前後相等
    }
    return r
}


/**
 * 把catch或reject收到之任意值轉為可傳輸(可JSON.stringify)之一般物件，供伺服器端回傳給呼叫端
 *
 * 回傳全新之一般物件{ err, name, code }：err恆為非空字串，name與code只在輸入為錯誤(isErr)時才可能有，無效者不帶該鍵。
 * 本函數永不拋錯、不改動輸入，前後端皆可用。目前不設選項，有需要轉出其他資訊時再以opt擴充；只要錯誤之文字用getErrorMessage
 *
 * 規則：
 * 1. 先經maskDiagErr(不帶秘密清單，內建樣式)遮罩再取值，輸出之字串(err、name、code)再遮罩一次(toJSON、toString產出之文字第一次遮罩看不到)；故回傳不含憑證，如'connect mongodb://user:pa55word@db.local/x'為'connect mongodb://***@db.local/x'，鍵名為password之值為'***'
 * 2. 錯誤(isErr為true)：err取message(非空字串)，否則取name，皆無為'unknown error'；name取非空字串；code取有限數字(含0)或非空字串，其餘(空字串、NaN、Infinity、物件、布林等)不帶code。他realm之錯誤(vm之RangeError)同。不附stack、cause與其他自有屬性；message為空之錯誤不帶出cause之文字(cause屬內部診斷，不外傳)
 * 3. 非錯誤：以getErrorMessage取文字(字串原樣，物件為JSON，循環參照處為'[Circular]'，數字、布林、BigInt、Symbol、Date為其文字)；其結果為空之原始值取String(值)(NaN為'NaN'、undefined為'undefined'、null為'null')；仍無文字者(空字串、toJSON拋錯等)為'unknown error'
 * 4. 函數(含類別)為'[Function]'，不輸出函數原始碼；非錯誤之物件其message或cause鏈(至多8層)上有函數者亦為'[Function]'(getErrorMessage對函數取String，會輸出原始碼)
 * 5. 已撤銷之Proxy與讀取即拋錯之存取器不拋錯：可偵測之Proxy經maskDiagErr為'***'，其餘讀取拋錯者視為該欄位未給
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cvErr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} err 輸入catch或reject收到之任意值
 * @returns {Object} 回傳全新之一般物件，錯誤為{ err, name, code }(name與code可能無)，非錯誤為{ err }
 * @example
 *
 * let e = Object.assign(new TypeError('no permission'), { code: 'E1' })
 * console.log(cvErr(e))
 * // => { err: 'no permission', name: 'TypeError', code: 'E1' }
 *
 * console.log(cvErr(new Error('')))
 * // => { err: 'Error', name: 'Error' }
 *
 * console.log(cvErr('failed'))
 * // => { err: 'failed' }
 *
 * console.log(cvErr({ a: 1 }))
 * // => { err: '{"a":1}' }
 *
 * console.log(cvErr(NaN), cvErr(null), cvErr(undefined))
 * // => { err: 'NaN' } { err: 'null' } { err: 'undefined' }
 *
 * console.log(cvErr(() => 1))
 * // => { err: '[Function]' }
 *
 * console.log(cvErr(new Error('connect mongodb://user:pa55word@db.local/x')))
 * // => { err: 'connect mongodb://***@db.local/x', name: 'Error' }
 *
 */
function cvErr(err) {
    try {
        if (typeof err === 'function') {
            return { err: FUNC } //不經遮罩與取值: 不讀函數之任何屬性
        }
        let v = maskDiagErr(err)
        let r = isErr(v) ? cvOfErr(v) : { err: textOf(v) }
        for (let k of Object.keys(r)) {
            if (typeof r[k] === 'string') {
                r[k] = maskText(r[k])
            }
        }
        return r
    }
    catch (e) {
        return { err: UNKNOWN }
    }
}


export default cvErr
