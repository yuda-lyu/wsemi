import get from 'lodash-es/get.js'
import isobj from './isobj.mjs'
import isarr from './isarr.mjs'
import isbol from './isbol.mjs'
import { writeTextWith, chkWriteTextDeps } from './fsWriteTextCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'


/**
 * 後端nodejs將物件或陣列轉成JSON格式文字再儲存至檔案
 *
 * 寫檔經fsWriteTextCore：目標已存在且為他檔之硬連結(連結數大於1)時，先移除目標此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)；目標為符號連結者照舊經之寫入其指向
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteJsonCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {Object|Array} inp 輸入物件或陣列數據
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、writeFileSync(僅特定分支才用之mkdirSync、unlinkSync同fsWriteTextCore)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync'(不帶輸入值)，先於序列化(執行toJSON)判定
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(同fsWriteTextCore)
 * @param {Boolean} [opt.useFormat=false] 輸入是否格式化(縮排2空白)布林值，只讀自有屬性，給了而非布林或讀取拋錯者視為未給取預設false(對外之fsWriteJson於讀取拋錯時回傳error)，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsWriteJson] can not write json'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串，提供鍵error代表錯誤訊息(inp非物件或陣列時為說明字串'invalid inp: must be an object or array'，inp之toJSON回傳undefined或函數等而無法以JSON表示時為說明字串'invalid inp: must be serializable to JSON'(不建立資料夾、不寫檔)，序列化或寫檔失敗時為Error物件，寫檔之Node原生錯誤其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(原錯誤經opt.funLog、opt.logDetail之診斷出口取得；上層資料夾建立失敗即回傳該錯誤(上層路徑之某一段為檔案者code為'ENOTDIR'))，toJSON拋出非Error之值時為其字串)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fp: must be a file path'(本機之Windows具名管道照常寫入，同fsWriteTextCore)；路徑與相依之檢查於inp之型別檢查之後、序列化(執行toJSON)之前；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsWriteJson
 *
 * //Core須由呼叫端注入fs
 * import fs from 'fs'
 * let r = fsWriteJsonCore('./a.json', { a: 1 }, { fs })
 * // r => { success: './a.json' }
 *
 */
function fsWriteJsonCore(fp, inp, opt = {}) {
    return writeJsonWith(fp, inp, opt, null)
}


//writeJsonWith, fsWriteJsonCore與對外fsWriteJson共用之單一實作: fsFixed為對外函數固定之內建fs(不讀opt.fs與opt.path), Core為null(取opt.fs與選配之opt.path)
function writeJsonWith(fp, inp, opt, fsFixed) {
    let bErr = false //是否出錯以布林旗標判定, 不以errTemp是否為null判定(toJSON可拋出null)
    let errTemp = null

    //check
    if (!isobj(inp) && !isarr(inp)) {
        return {
            error: 'invalid inp: must be an object or array',
        }
    }

    //check, 路徑先於序列化判定(序列化會執行toJSON與getter, 路徑無效者不得先執行之): 無效路徑同fsWriteTextCore之訊息(R-FS-INVALID-PATH-01); 受保護路徑與以分隔字元結尾者(R-FS-PROTECTED-01, 同fsWriteTextCore之判定與本機具名管道之例外)不查狀態即拒收
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return {
            error: msgFp,
        }
    }
    if (isProtectedFilePath(fp) && !isLocalPipeOut(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //dep, Core之opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7; useFormat為一般之鍵, 讀取拋錯取預設, 先於診斷出口之快照); 對外函數之fs固定
    let dep = fsFixed !== null ? { opt, fs: fsFixed } : fsDepsOpt(opt, ['fs', 'path', 'useFormat'])

    //dctx, 診斷出口之快照(R-FS-DIAG-01), 入口取一次(讀取拋錯同未給)
    let dctx = fsDiagCtx(dep.opt, 'fsWriteJson', 'write json')

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於序列化(同上, 相依無效者不得先執行toJSON與getter)
    let msgDeps = chkWriteTextDeps(dep.fs)
    if (msgDeps) {
        return {
            error: msgDeps,
        }
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01), 亦先於序列化
    let msgName = chkFsWinName(fp, 'fp', { path: dep.path })
    if (msgName) {
        return {
            error: msgName,
        }
    }

    let j = ''
    try {

        //useFormat, Core用dep已讀得者; 對外函數維持於此讀opt(R-FS-RESULT-01規則7): opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出, 於try外即成同步拋錯
        let useFormat = fsFixed !== null ? get(opt, 'useFormat', null) : dep.useFormat
        if (!isbol(useFormat)) {
            useFormat = false
        }

        if (useFormat) {
            j = JSON.stringify(inp, null, 2)
        }
        else {
            j = JSON.stringify(inp)
        }
    }
    catch (err) {
        // console.log(err)
        bErr = true
        errTemp = err
    }

    if (bErr) {
        return withCause({
            error: toResultErrorDiag(errTemp, dctx), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    //check, inp之toJSON回傳undefined或函數等無法以JSON表示者, 序列化結果不是字串: 於建立資料夾與寫檔之前回報
    if (typeof j !== 'string') {
        return {
            error: 'invalid inp: must be serializable to JSON',
        }
    }

    //r, 寫檔失敗之診斷以本函數之label出一次(R-FS-DIAG-01規則6)
    let r = writeTextWith(fp, j, { fs: dep.fs, path: dep.path }, dctx)

    return r
}


export { writeJsonWith }
export default fsWriteJsonCore
