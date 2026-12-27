import fs from 'fs'
import { isFileWith } from './fsIsFileCore.mjs'


/**
 * 後端nodejs判斷是否為檔案
 *
 * 只認一般檔案本身(R-FS-ENTRY-01)：連結(含懸空連結)、資料夾與其他特殊項目(具名管道、socket、裝置檔)皆回傳false；opt.followLink為true時改為跟進連結判定(連結所指為一般檔案者為true)；opt.minSize為檔案大小下限；任何狀態錯誤皆回傳false、不拋錯；詳見fsIsFileCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，固定使用內建fs(不讀opt.fs)，預設{}
 * @param {Boolean} [opt.followLink=false] 輸入是否跟進連結判定布林值，true時以statSync判定(指向一般檔案之連結為true，懸空連結與任何錯誤為false)，非預期之輸入視為未給，預設false
 * @param {Integer} [opt.minSize=null] 輸入檔案大小之下限(位元組)非負整數(數字字串亦可)，小於之者回傳false，非預期之輸入視為未給(不限大小)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink、opt.minSize為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否布林值；讀不到狀態(如無權限)者亦為false，故不得只因回傳false而刪除或重建任何項目，須分辨者用fsGetEntryKind(讀不到狀態者回報為錯誤)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsIsFile'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/${fn}`
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsIsFile(before)', b1)
 *     ms.push({ 'fsIsFile(before)': b1 })
 *
 *     fsCreateFile(fp, 'abc', { encoding: 'utf8' })
 *
 *     let b2 = fsIsFile(fp)
 *     console.log('fsIsFile(after)', b2)
 *     ms.push({ 'fsIsFile(after)': b2 })
 *
 *     fsDeleteFile(fdt)
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsIsFile(before) false
 * // fsIsFile(after) true
 * // ms [ { 'fsIsFile(before)': false }, { 'fsIsFile(after)': true } ]
 *
 */
function fsIsFile(fp, opt = {}) {
    return isFileWith(fp, opt, fs)
}


export default fsIsFile
