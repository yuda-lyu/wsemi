//本檔為內部使用, 不由index匯出: execProcessKillPid(含其opt.useSync同步模式)與舊名execProcessKillPidSync共用之常數與判讀(排程第895項B5; 解析與signal之單一擁有者)
import execSysRoot from './_execSysRoot.mjs'


//pid之有效範圍: 1至2147483647之整數(iseint之use:'int32'與min:1), 不含0與負數(POSIX之kill(0)為殺本行程群組、kill(-1)為殺所有可殺之程序, 屬安全相關, fail-closed), 上限為作業系統pid_t之範圍(大於其者經int轉換會環繞成負值而殺行程群組)
let PID_CHK = { use: 'int32', min: 1 }
let PID_DESC = 'an integer from 1 to 2147483647'

//PID_MAX, 作業系統pid_t之上限(同入口之PID_CHK)
let PID_MAX = 2147483647

//PS_ARGS, POSIX之ps列出全部程序之pid與ppid(-A全部程序, -o pid=,ppid=無標題列; Linux之procps與macOS之ps皆支援), 一次取得整個父子關係
let PS_ARGS = ['-A', '-o', 'pid=,ppid=']

//PS_MAX, ps之stdout上限位元組數(數萬個程序之輸出約1MB), 超過即視為失敗
let PS_MAX = 16 * 1024 * 1024

//PS_TIMEOUT, ps之逾時毫秒數, 逾時即強制結束ps並視為失敗(ps懸置時本函數仍落定)
let PS_TIMEOUT = 15000

//TASKKILL_NOT_FOUND, taskkill找不到行程之離開碼
let TASKKILL_NOT_FOUND = 128

//TIMEOUT_SYNC, 同步模式(opt.useSync為true與舊名execProcessKillPidSync)子指令之預設逾時毫秒(同execProcessPortPids之預設): 同步模式阻塞事件迴圈, 不可無限等; 非同步模式未給opt.timeout時Windows不限、其他平台以PS_TIMEOUT為ps之上限
let TIMEOUT_SYNC = 10000


//taskkillArgs, Windows之taskkill引數(不經shell)
let taskkillArgs = (pid) => ['/pid', String(pid), '/T', '/F']


//taskkillExe, Windows之taskkill程式之絕對路徑(<SystemRoot>\System32\taskkill.exe, R-EXEC-ABSPATH-01): 不以裸名'taskkill'起, 因Windows搜尋裸名時先搜父行程之工作目錄與PATH, 同名之taskkill.exe會取代系統程式, 使樹殺失敗而逾時之子進程未被結束; 每次呼叫當下讀SystemRoot
let taskkillExe = () => `${execSysRoot()}\\System32\\taskkill.exe`


//taskkillFail, taskkill失敗之Error(訊息同tree-kill(exec)之格式)
let taskkillFail = (pid, text) => new Error(`Command failed: taskkill /pid ${pid} /T /F\n${text}`)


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


//signalAll, 對targets(由深至淺, 最後為pid本身)逐一以process.kill發signal: 對象一律為1至pid_t上限之整數(不對0或負數發signal);
//  ESRCH(程序已不存在)忽略(pid本身者記rootGone); 其他錯誤(如EPERM)不中斷其餘程序, 以第一個錯誤回報; 回傳{ errKill, rootGone }
let signalAll = (targets, pid, signal) => {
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
    return { errKill, rootGone }
}


//psFailedError, ps失敗時之最終Error: 附子孫未知與pid本身之處置結果
let psFailedError = (errPs, pid, errKill, rootGone, msgOf) => {
    let note = `only pid ${pid} was signalled`
    if (errKill !== null) {
        note = `signalling pid ${pid} also failed: ${msgOf(errKill)}`
    }
    else if (rootGone) {
        note = `pid ${pid} no longer exists` //外審sol第2輪#03.3: 不宣稱已發出
    }
    return new Error(`${msgOf(errPs)}\n(descendants unknown, ${note})`)
}


export { PID_CHK, PID_DESC, PID_MAX, PS_ARGS, PS_MAX, PS_TIMEOUT, TASKKILL_NOT_FOUND, TIMEOUT_SYNC, taskkillArgs, taskkillExe, taskkillFail, psFail, parsePs, descendantsOf, signalAll, psFailedError }
