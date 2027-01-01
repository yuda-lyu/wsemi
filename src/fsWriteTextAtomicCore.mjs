import fsWriteAtomic, { KIND_TEXT } from './_fsWriteAtomic.mjs'


/**
 * 後端nodejs原子寫入utf-8文字至檔案(先以排他方式寫入同資料夾之暫存檔，再以rename取代目標檔)，注入fs版
 *
 * 寫入中途中止(行程被終止、當機)時，目標檔不會是寫到一半的半份，仍為原內容或完整新內容。適用於狀態檔、真理檔；不呼叫fsync，故不保證斷電後之耐久性。以rename取代目標之目錄項而非就地覆寫：目標原為他檔之硬連結者，其他硬連結維持舊內容。與fsWriteBufferAtomicCore共用同一份實作，差別只在內容為字串
 *
 * 目標須不存在或為一般檔案(含硬連結)；為資料夾、連結(符號連結、junction、掛載點型目錄連結；不經之寫入其指向，亦不取代連結本身)或特殊項目(FIFO、socket等)者回傳error，其訊息為'invalid fp: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')，不建立資料夾亦不寫入(同fsCopyFileSafeCore之fpTar)
 *
 * Windows下目標檔被任何行程開著(即使只讀，如防毒、同步軟體或編輯器)時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒)；非占用類錯誤立即停止不重試。重試用盡即回傳error，目標維持原內容，不退回就地覆寫(會失去原子性；原opt.fallbackOverwrite已移除)
 *
 * 建立暫存檔後以lstatSync({ bigint: true })記其dev與ino；每次rename嘗試前(該次attempt事件之後)重判目標種類與暫存檔之識別：目標已變為資料夾、連結或特殊項目者回傳error，其訊息為'invalid fp: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')且不重試，暫存檔已被他方換掉者不就位而回傳error，其訊息為'not committed: the temporary file was replaced by another entry'(code：'E_REPLACED')(只縮小、不能消除路徑式操作之競態)
 *
 * 任何失敗路徑皆清除本次建立之暫存檔(清除遇占用類錯誤亦重試；暫存檔已被他方換掉(dev與ino不同，或已非一般檔案〔被換成資料夾、連結(含junction)等〕)者不刪而記入leftovers，訊息'not removed: the temporary file was replaced by another entry'；建立中途失敗者於失敗當下記其識別後同樣比對；取不到識別(lstatSync拋錯、檔案系統不提供ino)者不刪除(fail-closed)而記入leftovers，訊息'not removed: the temporary file identity is unavailable'；仍無法清除者於結果物件附leftovers)，不同步拋錯，一律以結果物件回報。暫存檔名為「目標檔名.行程pid-時間戳base36-隨機4碼.tmp」，以排他方式建立(同名項目已存在即失敗，不經之寫入亦不清除)，若行程於建立暫存檔後、rename前被強制終止，暫存檔會殘留(無從清理)；暫存檔名比目標檔名多約24字，目標檔名極長(接近檔案系統上限約255字元)時暫存檔建立會失敗而回傳error；自動建立之上層資料夾於其後失敗時不移除
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * 非Windows平台取代既有之一般檔時，新檔沿用原檔之權限位元(取自lstatSync之mode之低9位元；setuid、setgid、sticky位元與擁有者、群組不沿用)：暫存檔以writeFileSync帶該mode排他建立(受umask所限而只會較窄)，少掉之位元於opt.fs提供constants、openSync、fstatSync、fchmodSync、closeSync時經描述子補回(不受umask影響)，未提供者維持建立時之權限；無法設定者照常寫入；lstatSync之回傳未含mode者不沿用。opt.followLink為true者以所指之檔為準；新建之檔與Windows維持原行為
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteTextAtomicCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑非空字串，必須給定；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可；opt.createParent為false者不建立)
 * @param {String} c 輸入檔案內容utf-8字串，必須給定(空字串為有效內容)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(原型為Object.prototype或null)，只讀其自有屬性且每鍵只讀一次(經getOptReader，於入口依序讀fs、path、onTrace、retries、createParent、followLink、name、funLog、logDetail，其後debug；故存取器與opt.debug之警告先於fp與內容之檢查)；未給或為null時各鍵取預設，非一般物件(陣列、函數、類別實例等)或不可讀(已撤銷之Proxy)時各鍵視為未給(opt.fs亦取不到而為相依無效)，單一鍵之存取器拋錯只使該鍵取預設；其後之檢查順序為fp、內容、opt.fs、目標種類，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供lstatSync(不存在須以錯誤碼ENOENT或ENOTDIR回報，其餘錯誤使本次失敗；{ bigint: true }時須提供dev與非0之ino，否則就位時不比對識別、失敗時暫存檔不刪除而記入leftovers)、mkdirSync、writeFileSync(第3參數為{ encoding: 'utf8', flag: 'wx' }，須依flag排他建立)、renameSync、unlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入或讀取拋錯視為未給，預設3；無上限，過大之值會同步阻塞很久；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)
 * @param {Boolean} [opt.createParent=true] 輸入上層資料夾不存在時是否自動建立布林值，只有原始布林false才不建立：上層須為既存之資料夾或指向資料夾之連結(以statSync跟進連結判定，同fsIsFolderCore之opt.followLink，此時opt.fs須另提供statSync)，否則回傳error，其訊息為'invalid fp: must be in an existing folder'(code：上層不存在為'ENOENT'，更上層之某一段為檔案者亦同；上層為檔案或特殊項目者為'ENOTDIR')，不建立任何項目；非預期之輸入或讀取拋錯視為未給(取預設true)，於入口在retries之後讀取，預設true(自動建立)
 * @param {Boolean} [opt.followLink=false] 輸入fp為連結時是否寫入其所指之檔布林值，只有原始布林true才生效，預設false(連結一律回傳error)；生效時連結本身保留，暫存檔建於所指之檔之資料夾並就地取代該檔，success仍為所給之fp：①所指尚不存在(懸空)者於其所指之位置建立(同一般寫入；上層資料夾之建立依opt.createParent)；②連結循環、解析途中無權限者回傳error，其訊息為'invalid fp: must be a file or not exist'(code：'EINVAL')；③所指為資料夾者同訊息(code：'EISDIR')；連結於呼叫之初解析一次，其間改指他處者不跟著改；此時opt.fs須另提供realpathSync、readlinkSync，opt.path須提供resolve、dirname、basename、join
 * @param {String} [opt.name='fp'] 輸入訊息內之參數名稱，供使用端以自己之參數名回報(如給'fpOut'者訊息為'invalid fpOut: must be a file path')，只換fp之名稱而不影響判定；淨化同chkPath(控制字元、零寬與方向控制字元換成?，至多64字元)，非非空字串者視為未給，預設'fp'
 * @param {Number|Date} [opt.mtime=null] 輸入檔案之修改時間，為毫秒之有限數(1970年起算，可為小數與負數)或有效之Date，未給、undefined或null者不設定。於暫存檔就位之前設定，目標檔自出現起即為此時間，不會先以現在之時間出現；存取時間為寫入當下。給了而無效(NaN、Infinity、Invalid Date、字串等；含opt非一般物件而有此鍵)者不寫入，回傳error為說明字串'invalid opt.mtime: must be a finite number of milliseconds or a valid Date'；設不了者不就位、清除暫存檔並回傳error，原檔不變：設定後即回讀核對，與所給相差逾2秒者(檔案系統或Node無法表示，Windows為1970年以前與2106年2月7日以後)其訊息為'invalid opt.mtime: must be a time that the file system can store'(code：'EINVAL')。精度依檔案系統：Windows之NTFS實測與所給相差不到0.01毫秒，FAT系為2秒。此時opt.fs須另提供utimesSync(第2、3參數為存取時間與修改時間，Date或秒數)，其lstatSync須提供mtimeMs，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.createParent、opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值，如'[wsemi fsWriteTextAtomic] invalid opt.retries: must be a non-negative integer, using default 3')，出口為opt.funLog或console.warn，同一行程只警告一次，讀取拋錯視為未給，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsWriteTextAtomic] can not write file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'write'(寫入暫存檔)、'commit'(就位))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'cleanup'，不含殘留之路徑；順序同leftovers)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(含step、n由1起算；step為'commit'即以暫存檔取代目標之rename，'cleanup'即清除暫存檔)，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'leftover'時為暫存檔無法清除(含step為'cleanup'、code)，'done'時為本次呼叫即將回傳(含ok為主操作是否成功(不因leftovers而改變)、reason：成功為'renamed'(暫存檔已取代目標)，失敗為'prepare'(輸入無效、相依缺漏、目標種類不合、上層資料夾無法建立)、'write'(暫存檔建立或寫入失敗)、'rename'(非占用類錯誤，或占用類用盡))
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串(同fsWriteText)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，如'invalid fp: must be a non-empty string'、'invalid c: must be a string'，不帶輸入值；目標之種類不合、暫存檔於就位前被他方換掉等為帶code之Error物件(各代碼見README之代碼表)；fp以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\起首而不含磁碟代號之裝置路徑(含具名管道)、磁碟與UNC以外之\\?\路徑、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面)不查狀態即為'invalid fp: must be a file path'(不依存在與否；於c之檢查之前)；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code，R-FS-ERRMSG-01(上層資料夾建立失敗者亦然：上層路徑之某一段為檔案者code為'ENOTDIR')；注入之fs拋出非Error之值時為其字串)；暫存檔無法清除時另帶leftovers為[{ fp, error }](fp為殘留之路徑，error不帶路徑)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsWriteTextAtomic
 *
 */
function fsWriteTextAtomicCore(fp, c, opt = {}) {
    return fsWriteAtomic(fp, c, opt, KIND_TEXT, null)
}


export default fsWriteTextAtomicCore
