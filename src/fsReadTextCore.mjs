import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { useSyncOf } from './_readUseSync.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'


//DEPS_ERR, 相依無效之結果物件(供fsReadJsonCore分辨相依無效與讀檔失敗, 不以訊息文字比對)
let DEPS_ERR = new WeakSet()


//depsErr, 建立相依無效之結果物件
function depsErr(msg) {
    let r = { error: msg }
    DEPS_ERR.add(r)
    return r
}


//isDepsErr, 是否為相依無效之結果物件
function isDepsErr(r) {
    return DEPS_ERR.has(r)
}


/**
 * 後端nodejs由檔案讀取utf-8文字，opt.useSync為false時改為非同步讀取(回傳Promise)
 *
 * 非同步讀取供檔案內容只能非同步取得之注入fs使用(例如瀏覽器內以使用者選入之File為內容之fs)；兩種模式之結果物件相同，非同步模式不論成敗皆以resolve回傳，不reject；惟檔案超過執行環境之字串長度上限(Node約512MB)時，兩種模式之成敗與錯誤訊息依該讀取方法而可能不同
 *
 * 非同步模式給了opt.path(提供resolve)者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；未給者照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsReadTextCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供readFileSync(opt.useSync為false時改為promises.readFile)，皆以(fp, 'utf8')呼叫，回傳值須同Node：為utf-8解碼後之字串，保留檔首之BOM(U+FEFF)，無效之位元組以U+FFFD取代而不視為失敗，只有內容讀不全(如檔案已被刪除)或超過字串長度上限時才拋錯或reject，不得回傳空字串或部分內容；以瀏覽器之File自製者寫new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer())，不用file.text()(會去除BOM)；缺漏(未給、null、非物件、缺少readFileSync)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing readFileSync'(opt.useSync為false時為'… providing promises.readFile')；讀得之內容非字串(注入之fs不理會編碼參數而回傳位元組，或同步模式之readFileSync回傳Promise等)亦為相依無效，回傳error為'invalid opt.fs: must be an object providing readFileSync returning a string'(opt.useSync為false時為'… providing promises.readFile returning a string')；皆不帶輸入值
 * @param {Boolean} [opt.useSync=true] 輸入是否同步讀取布林值，須恰為false才改為非同步讀取並回傳Promise(只讀自有屬性)，給了而非布林(如'false'、0、null)或讀取拋錯者視為未給取預設true(同步)，同步模式期間整個執行緒不能處理其他事，檔案大或數量多時用非同步(false)，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入讀檔失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，讀檔失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsReadText] can not read file'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @param {Object} [opt.path] 選配之path物件，只用於把相對路徑轉為絕對路徑(須提供resolve，另讀sep)，見上；未給或不提供resolve者不轉換
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false時回傳Promise，一律resolve同形之結果物件，含參數與相依無效者)，提供鍵success代表檔案內容utf-8字串，提供鍵error代表錯誤訊息(讀檔之錯誤：Node原生錯誤(如ENOENT)之訊息帶出路徑，改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得，或由結果物件之cause取得；cause只於此情形提供，為不可列舉之屬性(JSON.stringify與展開不含)，含路徑等原生屬性，只供程式內使用，不可原樣寫入記錄或回應；檔案超過字串長度上限者錯誤碼為'ERR_STRING_TOO_LONG'(部分讀取方法於逾2 GiB時為'ERR_FS_FILE_TOO_LARGE')；注入之fs拋出非Error之值時為其字串)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @example
 * need test in nodejs.
 *
 * //see fsReadText
 *
 * //Core須由呼叫端注入fs; 同步(預設)與非同步模式之結果物件相同
 * import fs from 'fs'
 * let r1 = fsReadTextCore('./a.txt', { fs })
 * let r2 = await fsReadTextCore('./a.txt', { fs, useSync: false })
 * // r1 => { success: 'abc' }
 * // r2 => { success: 'abc' }
 *
 * //瀏覽器內以使用者選入之File為內容(內容只能非同步讀取), 解碼須同Node之readFile(fp, 'utf8'): 保留BOM、無效位元組以U+FFFD取代
 * let files = { '/a.txt': file } //file為<input type="file">所得之File
 * let fsBrowser = {
 *     promises: {
 *         readFile: async (fp) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(await files[fp].arrayBuffer()),
 *     },
 * }
 * let r3 = await fsReadTextCore('/a.txt', { fs: fsBrowser, useSync: false })
 * // r3 => { success: 'abc' }
 *
 */
function fsReadTextCore(fp, opt = {}) {
    return readTextWith(fp, opt, null)
}


//readTextWith, fsReadTextCore與fsReadJsonCore共用之單一實作: dctx為呼叫端之診斷快照(fsReadJsonCore以其label, R-FS-DIAG-01規則6), null時由opt取(fsReadText之label)
function readTextWith(fp, opt, dctx) {
    //dep, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7)
    let dep = fsDepsOpt(opt, ['fs', 'path', 'useSync'])

    //useSync, 須恰為原始布林false才非同步, 其餘取預設之同步(R-SYNC-ASYNC-01); 決定全部結果(含路徑與相依無效者)之回傳形式, 故先於各檢查讀取
    let useSync = useSyncOf(dep.useSync, true)
    let ret = (r) => useSync ? r : Promise.resolve(r)

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return ret({
            error: msgFp,
        })
    }

    //dctx, 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7); 呼叫端已給dctx者(fsReadJsonCore)沿用
    if (dctx === null) {
        dctx = fsDiagCtx(dep.opt, 'fsReadText', 'read file')
    }

    //fail, 讀檔失敗之結果(兩種模式共用)
    let fail = (err) => {
        return withCause({
            error: toResultErrorDiag(err, dctx), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    let bErr = false //是否出錯以布林旗標判定, 不以errTemp是否為null判定(注入之fs可拋出null)
    let errTemp = null

    //readFileSync
    let j = ''
    try {

        //fs
        let { fs } = dep

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 以說明字串回報(不帶輸入值)
        let msgDeps = chkFsDeps({ fs }, { fs: [useSync ? 'readFileSync' : 'promises.readFile'] })
        if (msgDeps) {
            return ret(depsErr(msgDeps))
        }

        //readFile, 非同步讀取, 給了path者以呼叫當時之絕對路徑開啟(R-FS-CWD-01; posix於執行緒池輪到時才解析相對路徑)
        if (!useSync) {
            return readAsync(fsPathAbs(fp, dep.path), fs, fail)
        }

        j = fs.readFileSync(fp, 'utf8')
    }
    catch (err) {
        // console.log(err)
        bErr = true
        errTemp = err
    }

    if (bErr) {
        return ret(fail(errTemp))
    }

    //check, 內容非字串(注入之fs不理會編碼參數而回傳位元組, 或其readFileSync為非同步函數)為相依無效, 不當成功回傳(此處只有同步模式, 非同步者於readAsync檢查); 該值為Promise者先標記為已處理, 其後之拒絕不成為未處理之rejection
    if (typeof j !== 'string') {
        pmMarkHandled(j)
        return depsErr('invalid opt.fs: must be an object providing readFileSync returning a string')
    }

    return {
        success: j,
    }
}


//readAsync, 以fs.promises.readFile非同步讀取, 一律resolve結果物件不reject(同步模式之失敗為回傳error鍵, 非同步亦同); 內容非字串者(注入之fs不理會編碼參數而回傳位元組)為相依無效, 不當成功回傳
async function readAsync(fp, fs, fail) {
    try {
        let j = await fs.promises.readFile(fp, 'utf8')
        if (typeof j !== 'string') {
            return depsErr('invalid opt.fs: must be an object providing promises.readFile returning a string')
        }
        return {
            success: j,
        }
    }
    catch (err) {
        return fail(err)
    }
}


export { readTextWith, isDepsErr }
export default fsReadTextCore
