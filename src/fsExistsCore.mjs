import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { rePipe, isMissing } from './_fsLink.mjs'


/**
 * 後端nodejs判斷路徑是否有項目(檔案、資料夾、連結或其他特殊項目)
 *
 * 以lstatSync(不跟進連結)判定(R-FS-ENTRY-01)：連結本身即為項目，指向已不存在之懸空連結亦回傳true(刪除、建立類函數據此判定「存在而非資料夾或檔案」)；其他特殊項目(posix之具名管道FIFO、socket、裝置檔)亦為true；Windows具名管道路徑(本機以\\.\pipe\或\\?\pipe\起首；遠端之\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…，其以'/'起首之寫法只於Windows)不屬檔案系統之項目，不取其狀態(取狀態即連上管道並耗用一個連線)，回傳false；lstatSync拋出不存在(ENOENT)或上層不是資料夾(ENOTDIR)者回傳false，拋出其他錯誤(無權限等)者改以statSync判定(亦拋錯者false)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsExistsCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串，須為非空字串且不含NUL字元；非字串(含Buffer、Uint8Array、URL、包裝String物件)、空字串、含NUL字元者皆為無效路徑，回傳false(不走到fs，與路徑不存在同為false)
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'，不帶輸入值)，不回傳false(否則存在之路徑會被誤判為不存在)
 * @returns {Boolean} 回傳是否布林值；讀不到狀態(如無權限)者亦為false，故不得只因回傳false而刪除或重建任何項目，須分辨者用fsGetEntryKind(讀不到狀態者回報為錯誤)
 * @example
 * need test in nodejs.
 *
 * //see fsExists
 *
 */
function fsExistsCore(fp, opt = {}) {

    //check, 路徑須為非空字串(非字串之Buffer、URL等雖為Node之fs所收, 依規格視為無效; R-FS-INVALID-PATH-01), 先於fs檢查, 無效路徑回false
    if (chkFsPath(fp, 'fp') !== null) {
        return false
    }

    //fs
    let { fs } = fsDepsOpt(opt, ['fs'])

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01): 不可於下方被當成lstatSync拋錯而回false(存在之路徑會被誤判為不存在)
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //Windows具名管道不取狀態(R-FS-ENTRY-01)
    if (rePipe.test(fp)) {
        return false
    }

    //lstatSync, 不存在(ENOENT)或上層不是資料夾(ENOTDIR)即false; 其他錯誤(無權限等)依statSync: 亦拋錯者false, statSync可取得者true(同前版以statSync判定之結果, 其後之型別判定再回報lstatSync之錯誤)
    try {
        fs.lstatSync(fp)
        return true
    }
    catch (err) {
        if (isMissing(err)) {
            return false
        }
    }
    try {
        fs.statSync(fp)
        return true
    }
    catch (err) {
        return false
    }
}


export default fsExistsCore
