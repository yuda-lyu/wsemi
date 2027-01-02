import { deleteSafe } from './_fsSafe.mjs'


/**
 * 後端nodejs刪除檔案，占用類錯誤有上限重試(同步)，注入fs版
 *
 * 一次嘗試為「以單一lstatSync判種類(不跟進連結)，為一般檔案者以unlinkSync刪除」。Windows下檔案被他行程開著(持有者未共用刪除，如防毒掃描、同步軟體、未關閉之串流)時unlinkSync暫時失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒)；非占用類錯誤立即停止不重試。重試用盡即回傳error，不以改名或清除唯讀屬性後備(wsemi不另改屬性；Node之unlinkSync對唯讀檔直接成功)
 *
 * 標的不存在者回傳成功並帶absent為true(第1次嘗試即不存在者未刪除任何東西；重試中被他方刪除、或刪除得ENOENT、ENOTDIR而重判為不存在者亦同)；標的存在而不是一般檔案(資料夾、符號連結、junction、FIFO、socket等)者回傳error，其訊息為'invalid fp: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')，不刪除(連結本身亦不刪)；重試中標的被換成其他種類者同。硬連結只移除此一名稱
 *
 * 受保護路徑(根'\'與'/'、磁碟根與磁碟相對之'C:'、'C:\'、'C:.'、UNC之\\srv與\\srv\share、\\.\起首之裝置命名空間(含具名管道)、\\?\起首之非磁碟非UNC形式(如\\?\Volume{…}\)、\\?\C:\…、\\.\C:\…與\\?\UNC\…依其內層路徑判定(\\.\<磁碟>:\…不屬裝置命名空間; 依內層判定者其'..'退到磁碟或分享根之上亦受保護)、遠端具名管道\\srv\pipe\…、最末段為'.'或'..')與以分隔字元('/'或'\')結尾之路徑，不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否；c774起，原為同上之種類錯誤)；判定只依字面且'/'與'\'兩種分隔字元之解讀取聯集(不依opt.path)
 *
 * 已知限制：①同步阻塞事件迴圈(重試之等待加每次之判種類與刪除)，retries無上限；②判種類與刪除之間有極短空窗，且依路徑刪除(重試中被換成另一個一般檔案者，刪除的是新檔；Node無以控制代碼刪除之API)；③受保護路徑為字面判定，其絕對寫法照常；④實測只在Windows＋NTFS＋Node 24，其他平台、磁碟區格式(FAT、exFAT、SMB)與Node版本未實測
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入欲刪除檔案路徑非空字串，必須給定，不含NUL字元；無效時回傳error說明字串(如'invalid fp: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、unlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, unlinkSync'(不帶輸入值)，不動任何檔案
 * @param {Number} [opt.retries=3] 輸入遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準；第一次嘗試仍於呼叫當下執行，各次刪除本身仍為同步呼叫而會阻塞
 * @param {Object} [opt.path] 選配之path物件，只於opt.useSync為false時讀取，供將相對路徑轉為絕對路徑；未給者相對路徑不轉換，等待期間切換工作目錄即改為處理該處之同名檔案，故給相對路徑者須提供
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsDeleteFileSafe] can not delete file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定)、'delete'(刪除))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(判種類＋刪除；含step為'delete'、n由1起算)，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'done'時為本次呼叫即將回傳(恰一次；含ok為是否成功、reason：成功為'deleted'(已刪除)、'absent'(第1次嘗試即不存在)、'vanished'(其後之嘗試時已不存在)，失敗為'prepare'(opt、路徑、受保護路徑、相依)、'kind'(種類不合)、'delete'(非占用類錯誤，或占用類用盡))
 * @returns {Object|Promise} 回傳結果物件(不拋錯；opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，刪除之呼叫返回後與判為不存在時皆以lstatSync確認檔案已不存在才算成功：仍在者同占用類重試(事件'retry'之code為'E_NOT_REMOVED')，已呼叫過刪除者其後各次只再確認而不再刪除(不誤刪他方於此期間重建之同名檔案)，第一次取狀態誤得不存在者下次照常刪除；用盡即回傳error，訊息為'not removed: the entry still exists'(code：'E_NOT_REMOVED')；確認時以占用類錯誤碼讀不到狀態者亦重試，其他錯誤碼者立即回傳該錯誤；提供鍵success代表成功訊息('done: <fp>'，標的不存在為'file does not exist: <fp>'並另帶absent為true)；提供鍵error代表錯誤訊息(輸入無效、受保護路徑、相依缺漏時為說明字串，不帶輸入值；種類不合為帶code之Error物件(各代碼見README之代碼表)；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EBUSY)'，只保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串，null為'null')；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目
 * @example
 * need test in nodejs.
 *
 * //see fsDeleteFileSafe
 *
 */
function fsDeleteFileSafeCore(fp, opt = {}) {
    return deleteSafe(fp, opt, false, null) //判種類、刪除與重試之單一實作(R-FS-SAFE-01), 不拋錯
}


export default fsDeleteFileSafeCore
