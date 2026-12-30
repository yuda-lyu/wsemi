import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import { rePipe, lstatOrFalse, statOrFalse } from './_fsLink.mjs'


/**
 * 後端nodejs判斷是否為檔案
 *
 * 只認一般檔案本身(R-FS-ENTRY-01)：以lstatSync(不跟進連結)之isFile()判定，連結(含指向檔案者與懸空連結)、資料夾與其他特殊項目(posix之具名管道FIFO、socket、裝置檔)皆回傳false；Windows具名管道路徑(本機以\\.\pipe\或\\?\pipe\起首；遠端之\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…，其以'/'起首之寫法只於Windows)不取其狀態(取狀態即連上管道並耗用一個連線，且回報為檔案)，回傳false；lstatSync拋出任何錯誤(不存在ENOENT、上層不是資料夾ENOTDIR、無權限等)皆回傳false，不拋錯(排程第917項：原於lstatSync拋出不存在以外之錯誤而statSync可取得時照拋lstatSync之錯誤，其訊息帶路徑)；注入之opt.fs所回之狀態不合(非物件、isFile非函數或拋錯、opt.minSize所讀之size拋錯)者亦回傳false
 *
 * opt.followLink為true時改以statSync(跟進連結)之isFile()判定：指向一般檔案之連結(含經中間連結者)為true，懸空連結為false，statSync拋出任何錯誤皆回傳false；Windows具名管道照樣不取狀態回傳false
 *
 * opt.minSize為非負整數時另須檔案大小(位元組，followLink為true者為所指之檔之大小)不小於之，否則回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串，須為非空字串且不含NUL字元；非字串(含Buffer、Uint8Array、URL、包裝String物件)、空字串、含NUL字元者皆為無效路徑，回傳false(不走到fs，與路徑不存在同為false)
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'，不帶輸入值)，不回傳false
 * @param {Boolean} [opt.followLink=false] 輸入是否跟進連結判定布林值，true時以statSync判定(連結所指為一般檔案者為true)，須為原始布林，非預期之輸入(含'true'、1、包裝物件)視為未給(取預設false)，預設false
 * @param {Integer} [opt.minSize=null] 輸入檔案大小之下限(位元組)非負整數(數字字串亦可)，檔案大小小於之者回傳false，非預期之輸入(負數、非整數、非數字)視為未給(不限大小)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink、opt.minSize為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否布林值；讀不到狀態(如無權限)者亦為false，故不得只因回傳false而刪除或重建任何項目，須分辨者用fsGetEntryKind(讀不到狀態者回報為錯誤)
 * @example
 * need test in nodejs.
 *
 * //see fsIsFile
 *
 */
function fsIsFileCore(fp, opt = {}) {
    return isFileWith(fp, opt, null)
}


//isFileWith, fsIsFileCore與對外fsIsFile共用之單一實作: fsFixed為對外函數固定之內建fs(不讀opt.fs), Core為null(取opt.fs)
function isFileWith(fp, opt, fsFixed) {

    //check, 無效路徑回false(R-FS-INVALID-PATH-01), 先於fs檢查
    if (chkFsPath(fp, 'fp') !== null) {
        return false
    }

    //fs
    let fs = fsFixed !== null ? fsFixed : fsDepsOpt(opt, ['fs']).fs

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //followLink, minSize(排程第917項B-1; K3寬鬆: 非預期視為未給, 不拋錯; 只讀一般物件之自有屬性)
    let rd = getOptReader('wsemi fsIsFile', opt, { keys: ['followLink', 'minSize'] })
    let followLink = rd('followLink', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true
    let minSize = rd.int('minSize', null, { min: 0 }, 'a non-negative integer')

    //Windows具名管道不取狀態(R-FS-ENTRY-01)
    if (rePipe.test(fp)) {
        return false
    }

    //狀態, 預設只認一般檔案本身(lstat), followLink為true者跟進連結(stat); 任何錯誤皆false
    let s = followLink ? statOrFalse(fp, { fs }) : lstatOrFalse(fp, { fs })

    //種類與大小(minSize為下限): 注入之fs所回之狀態不合(非物件、isFile或size之讀取拋錯)者亦為false, 不拋錯(任何錯誤皆false; 排程第917項外審)
    try {
        if (s === false || s.isFile() !== true) {
            return false
        }
        if (minSize !== null && !(s.size >= minSize)) {
            return false
        }
    }
    catch (err) {
        return false
    }

    return true
}


export { isFileWith }
export default fsIsFileCore
