import fsParentDir from './_fsParentDir.mjs'
import fsExistsCore from './fsExistsCore.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'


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
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fpOld、fpNew須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fpOld: must be a file path'或'invalid fpNew: must be a file path'(依fpOld、fpNew序；不依存在與否)，於路徑之有效性檢查之後、讀取opt與建立上層資料夾之前判定；fpOld不是檔案時error為說明字串'invalid fpOld: must be an existing file'，fpNew已存在時為'invalid fpNew: must not already exist'；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path、dest等屬性)；成功訊息'done: <fpNew>'維持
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

    try {

        //fs, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let { fs } = fsDepsOpt(opt, ['fs'])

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

        //check
        if (fsExistsCore(fpNew, { fs })) {
            return {
                error: 'invalid fpNew: must not already exist' //fpNew存在則視為錯誤(訊息不帶路徑, V20)
            }
        }

        //fd, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fd = fsParentDir(fpNew, fsDepsOpt(opt, ['path']))

        //check
        if (!fsIsFolderCore(fd, { fs })) {
            fsCreateFolderCore(fd, { fs })
        }

        //renameSync
        fs.renameSync(fpOld, fpNew)

    }
    catch (err) {
        return {
            error: toResultError(err) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    return {
        success: 'done: ' + fpNew
    }
}


export default fsRenameFileCore
