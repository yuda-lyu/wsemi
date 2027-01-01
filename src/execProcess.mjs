import codec from './_execProcessCodec.mjs'
import path from 'path'
import cp from 'child_process'
import genPm from './genPm.mjs'
import isbol from './isbol.mjs'
import isfun from './isfun.mjs'
import isestr from './isestr.mjs'
import strleft from './strleft.mjs'
import strright from './strright.mjs'
import arrHas from './arrHas.mjs'
import execProcessKillPid from './execProcessKillPid.mjs'
import execSpawnError from './_execSpawnError.mjs'
import execThrownMsg from './_execThrownMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import parseNumOpt from './_numOpt.mjs'
import callUser from './_callUser.mjs'
import getTrace from './getTrace.mjs'
import isArrayLengthOk from './_arrayLength.mjs'
import optVal from './_optVal.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import execOptRead, { execOptChk } from './_execOptRead.mjs'
import isobj from './isobj.mjs'
import { mergeEnv } from './execCliCore.mjs'
import { unreadableMsg, snapEnv } from './_execSnap.mjs'
import quoteShellArg, { hasLineBreak } from './_execShellQuote.mjs'
import isAbortSignal from './isAbortSignal.mjs'
import readNewKey from './_optNewKey.mjs'
import { execAbort, untilAbort } from './_execAbort.mjs'
import execExitTrace from './_execExitTrace.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { hasTmpEnv, createTmpFolder, removeTmpFolder } from './_execTmpFolder.mjs'


//timeout: opt類參數(預設null=不限時), 有效數字且為大於0之計時毫秒(isenum, gt: 0, use: 'timer', 可帶小數; 交給setTimeout), 非預期(含Infinity、超過上限、0、負數)改用預設null(不限時)
let RULE_TIMEOUT = { fn: 'execProcess', name: 'opt.timeout', kind: 'enum', chk: { gt: 0, use: 'timer' } }


/**
 * 呼叫執行檔執行
 *
 * opt.cwd之相對路徑以呼叫當時之工作目錄為準。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcess.test.mjs Github}
 * @memberOf wsemi
 * @param {String} prog 輸入執行檔或程式語言位置字串，若為註冊系統的全域指令，例如可直接給'Python'，腳本需自行接收呼叫引數，並將回傳資料轉json字串後print/log到dos視窗，即可由nodejs接收。必須參數，須為非空之原始字串且不含NUL字元，三種模式一致：undefined、null、數字、物件、陣列、函數、包裝字串(new String)、空字串、含NUL字元者皆無效，不轉型(exec模式亦不再把非字串轉成字串當指令)；無效時於建立任何子程序之前reject固定訊息'invalid prog: must be a non-empty string'或'invalid prog: must not contain a NUL character'(不含prog之值)；spawn模式prog以引號起頭或結尾者亦於建立子程序之前reject'invalid prog: must not start or end with a quote in spawn mode'
 * @param {String|Array} args 輸入參數陣列或字串，例如腳本檔案位置字串，空陣列或空字串代表無參數。陣列元素須為字串(不含NUL字元，可為空字串)或有限數字(轉為十進位字串後使用)，不轉型其餘種類(undefined、null、布林、物件、陣列、函數、NaN、Infinity、BigInt、包裝字串皆無效)；字串型args不含NUL字元；非陣列亦非字串時reject'invalid args: must be an array or a string'，元素無效時reject'invalid args[i]: must be a string or a valid number'或'invalid args[i]: must not contain a NUL character'(i為元素索引，不含值)，字串型args含NUL字元時reject'invalid args: must not contain a NUL character'；args須為真陣列(Array.isArray，帶Symbol.toStringTag之偽陣列物件無效)，判型、讀取length或元素拋錯(已撤銷之Proxy、getter)視同型別不符而reject'invalid args: must be an array or a string'(非元素訊息)，陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示者同此訊息(以ownKeys陷阱隱藏索引鍵者無從偵測)，每個元素只讀一次並以快照使用；皆於建立任何子程序之前，不拋錯
 * @param {Object} [opt={}] 輸入設定物件，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給
 * @param {String} [opt.mode='spawn'] 輸入執行模式字串，可選'spawn'、'exec'、'execFile'，預設'spawn'。'spawn'不經shell直接執行，輸出以串流處理，適合大量輸出或長時間執行，prog與args不需也不可加引號；'exec'經shell執行，prog與args以空白串接成指令字串，適合須用到shell語法之情形；陣列型args之每個元素自動加引號而成為一個參數：Windows(cmd.exe)為空字串、含空白或含`& | < > ^ ( ) % , ; =`任一者以雙引號包住(尾端之反斜線加倍)，含換行(CR、LF)者cmd.exe無法表示，於建立任何子程序之前reject'invalid args[i]: must not contain a line break in exec mode'，其他平台(sh)為含安全字元(英數字與`_ @ % + = : , . / -`)以外者以單引號包住而全部照字面傳入(變數、萬用字元不展開，可含換行)；元素已含雙引號者視為呼叫端自行處理而原樣串接(兩平台相同)；Windows之`%名稱%`於引號內仍會展開成環境變數之值，無法避免，須原樣傳入者請用'spawn'；要用到shell語法(管線、導向)者給字串型args，其視為呼叫端已自組之指令列，原樣串接不加引號；prog只於含空白且未含雙引號時以雙引號包住，其餘原樣；'execFile'不經shell直接執行可執行檔，args須為陣列，給字串會被當成單一參數。三種模式之stdout與stderr皆以Buffer接收後走同一條解碼路徑；惟'exec'與'execFile'之stdout或stderr任一串流超過1MB(1048576位元組，node之maxBuffer預設值，兩者各自計算，不可調整)時子程序會被node終止，reject為`code[null]:\n訊息`，大量輸出請用'spawn'；'spawn'不設上限，全部輸出累積於記憶體，要限制記憶體用量者用execCli之opt.maxBuffer。三種模式之標準輸入皆於啟動後立即關閉(子程序讀取即得結尾)，不提供輸入內容之方式，要傳入內容者用execCli之opt.input
 * @param {Function} [opt.cbStdout=null] 輸入回調stdout函數，預設null。收到的是經串流解碼之字串，多位元組字元跨chunk時會等到完整才給，故不會收到空字串；codeCmd為'auto'時回調為盡力判定，該串流首次遇到非utf-8位元組後才改用系統字碼頁，之前已回調之字串不追溯，最終結果以resolve或reject之字串為準。回調內拋出之錯誤不會被攔截，將成為未捕捉例外，請於回調內自行處理(該錯誤於回調返回後立即(微任務)原樣重拋，不影響本函數之落定與結果字串)
 * @param {Function} [opt.cbStderr=null] 輸入回調stderr函數，預設null，行為同cbStdout
 * @param {String} [opt.codeCmd='utf8'] 輸入解碼stdout與stderr之編碼字串，預設'utf8'。可給TextDecoder支援之標籤，例如'utf8'、'big5'、'gbk'、'gb18030'、'shift_jis'、'euc-kr'、'euc-jp'、'latin1'、'utf-16le'，亦可給Windows字碼頁編號寫法如'cp950'、'950'、'cp936'、'cp932'、'cp949'、'cp1252'，以及TextDecoder不支援而由內建對照表解碼之單位元組OEM字碼頁'cp437'、'cp720'、'cp737'、'cp775'、'cp850'、'cp852'、'cp855'、'cp857'、'cp858'、'cp862'(未定義之位元組為U+FFFD)。Windows有兩個字碼頁，子程序用哪一個由該程式決定：給'system'表示用主控台(OEM)字碼頁，win32以chcp查詢一次後快取，適合tasklist、netstat等主控台程式；給'ansi'表示用系統ANSI字碼頁，win32以reg.exe讀登錄檔之ACP值一次後快取(只讀)，適合以ANSI字碼頁寫管線之程式(如未指定編碼之Python與其打包程式)；兩者查詢失敗時皆以utf-8解碼且下次重查，其他平台皆為utf-8；給'auto'表示先以utf-8嚴格解碼，遇非utf-8位元組之串流改用主控台(OEM)字碼頁，適合可能輸出utf-8之主控台程式。中日韓、泰、越語系之兩個字碼頁相同，'auto'亦可用於以ANSI字碼頁輸出之程式；其他語系不同(美國為437與1252，西歐為850與1252)，對該類程式給'auto'或'system'會把0x80以上之位元組解成別的字元，須給'ansi'。非有效字串或不支援之編碼(非TextDecoder支援之標籤、非上列字碼頁、非'system'、'ansi'與'auto')一律視為未設定而用預設值'utf8'(K3，不報錯、不回顯該標籤；opt.debug為true時警告一次)。輸出開頭之utf-8 BOM會被移除
 * @param {Boolean} [opt.useChcp=false] 輸入是否於指令前置chcp 65001，僅'exec'模式生效，預設false。可使主控台工具改以utf-8輸出，副作用是其訊息語言可能變為英文；使用時codeCmd請維持預設'utf8'或給'auto'，不要搭配'system'或'ansi'
 * @param {Number} [opt.timeout=null] 輸入逾時毫秒數，須為有效數字且大於0至2147483647(計時器上限)之內，可帶小數，數字字串亦可，預設null表示不限制；非預期(0、負數、Infinity、超過2147483647、'0x10'、包裝物件、非數字等)視為未給而改用預設null(不限時，不報錯、不夾至上限；Infinity不代表有限的逾時)；逾時觸發時會調用execProcessKillPid強制關閉子進程及其子孫程序，並reject回傳逾時訊息；樹殺後3秒仍未收到子進程之close(例如子進程已結束而其衍生之行程仍握著管線、或樹殺失敗而子進程仍存活)時，不再等待，逕以同樣之逾時訊息(已收到之輸出)reject並銷毀管線，onTrace之settle事件同為reason 'timeout'(code為null)，子進程其後真正結束時另有exit事件；逾時為強制終止，子程序無從自行收尾，其暫存檔會留下：如單檔打包之程式(PyInstaller之onefile)執行時解開至系統暫存夾之資料夾(_MEI開頭)不會移除，須由呼叫端另行清理，或給opt.useTmpFolder使其隨該次呼叫刪除
 * @param {AbortSignal} [opt.signal=null] 輸入取消執行用之AbortSignal，中止時以與opt.timeout相同之方式(execProcessKillPid)強制關閉子進程及其子孫程序，待終止程序回報且子進程已close後以signal.reason(原值，abort()未給者為名稱'AbortError'之DOMException)reject，以signal.aborted判別取消，已收到之輸出不附於拒絕值(需要者用cbStdout、cbStderr)；呼叫時已中止者不起任何子程序即reject，查詢字碼頁期間中止者亦不起子程序；中止、逾時、自然結束以先發生者定案，逾時已觸發或子進程已close後之中止不生作用，並移除於signal上之監聽；終止程序回報後3秒仍未收到close(情形同opt.timeout)時不再等待，逕行reject並銷毀管線，此時衍生行程可能仍在執行；終止程序至多等15秒；給了而非AbortSignal者(AbortController、形狀相似之物件等)不起子程序而reject'invalid opt.signal: must be an AbortSignal'，undefined與null視為未給；強制終止使子程序無從收尾，其暫存檔之處理同opt.timeout，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeout或opt.codeCmd為非預期之輸入(不含未給)時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程同一鍵只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {String} [opt.cwd=process.cwd()] 輸入子進程工作目錄字串(同execCli)，預設process.cwd()，非非空字串時亦用預設；三種模式皆生效('exec'為shell之工作目錄)；不存在或非資料夾時(符號連結與junction依其目標判定)reject為`spawn[ENOENT]:\ninvalid cwd: must be an existing folder`(未能啟動子程序，onTrace之settle其reason為'spawn')；Windows之工作目錄長度上限為258字元(MAX_PATH)，過長者系統以ENOENT拒絕(與找不到執行檔同碼)，reject為`spawn[ENOENT]:\ninvalid cwd: must not be longer than 258 characters on Windows`；包裝字串(new String)不拆包，請傳原始字串(同execCli，R-WRAPPER-01規則3)，node拒收時reject為`spawn[ERR_INVALID_ARG_TYPE]:\noperation failed (code ERR_INVALID_ARG_TYPE)`
 * @param {Object} [opt.env=undefined] 輸入本次呼叫額外注入之環境變數物件，三種模式皆生效，會併入process.env之後(同名以此為準)，僅作用於該次子程序而不影響本進程之process.env，故並行呼叫可各自帶不同值；值為undefined代表移除該變數，值為null會成為字面字串'null'故建議勿傳，其餘值轉為字串；Windows下環境變數不分大小寫，同名不同大小寫(如Path與PATH)亦視為同名覆蓋；非物件視為未給；鍵或值讀取拋錯時於建立子程序之前reject'invalid opt.env: must be a readable object'；與execCli之差異為不另加PYTHONIOENCODING，要使Python以utf-8輸出者自行給{ PYTHONIOENCODING: 'utf-8' }；預設undefined代表沿用process.env
 * @param {Boolean} [opt.useTmpFolder=false] 輸入是否為本次子程序建立專用之暫存資料夾布林值，須恰為true才生效。為true時於系統暫存資料夾內建立名稱唯一之空資料夾，以環境變數TEMP與TMP(Windows)或TMPDIR(其他平台)給子程序，子程序結束後連同內容刪除，並於刪除處理完才resolve或reject；刪除失敗者重試至多約2秒，仍失敗不影響結果，只由onTrace之cleanup事件回報；逾時或中止後不再等待而逕行reject者(見opt.timeout)，待子程序真正結束時才刪除。opt.env已給同名變數者(Windows不分大小寫，值為undefined亦算已給)以opt.env為準而不建立資料夾；無法建立者不起子程序而reject(見回傳)。用於會在系統暫存資料夾留下檔案之程式，例如單檔打包之程式(PyInstaller之onefile)於逾時或中止時留下之_MEI資料夾。本程序於子程序結束之前就結束者(含被強制終止)，該資料夾會留下，其名稱以'wsemi-exec-'起首；衍生行程仍在使用其內檔案者亦可能刪不掉；子程序經COM起動之程式亦繼承TEMP，其暫存檔落入專用資料夾，該程式仍在時整個資料夾刪不掉；只刪本次所建之資料夾，已被換成別的項目者不刪。預設false，不建立資料夾，子程序之環境變數不變
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，事件不含args之內容；type為'spawn'時為子程序已建立(含mode為執行模式字串、pid為子程序pid數字，無pid者為null；exec模式之pid為shell之pid)，'data'時為收到stdout或stderr之一個chunk並已解碼(含which為'out'或'err'、bytes為chunk位元組數、text為解碼後字串，該chunk僅含尚未完整之多位元組序列時為空字串；於呼叫cbStdout、cbStderr之前通知)，'switch'時為codeCmd為'auto'之該串流首次遇到非utf-8位元組而改用系統字碼頁(含which、label為改用之解碼標籤；每串流至多一次，通知於觸發改判之那個data事件之前)，'timeout'時為已達opt.timeout而即將殺子進程(含ms為逾時毫秒數)，'kill'時為逾時或中止而即將調用execProcessKillPid殺整棵程序樹(含pid；不轉傳onTrace，其事件不混入本回調)，'settle'時為即將resolve或reject(含ok為是否resolve、reason為落定原因字串、code為子程序離開碼數字，因訊號結束或未執行至結束者為null；reason為'ok'代表離開碼0而resolve，'code'代表離開碼非0，'timeout'代表逾時，'abort'代表由opt.signal中止(code恆為null)，'signal'代表opt.signal無效，'spawn'代表無法啟動子程序(同步拋錯、error事件或取系統字碼頁失敗；error事件者其後node仍會發出之close不再通知，故每次呼叫至多一個settle)，'args'代表args無效(型別不符、元素無效或含NUL)，'prog'代表prog無效(非有效字串、含NUL、spawn模式含引號)，'tmpFolder'代表opt.useTmpFolder為true而無法建立資料夾)，'exit'時為終止程序後3秒仍未收到close而已逕行reject者，其子程序真正結束(含pid；code為離開碼數字，因訊號結束者為null；signal為訊號名稱字串，非因訊號結束者為null)，於settle之後通知一次，按時收到close者沒有此事件；此事件只表示該子程序本身已結束，其衍生之行程可能仍在執行(子程序早已結束而衍生行程仍握著管線者，逕行reject並銷毀管線後隨即通知)；本程序先結束者不通知，等候此事件不使本程序延後結束，'cleanup'時為opt.useTmpFolder所建之資料夾已處理完(含ok為是否已不存在、code為失敗之錯誤碼字串，成功或失敗而無錯誤碼者為null、n為嘗試刪除之次數)，於settle之前通知，已逕行reject者於exit之後通知；opt不可讀者(含onTrace屬性之getter拋錯)屬取得回調前之失敗，reject說明字串且不通知；除逕行reject後之exit與cleanup外，事件皆於resolve或reject之前通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響本函數，預設null
 * @returns {Promise} 回傳Promise，resolve回傳stdout與stderr依到達順序合併之字串，不另加換行，子程序自己的換行原樣保留；reject回傳錯誤訊息字串：離開碼非0時為`code[N]:\n訊息`，訊息為子程序之輸出，子程序因訊號結束時N為null；逾時為`timeout[Nms]:\n訊息`；由opt.signal中止者為signal.reason之原值(不一定是字串)；無法啟動子程序時(找不到執行檔、權限不足、非有效執行檔、參數過長、系統資源用盡等)為`spawn[錯誤碼]:\n訊息`，Node原生錯誤(帶錯誤碼者)之訊息改為固定詞彙加錯誤碼`operation failed (code ENOENT)`，不含執行檔路徑、args與環境變數之內容(V20)；cwd不存在或非資料夾時訊息為`invalid cwd: must be an existing folder`，Windows上過長時為`invalid cwd: must not be longer than 258 characters on Windows`；子程序執行中其stdout或stderr管線讀取失敗(罕見)時輸出已不完整，以失敗落定並結束子程序；prog無效(非有效字串、含NUL、spawn模式含引號)、args無效(型別不符、元素無效、含NUL)時為固定說明字串(格式見prog與args參數，不含其值)，皆於建立子程序之前；opt.signal無效時為`invalid opt.signal: must be an AbortSignal`；opt.useTmpFolder為true而無法建立資料夾時為`tmpFolder[錯誤碼]:\ncan not create a temporary folder for the child process`，不起子程序；opt不可讀(opt或其選項值之getter拋錯、已撤銷之Proxy等)時為固定說明字串`invalid opt: must be a readable object`(不含呼叫端所拋出之文字)；本函數不同步拋錯
 * @example
 * //need test in nodejs
 *
 * if (true) {
 *     let prog = 'taskkill'
 *     let args = ['/pid', '{pid}', '/T', '/F']
 *     let r = await execProcess(prog, args) //預設spawn
 * }
 *
 * if (true) {
 *     //Windows主控台程式之輸出為主控台字碼頁(中文系統為big5), 給codeCmd:'auto'可自動判定, 或直接給'big5'; 以ANSI字碼頁輸出之程式給'ansi'
 *     let r = await execProcess('tasklist', ['/FI', 'IMAGENAME eq node.exe'], { codeCmd: 'auto' })
 * }
 *
 * if (true) {
 *     //以AbortSignal取消, 子程序與其子孫皆結束後以signal.reason拒絕
 *     let ac = new AbortController()
 *     setTimeout(() => {
 *         ac.abort('user canceled')
 *     }, 1000)
 *     try {
 *         await execProcess(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { signal: ac.signal })
 *     }
 *     catch (err) {
 *         console.log(ac.signal.aborted, err)
 *         // => true user canceled
 *     }
 * }
 *
 * if (true) {
 *     //execFile與spawn之args須為陣列, 每個元素為一個參數; 給字串會被當成單一參數而失敗
 *     //密碼置於命令列參數時同機其他使用者可由程序列表看到; 失敗訊息不含args, 但子程序自身之輸出可能回顯
 *     let prog = `C:\\Program Files\\7-Zip\\7z.exe`
 *     let pw = 'AbcD1234'
 *     let args = ['a', 'abc.7z', 'abc.txt', `-p${pw}`]
 *     execProcess(prog, args, { mode: 'execFile' })
 *         .then(function(data) {
 *             console.log('then', data)
 *         })
 *         .catch(function(data) {
 *             console.log('catch', data)
 *         })
 * }
 *
 */
function execProcess(prog, args, opt = {}) {

    //mode
    // spawn: 非同步執行命令，適合處理大量資料或長時間執行的程式，輸出以串流方式處理。spawnSync 為 spawn 的同步版本。
    // exec: 在 shell 中非同步執行命令，輸出被緩衝，適合輸出量較小的情況。execSync 為 exec 的同步版本。
    // execFile: 直接執行可執行檔案，不經過 shell，非同步執行，適合執行已知的可執行檔案。execFileSync 為 execFile 的同步版本。
    //pm
    let pm = genPm()

    //opt之讀取與判型一律於此try內: 拋錯者(opt或其選項值之getter拋錯、已撤銷之Proxy等不可讀之輸入)以reject說明字串回報, 不同步拋錯
    //各選項先讀為暫存v再判型, 判型通過才指定; 回調於此判型一次(非函數者為undefined), 其後監聽器內之判型不再觸及呼叫端之值
    let mode = 'spawn'
    let cbStdout
    let cbStderr
    let codeCmd
    let cc = null
    let bCodeCmdBad = false
    let useChcp = false
    let timeout = null
    let cwd
    let env //opt.env之快照, 未給者為undefined而不傳env(沿用本進程之process.env)
    let useTmpFolder = false
    let trace = null

    //signal, 未給為null; 給了而無效者無從取消故拒絕, 不視為未給(於prog、args之後回報, 見下方)
    let { err: msgSignal, v: signal = null } = readNewKey(opt, 'signal', isAbortSignal, 'an AbortSignal')

    //rd, 以getOptReader讀opt(dspec V4、R-EXEC-OWNOPT-01): 只讀一般物件之自有屬性、每鍵只取一次, 繼承鍵(如被汙染之Object.prototype)不洩入; 非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給(同空物件); getOptReader本身不拋錯
    //  各鍵經execOptRead讀, 其getter拋錯者(不可讀)拋出, 由下方catch以固定訊息reject(同修前)
    //dbg, debug與funLog已由getOptReader於入口讀過(讀取拋錯一律視為未給, 不外拋), 其後不再讀opt(V11)
    //  keys於入口依序預讀全部業務鍵(getOptReader規則3: 順序為keys之各鍵、debug、funLog), 使opt.debug晚於全部業務鍵、各鍵與debug皆只讀一次(V11、排程第437項①)
    let rd = getOptReader('wsemi execProcess', opt, { keys: ['mode', 'cbStdout', 'cbStderr', 'codeCmd', 'useChcp', 'timeout', 'cwd', 'env', 'useTmpFolder', 'onTrace'] })
    let dbg = { debug: rd.debug, funLog: rd.funLog }

    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①); 其後之鍵讀取拋錯而reject時亦於reject前警告(同修前)
    let col = optVal.defer()
    try {
        let v

        //opt本身不可讀(已撤銷之Proxy等)即reject固定訊息(同修前)
        execOptChk(rd)

        //mode
        v = execOptRead(rd, 'mode')
        mode = (v === 'spawn' || v === 'exec' || v === 'execFile') ? v : 'spawn'
        // console.log('mode',mode)

        //cbStdout, cbStderr
        v = execOptRead(rd, 'cbStdout')
        cbStdout = isfun(v) ? v : undefined
        v = execOptRead(rd, 'cbStderr')
        cbStderr = isfun(v) ? v : undefined

        //codeCmd, 正規化為{ mode, label }, 非有效字串為utf-8; 有效字串但不支援之標籤(null)依K3視為未給而改用預設utf-8, 不報錯、不回顯標籤(opt.debug為true時於下方警告)
        codeCmd = execOptRead(rd, 'codeCmd')
        cc = codec.normalizeCodeCmd(codeCmd)
        if (cc === null) {
            bCodeCmdBad = true
            cc = codec.normalizeCodeCmd(undefined)
        }

        //useChcp
        v = execOptRead(rd, 'useChcp')
        useChcp = isbol(v) ? v : false

        //timeout, 有效則取Number(v), 非預期(含Infinity、超出計時器上限、0、負數)改用預設null(不限時), 不夾至上限
        v = execOptRead(rd, 'timeout')
        timeout = col.take(v, null, RULE_TIMEOUT)

        //cwd, 非空字串才採用(同execCli), 否則為undefined即本進程之工作目錄(同未給時之既有行為)
        v = execOptRead(rd, 'cwd')
        //  於呼叫當時定案為絕對路徑(R-FS-CWD-01): 啟動失敗之判定於其後之事件內
        cwd = isestr(v) ? fsPathAbs(v, path) : undefined

        //env, 判型與快照同execCli: 非物件視為未給, 內容不可讀者以'invalid opt.env: must be a readable object'回報; 併入process.env於啟動當下進行
        v = execOptRead(rd, 'env')
        env = isobj(v) ? snapEnv(v) : undefined

        //useTmpFolder, 恰為true才生效
        useTmpFolder = execOptRead(rd, 'useTmpFolder') === true

        //trace, 觀察回調(opt.onTrace), 未給時為null; 置於其餘選項之讀取之後, 使opt不可讀之既有失敗路徑不變; 以入口讀得之自有屬性組成物件交給getTrace(不讓getTrace讀呼叫端之opt)
        trace = getTrace({ onTrace: execOptRead(rd, 'onTrace') })

        //opt之讀取皆已完成, 至多輸出一次警告(debug與funLog已於入口讀過)
        col.flush(dbg)

    }
    catch (err) {
        col.flush(dbg) //已收集之數值鍵警告(debug與funLog之讀取拋錯一律視為未給, 不外拋)
        pm.reject(unreadableMsg(err, 'invalid opt: must be a readable object')) //固定訊息, 不含呼叫端getter所拋出之文字(V20)
        return pm
    }

    //check prog, 必須參數, 三種模式一致(R-EXEC-ARG-01): 須為非空之原始字串且不含NUL, 不轉型(K4、K5; exec模式不再把undefined、null、物件轉成字串當指令), 無效以固定訊息reject(V19、V20: 不含prog之值), 先於任何子程序之建立(V17, 含取系統字碼頁之chcp)
    //  spawn不經shell, prog以引號起頭或結尾會被當成檔名之一部分, 同樣於啟動前reject; 不同步拋錯
    let msgProg = chkFsPath(prog, 'prog')
    if (msgProg === null && mode === 'spawn') {
        let cr = strleft(prog, 1)
        let cl = strright(prog, 1)
        if (cr === `"` || cl === `"` || cr === `'` || cl === `'`) {
            msgProg = 'invalid prog: must not start or end with a quote in spawn mode'
        }
    }
    if (msgProg !== null) {
        if (trace) {
            trace('settle', { ok: false, reason: 'prog', code: null })
        }
        pm.reject(msgProg)
        return pm
    }

    //check args, 須為陣列(可為空陣列)或原始字串(可為空字串), 空陣列與空字串代表無參數; 陣列元素須為字串(不含NUL)或有限數字(轉為十進位字串, 檢測之值即使用之值), 其餘種類不轉型而視為無效
    //  先於任何子程序之建立, 不同步拋錯, 訊息只帶索引不帶值; 判型或讀取元素拋錯(已撤銷之Proxy、getter)視同型別不符; 每個元素只讀一次並以快照使用
    let msgArgs = null
    let bArgsStr = false //非空字串型args於exec模式視為呼叫端已自組之指令列
    let list = []
    try {
        if (typeof args === 'string') {
            if (args.includes('\0')) {
                msgArgs = 'invalid args: must not contain a NUL character'
            }
            else if (args !== '') {
                bArgsStr = true
                list = [args]
            }
        }
        else if (Array.isArray(args)) { //不用isarr(以Object.prototype.toString判定, 帶Symbol.toStringTag之物件可偽冒為陣列而以空參數放行)
            let n = args.length
            if (!isArrayLengthOk(args, n)) {
                //陣列Proxy謊報length(R-ARRAY-LENGTH-01): 原NaN即以空參數執行指令, 少報即少傳參數
                msgArgs = 'invalid args: must be an array or a string'
                n = 0
            }
            for (let i = 0; i < n; i++) {
                let v = args[i]
                if (typeof v === 'string') {
                    if (v.includes('\0')) {
                        msgArgs = `invalid args[${i}]: must not contain a NUL character`
                        break
                    }
                    if (mode === 'exec' && hasLineBreak(v)) { //cmd.exe無法於參數內表示換行, 照送會使其後之參數與指令全部不執行而仍得離開碼0
                        msgArgs = `invalid args[${i}]: must not contain a line break in exec mode`
                        break
                    }
                    list.push(v)
                }
                else if (typeof v === 'number' && Number.isFinite(v)) {
                    list.push(String(v))
                }
                else {
                    msgArgs = `invalid args[${i}]: must be a string or a valid number`
                    break
                }
            }
        }
        else {
            msgArgs = 'invalid args: must be an array or a string'
        }
    }
    catch (err) {
        msgArgs = 'invalid args: must be an array or a string'
    }
    if (msgArgs !== null) {
        if (trace) {
            trace('settle', { ok: false, reason: 'args', code: null })
        }
        pm.reject(msgArgs)
        return pm
    }
    args = list

    //check signal, 無效或呼叫時已中止者皆不起任何子程序(含取字碼頁之子指令); 中止以signal.reason之原值reject
    let rejectAbort = () => {
        if (trace) {
            trace('settle', { ok: false, reason: 'abort', code: null })
        }
        pm.reject(signal.reason)
    }
    if (msgSignal !== null) {
        if (trace) {
            trace('settle', { ok: false, reason: 'signal', code: null })
        }
        pm.reject(msgSignal)
        return pm
    }
    if (signal !== null && signal.aborted) {
        rejectAbort()
        return pm
    }

    //check mode(K3已正規化, 實為不可達之防線, 訊息不帶值)
    if (!arrHas(mode, ['spawn', 'exec', 'execFile'])) {
        pm.reject(`invalid opt.mode: must be one of 'spawn', 'exec', 'execFile'`)
        return pm
    }

    //codeCmd非預期(有效字串但不支援之編碼)已改用預設, opt.debug為true時警告一次(固定詞彙, 不含標籤之值; 警告出口為opt.funLog或console.warn; 讀取debug與funLog拋錯一律視為不警告)
    if (bCodeCmdBad) {
        if (dbg.debug) {
            parseNumOpt.warnOnce('execProcess|invalid|opt.codeCmd', `[wsemi execProcess] invalid opt.codeCmd: must be a supported encoding label, 'system', 'ansi' or 'auto', using default 'utf8'`, { fn: 'execProcess', reason: 'invalid', key: 'opt.codeCmd' }, dbg.funLog)
        }
    }

    //start, 建立子進程並接線, labelSystem為查得之字碼頁標籤('auto'與'system'為主控台字碼頁, 'ansi'為ANSI字碼頁), codeCmd為固定標籤時不需要
    let start = (labelSystem) => {

        //traceAll, 落定後仍須通知者(exit、cleanup)用, trace於落定後會改為null
        let traceAll = trace

        //tmp, 子程序專用之暫存夾(R-EXEC-TMPFOLDER-01), null為不使用; opt.env已給同名變數者以其為準而不建立; 建立失敗者不起子程序
        let tmp = null
        if (useTmpFolder && !hasTmpEnv(env)) {
            let t = createTmpFolder()
            if (t.tmp === null) {
                if (trace) {
                    trace('settle', { ok: false, reason: 'tmpFolder', code: null })
                }
                pm.reject(`tmpFolder[${t.code}]:\ncan not create a temporary folder for the child process`)
                return
            }
            tmp = t.tmp
        }

        //cleanThen, 刪除暫存夾(至多一次)後執行fun; 不使用暫存夾者同步執行, 時序與事件不變
        let pmClean = null
        let cleanThen = (fun) => {
            if (tmp === null) {
                fun()
                return
            }
            if (pmClean === null) {
                pmClean = removeTmpFolder(tmp).then((c) => {
                    if (traceAll) {
                        traceAll('cleanup', c)
                    }
                })
            }
            pmClean.then(fun)
        }

        //r
        let r = null
        try {

            //optEnv, 給了opt.env才帶env鍵; 不同於execCli不另加PYTHONIOENCODING(輸出之編碼由codeCmd決定, 給不給env不應改變子程序之輸出編碼)
            let optEnv = env === undefined ? {} : { env: mergeEnv(process.env, env) }
            if (tmp !== null) {
                optEnv = { env: mergeEnv(optEnv.env === undefined ? process.env : optEnv.env, tmp.env) }
            }

            //prog與args已於入口檢測(原始字串、不含NUL、元素為字串, 檢測之值即使用之值), 此處不再轉型
            if (mode === 'spawn') {
                // console.log('mode',mode)
                r = cp.spawn(prog, args, {
                    cwd,
                    windowsHide: true, //執行的主程序若沒有主控台調用執行程序就不會有視窗, 但若通過pm2執行會有, 須設定windowsHide=true
                    shell: false,
                    ...optEnv,
                }) //spwan的prog與args內檔案, 都不需要用單/雙引號括住, 已內建處理機制, 額外添加單/雙引號會導致錯誤
            }
            else if (mode === 'exec') {
                // console.log('mode',mode)
                let cpre = ''
                if (useChcp) {
                    cpre = `cmd /c chcp 65001>nul &&`
                }
                //cprog, 含空白且未含雙引號者以雙引號包住, 其餘原樣(可為shell語法)
                //cargs, 陣列型args之元素經quoteShellArg使其與spawn、execFile之參數語意一致; 字串型args為呼叫端自組之指令列, 原樣串接
                let cprog = /\s/.test(prog) && !prog.includes('"') ? `"${prog}"` : prog
                let cargs = bArgsStr ? args[0] : args.map((s) => quoteShellArg(s)).join(' ')
                //ctail, 只於Windows加'& exit'(cmd.exe之循序執行); 其他平台之'&'為轉至背景執行, 會使離開碼恆為0(R-EXEC-POSIX-01)
                let ctail = process.platform === 'win32' ? ' & exit' : ''
                // console.log(`${cpre} ${cprog} ${cargs}${ctail}`)
                r = cp.exec(`${cpre} ${cprog} ${cargs}${ctail}`, {
                    cwd,
                    windowsHide: true, //執行的主程序若沒有主控台調用執行程序就不會有視窗, 但若通過pm2執行會有, 須設定windowsHide=true
                    encoding: 'buffer', //以Buffer接收, 與spawn走同一條解碼路徑; 若交給node之encoding, 其不支援big5等且不認識之編碼會被靜默忽略
                    ...optEnv,
                })
            }
            else if (mode === 'execFile') {
                // console.log('mode',mode)
                r = cp.execFile(prog, args, {
                    cwd,
                    windowsHide: true, //執行的主程序若沒有主控台調用執行程序就不會有視窗, 但若通過pm2執行會有, 須設定windowsHide=true
                    encoding: 'buffer', //同exec
                    ...optEnv,
                })
            }
        }
        catch (err) {
            //同步拋錯(EPERM、UNKNOWN、ENAMETOOLONG等), 帶錯誤碼之Node原生錯誤改固定詞彙加錯誤碼(fixed, 不含路徑與參數值, R-EXEC-FAIL-01規則15); 無錯誤碼而拋出非Error之值者保留該值之文字(_execThrownMsg); cwd不存在所致之ENOENT改指cwd(R-EXEC-FAIL-01規則7)
            let e = execSpawnError(err, { cwd, fixed: true })
            cleanThen(() => {
                if (trace) {
                    trace('settle', { ok: false, reason: 'spawn', code: null })
                }
                pm.reject(`spawn[${e.code}]:\n${execThrownMsg(e, err)}`)
            })
            return
        }

        //spawn事件, 子程序已建立; 建立失敗者(EMFILE、ENFILE、找不到執行檔等)無pid, 其失敗由下方error回報
        if (trace) {
            trace('spawn', { mode, pid: typeof r.pid === 'number' ? r.pid : null })
        }

        //timer, bTimeout, 逾時計時器於下方設定, 先宣告供error與close使用
        let timer = null
        let bTimeout = false
        let stuckTimer = null //逾時樹殺後之強制定案計時器(close遲未到時)
        let bStuck = false //已由強制定案落定(逾時或中止後仍無close), 其後之close不重複落定, 只通知exit
        let ab = null //opt.signal之中止處理, 於下方各監聽與計時器設定完成後建立

        //error, 須於存取stdout與stderr前監聽: node對EMFILE、ENFILE不建立stdio即於nextTick發出'error', 先存取會拋TypeError且'error'無人監聽而拉倒程序
        //  可能為'找不到可執行檔','權限不足','系統資源用盡'等, node所附之spawnargs含完整參數(exec模式為整條指令列), 故轉為不含參數值之字串
        let onErr = (err) => {
            if (timer !== null) {
                clearTimeout(timer)
            }
            if (ab !== null) {
                if (ab.aborted()) {
                    return //中止先發生: 由中止定案
                }
                ab.off()
            }
            let e = execSpawnError(err, { cwd, fixed: true }) //cwd不存在所致之ENOENT改指cwd(R-EXEC-FAIL-01規則7); 帶錯誤碼之原生錯誤改固定詞彙(規則15)
            let t = trace
            trace = null //落定後node仍會發出close(無法啟動者error後必有close), 不再通知
            let end = () => {
                if (t) {
                    t('settle', { ok: false, reason: 'spawn', code: null })
                }
                pm.reject(`spawn[${e.code}]:\n${e.message}`)
            }
            if (typeof r.pid === 'number') {
                end() //執行中之管線讀取失敗: 子程序仍在, 暫存夾於close後才刪除
                return
            }
            cleanThen(end)
        }
        r.on('error', onErr)

        //stdout與stderr之error: 無法啟動時(如Windows之工作目錄達260字元)node除行程之error外, 另於已建立之管線發出error(ENOTCONN), 無人監聽即成未捕捉例外而結束本行程; 此時已由上方落定, 不重複處理. 執行中之讀取失敗(罕見)則輸出不完整, 以失敗落定並結束子程序
        for (let s of [r.stdout, r.stderr]) {
            if (s) {
                s.on('error', (err) => {
                    if (typeof r.pid !== 'number') {
                        return
                    }
                    onErr(err)
                    execProcessKillPid(r.pid)
                        .catch(() => {}) //pid可能已結束, 忽略error
                })
            }
        }

        //stdin, 立即結束(同execCli): 不結束則會讀標準輸入之子程序永久等待; 子程序先結束或未能啟動時寫端會發出'error', 須先監聽才不成為未捕捉例外; EMFILE、ENFILE時node未建立(undefined)
        if (r.stdin) {
            r.stdin.on('error', () => {})
            r.stdin.end()
        }

        //decOut, decErr, stdout與stderr各持一個串流解碼器, 多位元組字元跨chunk時由解碼器暫存, 不會被切成U+FFFD
        let label = cc.label
        if (cc.mode === 'system' || cc.mode === 'ansi') {
            label = labelSystem
        }
        else if (cc.mode === 'auto') {
            label = 'auto'
        }
        let decOut = codec.createDecoder(label, { labelSystem })
        let decErr = codec.createDecoder(label, { labelSystem })

        //segs, 依到達順序保存各chunk解碼後之字串, 'auto'時另保存原始chunk, 供該串流改判為系統字碼頁後重播
        let segs = []
        let retain = (cc.mode === 'auto')

        //onData, 解碼後推入segs並回呼, 空字串(該chunk僅含尚未完整之多位元組序列)不回呼
        let onData = (which, dec, cb) => {
            let bSwitch = false //該串流是否已通知過switch事件
            return (data) => {
                let buf = data
                if (!Buffer.isBuffer(buf)) {
                    buf = Buffer.from(String(buf))
                }
                let text = dec.write(buf)
                if (trace) {
                    //switch為判定(首次遇到非utf-8位元組而改用系統字碼頁), data為其結果, 皆早於回調cb
                    if (dec.switched && !bSwitch) {
                        bSwitch = true
                        trace('switch', { which, label: dec.label })
                    }
                    trace('data', { which, bytes: buf.length, text })
                }
                segs.push({ which, text, buf: retain ? buf : null })
                if (text !== '' && cb !== undefined) { //cb已於入口判型(函數或undefined), 監聽器內不再判型呼叫端之值(值於入口後撤銷時判型會拋出)
                    callUser(cb, text)
                }
            }
        }

        //stdout data, EMFILE、ENFILE時node未建立stdio(undefined), 由上方error回報
        if (r.stdout) {
            r.stdout.on('data', onData('out', decOut, cbStdout))
        }

        //stderr data, 太多程式把warning或log輸出到stderr, 已無法視為有err發生
        if (r.stderr) {
            r.stderr.on('data', onData('err', decErr, cbStderr))
        }

        //buildMsg, 於close時收尾: 各解碼器flush, 'auto'且已改判之串流以全新解碼器重播原始chunk, 最後依到達順序合併, 不另加換行(chunk切點由作業系統決定, 附加換行會落在子程序輸出的任意位置)
        let buildMsg = () => {
            let flush = (which, dec, cb) => {
                let text = dec.end()
                if (text === '') {
                    return
                }
                segs.push({ which, text, buf: null })
                if (cb !== undefined) { //同onData, 不再判型呼叫端之值(判型拋出亦會中斷close之收尾)
                    callUser(cb, text) //收尾時回調拋錯不得中斷close之收尾(否則本函數永不落定)
                }
            }
            flush('out', decOut, cbStdout)
            flush('err', decErr, cbStderr)
            if (retain) {
                //改判前已以utf-8解出之片段須一併改判, 且系統字碼頁之多位元組字元可能跨chunk, 故以單一串流解碼器自頭重播該串流全部chunk; 已回呼之字串不追溯
                let replay = (which, dec) => {
                    if (!dec.switched) {
                        return
                    }
                    let fd = codec.createDecoder(dec.label)
                    let last = null
                    for (let seg of segs) {
                        if (seg.which !== which) {
                            continue
                        }
                        seg.text = (seg.buf !== null) ? fd.write(seg.buf) : ''
                        last = seg
                    }
                    let text = fd.end()
                    if (text !== '' && last !== null) {
                        last.text += text
                    }
                }
                replay('out', decOut)
                replay('err', decErr)
            }
            let cmsg = ''
            for (let seg of segs) {
                cmsg += seg.text
            }
            return cmsg
        }

        // //exit, 會比close先觸發故不使用
        // r.on('exit', (code) => {
        //     // console.log('exit code', code)
        // })

        //timer, 若有設定timeout, 逾時觸發時調用execProcessKillPid殺整棵程序樹
        if (timeout !== null) {
            timer = setTimeout(() => {
                bTimeout = true
                ab.off() //逾時先發生: 其後之中止不生作用
                if (trace) {
                    trace('timeout', { ms: timeout })
                }
                if (r && r.pid) {
                    //fire-and-forget, 殺掉子進程後close/error事件會接著觸發, 由bTimeout決定reject訊息; 不轉傳onTrace, 其事件流不混入本回調
                    if (trace) {
                        trace('kill', { pid: r.pid })
                    }
                    execProcessKillPid(r.pid)
                        .catch(() => {}) //pid可能已結束, 忽略error

                    //保險(同execCli之3秒強制定案): 子程序已結束而其衍生之行程仍握著管線、或樹殺失敗而子程序仍存活時, close不會來, 不定案則永遠pending; 逾3秒仍無close即以逾時訊息(已收到之輸出)reject並銷毀管線
                    //unref確保正常情況(close立即觸發, 此計時器已被清除)不致延後程序結束
                    stuckTimer = setTimeout(() => {
                        if (bStuck) {
                            return
                        }
                        bStuck = true
                        let cmsgStuck = buildMsg()
                        if (trace) {
                            trace('settle', { ok: false, reason: 'timeout', code: null })
                        }
                        pm.reject(`timeout[${timeout}ms]:\n${cmsgStuck}`)
                        for (let s of [r.stdin, r.stdout, r.stderr]) {
                            try {
                                s.destroy()
                            }
                            catch (err) {}
                        }
                    }, 3000)
                    stuckTimer.unref()
                }
            }, timeout)
        }

        //close
        r.on('close', (code, sig) => {
            // console.log('close code', code)
            if (timer !== null) {
                clearTimeout(timer)
            }
            if (stuckTimer !== null) {
                clearTimeout(stuckTimer)
            }
            if (bStuck) {
                execExitTrace(traceAll, r.pid, code, sig) //已由強制定案落定, 只通知子程序已結束(R-EXEC-EXIT-01)
                cleanThen(() => {})
                return
            }
            if (ab.aborted()) {
                ab.closed() //中止先發生: 待終止程序回報後由下方onEnd落定
                return
            }
            ab.off()
            let cmsg = buildMsg()
            cleanThen(() => {
                if (bTimeout) {
                    if (trace) {
                        trace('settle', { ok: false, reason: 'timeout', code: typeof code === 'number' ? code : null })
                    }
                    pm.reject(`timeout[${timeout}ms]:\n${cmsg}`)
                }
                else if (code !== 0) {
                    if (trace) {
                        trace('settle', { ok: false, reason: 'code', code: typeof code === 'number' ? code : null })
                    }
                    pm.reject(`code[${code}]:\n${cmsg}`)
                }
                else {
                    if (trace) {
                        trace('settle', { ok: true, reason: 'ok', code: 0 })
                    }
                    pm.resolve(cmsg)
                }
            })
        })

        //ab, 中止時清逾時計時器並終止整棵程序樹, 待其結束後以signal.reason落定; 已收到之輸出不附於拒絕值(拒絕值為呼叫端之原值)
        ab = execAbort(signal, {
            pid: r.pid,
            onStart: () => {
                clearTimeout(timer)
                if (trace && typeof r.pid === 'number') {
                    trace('kill', { pid: r.pid })
                }
            },
            onEnd: (stuck) => {
                let end = () => {
                    rejectAbort()
                    trace = null //已落定, 其後仍可能到達之輸出不再通知
                }
                if (!stuck) {
                    cleanThen(end)
                    return
                }
                bStuck = true //子程序可能仍在: 立即落定, exit與暫存夾之刪除留待其後之close
                end()
                for (let s of [r.stdin, r.stdout, r.stderr]) {
                    try {
                        s.destroy()
                    }
                    catch (err) {}
                }
            },
        })

    }

    //字碼頁僅'auto'、'system'(主控台字碼頁)與'ansi'(ANSI字碼頁)需要, 首次會等查詢完才啟動子進程, 之後為快取; 固定標籤同步啟動, 與既有時序相同
    if (cc.mode === 'fixed') {
        start(null)
    }
    else {
        untilAbort(signal, cc.mode === 'ansi' ? codec.getAnsiCodePage() : codec.getSystemCodePage())
            .then(({ aborted, v }) => {
                if (aborted) {
                    rejectAbort() //查詢期間中止: 不起子程序
                    return
                }
                start(v)
            })
            .catch((err) => {
                let e = execSpawnError(err, { fixed: true })
                if (trace) {
                    trace('settle', { ok: false, reason: 'spawn', code: null })
                }
                pm.reject(`spawn[${e.code}]:\n${e.message}`)
            })
    }

    return pm
}


export default execProcess
