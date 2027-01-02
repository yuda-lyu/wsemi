import parseNumOpt from './_numOpt.mjs'
import plainKind from './_plainKind.mjs'
import safeText from './_safeText.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { readLength } from './_arrayLength.mjs'
import iseint from './iseint.mjs'
import isenum from './isenum.mjs'


//載入時取得之內建(讀取opt所用者: 呼叫端其後改寫這幾個全域不影響讀取; 其餘內建如Map、String.prototype、JSON依執行環境)
let getOwnDesc = Object.getOwnPropertyDescriptor
let hasOwn = Object.prototype.hasOwnProperty
let rApply = Reflect.apply
let isArray = Array.isArray
let objKeys = Object.keys
let setHas = Set.prototype.has
let defProp = Object.defineProperty


//MSG_CHECK, rd與rd.strict遇check非函數(程式誤用)時於呼叫當下拋出之訊息(第1081項④)
let MSG_CHECK = 'invalid check: must be a function'


//MSG_LIST, rd.enum與rd.strictEnum遇list非非空陣列(程式誤用)時於呼叫當下拋出之訊息(第1081項⑦)
let MSG_LIST = 'invalid list: must be a non-empty array'


//MSG_REJECT_UNKNOWN、MSG_KNOWN, ropt.rejectUnknown與其所需之ropt.known無效(程式誤用)時於建立讀取器時拋出之訊息(規則22)
let MSG_REJECT_UNKNOWN = 'invalid rejectUnknown: must be a boolean'
let MSG_KNOWN = 'invalid known: must be an array with at least one non-empty string when rejectUnknown is true'


//MSG_NESTED, ropt.nested給了而讀不出布林(程式誤用)時於建立讀取器時拋出之訊息(規則27)
let MSG_NESTED = 'invalid nested: must be a boolean'


//MSG_SPEC、MSG_MIN、MSG_MAX、MSG_TAKE, rd.arr與rd.strictArr之spec非一般物件、spec.min、spec.max或spec.take非非負整數(程式誤用)時於呼叫當下拋出之訊息(規則25)
let MSG_SPEC = 'invalid spec: must be a readable object'
let MSG_MIN = 'invalid min: must be a non-negative integer'
let MSG_MAX = 'invalid max: must be a non-negative integer'
let MSG_TAKE = 'invalid take: must be a non-negative integer'


//MSG_OMIT, rd.rest之omit給了而非可讀之陣列(程式誤用)時於呼叫當下拋出之訊息(規則24)
let MSG_OMIT = 'invalid omit: must be an array'


//MSG_KEYS, rd.pick之keys非可讀之陣列(程式誤用)時於呼叫當下拋出之訊息(規則33)
let MSG_KEYS = 'invalid keys: must be an array'


//REQUIRED, rd.REQUIRED: 作為嚴格讀取之def, 表示必須之鍵, 未給即以同一訊息拋錯(規則35)
let REQUIRED = Symbol('required')


//MSG_REQUIRED, 寬鬆讀取以rd.REQUIRED作def(程式誤用: 寬鬆讀取遇無效取def, 標記會被當成值使用)時於呼叫當下拋出之訊息(規則35)
let MSG_REQUIRED = 'invalid def: must not be rd.REQUIRED except with rd.strict, rd.strictInt and the other strict readers'


//chkDef, 寬鬆讀取之def不得為REQUIRED
function chkDef(def) {
    if (def === REQUIRED) {
        throw new Error(MSG_REQUIRED)
    }
}


//NAME_MAX, 訊息中之名稱(ropt.name與ropt.names之值)至多之字元數(規則19、32); 須指名檔案或較深之位置者可逾64字元
let NAME_MAX = 200


//KEY_MAX, 訊息中之鍵名至多之字元數
let KEY_MAX = 64


//KNOWN_DESC_MAX, 規則22之訊息內, 宣告過之鍵清單至多之字元數(不含其後之' and N more')
let KNOWN_DESC_MAX = 1000


//ENUM_ITEM_MAX, 自動組成之列舉說明內, 單一元素(字串、數字、bigint等)至多呈現之字元數(超過者截斷並加...)
let ENUM_ITEM_MAX = 32


//ENUM_DESC_MAX, 自動組成之列舉說明至多之字元數(同desc之淨化上限; 放不下時以', ...'結尾)
let ENUM_DESC_MAX = 200


//KEYS_MAX, keys預讀之上限(程式常數之鍵名清單, 超過者其餘改為首次存取時讀)
let KEYS_MAX = 1024


//ABSENT, 未給之讀取結果(opt非一般物件、鍵非字串時共用)
let ABSENT = Object.freeze({ s: 'absent', v: undefined })


//optState, opt本身之狀態: 'absent'(undefined、null)、'object'(一般物件)、'invalid'(非一般物件: 陣列、函數、原始值、類別實例、Map等)、'unreadable'(判型即拋錯: 已撤銷之Proxy、getPrototypeOf陷阱拋錯)
function optState(opt) {
    if (opt === undefined || opt === null) {
        return 'absent'
    }
    let k = plainKind(opt)
    if (k === 'plain') {
        return 'object'
    }
    if (k === 'error') {
        return 'unreadable'
    }
    return 'invalid'
}


//readOwn, 讀一般物件之一個自有屬性(只取一次描述子, Proxy只觸發getOwnPropertyDescriptor陷阱; 資料屬性取value, 存取器以opt為this呼叫getter一次): 回傳{ s, v }, s為'absent'(無此自有屬性或值為undefined、null)、'given'或'unreadable'(取描述子或getter拋錯)
function readOwn(opt, key) {
    try {
        let d = getOwnDesc(opt, key)
        if (d === undefined) {
            return ABSENT
        }
        let v
        if (hasOwn.call(d, 'get') || hasOwn.call(d, 'set')) {
            let g = d.get
            v = typeof g === 'function' ? rApply(g, opt, []) : undefined
        }
        else {
            v = d.value
        }
        if (v === undefined || v === null) {
            return { s: 'absent', v } //自有之null於rd.read照回null
        }
        return { s: 'given', v }
    }
    catch (err) {
        return { s: 'unreadable', v: undefined }
    }
}


//readKeys, 讀第3參數之keys或known(程式常數之鍵名陣列): 須為一般物件之自有資料屬性且為陣列, 只取字串元素, 至多KEYS_MAX個; 無效或讀取拋錯者略過(已取得者保留), 不拋錯; 未給該鍵(或不是陣列)回null
function readKeys(ropt, name) {
    let out = []
    if (plainKind(ropt) !== 'plain') {
        return null
    }
    try {
        let d = getOwnDesc(ropt, name)
        let ks = d !== undefined && hasOwn.call(d, 'value') ? d.value : undefined
        if (!isArray(ks)) {
            return null
        }
        let n = Math.min(ks.length, KEYS_MAX)
        for (let i = 0; i < n; i++) {
            let k = ks[i]
            if (typeof k === 'string') {
                out.push(k)
            }
        }
    }
    catch (err) {
        //略過其餘
    }
    return out
}


//readText, 讀第3參數之name(訊息中代表設定物件之名稱, 第1393項)或prefix(訊息之前綴, 規則21): 須為一般物件之自有資料屬性且為非空字串, 淨化後至多length字元; 其餘與讀取拋錯皆用def, 不拋錯
function readText(ropt, key, length, def) {
    if (plainKind(ropt) !== 'plain') {
        return def
    }
    try {
        let d = getOwnDesc(ropt, key)
        return safeText(d !== undefined && hasOwn.call(d, 'value') ? d.value : undefined, length, def)
    }
    catch (err) {
        return def
    }
}


//readFlag, 讀第3參數之rejectUnknown(規則22)或nested(規則27), msg為程式誤用之訊息: 未給(無此自有鍵、值為undefined或null)回false; 此選項用於決定刪除對象與存取控制等, 故自有鍵存在而讀不出布林者(存取器、非布林、ropt本身非一般物件)拋錯, 不靜默當成未啟用; 連自有鍵都無法查詢者(如ropt為已撤銷之Proxy)同其他選項視為未給
function readFlag(ropt, name, msg) {
    if (ropt === undefined || ropt === null) {
        return false
    }
    let d
    try {
        d = getOwnDesc(ropt, name)
    }
    catch (err) {
        return false
    }
    if (d === undefined || (hasOwn.call(d, 'value') && (d.value === undefined || d.value === null))) {
        return false
    }
    if (!hasOwn.call(d, 'value') || typeof d.value !== 'boolean' || plainKind(ropt) !== 'plain') {
        throw new Error(msg)
    }
    return d.value
}


//readWarned, 讀第3參數之warned(呼叫端所給之去重表, 規則28): 須為一般物件之自有資料屬性且為Set(以內部槽判定), 其餘與讀取拋錯皆視為未給(undefined, 以整個行程計), 不拋錯
function readWarned(ropt) {
    if (plainKind(ropt) !== 'plain') {
        return undefined
    }
    try {
        let d = getOwnDesc(ropt, 'warned')
        let s = d !== undefined && hasOwn.call(d, 'value') ? d.value : undefined
        rApply(setHas, s, ['']) //非Set者拋錯
        return s
    }
    catch (err) {
        return undefined
    }
}


//readKnownAll, rejectUnknown為true時讀第3參數之known(規則22): 取全部字串元素(不設上限: readKeys之上限只適於警告, 沿用會使其後之合法鍵被拒); 非自有資料屬性、非陣列、讀取拋錯或無任何非空字串者拋錯
function readKnownAll(ropt) {
    let out = []
    let ok = false
    try {
        let d = getOwnDesc(ropt, 'known')
        let ks = d !== undefined && hasOwn.call(d, 'value') ? d.value : undefined
        if (isArray(ks)) {
            let n = ks.length
            for (let i = 0; i < n; i++) {
                let k = ks[i]
                if (typeof k === 'string') {
                    out.push(k)
                    ok = ok || k !== ''
                }
            }
        }
    }
    catch (err) {
        ok = false
    }
    if (!ok) {
        throw new Error(MSG_KNOWN)
    }
    return out
}


//keySet, rd.rest之omit(規則24)與rd.pick之keys(規則33): 陣列取其字串元素(依序, 重複者只計一次), 不設個數上限; 非陣列或讀取拋錯者拋msg
function keySet(ks, msg) {
    let set = new Set()
    let ok = false
    try {
        if (isArray(ks)) {
            let n = ks.length
            for (let i = 0; i < n; i++) {
                let k = ks[i]
                if (typeof k === 'string') {
                    set.add(k)
                }
            }
            ok = true
        }
    }
    catch (err) {
        ok = false
    }
    if (!ok) {
        throw new Error(msg)
    }
    return set
}


//readTexts, 讀第3參數之removed(已移除或改名之鍵: { 鍵名: 改用之說明 }, 規則20)或names(各鍵於訊息中之完整名稱: { 鍵名: 名稱 }, 規則32), 皆為程式常數: 須為一般物件之自有資料屬性且其值為一般物件, 依其自有可列舉字串鍵之順序取至多KEYS_MAX個[鍵名, 字串]; 字串須為該鍵之自有資料屬性且為字串, 否則為''; 無效或讀取拋錯者略過(已取得者保留), 不拋錯; 未給回[]
function readTexts(ropt, name) {
    let out = []
    if (plainKind(ropt) !== 'plain') {
        return out
    }
    try {
        let d = getOwnDesc(ropt, name)
        let rm = d !== undefined && hasOwn.call(d, 'value') ? d.value : undefined
        if (plainKind(rm) !== 'plain') {
            return out
        }
        let ks = objKeys(rm)
        let n = Math.min(ks.length, KEYS_MAX)
        for (let i = 0; i < n; i++) {
            let dk = getOwnDesc(rm, ks[i])
            let h = dk !== undefined && hasOwn.call(dk, 'value') ? dk.value : undefined
            out.push([ks[i], typeof h === 'string' ? h : ''])
        }
    }
    catch (err) {
        //略過其餘
    }
    return out
}


//runCheck, check(v)回傳恰為true才算通過; 拋錯、回傳非true皆為未通過; 回傳原生Promise者另標記為已處理(其rejection不成為未處理之rejection); check須為函數(rd與rd.strict於入口已拒收非函數, 第1081項④)
function runCheck(check, v) {
    let r
    try {
        r = check(v)
    }
    catch (err) {
        return false
    }
    if (r === true) {
        return true
    }
    pmMarkHandled(r)
    return false
}


//arrSpec, 讀rd.arr與rd.strictArr之spec(程式常數, 規則25): 未給為無逐元素檢測、個數不限、讀取全部元素; 給了而非一般物件、check非函數、min、max或take非非負整數者於呼叫當下拋錯(不論opt狀態與鍵是否給了): 靜默忽略會使檢測失效
function arrSpec(spec) {
    if (spec === undefined || spec === null) {
        return { check: null, desc: '', min: 0, max: Infinity, take: Infinity }
    }
    if (plainKind(spec) !== 'plain') {
        throw new Error(MSG_SPEC)
    }
    let c = readOwn(spec, 'check')
    if (c.s !== 'absent' && typeof c.v !== 'function') {
        throw new Error(MSG_CHECK)
    }
    let m = readOwn(spec, 'min')
    if (m.s !== 'absent' && !iseint(m.v, { min: 0 })) {
        throw new Error(MSG_MIN)
    }
    let x = readOwn(spec, 'max')
    if (x.s !== 'absent' && !iseint(x.v, { min: 0 })) {
        throw new Error(MSG_MAX)
    }
    let t = readOwn(spec, 'take')
    if (t.s !== 'absent' && !iseint(t.v, { min: 0 })) {
        throw new Error(MSG_TAKE)
    }
    return {
        check: c.s === 'absent' ? null : c.v,
        desc: safeText(readOwn(spec, 'desc').v, 200, ''),
        min: m.s === 'absent' ? 0 : toInt(m.v),
        max: x.s === 'absent' ? Infinity : toInt(x.v),
        take: t.s === 'absent' ? Infinity : toInt(t.v),
    }
}


//arrDesc, 整個陣列之自動描述(規則25): 只列有限制之個數, 如'an array with at least 1 element and at most 5 elements'
function arrDesc(min, max) {
    let es = (n) => `${n} element${n === 1 ? '' : 's'}`
    let ps = []
    if (min > 0) {
        ps.push(`at least ${es(min)}`)
    }
    if (max !== Infinity) {
        ps.push(`at most ${es(max)}`)
    }
    return ps.length > 0 ? `an array with ${ps.join(' and ')}` : 'an array'
}


//arrJudge, rd.arr與rd.strictArr之判定(規則25), 每次讀取各建一份: check(v)逐一取出元素並檢測, 通過時所取之副本為out; 未通過而為元素不合者suffix為'[<序號>]'且desc為元素之種類描述(spec.desc; 與整個陣列之描述皆未給者為'a valid value'), 其餘(非陣列、個數不足或超過、讀取拋錯、只給整個陣列之描述)desc為整個陣列之描述
//  須為真陣列(Array.isArray), length須可信(R-ARRAY-LENGTH-01); 個數不合者不讀取任何元素; 每個元素只讀一次, 檢測之值即收入副本之值; 遇第一個不合者即停, 不讀其後之元素; 以索引取值, 稀疏之格為undefined
function arrJudge(spec, desc) {
    let { check, desc: descItem, min, max, take } = arrSpec(spec)
    let descAll = safeText(desc, 200, '')
    let j = {
        desc: descAll !== '' ? descAll : arrDesc(min, max),
        suffix: '',
        out: null,
    }
    j.check = (v) => {
        let n = isArray(v) ? readLength(v) : null
        if (n === null || n < min || n > max) {
            return false
        }
        let c = []
        for (let i = 0; i < Math.min(n, take); i++) {
            let x = hasOwn.call(v, i) ? v[i] : undefined //稀疏之格不取原型上之同名索引
            if (check !== null && !runCheck(check, x)) {
                if (descItem !== '' || descAll === '') {
                    j.suffix = `[${i}]`
                    j.desc = descItem || 'a valid value'
                }
                return false
            }
            c.push(x)
        }
        j.out = c
        return true
    }
    return j
}


//toInt, rd.int與rd.strictInt之轉值(已通過iseint者): 去頭尾空白後Number取值(同iseint之取值, 檢測之值即使用之值), -0為0
//不經cint(排程第917項b輪): 對通過iseint之值兩者逐值相同(以約64萬筆含各種空白、正負號、指數、小數點寫法之對拍為證), 而cint之失敗診斷出口(_diagIfAsked)會使只用getOptReader之下游打包帶入整條診斷鏈
function toInt(v) {
    let n = Number(typeof v === 'string' ? v.trim() : v)
    return n === 0 ? 0 : n
}


//toNum, rd.num與rd.strictNum之轉值(已通過isenum者): 去頭尾空白後Number取值(檢測之值即使用之值), -0為0
function toNum(v) {
    let n = Number(v)
    return n === 0 ? 0 : n
}


//IDENT, 未宣告鍵之警告可帶入之鍵名(短識別字); 鍵名非值, 但避免回顯任意長字串(同_numOpt)
let IDENT = /^[A-Za-z_$][\w$]{0,31}$/


//ownKeyNames, opt之自有可列舉字串鍵名(不取值、不呼叫存取器)中不在skip者, 至多KEYS_MAX個(先濾後限, 宣告過之鍵不占額度); 列舉拋錯回[]
function ownKeyNames(opt, skip) {
    try {
        return Object.keys(opt).filter((k) => !skip.has(k)).slice(0, KEYS_MAX)
    }
    catch (err) {
        return []
    }
}


//defText, rd.int之警告用預設值描述: 數字、布林、bigint、null、undefined以String轉(-0為'0'), 其餘為undefined(警告結尾改為', using the default')
function defText(def) {
    let t = typeof def
    if (t === 'number' || t === 'boolean' || t === 'bigint' || def === null || def === undefined) {
        return String(def)
    }
    return undefined
}


//enumList, rd.enum與rd.strictEnum之list檢查與快照(第1081項⑦): 須為非空陣列, 否則於呼叫當下拋MSG_LIST(不論opt狀態與鍵是否給了); 已撤銷之Proxy等讀取拋錯者同; 回傳呼叫時之淺複製(其後呼叫端改寫list不影響該次讀取)
//  以索引逐一取元素於新陣列(外審B 1): 不經slice, 其建立結果之建構器取自list之Symbol.species, 陣列子類之species可回傳不可寫之物件而使合法之清單被拒
function enumList(list) {
    let L = null
    try {
        if (isArray(list)) {
            let n = list.length
            L = []
            for (let i = 0; i < n; i++) {
                L[i] = list[i]
            }
        }
    }
    catch (err) {
        L = null
    }
    if (L === null || L.length === 0) {
        throw new Error(MSG_LIST)
    }
    return L
}


//inList, v是否以===等於L之某元素(NaN不等於任何輸入, 物件元素僅同一參照才相等; 不用includes: 其以SameValueZero比對, NaN會相等)
function inList(L, v) {
    for (let i = 0; i < L.length; i++) {
        if (L[i] === v) {
            return true
        }
    }
    return false
}


//enumItem, 列舉元素之呈現(自動組成之說明與預設值描述用): 字串加單引號(內容至多ENUM_ITEM_MAX字元, 超過者截斷並加..., 控制字元等換成?), number、bigint、boolean、null、undefined以String轉(同樣至多ENUM_ITEM_MAX字元, 超過者截斷並加...: bigint可為任意長, 外審B 2), 其餘(symbol、物件、函數)為?
function enumItem(e) {
    let t = typeof e
    if (t === 'string') {
        return `'${safeText(e, ENUM_ITEM_MAX, '')}${e.length > ENUM_ITEM_MAX ? '...' : ''}'`
    }
    if (t === 'number' || t === 'bigint' || t === 'boolean' || e === null || e === undefined) {
        let s = String(e)
        return s.length > ENUM_ITEM_MAX ? `${s.slice(0, ENUM_ITEM_MAX)}...` : s
    }
    return '?'
}


//enumDesc, rd.enum與rd.strictEnum之說明: desc為非空字串才採用(至多200字元, 同safeText), 否則自動組為"one of 'a', 'b'"; 整串至多ENUM_DESC_MAX字元, 放不下時於最後一個放得下之元素後加', ...'(至少呈現第1個元素); 最多只呈現到放不下為止, 長清單之成本有界
function enumDesc(L, desc) {
    let d = safeText(desc, ENUM_DESC_MAX, '')
    if (d !== '') {
        return d
    }
    let s = 'one of '
    let n = L.length
    for (let i = 0; i < n; i++) {
        let add = (i === 0 ? '' : ', ') + enumItem(L[i])
        let reserve = i === n - 1 ? 0 : 5 //', ...'
        if (s.length + add.length + reserve > ENUM_DESC_MAX) {
            return s + ', ...'
        }
        s += add
    }
    return s
}


//knownDesc, 規則22之訊息內宣告過之鍵清單(空字串者不列, 至少有一個非空字串): 以', '相接, 至多KNOWN_DESC_MAX字元; 放不下時只列放得下之完整鍵名(至少呈現第1個), 其後註明尚餘幾個
function knownDesc(ks) {
    let ts = ks.filter((k) => k !== '')
    let s = safeText(ts[0], KNOWN_DESC_MAX, '?')
    let i = 1
    for (; i < ts.length; i++) {
        let add = `, ${safeText(ts[i], KNOWN_DESC_MAX, '?')}`
        if (s.length + add.length > KNOWN_DESC_MAX) {
            break
        }
        s += add
    }
    return i < ts.length ? `${s} and ${ts.length - i} more` : s
}


//enumDefDesc, rd.enum之預設值描述(警告用): 字串以enumItem之寫法加單引號, 數字、布林、bigint、null、undefined以String轉, 其餘為undefined(警告結尾為', using the default')
function enumDefDesc(def) {
    return typeof def === 'string' ? enumItem(def) : defText(def)
}


/**
 * getOptReader之本體(不含rd.strictPath)，內部共用不對外
 *
 * 行為與getOptReader相同，唯不提供rd.strictPath；路徑之判定(_chkPathMsg及其相依)因此不進入只讀其他種類選項之函數之打包，wsemi內部各函數一律用本函數(R-OPT-READER-BASE-01)；getOptReader以ext加上rd.strictPath
 *
 * @param {String} tag 輸入函數標籤，同getOptReader
 * @param {Object} opt 輸入設定物件，同getOptReader
 * @param {Object} [ropt] 輸入讀取器之設定，同getOptReader
 * @param {Function} [ext=null] 輸入加掛方法之函數，格式為(rd, { nm, names, nameOf, strictRead })=>{}，只供getOptReader，預設null
 * @returns {Function} 回傳讀取函數rd，同getOptReader
 */
function getOptReaderBase(tag, opt, ropt, ext = null) {

    //tg
    let tg = safeText(tag, 64, 'opt')

    //nm, 訊息中之名稱(ropt.name); idNm為去重識別之附加段, nm為'opt'者不附加(識別與未給name時相同)
    let nm = readText(ropt, 'name', NAME_MAX, 'opt')
    let idNm = nm === 'opt' ? [] : [nm]

    //mkErr, 凡因輸入而拋之錯誤皆由此產生, 以加上ropt.prefix(規則21); 程式誤用(MSG_CHECK、MSG_LIST等)不經此
    let prefix = readText(ropt, 'prefix', 64, '')
    let mkErr = (msg) => new Error(prefix === '' ? msg : `${prefix}: ${msg}`)

    //names, 各鍵於訊息中之完整名稱(規則32); nameOf為鍵於訊息中之名稱, 未列於names者為'<name>.<key>'; idName為去重識別之附加段
    let names = new Map()
    for (let [k, t] of readTexts(ropt, 'names')) {
        let s = safeText(t, NAME_MAX, '')
        if (s !== '') {
            names.set(k, s)
        }
    }
    let nameOf = (key) => names.get(key) ?? `${nm}.${safeText(key, KEY_MAX, '?')}`
    let idName = (key) => (names.has(key) ? [nm, names.get(key)] : idNm)

    //errOpt, opt本身給了而非一般物件或不可讀之錯誤(V19、dspec §4 V4), 供strictRead、rejectUnknown與assertOpt共用
    let errOpt = () => mkErr(`invalid ${nm}: must be a readable object`)

    //knownAll, ropt.rejectUnknown為true時之宣告清單, 未啟用為null; 程式誤用於此拋錯, 先於讀取opt(規則22)
    let knownAll = readFlag(ropt, 'rejectUnknown', MSG_REJECT_UNKNOWN) ? readKnownAll(ropt) : null

    //nested, 本設定物件為巢狀者(規則27): 不讀其debug、funLog, 二鍵同一般之鍵; keysOwn為視為宣告過之鍵
    let nested = readFlag(ropt, 'nested', MSG_NESTED)
    let keysOwn = nested ? [] : ['debug', 'funLog']

    //warned, 告知之去重範圍(規則28), undefined為整個行程
    let warned = readWarned(ropt)

    //st, opt本身之狀態
    let st = optState(opt)

    //entry, 鍵之讀取結果(快取: 每鍵只取一次)
    let cache = new Map()
    let entry = (key) => {
        if (typeof key !== 'string' || st !== 'object') {
            return ABSENT
        }
        let e = cache.get(key)
        if (e === undefined) {
            e = readOwn(opt, key)
            cache.set(key, e)
        }
        return e
    }

    //keys, 依序預讀(快照於入口); 巢狀者之debug、funLog不預讀(規則27: 本函數不讀此二鍵)
    for (let k of (readKeys(ropt, 'keys') || [])) {
        if (!nested || (k !== 'debug' && k !== 'funLog')) {
            entry(k)
        }
    }

    //debug, 僅恰為true才啟用
    let ed = nested ? ABSENT : entry('debug')
    let debug = ed.s === 'given' && ed.v === true

    //funLog, 僅debug為true時才讀
    let funLog = null
    if (debug) {
        let ef = entry('funLog')
        funLog = ef.s === 'given' && typeof ef.v === 'function' ? ef.v : null
    }

    //removed, ropt.removed(已移除或改名之鍵)給了(非undefined、null)或讀取拋錯者於建立時同步拋錯(規則20), 依宣告之順序拋第一個; opt非一般物件時各鍵視為未給而不拋; 先於任何警告(含未宣告鍵之提示); 鍵名與說明為程式常數, 經淨化(鍵名至多64字元, 說明至多200字元), 不含傳入之值
    let removed = readTexts(ropt, 'removed')
    for (let [k, hint] of removed) {
        if (entry(k).s !== 'absent') {
            let h = safeText(hint, 200, '')
            throw mkErr(`invalid ${nameOf(k)}: removed${h !== '' ? `, use ${h}` : ''}`)
        }
    }

    //rejectUnknown, 拒收未宣告之鍵(規則22): 只列鍵名、不讀值, 先於任何警告; 訊息列宣告過之鍵, 傳入者只指出第一個未宣告之鍵且限短識別字(判定同下方未宣告鍵之警告)
    if (knownAll !== null) {
        if (st === 'invalid' || st === 'unreadable') {
            throw errOpt()
        }
        if (st === 'object') {
            let set = new Set([...knownAll, ...keysOwn, ...removed.map((x) => x[0])])
            let ku = '' //第一個未宣告之鍵, 沒有者為undefined
            try {
                ku = objKeys(opt).find((k) => !set.has(k))
            }
            catch (err) {
                ku = '' //鍵之列舉拋錯(Proxy), 無法確認無未宣告之鍵, 亦無從指出
            }
            if (ku !== undefined) {
                throw mkErr(`invalid ${nm}: must only have keys ${knownDesc(knownAll)}${IDENT.test(ku) ? ` (unknown key: ${ku})` : ''}`)
            }
        }
    }

    //warn, 非預期輸入之警告(僅debug為true); suffix為陣列元素之序號(如'[1]', rd.arr用), 只加於訊息之鍵名後, 不影響去重與funLog之key
    let warn = (key, desc, defDesc, reason, suffix = '') => {
        if (!debug) {
            return
        }
        let k = safeText(key, KEY_MAX, '?')
        let d = safeText(desc, 200, 'a valid value')
        let dd = safeText(defDesc, 200, '')
        let tail = dd !== '' ? `using default ${dd}` : 'using the default' //未給defDesc(非非空字串)時為'using the default'(第1081項①, 原為'using default the default')
        let msg = `[${tg}] invalid ${nameOf(key)}${suffix}: must be ${d}, ${tail}`
        parseNumOpt.warnOnce(`reader|${JSON.stringify([tg, k, ...idName(key)])}`, msg, { fn: tg, reason, key: k }, funLog, warned) //id以JSON編碼, tag或key含分隔字元亦不碰撞
    }

    //known, ropt.known(宣告過之鍵名)有給且debug為true時, 對opt之其餘自有鍵提示(排程第895項B3; debug與funLog視為宣告過); 只列鍵名不取值, 同一tag、鍵每行程一次
    if (debug && knownAll === null) { //rejectUnknown為true而執行至此者已無未宣告之鍵
        let known = readKeys(ropt, 'known')
        if (known !== null) {
            let set = new Set([...known, ...keysOwn, ...removed.map((x) => x[0])]) //已移除之鍵值為undefined、null(視為未給)者不列為未宣告
            for (let k of ownKeyNames(opt, set)) {
                let kn = IDENT.test(k) ? k : ''
                let msg = kn !== '' ? `[${tg}] invalid ${nm}.${kn}: unknown option, ignored` : `[${tg}] invalid ${nm}: unknown option, ignored`
                parseNumOpt.warnOnce(`reader-unknown|${JSON.stringify([tg, kn, ...idNm])}`, msg, { fn: tg, reason: 'unknown', key: kn }, funLog, warned)
            }
        }
    }

    //rd, 寬鬆讀取(check非函數為程式誤用, 於呼叫當下拋錯, 第1081項④)
    let rd = (key, def, check, desc, defDesc) => {
        if (typeof check !== 'function') {
            throw new Error(MSG_CHECK)
        }
        chkDef(def)
        let e = entry(key)
        if (e.s === 'absent') {
            return def
        }
        if (e.s === 'given' && runCheck(check, e.v)) {
            return e.v
        }
        warn(key, desc, defDesc, e.s === 'given' ? 'invalid' : 'unreadable')
        return def
    }

    //strictRead, 嚴格讀取之單一實作(rd.strict與其衍生者皆經之, 不另寫一份): 判斷順序為check非函數、opt非一般物件、key非字串、未給取def(def為REQUIRED者拋錯, 規則35)、通過check回傳、其餘拋錯; getDesc回傳種類描述, 只於拋錯時呼叫(規則31); failMsg(選配)為(訊息中之名稱, 讀取結果)=>訊息字串, 未給時為'invalid <name>.<key>: must be <desc>'
    let strictRead = (key, def, check, getDesc, failMsg) => {
        if (typeof check !== 'function') {
            throw new Error(MSG_CHECK)
        }
        if (st === 'invalid' || st === 'unreadable') {
            throw errOpt()
        }
        if (typeof key !== 'string') {
            throw mkErr(`invalid ${nm}.?: must be ${safeText(getDesc(), 200, 'a valid value')}`)
        }
        let e = entry(key)
        if (e.s === 'absent' && def !== REQUIRED) {
            return def
        }
        if (e.s === 'given' && runCheck(check, e.v)) {
            return e.v
        }
        throw mkErr(failMsg === undefined ? `invalid ${nameOf(key)}: must be ${safeText(getDesc(), 200, 'a valid value')}` : failMsg(nameOf(key), e))
    }

    //reqOr, 須由讀取結果分辨未給與有效值者(strictInt、strictNum、strictArr)交給strictRead之def: 必須之鍵照帶, 其餘為undefined(未給時由各函數回傳def)
    let reqOr = (def) => def === REQUIRED ? REQUIRED : undefined

    //strict, 嚴格讀取(K3例外之鍵)
    rd.strict = (key, def, check, desc) => strictRead(key, def, check, () => desc)

    //isBolV, rd.bol與rd.strictBol之判定(同isbol; 不匯入以免加大本模組之匯入閉包)
    let isBolV = (x) => typeof x === 'boolean'

    //bol, 寬鬆版之布林讀取(規則34, 對稱rd.strictBol): 無效取def, 其餘同rd(經之); 預設值描述為String(def)
    rd.bol = (key, def) => rd(key, def, isBolV, 'a boolean', String(def))

    //strictBol、strictFun、strictObj, 嚴格讀取布林、函數、一般物件(規則30): 判定與描述之單一出處, 其餘同rd.strict(經之)
    rd.strictBol = (key, def) => rd.strict(key, def, isBolV, 'a boolean')
    rd.strictFun = (key, def) => rd.strict(key, def, (x) => typeof x === 'function', 'a function')
    rd.strictObj = (key, def) => rd.strict(key, def, (x) => plainKind(x) === 'plain', 'a readable object')

    //int, 整數類執行參數(iseint判定, toInt轉數值, -0為0)
    rd.int = (key, def, spec, desc) => {
        chkDef(def)
        let v = rd(key, undefined, (x) => iseint(x, spec), desc, defText(def))
        return v === undefined ? def : toInt(v)
    }

    //strictInt, 嚴格版之整數讀取(K3例外之整數鍵; 第805項④): 判定同rd.int(iseint), 拋錯之條件與訊息同rd.strict(經之, 不另寫一份); 未給原樣回傳def, 有效者以toInt轉數值(-0為0); 本讀取不警告(iseint對spec無效界值之提示另計)
    rd.strictInt = (key, def, spec, desc) => {
        let v = rd.strict(key, reqOr(def), (x) => iseint(x, spec), desc)
        return v === undefined ? def : toInt(v)
    }

    //num, 非整數數值類執行參數(isenum判定, Number取值, -0為0; 排程第895項B3, 對稱rd.int)
    rd.num = (key, def, spec, desc) => {
        chkDef(def)
        let v = rd(key, undefined, (x) => isenum(x, spec), desc, defText(def))
        return v === undefined ? def : toNum(v)
    }

    //strictNum, 嚴格版之非整數數值讀取(K3例外之數值鍵; 第1037項①): 判定同rd.num(isenum), 拋錯之條件與訊息同rd.strict(經之, 不另寫一份); 未給原樣回傳def, 有效者以toNum轉數值(-0為0); 本讀取不警告(isenum對spec無效界值之提示另計)
    rd.strictNum = (key, def, spec, desc) => {
        let v = rd.strict(key, reqOr(def), (x) => isenum(x, spec), desc)
        return v === undefined ? def : toNum(v)
    }

    //enum, 列舉類(第1081項⑦, 規則15、16): list誤用於呼叫當下拋錯; 其餘同rd(無效取def, debug時警告, desc省略時自動組, 預設值描述由def自動組); 說明文字只於須警告時才組(規則31)
    rd.enum = (key, def, list, desc) => {
        let L = enumList(list)
        chkDef(def)
        let e = entry(key)
        if (e.s === 'absent') {
            return def
        }
        if (e.s === 'given' && inList(L, e.v)) {
            return e.v
        }
        if (debug) {
            warn(key, enumDesc(L, desc), enumDefDesc(def), e.s === 'given' ? 'invalid' : 'unreadable')
        }
        return def
    }

    //strictEnum, 嚴格版之列舉讀取(K3例外之鍵; 第1081項⑦, 規則15、17): list誤用於呼叫當下拋錯; 其餘拋錯之條件與訊息同rd.strict(經strictRead, 不另寫一份); 本讀取不警告; 說明文字只於須拋錯時才組(規則31)
    rd.strictEnum = (key, def, list, desc) => {
        let L = enumList(list)
        return strictRead(key, def, (x) => inList(L, x), () => enumDesc(L, desc))
    }

    //ext, 加掛方法(getOptReader之rd.strictPath)
    if (ext !== null) {
        ext(rd, { nm, names, nameOf, strictRead })
    }

    //arr, 陣列類(規則25): 檢測當下取副本並回傳該副本; 其餘同rd(未給取def, 無效取def並於debug時警告)
    rd.arr = (key, def, spec, desc, defDesc) => {
        let j = arrJudge(spec, desc)
        chkDef(def)
        let e = entry(key)
        if (e.s === 'absent') {
            return def
        }
        if (e.s === 'given' && runCheck(j.check, e.v)) {
            return j.out
        }
        warn(key, j.desc, safeText(defDesc, 200, '') !== '' ? defDesc : defText(def), e.s === 'given' ? 'invalid' : 'unreadable', j.suffix)
        return def
    }

    //strictArr, 嚴格版之陣列讀取(K3例外之鍵, 規則25): 拋錯之條件經strictRead(同rd.strict), 元素不合者訊息指到序號
    rd.strictArr = (key, def, spec, desc) => {
        let j = arrJudge(spec, desc)
        let v = strictRead(key, reqOr(def), j.check, () => j.desc, (n) => `invalid ${n}${j.suffix}: must be ${j.desc}`)
        return v === undefined ? def : j.out
    }

    //warn, 呼叫端之自訂警告(排程第895項B3): 與既有警告同一出口、同一去重表(每行程一次, 或規則28之範圍), 僅debug為true; 訊息不含值由呼叫端之desc、defDesc、lead保證(程式常數)
    //  lead為訊息之開頭(規則26), 未給為'invalid'; 給了'invalid'以外者另計去重, funLog之reason為該字
    rd.warn = (key, desc, defDesc, lead) => {
        if (!debug) {
            return
        }
        let k = safeText(key, KEY_MAX, '?')
        let d = safeText(desc, 200, 'a valid value')
        let dd = safeText(defDesc, 200, '')
        let ld = safeText(lead, 32, 'invalid')
        let tail = dd !== '' ? `, using default ${dd}` : ', ignored'
        let msg = `[${tg}] ${ld} ${nameOf(key)}: must be ${d}${tail}`
        let id = ld === 'invalid' ? `reader-warn|${JSON.stringify([tg, k, d, dd, ...idName(key)])}` : `reader-warn-lead|${JSON.stringify([ld, tg, k, d, dd, ...idName(key)])}`
        parseNumOpt.warnOnce(id, msg, { fn: tg, reason: ld, key: k }, funLog, warned)
    }

    //assertOpt, opt本身給了而非一般物件或不可讀即拋錯, 否則回傳rd供串接(規則23); 不讀任何鍵
    rd.assertOpt = () => {
        if (st === 'invalid' || st === 'unreadable') {
            throw errOpt()
        }
        return rd
    }

    //put, 把鍵k之快照寫入新物件r(rest與pick共用): 一律以defineProperty寫入, 使'__proto__'為自有屬性
    let put = (r, k) => {
        let e = entry(k)
        if (e.s === 'unreadable') {
            //讀取拋錯之鍵照帶為會拋錯之存取器: 略過會使下層之嚴格鍵(寫入目標、刪除時機等)由拒絕變成未給而用預設
            let get = () => {
                throw mkErr(`invalid ${nameOf(k)}: must be a readable value`)
            }
            defProp(r, k, { get, enumerable: true, configurable: true })
        }
        else {
            defProp(r, k, { value: e.v, writable: true, enumerable: true, configurable: true })
        }
    }

    //pick, 依鍵表取快照(規則33): 不列舉opt之鍵, 故不可列舉者亦取得; opt沒有之鍵(entry為ABSENT)不帶
    rd.pick = (keys) => {
        let r = {}
        for (let k of keySet(keys, MSG_KEYS)) {
            if (entry(k) !== ABSENT) {
                put(r, k)
            }
        }
        return r
    }

    //rest, 去掉omit所列鍵後供轉交下層之新物件(規則24): 值取自共用快照
    rd.rest = (omit) => {
        let om = omit === undefined || omit === null ? new Set() : keySet(omit, MSG_OMIT)
        let r = {}
        if (st !== 'object') {
            return r
        }
        let ks = []
        try {
            ks = objKeys(opt)
        }
        catch (err) {
            return r
        }
        for (let k of ks) {
            if (!om.has(k)) {
                put(r, k)
            }
        }
        return r
    }

    //status, 鍵之狀態
    rd.status = (key) => entry(key).s

    //read, 快照之原值
    rd.read = (key) => entry(key).v

    //strictRaw, 快照之原值, 讀不到者拋錯(規則29): 供決定範圍、寫入目標、篩選而其種類由呼叫端自行檢測之鍵; 未給者同rd.read(自有之null照回null)
    rd.strictRaw = (key) => {
        strictRead(key, undefined, () => true, () => 'a readable value')
        return entry(key).v
    }

    //opt, opt本身之狀態
    rd.opt = st

    //REQUIRED, 必須之鍵之標記, 供嚴格讀取之def使用(規則35)
    rd.REQUIRED = REQUIRED

    //debug與funLog僅於本函數呼叫時讀取一次, 供轉傳給下層函數之呼叫端沿用(不再讀opt)
    rd.debug = debug
    rd.funLog = funLog

    return rd
}


//resetWarned, 重設已警告之紀錄(供測試; 與wsemi內部之opt警告共用去重表)
getOptReaderBase.resetWarned = () => {
    parseNumOpt.resetWarned()
}


export { NAME_MAX, KEY_MAX }
export default getOptReaderBase
