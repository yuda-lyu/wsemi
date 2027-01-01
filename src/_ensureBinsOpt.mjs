import mergeInject from './_mergeInject.mjs'
import plainKind from './_plainKind.mjs'


//載入時取得之內建(呼叫端其後改寫全域之Object、Reflect不影響合併)
let getOwnDesc = Object.getOwnPropertyDescriptor
let defProp = Object.defineProperty
let hasOwn = Object.prototype.hasOwnProperty
let ownKeys = Reflect.ownKeys
let rApply = Reflect.apply
let isArr = Array.isArray


//isArrBrand, 是否為陣列(以內部品牌判定, 含原型被改為null或Object.prototype之真陣列與其Proxy; plainKind只看原型而不識此類); 已撤銷之Proxy等判定拋錯者視為陣列(fail-closed, 與不可讀同處置)
function isArrBrand(v) {
    try {
        return isArr(v)
    }
    catch (err) {
        return true
    }
}


//callerOpt內不讀取、不採用之鍵: 套件根與主幹清單網址由套件(或外層opt)決定, 不接受使用者經callerOpt改寫(信任錨點); callerOpt不遞迴;
//path與fs(ws1215e, 規則帳本R-BIN-ENSURE-01規則24⑪)同類: Core把合併後之path.resolve綁入上下文以算套件根與基準清單路徑, 並以fs讀該清單, 二者皆可使實際讀取之基準清單不是套件端指定者, 故只由defaults與外層opt(套件端)決定, 測試之注入改走ensureBinsOpt之defaults(test/tools/ensureBinsInject.mjs);
//crypto、Readable、pipeline、spawn(ws1215e-r1, 主控裁示採A, 同規則24⑪)與path、fs同為Core於buildCtx一次取出並綁入上下文之Node內建模組注入鍵(雜湊驗證、串流轉換、下載管線、解壓子行程), 使用者不需也不應經callerOpt替換, 一併不讀取、不採用(不執行其存取器, 無效值不報錯); fetch、env、cacheDir、mirror、offline等使用者設定照舊採用
let SKIP = new Set(['pkgRoot', 'floatingManifestUrl', 'callerOpt', 'path', 'fs', 'crypto', 'Readable', 'pipeline', 'spawn'])


//本函數建立之標記錯誤(callerOpt不可用之通知), 以身分判定; 不外洩: Core於buildCtx讀取opt.fs時辨識並改回固定之E_ARG
let _marked = new WeakSet()


//env取自callerOpt(使用者給套件之設定)之合併物件, 以身分判定(R-BIN-ENSURE-01規則24⑬)
let _callerEnv = new WeakSet()


/**
 * 判定合併物件之env是否取自callerOpt, 內部共用不對外(fsEnsureBinsCore於buildCtx使用): 是者系統資料夾與主機名一律取自行程環境, callerOpt.env只採W_BIN_*
 *
 * @param {*} opt 輸入任意值
 * @returns {Boolean} 回傳是否取自callerOpt
 */
function isCallerEnv(opt) {
    return _callerEnv.has(opt)
}


/**
 * 判定是否為本模組所建之標記錯誤(callerOpt非一般物件或不可讀之通知), 內部共用不對外(fsEnsureBinsCore於buildCtx之catch使用)
 *
 * @param {*} err 輸入任意值
 * @returns {Boolean} 回傳是否為標記錯誤
 */
function isCallerOptErr(err) {
    return _marked.has(err)
}


//markFail, 以outer之合併物件為底, 把fs改為拋出標記錯誤之存取器: Core於getTrace(onTrace照常取得, 使settle事件照常通知)與checkManifestArg之後、buildCtx首次讀取opt.fs時拋出, 先於讀清單檔、連網與建立資料夾
function markFail(o) {
    let err = new Error('invalid callerOpt')
    _marked.add(err)
    defProp(o, 'fs', {
        get() {
            throw err
        },
        enumerable: true,
        configurable: true,
    })
    return o
}


/**
 * 套件包裝函數之設定合併: 注入鍵(fs、path、crypto等)與外層opt合併(同mergeInject), 並把opt.callerOpt(使用者給套件之opt原樣交來者)之自有屬性併入, 內部共用不對外(fsEnsureBins與fsEnsureBinsBudget之單一擁有者, 規則帳本R-BIN-ENSURE-01規則24)
 *
 * 行為(第1188項①):
 * 1. callerOpt為undefined或null: 同未給, 結果與只做mergeInject相同; 只讀外層opt之自有callerOpt(原型鏈上之callerOpt視同未給, 其存取器不執行)
 * 2. callerOpt為一般物件: 其自有屬性(含不可列舉; 不含繼承者與Symbol鍵)視同使用者直接給在opt之設定; 每鍵只取一次(資料屬性取值, 存取器以callerOpt為this呼叫一次), 值為undefined視為未給; 只經getOwnPropertyDescriptor與ownKeys讀取(不觸發get與has陷阱)
 * 3. callerOpt內之pkgRoot、floatingManifestUrl、callerOpt、path、fs、crypto、Readable、pipeline、spawn九鍵不讀取、不採用(不執行其存取器, 無效值不報錯; 套件根與主幹清單網址之信任錨點不接受使用者改寫, callerOpt不遞迴; path與fs決定基準清單之讀取位置與讀取方式, 同屬信任錨點, 只由defaults與外層opt〔套件端〕決定; crypto、Readable、pipeline、spawn為同類之Node內建模組注入鍵; 測試之注入改走本函數之defaults〔第1引數, 非任何公開函數之參數〕, 見test/tools/ensureBinsInject.mjs); fetch、env、cacheDir、mirror、offline等使用者設定照舊採用
 * 4. 同鍵於外層opt與callerOpt皆給: 外層優先(外層為undefined視為未給; null視為給了); 被外層蓋過之鍵不讀取
 * 5. callerOpt非一般物件(字串、數字、布林含false、函數、陣列〔含原型被改為null之真陣列與陣列之Proxy〕、類別實例、Map等)或不可讀(已撤銷之Proxy、取鍵或取值拋錯): 回傳之物件於讀取fs時拋出標記錯誤(isCallerOptErr), 由Core回報E_ARG(step為'argument', 訊息恰為'invalid opt: must be a readable object', 無前綴、無cause、不含輸入值)
 * 6. callerOpt內某鍵之值無效: 與直接給在opt者同處置(由Core檢核), 訊息不提callerOpt
 * 7. 外層opt本身不可讀(展開即拋錯): 照舊拋出, 由呼叫端之try處理(同mergeInject)
 * 8. env取自callerOpt者(外層未給env): 合併物件仍以之為env, 另標記(isCallerEnv), Core只採其中之W_BIN_*, 系統資料夾(解壓所用tar.exe之所在)與主機名一律取自行程環境(規則帳本R-BIN-ENSURE-01規則24⑬)
 *
 * 與逐鍵代理之差異: 本函數於入口一次讀完callerOpt之全部自有屬性(合併後之設定於同程序併發共用之判定為確定值), 不隨取用時機而讀
 *
 * @param {Object} defaults 輸入內建注入物，如{ fs, path, crypto }
 * @param {Object} opt 輸入呼叫端設定物件(可含callerOpt)
 * @returns {Object} 回傳合併後之設定物件
 */
function ensureBinsOpt(defaults, opt) {

    //外層opt之展開副本(可拋錯, 同mergeInject, 呼叫端須置於try內); 其後以副本判定「外層是否給了」, 不再讀opt之存取器
    let outer = { ...opt }
    let co = hasOwn.call(outer, 'callerOpt') ? outer.callerOpt : undefined //只讀自有屬性(副本之callerOpt為展開所得之資料屬性; 原型鏈上之callerOpt不採用、其存取器不執行, 第1176項同則; ws1215d外審)
    delete outer.callerOpt //Core不讀此鍵, 且不留在合併物件(callerOpt不遞迴)

    //未給(undefined、null): 同現行
    if (co === undefined || co === null) {
        return mergeInject(defaults, outer)
    }

    //非一般物件或不可讀: 以標記錯誤通知(仍保留外層之合併物件, 使onTrace之settle事件照常通知)
    if (plainKind(co) !== 'plain' || isArrBrand(co)) {
        return markFail(mergeInject(defaults, outer))
    }

    //讀callerOpt之自有字串鍵(含不可列舉), 外層已給(非undefined)與排除之鍵不讀
    let add = []
    try {
        for (let k of ownKeys(co)) {
            if (typeof k !== 'string' || SKIP.has(k)) {
                continue
            }
            if (hasOwn.call(outer, k) && outer[k] !== undefined) {
                continue
            }
            let d = getOwnDesc(co, k)
            if (d === undefined) {
                continue
            }
            let v
            if (hasOwn.call(d, 'get') || hasOwn.call(d, 'set')) {
                v = typeof d.get === 'function' ? rApply(d.get, co, []) : undefined
            }
            else {
                v = d.value
            }
            if (v !== undefined) {
                add.push([k, v])
            }
        }
    }
    catch (err) {
        return markFail(mergeInject(defaults, outer))
    }

    //併入(以defineProperty建立自有資料屬性, 同展開之行為: 鍵為'__proto__'時不改合併物件之原型)
    let callerEnv = false
    for (let [k, v] of add) {
        defProp(outer, k, { value: v, enumerable: true, writable: true, configurable: true })
        if (k === 'env') {
            callerEnv = true
        }
    }
    let merged = mergeInject(defaults, outer)
    if (callerEnv) {
        _callerEnv.add(merged)
    }
    return merged
}


export { isCallerOptErr, isCallerEnv }
export default ensureBinsOpt
