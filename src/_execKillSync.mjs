import cp from 'child_process'
import getErrorMessage from './getErrorMessage.mjs'
import codec from './_execProcessCodec.mjs'
import { PS_ARGS, PS_MAX, TASKKILL_NOT_FOUND, TIMEOUT_SYNC, taskkillArgs, taskkillExe, taskkillFail, psFail, parsePs, descendantsOf, signalAll, psFailedError } from './_execKillKit.mjs'
import { verifyCmdWin, verifyStateWin, verifyExitWin, verifyCmdPs, verifyStatePs, verifyFailed } from './_execKillVerify.mjs'


//本檔為內部使用, 不由index匯出: execProcessKillPid之同步模式(opt.useSync為true)殺程序之原語(spawnSync站點; 既有測試以檔名釘住此處之呼叫站點); 判讀與訊息同非同步原語, 單一擁有者為_execKillKit(終止)與_execKillVerify(起始時刻核對)


//isTimeout, spawnSync之結果是否因逾時被結束
let isTimeout = (res) => Boolean(res && res.error && res.error.code === 'ETIMEDOUT')


//decodeStderr, taskkill之stderr解碼(同execProcess之codeCmd: 'auto'; 同非同步版): 先以utf-8嚴格解碼, 遇非utf-8位元組才同步查系統字碼頁(逾時取opt.timeout與DEFAULT_TIMEOUT之小者, 查詢失敗回utf-8)並以之重新解碼整段
let decodeStderr = (buf, timeout) => {
    let r = codec.decodeAuto(buf, 'utf-8')
    if (!r.switched) {
        return r.text
    }
    return codec.decodeAuto(buf, codec.getSystemCodePageSync(Math.min(timeout, TIMEOUT_SYNC))).text
}


//killWin32, taskkill(/T /F, windowsHide, 不經shell), 回傳{ err, code, notFound, timedOut }
let killWin32 = (pid, timeout) => {
    let res = cp.spawnSync(taskkillExe(), taskkillArgs(pid), { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'], timeout, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 }) //以cp.spawnSync屬性取用, 測試可暫換
    if (isTimeout(res)) {
        return { err: taskkillFail(pid, 'killer command timed out'), code: null, notFound: false, timedOut: true }
    }
    if (res.error) {
        return { err: res.error, code: null, notFound: false, timedOut: false }
    }
    if (res.status === 0) {
        return { err: null, code: 0, notFound: false, timedOut: false }
    }
    let text = res.stderr ? decodeStderr(res.stderr, timeout) : ''
    return { err: taskkillFail(pid, text), code: res.status, notFound: res.status === TASKKILL_NOT_FOUND, timedOut: false }
}


//killWin32Verified, Windows下給了opt.startMs者: 以verifyCmdWin之單一子指令核對起始時刻, 相符才終止(核對與終止共用verify.timeout), 回傳{ err, code, notFound, mismatch, timedOut }
let killWin32Verified = (pid, verify) => {
    let res
    try {
        let { prog, args } = verifyCmdWin(pid, verify.startMs)
        res = cp.spawnSync(prog, args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'], timeout: verify.timeout, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 })
    }
    catch (err) {
        res = { status: null, stdout: null, stderr: null, error: err } //同步拋錯同無法啟動(同非同步原語)
    }
    let timedOut = isTimeout(res)
    let out = res.stdout ? res.stdout.toString('latin1') : ''
    let state = verifyStateWin(out) || 'unknown'
    verify.on(state)
    if (state !== 'match') {
        let r = verifyFailed(state, true, timedOut)
        return { err: r.err, ...r.info }
    }
    if (timedOut) {
        return { err: taskkillFail(pid, 'killer command timed out'), code: null, notFound: false, timedOut: true }
    }
    let code = verifyExitWin(out)
    if (code === 0) {
        return { err: null, code, notFound: false, timedOut: false }
    }
    let text = code === null ? 'no exit code' : (res.stderr ? decodeStderr(res.stderr, verify.timeout) : '')
    return { err: taskkillFail(pid, text), code, notFound: code === TASKKILL_NOT_FOUND, timedOut: false }
}


//listPs, 同步執行ps並解析, 回傳{ errPs, rows, timedOut }; q為null或{ prog, args, parse }(同非同步原語之listPs)
let listPs = (timeout, q) => {
    //killSignal須為SIGKILL: spawnSync逾時後仍等子指令退出, 忽略SIGTERM之子指令會使本函數不返回
    let res = q === null
        ? cp.spawnSync('ps', PS_ARGS, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL', maxBuffer: PS_MAX })
        : cp.spawnSync(q.prog, q.args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL', maxBuffer: PS_MAX })
    if (isTimeout(res)) {
        return { errPs: psFail('killer command timed out'), rows: null, timedOut: true }
    }
    if (res.error) {
        return { errPs: res.error, rows: null, timedOut: false }
    }
    if (res.status !== 0) {
        return { errPs: psFail(res.stderr ? res.stderr.toString() : ''), rows: null, timedOut: false }
    }
    let rows = q === null ? parsePs(res.stdout.toString('latin1')) : q.parse(res.stdout)
    return { errPs: rows === null ? psFail('unparseable output') : null, rows, timedOut: false }
}


//killPosix, ps列舉子孫後由深至淺逐一發signal(同非同步原語之posixTree); verify非null者先核對起始時刻, 不為相符即不發任何signal
let killPosix = (pid, timeout, verify) => {
    let ls
    try {
        ls = verify === null ? listPs(timeout, null) : listPs(verify.timeout, verifyCmdPs())
    }
    catch (err) {
        if (verify === null) {
            throw err
        }
        ls = { errPs: err, rows: null, timedOut: false } //同步拋錯同無法啟動: 查不到起始時刻(同非同步原語)
    }
    let { errPs, rows, timedOut } = ls
    if (verify !== null) {
        let state = errPs ? 'unknown' : verifyStatePs(rows, pid, verify.startMs)
        verify.on(state)
        if (state !== 'match') {
            let r = verifyFailed(state, false, timedOut)
            return { err: r.err, ...r.info }
        }
    }
    let targets = errPs ? [pid] : [...descendantsOf(rows, pid), pid]
    let { errKill, rootGone } = signalAll(targets, pid, 'SIGKILL')
    let err = errPs ? psFailedError(errPs, pid, errKill, rootGone, getErrorMessage) : errKill
    return { err, code: null, notFound: rootGone, timedOut }
}


//killSync, 同步原語: 依平台殺pid及其子孫, 回傳{ err, code, notFound, mismatch, timedOut }(mismatch未給視為false), verify見_execKillFlow之killPid; 於呼叫時才讀process.platform(測試可替換); 拋錯由呼叫端(killPid)轉為err
let killSync = (npid, timeout, verify = null) => {
    if (process.platform !== 'win32') {
        return killPosix(npid, timeout, verify)
    }
    return verify === null ? killWin32(npid, timeout) : killWin32Verified(npid, verify)
}


export default killSync
