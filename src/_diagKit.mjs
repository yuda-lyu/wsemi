import { PATTERNS } from './_diagCodes.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { headCp, headCu, splitsPair } from './_strCp.mjs'
import plainKind from './_plainKind.mjs'
import iseint from './iseint.mjs'


//診斷輸出與遮罩之共用內部工具(內部模組不進index), 規則見sgud/rule/rulebook_diag.md R-DIAG-01
//
//不靜態import任何Node內建模組(瀏覽器亦可載入): util.types於載入時以process.getBuiltinModule探測, 取不到(瀏覽器、Node<20.16)時走退路
//型別辨識只用util.types、內建getter之.call、Array.isArray與有界原型鏈比對, 不呼叫使用端之getter、setter、toJSON、toString、valueOf、then等


//遮罩字樣
const MASK = '***'

//上限: 拷貝深度與節點(節點與鍵合計)、字串長度、對外錯誤值之檢查深度與節點、原型鏈走訪層數、label與safe之長度
const LIM = {
    depth: 8,
    nodes: 5000,
    str: 20000,
    errDepth: 5,
    errNodes: 2000,
    proto: 32,
    label: 200,
    safeStr: 200,
    safeArr: 20,
    safeDepth: 2,
    safeKeys: 50,
}

//已知秘密入比對式之長度上限: 單一秘密與合計(超過者改以indexOf逐一比對)
const LEN_RE = 4096
const LEN_RE_TOTAL = 65536

//憑證字(cookie以外): 鍵名含此等字者依credKind判定(物件鍵、Map鍵、Symbol描述, 與文字之鍵值對共用同一判定); cookie另列, 供自cookie之值內續找其後之憑證鍵(RE_KEY_NC)
const CRED_KEY_NC_SRC = 'password|passwd|pwd|secret|token|authorization|api[_-]?key|x-api-key|__sysToken__'
const RE_CRED_NC = new RegExp(CRED_KEY_NC_SRC, 'gi')

//憑證字之後接此等字者為說明該憑證之一般欄名(個數、上限、種類等), 其值不是憑證; 未列者一律視為憑證(寧可多遮)
const CRED_GENERAL = new Set([
    'count', 'counts', 'limit', 'limits', 'usage', 'budget', 'size', 'length', 'len', 'total', 'cost', 'price', 'rate', 'per', 'max', 'min',
    'type', 'policy', 'expiry', 'expire', 'expires', 'expired', 'expiration', 'ttl', 'name', 'url', 'uri', 'endpoint', 'required', 'enabled',
    'based', 'protected', 'free', 'less', 'error', 'errors', 'exception',
])

//憑證字之後以此結尾者為錯誤之類別名(PasswordMismatchError), 其值為錯誤訊息而不是憑證
const RE_ERR_NAME = /(?:Error|Exception)$/

//複數之tokens之前為此等字者是用量(maxTokens、input_tokens), 其值不是憑證; 前面之字亦可用於憑證本身者(readTokens、usedTokens、cachedTokens)不列, 由其值判定
const TOKENS_QTY = new Set([
    'max', 'min', 'total', 'input', 'output', 'prompt', 'completion', 'num', 'n', 'creation',
    'reasoning', 'thinking', 'context', 'text', 'audio', 'image', 'avg', 'mean', 'estimated', 'billed', 'prediction',
])

//憑證前之方案名稱(值為「方案 憑證」者, 如Authorization標頭): RE_VAL之無引號值與getDiagSecrets之values共用
const CRED_SCHEME_SRC = 'bearer|basic|digest|negotiate|token'

//憑證鍵名與其值之間: 鍵後之引號(其前可有任意個反斜線)與分隔字元
const CRED_SEP_SRC = '\\\\*["\']?\\s*[:=]'

//NAME_MAX, 判定鍵名時看憑證字前後各多少字元
const NAME_MAX = 40

//文字內之鍵名於憑證字之後可再接之字元(secretKey、tokenValue; 群組1): 至多TAIL_MAX個, 使掃描成本為線性; 更長者不視為鍵名
const TAIL_MAX = 200
const CRED_TAIL_SRC = `([A-Za-z0-9_-]{0,${TAIL_MAX}})`
const RE_NAME_HEAD = new RegExp(`[A-Za-z0-9_-]{0,${NAME_MAX}}$`)

//文字內之憑證鍵與其分隔(鍵後可為引號, 其前可有任意個反斜線)及其後之空白; 鍵名是否為憑證另由textKind判定
const RE_KEY = new RegExp(`(?:(?:${CRED_KEY_NC_SRC})${CRED_TAIL_SRC}|cookie)${CRED_SEP_SRC}\\s*`, 'gi')

//憑證鍵之值: 引號值(群組1為開引號前之反斜線, 群組2為引號; 結束位置由quoteEnd定)、陣列(群組3; 結束位置由arrEnd定)
//或無引號值(群組4, 可帶Bearer等方案名稱; 鍵為cookie者之結束位置由cookieEnd定)
const RE_VAL = new RegExp(`(\\\\*)(["'])|(\\[)|((?:(?:${CRED_SCHEME_SRC})\\s+)?[^"'\\s&;}\\]]+)`, 'iy')

//JSON之鍵與值: 鍵有引號者(群組1為引號前之反斜線, 群組2為引號), 其值為null、布林或數字而其後即逗號、結束括號、反斜線或結尾者, 只取該值並以同一引號包住遮罩字樣, 使結果仍為合法之JSON
//  反斜線串只自其起點(字串開頭, 或前一個不是反斜線之字元起)比對: 免得自一長串反斜線之每一個起各掃一次. 不用lookbehind(Safari、iOS 16.4以前載入即語法錯誤, R-FRONT-SYNTAX-01)
const RE_JSON_KEY = /(?:^|[^\\])(\\*)(["'])\s*:\s*$/
const RE_JSON_LIT = /(?:null|true|false|-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)(?=\s*(?:[,}\]\\]|$))/y

//終端機色碼(SGR): 跳脫字元本身, 或已成文字者(JSON、util.inspect、shell之\u001b、\x1b、\033、\e, 前可有任意個反斜線; 單行化與maskDiagCtrl換成之?)
//  只比對最後一個反斜線, 其前之反斜線由stripSgr往前併入: 免得自一長串反斜線之每一個起各掃一次. 不用lookbehind(同RE_JSON_KEY)
const SGR_SRC = '(?:[\\u001b?]|\\\\(?:u001b|x1b|033|e))\\[[0-9;:]*m'
const RE_SGR = new RegExp(SGR_SRC, 'gi')

//值起於上一個無引號值之內而超出該值者: 引號值(其前可有反斜線)、陣列、「方案 憑證」(addPairs用)
const RE_VAL_OUT = new RegExp(`\\\\*["']|\\[|(?:${CRED_SCHEME_SRC})\\s`, 'iy')

//credKind為1(複數之tokens等)者其無引號值為數量者(12345、1,234、12.5k、100/200、12k/200k、null、true), 不是憑證; 其後可接跳脫之換行(內嵌之JSON)
//  須比對至值之結尾(數量之後另有其他字元者照遮); 各段之起首字元互不相同, 使成本為線性
const RE_QTY = /^(?:[~<>=+-]{0,3}[0-9][0-9.,_/%+-]*(?:[kKmMbB](?:\/[0-9][0-9.,_]*(?:[kKmMbB][,.]*)?|[,.]*))?|(?:null|true|false)[,.]*)(?:\)[,.]*)?(?:\\+[nrt][,.]*)*$/

//文字內以連字號相連之名稱緊接埠號或行號者(token-service:3000、src/token-utils:12): 主機名稱或檔名, 不是鍵
const RE_KEY_COLON = /[A-Za-z0-9_-]:$/
const RE_PORT = /[0-9]{1,5}(?![0-9A-Za-z._-])/y

//cookie以外之憑證鍵與其分隔(nextKey用; 不含值, 分隔可在cookie之值段之外)
const RE_KEY_NC = new RegExp(`(?:${CRED_KEY_NC_SRC})${CRED_TAIL_SRC}${CRED_SEP_SRC}`, 'gi')

//cookie之無引號值(cookieEnd用)
//  HEAD: 鍵恰為cookie或set-cookie(比對鍵之前至多6字元: 鍵前為文字起點、非識別字之字元, 或字串內之跳脫\n、\r、\t); mycookie等不算
//  NV: 值之第一段為「名=值」形(名不含&: 網址查詢之cookie=x&n=1不算), 即Cookie、Set-Cookie標頭之內容; 說明文字之cookie: 用語不算
//  VAL: 以;相連之各段(緊接於=之後之雙引號內可含空白與分號, 未閉合者至列尾; 他處之引號為外層者, 止於該處), 不跨列
//  TAIL: 值之後至文字結尾只剩分號與空白(其後之下一段可能在串流遮罩器之窗外)
const RE_COOKIE_HEAD = /(?:^|[^A-Za-z0-9_-]|\\[nrt])(?:set-)?$/i
const RE_COOKIE_NV = /[^\s;,="'&]+=/y
const RE_COOKIE_VAL = /(?:="[^"\r\n]*"?|[^\s;"'])+(?:;[ \t]*(?:="[^"\r\n]*"?|[^\s;"'])+)*/y
const RE_COOKIE_TAIL = /;[ \t]*$/y
const RE_EOL = /[\r\n]|$/g

//Bearer憑證(群組1為Bearer與空白); 前一字元為英數或底線者視為一般文字
const RE_BEARER = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi

//預簽網址之簽章(群組1為鍵與其前之?或&, 群組2為值): 只認網址查詢形(前一字元為?或&), 一般文字之signature: …、sig=…不算; 值之範圍同RE_VAL之無引號值, 另止於#、<、>; 值尾之標點不屬值, 見RE_SIGN_END
//  sig為Azure SAS, Signature為AWS SigV2、CloudFront與GCS V2, X-Amz-Signature為AWS SigV4, X-Goog-Signature為GCS V4; 同網址之X-Amz-Security-Token已由憑證鍵值對遮蔽, 其餘參數(金鑰代號、範圍、期限、Policy)不是憑證
const RE_SIGN_QUERY = /([?&](?:sig|signature|x-amz-signature|x-goog-signature)=)([^"'\s&;}\]#<>]+)/gi

//簽章值尾不屬值之字元: 反斜線屬其後之引號(字串內再嵌JSON), 右括號與句讀屬包住網址之文字(如「(url: /a?sig=…)」); 簽章為base64、十六進位或其網址安全寫法, 不以這些字元結尾
const RE_SIGN_END = /[\\),.:!]/

//陣列之正規索引鍵(0或無前導零之十進位, 值小於2^32-1)
const RE_INDEX = /^(?:0|[1-9][0-9]*)$/

//數字秘密: 數值型別之同值須遮罩(至少4位數字, 過短者遮罩會吞掉大量無關數值)
const RE_NUM_SECRET = /^-?[0-9]+(?:\.[0-9]+)?$/

//識別字樣式(取類別名用)
const RE_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]{0,99}$/


//util.types: Node 20.16、22.3起之process.getBuiltinModule可取得; 取不到者為null(走退路, Proxy不可偵測)
const TYPES = (() => {
    try {
        let p = globalThis.process
        let gb = p !== null && typeof p === 'object' ? p.getBuiltinModule : undefined
        if (typeof gb !== 'function') {
            return null
        }
        let u = gb.call(p, 'util')
        let t = u !== null && typeof u === 'object' ? u.types : null
        return t !== null && typeof t === 'object' && typeof t.isProxy === 'function' && typeof t.isNativeError === 'function' ? t : null
    }
    catch (err) {
        return null
    }
})()


//gd, 取自有屬性描述子
let gd = Object.getOwnPropertyDescriptor
let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)


//getterOf, 取內建原型上之getter(載入時取一次, 之後以.call套用, 非該型別者拋TypeError)
let getterOf = (o, k) => {
    try {
        let d = gd(o, k)
        return d !== undefined && typeof d.get === 'function' ? d.get : null
    }
    catch (err) {
        return null
    }
}
const BL_AB = getterOf(ArrayBuffer.prototype, 'byteLength')
const BL_SAB = typeof SharedArrayBuffer === 'function' ? getterOf(SharedArrayBuffer.prototype, 'byteLength') : null
const BL_TA = getterOf(Object.getPrototypeOf(Uint8Array.prototype), 'byteLength')
const BL_DV = getterOf(DataView.prototype, 'byteLength')
const SZ_MAP = getterOf(Map.prototype, 'size')
const SZ_SET = getterOf(Set.prototype, 'size')
const RE_SOURCE = getterOf(RegExp.prototype, 'source')
const DATE_TIME = Date.prototype.getTime
const MAP_ENTRIES = Map.prototype.entries
const SET_VALUES = Set.prototype.values
const MAP_IT_NEXT = Object.getPrototypeOf(new Map().entries()).next
const SET_IT_NEXT = Object.getPrototypeOf(new Set().values()).next
const SYM_DESC = getterOf(Symbol.prototype, 'description')
const WEAKREF_DEREF = typeof WeakRef === 'function' ? WeakRef.prototype.deref : null //WeakRef之品牌檢查(util.types無isWeakRef; 非WeakRef拋TypeError, 不執行使用端程式)
const RE_FLAG_GETTERS = [['hasIndices', 'd'], ['global', 'g'], ['ignoreCase', 'i'], ['multiline', 'm'], ['dotAll', 's'], ['unicode', 'u'], ['unicodeSets', 'v'], ['sticky', 'y']]
    .map(([k, f]) => [getterOf(RegExp.prototype, k), f])
    .filter(([g]) => g !== null)
const UNBOXERS = [String.prototype.valueOf, Number.prototype.valueOf, Boolean.prototype.valueOf, Symbol.prototype.valueOf]
if (typeof BigInt === 'function') {
    UNBOXERS.push(BigInt.prototype.valueOf)
}

//內建錯誤類別(副本外殼用)
const ERR_CTORS = [Error, TypeError, RangeError, SyntaxError, ReferenceError, EvalError, URIError]
if (typeof AggregateError === 'function') {
    ERR_CTORS.push(AggregateError)
}

//以原型比對之不透明內建物件(內容無法同步檢查): WeakMap等, 與迭代器之共同原型(%IteratorPrototype%、%AsyncIteratorPrototype%: 陣列、字串、正規式等內建迭代器與自訂迭代器之後續值)
const OPAQUE_PROTOS = []
for (let C of ['WeakMap', 'WeakSet', 'WeakRef', 'FinalizationRegistry']) {
    if (typeof globalThis[C] === 'function') {
        OPAQUE_PROTOS.push(globalThis[C].prototype)
    }
}
try {
    OPAQUE_PROTOS.push(Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())))
    OPAQUE_PROTOS.push(Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf((async function * () {})()))))
}
catch (err) {
    //不支援者略過
}


//FinalizationRegistry之品牌檢查(unregister一個未登錄之新物件: 非FinalizationRegistry拋TypeError, 否則回false且無副作用)
const FR_UNREGISTER = typeof FinalizationRegistry === 'function' ? FinalizationRegistry.prototype.unregister : null

//Error之stack於V8為自有存取器, 其getter為同一realm內共用之內建函數: 僅當描述子之getter與此相同才讀取
const STACK_GETTER = (() => {
    try {
        let d = gd(new Error(), 'stack')
        return d !== undefined && !hasOwn(d, 'value') && typeof d.get === 'function' ? d.get : null
    }
    catch (err) {
        return null
    }
})()

//載入時之Error.prepareStackTrace: undefined=未定義; 函數=Node內建預設(名為ErrorPrepareStackTrace); null=其他(使用端已掛之hook或存取器, 一律視為不安全)
//已知限制: 載入前已掛名為ErrorPrepareStackTrace之使用端hook無法分辨
const PREP_STACK = (() => {
    try {
        let d = gd(Error, 'prepareStackTrace')
        if (d === undefined) {
            return undefined
        }
        let f = hasOwn(d, 'value') ? d.value : null
        if (typeof f !== 'function') {
            return null
        }
        let dn = gd(f, 'name')
        return dn !== undefined && hasOwn(dn, 'value') && dn.value === 'ErrorPrepareStackTrace' ? f : null
    }
    catch (err) {
        return null
    }
})()

//無結果之標記
const NONE = Symbol('none')


//tryCall, 以內建函數辨識型別: 非該型別者拋TypeError, 回傳NONE
let tryCall = (fn, v) => {
    if (fn === null) {
        return NONE
    }
    try {
        return fn.call(v)
    }
    catch (err) {
        return NONE
    }
}


//reFlags, RegExp之旗標(以內建之各旗標getter取內部槽位, 不經可被覆寫之flags與global等屬性)
let reFlags = (re) => {
    return RE_FLAG_GETTERS.map(([g, f]) => (tryCall(g, re) === true ? f : '')).join('')
}


//isObjLike, 物件或函數
let isObjLike = (v) => {
    return v !== null && (typeof v === 'object' || typeof v === 'function')
}


//readOpt, 讀設定之一個自有鍵(同pickDiagOpt與其他opt之讀法; 只在原型上者視為未給, 否則Object.prototype被改寫時細節會交給他人之funLog; 各鍵自try: 非物件、讀取拋錯〔拋錯之getter、已撤銷之Proxy〕或不存在為undefined), 供_diagEmitCore用
let readOpt = (o, k) => {
    try {
        if (!isObjLike(o)) {
            return undefined
        }
        return hasOwn(o, k) ? o[k] : undefined
    }
    catch (err) {
        return undefined
    }
}


//isProxy, 可偵測之Proxy(無util時恆為false)
let isProxy = (v) => {
    if (TYPES === null || !isObjLike(v)) {
        return false
    }
    try {
        return TYPES.isProxy(v)
    }
    catch (err) {
        return false
    }
}


//ownData, 取自有資料屬性之值, 不執行getter; 非資料屬性或無則undefined; 可偵測之Proxy不讀
let ownData = (o, k) => {
    try {
        if (!isObjLike(o) || isProxy(o)) {
            return undefined
        }
        let d = gd(o, k)
        return d !== undefined && hasOwn(d, 'value') ? d.value : undefined
    }
    catch (err) {
        return undefined
    }
}


//isRootObjProto, 本realm或跨realm之Object.prototype(原型為null, 自有資料constructor為內建函數〔原始碼為native code〕, 其自有資料prototype即此物件且自有資料name為'Object'; 不執行getter)
const FN_SRC = Function.prototype.toString
let isRootObjProto = (x) => {
    if (x === Object.prototype) {
        return true
    }
    if (Object.getPrototypeOf(x) !== null) {
        return false
    }
    let c = ownData(x, 'constructor')
    if (typeof c !== 'function' || isProxy(c) || ownData(c, 'prototype') !== x || ownData(c, 'name') !== 'Object') {
        return false
    }
    let src = tryCall(FN_SRC, c)
    return typeof src === 'string' && /^function Object\(\) \{\s*\[native code\]\s*\}$/.test(src)
}


//declOf, 秘密類宣告之讀取(getDiag之cfg.secrets、getDiagSecrets之來源鍵; 不執行getter): 自有者依其描述子, 無自有者沿原型鏈(至本realm或跨realm之Object.prototype或null止)取首個描述子;
//未宣告為NONE, 資料屬性為其值; 存取器、可偵測之Proxy、原型鏈超過上限、讀取拋錯皆拋出(秘密取不到, 由呼叫端fail-closed; 類別實例之原型getter亦屬之)
let declOf = (o, k) => {
    let x = o
    for (let i = 0; i <= LIM.proto; i++) {
        if (x === null) {
            return NONE
        }
        if (isProxy(x)) {
            throw new Error('unreadable declaration')
        }
        if (isRootObjProto(x)) {
            return NONE //本realm或跨realm之Object.prototype為終點(其上之屬性非宣告)
        }
        let d = gd(x, k)
        if (d !== undefined) {
            if (hasOwn(d, 'value')) {
                return d.value
            }
            throw new Error('unreadable declaration')
        }
        x = Object.getPrototypeOf(x)
    }
    throw new Error('unreadable declaration')
}


//protoChain, 有界原型鏈(不含v自身), 遇可偵測之Proxy或上限即止; 讀取拋錯(已撤銷之Proxy)時拋出
let protoChain = (v) => {
    let r = []
    let x = v
    for (let i = 0; i < LIM.proto; i++) {
        if (isProxy(x)) {
            break
        }
        x = Object.getPrototypeOf(x)
        if (x === null) {
            break
        }
        r.push(x)
    }
    return r
}


//protoDesc, 原型鏈(不含v自身)上首個k之描述子: 無k為null; 無從確認者(遇可偵測之Proxy、原型鏈超過上限〔LIM.proto層〕而未走到底)為NONE
let protoDesc = (v, k) => {
    let ch = protoChain(v)
    for (let x of ch) {
        if (isProxy(x)) {
            return NONE
        }
        let d = gd(x, k)
        if (d !== undefined) {
            return d
        }
    }
    let last = ch.length > 0 ? ch[ch.length - 1] : v
    return Object.getPrototypeOf(last) === null ? null : NONE
}


//isErrProto, 原型物件是否為(本realm或跨realm之)Error.prototype: 跨realm者以自有資料constructor之自有資料name為Error、且自有資料name為Error判定
let isErrProto = (p) => {
    if (p === Error.prototype) {
        return true
    }
    let c = ownData(p, 'constructor')
    return typeof c === 'function' && ownData(c, 'name') === 'Error' && ownData(p, 'name') === 'Error'
}


//isErr, 是否為原生錯誤: util可用時以types.isNativeError(含跨realm); 否則有界原型鏈可達Error.prototype
let isErr = (v) => {
    if (!isObjLike(v)) {
        return false
    }
    try {
        if (TYPES !== null) {
            return !TYPES.isProxy(v) && TYPES.isNativeError(v)
        }
        return protoChain(v).some(isErrProto)
    }
    catch (err) {
        return false
    }
}


//unbox, 包裝原始值(含跨realm)以內建valueOf解包, 非包裝物件回NONE
let unbox = (v) => {
    for (let f of UNBOXERS) {
        let p = tryCall(f, v)
        if (p !== NONE) {
            return p
        }
    }
    return NONE
}


//opaqueProto, 原型是否為內容不在自有屬性之內建或宿主物件之原型: 本realm之OPAQUE_PROTOS, 或帶內建形式之自有Symbol.toStringTag者(資料屬性、不可寫、不可列舉, 同ECMAScript、Web IDL與Node之內建原型:
//跨realm之WeakRef、'Array Iterator'等, 與URL、Headers、Request、Response、Blob等內容在內部槽位之物件; Map、Set、Promise、二進位、包裝值等已先依其槽位判定, 不至此); 可偵測之Proxy不讀
//以指定運算子定義標籤之一般類別(可寫、可列舉)不算; 以defineProperty之預設旗標定義者與內建無從區分, 依D4視為不透明(替換為[Object]而多遮; 已知限制)
let opaqueProto = (x) => {
    if (OPAQUE_PROTOS.indexOf(x) >= 0) {
        return true
    }
    if (isProxy(x)) {
        return false
    }
    let d = gd(x, Symbol.toStringTag)
    return d !== undefined && hasOwn(d, 'value') && typeof d.value === 'string' && d.writable === false && d.enumerable === false
}


//isOpaque, 內容無法同步檢查之物件(util.types無判定者: WeakRef、FinalizationRegistry、陣列與字串等內建迭代器; 無util時另含WeakMap、WeakSet; 含跨realm者):
//原型鏈之任一原型為其原型者; 原型為null者以WeakRef之deref、FinalizationRegistry之unregister試探品牌(皆無副作用); 一般物件不試探(免每個節點產生例外)
//已知限制: 原型被改為其他物件之WeakRef等不可辨識
let isOpaque = (v, chain) => {
    if (chain.some(opaqueProto)) {
        return true
    }
    if (Object.getPrototypeOf(v) !== null) {
        return false
    }
    if (tryCall(WEAKREF_DEREF, v) !== NONE) {
        return true
    }
    if (FR_UNREGISTER !== null) {
        try {
            FR_UNREGISTER.call(v, {})
            return true
        }
        catch (err) {
            return false
        }
    }
    return false
}


//isSharedConn, 是否為行程內共用之連線資源(R-DIAG-01規則29): 其下含同時進行中之他請求之網址、標頭與查詢值, 非本錯誤之內容, 本次呼叫之秘密清單遮不到.
//依自有資料屬性之形狀與原型鏈之類別名稱判定(不執行使用端程式, 不import Node內建模組):
//  http.Agent(含https.Agent及其子類別)之連線池: 自有sockets、freeSockets、requests皆為原型為null之物件
//  net.Socket(含tls.TLSSocket; 重用之連線掛有他請求): 自有connecting為布林、有自有_pendingData、_readableState與_writableState為物件
//  http2之Session(其下為共用之各stream)、undici之分派器(Agent、Pool、Client、ProxyAgent, 含內建fetch之連線池): 原型鏈上有類別名Http2Session、DispatcherBase者
const CONN_CLASSES = ['Http2Session', 'DispatcherBase']
let isSharedConn = (v) => {
    let isBareMap = (x) => isObjLike(x) && !isProxy(x) && Object.getPrototypeOf(x) === null
    if (['sockets', 'freeSockets', 'requests'].every((k) => isBareMap(ownData(v, k)))) {
        return true
    }
    if (typeof ownData(v, 'connecting') === 'boolean' && gd(v, '_pendingData') !== undefined && ['_readableState', '_writableState'].every((k) => isObjLike(ownData(v, k)))) {
        return true
    }
    return protoChain(v).some((x) => CONN_CLASSES.indexOf(ownData(ownData(x, 'constructor'), 'name')) >= 0)
}


//kindOf, 物件之種類(不執行使用端程式): 'proxy'|'boxed'|'binary'|'date'|'map'|'set'|'regexp'|'promise'|'opaque'|'error'|'array'|'object'|'masked'
//util可用時一律以內部槽位判定(不看原型: 原型被改為null或Object.prototype之Map、Error仍依其槽位; util.types無判定之WeakRef、迭代器等依原型鏈, 見isOpaque);
//無util時一般物件(原型為Object.prototype)與陣列不試探型別、不產生例外; 其餘以內建getter試探(每個節點至多十餘次例外, 成本為常數倍; 已知限制)
//讀取拋錯(已撤銷之Proxy)時拋出, 由呼叫端處理
let kindOf = (v) => {
    if (TYPES !== null) {
        if (TYPES.isProxy(v)) {
            return 'proxy'
        }
        if (Array.isArray(v)) {
            return 'array'
        }
        if (TYPES.isBoxedPrimitive(v)) {
            return 'boxed'
        }
        if (TYPES.isNativeError(v)) {
            return 'error'
        }
        if (TYPES.isAnyArrayBuffer(v) || TYPES.isArrayBufferView(v)) {
            return 'binary'
        }
        if (TYPES.isDate(v)) {
            return 'date'
        }
        if (TYPES.isMap(v)) {
            return 'map'
        }
        if (TYPES.isSet(v)) {
            return 'set'
        }
        if (TYPES.isRegExp(v)) {
            return 'regexp'
        }
        if (TYPES.isPromise(v)) {
            return 'promise'
        }
        if (TYPES.isWeakMap(v) || TYPES.isWeakSet(v) || TYPES.isMapIterator(v) || TYPES.isSetIterator(v) || TYPES.isGeneratorObject(v) || TYPES.isModuleNamespaceObject(v) || isOpaque(v, protoChain(v))) {
            return 'opaque'
        }
        return 'object'
    }

    //無util之退路(已知限制: Proxy不可偵測, 判型時其陷阱可能被執行; 原型被改為Object.prototype之Map等不可辨識)
    if (Array.isArray(v)) {
        return 'array'
    }
    let p = Object.getPrototypeOf(v)
    if (p !== Object.prototype) {
        //原型為null者亦試探(原型被改為null之Map、Set、二進位等以內建getter之品牌檢查辨識; 只Object.prototype之一般物件不試探, 免每個節點產生例外)
        let chain = protoChain(v)
        if (chain.some(isErrProto)) {
            return 'error'
        }
        if (ArrayBuffer.isView(v) || tryCall(BL_AB, v) !== NONE || tryCall(BL_SAB, v) !== NONE) {
            return 'binary' //型別陣列與DataView以ArrayBuffer.isView辨識(內部槽位, 不拋例外)
        }
        if (tryCall(DATE_TIME, v) !== NONE) {
            return 'date'
        }
        if (tryCall(SZ_MAP, v) !== NONE) {
            return 'map'
        }
        if (tryCall(SZ_SET, v) !== NONE) {
            return 'set'
        }
        if (v !== RegExp.prototype && tryCall(RE_SOURCE, v) !== NONE) {
            return 'regexp'
        }
        if (chain.indexOf(Promise.prototype) >= 0) {
            return 'promise'
        }
        if (unbox(v) !== NONE) {
            return 'boxed' //先於不透明判定(Symbol、BigInt之原型帶toStringTag)
        }
        if (isOpaque(v, chain)) {
            return 'opaque'
        }
    }
    //自有不可列舉length之非陣列物件(原型被改為null或Object.prototype之包裝字串、Proxy(new String)): 能解包者解包, 否則整節點不攤開
    let dl = gd(v, 'length')
    if (dl !== undefined && !dl.enumerable) {
        return tryCall(String.prototype.valueOf, v) !== NONE ? 'boxed' : 'masked'
    }
    return 'object'
}


//className, 錯誤之類別名: 原型鏈(含自身)首個name屬性若為字串資料屬性且非Error即取之; 否則原型鏈首個自有資料constructor之自有資料name(識別字); 皆無為Error
//不讀存取器(MongoError之name為原型上之getter, 改取建構子名)
let className = (v) => {
    try {
        let xs = [v, ...protoChain(v)]
        let nameSeen = false
        for (let x of xs) {
            if (isProxy(x)) {
                break
            }
            let d = gd(x, 'name')
            if (d !== undefined && !nameSeen) {
                nameSeen = true
                if (hasOwn(d, 'value') && typeof d.value === 'string' && d.value !== 'Error') {
                    return d.value
                }
            }
        }
        return ctorName(v)
    }
    catch (err) {
        //放棄
    }
    return 'Error'
}


//ctorName, 錯誤之建構子名: 原型鏈(含自身)首個自有資料constructor之自有資料name(識別字); 皆無或非識別字為Error; 不讀存取器
//供getDiagBriefErr以opt.types比對建構子名(實例自設name者, 如pg之DatabaseError實例之name為'error')
let ctorName = (v) => {
    try {
        for (let x of [v, ...protoChain(v)]) {
            if (isProxy(x)) {
                break
            }
            let c = ownData(x, 'constructor')
            if (typeof c === 'function') {
                let n = ownData(c, 'name')
                return typeof n === 'string' && RE_IDENT.test(n) ? n : 'Error'
            }
        }
    }
    catch (err) {
        //放棄
    }
    return 'Error'
}


//errCtorOf, 錯誤之內建建構子: 原型鏈上首個本realm內建錯誤類別之原型, 跨realm者以建構子名稱比對; 其餘Error
let errCtorOf = (v) => {
    try {
        for (let x of protoChain(v)) {
            for (let C of ERR_CTORS) {
                if (C.prototype === x) {
                    return C
                }
            }
            let n = ownData(ownData(x, 'constructor'), 'name')
            for (let C of ERR_CTORS) {
                if (C.name === n && ownData(x, 'name') === n) {
                    return C
                }
            }
        }
    }
    catch (err) {
        //放棄
    }
    return Error
}


//stackReadable, 讀內建stack存取器是否不會執行使用端程式: V8首次讀stack時才格式化, 會讀name與message並呼叫Error.prepareStackTrace
//要求: Error.prepareStackTrace仍為載入時之快照(且快照為undefined或Node內建預設)、v至Error.prototype之原型鏈上name與message若存在皆為字串資料屬性
let stackReadable = (v) => {
    try {
        if (PREP_STACK === null || STACK_GETTER === null) {
            return false
        }
        let d = gd(Error, 'prepareStackTrace')
        if ((d === undefined) !== (PREP_STACK === undefined)) {
            return false
        }
        if (d !== undefined && (!hasOwn(d, 'value') || d.value !== PREP_STACK)) {
            return false
        }
        let xs = [v, ...protoChain(v)]
        for (let x of xs) {
            if (isProxy(x)) {
                return false
            }
            for (let k of ['name', 'message']) {
                let e = gd(x, k)
                if (e !== undefined && !(hasOwn(e, 'value') && typeof e.value === 'string')) {
                    return false
                }
            }
            if (x === Error.prototype) {
                break
            }
        }
        return true
    }
    catch (err) {
        return false
    }
}


//readStack, 讀錯誤之自有stack(不執行使用端程式): 資料屬性直接取; 內建存取器且可讀時以內建getter取; 其餘NONE; 無自有stack為undefined
let readStack = (v) => {
    let d = gd(v, 'stack')
    if (d === undefined) {
        return undefined
    }
    if (hasOwn(d, 'value')) {
        return d.value
    }
    if (STACK_GETTER !== null && d.get === STACK_GETTER && stackReadable(v)) {
        return STACK_GETTER.call(v)
    }
    return NONE
}


//isIndexKey, 陣列之正規索引鍵
let isIndexKey = (k) => {
    return typeof k === 'string' && RE_INDEX.test(k) && (k.length < 10 || Number(k) < 4294967295)
}


//symDesc, Symbol之描述(以內建getter取, 不經使用端可覆寫之屬性)
let symDesc = (s) => {
    let d = tryCall(SYM_DESC, s)
    return typeof d === 'string' ? d : undefined
}


//firstWord, 文字開頭之一個字(小寫): 略過分隔字元後, 取一段數字、一段全大寫, 或首字可為大寫之小寫字
let firstWord = (s) => {
    let m = /^[^A-Za-z0-9]*([0-9]+|[A-Z]+(?![a-z])|[A-Z]?[a-z]+)/.exec(s)
    return m === null ? '' : m[1].toLowerCase()
}


//lastWord, 文字結尾之一個字(小寫): 以分隔字元、數字與大小寫交界切開
let lastWord = (s) => {
    let m = /([A-Z]?[a-z]+|[A-Z]+)[^A-Za-z]*$/.exec(s)
    return m === null ? '' : m[1].toLowerCase()
}


//credWordKind, 鍵名內之一個憑證字w(其前為a, 其後為b)使該鍵名為何種: 2為憑證, 1為由值判定(數量以外之值才是憑證: 複數之tokens與其後另有字者, 及passwordUsed等), 0為一般欄名
//  w之後緊接同為小寫(w為大寫者則同為大寫)之字母者屬同一個字: 複數之s, 或tokenize、secretary等另一個字
let credWordKind = (a, w, b) => {
    if (RE_ERR_NAME.test(b)) {
        return 0
    }
    let glued = (/[a-z_]$/.test(w) ? /^[a-z]+/ : /^[A-Z]+/).exec(b)
    let g = glued === null ? '' : glued[0].toLowerCase()
    let isToken = /token/i.test(w)
    if (g === 's') {
        let next = firstWord(b.slice(1))
        if (CRED_GENERAL.has(next)) {
            return 0
        }
        if (!isToken) {
            return next === 'used' ? 1 : 2
        }
        return next === '' && TOKENS_QTY.has(lastWord(a)) ? 0 : 1
    }
    if (g !== '') {
        let other = isToken ? /^i[sz](?:e|ing|ation|able)/ : /^(?:ar[iy]|ion|ive|ly)/
        return CRED_GENERAL.has(g) || other.test(g) ? 0 : 2
    }
    let next = firstWord(b)
    if (next === 'used') {
        return 1
    }
    return CRED_GENERAL.has(next) ? 0 : 2
}


//credKind, 鍵名是否為憑證鍵名(R-DIAG-01規則30; 物件之鍵與文字之鍵共用之單一判定), 回傳2(憑證)、1(由值判定: 數量以外之值才是憑證)、0(否)
//  含cookie者為2(規則3); 其餘逐一看名內之憑證字, 任一個使其為憑證即為憑證
let credKind = (name) => {
    if (/cookie/i.test(name)) {
        return 2
    }
    let r = 0
    let re = RE_CRED_NC //模組內共用之比對式(同步使用, 先重設lastIndex)
    re.lastIndex = 0
    let m
    while (r < 2 && (m = re.exec(name)) !== null) {
        let e = m.index + m[0].length
        r = Math.max(r, credWordKind(name.slice(Math.max(0, m.index - NAME_MAX), m.index), m[0], name.slice(e, e + NAME_MAX)))
    }
    return r
}


//isCredKey, 鍵名(字串或Symbol描述)是否為憑證鍵名; v為該鍵之值, 只用於種類1(值為數字、布林、null或undefined者為數量而不是憑證)
let isCredKey = (k, v) => {
    if (typeof k === 'string') {
        let kind = credKind(k)
        return kind === 2 || (kind === 1 && v !== undefined && v !== null && !['number', 'bigint', 'boolean'].includes(typeof v))
    }
    if (typeof k === 'symbol') {
        let d = symDesc(k)
        return d !== undefined && isCredKey(d, v)
    }
    if (isObjLike(k) && !isProxy(k)) {
        //Map之鍵可為包裝字串或包裝Symbol: 解包後判定
        let p = unbox(k)
        return (typeof p === 'string' || typeof p === 'symbol') && isCredKey(p, v)
    }
    return false
}


//arrVals, 真陣列之項值: 只讀自有資料屬性之正規索引鍵(依索引遞增, 不執行getter; 成本與實有之鍵數成正比, 不依length逐格走訪空洞)
//strict為true者(秘密清單與來源)遇存取器拋錯(無法檢查之清單不可當作較短之清單, 由呼叫端fail-closed), 否則略過該項
let arrVals = (a, strict) => {
    let r = []
    for (let k of Reflect.ownKeys(a)) {
        if (!isIndexKey(k)) {
            continue
        }
        let d = gd(a, k)
        if (d === undefined) {
            continue
        }
        if (!hasOwn(d, 'value')) {
            if (strict) {
                throw new Error('unreadable item')
            }
            continue
        }
        r.push(d.value)
    }
    return r
}


//LIST_FAIL_ITEM, getDiagSecrets之結果若有來源無法讀取(可偵測之Proxy、存取器、讀取拋錯), 其detail與reject兩陣列皆含此項(置於最末), 取清單者(pickList)fail-closed;
//為陣列內之保留字串(其包裝字串亦同)而非Symbol鍵或物件項: 結果經展開、單獨傳其陣列、structuredClone、JSON往返、各項經String或new String轉換, 或由另一份載入之wsemi取用時仍可辨識;
//合法清單含此保留字串者亦視為無法使用(只會多遮, 依D4取fail-closed之方向; 已知限制)
const LIST_FAIL_ITEM = '\u0000[wsemi:diag-list-incomplete]\u0000'


//listBad, 清單之項是否可用(只讀自有資料屬性之索引鍵, 不執行getter): 存取器之項、可偵測之Proxy之項(無法檢查)、失敗標記項(含其包裝字串)為不可用, 回傳原因; 皆可用為null
//其他物件之項與非字串之原始值略過(設計§5.2語料T10: 非字串秘密不切碎), 包裝字串解包
let listBad = (a) => {
    let vals
    try {
        vals = arrVals(a, true)
    }
    catch (err) {
        return 'unreadable item'
    }
    for (let x of vals) {
        if (isProxy(x)) {
            return 'unreadable item'
        }
        let s = isObjLike(x) ? tryCall(String.prototype.valueOf, x) : x
        if (s === LIST_FAIL_ITEM) {
            return 'incomplete secrets'
        }
    }
    return null
}


//checkList, 清單不可用者拋錯(無法檢查或不完整之清單不可當作較短之清單, 由呼叫端fail-closed); 凍結之清單快取判定
let listSeen = new WeakMap()
let checkList = (a) => {
    let frozen = false
    try {
        frozen = Object.isFrozen(a)
    }
    catch (err) {
        frozen = false
    }
    let bad
    if (frozen && listSeen.has(a)) {
        bad = listSeen.get(a)
    }
    else {
        bad = listBad(a)
        if (frozen) {
            listSeen.set(a, bad)
        }
    }
    if (bad !== null) {
        throw new Error(bad)
    }
}


//pickList, 由秘密參數取清單: undefined與null為[](未給秘密); 陣列(非可偵測之Proxy)原樣; getDiagSecrets之結果取指定之清單(detail或reject);
//其餘(可偵測之Proxy、型別不合、讀取拋錯、清單之項不可用〔存取器、物件、LIST_FAIL_ITEM: getDiagSecrets之來源無法讀取者〕, 見checkList)拋錯, 由呼叫端fail-closed(文字***、拷貝[Uncopyable]、對外值new Error('***'))
let pickList = (secrets, which) => {
    if (secrets === undefined || secrets === null) {
        return []
    }
    if (isProxy(secrets)) {
        throw new Error('unreadable secrets')
    }
    let v = secrets
    if (!Array.isArray(secrets)) {
        v = ownData(secrets, which)
        if (!Array.isArray(v) || isProxy(v)) {
            throw new Error('invalid secrets')
        }
    }
    checkList(v)
    return v
}


//cache, 凍結之清單(getDiagSecrets產生者)之比對器快取
let cacheMatcher = new WeakMap()
let cacheMatcherNorm = new WeakMap() //單行化(opt.oneline)之比對器(秘密經正規化, 不與一般比對器共用以清單識別為鍵之快取)
let cacheContent = new Map()


//escRe, 秘密轉比對式: 元字元跳脫, 百分比編碼之兩碼十六進位不分大小寫
let escRe = (s) => {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%([0-9A-Fa-f])([0-9A-Fa-f])/g, (m, a, b) => {
        let cc = (c) => (/[A-Fa-f]/.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c)
        return `%${cc(a)}${cc(b)}`
    })
}


//jsonEscOf, 秘密於JSON字串內之跳脫形(不含首尾引號; 孤立代理碼元依JSON.stringify轉為\uXXXX), 無法取得者回''
let jsonEscOf = (s) => {
    try {
        return JSON.stringify(s).slice(1, -1)
    }
    catch (err) {
        return ''
    }
}


//LABEL_MAX, 秘密項之標籤字元數上限
const LABEL_MAX = 64

//RE_LABEL_BAD, 標籤不得含之控制字元與行分隔字元(串流遮罩器以列為單位)
const RE_LABEL_BAD = /[\u{0}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}]/u //eslint-disable-line no-control-regex


//pctUpper, 百分比編碼之十六進位轉大寫(比對式之百分比編碼不分大小寫, 查標籤之鍵須同一寫法)
let pctUpper = (s) => s.replace(/%[0-9A-Fa-f]{2}/g, (m) => m.toUpperCase())


//labeledOf, 帶標籤之秘密項(一般物件且自有value與label兩鍵; 排程第895項B11): 回{ value, label }, 非此形回null; value非字串(含包裝字串解包後仍非字串)回null(同非字串之原始值略過); 任一鍵為存取器即無法檢查, 拋錯由呼叫端fail-closed
let labeledOf = (x) => {
    let p = Object.getPrototypeOf(x)
    if (p !== null && !isRootObjProto(p)) {
        return null
    }
    let dv = gd(x, 'value')
    let dl = gd(x, 'label')
    if (dv === undefined || dl === undefined) {
        return null
    }
    if (!hasOwn(dv, 'value') || !hasOwn(dl, 'value')) {
        throw new Error('unreadable item')
    }
    let value = dv.value
    if (isObjLike(value) && !isProxy(value)) {
        value = tryCall(String.prototype.valueOf, value)
    }
    return typeof value === 'string' ? { value, label: dl.value } : null
}


//usableLabel, 標籤可否原樣輸出: 非空字串、至多LABEL_MAX字元、不含控制字元, 且不含任何秘密(不分大小寫, 含JSON跳脫形); 否則以MASK代之(仍遮)
//norm(選用, 單行化之正規化函數)給定時另須經正規化而不變(不含連續空白、其他空白字元與格式字元), 使單行化之輸出不因標籤而帶回連續空白
let usableLabel = (label, ssLower, norm) => {
    if (typeof label !== 'string' || label === '' || label.length > LABEL_MAX || RE_LABEL_BAD.test(label)) {
        return false
    }
    if (typeof norm === 'function' && norm(label) !== label) {
        return false
    }
    let t = label.toLowerCase()
    return !ssLower.some((s) => t.includes(s))
}


//getMatcher, 由秘密清單建比對器: { re(前瞻交替式, 每個位置取最長之命中), long(以indexOf比對者), nums(數字秘密), maxLen, ss(正規化後之字串清單〔含內建之JSON跳脫形〕, 長者在前), labels(秘密〔pctUpper〕→標籤之Map, 無標籤為null), items(可再建同一比對器之清單) }
//norm(選用)為單行化之正規化函數(字串→字串): 給定時各秘密(含下列內建之JSON跳脫形)經它正規化後才比對, 使含連續空白、換行或控制字元之秘密於已正規化之文字內仍被遮; 未給者行為不變
let getMatcher = (list, norm) => {
    let frozen = false
    let cm = typeof norm === 'function' ? cacheMatcherNorm : cacheMatcher
    try {
        frozen = Object.isFrozen(list)
        if (frozen && cm.has(list)) {
            return cm.get(list)
        }
    }
    catch (err) {
        frozen = false
    }
    //清單項以自有資料屬性讀取(不執行getter; 存取器之項無法檢查, 拋錯由呼叫端fail-closed); 字串與包裝字串(解包)列入, 其他原始值與物件略過(T10),
    //可偵測之Proxy之項無法檢查而拋錯(清單已由pickList之checkList判定, 此處為防線)
    let set = new Set()
    let tags = new Map() //秘密 → 標籤原值(同一秘密給不同標籤者為undefined → MASK)
    let hasObj = false //清單含一般物件項(其內容可變, 不以清單物件之識別快取)
    let addTag = (s, label) => {
        if (!tags.has(s)) {
            tags.set(s, label)
        }
        else if (tags.get(s) !== label) {
            tags.set(s, undefined)
        }
    }
    for (let x of arrVals(list, true)) {
        let s = x
        if (isObjLike(x)) {
            if (isProxy(x)) {
                throw new Error('unreadable item')
            }
            s = tryCall(String.prototype.valueOf, x)
            if (typeof s !== 'string') {
                hasObj = true
                let lb = labeledOf(x)
                if (lb !== null) {
                    s = lb.value
                    if (s !== '') {
                        addTag(s, lb.label)
                    }
                }
            }
        }
        if (typeof s === 'string' && s !== '') {
            set.add(s)
        }
    }
    //內建變體(只增不減, 既有之比對不變): 各秘密之JSON跳脫形(JSON.stringify(s).slice(1, -1)), 使含引號、反斜線、換行、控制字元之秘密於JSON文字內仍被遮(排程第650項);
    //getDiagSecrets之清單原已含此形(variantsOf), 經Set去重而不重複
    //第二層(排程第678項): JSON字串內再嵌JSON(如派工之stream-json夾帶工具結果: 內層JSON文字為外層JSON之字串值)時之跳脫形JSON.stringify(JSON.stringify(s).slice(1, -1)).slice(1, -1);
    //秘密不含需跳脫之字元者其兩層跳脫形皆同秘密本身, 經Set去重而不增項; 只對含引號、反斜線、換行、控制字元(或孤立代理碼元)之秘密各增至多1項(實測: 20個含特殊字元之秘密, 變體數33→46、遮罩時間不變、400份不含秘密之文字輸出逐位相同);
    //每個清單項只增兩層, 不遞迴增第三層(字串清單之秘密得秘密、一層、兩層共3項; getDiagSecrets之清單原已含一層形, 其項各再增兩層, 故涵蓋至三層)
    for (let s of [...set]) {
        let j = jsonEscOf(s)
        if (j !== '') {
            set.add(j)
            let jj = jsonEscOf(j)
            if (tags.has(s) && j !== s) {
                addTag(j, tags.get(s))
            }
            if (jj !== '') {
                set.add(jj)
                if (tags.has(s) && jj !== j) {
                    addTag(jj, tags.get(s))
                }
            }
        }
    }
    //單行化(opt.oneline): 各秘密(含上列變體)以同一函數正規化(連續\s壓成一個空白、控制字元與格式字元換?), 標籤隨之改鍵(不同秘密正規化為同一字串而標籤不同者, 同未給標籤處理); JSON跳脫形之反斜線字樣不含空白與控制字元, 不受影響
    //正規化後為純空白者(如'\n\n\n'、' '、'\t'皆成單一空白)略過(ws1215c第8項b): 留著則已正規化之文字內每個空白皆被當秘密遮('hello a b'成'hello***a***b'), 而它本身不是可辨識之憑證; 其標籤一併略過; 只對oneline生效, 不開oneline者不變
    if (typeof norm === 'function') {
        let tags0 = tags
        let nset = new Set()
        for (let s of set) {
            let n = norm(s)
            if (n.trim() !== '') {
                nset.add(n)
            }
        }
        set = nset
        tags = new Map()
        for (let [s, label] of tags0) {
            let n = norm(s)
            if (n.trim() !== '') {
                addTag(n, label)
            }
        }
    }
    let ss = [...set].sort((a, b) => b.length - a.length)
    //labels, 只收可原樣輸出之標籤(不含任何秘密)
    let labels = null
    if (tags.size > 0) {
        let ssLower = ss.map((s) => s.toLowerCase())
        let m = new Map()
        for (let [s, label] of tags) {
            if (usableLabel(label, ssLower, norm)) {
                let k = pctUpper(s)
                m.set(k, m.has(k) && m.get(k) !== label ? undefined : label)
            }
        }
        for (let [k, v] of m) {
            if (v === undefined) {
                m.delete(k)
            }
        }
        labels = m.size > 0 ? m : null
    }
    //依內容快取(每次輸出時新建之清單, 如函數形式之secrets、錯誤自帶路徑之併入, 內容相同即沿用, 免重編比對式); 至多保留32份
    let key = labels === null ? JSON.stringify(ss) : JSON.stringify([ss, [...labels]]) //一對一之鍵(以分隔字元串接時, 含該字元之秘密會與他清單同鍵); 標籤亦入鍵
    if (cacheContent.has(key)) {
        let hit = cacheContent.get(key)
        if (frozen && !hasObj) {
            cm.set(list, hit)
        }
        return hit
    }
    let inRe = []
    let long = []
    let total = 0
    let maxLen = 0
    for (let s of ss) {
        maxLen = Math.max(maxLen, s.length)
        if (s.length > LEN_RE || total + s.length > LEN_RE_TOTAL) {
            long.push(s)
        }
        else {
            inRe.push(escRe(s))
            total += s.length
        }
    }
    let re = null
    if (inRe.length > 0) {
        try {
            re = new RegExp(`(?=(${inRe.join('|')}))`, 'g')
        }
        catch (err) {
            re = null
            long = ss //比對式過大被拒者全部改為逐一比對
        }
    }
    //過長之秘密各自建比對式(百分比編碼之十六進位仍不分大小寫), 建不成者以indexOf比對
    long = long.map((s) => {
        try {
            return { s, re: new RegExp(`(?=(${escRe(s)}))`, 'g') }
        }
        catch (err) {
            return { s, re: null }
        }
    })
    let nums = new Set()
    for (let s of ss) {
        if (RE_NUM_SECRET.test(s) && s.replace(/[^0-9]/g, '').length >= 4) {
            nums.add(s)
        }
    }
    let items = labels === null ? ss : ss.map((s) => labels.has(pctUpper(s)) ? { value: s, label: labels.get(pctUpper(s)) } : s)
    let m = { re, long, nums, maxLen, ss, labels, items } //ss: 正規化後之字串清單; items: 錯誤自帶路徑之併入以之為底(不再逐項解包原清單)
    if (frozen && !hasObj) {
        cm.set(list, m)
    }
    cacheContent.set(key, m)
    if (cacheContent.size > 32) {
        cacheContent.delete(cacheContent.keys().next().value)
    }
    return m
}


//addUrlCred, 網址帳密(scheme://帳密@)之區間: 每個://往前須有scheme字元(含字母), 往後取至空白、/、?、#之前之最後一個@(引號亦視為帳密之一部分: 寧可多遮緊湊JSON之片段, 不漏遮含引號之密碼);
//以掃描實作(不用比對式, 免長串字母之平方回溯)
//ext(選用)收整段命中範圍(scheme起至@止, 含判定所需之前文; 串流遮罩器之切點不得落在其內)
//open(選用)收開放網址之起點(://之後之位置): 掃至s結尾仍未遇空白、/、?、#者(其後之文字不在s內, 可能仍有帳密之@); maskLine據以於截點落在其中時fail-closed(外審F1)
let addUrlCred = (s, ivs, ext, open) => {
    let i = s.indexOf('://')
    while (i >= 0) {
        let j = i - 1
        let hasLetter = false
        while (j >= 0 && /[A-Za-z0-9+.-]/.test(s[j])) {
            if (/[A-Za-z]/.test(s[j])) {
                hasLetter = true
            }
            j--
        }
        if (hasLetter) {
            let st = i + 3
            let k = st
            let lastAt = -1
            while (k < s.length) {
                let c = s[k]
                if (/[\s/?#]/.test(c)) {
                    break
                }
                if (c === '@') {
                    lastAt = k
                }
                k++
            }
            if (lastAt >= st) {
                ivs.push([st, lastAt]) //空帳密段(scheme://@)亦置為***, 同原maskUrl
                if (ext) {
                    ext.push([j + 1, lastAt + 1])
                }
            }
            if (ext && k >= s.length) {
                ext.push([j + 1, s.length]) //掃至結尾仍未遇空白、/、?、#: 其後(窗外)可能仍有帳密之@, 整段為命中範圍(串流遮罩器之切點不落其內, 延伸至窗尾者fail-closed)
            }
            if (open && k >= s.length) {
                open.push(st)
            }
            i = s.indexOf('://', i + 3) //下一個://可能位於本段帳密掃描範圍內(a://b://c@d), 自本次之後找; 掃描遇/即止, 總成本仍為線性
        }
        else {
            i = s.indexOf('://', i + 3)
        }
    }
}


//quoteEnd, 自s[i]起之引號值(開引號為q、其前有n個連續反斜線)之結束引號位置, 於to(不含, 預設字串結尾)之前找不到為-1
//JSON每多字串化一層, 引號前之反斜線數r變為2r+1, 故第k層之引號其n為2^k-1; 取a為大於n之最小2的次方, 值止於「同種引號, 且其前連續反斜線數r(自值之起點起算)滿足 r % 2a === n」之處, 其餘引號皆屬值之內容
//(n為0即一般之成對跳脫); 層數不設上限, 每個字元至多看固定次數
let quoteEnd = (s, i, n, q, to = s.length) => {
    let a2 = 2 //2a
    while (a2 <= 2 * n) {
        a2 *= 2
    }
    for (let k = s.indexOf(q, i); k >= 0 && k < to; k = s.indexOf(q, k + 1)) {
        let r = 0
        while (k - r > i && s.charCodeAt(k - r - 1) === 92) {
            r++
        }
        if (r % a2 === n) {
            return k
        }
    }
    return -1
}


//arrScan, 自s[i]之'['起找對應之']'(巢狀中括號計深度): quotes為true時引號內之字元略過(引號前可有任意個反斜線, 結束位置由quoteEnd定), 否則只計中括號; 引號或中括號未閉合為-1
let arrScan = (s, i, quotes) => {
    let depth = 0
    let n = 0 //目前位置之前之連續反斜線數
    for (let k = i; k < s.length; k++) {
        let c = s[k]
        if (c === '\\') {
            n++
            continue
        }
        if (quotes && (c === '"' || c === '\'')) {
            k = quoteEnd(s, k + 1, n, c)
            if (k < 0) {
                return -1
            }
        }
        else if (c === '[') {
            depth++
        }
        else if (c === ']') {
            depth--
            if (depth === 0) {
                return k
            }
        }
        n = 0
    }
    return -1
}


//arrEnd, 自s[i]之'['起之陣列值之結束位置(對應之']'): 先略過引號內之字元找; 引號未閉合者(如文字中之撇號)改只計中括號; 中括號亦未閉合者為字串結尾(寧可多遮, 不取第一個']'而露出未閉合值之後段)
//sc為同一字串之掃描狀態: 引號找法掃至結尾仍未閉合者計次, 達ARR_FAILS次後其後之起點只計中括號(引號找法掃至結尾之次數有上限; 只計中括號者未閉合即遮至結尾而結束掃描, 總成本為線性)
const ARR_FAILS = 4
let arrEnd = (s, i, sc) => {
    if (sc.qf < ARR_FAILS) {
        let e = arrScan(s, i, true)
        if (e >= 0) {
            return e
        }
        sc.qf++
    }
    let e = arrScan(s, i, false)
    return e >= 0 ? e : s.length
}


//outerEnd, 位置at之文字所在之最內層引號之內容結尾(結束引號與其前之反斜線之前); 不在引號內者為該列之結尾(cookieEnd用)
//oq為同一字串之掃描狀態(各鍵依序呼叫, at遞增): p為已掃至之位置, le為目前列之結尾, qs為已開而未到結束位置之引號{ k(結束位置), n(反斜線數) }(外層在前), qf為本列找不到結束引號之次數
//引號只在同一列內配對, 緊接於英數字之後者(縮寫之撇號)不視為開引號; 巢狀層數與每列之找不到次數有上限(達上限後之引號不計, 視為不在其內而遮至較外層之結尾), 總成本為線性
//結束引號之前緊鄰=、:、,或開括號者, 該引號應為cookie值自身之開引號(文字之引號不成對, 如自字串中間起算), 不採用而取該列之結尾(寧可多遮)
const OUT_DEPTH = 8
const OUT_FAILS = 4
let outerEnd = (s, at, oq) => {
    let eol = (i) => {
        if (i > oq.le) {
            RE_EOL.lastIndex = i
            oq.le = RE_EOL.exec(s).index
            oq.qf = 0
        }
        return oq.le
    }
    let qs = oq.qs
    let n = 0 //目前位置之前之連續反斜線數
    for (let i = oq.p; i < at; i++) {
        let c = s.charCodeAt(i)
        if (c === 92) {
            n++
            continue
        }
        if (c === 34 || c === 39) {
            let top = qs[qs.length - 1]
            if (top !== undefined && i === top.k) {
                qs.pop()
            }
            else if (!(i > n && /[A-Za-z0-9_]/.test(s[i - n - 1]))) {
                let to = top === undefined ? eol(i) : top.k
                let k = qs.length < OUT_DEPTH && oq.qf < OUT_FAILS ? quoteEnd(s, i + 1, n, s[i], to) : -1
                if (k >= 0) {
                    qs.push({ k, n })
                }
                else {
                    oq.qf++
                }
            }
        }
        n = 0
    }
    oq.p = at
    let top = qs[qs.length - 1]
    let e = top === undefined ? -1 : top.k - top.n
    return e < 0 || /[=:,{[(]/.test(s[e - 1]) ? eol(at) : e
}


//cookieEnd, 鍵(起於i)為cookie之無引號值(起於st, 至少至end)之結尾: 標頭形(鍵恰為cookie或set-cookie, 且第一段為「名=值」)遮至所在引號或該列之結尾(值內可有空白, 多個Set-Cookie可以逗號合併);
//其餘(mycookie=…、說明文字)取以;相連之各段, 亦不超出所在之引號
let cookieEnd = (s, i, st, end, oq) => {
    let lim = outerEnd(s, st, oq)
    RE_COOKIE_NV.lastIndex = st
    if (RE_COOKIE_NV.test(s) && RE_COOKIE_HEAD.test(s.slice(Math.max(0, i - 6), i))) {
        return lim
    }
    RE_COOKIE_VAL.lastIndex = st
    RE_COOKIE_VAL.test(s)
    return Math.min(lim, Math.max(end, RE_COOKIE_VAL.lastIndex))
}


//nextKey, 自位置i起第一個cookie以外之憑證鍵(其後接分隔字元)之起點, 無則為Infinity; i遞增, 結果記於oq.nk而每段文字只找一次, 總成本為線性
let nextKey = (s, i, oq) => {
    if (oq.nk < i) {
        RE_KEY_NC.lastIndex = i
        let m
        while ((m = RE_KEY_NC.exec(s)) !== null && textKind(s, m.index, m[0], m[1]) === 0) {
            RE_KEY_NC.lastIndex = m.index + 1
        }
        oq.nk = m === null ? Infinity : m.index
    }
    return oq.nk
}


//textKind, 文字內位置i起之鍵(含分隔者為key; tail為憑證字之後之字元, 鍵為cookie者為undefined)之種類(同credKind)
//  憑證字之後無其他字元者恆為憑證; 以cookie結尾者為0: 由其內之cookie另行比對(值之結束位置依cookie之規則); 憑證字之後另有字而為「主機名稱:埠號」形者為0
let textKind = (s, i, key, tail) => {
    if (tail === undefined || tail === '') {
        return 2
    }
    if (/cookie$/i.test(tail)) {
        return 0
    }
    let name = RE_NAME_HEAD.exec(s.slice(Math.max(0, i - NAME_MAX), i))[0] + /^[A-Za-z0-9_-]+/.exec(key)[0]
    if (name.includes('-') && RE_KEY_COLON.test(key)) {
        RE_PORT.lastIndex = i + key.length
        if (RE_PORT.test(s)) {
            return 0
        }
    }
    return credKind(name)
}


//stripSgr, 去掉終端機色碼之文字: 無色碼者回null, 否則{ t(去掉後之文字), at(t之位置換算為s之位置) }; at之查找為二分, 總成本為線性乘對數
let stripSgr = (s) => {
    let ps = [] //各段保留文字於t之起點
    let ds = [] //各段之位移(s之位置減t之位置)
    let t = ''
    let i = 0
    for (let m of s.matchAll(RE_SGR)) {
        let st = m.index
        while (s[st] === '\\' && st > i && s[st - 1] === '\\') {
            st--
        }
        if (st > i) {
            ps.push(t.length)
            ds.push(i - t.length)
            t += s.slice(i, st)
        }
        i = m.index + m[0].length
    }
    if (i === 0) {
        return null
    }
    ps.push(t.length)
    ds.push(i - t.length)
    t += s.slice(i)
    let at = (p) => {
        let a = 0
        let b = ps.length - 1
        while (a < b) {
            let c = (a + b + 1) >> 1
            if (ps[c] <= p) {
                a = c
            }
            else {
                b = c - 1
            }
        }
        return p + ds[a]
    }
    return { t, at }
}


//addPairs, 憑證鍵值對與Bearer之區間: 文字含終端機色碼者於去掉色碼之文字上比對, 再換算回原位置(色碼可在鍵名之內、鍵與值之間、引號之外; 值前後之色碼照留, 夾在值內者一併遮掉)
let addPairs = (s, ivs, ext) => {
    let c = stripSgr(s)
    if (c === null) {
        addPairsCore(s, ivs, ext)
        return
    }
    let a = []
    let b = ext ? [] : undefined
    addPairsCore(c.t, a, b)
    let end = (x) => (x[1] > x[0] ? c.at(x[1] - 1) + 1 : c.at(x[0]))
    for (let x of a) {
        ivs.push([c.at(x[0]), end(x), x[2], x[3]])
    }
    for (let x of b || []) {
        ext.push([c.at(x[0]), x[1] === c.t.length ? s.length : end(x)])
    }
}


//addPairsCore, 憑證鍵值對、Bearer與預簽網址之簽章之區間(只遮值, 保留鍵、分隔與引號)
//cookie之值段內可能另有憑證鍵(cookie: none; token: x、{useCookie:true,password:"x"}), 而該鍵之值在段外: 遮罩區間照取整段, 續找位置則退回第一段之結尾
//(無引號值之第一段止於空白、;、&、}、]或引號之前; 引號值與陣列值之第一段為整個值), 第一段內另有非cookie之憑證鍵者退回該鍵之起點, 使其後之憑證鍵與無此cookie鍵時一樣被找到; 相交之區間由applyIvs合併
//值起於上一個cookie值段(止於oq.ve)內之cookie鍵, 其值整個在該段內者不另取區間(各值段不重疊, 總成本為線性); 引號值與陣列之內容在段外者照取
//無引號值之第一段(止於oq.ue)可能含後一欄之鍵(無空白之{token:abc,password:"x"}、{useCookie:true,cookie:"x"}): 自該值之起點續找, 該段內之鍵其值為引號值、陣列、「方案 憑證」或起於段尾者照取, 其餘之值已在該段內而略過(各段不重複掃描, 總成本為線性)
//ext(選用)收整段命中範圍(鍵起至值與其結尾引號或']'止; 串流遮罩器之切點不得落在其內, 否則鍵與值被分在兩段而值不被遮)
let addPairsCore = (s, ivs, ext) => {
    let re = RE_KEY //模組內共用之比對式(同步使用, 先重設lastIndex)
    re.lastIndex = 0
    let sc = { qf: 0 } //陣列值之掃描狀態(arrEnd)
    let oq = { p: 0, le: -1, qs: [], qf: 0, ve: 0, ue: 0, ae: 0, nk: -1 } //外層引號之掃描狀態(outerEnd), 上一個cookie值段之結尾(ve), 上一個cookie陣列值之結尾(ae), 上一個無引號值第一段之結尾(ue), 下一個非cookie憑證鍵(nextKey)
    let m
    while ((m = re.exec(s)) !== null) {
        let st = m.index + m[0].length
        let isCk = m[1] === undefined
        let kind = textKind(s, m.index, m[0], m[1])
        let nested = m.index < oq.ue //鍵在上一個無引號值之第一段內
        RE_VAL_OUT.lastIndex = st
        if (nested && st < (isCk ? oq.ve : oq.ue) && !RE_VAL_OUT.test(s)) {
            re.lastIndex = kind === 0 ? m.index + 1 : st
            continue
        }
        RE_VAL.lastIndex = st
        let v = kind === 0 || (m[1] && s[st] === '{') ? null : RE_VAL.exec(s) //憑證字之後另有字元之鍵(tokenInfo、tokens)其值為物件者, 由其內各鍵各自判定
        if (v === null || (kind === 1 && v[4] !== undefined && RE_QTY.test(v[4]))) {
            re.lastIndex = m.index + 1 //鍵名為一般欄名、無值, 或值為數量者, 自下一位置續找
            continue
        }
        let end = st + v[0].length
        let endExt = -1
        let ae = v[3] !== undefined && !(isCk && st < oq.ae) ? arrEnd(s, st, sc) : -1 //陣列值之結尾(上一個cookie陣列值之內者已在其內而不找)
        if (isCk && v[3] !== undefined) {
            oq.ae = Math.max(oq.ae, ae)
        }
        if (isCk && st < oq.ve && Math.max(end, ae + 1) <= oq.ve) { //值(引號值只看其開引號)整個在上一個cookie值段內
            re.lastIndex = v[4] === undefined ? Math.min(end, nextKey(s, st, oq)) : st
            oq.ue = v[4] === undefined ? oq.ue : Math.max(oq.ue, Math.min(end, oq.ve))
            continue
        }
        let seg = end //第一段之結尾
        let jk = v[4] === undefined ? null : RE_JSON_KEY.exec(m[0])
        RE_JSON_LIT.lastIndex = st
        let lit = jk === null ? null : RE_JSON_LIT.exec(s)
        if (lit !== null) {
            //JSON之null、布林、數字: 只取該值, 遮罩字樣以同鍵之引號包住(第4元素, 見labelOfGroup)
            end = st + lit[0].length
            ivs.push([st, end, undefined, `${jk[1]}${jk[2]}`])
            seg = end
        }
        else if (v[2] !== undefined) {
            //引號值取至對應之結束引號(保留其前之反斜線), 未閉合者至字串結尾
            let n = v[1].length
            let k = quoteEnd(s, end, n, v[2])
            ivs.push([end, k < 0 ? s.length : k - n])
            end = k < 0 ? s.length : k + 1
            seg = end
        }
        else if (v[3] !== undefined) {
            //陣列值取至對應之']'(巢狀陣列與引號內之']'不提早結束)
            ivs.push([st < oq.ue ? st : st + 1, ae]) //起於上一個無引號值之內者連同[遮掉, 使兩區間合併為一個遮罩字樣
            end = Math.min(s.length, ae + 1)
            seg = end
        }
        else {
            if (isCk) {
                end = cookieEnd(s, m.index, st, end, oq)
                RE_COOKIE_TAIL.lastIndex = end
                endExt = RE_COOKIE_TAIL.test(s) ? s.length : -1 //其後只剩分號: 下一段可能在窗外, 整段命中範圍延伸至結尾(遮罩區間不變)
            }
            ivs.push([st, end])
        }
        re.lastIndex = end //自值之後續找, 掃描總成本為線性
        if (v[4] !== undefined && lit === null) {
            oq.ue = Math.max(oq.ue, Math.min(seg, end)) //cookie之值段止於列尾或所在引號者, 其後不在遮罩範圍
            re.lastIndex = st //其內可能另有鍵
        }
        else if (isCk) {
            re.lastIndex = Math.min(end, nextKey(s, st, oq))
        }
        if (isCk) {
            oq.ve = Math.max(oq.ve, end)
        }
        if (ext) {
            ext.push([m.index, Math.max(end, endExt)])
        }
    }
    let rb = RE_BEARER
    rb.lastIndex = 0
    while ((m = rb.exec(s)) !== null) {
        if (m.index > 0 && /[A-Za-z0-9_]/.test(s[m.index - 1])) {
            continue
        }
        ivs.push([m.index + m[1].length, m.index + m[0].length])
        if (ext) {
            ext.push([m.index, m.index + m[0].length])
        }
    }
    let rq = RE_SIGN_QUERY
    rq.lastIndex = 0
    while ((m = rq.exec(s)) !== null) {
        let n = m[2].length
        while (n > 0 && RE_SIGN_END.test(m[2][n - 1])) {
            n--
        }
        if (n > 0) {
            ivs.push([m.index + m[1].length, m.index + m[1].length + n])
        }
        if (ext) {
            ext.push([m.index, m.index + m[0].length])
        }
    }
}


//addSecrets, 已知秘密之全部命中區間(含彼此重疊者)
let addSecrets = (s, mt, ivs) => {
    //push, 命中區間; 有標籤之秘密另帶第3元素(applyIvs用以取代, 其餘只讀前2元素)
    let push = (a, b) => {
        let lb = mt.labels === null ? undefined : mt.labels.get(pctUpper(s.slice(a, b)))
        ivs.push(lb === undefined ? [a, b] : [a, b, lb])
    }
    let scan = (re) => {
        re.lastIndex = 0
        let m
        while ((m = re.exec(s)) !== null) {
            push(m.index, m.index + m[1].length)
            re.lastIndex = m.index + 1
        }
    }
    for (let { s: sec, re } of mt.long) {
        if (re !== null) {
            scan(re)
            continue
        }
        for (let i = s.indexOf(sec); i >= 0; i = s.indexOf(sec, i + 1)) {
            push(i, i + sec.length)
        }
    }
    if (mt.re !== null) {
        scan(mt.re)
    }
}


//resolvePatterns, 套件樣式: 名稱(字串, 取PATTERNS)或樣式物件{ re|src, flags, group, when, scope }, 轉為{ re(含g與d旗標), group, when, scope }; 不合者略過
let resolvePatterns = (patterns, mode) => {
    let r = []
    try {
        if (isProxy(patterns) || !Array.isArray(patterns)) {
            return r
        }
    }
    catch (err) {
        return r //宣告類無法讀取(已撤銷之Proxy)者略過, 不使整段文字fail-closed
    }
    let add = (p) => {
        try {
            //路徑類樣式(detailOnly)只用於診斷輸出, 對外錯誤值不遮儲存路徑(主控裁示Q3)
            if (mode === 'reject' && ownData(p, 'detailOnly') === true) {
                return
            }
            let src = null
            let flags = ''
            let re = ownData(p, 're')
            if (isObjLike(re) && !isProxy(re) && tryCall(RE_SOURCE, re) !== NONE) {
                src = RE_SOURCE.call(re)
                flags = reFlags(re)
            }
            else if (typeof ownData(p, 'src') === 'string') {
                src = ownData(p, 'src')
                flags = typeof ownData(p, 'flags') === 'string' ? ownData(p, 'flags') : ''
            }
            if (src === null) {
                return
            }
            flags = flags.replace(/[gyd]/g, '')
            let rx = null
            try {
                rx = new RegExp(src, `${flags}gd`)
            }
            catch (err) {
                rx = new RegExp(src, `${flags}g`) //不支援d旗標之環境, 遮整段
            }
            let when = ownData(p, 'when')
            r.push({ re: rx, group: ownData(p, 'group'), when: typeof when === 'function' ? when : null, scope: ownData(p, 'scope') === 'message' ? 'message' : 'all' })
        }
        catch (err) {
            //不合之樣式略過
        }
    }
    for (let p of arrVals(patterns, false)) {
        if (typeof p === 'string') {
            let ps = hasOwn(PATTERNS, p) ? PATTERNS[p] : []
            for (let q of ps) {
                add(q)
            }
        }
        else {
            add(p)
        }
    }
    return r
}


//addPatterns, 套件樣式之區間: group為名稱或索引(陣列者取第一個有參與比對者), 無d旗標或群組未參與時遮整段; when拋錯視為要遮
//ext(選用)收每個命中之整段範圍(不論群組與when; 串流遮罩器之切點不得落在其內)
//frameAt(選用)為scope為message之樣式所見訊息部分之長度(堆疊框架之起點; -1代表無框架): 給了即不再於s內搜尋\n加四格縮排之框架標記(單行化已壓掉換行與縮排, 標記不存在, 由呼叫端於正規化前求得再換算; 外審F13); 未給者於s內搜尋
let addPatterns = (s, pats, ivs, ext, frameAt) => {
    if (pats.length === 0) {
        return
    }
    let iFrame = frameAt === undefined ? s.search(/\n {4}at /) : frameAt
    let head = iFrame < 0 ? s : s.slice(0, iFrame)
    for (let p of pats) {
        let t = p.scope === 'message' ? head : s
        let re = p.re
        re.lastIndex = 0
        let m
        while ((m = re.exec(t)) !== null) {
            if (m[0].length === 0) {
                re.lastIndex++
            }
            //先取區間再呼叫when(when只決定是否遮, 不能改變所遮之區間)
            let iv = [m.index, m.index + m[0].length]
            if (ext && iv[1] > iv[0]) {
                ext.push([iv[0], iv[1]])
            }
            let ind = m.indices
            if (ind && p.group !== undefined && p.group !== null) {
                let gs = Array.isArray(p.group) ? p.group : [p.group]
                for (let g of gs) {
                    let x = typeof g === 'number' ? ind[g] : (ind.groups ? ind.groups[g] : undefined)
                    if (x) {
                        iv = [x[0], x[1]]
                        break
                    }
                }
            }
            let ok = true
            if (p.when !== null) {
                try {
                    let w = p.when(m)
                    markHandled(w, pmMarkHandled) //回傳之原生Promise(含rejected)標記已處理, 不產生未處理之rejection(其為真值, 視為要遮)
                    ok = !!w
                }
                catch (err) {
                    ok = true
                }
            }
            if (!ok) {
                continue
            }
            if (iv[1] > iv[0]) {
                ivs.push(iv)
            }
        }
    }
}


//labelOfGroup, 合併組[g, k)之取代字樣: 有帶標籤之區間恰覆蓋整組[cs, ce)且標籤一致者用該標籤, 否則MASK(部分重疊、不同秘密相交、標籤不一致皆不以單一標籤代表)
//  恰覆蓋整組之區間另帶引號(第4元素: JSON之null、布林、數字)者, 取代字樣以該引號包住
let labelOfGroup = (ivs, g, k, cs, ce) => {
    let label
    let q = ''
    for (let i = g; i < k; i++) {
        let x = ivs[i]
        if (x[0] !== cs || x[1] !== ce) {
            continue
        }
        if (x[3] !== undefined) {
            q = x[3]
        }
        if (x[2] !== undefined) {
            label = label === undefined || label === x[2] ? x[2] : MASK
        }
    }
    return `${q}${label === undefined ? MASK : label}${q}`
}


//applyIvs, 合併相交之區間後一次取代為遮罩字樣
//limit(選用)為原文位置之上限: 只輸出原文位置limit之前之內容(起於limit之前之遮罩照輸出, 其後之原文一律不輸出), 截點以原文位置計而非遮後長度
let applyIvs = (s, ivs, limit = Infinity) => {
    let lim = Math.min(limit, s.length)
    if (ivs.length === 0) {
        return s.slice(0, lim)
    }
    ivs.sort((a, b) => a[0] - b[0] || b[1] - a[1])
    let out = ''
    let pos = 0
    let cs = ivs[0][0]
    let ce = ivs[0][1]
    let g = 0 //本合併組之首個區間索引
    for (let k = 1; k <= ivs.length; k++) {
        if (k < ivs.length && ivs[k][0] < ce) {
            ce = Math.max(ce, ivs[k][1])
            continue
        }
        if (cs >= lim) {
            break
        }
        out += s.slice(pos, cs) + labelOfGroup(ivs, g, k, cs, ce)
        pos = ce
        g = k
        if (k < ivs.length) {
            cs = ivs[k][0]
            ce = ivs[k][1]
        }
    }
    return out + (pos < lim ? s.slice(pos, lim) : '')
}


//remaskLabels, 有帶標籤之秘密時, 對取代後之結果o(接在本次之前已交出之文字pre之後)再比對一次已知秘密, 命中而落在o內之部分改為MASK:
//標籤與相鄰之原文可能拼出秘密(如秘密'TOKEN-123'帶標籤'123'時之'TOKEN-TOKEN-123')。未用標籤者原樣回傳(同原行為)
let remaskLabels = (o, mt, pre = '') => {
    if (mt.labels === null) {
        return o
    }
    let ivs = []
    addSecrets(pre + o, mt, ivs)
    let n = pre.length
    let again = ivs.filter((x) => x[1] > n).map((x) => [Math.max(0, x[0] - n), x[1] - n])
    return again.length === 0 ? o : applyIvs(o, again)
}


//cutAt, 截至n個碼元: 切點落在一對代理碼元中間時該對整個不取, 輸入本來就有之孤立代理碼元照留(單一實作為_strCp之headCu, R-STR-CUT-01)
let cutAt = headCu


//spansOf, 文字遮罩之全部規則於t上之命中區間(未合併; 文字遮罩與串流遮罩器之切點判定共用, 單一實作):
//已知秘密、網址帳密、憑證鍵值對與Bearer(ctx.cred為false者不用此二項內建樣式)、套件樣式
//ext(選用)另收各命中之整段範圍(遮罩區間加其判定所需之鍵、scheme等前文; 已知秘密即其區間), 供串流遮罩器避免切點落在命中之內
//frameAt(選用)、open(選用)分別轉交addPatterns、addUrlCred(見其說明; 只maskLine於單行化與截點路徑傳入)
let spansOf = (t, ctx, ext, frameAt, open) => {
    let ivs = []
    addSecrets(t, ctx.mt, ivs)
    if (ext) {
        for (let x of ivs) {
            ext.push([x[0], x[1]])
        }
    }
    if (ctx.cred !== false) {
        addUrlCred(t, ivs, ext, open)
        addPairs(t, ivs, ext)
    }
    addPatterns(t, ctx.pats, ivs, ext, frameAt)
    return ivs
}


//maskStr, 文字遮罩之主體(ctx為{ mt, pats, mode, cred }): 先截至「上限+最長秘密長度+1024」再於原文上求全部規則之命中區間, 合併後一次取代; 遮後超過上限者截短並接…(len=原長)
let maskStr = (s, ctx) => {
    let n = s.length
    //對外錯誤值(reject模式)不截長度(其長度即呼叫端原值之長度; 截短會使不含憑證之長字串亦被判為需處理)
    let cut = ctx.mode !== 'reject' && n > LIM.str
    let t = cut ? cutAt(s, LIM.str + ctx.mt.maxLen + 1024) : s
    let ivs = spansOf(t, ctx)
    if (!cut) {
        return remaskLabels(applyIvs(t, ivs), ctx.mt)
    }
    //截點以原文位置計(遮後變短時亦不輸出原文上限之後之內容), 不切開代理對
    let lim = cutAt(s, LIM.str).length
    return `${remaskLabels(applyIvs(t, ivs, lim), ctx.mt)}…(len=${n})`
}


//INPUT_MAX, maskDiagText之opt.maxInput上限(UTF-16碼元): 遮罩成本隨輸入長度線性增加, 實測(Node v24, 見maskDiagText之JSDoc)2000000字元時最壞形態亦在百毫秒內; 超過者視為未給(用預設LIM.str, 不夾至此值: 夾至上限會使使用端寫錯數量級時悄悄輸出兩百萬字元; ws1215c第8項a)
//WIN_EXT, 單行化後視窗(截點之後供比對用之原文)不足時改用之視窗上限(自輸入開頭起算至截點加WIN_EXT碼元); 仍不足者縮短輸出(見maskLine)
const INPUT_MAX = 2000000
const WIN_EXT = 1048576
const RE_FRAME = /\n {4}at /


//readCount, opt之正整數(maxInput、maxLen): 有效整數(iseint, 安全整數; 數字字串依K7亦可: '4'、'4.0'、'4e0'、'+4'、' 4 ', 精度遺失、小數、非十進位者無效)且至少1; 無效回0(外審F12: 原僅收1至15位純數字)
let readCount = (v) => {
    let n = 0
    if ((typeof v === 'number' || typeof v === 'string') && iseint(v)) {
        n = Number(v)
    }
    return n >= 1 ? n : 0
}


//ownPlain, 新選項(maxInput、oneline、maxLen)之讀取: opt須為一般物件(V4: 陣列、函數、類別實例等視為未給, 其上之自有鍵不採用), 其餘同ownData(只讀自有資料屬性)(外審F11)
let ownPlain = (opt, k) => {
    return plainKind(opt) === 'plain' ? ownData(opt, k) : undefined
}


//normLine, 單行化之正規化(maskDiagText之opt.oneline): 連續之\s(換行、Tab、各種空白字元)壓成一個空白, 再以ctlToQ換控制字元、格式字元與行/段分隔符(同maskDiagCtrl, 單一實作)
//先壓空白再換控制字元: 換行、Tab屬\s而成空白(不成?), 與w-process-status等使用端原寫法之順序相同
let normLine = (s) => {
    return ctlToQ(s.replace(/\s+/g, ' '))
}


//readLineOpt, 讀maskDiagText之opt.maxInput、oneline、maxLen(opt須為一般物件, 只讀自有資料屬性; 無效者視為未給, maxInput超過INPUT_MAX者亦視為未給); 三鍵皆未生效(含maxInput恰為預設值而未搭配另二鍵)者回null, 呼叫端走maskStr(輸出與未加此三鍵前逐位相同)
let readLineOpt = (opt) => {
    let mi = readCount(ownPlain(opt, 'maxInput'))
    let oneline = ownPlain(opt, 'oneline') === true
    let maxLen = readCount(ownPlain(opt, 'maxLen'))
    let cap = mi === 0 || mi > INPUT_MAX ? LIM.str : mi
    if (!oneline && maxLen === 0 && cap === LIM.str) {
        return null
    }
    return { cap, oneline, maxLen }
}


//maskLine, 文字遮罩之限長/單行路徑(maskDiagText之opt.maxInput、oneline、maxLen任一生效時用; 三者皆未生效者走maskStr): 次序固定
//①maxInput: 輸入超過cap(碼元, 不切開代理對)者只輸出其前cap碼元之遮罩結果(其後之原文供比對用而不輸出; 同maskStr)
//②單行化(oneline): 連續\s壓成一個空白 ③控制字元、格式字元、行/段分隔符換?(②③皆在遮罩前, 故遮罩所見即輸出所用之字元; 已知秘密與標籤以同一函數正規化, 見getMatcher)
//④遮罩(全部規則於正規化後之文字上求命中區間、合併、一次取代) ⑤trim(oneline) ⑥maxLen: 以code point計(不切開代理對)超過者截斷並接...(同strTruncate之byCodePoint)
//maxInput截去原文而未給maxLen者接…(len=原長)(同maskStr); 給maxLen者不接(截斷之提示為maxLen之...)
let maskLine = (s, ctx, o) => {
    let n = s.length
    let norm = o.oneline ? normLine : null
    let cut = ctx.mode !== 'reject' && n > o.cap
    let out = ''

    //fAt, 單行化已壓掉換行與縮排而使scope為message之樣式分不出堆疊框架: 於正規化前之原文(raw)求框架起點, 換算為正規化後之位置(框架前之原文正規化後之長度); 無單行化、無樣式或無框架者回undefined(addPatterns自行搜尋)或-1(外審F13)
    //框架起點之前緊鄰空白者(訊息尾端之空白), 該空白與框架之換行、縮排於正規化後併為同一個空白, 邊界退到該空白連續段之起點(使併成之空白歸框架側而不被樣式吞掉, 輸出即非單行化輸出之正規化; 1215d測試所見)
    let fAt = (raw) => {
        if (norm === null || ctx.pats.length === 0) {
            return undefined
        }
        let i = raw.search(RE_FRAME)
        if (i < 0) {
            return -1
        }
        while (i > 0 && /\s/.test(raw[i - 1])) {
            i--
        }
        return norm(raw.slice(0, i)).length
    }
    if (!cut) {
        let t = norm === null ? s : norm(s)
        out = remaskLabels(applyIvs(t, spansOf(t, ctx, undefined, fAt(s))), ctx.mt)
    }
    else {
        let need = ctx.mt.maxLen + 1024 //截點之後供比對用之(正規化後)字數: 最長秘密加網址帳密等樣式之前瞻(同maskStr)
        let head = cutAt(s, o.cap)
        let lim = norm === null ? head.length : norm(head).length //輸出上限(正規化後之位置): 截點之前之原文正規化後之長度
        let w = cutAt(s, o.cap + need)
        let t = norm === null ? w : norm(w)
        //單行化使文字變短, 截點之後之視窗正規化後可能不足need: 輸入尚有未入視窗之部分者, 改以上限WIN_EXT之視窗重算一次; 仍不足者縮短輸出使輸出部分皆有足夠之後文(fail-closed, 不使截點附近之秘密露出前段)
        if (norm !== null && w.length < n && t.length - lim < need) {
            w = cutAt(s, o.cap + WIN_EXT)
            t = norm(w)
            if (w.length < n && t.length - lim < need) {
                lim = Math.max(0, t.length - need) //此時t.length - need < lim(不足之定義), 故不大於原lim
                if (splitsPair(t, lim)) { //不切開代理對(再少輸出1個碼元, 後文仍足夠)
                    lim--
                }
            }
        }
        //視窗尾仍未定界之網址authority(掃至視窗尾未遇空白、/、?、#, 其帳密之@可能在視窗之外)而起點在輸出範圍者: 自://之後遮至視窗尾(fail-closed; 視窗已含全文者掃至結尾即真實結尾, 不遮; 外審F1)
        let open = []
        let ivs = spansOf(t, ctx, undefined, fAt(w), open)
        if (w.length < n) {
            for (let st of open) {
                if (st < lim) {
                    ivs.push([st, t.length])
                }
            }
        }
        out = remaskLabels(applyIvs(t, ivs, lim), ctx.mt)
    }
    if (norm !== null) {
        out = out.trim()
    }
    if (o.maxLen > 0) {
        let h = headCp(out, o.maxLen)
        if (h.length !== out.length) {
            out = `${h}...`
        }
    }
    else if (cut) {
        out += `…(len=${n})`
    }
    return out
}


//maskUrlCred, 只做網址帳密之遮罩(wsemi內部fsDownloadFileVerifyCore、fsEnsureBinsCore之訊息用; 不截長度)
let maskUrlCred = (s) => {
    let t = String(s)
    let ivs = []
    addUrlCred(t, ivs)
    return applyIvs(t, ivs)
}


//getCtx, 由秘密清單與opt建文字遮罩之內容(cred為false者不用網址帳密、憑證鍵值對與Bearer之內建樣式; 只有maskDiagText與串流遮罩器之opt.credPatterns會傳false)
//norm(選用)為單行化之正規化函數(maskDiagText之opt.oneline), 見getMatcher
let getCtx = (list, opt, mode = 'detail', cred = true, norm = undefined) => {
    let pats = []
    try {
        pats = resolvePatterns(ownData(opt, 'patterns'), mode)
    }
    catch (err) {
        pats = []
    }
    return { mt: getMatcher(list, norm), pats, mode, cred: cred !== false }
}


//RE_CTL, 控制字元(Cc: C0、DEL、C1)、格式字元(Cf: 雙向覆寫U+202A~202E與U+2066~2069、零寬字元、BOM等, 可使log行重排或隱藏內容)與行/段分隔符(Zl、Zp: U+2028、U+2029)
const RE_CTL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu


//ctlToQ, 字串之控制字元、格式字元與行/段分隔符換成?(getDiagShape之鍵名、maskDiagCtrl、maskDiagToken共用, 單一實作)
let ctlToQ = (s) => {
    return s.replace(RE_CTL, '?')
}


//optMode, 內部呼叫所附之模式(maskDiagErr轉交maskDiagCopy時為reject: 不併入錯誤自帶之路徑、不用detailOnly樣式); 使用端之opt無此鍵
const MODE_KEY = Symbol('diagMode')
const BUDGET_KEY = Symbol('diagBudget')
//SELF_TEXT_KEY, 內部呼叫(cvErr)於opt附此鍵且值為true者: maskDiagErr不呼叫物件之toJSON、toString(呼叫端自行取文字, 且將所得文字再遮罩)
const SELF_TEXT_KEY = Symbol('diagSelfText')
let optMode = (opt) => {
    return ownData(opt, MODE_KEY) === 'reject' ? 'reject' : 'detail'
}


//normLabel, label正規化(console、funLog、轉接器同一規則): 非字串為'(label)', 控制字元、格式字元與行/段分隔符換?(ctlToQ, 同maskDiagCtrl; 2026-11-24 twsm1b起含Cf〔雙向覆寫、零寬字元等〕), 至多200字元
let normLabel = (label) => {
    let s = typeof label === 'string' ? label : '(label)'
    s = ctlToQ(s)
    return cutAt(s, LIM.label)
}


//normSafeVal, safe之值正規化: 字串(至多200字元)、有限數字、布林、null、陣列(至多20項)與至多2層之純物件; bigint為'(bigint)'; 其餘'[Object]'; 不執行使用端程式、不做文字遮罩
let normSafeVal = (v, depth, stack) => {
    try {
        return normSafeValCore(v, depth, stack)
    }
    catch (err) {
        return '[Uncopyable]' //一格無法讀取(已撤銷之Proxy等)只影響該格
    }
}
let normSafeValCore = (v, depth, stack) => {
    if (typeof v === 'string') {
        return cutAt(v, LIM.safeStr)
    }
    if (typeof v === 'number') {
        return Number.isFinite(v) ? v : null
    }
    if (typeof v === 'boolean' || v === null || v === undefined) {
        return v
    }
    if (typeof v === 'bigint') {
        return '(bigint)'
    }
    if (typeof v === 'function') {
        return '[Function]'
    }
    if (typeof v !== 'object') {
        return '[Object]'
    }
    if (stack.indexOf(v) >= 0) {
        return '[Circular]'
    }
    if (isProxy(v)) {
        return '[Proxy]'
    }
    let isArr = Array.isArray(v)
    let p = Object.getPrototypeOf(v)
    if (!isArr && p !== Object.prototype && p !== null) {
        markDropped(v) //原值不交出: 原生Promise(含rejected)標記已處理
        return '[Object]'
    }
    if (depth >= LIM.safeDepth) {
        return '[Object]'
    }
    stack.push(v)
    try {
        if (isArr) {
            let dl = gd(v, 'length')
            let len = dl !== undefined && hasOwn(dl, 'value') ? dl.value : 0
            let r = []
            for (let i = 0; i < Math.min(len, LIM.safeArr); i++) {
                let d = gd(v, String(i))
                r.push(d === undefined ? undefined : (hasOwn(d, 'value') ? normSafeVal(d.value, depth + 1, stack) : '[Getter/Setter]'))
            }
            if (len > LIM.safeArr) {
                r.push('[Truncated]')
            }
            return r
        }
        return safeObj(v, null, LIM.safeArr, (x) => normSafeVal(x, depth + 1, stack))
    }
    finally {
        stack.pop()
    }
}


//safeObj, safe之物件欄位: 依Reflect.ownKeys之序取自有可列舉字串鍵(allow為Set時只取其所列之鍵, 恆含errType、errCode; 名單外之鍵不讀描述子), 至多maxOut個;
//讀描述子之次數至多maxOut之SAFE_READ_X倍(無util時Proxy之陷阱執行次數亦有界; 不可列舉之鍵不佔輸出名額); 有可列舉之鍵未輸出或未讀之鍵時加[Truncated]鍵(與既有鍵同名者以序號另取, 不覆寫)
const SAFE_READ_X = 4
let safeObj = (v, allow, maxOut, val) => {
    let r = {}
    let nOut = 0
    let nRead = 0
    for (let k of Reflect.ownKeys(v)) {
        if (typeof k !== 'string' || (allow !== null && k !== 'errType' && k !== 'errCode' && !allow.has(k))) {
            continue
        }
        if (nRead >= maxOut * SAFE_READ_X) {
            defKey(r, '[Truncated]', '[Truncated]', true)
            break
        }
        nRead++
        let d = gd(v, k)
        if (d === undefined || !d.enumerable) {
            continue
        }
        if (nOut >= maxOut) {
            defKey(r, '[Truncated]', '[Truncated]', true)
            break
        }
        nOut++
        defKey(r, k, hasOwn(d, 'value') ? val(d.value) : '[Getter/Setter]', true)
    }
    return r
}


//normSafe, safe正規化: 非純物件為undefined; 只取自有可列舉字串鍵(safeKeys為陣列時只留其所列之鍵, 恆含errType、errCode), 至多LIM.safeKeys個(規則見safeObj); 任何失敗為undefined
//以Reflect.ownKeys取鍵, 只對白名單內之鍵讀描述子(讀取次數有上限, 無util時Proxy之陷阱執行次數亦有界); 白名單以Set查(成本與鍵數成線性)
let normSafe = (safe, safeKeys) => {
    try {
        if (safe === null || typeof safe !== 'object' || isProxy(safe) || Array.isArray(safe)) {
            return undefined
        }
        let p = Object.getPrototypeOf(safe)
        if (p !== Object.prototype && p !== null) {
            return undefined
        }
        let allow = Array.isArray(safeKeys) ? new Set(safeKeys) : null
        return safeObj(safe, allow, LIM.safeKeys, (x) => normSafeVal(x, 0, [safe]))
    }
    catch (err) {
        return undefined
    }
}


//nextNo, 各副本之同名鍵下一個序號(使碰撞之序號查找為攤銷常數時間)
let nextNo = new WeakMap()


//freeKey, 副本上未被佔用之鍵: 遮罩後同名者以鍵#2等序號保留, 不覆蓋前者(物件、錯誤與Map之鍵共用; has為佔用判定)
let freeKey = (r, key, has) => {
    if (typeof key !== 'string' || !has(key)) {
        return key
    }
    let m = nextNo.get(r)
    if (m === undefined) {
        m = new Map()
        nextNo.set(r, m)
    }
    let i = m.get(key) || 2
    while (has(`${key}#${i}`)) {
        i++
    }
    m.set(key, i + 1)
    return `${key}#${i}`
}


//defKey, 於副本定義鍵(同名者依freeKey取序號; defineProperty使__proto__為自有鍵)
let defKey = (r, key, val, enumerable) => {
    let k = freeKey(r, key, (x) => hasOwn(r, x))
    Object.defineProperty(r, k, { value: val, writable: true, enumerable, configurable: true })
}


//isClassProto, 原型是否為類別之原型(自有資料constructor為函數, 且其自有資料prototype即此原型)或null: 對外錯誤值之副本只沿用此類原型(保留instanceof), 資料物件作原型者不沿用(其可列舉之繼承資料會隨副本交出)
let isClassProto = (p) => {
    if (p === null) {
        return true
    }
    if (isProxy(p)) {
        return false
    }
    let c = ownData(p, 'constructor')
    return typeof c === 'function' && ownData(c, 'prototype') === p
}


//isTextFn, 自有屬性k(描述子d)是否為String()與樣板字串取文字時所用之方法: toString、Symbol.toPrimitive之值為函數或為存取器者; 對外錯誤值之副本上被替換為字樣者不帶入(字樣不是函數, 對副本取String()會拋TypeError)
//  Symbol.toPrimitive為undefined、null者同沒有此方法, 亦不帶入
let isTextFn = (k, d) => {
    if (k !== 'toString' && k !== Symbol.toPrimitive) {
        return false
    }
    return !hasOwn(d, 'value') || typeof d.value === 'function' || (k === Symbol.toPrimitive && (d.value === undefined || d.value === null))
}


//TEXT_NOT, 為函數而本身不給出文字者: 內建之valueOf回傳物件本身, 日期之Symbol.toPrimitive只轉呼叫toString、valueOf
const TEXT_NOT = [Object.prototype.valueOf, Date.prototype[Symbol.toPrimitive]]

//canText, 對副本r取String()時有無方法可用, 不呼叫: toString、valueOf或Symbol.toPrimitive為函數(TEXT_NOT除外), 或Symbol.toPrimitive為其他值(原物件取文字即拋錯); 存取器與無從確認者視為有(類別定義之一部分, 照留)
let canText = (r) => {
    return ['toString', 'valueOf', Symbol.toPrimitive].some((k) => {
        let d = gd(r, k) || protoDesc(r, k)
        if (d === null) {
            return false
        }
        if (d === NONE || !hasOwn(d, 'value')) {
            return true
        }
        return typeof d.value === 'function' ? !TEXT_NOT.includes(d.value) : k === Symbol.toPrimitive && d.value !== undefined && d.value !== null
    })
}


//defText, 對外錯誤值之副本r沒有可取文字之方法(如toString為字串; canText)者, 取String()會拋TypeError: 以不可列舉之Symbol.toPrimitive補上固定之文字; 已有者不補(補上者亦改變轉為數字之結果, 如Date之副本)
//  呼叫端於自有屬性皆已定義後才呼叫
let defText = (r) => {
    if (canText(r)) {
        return
    }
    Object.defineProperty(r, Symbol.toPrimitive, { value: () => '[object Object]', writable: true, enumerable: false, configurable: true })
}


//markHandled, 診斷之回傳值(funLog、write)標記已處理: 可偵測之Proxy不處理(不觸發其陷阱), 其餘交單一擁有者_pmMarkHandled(只對原生Promise, 不呼叫一般thenable之then)
let markHandled = (r, pmMarkHandled) => {
    if (!isProxy(r)) {
        pmMarkHandled(r)
    }
}


//isNativePm, 是否為內建之Promise建構子且其Symbol.species為內建之存取器(then以之建立衍生Promise時不執行使用端程式): 本realm者恰為Promise且species之getter為載入時之內建;
//跨realm者以原始碼判定(建構子為'function Promise() { [native code] }'、species之getter為'function get [Symbol.species]() { [native code] }', 內建之species getter皆回傳this), 可偵測之Proxy為否
const PM_SPECIES = getterOf(Promise, Symbol.species)
const RE_PM_SRC = /^function Promise\(\) \{\s*\[native code\]\s*\}$/
const RE_SPECIES_SRC = /^function get \[Symbol\.species\]\(\) \{\s*\[native code\]\s*\}$/
let isNativeSrc = (f, re) => {
    let s = typeof f === 'function' && !isProxy(f) ? tryCall(FN_SRC, f) : NONE
    return typeof s === 'string' && re.test(s)
}
let isNativePm = (C) => {
    if (typeof C !== 'function' || isProxy(C)) {
        return false
    }
    let sp = gd(C, Symbol.species)
    if (sp === undefined || hasOwn(sp, 'value')) {
        return false
    }
    if (C === Promise) {
        return PM_SPECIES !== null && sp.get === PM_SPECIES
    }
    return isNativeSrc(C, RE_PM_SRC) && isNativeSrc(sp.get, RE_SPECIES_SRC)
}


//speciesSafe, then取得v之species(讀v.constructor與其Symbol.species)是否不執行使用端程式: 沿原型鏈(含自身, 有界)找首個constructor描述子, 須為資料屬性且其值為內建Promise(isNativePm)或undefined;
//值為undefined者、原型鏈至null皆無constructor者(原型為null者即是), then用內建Promise而不讀species; 途中遇可偵測之Proxy、存取器或超過上限為否
//pv為呼叫端已取得之v之原型(有給者不再對v取原型: 無util時v可能為不可偵測之Proxy, 少執行一次其陷阱)
let speciesSafe = (v, pv) => {
    let x = v
    for (let i = 0; i <= LIM.proto; i++) {
        if (x === null) {
            return true
        }
        if (isProxy(x)) {
            return false
        }
        let d = gd(x, 'constructor')
        if (d !== undefined) {
            return hasOwn(d, 'value') && (d.value === undefined || isNativePm(d.value))
        }
        x = i === 0 && pv !== undefined ? pv : Object.getPrototypeOf(x)
    }
    return false
}


//markDropped, 遮罩時捨棄而不交出之原值(替換為[Promise]、[Object]、憑證鍵名之***, 或清單無法使用時之整體替換)若為原生Promise則標記已處理(無人能再處理其rejection, 不產生未處理之rejection):
//只在then之species取得不執行使用端程式時(speciesSafe)交_pmMarkHandled(其以品牌判定原生Promise): 本realm與跨realm之原生Promise、原型為null者皆標記;
//constructor或Symbol.species查得使用端程式者(一般子類別之建構子、被改寫者)不標記(已知限制); constructor查得資料值undefined者then用內建Promise, 標記;
//無util時Proxy不可偵測(v可能為Proxy而執行其陷阱): 只取v之原型一次並讀v之自有constructor描述子, 只處理原型為null或恰為本realm之Promise.prototype者(不讀其他原型物件), 跨realm者不標記(已知限制)
let markDropped = (v) => {
    try {
        if (!isObjLike(v) || isProxy(v)) {
            return
        }
        let util = TYPES !== null && typeof TYPES.isPromise === 'function'
        if (util && !TYPES.isPromise(v)) {
            return //非原生Promise(util可用時以品牌判定, 含跨realm), 不必走原型鏈
        }
        let pv //無util時已取得之原型, 交speciesSafe沿用
        if (!util) {
            pv = Object.getPrototypeOf(v)
            if (pv !== null && pv !== Promise.prototype) {
                return
            }
        }
        if (!speciesSafe(v, pv)) {
            return
        }
        pmMarkHandled(v)
    }
    catch (err) {
        //標記失敗不影響遮罩
    }
}


//hasUtil, util.types是否可用(測試與文件用)
let hasUtil = () => {
    return TYPES !== null
}


export {
    MASK, LIM, TYPES, NONE, STACK_GETTER, ERR_CTORS, RE_INDEX,
    BL_AB, BL_SAB, BL_TA, BL_DV, SZ_MAP, SZ_SET, RE_SOURCE, DATE_TIME, MAP_ENTRIES, SET_VALUES, MAP_IT_NEXT, SET_IT_NEXT,
    gd, hasOwn, tryCall, isObjLike, readOpt, isProxy, ownData, declOf, protoChain, protoDesc, isErr, unbox, kindOf, className, ctorName, errCtorOf, stackReadable, readStack,
    CRED_SCHEME_SRC, isIndexKey, symDesc, isCredKey, pickList, getMatcher, getCtx, maskStr, maskLine, readLineOpt, ownPlain, normLine, INPUT_MAX, maskUrlCred, applyIvs, remaskLabels, addUrlCred, addSecrets, spansOf, ctlToQ, normLabel, normSafe, hasUtil, cutAt, splitsPair,
    MODE_KEY, BUDGET_KEY, SELF_TEXT_KEY, optMode, isRootObjProto, isClassProto, isTextFn, defText, markHandled, markDropped, freeKey, defKey, arrVals, LIST_FAIL_ITEM, isSharedConn
}
