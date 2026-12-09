import parseNumOpt from './_numOpt.mjs'
import plainKind from './_plainKind.mjs'
import safeText from './_safeText.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import iseint from './iseint.mjs'
import isenum from './isenum.mjs'


//載入時取得之內建(讀取opt所用者: 呼叫端其後改寫這幾個全域不影響讀取; 其餘內建如Map、String.prototype、JSON依執行環境)
let getOwnDesc = Object.getOwnPropertyDescriptor
let hasOwn = Object.prototype.hasOwnProperty
let rApply = Reflect.apply
let isArray = Array.isArray


//MSG_OPT, rd.strict遇opt非一般物件或判型即拋錯時之訊息(V19、dspec §4 V4)
let MSG_OPT = 'invalid opt: must be a readable object'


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


//runCheck, check(v)回傳恰為true才算通過; check非函數、拋錯、回傳非true皆為未通過; 回傳原生Promise者另標記為已處理(其rejection不成為未處理之rejection)
function runCheck(check, v) {
    if (typeof check !== 'function') {
        return false
    }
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


//defText, rd.int之警告用預設值描述: 數字、布林、bigint、null、undefined以String轉(-0為'0'), 其餘為undefined(改用固定詞彙)
function defText(def) {
    let t = typeof def
    if (t === 'number' || t === 'boolean' || t === 'bigint' || def === null || def === undefined) {
        return String(def)
    }
    return undefined
}


/**
 * 取得opt之讀取函數: opt須為一般物件、只讀其自有屬性且每鍵只取一次、讀取拋錯與非預期之輸入視為未給而改用預設(寬鬆)，或以rd.strict遇無效即拋錯(嚴格，K3例外之鍵)、opt.debug為true時另輸出警告(輸入參數之檢測機制K3、V4、V5、V11、K9)
 *
 * 供套件於入口讀其opt：getOptReader與其回傳之rd、rd.read、rd.status、rd.int永不拋錯；只有rd.strict、rd.strictInt與rd.strictNum會拋錯(K3例外之鍵：安全相關、影響下單數量、決定資料口徑、寫入目標、刪除時機或可重現性)。
 * 規則:
 * 1. opt本身(V4，使用者2026-11-30裁示丙)：undefined、null為未給(rd.opt為'absent')；須為一般物件(原型為Object.prototype或null，含他realm之原生Object原型；不讀Symbol.toStringTag，判定同isPlainObj)，此時rd.opt為'object'；給了而非一般物件(陣列、函數〔含已撤銷之函數Proxy，typeof即為function而不經陷阱〕、數字、字串、布林、類別實例、Map等)為'invalid'，判型即拋錯(已撤銷之Proxy、getPrototypeOf陷阱拋錯)為'unreadable'；'invalid'與'unreadable'時一般之鍵全部視為未給(取預設，不警告；opt.debug亦讀不到而為false)，rd.strict即拋'invalid opt: must be a readable object'
 * 2. 只讀一般物件之自有屬性(含不可列舉者；不讀繼承鍵；鍵須為字串，Symbol等非字串之鍵為程式誤用而視為未給)：每鍵只取一次描述子(Object.getOwnPropertyDescriptor；Proxy只觸發getOwnPropertyDescriptor陷阱，get與ownKeys陷阱不被諮詢)，資料屬性取其值，存取器以opt為this呼叫getter一次；結果快取，rd、rd.strict、rd.read、rd.status、rd.int共用同一份(同鍵不再重讀)；值為undefined或null為未給(rd.status為'absent'，rd.read照回其值)；取描述子或getter拋錯為讀取拋錯(rd.status為'unreadable')
 * 3. 讀取時點：opt.debug於本函數呼叫時讀(opt.funLog只於debug為true時才讀)；第3參數之keys(鍵名陣列，選配)之各鍵於本函數呼叫時依序預讀(快照於入口：其後opt被改寫不影響這些鍵)，順序為keys之各鍵、debug、funLog(已讀者不重讀)；未列於keys之鍵於首次存取時讀
 * 4. rd(key, def, check, desc, defDesc)寬鬆：未給取def；給了之值須通過check(回傳恰為true)才原樣回傳(檢測之值即使用之值，不轉換)；check拋錯、回傳非true(含回傳Promise，其rejection標記為已處理)、或check非函數(程式誤用)，以及讀取拋錯，皆視為非預期而取def；key非字串(Symbol等，程式誤用)視為未給
 * 5. rd.strict(key, def, check, desc)嚴格：opt為'invalid'或'unreadable'時拋Error('invalid opt: must be a readable object')；key非字串拋Error('invalid opt.?: must be <desc>')；未給取def；讀取拋錯或未通過check(同規則4)拋Error('invalid opt.<key>: must be <desc>')；訊息只含程式常數(key、desc)，不含傳入之值(K9)，不警告
 * 6. rd.int(key, def, spec, desc)整數類執行參數：以iseint(v, spec)判定(數字或數字字串，spec為iseint之範圍設定)，有效者轉為數值後回傳(字串去頭尾空白後以Number取值，同iseint判定所用之值，-0為0)，未給、無效或讀取拋錯原樣回傳def(debug時警告同規則7，預設值描述於def為數字、布林、bigint、null、undefined時為String(def)，其餘種類為'the default')
 * 7. opt.debug須恰為true才輸出警告(非布林或'true'視為false)：rd、rd.int遇非預期之輸入(未通過check或讀取拋錯)另輸出一則警告，格式為'[tag] invalid opt.key: must be desc, using default defDesc'，只含程式常數(tag、key、desc、defDesc)，不含傳入之值(K9)；出口為opt.funLog(函數，以(msg, { fn, reason, key })呼叫，fn為tag，reason為'invalid'(未通過check)或'unreadable'(讀取拋錯)，其拋錯與回傳之rejection皆忽略)，未給則console.warn；同一tag、同一key每個行程只警告一次(去重表與wsemi內部之opt警告共用，上限256筆)
 * 8. 警告之訊息與去重不含輸入值，故不需經getDiag之遮罩
 * 9. 通過檢測之值原樣回傳(陣列、物件以參照回傳，不複製)：陣列型之鍵要使用「檢測當下之副本」者(檢測之後陣列被改寫、元素為存取器或經Proxy而每次讀取可能不同)，於check內先複製、檢測副本，通過時把副本存於外部變數並回傳true，其後只用該副本(見範例)；複製拋錯同check拋錯，視為非預期
 * 10. rd.strictInt(key, def, spec, desc)嚴格版之整數讀取(K3例外之整數鍵，如決定刪除時機、資料口徑或可重現性之整數)：判定同規則6(iseint(v, spec)，spec為iseint之範圍設定如{ use, min, max })，拋錯之條件與訊息同規則5(opt為'invalid'或'unreadable'拋'invalid opt: must be a readable object'；key非字串拋'invalid opt.?: must be <desc>'；讀取拋錯或未通過判定拋'invalid opt.<key>: must be <desc>'；訊息不含傳入之值，本讀取不警告〔spec帶debug而其界值無效時, iseint對spec之提示照常〕)；未給(undefined、null)原樣回傳def；有效者轉為數值後回傳(同規則6，-0為0)。rd.int之行為不變(無效一律取預設、不拋錯)
 * 11. rd.num(key, def, spec, desc)非整數數值類執行參數(對稱rd.int)：以isenum(v, spec)判定(有效數字，字串型數字亦可；spec為isenum之範圍設定，如{ use, min, max, gt, lt }，未給spec即任意有限數)，有效者以Number轉為數值後回傳(檢測之值即使用之值，-0為0)，未給、無效或讀取拋錯原樣回傳def(寬鬆，debug時警告同規則7，預設值描述規則同rd.int)
 * 12. rd.warn(key, desc, defDesc)呼叫端之自訂警告(跨鍵或結構內容之檢查用)：僅debug為true時輸出，出口與rd之警告相同(funLog或console.warn)，格式為'[tag] invalid opt.key: must be desc, using default defDesc'，未給defDesc(非非空字串)則結尾為', ignored'；funLog收到之資訊為{ fn: tag, reason: 'invalid', key }；同一tag、key、desc、defDesc每個行程只警告一次(與rd之警告共用去重表)；key、desc、defDesc為呼叫端之程式常數，不應含輸入值；永不拋錯、回傳undefined
 * 13. ropt.known(宣告過之鍵名字串陣列)有給且debug為true時，於本函數呼叫時對opt之其餘自有可列舉字串鍵逐一提示'[tag] invalid opt.<鍵>: unknown option, ignored'(鍵名非短識別字者為'[tag] invalid opt: unknown option, ignored')；debug與funLog視為宣告過；至多提示1024個未宣告鍵(known本身亦至多取1024個)；只列鍵名、不讀其值、不呼叫存取器；funLog收到之reason為'unknown'；未給known則不提示(轉傳整份opt之函數多出之鍵屬常態，V7)
 * 14. rd.strictNum(key, def, spec, desc)嚴格版之非整數數值讀取(K3例外之數值鍵，如影響下單數量或資料口徑之比例、門檻)：判定同規則11(isenum(v, spec))，拋錯之條件與訊息同規則5(opt為'invalid'或'unreadable'拋'invalid opt: must be a readable object'；key非字串拋'invalid opt.?: must be <desc>'；讀取拋錯或未通過判定拋'invalid opt.<key>: must be <desc>'；訊息不含傳入之值，本讀取不警告〔spec帶debug而其界值無效時, isenum對spec之提示照常〕)；未給(undefined、null)原樣回傳def(def為null時維持null)；有效者以Number轉為數值後回傳(-0為0)。rd.num之行為不變(無效一律取預設、不拋錯)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getOptReader.test.mjs Github}
 * @memberOf wsemi
 * @param {String} tag 輸入警告訊息之前綴字串(常為'套件名 函數名')，非空字串才採用且至多取前64字元，否則用'opt'
 * @param {Object} [opt] 輸入呼叫端之設定物件，須為一般物件，讀其自有屬性debug與funLog，未給或非一般物件時各鍵視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @param {Object} [ropt={}] 輸入讀取設定物件(程式常數)，預設{}
 * @param {Array} [ropt.keys=[]] 輸入於本函數呼叫時依序預讀之鍵名字串陣列(至多1024個，非字串之元素略過)，預設[]
 * @param {Array} [ropt.known=null] 輸入宣告過之鍵名字串陣列，有給且debug為true時對opt之其餘鍵提示(規則13)，預設null代表不提示
 * @returns {Function} 回傳讀取函數rd(key, def, check, desc, defDesc)：key為鍵名字串，def為未給或非預期時回傳之預設值，check為檢測函數(v)=>布林值(回傳須恰為true才算有效)，desc為種類描述字串(如'a boolean')，defDesc為預設值描述字串(如'false')；rd帶有屬性rd.strict(key, def, check, desc)(嚴格讀取，規則5)、rd.int(key, def, spec, desc)(整數類，規則6)、rd.strictInt(key, def, spec, desc)(嚴格版之整數讀取，規則10)、rd.num(key, def, spec, desc)(非整數數值類，規則11)、rd.strictNum(key, def, spec, desc)(嚴格版之非整數數值讀取，規則14)、rd.warn(key, desc, defDesc)(自訂警告，規則12)、rd.status(key)(回傳'absent'、'given'或'unreadable'，opt非一般物件時一律'absent')、rd.read(key)(快照之原值，不檢測不警告，讀取拋錯為undefined，供轉傳之鍵使用)、rd.opt(opt本身之狀態字串'absent'、'object'、'invalid'或'unreadable')、rd.debug(布林值)與rd.funLog(函數或null，僅debug為true時才有值，供轉傳給下層函數之呼叫端沿用而不再讀opt)；另有getOptReader.resetWarned()重設已警告之紀錄，僅供測試使用
 * @example
 *
 * let isbol = (v) => typeof v === 'boolean'
 * let isstr = (v) => typeof v === 'string'
 *
 * let rd = getOptReader('w-demo run', { useCache: 'yes', name: 'abc', debug: true })
 * console.log(rd('useCache', false, isbol, 'a boolean', 'false'))
 * // => false (console.warn: [w-demo run] invalid opt.useCache: must be a boolean, using default false)
 * console.log(rd('name', '', isstr, 'a string', "''"))
 * // => abc
 * console.log(rd('none', 5, isbol, 'a boolean', '5'))
 * // => 5
 * console.log(rd.read('name'), rd.status('name'), rd.status('none'), rd.opt, rd.debug)
 * // => abc given absent object true
 *
 * //非整數數值類執行參數: 字串型數字轉為數值, 超出範圍取預設
 * let rdf = getOptReader('w-demo run', { ratio: '0.25', max: 120 })
 * console.log(rdf.num('ratio', 0.5, { use: 'ratio' }, 'a number from 0 to 1'), rdf.num('max', 90, { gt: 0, max: 100 }, 'a number greater than 0 and at most 100'))
 * // => 0.25 90
 *
 * //自訂警告與未宣告鍵之提示(debug為true時, 同一出口、每行程一次)
 * let msgs = []
 * let rdw = getOptReader('w-demo run', { notes: {}, nmae: 'x', debug: true, funLog: (msg) => msgs.push(msg) }, { known: ['notes', 'name'] })
 * rdw.warn('notes', 'a non-empty object', 'built-in notes')
 * rdw.warn('notes', 'a non-empty object', 'built-in notes')
 * console.log(msgs)
 * // => [
 * //   '[w-demo run] invalid opt.nmae: unknown option, ignored',
 * //   '[w-demo run] invalid opt.notes: must be a non-empty object, using default built-in notes'
 * // ]
 *
 * //整數類執行參數: 數字字串轉為數值, 無效取預設
 * let rdi = getOptReader('w-demo run', { limit: '20', gap: -1 })
 * console.log(rdi.int('limit', 100, { min: 1, max: 1000 }, 'an integer from 1 to 1000'), rdi.int('gap', 0, { min: 0 }, 'a non-negative integer'))
 * // => 20 0
 *
 * //嚴格讀取(K3例外之鍵): 未給取預設, 給了而無效即拋錯
 * let rds = getOptReader('w-demo run', { fdData: '' })
 * try {
 *     rds.strict('fdData', './data', (v) => typeof v === 'string' && v !== '', 'a non-empty string')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.fdData: must be a non-empty string
 *
 * //嚴格版之整數讀取(K3例外之整數鍵): 有效者轉為數值, 未給取預設, 給了而無效即拋錯
 * let rdn = getOptReader('w-demo run', { keep: '30', seed: 1.5 })
 * console.log(rdn.strictInt('keep', 0, { min: 0 }, 'a non-negative integer'), rdn.strictInt('gap', 5, { min: 0 }, 'a non-negative integer'))
 * // => 30 5
 * try {
 *     rdn.strictInt('seed', null, {}, 'a safe integer')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.seed: must be a safe integer
 *
 * //嚴格版之非整數數值讀取(K3例外之數值鍵): 數字字串轉為數值, 未給原樣回傳預設(含null), 給了而無效即拋錯
 * let rdm = getOptReader('w-demo run', { ratio: '0.25', fee: -1 })
 * console.log(rdm.strictNum('ratio', 0.5, { use: 'ratio' }, 'a number from 0 to 1'), rdm.strictNum('gap', null, { min: 0 }, 'a non-negative number'))
 * // => 0.25 null
 * try {
 *     rdm.strictNum('fee', 0, { min: 0 }, 'a non-negative number')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.fee: must be a non-negative number
 *
 * //opt非一般物件(陣列、函數、類別實例)或不可讀(已撤銷之Proxy): 一般之鍵視為未給, 嚴格讀取拋錯
 * let p = Proxy.revocable({}, {})
 * p.revoke()
 * let rdp = getOptReader('w-demo run', p.proxy)
 * console.log(rdp('useCache', false, isbol, 'a boolean', 'false'), rdp.opt)
 * // => false unreadable
 * try {
 *     rdp.strict('fdData', './data', (v) => typeof v === 'string' && v !== '', 'a non-empty string')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt: must be a readable object
 *
 * //陣列型之鍵取「檢測當下之副本」: 於check內複製並檢測副本, 通過才採用副本
 * let names = []
 * let okNames = (v) => {
 *     let c = Array.isArray(v) ? [...v] : null
 *     if (c === null || c.length > 32 || !c.every((s) => typeof s === 'string' && s !== '')) {
 *         return false
 *     }
 *     names = c
 *     return true
 * }
 * let src = ['a', 'b']
 * getOptReader('w-demo run', { names: src })('names', [], okNames, 'an array of at most 32 non-empty strings', '[]')
 * src.push('')
 * console.log(names)
 * // => [ 'a', 'b' ]
 *
 */
function getOptReader(tag, opt, ropt) {

    //tg
    let tg = safeText(tag, 64, 'opt')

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

    //keys, 依序預讀(快照於入口)
    for (let k of (readKeys(ropt, 'keys') || [])) {
        entry(k)
    }

    //debug, 僅恰為true才啟用
    let ed = entry('debug')
    let debug = ed.s === 'given' && ed.v === true

    //funLog, 僅debug為true時才讀
    let funLog = null
    if (debug) {
        let ef = entry('funLog')
        funLog = ef.s === 'given' && typeof ef.v === 'function' ? ef.v : null
    }

    //warn, 非預期輸入之警告(僅debug為true)
    let warn = (key, desc, defDesc, reason) => {
        if (!debug) {
            return
        }
        let k = safeText(key, 64, '?')
        let d = safeText(desc, 200, 'a valid value')
        let dd = safeText(defDesc, 200, 'the default')
        let msg = `[${tg}] invalid opt.${k}: must be ${d}, using default ${dd}`
        parseNumOpt.warnOnce(`reader|${JSON.stringify([tg, k])}`, msg, { fn: tg, reason, key: k }, funLog) //id以JSON編碼, tag或key含分隔字元亦不碰撞
    }

    //known, ropt.known(宣告過之鍵名)有給且debug為true時, 對opt之其餘自有鍵提示(排程第895項B3; debug與funLog視為宣告過); 只列鍵名不取值, 同一tag、鍵每行程一次
    if (debug) {
        let known = readKeys(ropt, 'known')
        if (known !== null) {
            let set = new Set([...known, 'debug', 'funLog'])
            for (let k of ownKeyNames(opt, set)) {
                let kn = IDENT.test(k) ? k : ''
                let msg = kn !== '' ? `[${tg}] invalid opt.${kn}: unknown option, ignored` : `[${tg}] invalid opt: unknown option, ignored`
                parseNumOpt.warnOnce(`reader-unknown|${JSON.stringify([tg, kn])}`, msg, { fn: tg, reason: 'unknown', key: kn }, funLog)
            }
        }
    }

    //rd, 寬鬆讀取
    let rd = (key, def, check, desc, defDesc) => {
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

    //strict, 嚴格讀取(K3例外之鍵)
    rd.strict = (key, def, check, desc) => {
        if (st === 'invalid' || st === 'unreadable') {
            throw new Error(MSG_OPT)
        }
        let d = safeText(desc, 200, 'a valid value')
        if (typeof key !== 'string') {
            throw new Error(`invalid opt.?: must be ${d}`)
        }
        let e = entry(key)
        if (e.s === 'absent') {
            return def
        }
        if (e.s === 'given' && runCheck(check, e.v)) {
            return e.v
        }
        throw new Error(`invalid opt.${safeText(key, 64, '?')}: must be ${d}`)
    }

    //int, 整數類執行參數(iseint判定, toInt轉數值, -0為0)
    rd.int = (key, def, spec, desc) => {
        let v = rd(key, undefined, (x) => iseint(x, spec), desc, defText(def))
        return v === undefined ? def : toInt(v)
    }

    //strictInt, 嚴格版之整數讀取(K3例外之整數鍵; 第805項④): 判定同rd.int(iseint), 拋錯之條件與訊息同rd.strict(經之, 不另寫一份); 未給原樣回傳def, 有效者以toInt轉數值(-0為0); 本讀取不警告(iseint對spec無效界值之提示另計)
    rd.strictInt = (key, def, spec, desc) => {
        let v = rd.strict(key, undefined, (x) => iseint(x, spec), desc)
        return v === undefined ? def : toInt(v)
    }

    //num, 非整數數值類執行參數(isenum判定, Number取值, -0為0; 排程第895項B3, 對稱rd.int)
    rd.num = (key, def, spec, desc) => {
        let v = rd(key, undefined, (x) => isenum(x, spec), desc, defText(def))
        return v === undefined ? def : toNum(v)
    }

    //strictNum, 嚴格版之非整數數值讀取(K3例外之數值鍵; 第1037項①): 判定同rd.num(isenum), 拋錯之條件與訊息同rd.strict(經之, 不另寫一份); 未給原樣回傳def, 有效者以toNum轉數值(-0為0); 本讀取不警告(isenum對spec無效界值之提示另計)
    rd.strictNum = (key, def, spec, desc) => {
        let v = rd.strict(key, undefined, (x) => isenum(x, spec), desc)
        return v === undefined ? def : toNum(v)
    }

    //warn, 呼叫端之自訂警告(排程第895項B3): 與既有警告同一出口、同一去重表(每行程一次), 僅debug為true; 訊息不含值由呼叫端之desc、defDesc保證(程式常數)
    rd.warn = (key, desc, defDesc) => {
        if (!debug) {
            return
        }
        let k = safeText(key, 64, '?')
        let d = safeText(desc, 200, 'a valid value')
        let dd = safeText(defDesc, 200, '')
        let tail = dd !== '' ? `, using default ${dd}` : ', ignored'
        let msg = `[${tg}] invalid opt.${k}: must be ${d}${tail}`
        parseNumOpt.warnOnce(`reader-warn|${JSON.stringify([tg, k, d, dd])}`, msg, { fn: tg, reason: 'invalid', key: k }, funLog)
    }

    //status, 鍵之狀態
    rd.status = (key) => entry(key).s

    //read, 快照之原值
    rd.read = (key) => entry(key).v

    //opt, opt本身之狀態
    rd.opt = st

    //debug與funLog僅於本函數呼叫時讀取一次, 供轉傳給下層函數之呼叫端沿用(不再讀opt)
    rd.debug = debug
    rd.funLog = funLog

    return rd
}


//resetWarned, 重設已警告之紀錄(供測試; 與wsemi內部之opt警告共用去重表)
getOptReader.resetWarned = () => {
    parseNumOpt.resetWarned()
}


export default getOptReader
