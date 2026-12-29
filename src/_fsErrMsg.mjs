import isRealError from './_isRealError.mjs'
import errToStr from './_errToStr.mjs'
import { opFailedMsg, opFailedErr } from './_opFailed.mjs'


//固定詞彙(OP_FAILED與'operation failed (code X)')之組法為_opFailed之單一來源(與getDiagBriefErr之opt.format為'error'共用), 不含路徑、網址與輸入值


//PLAIN, fsPlainErr、fsStateErr所建之Error, 以WeakSet登記(登記本身不於錯誤物件上加任何鍵)
let PLAIN = new WeakSet()


//SAN_ORIG, fsErrSan淨化所得、fsErrAs改碼所得之Error → 最內層之原錯誤(WeakMap: 不影響回收, 不改動錯誤物件; ws1043c外審B F03: 內層之淨化點〔如fsGetFileHashCore之同步模式〕所得之錯誤經外層之診斷出口時改交原錯誤)
let SAN_ORIG = new WeakMap()


/**
 * 取錯誤值之錯誤碼，內部共用不對外(R-FS-ERRMSG-01)
 *
 * 真Error(經_isRealError，含跨realm)且其code為字串(僅英數字與底線，長度1至64，如'ENOENT'、'EPERM'、'ERR_INVALID_ARG_TYPE')時回傳該code，其餘(非Error、無code、code非字串或含其他字元、以E_起頭者即本套件自建錯誤之code如E_ARG、讀取code時拋錯)回傳null；fsPlainErr、fsStateErr所建者(狀態不合)雖可帶系統之錯誤碼(如'ENOTDIR')，其訊息已為固定訊息而非系統錯誤，一律回傳null，故經fsErrSan、toResultError原物件交出，不觸發診斷出口、不附cause；不拋錯
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @returns {String|null} 回傳錯誤碼或null
 */
function fsErrCode(err) {
    if (PLAIN.has(err)) {
        return null
    }
    try {
        if (!isRealError(err)) {
            return null
        }
        let c = err.code
        if (typeof c === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(c) && !c.startsWith('E_')) { //本套件自建錯誤之code(如E_ARG、E_FS)以E_起頭, 其message已不含路徑與輸入值, 非Node原生錯誤, 不取代
            return c
        }
    }
    catch (e) {}
    return null
}


/**
 * 錯誤值轉不含路徑與輸入值之說明字串且保證不拋錯，內部共用不對外(R-FS-ERRMSG-01，W-23)
 *
 * Node原生錯誤(帶code之真Error，如ENOENT、EPERM、EBUSY、ERR_INVALID_ARG_TYPE)之訊息會帶出路徑或輸入值，改回固定詞彙加錯誤碼'operation failed (code ENOENT)'；無code者(本套件自建之固定訊息Error、注入物之TypeError等)與非Error之值依_errToStr原樣
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @returns {String} 回傳說明字串
 */
function fsErrMsg(err) {
    if (PLAIN.has(err)) { //fsPlainErr、fsStateErr所建者只取訊息, 與以說明字串reject之前置檢查同文字
        return err.message
    }
    let c = fsErrCode(err)
    if (c !== null) {
        return opFailedMsg(c)
    }
    return errToStr(err)
}


/**
 * 建立固定說明訊息之Error，內部共用不對外(排程第982項)
 *
 * 供同步拋出Error之fs函數(fsTreeFolderCore等)使用：同步呼叫端得到訊息為msg之Error；經fsErrMsg轉字串時只取msg(不加'Error: '前綴)，使以Promise回傳之上層函數(fsTreeFolderWithHashCore等)之拒絕值與其前置檢查之說明字串相同。msg須為不含路徑與輸入值之固定詞彙
 *
 * @param {String} msg 輸入固定說明訊息
 * @returns {Error} 回傳Error
 */
function fsPlainErr(msg) {
    let e = new Error(msg)
    PLAIN.add(e)
    return e
}


/**
 * 建立「狀態不合」之Error，內部共用不對外(R-FS-STATEERR-01)
 *
 * 引數有效而檔案系統之現況不符(不存在、種類不符、已存在、重疊、連結、內容驗證不符、其間被換掉)者一律由此建立：以fsPlainErr建立(訊息為固定訊息)並設自有屬性code，使用端以code分辨原因；屬狀態不合而非系統錯誤，不出診斷、不附cause(見fsErrCode)
 *
 * @param {String} msg 輸入固定說明訊息，不含路徑與輸入值
 * @param {String} code 輸入錯誤碼字串，如'ENOENT'、'EISDIR'、'ENOTDIR'、'EINVAL'、'EEXIST'
 * @returns {Error} 回傳帶code之Error
 */
function fsStateErr(msg, code) {
    let e = fsPlainErr(msg)
    e.code = code
    return e
}


/**
 * 判定是否為本套件自建之固定訊息Error，內部共用不對外(R-FS-STATEERR-01)
 *
 * 只看是否由fsPlainErr或fsStateErr建立(PLAIN之登記)；WeakSet.has對原始值回false，不拋錯、不觸發Proxy之陷阱
 *
 * @param {*} err 輸入錯誤值
 * @returns {Boolean} 回傳是否由fsPlainErr或fsStateErr所建之布林值
 */
function isStateErr(err) {
    return PLAIN.has(err)
}


/**
 * 系統錯誤改以另一錯誤碼回報，內部共用不對外(R-FS-STATEERR-01)
 *
 * 供對外之代碼與系統錯誤碼不同者(如mkdirSync之EEXIST代表上層路徑中有檔案，對外為ENOTDIR)：回傳新建之Error，其message為固定詞彙加改後之錯誤碼'operation failed (code ENOTDIR)'，並登記err之最內層原錯誤，使診斷出口與結果物件之cause仍交出原錯誤(帶系統原碼)；屬系統錯誤，照常出診斷
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @param {String} code 輸入對外之錯誤碼字串
 * @returns {Error} 回傳帶code之Error
 */
function fsErrAs(err, code) {
    let e = opFailedErr(code)
    SAN_ORIG.set(e, fsErrOrig(err))
    return e
}


/**
 * 錯誤值去除路徑與輸入值，內部共用不對外(R-FS-ERRMSG-01，W-23)
 *
 * Node原生錯誤(帶code之真Error)回傳新建之Error，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'，僅保留code(不保留path、dest、syscall、errno、cause，免得經console.log(err)帶出路徑)；其餘之值(無code之Error、非Error)原樣回傳；不拋錯。供同步拋出Error之fs函數(fsTreeFolderCore等)與結果物件之error使用
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @returns {*} 回傳去除路徑後之錯誤值
 */
function fsErrSan(err) {
    let c = fsErrCode(err)
    if (c !== null) {
        let e = opFailedErr(c)
        if (SAN_ORIG.has(err) && typeof err.rel === 'string') {
            e.rel = err.rel //列舉函數所附之出錯子項目(相對路徑, R-FS-LIST-01), 只帶過本套件所附者, 不帶過原生錯誤之同名屬性
        }
        SAN_ORIG.set(e, SAN_ORIG.has(err) ? SAN_ORIG.get(err) : err) //淨化所得 → 最內層之原錯誤(內層已淨化而再淨化者接回原錯誤), 供診斷出口取原錯誤(R-FS-DIAG-01規則5)
        return e
    }
    return err
}


/**
 * fsErrSan淨化所得、fsErrAs改碼所得之Error之原錯誤，內部共用不對外(R-FS-DIAG-01規則5)
 *
 * e為fsErrSan、fsErrAs所建者回傳其最內層之原錯誤，其餘原樣回傳；WeakMap.has對原始值回false，不拋錯、不觸發Proxy之陷阱
 *
 * @param {*} e 輸入錯誤值
 * @returns {*} 回傳原錯誤或e
 */
function fsErrOrig(e) {
    return SAN_ORIG.has(e) ? SAN_ORIG.get(e) : e
}


/**
 * 網路請求與串流之錯誤轉不含路徑、網址與輸入值之說明字串且保證不拋錯，內部共用不對外(R-FS-ERRMSG-01，W-23)
 *
 * 帶code之真Error同fsErrMsg(固定詞彙加錯誤碼)；無code者取其字串(如undici之'TypeError: fetch failed'、'TypeError: terminated'，其原因之訊息帶出主機與埠，不取)，原因(cause)帶code者附於其後(如'TypeError: fetch failed (code ECONNREFUSED)')；SyntaxError(JSON.parse等之解析錯誤，其message帶出被解析文字之片段)改固定詞彙'SyntaxError: invalid syntax'；fsPlainErr、fsStateErr所建者同fsErrMsg只取其訊息(不加'Error: '前綴)
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @returns {String} 回傳說明字串
 */
function fsErrMsgNet(err) {
    if (PLAIN.has(err)) {
        return err.message
    }
    let c = fsErrCode(err)
    if (c !== null) {
        return opFailedMsg(c)
    }
    let isSyn = false
    try {
        isSyn = isRealError(err) && err.name === 'SyntaxError'
    }
    catch (e) {}
    let s = isSyn ? 'SyntaxError: invalid syntax' : errToStr(err)
    try {
        let cc = fsErrCode(err.cause)
        if (cc !== null) {
            s += ` (code ${cc})`
        }
    }
    catch (e) {}
    return s
}


/**
 * 取可附於錯誤物件cause之不含路徑、網址與輸入值之錯誤，內部共用不對外(R-FS-ERRMSG-01，W-23)
 *
 * 原錯誤(Node原生錯誤、網路錯誤)之message、path、dest、input等屬性帶出路徑與網址，cause原樣附上則經console.log(err)或讀取err.cause.message即外洩；改附新建之Error，其message為fsErrMsgNet之固定詞彙，保留code(不保留其餘屬性與cause鏈)；fsPlainErr、fsStateErr所建者保留其訊息，有code者一併保留；不拋錯
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @returns {Error} 回傳新建之Error
 */
function fsErrCause(err) {
    let e = new Error(fsErrMsgNet(err))
    let c = PLAIN.has(err) ? err.code : fsErrCode(err) //狀態不合之code不經fsErrCode(一律null), 直接取
    if (c !== null && c !== undefined) {
        e.code = c
    }
    return e
}


export { fsErrCode, fsErrSan, fsErrOrig, fsErrAs, fsErrMsgNet, fsErrCause, fsPlainErr, fsStateErr, isStateErr }
export default fsErrMsg
