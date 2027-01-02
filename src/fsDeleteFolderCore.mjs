import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isProtectedPath, rmTree } from './_fsLink.mjs'
import { entryOf, wantErr, chkRemoved } from './_fsSafe.mjs'
import holdsCwd, { MSG_CWD, ANY_CWD_KEY } from './_fsHoldsCwd.mjs'
import { realUpExist } from './_fsUpSeg.mjs'


/**
 * 後端nodejs刪除資料夾
 *
 * 非Windows之系統上，路徑於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準，與其他程式一致
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲刪除資料夾路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs、path，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、readdirSync、rmSync(資料夾內之項目先走訪：選配realpathSync(有native者用之)供核對各資料夾項目之實際位置，lstat為資料夾而實際位於他處者(Windows之掛載點型目錄連結；含其內各層之子資料夾內者)以rmdirSync只移除該項目本身、不進入，用到時才檢查rmdirSync，再以rmSync遞迴刪除；有realpathSync而取不到某資料夾項目之實際路徑者亦視為此類連結(fail-closed)，其為非空之實體資料夾時rmdirSync失敗而回傳error，不刪除；與fsDeleteFolderSafeCore、fsCleanFolderCore同一實作)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, readdirSync, rmSync'(不帶輸入值)，不回傳success
 * @param {Object} opt.path 輸入path物件，須提供join(組資料夾內各項目之路徑)；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing join'
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsDeleteFolder] can not delete folder'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息(返回前以一次lstatSync確認資料夾已不存在，原即不存在者亦確認；仍在者(刪除擱置、注入之fs未刪除、第一次取狀態誤得不存在)不算成功，error之訊息為'not removed: the entry still exists'(code：'E_NOT_REMOVED')，讀不到狀態者error為code等於系統錯誤碼之Error物件，兩者皆不重試；確認之前他方已重建同名項目者亦為E_NOT_REMOVED，無從分辨)，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑存在但不是資料夾時error之訊息為'invalid fd: must be a folder or not exist'(code：'ENOTDIR')；受保護路徑(根'\'與'/'、磁碟根與'C:'、'C:.'、UNC之\\srv與\\srv\share、\\.\與\\?\起首而非磁碟代號、非\\?\UNC之形式(\\.\UNC\…亦受保護)、遠端具名管道、最末段為'.'或'..'；只依字面，'/'與'\'兩種分隔字元之解讀取聯集)不查狀態即回傳error說明字串'invalid fd: must be a folder or not exist'，不刪除；資料夾為目前之工作目錄本身或其任一上層者(不論絕對、相對、大小寫、\\?\、8.3短名、網路分享或經連結之寫法，以實際位置與檔案識別判定)回傳error說明字串'invalid fd: must not be the working directory or contain it'，不刪除任何項目(判定用opt.path之resolve、dirname、basename、relative、isAbsolute、sep與opt.fs之realpathSync，缺任一者無從判定而照舊刪除)；Node原生錯誤(如EPERM、EBUSY)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；成功訊息('done: <fd>'、目標不存在之'folder does not exist: <fd>')維持；不重試(占用類之重試見fsDeleteFolderSafeCore)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目
 * @example
 * need test in nodejs.
 *
 * //see fsDeleteFolder
 *
 */
function fsDeleteFolderCore(fd, opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fd, 'fd')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //check, 受保護路徑(根、磁碟根、UNC分享根、裝置命名空間、最末段為'.'或'..'等; R-FS-PROTECTED-01, 同fsDeleteFolderSafeCore之判定)不查狀態即拒收: 路徑由程式組出而為空或'.'時不得遞迴刪除工作目錄或磁碟根
    if (isProtectedPath(fd)) {
        return {
            error: 'invalid fd: must be a folder or not exist',
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['path', 'fs', ANY_CWD_KEY])
    let dctx = fsDiagCtx(dep.opt, 'fsDeleteFolder', 'delete folder')

    try {

        //path, fs
        let { path, fs } = dep

        //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷; readdirSync與path.join供rmTree走訪資料夾內之項目
        let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', 'readdirSync', 'rmSync'], path: ['join'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //fdReal, posix之路徑含'..'者先展開為實際位置(realUpExist, R-FS-OVERLAP-01規則6), 其後之判定與操作皆用之(列舉依作業系統之次序、以path.join組各項目之路徑則先依字面消去, 連結之後接'..'時為不同之資料夾); 成功訊息仍為所給之路徑
        let fdReal = realUpExist(fd, { fs, path })

        //check, 展開後為受保護路徑者同樣拒收
        if (isProtectedPath(fdReal)) {
            return {
                error: 'invalid fd: must be a folder or not exist',
            }
        }

        //check, 需先判斷; 狀態只取一次, 讀不到者(ENOENT、ENOTDIR以外之錯誤)不當成不存在(R-FS-STATE-01)
        let e = entryOf(fdReal, { fs })
        if (e.kind === 'none') {
            chkRemoved(fdReal, fs) //再確認一次: 取狀態可誤回不存在
            return {
                success: 'folder does not exist: ' + fd //目標不存在但仍算是刪除成功, 故需先判斷
            }
        }

        //check, 若存在但又不是資料夾, 則視為錯誤(訊息不帶路徑, V20; 代碼ENOTDIR, R-FS-STATEERR-01), 讀不到狀態者為原錯誤
        if (e.kind !== 'dir') {
            throw wantErr(e, 'folder', 'invalid fd: must be a folder or not exist')
        }

        //check, 工作目錄本身或其上層(任何寫法)者拒收(R-FS-PROTECTED-02): Windows上工作目錄刪不掉, 會先刪掉部分內容才失敗
        if (dep[ANY_CWD_KEY] !== true && holdsCwd(fdReal, { fs, path })) {
            return {
                error: MSG_CWD,
            }
        }

        //刪除資料夾內的全部資料夾與檔案: 經_fsLink之rmTree(R-FS-REALDIR-01之刪除端, 與fsDeleteFolderSafeCore、fsCleanFolderCore同一實作)
        //  其內lstat為資料夾而實際位於他處者(Windows之掛載點型目錄連結, 含深層)先以rmdirSync只移除該項目、不進入, 再rmSync(recursive, force; maxRetries 0、retryDelay 0: 本函數不重試)
        //  原直接以Node之遞迴刪除處理整棵樹: 其內此類連結依Node版本可能被進入而刪到指向處
        rmTree(fdReal, { fs, join: (a, b) => path.join(a, b) })

        //返回後確認已不存在(_fsSafe之chkRemoved, 與Safe版同一實作): rmSync之force使呼叫之成功不足以為據
        chkRemoved(fdReal, fs)

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fd
    }
}


export default fsDeleteFolderCore
