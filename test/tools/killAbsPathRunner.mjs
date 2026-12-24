//killAbsPathRunner.mjs: R-EXEC-ABSPATH-01之子行程執行器(約定同runChildCase: node <runner> <caseName> [exitMode], 結果一行'@@R@@'JSON)
//  情境: 子行程之工作目錄與PATH前端皆為夾具資料夾, 其內有一個名為taskkill.exe之假程式(System32之whoami.exe複本: 收到/pid /T /F即以非0離開、不結束任何行程);
//        以裸名'taskkill'起程式者會被它取代(樹殺失敗), 以<SystemRoot>\System32\taskkill.exe絕對路徑起者不受影響
//  PATH與cwd只在本子行程內改(由父行程以env與cwd傳入), 不動父行程(mocha)之環境
//  環境變數: WSEMI_KILLABS_SRC(被測src資料夾, 未給為本庫之src; 先紅後綠時指向修前鏡像)
//  只殺本行程自起之pid(受害者與其detached孫行程), 以process.kill結束, 不用taskkill
import fs from 'fs'
import path from 'path'
import { spawn, spawnSync } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'


let here = path.dirname(fileURLToPath(import.meta.url))
let srcDir = process.env.WSEMI_KILLABS_SRC ? path.resolve(process.env.WSEMI_KILLABS_SRC) : path.resolve(here, '../../src')
let pidFile = path.resolve('./victim.pids.json') //cwd即夾具資料夾

//GUARD_MS, 防懸置上限(只防卡死, 不作為同步點; 同步以檔案出現、行程消失之可觀察條件)
let GUARD_MS = 20000
let GONE_MS = 8000 //樹殺成功後行程消失之等待上限(成功時於數十毫秒內消失; 殺不掉者等滿此上限才判為仍存活)
let TIMEOUT_MS = 4000 //execCli與execProcess之逾時: 須長於受害者啟動並寫出pid檔之時間

let imp = async (name) => (await import(pathToFileURL(path.join(srcDir, name)).href)).default
let rawSetTimeout = globalThis.setTimeout //gateTimeout改寫全域前先留存, 本執行器自身之等待與閘門皆用原版
let wait = (ms) => new Promise((resolve) => rawSetTimeout(resolve, ms))
let isAlive = (pid) => {
    try {
        process.kill(pid, 0)
        return true
    }
    catch (err) {
        return err.code === 'EPERM'
    }
}
let hardKill = (pid) => {
    try {
        process.kill(pid, 'SIGKILL')
    }
    catch (err) {}
}
let waitGone = async (pid, limit = GONE_MS) => {
    let t0 = Date.now()
    while (isAlive(pid)) {
        if (Date.now() - t0 > limit) {
            return false
        }
        await wait(20)
    }
    return true
}
let readPids = () => {
    try {
        let o = JSON.parse(fs.readFileSync(pidFile, 'utf8'))
        return typeof o.pid === 'number' && typeof o.gpid === 'number' ? o : null
    }
    catch (err) {
        return null
    }
}
let waitPids = async (limit = GUARD_MS) => {
    let t0 = Date.now()
    for (;;) {
        let o = readPids()
        if (o !== null) {
            return o
        }
        if (Date.now() - t0 > limit) {
            return null
        }
        await wait(20)
    }
}

//gateTimeout, 把被測物之逾時計時器(全域setTimeout, 延遲恰為TIMEOUT_MS者)之觸發閘在「pid檔已出現(受害者與孫行程皆就緒)」之後(外審F16):
//  被測物之逾時自spawn起算, 忙碌機器上受害者啟動慢於逾時值時, 逾時之樹殺發生於孫行程就緒前, 本測試因讀不到pid檔而回ready:false, 與被測物之正確與否無關
//  作法: 計時器到期時pid檔尚未出現即以同一個handle refresh(沿用原延遲, clearTimeout仍有效), 出現後才呼叫原回調; 總等待以GUARD_MS封頂(受害者始終不就緒時仍放行, 使測試以ready:false失敗而非懸置)
//  只閘延遲恰為TIMEOUT_MS者(被測物之其他計時器, 如3秒強制定案、樹殺等待皆不同值, 不受影響)
let gateTimeout = () => {
    globalThis.setTimeout = (fn, ms, ...args) => {
        if (ms !== TIMEOUT_MS || typeof fn !== 'function') {
            return rawSetTimeout(fn, ms, ...args)
        }
        let t0 = Date.now()
        let h = rawSetTimeout(() => {
            if (readPids() === null && Date.now() - t0 < GUARD_MS) {
                h.refresh()
                return
            }
            fn(...args)
        }, ms)
        return h
    }
}

//VICTIM, 受害者腳本: 起一個detached之孫行程(非detached者會隨父行程被job object一併結束, 無從區分樹殺是否生效), 寫出雙方pid後存活
//環境變數WSEMI_KILLABS_START_DELAY(毫秒, 未給為0): 延後起孫行程與寫出pid檔(決定性重現「受害者啟動慢於被測物之逾時值」之忙碌情境, 外審F16)
let VICTIM = [
    'const cp = require("child_process")',
    'const start = () => { const g = cp.spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore", windowsHide: true }); g.unref(); require("fs").writeFileSync(process.env.WSEMI_KILLABS_PIDFILE, JSON.stringify({ pid: process.pid, gpid: g.pid })) }',
    'const d = Number(process.env.WSEMI_KILLABS_START_DELAY) || 0',
    'if (d > 0) { setTimeout(start, d) } else { start() }',
    'setTimeout(() => {}, 60000)',
].join(';')

process.env.WSEMI_KILLABS_PIDFILE = pidFile


//startVictim, 以不經被測物之方式起受害者(spawn絕對路徑之node), 回傳其pid與孫行程pid(讀不到為null)
async function startVictim() {
    let proc = spawn(process.execPath, ['-e', VICTIM], { stdio: 'ignore', windowsHide: true })
    let ids = await waitPids()
    return { pid: proc.pid, ids }
}


//verdict, 受害者與其孫行程是否皆已結束(等其消失), 並清除殘留
async function verdict(pid, gpid) {
    let victimGone = pid ? await waitGone(pid) : false
    let grandGone = gpid ? await waitGone(gpid) : false
    for (let p of [pid, gpid]) {
        if (p) {
            hardKill(p)
        }
    }
    return { victimGone, grandGone }
}


//execCliTimeoutCase, startDelay為受害者延後起孫行程之毫秒(0為立即)
async function execCliTimeoutCase(startDelay) {
    process.env.WSEMI_KILLABS_START_DELAY = String(startDelay) //受害者(被測物之子行程)繼承
    gateTimeout()
    let execCli = await imp('execCli.mjs')
    let r = await execCli(process.execPath, ['-e', VICTIM], { timeoutMs: TIMEOUT_MS })
    let ids = readPids()
    let g = await verdict(ids ? ids.pid : 0, ids ? ids.gpid : 0)
    return { ready: ids !== null, ok: r.ok, error: r.error, ...g }
}


//execProcessTimeoutCase, 同上(防懸置上限須含受害者延後之時間)
async function execProcessTimeoutCase(startDelay) {
    process.env.WSEMI_KILLABS_START_DELAY = String(startDelay)
    gateTimeout()
    let execProcess = await imp('execProcess.mjs')
    let guard = Symbol('guard')
    let r = await Promise.race([
        execProcess(process.execPath, ['-e', VICTIM], { timeout: TIMEOUT_MS }).then((v) => ({ resolved: String(v).slice(0, 60) }), (e) => ({ rejected: String(e).slice(0, 60) })),
        wait(startDelay + TIMEOUT_MS + GONE_MS).then(() => guard),
    ])
    let ids = readPids()
    let g = await verdict(ids ? ids.pid : 0, ids ? ids.gpid : 0)
    return { ready: ids !== null, settled: r !== guard, msg: r === guard ? '' : (r.rejected || r.resolved || ''), ...g }
}


let cases = {

    //control: 證明裸名taskkill確實被夾具之假程式取代, 而絕對路徑者仍是系統之taskkill
    //  判別以說明文字(兩者之/?皆以離開碼0結束, 不能以離開碼分): 系統taskkill之說明含程式名稱TASKKILL(與介面語系無關), 夾具之假程式(whoami複本)對/?不輸出說明
    async control() {
        let bare = spawnSync('taskkill', ['/?'], { windowsHide: true, encoding: 'latin1' })
        let abs = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/?'], { windowsHide: true, encoding: 'latin1' })
        let isReal = (r) => /TASKKILL/.test(r.stdout || '')
        return { bareIsSystemTaskkill: isReal(bare), absIsSystemTaskkill: isReal(abs), errCode: bare.error ? bare.error.code : (abs.error ? abs.error.code : null) }
    },

    //kill: execProcessKillPid(Windows以taskkill樹殺)
    async kill() {
        let execProcessKillPid = await imp('execProcessKillPid.mjs')
        let v = await startVictim()
        let d = null
        try {
            d = await execProcessKillPid(v.pid, { returnDetail: true, timeout: 10000 })
        }
        catch (err) {
            d = { ok: false, thrown: true }
        }
        let g = await verdict(v.pid, v.ids ? v.ids.gpid : 0)
        return { ready: v.ids !== null, ok: d.ok, ...g }
    },

    //killSync: execProcessKillPid之同步模式
    async killSync() {
        let execProcessKillPid = await imp('execProcessKillPid.mjs')
        let v = await startVictim()
        let d = execProcessKillPid(v.pid, { useSync: true, returnDetail: true, timeout: 10000 })
        let g = await verdict(v.pid, v.ids ? v.ids.gpid : 0)
        return { ready: v.ids !== null, ok: d.ok, ...g }
    },

    //execCliTimeout: execCli逾時以execProcessKillPid樹殺(失敗時3秒後以'子進程未能結束'強制定案而子進程仍在)
    async execCliTimeout() {
        return await execCliTimeoutCase(0)
    },

    //execCliTimeoutSlowStart: 同execCliTimeout, 但受害者延後(長於逾時值)才起孫行程與寫出pid檔(忙碌機器上受害者啟動慢之決定性重現): 逾時倒數須自孫行程就緒起算, 否則樹殺於孫行程就緒前發生而回ready:false(與被測物之正確與否無關)
    async execCliTimeoutSlowStart() {
        return await execCliTimeoutCase(TIMEOUT_MS + 1500)
    },

    //execProcessTimeout: execProcess逾時以execProcessKillPid樹殺(殺不掉時close不來而永不落定, 以防懸置上限判定)
    async execProcessTimeout() {
        return await execProcessTimeoutCase(0)
    },

    //execProcessTimeoutSlowStart: 同上(受害者延後起孫行程與寫出pid檔)
    async execProcessTimeoutSlowStart() {
        return await execProcessTimeoutCase(TIMEOUT_MS + 1500)
    },

}


let name = process.argv[2]
let exitMode = process.argv[3]
if (typeof cases[name] !== 'function') {
    console.log('@@R@@' + JSON.stringify({ error: `unknown case: ${name}` }))
    process.exit(0)
}
let r = null
try {
    r = await cases[name]()
}
finally {
    let ids = readPids()
    if (ids !== null) {
        hardKill(ids.pid)
        hardKill(ids.gpid)
    }
}
console.log('@@R@@' + JSON.stringify(r))
if (exitMode !== 'natural') {
    process.exit(0)
}
