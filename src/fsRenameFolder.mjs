import fs from 'fs'
import fsRenameFolderCore from './fsRenameFolderCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs重新命名資料夾
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdOld 輸入資料夾原本路徑字串
 * @param {String} fdNew 輸入資料夾更名路徑字串
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsRenameFolderCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsRenameFolder] can not rename folder'，detail為原錯誤，其path、dest遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsRenameFolderCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fdNew已存在時error為'invalid fdNew: must not already exist'，惟fdNew為fdOld同一目錄項之另一寫法(如Windows之只差大小寫)者直接改名(細節見fsRenameFolderCore)
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsRenameFolder'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fdSrc = `${fdt}/abc`
 *     let fpSrc = `${fdt}/abc/${fn}`
 *     let fdTar = `${fdt}/def/abc`
 *     let fpTar = `${fdt}/def/abc/${fn}`
 *
 *     fsWriteText(fpSrc, 'xyz')
 *
 *     let b1 = fsIsFile(fpSrc)
 *     console.log('fsIsFile(before)', b1)
 *     ms.push({ 'fsIsFile(before)': b1 })
 *
 *     let b2 = fsIsFolder(fdSrc)
 *     console.log('fsIsFolder(before)', b2)
 *     ms.push({ 'fsIsFolder(before)': b2 })
 *
 *     let b3 = fsIsFile(fpTar)
 *     console.log('fsIsFile(before)', b3)
 *     ms.push({ 'fsIsFile(before)': b3 })
 *
 *     let b4 = fsIsFolder(fdTar)
 *     console.log('fsIsFolder(before)', b4)
 *     ms.push({ 'fsIsFolder(before)': b4 })
 *
 *     let r = fsRenameFolder(fdSrc, fdTar)
 *     console.log('fsRenameFolder', r)
 *     ms.push({ 'fsRenameFolder': r })
 *
 *     let b5 = fsIsFile(fpSrc)
 *     console.log('fsIsFile(after)', b5)
 *     ms.push({ 'fsIsFile(after)': b5 })
 *
 *     let b6 = fsIsFolder(fdSrc)
 *     console.log('fsIsFolder(after)', b6)
 *     ms.push({ 'fsIsFolder(after)': b6 })
 *
 *     let b7 = fsIsFile(fpTar)
 *     console.log('fsIsFile(after)', b7)
 *     ms.push({ 'fsIsFile(after)': b7 })
 *
 *     let b8 = fsIsFolder(fdTar)
 *     console.log('fsIsFolder(after)', b8)
 *     ms.push({ 'fsIsFolder(after)': b8 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsIsFile(before) true
 * // fsIsFolder(before) true
 * // fsIsFile(before) false
 * // fsIsFolder(before) false
 * // fsRenameFolder { success: 'done: ./_test_fsRenameFolder/def/abc' }
 * // fsIsFile(after) false
 * // fsIsFolder(after) false
 * // fsIsFile(after) true
 * // fsIsFolder(after) true
 * // ms [
 * //   { 'fsIsFile(before)': true },
 * //   { 'fsIsFolder(before)': true },
 * //   { 'fsIsFile(before)': false },
 * //   { 'fsIsFolder(before)': false },
 * //   { fsRenameFolder: { success: 'done: ./_test_fsRenameFolder/def/abc' } },
 * //   { 'fsIsFile(after)': false },
 * //   { 'fsIsFolder(after)': false },
 * //   { 'fsIsFile(after)': true },
 * //   { 'fsIsFolder(after)': true }
 * // ]
 *
 */
function fsRenameFolder(fdOld, fdNew, opt = {}) {
    return fsRenameFolderCore(fdOld, fdNew, { fs, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs固定
}


export default fsRenameFolder
