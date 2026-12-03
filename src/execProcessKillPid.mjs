import cp from 'child_process'
import genPm from './genPm.mjs'
import getErrorMessage from './getErrorMessage.mjs'
import getTrace from './getTrace.mjs'
import iseint from './iseint.mjs'


//pid之有效範圍: 1至2147483647之整數(iseint之use:'int32'與min:1), 不含0與負數(POSIX之kill(0)為殺本行程群組、kill(-1)為殺所有可殺之程序, 屬安全相關, fail-closed), 上限為作業系統pid_t之範圍(大於其者經int轉換會環繞成負值而殺行程群組)
let PID_CHK = { use: 'int32', min: 1 }
let PID_DESC = 'an integer from 1 to 2147483647'


//taskkillTree, Windows以taskkill終止pid及其子孫程序(/T /F), 自行spawn並帶windowsHide: true(不開視窗), stdin不開啟; 不經shell
//  失敗之Error訊息同tree-kill(exec)之格式'Command failed: taskkill /pid N /T /F\n<stderr>'(離開碼非0, 如找不到處理程序), 或spawn自身之錯誤(如ENOENT); 只呼叫callback一次
//  stderr只取前64KB(taskkill之輸出極短, 上限防異常大量輸出)
let taskkillTree = (pid, signal, callback) => {
    let done = false
    let fin = (err) => {
        if (!done) {
            done = true
            callback(err)
        }
    }
    let errBufs = []
    let errLen = 0
    let child = null
    try {
        child = cp.spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'] }) //以cp.spawn屬性取用(同execProcess), 測試可暫換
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
            fin(null)
        }
        else {
            let text = Buffer.concat(errBufs).toString()
            fin(new Error(`Command failed: taskkill /pid ${pid} /T /F\n${text}`))
        }
    })
}


//PS_ARGS, POSIX之ps列出全部程序之pid與ppid(-A全部程序, -o pid=,ppid=無標題列; Linux之procps與macOS之ps皆支援), 一次取得整個父子關係
let PS_ARGS = ['-A', '-o', 'pid=,ppid=']

//PS_MAX, ps之stdout上限位元組數(數萬個程序之輸出約1MB), 超過即視為失敗
let PS_MAX = 16 * 1024 * 1024

//PS_TIMEOUT, ps之逾時毫秒數, 逾時即強制結束ps並視為失敗(ps懸置時本函數仍落定)
let PS_TIMEOUT = 15000

//PID_MAX, 作業系統pid_t之上限(同入口之PID_CHK)
let PID_MAX = 2147483647

//psFail, ps失敗之Error(訊息同taskkill之格式)
let psFail = (detail) => {
    return new Error(`Command failed: ps ${PS_ARGS.join(' ')}\n${detail}`)
}


//parsePs, 解析ps之輸出: 每個非空列須恰為兩個十進位整數(pid、ppid), 任一列不合即整體無法解析(回null, 不以有效之部分當成完整之程序清單); pid為0之列(macOS之kernel_task等)略過, 不成為發signal之對象; 超過pid_t上限者視為無法解析
let parsePs = (text) => {
    let rows = []
    for (let line of text.split(/\r?\n/)) {
        if (line.trim() === '') {
            continue
        }
        let m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
        if (!m) {
            return null
        }
        let pid = Number(m[1])
        let ppid = Number(m[2])
        if (pid > PID_MAX || ppid > PID_MAX) {
            return null
        }
        if (pid === 0) {
            continue
        }
        rows.push({ pid, ppid })
    }
    return rows.length > 0 ? rows : null
}


//listPs, 以spawn起ps(不經shell、stdin不開啟、隱藏視窗)取得{ pid, ppid }之列, 只呼叫callback一次: callback(null, rows)或callback(err)
//  失敗: spawn同步拋錯、error事件(如ps不存在之ENOENT)、stdout之串流錯誤、離開碼非0、輸出超過上限、逾時(PS_TIMEOUT)、輸出無法解析(見parsePs); error監聽先於存取stdio(同taskkillTree)
//  定案後不再處理其後之資料與close(不重做解析)
let listPs = (callback) => {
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
    let fin = (err, rows) => {
        if (!done) {
            done = true
            if (timer !== null) {
                clearTimeout(timer)
                timer = null
            }
            callback(err, rows)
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
        fin(psFail(`timeout after ${PS_TIMEOUT}ms`))
        stopPs()
    }, PS_TIMEOUT)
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


//descendantsOf, 由ps之列求pid之全部子孫(不含pid本身), 以廣度優先(以索引走訪)取得後反轉, 回傳由深至淺之陣列(較深之層一律先於較淺之層); 已見過之pid不重複(防ps輸出之循環), 自為其父者略過
let descendantsOf = (rows, pid) => {
    let kids = new Map()
    for (let r of rows) {
        if (r.pid === r.ppid) {
            continue
        }
        if (!kids.has(r.ppid)) {
            kids.set(r.ppid, [])
        }
        kids.get(r.ppid).push(r.pid)
    }
    let seen = new Set([pid])
    let order = []
    let queue = [pid]
    for (let i = 0; i < queue.length; i++) {
        for (let c of (kids.get(queue[i]) || [])) {
            if (!seen.has(c)) {
                seen.add(c)
                order.push(c)
                queue.push(c)
            }
        }
    }
    return order.reverse()
}


//posixTree, Linux/macOS以ps取得pid之子孫後, 由深至淺逐一發signal, 最後發給pid本身; 不經tree-kill(其ps/pgrep子行程未監聽error, 命令不存在時成為uncaught而使呼叫端崩潰, 且離開碼0而無輸出時對null呼叫forEach; 排程第487項①)
//  發signal之對象一律為1至pid_t上限之整數(不對0或負數發signal: POSIX之kill(0)、kill(-1)為行程群組或全部程序)
//  ESRCH(程序已不存在)忽略; 其他錯誤(如EPERM)不中斷其餘程序, 全部送完後以第一個錯誤回報
//  ps失敗時無法得知子孫, 仍對pid本身發signal, 其後以ps之失敗回報(訊息註明只對pid本身發出, 或對其發出亦失敗)
//  只呼叫callback一次
let posixTree = (pid, signal, callback) => {
    listPs((errPs, rows) => {
        let targets = errPs ? [pid] : [...descendantsOf(rows, pid), pid]
        let errKill = null
        let rootGone = false
        for (let p of targets) {
            if (!Number.isInteger(p) || p < 1 || p > PID_MAX) {
                continue //防禦: 入口已驗pid、parsePs已排除0與超限者
            }
            try {
                process.kill(p, signal) //以process.kill屬性取用, 測試可暫換
            }
            catch (err) {
                if (err && err.code === 'ESRCH') {
                    if (p === pid) {
                        rootGone = true
                    }
                    continue
                }
                if (errKill === null) {
                    errKill = err
                }
            }
        }
        if (errPs) {
            let note = `only pid ${pid} was signalled`
            if (errKill !== null) {
                note = `signalling pid ${pid} also failed: ${getErrorMessage(errKill)}`
            }
            else if (rootGone) {
                note = `pid ${pid} no longer exists` //外審sol第2輪#03.3: 不宣稱已發出
            }
            callback(new Error(`${getErrorMessage(errPs)}\n(descendants unknown, ${note})`))
            return
        }
        callback(errKill)
    })
}


/**
 * 強制關閉指定PID程序及其子孫程序（跨平台，Windows/Linux/macOS）
 *
 * 實作：Windows自行以spawn起taskkill(/pid PID /T /F，windowsHide: true，不開視窗；由無主控台之背景行程如detached行程、服務、排程呼叫時不會閃出主控台視窗)；Linux/macOS自行以spawn起`ps -A -o pid=,ppid=`一次取得全部程序之父子關係，求出PID之子孫後由深至淺逐一發SIGKILL，最後發給PID本身(已不存在之程序(ESRCH)略過；其他錯誤如EPERM不中斷其餘程序，全部送完後以第一個錯誤reject)；ps無法啟動(如不存在)、離開碼非0、逾時(15秒，逾時即強制結束ps)、輸出超過16MB或任一列無法解析(每列須為pid與ppid兩個整數)時無法得知子孫，仍對PID本身發SIGKILL，其後reject(訊息註明只對PID本身發出，或對其發出亦失敗)，不使呼叫端崩潰；子孫之pid為0者(如macOS之kernel_task)不發signal
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessKillPid.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} pid 輸入程序pid，必須參數，須為1至2147483647(作業系統pid_t之上限，大於其者經int轉換會環繞成負值而殺行程群組)之整數，可為十進位數字字串(去頭尾空白後轉為數字使用，如' 12 '為12，'+12'為12，'1.0'為1，'4.2e5'為420000，判定同iseint)；0、負數、小數(如1.5)、超出範圍、'0x10'等非十進位寫法、尾綴雜字、''、null、undefined、布林、陣列、物件、NaN、Infinity、BigInt、Symbol、包裝物件皆無效，無效時於殺任何程序之前reject，不做任何殺程序之動作(POSIX之kill(0)、kill(-1)為殺行程群組或全部可殺之程序，故不得以轉型放行)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'start'時為即將終止程序樹(Windows為taskkill、其餘為ps列舉後逐一發signal；含pid為傳給它之數字，pid無效時不會發出)，'done'時為終止程序樹回報成功而即將resolve(含pid)，'fail'時為終止程序樹回報失敗或pid無效而即將reject(含pid，pid無效者為null；msg為reject訊息中冒號後之錯誤訊息字串，pid無效者為整句固定訊息)；事件皆於resolve或reject之前通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響本函數；opt或onTrace不可讀(getter拋錯、已撤銷之Proxy)時視同未給回調，預設null
 * @returns {Promise} 回傳Promise，resolve回傳成功訊息`pid[N] killed`(N為轉換後之數字)，reject回傳錯誤訊息字串：pid無效為固定訊息`invalid pid: must be an integer from 1 to 2147483647`(不含pid之值，且不殺任何程序)；殺程序失敗為`pid[N] kill failed: 訊息`(N為轉換後之數字)；Windows下訊息含taskkill之輸出，其為系統字碼頁而可能無法正確顯示；本函數不同步拋錯
 * @example
 * //need test in nodejs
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

    //pm
    let pm = genPm()

    //trace, 觀察回調(opt.onTrace), 未給時為null; opt不可讀(getter拋錯、已撤銷之Proxy)時視同未給, 回調屬觀察用途不得改變本函數既有行為
    let trace = null
    try {
        trace = getTrace(opt)
    }
    catch (err) {
        trace = null
    }

    //check pid, 必須參數(R-EXEC-ARG-01): 須為1至2147483647之整數或其十進位數字字串, 檢測之值即使用之值(K4, 轉換後之數字); 無效以固定訊息reject(V19、V20: 不含pid之值), 先於任何殺程序之動作(V17)
    //  不用Number()轉型: null、''、[]得0、true得1、'0x10'得16、小數經取整、負數照交殺程序之函數, 而0與負數於POSIX為殺行程群組或全部可殺之程序; 判型用iseint(不拋錯、不呼叫被檢測值之方法, 包裝物件視為無效)
    let ok = false
    try {
        ok = iseint(pid, PID_CHK)
    }
    catch (err) {
        ok = false
    }
    if (!ok) {
        let msg = `invalid pid: must be ${PID_DESC}`
        if (trace) {
            trace('fail', { pid: null, msg })
        }
        pm.reject(msg)
        return pm
    }
    let npid = Number(pid)

    //Windows自行以spawn(windowsHide: true)起「taskkill /pid PID /T /F」, 不經tree-kill: tree-kill於Windows以exec起taskkill且不帶windowsHide,
    //  由無主控台之背景行程(detached、服務、排程)呼叫時會閃出主控台(終端機)視窗(排程第681項實測: detached之worker呼叫約0.5秒時新出現WindowsTerminal與OpenConsole視窗);
    //  Linux/macOS自行以ps列舉子孫後逐一發signal(posixTree; 排程第487項①: tree-kill之ps/pgrep子行程未監聽error, 命令不存在時使呼叫端崩潰); 失敗時Error物件轉為錯誤訊息字串, 與resolve之訊息格式對稱
    //killer, 於呼叫時才讀process.platform(測試可替換)
    let killer = process.platform === 'win32' ? taskkillTree : posixTree
    if (trace) {
        trace('start', { pid: npid })
    }
    killer(npid, 'SIGKILL', (err) => {
        if (err) {
            let msg = getErrorMessage(err)
            if (trace) {
                trace('fail', { pid: npid, msg })
            }
            pm.reject(`pid[${npid}] kill failed: ${msg}`)
        }
        else {
            if (trace) {
                trace('done', { pid: npid })
            }
            pm.resolve(`pid[${npid}] killed`)
        }
    })

    return pm
}


export default execProcessKillPid
