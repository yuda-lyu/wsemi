import path from 'path'
import fs from 'fs'
import fsRenameFileSafeCore from './fsRenameFileSafeCore.mjs'
import toResultError from './_toResultError.mjs'


/**
 * 後端nodejs重新命名檔案(rename)，占用類錯誤有上限重試，可選擇取代既存之目標檔
 *
 * fpNew已存在時：opt.overwrite非true回傳error說明字串'invalid fpNew: must not already exist'(同fsRenameFile)；opt.overwrite為true時以rename取代既存之一般檔案(取代目錄項：目標原為他檔之硬連結者，其他硬連結維持舊內容)，目標為資料夾、連結或特殊項目者回傳'invalid fpNew: must be a file or not exist'，與fpOld為同一檔者回傳'invalid fpNew: must not be the same file as fpOld'
 *
 * Windows下rename遇占用類錯誤(EPERM、EBUSY、EACCES)時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待)；非占用類錯誤(含跨磁碟之EXDEV)立即停止。重試用盡即回傳error，原檔與目標檔皆不動。不同步拋錯，一律以結果物件回報；固定使用Node內建之fs與path(呼叫端之opt.fs、opt.path被忽略)，細節見fsRenameFileSafeCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpOld 輸入檔案原本路徑非空字串，必須給定，須為既存之一般檔案
 * @param {String} fpNew 輸入檔案更名路徑非空字串，必須給定；上層資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.overwrite=false] 輸入fpNew已存在時是否取代布林值，只有原始布林true才啟用，預設false
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.overwrite為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsRenameFileSafeCore，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息'done: <fpNew>'(同fsRenameFile)；提供鍵error代表錯誤訊息(說明字串或Error物件，不帶輸入值)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsRenameFileSafe'
 *     fsCreateFolder(fdt)
 *     fs.writeFileSync(`${fdt}/a.txt`, 'new', 'utf8')
 *     fs.writeFileSync(`${fdt}/b.txt`, 'old', 'utf8')
 *
 *     let r1 = fsRenameFileSafe(`${fdt}/a.txt`, `${fdt}/b.txt`) //目標已存在且未同意取代
 *     ms.push({ 'exists': r1 })
 *
 *     let r2 = fsRenameFileSafe(`${fdt}/a.txt`, `${fdt}/b.txt`, { overwrite: true })
 *     ms.push({ 'overwrite': r2 })
 *     ms.push({ 'content': fs.readFileSync(`${fdt}/b.txt`, 'utf8') })
 *     ms.push({ 'files': fs.readdirSync(fdt) })
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // => ms [
 * //   { exists: { error: 'invalid fpNew: must not already exist' } },
 * //   { overwrite: { success: 'done: ./_test_fsRenameFileSafe/b.txt' } },
 * //   { content: 'new' },
 * //   { files: [ 'b.txt' ] }
 * // ]
 *
 */
function fsRenameFileSafe(fpOld, fpNew, opt = {}) {
    try {
        return fsRenameFileSafeCore(fpOld, fpNew, { ...opt, fs, path }) //固定使用內建fs與path
    }
    catch (err) {
        //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 轉為結果物件而不同步拋出
        return {
            error: toResultError(err), //Error原樣, 其餘轉字串, 恆為truthy
        }
    }
}


export default fsRenameFileSafe
