import { ERR_TYPES, CODES } from './_diagCodes.mjs'
import { isObjLike, isProxy, isErr, className, ctorName, ownData, gd, hasOwn, arrVals } from './_diagKit.mjs'
import { opFailedErr } from './_opFailed.mjs'


//readArr, 讀設定之陣列(鍵與陣列項皆只讀自有資料屬性, 不執行getter; 可偵測之Proxy不讀)
let readArr = (opt, k) => {
    try {
        if (!isObjLike(opt) || isProxy(opt)) {
            return []
        }
        let d = gd(opt, k)
        return d !== undefined && hasOwn(d, 'value') && Array.isArray(d.value) && !isProxy(d.value) ? arrVals(d.value, false).filter((v) => typeof v === 'string') : []
    }
    catch (err) {
        return []
    }
}


//isCode, 代碼是否在允許之集合內(SYS、NODE、HTTP、ZLIB、WSEMI恆含, 其餘依宣告之集合名稱); 字串與整數皆只收明列者
let isCode = (c, names) => {
    if (typeof c !== 'string' && !(typeof c === 'number' && Number.isInteger(c))) {
        return false
    }
    for (let n of ['SYS', 'NODE', 'HTTP', 'ZLIB', 'WSEMI', ...names]) {
        if (Object.prototype.hasOwnProperty.call(CODES, n) && CODES[n].indexOf(c) >= 0) {
            return true
        }
    }
    return false
}


//readFormat, 讀設定之format(只讀自有資料屬性, 不執行getter; 可偵測之Proxy不讀): 恰為'text'者為行內字串格式, 恰為'error'者為固定說明Error, 其餘為物件
let readFormat = (opt) => {
    try {
        if (!isObjLike(opt) || isProxy(opt)) {
            return 'object'
        }
        let d = gd(opt, 'format')
        if (d === undefined || !hasOwn(d, 'value')) {
            return 'object'
        }
        return d.value === 'text' || d.value === 'error' ? d.value : 'object'
    }
    catch (err) {
        return 'object'
    }
}


//toText, 摘要物件轉行內字串: '(errType)'或'(errType errCode)'
let toText = (b) => {
    let c = codeOf(b)
    return c === undefined ? `(${b.errType})` : `(${b.errType} ${c})`
}


//codeOf, 摘要物件之自有errCode(無則undefined): b為getBrief所建之物件字面值, 無代碼時不含errCode鍵, 不經原型鏈讀取(Object.prototype.errCode之污染值不在允許集合, 其存取器亦不得執行; ws1215d外審)
let codeOf = (b) => {
    return hasOwn(b, 'errCode') ? b.errCode : undefined
}


/**
 * 錯誤之安全摘要：只列錯誤類別與白名單內之錯誤代碼，不含訊息文字與資料值，供診斷輸出之預設摘要(safe)使用
 *
 * 規則見sgud/rule/rulebook_diag.md之R-DIAG-01。errType: 非物件為typeof名稱('string'、'number'、'boolean'、'undefined'、'bigint'、'symbol')、null為'null'、函數為'function'；
 * 可偵測之Proxy為'Proxy'(不觸發陷阱)；原生錯誤(util.types.isNativeError，含跨realm；無util時以有界原型鏈可達Error.prototype判定)取類別名
 * (原型鏈首個name若為字串資料屬性且非Error即取之，否則首個自有資料constructor之自有資料name)，僅在內建錯誤類別名或opt.types所列者照列；類別名不在其中時，opt.types另以建構子名(首個自有資料constructor之自有資料name)比對，
 * 在opt.types者列建構子名(實例自設name者，如pg之DatabaseError實例之name為'error'，宣告types:['DatabaseError']即列DatabaseError)；其餘一律'Error'(建構子名只與opt.types比對，不與內建錯誤類別名之集合比對)；其他物件為'object'
 *
 * errCode: 取自有資料屬性code(不執行getter)，不在允許集合者依序取opt.nested各鍵所指物件之自有資料code(深度1)；允許集合為系統錯誤名(SYS)、Node內部與TLS代碼及undici(Node內建fetch)之連線與回應層代碼(NODE，如UND_ERR_SOCKET、UND_ERR_CONNECT_TIMEOUT、UND_ERR_HEADERS_TIMEOUT、UND_ERR_BODY_TIMEOUT)、HTTP剖析器之HPE_*(HTTP，如HPE_INVALID_CONSTANT、HPE_HEADER_OVERFLOW)、zlib之Z_*(ZLIB，如Z_DATA_ERROR、Z_BUF_ERROR)、本套件之固定代碼(WSEMI：pmTimeout之TIMEOUT，與檔案、下載及外部執行檔之函數設於錯誤、u8arr2obj設於失敗結果之E_*，如E_READ_TAIL、E_HASH_MISMATCH、E_PACKET；逐一明列，使用端自訂之E_*不收)與opt.codes所宣告之集合
 * (sqlstate、sqlite、mysql、mssql、mongo、mongoServer、ws、lmdb、level；ws為ws套件之WS_ERR_*)，不用任何樣式，整數只收集合明列者(mongoServer、mssql)。
 * 本身之code在允許集合內者即採用，不再看opt.nested：外層之code為TIMEOUT而cause之code為ECONNREFUSED者，只列TIMEOUT；代碼不分來源，使用端自設code為'TIMEOUT'之錯誤亦列
 *
 * 回傳以物件字面值一次建成{ errType }或{ errType, errCode }；內部任何失敗回{ errType: 'unknown' }；不執行使用端程式、永不拋錯
 *
 * opt.format恰為'text'時改回行內字串'(errType)'或'(errType errCode)'(如'(Error ENOENT)'、'(TypeError ECONNREFUSED)'，內部失敗為'(unknown)')，供把摘要嵌入一行log或固定詞彙之訊息(取代各自以JSON.stringify或自組類別名與代碼)，內容同物件格式(類別名與代碼皆為白名單內之識別字，不含空白以外之分隔)；其餘值(含未給)為物件格式(只讀自有資料屬性)
 *
 * opt.format恰為'error'時回傳每次新建之固定說明Error，供不得帶出原錯誤訊息之對外拋出或reject(排程第1184項③)：代碼在允許集合內(SYS、NODE、HTTP、ZLIB、WSEMI與opt.codes所宣告者，opt.nested之判定同上)者message為'operation failed (code X)'並帶自有資料屬性code(同值同型別，如字串'ECONNREFUSED'、整數11000)，否則message為'operation failed'且無code；
 * 不含原錯誤之訊息、堆疊、cause與其他屬性，errType亦不輸出(類別名不入訊息)；內部失敗與無法讀取者(可偵測之Proxy等)為'operation failed'且無code。詞彙與Error之形狀(message、自有code、不帶原訊息與堆疊與cause)與fs系函數之錯誤淨化共用單一來源(內部模組_opFailed)，兩處之訊息逐字相同(本套件之E_*除外：fs系函數自建之錯誤已為固定說明，其訊息不改寫)
 *
 * fetch(Node之undici)之網路錯誤為TypeError('fetch failed')，系統錯誤碼(ECONNREFUSED、ENOTFOUND、ECONNRESET等)與undici之代碼(UND_ERR_SOCKET、UND_ERR_HEADERS_TIMEOUT等; 讀本體時中途斷線為TypeError('terminated'))在其cause.code而非本身之code，須宣告opt.nested: ['cause']才取得(見範例)；cause為AggregateError(多位址皆連不上)時其自有code亦可取得
 *
 * 已知限制: 無util.types時Proxy不可偵測(判定原型鏈時其陷阱可能被執行)；跨realm錯誤於無util時以有界原型鏈判定
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getDiagBriefErr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} e 輸入錯誤或任意值
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Array} [opt.codes=[]] 輸入另允許之代碼集合名稱陣列，可用名稱為'sqlstate'、'sqlite'、'mysql'、'mssql'、'mongo'、'mongoServer'、'ws'、'lmdb'、'level'，其他名稱略過，預設[]
 * @param {Array} [opt.types=[]] 輸入另允許之錯誤類別名陣列(與類別名及建構子名比對)，預設[]
 * @param {Array} [opt.nested=[]] 輸入另讀其code之巢狀錯誤鍵陣列，如['original','parent']、fetch之['cause']，預設[]
 * @param {String} [opt.format='object'] 輸入回傳格式，恰為'text'時回傳行內字串'(errType errCode)'，恰為'error'時回傳新建之固定說明Error，其餘為物件，預設'object'
 * @returns {Object|String|Error} 回傳摘要物件{ errType, errCode? }，opt.format為'text'時回傳行內字串，為'error'時回傳新建之Error(message為'operation failed (code X)'或'operation failed'，有代碼者帶自有code)
 * @example
 *
 * let e = new Error('connect failed')
 * e.code = 'ECONNREFUSED'
 * console.log(getDiagBriefErr(e))
 * // => { errType: 'Error', errCode: 'ECONNREFUSED' }
 *
 * let e2 = new Error('dup')
 * e2.code = '23505'
 * console.log(getDiagBriefErr(e2), getDiagBriefErr(e2, { codes: ['sqlstate'] }))
 * // => { errType: 'Error' } { errType: 'Error', errCode: '23505' }
 *
 * try {
 *     await pmTimeout(new Promise(() => {}), 10, { label: 'job 7' })
 * }
 * catch (err) {
 *     console.log(getDiagBriefErr(err))
 *     // => { errType: 'Error', errCode: 'TIMEOUT' }
 * }
 *
 * console.log(getDiagBriefErr(e, { format: 'text' }), getDiagBriefErr(new RangeError('x'), { format: 'text' }))
 * // => '(Error ECONNREFUSED)' '(RangeError)'
 *
 * let r = getDiagBriefErr(e, { format: 'error' })
 * console.log(r.message, r.code, getDiagBriefErr(e2, { format: 'error' }).message, getDiagBriefErr(e2, { format: 'error', codes: ['sqlstate'] }).message)
 * // => 'operation failed (code ECONNREFUSED)' 'ECONNREFUSED' 'operation failed' 'operation failed (code 23505)'
 *
 * let e3 = Object.assign(new Error('incorrect header check'), { code: 'Z_DATA_ERROR' })
 * let e4 = Object.assign(new RangeError('Invalid WebSocket frame'), { code: 'WS_ERR_INVALID_OPCODE' })
 * console.log(getDiagBriefErr(e3, { format: 'text' }), getDiagBriefErr(e4, { format: 'text' }), getDiagBriefErr(e4, { format: 'text', codes: ['ws'] }))
 * // => '(Error Z_DATA_ERROR)' '(RangeError)' '(RangeError WS_ERR_INVALID_OPCODE)'
 *
 * //fetch(undici)之系統錯誤碼在cause.code: 須宣告nested: ['cause']
 * try {
 *     await fetch('http://127.0.0.1:59999/') //無服務監聽之埠
 * }
 * catch (err) {
 *     console.log(getDiagBriefErr(err), getDiagBriefErr(err, { nested: ['cause'] }))
 *     // => { errType: 'TypeError' } { errType: 'TypeError', errCode: 'ECONNREFUSED' }
 * }
 *
 */
function getDiagBriefErr(e, opt) {
    let fmt = readFormat(opt)
    let b = getBrief(e, opt)
    if (fmt === 'error') {
        return toErr(b)
    }
    return fmt === 'text' ? toText(b) : b
}


//toErr, 摘要物件轉新建之固定說明Error: 有errCode(已通過白名單與opt.codes、opt.nested之判定)者message為'operation failed (code X)'並帶自有code, 否則'operation failed'; 與_fsErrMsg共用_opFailed之詞彙
//不另包try: b為getBrief所建之一般物件(errCode為通過白名單之字串或整數), 以codeOf只讀自有errCode, opFailedErr只新建Error並以defineProperty定義自有code, 不讀原型鏈上之code, 無使用端程式可執行
let toErr = (b) => {
    return opFailedErr(codeOf(b))
}


//getBrief, 摘要物件(內部任何失敗回{ errType: 'unknown' })
function getBrief(e, opt) {
    try {
        let codes = readArr(opt, 'codes')
        let types = readArr(opt, 'types')
        let nested = readArr(opt, 'nested')
        let errType
        if (e === null) {
            errType = 'null'
        }
        else if (typeof e === 'function') {
            errType = 'function'
        }
        else if (typeof e !== 'object') {
            errType = typeof e
        }
        else if (isProxy(e)) {
            return { errType: 'Proxy' }
        }
        else if (isErr(e)) {
            let cn = className(e)
            if (ERR_TYPES.indexOf(cn) >= 0 || types.indexOf(cn) >= 0) {
                errType = cn
            }
            else {
                //類別名不在允許集合時, 宣告之types另以建構子名比對(實例自設name者, 如pg之DatabaseError實例之name為'error'); 集合外仍一律Error(實例之name可夾帶任意識別字)
                let k = ctorName(e)
                errType = types.indexOf(k) >= 0 ? k : 'Error'
            }
        }
        else {
            errType = 'object'
        }
        let c = ownData(e, 'code')
        if (!isCode(c, codes)) {
            c = undefined
            for (let k of nested) {
                let x = ownData(ownData(e, k), 'code')
                if (isCode(x, codes)) {
                    c = x
                    break
                }
            }
        }
        return c === undefined ? { errType } : { errType, errCode: c }
    }
    catch (err) {
        return { errType: 'unknown' }
    }
}


export default getDiagBriefErr
