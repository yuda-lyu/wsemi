import { RE_HOSTPORT } from './_diagCodes.mjs'
import { NONE, tryCall, isObjLike, isProxy, gd, hasOwn, declOf, isIndexKey, ownPlain, kindOf, LIST_FAIL_ITEM, CRED_SCHEME_SRC } from './_diagKit.mjs'
import { platformPath } from './_fsPathAbs.mjs'


//查詢參數中, 參數名稱含下列字樣者其值視為憑證(不含單獨之key: 如checkKeys為布林選項)
const RE_SECRET_QKEY = /pass|pwd|secret|token|credential|user|api[_-]?key/i

//其中屬憑證者(不含只為帳號之user): 只為帳號者其值只列detail(reject不含單獨帳號)
const RE_CRED_QKEY = /pass|pwd|secret|token|credential|api[_-]?key/i


//rejMin, 查詢參數值於reject清單之最短長度: 憑證4字元, 只為帳號者不列
let rejMin = (k) => {
    return RE_CRED_QKEY.test(k) ? 4 : Infinity
}

//憑證前之方案名稱(值為「方案 憑證」者, 如Authorization標頭之值): 開頭之方案與其後之空白; 恰為方案名稱者
const RE_SCHEME = new RegExp(`^(?:${CRED_SCHEME_SRC})\\s+`, 'i')
const RE_SCHEME_ONLY = new RegExp(`^(?:${CRED_SCHEME_SRC})$`, 'i')

//路徑須至少含一個非路徑符號、非空白之字元(如'.'、'./'會吞掉大量無關文字)
const RE_PATH_OK = /[^./\\\s:]/

//磁碟根(含\\?\與\\.\前綴者)與只有磁碟代號者('C:', 正規化為'C:.'): 為該磁碟內一切路徑之前段
const RE_DRIVE_ROOT = /^(?:[\\/]{2}[?.][\\/])?[A-Za-z]:(?:\.|[\\/]*)$/

//Set-Cookie之屬性段(名稱=值, 或只有名稱): 名稱與值之形狀皆合才算, 名稱相同而值為其他形狀者可能是同名之cookie
const RE_COOKIE_ATTR = /^(?:secure|httponly|partitioned|path=(?:\/[^,]*)?|domain=(?:[a-z0-9-]*\.[a-z0-9.-]*|localhost)?|max-age=-?\d+|samesite=(?:lax|strict|none)|priority=(?:low|medium|high)|expires=[a-z]{3,9}, \d{1,2}[ -][a-z]{3}[ -]\d{2,4} \d{1,2}:\d{2}:\d{2} GMT)$/i

//多個Set-Cookie標頭併為一個字串時之分界(如fetch之Headers.get以', '相接): 逗號之後為「名稱=」; Expires之日期內之逗號不合
const RE_COOKIE_JOIN = /,(?=\s*[^\s;,=]+=)/


//str, 原始字串或包裝字串取原始值; 有限數字與bigint以String()收; 其餘null
let str = (v) => {
    if (typeof v === 'string') {
        return v
    }
    if (typeof v === 'number') {
        return Number.isFinite(v) ? String(v) : null
    }
    if (typeof v === 'bigint') {
        return String(v)
    }
    if (isObjLike(v) && !isProxy(v)) {
        for (let f of [String.prototype.valueOf, Number.prototype.valueOf]) {
            let p = tryCall(f, v)
            if (p !== NONE) {
                return str(p)
            }
        }
    }
    return null
}


//isStrNum, 是否為字串或數字(含bigint、NaN與Infinity、包裝之字串與數字)
let isStrNum = (v) => {
    return typeof v === 'bigint' || [String.prototype.valueOf, Number.prototype.valueOf].some((f) => tryCall(f, v) !== NONE)
}


//UNREAD, 來源無法讀取(來源物件為可偵測之Proxy、鍵為存取器、讀取拋錯)
const UNREAD = Symbol('unread')


//listAt, 來源值轉[索引, 字串]之陣列: 單值為索引0; 陣列以索引鍵讀自有資料屬性(依索引遞增, 不執行getter; 全部列入, 不截斷: 來源為套件宣告, 少列即漏遮),
//轉不成字串之項與空洞略過但其餘項保留原索引(帳密依原索引成對); 無法讀取者(UNREAD、可偵測之Proxy〔含陣列之項〕、存取器之項)與型別不合之單值(不是字串、數字、陣列、undefined、null)拋錯, 由呼叫端標記結果為無法使用(fail-closed)
let listAt = (v) => {
    if (v === UNREAD || isProxy(v)) {
        throw new Error('unreadable source')
    }
    if (Array.isArray(v)) {
        let r = []
        for (let k of Reflect.ownKeys(v)) {
            if (!isIndexKey(k)) {
                continue
            }
            let d = gd(v, k)
            if (d === undefined) {
                continue
            }
            if (!hasOwn(d, 'value') || isProxy(d.value)) {
                throw new Error('unreadable source')
            }
            let s = str(d.value)
            if (s !== null) {
                r.push([Number(k), s])
            }
        }
        return r
    }
    if (v !== undefined && v !== null && !isStrNum(v)) {
        throw new Error('unusable source') //給了而不是字串、數字或陣列(如{ values: { a: '…' } }、函數、布林): 不可靜默成為沒有該項秘密
    }
    let s = str(v)
    return s === null ? [] : [[0, s]]
}


//readSrc, 讀來源物件之鍵(自有或繼承之資料屬性, 不執行getter): 未宣告(來源非物件、原型鏈至Object.prototype皆無此鍵)為undefined;
//無法讀取(來源或其原型為可偵測之Proxy、鍵為存取器〔含類別原型上之getter〕、讀取拋錯)為UNREAD
let readSrc = (src, k) => {
    try {
        if (!isObjLike(src)) {
            return undefined
        }
        let v = declOf(src, k)
        return v === NONE ? undefined : v
    }
    catch (err) {
        return UNREAD
    }
}


//SRC_KEYS, 來源物件之已知鍵
const SRC_KEYS = ['urls', 'conns', 'username', 'password', 'paths', 'values', 'cookies']


//isSrcObj, 來源是否為可讀其已知鍵之物件: undefined與null為未給; 陣列、函數、原始值、包裝物件、Date、Map、Set、Error等(直接給秘密本身或清單之誤用)不是, 由呼叫端標記為無法使用(否則靜默成為沒有秘密);
//Proxy由各鍵之讀取判為無法讀取; 不可辨識種類者(如帶toStringTag之類別實例)有任一已知鍵且其值不是函數即是: URLSearchParams、Headers、FormData原型上之values為方法, 不是秘密清單
let isSrcObj = (src) => {
    if (src === undefined || src === null) {
        return true
    }
    if (typeof src !== 'object') {
        return false
    }
    try {
        let kind = kindOf(src)
        if (kind === 'object' || kind === 'proxy') {
            return true
        }
        return (kind === 'opaque' || kind === 'masked') && SRC_KEYS.some((k) => {
            let v = declOf(src, k)
            return v !== NONE && typeof v !== 'function'
        })
    }
    catch (err) {
        return false
    }
}


//hasOtherKey, 來源物件是否有已知鍵以外之自有可列舉鍵且其值不是undefined、null(存取器不執行, 視為有值): 供diag.with(其來源只為秘密而給, 多出之鍵即寫錯鍵名之秘密, 如{ token: '…' }); getDiagSecrets本身不用, 整個設定物件亦可作為來源
//  不是來源物件者(陣列、二進位、字串等)由getDiagSecrets標記為無法使用, 不列舉其鍵(大型Buffer之鍵數即位元組數); 可偵測之Proxy不觸發其陷阱, 視為有; 讀取拋錯者拋出, 由呼叫端fail-closed
let hasOtherKey = (src) => {
    if (!isObjLike(src) || !isSrcObj(src)) {
        return false
    }
    if (isProxy(src)) {
        return true
    }
    return Reflect.ownKeys(src).some((k) => {
        let d = gd(src, k)
        return !SRC_KEYS.includes(k) && d !== undefined && d.enumerable && !(hasOwn(d, 'value') && (d.value === undefined || d.value === null))
    })
}


//tryDo, 執行轉換, 失敗回null
let tryDo = (fn, s) => {
    try {
        return fn(s)
    }
    catch (err) {
        return null
    }
}


//lenientDecode, 寬鬆百分比解碼: 只解碼合法之%XX序列, 其餘(含不完整之%)照留
let lenientDecode = (s) => {
    return s.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
        try {
            return decodeURIComponent(m)
        }
        catch (err) {
            //連續之%XX中混有不合法之位元組(如%21%FF): 由左而右取可解碼之最長段(UTF-8至多4位元組), 不合法者原樣保留
            let ts = m.match(/%[0-9A-Fa-f]{2}/g)
            let r = ''
            let i = 0
            while (i < ts.length) {
                let ok = false
                for (let j = Math.min(i + 4, ts.length); j > i; j--) {
                    try {
                        r += decodeURIComponent(ts.slice(i, j).join(''))
                        i = j
                        ok = true
                        break
                    }
                    catch (err2) {
                        //試較短之段
                    }
                }
                if (!ok) {
                    r += ts[i]
                    i++
                }
            }
            return r
        }
    })
}


//escInspect, Node錯誤訊息(util.inspect)之字串回顯形式: 反斜線加倍、控制字元跳脫; quote為true者單引號亦跳脫
let escInspect = (s, quote) => {
    let m = { '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r' }
    let r = s.replace(/\\/g, '\\\\')
    if (quote) {
        r = r.replace(/'/g, '\\\'')
    }
    // eslint-disable-next-line no-control-regex
    return r.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => m[c] || `\\x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
}


//b64, UTF-8位元組之base64(Basic認證之帳號:密碼形式)
let b64 = (s) => {
    let bs = new TextEncoder().encode(s)
    let t = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    let r = ''
    for (let i = 0; i < bs.length; i += 3) {
        let n = (bs[i] << 16) | ((bs[i + 1] || 0) << 8) | (bs[i + 2] || 0)
        r += t[(n >> 18) & 63] + t[(n >> 12) & 63] + (i + 1 < bs.length ? t[(n >> 6) & 63] : '=') + (i + 2 < bs.length ? t[n & 63] : '=')
    }
    return r
}


//variantsOf, 一個秘密之各種輸出形式: 原樣、百分比解碼(嚴格與寬鬆)後, 各取原樣、單引號加倍(SQL)、JSON跳脫、反斜線跳脫(mysql)、util.inspect跳脫、
//encodeURIComponent、RFC 3986嚴格編碼、表單編碼(+)、WHATWG表單編碼(URLSearchParams: ~、!、(、)、單引號亦編碼, *不編碼, 空白為+)、空白為%20; 百分比編碼之十六進位大小寫於比對時不分(見maskDiagText), 不另展開; 孤立代理碼元之編碼錯誤略過
let variantsOf = (s) => {
    let bases = [s]
    for (let d of [tryDo(decodeURIComponent, s), lenientDecode(s)]) {
        if (typeof d === 'string' && bases.indexOf(d) < 0) {
            bases.push(d)
        }
    }
    let all = []
    for (let b of bases) {
        all.push(b, b.replace(/'/g, '\'\''), JSON.stringify(b).slice(1, -1), b.replace(/\\/g, '\\\\').replace(/'/g, '\\\''), escInspect(b, true), escInspect(b, false), b.split(' ').join('%20'))
        let enc = tryDo(encodeURIComponent, b)
        if (enc !== null) {
            all.push(enc, enc.replace(/[!'()*]/g, (m) => `%${m.charCodeAt(0).toString(16).toUpperCase()}`), enc.replace(/%20/g, '+'))
        }
        let form = tryDo((x) => new URLSearchParams([['', x]]).toString().slice(1), b) //無URLSearchParams之環境略過
        if (form !== null) {
            all.push(form)
        }
    }
    return all
}


//pathVariants, 路徑之字串變體: 正反斜線互換、Windows磁碟機代號大小寫、UNC兩式
let pathVariants = (s) => {
    let bases = [s, s.replace(/\\/g, '/'), s.replace(/\//g, '\\')]
    for (let b of bases.slice()) {
        if (/^[A-Za-z]:/.test(b)) {
            let c = b[0]
            bases.push((c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()) + b.slice(1))
        }
        if (b.startsWith('\\\\') && !b.startsWith('\\\\?\\')) {
            bases.push(`UNC${b.slice(1)}`, `\\\\?\\UNC${b.slice(1)}`)
        }
    }
    let r = []
    for (let b of bases) {
        r.push(b, JSON.stringify(b).slice(1, -1), escInspect(b, true), escInspect(b, false))
        for (let f of [encodeURI, encodeURIComponent]) {
            let e = tryDo(f, b)
            if (e !== null) {
                r.push(e)
            }
        }
    }
    return r
}


//fileUrlForms, 路徑於file:網址內之寫法中與encodeURI(見pathVariants)不同者(不含開頭之file:///): #與?編碼(兩者於網址為分界), ~編碼者(pathToFileURL, Node 26.15實測), [、]、|不編碼者(URL解析器); 網路路徑去除'\\?\UNC\'前綴, 並含主機名為小寫者(URL解析器)
let fileUrlForms = (s) => {
    let u = s.replace(/\\/g, '/')
    let e = tryDo(encodeURI, u)
    if (e === null) {
        return []
    }
    let net = u.replace(/^\/\/\?\/UNC\//i, '//')
    let low = net.replace(/^\/\/[^/?]+(?=\/)/, (host) => host.toLowerCase())
    return [u, net, low].flatMap((x) => {
        let f = encodeURI(x).replace(/[#?]/g, (c) => encodeURIComponent(c))
        return [f, f.replace(/~/g, '%7E'), f.replace(/%5B/g, '[').replace(/%5D/g, ']').replace(/%7C/g, '|')]
    }).filter((x) => x !== e)
}


//expandPath, opt.expandPaths為true時一條路徑之各種形式: 原樣、正規化、絕對路徑, 與其各自去除尾端分隔字元者; 取不到path模組者(瀏覽器)只有原樣
//不列磁碟根; 相對路徑之絕對路徑為工作目錄或其上層者(如'.'、'../')亦不列: 皆為大量無關路徑之前段
let expandPath = (p) => {
    if (p.trim() === '') {
        return []
    }
    let forms = [p]
    let pm = platformPath()
    if (pm !== null) {
        forms.push(tryDo((x) => pm.normalize(x), p), tryDo((x) => {
            let abs = pm.resolve(x)
            let rel = pm.relative(abs, pm.resolve('.'))
            let aboveCwd = !pm.isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel)
            return aboveCwd && !pm.isAbsolute(x) ? null : abs
        }, p))
    }
    let r = []
    for (let x of forms) {
        if (x !== null && !RE_DRIVE_ROOT.test(x)) {
            let n = x.length
            while (n > 0 && (x[n - 1] === '/' || x[n - 1] === '\\')) {
                n--
            }
            r.push(x, x.slice(0, n))
        }
    }
    return r.filter((x) => x.length >= 3 && RE_PATH_OK.test(x)).flatMap((x) => [x, ...fileUrlForms(x)]) //先以編碼前之長度判定: 單一字元編碼後即有3字元(如'~'得'%7E')
}


//addCookie, 一個Cookie或Set-Cookie標頭字串: 整串, 與各組之值(首個=之後, 去前後空白與前後引號; 無=者整段), 值以方案名稱開頭者(如Bearer%20…, 同addValue)另列其後之憑證; 值為true、false、null者與Set-Cookie之屬性段不列
let addCookie = (s, add) => {
    let put = (x) => {
        let n = lenientDecode(x).length //以解碼後之長度計: 單一之空白、/等會以%20、%2F列入, 遮去文字內全部之該編碼
        add(x, n >= 3 ? 3 : Infinity, n >= 4 ? 4 : Infinity)
    }
    put(s)
    put(s.trim())
    let valueOf = (x) => x.slice(x.indexOf('=') + 1).trim().replace(/^"|"$/g, '')
    let isAttr = (x) => {
        let i = x.indexOf('=')
        return RE_COOKIE_ATTR.test(i < 0 ? x.trim() : `${x.slice(0, i).trim()}=${valueOf(x)}`)
    }
    s.split(';').forEach((seg, i) => {
        let parts = seg.split(RE_COOKIE_JOIN)
        let whole = parts.length > 1 ? [seg] : [] //值本身可含逗號, 未切分者亦列
        if (i > 0 && isAttr(parts[0])) {
            parts.shift()
        }
        for (let x of [...parts, ...whole]) {
            let v = valueOf(x)
            let t = lenientDecode(v).replace(RE_SCHEME, '')
            if (!/^(?:true|false|null)$/i.test(v)) {
                put(v)
                put(RE_SCHEME_ONLY.test(t) ? '' : t)
            }
        }
    })
}


//addQuery, 查詢參數值之各形式(原樣、+視為空白、寬鬆解碼、以;分段之各段)
let addQuery = (add, v, minDetail, minReject) => {
    let forms = [v, v.replace(/\+/g, ' ')]
    if (v.indexOf(';') >= 0) {
        forms.push(...v.split(';'))
    }
    for (let x of forms) {
        add(x, minDetail, minReject)
        add(lenientDecode(x), minDetail, minReject)
    }
}


//addInfo, 帳密段(帳號:密碼)之秘密: 並列形式、密碼、帳號:密碼之base64(有密碼者)與單獨帳號; 回傳帳號
let addInfo = (info, add) => {
    let ci = info.indexOf(':')
    if (ci >= 0 && ci < info.length - 1) {
        //有密碼部分才列並列形式(帳號:之空密碼形式屬單獨帳號, reject不列)
        add(info, 1, 1) //帳號:密碼並列形式
        add(info.slice(ci + 1), 1, 4) //密碼(變體含解碼形式): detail不設下限, reject至少4字元
        let dec = (x) => {
            let d = tryDo(decodeURIComponent, x)
            return d === null ? x : d
        }
        let b = tryDo(b64, `${dec(info.slice(0, ci))}:${dec(info.slice(ci + 1))}`)
        if (b !== null) {
            add(b, 1, 1)
        }
    }
    let user = ci >= 0 ? info.slice(0, ci) : info
    add(user, 3, Infinity) //單獨帳號: detail至少3字元, reject不列
    return user
}


//RE_URL_HEAD, 網址之首段(前置空白與C0控制字元、協定、斜線與反斜線; 其間之tab、CR、LF一併略過), 其後為帳密段與主機
// eslint-disable-next-line no-control-regex
const RE_URL_HEAD = /^[\u0000- ]*(?:[A-Za-z][A-Za-z0-9+.\t\n\r-]*:)?[/\\\t\n\r]*/

//RE_HTTP_HEAD, 以http:或https:起首者(前可有空白與C0控制字元): 供無法解析之網址判定其為http(s)
// eslint-disable-next-line no-control-regex
const RE_HTTP_HEAD = /^[\u0000- ]*https?:/i


//addWritten, 帳密段之原字面(含tab、CR、LF): URL解析器讀取前剔除此類字元, 但錯誤值內之config.url等仍可為原字面(解析器另容許反斜線、省略斜線之寫法);
//帳密段含此類字元者, 原字面與剔除後(實際送出者)兩種寫法各依addInfo衍生; 帳密段之範圍取聯集(只會多遮): 至首個/?#、至首個/\?#(特殊協定之反斜線同斜線)、不設終點(密碼內含未編碼之/?#)
let addWritten = (u, add) => {
    let rest = u.slice(RE_URL_HEAD.exec(u)[0].length)
    for (let auth of [rest.split(/[/?#]/)[0], rest.split(/[/\\?#]/)[0], rest]) {
        let at = auth.lastIndexOf('@')
        let info = at >= 0 ? auth.slice(0, at) : ''
        let sent = info.replace(/[\t\n\r]/g, '')
        if (sent !== info) {
            addInfo(info, add)
            addInfo(sent, add)
        }
    }
}


//addAllQuery, opt.queryValues為'all'時: 網址之每個查詢值皆視為秘密(兩份清單皆列, reject至少4字元), 衍生形式同名稱屬憑證者(addQuery), 值為true、false、null者不列;
//另取URL解析後之查詢字串(空白、引號、非ASCII等之百分比編碼形, 即請求實際送出者); 相對網址以虛擬主機解析
let addAllQuery = (u, add) => {
    let o = typeof URL === 'function' ? tryDo((x) => new URL(x, 'http://wsemi.invalid'), u) : null
    for (let s of [u, o === null ? '' : o.search]) {
        let qi = s.indexOf('?')
        if (qi < 0) {
            continue
        }
        for (let part of s.slice(qi + 1).split('#')[0].split('&')) {
            let v = part.slice(part.indexOf('=') + 1) //無=者整段
            if (!/^(?:true|false|null)$/i.test(v)) {
                addQuery(add, v, 3, 4)
            }
        }
    }
}


//addValue, opt之values之一項: 原樣; 另列去頭尾空白者與再去開頭之方案名稱者(如'Bearer sk-1'之sk-1, 輸出中常只有憑證本身), 與原樣不同才列(detail至少3字元、reject至少4字元, 同查詢參數);
//所得恰為方案名稱者不列(如'Bearer '、'Bearer token'), 否則文字內之該字皆被遮
let addValue = (v, add) => {
    add(v, 1, 4)
    let t = v.trim()
    for (let x of [t, t.replace(RE_SCHEME, '')]) {
        if (x !== v && !RE_SCHEME_ONLY.test(x)) {
            add(x, 3, 4)
        }
    }
}


//isReversed, 帳密段本身形如主機:埠且帳號部分形如主機(含.、localhost或[IPv6]), 疑為反向筆誤(主機:埠@帳號:密碼); 一般帳號配短數字密碼(admin:1234@host)不判
let isReversed = (info, user) => {
    return info.indexOf(':') >= 0 && RE_HOSTPORT.test(info) && /\.|^localhost$|^\[/i.test(user)
}


//addNamedQuery, 查詢參數名稱屬憑證或帳號者之值
let addNamedQuery = (u, add) => {
    let qi = u.indexOf('?')
    if (qi >= 0) {
        let q = u.slice(qi + 1).split('#')[0]
        let qUser = null
        let qPass = null
        for (let part of q.split('&')) {
            let ei = part.indexOf('=')
            let k = lenientDecode((ei >= 0 ? part.slice(0, ei) : part).replace(/\+/g, ' '))
            if (ei < 0) {
                if (RE_SECRET_QKEY.test(k)) {
                    add(part, 3, rejMin(k)) //無=之秘密參數整段
                }
                continue
            }
            let v = part.slice(ei + 1)
            if (/^(?:true|false|null)$/i.test(v)) {
                continue
            }
            if (RE_SECRET_QKEY.test(k)) {
                addQuery(add, v, 3, rejMin(k))
                //查詢參數之帳號與密碼(各取首個), 供並列形式與其base64
                let dv = lenientDecode(v.replace(/\+/g, ' '))
                if (/pass|pwd/i.test(k)) {
                    qPass = qPass === null ? dv : qPass
                }
                else if (/user/i.test(k) && !RE_CRED_QKEY.test(k)) {
                    qUser = qUser === null ? dv : qUser
                }
            }
            else if (k.toLowerCase() === 'authmechanismproperties') {
                //SERVICE_NAME:x,AWS_SESSION_TOKEN:y 形式: 僅名稱含秘密字樣之屬性值
                for (let item of lenientDecode(v.replace(/\+/g, ' ')).split(',')) {
                    let ii = item.indexOf(':')
                    if (ii > 0 && RE_SECRET_QKEY.test(item.slice(0, ii))) {
                        addQuery(add, item.slice(ii + 1), 3, rejMin(item.slice(0, ii)))
                    }
                }
            }
        }
        if (qUser !== null && qPass !== null && qPass !== '') {
            let pair = `${qUser}:${qPass}`
            add(pair, 1, 1)
            let b = tryDo(b64, pair)
            if (b !== null) {
                add(b, 1, 1)
            }
        }
    }
}


//fromHttpUrl, opt.keepHttpHost為true時http(s)網址之秘密, 回傳是否已處理(false者照fromUrl): 主機(含埠)、路徑與整串皆不列, 只列帳密、名稱屬憑證或帳號之查詢值, 與自?或#起至結尾之整段(原字面與解析後; 查詢參數名稱無從判斷或值過短者, 於整個網址被輸出時仍遮到)
//以URL解析器之結果為準: 路徑與查詢內之@(如/@scope/pkg)不是帳密段; 無法解析而含@者、疑為反向筆誤者照fromUrl(fail-closed)
let fromHttpUrl = (u, add) => {
    let o = typeof URL === 'function' ? tryDo((x) => new URL(x), u) : null
    if (o === null ? !RE_HTTP_HEAD.test(u) || u.indexOf('@') >= 0 : o.protocol !== 'http:' && o.protocol !== 'https:') {
        return false
    }
    let auth = u.slice(RE_URL_HEAD.exec(u)[0].length).split(/[/\\?#]/)[0]
    let at = auth.lastIndexOf('@')
    let infos = at >= 0 ? [auth.slice(0, at), auth.slice(0, at).replace(/[\t\n\r]/g, '')] : [] //原字面, 與解析器剔除tab、CR、LF後之實際送出者(同addWritten)
    if (o !== null && (o.username !== '' || o.password !== '')) {
        infos.push(o.password !== '' ? `${o.username}:${o.password}` : o.username)
    }
    if (infos.some((x) => isReversed(x, x.split(':')[0]))) {
        return false
    }
    for (let x of new Set(infos)) {
        addInfo(x, add)
    }
    addNamedQuery(u, add)
    let ti = u.search(/[?#]/)
    for (let t of [ti >= 0 ? u.slice(ti) : '', o === null ? '' : `${o.search}${o.hash}`]) {
        add(t, 3, 4)
    }
    return true
}


//fromUrl, 連線字串之秘密(add(s, detail最短長度, reject最短長度), 最短長度為Infinity者不列入該清單)
let fromUrl = (u, add) => {
    add(u, 1, 1) //整串
    let i = u.indexOf('://')
    let rest = i >= 0 ? u.slice(i + 3) : u
    let end = rest.search(/[/?#]/)
    let authority = end >= 0 ? rest.slice(0, end) : rest

    //帳密段: 嚴格(權限段內最後一個@)與寬鬆(整串最後一個@)兩種解析之聯集
    let parses = []
    let at1 = authority.lastIndexOf('@')
    parses.push({ info: at1 >= 0 ? authority.slice(0, at1) : null, hostPart: at1 >= 0 ? authority.slice(at1 + 1) : authority })
    let at2 = rest.lastIndexOf('@')
    if (at2 >= 0 && at2 !== at1) {
        parses.push({ info: rest.slice(0, at2), hostPart: rest.slice(at2 + 1).split(/[/?#]/)[0] })
    }
    let users = new Set() //解析所得之帳號(畸形網址之片段等於帳號者不列入reject)
    for (let { info, hostPart } of parses) {
        let reversed = false
        if (info !== null) {
            let user = addInfo(info, add)
            users.add(user)
            users.add(lenientDecode(user)) //百分比編碼之帳號亦以解碼形比對畸形片段
            reversed = isReversed(info, user)
        }
        //主機項: 無@時全部、有@時不合主機樣式者、疑為反向筆誤時全部(含埠), 皆視為憑證
        for (let h of hostPart.split(',')) {
            if (h === '') {
                continue
            }
            if (info === null || !RE_HOSTPORT.test(h) || reversed) {
                add(h, 3, 3)
                if (reversed) {
                    let ci = h.lastIndexOf(':')
                    if (ci >= 0) {
                        add(h.slice(ci + 1), 3, 4)
                    }
                }
            }
        }
    }

    //畸形網址(權限段之後仍有@): 以@ / : ? #分段之各片段(至少3字元)
    if (end >= 0 && rest.indexOf('@', end) >= 0) {
        for (let tok of rest.split(/[@/:?#]/)) {
            add(tok, 3, users.has(tok) || users.has(lenientDecode(tok)) ? Infinity : 3)
        }
    }

    //查詢參數
    addNamedQuery(u, add)

    //WHATWG URL解析所得之帳號與密碼(編碼形式)
    if (typeof URL === 'function') {
        for (let cs of [u, u.replace('@/', '@___DUMMY___/')]) {
            let o = tryDo((x) => new URL(x, 'postgres://base'), cs)
            if (o !== null) {
                addInfo(o.password !== '' ? `${o.username}:${o.password}` : o.username, add) //解析所得之帳號與密碼其:皆已編碼, 可再依:切分
                break
            }
        }
    }
}


/**
 * 由套件宣告之秘密來源導出兩份遮罩清單：detail(診斷輸出用)與reject(對外錯誤值用)，供getDiag、maskDiagText、maskDiagCopy、maskDiagErr使用
 *
 * 規則見sgud/rule/rulebook_diag.md之R-DIAG-01(跨套件規格為主控dspec〈診斷輸出與遮罩〉)。來源皆可省略，值為字串、包裝字串或其陣列(帳密亦收有限數字與bigint)：
 *
 * urls: 連線字串之整串、帳密段(嚴格與寬鬆兩種解析)、帳號:密碼並列形式與其base64(Basic認證)、密碼、帳號、無@時權限段整段與有@時不合主機:埠樣式之主機項(反向筆誤)、畸形網址之片段、
 * 查詢參數名稱含pass/pwd/secret/token/credential/user/api-key者之值(原樣、+視為空白、寬鬆解碼、以;分段；值為true/false/null不列)、查詢之帳號與密碼(各取首個)之並列形式與其base64、authMechanismProperties內之秘密屬性值、WHATWG URL解析所得之帳密(省略斜線、以反斜線代斜線之寫法亦可取得；有密碼者才列並列形式與其base64)；
 * 帳號只列detail(含畸形網址片段等於帳號或其解碼形者)；帳號之後為空密碼(帳號:@)者不列並列形式
 *
 * 帳密段含tab、CR、LF者: URL解析器讀取前剔除此類字元(請求仍照常送出)，但錯誤值內之config.url等仍可為原字面，故原字面與剔除後兩種寫法之密碼、帳號:密碼與其base64皆列(含反斜線、省略斜線等解析器容許之寫法)
 *
 * 查詢參數值依名稱判斷(opt.queryValues預設'named')。簽章網址(sig、s、k等)、一次性下載碼等名稱無從判斷者給'all': urls(與conns之連線字串)之每個查詢值皆視為秘密，
 * 衍生形式同上，另取URL解析後(請求實際送出)之編碼形，兩份清單皆列(reject至少4字元)，值為true、false、null者不列；'named'以外之其他值、非一般物件之opt、存取器皆視為'named'(任何輸入皆不拋錯)
 *
 * opt.keepHttpHost為true時，urls(與conns)中之http、https網址不列主機(含埠)、路徑與整串，遮罩後仍可看出是哪個主機與檔案(供錯誤訊息)：只列帳密各形、查詢值(取法依opt.queryValues)，與自?或#起至結尾之整段(故名稱無從判斷之查詢值於整個網址被輸出時仍遮到)。
 * 以URL規範之解析結果為準(路徑、查詢內之@不視為帳密段)；無法解析而含@者、帳密段形如主機:埠者(反向筆誤)照未給此選項處理。其他協定之連線字串不受影響；須恰為true才生效，讀法同queryValues
 *
 * username、password(單值或陣列，各項皆列): 帳號、密碼、帳號:密碼與其base64(依原索引成對〔空洞與轉不成字串之項不使其後之項錯位〕，一方只有一項者與另一方之每一項成對；密碼為空者不列)；paths: 儲存路徑(由套件以path模組算好之原樣、正規化、絕對、暫存檔路徑)，本函數只加正反斜線、磁碟機代號大小寫、UNC兩式等字串變體，全為路徑符號者不收；由本函數推導正規化與絕對路徑者見opt.expandPaths)；values: 原樣(如權杖)，另列去頭尾空白者與再去開頭之方案名稱(Bearer、Basic、Digest、Negotiate、Token，不分大小寫)者(detail至少3字元、reject至少4字元；所得恰為方案名稱者不列)；
 * conns: 連線位址(ORM等之設定可為連線字串或檔案型資料庫之位置者)，各項依其字串(包裝字串解包)分類：含'://'或'@'者為連線字串，同urls(帳密為憑證，兩份清單皆列)，其餘為儲存路徑，同paths(只列detail，對外錯誤值不遮儲存路徑，dspec Q3)；
 * 與套件自行分類後分別給urls、paths之結果相同(取代各套件各寫一份之分類，如w-serv-orm之getUrlSecrets)
 *
 * cookies: Cookie或Set-Cookie標頭之字串，或其陣列(各項為一個標頭字串)。列整串，與以;分段之各組之值：取首個=之後(值本身可含=)、去前後空白與前後之引號(引號內之值於原字面內亦遮到)，無=者取整段；百分比編碼之值其解碼形亦列(同其他秘密)，值以方案名稱開頭者(如Bearer%20…)另列其後之憑證；兩份清單皆列(detail至少3字元、reject至少4字元，以百分比解碼後之長度計；過短之值如1、zh會遮去大量無關文字)，值為true、false、null者不列，cookie之名稱不遮；
 * Set-Cookie之屬性段(Path、Domain、Expires、Max-Age、SameSite、Priority、Secure、HttpOnly、Partitioned，不分大小寫)不列，須不是首段，且值合於該屬性之形狀(Path以/開頭、Domain含.或為localhost、Expires為HTTP日期、Max-Age為整數)才視為屬性，名稱相同而形狀不合者視為同名之cookie而照列；多個Set-Cookie併為一個字串者(如fetch之Headers.get以逗號相接)於「逗號後接名稱=」處另行分段；
 * 物件(如{ 名稱: 值 })與含物件之陣列(如瀏覽器工具之[{ name, value }])不收，同其他鍵給了無法使用之值而fail-closed(見下)
 *
 * opt.expandPaths為true時，路徑類之秘密(paths，與conns內不含'://'與'@'者)各由本函數推導：原樣、path.normalize、path.resolve(依呼叫當時之工作目錄)三者與其各自去除尾端分隔字元者，再各取上述之字串變體(正反斜線、JSON跳脫、磁碟機代號大小寫、UNC兩式、URL編碼)與file:網址之編碼(#、?、~編碼者，與[、]、|不編碼者；網路路徑之主機名含小寫者)，套件不須自行以path模組計算；連線字串不推導；仍只列detail。
 * 不列者：空白字串、磁碟根(如C:\\，含直接給予者)、少於3字元或全為路徑符號者，與相對路徑之絕對路徑恰為工作目錄或其上層者(如'.'、'../'；其為大量無關路徑之前段)。取不到Node之path模組者(瀏覽器)只推導原樣去除尾端分隔字元者與file:網址之編碼；不查磁碟，故連結之實際路徑、8.3短檔名不列；相對路徑經正規化者可為單一名稱(如'./data'得data)，文字內之該字皆遮。
 * 須恰為true才生效，讀法同queryValues，未給與其他值者不推導
 *
 * 每個秘密另取各種輸出形式：百分比解碼(嚴格與寬鬆)、單引號加倍、JSON跳脫、反斜線跳脫、util.inspect跳脫、URL編碼(RFC 3986嚴格、表單編碼、URLSearchParams之編碼)、空白為%20
 *
 * detail清單含全部來源(密碼不設長度下限、單獨帳號至少3字元、路徑)；reject清單只含憑證(網址整串、帳號:密碼各形、密碼與查詢秘密值至少4字元、畸形網址片段、權杖)，不含單獨帳號與儲存路徑
 *
 * 可傳入整個設定物件(如含host、port等其他鍵之連線設定)，只讀所列之鍵，其餘之鍵不影響結果；所列之鍵皆未給者為沒有秘密
 *
 * 兩份清單皆去重、長者在前、凍結；任何輸入皆不拋錯；不執行使用端程式(來源物件之鍵讀自有或繼承〔至Object.prototype止〕之資料屬性，陣列只讀自有資料屬性)；
 * 來源無法讀取(來源物件、其原型、其值或陣列之項為可偵測之Proxy、鍵〔含類別原型上之getter〕或陣列項為存取器、讀取拋錯)，或所列之鍵給了而其值不是字串、數字(含包裝者)、陣列、undefined、null(如{ values: { a: '…' } }、布林、函數；繼承自類別原型之同名方法亦屬之)，或src給了而不是帶上列鍵之物件(陣列、字串、數字、布林、函數、包裝物件、Date、Map、Set、Error、URLSearchParams、Headers、FormData等，如誤把秘密清單直接當成src)時其餘來源照列，但detail、reject兩陣列之最末皆另含一項失敗標記字串，
 * maskDiagText、maskDiagCopy、maskDiagErr與getDiag取用(傳結果物件、其展開或複製〔structuredClone、JSON往返、[...ss.detail]〕之副本、單獨傳detail/reject陣列、或由另一份載入之wsemi取用)時fail-closed(少列即漏遮)
 *
 * 已知限制: src為物件而鍵名不是上列各鍵(如{ token: '…' })者，視為沒有該項秘密而不遮蔽，亦無訊息(getDiag之diag.with則視為無法使用)；陣列內不是字串或數字之元素(如{ values: [{ a: '…' }] })略過而不遮蔽，亦無訊息；reject清單之短密碼(少於4字元)不遮；過短之帳號(少於3字元)單獨出現時不遮(其與密碼並列之形式仍遮)；以filter等方式自陣列移除失敗標記字串者不再fail-closed；失敗標記字串('\u0000[wsemi:diag-list-incomplete]\u0000')為保留字樣，合法清單含之者亦視為無法使用(只會多遮，依D4取fail-closed之方向)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getDiagSecrets.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [src={}] 輸入秘密來源物件(鍵為下列各項；秘密清單須置於values等鍵內，不可直接給陣列或字串)，undefined與null視為未給(沒有秘密)，預設{}
 * @param {String|Array} [src.urls] 輸入連線字串或其陣列
 * @param {String|Number|Array} [src.username] 輸入帳號或其陣列
 * @param {String|Number|Array} [src.password] 輸入密碼或其陣列
 * @param {String|Array} [src.paths] 輸入儲存路徑或其陣列
 * @param {String|Array} [src.values] 輸入其他秘密值(如權杖)或其陣列
 * @param {String|Array} [src.conns] 輸入連線位址(連線字串或檔案型資料庫之位置，依內容自動分類為urls或paths)或其陣列
 * @param {String|Array} [src.cookies] 輸入Cookie或Set-Cookie標頭字串或其陣列
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.queryValues='named'] 輸入網址查詢參數值之取法，'named'為名稱屬憑證或帳號者之值、'all'為每個值，預設'named'
 * @param {Boolean} [opt.keepHttpHost=false] 輸入http、https網址之主機(含埠)、路徑與不含查詢之整串是否不列入清單布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.expandPaths=false] 輸入路徑類之秘密是否一併推導正規化、絕對路徑、去除尾端分隔字元與file:網址等寫法布林值，須恰為true才生效，預設false
 * @returns {Object} 回傳秘密清單物件{ detail, reject }，兩者皆為凍結之字串陣列(長者在前；來源無法讀取時最末另含失敗標記字串)
 * @example
 *
 * let ss = getDiagSecrets({ urls: ['postgres://dbuser:pw1234@db.example.com:5432/app'] })
 * console.log(ss.detail.includes('pw1234'), ss.reject.includes('pw1234'))
 * // => true true
 * console.log(ss.detail.includes('dbuser'), ss.reject.includes('dbuser'))
 * // => true false
 *
 * let ss2 = getDiagSecrets({ password: 12345, paths: ['C:\\data\\db01'] })
 * console.log(ss2.detail.includes('12345'), ss2.detail.includes('c:\\data\\db01'), ss2.reject.includes('C:\\data\\db01'))
 * // => true true false
 *
 * let ss3 = getDiagSecrets({ conns: ['mongodb://u1:pw5678@h:27017/db', 'C:\\data\\db02'] })
 * console.log(ss3.reject.includes('pw5678'), ss3.detail.includes('C:\\data\\db02'), ss3.reject.includes('C:\\data\\db02'))
 * // => true true false
 *
 * let u4 = 'https://h.example/a.bin?sig=Zx81qLm&page=2'
 * let ss4 = getDiagSecrets({ urls: [u4] })
 * let ss5 = getDiagSecrets({ urls: [u4] }, { queryValues: 'all' })
 * console.log(ss4.reject.includes('Zx81qLm'), ss5.reject.includes('Zx81qLm'), ss5.reject.includes('2'))
 * // => false true false
 *
 * let ss6 = getDiagSecrets({ urls: ['https://u1:pw5678@h.example:8443/a.bin?k=Zx81qLm'] }, { queryValues: 'all', keepHttpHost: true })
 * console.log(maskDiagText('GET https://u1:pw5678@h.example:8443/a.bin?k=Zx81qLm refused by h.example:8443', ss6))
 * // => 'GET https://***@h.example:8443/a.bin*** refused by h.example:8443'
 *
 * let s7 = 'C:/data/a1/../s'
 * console.log(maskDiagText('lock C:\\data\\s\\LOCK', getDiagSecrets({ paths: [s7] })))
 * // => 'lock C:\\data\\s\\LOCK'
 * console.log(maskDiagText('lock C:\\data\\s\\LOCK', getDiagSecrets({ paths: [s7] }, { expandPaths: true })))
 * // => 'lock ***\\LOCK'
 *
 * let ss8 = getDiagSecrets({ cookies: 'sid="Zx81qLm"; lang=zh; Path=/app' })
 * console.log(maskDiagText('bad value Zx81qLm for sid at /app, lang zh', ss8))
 * // => 'bad value *** for sid at /app, lang zh'
 *
 */
function getDiagSecrets(src, opt = {}) {
    let detail = new Set()
    let reject = new Set()

    //allQuery, opt只讀一般物件之自有資料屬性(不執行getter; Proxy不讀); 非'all'者同未給
    let allQuery = !isProxy(opt) && ownPlain(opt, 'queryValues') === 'all'

    //keepHost, 讀法同上, 須恰為true
    let keepHost = !isProxy(opt) && ownPlain(opt, 'keepHttpHost') === true

    //expand, 讀法同上, 須恰為true
    let expand = !isProxy(opt) && ownPlain(opt, 'expandPaths') === true

    //add, 加入一個基底(含全部變體); minDetail、minReject為各清單之最短長度(Infinity為不列入)
    let add = (s, minDetail, minReject) => {
        if (typeof s !== 'string' || s === '') {
            return
        }
        for (let v of variantsOf(s)) {
            if (typeof v !== 'string' || v === '') {
                continue
            }
            if (v.length >= minDetail) {
                detail.add(v)
            }
            if (v.length >= minReject) {
                reject.add(v)
            }
        }
    }

    //各來源各自try: 一個來源無法讀取(已撤銷之Proxy、存取器等)不影響其他來源之列入, 但結果標記為無法使用(取清單者fail-closed: 少列即漏遮)
    let failed = !isSrcObj(src)
    let eachAt = (k) => {
        try {
            return listAt(readSrc(src, k))
        }
        catch (err) {
            failed = true
            return []
        }
    }
    let each = (k) => eachAt(k).map((x) => x[1])
    try {
        //conns, 連線位址: 含://或@者(連線字串)同urls, 其餘(檔案型資料庫之位置)同paths(對外錯誤值不遮儲存路徑, dspec Q3)
        let conns = each('conns')
        let isConnStr = (s) => s.indexOf('://') >= 0 || s.indexOf('@') >= 0
        for (let u of [...each('urls'), ...conns.filter(isConnStr)]) {
            try {
                if (!keepHost || !fromHttpUrl(u, add)) {
                    fromUrl(u, add)
                    addWritten(u, add)
                }
                if (allQuery) {
                    addAllQuery(u, add)
                }
            }
            catch (err) {
                //單一網址解析失敗略過(整串已列入)
            }
        }
        let users = eachAt('username')
        let passes = eachAt('password')
        for (let [, p] of passes) {
            add(p, 1, 4)
        }
        for (let [, u] of users) {
            add(u, 3, Infinity)
        }
        //帳號:密碼並列形式與其base64: 依原索引成對(一方只有一項者與另一方之每一項成對; 空洞與轉不成字串之項不使其後之項錯位); 密碼為空者不列(帳號:屬單獨帳號)
        let pair = (u, p) => {
            if (p === '') {
                return
            }
            let s = `${u}:${p}`
            add(s, 1, 1)
            let b = tryDo(b64, s)
            if (b !== null) {
                add(b, 1, 1)
            }
        }
        if (users.length === 1) {
            for (let [, p] of passes) {
                pair(users[0][1], p)
            }
        }
        else if (passes.length === 1) {
            for (let [, u] of users) {
                pair(u, passes[0][1])
            }
        }
        else {
            let pm = new Map(passes)
            for (let [i, u] of users) {
                if (pm.has(i)) {
                    pair(u, pm.get(i))
                }
            }
        }
        for (let p of [...each('paths'), ...conns.filter((s) => !isConnStr(s))].flatMap((x) => (expand ? expandPath(x) : [x]))) {
            if (p.length < 3 || !RE_PATH_OK.test(p)) {
                continue
            }
            for (let v of pathVariants(p)) {
                if (typeof v === 'string' && v.length >= 3) {
                    detail.add(v)
                }
            }
        }
        for (let v of each('values')) {
            addValue(v, add)
        }
        for (let v of each('cookies')) {
            addCookie(v, add)
        }
        let cs = readSrc(src, 'cookies')
        if (Array.isArray(cs) && cs.some((v) => isObjLike(v) && !isStrNum(v))) {
            failed = true //瀏覽器工具之{ name, value }陣列: 略過即漏遮, 同直接給物件者fail-closed
        }
    }
    catch (err) {
        //不拋錯, 已列入者照用(結果標記為無法使用)
        failed = true
    }

    //來源無法讀取者兩陣列之最末另含失敗標記項(LIST_FAIL_ITEM): 取清單者(pickList)不論傳結果、其展開或複製之副本、單獨之陣列, 或由另一份wsemi取用, 皆fail-closed
    let fin = (set) => {
        let a = [...set].sort((a, b) => b.length - a.length)
        if (failed) {
            a.push(LIST_FAIL_ITEM)
        }
        return Object.freeze(a)
    }
    return Object.freeze({ detail: fin(detail), reject: fin(reject) })
}


export { hasOtherKey }
export default getDiagSecrets
