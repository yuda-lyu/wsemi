import fsParentDir from './_fsParentDir.mjs'
import fsExistsCore from './fsExistsCore.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'
import { sameEntryId } from './_fsSafe.mjs'


/**
 * 後端nodejs重新命名檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFileCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpOld 輸入檔案原本路徑字串
 * @param {String} fpNew 輸入檔案更名路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、renameSync(新路徑之上層資料夾不存在時另用mkdirSync，用到時才檢查)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, renameSync'(不帶輸入值)
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導新路徑之上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsRenameFile] can not rename file'，detail為原錯誤，其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fpOld、fpNew須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fpOld: must be a file path'或'invalid fpNew: must be a file path'(依fpOld、fpNew序；不依存在與否)，於路徑之有效性檢查之後、讀取opt與建立上層資料夾之前判定；fpOld不是檔案時error為說明字串'invalid fpOld: must be an existing file'，fpNew已存在時為'invalid fpNew: must not already exist'，惟fpNew為fpOld同一目錄項之另一寫法者(如Windows之只差大小寫：最末段字面不同，兩者之lstatSync({ bigint: true })之dev與非0之ino相同，且硬連結數為1)直接改名而回成功；硬連結數大於1或取不到ino者分不出是否為另一名稱，仍為已存在；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path、dest等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；新路徑之上層資料夾建立失敗即回傳該錯誤(如EPERM；上層為檔案者EEXIST)；成功訊息'done: <fpNew>'維持
 * @example
 * need test in nodejs.
 *
 * //see fsRenameFile
 *
 */
function fsRenameFileCore(fpOld, fpNew, opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpOld, 'fpOld') || chkFsPath(fpNew, 'fpNew')

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 於全部路徑之有效性檢查之後、讀取opt與任何查詢之前(Windows之lstat與rename把'a.txt/'當成a.txt; 原fpNew以分隔字元結尾者先建上層資料夾才失敗)
    if (!msgPath && isProtectedFilePath(fpOld)) {
        msgPath = 'invalid fpOld: must be a file path'
    }
    if (!msgPath && isProtectedFilePath(fpNew)) {
        msgPath = 'invalid fpNew: must be a file path'
    }
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['fs'])
    let dctx = fsDiagCtx(dep.opt, 'fsRenameFile', 'rename file')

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

        //check, 前置檢查置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯
        if (!fsIsFileCore(fpOld, { fs })) {
            return {
                error: 'invalid fpOld: must be an existing file' //fpOld不是檔案則視為錯誤(訊息不帶路徑, V20)
            }
        }

        //path, 選配之path物件(上層資料夾與最末段之推導)
        let { path } = fsDepsOpt(opt, ['path'])

        //check, fpNew存在則視為錯誤(訊息不帶路徑, V20), 與fpOld為同一目錄項之另一寫法者(如Windows之只差大小寫)除外
        if (fsExistsCore(fpNew, { fs })) {
            if (sameEntryId(fpOld, fpNew, false, { fs, path }) === null) {
                return {
                    error: 'invalid fpNew: must not already exist'
                }
            }
        }
        else {

            //createFolderRaw, 依平台推導上層資料夾(R-FS-PARENT-01)並建立, 建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
            createFolderRaw(fsParentDir(fpNew, { path }), fs)

        }

        //renameSync
        fs.renameSync(fpOld, fpNew)

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fpNew
    }
}


export default fsRenameFileCore
