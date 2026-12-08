import fsParentDir from './_fsParentDir.mjs'
import fsExistsCore from './fsExistsCore.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'


/**
 * 後端nodejs重新命名資料夾
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFolderCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdOld 輸入資料夾原本路徑字串
 * @param {String} fdNew 輸入資料夾更名路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、renameSync(新路徑之上層資料夾不存在時另用mkdirSync，用到時才檢查)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, renameSync'(不帶輸入值)
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導新路徑之上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fdOld不是資料夾時error為說明字串'invalid fdOld: must be an existing folder'，fdNew已存在時為'invalid fdNew: must not already exist'；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path、dest等屬性)；成功訊息'done: <fdNew>'維持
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
        if (!fsIsFolderCore(fdOld, { fs })) {
            return {
                error: 'invalid fdOld: must be an existing folder' //fdOld不是資料夾則視為錯誤(訊息不帶路徑, V20)
            }
        }

        //check
        if (fsExistsCore(fdNew, { fs })) {
            return {
                error: 'invalid fdNew: must not already exist' //fdNew存在則視為錯誤(訊息不帶路徑, V20)
            }
        }

        //fd, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fd = fsParentDir(fdNew, fsDepsOpt(opt, ['path']))

        //check
        if (!fsIsFolderCore(fd, { fs })) {
            fsCreateFolderCore(fd, { fs })
        }

        //renameSync
        fs.renameSync(fdOld, fdNew)

    }
    catch (err) {
        return {
            error: toResultError(err) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    return {
        success: 'done: ' + fdNew
    }
}


export default fsRenameFolderCore
