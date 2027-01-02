import { readTextWith, isDepsErr } from './fsReadTextCore.mjs'
import diagIfAsked from './_diagIfAsked.mjs'
import { fsDiagCtx, withCause } from './_fsDiag.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { useSyncOf } from './_readUseSync.mjs'
import { fsErrCode } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import isfun from './isfun.mjs'
import isThenable from './isThenable.mjs'
import pm2resolve from './pm2resolve.mjs'


//pickParse, 取opt.parse(自有鍵, 取值一次)供併入交給Core之opt: 未給者回{}; 給了而非函數或讀取拋錯者其值為false, 由Core回報失敗而不改用JSON.parse
//  nested: 不讀opt.debug與opt.funLog(診斷出口另有快照, 不重複讀取)
function pickParse(opt) {
    let rd = getOptReader('wsemi fsReadJson', opt, { nested: true })
    let v = rd.read('parse')
    return rd.status('parse') === 'absent' ? {} : { parse: isfun(v) ? v : false }
}


/**
 * 後端nodejs由檔案讀取JSON格式文字成為物件或陣列，opt.useSync為false時改為非同步讀取(回傳Promise)
 *
 * 檔案以UTF-8讀取；檔首有BOM(U+FEFF)者移除恰一個後解析(同Node之require讀JSON)，其他位置之U+FEFF不處理(位於字串值內者原樣保留，位於JSON語法處者為解析失敗)
 *
 * 非同步讀取供檔案內容只能非同步取得之注入fs使用(例如瀏覽器內以使用者選入之File為內容之fs)；兩種模式之結果物件相同，非同步模式不論成敗皆以resolve回傳，不reject；惟檔案超過執行環境之字串長度上限(Node約512MB)時，兩種模式之成敗與錯誤訊息依該讀取方法而可能不同
 *
 * 失敗之種類由state分辨：讀設定檔或狀態檔者只有'missing'可當成沒有資料而用預設值；'corrupt'與'unreadable'(如暫時被占用)若亦用預設值，下一次存檔會覆寫原檔
 *
 * 非同步模式給了opt.path(提供resolve)者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；未給者照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsReadJsonCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入JSON檔案名稱
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供readFileSync(opt.useSync為false時改為promises.readFile)，皆以(fp, 'utf8')呼叫，回傳值須同Node：為utf-8解碼後之字串，保留檔首之BOM(U+FEFF)，無效之位元組以U+FFFD取代而不視為失敗，只有內容讀不全(如檔案已被刪除)或超過字串長度上限時才拋錯或reject，不得回傳空字串或部分內容；以瀏覽器之File自製者寫new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer())，不用file.text()(會去除BOM)；缺漏與讀得之內容非字串者皆為相依無效，回傳error為說明字串，訊息同fsReadTextCore
 * @param {Function} [opt.parse=null] 輸入自給之解析函數(text)=>值，供讀JSON5等格式(如JSON5.parse，本函數不內附)，須為同步函數(opt.useSync為false時亦同)，text為檔案之文字(檔首之BOM已移除)，以此一引數、不帶接收者呼叫一次，讀檔失敗者不呼叫；未給(undefined、null)以JSON.parse解析。給了而非函數或讀取拋錯者不讀檔，回傳error為'invalid opt.parse: must be a function'、state為'invalid'，不改用JSON.parse；回傳Promise者(不等待，其後失敗不成unhandledRejection)state亦為'invalid'。拋錯或回傳undefined為解析失敗：state為'corrupt'，error為SyntaxError，其message固定為'invalid content: must be a text accepted by opt.parse'、code固定為'E_PARSE'，另以lineNumber與columnNumber(皆為自1起之整數)表示錯誤位置，取自原錯誤之同名鍵(JSON5)或其訊息結尾之'(line 1 column 6)'(Node之JSON.parse)，取不到者沒有該鍵；原錯誤之訊息多帶檔案內容，故不附cause，只交給opt.funLog或opt.logDetail之診斷出口(label與JSON解析失敗者相同)。其他回傳值(含null)皆為解析結果，預設null
 * @param {Boolean} [opt.useSync=true] 輸入是否同步讀取布林值，須恰為false才改為非同步讀取並回傳Promise(只讀自有屬性)，給了而非布林(如'false'、0、null)或讀取拋錯者視為未給取預設true(同步)，同步模式期間整個執行緒不能處理其他事，檔案大或數量多時用非同步(false)，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入讀檔失敗(Node原生錯誤被改為固定詞彙時)或JSON解析失敗時是否於console.log輸出遮罩後之細節(讀檔之原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)；解析之原SyntaxError之位置與堆疊)布林值(經getDiag之出口)，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, safe, detail)=>{}(同getDiag；safe為{ errType, errCode })，給予時診斷只交給它而不寫console：讀檔失敗(Node原生錯誤被改為固定詞彙時)之label為'[wsemi fsReadJson] can not read file'(detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，JSON解析失敗之label為'[wsemi fsReadJson] can not parse json'；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @param {Object} [opt.path] 選配之path物件，只用於把相對路徑轉為絕對路徑(須提供resolve，另讀sep)，見上；未給或不提供resolve者不轉換
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false時回傳Promise，一律resolve同形之結果物件，含參數與相依無效者)，提供鍵success代表解析後之物件或陣列，提供鍵error代表錯誤訊息並提供鍵state代表失敗之種類(讀檔之錯誤：Node原生錯誤(如ENOENT)改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code)；JSON解析失敗為固定訊息'invalid json: must be a valid JSON text'之SyntaxError，不帶檔案內容片段)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；state為'missing'(檔案或其上層不存在，或上層是檔案：錯誤碼為ENOENT或ENOTDIR)、'corrupt'(讀得內容而不是合法JSON，含空檔)、'invalid'(路徑參數無效：非字串、空字串或含NUL；或opt.fs缺漏或無效。皆為呼叫端之程式錯誤，不是檔案之狀態)或'unreadable'(其餘：路徑為資料夾、權限不足、被占用等)，成功之結果不含state；讀檔失敗(Node原生錯誤)與JSON解析失敗者，原錯誤另附於不可列舉之cause(JSON.stringify與展開不含；含路徑或檔案內容片段，只供程式內使用，不可原樣寫入記錄或回應)
 * @example
 * need test in nodejs.
 *
 * //see fsReadJson
 *
 * //Core須由呼叫端注入fs; 同步(預設)與非同步模式之結果物件相同
 * import fs from 'fs'
 * let r1 = fsReadJsonCore('./a.json', { fs })
 * let r2 = await fsReadJsonCore('./a.json', { fs, useSync: false })
 * // r1 => { success: { a: 1 } }
 * // r2 => { success: { a: 1 } }
 *
 */
function fsReadJsonCore(fp, opt = {}) {

    //dep, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7)
    let dep = fsDepsOpt(opt, ['fs', 'path', 'useSync'])

    //dctx, 診斷出口之快照(R-FS-DIAG-01), 入口取一次, 讀檔失敗與解析失敗共用(讀取拋錯同未給)
    let dctx = fsDiagCtx(dep.opt, 'fsReadJson', 'read file')

    //useSync, 須恰為原始布林false才非同步, 其餘取預設之同步(R-SYNC-ASYNC-01)
    let useSync = useSyncOf(dep.useSync, true)

    //funParse, 自給之解析函數, 未給為undefined; 無效者不讀檔
    let funParse = pickParse(opt).parse
    if (funParse === false) {
        let r = { error: 'invalid opt.parse: must be a function', state: 'invalid' }
        return useSync ? r : Promise.resolve(r)
    }

    //rj, 讀檔失敗之診斷以本函數之label出一次(R-FS-DIAG-01規則6)
    let rj = readTextWith(fp, { fs: dep.fs, path: dep.path, useSync }, dctx)

    //bPath, 路徑參數本身是否無效(非字串、空字串、含NUL)
    let bPath = chkFsPath(fp, 'fp') !== null

    return useSync ? parse(rj, dctx, bPath, funParse) : rj.then((r) => parse(r, dctx, bPath, funParse))
}


//posOf, 解析錯誤所帶之行與列(皆自1起算): 取其lineNumber與columnNumber(JSON5之錯誤); 訊息以'(line 1 column 6)'結尾者取之(Node之JSON.parse之錯誤沒有前述二鍵); 不是正整數者不給
function posOf(err) {
    let r = {}
    try {
        let { lineNumber, columnNumber, message } = err
        let m = /\(line (\d+) column (\d+)\)$/.exec(message)
        if (m !== null) {
            lineNumber = Number(m[1])
            columnNumber = Number(m[2])
        }
        if (Number.isSafeInteger(lineNumber) && lineNumber > 0) {
            r.lineNumber = lineNumber
            if (Number.isSafeInteger(columnNumber) && columnNumber > 0) {
                r.columnNumber = columnNumber
            }
        }
    }
    catch (e) {} //拋出null或讀取即拋錯者視為沒有位置
    return r
}


//parseBy, 以opt.parse解析: 拋錯或得undefined(沒有解析出值)皆為內容不合; 其原錯誤之訊息多帶有內容片段, 故不附cause, 只經診斷出口交出
function parseBy(funParse, j, dctx) {
    let v
    let pos = {}
    let errOrig = null
    try {
        v = funParse(j)
    }
    catch (err) {
        errOrig = err
        pos = posOf(err)
    }
    if (isThenable(v)) {
        pm2resolve(() => v)() //不採用其結果, 只使其後之失敗不成為未處理之rejection
        return { error: 'invalid opt.parse: must return the parsed value and not a Promise', state: 'invalid' }
    }
    if (v === undefined) {
        diagIfAsked(dctx.diag, '[wsemi fsReadJson] can not parse json', errOrig)
        return {
            error: Object.assign(new SyntaxError('invalid content: must be a text accepted by opt.parse'), { code: 'E_PARSE' }, pos),
            state: 'corrupt',
        }
    }
    return {
        success: v,
    }
}


//parse, 解析讀得之文字(兩種模式共用), 讀檔失敗之error原樣回傳並加上state
function parse(rj, dctx, bPath, funParse) {
    let errTemp = null

    //check, 讀檔失敗: state依錯誤碼分為不存在(ENOENT; 上層是檔案者於Windows為ENOENT, 其他平台為ENOTDIR)與其餘(資料夾、權限、占用), 路徑參數無效與相依無效另為'invalid'
    if (rj.error) {
        let code = fsErrCode(rj.error)
        let state = code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable'
        if (bPath || isDepsErr(rj)) {
            state = 'invalid' //路徑參數無效與相依無效皆為呼叫端之程式錯誤, 不與占用等檔案之狀態混同(重試無意義)
        }
        return withCause({
            error: rj.error,
            state,
        })
    }

    //j, 恆為字串(內容非字串者已於readTextWith回報)
    let j = rj.success

    //BOM, 檔首之U+FEFF(如Windows之編輯器存UTF-8時所加)移除恰一個再解析, 同Node之require讀JSON; 其他位置者不處理(第1037項②)
    if (j.charCodeAt(0) === 0xFEFF) {
        j = j.slice(1)
    }

    //parse
    if (funParse) {
        return parseBy(funParse, j, dctx)
    }
    let r = null
    let errOrig = null
    try {
        r = JSON.parse(j)
    }
    catch (err) {
        errOrig = err
        errTemp = new SyntaxError('invalid json: must be a valid JSON text') //JSON.parse之SyntaxError訊息帶有檔案內容片段(V20), 改為固定訊息
        diagIfAsked(dctx.diag, '[wsemi fsReadJson] can not parse json', err) //原SyntaxError(位置、堆疊)之細節經opt之診斷出口(預設靜默; 用入口之快照)
    }

    if (errTemp !== null) {
        return Object.defineProperty({
            error: errTemp,
            state: 'corrupt', //已讀得內容而不是合法JSON(含空檔)
        }, 'cause', { value: errOrig, enumerable: false, writable: true, configurable: true }) //屬性之形式同withCause
    }
    return {
        success: r,
    }
}


export { pickParse }
export default fsReadJsonCore
