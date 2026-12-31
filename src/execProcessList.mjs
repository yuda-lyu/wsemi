import kit from './_execProcList.mjs'


/**
 * 列出本機目前之全部程序(跨平台，Windows/Linux/macOS)：程序ID、父程序ID、映像名稱、起始時間、記憶體與累計CPU時間，不取命令列(命令列可能含憑證)；opt.useSync為true時改為同步查詢(回傳程序陣列，失敗拋Error)
 *
 * 同步模式以child_process.spawnSync執行子指令，期間整個執行緒不能處理其他事(含計時器與I/O回調)，一般情況用非同步；僅供行程之exit、signal處理器等不可非同步之處使用。兩種模式共用同一套指令、解析、判定與事件(opt.onTrace之種類與次序相同)
 *
 * 資料來源：Windows以PowerShell一次取得(優先以Reflection.Emit動態定義P/Invoke呼叫NtQuerySystemInformation，不編譯C#、不產生暫存檔，不需逐一開啟程序故權限不足之系統程序亦有；失敗、受限語言模式或32位元PowerShell退回Get-CimInstance Win32_Process，欄位與語意相同，耗時隨負載增加)；Linux/macOS以`env LC_ALL=C.UTF-8 TZ=UTC0 ps -A -o pid= -o ppid= -o rss= -o time= -o lstart= -o comm=`(procps與macOS之ps；BusyBox之ps如Alpine精簡映像不支援lstart，查詢即失敗)
 * 清單之完整性依子指令之離開碼與逐列解析(Windows另核對尾標筆數)；procps設有LIBPROC_HIDE_KERNEL者不列核心執行緒
 * 子指令不經shell、Windows隱藏視窗(windowsHide)、逾時即強制結束
 *
 * 清單為一次查詢之快照；失敗不以部分清單代替：指令無法啟動、逾時、離開碼非0、輸出不完整或任一列無法解析、清單為空(至少應含查詢者本身)皆reject
 *
 * 欄位：pid、ppid為整數；name為映像名稱(Windows如'node.exe'，其中pid為0者為'System Idle Process'；Linux之comm取至多15字元(核心執行緒除外，如'kworker/u16:4-ext4-rsv-conversion'較長)，comm為主執行緒之名稱而node 24起一律為'MainThread'，故該名稱者改取執行檔之檔名(如'node'；讀不到者，如他人之行程，仍為'MainThread'；給opt.exec者不改)；macOS取comm之完整路徑之檔名，comm亦可能為程序自訂之argv[0]或'(名稱)'形式)；不提供命令列；startMs為起始時間之毫秒時間戳，系統未提供者為null，Linux/macOS只到秒(Linux之ps以取整秒之開機時刻換算，可比實際早近2秒)；memBytes為常駐記憶體位元組數(Windows之工作集，Linux/macOS之rss)；cpuMs為使用者與核心之累計CPU時間毫秒(ps之time於Linux只到秒)
 * 判斷父子關係時須注意：Windows之ppid於父程序結束後仍留在子程序上而PID會回收，須另以startMs確認子程序不早於父程序
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessList.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀自有屬性)，非預期之輸入視為未給，預設{}
 * @param {Boolean} [opt.useSync=false] 輸入是否同步查詢布林值，須恰為true才同步(只讀自有屬性)，給了而非布林(如'true'、1、null)或讀取拋錯者視為未給取預設false(非同步)，預設false
 * @param {Number} [opt.timeout=30000] 輸入子指令之逾時毫秒數，須為大於0至2147483647之有效數字(可為字串型數字)，小數無條件進位；非預期視為未給，兩種模式之預設相同，預設30000
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，'win32'走PowerShell，其餘走ps，供測試，預設process.platform
 * @param {Function} [opt.exec=null] 輸入執行子指令之函數，供測試以固定輸出驗證，格式為(prog, args, { src, timeout, maxBuffer })=>result(非同步模式可回傳Promise；同步模式回傳Promise視為查詢失敗，因無法等待)，src為'powershell'或'ps'，result為與child_process.spawnSync同形之物件{ status, stdout, error }，stdout為字串或Buffer；拋錯、rejected或回傳非物件視為查詢失敗。預設null為內建執行函數(非同步模式為spawn，同步模式為spawnSync)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }：'run'(即將執行子指令；src、timeout)、'result'(子指令已結束並判定；src、ok、reason為'ok'|'timeout'|'error'|'code'|'parse'|'exec'、code離開碼、errorCode為reason為'error'時之作業系統或node錯誤碼字串如'ENOENT'(取不到錯誤碼、其餘reason與成功皆為null；以它分辨失敗原因，不解析msg)、via為Windows之取得方式'api'|'cim'(其他平台與失敗為'')、count筆數)、'settle'(即將resolve或reject；ok、reason、src、count、msg失敗訊息，成功為空字串)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Promise|Array} 非同步模式(預設)回傳Promise，resolve回傳程序陣列[{ pid, ppid, name, startMs, memBytes, cpuMs }]，依pid由小到大；reject回傳字串，格式為'process list query failed: <src> <原因>'，原因如'timeout[30000ms]'、'error[ENOENT]: ...'、'code[1]'、'unparseable output'、'exec failed: ...'；opt.useSync為true時直接回傳同一程序陣列，查詢失敗拋Error，其message為上列reject之字串(不回傳null、不以空陣列表示失敗)
 * @throws {Error} 僅opt.useSync為true時：查詢失敗
 * @example
 * //need test in nodejs
 *
 * async function test() {
 *     let ps = await execProcessList()
 *     let me = ps.find((p) => p.pid === process.pid)
 *     console.log(me.ppid === process.ppid, me.memBytes > 0)
 *     // => true true
 *
 *     //依映像名稱計數(Windows不分大小寫)
 *     let n = ps.filter((p) => p.name.toLowerCase() === 'node.exe').length
 *     console.log(n >= 1)
 *     // => true
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 * //同步模式(期間整個執行緒不能處理其他事): 值同非同步, 失敗拋Error
 * try {
 *     let ps = execProcessList({ useSync: true })
 *     let names = new Map(ps.map((p) => [p.pid, p.name]))
 *     console.log(names.get(process.pid))
 *     // => node.exe
 * }
 * catch (err) {
 *     //查詢失敗, 不可當成沒有程序
 *     console.log(err.message)
 * }
 *
 */
function execProcessList(opt = {}) {
    return kit.list('execProcessList', opt)
}


export default execProcessList
