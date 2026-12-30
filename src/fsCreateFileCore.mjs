import get from 'lodash-es/get.js'
import isestr from './isestr.mjs'
import fsParentDir from './_fsParentDir.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { fsErrCode, fsStateErr } from './_fsErrMsg.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'
import { entryOf } from './_fsSafe.mjs'


//MSG_EXISTS, 新路徑已存在(不論種類)之固定訊息(不帶路徑, V20)
let MSG_EXISTS = 'invalid fp: must not already exist'


/**
 * 後端nodejs建立檔案
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Buffer|TypedArray|DataView|String} [data=''] 輸入檔案內容資料，預設''；未給(undefined)或null視為未給而取預設''；其餘非字串、非Buffer、TypedArray、DataView者(數字、布林、物件、陣列、函數、包裝String等)為無效，回傳error為說明字串'invalid data: must be a string, Buffer, TypedArray or DataView'(不帶輸入值)，於建立上層資料夾與寫檔之前判定
 * @param {Object} [opt={}] 輸入寫入設定物件，只讀取其fs、path、encoding、logDetail與funLog鍵；非物件(含編碼字串簡寫，如'utf8')不被採用，編碼為預設'utf8'，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、writeFileSync(上層資料夾不存在時另用mkdirSync，用到時才檢查)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync'(不帶輸入值)
 * @param {String} [opt.encoding='utf8'] 輸入編碼字串，預設'utf8'
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCreateFile] can not create file'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fp須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否)，於路徑之有效性檢查之後、data之檢查、讀取opt與建立上層資料夾之前判定；路徑已存在(檔案、資料夾或連結)時error之訊息為'invalid fp: must not already exist'(code：'EEXIST')，寫檔以排他方式建立(writeFileSync之flag為'wx')，判定不存在之後、建立之前被他方建立者(得EEXIST)亦回傳同一error，不經既有之項目寫入；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；上層資料夾建立失敗即回傳該錯誤(如EPERM)；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；成功訊息'done: <fp>'維持；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsCreateFile
 *
 */
function fsCreateFileCore(fp, data = '', opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fp, 'fp')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 先於讀取opt、建立上層資料夾與寫檔(Windows之開檔把'a.txt/'當成a.txt)
    if (isProtectedFilePath(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //check, data須為字串、Buffer、TypedArray或DataView(null視為未給, K3), 先於建立上層資料夾與寫檔(V17), 不回顯輸入值(V20)
    if (data === null) {
        data = ''
    }
    if (typeof data !== 'string' && !ArrayBuffer.isView(data)) {
        return {
            error: 'invalid data: must be a string, Buffer, TypedArray or DataView',
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['fs'])
    let dctx = fsDiagCtx(dep.opt, 'fsCreateFile', 'create file')

    try {

        //fs
        let fs = dep.fs
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'writeFileSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //optPath, 選配之path, 供平台語意與推導上層資料夾
        let optPath = fsDepsOpt(opt, ['path'])

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
        let msgName = chkFsWinName(fp, 'fp', optPath)
        if (msgName) {
            return {
                error: msgName,
            }
        }

        //encoding
        let encoding = get(opt, 'encoding', '')
        if (!isestr(encoding)) {
            encoding = 'utf8'
        }

        //check, 若路徑存在, 可能是資料夾、檔案或符號連結, 則一律視為錯誤(代碼EEXIST, R-FS-STATEERR-01); 讀不到狀態者拋原錯誤, 不寫入(R-FS-STATE-01)
        let e = entryOf(fp, { fs })
        if (e.kind === 'unknown') {
            throw e.err
        }
        if (e.kind !== 'none') {
            throw fsStateErr(MSG_EXISTS, 'EEXIST')
        }

        //fd, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fd = fsParentDir(fp, optPath)

        //createFolderRaw, 上層資料夾建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
        createFolderRaw(fd, fs)

        //writeFileSync, 以排他方式建立(flag 'wx'): 上方之不存在判定與寫入之間若被他方建立(含連結、他檔之硬連結), 即EEXIST而不經之寫入或截斷既有檔(先查後寫之競態), 回同上之訊息
        try {
            fs.writeFileSync(fp, data, { encoding, flag: 'wx' })
        }
        catch (err) {
            throw fsErrCode(err) === 'EEXIST' ? fsStateErr(MSG_EXISTS, 'EEXIST') : err //建立時已存在者同上
        }

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fp
    }
}


export default fsCreateFileCore
