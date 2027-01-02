import path from 'path'
import fs from 'fs'
import { runCore } from './fsCopyFolderSafeCore.mjs'


/**
 * 後端nodejs原子複製資料夾(先整份複製至同層之暫存資料夾，再以rename就位)，占用類錯誤有上限重試，可選擇整份取代既存之目標資料夾
 *
 * 複製中途中止或失敗時，目標不會是新舊混雜或複製一半之資料夾(fsCopyFolder逐檔寫入目標，失敗時已寫入之檔保留)。目標已存在時：opt.overwrite非true回傳error，其訊息為'invalid fpTar: must not already exist'(code：'EEXIST')(本函數不合併)；opt.overwrite為true時整份取代既存之實體資料夾(舊目標先改名移開、新資料夾改名就位、刪除舊目標；就位失敗則移回舊目標)，目標為檔案、連結或特殊項目者回傳error，其訊息為'invalid fpTar: must be a folder or not exist'(code：'ENOTDIR')。來源與目標相同或互相包含、來源含連結者皆於寫入前拒收(同fsCopyFolder之訊息)
 *
 * Windows下資料夾內有檔被其他行程開著時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，各步皆重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待)；重試用盡即回傳error，目標維持原內容。任何失敗路徑皆清除暫存資料夾；commit與restore皆失敗或刪除舊目標失敗時，結果物件另帶leftovers為[{ fp, error }]。暫存資料夾與移開之舊目標於清除前比對建立時或判定種類時所記之dev與ino，已被他方換成另一項目(另一實體資料夾、連結、檔案等)或取不到識別者不刪除而記入leftovers(fail-closed；被換掉者訊息為'not removed: the folder was replaced by another entry')；就位前與移回前亦比對，暫存資料夾已被換掉者不就位(error為'not committed: the folder was replaced by another entry')、移開之舊目標已被換掉者不移回(leftovers之'not restored: the folder was replaced by another entry')；就位前與移回前另重判目標之種類，目標於其間被他方放入項目者不就位(error為目標已存在或種類不合，同入口之檢查)、不移回(leftovers之'not restored: the target already exists')，不蓋掉他方之項目。不同步拋錯，一律以結果物件回報；固定使用Node內建之fs與path(呼叫端之opt.fs、opt.path被忽略)，細節見fsCopyFolderSafeCore
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * 非Windows之系統上，fpSrc與fpTar之路徑含'..'者以作業系統實際到達之資料夾為準(連結之後之'..'為其所指處之上層)。'..'之前有一段不存在或為檔案者(如'不存在/../a')作業系統到不了，一律拒收而不建立、寫入、改名或刪除任何項目：來源同不存在者，回傳error，其訊息為'invalid fpSrc: must be an existing folder'(code：'ENOENT')；目標回傳error，其訊息為'invalid fpTar: must be a folder or not exist'(code：'ENOENT'或'ENOTDIR')。目標之上層尚未建立而不含此種'..'者(如'新夾/子夾')照常建立
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFolderSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源資料夾路徑非空字串，必須給定，須為既存之實體資料夾
 * @param {String} fpTar 輸入目的資料夾路徑非空字串，必須給定；上層資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.overwrite=false] 輸入目標已存在時是否整份取代布林值，只有原始布林true才啟用，預設false
 * @param {Number} [opt.retries=3] 輸入各步rename與刪除遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3；重試前之等待為同步阻塞(每一步預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準，leftovers之fp為絕對路徑；複製至暫存資料夾仍於呼叫當下以同步呼叫執行，內容多者會阻塞；等待期間(以opt.overwrite取代者，舊目標已移開而新者尚未就位時)目標短暫不存在，同一行程內之其他程式可見
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync、opt.overwrite為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsCopyFolderSafe] can not copy folder'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'copy'(建立暫存資料夾或複製至其內；detail另帶rel為出錯處自fpSrc起以'/'串接之相對路徑，即{ step, rel, err }，暫存資料夾之建立失敗為'')、'backup'(移開舊目標)、'commit'(就位))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'restore'或'cleanup'，不含殘留之路徑；順序同leftovers，就位失敗而移回亦失敗者，移回之一則先於主錯誤)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsCopyFolderSafeCore，預設null
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，提供鍵success代表成功訊息'done: <fpTar>'(同fsCopyFolder)；提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表)，不帶輸入值)；有殘留時另帶leftovers為[{ fp, error }]；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsCopyFolderSafe'
 *     fsCreateFolder(`${fdt}/src/sub`)
 *     fs.writeFileSync(`${fdt}/src/sub/a.txt`, 'new', 'utf8')
 *     fsCreateFolder(`${fdt}/tar`)
 *     fs.writeFileSync(`${fdt}/tar/old.txt`, 'old', 'utf8')
 *
 *     let r1 = fsCopyFolderSafe(`${fdt}/src`, `${fdt}/tar`) //目標已存在且未同意取代
 *     ms.push({ 'exists': [r1.error.message, r1.error.code] })
 *
 *     let r2 = fsCopyFolderSafe(`${fdt}/src`, `${fdt}/tar`, { overwrite: true }) //整份取代
 *     ms.push({ 'overwrite': r2 })
 *     ms.push({ 'tar': fs.readdirSync(`${fdt}/tar`) })
 *     ms.push({ 'root': fs.readdirSync(fdt) }) //不留暫存資料夾與舊目標
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // => ms [
 * //   { exists: [ 'invalid fpTar: must not already exist', 'EEXIST' ] },
 * //   { overwrite: { success: 'done: ./_test_fsCopyFolderSafe/tar' } },
 * //   { tar: [ 'sub' ] },
 * //   { root: [ 'src', 'tar' ] }
 * // ]
 *
 * let testAsync = async () => {
 *
 *     let fdt = './_test_fsCopyFolderSafe'
 *     fsCreateFolder(`${fdt}/src/sub`)
 *
 *     let r = await fsCopyFolderSafe(`${fdt}/src`, `${fdt}/tar`, { useSync: false }) //回傳Promise, 重試前之等待不阻塞
 *     console.log('r', r)
 *
 *     fsDeleteFolder(fdt)
 *
 * }
 * await testAsync()
 * // => r { success: 'done: ./_test_fsCopyFolderSafe/tar' }
 *
 */
function fsCopyFolderSafe(fpSrc, fpTar, opt = {}) {
    return runCore(fpSrc, fpTar, opt, { fs, path }) //固定使用內建fs與path, 不展開opt(不讀opt.fs、opt.path; opt只讀一般物件之自有屬性, 不拋錯)
}


export default fsCopyFolderSafe
