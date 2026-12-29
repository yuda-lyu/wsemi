import fs from 'fs'
import path from 'path'
import { pathOverlapWith } from './fsIsPathOverlapCore.mjs'


/**
 * 後端nodejs判斷一組路徑中是否有任兩個指向同一位置或互相包含，依實際位置判定(跟進junction與符號連結)，供「多個工作資料夾須各自獨立」之使用端於清空、同步、刪除之前拒絕重疊
 *
 * 只比路徑文字者漏判經連結之重疊: 清空或同步其中一夾時，經連結落在其內之另一夾會一併被刪而同步仍回傳成功
 *
 * 每個路徑依實際位置判定(跟進junction與符號連結、8.3短名、UNC管理分享、\\?\前綴；尚不存在者以最長之既存上層之實際位置接上其餘段；Windows不分大小寫)，任兩個相同或一方位於另一方之內即回傳true(比對中任一身分判定失敗者拋錯，結果與陣列順序無關)，硬連結之兩檔名視為同一檔；判定口徑與isPathInside(a, b, { includeSelf: true, real: true })兩個方向之聯集相同；詳見fsIsPathOverlapCore
 * 判不出不回false(fail-closed)：任一路徑之實際位置無從判定(無權限、某段為懸空連結等)同步拋出Error；ps非陣列或任一元素非字串、空字串、含NUL字元亦拋錯
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsPathOverlap.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} ps 輸入路徑字串陣列，元素須為非空字串且不含NUL字元；非陣列、任一元素不合(只有一個元素時亦同)或讀取拋錯者同步拋出Error('invalid ps: must be an array of non-empty strings without NUL characters')
 * @param {Object} [opt={}] 輸入設定物件，固定使用內建fs與path(不讀opt.fs、opt.path)，一律依實際位置判定，預設{}
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改回傳明細物件布林值，須為true才生效(非預期之輸入視為未給)；為true時回傳{ overlap, indexes }：overlap為是否重疊布林值(同未給時之回傳)，indexes為重疊之兩個元素於ps之索引陣列(由小到大，如[0, 2])，沒有重疊者為null；多對重疊者只回一對(第1個索引最小者，相同者取第2個索引最小者)；實際位置無從判定而拋出之Error另帶index為該元素於ps之索引；預設false(回傳布林值)
 * @returns {Boolean|Object} 回傳是否有任兩個路徑重疊布林值(opt.returnDetail為true者為{ overlap, indexes })，沒有任兩個(空陣列、一個元素)回傳false；任一路徑之實際位置無從判定者同步拋出Error('invalid ps: must be paths whose real location can be read')，其code為系統錯誤碼(懸空連結為'EINVAL')
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsIsPathOverlap'
 *     fsCreateFolder(`${fdt}/a/b`) //創建臨時任務資料夾
 *     fsCreateFolder(`${fdt}/ab`)
 *
 *     let b1 = fsIsPathOverlap([`${fdt}/a`, `${fdt}/ab`])
 *     console.log('independent', b1)
 *     ms.push({ 'independent': b1 })
 *
 *     let b2 = fsIsPathOverlap([`${fdt}/a`, `${fdt}/ab`, `${fdt}/a/b`])
 *     console.log('nested', b2)
 *     ms.push({ 'nested': b2 })
 *
 *     let b3 = fsIsPathOverlap([`${fdt}/a`, `${fdt}/a/../ab`])
 *     console.log('normalized', b3)
 *     ms.push({ 'normalized': b3 })
 *
 *     try {
 *         fsIsPathOverlap([`${fdt}/a`, ''])
 *     }
 *     catch (err) {
 *         console.log('invalid', err.message)
 *         ms.push({ 'invalid': err.message })
 *     }
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // independent false
 * // nested true
 * // normalized false
 * // invalid invalid ps: must be an array of non-empty strings without NUL characters
 * // ms [
 * //   { independent: false },
 * //   { nested: true },
 * //   { normalized: false },
 * //   {
 * //     invalid: 'invalid ps: must be an array of non-empty strings without NUL characters'
 * //   }
 * // ]
 *
 */
function fsIsPathOverlap(ps, opt = {}) {
    return pathOverlapWith(ps, opt, { fs, path })
}


export default fsIsPathOverlap
