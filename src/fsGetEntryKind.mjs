import fs from 'fs'
import { kindWith } from './fsGetEntryKindCore.mjs'


/**
 * 後端nodejs取得路徑目前之項目種類
 *
 * 以單一lstatSync判定(R-FS-ENTRYKIND-01)，不跟進連結(opt.followLink為true者改以statSync判定其所指，見該參數)；種類為'none'(路徑不存在，含上層不是資料夾)、'file'(一般檔案，含硬連結)、'folder'(實體資料夾)、'link'(符號連結含懸空者、junction，與lstat回報為資料夾而實際位於他處之掛載點型目錄連結，R-FS-REALDIR-01)、'other'(具名管道FIFO、socket、裝置檔；Windows具名管道路徑不取其狀態，亦為'other')；權限不足、被占用等判不出之情形回傳{ error }，不歸入任何種類；固定使用內建fs(不讀opt.fs)；詳見fsGetEntryKindCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetEntryKind.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串，須為非空字串且不含NUL字元，無效者回傳{ error }(不走到fs，與路徑不存在分開)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，固定使用內建fs(不讀opt.fs)，預設{}
 * @param {Boolean} [opt.tooLongAsNone=false] 輸入是否將名稱或路徑過長(取項目本身之狀態即得錯誤碼ENAMETOOLONG)視為不存在而回傳{ success: 'none' }布林值，須為true才生效；過長之名稱不可能存在於該檔案系統，故名稱取自外部清單(如他處匯出之檔名、網址)而逐一查有無者適用；呼叫端指定之單一目標不適用：其後之寫入必失敗，視為不存在會使該錯誤延後才出現；預設false(回傳{ error })
 * @param {Boolean} [opt.followLink=false] 輸入是否跟進連結布林值，須為true才生效(非預期之輸入視為未給)；生效時以statSync判定其所指：指向檔案、資料夾、特殊項目之連結依序為'file'、'folder'、'other'，懸空之連結為'none'(與路徑不存在相同)，不會得'link'；連結循環(ELOOP)、無權限等其他錯誤仍回傳{ error }；預設false
 * @param {Boolean} [opt.useSelfPath=false] 輸入是否判定該寫法所指之項目本身布林值，須為true才生效；生效時先去掉尾端之分隔字元與'.'段(根保留)，故'lnk/'、'lnk/.'之連結仍為'link'，Linux、macOS之上層含'..'者以其實際位置(同fsRealPath)判定；opt.followLink生效時無作用；詳見fsGetEntryKindCore；預設false
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, { errType, errCode }, detail)=>{}，給予時只交給它而不寫console，預設null
 * @returns {Object} 回傳結果物件，成功為{ success: kind }，kind為'none'、'file'、'folder'、'link'、'other'之一；失敗為{ error }：路徑無效時error為說明字串'invalid fp: must be a non-empty string without NUL'(不回顯輸入值)；Node原生錯誤(如EPERM、EACCES、EBUSY、ELOOP)error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'(不帶路徑，保留其code)；呼叫端以chkFsResult(fsGetEntryKind(fp), '<固定訊息>')取kind或拋錯
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsGetEntryKind'
 *     let fpt = `${fdt}/a.txt`
 *
 *     let r1 = fsGetEntryKind(fdt)
 *     console.log('fsGetEntryKind(before)', r1)
 *     ms.push({ 'fsGetEntryKind(before)': r1 })
 *
 *     fsCreateFolder(fdt)
 *     fsWriteText(fpt, 'abc')
 *
 *     let r2 = fsGetEntryKind(fdt)
 *     console.log('fsGetEntryKind(folder)', r2)
 *     ms.push({ 'fsGetEntryKind(folder)': r2 })
 *
 *     let r3 = fsGetEntryKind(fpt)
 *     console.log('fsGetEntryKind(file)', r3)
 *     ms.push({ 'fsGetEntryKind(file)': r3 })
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsGetEntryKind(before) { success: 'none' }
 * // fsGetEntryKind(folder) { success: 'folder' }
 * // fsGetEntryKind(file) { success: 'file' }
 * // ms [
 * //   { 'fsGetEntryKind(before)': { success: 'none' } },
 * //   { 'fsGetEntryKind(folder)': { success: 'folder' } },
 * //   { 'fsGetEntryKind(file)': { success: 'file' } }
 * // ]
 *
 */
function fsGetEntryKind(fp, opt = {}) {
    return kindWith(fp, opt, fs)
}


export default fsGetEntryKind
