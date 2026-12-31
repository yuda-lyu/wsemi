import isfun from './isfun.mjs'
import fsParentDir from './_fsParentDir.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import { rePipe, isProtectedPath } from './_fsLink.mjs'
import { MSG_RENAME_OVERLAP, MSG_RENAME_KIND, isOverlap } from './_fsOverlap.mjs'
import { upCode } from './_fsUpSeg.mjs'
import { entryOf, wantErr, sameEntryId } from './_fsSafe.mjs'


//MSG_EXISTS, 新路徑已存在之固定訊息(不帶路徑, V20)
let MSG_EXISTS = 'invalid fdNew: must not already exist'


//isInside, 尚不存在之fdNew是否位於fdOld之內(含經連結到達者; 依實際位置, R-FS-OVERLAP-01), 於建立上層資料夾之前判定(否則已於fdOld內建出資料夾才失敗)
//  未注入path.resolve、path.dirname、fs.realpathSync任一者無從判定, 取實際位置出錯者亦不判定, 皆為false而由建立上層與renameSync之結果決定; 不拋錯
function isInside(fdOld, fdNew, { fs, path }) {
    try {
        if (!isfun(path.resolve) || !isfun(path.dirname) || !isfun(fs.realpathSync)) {
            return false
        }
        return isOverlap(fdOld, fdNew, { fs, path })
    }
    catch (err) {
        return false
    }
}


/**
 * 後端nodejs重新命名資料夾
 *
 * Windows上，fdNew之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fdNew: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fdNew: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fdNew: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdOld 輸入資料夾原本路徑字串
 * @param {String} fdNew 輸入資料夾更名路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、renameSync(新路徑之上層資料夾不存在時另用mkdirSync，用到時才檢查；選配realpathSync供判定新路徑是否位於fdOld之內)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, renameSync'(不帶輸入值)
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導新路徑之上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)；另提供resolve者供判定新路徑是否位於fdOld之內
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsRenameFolder] can not rename folder'，detail為原錯誤，其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fdOld不是資料夾時error之訊息為'invalid fdOld: must be an existing folder'(code：不存在為'ENOENT'，其他種類為'ENOTDIR')，fdNew已存在時為'invalid fdNew: must not already exist'(code：'EEXIST'；fdNew為既存之受保護路徑〔根、磁碟根、最末段為'.'或'..'等〕者，與為Windows具名管道者〔不取其狀態〕，為同一訊息之說明字串)，惟fdNew為fdOld同一目錄項之另一寫法者(如Windows之只差大小寫：去尾端分隔字元後之最末段字面不同，兩者之lstatSync({ bigint: true })之dev與非0之ino相同)直接改名而回成功；取不到ino者仍為已存在；fdNew尚不存在而位於fdOld之內(以實際位置判定，含經連結到達)者error之訊息為'invalid fdNew: must not be the same as, inside, or contain fdOld'(code：'EINVAL')，先於建立上層資料夾，opt.path未提供resolve與dirname、opt.fs未提供realpathSync，或取實際位置出錯者不做此判定，由改名之結果決定；非Windows上fdNew於'..'之前有一段不存在或為檔案者(如'不存在/../a'，作業系統拒絕整個路徑)，error之訊息為'invalid fdNew: must be a folder or not exist'(code：'ENOENT'、'ENOTDIR')，不建立任何資料夾(依opt.path之sep，未給者不做此判定)；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path、dest等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；新路徑之上層資料夾建立失敗即回傳該錯誤(如EPERM)；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；成功訊息'done: <fdNew>'維持；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsRenameFolder
 *
 */
function fsRenameFolderCore(fdOld, fdNew, opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fdOld, 'fdOld') || chkFsPath(fdNew, 'fdNew')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['fs'])
    let dctx = fsDiagCtx(dep.opt, 'fsRenameFolder', 'rename folder')

    try {

        //fs
        let { fs } = dep

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'renameSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //path, 選配之path物件(平台語意, 上層資料夾與最末段之推導)
        let { path } = fsDepsOpt(opt, ['path'])

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
        let msgName = chkFsWinName(fdNew, 'fdNew', { path }, true)
        if (msgName) {
            return {
                error: msgName,
            }
        }

        //check, fdNew為Windows具名管道者不取其狀態亦不改名(會連上管道並耗用一個連線), 依字面拒收, 先於取fdOld之狀態
        if (rePipe.test(fdNew)) {
            return {
                error: MSG_EXISTS,
            }
        }

        //check, fdOld不是資料夾則視為錯誤(訊息不帶路徑, V20; 代碼依種類, R-FS-STATEERR-01), 讀不到狀態者為原錯誤(R-FS-STATE-01)
        let eOld = entryOf(fdOld, { fs })
        if (eOld.kind !== 'dir') {
            throw wantErr(eOld, 'folder', 'invalid fdOld: must be an existing folder')
        }

        //check, 讀不到fdNew之狀態者拋原錯誤, 不改名(否則既有之檔案會被資料夾取代; R-FS-STATE-01)
        let eNew = entryOf(fdNew, { fs })
        if (eNew.kind === 'unknown') {
            throw eNew.err
        }

        if (eNew.kind !== 'none') {

            //check, fdNew存在則視為錯誤(訊息不帶路徑, V20), 與fdOld為同一目錄項之另一寫法者(如Windows之只差大小寫)除外; 受保護路徑依字面拒收而為說明字串
            if (sameEntryId(fdOld, fdNew, true, { fs, path }) === null) {
                throw isProtectedPath(fdNew) ? MSG_EXISTS : fsStateErr(MSG_EXISTS, 'EEXIST')
            }

        }
        else {

            //check, posix之fdNew於'..'之前有一段不存在或為檔案者, 作業系統到不了, 不可當成尚未建立而先建立該段(R-FS-OVERLAP-01規則6, 同fsRenameFolderSafeCore); 未注入path.sep者不判定
            let code = upCode(fdNew, { fs, path })
            if (code !== null) {
                throw fsStateErr(MSG_RENAME_KIND, code)
            }

            //check, fdNew位於fdOld之內者不建立上層資料夾
            if (isInside(fdOld, fdNew, { fs, path })) {
                throw fsStateErr(MSG_RENAME_OVERLAP, 'EINVAL')
            }

            //createFolderRaw, 依平台推導上層資料夾(R-FS-PARENT-01)並建立, 建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
            createFolderRaw(fsParentDir(fdNew, { path }), fs)

        }

        //renameSync
        fs.renameSync(fdOld, fdNew)

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fdNew
    }
}


export default fsRenameFolderCore
