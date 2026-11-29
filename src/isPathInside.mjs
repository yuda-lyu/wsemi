import path from 'path'
import get from 'lodash-es/get.js'
import chkFsPath from './_chkFsPath.mjs'
import isPathInsideCore from './_isPathInside.mjs'


/**
 * 後端nodejs判斷路徑是否嚴格位於基準資料夾內(不含基準資料夾本身)
 *
 * 以path.relative自基準資料夾起算分段判定(不以字串前綴比對)：結果為空字串(同一路徑)、'..'、以'..'加path.sep起首(上層或他處)，或為絕對路徑(Windows之另一磁碟機、UNC)皆為false；只有名稱以'..'起首者(如'..a'、'...')仍在其內。相對路徑依執行行程之工作目錄解析。只判斷路徑字串，不存取檔案系統：不解析符號連結、junction、8.3短名，亦不檢查是否存在
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isPathInside.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdBase 輸入基準資料夾路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {String} fp 輸入欲判斷之路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} [opt.path] 輸入path實作，可給path.win32或path.posix以指定平台語意，須提供relative、isAbsolute函數與非空字串sep；未給或不合者使用執行平台之path(判斷函數不拋錯)
 * @returns {Boolean} 回傳判斷布林值
 * @example
 * need test in nodejs.
 *
 * import path from 'path'
 *
 * console.log(isPathInside('C:\\base', 'C:\\base\\a.txt', { path: path.win32 }))
 * // => true
 *
 * console.log(isPathInside('C:\\base', 'C:\\base', { path: path.win32 }))
 * // => false
 *
 * console.log(isPathInside('C:\\base', 'C:\\base\\..a', { path: path.win32 }))
 * // => true
 *
 * console.log(isPathInside('C:\\base', 'C:\\base\\..\\x', { path: path.win32 }))
 * // => false
 *
 * console.log(isPathInside('C:\\base', 'D:\\base\\a', { path: path.win32 }))
 * // => false
 *
 * console.log(isPathInside('/base', '/base/sub/a', { path: path.posix }))
 * // => true
 *
 * console.log(isPathInside('/base', '/base2/a', { path: path.posix }))
 * // => false
 *
 */
function isPathInside(fdBase, fp, opt = {}) {

    //check, 路徑須為非空字串且不含NUL(R-FS-INVALID-PATH-01), 無效即false
    if (chkFsPath(fdBase, 'fdBase') !== null || chkFsPath(fp, 'fp') !== null) {
        return false
    }

    //pm, 注入之path須提供relative、isAbsolute與非空字串sep, 不合或讀取拋錯者用執行平台之path
    let pm = path
    try {
        let p = get(opt, 'path')
        if (p && typeof p.relative === 'function' && typeof p.isAbsolute === 'function' && typeof p.sep === 'string' && p.sep !== '') {
            pm = p
        }
    }
    catch (err) {}

    //isPathInsideCore, 注入之path拋錯者無法證明在其內, 回false
    try {
        return isPathInsideCore(fdBase, fp, { path: pm })
    }
    catch (err) {
        return false
    }
}


export default isPathInside
