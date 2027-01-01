import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import isestr from './isestr.mjs'
import optVal from './_optVal.mjs'
import unbox from './_unbox.mjs'
import plainKind from './_plainKind.mjs'
import { CODES } from './_diagCodes.mjs'
import { opFailedMsg } from './_opFailed.mjs'
import { NO_CAUSE } from './_errMsgKey.mjs'
import { headCu } from './_strCp.mjs'


//levelCauseMax、levelJsonMax、lengthMessageMax: opt類參數(opt之鍵), 有效整數且為個數(iseint, use: 'count'; 前兩者min: 1, lengthMessageMax可為0代表不限制長度), 非預期(含小數、超出個數範圍、Infinity、'0x10'、包裝物件等)改用預設8、6、0, 不報錯; opt.debug為true時另以固定詞彙警告
let RULE_LEVEL_CAUSE_MAX = { fn: 'getErrorMessage', name: 'opt.levelCauseMax', kind: 'eint', chk: { use: 'count', min: 1 } }
let RULE_LEVEL_JSON_MAX = { fn: 'getErrorMessage', name: 'opt.levelJsonMax', kind: 'eint', chk: { use: 'count', min: 1 } }
let RULE_LENGTH_MESSAGE_MAX = { fn: 'getErrorMessage', name: 'opt.lengthMessageMax', kind: 'eint', chk: { use: 'count' }, defDesc: '0 (no length limit)' }


//本函數刻意不使用isErr、isstr、isobj、isarr等型別守衛做分派
//  原因: 該四者皆建立於Object.prototype.toString.call與lodash isError之上, 而
//    (1) Object.prototype.toString.call會觸發Symbol.toStringTag之getter
//    (2) lodash isError第三子句會讀取value.message
//    (3) haskey之key in obj會觸發Proxy之has陷阱
//  三者皆可拋錯, 且拋在任何try之前, 故「先判型別再分支」之架構無法以逐點包try補完
//  改採候選階梯: 不做型別分派, 依序嘗試各候選來源, 每階獨立try, 取第一個非空字串


//FUNC, 函數(含類別)之固定詞彙: 不輸出函數原始碼
const FUNC = '[Function]'


//prim, 值轉字串, 只處理證實不觸發使用者程式碼者, 其餘回''交由後段處理
//  typeof對任何值(含已撤銷之Proxy)皆不拋錯, 是唯一絕對安全之型別探測
function prim(v) {
    let t = typeof v
    if (t === 'string') {
        return v
    }
    if (v === null || v === undefined) {
        return ''
    }
    if (t === 'number' || t === 'boolean' || t === 'bigint') {
        return String(v)
    }
    if (t === 'symbol') {
        return String(v) //Symbol僅String()可轉, 樣板字面量與+皆拋TypeError
    }
    return ''
}


//attempt, 執行取值函數並保證回傳字串, 任何拋錯或非字串一律回''
function attempt(fn) {
    try {
        let v = fn()
        return (typeof v === 'string') ? v : ''
    }
    catch (err) {
        return ''
    }
}


//isArr, 是否為陣列: Array.isArray不觸發使用者程式碼, 只於已撤銷之Proxy拋錯(視為否)
function isArr(v) {
    try {
        return Array.isArray(v)
    }
    catch (err) {
        return false
    }
}


//isTextable, 物件可否以String()取文字: 陣列不可, 其元素之函數會成為原始碼; 錯誤之toString以name與message組成文字, 任一為函數或陣列者亦不可
//  讀取拋錯者視為可: String()自身亦拋錯而由attempt得空字串
function isTextable(v) {
    let bad = (t) => typeof t === 'function' || isArr(t)
    try {
        return !bad(v) && !bad(v.message) && !bad(v.name)
    }
    catch (err) {
        return true
    }
}


//dropCause, 去掉cause鍵之淺層副本(供jsonSafe): JSON.stringify先呼叫各值之toJSON才呼叫replacer, 只靠replacer略去者, cause之toJSON拋錯會使整個物件之文字遺失
//  副本只列自有可列舉之字串鍵(同JSON.stringify所列, 次序不變), 不讀cause; 以Object.fromEntries建立, 名為__proto__之鍵亦為一般鍵
//  不須副本者回原物件: 無自有可列舉之cause鍵, 或JSON.stringify不逐鍵列出者(陣列、包裝物件、有toJSON者)
function dropCause(v) {
    if (v === null || typeof v !== 'object' || !Object.prototype.propertyIsEnumerable.call(v, 'cause')) {
        return v
    }
    if (Array.isArray(v) || unbox(v) !== v || typeof v.toJSON === 'function') {
        return v
    }
    return Object.fromEntries(Object.keys(v).filter((k) => k !== 'cause').map((k) => [k, v[k]]))
}


//jsonSafe, 序列化並保證回傳字串, 去環、轉BigInt、限深度, 全程不拋錯
//  不用o2j之理由: o2j之契約為「序列化失敗回空字串」, 對循環參照與BigInt一律回''
//  本函數需要的是盡力降級(環處填[Circular]、BigInt轉字串、超深填[Deep]), 若改動o2j
//  將變更其既有契約而波及其呼叫端, 故於此另行實作
//  noCause為true時略去最外層物件之cause鍵(先以dropCause取副本; 有toJSON者為其結果之最外層, 由replacer略去), 更深處之同名鍵照列
function jsonSafe(v, levelMax, noCause) {
    try {
        let seen = new WeakSet()
        let stack = []
        let w = noCause ? dropCause(v) : v
        if (w !== v) {
            seen.add(v) //以副本代替: 其下指回原物件者仍為循環參照
        }
        let r = JSON.stringify(w, function(k, val) {
            while (stack.length > 0 && stack[stack.length - 1] !== this) {
                stack.pop()
            }
            if (noCause && k === 'cause' && stack.length === 1) {
                return undefined
            }
            if (stack.length >= levelMax) {
                return '[Deep]'
            }
            if (typeof val === 'bigint') {
                return String(val)
            }
            if (val !== null && typeof val === 'object') {
                if (seen.has(val)) {
                    return '[Circular]'
                }
                seen.add(val)
                stack.push(val)
            }
            return val
        })
        //JSON.stringify對undefined、Symbol、函數、以及toJSON回undefined者
        //會「正常回傳undefined」而非拋錯, 故不可只靠try catch, 須驗回傳型別
        return (typeof r === 'string') ? r : ''
    }
    catch (err) {
        return ''
    }
}


//unquote, toJSON回字串者(如Date)之JSON輸出會多包一層引號, 剝掉才是可讀值
function unquote(j) {
    if (j.length >= 2 && j[0] === '"' && j[j.length - 1] === '"') {
        let u = attempt(() => {
            return JSON.parse(j)
        })
        if (u !== '') {
            return u
        }
    }
    return j
}


//normalizeMsg, message為非字串時轉為字串
function normalizeMsg(raw, o) {
    if (raw === undefined) {
        return '' //視為無message, 由呼叫端往下一階
    }
    if (raw === null) {
        return 'null'
    }
    if (typeof raw === 'function') {
        return FUNC
    }
    let p = prim(raw)
    if (p !== '') {
        return p
    }
    let j = jsonSafe(raw, o.levelJsonMax, o.noCauseMsg)
    if (j !== '' && j !== '{}') {
        return unquote(j)
    }
    if (!isTextable(raw)) {
        return j
    }
    let s = attempt(() => {
        return String(raw)
    })
    if (s !== '' && s !== '[object Object]') {
        return s
    }
    return j
}


//readCause, 沿cause鏈取根因
//  WeakSet與深度上限兩者皆需: WeakSet擋環(自我參照、互相參照), 深度上限擋合法之超長鏈
//  o.noCause為true者不取(回''): 沿鏈之走訪只在本函數之迴圈, 各層以noCause取自身之文字(下一層由迴圈取),
//  否則訊息為空之各層會各自再展開其後之整條鏈(同一訊息重複出現, 次數隨層數倍增; 互相參照者不終止)
function readCause(err, o) {
    if (o.noCause) {
        return ''
    }
    let seen = new WeakSet()
    if (err !== null && (typeof err === 'object' || typeof err === 'function')) {
        seen.add(err) //起點須先入集合, 否則a->b->a會把a再展開一次
    }
    let cur = err
    let ms = []
    for (let i = 0; i < o.levelCauseMax; i++) {
        let nx = null
        try {
            nx = cur.cause
        }
        catch (_err) {
            break
        }
        if (nx === null || nx === undefined) {
            break
        }
        if (typeof nx === 'object' || typeof nx === 'function') {
            if (seen.has(nx)) {
                break
            }
            seen.add(nx)
        }
        let m = core(nx, { ...o, useCause: false, noCause: true })
        if (m !== '') {
            ms.push(m)
        }
        cur = nx
    }
    return ms.join(' <- ')
}


//readAggregate, 取AggregateError之errors各項message, 各項不再展開其errors; 項之訊息為空者照取其cause(各項之取法不因所在之層而異)
//  errors之讀取、判型(已撤銷之Proxy使Array.isArray拋錯)與length之讀取拋錯者回'', 單項之讀取拋錯者略過該項, 皆不影響已取得之其他訊息
function readAggregate(err, o) {
    let arr = null
    let n = 0
    try {
        arr = err.errors
        n = Array.isArray(arr) ? Math.min(arr.length, o.levelCauseMax) : 0 //length非數字(Proxy)者之轉換亦在try內
    }
    catch (_err) {
        return ''
    }
    let ms = []
    for (let i = 0; i < n; i++) {
        let x = null
        try {
            x = arr[i]
        }
        catch (_err) {
            continue
        }
        if (x === err) {
            continue //errors含自身者跳過, 避免重複展開
        }
        let m = core(x, { ...o, useCause: false, useAggregate: false, useErrors: false, noCause: false })
        if (m !== '') {
            ms.push(m)
        }
    }
    return ms.join('; ')
}


//sysCodeOf, 錯誤或物件之系統錯誤碼(系統錯誤名與Node內部代碼, 同getDiagBriefErr所收者; 不含本套件之代碼, 其訊息本不含路徑), 無則''
function sysCodeOf(err) {
    let c = attempt(() => {
        return err.code
    })
    return c !== '' && (CODES.SYS.includes(c) || CODES.NODE.includes(c)) ? c : ''
}


//core, 候選階梯本體
function core(err, o) {

    //階0, typeof快篩, 對原始型別直接回, 零成本且絕對安全, 涵蓋最常見之throw 'msg'
    if (typeof err === 'string') {
        return err //含空字串, 原樣回傳
    }
    if (err === null || err === undefined) {
        return ''
    }
    if (typeof err === 'number') {
        return Number.isNaN(err) ? '' : String(err)
    }
    if (typeof err === 'boolean' || typeof err === 'bigint' || typeof err === 'symbol') {
        return String(err)
    }

    //函數(含類別), 只取自身之message(非空字串), 其餘為固定詞彙; 不看cause與errors
    if (typeof err === 'function') {
        let m = attempt(() => {
            return err.message
        })
        return m !== '' ? m : FUNC
    }

    //以下err必為object

    //sc, 帶系統錯誤碼者以固定詞彙代替其訊息
    let sc = o.useCodeMsg ? sysCodeOf(err) : ''

    //一般物件整個序列化(序列化失敗者走後段)
    if (o.useObjJson && sc === '' && plainKind(err) === 'plain') {
        let j = unquote(jsonSafe(err, o.levelJsonMax, o.noCause))
        if (j !== '') {
            return j
        }
    }

    //階1, 取message, 全程只讀一次
    let raw = null
    let bMsg = false
    try {
        raw = sc !== '' ? opFailedMsg(sc) : err.message
        bMsg = true
    }
    catch (_err) {
        bMsg = false
    }

    if (bMsg && typeof raw === 'string') {

        //message為非空字串, 直接為結果
        if (raw !== '') {
            let head = raw
            if (o.useCause) {
                let c = readCause(err, o)
                if (c !== '') {
                    head = `${head} <- ${c}`
                }
            }
            if (o.useAggregate) {
                let a = readAggregate(err, o)
                if (a !== '') {
                    head = `${head} [${a}]`
                }
            }
            return head
        }

        //message為空字串, 屬「有message欄位但無內容」, 沿用既有語意回空字串
        //  惟若有cause則取之, 因該情形下呼叫端與本函數皆取不到任何資訊, 而資訊確實存在; cause亦無者取errors各項, 不論useAggregate為何(理由同cause):
        //  Node連localhost而兩個位址皆連不上時即為此形(message為空, 各次連線之錯誤在errors)
        let c = readCause(err, o)
        if (c !== '') {
            return c
        }
        return o.useErrors ? readAggregate(err, o) : ''
    }

    //message非字串者先正規化
    if (bMsg) {
        let m = normalizeMsg(raw, o)
        if (m !== '') {
            return m
        }
    }

    //階2, cause與aggregate, 用於無message但有此二者之情形
    let c = readCause(err, o)
    if (c !== '') {
        return c
    }
    if (o.useAggregate) {
        let a = readAggregate(err, o)
        if (a !== '') {
            return a
        }
    }

    //階3, JSON序列化
    let j = jsonSafe(err, o.levelJsonMax, o.noCause)
    let ju = unquote(j)
    if (ju !== '' && ju !== '{}') {
        return ju
    }

    //階4, String(err), 救回Date、RegExp、Map、宿主物件等JSON給不出內容者
    let s = ''
    if (isTextable(err)) {
        s = attempt(() => {
            return String(err)
        })
    }
    if (s !== '' && s !== '[object Object]') {
        return s
    }

    //階5, 型別標籤, 本身亦會觸發Symbol.toStringTag之getter故包try
    let t = attempt(() => {
        return Object.prototype.toString.call(err)
    })
    if (t !== '' && t !== '[object Object]') {
        return t
    }

    //階6, 序列化結果縱為'{}'仍優於空字串
    if (j !== '') {
        return j
    }

    return ''
}


/**
 * 提取Error內Message訊息
 * err接受任意輸入，於任何err下皆不拋出錯誤且回傳值必為字串
 * 此不拋錯之保證不涵蓋opt，因opt係呼叫端自備之設定物件，其讀取比照本套件慣例不另包try
 *
 * message讀不到(讀取即拋錯)、為物件或為空時，回傳可能含該物件之其他欄位值或cause之文字：來源不受控而要對外輸出者用cvErr，要寫入日誌者先經maskDiagErr或maskDiagText
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getErrorMessage.test.mjs Github}
 * @memberOf wsemi
 * @param {*} err 傳入任意錯誤資料
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useCause=false] 輸入是否串接cause鏈布林值，若為true則將各層cause之訊息以' <- '串接(訊息為空之層略過)，預設false。惟外層message為空字串時，不論本項為何皆取cause，因該情形下無其他資訊來源
 * @param {Boolean} [opt.useAggregate=false] 輸入是否附加AggregateError之errors各項訊息布林值，若為true則以'; '串接後置於方括號內(errors讀不到者視為無，單項讀不到者略過該項)；沒有message者回傳各項訊息以'; '串接之文字(不加方括號)，預設false。惟message為空字串且取不到cause者，不論本項為何皆取errors各項(同上格式)，因該情形下無其他資訊來源(如連線localhost而各位址皆連不上)；各層cause亦同此規則(如fetch連線失敗，其cause為message空白之AggregateError，給opt.useCause為true即得各次連線之錯誤)
 * @param {Boolean} [opt.useObjJson=false] 輸入一般物件是否整個序列化布林值，若為true則一般物件(Object.prototype或null為原型者)不論有無message皆回傳其JSON字串(含message、cause等全部欄位；序列化失敗者同未給)，Error與其他類別之實例照舊取其訊息，沿cause鏈與errors各項亦同此規則，非布林視為false，預設false
 * @param {Boolean} [opt.useCodeMsg=false] 輸入帶系統錯誤碼者是否改回固定詞彙布林值，若為true則code為系統錯誤名(ENOENT、ECONNREFUSED等)或Node內部代碼(ERR_INVALID_ARG_TYPE、UND_ERR_SOCKET等)者以'operation failed (code <錯誤碼>)'代替其訊息(原訊息會帶出路徑、位址或輸入值；詞彙同getDiagBriefErr之opt.format為'error'者)，其餘(含本套件之TIMEOUT、E_*等)照其訊息，沿cause鏈與errors各項亦同此規則；優先於opt.useObjJson，非布林視為false，預設false
 * @param {Integer|String} [opt.levelCauseMax=8] 輸入cause鏈與errors之最大展開層數，opt類參數(有效整數，個數1~4294967295，數字字串亦可，去頭尾空白後取值)，非預期之輸入(0、負數、小數、Infinity、'0x10'、包裝物件、超出範圍等)視為未給而改用預設，不報錯，預設8
 * @param {Integer|String} [opt.levelJsonMax=6] 輸入序列化之最大巢狀深度，超過者以'[Deep]'表示，規則同opt.levelCauseMax，預設6
 * @param {Integer|String} [opt.lengthMessageMax=0] 輸入回傳字串之最大長度，以UTF-16碼元計，超過者截斷並以'...'標記，該標記計入本上限內，切點落在代理對(如表情符號)中間時該對整個不取，opt類參數(有效整數，個數0~4294967295，數字字串亦可)，非預期之輸入視為未給而改用預設，預設0代表不限制長度
 * @param {Boolean} [opt.debug=false] 輸入是否於上列三個數值之opt為非預期之輸入而改用預設時輸出警告布林值，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn，預設null
 * @returns {String} 回傳錯誤訊息字串。沒有資訊之輸入有兩種結果: undefined、null、空字串、NaN、message為空字串而無其他來源之Error回傳空字串''，沒有內容之一般物件與陣列回傳其JSON('{}'、'[]')而非空字串，故判斷有無訊息者不可只看是否為空字串。序列化時循環參照處以'[Circular]'表示、BigInt轉為字串，此二標記不做跳脫，應用資料內若恰有相同字串將無法分辨；函數與類別(含message、cause、errors之項為函數者)回傳其非空字串之message，否則為'[Function]'，不輸出原始碼；陣列只取其JSON，無法序列化者為'[object Array]'(不以toString取文字，其元素之函數會成為原始碼)
 * @example
 *
 * try {
 *     throw new Error('something wrong')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => something wrong
 *
 * try {
 *     throw new Error()
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => ''
 *
 * try {
 *     throw new TypeError('wrong type')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => wrong type
 *
 * try {
 *     throw new RangeError('range bad')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => range bad
 *
 * try {
 *     throw new ReferenceError('ref bad')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => ref bad
 *
 * try {
 *     throw new SyntaxError('syntax bad')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => syntax bad
 *
 * try {
 *     throw new URIError('uri bad')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => uri bad
 *
 * try {
 *     throw new AggregateError([new Error('e1'), 'e2'], 'outer')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => outer
 *
 * try {
 *     throw new AggregateError([new Error('e1'), new Error('e2')], 'outer')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err, { useAggregate: true }))
 * }
 * // => outer [e1; e2]
 *
 * try {
 *     throw new AggregateError([new Error('connect ECONNREFUSED ::1:80'), new Error('connect ECONNREFUSED 127.0.0.1:80')], '')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => connect ECONNREFUSED ::1:80; connect ECONNREFUSED 127.0.0.1:80
 *
 * try {
 *     throw new Error('fetch failed', { cause: new AggregateError([new Error('e1'), new Error('e2')], '') })
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err, { useCause: true, useAggregate: true }))
 * }
 * // => fetch failed <- e1; e2
 *
 * try {
 *     throw new Error('top', { cause: new Error('root cause') })
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => top
 *
 * try {
 *     throw new Error('top', { cause: new Error('root cause') })
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err, { useCause: true }))
 * }
 * // => top <- root cause
 *
 * try {
 *     throw new Error('', { cause: new Error('root only') })
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => root only
 *
 * try {
 *     throw new DOMException('operation was aborted.', 'AbortError')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => operation was aborted.
 *
 * try {
 *     fs.readFileSync('definitely_not_exists_1234567890.txt')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => ENOENT: no such file or directory, open ...
 *
 * try {
 *     fs.readFileSync('definitely_not_exists_1234567890.txt')
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err, { useCodeMsg: true }))
 * }
 * // => operation failed (code ENOENT)
 *
 * console.log(getErrorMessage({ message: 'bad', id: 5 }))
 * // => bad
 *
 * console.log(getErrorMessage({ message: 'bad', id: 5 }, { useObjJson: true }))
 * // => {"message":"bad","id":5}
 *
 * let o = { a: 1 }
 * o.self = o
 * console.log(getErrorMessage(o))
 * // => {"a":1,"self":"[Circular]"}
 *
 * console.log(getErrorMessage({ v: 10n }))
 * // => {"v":"10"}
 *
 * console.log(getErrorMessage({ message: 123 }))
 * // => 123
 *
 * console.log(getErrorMessage(/ab/g))
 * // => /ab/g
 *
 * console.log(getErrorMessage(() => 1))
 * // => [Function]
 *
 * let test1 = async() => {
 *     return Promise.reject('promise reject')
 * }
 * try {
 *     await test1()
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => promise reject
 *
 * let test2 = async() => {
 *     throw new Error('something wrong')
 * }
 * try {
 *     await test2()
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => something wrong
 *
 * let test3 = async() => {
 *     throw new Error()
 * }
 * try {
 *     await test3()
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => ''
 *
 * let test4 = async() => {
 *     throw new TypeError('wrong type')
 * }
 * try {
 *     await test4()
 * }
 * catch (err) {
 *     console.log(getErrorMessage(err))
 * }
 * // => wrong type
 *
 */
function getErrorMessage(err, opt = {}) {

    //useCause
    let useCause = get(opt, 'useCause', null)
    if (!isbol(useCause)) {
        useCause = false
    }

    //useAggregate
    let useAggregate = get(opt, 'useAggregate', null)
    if (!isbol(useAggregate)) {
        useAggregate = false
    }

    //useObjJson
    let useObjJson = get(opt, 'useObjJson', null) === true

    //useCodeMsg
    let useCodeMsg = get(opt, 'useCodeMsg', null) === true

    //levelCauseMax, 非預期改用預設8, 有效則取轉換值
    //  數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let levelCauseMax = col.take(get(opt, 'levelCauseMax', null), 8, RULE_LEVEL_CAUSE_MAX)

    //levelJsonMax, 非預期改用預設6, 有效則取轉換值
    let levelJsonMax = col.take(get(opt, 'levelJsonMax', null), 6, RULE_LEVEL_JSON_MAX)

    //lengthMessageMax, 非預期改用預設0(不限制長度), 有效則取轉換值
    let lengthMessageMax = col.take(get(opt, 'lengthMessageMax', null), 0, RULE_LENGTH_MESSAGE_MAX)

    //noCause, 內部模式(cvErr用, 見_errMsgKey.mjs): 不取err之cause
    let noCause = get(opt, NO_CAUSE, null) === true

    //opt之讀取皆已完成, 至多讀一次debug
    col.flush(opt)

    //optCore
    let optCore = {
        useCause,
        useAggregate,
        useObjJson,
        useCodeMsg,
        useErrors: !noCause, //訊息為空者取errors各項; 內部模式(cvErr)不取, errors之項不再展開(readAggregate)
        levelCauseMax,
        levelJsonMax,
        lengthMessageMax,
        noCause,
        noCauseMsg: noCause, //message為物件時不帶其最外層之cause; 沿cause鏈取文字(readCause)只設noCause, 該鍵不在鏈上, 照列
    }

    //r, 整體try, 任何未預期之拋錯皆有底, 使本函數於任何輸入下皆不拋錯
    let r = ''
    try {
        r = core(err, optCore)
    }
    catch (_err) {
        r = ''
        return r
    }

    //出口正規化, 保證回傳字串
    if (!isestr(r)) {
        r = ''
        return r
    }

    //截斷, 使回傳長度不超過lengthMessageMax, 避免超長訊息塞爆日誌
    //  '...'標記計入上限內, 故回傳長度必然小於等於lengthMessageMax; 上限不大於3時無空間置放標記故直接截斷; 切點落在代理對中間時該對整個不取(不留半個, 故短1個碼元)
    if (optCore.lengthMessageMax > 0 && r.length > optCore.lengthMessageMax) {
        if (optCore.lengthMessageMax > 3) {
            r = headCu(r, optCore.lengthMessageMax - 3) + '...'
        }
        else {
            r = headCu(r, optCore.lengthMessageMax)
        }
    }

    return r
}


export default getErrorMessage
