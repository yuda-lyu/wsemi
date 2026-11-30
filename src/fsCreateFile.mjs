import fs from 'fs'
import fsCreateFileCore from './fsCreateFileCore.mjs'
import toResultError from './_toResultError.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs建立檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Buffer|TypedArray|DataView|String} [data=''] 輸入檔案內容資料，預設''；未給(undefined)或null視為未給而取預設''；其餘非字串、非Buffer、TypedArray、DataView者(數字、布林、物件、陣列、函數、包裝String等)為無效，回傳error為說明字串'invalid data: must be a string, Buffer, TypedArray or DataView'(不帶輸入值)，於建立上層資料夾與寫檔之前判定
 * @param {Object} [opt={}] 輸入寫入設定物件，只讀取其encoding鍵；非物件(含編碼字串簡寫，如'utf8')不被採用，編碼為預設'utf8'，預設{}
 * @param {String} [opt.encoding='utf8'] 輸入編碼字串，預設'utf8'
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fp: must be a file path'；路徑已存在時(含判定之後、建立之前被他方建立者，以排他方式建立)回傳error說明字串'invalid fp: must not already exist'，不寫入(細節見fsCreateFileCore)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsCreateFile'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsCreateFile(before)', b1)
 *     ms.push({ 'fsCreateFile(before)': b1 })
 *
 *     let b2 = fsCreateFile(fp, 'abc', { encoding: 'utf8' })
 *     console.log('fsCreateFile', b2)
 *     ms.push({ 'fsCreateFile': b2 })
 *
 *     let b3 = fsIsFile(fp)
 *     console.log('fsCreateFile(after)', b3)
 *     ms.push({ 'fsCreateFile(after)': b3 })
 *
 *     let c = fs.readFileSync(fp, 'utf8')
 *     console.log('readFileSync', c)
 *     ms.push({ 'readFileSync': c })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsCreateFile(before) false
 * // fsCreateFile { success: 'done: ./_test_fsCreateFile/abc/t1.txt' }
 * // fsCreateFile(after) true
 * // readFileSync abc
 * // ms [
 * //   { 'fsCreateFile(before)': false },
 * //   { fsCreateFile: { success: 'done: ./_test_fsCreateFile/abc/t1.txt' } },
 * //   { 'fsCreateFile(after)': true },
 * //   { readFileSync: 'abc' }
 * // ]
 *
 */
function fsCreateFile(fp, data, opt = {}) {
    try {
        return fsCreateFileCore(fp, data, mergeInject({ fs }, opt)) //opt.fs給undefined視為未給取Node內建fs(V5)
    }
    catch (err) {
        return {
            error: toResultError(err) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 轉為結果物件而不同步拋出; Error原樣, 其餘轉字串, 恆為truthy
        }
    }
}


export default fsCreateFile
