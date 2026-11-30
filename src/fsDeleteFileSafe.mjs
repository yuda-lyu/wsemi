import path from 'path'
import fs from 'fs'
import fsDeleteFileSafeCore from './fsDeleteFileSafeCore.mjs'
import toResultError from './_toResultError.mjs'


/**
 * 後端nodejs刪除檔案，占用類錯誤有上限重試(同步)
 *
 * Windows下檔案被他行程開著(持有者未共用刪除)時unlinkSync暫時失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒)；重試用盡即回傳error。標的不存在者回傳成功並帶absent為true；標的不是一般檔案(資料夾、連結等)、受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等)或以分隔字元結尾者回傳error說明字串'invalid fp: must be a file or not exist'，不刪除。不同步拋錯，一律以結果物件回報；固定使用Node內建之fs與path(呼叫端之opt.fs、opt.path被忽略；要注入fs請用fsDeleteFileSafeCore)，細節與已知限制見fsDeleteFileSafeCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入欲刪除檔案路徑非空字串，必須給定
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.retries=3] 輸入遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsDeleteFileSafeCore，預設null
 * @returns {Object} 回傳結果物件(同步)，提供鍵success代表成功訊息('done: <fp>'，標的不存在為'file does not exist: <fp>'並另帶absent為true)；提供鍵error代表錯誤訊息(說明字串或Error物件，不帶輸入值)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsDeleteFileSafe'
 *     fsCreateFolder(fdt)
 *     fs.writeFileSync(`${fdt}/a.txt`, 'a', 'utf8')
 *
 *     let r1 = fsDeleteFileSafe(`${fdt}/a.txt`)
 *     ms.push({ 'delete': r1 })
 *     ms.push({ 'exists': fs.existsSync(`${fdt}/a.txt`) })
 *
 *     let r2 = fsDeleteFileSafe(`${fdt}/a.txt`) //已不存在
 *     ms.push({ 'again': r2 })
 *
 *     let r3 = fsDeleteFileSafe(fdt) //標的為資料夾
 *     ms.push({ 'folder': r3 })
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // => ms [
 * //   { delete: { success: 'done: ./_test_fsDeleteFileSafe/a.txt' } },
 * //   { exists: false },
 * //   { again: { success: 'file does not exist: ./_test_fsDeleteFileSafe/a.txt', absent: true } },
 * //   { folder: { error: 'invalid fp: must be a file or not exist' } }
 * // ]
 *
 */
function fsDeleteFileSafe(fp, opt = {}) {
    try {
        return fsDeleteFileSafeCore(fp, { ...opt, fs, path }) //固定使用內建fs與path
    }
    catch (err) {
        //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 轉為結果物件而不同步拋出
        return {
            error: toResultError(err), //Error原樣, 其餘轉字串, 恆為truthy
        }
    }
}


export default fsDeleteFileSafe
