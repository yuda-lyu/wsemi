import fsExistsCore from './fsExistsCore.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import getOptReader from './getOptReader.mjs'


/**
 * 後端nodejs建立資料夾
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFolderCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、mkdirSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync'(不帶輸入值)
 * @param {Boolean} [opt.followLink=false] 輸入既有之連結是否跟進判定布林值，true時路徑為指向資料夾之連結(符號連結、junction)者視為資料夾已存在(回傳success為'input folder is already exists: <fd>'，不建立)，判定同fsIsFolderCore之opt.followLink；須為原始布林，非預期之輸入(含'true'、1、包裝物件)視為未給(取預設false)，預設false(連結一律為error)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑已存在但不是資料夾(檔案或連結；opt.followLink為true者指向資料夾之連結除外)時error為說明字串'invalid fd: must be a folder or not exist'；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)；成功訊息('done: <fd>'、資料夾已存在之'input folder is already exists: <fd>')維持
 * @example
 * need test in nodejs.
 *
 * //see fsCreateFolder
 *
 */
function fsCreateFolderCore(fd, opt = {}) {
    return createFolderWith(fd, opt, null)
}


//createFolderWith, fsCreateFolderCore與對外fsCreateFolder共用之單一實作: fsFixed為對外函數固定之內建fs(不讀opt.fs), Core為null(取opt.fs)
function createFolderWith(fd, opt, fsFixed) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fd, 'fd')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    try {

        //fs, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let fs = fsFixed !== null ? fsFixed : fsDepsOpt(opt, ['fs']).fs

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //followLink(排程第917項, dp916回饋#12; K3寬鬆: 非預期視為未給; 只讀一般物件之自有屬性, 不拋錯)
        let rd = getOptReader('wsemi fsCreateFolder', opt, { keys: ['followLink'] })
        let followLink = rd('followLink', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

        //check, 需先判斷; 前置檢查置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯; followLink為true者指向資料夾之連結亦視為已存在
        if (fsIsFolderCore(fd, { fs, followLink })) {
            return {
                success: 'input folder is already exists: ' + fd //若資料夾存在則視為成功, 故需先判斷
            }
        }

        //check
        if (fsExistsCore(fd, { fs })) {
            return {
                error: 'invalid fd: must be a folder or not exist' //若存在但又不是資料夾, 可能是檔案或符號連結, 則一律視為錯誤(訊息不帶路徑, V20)
            }
        }

        //mkdirSync
        fs.mkdirSync(fd, { recursive: true }) //不存在則自動建立

    }
    catch (err) {
        return {
            error: toResultError(err) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    return {
        success: 'done: ' + fd
    }
}


export { createFolderWith }
export default fsCreateFolderCore
