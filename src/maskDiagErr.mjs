import maskDiagCopy from './maskDiagCopy.mjs'
import {
    MASK, LIM, NONE, STACK_GETTER, RE_SOURCE, MAP_ENTRIES, SET_VALUES, MAP_IT_NEXT, SET_IT_NEXT,
    gd, hasOwn, tryCall, isObjLike, isProxy, ownData, protoChain, protoDesc, unbox, kindOf, className, errCtorOf, stackReadable, readStack, isIndexKey, symDesc, isCredKey, pickList, getCtx, maskStr,
    MODE_KEY, BUDGET_KEY, SELF_TEXT_KEY, isRootObjProto, isClassProto, isTextFn, defText, defKey, markDropped, isSharedConn
} from './_diagKit.mjs'


//keyDirty, 鍵是否含應遮罩者(陣列之正規索引除外)
let keyDirty = (k, isArr, ctx) => {
    if (typeof k === 'string') {
        return !(isArr && isIndexKey(k)) && maskStr(k, ctx) !== k
    }
    let d = symDesc(k)
    return d !== undefined && maskStr(d, ctx) !== d
}


//valDirty, 原始值是否含應遮罩者
let valDirty = (v, ctx) => {
    if (typeof v === 'string') {
        return maskStr(v, ctx) !== v
    }
    if (typeof v === 'number' || typeof v === 'bigint') {
        return ctx.mt.nums.has(String(v))
    }
    if (typeof v === 'symbol') {
        let d = symDesc(v)
        return d !== undefined && maskStr(d, ctx) !== d
    }
    return false
}


//arrLen, 陣列之length(自有資料屬性)
let arrLen = (v) => {
    let dl = gd(v, 'length')
    return dl !== undefined && hasOwn(dl, 'value') ? dl.value : 0
}


//isCredVal, 憑證鍵名之值是否需遮(空值與已遮者不需)
let isCredVal = (k, x) => {
    return isCredKey(k, x) && x !== undefined && x !== null && x !== '' && x !== MASK
}


//STD_KEYS, name、message以外之標準欄位(排程第1014項): code(Web IDL之DOMException、Node之系統錯誤)、cause(ES2022)、errors(AggregateError), 亦即下游序列化錯誤時讀取者;
//  只在原型存取器上者以getter取值: 納入需處理之檢查(同name、message; 排程第1030項), 建副本時以同一次取值定義於副本(見fix)
let STD_KEYS = ['code', 'cause', 'errors']


//protoAcc, 錯誤無自有k(name、message與STD_KEYS)而原型鏈上首個k為存取器時, 以原物件呼叫其getter一次取值(排程第920項子項4: DOMException等之name、message只在原型存取器上)
//回傳null: 有自有k、原型鏈上無k或首個k為資料屬性(類別定義之一部分, 不在檢查範圍); { ok: true, val }: 取得之值(無getter者為undefined); { ok: false }: getter拋錯(另帶found: true)、原型鏈遇可偵測之Proxy、原型鏈超過上限(LIM.proto層)而未找到k或讀取拋錯(fail-closed)
let protoAcc = (v, k) => {
    try {
        if (gd(v, k) !== undefined) {
            return null
        }
        let d = protoDesc(v, k)
        if (d === NONE) {
            return { ok: false } //原型鏈超過上限而未走到底者無從確認無k(其後可能有存取器), 視為需處理(外審sol #02b)
        }
        if (d === null || hasOwn(d, 'value')) {
            return null
        }
        if (typeof d.get !== 'function') {
            return { ok: true, val: undefined }
        }
        try {
            let val = Reflect.apply(d.get, v, [])
            markDropped(val) //取得之原生Promise即標記已處理: 其恆為需處理而不交出原值; 錯誤經copyOf者(如置於Map內)之副本不沿用此值, 事後無處可標
            return { ok: true, val }
        }
        catch (err) {
            markDropped(err) //getter拋出之值亦捨棄: 原生Promise標記已處理
            return { ok: false, found: true } //確有該存取器而getter拋錯
        }
    }
    catch (err) {
        return { ok: false }
    }
}


//accOf, 錯誤之原型存取器name、message(同一次呼叫內每個錯誤只取一次, 檢查與副本共用同一結果)
let accOf = (v, c) => {
    let a = c.acc.get(v)
    if (a === undefined) {
        a = { name: protoAcc(v, 'name'), message: protoAcc(v, 'message') }
        c.acc.set(v, a)
    }
    return a
}


//stdOf, 錯誤之原型存取器STD_KEYS(同一次呼叫內每個錯誤只取一次, 檢查與副本共用同一結果)
let stdOf = (v, c) => {
    let a = c.std.get(v)
    if (a === undefined) {
        a = STD_KEYS.map((k) => [k, protoAcc(v, k)])
        c.std.set(v, a)
    }
    return a
}


//accText, 原型存取器取得之值於副本之值: getter拋錯為'[Getter/Setter]'、字串遮罩、undefined原樣、其餘(物件等)為'[Object]'(原生Promise已於protoAcc取值時標記)
let accText = (a, c) => {
    if (!a.ok) {
        return '[Getter/Setter]'
    }
    if (typeof a.val === 'string') {
        return maskStr(a.val, c.ctx)
    }
    if (a.val === undefined) {
        return undefined
    }
    return '[Object]'
}


//TEXT_KEYS, 呼叫端取物件之文字時所經之方法: JSON.stringify()用toJSON, String()與樣板字串用toString
const TEXT_KEYS = ['toJSON', 'toString']

//TEXT_KINDS, 另以TEXT_KEYS所得之文字檢查之種類(kindOf之結果與函數): 錯誤、陣列、Map、Set以外者; 其餘種類(二進位、Promise、不透明物件等)本恆為需處理
const TEXT_KINDS = ['object', 'date', 'regexp', 'boxed', 'function']

//TEXT_BUILTIN, 不呼叫之內建方法: 所得文字不出自使用端程式(正規式之原始式、包裝值另於dirtyCore檢查; 函數之原始碼與日期之文字非外來資料)
const TEXT_BUILTIN = [...[Object, Function, Date, RegExp].map((C) => C.prototype.toString), Date.prototype.toJSON]


//HIDES, 陣列元素之副本(沿用類別之原型)須遮蔽之方法與標籤 → 遮蔽之值: 類別自訂者可能取自閉包或私有欄位(交出憑證或拋錯); JSON.stringify()用toJSON,
//  String()與樣板字串用Symbol.toPrimitive、toString、valueOf, util.inspect()與console用Symbol.for('nodejs.util.inspect.custom')與Symbol.toStringTag
const HIDES = new Map([
    ['toJSON', undefined],
    ['toString', Object.prototype.toString],
    ['valueOf', Object.prototype.valueOf],
    ['toLocaleString', Object.prototype.toLocaleString],
    [Symbol.toPrimitive, undefined],
    [Symbol.toStringTag, undefined],
    [Symbol.for('nodejs.util.inspect.custom'), undefined],
])

//isHide, 物件v(isInst所判定者, 其原型鏈可確認)之k(HIDES之鍵)是否須於副本遮蔽, 不呼叫: 自有者為函數或存取器(其餘為資料, 依自有屬性之規則複製); 繼承者為Object.prototype以外之任何定義
//  沒有該鍵者(繼承null之類別)以Object.prototype之方法補上, 否則對副本取String()會拋TypeError
let isHide = (v, k) => {
    let d = gd(v, k)
    if (d !== undefined) {
        return !hasOwn(d, 'value') || typeof d.value === 'function'
    }
    d = protoDesc(v, k)
    if (d === null) {
        return HIDES.get(k) !== undefined
    }
    return !hasOwn(d, 'value') || d.value !== Object.prototype[k]
}


//ERR_VIEW_KEYS, util.inspect()與console印出原型鏈含Error.prototype之物件時自原型鏈讀取之欄位
const ERR_VIEW_KEYS = ['name', 'message', 'stack']


//TEXT_NATIVE, 內建類別之取文字方法: 原型上為此者不是類別自訂
const TEXT_NATIVE = [Object.prototype.toString, Error.prototype.toString, Array.prototype.toString, Object.prototype.valueOf]

//TEXT_ERR、TEXT_OBJ, 副本用以遮住類別之取文字方法之Symbol.toPrimitive: 錯誤為內建之文字(取副本已遮罩之name、message), 其餘為固定之文字
const TEXT_ERR = function() {
    return Reflect.apply(Error.prototype.toString, this, [])
}
const TEXT_OBJ = () => '[object Object]'

//hideText, 副本r(種類kind)不帶入自有之取文字方法k(描述子d; isTextFn所判定者)時, 以不可列舉之自有鍵遮住類別原型上原由其遮住之自訂方法: 該等方法可能取自閉包或私有欄位(交出憑證或拋錯), 而原物件取文字時不會用到
//  toString與值為undefined、null之Symbol.toPrimitive只遮住原型上之同名方法; 其餘之Symbol.toPrimitive(函數、存取器)為原物件取文字之唯一途徑, 原型上之toString、valueOf亦由其遮住, 故不以undefined而以函數遮住三者
let hideText = (r, k, d, kind) => {
    let isCustom = (kp) => {
        let dp = protoDesc(r, kp)
        return dp !== null && (dp === NONE || !TEXT_NATIVE.includes(dp.value)) //存取器之描述子無value
    }
    let isError = kind === 'error'
    if (k === 'toString') {
        if (isCustom(k)) {
            defKey(r, k, isError ? Error.prototype.toString : Object.prototype.toString, false)
        }
        return
    }
    let isFn = !hasOwn(d, 'value') || typeof d.value === 'function'
    if ((isFn ? [k, 'toString', 'valueOf'] : [k]).some(isCustom)) {
        defKey(r, k, isFn ? (isError ? TEXT_ERR : TEXT_OBJ) : undefined, false)
    }
}


//textFn, 取物件自有或繼承之k(TEXT_KEYS之一), 不呼叫: 無此方法(含該鍵不是函數)或為TEXT_BUILTIN者為null; 無從確認者(該鍵為存取器、方法為可偵測之Proxy、原型鏈見protoDesc之NONE)為NONE
let textFn = (v, k) => {
    let d = gd(v, k) || protoDesc(v, k)
    if (d === null) {
        return null
    }
    if (d === NONE || !hasOwn(d, 'value') || isProxy(d.value)) {
        return NONE
    }
    return typeof d.value !== 'function' || TEXT_BUILTIN.includes(d.value) ? null : d.value
}


//textOf, 呼叫textFn所得之方法一次取其回傳值; 同一次呼叫內每個物件之每個方法只呼叫一次, 其後沿用
//回傳null: 無此方法; { ok: true, val }: 回傳值; { ok: false }: 呼叫拋錯或無從確認
let textOf = (v, k, c) => {
    let rec = c.txt.get(v)
    if (rec === undefined) {
        rec = Object.create(null) //鍵含toString, 不可帶Object.prototype
        c.txt.set(v, rec)
    }
    if (rec[k] === undefined) {
        rec[k] = callText(v, k)
    }
    return rec[k]
}
let callText = (v, k) => {
    try {
        let fn = textFn(v, k)
        if (fn === null) {
            return null
        }
        if (fn === NONE) {
            return { ok: false }
        }
        let val = Reflect.apply(fn, v, k === 'toJSON' ? [''] : [])
        return { ok: true, val } //回傳之原生Promise於outDirty標記已處理
    }
    catch (err) {
        markDropped(err)
        return { ok: false }
    }
}


//textDirty, 物件以TEXT_KEYS所得之文字是否需處理(同一次呼叫內每個物件只判定一次); 呼叫端自行取文字並遮罩者(SELF_TEXT_KEY)不檢查
let textDirty = (v, c) => {
    if (c.selfText) {
        return false
    }
    let r = c.txtDirty.get(v)
    if (r === undefined) {
        r = TEXT_KEYS.some((k) => {
            let a = textOf(v, k, c)
            return a !== null && (!a.ok || outDirty(a.val, c))
        })
        c.txtDirty.set(v, r)
    }
    return r
}


//stackOf, 內建stack存取器(自有屬性描述子d)之文字: 可安全讀取時讀之(V8首次讀取時以當時之message格式化並快取, 其後改message即與快取不一致);
//不可讀(使用端之prepareStackTrace等)時依設計前提視為由已檢查之name、message與程式位置組成而回''; 不是內建stack存取器者回null
let stackOf = (v, k, d) => {
    if (k !== 'stack' || STACK_GETTER === null || d.get !== STACK_GETTER) {
        return null
    }
    let s = stackReadable(v) ? STACK_GETTER.call(v) : ''
    return typeof s === 'string' ? s : ''
}


//errVals, 錯誤視為一般物件時須檢查之各值(outDirty用; 不呼叫錯誤自帶之toJSON): 自有屬性(含不可列舉之message、stack)與只在原型存取器上之name、message、code、cause、errors; 已知須處理或無從確認者回null
let errVals = (v, c) => {
    let ms = [...Object.values(accOf(v, c)), ...stdOf(v, c).map((x) => x[1])].filter((x) => x !== null)
    let ks = Reflect.ownKeys(v)
    c.tn += ks.length + 1
    if (ms.some((x) => !x.ok) || c.tn > LIM.nodes) {
        return null
    }
    let rs = ms.map((x) => x.val)
    for (let k of ks) {
        let d = gd(v, k)
        if (d === undefined) {
            continue
        }
        let s = hasOwn(d, 'value') ? d.value : stackOf(v, k, d)
        if ((s === null && !hasOwn(d, 'value')) || keyDirty(k, false, c.ctx) || isCredVal(k, s)) {
            return null
        }
        rs.push(s)
    }
    return rs
}


//outDirty, 方法之回傳值所成之文字是否含應遮罩者: 原始值直接檢查; 物件依JSON.stringify之走訪範圍(自有可列舉之字串鍵; 內層物件有toJSON者取其回傳值, 函數略去)逐鍵逐值檢查
//其內之錯誤先換成一般物件(errVals)再檢查, 不呼叫其toJSON(同錯誤在其他位置之處理)
//不實際序列化: 內層物件之方法亦只呼叫一次、循環與深度不使其拋錯、成本有上限、憑證鍵名之空值(如{ token: null })不誤判
//存取器、可偵測之Proxy、內容無法以文字檢查者(二進位、不透明物件)與超過上限者為需處理; 節點另計(c.tn, 上限LIM.nodes), 不耗用物件自身檢查之預算
let outDirty = (val, c) => {
    let seen = new Set()
    let xs = [{ x: val, raw: true }] //raw: 已是toJSON之回傳值, JSON.stringify不再呼叫其toJSON
    while (xs.length > 0) {
        let { x, raw } = xs.pop()
        if (!isObjLike(x)) {
            if (valDirty(x, c.ctx)) {
                return true
            }
            continue
        }
        markDropped(x) //方法所給之原生Promise不交出: 標記已處理
        let kind = typeof x === 'function' && !isProxy(x) ? 'function' : kindOf(x)
        if (['proxy', 'masked', 'binary', 'opaque'].includes(kind)) {
            return true
        }
        if (kind === 'error') {
            let vs = seen.has(x) ? [] : errVals(x, c)
            if (vs === null) {
                return true
            }
            seen.add(x)
            xs.push(...vs.map((y) => ({ x: y, raw: false })))
            continue
        }
        if (!raw) {
            let a = textOf(x, 'toJSON', c)
            if (a !== null) {
                if (!a.ok) {
                    return true
                }
                xs.push({ x: a.val, raw: true })
                continue
            }
        }
        if (kind === 'function' || seen.has(x)) {
            continue
        }
        seen.add(x)
        if (kind === 'boxed') {
            xs.push({ x: unbox(x), raw: true })
            continue
        }
        let isArr = kind === 'array'
        if (isArr && arrLen(x) > LIM.nodes - c.tn) {
            return true
        }
        let ks = Reflect.ownKeys(x)
        c.tn += ks.length + 1
        if (c.tn > LIM.nodes) {
            return true
        }
        for (let k of ks) {
            let d = gd(x, k)
            if (typeof k !== 'string' || d === undefined || !d.enumerable) {
                continue
            }
            if (!hasOwn(d, 'value') || keyDirty(k, isArr, c.ctx) || isCredVal(k, d.value)) {
                return true
            }
            xs.push({ x: d.value, raw: false })
        }
    }
    return false
}


//dirty, 是否需處理(fail-closed: 無法檢查者視為需處理): 遞迴走全部自有屬性(函數亦檢查其自有屬性); 同一次呼叫共用一份節點預算與結果記憶(結果沿用, 成本受節點預算所限)
//自有存取器(內建stack存取器除外)、可偵測之Proxy、Map與Set、超過深度或節點上限、檢查拋錯皆為需處理
//結果記憶: 需處理恆可記; 不需處理只在其子樹未指回進行中之祖先時才記(指回祖先者之結果取決於祖先, 祖先需處理時其副本不可同參照交出該子樹)
//指回祖先之不需處理另記為暫定(所指最淺祖先之位置與其該次檢查之序號), 只在該祖先之同一次檢查仍進行中時沿用(其間兄弟皆不需處理, 免重複檢查而耗盡節點預算), 沿用時亦傳遞其所指之祖先
let dirty = (v, c, depth) => {
    if (!isObjLike(v)) {
        return valDirty(v, c.ctx)
    }
    let st = c.st
    let i = st.stack.indexOf(v)
    if (i >= 0) {
        st.low = Math.min(st.low, i) //祖先已在檢查中: 記下所指之最淺祖先
        return false
    }
    if (st.memo.has(v)) {
        return st.memo.get(v)
    }
    let e = st.prov.get(v)
    if (e !== undefined && st.ids[e.low] === e.id) {
        st.low = Math.min(st.low, e.low)
        return false
    }
    let low = st.low
    let pos = st.stack.length //v於檢查中之位置
    st.low = Infinity
    let r = dirtyCore(v, c, depth)
    if (r || st.low >= pos) {
        st.memo.set(v, r)
    }
    else {
        st.prov.set(v, { low: st.low, id: st.ids[st.low] })
    }
    st.low = Math.min(low, st.low)
    return r
}

//push, 進入檢查(v與該次檢查之序號; 序號使暫定之記憶只對同一次檢查有效)
let push = (st, v) => {
    st.stack.push(v)
    st.ids.push(++st.seq)
}
let pop = (st) => {
    st.stack.pop()
    st.ids.pop()
}
let dirtyCore = (v, c, depth) => {
    let st = c.st
    let ctx = c.ctx
    if (depth > LIM.errDepth || st.n >= LIM.errNodes) {
        return true
    }
    st.n++
    let kind = typeof v === 'function' && !isProxy(v) ? 'function' : kindOf(v) //函數不經判型(無util時其自有不可列舉length會被判為不攤開之節點), 只檢查其自有屬性
    if (kind === 'proxy' || kind === 'masked') {
        return true
    }
    if (kind === 'binary') {
        return true //二進位之內容無法以文字檢查(fail-closed; 副本為[Binary n bytes])
    }
    if (kind === 'promise' || kind === 'opaque') {
        return true //內容無法同步檢查(Promise之結果、WeakMap等、迭代器與生成器之後續值, fail-closed; 副本為[Promise]、[Object])
    }
    if (kind === 'object' && isSharedConn(v)) {
        return true //共用之連線資源含他請求之資料, 不檢查其內容(副本為[Object]; R-DIAG-01規則29)
    }
    if ((kind === 'map' || kind === 'set') && collDirty(v, kind, c, depth)) {
        return true
    }
    if (kind === 'boxed') {
        let p = unbox(v)
        if (p === NONE || valDirty(p, ctx)) {
            return true
        }
    }
    if (kind === 'regexp') {
        let s = tryCall(RE_SOURCE, v)
        if (typeof s !== 'string' || maskStr(s, ctx) !== s) {
            return true
        }
    }
    if (TEXT_KINDS.includes(kind) && textDirty(v, c)) {
        return true //置於取自有鍵之前(方法可新增自有屬性)
    }
    //其餘(物件、陣列、錯誤、Map、Set、Date、包裝物件、RegExp、Promise等)皆檢查其自有屬性
    let isArr = kind === 'array'
    if (isArr && arrLen(v) > LIM.errNodes - st.n) {
        return true //過長之陣列不列舉其鍵(成本與length無關), 視為需處理
    }
    let ks = Reflect.ownKeys(v)
    if (ks.length > LIM.errNodes - st.n) {
        return true
    }
    push(st, v)
    try {
        if (kind === 'error') {
            //無自有name、message而只在原型存取器上者(DOMException等), 以getter取得之值檢查(getter拋錯為需處理); 置於push之後, getter回傳自身者以進行中之祖先處理
            let a = accOf(v, c)
            for (let x of [a.name, a.message]) {
                if (x !== null && (!x.ok || dirty(x.val, c, depth + 1))) {
                    return true
                }
            }
            //code、cause、errors只在原型存取器上者同以getter取得之值檢查(排程第1030項; getter拋錯或原型鏈無從確認者為需處理); 三鍵皆非憑證鍵名, 不另判isCredVal
            for (let [, x] of stdOf(v, c)) {
                if (x !== null && (!x.ok || dirty(x.val, c, depth + 1))) {
                    return true
                }
            }
            //getter執行後重取自有鍵(getter可新增自有屬性, 如自有message; 外審sol #02a)
            ks = Reflect.ownKeys(v)
            if (ks.length > LIM.errNodes - st.n) {
                return true
            }
        }
        for (let k of ks) {
            st.n++
            if (keyDirty(k, isArr, ctx)) {
                return true
            }
            let d = gd(v, k)
            if (d === undefined) {
                continue
            }
            if (!hasOwn(d, 'value')) {
                let s = kind === 'error' ? stackOf(v, k, d) : null
                if (s === null || valDirty(s, ctx)) {
                    return true
                }
                continue
            }
            if (isCredVal(k, d.value) || dirty(d.value, c, depth + 1)) {
                return true
            }
        }
        return false
    }
    finally {
        pop(st)
    }
}


//collDirty, Map與Set之內容(以內建entries、values與迭代器之next走訪, 計入節點預算; 鍵、值與Map之憑證鍵名之值)
let collDirty = (v, kind, c, depth) => {
    let st = c.st
    let isMap = kind === 'map'
    let it = (isMap ? MAP_ENTRIES : SET_VALUES).call(v)
    let next = isMap ? MAP_IT_NEXT : SET_IT_NEXT
    push(st, v)
    try {
        for (;;) {
            let x = next.call(it)
            if (x.done) {
                return false
            }
            if (++st.n >= LIM.errNodes) {
                return true
            }
            if (isMap) {
                let [k, val] = x.value
                if (dirty(k, c, depth + 1) || isCredVal(k, val) || dirty(val, c, depth + 1)) {
                    return true
                }
            }
            else if (dirty(x.value, c, depth + 1)) {
                return true
            }
        }
    }
    finally {
        pop(st)
    }
}


//copyOf, 需處理之非錯誤值以maskDiagCopy同規則複製(reject模式: 不併入錯誤自帶之路徑、不用路徑類樣式; 同一次呼叫共用節點預算)
let copyOf = (x, c) => {
    return maskDiagCopy(x, c.list, c.copyOpt)
}


//isNameSafe, 類別C之名稱是否可由副本帶出(util.inspect()與console會讀取並印出): 須為字串資料屬性(自有或繼承)且不含應遮罩者; 沒有名稱者亦可; 存取器(取得之值不經檢查, 亦可能拋錯)、非字串之值、可偵測之Proxy與無從確認者皆否
let isNameSafe = (C, ctx) => {
    if (isProxy(C)) {
        return false
    }
    let d = gd(C, 'name') || protoDesc(C, 'name')
    if (d === null) {
        return true
    }
    return d !== NONE && hasOwn(d, 'value') && typeof d.value === 'string' && !valDirty(d.value, ctx)
}


//isInst, 是否為類別之實例而副本可沿用其原型(陣列之元素保型用): 原型為類別之原型, 而非null或Object.prototype(含跨realm者); 下列者不算, 依maskDiagCopy同規則複製:
//  原型鏈有可偵測之Proxy, 或超過上限(LIM.proto層)而未走到底; 鏈上任一類別之名稱不可帶出(isNameSafe);
//  繼承Error.prototype而非內建錯誤(沒有[[ErrorData]], 如util.inherits之寫法)且ERR_VIEW_KEYS任一於原型鏈上不是「不含應遮罩者之字串資料屬性」: 印出時會讀取, 存取器可能自閉包交出憑證, 資料可能即含憑證或為取文字時交出憑證之物件
let isInst = (x, ctx) => {
    let p = Object.getPrototypeOf(x)
    if (p === null || !isClassProto(p) || isRootObjProto(p)) {
        return false
    }
    let ch = protoChain(x)
    if (ch.some((y) => isProxy(y)) || Object.getPrototypeOf(ch[ch.length - 1]) !== null) {
        return false
    }
    let hasBadName = ch.some((y) => {
        let C = ownData(y, 'constructor')
        return typeof C === 'function' && !isNameSafe(C, ctx)
    })
    let hasBadView = x instanceof Error && ERR_VIEW_KEYS.some((k) => {
        let d = protoDesc(x, k)
        return d !== null && !(hasOwn(d, 'value') && typeof d.value === 'string' && !valDirty(d.value, ctx))
    })
    return !hasBadName && !hasBadView
}


//fixVal, 副本之屬性值: 憑證鍵名之值為***、字串遮罩、數字秘密為***、錯誤遞迴、其餘需處理之物件以copyOf複製、不需處理者同參照
//isItem為陣列之元素: 類別之實例而需處理者以fix複製(沿用其原型), 使同一陣列之各元素同形(需處理與否取決於到達之路徑與內容, 不需處理者為原物件而保有類別)
let fixVal = (x, k, c, depth, isItem = false) => {
    if (isCredVal(k, x)) {
        markDropped(x) //原值捨棄: 原生Promise標記已處理
        return MASK
    }
    if (typeof x === 'string') {
        return maskStr(x, c.ctx)
    }
    if (typeof x === 'number' || typeof x === 'bigint') {
        return c.ctx.mt.nums.has(String(x)) ? MASK : x
    }
    if (typeof x === 'symbol') {
        let d = symDesc(x)
        let m = d === undefined ? d : maskStr(d, c.ctx)
        return m === d ? x : Symbol(m)
    }
    if (!isObjLike(x)) {
        return x
    }
    if (c.map.has(x)) {
        return c.map.get(x) //祖先之副本(循環)
    }
    if (!dirty(x, c, depth + 1)) {
        return x
    }
    let kx = typeof x === 'function' ? 'function' : kindOf(x) //需處理之函數以copyOf為[Function]
    //陣列逐項處理, 使其內之錯誤(如AggregateError.errors)亦保型; 其元素已達深度上限者整個以copyOf複製, 否則只有另經較淺路徑檢查過者為原物件, 與其餘(拷貝)不同形
    if (depth + (kx === 'array' ? 1 : 0) < LIM.errDepth && (kx === 'error' || kx === 'array' || (isItem && kx === 'object' && isInst(x, c.ctx)))) {
        return fix(x, c, depth + 1, isItem)
    }
    return copyOf(x, c)
}


//fixKey, 副本之鍵(陣列之正規索引原樣)
let fixKey = (k, c, isArr) => {
    if (typeof k === 'string') {
        return isArr && isIndexKey(k) ? k : maskStr(k, c.ctx)
    }
    let d = symDesc(k)
    let m = d === undefined ? d : maskStr(d, c.ctx)
    return m === d ? k : Symbol(m)
}


//fix, 錯誤或物件之副本: 錯誤以Reflect.construct(內建錯誤類別, [遮罩後message], NewTarget)建立(具[[ErrorData]]且instanceof同類), 其餘物件以Object.create(原型);
//只沿用類別之原型或null(資料物件作原型者其繼承資料會隨副本交出, 改用內建原型); 自有屬性逐一定義(同名者以序號保留), 複製之鍵數以節點上限為界
//物件之toJSON、toString所得之文字需處理(textDirty)者以拷貝之規則複製(不沿用原型與其函數); 陣列之元素(isItem)仍沿用原型(各元素同形), 而於副本遮蔽取文字之各方法(HIDES)
let fix = (v, c, depth, isItem = false) => {
    let kind = kindOf(v)
    let isArr = kind === 'array'
    if ((kind !== 'error' && kind !== 'object' && !isArr) || (isArr && arrLen(v) > LIM.errNodes) || (kind === 'object' && isSharedConn(v))) {
        return copyOf(v, c) //過長之陣列以拷貝之規則(成本與length無關); 共用之連線資源由拷貝之規則替換為[Object]
    }
    let hides = [] //副本須遮蔽之方法
    if (kind === 'object') {
        if (isItem && Reflect.ownKeys(v).length > LIM.errNodes - c.cn) {
            return '[Truncated]' //鍵數已不足: 資料不全之實例其原型之存取器會拋錯
        }
        if (isItem) {
            hides = [...HIDES.keys()].filter((k) => isHide(v, k))
        }
        else if (textDirty(v, c)) {
            return copyOf(v, c) //檢查時已超過深度或節點上限者於此才判定
        }
    }
    let proto = Object.getPrototypeOf(v)
    let r
    let msgVal
    let nameVal
    let acc = kind === 'error' ? accOf(v, c) : null
    let std = kind === 'error' ? stdOf(v, c) : null //置於重取自有鍵之前(getter可新增自有屬性)
    if (isArr) {
        r = []
    }
    else if (kind === 'error') {
        let dm = gd(v, 'message')
        if (dm !== undefined) {
            if (hasOwn(dm, 'value') && typeof dm.value !== 'string') {
                markDropped(dm.value) //非字串之message不交出: 原生Promise標記已處理
            }
            msgVal = hasOwn(dm, 'value') ? (typeof dm.value === 'string' ? maskStr(dm.value, c.ctx) : '[Object]') : '[Getter/Setter]'
        }
        else if (acc.message !== null) {
            msgVal = accText(acc.message, c) //只在原型存取器上者(檢查時取得之值)
        }
        if (acc.name !== null) {
            nameVal = accText(acc.name, c)
        }
        let C = errCtorOf(v)
        let p = isClassProto(proto) ? proto : C.prototype
        let NT = function() {}
        NT.prototype = p === null ? Error.prototype : p
        let args = msgVal === undefined ? [] : [msgVal]
        r = Reflect.construct(C, C.name === 'AggregateError' ? [[], ...args] : args, NT)
        if (p === null) {
            Object.setPrototypeOf(r, null)
        }
        delete r.stack
        delete r.errors
        delete r.message
    }
    else {
        r = Object.create(isClassProto(proto) ? proto : Object.prototype)
    }
    c.map.set(v, r)
    try {
        let ks = Reflect.ownKeys(v)
        for (let i = 0; i < ks.length; i++) {
            if (c.cn >= LIM.errNodes) {
                defKey(r, '[Truncated]', ks.length - i, true)
                break
            }
            c.cn++
            let k = ks[i]
            if (isArr && k === 'length') {
                continue
            }
            let d = gd(v, k)
            if (d === undefined) {
                continue
            }
            if (hides.includes(k)) {
                continue //自有之方法不交出, 於下方遮蔽
            }
            let val
            if (kind === 'error' && k === 'message') {
                val = msgVal
            }
            else if (kind === 'error' && k === 'stack') {
                let s = readStack(v)
                if (typeof s === 'string') {
                    val = maskStr(s, c.ctx)
                }
                else {
                    let n = ownData(v, 'name')
                    let cn = typeof n === 'string' ? n : (typeof nameVal === 'string' && acc.name.ok ? nameVal : className(v)) //原型存取器之name取已遮罩之值
                    val = `${maskStr(cn, c.ctx)}: ${typeof msgVal === 'string' ? msgVal : ''}`
                }
            }
            else if (!hasOwn(d, 'value')) {
                val = '[Getter/Setter]'
            }
            else {
                val = fixVal(d.value, k, c, depth, isArr && typeof k === 'string' && isIndexKey(k))
            }
            if (isTextFn(k, d) && typeof val !== 'function') {
                hideText(r, k, d, kind) //取文字之方法被替換為字樣者不帶入; 不需處理之函數照帶
                continue
            }
            defKey(r, fixKey(k, c, isArr), val, d.enumerable)
        }
        if (isArr) {
            let dl = gd(v, 'length')
            if (dl !== undefined && hasOwn(dl, 'value') && r.length < dl.value) {
                r.length = dl.value //保留尾端空洞
            }
        }
        for (let k of hides) {
            //陣列元素之副本: 以不可列舉之自有鍵遮蔽; JSON.stringify()與util.inspect()改取副本之自有屬性(皆已遮罩), String()為內建之文字
            defKey(r, k, HIDES.get(k), false)
        }
        defText(r) //原物件可能以未帶入或替換為字樣之方法取得文字
        if (acc !== null) {
            //原型存取器之name、message於副本定義為自有資料屬性(不可列舉, 同內建), 遮蔽原型上之getter(副本無原物件之私有欄位、內部槽位或WeakMap登記, 讀原型getter會拋錯或取不到)
            if (acc.message !== null && gd(v, 'message') === undefined) {
                defKey(r, 'message', msgVal, false)
            }
            if (acc.name !== null) {
                defKey(r, 'name', nameVal, false)
            }
        }
        if (std !== null) {
            //原型存取器之code、cause、errors同上定義於副本(不可列舉; 排程第1014項): 值依自有屬性之同一規則(fixVal, 數字code維持數字); getter拋錯為'[Getter/Setter]';
            //原型鏈無從確認(遇可偵測之Proxy、超過上限層)者定義為undefined, 讀取不拋錯而不虛構值
            for (let [k, a] of std) {
                if (a === null || gd(v, k) !== undefined) {
                    continue
                }
                defKey(r, k, a.ok ? fixVal(a.val, k, c, depth) : (a.found ? '[Getter/Setter]' : undefined), false)
            }
        }
    }
    finally {
        c.map.delete(v)
    }
    return r
}


//needRoom, 確認目前可用之堆疊足以完成一次處理, 不足即拋RangeError(由maskDiagErr回固定之錯誤): 走訪深度有上限而所需之堆疊有界, 先確認者不致中途溢位;
//  中途溢位者會被逐節點之try接住而成為部分截斷之副本, 其內容隨當下可用之堆疊而異. 各層帶多個引數使每層佔用固定之空間, 合計約為實際所需之數倍
const ROOM = 300
let needRoom = (n, a, b, c, d, e, f, g, h) => {
    return n > 0 ? 1 + needRoom(n - 1, a, b, c, d, e, f, g, h) : 0
}


/**
 * 對外錯誤值之憑證移除：套件以reject、throw、'error'事件、結果物件之逐筆err交出外來值(後端、驅動、使用端回呼拋出或reject之值)前使用，回傳不含憑證之值
 *
 * 規則見sgud/rule/rulebook_diag.md之R-DIAG-01：只用於外來值(套件自身以固定詞彙組成之reject不經遮罩)；secrets可為字串陣列或getDiagSecrets之結果(取reject清單：只含憑證，不含單獨帳號與儲存路徑；opt.patterns之路徑類樣式不用)
 *
 * 字串回傳遮罩後字串(同maskDiagText)；物件遞迴檢查全部自有屬性(字串、陣列、純物件、巢狀錯誤、Date與包裝物件、函數等之自有屬性；含鍵、Symbol描述與憑證鍵名之值〔鍵名同maskDiagCopy，如HTTP用戶端錯誤之config.headers.Cookie、response.headers之set-cookie；憑證鍵名而有值者不論內容皆為需處理〕；深度5、節點2000，同一物件之結果沿用，指回進行中祖先之子物件於該祖先之同一次檢查內沿用)：
 * 無應處理者回傳原物件(身分不變)；有者回傳副本——錯誤以Reflect.construct(內建錯誤類別, [遮罩後message], NewTarget)建立，具[[ErrorData]](util.types.isNativeError為真)且instanceof同類，
 * 自有屬性逐一定義(字串遮罩、巢狀錯誤與陣列(含其元素)遞迴、其餘需處理之物件以maskDiagCopy同規則複製、不需處理者同參照、循環指向副本、同名鍵以序號保留)，stack為遮罩後字串(不可讀時為「類別名: 遮罩後message」)；
 * 副本之上限：錯誤與陣列之鍵數合計2000(超過加[Truncated]鍵)，其內以maskDiagCopy複製之子物件合計5000節點、各自深度8(故副本總深度至多5+8)；
 * 其餘物件以Object.create(原型)建立副本；只沿用類別之原型(自有constructor之prototype即該原型)或null，資料物件作原型者改用內建原型(其繼承之資料不隨副本交出)；
 * 行程內共用之連線資源不檢查其內容、副本內為'[Object]'(其下含同時進行中之他請求之網址、標頭與查詢值，本次呼叫之清單遮不到)，故持有該類物件之值一律回副本(該類物件本身回'[Object]')：http.Agent、https.Agent(含子類別之agent)、net.Socket與tls.TLSSocket、http2之Session、
 * undici之分派器(Agent、Pool、Client、ProxyAgent，含內建fetch之連線池)；依自有屬性之形狀(Agent: sockets、freeSockets、requests皆為原型為null之物件；Socket: connecting、_pendingData、_readableState、_writableState)與類別名(Http2Session、DispatcherBase)判定；maskDiagCopy(診斷細節)之此類物件同為'[Object]'；
 * fail-closed：自有存取器屬性(內建stack存取器除外，其內容視為由已檢查之name、message與程式位置組成)、可偵測之Proxy、Map與Set(檢查其內容)、內容無法同步檢查者(Promise、WeakMap、WeakSet、WeakRef、FinalizationRegistry、迭代器與生成器、URL等原型帶自有資料Symbol.toStringTag之物件；含跨realm)、超過上限、檢查拋錯，皆視為需處理(替換為[Promise]之原生Promise標記已處理)；
 * 自有屬性需處理之函數(頂層或巢狀)為[Function]；頂層為可偵測之Proxy或內部失敗(含秘密清單無法使用：可偵測之Proxy、存取器之項、可偵測之Proxy之項、來源無法讀取之getDiagSecrets結果〔含其複製之副本〕、型別不合)時回傳new Error('***')(字串為***)；其他原始值原樣；永不拋錯
 *
 * 陣列之各元素皆保有其類別：元素為類別之實例而需處理者，副本沿用其原型(同最外層之值與錯誤，原型存取器可讀)，不需處理者為原物件，故同一陣列之各筆同形；類別自訂之toJSON、toString、valueOf、toLocaleString、Symbol.toPrimitive、Symbol.toStringTag與Symbol.for('nodejs.util.inspect.custom')可能取自閉包或私有欄位(交出憑證或拋錯)，故於此類副本以不可列舉之自有鍵遮蔽：JSON.stringify、util.inspect與console取副本之自有屬性，String與樣板字串為內建之文字；
 * 不沿用原型之元素：內建類別及其子類別(內容在內部欄位者，如繼承Map、Buffer、URL者)、原型鏈含可偵測之Proxy或超過32層者、類別名稱含應遮罩者或不是字串資料屬性(如靜態存取器)者(util.inspect與console會讀取並印出類別名稱)、繼承Error.prototype而不是內建錯誤(如util.inherits之舊式寫法)且其原型鏈上之name、message、stack任一不是字串資料屬性或含應遮罩者(util.inspect與console會讀取這三個欄位)，依maskDiagCopy同規則複製；元素之深度超過上限者，該陣列整個以maskDiagCopy同規則複製(各筆皆為一般副本)；鍵數已達上限而無法完整複製之元素為'[Truncated]'；置於需處理之一般物件、Map、Set內之陣列依該物件之規則複製(各筆皆為一般副本)
 *
 * 錯誤以外之物件另以其toJSON、toString(自有或繼承；Object、Function、Date、RegExp之內建者除外)所得之文字檢查，兩者各至多呼叫一次(會執行使用端之該兩方法；陣列、Map、Set之此兩方法不檢查)：文字含應遮罩者、呼叫拋錯者，回傳不含該兩函數之一般副本(依maskDiagCopy之規則，不沿用原型；自有之函數為'[Function]'字樣，惟自有之toString、Symbol.toPrimitive不帶入)；
 * 該鍵為存取器、方法為可偵測之Proxy、原型鏈遇可偵測之Proxy或超過32層而無從確認者不呼叫而視為需處理；文字不含應遮罩者仍為原物件。方法回傳物件者，依JSON.stringify之走訪範圍(自有可列舉之字串鍵，內層物件取其toJSON之回傳值)逐鍵逐值檢查，其內之錯誤先換成一般物件再檢查(不呼叫錯誤自帶之toJSON；含不可列舉之message、stack與只在原型存取器上之name、message、code、cause、errors)，節點另計(合計上限5000，超過者視為需處理)；回傳或拋出之原生Promise標記已處理(其文字為'{}')
 *
 * 結果不隨可用之堆疊而異：循環經一般物件回到錯誤而含應遮罩者(如e.cause = { x: e })，副本為有界之樹，循環處為'[Circular]'(只經錯誤與陣列之循環指向副本)；呼叫當下剩餘之堆疊不足以完成處理者(如遞迴將溢位時)回傳固定之new Error('***')，不交出部分截斷之副本
 *
 * 自有之toString、Symbol.toPrimitive不使副本取String()與樣板字串時拋錯(原物件即拋錯者除外)：各層副本(含錯誤與陣列)皆不帶入其中之存取器與被替換為字樣之函數(本身不需處理之函數照帶，字串等資料之toString照帶遮罩後之值)，該鍵原本所遮住之類別自訂方法(可能取自閉包或私有欄位)亦以不可列舉之自有鍵遮住，取得之文字改為內建者(錯誤為遮罩後之「名稱: 訊息」)；副本因而沒有可取文字之方法者(如toString為字串而原物件以valueOf取文字)，以不可列舉之Symbol.toPrimitive補上固定之文字'[object Object]'
 * 此保證只及於自有之該兩鍵：最外層之值與各層錯誤之副本沿用類別之原型，原物件以類別自訂之toString、valueOf、Symbol.toPrimitive取文字而該方法讀取私有欄位者，副本取String()仍拋TypeError
 *
 * 原型存取器之name、message(排程第920項)：錯誤無自有name或message，而原型鏈上首個該鍵為存取器者(如DOMException、跨realm或以getter定義之錯誤類別)，以原物件呼叫該getter一次取值並檢查(會執行該getter；同一次呼叫內每個錯誤只呼叫一次)；含應遮罩者回副本，副本以自有資料屬性(不可列舉)定義遮罩後之值(遮蔽原型上之getter，讀取不拋錯)；getter拋錯、原型鏈遇可偵測之Proxy、或原型鏈超過32層而未走到底(無從確認其後無存取器)者視為需處理，副本之該鍵為'[Getter/Setter]'；取得非字串之值者副本為'[Object]'(undefined原樣)；getter執行後重取自有鍵(getter新增之自有屬性亦檢查)；以檢查時取得之值為準，getter其後回傳不同值者不在保證內
 *
 * 原型存取器之code、cause、errors(排程第1014、1030項)：只在原型存取器上者(如DOMException之code)，檢查時以原物件呼叫該getter一次取值並檢查(會執行該getter，回傳原物件者亦然；同一次呼叫內每個錯誤只呼叫一次)；含應遮罩者、值無法完整檢查者(依自有屬性之同一規則：二進位、Promise、不透明物件、帶自有存取器、超過深度或節點上限，不含秘密亦然)、getter拋錯、原型鏈遇可偵測之Proxy或超過32層而無從確認者回副本；副本之該欄以檢查時取得之值定義為自有資料屬性(不可列舉)，值依自有屬性之同一規則遮罩(數字原樣)，getter拋錯者為'[Getter/Setter]'，無從確認者為undefined(讀取不拋錯)；類別原型上之資料屬性不另定義(副本沿用原型即可讀)；原型存取器(含name、message)回傳或拋出之原生Promise標記已處理
 *
 * 已知限制: 私有欄位(#x)、內部槽位與WeakMap之登記無法複製，name、message、code、cause、errors以外之原型getter於副本拋TypeError或取不到(只在含憑證時才產生副本)；以maskDiagCopy同規則複製之錯誤(置於Map、Set或下層之一般物件內者、超過深度上限者)只複製自有屬性(使用端類別之副本為內建Error)：只在原型存取器上之name為類別名、message為空字串，code、cause、errors取不到(仍列入是否需處理之判定)；非錯誤物件之原型getter不處理；沿用原型之副本其原型上之方法若取私有欄位等則拋錯；是否需處理之判定不檢查物件之valueOf、Symbol.toPrimitive等其他取文字之途徑，與錯誤、陣列、Map、Set自帶之toJSON、toString；錯誤、陣列自有之toString函數不含需處理之屬性者照帶，其回傳之文字含秘密時，以String取副本之文字可帶出該秘密；取值會執行使用端之getter與toJSON、toString，getter若改動原物件(如更換其原型、新增或移除同名之自有屬性)或其他已檢查之值，其後之欄位依改動後之物件處理，已取值或已檢查者不重新取值、不重新檢查(改動後回原物件者不在保證內)；經getter轉換後之憑證(如編碼、截段)不會被辨識；name、message、code、cause、errors以外之原型上存取器取得之文字、類別原型上之資料屬性(類別定義之一部分，副本沿用其原型)不在檢查範圍；二進位資料之額外自有屬性不檢查；
 * 函數之閉包與回傳值(含自訂迭代器之next；上述toJSON、toString除外)不在檢查範圍(不含清單項之函數原樣交出)；捨棄之原生Promise只在then之species取得不執行使用端程式時標記已處理(本realm與跨realm者、原型為null者皆標記，無util.types時跨realm者與子類別之實例不標記；子類別、constructor或Symbol.species被改寫為使用端程式者不標記，constructor查得資料值undefined者then用內建Promise而標記)，
 * 未走訪而整體捨棄之子樹(憑證鍵名之值整體替換、超過上限之截斷)內之Promise不標記；以defineProperty之預設旗標定義Symbol.toStringTag之一般類別視為不透明(副本為[Object])；
 * 無util.types時Proxy不可偵測(檢查時其陷阱可能被執行)、原型被改為Object.prototype之Map等不可辨識(原型為null者以內建getter辨識)；reject清單之短密碼(少於4字元)不遮；Error.prepareStackTrace之使用端hook所產生之stack不在保證內；
 * 不含憑證之長字串原樣交出(身分不變，不截長)；自我重疊之長秘密(如'aaaa…')於週期性文字之比對成本為文字長度×秘密長度；
 * 共用連線資源之辨識範圍：形狀或類別名不同者(如不繼承http.Agent而自訂結構之agent〔tunnel之TunnelingAgent以陣列存放〕、資料庫等其他連線池、使用端自建之共用快取與佇列)照舊攤開檢查，其下之他請求資料仍可能交出；形狀或類別名相同之使用端物件(自有上述三鍵之無原型物件、名為Http2Session或DispatcherBase之類別)亦視為連線資源(多遮)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/maskDiagErr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意值
 * @param {Array|Object} [secrets=[]] 輸入秘密清單陣列，或getDiagSecrets回傳之物件(取reject)，預設[]
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Array} [opt.patterns=[]] 輸入套件樣式陣列(同maskDiagText；detailOnly之路徑類樣式不用)，預設[]
 * @returns {*} 回傳不含憑證之值: 無應處理者為原值
 * @example
 *
 * let ss = ['pw1234']
 * let e1 = new Error('timeout')
 * console.log(maskDiagErr(e1, ss) === e1)
 * // => true
 *
 * let e2 = new TypeError('password authentication failed: pw1234')
 * let r2 = maskDiagErr(e2, ss)
 * console.log(r2 === e2, r2 instanceof TypeError, r2.message)
 * // => false true 'password authentication failed: ***'
 *
 * class Conn {
 *     toString() {
 *         return 'conn pw1234'
 *     }
 * }
 * let v3 = new Conn()
 * let r3 = maskDiagErr(v3, ss)
 * console.log(r3 === v3, String(r3))
 * // => false '[object Object]'
 *
 */
function maskDiagErr(v, secrets, opt) {
    try {
        let list = pickList(secrets, 'reject')
        let ctx = getCtx(list, opt, 'reject')
        if (typeof v === 'string') {
            return maskStr(v, ctx)
        }
        if (typeof v === 'number' || typeof v === 'bigint') {
            return ctx.mt.nums.has(String(v)) ? MASK : v //同巢狀之規則
        }
        if (typeof v === 'symbol') {
            let d = symDesc(v)
            let m = d === undefined ? d : maskStr(d, ctx)
            return m === d ? v : Symbol(m)
        }
        if (!isObjLike(v)) {
            return v
        }
        if (isProxy(v)) {
            return new Error(MASK)
        }
        needRoom(ROOM)
        let c = {
            ctx,
            list,
            st: { n: 0, stack: [], ids: [], seq: 0, memo: new Map(), prov: new Map(), low: Infinity },
            map: new Map(),
            acc: new Map(), //錯誤之原型存取器name、message(每個錯誤只取一次)
            std: new Map(), //錯誤之原型存取器code、cause、errors(每個錯誤只取一次)
            txt: new Map(), //物件之toJSON、toString之回傳值(每個方法只呼叫一次)
            txtDirty: new Map(), //以上述回傳值判定之結果
            tn: 0, //檢查上述回傳值之節點數
            selfText: ownData(opt, SELF_TEXT_KEY) === true,
            cn: 0,
            copyOpt: { patterns: ownData(opt, 'patterns'), [MODE_KEY]: 'reject', [BUDGET_KEY]: { n: 0 } },
        }
        if (!dirty(v, c, 0)) {
            return v
        }
        return typeof v === 'function' ? copyOf(v, c) : fix(v, c, 0)
    }
    catch (err) {
        markDropped(v) //輸入不交出: 原生Promise標記已處理
        return typeof v === 'string' ? MASK : new Error(MASK) //秘密清單無法使用(可偵測之Proxy、存取器之項、來源無法讀取之結果、型別不合)或內部失敗
    }
}


export default maskDiagErr
