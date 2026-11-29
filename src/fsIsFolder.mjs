import fs from 'fs'
import fsIsFolderCore from './fsIsFolderCore.mjs'


/**
 * 後端nodejs判斷是否為資料夾
 *
 * 只認實體資料夾本身(R-FS-ENTRY-01、R-FS-REALDIR-01)：連結(含指向資料夾者與懸空連結)、檔案、其他特殊項目(具名管道、socket、裝置檔)，與lstat回報為資料夾而實際位於他處者(Windows之掛載點型目錄連結，含指向同一上層資料夾內他項者)皆回傳false；UNC分享根下一層之實體資料夾為true；詳見fsIsFolderCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入路徑字串
 * @returns {Boolean} 回傳是否布林值
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsIsFolder'
 *
 *     let b1 = fsIsFolder(fdt)
 *     console.log('fsIsFolder(before)', b1)
 *     ms.push({ 'fsIsFolder(before)': b1 })
 *
 *     fsCreateFolder(fdt)
 *
 *     let b2 = fsIsFolder(fdt)
 *     console.log('fsIsFolder(after)', b2)
 *     ms.push({ 'fsIsFolder(after)': b2 })
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsIsFolder(before) false
 * // fsIsFolder(after) true
 * // ms [ { 'fsIsFolder(before)': false }, { 'fsIsFolder(after)': true } ]
 *
 */
function fsIsFolder(fd) {
    return fsIsFolderCore(fd, { fs })
}


export default fsIsFolder
