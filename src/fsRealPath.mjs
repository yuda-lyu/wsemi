import fs from 'fs'
import path from 'path'
import { realPathWith } from './fsRealPathCore.mjs'


/**
 * 後端nodejs取得路徑之實際位置，含尚未存在之路徑(取最近之既存上層之實際位置再接上其餘段)，供寫入前判定「實際會寫到哪裡」(如是否位於某資料夾內)
 *
 * 既存之路徑回傳realpathSync.native之結果(Windows下展開8.3短名、解開junction與符號連結、還原實際大小寫、去除'\\?\'前綴)；尚未存在者回傳最近之既存上層之實際位置接上其餘段(其餘段依所給之寫法)
 * 懸空連結(連結存在而目標不存在)依其目標續解(寫入經懸空連結會落在其目標處)，至多40次，循環者回傳null
 * 路徑含'..'者依作業系統之次序解析：Linux、macOS上連結之後之'..'為其所指處之上層(如link指向/b/c時，'link/../x'為/b/x)；Windows於解析連結之前即依字面消去'..'(同path.resolve)
 * 無效路徑(非字串、空字串、含NUL)、Windows具名管道、各層皆不存在、無權限或其他錯誤回傳null，不拋錯、不回顯路徑：null包含「不存在」與「沒有權限」兩者，由回傳值分不出，要分辨者另以fsGetEntryKind取其狀態；詳見fsRealPathCore
 * 固定使用內建fs與path
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRealPath.test.mjs Github}
 * @memberOf wsemi
 * @param {String} p 輸入路徑字串，須為非空字串且不含NUL字元，否則回傳null
 * @returns {String|null} 回傳實際位置之絕對路徑字串，無效路徑或無法取得(不存在，或沒有權限等讀不到之情形)回傳null
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let fdt = './_test_fsRealPath'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let r1 = fsRealPath(`${fdt}/sub/../a.txt`)
 *     console.log('not exist', r1 === path.resolve(`${fdt}/a.txt`))
 *
 *     let r2 = fsRealPath(fdt)
 *     console.log('exist', r2 === fs.realpathSync.native(fdt))
 *
 *     console.log('invalid', fsRealPath(''))
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 * }
 * test()
 * // not exist true
 * // exist true
 * // invalid null
 *
 */
function fsRealPath(p) {
    return realPathWith(p, {}, { fs, path })
}


export default fsRealPath
