import fs from 'fs'
import fsDeleteFileCore from './fsDeleteFileCore.mjs'


/**
 * 後端nodejs刪除檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等，見fsDeleteFileCore)與以分隔字元('/'或'\')結尾之路徑不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否)，不刪除
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsDeleteFile'
 *
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 'abc.txt'
 *     let fp = `${fdt}/${fn}`
 *
 *     fsCreateFile(fp, 'abc', { encoding: 'utf8' })
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsDeleteFile(before)', b1)
 *     ms.push({ 'fsDeleteFile(before)': b1 })
 *
 *     fsDeleteFile(fp)
 *
 *     let b2 = fsIsFile(fp)
 *     console.log('fsDeleteFile(after)', b2)
 *     ms.push({ 'fsDeleteFile(after)': b2 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsDeleteFile(before) true
 * // fsDeleteFile(after) false
 * // ms [ { 'fsDeleteFile(before)': true }, { 'fsDeleteFile(after)': false } ]
 *
 */
function fsDeleteFile(fp) {
    return fsDeleteFileCore(fp, { fs })
}


export default fsDeleteFile
