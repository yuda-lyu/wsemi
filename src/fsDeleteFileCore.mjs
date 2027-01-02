import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isProtectedFilePath, statOrNull } from './_fsLink.mjs'
import { entryOf, wantErr, chkRemoved } from './_fsSafe.mjs'


/**
 * 後端nodejs刪除檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、unlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, unlinkSync'(不帶輸入值)，不回傳success
 * @param {Boolean} [opt.deleteLink=false] 輸入目標為連結(符號連結含懸空者、junction、掛載點型目錄連結)時是否刪除該連結布林值，須為true才生效(非預期之輸入視為未給)；生效時只移除連結本身，不動其所指之檔案或資料夾，此時opt.fs須另提供rmdirSync；實體之資料夾與特殊項目仍回傳error；預設false(連結回傳error)
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsDeleteFile] can not delete file'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息(返回前以一次lstatSync確認檔案已不存在，原即不存在與以opt.deleteLink移除連結者亦確認；仍在者(刪除擱置、注入之fs未刪除、第一次取狀態誤得不存在)不算成功，error之訊息為'not removed: the entry still exists'(code：'E_NOT_REMOVED')，讀不到狀態者error為code等於系統錯誤碼之Error物件，兩者皆不重試；確認之前他方已重建同名項目者亦為E_NOT_REMOVED，無從分辨)，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑存在但不是檔案時error之訊息為'invalid fp: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')；受保護路徑(根'\'與'/'、磁碟根與'C:'、'C:.'、UNC之\\srv與\\srv\share、\\.\與\\?\起首而非磁碟代號、非\\?\UNC之形式(\\.\UNC\…亦受保護)(含具名管道)、遠端具名管道、最末段為'.'或'..'；只依字面，'/'與'\'兩種分隔字元之解讀取聯集)與以分隔字元('/'或'\')結尾之路徑(Windows之lstat把'a.txt/'當成a.txt；同fsDeleteFileSafeCore)不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否；檔案路徑不以'/'、'\'結尾，不為根、磁碟根、UNC分享根、\\.\裝置，最末段不為'.'或'..')，不刪除；Node原生錯誤(如EPERM、EBUSY)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；成功訊息('done: <fp>'、目標不存在之'file does not exist: <fp>')維持；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目
 * @example
 * need test in nodejs.
 *
 * //see fsDeleteFile
 *
 */
function fsDeleteFileCore(fp, opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fp, 'fp')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //check, 受保護路徑(根、磁碟根、UNC分享根、裝置命名空間、最末段為'.'或'..'等; R-FS-PROTECTED-01)與以分隔字元結尾者(Windows之lstat把'a.txt/'當成a.txt而照刪)不查狀態即拒收: 同fsDeleteFileSafeCore之判定(_fsLink之isProtectedFilePath)
    //  拒收訊息'invalid fp: must be a file path'(不依存在與否; c774起與各寫入類函數之入口一致, 原為種類句)
    if (isProtectedFilePath(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['fs', 'deleteLink'])
    let deleteLink = dep.deleteLink === true //須恰為true(K3)
    let dctx = fsDiagCtx(dep.opt, 'fsDeleteFile', 'delete file')

    try {

        //fs
        let { fs } = dep

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'unlinkSync', ...(deleteLink ? ['rmdirSync'] : [])] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //check, 需先判斷; 狀態只取一次, 讀不到者(ENOENT、ENOTDIR以外之錯誤)不當成不存在(R-FS-STATE-01)
        let e = entryOf(fp, { fs })
        if (e.kind === 'none') {
            chkRemoved(fp, fs) //再確認一次: 取狀態可誤回不存在
            return {
                success: 'file does not exist: ' + fp //目標不存在但仍算是刪除成功, 故需先判斷
            }
        }

        //deleteLink, 目標為連結(含懸空者、junction)而同意刪除連結: 只移除連結本身, 不動其所指; lstat回報為資料夾之掛載點型目錄連結以rmdirSync移除(不遞迴), 其餘以unlinkSync
        if (deleteLink && e.kind === 'link') {
            let s = statOrNull(fp, { fs })
            if (s !== null && s.isDirectory()) {
                fs.rmdirSync(fp)
            }
            else {
                fs.unlinkSync(fp)
            }
            chkRemoved(fp, fs)
            return {
                success: 'done: ' + fp
            }
        }

        //check, 若存在但又不是檔案, 則視為錯誤(訊息不帶路徑, V20; 代碼依種類, R-FS-STATEERR-01), 讀不到狀態者為原錯誤
        if (e.kind !== 'file') {
            throw wantErr(e, 'file', 'invalid fp: must be a file or not exist')
        }

        //unlinkSync, 返回後確認已不存在(_fsSafe之chkRemoved, 與Safe版同一實作)
        fs.unlinkSync(fp)
        chkRemoved(fp, fs)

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


export default fsDeleteFileCore
