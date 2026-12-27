import fs from 'fs'
import { isFolderWith } from './fsIsFolderCore.mjs'


/**
 * 後端nodejs判斷是否為資料夾
 *
 * 只認實體資料夾本身(R-FS-ENTRY-01、R-FS-REALDIR-01)：連結(含指向資料夾者與懸空連結)、檔案、其他特殊項目(具名管道、socket、裝置檔)，與lstat回報為資料夾而實際位於他處者(Windows之掛載點型目錄連結，含指向同一上層資料夾內他項者)皆回傳false；UNC分享根下一層之實體資料夾為true；opt.followLink為true時改為跟進連結判定(連結所指為資料夾者為true)；任何狀態錯誤皆回傳false、不拋錯；詳見fsIsFolderCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，固定使用內建fs(不讀opt.fs)，預設{}
 * @param {Boolean} [opt.followLink=false] 輸入是否跟進連結判定布林值，true時以statSync判定(指向資料夾之連結含junction為true，懸空連結與任何錯誤為false)，非預期之輸入視為未給，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否布林值；讀不到狀態(如無權限)者亦為false，故不得只因回傳false而刪除或重建任何項目，須分辨者用fsGetEntryKind(讀不到狀態者回報為錯誤)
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
function fsIsFolder(fd, opt = {}) {
    return isFolderWith(fd, opt, fs)
}


export default fsIsFolder
