import portKit from './_execPortPids.mjs'
import kit from './_execProcList.mjs'
import { isNativePm } from './_pmMarkHandled.mjs'


//execDef, 預設執行函數: 同execProcessPortPidsSync(spawnSync、隱藏視窗、不經shell、逾時或輸出過大即強制結束), stdout由位元組以utf8解碼
let execDef = (prog, args, o) => {
    let r = portKit.runCmdSync(prog, args, o)
    return { status: r.status, stdout: Buffer.from(r.stdout, 'latin1').toString('utf8'), error: r.error }
}


/**
 * 列出本機目前之全部程序之同步版(跨平台，Windows/Linux/macOS)，供行程之exit、signal處理器等不可非同步之處使用，非同步版見execProcessList
 *
 * 資料來源、欄位與判定同execProcessList(兩者共用同一套指令與解析)；子指令以child_process.spawnSync執行，期間阻塞事件迴圈，最久約opt.timeout(預設30000毫秒)
 * 不拋錯：查詢失敗(指令無法啟動、逾時、離開碼非0、輸出不完整或無法解析、清單為空)回傳null，絕不以空陣列表示失敗；失敗訊息(同execProcessList之reject字串)可由opt.onTrace之settle事件之msg取得
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessListSync.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀自有屬性)，非預期之輸入視為未給，預設{}
 * @param {Number} [opt.timeout=30000] 輸入子指令之逾時毫秒數，判定同execProcessList，預設30000
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，'win32'走PowerShell，其餘走ps，供測試，預設process.platform
 * @param {Function} [opt.exec=null] 輸入同步執行子指令之函數，供測試以固定輸出驗證，格式與結果物件同execProcessList之opt.exec；回傳Promise(同步版無法等待)視為查詢失敗。預設null為內建執行函數
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，事件同execProcessList('run'、'result'、'settle')，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Array|null} 回傳程序陣列[{ pid, ppid, name, startMs, memBytes, cpuMs }]，依pid由小到大；查詢失敗回傳null
 * @example
 * //need test in nodejs
 *
 * if (true) {
 *     let ps = execProcessListSync()
 *     if (ps === null) {
 *         //查詢失敗, 不可當成沒有程序
 *     }
 *     else {
 *         let names = new Map(ps.map((p) => [p.pid, p.name]))
 *         console.log(names.get(process.pid))
 *         // => node.exe
 *     }
 * }
 *
 */
function execProcessListSync(opt = {}) {

    let { timeout, platform, exec, trace } = kit.readInput('execProcessListSync', opt, execDef)

    let src = platform === 'win32' ? 'powershell' : 'ps'
    let c
    try {
        let cmd = kit.buildCmd(platform)
        kit.traceRun(trace, src, timeout)
        let res = exec(cmd.prog, cmd.args, { src: cmd.src, timeout, maxBuffer: kit.MAX_BUFFER })
        let native = isNativePm(res) //原生Promise(含原型為null、跨realm)於判定時即標記已處理
        if (native || (res !== null && typeof res === 'object' && typeof res.then === 'function')) {
            //同步版無法等待, 先標記已處理再視為失敗, 免其rejection成為未處理
            if (!native) {
                try {
                    res.then(null, () => {})
                }
                catch (err) {}
            }
            c = kit.classifyThrown('exec returned a Promise, which the sync version cannot wait for')
        }
        else {
            c = kit.classify(cmd.src, res, timeout)
        }
    }
    catch (err) {
        c = kit.classifyThrown(err)
    }
    kit.traceResult(trace, src, c)
    kit.traceSettle(trace, src, c)

    return c.ok ? c.rows : null
}


export default execProcessListSync
