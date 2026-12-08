import isenum from './isenum.mjs'
import iseint from './iseint.mjs'
import numRange from './_numRange.mjs'


//本檔為內部使用, 不由index匯出


/**
 * 數字類(dspec〈輸入參數之檢測機制〉§3.2 N2、N2範圍子型、N3; N1之數值部分)之宣告解析、判定與種類描述(單一擁有者; 排程第920項子項1)
 *
 * chkValue、chkValues之數字類判定與_rangeVal、_maxminsLimits皆經本檔, 不各自手寫; 只依賴isenum、iseint與_numRange, 故使用_rangeVal之random*等函數不因此帶入chkValue之其他種類
 *
 * 宣告(decl)之鍵:
 *   int: 是否須為整數(安全整數), strict: 是否只收原始number(N3, 不收數字字串)
 *   lo、loIn: 下界與是否含端點(null為無下界), hi、hiIn: 上界與是否含端點(null為無上界)
 *   desc: 失敗訊息之種類描述(V19固定詞彙, 只含宣告之界值, 不含輸入值)
 *
 * 判定(numJudge):
 *   非strict: 整數以iseint(v)、非整數以isenum(v)判定(數字字串去頭尾空白後Number(…)取值, 不收'0x10'、'Infinity'、包裝物件等, 見isenum), 有效回Number(v)
 *   strict: typeof v === 'number', 整數另須Number.isSafeInteger, 非整數另須Number.isFinite
 *   再依lo、hi比較(不加容差); -0原樣回傳(不轉為0)
 *   無效回NaN(有效值不可能為NaN, 故可作無效標記); 只讀typeof與原始值, 不呼叫被檢測值之方法、不觸發Proxy之陷阱, 對任何輸入皆不拋錯
 */


let MAX_SAFE = numRange.MAX_SAFE


//fmt, 界值轉文字(訊息用; 界值為宣告者所給, 非輸入值)
function fmt(n) {
    return String(n)
}


//rangeDesc, 依宣告產生種類描述
function rangeDesc(d) {
    let lo = d.lo
    let hi = d.hi
    if (d.int) {
        //整數恆為安全整數, 界值等於安全整數界線者視同未限
        if (lo !== null && lo <= -MAX_SAFE) {
            lo = null
        }
        if (hi !== null && hi >= MAX_SAFE) {
            hi = null
        }
        if (lo === null && hi === null) {
            return 'an integer'
        }
        if (hi === null && lo === 1) {
            return 'a positive integer'
        }
        if (hi === null && lo === 0) {
            return 'a non-negative integer'
        }
        if (lo !== null && hi !== null) {
            return `an integer from ${fmt(lo)} to ${fmt(hi)}`
        }
        if (lo !== null) {
            return `an integer >= ${fmt(lo)}`
        }
        return `an integer <= ${fmt(hi)}`
    }
    if (lo === null && hi === null) {
        return d.strict ? 'a finite number' : 'a valid number'
    }
    if (hi === null && lo === 0 && !d.loIn) {
        return 'a positive number'
    }
    if (hi === null && lo === 0 && d.loIn) {
        return 'a non-negative number'
    }
    if (lo !== null && hi !== null && d.loIn && d.hiIn) {
        return `a number from ${fmt(lo)} to ${fmt(hi)}`
    }
    let ps = []
    if (lo !== null) {
        ps.push(`${d.loIn ? '>=' : '>'} ${fmt(lo)}`)
    }
    if (hi !== null) {
        ps.push(`${d.hiIn ? '<=' : '<'} ${fmt(hi)}`)
    }
    return `a number ${ps.join(' and ')}`
}


//mk, 建立凍結之宣告
function mk(int, strict, lo, loIn, hi, hiIn) {
    let d = { int, strict, lo, loIn, hi, hiIn, desc: '' }
    d.desc = rangeDesc(d)
    return Object.freeze(d)
}


//無範圍之宣告(載入時建立, 未給範圍時不配置物件)
let DECL = Object.freeze({
    N2: mk(false, false, null, true, null, true),
    N2_INT: mk(true, false, null, true, null, true),
    N3: mk(false, true, null, true, null, true),
    N3_INT: mk(true, true, null, true, null, true),
})


//tighterLo, 取較緊之下界: 值較大者; 同值時不含端點者較緊
function tighterLo(r, v, incl) {
    if (r.lo === null || v > r.lo || (v === r.lo && !incl)) {
        r.lo = v
        r.loIn = incl
    }
}


//tighterHi, 取較緊之上界: 值較小者; 同值時不含端點者較緊
function tighterHi(r, v, incl) {
    if (r.hi === null || v < r.hi || (v === r.hi && !incl)) {
        r.hi = v
        r.hiIn = incl
    }
}


/**
 * 解析數字類宣告
 *
 * @param {Object} o 輸入已讀出之宣告值{ int, use, min, max, gt, lt }(呼叫端已以自有資料屬性讀出, 各鍵undefined或null為未給)
 * @param {Boolean} strict 輸入是否為N3(只收原始number)
 * @returns {Object} 回傳宣告物件, 或{ err }(err為不含前綴之訊息, 如'invalid opt.min: must be a valid number')
 */
function numDecl(o, strict) {

    //int
    let int = o.int
    if (int === undefined || int === null) {
        int = false
    }
    else if (int !== true && int !== false) {
        return { err: 'invalid opt.int: must be a boolean' }
    }

    let given = (k) => o[k] !== undefined && o[k] !== null

    //未給use與界值, 用載入時建立之宣告
    if (!given('use') && !given('min') && !given('max') && !given('gt') && !given('lt')) {
        if (strict) {
            return int ? DECL.N3_INT : DECL.N3
        }
        return int ? DECL.N2_INT : DECL.N2
    }

    //gt、lt只用於非整數(iseint以min:1即可表達正整數, 規格§7.1)
    if (int && given('gt')) {
        return { err: 'invalid opt.gt: must not be given with opt.int' }
    }
    if (int && given('lt')) {
        return { err: 'invalid opt.lt: must not be given with opt.int' }
    }

    let r = { lo: null, loIn: true, hi: null, hiIn: true }

    //use, 依int取isenum或iseint之範圍表(與界值取交集)
    if (given('use')) {
        let table = int ? numRange.EINT_USE : numRange.ENUM_USE
        let names = int ? numRange.EINT_USE_NAMES : numRange.ENUM_USE_NAMES
        let use = o.use
        if (typeof use !== 'string' || !Object.prototype.hasOwnProperty.call(table, use)) {
            return { err: `invalid opt.use: must be one of ${names.map((s) => `'${s}'`).join(', ')}` }
        }
        let t = table[use]
        if (t.min !== undefined) {
            tighterLo(r, t.min, true)
        }
        if (t.gt !== undefined) {
            tighterLo(r, t.gt, false)
        }
        if (t.max !== undefined) {
            tighterHi(r, t.max, true)
        }
        if (t.lt !== undefined) {
            tighterHi(r, t.lt, false)
        }
    }

    //界值: 整數宣告須為有效整數(安全整數), 否則為有效數字; 取轉換值
    let bound = (k) => {
        let v = o[k]
        if (int ? !iseint(v) : !isenum(v)) {
            return { err: `invalid opt.${k}: must be ${int ? 'an integer' : 'a valid number'}` }
        }
        return { n: Number(v) }
    }
    for (let [k, isLo, incl] of [['min', true, true], ['gt', true, false], ['max', false, true], ['lt', false, false]]) {
        if (!given(k)) {
            continue
        }
        let b = bound(k)
        if (b.err) {
            return b
        }
        if (isLo) {
            tighterLo(r, b.n, incl)
        }
        else {
            tighterHi(r, b.n, incl)
        }
    }

    //範圍為空: 只有一端而無任何有限數可滿足者(不含端點之下界為Number.MAX_VALUE、上界為-Number.MAX_VALUE; 外審sol #08)亦同
    if ((r.lo === Number.MAX_VALUE && !r.loIn) || (r.hi === -Number.MAX_VALUE && !r.hiIn)) {
        return { err: 'invalid opt: must declare a non-empty range' }
    }
    if (r.lo !== null && r.hi !== null) {
        if (r.lo > r.hi || (r.lo === r.hi && (!r.loIn || !r.hiIn))) {
            return { err: 'invalid opt: must declare a non-empty range' }
        }
    }

    return mk(int, strict, r.lo, r.loIn, r.hi, r.hiIn)
}


/**
 * 數字類判定
 *
 * @param {*} v 輸入被檢測值
 * @param {Object} d 輸入宣告(numDecl或DECL之回傳)
 * @returns {Number} 回傳有效之轉換值, 無效回NaN
 */
function numJudge(v, d) {
    let n
    if (d.strict) {
        if (typeof v !== 'number' || (d.int ? !Number.isSafeInteger(v) : !Number.isFinite(v))) {
            return NaN
        }
        n = v
    }
    else {
        if (d.int ? !iseint(v) : !isenum(v)) {
            return NaN
        }
        n = Number(v)
    }
    if (d.lo !== null && (d.loIn ? n < d.lo : n <= d.lo)) {
        return NaN
    }
    if (d.hi !== null && (d.hiIn ? n > d.hi : n >= d.hi)) {
        return NaN
    }
    return n
}


export { DECL, numDecl, numJudge }
