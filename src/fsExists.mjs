import fs from 'fs'
import fsExistsCore from './fsExistsCore.mjs'


/**
 * 後端nodejs判斷路徑是否有項目(檔案、資料夾、連結或其他特殊項目)
 *
 * 以lstat(不跟進連結)判定(R-FS-ENTRY-01)：連結本身即為項目，指向已不存在之懸空連結亦回傳true；Windows具名管道路徑不取其狀態而回傳false；詳見fsExistsCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsExists.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @returns {Boolean} 回傳是否布林值；讀不到狀態(如無權限)者亦為false，故不得只因回傳false而刪除或重建任何項目，須分辨者用fsGetEntryKind(讀不到狀態者回報為錯誤)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsExists'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn
 *     let fp
 *
 *     fn = 't1.txt'
 *     fp = `${fdt}/${fn}`
 *
 *     let b1 = fsExists(fp)
 *     console.log('fsExists file(before)', b1)
 *     ms.push({ 'fsExists file(before)': b1 })
 *
 *     fsCreateFile(fp, 'abc', { encoding: 'utf8' })
 *
 *     let b2 = fsExists(fp)
 *     console.log('fsExists file(after)', b2)
 *     ms.push({ 'fsExists file(after)': b2 })
 *
 *     fn = 't2'
 *     fp = `${fdt}/${fn}`
 *
 *     let b3 = fsExists(fp)
 *     console.log('fsExists folder(before)', b3)
 *     ms.push({ 'fsExists folder(before)': b3 })
 *
 *     fsCreateFolder(fp)
 *
 *     let b4 = fsExists(fp)
 *     console.log('fsExists folder(after)', b4)
 *     ms.push({ 'fsExists folder(after)': b4 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsExists file(before) false
 * // fsExists file(after) true
 * // fsExists folder(before) false
 * // fsExists folder(after) true
 * // ms [
 * //   { 'fsExists file(before)': false },
 * //   { 'fsExists file(after)': true },
 * //   { 'fsExists folder(before)': false },
 * //   { 'fsExists folder(after)': true }
 * // ]
 *
 */
function fsExists(fp) {
    return fsExistsCore(fp, { fs })
}


export default fsExists
