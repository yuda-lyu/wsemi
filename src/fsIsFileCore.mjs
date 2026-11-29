import get from 'lodash-es/get.js'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { rePipe, lstatOrFalse } from './_fsLink.mjs'


/**
 * 後端nodejs判斷是否為檔案
 *
 * 只認一般檔案本身(R-FS-ENTRY-01)：以lstatSync(不跟進連結)之isFile()判定，連結(含指向檔案者與懸空連結)、資料夾與其他特殊項目(posix之具名管道FIFO、socket、裝置檔)皆回傳false；Windows具名管道路徑(以\\.\pipe\或\\?\pipe\起首)不取其狀態(取狀態即連上管道並耗用一個連線，且回報為檔案)，回傳false；lstatSync拋出不存在(ENOENT)或上層不是資料夾(ENOTDIR)者回傳false，拋出其他錯誤者：statSync亦拋錯者回傳false，statSync可取得者照拋lstatSync之錯誤(無法判定型別，同前版)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFileCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串，須為非空字串且不含NUL字元；非字串(含Buffer、Uint8Array、URL、包裝String物件)、空字串、含NUL字元者皆為無效路徑，回傳false(不走到fs，與路徑不存在同為false)
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'，不帶輸入值)，不回傳false
 * @returns {Boolean} 回傳是否布林值
 * @example
 * need test in nodejs.
 *
 * //see fsIsFile
 *
 */
function fsIsFileCore(fp, opt = {}) {

    //check, 無效路徑回false(R-FS-INVALID-PATH-01), 先於fs檢查
    if (chkFsPath(fp, 'fp') !== null) {
        return false
    }

    //fs
    let fs = get(opt, 'fs')

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //Windows具名管道不取狀態(R-FS-ENTRY-01)
    if (rePipe.test(fp)) {
        return false
    }

    //lstat, 只認一般檔案本身
    let s = lstatOrFalse(fp, { fs })
    if (s === false) {
        return false
    }

    return s.isFile() === true
}


export default fsIsFileCore
