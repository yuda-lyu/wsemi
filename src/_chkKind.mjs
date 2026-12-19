import isPlainObj from './isPlainObj.mjs'
import isenum from './isenum.mjs'
import { readLength } from './_arrayLength.mjs'
import { isArrayBuffer, typedArrayName, isBlobSlot } from './_slotKind.mjs'
import { DECL, numDecl, numJudge } from './_chkNum.mjs'


//本檔為內部使用, 不由index匯出


/**
 * chkValue、chkValues共用之種類宣告解析與判定(單一擁有者; 排程第920項子項1; dspec〈輸入參數之檢測機制〉§3、§7)
 *
 * 種類代碼即規格§3之代碼: N1、N2、N3、B1、B2、B3、S1、S2、S3、T1、T2、F1、O1、U1
 * 不收之代碼: S4(識別字、路徑、網址依用途另有單一擁有者, 如chkOrmStr、chkPath)、X(一律有效, 不需檢測)、T3(依N2, 時刻入口依N3)、A1~A3(以chkValues之元素種類表達; 列物件陣列另議)
 *
 * 宣告錯誤(kind、opt不合)不拋錯, 回{ err }, 由呼叫端加前綴(如'chkValue: ')後以ok為false回傳(fail-closed: 宣告錯即無從判定, 不改用預設)
 * 判定對被檢測值: 只以typeof、原始值比較與內部槽之內建存取器判定, 不呼叫被檢測值之方法、不讀其屬性(O1之判定只讀原型, 同isPlainObj, 另排除陣列與包裝物件), 包裝物件(new Number、new String、new Boolean等, 含改過原型者)一律無效; 判定中拋錯(如Proxy之陷阱)視為無效
 */


let KINDS = ['N1', 'N2', 'N3', 'B1', 'B2', 'B3', 'S1', 'S2', 'S3', 'T1', 'T2', 'F1', 'O1', 'U1']
let KINDS_TEXT = KINDS.map((s) => `'${s}'`).join(', ')

//各種類可用之opt鍵(其他鍵忽略; 讀取只讀自有資料屬性)
let KEYS = {
    N1: ['int', 'use', 'min', 'max', 'gt', 'lt', 'markers'],
    N2: ['int', 'use', 'min', 'max', 'gt', 'lt'],
    N3: ['int', 'use', 'min', 'max', 'gt', 'lt'],
    S3: ['list'],
    T2: ['ms', 'tz'],
    U1: ['type'],
}

//TYPES, 載入時取得之util.types(Node; 須有isProxy與isBoxedPrimitive), 取不到(瀏覽器、Node<20.16)為null
//本檔與_slotKind之載入時取得者以PURE註記標示(無可觀察副作用), 未用到時打包可剔除(排程第1369項⓪之五)
let TYPES = /*#__PURE__*/(() => {
    try {
        let p = globalThis.process
        let gb = p !== null && typeof p === 'object' ? p.getBuiltinModule : undefined
        if (typeof gb !== 'function') {
            return null
        }
        let u = gb.call(p, 'util')
        let t = u !== null && typeof u === 'object' ? u.types : null
        return t !== null && typeof t === 'object' && typeof t.isProxy === 'function' && typeof t.isBoxedPrimitive === 'function' ? t : null
    }
    catch (err) {
        return null
    }
})()

//BOX_VALUE_OF, 載入時取得之各包裝類別之內建valueOf(其品牌檢查只看內部槽, 不讀被檢測值之屬性; 跨realm者亦通過)
let BOX_VALUE_OF = /*#__PURE__*/[Number, String, Boolean, Symbol, BigInt].filter((C) => typeof C === 'function').map((C) => C.prototype.valueOf)

//isBoxed, 是否為包裝物件(new Number、new String、new Boolean、Object(Symbol)、Object(BigInt); 含改過原型者與跨realm者): 有util.types者以isBoxedPrimitive, 否則以各內建valueOf之品牌檢查(對非包裝物件拋TypeError)
function isBoxed(v, types = TYPES) {
    if (types !== null) {
        return types.isBoxedPrimitive(v)
    }
    if (v === null || typeof v !== 'object') {
        return false //原始值之valueOf亦成功, 須先排除
    }
    for (let f of BOX_VALUE_OF) {
        try {
            Reflect.apply(f, v, [])
            return true
        }
        catch (err) {}
    }
    return false
}

//isProxyKnown, 可偵測之Proxy(有util.types者; 否則不可偵測而為false)
function isProxyKnown(v) {
    return TYPES !== null && TYPES.isProxy(v)
}

//isKnownNonProxy, 確知非Proxy(有util.types且其isProxy回false); 取不到util.types者(瀏覽器、Node<20.16)不可偵測而為false, chkValues之快路徑僅於true時啟用
function isKnownNonProxy(v) {
    return TYPES !== null && !TYPES.isProxy(v)
}

//U1之型別
let U1_TYPES = ['Uint8Array', 'ArrayBuffer', 'Blob']
let U1_JUDGE = {
    Uint8Array: (v) => typedArrayName(v) === 'Uint8Array',
    ArrayBuffer: (v) => isArrayBuffer(v),
    Blob: (v) => !isProxyKnown(v) && isBlobSlot(v), //Node之Blob無內部槽, 品牌檢查讀內部Symbol鍵: 可偵測之Proxy先判無效(不觸發其陷阱; 外審sol #03)
}

//T2之ms、tz宣告值
let T2_MODES = ['none', 'opt', 'req']

//trim, 載入時取得之String.prototype.trim(其後被覆寫不影響; 只用於原始字串)
let trim = /*#__PURE__*/Function.prototype.call.bind(String.prototype.trim)

//N1無效時之描述(規格§7.2)
let DESC_N1 = 'a number, numeric string or marker string'

//判定中拋錯時之描述
let DESC_UNREADABLE = 'a readable value'

//S3之描述上限(字元)
let S3_DESC_MAX = 1000


//readOwn, 讀物件o之自有資料屬性k: 無則undefined, 存取器或讀取拋錯回{ err }
function readOwn(o, k, label) {
    try {
        let d = Object.getOwnPropertyDescriptor(o, k)
        if (d === undefined) {
            return { v: undefined }
        }
        if (!('value' in d)) {
            return { err: `invalid ${label}: must be a readable value` }
        }
        return { v: d.value }
    }
    catch (err) {
        return { err: `invalid ${label}: must be a readable value` }
    }
}


//isPlain, isPlainObj(本身不拋錯)
function isPlain(v) {
    return isPlainObj(v)
}


//readStrArray, 讀宣告之字串陣列(S3之list、U1之type): 非空真陣列, 元素皆為原始字串; 回複本或null
function readStrArray(a) {
    let isArr
    try {
        isArr = Array.isArray(a)
    }
    catch (err) {
        return null
    }
    if (!isArr) {
        return null
    }
    let n = readLength(a)
    if (n === null || n === 0) {
        return null
    }
    let r = []
    for (let i = 0; i < n; i++) {
        let e = readOwn(a, i, '')
        if (e.err || typeof e.v !== 'string') {
            return null
        }
        r.push(e.v)
    }
    return r
}


//readMarkers, 讀N1之標記對應: 一般物件, 各自有字串鍵之值須為有效數字(isenum), 回無原型之複本(鍵→轉換值)
function readMarkers(m) {
    let msg = 'invalid opt.markers: must be a plain object of valid numbers'
    if (!isPlain(m)) {
        return { err: msg }
    }
    let ks
    try {
        ks = Object.keys(m)
    }
    catch (err) {
        return { err: msg }
    }
    let r = Object.create(null)
    for (let k of ks) {
        //鍵有頭尾空白者永遠比不中(輸入去頭尾空白後比對), 為宣告錯誤(外審sol #07)
        if (trim(k) !== k) {
            return { err: 'invalid opt.markers: must be a plain object of valid numbers whose keys have no leading or trailing whitespace' }
        }
        let e = readOwn(m, k, 'opt.markers')
        if (e.err) {
            return e
        }
        if (!isenum(e.v)) {
            return { err: msg }
        }
        r[k] = Number(e.v)
    }
    return { v: r }
}


//u1Desc, U1之描述: 'a Uint8Array'、'an ArrayBuffer'、'a Uint8Array or Blob'等
function u1Desc(ts) {
    let art = ts[0] === 'ArrayBuffer' ? 'an' : 'a'
    if (ts.length === 1) {
        return `${art} ${ts[0]}`
    }
    return `${art} ${ts.slice(0, -1).join(', ')} or ${ts[ts.length - 1]}`
}


//t2Desc, T2之描述(沿用R-MSG-V19-01之istime、istimems、istimeTZ詞彙; 可有可無者另加optional)
function t2Desc(ms, tz) {
    let s = 'a time string YYYY-MM-DDTHH:mm:ss'
    if (ms === 'opt') {
        s += '[.SSS]'
    }
    else if (ms === 'req') {
        s += '.SSS'
    }
    if (tz === 'opt') {
        s += ' with an optional time zone (Z, +HH:mm or -HH:mm)'
    }
    else if (tz === 'req') {
        s += ' with a time zone (Z, +HH:mm or -HH:mm)'
    }
    return s
}


//無opt之宣告(載入時建立; S3、U1須宣告故無)
let SIMPLE = {
    B1: { kind: 'B1', desc: 'a boolean' },
    B2: { kind: 'B2', desc: `a boolean or 'true'/'false'` },
    B3: { kind: 'B3', desc: `'y' or 'n'` },
    S1: { kind: 'S1', desc: 'a non-empty string' },
    S2: { kind: 'S2', desc: 'a string' },
    T1: { kind: 'T1', desc: 'a date string YYYY-MM-DD' },
    F1: { kind: 'F1', desc: 'a function' },
    O1: { kind: 'O1', desc: 'a plain object' },
}
let BARE = {
    ...SIMPLE,
    N1: { kind: 'N1', num: DECL.N2, markers: null, desc: DESC_N1 },
    N2: { kind: 'N2', num: DECL.N2, desc: DECL.N2.desc },
    N3: { kind: 'N3', num: DECL.N3, desc: DECL.N3.desc },
    T2: { kind: 'T2', ms: 'opt', tz: 'opt', desc: t2Desc('opt', 'opt') },
}
for (let k of Object.keys(BARE)) {
    Object.freeze(BARE[k])
}

//BARE_EXTRA, 未給opt而呼叫端另讀鍵者(chkValues之nonEmpty)之宣告快取: 首次用到時建立並凍結, 免每次呼叫展開複製(排程第1385項); 無原型
let BARE_EXTRA = { __proto__: null }

//bareExtra, 無opt之宣告附空之extra(extra讀鍵走原型鏈, 同逐次建立之{}); 僅供extra非空者
function bareExtra(kind) {
    let c = BARE_EXTRA[kind]
    if (c === undefined) {
        c = Object.freeze({ ...BARE[kind], extra: Object.freeze({}) })
        BARE_EXTRA[kind] = c
    }
    return c
}


/**
 * 解析種類宣告
 *
 * @param {*} kind 輸入種類代碼
 * @param {*} opt 輸入宣告物件(undefined或null為未給)
 * @param {Array} [extra=[]] 輸入呼叫端另讀之鍵(如chkValues之nonEmpty), 讀出之值置於回傳之extra
 * @returns {Object} 回傳宣告物件{ kind, desc, ..., extra }, 或{ err }
 */
function kindDecl(kind, opt, extra = []) {

    if (typeof kind !== 'string' || KINDS.indexOf(kind) < 0) {
        return { err: `invalid kind: must be one of ${KINDS_TEXT}` }
    }

    //未給opt
    if (opt === undefined || opt === null) {
        if (kind === 'S3') {
            return { err: 'invalid opt.list: must be a non-empty array of strings' }
        }
        if (kind === 'U1') {
            return { err: `invalid opt.type: must be one of ${U1_TYPES.map((s) => `'${s}'`).join(', ')} or a non-empty array of them` }
        }
        return extra.length === 0 ? BARE[kind] : bareExtra(kind)
    }

    if (!isPlain(opt)) {
        return { err: 'invalid opt: must be a plain object' }
    }

    //讀所用之鍵(自有資料屬性)
    let o = {}
    for (let k of [...(KEYS[kind] || []), ...extra]) {
        let e = readOwn(opt, k, `opt.${k}`)
        if (e.err) {
            return e
        }
        o[k] = e.v
    }
    let ex = {}
    for (let k of extra) {
        ex[k] = o[k]
    }

    if (kind === 'N1' || kind === 'N2' || kind === 'N3') {
        let num = numDecl(o, kind === 'N3')
        if (num.err) {
            return num
        }
        if (kind !== 'N1') {
            return { kind, num, desc: num.desc, extra: ex }
        }
        let markers = null
        if (o.markers !== undefined && o.markers !== null) {
            let m = readMarkers(o.markers)
            if (m.err) {
                return m
            }
            markers = m.v
        }
        return { kind, num, markers, desc: DESC_N1, extra: ex }
    }

    if (kind === 'S3') {
        let list = readStrArray(o.list)
        if (list === null) {
            return { err: 'invalid opt.list: must be a non-empty array of strings' }
        }
        //描述於宣告時組字; 超過S3_DESC_MAX字元者改為固定詞彙, 不因允許值過長而組字拋錯(外審sol #05)
        let len = 7 + list.reduce((a, s) => a + s.length + 2, 0) + 2 * (list.length - 1)
        let desc = len <= S3_DESC_MAX ? `one of ${list.map((s) => `'${s}'`).join(', ')}` : 'one of the values in opt.list'
        return { kind, list, desc, extra: ex }
    }

    if (kind === 'T2') {
        let ms = o.ms === undefined || o.ms === null ? 'opt' : o.ms
        let tz = o.tz === undefined || o.tz === null ? 'opt' : o.tz
        if (T2_MODES.indexOf(ms) < 0) {
            return { err: `invalid opt.ms: must be one of 'none', 'opt', 'req'` }
        }
        if (T2_MODES.indexOf(tz) < 0) {
            return { err: `invalid opt.tz: must be one of 'none', 'opt', 'req'` }
        }
        return { kind, ms, tz, desc: t2Desc(ms, tz), extra: ex }
    }

    if (kind === 'U1') {
        let t = o.type
        let ts = typeof t === 'string' ? [t] : readStrArray(t)
        if (ts === null || ts.some((s) => U1_TYPES.indexOf(s) < 0)) {
            return { err: `invalid opt.type: must be one of ${U1_TYPES.map((s) => `'${s}'`).join(', ')} or a non-empty array of them` }
        }
        ts = U1_TYPES.filter((s) => ts.indexOf(s) >= 0) //去重並依固定順序
        return { kind, types: ts, desc: u1Desc(ts), extra: ex }
    }

    return { ...SIMPLE[kind], extra: ex }
}


//T1、T2之格式
let RE_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
let RE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{3})?(Z|[+-]\d{2}:\d{2})?$/
let RE_B2 = /^\s*(true|false)\s*$/


//isRealDay, 年月日是否為真實存在之日期(年0000~9999, 依前推格里曆)
function isRealDay(y, m, d) {
    if (m < 1 || m > 12 || d < 1) {
        return false
    }
    let leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    let dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return d <= dim
}


/**
 * 判定(不拋錯版之核心, 由kindJudge包try)
 *
 * 分支以參數kind之if鏈撰寫(不用switch, 亦不讀d.kind): 打包時呼叫端只以單一字面種類呼叫(如chkValue(v, 'N2', ...))者, rollup可剔除其他種類之分支與其相依(排程第1369項⓪之五; 帳本R-CHK-VALUE-01)
 *
 * @param {*} v 輸入被檢測值
 * @param {String} kind 輸入種類代碼(須同d.kind)
 * @param {Object} d 輸入宣告
 * @param {Object} st 輸入狀態物件, 有效時寫入st.v(轉換值)、st.keep(是否為保留之標記), 無效時寫入st.desc(種類描述)
 * @returns {Boolean} 回傳是否有效
 */
function judgeCore(v, kind, d, st) {
    st.keep = false
    if (kind === 'N1') {
        let n = numJudge(v, d.num)
        if (!Number.isNaN(n)) {
            st.v = n
            return true
        }
        //數字(isenum為真)而不合整數或範圍: 無效, 描述為範圍
        if (isenum(v)) {
            st.desc = d.num.desc
            return false
        }
        //非數字之原始字串: 標記(先去頭尾空白比對標記對應, 區分大小寫; 未對應者原樣保留)
        if (typeof v === 'string') {
            if (d.markers !== null) {
                let t = trim(v)
                if (Object.prototype.hasOwnProperty.call(d.markers, t)) {
                    st.v = d.markers[t]
                    return true
                }
            }
            st.v = v
            st.keep = true
            return true
        }
        st.desc = DESC_N1
        return false
    }
    if (kind === 'N2' || kind === 'N3') {
        let n = numJudge(v, d.num)
        if (Number.isNaN(n)) {
            st.desc = d.desc
            return false
        }
        st.v = n
        return true
    }
    if (kind === 'B1') {
        if (v === true || v === false) {
            st.v = v
            return true
        }
    }
    if (kind === 'B2') {
        if (v === true || v === false) {
            st.v = v
            return true
        }
        if (typeof v === 'string') {
            let m = RE_B2.exec(v)
            if (m !== null) {
                st.v = m[1] === 'true'
                return true
            }
        }
    }
    if (kind === 'B3') {
        if (v === 'y' || v === 'n') {
            st.v = v
            return true
        }
    }
    if (kind === 'S1') {
        if (typeof v === 'string' && v.length > 0) {
            st.v = v
            return true
        }
    }
    if (kind === 'S2') {
        if (typeof v === 'string') {
            st.v = v
            return true
        }
    }
    if (kind === 'S3') {
        if (typeof v === 'string' && d.list.indexOf(v) >= 0) {
            st.v = v
            return true
        }
    }
    if (kind === 'T1') {
        if (typeof v === 'string') {
            let m = RE_DAY.exec(v)
            if (m !== null && isRealDay(Number(m[1]), Number(m[2]), Number(m[3]))) {
                st.v = v
                return true
            }
        }
    }
    if (kind === 'T2') {
        if (typeof v === 'string') {
            let m = RE_TIME.exec(v)
            if (m !== null && isRealDay(Number(m[1]), Number(m[2]), Number(m[3])) && Number(m[4]) <= 23 && Number(m[5]) <= 59 && Number(m[6]) <= 59) {
                let hasMs = m[7] !== undefined
                let z = m[8]
                let okMs = d.ms === 'opt' || (d.ms === 'req') === hasMs
                let okTz = d.tz === 'opt' || (d.tz === 'req') === (z !== undefined)
                let okOff = z === undefined || z === 'Z' || (Number(z.substring(1, 3)) <= 23 && Number(z.substring(4, 6)) <= 59)
                if (okMs && okTz && okOff) {
                    st.v = v
                    return true
                }
            }
        }
    }
    if (kind === 'F1') {
        if (typeof v === 'function') {
            st.v = v
            return true
        }
    }
    if (kind === 'O1') {
        //原型為Object.prototype或null, 且非陣列、非包裝物件(含改過原型者; 規格§3.6 O1、§7; 外審sol #06)
        if (isPlain(v) && !Array.isArray(v) && !isBoxed(v)) {
            st.v = v
            return true
        }
    }
    if (kind === 'U1') {
        for (let t of d.types) {
            if (U1_JUDGE[t](v)) {
                st.v = v
                return true
            }
        }
    }
    st.desc = d.desc
    return false
}


//kindJudge, 判定; 判定中拋錯(Proxy之陷阱等)視為無效, 對任何輸入皆不拋錯
function kindJudge(v, kind, d, st) {
    try {
        return judgeCore(v, kind, d, st)
    }
    catch (err) {
        st.keep = false
        st.desc = DESC_UNREADABLE
        return false
    }
}


//nameOf, 訊息用之名稱: 非空原始字串原樣使用, 其餘為'?'
function nameOf(name) {
    return typeof name === 'string' && name.length > 0 ? name : '?'
}


export { kindDecl, kindJudge, nameOf, isBoxed, isKnownNonProxy }
