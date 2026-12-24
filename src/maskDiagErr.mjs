import maskDiagCopy from './maskDiagCopy.mjs'
import {
    MASK, LIM, NONE, STACK_GETTER, RE_SOURCE, MAP_ENTRIES, SET_VALUES, MAP_IT_NEXT, SET_IT_NEXT,
    gd, hasOwn, tryCall, isObjLike, isProxy, ownData, protoChain, unbox, kindOf, className, errCtorOf, stackReadable, readStack, isIndexKey, symDesc, isCredKey, pickList, getCtx, maskStr,
    MODE_KEY, BUDGET_KEY, isClassProto, defKey, markDropped, isSharedConn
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
    return isCredKey(k) && x !== undefined && x !== null && x !== '' && x !== MASK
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
        let ch = protoChain(v)
        for (let x of ch) {
            if (isProxy(x)) {
                return { ok: false }
            }
            let d = gd(x, k)
            if (d === undefined) {
                continue
            }
            if (hasOwn(d, 'value')) {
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
        //原型鏈超過上限而未走到底者無從確認無k(其後可能有存取器), 視為需處理(外審sol #02b)
        let last = ch.length > 0 ? ch[ch.length - 1] : v
        if (Object.getPrototypeOf(last) !== null) {
            return { ok: false }
        }
        return null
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
                if (k === 'stack' && kind === 'error' && STACK_GETTER !== null && d.get === STACK_GETTER) {
                    //內建stack存取器: 可安全讀取時讀之檢查(V8首次讀取時以當時之message格式化並快取, 其後改message即與快取不一致);
                    //不可讀(使用端之prepareStackTrace等)時依設計前提視為由已檢查之name、message與程式位置組成
                    if (stackReadable(v)) {
                        let s = STACK_GETTER.call(v)
                        if (typeof s === 'string' && valDirty(s, ctx)) {
                            return true
                        }
                    }
                    continue
                }
                return true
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


//fixVal, 副本之屬性值: 憑證鍵名之值為***、字串遮罩、數字秘密為***、錯誤遞迴、其餘需處理之物件以copyOf複製、不需處理者同參照
let fixVal = (x, k, c, depth) => {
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
    if (depth < LIM.errDepth && (kx === 'error' || kx === 'array')) {
        return fix(x, c, depth + 1) //陣列逐項處理, 使其內之錯誤(如AggregateError.errors)亦保型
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
let fix = (v, c, depth) => {
    let kind = kindOf(v)
    let isArr = kind === 'array'
    if ((kind !== 'error' && kind !== 'object' && !isArr) || (isArr && arrLen(v) > LIM.errNodes) || (kind === 'object' && isSharedConn(v))) {
        return copyOf(v, c) //過長之陣列以拷貝之規則(成本與length無關); 共用之連線資源由拷貝之規則替換為[Object]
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
                val = fixVal(d.value, k, c, depth)
            }
            defKey(r, fixKey(k, c, isArr), val, d.enumerable)
        }
        if (isArr) {
            let dl = gd(v, 'length')
            if (dl !== undefined && hasOwn(dl, 'value') && r.length < dl.value) {
                r.length = dl.value //保留尾端空洞
            }
        }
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


/**
 * 對外錯誤值之憑證移除：套件以reject、throw、'error'事件、結果物件之逐筆err交出外來值(後端、驅動、使用端回呼拋出或reject之值)前使用，回傳不含憑證之值
 *
 * 規則見sgud/rule/rulebook_diag.md之R-DIAG-01：只用於外來值(套件自身以固定詞彙組成之reject不經遮罩)；secrets可為字串陣列或getDiagSecrets之結果(取reject清單：只含憑證，不含單獨帳號與儲存路徑；opt.patterns之路徑類樣式不用)
 *
 * 字串回傳遮罩後字串(同maskDiagText)；物件遞迴檢查全部自有屬性(字串、陣列、純物件、巢狀錯誤、Date與包裝物件、函數等之自有屬性；含鍵、Symbol描述與憑證鍵名之值〔鍵名同maskDiagCopy，如HTTP用戶端錯誤之config.headers.Cookie、response.headers之set-cookie；鍵名含該字而有值者不論內容皆為需處理〕；深度5、節點2000，同一物件之結果沿用，指回進行中祖先之子物件於該祖先之同一次檢查內沿用)：
 * 無應處理者回傳原物件(身分不變)；有者回傳副本——錯誤以Reflect.construct(內建錯誤類別, [遮罩後message], NewTarget)建立，具[[ErrorData]](util.types.isNativeError為真)且instanceof同類，
 * 自有屬性逐一定義(字串遮罩、巢狀錯誤與陣列遞迴、其餘需處理之物件以maskDiagCopy同規則複製、不需處理者同參照、循環指向副本、同名鍵以序號保留)，stack為遮罩後字串(不可讀時為「類別名: 遮罩後message」)；
 * 副本之上限：錯誤與陣列之鍵數合計2000(超過加[Truncated]鍵)，其內以maskDiagCopy複製之子物件合計5000節點、各自深度8(故副本總深度至多5+8)；
 * 其餘物件以Object.create(原型)建立副本；只沿用類別之原型(自有constructor之prototype即該原型)或null，資料物件作原型者改用內建原型(其繼承之資料不隨副本交出)；
 * 行程內共用之連線資源不檢查其內容、副本內為'[Object]'(其下含同時進行中之他請求之網址、標頭與查詢值，本次呼叫之清單遮不到)，故持有該類物件之值一律回副本(該類物件本身回'[Object]')：http.Agent、https.Agent(含子類別之agent)、net.Socket與tls.TLSSocket、http2之Session、
 * undici之分派器(Agent、Pool、Client、ProxyAgent，含內建fetch之連線池)；依自有屬性之形狀(Agent: sockets、freeSockets、requests皆為原型為null之物件；Socket: connecting、_pendingData、_readableState、_writableState)與類別名(Http2Session、DispatcherBase)判定；maskDiagCopy(診斷細節)之此類物件同為'[Object]'；
 * fail-closed：自有存取器屬性(內建stack存取器除外，其內容視為由已檢查之name、message與程式位置組成)、可偵測之Proxy、Map與Set(檢查其內容)、內容無法同步檢查者(Promise、WeakMap、WeakSet、WeakRef、FinalizationRegistry、迭代器與生成器、URL等原型帶自有資料Symbol.toStringTag之物件；含跨realm)、超過上限、檢查拋錯，皆視為需處理(替換為[Promise]之原生Promise標記已處理)；
 * 自有屬性需處理之函數(頂層或巢狀)為[Function]；頂層為可偵測之Proxy或內部失敗(含秘密清單無法使用：可偵測之Proxy、存取器之項、可偵測之Proxy之項、來源無法讀取之getDiagSecrets結果〔含其複製之副本〕、型別不合)時回傳new Error('***')(字串為***)；其他原始值原樣；永不拋錯
 *
 * 原型存取器之name、message(排程第920項)：錯誤無自有name或message，而原型鏈上首個該鍵為存取器者(如DOMException、跨realm或以getter定義之錯誤類別)，以原物件呼叫該getter一次取值並檢查(會執行該getter；同一次呼叫內每個錯誤只呼叫一次)；含應遮罩者回副本，副本以自有資料屬性(不可列舉)定義遮罩後之值(遮蔽原型上之getter，讀取不拋錯)；getter拋錯、原型鏈遇可偵測之Proxy、或原型鏈超過32層而未走到底(無從確認其後無存取器)者視為需處理，副本之該鍵為'[Getter/Setter]'；取得非字串之值者副本為'[Object]'(undefined原樣)；getter執行後重取自有鍵(getter新增之自有屬性亦檢查)；以檢查時取得之值為準，getter其後回傳不同值者不在保證內
 *
 * 原型存取器之code、cause、errors(排程第1014、1030項)：只在原型存取器上者(如DOMException之code)，檢查時以原物件呼叫該getter一次取值並檢查(會執行該getter，回傳原物件者亦然；同一次呼叫內每個錯誤只呼叫一次)；含應遮罩者、值無法完整檢查者(依自有屬性之同一規則：二進位、Promise、不透明物件、帶自有存取器、超過深度或節點上限，不含秘密亦然)、getter拋錯、原型鏈遇可偵測之Proxy或超過32層而無從確認者回副本；副本之該欄以檢查時取得之值定義為自有資料屬性(不可列舉)，值依自有屬性之同一規則遮罩(數字原樣)，getter拋錯者為'[Getter/Setter]'，無從確認者為undefined(讀取不拋錯)；類別原型上之資料屬性不另定義(副本沿用原型即可讀)；原型存取器(含name、message)回傳或拋出之原生Promise標記已處理
 *
 * 已知限制: 私有欄位(#x)、內部槽位與WeakMap之登記無法複製，name、message、code、cause、errors以外之原型getter於副本拋TypeError或取不到(只在含憑證時才產生副本)；以maskDiagCopy同規則複製之錯誤(置於Map、Set或下層之一般物件內者、超過深度上限者)只複製自有屬性(使用端類別之副本為內建Error)：只在原型存取器上之name為類別名、message為空字串，code、cause、errors取不到(仍列入是否需處理之判定)；非錯誤物件之原型getter不處理；取值會執行使用端之getter，getter若改動原物件(如更換其原型、新增或移除同名之自有屬性)或其他已檢查之值，其後之欄位依改動後之物件處理，已取值或已檢查者不重新取值、不重新檢查(改動後回原物件者不在保證內)；經getter轉換後之憑證(如編碼、截段)不會被辨識；name、message、code、cause、errors以外之原型上存取器取得之文字、類別原型上之資料屬性(類別定義之一部分，副本沿用其原型)不在檢查範圍；二進位資料之額外自有屬性不檢查；
 * 函數之閉包與回傳值(含自訂迭代器之next)不在檢查範圍(不含清單項之函數原樣交出)；捨棄之原生Promise只在then之species取得不執行使用端程式時標記已處理(本realm與跨realm者、原型為null者皆標記，無util.types時跨realm者與子類別之實例不標記；子類別、constructor或Symbol.species被改寫為使用端程式者不標記，constructor查得資料值undefined者then用內建Promise而標記)，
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
        let c = {
            ctx,
            list,
            st: { n: 0, stack: [], ids: [], seq: 0, memo: new Map(), prov: new Map(), low: Infinity },
            map: new Map(),
            acc: new Map(), //錯誤之原型存取器name、message(每個錯誤只取一次)
            std: new Map(), //錯誤之原型存取器code、cause、errors(每個錯誤只取一次)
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
