import { LIM, gd, hasOwn, isProxy, isIndexKey, ownPlain } from './_diagKit.mjs'


//MAX_ARR, 一次呼叫至多進入之陣列數(含巢狀; 自我參照或共用子陣列之結構使巢狀走訪之成本呈指數, 超過者之陣列項為'(object)')
const MAX_ARR = 1000


//httpUrl, 單一網址之遮罩(非陣列): 永不拋錯
let httpUrl = (u, keepPath) => {
    if (u === undefined || u === null || u === '') {
        return ''
    }
    if (typeof u !== 'string') {
        return `(${typeof u})`
    }
    let x = null
    try {
        x = new URL(u)
    }
    catch (err) {
        return '(invalid-url)'
    }
    if (x.protocol !== 'http:' && x.protocol !== 'https:') {
        return x.protocol //data:、javascript:等之路徑即內容本體, 只回scheme
    }
    return keepPath ? `${x.origin}${x.pathname}` : x.origin
}


//mask, 單一值之遮罩(陣列逐項, 至多LIM.depth層、至多MAX_ARR個陣列); st為本次呼叫之走訪狀態
let mask = (v, keepPath, depth, st) => {
    try {
        if (Array.isArray(v) && !isProxy(v)) {
            if (depth >= LIM.depth || st.arr >= MAX_ARR) {
                return '(object)'
            }
            st.arr++
            //逐項(只讀自有資料屬性之索引鍵, 不執行getter; 空洞保留為空洞, 存取器之項為'(unreadable)'), 長度同原陣列
            let r = []
            for (let k of Reflect.ownKeys(v)) {
                if (!isIndexKey(k)) {
                    continue
                }
                let d = gd(v, k)
                if (d === undefined) {
                    continue
                }
                r[k] = hasOwn(d, 'value') ? mask(d.value, keepPath, depth + 1, st) : '(unreadable)'
            }
            r.length = v.length
            return r
        }
        return httpUrl(v, keepPath)
    }
    catch (err) {
        return `(${typeof v})` //讀取拋錯之值(已撤銷之Proxy等): typeof不執行任何陷阱
    }
}


/**
 * 網址之遮罩：把網址轉為可寫入log之形式，http(s)只留origin(協定、主機、非預設埠)，捨棄帳密、路徑、查詢參數與#片段(其內常含權杖、id，如?token=)
 *
 * 規則見sgud/rule/rulebook_diag_ext.md之R-DIAG-01規則25(排程第1169項)。與maskDiagUrl(連線字串：只回宣告之scheme，不回顯主機)用途不同。
 * 輸出：
 * 1. http:、https:之網址：預設回origin(如'https://a.com:8443'，預設埠80、443省略；IPv6主機含中括號；國際化網域為punycode)；opt.keepPath為true時回origin加pathname(如'https://a.com:8443/p/q'，pathname依URL規範已百分比編碼，無控制字元；不截斷，輸出長度隨pathname而定，預設輸出則與輸入長度無關)
 * 2. 其他scheme(data:、javascript:、file:、ws:、ftp:等，其路徑即內容本體或不屬網頁位址)：只回protocol(如'data:')，keepPath無影響
 * 3. 無法解析之非空字串：'(invalid-url)'(不回顯原字串)
 * 4. ''、undefined、null：''
 * 5. 其他非字串(含包裝字串、URL物件、物件、數字、函數)：'(typeof之名稱)'，如'(number)'、'(object)'，不輸出原值
 * 6. 陣列：回同長之陣列，逐項依上列各回一值(空洞保留；巢狀陣列逐項遞迴，至多8層，更深者為'(object)'；一次呼叫至多進入1000個陣列，其後之陣列項為'(object)'；存取器之項不執行而為'(unreadable)')
 *
 * 永不拋錯：已撤銷之Proxy、讀取即拋錯之物件回'(typeof之名稱)'，可偵測之Proxy陣列視為非陣列而回'(object)'(不執行其陷阱)；不執行使用端程式(不呼叫其getter、toString、toJSON、陷阱)
 * opt只讀自有資料屬性(不執行getter)，keepPath須恰為true才保留路徑，其他值(含非布林、'true'、1)為預設false；opt非物件、已撤銷之Proxy亦視為未給
 *
 * 依URL規範解析(WHATWG URL，同new URL)：解析前會去除前後空白與控制字元，主機轉小寫，路徑之.與..先行消除；輸出依解析後之正規形，故'HTTP://A.com'回'http://a.com'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/maskDiagHttpUrl.test.mjs Github}
 * @memberOf wsemi
 * @param {*} u 輸入網址字串或其陣列
 * @param {Object} [opt={}] 輸入設定物件，預設{}；須為一般物件(陣列、函數、類別實例等視為未給，其上之自有keepPath不採用)，只讀自有資料屬性
 * @param {Boolean} [opt.keepPath=false] 輸入是否保留pathname布林值，須恰為true才保留，預設false
 * @returns {String|Array} 回傳可寫入log之字串，輸入為陣列時回傳逐項遮罩之陣列
 * @example
 *
 * console.log(maskDiagHttpUrl('https://u:pw@a.com:8443/cb/12345?token=abc#frag'))
 * // => 'https://a.com:8443'
 *
 * console.log(maskDiagHttpUrl('https://u:pw@a.com:8443/cb/12345?token=abc#frag', { keepPath: true }))
 * // => 'https://a.com:8443/cb/12345'
 *
 * console.log(maskDiagHttpUrl('data:text/plain,password=x'), maskDiagHttpUrl('not a url'), maskDiagHttpUrl(''), maskDiagHttpUrl(12345))
 * // => 'data:' '(invalid-url)' '' '(number)'
 *
 * console.log(maskDiagHttpUrl(['http://a.com/p?x=1', null, 7]))
 * // => [ 'http://a.com', '', '(number)' ]
 *
 */
function maskDiagHttpUrl(u, opt) {
    //ownPlain與mask皆自帶try(讀取拋錯之opt視為未給、讀取拋錯之值回'(typeof)'), 不另包一層; opt須為一般物件(陣列、函數、類別實例視為未給)
    let keepPath = ownPlain(opt, 'keepPath') === true
    return mask(u, keepPath, 0, { arr: 0 })
}


export default maskDiagHttpUrl
