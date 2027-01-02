import { deleteSafe } from './_fsSafe.mjs'


/**
 * 後端nodejs刪除資料夾(含其內全部項目)，占用類錯誤有上限重試(同步)，注入fs版
 *
 * 一次嘗試為「以單一lstatSync判種類(不跟進連結)，為實體資料夾者：先走訪其內，lstat為資料夾而實為連結之項目(Windows之掛載點型目錄連結)以rmdirSync只移除該項目、不進入其指向處，再以rmSync(recursive、force，maxRetries 0、retryDelay 0)刪除」；其內之符號連結與junction只移除連結本身，不刪其指向處。Windows下其內有檔被他行程開著時rmSync暫時失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類；遞迴刪除中他方於其內新增項目之ENOTEMPTY亦同)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒)；非占用類錯誤立即停止不重試。重試用盡即回傳error，不以改名或清除唯讀屬性後備(wsemi不另改屬性；Node之rmSync對唯讀檔與唯讀資料夾直接成功)
 *
 * 標的不存在者回傳成功並帶absent為true(第1次嘗試即不存在者未刪除任何東西；重試中被他方刪除者亦同)；標的存在而不是實體資料夾(檔案、符號連結、junction、掛載點型目錄連結等)者回傳error，其訊息為'invalid fd: must be a folder or not exist'(code：'ENOTDIR')，不刪除(連結本身與其指向處皆不動)；重試中標的被換成其他種類者同。路徑尾端之分隔字元先去除，判種類與刪除用同一路徑
 *
 * 受保護路徑(根'\'與'/'、磁碟根與磁碟相對之'C:'、'C:\'、'C:.'、UNC之\\srv與\\srv\share、\\.\起首之裝置命名空間、\\?\起首之非磁碟非UNC形式(如\\?\Volume{…}\)、\\?\C:\…、\\.\C:\…與\\?\UNC\…依其內層路徑判定(\\.\<磁碟>:\…不屬裝置命名空間; 依內層判定者其'..'退到磁碟或分享根之上亦受保護)、遠端具名管道\\srv\pipe\…、最末段為'.'或'..')不查狀態即回傳同上之種類錯誤，不刪除；判定只依字面且'/'與'\'兩種分隔字元之解讀取聯集(不依opt.path)
 * 資料夾為目前之工作目錄本身或其任一上層者，不論絕對、相對、大小寫、\\?\、8.3短名、網路分享或經連結之寫法，於刪除任何項目之前回傳error說明字串'invalid fd: must not be the working directory or contain it'(以實際位置與檔案識別判定；另用opt.path之resolve、dirname、basename、relative、isAbsolute、sep，缺任一者無從判定而照舊刪除)
 *
 * 已知限制：①同步阻塞事件迴圈(重試之等待加每次之走訪與刪除)，retries無上限；②判種類與刪除之間有極短空窗，且依路徑刪除(重試中被換成另一個實體資料夾者，刪除的是新資料夾)；③同一次嘗試內判種類後、rmSync前被他方刪除者回傳'done: <fd>'(force吸收)；④遞迴刪除失敗時已刪除之部分不還原；⑤POSIX之掛載點(另一個檔案系統掛在其內)會被一併刪除其內容(同rm -rf)；⑥只判定標的本身與其內之項目，路徑中間經連結者照常(R-FS-REALDIR-01)；⑦標的之實際路徑取不到(無從判定是否為連結)者為該錯誤，占用類照常重試；其內之項目則視為連結而以rmdirSync只移除，對非空之實體資料夾回ENOTEMPTY而失敗；皆不會誤刪；⑧受保護路徑為字面判定，其絕對寫法除為工作目錄本身或其上層者外照常刪除；⑨以8.3短名指定之掛載點型目錄連結判不出(R-FS-REALDIR-01)；⑩實測只在Windows＋NTFS＋Node 24，其他平台、磁碟區格式(FAT、exFAT、SMB)與Node版本未實測
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFolderSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲刪除資料夾路徑非空字串，必須給定，不含NUL字元；無效時回傳error說明字串(如'invalid fd: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、readdirSync、realpathSync(有native者用之；判定其內之連結)、rmdirSync、rmSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, readdirSync, realpathSync, rmdirSync, rmSync'(不帶輸入值)，不動任何檔案
 * @param {Object} opt.path 輸入注入之path模組，必須給定，須提供join(組其內項目之路徑)；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing join'；sep供去除尾端分隔字元，取不到者依執行平台
 * @param {Number} [opt.retries=3] 輸入遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準(opt.path須另提供resolve與sep，未提供者不轉換)；第一次嘗試仍於呼叫當下執行，各次刪除本身仍為同步呼叫，項目多者會阻塞
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsDeleteFolderSafe] can not delete folder'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定)、'delete'(刪除))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(判種類＋刪除；含step為'delete'、n由1起算)，'retry'時為遇占用類錯誤(含ENOTEMPTY)而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'done'時為本次呼叫即將回傳(恰一次；含ok為是否成功、reason：成功為'deleted'(已刪除)、'absent'(第1次嘗試即不存在)、'vanished'(其後之嘗試時已不存在)，失敗為'prepare'(opt、路徑、受保護路徑、相依，或為工作目錄本身或其上層)、'kind'(種類不合)、'delete'(非占用類錯誤，或占用類用盡))
 * @returns {Object|Promise} 回傳結果物件(不拋錯；opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，刪除之呼叫返回後與判為不存在時皆以lstatSync確認資料夾已不存在才算成功：仍在者同占用類重試(事件'retry'之code為'E_NOT_REMOVED')，已呼叫過刪除者其後各次只再確認而不再刪除(不誤刪他方於此期間重建之同名資料夾)，第一次取狀態誤得不存在者下次照常刪除；用盡即回傳error，訊息為'not removed: the entry still exists'(code：'E_NOT_REMOVED')；確認時以占用類錯誤碼讀不到狀態者亦重試，其他錯誤碼者立即回傳該錯誤；提供鍵success代表成功訊息('done: <fd>'，標的不存在為'folder does not exist: <fd>'並另帶absent為true)；提供鍵error代表錯誤訊息(輸入無效、受保護路徑、相依缺漏時為說明字串，不帶輸入值；種類不合為帶code之Error物件(各代碼見README之代碼表)；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，只保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串，null為'null')；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目
 * @example
 * need test in nodejs.
 *
 * //see fsDeleteFolderSafe
 *
 */
function fsDeleteFolderSafeCore(fd, opt = {}) {
    return deleteSafe(fd, opt, true, null) //判種類、刪除與重試之單一實作(R-FS-SAFE-01), 不拋錯
}


export default fsDeleteFolderSafeCore
