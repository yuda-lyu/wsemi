import fs from 'fs'
import path from 'path'
import { sameFileWith } from './fsIsSameFileCore.mjs'


/**
 * 後端nodejs判斷兩路徑是否指向同一個實體檔案，供寫入前確認「寫fpB是否會毀fpA」
 *
 * 經path.resolve後字串相同者為true；否則以{ bigint: true }之dev與ino比對(預設跟進連結)，涵蓋大小寫不同、相對或絕對路徑、8.3短名、UNC管理分享(\\localhost\C$\…)、\\?\前綴、經junction之資料夾與硬連結；任一不存在為false(兩者皆不存在而須依位置比對者給opt.missingByPath)；Windows具名管道不取狀態為false；無法判定(檔案系統不提供ino、無權限等錯誤)回傳opt.whenUnknown；判定本身不拋錯、不回顯路徑；詳見fsIsSameFileCore
 * opt.followLink預設為true(比對連結所指之檔，寫檔會跟進連結)，與fsIsFile、fsIsFolder之opt.followLink(預設false)不同
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsSameFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpA 輸入第一個路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {String} fpB 輸入第二個路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，固定使用內建fs與path(不讀opt.fs、opt.path)，預設{}
 * @param {Boolean} [opt.followLink=true] 輸入是否跟進連結比對布林值，true比對連結所指之檔，false比對連結本身(供自行處理連結者)，非預期之輸入視為未給，預設true
 * @param {Boolean} [opt.whenUnknown=false] 輸入無法判定時之回傳布林值，需「判不出即拒」者給true，非預期之輸入視為未給，預設false
 * @param {Boolean} [opt.missingByPath=false] 輸入兩路徑皆尚不存在時是否依位置判定布林值，true者最近之既存上層為同一資料夾且其下各段名稱相同(Windows不分大小寫)即為true，供比對兩個尚未建立之輸出；一存在而另一不存在者仍為false；給了而非布林者同步拋出Error('invalid opt.missingByPath: must be a boolean')，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink、opt.whenUnknown為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否為同一檔布林值
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsIsSameFile'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fpA = `${fdt}/a.txt`
 *     fsCreateFile(fpA, 'abc', { encoding: 'utf8' })
 *
 *     let b1 = fsIsSameFile(fpA, `${fdt}/./a.txt`)
 *     console.log('same path', b1)
 *     ms.push({ 'same path': b1 })
 *
 *     let b2 = fsIsSameFile(fpA, `${fdt}/b.txt`)
 *     console.log('not exist', b2)
 *     ms.push({ 'not exist': b2 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // same path true
 * // not exist false
 * // ms [ { 'same path': true }, { 'not exist': false } ]
 *
 */
function fsIsSameFile(fpA, fpB, opt = {}) {
    return sameFileWith(fpA, fpB, opt, { fs, path })
}


export default fsIsSameFile
