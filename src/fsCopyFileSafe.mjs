import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import { runCore } from './fsCopyFileSafeCore.mjs'


/**
 * 後端nodejs原子複製檔案(先以排他方式複製至同資料夾之暫存檔，再以rename取代目標檔)，占用類錯誤有上限重試
 *
 * 複製中途中止(行程被終止、當機)時，目標檔不會是複製到一半的半份，仍為原內容或完整新內容(fsCopyFile直接寫入目標檔，中止時會留下半份)。以rename取代目標之目錄項：目標原為他檔之硬連結者，其他硬連結維持舊內容；目標成為新檔，不保留原目標檔之權限(含擁有者與ACL)、建立時間與檔案識別碼，皆依作業系統對新檔之規定，須保留者請用fsCopyFile(就地覆寫，中止時可能留下半份)。目標與來源為同一檔時回成功而不寫入(同fsCopyFile)；其餘目標須不存在或為一般檔案，為資料夾、連結或特殊項目者回傳error，其訊息為'invalid fpTar: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')(fsCopyFile則經連結寫入其指向)。fpSrc、fpTar以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑(含Windows具名管道)或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fpSrc: must be a file path'或'invalid fpTar: must be a file path'(不依存在與否)，不建立資料夾亦不複製
 *
 * Windows下目標檔被任何行程開著(即使只讀)時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒、14次5250毫秒)；重試用盡即回傳error，目標維持原內容，不退回就地覆寫。任何失敗路徑皆清除暫存檔，不同步拋錯，一律以結果物件回報；固定使用Node內建之fs與path(呼叫端之opt.fs、opt.path被忽略)，細節見fsCopyFileSafeCore
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpTar: must be a file path'，上層資料夾名之訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源檔案路徑非空字串，必須給定，須為既存之一般檔案
 * @param {String} fpTar 輸入目的檔案路徑非空字串，必須給定；上層資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Object} [opt.expected=null] 輸入就位前之驗證內容{ sha256, size }，暫存檔不符即不改名而回傳error(code：大小不符為'E_SIZE_MISMATCH'，雜湊不符為'E_HASH_MISMATCH'；目標維持原內容)；給了而無效即回傳error說明字串；詳fsCopyFileSafeCore，預設null
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準，leftovers之fp為絕對路徑；複製至暫存檔與第一次就位仍於呼叫當下以同步呼叫執行，大檔者會阻塞
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsCopyFileSafe] can not copy file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'verify'(目標即來源本身時以opt.expected驗證之讀檔)、'copy'(複製至暫存檔)、'commit'(就位，含就位前以opt.expected驗證暫存檔之讀檔))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'cleanup'，不含殘留之路徑；順序同leftovers)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsCopyFileSafeCore，預設null
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，提供鍵success代表成功訊息'done: <fpTar>'(同fsCopyFile)；提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表)，不帶輸入值)；暫存檔無法清除時另帶leftovers為[{ fp, error }]；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsCopyFileSafe'
 *     fsCreateFolder(fdt)
 *     fs.writeFileSync(`${fdt}/s.txt`, 'new', 'utf8')
 *     fs.writeFileSync(`${fdt}/t.txt`, 'old', 'utf8')
 *
 *     let r1 = fsCopyFileSafe(`${fdt}/s.txt`, `${fdt}/t.txt`) //取代既存目標檔
 *     ms.push({ 'copy': r1 })
 *     ms.push({ 'content': fs.readFileSync(`${fdt}/t.txt`, 'utf8') })
 *     ms.push({ 'files': fs.readdirSync(fdt) }) //不留暫存檔
 *
 *     let r2 = fsCopyFileSafe(`${fdt}/s.txt`, fdt) //目標為資料夾
 *     ms.push({ 'folder target': [r2.error.message, r2.error.code] })
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // => ms [
 * //   { copy: { success: 'done: ./_test_fsCopyFileSafe/t.txt' } },
 * //   { content: 'new' },
 * //   { files: [ 's.txt', 't.txt' ] },
 * //   {
 * //     'folder target': [ 'invalid fpTar: must be a file or not exist', 'EISDIR' ]
 * //   }
 * // ]
 *
 * let testAsync = async () => {
 *
 *     let fdt = './_test_fsCopyFileSafe'
 *     fsCreateFolder(fdt)
 *     fs.writeFileSync(`${fdt}/s.txt`, 'new', 'utf8')
 *
 *     let r = await fsCopyFileSafe(`${fdt}/s.txt`, `${fdt}/t.txt`, { useSync: false }) //回傳Promise, 重試前之等待不阻塞
 *     console.log('r', r)
 *
 *     fsDeleteFolder(fdt)
 *
 * }
 * await testAsync()
 * // => r { success: 'done: ./_test_fsCopyFileSafe/t.txt' }
 *
 */
function fsCopyFileSafe(fpSrc, fpTar, opt = {}) {
    return runCore(fpSrc, fpTar, opt, { fs, path, crypto }) //固定使用內建fs、path、crypto, 不展開opt(不讀opt.fs、opt.path、opt.crypto; opt只讀一般物件之自有屬性, 不拋錯)
}


export default fsCopyFileSafe
