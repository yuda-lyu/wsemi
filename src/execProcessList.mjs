import portKit from './_execPortPids.mjs'
import kit from './_execProcList.mjs'


//execDef, 預設執行函數: 同execProcessPortPids(spawn、隱藏視窗、不經shell、逾時即強制結束), stdout由位元組以utf8解碼
let execDef = async (prog, args, o) => {
    let r = await portKit.runCmd(prog, args, o)
    return { status: r.status, stdout: Buffer.from(r.stdout, 'latin1').toString('utf8'), error: r.error }
}


/**
 * 列出本機目前之全部程序(跨平台，Windows/Linux/macOS)：程序ID、父程序ID、映像名稱、起始時間、記憶體與累計CPU時間，不取命令列(命令列可能含憑證)；同步版見execProcessListSync
 *
 * 資料來源：Windows以PowerShell一次取得(優先以Reflection.Emit動態定義P/Invoke呼叫NtQuerySystemInformation，不編譯C#、不產生暫存檔，不需逐一開啟程序故權限不足之系統程序亦有；失敗、受限語言模式或32位元PowerShell退回Get-CimInstance Win32_Process，欄位與語意相同，耗時隨負載增加)；Linux/macOS以`env LC_ALL=C.UTF-8 TZ=UTC0 ps -A -o pid= -o ppid= -o rss= -o time= -o lstart= -o comm=`(procps與macOS之ps；BusyBox之ps如Alpine精簡映像不支援lstart，查詢即失敗)
 * 清單之完整性依子指令之離開碼與逐列解析(Windows另核對尾標筆數)；procps設有LIBPROC_HIDE_KERNEL者不列核心執行緒
 * 子指令不經shell、Windows隱藏視窗(windowsHide)、逾時即強制結束
 *
 * 清單為一次查詢之快照；失敗不以部分清單代替：指令無法啟動、逾時、離開碼非0、輸出不完整或任一列無法解析、清單為空(至少應含查詢者本身)皆reject
 *
 * 欄位：pid、ppid為整數；name為映像名稱(Windows如'node.exe'，其中pid為0者為'System Idle Process'；Linux之comm取至多15字元；macOS取comm之完整路徑之檔名，comm亦可能為程序自訂之argv[0]或'(名稱)'形式)；不提供命令列；startMs為起始時間之毫秒時間戳，系統未提供者為null，Linux/macOS只到秒；memBytes為常駐記憶體位元組數(Windows之工作集，Linux/macOS之rss)；cpuMs為使用者與核心之累計CPU時間毫秒(ps之time於Linux只到秒)
 * 判斷父子關係時須注意：Windows之ppid於父程序結束後仍留在子程序上而PID會回收，須另以startMs確認子程序不早於父程序
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessList.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀自有屬性)，非預期之輸入視為未給，預設{}
 * @param {Number} [opt.timeout=30000] 輸入子指令之逾時毫秒數，須為大於0至2147483647之有效數字(可為字串型數字)，小數無條件進位；非預期視為未給，預設30000
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，'win32'走PowerShell，其餘走ps，供測試，預設process.platform
 * @param {Function} [opt.exec=null] 輸入執行子指令之函數，供測試以固定輸出驗證，格式為(prog, args, { src, timeout, maxBuffer })=>result(可回傳Promise)，src為'powershell'或'ps'，result為與child_process.spawnSync同形之物件{ status, stdout, error }，stdout為字串或Buffer；拋錯、rejected或回傳非物件視為查詢失敗。預設null為內建執行函數
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }：'run'(即將執行子指令；src、timeout)、'result'(子指令已結束並判定；src、ok、reason為'ok'|'timeout'|'error'|'code'|'parse'|'exec'、code離開碼、via為Windows之取得方式'api'|'cim'(其他平台與失敗為'')、count筆數)、'settle'(即將resolve或reject；ok、reason、src、count、msg失敗訊息，成功為空字串)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Promise} 回傳Promise，resolve回傳程序陣列[{ pid, ppid, name, startMs, memBytes, cpuMs }]，依pid由小到大；reject回傳字串，格式為'process list query failed: <src> <原因>'，原因如'timeout[30000ms]'、'error[ENOENT]: ...'、'code[1]'、'unparseable output'、'exec failed: ...'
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
 */
async function execProcessList(opt = {}) {

    let { timeout, platform, exec, trace } = kit.readInput('execProcessList', opt, execDef)

    let src = platform === 'win32' ? 'powershell' : 'ps'
    let c
    try {
        let cmd = kit.buildCmd(platform)
        kit.traceRun(trace, src, timeout)
        let res = await exec(cmd.prog, cmd.args, { src: cmd.src, timeout, maxBuffer: kit.MAX_BUFFER })
        c = kit.classify(cmd.src, res, timeout)
    }
    catch (err) {
        c = kit.classifyThrown(err)
    }
    kit.traceResult(trace, src, c)
    kit.traceSettle(trace, src, c)

    if (!c.ok) {
        return Promise.reject(kit.msgOf(src, c))
    }
    return c.rows
}


export default execProcessList
