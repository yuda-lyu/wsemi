import path from 'path'
import fs from 'fs'
import { deleteSafe } from './_fsSafe.mjs'


/**
 * 後端nodejs刪除資料夾(含其內全部項目)，占用類錯誤有上限重試(同步)
 *
 * Windows下其內有檔被他行程開著時rmSync暫時失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類；遞迴刪除中他方於其內新增項目之ENOTEMPTY亦同)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒)；重試用盡即回傳error，已刪除之部分不還原。其內之連結只移除連結本身(lstat為資料夾之掛載點型目錄連結先以rmdirSync只移除該項目)，不刪其指向處。標的不存在者回傳成功並帶absent為true；標的不是實體資料夾(檔案、連結等)者回傳error，其訊息為'invalid fd: must be a folder or not exist'(code：'ENOTDIR')，受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等)不查狀態即以同一訊息之說明字串回傳，皆不刪除；資料夾為目前之工作目錄本身或其任一上層者(不論絕對、相對、大小寫、\\?\、8.3短名、網路分享或經連結之寫法，以實際位置與檔案識別判定)回傳error說明字串'invalid fd: must not be the working directory or contain it'，不刪除任何項目。不同步拋錯，一律以結果物件回報；固定使用Node內建之fs與path(呼叫端之opt.fs、opt.path被忽略；要注入fs請用fsDeleteFolderSafeCore)，細節與已知限制見fsDeleteFolderSafeCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFolderSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲刪除資料夾路徑非空字串，必須給定
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.retries=3] 輸入遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準；第一次嘗試仍於呼叫當下執行，各次刪除本身仍為同步呼叫，項目多者會阻塞
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsDeleteFolderSafe] can not delete folder'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定)、'delete'(刪除))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsDeleteFolderSafeCore，預設null
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，刪除後以lstat確認資料夾已不存在才算成功：仍在者(如網路分享上被其他程式開著而刪除擱置)同占用類重試，其後各次只再確認而不再刪除(不誤刪他方於此期間重建之同名資料夾)，用盡即回傳error，訊息為'not removed: the entry still exists'(code：'E_NOT_REMOVED')；提供鍵success代表成功訊息('done: <fd>'，標的不存在為'folder does not exist: <fd>'並另帶absent為true)；提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表)，不帶輸入值)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsDeleteFolderSafe'
 *     fsCreateFolder(`${fdt}/abc`)
 *     fs.writeFileSync(`${fdt}/abc/a.txt`, 'a', 'utf8')
 *
 *     let r1 = fsDeleteFolderSafe(fdt)
 *     ms.push({ 'delete': r1 })
 *     ms.push({ 'exists': fs.existsSync(fdt) })
 *
 *     let r2 = fsDeleteFolderSafe(fdt) //已不存在
 *     ms.push({ 'again': r2 })
 *
 *     let r3 = fsDeleteFolderSafe('.') //受保護路徑
 *     ms.push({ 'cwd': r3 })
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // => ms [
 * //   { delete: { success: 'done: ./_test_fsDeleteFolderSafe' } },
 * //   { exists: false },
 * //   { again: { success: 'folder does not exist: ./_test_fsDeleteFolderSafe', absent: true } },
 * //   { cwd: { error: 'invalid fd: must be a folder or not exist' } }
 * // ]
 *
 * let testAsync = async () => {
 *
 *     let fdt = './_test_fsDeleteFolderSafe'
 *     fsCreateFolder(`${fdt}/abc`)
 *
 *     let r = await fsDeleteFolderSafe(fdt, { useSync: false }) //回傳Promise, 重試前之等待不阻塞
 *     console.log('r', r)
 *
 * }
 * await testAsync()
 * // => r { success: 'done: ./_test_fsDeleteFolderSafe' }
 *
 */
function fsDeleteFolderSafe(fd, opt = {}) {
    return deleteSafe(fd, opt, true, { fs, path }) //固定使用內建fs與path, 不展開opt(不讀opt.fs、opt.path; opt只讀一般物件之自有屬性, 不拋錯)
}


export default fsDeleteFolderSafe
