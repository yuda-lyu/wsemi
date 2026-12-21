import cp from 'child_process'
import getErrorMessage from './getErrorMessage.mjs'
import codec from './_execProcessCodec.mjs'
import killPid from './_execKillFlow.mjs'
import { PS_ARGS, PS_MAX, TASKKILL_NOT_FOUND, TIMEOUT_SYNC, taskkillArgs, taskkillExe, taskkillFail, psFail, parsePs, descendantsOf, signalAll, psFailedError } from './_execKillKit.mjs'


//本檔保有同步殺程序之原語(spawnSync站點; 既有測試以檔名釘住此處之呼叫站點), 由killSync匯出給execProcessKillPid(opt.useSync為true之同步模式)使用; 下一版移除舊名後, 原語改移至內部模組(同步更新釘住站點之測試)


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


//killPosix, ps列舉子孫後由深至淺逐一發signal(同execProcessKillPid之posixTree)
let killPosix = (pid, timeout) => {
    let errPs = null
    let rows = null
    let timedOut = false
    //killSignal須為SIGKILL: spawnSync逾時後仍等子指令退出, 忽略SIGTERM之子指令會使本函數不返回
    let res = cp.spawnSync('ps', PS_ARGS, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL', maxBuffer: PS_MAX })
    if (isTimeout(res)) {
        errPs = psFail('killer command timed out')
        timedOut = true
    }
    else if (res.error) {
        errPs = res.error
    }
    else if (res.status !== 0) {
        errPs = psFail(res.stderr ? res.stderr.toString() : '')
    }
    else {
        rows = parsePs(res.stdout.toString('latin1'))
        if (rows === null) {
            errPs = psFail('unparseable output')
        }
    }
    let targets = errPs ? [pid] : [...descendantsOf(rows, pid), pid]
    let { errKill, rootGone } = signalAll(targets, pid, 'SIGKILL')
    let err = errPs ? psFailedError(errPs, pid, errKill, rootGone, getErrorMessage) : errKill
    return { err, code: null, notFound: rootGone, timedOut }
}


//killSync, 同步原語: 依平台殺pid及其子孫, 回傳{ err, code, notFound, timedOut }, 於呼叫時才讀process.platform(測試可替換); 拋錯由呼叫端(killPid)轉為err
let killSync = (npid, timeout) => (process.platform === 'win32' ? killWin32(npid, timeout) : killPosix(npid, timeout))


/**
 * 強制關閉指定PID程序及其子孫程序之同步版(跨平台，Windows/Linux/macOS)，供行程之exit、signal處理器等不可非同步之處使用，非同步版見execProcessKillPid
 *
 * 判定與訊息同execProcessKillPid(兩者共用解析與signal流程)：Windows以spawnSync起taskkill(/pid PID /T /F，windowsHide: true，不開視窗)；Linux/macOS以spawnSync起`ps -A -o pid=,ppid=`求子孫後由深至淺逐一發SIGKILL。子指令以child_process.spawnSync執行，期間阻塞事件迴圈，最久約opt.timeout(預設10000毫秒)
 * Windows下taskkill之錯誤輸出解碼同execProcessKillPid(先以utf-8嚴格解碼，遇非utf-8位元組改用系統字碼頁)；此時首次須另以同步之chcp查詢系統字碼頁(逾時取opt.timeout與10000毫秒之小者，成功即快取，查詢失敗時仍以utf-8解碼)，解碼不影響成敗、code、notFound與timedOut
 * 不拋錯：pid無效、子指令無法啟動、逾時、失敗皆回傳false(opt.returnDetail為true時殺程序之結果改回傳明細物件)
 *
 * 將於下一版移除，改用execProcessKillPid(pid, { ...opt, useSync: true })(同流程，預設逾時同為10000毫秒；成功回傳成功訊息字串`pid[N] killed`而非true，失敗改為拋Error而非回傳false，message同非同步之reject字串)；本函數之契約不變：成功回傳true、失敗回傳false、不拋錯
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessKillPidSync.test.mjs Github}
 * @memberOf wsemi
 * @deprecated 將於下一版移除，改用execProcessKillPid(pid, { ...opt, useSync: true })
 * @param {Number|String} pid 輸入程序pid，必須參數，判定同execProcessKillPid(1至2147483647之整數或其十進位數字字串)，無效時回傳false(opt.returnDetail亦同)且不殺任何程序
 * @param {Object} [opt={}] 輸入設定物件，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給，預設{}
 * @param {Number} [opt.timeout=10000] 輸入子指令之逾時毫秒，有效整數1至2147483647(可為字串型數字)，逾時即強制結束子指令並視為失敗；非預期視為未給，預設10000
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改回傳明細物件布林值，須恰為true才生效，格式同execProcessKillPid之opt.returnDetail({ ok, pid, code, notFound, timedOut, msg })，預設false
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，事件同execProcessKillPid('start'、'done'、'fail')，預設null
 * @returns {Boolean|Object} 回傳是否成功布林值；opt.returnDetail為true時殺程序之結果改回傳明細物件(pid無效仍回false)
 * @example
 * //need test in nodejs
 *
 * if (true) {
 *     //行程結束前樹殺子行程
 *     process.on('exit', () => {
 *         let ok = execProcessKillPidSync(childPid, { timeout: 5000 })
 *         if (!ok) {
 *             console.log('kill failed')
 *         }
 *     })
 * }
 *
 * if (true) {
 *     let r = execProcessKillPidSync(123456, { returnDetail: true })
 *     console.log(r.ok, r.code, r.notFound)
 * }
 *
 */
function execProcessKillPidSync(pid, opt = {}) {

    //薄包裝: 與execProcessKillPid(pid, { ...opt, useSync: true })共用同一流程(強制同步, 不讀opt.useSync; 預設逾時同為10000毫秒); 舊契約為成功回傳true、失敗回傳false、不拋錯, 故將同步模式之成功訊息轉為true、拋錯轉為false
    //  opt.returnDetail為true時殺程序之結果(含失敗)仍回傳明細物件; pid無效拋錯, 轉為false
    try {
        let r = killPid('execProcessKillPidSync', pid, opt, true, { killSync })
        return typeof r === 'string' ? true : r
    }
    catch (err) {
        return false
    }
}


export { killSync }
export default execProcessKillPidSync
