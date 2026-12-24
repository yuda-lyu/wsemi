import kit from './_execPortPids.mjs'


/**
 * 查詢監聽指定TCP埠之程序PID（跨平台，Windows/Linux/macOS），預設為非同步(回傳Promise)，opt.useSync為true時為同步模式(直接回傳PID陣列，失敗拋Error，期間阻塞事件迴圈)
 *
 * 兩種模式共用同一套解析與判定流程，同輸入之成功值相同，失敗訊息相同(非同步為reject之字串，同步為拋出之Error之message)
 *
 * 監聽列之判定：TCP、本地埠相符、遠端位址為萬用位址(0.0.0.0、::、[::]、*)且遠端埠為0(或*)、PID大於0；不依狀態欄(狀態值可能錯誤，Windows 11 build 26300＋KB5127936實測監聽中之socket狀態值為0、netstat因而整列漏列；狀態文字亦隨語系)。Windows之netstat與作業系統API(GetExtendedTcpTable)只列監聽中與已連線之socket，不列僅綁定而未監聽(bind後未listen)者；此類socket雖佔用該埠但查不到(只有退回路徑之Get-NetTCPConnection會列入)，故Windows下空陣列只代表無監聽者，不保證該埠未被僅綁定者占用
 *
 * Windows：先執行`netstat -ano`(通常數百毫秒；不加-p TCP，該參數只列IPv4會漏掉以::監聽者)，查到即採用；查無或失敗時再以PowerShell確認，其查無才判無人。netstat之查無不採信，故netstat失敗與查無同樣轉查PowerShell，最終之查無以其結果為準。opt.useBoth為true時兩者皆查並取聯集(netstat可能只列出部分監聽列，須確認「監聽者恰為某程序」時使用)。執行檔以%SystemRoot%下之絕對路徑呼叫，不依PATH
 *
 * Windows之PowerShell資料來源與耗時：優先以Reflection.Emit動態定義P/Invoke，呼叫作業系統之GetExtendedTcpTable(IPv4與IPv6各取一次，含所有狀態之列，只輸出本地埠相符之列)；不編譯C#、不產生暫存檔，耗時為PowerShell啟動加一次查表(通常不到1秒)，不隨系統內TCP連線數明顯增加，系統忙碌時亦無編譯階段之拖累，子指令被逾時強制結束也不在暫存夾遺留檔案；Reflection.Emit或該API失敗(如受限語言模式)時退回`Get-NetTCPConnection -LocalPort <埠>`，其耗時隨系統內TCP連線數增加(連線數千至上萬、系統忙碌時可達十數秒，可能超過opt.timeout而得失敗)。兩者皆只輸出數值與位址欄位，不受字碼頁影響，不依狀態
 *
 * Linux/macOS：`lsof -nP -iTCP:<埠> -sTCP:LISTEN -t`，lsof查無時以離開碼1結束視為無人；非root時lsof看不到他人帳號之程序，故此時之空陣列不代表他人帳號無人監聽(lsof之限制)
 *
 * 失敗與無人嚴格分開：resolve之空陣列代表已確認無人監聽；查詢失敗(指令不存在或無法啟動、逾時、非預期之離開碼、輸出無法解析、埠號不合法、opt不可讀)一律reject錯誤訊息字串(opt.returnDetail為true時查詢之結果〔含查詢失敗〕改resolve明細物件，見該鍵)，絕不以空陣列表示失敗，呼叫端可據以fail-closed。非同步模式本函數不同步拋錯；同步模式(opt.useSync為true)失敗改拋Error(message同reject之字串)，成功回傳PID陣列
 *
 * 同步模式之子指令以child_process.spawnSync執行，期間阻塞事件迴圈(整個執行緒不能處理其他事，一般情況用非同步；僅供行程之exit、signal處理器等不可非同步之處使用)，Windows下最久約為2倍opt.timeout；opt.exec須回傳同步結果，回傳Promise(同步模式無法等待)視為該子指令失敗
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessPortPids.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer|String} port 輸入埠號，必須參數(無預設)，須為有效整數且在1~65535(依iseint { use: 'port' }判定，數字字串亦可，去頭尾空白後取值)；非預期之輸入(非有效整數、小數、0、超出範圍、Infinity、'0x50'、包裝物件如new Number與new String、其餘物件、非數字)為不合法，reject錯誤訊息`invalid port: must be an integer from 1 to 65535`，不視為未給、不改用預設
 * @param {Object} [opt={}] 輸入設定物件，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給，預設{}
 * @param {Number} [opt.timeout=10000] 輸入每個子指令之逾時毫秒數，須為大於0至2147483647(計時器上限)之內之有效數字，可為字串型數字，小數無條件進位為整數；非預期(0、負數、Infinity、超過2147483647、'0x10'、包裝物件、非數字等)視為未給而改用預設值，不報錯、不夾至上限；逾時即強制結束該子指令並視為失敗。Windows下最多依序執行2個子指令，最久約為2倍timeout，預設10000；opt.debug為true時，非預期之timeout另以固定詞彙警告(不含輸入值，同一行程只警告一次，出口為opt.funLog或console.warn)
 * @param {Boolean} [opt.useSync=false] 輸入是否同步執行，須為布林true才同步(只讀自有屬性，非布林如'true'、1、null或讀取拋錯皆視為未給而取預設false)；false(預設)為非同步，回傳Promise；true為同步，直接回傳PID陣列(opt.returnDetail為true時回傳明細物件)，失敗拋Error(message同非同步之reject字串，埠號不合法與opt不可讀亦拋)，期間阻塞事件迴圈，預設false
 * @param {Boolean} [opt.useBoth=false] 輸入Windows下netstat有查到時是否仍以PowerShell(作業系統API，退回Get-NetTCPConnection)再查並取聯集，為true時PowerShell查詢失敗即reject(同步模式為拋錯；不以netstat之部分結果代替；netstat已查得之PID可由opt.returnDetail取得)，預設false
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改resolve各資料來源之明細物件，布林，非布林視為false。為true時查詢之結果(成功或失敗)一律resolve物件{ ok, src, pids, msg, sources }(查詢失敗亦resolve，不reject)：ok為整體判定(同未給本鍵時之成敗，useBoth時PowerShell失敗仍為false)、src為採用之資料來源字串(失敗為null)、pids為PID數字陣列(失敗為null)、msg為失敗訊息字串(同未給本鍵時之reject訊息，成功為空字串)、sources為依執行順序之各資料來源明細陣列，每項{ src, ok, reason, code, errorCode, pids }(reason、code、errorCode同opt.onTrace之result事件，pids為該來源查得之PID數字陣列，該來源失敗為null)；要分辨失敗原因者以reason與errorCode判斷，不解析msg(其文字含執行檔路徑且不保證固定)；據此可區分「全部來源皆失敗」(sources之ok皆為false)與「查到0個」(ok為true且pids為空陣列)，並於整體失敗時取得已成功之來源所查得之PID(如useBoth時netstat查得、PowerShell逾時)。埠號不合法與opt不可讀仍reject(同未給本鍵)，預設false
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，'win32'走netstat與PowerShell，其餘走lsof，供測試，預設process.platform
 * @param {Function} [opt.exec=null] 輸入執行子指令之函數，供測試以固定輸出驗證，格式為(prog, args, { src, timeout, maxBuffer })=>result，src為資料來源字串'netstat'、'powershell'、'lsof'，result(或resolve之值)須為與child_process.spawnSync同形之物件{ status, stdout, error }：status為離開碼數字(因訊號結束者為null)、stdout為字串或Buffer(Buffer以latin1解碼)、error為無法啟動或逾時之Error物件(code為'ETIMEDOUT'者視為逾時)否則為null；拋錯、reject或回傳非物件皆視為該子指令失敗；非同步模式回傳永不落定之Promise時本函數亦不落定(逾時由該函數自行負責)；同步模式(opt.useSync為true)須直接回傳結果物件，回傳Promise(無法等待)視為該子指令失敗。預設null為內建之執行函數(非同步模式為spawn，同步模式為spawnSync，皆隱藏視窗、不經shell、逾時或stdout超過64MB即強制結束子指令)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'run'時為即將執行子指令(含src為資料來源字串、timeout為逾時毫秒數)，'result'時為子指令已結束並判定(含src、ok為是否成功、reason為'ok'、'timeout'、'error'(無法啟動或輸出過大)、'code'(非預期之離開碼)、'parse'(輸出無法解析)、'exec'(執行函數拋錯或回傳不合)、code為離開碼數字或null、errorCode為reason為'error'時之作業系統或node錯誤碼字串(如'ENOENT'、'ENOBUFS')，取不到錯誤碼、其餘reason與成功皆為null、count為查到之PID數，失敗為null)，'settle'時為即將resolve或reject(同步模式為即將回傳或拋錯；含ok、reason為'ok'、'port'(埠號不合法)、'query'(查詢失敗)、src為採用之資料來源字串'netstat'、'powershell'、'netstat+powershell'、'lsof'(失敗為null)、count為PID數(失敗為null)、msg為reject之訊息字串(成功為空字串))；opt不可讀者屬取得回調前之失敗，reject說明字串且不通知；事件皆於resolve或reject之前通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響本函數，預設null
 * @returns {Promise|Array|Object} 非同步模式(預設)回傳Promise，resolve回傳PID數字陣列(去重、由小到大)，空陣列代表無人監聽；reject回傳錯誤訊息字串：埠號不合法為`invalid port: must be an integer from 1 to 65535`，opt不可讀為`invalid opt: must be a readable object`(不含呼叫端所拋出之文字)，查詢失敗為`port[N] listener query failed: 各資料來源之說明`(說明之格式不保證固定，呼叫端勿解析)；opt.returnDetail為true時查詢之結果(含查詢失敗)改resolve明細物件(見opt.returnDetail)。同步模式(opt.useSync為true)直接回傳PID數字陣列(returnDetail為true時回傳明細物件)，失敗拋Error(message同上列reject之字串)
 * @throws {Error} 同步模式(opt.useSync為true)查詢失敗、埠號不合法或opt不可讀時拋出，message同非同步模式reject之字串；非同步模式不拋錯
 * @example
 * //need test in nodejs
 *
 * if (true) {
 *     execProcessPortPids(8080)
 *         .then(function(pids) {
 *             console.log('then', pids)
 *             // => [ 12345 ] (無人監聽時為[])
 *         })
 *         .catch(function(msg) {
 *             //查詢失敗, 不可視為無人監聽
 *             console.log('catch', msg)
 *         })
 * }
 *
 * if (true) {
 *     //確認監聽者恰為自建之子程序, 兩者皆查取聯集, 查詢失敗即fail-closed
 *     let pids = await execProcessPortPids(8080, { useBoth: true })
 *     let owned = pids.length === 1 && pids[0] === child.pid
 * }
 *
 * if (true) {
 *     //兩者皆查並取各來源明細: 另一來源失敗時仍可依已查得之PID判定「監聽者不是本程序」
 *     let d = await execProcessPortPids(8080, { useBoth: true, returnDetail: true })
 *     let seen = d.sources.filter((s) => s.ok).flatMap((s) => s.pids)
 *     let notMine = seen.some((pid) => pid !== child.pid)
 *     let allFailed = d.sources.every((s) => !s.ok)
 * }
 *
 * if (true) {
 *     //同步模式(供行程之exit、signal處理器等不可非同步之處使用): 成功直接回傳PID陣列, 失敗拋Error, 不可視為無人監聽
 *     try {
 *         let pids = execProcessPortPids(8080, { useSync: true })
 *         console.log('pids', pids)
 *         // => [ 12345 ] (無人監聽時為[])
 *     }
 *     catch (err) {
 *         console.log('catch', err.message)
 *         // => port[8080] listener query failed: ... (message同非同步之reject字串)
 *     }
 * }
 *
 */
function execProcessPortPids(port, opt = {}) {

    //單一流程(兩種模式共用, 見_execPortPids.mjs之query): 非同步模式(預設)回傳Promise, opt.useSync為true時同步回傳或拋Error
    return kit.query(port, opt)
}


export default execProcessPortPids
