import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import { rePipe, lstatOrFalse, statOrFalse, isRedirectDir } from './_fsLink.mjs'


/**
 * 後端nodejs判斷是否為資料夾
 *
 * 只認實體資料夾本身(R-FS-ENTRY-01)：以lstatSync(不跟進連結)之isDirectory()判定，連結(符號連結、junction，含指向資料夾者與懸空連結)、檔案與其他特殊項目(posix之具名管道FIFO、socket、裝置檔)皆回傳false；Windows具名管道路徑不取其狀態，回傳false；lstatSync拋出任何錯誤(不存在ENOENT、上層不是資料夾ENOTDIR、無權限等)皆回傳false，不拋錯(排程第917項：原於lstatSync拋出不存在以外之錯誤而statSync可取得時照拋lstatSync之錯誤，其訊息帶路徑)；注入之opt.fs所回之狀態不合(非物件、isDirectory非函數或拋錯)者亦回傳false
 *
 * opt.followLink為true時改以statSync(跟進連結)之isDirectory()判定：指向資料夾之連結(符號連結、junction、掛載點型目錄連結)為true，懸空連結為false，statSync拋出任何錯誤皆回傳false，且不做下述第二道核對；Windows具名管道照樣不取狀態回傳false
 *
 * 第二道(R-FS-REALDIR-01)：opt.fs提供realpathSync時(有native者用之)，lstat為資料夾且實際路徑為Windows形式(磁碟代號或UNC起首)者另核對其實際位置之上層等於其上層之實際位置(兩側去尾端分隔字元後比較，UNC分享根下一層之實體資料夾為資料夾)，不等者(Windows之掛載點型目錄連結：junction指向磁碟區GUID路徑者，lstat回報為資料夾而非連結)回傳false；上層相同而實際路徑之最末段與路徑之最末段不同(只不分大小寫，尾端點與空白照字面比較，同Node之fs)者，另以opt.fs.readdirSync列舉上層一次，該名稱之目錄項為連結(指向同一上層資料夾內他項之掛載點型目錄連結)者回傳false，一般資料夾不列舉；實際路徑取不到或列舉拋錯者亦回傳false；路徑最末段為'.'、'..'或為根者，與posix形式之實際路徑(此類連結只在Windows)不做此核對。只判定最末段，路徑中間經過連結者不論；以8.3短名指定之掛載點型目錄連結判不出(列舉只有長名稱)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入路徑字串，須為非空字串且不含NUL字元；非字串(含Buffer、Uint8Array、URL、包裝String物件)、空字串、含NUL字元者皆為無效路徑，回傳false(不走到fs，與路徑不存在同為false)
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync，選配realpathSync(供第二道核對，未提供者不核對)與readdirSync(第二道之同層列舉，以{ withFileTypes: true }呼叫，未提供者不做列舉之核對)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'，不帶輸入值)，不回傳false
 * @param {Boolean} [opt.followLink=false] 輸入是否跟進連結判定布林值，true時以statSync判定(連結所指為資料夾者為true)，須為原始布林，非預期之輸入(含'true'、1、包裝物件)視為未給(取預設false)，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否布林值；讀不到狀態(如無權限)者亦為false，故不得只因回傳false而刪除或重建任何項目，須分辨者用fsGetEntryKind(讀不到狀態者回報為錯誤)
 * @example
 * need test in nodejs.
 *
 * //see fsIsFolder
 *
 */
function fsIsFolderCore(fd, opt = {}) {
    return isFolderWith(fd, opt, null)
}


//isFolderWith, fsIsFolderCore與對外fsIsFolder共用之單一實作: fsFixed為對外函數固定之內建fs(不讀opt.fs), Core為null(取opt.fs)
function isFolderWith(fd, opt, fsFixed) {

    //check, 無效路徑回false(R-FS-INVALID-PATH-01), 先於fs檢查
    if (chkFsPath(fd, 'fd') !== null) {
        return false
    }

    //fs
    let fs = fsFixed !== null ? fsFixed : fsDepsOpt(opt, ['fs']).fs

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //followLink(排程第917項B-1; K3寬鬆: 非預期視為未給, 不拋錯; 只讀一般物件之自有屬性)
    let rd = getOptReader('wsemi fsIsFolder', opt, { keys: ['followLink'] })
    let followLink = rd('followLink', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //Windows具名管道不取狀態(R-FS-ENTRY-01)
    if (rePipe.test(fd)) {
        return false
    }

    //followLink, 跟進連結(stat)判定, 任何錯誤皆false, 不做第二道核對
    //  注入之fs所回之狀態不合(非物件、isDirectory之讀取拋錯)者亦為false, 不拋錯(排程第917項外審)
    if (followLink) {
        let t = statOrFalse(fd, { fs })
        try {
            return t !== false && t.isDirectory() === true
        }
        catch (err) {
            return false
        }
    }

    //lstat, 只認實體資料夾本身; 任何錯誤皆false
    let s = lstatOrFalse(fd, { fs })
    try {
        if (s === false || s.isDirectory() !== true) {
            return false
        }
    }
    catch (err) {
        return false
    }

    //第二道, 實際位於他處者不是實體資料夾(R-FS-REALDIR-01)
    if (isRedirectDir(fd, { fs })) {
        return false
    }

    return true
}


export { isFolderWith }
export default fsIsFolderCore
