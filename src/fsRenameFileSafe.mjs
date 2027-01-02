import path from 'path'
import fs from 'fs'
import { runCore } from './fsRenameFileSafeCore.mjs'


/**
 * 後端nodejs重新命名檔案(rename)，占用類錯誤有上限重試，可選擇取代既存之目標檔
 *
 * fpNew已存在時：opt.overwrite非true回傳error，其訊息為'invalid fpNew: must not already exist'(code：'EEXIST')(同fsRenameFile)；opt.overwrite為true時以rename取代既存之一般檔案(取代目錄項：目標原為他檔之硬連結者，其他硬連結維持舊內容)，目標為資料夾、連結或特殊項目者回傳error，其訊息為'invalid fpNew: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')，與fpOld為同一檔者回傳error，其訊息為'invalid fpNew: must not be the same file as fpOld'(code：'EINVAL')。fpNew為fpOld同一目錄項之另一寫法(如Windows之只差大小寫)且無其他硬連結者不依opt.overwrite直接改名，不走下述覆蓋退路。fpOld、fpNew以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑(含Windows具名管道)或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fpOld: must be a file path'或'invalid fpNew: must be a file path'(不依存在與否、不依opt.overwrite)，不建立資料夾亦不改名
 *
 * Windows下rename遇占用類錯誤(EPERM、EBUSY、EACCES)時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待)；非占用類錯誤(含跨磁碟之EXDEV)立即停止。重試用盡即回傳error，原檔與目標檔皆不動(下述覆蓋退路開啟者除外)。不同步拋錯，一律以結果物件回報；固定使用Node內建之fs與path(呼叫端之opt.fs、opt.path被忽略)，細節見fsRenameFileSafeCore
 *
 * 覆蓋退路(預設關閉，只有opt.useBackupFallback為原始布林true才走；關閉時以rename原子取代，目標全程存在)：opt.overwrite為true而fpNew已是一般檔案、重試用盡且為占用類錯誤(目標被其他行程以一般方式開著或為唯讀；或錯誤碼在opt.backupFallbackCodes內)者，目標改名移開(暫存名或opt.backupName所命名者)、原檔改名就位、刪除移開之舊目標，就位失敗即移回；任何失敗路徑皆不遺失目標(舊目標留在原名或移開之位置，後者記於結果物件之leftovers)。其間目標短暫不存在
 *
 * Windows上，fpNew之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpNew: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpNew: must be a file path'，上層資料夾名之訊息為'invalid fpNew: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpNew: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpOld 輸入檔案原本路徑非空字串，必須給定，須為既存之一般檔案
 * @param {String} fpNew 輸入檔案更名路徑非空字串，必須給定；上層資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.overwrite=false] 輸入fpNew已存在時是否取代布林值，只有原始布林true才啟用，預設false
 * @param {Boolean} [opt.followLink=false] 輸入fpNew為連結時是否取代其所指之檔布林值，只有原始布林true才生效，僅於opt.overwrite為true時有作用，預設false(連結一律回傳error)；生效時連結本身保留，fpOld改名至其所指之位置，success仍以所給之fpNew呈現：①所指尚不存在(懸空)者即改名至該位置；②連結循環、解析途中無權限者回傳error，其訊息為'invalid fpNew: must be a file or not exist'(code：'EINVAL')；③所指為資料夾者同訊息(code：'EISDIR')；④所指即fpOld者回傳error，其訊息為'invalid fpNew: must not be the same file as fpOld'(code：'EINVAL')；⑤所指與fpOld不在同一磁碟區者同一般改名(錯誤碼EXDEV，不退回複製)；連結於呼叫之初解析一次；fpOld為連結者不受本鍵影響(仍回傳error)
 * @param {String} [opt.nameOld='fpOld'] 輸入訊息內fpOld之參數名稱，供使用端以自己之參數名回報，不影響判定；淨化同chkPath(控制字元、零寬與方向控制字元換成?，至多64字元)，非非空字串者視為未給，預設'fpOld'
 * @param {String} [opt.nameNew='fpNew'] 輸入訊息內fpNew之參數名稱，同opt.nameOld，預設'fpNew'
 * @param {Boolean} [opt.useBackupFallback=false] 輸入是否開啟上述覆蓋退路布林值，只有原始布林true才開啟，僅於opt.overwrite為true時有作用，預設false(重試用盡即回傳error，原檔與目標檔皆不動)
 * @param {Array} [opt.backupFallbackCodes=[]] 輸入覆蓋退路另容許之錯誤碼非空字串陣列(如['EEXIST'])，只擴大不取代占用類(EPERM、EBUSY、EACCES)，僅於opt.useBackupFallback開啟時有作用，非陣列或含非非空字串元素者視為未給，預設[]，細節見fsRenameFileSafeCore
 * @param {Function} [opt.backupName=null] 輸入覆蓋退路移開舊目標時之命名函數(fpTarget)=>備份之檔名(不含路徑，置於fpNew之同一上層資料夾)，opt.overwrite與opt.useBackupFallback皆為true且fpNew已是一般檔案者於任何寫入之前呼叫；回傳非檔名或該名稱已有項目者回傳error，其訊息為'invalid opt.backupName: …'(非檔名者為說明字串，該名稱已有項目者為code為'EEXIST'之Error物件)而不改名(目標檔名為Windows保留裝置名而回傳名亦屬保留名且與目標名不同者前加'_')，細節見fsRenameFileSafeCore，預設null
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準，leftovers之fp為絕對路徑(opt.backupName仍收所給之寫法)；第一次嘗試仍於呼叫當下執行；等待期間(以opt.useBackupFallback移開舊檔而新者尚未就位時)目標短暫不存在，同一行程內之其他程式可見
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync、opt.overwrite、opt.followLink、opt.useBackupFallback、opt.backupFallbackCodes為非預期之輸入時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsRenameFileSafe] can not rename file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'backup'(覆蓋退路移開舊目標)、'commit'(改名、覆蓋退路就位))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項另各呼叫一次(step為'restore'或'cleanup')；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsRenameFileSafeCore，預設null
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，提供鍵success代表成功訊息'done: <fpNew>'(同fsRenameFile)；提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表)，不帶輸入值)；有殘留時另帶leftovers為[{ fp, error }]；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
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
 *     ms.push({ 'exists': [r1.error.message, r1.error.code] })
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
 * //   { exists: [ 'invalid fpNew: must not already exist', 'EEXIST' ] },
 * //   { overwrite: { success: 'done: ./_test_fsRenameFileSafe/b.txt' } },
 * //   { content: 'new' },
 * //   { files: [ 'b.txt' ] }
 * // ]
 *
 * let testAsync = async () => {
 *
 *     let fdt = './_test_fsRenameFileSafe'
 *     fsCreateFolder(fdt)
 *     fs.writeFileSync(`${fdt}/a.txt`, 'new', 'utf8')
 *
 *     let r = await fsRenameFileSafe(`${fdt}/a.txt`, `${fdt}/b.txt`, { useSync: false }) //回傳Promise, 重試前之等待不阻塞
 *     console.log('r', r)
 *
 *     fsDeleteFolder(fdt)
 *
 * }
 * await testAsync()
 * // => r { success: 'done: ./_test_fsRenameFileSafe/b.txt' }
 *
 */
function fsRenameFileSafe(fpOld, fpNew, opt = {}) {
    return runCore(fpOld, fpNew, opt, { fs, path }) //固定使用內建fs與path, 不展開opt(不讀opt.fs、opt.path; opt只讀一般物件之自有屬性, 不拋錯)
}


export default fsRenameFileSafe
