import get from 'lodash-es/get.js'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { rePipe, lstatOrFalse, isRedirectDir } from './_fsLink.mjs'


/**
 * 後端nodejs判斷是否為資料夾
 *
 * 只認實體資料夾本身(R-FS-ENTRY-01)：以lstatSync(不跟進連結)之isDirectory()判定，連結(符號連結、junction，含指向資料夾者與懸空連結)、檔案與其他特殊項目(posix之具名管道FIFO、socket、裝置檔)皆回傳false；Windows具名管道路徑不取其狀態，回傳false；lstatSync拋出不存在(ENOENT)或上層不是資料夾(ENOTDIR)者回傳false，拋出其他錯誤者：statSync亦拋錯者回傳false，statSync可取得者照拋lstatSync之錯誤(無法判定型別，同前版)
 *
 * 第二道(R-FS-REALDIR-01)：opt.fs提供realpathSync時(有native者用之)，lstat為資料夾且實際路徑為Windows形式(磁碟代號或UNC起首)者另核對其實際位置之上層等於其上層之實際位置(兩側去尾端分隔字元後比較，UNC分享根下一層之實體資料夾為資料夾)，不等者(Windows之掛載點型目錄連結：junction指向磁碟區GUID路徑者，lstat回報為資料夾而非連結)回傳false；上層相同而實際路徑之最末段與路徑之最末段不同(只不分大小寫，尾端點與空白照字面比較，同Node之fs)者，另以opt.fs.readdirSync列舉上層一次，該名稱之目錄項為連結(指向同一上層資料夾內他項之掛載點型目錄連結)者回傳false，一般資料夾不列舉；實際路徑取不到或列舉拋錯者亦回傳false；路徑最末段為'.'、'..'或為根者，與posix形式之實際路徑(此類連結只在Windows)不做此核對。只判定最末段，路徑中間經過連結者不論；以8.3短名指定之掛載點型目錄連結判不出(列舉只有長名稱)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFolderCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入路徑字串，須為非空字串且不含NUL字元；非字串(含Buffer、Uint8Array、URL、包裝String物件)、空字串、含NUL字元者皆為無效路徑，回傳false(不走到fs，與路徑不存在同為false)
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync，選配realpathSync(供第二道核對，未提供者不核對)與readdirSync(第二道之同層列舉，以{ withFileTypes: true }呼叫，未提供者不做列舉之核對)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'，不帶輸入值)，不回傳false
 * @returns {Boolean} 回傳是否布林值
 * @example
 * need test in nodejs.
 *
 * //see fsIsFolder
 *
 */
function fsIsFolderCore(fd, opt = {}) {

    //check, 無效路徑回false(R-FS-INVALID-PATH-01), 先於fs檢查
    if (chkFsPath(fd, 'fd') !== null) {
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
    if (rePipe.test(fd)) {
        return false
    }

    //lstat, 只認實體資料夾本身
    let s = lstatOrFalse(fd, { fs })
    if (s === false || s.isDirectory() !== true) {
        return false
    }

    //第二道, 實際位於他處者不是實體資料夾(R-FS-REALDIR-01)
    if (isRedirectDir(fd, { fs })) {
        return false
    }

    return true
}


export default fsIsFolderCore
