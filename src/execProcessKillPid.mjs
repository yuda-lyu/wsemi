import cp from 'child_process'
import getErrorMessage from './getErrorMessage.mjs'
import codec from './_execProcessCodec.mjs'
import killPid from './_execKillFlow.mjs'
import { killSync } from './execProcessKillPidSync.mjs'
import { PS_ARGS, PS_MAX, PS_TIMEOUT, TASKKILL_NOT_FOUND, taskkillArgs, taskkillExe, taskkillFail, psFail, parsePs, descendantsOf, signalAll, psFailedError } from './_execKillKit.mjs'


//decodeStderr, taskkill之stderr解碼(同execProcess之codeCmd: 'auto'): 先以utf-8嚴格解碼, 遇非utf-8位元組才查系統字碼頁(查詢失敗回utf-8)並以之重新解碼整段; 合法utf-8者同步呼叫callback
let decodeStderr = (buf, callback) => {
    let r = codec.decodeAuto(buf, 'utf-8')
    if (!r.switched) {
        callback(r.text)
        return
    }
    codec.getSystemCodePage()
        .then((label) => {
            callback(codec.decodeAuto(buf, label).text)
        })
}


//taskkillTree, Windows以taskkill終止pid及其子孫程序(/T /F), 自行spawn並帶windowsHide: true(不開視窗), stdin不開啟; 不經shell
//  失敗之Error訊息同tree-kill(exec)之格式'Command failed: taskkill /pid N /T /F\n<stderr>'(離開碼非0, 如找不到處理程序), 或spawn自身之錯誤(如ENOENT); 只呼叫callback一次: callback(err, { code, notFound, timedOut })
//  timeout非null時逾時即強制結束taskkill並視為失敗; 離開碼取得即定案(清除計時器), 其後之解碼不改變code、notFound、timedOut與成敗
//  stderr只取前64KB(taskkill之輸出極短, 上限防異常大量輸出), 解碼見decodeStderr
let taskkillTree = (pid, signal, timeout, callback) => {
    let done = false
    let timer = null
    let settle = () => {
        if (done) {
            return false
        }
        done = true
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
        return true
    }
    let fin = (err, code = null, timedOut = false) => {
        if (settle()) {
            callback(err, { code, notFound: code === TASKKILL_NOT_FOUND, timedOut })
        }
    }
    let errBufs = []
    let errLen = 0
    let child = null
    try {
        child = cp.spawn(taskkillExe(), taskkillArgs(pid), { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'] }) //以cp.spawn屬性取用(同execProcess), 測試可暫換
    }
    catch (err) {
        fin(err)
        return
    }
    //error監聽先於存取stdio(同execProcess、execCli: EMFILE、ENFILE時spawn提前返回而不建stdio, child.stderr為null, 且error事件已排入下一個tick, 未接則成uncaught)
    child.on('error', (err) => {
        fin(err)
    })
    if (child.stderr) {
        child.stderr.on('data', (d) => {
            if (errLen < 65536) {
                errBufs.push(d)
                errLen += d.length
            }
        })
        child.stderr.on('error', () => {}) //串流錯誤不外拋(結果由close與error事件決定)
    }
    child.on('close', (code) => {
        if (code === 0) {
            fin(null, code)
        }
        else if (settle()) {
            decodeStderr(Buffer.concat(errBufs), (text) => {
                callback(taskkillFail(pid, text), { code, notFound: code === TASKKILL_NOT_FOUND, timedOut: false })
            })
        }
    })
    if (timeout !== null) {
        //先定案(鎖定失敗原因)再結束taskkill
        timer = setTimeout(() => {
            timer = null
            fin(taskkillFail(pid, 'killer command timed out'), null, true)
            try {
                child.kill()
            }
            catch (err) {}
        }, timeout)
    }
}


//listPs, 以spawn起ps(不經shell、stdin不開啟、隱藏視窗)取得{ pid, ppid }之列, 只呼叫callback一次: callback(null, rows)或callback(err, null, timedOut)
//  失敗: spawn同步拋錯、error事件(如ps不存在之ENOENT)、stdout之串流錯誤、離開碼非0、輸出超過上限、逾時(timeout, 未給為PS_TIMEOUT)、輸出無法解析(見parsePs); error監聽先於存取stdio(同taskkillTree)
//  定案後不再處理其後之資料與close(不重做解析)
let listPs = (timeout, callback) => {
    let done = false
    let timer = null
    let child = null
    let stopPs = () => {
        try {
            if (child) {
                child.kill('SIGKILL')
            }
        }
        catch (err) {}
    }
    let fin = (err, rows, timedOut) => {
        if (!done) {
            done = true
            if (timer !== null) {
                clearTimeout(timer)
                timer = null
            }
            callback(err, rows, timedOut === true)
        }
    }
    let outBufs = []
    let outLen = 0
    let errBufs = []
    let errLen = 0
    try {
        child = cp.spawn('ps', PS_ARGS, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }) //以cp.spawn屬性取用, 測試可暫換
    }
    catch (err) {
        fin(err)
        return
    }
    child.on('error', (err) => {
        fin(err)
    })
    //先定案(鎖定失敗原因)再結束ps: 結束ps時同步發出之error等遲到事件只被接住, 不覆蓋原因(外審sol第2輪#03.2)
    timer = setTimeout(() => {
        timer = null
        fin(psFail(timeout === null ? `timeout after ${PS_TIMEOUT}ms` : 'killer command timed out'), null, true)
        stopPs()
    }, timeout === null ? PS_TIMEOUT : timeout)
    if (child.stdout) {
        child.stdout.on('data', (d) => {
            if (done) {
                return
            }
            outLen += d.length
            if (outLen > PS_MAX) {
                fin(psFail(`output exceeds ${PS_MAX} bytes`))
                stopPs()
                return
            }
            outBufs.push(d)
        })
        child.stdout.on('error', (err) => {
            if (done) {
                return
            }
            fin(psFail(`stdout error: ${getErrorMessage(err)}`)) //輸出可能不完整, 不採用
            stopPs()
        })
    }
    if (child.stderr) {
        child.stderr.on('data', (d) => {
            if (done) {
                return
            }
            if (errLen < 65536) {
                errBufs.push(d)
                errLen += d.length
            }
        })
        child.stderr.on('error', () => {})
    }
    child.on('close', (code) => {
        if (done) {
            return
        }
        if (code !== 0) {
            fin(psFail(Buffer.concat(errBufs).toString()))
            return
        }
        let rows = parsePs(Buffer.concat(outBufs).toString('latin1'))
        if (rows === null) {
            fin(psFail('unparseable output'))
            return
        }
        fin(null, rows)
    })
}


//posixTree, Linux/macOS以ps取得pid之子孫後, 由深至淺逐一發signal, 最後發給pid本身; 不經tree-kill(其ps/pgrep子行程未監聽error, 命令不存在時成為uncaught而使呼叫端崩潰, 且離開碼0而無輸出時對null呼叫forEach; 排程第487項①)
//  ps失敗時無法得知子孫, 仍對pid本身發signal, 其後以ps之失敗回報(訊息註明只對pid本身發出, 或對其發出亦失敗)
//  只呼叫callback一次: callback(err, { code: null, notFound, timedOut })(notFound為pid本身已不存在)
let posixTree = (pid, signal, timeout, callback) => {
    listPs(timeout, (errPs, rows, timedOut) => {
        let targets = errPs ? [pid] : [...descendantsOf(rows, pid), pid]
        let { errKill, rootGone } = signalAll(targets, pid, signal)
        let info = { code: null, notFound: rootGone, timedOut }
        if (errPs) {
            callback(psFailedError(errPs, pid, errKill, rootGone, getErrorMessage), info)
            return
        }
        callback(errKill, info)
    })
}


/**
 * 強制關閉指定PID程序及其子孫程序（跨平台，Windows/Linux/macOS），預設為非同步(回傳Promise)，opt.useSync為true時為同步模式(直接回傳成功訊息，失敗拋Error，期間阻塞事件迴圈)；舊名execProcessKillPidSync將於下一版移除，改用execProcessKillPid(pid, { ...opt, useSync: true })
 *
 * 兩種模式共用同一套判定、訊息與事件，同輸入之成功值相同(`pid[N] killed`或明細物件)，失敗訊息相同(非同步為reject之字串，同步為拋出之Error之message)；同步模式以spawnSync起taskkill或ps，期間整個執行緒不能處理其他事(阻塞事件迴圈)，一般情況用非同步，僅供行程之exit、signal處理器等不可非同步之處使用；其餘同下
 *
 * 實作：Windows自行以spawn起taskkill(/pid PID /T /F，windowsHide: true，不開視窗；由無主控台之背景行程如detached行程、服務、排程呼叫時不會閃出主控台視窗)；Linux/macOS自行以spawn起`ps -A -o pid=,ppid=`一次取得全部程序之父子關係，求出PID之子孫後由深至淺逐一發SIGKILL，最後發給PID本身(已不存在之程序(ESRCH)略過；其他錯誤如EPERM不中斷其餘程序，全部送完後以第一個錯誤reject)；ps無法啟動(如不存在)、離開碼非0、逾時(15秒，逾時即強制結束ps)、輸出超過16MB或任一列無法解析(每列須為pid與ppid兩個整數)時無法得知子孫，仍對PID本身發SIGKILL，其後reject(訊息註明只對PID本身發出，或對其發出亦失敗)，不使呼叫端崩潰；子孫之pid為0者(如macOS之kernel_task)不發signal
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessKillPid.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} pid 輸入程序pid，必須參數，須為1至2147483647(作業系統pid_t之上限，大於其者經int轉換會環繞成負值而殺行程群組)之整數，可為十進位數字字串(去頭尾空白後轉為數字使用，如' 12 '為12，'+12'為12，'1.0'為1，'4.2e5'為420000，判定同iseint)；0、負數、小數(如1.5)、超出範圍、'0x10'等非十進位寫法、尾綴雜字、''、null、undefined、布林、陣列、物件、NaN、Infinity、BigInt、Symbol、包裝物件皆無效，無效時於殺任何程序之前reject，不做任何殺程序之動作(POSIX之kill(0)、kill(-1)為殺行程群組或全部可殺之程序，故不得以轉型放行)
 * @param {Object} [opt={}] 輸入設定物件，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給，預設{}
 * @param {Boolean} [opt.useSync=false] 輸入是否同步執行，須為布林true才同步(只讀自有屬性，非布林如'true'、1、null或讀取拋錯皆視為未給而取預設false)；false(預設)為非同步，回傳Promise；true為同步，直接回傳成功訊息`pid[N] killed`(opt.returnDetail為true時回傳明細物件)，失敗拋Error(message同非同步之reject字串，pid無效亦拋)，期間阻塞事件迴圈，預設false
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改resolve明細物件布林值(同步模式為改回傳)，須恰為true才生效。為true時殺程序之結果(成功或失敗)一律resolve{ ok, pid, code, notFound, timedOut, msg }：ok為是否成功、pid為數字、code為Windows下taskkill之離開碼(成功0、找不到行程128，其他如拒絕存取1；無法啟動或逾時為null)，其他平台恆為null、notFound為pid是否已不存在(Windows為離開碼128，其他平台為對pid發signal得ESRCH，此時ok為true)、timedOut為是否因逾時而失敗、msg為失敗訊息(同未給本鍵之reject字串，成功為'')；pid無效仍reject，預設false
 * @param {Number} [opt.timeout=null] 輸入子指令之逾時毫秒，有效整數1至2147483647(可為字串型數字)；Windows為taskkill之上限、其他平台為ps之上限(取代預設15秒)，逾時即強制結束該子指令並視為失敗(訊息含'killer command timed out')；非預期視為未給；預設依模式而異：非同步模式為null(Windows不限、其他平台15秒)，同步模式為10000(阻塞事件迴圈，不可無限等)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'start'時為即將終止程序樹(Windows為taskkill、其餘為ps列舉後逐一發signal；含pid為傳給它之數字，pid無效時不會發出)，'done'時為終止程序樹回報成功而即將resolve(含pid)，'fail'時為終止程序樹回報失敗或pid無效而即將reject(含pid，pid無效者為null；msg為reject訊息中冒號後之錯誤訊息字串，pid無效者為整句固定訊息)；事件皆於resolve或reject之前通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響本函數；opt或onTrace不可讀(getter拋錯、已撤銷之Proxy)時視同未給回調，預設null
 * @returns {Promise|String|Object} 非同步模式(預設)回傳Promise，resolve回傳成功訊息`pid[N] killed`(N為轉換後之數字)，reject回傳錯誤訊息字串；同步模式(opt.useSync為true)直接回傳成功訊息字串(returnDetail為true時回傳明細物件)，失敗拋Error(message同下列reject之字串)。reject之字串：pid無效為固定訊息`invalid pid: must be an integer from 1 to 2147483647`(不含pid之值，且不殺任何程序)；殺程序失敗為`pid[N] kill failed: 訊息`(N為轉換後之數字)；Windows下訊息含taskkill之輸出，其解碼同execProcess之codeCmd: 'auto'(先以utf-8嚴格解碼，遇非utf-8位元組改用系統字碼頁；首次須以chcp查詢系統字碼頁，成功即快取，查詢失敗時仍以utf-8解碼)，解碼不影響成敗、code、notFound與timedOut；本函數不同步拋錯
 * @example
 * //need test in nodejs
 *
 * if (true) {
 *     //明細: 行程已不存在時Windows之code為128、notFound為true
 *     execProcessKillPid(123456, { returnDetail: true, timeout: 5000 })
 *         .then((r) => {
 *             console.log(r.ok, r.code, r.notFound, r.timedOut)
 *         })
 * }
 *
 * if (true) {
 *     let pid = 123456
 *     execProcessKillPid(pid)
 *         .then(function(data) {
 *             console.log('then', data)
 *         })
 *         .catch(function(data) {
 *             console.log('catch', data)
 *         })
 * }
 *
 */
function execProcessKillPid(pid, opt = {}) {

    // //execProcess, 執行windows指令taskkill去中止pid, 不論是哪種mode都有機率觸發「ERROR: The process "{pid}" not found.」
    // let cmd = 'taskkill'
    // let args = ['/pid', cstr(pid), '/T', '/F']
    // let r = await execProcess(cmd, args) //預設spawn
    // // let r = await execProcess(cmd, args, { mode: 'spawn' })
    // // let r = await execProcess(cmd, args, { mode: 'exec' })
    // // let r = await execProcess(cmd, args, { mode: 'exec', useChcp:true })
    // // let r = await execProcess(cmd, args, { mode: 'execFile' })
    // // console.log('r', r)

    //單一流程(兩種模式共用, 見_execKillFlow.mjs之killPid: 讀opt、檢查pid、事件、訊息與明細): 非同步模式(預設)回傳Promise, opt.useSync為true時同步回傳或拋Error
    //Windows自行以spawn(windowsHide: true)起「taskkill /pid PID /T /F」, 不經tree-kill: tree-kill於Windows以exec起taskkill且不帶windowsHide,
    //  由無主控台之背景行程(detached、服務、排程)呼叫時會閃出主控台(終端機)視窗(排程第681項實測: detached之worker呼叫約0.5秒時新出現WindowsTerminal與OpenConsole視窗);
    //  Linux/macOS自行以ps列舉子孫後逐一發signal(posixTree; 排程第487項①: tree-kill之ps/pgrep子行程未監聽error, 命令不存在時使呼叫端崩潰); 失敗時Error物件轉為錯誤訊息字串, 與resolve之訊息格式對稱
    return killPid('execProcessKillPid', pid, opt, null, {

        //kill, 非同步原語: 於呼叫時才讀process.platform(測試可替換)
        kill: (npid, timeout, callback) => {
            let killer = process.platform === 'win32' ? taskkillTree : posixTree
            killer(npid, 'SIGKILL', timeout, callback)
        },

        //killSync, 同步原語(同步模式用, 留在execProcessKillPidSync.mjs)
        killSync,
    })
}


export default execProcessKillPid
