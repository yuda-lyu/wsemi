import isfun from './isfun.mjs'
import isenum from './isenum.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import getTrace from './getTrace.mjs'
import delay from './delay.mjs'
import isGenObj from './_isGenObj.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { throwCallError } from './_callUser.mjs'


//MAX_ATTEMPTS_DEF, 預設最多嘗試次數(含首次)
let MAX_ATTEMPTS_DEF = 3

//預設退避: 第n次嘗試失敗後等min(1000*n, 15000)毫秒(同execCli之重試間隔規則: 間隔乘次數且上限15000)
let DELAY_STEP_MS = 1000
let DELAY_MAX_MS = 15000

//CHK_MS, 等待毫秒之有效範圍(交給計時器者)
let CHK_MS = { use: 'timer' }


//defDelayMs, 預設退避
let defDelayMs = (n) => Math.min(DELAY_STEP_MS * n, DELAY_MAX_MS)


//defShouldRetry, 預設只在該次嘗試拋錯或rejected時重試
let defShouldRetry = (r) => r.status === 'rejected'


//outcomeOf, 一次嘗試之結果(同Promise.allSettled之形狀); 每次交給回調者新建, 回調改寫不影響本函數與其他回調
let outcomeOf = (o) => {
    return o.ok ? { status: 'fulfilled', value: o.value } : { status: 'rejected', reason: o.reason }
}


//askRetry, 呼叫述詞shouldRetry, 回傳恰為true才重試; 拋錯與rejected原樣外拋(無法呼叫之函數改固定訊息), 回傳generator物件視為呼叫失敗(R-CALLBACK-01)
let askRetry = async (fn, r, n) => {
    let b
    try {
        b = fn(r, n)
    }
    catch (err) {
        throwCallError(err, fn, 'opt.shouldRetry')
    }
    if (isGenObj(b)) {
        throw new Error('invalid opt.shouldRetry: must not return a generator object')
    }
    return (await b) === true
}


//delayOf, 第n次嘗試後之等待毫秒: 數值(或數字字串)固定使用; 函數以delayMs(n)之回傳(可回Promise, 同述詞一併等待), 拋錯與rejected原樣外拋, 回傳或resolve非有效毫秒者用預設退避
let delayOf = async (delayMs, n, rd) => {
    if (delayMs === null) {
        return defDelayMs(n)
    }
    if (!isfun(delayMs)) {
        return Number(delayMs)
    }
    let v
    try {
        v = delayMs(n)
    }
    catch (err) {
        throwCallError(err, delayMs, 'opt.delayMs')
    }
    v = await v
    if (isenum(v, CHK_MS)) {
        return Number(v)
    }
    rd.warn('delayMs', 'a function returning milliseconds from 0 to 2147483647', 'min(1000 * n, 15000)')
    return defDelayMs(n)
}


/**
 * 重試與退避：執行fun，依shouldRetry之判定於等待後再次執行，直到不需重試或達最多嘗試次數，最後原樣回傳最後一次嘗試之結果
 *
 * 判定一律由呼叫端之回調決定，本函數不解讀結果內容：fun回傳(含resolve)之值與拋錯(含rejected)之原因都交給shouldRetry判定；最後一次嘗試若為fulfilled即resolve該值，若為rejected即以原本之原因reject(不包裝、不改寫)
 * 本函數不另設逾時，fun永不落定時本函數亦不落定，需限時者於fun內自行處理(如pmTimeout)；等待期間不提供中斷，需中止者於fun內開頭自行判斷後拋錯並令shouldRetry不重試
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pmRetry.test.mjs Github}
 * @memberOf wsemi
 * @param {Function} fun 輸入單次嘗試函數，必須參數，格式為(n)=>{}，n為第幾次嘗試(由1起算)，可為同步函數或async函數；非函數時reject字串'invalid fun: must be a function'，不做任何嘗試、不呼叫shouldRetry、delayMs、onRetry(onTrace仍通知settle，by為'invalid')
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀自有屬性)，預設{}
 * @param {Integer} [opt.maxAttempts=3] 輸入最多嘗試次數(含首次)正整數，可為數字字串，1代表不重試；非預期(0、負數、小數、Infinity、非數字等)視為未給而改用預設3，不報錯(Infinity不代表無限重試)
 * @param {Number|Function} [opt.delayMs] 輸入重試前之等待毫秒，數值(0至2147483647，可帶小數與數字字串)代表固定間隔，函數格式為(n)=>毫秒(可回傳Promise)，n為已嘗試次數(由1起算)，回傳(或resolve)非有效毫秒時該次改用預設退避；非預期之值視為未給，預設第n次嘗試後等min(1000 * n, 15000)毫秒；函數拋錯或rejected時停止重試並以該錯誤reject
 * @param {Function} [opt.shouldRetry] 輸入判定是否再試一次之述詞函數，格式為(r, n)=>Boolean(可回傳Promise)，r為本次嘗試之結果{ status: 'fulfilled', value }或{ status: 'rejected', reason }(同Promise.allSettled之形狀)，n為已嘗試次數；回傳恰為true(或resolve為true)才重試；僅在尚有剩餘嘗試次數時呼叫；拋錯或rejected時停止重試並以該錯誤reject，回傳generator物件亦同(以固定訊息reject)；非函數視為未給，預設只在r.status為'rejected'時重試
 * @param {Function} [opt.onRetry=null] 輸入重試通知函數，格式為(r, n, ms)=>{}，於決定重試後、等待前同步呼叫(r同shouldRetry、n為已嘗試次數、ms為即將等待之毫秒)；其拋錯與回傳Promise之rejection皆忽略，不影響重試，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'attempt'時為即將執行第n次嘗試(含n)，'result'時為第n次嘗試已落定(含n、ok為是否fulfilled)，'wait'時為即將等待後重試(含n、ms)，'settle'時為本函數即將resolve或reject(含n為已嘗試次數、ok為是否resolve、by為'stop'代表判定不重試、'max'代表已達最多次數、'error'代表shouldRetry或delayMs拋錯、'invalid'代表輸入檢核失敗)，每次呼叫恰通知一次settle；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響本函數，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵或delayMs之回傳非預期時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，同一鍵每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳最後一次嘗試之值，reject回傳最後一次嘗試之原因(或shouldRetry、delayMs之錯誤，或'invalid fun: must be a function')
 * @example
 * //need test in nodejs
 *
 * async function test() {
 *
 *     //預設: 拋錯才重試, 最多3次
 *     let n = 0
 *     let r1 = await pmRetry(async () => {
 *         n++
 *         if (n < 2) {
 *             throw new Error('busy')
 *         }
 *         return 'ok'
 *     }, { delayMs: 10 })
 *     console.log(r1, n)
 *     // => ok 2
 *
 *     //以回傳值判定: 呼叫端自訂可否重試
 *     let r2 = await pmRetry(async (k) => {
 *         return k < 3 ? { ok: false, retryable: true } : { ok: true, attempts: k }
 *     }, {
 *         maxAttempts: 6,
 *         delayMs: (k) => k * 5,
 *         shouldRetry: (r) => r.status === 'fulfilled' && !r.value.ok && r.value.retryable !== false,
 *         onRetry: (r, k, ms) => {
 *             console.log('retry', k, ms)
 *         },
 *     })
 *     console.log(r2)
 *     // => retry 1 5
 *     // => retry 2 10
 *     // => { ok: true, attempts: 3 }
 *
 *     //次數用盡: 原樣reject最後一次之原因
 *     try {
 *         await pmRetry(() => {
 *             throw new Error('down')
 *         }, { maxAttempts: 2, delayMs: 0 })
 *     }
 *     catch (err) {
 *         console.log(err.message)
 *     }
 *     // => down
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function pmRetry(fun, opt = {}) {

    //opt, 一般鍵: 非一般物件、讀取拋錯、非預期之值皆視為未給(K3、V4)
    let rd = getOptReader('wsemi pmRetry', opt)
    let maxAttempts = rd.int('maxAttempts', MAX_ATTEMPTS_DEF, { min: 1 }, 'a positive integer')
    let delayMs = rd('delayMs', null, (v) => isfun(v) || isenum(v, CHK_MS), 'a function or a number of milliseconds from 0 to 2147483647', 'min(1000 * n, 15000)')
    let shouldRetry = rd('shouldRetry', defShouldRetry, isfun, 'a function', 'retry when rejected')
    let onRetry = rd('onRetry', null, isfun, 'a function', 'null')
    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })

    //settle
    let settle = (n, ok, by) => {
        if (trace) {
            trace('settle', { n, ok, by })
        }
    }

    //check, 必須參數
    if (!isfun(fun)) {
        settle(0, false, 'invalid')
        return Promise.reject('invalid fun: must be a function')
    }

    let n = 0
    for (;;) {
        n++
        if (trace) {
            trace('attempt', { n })
        }

        //attempt, 同步拋錯與rejected同一處置
        let o
        try {
            o = { ok: true, value: await fun(n) }
        }
        catch (err) {
            o = { ok: false, reason: err }
        }
        if (trace) {
            trace('result', { n, ok: o.ok })
        }

        //decide, 無剩餘次數者不問shouldRetry
        let by = 'max'
        try {
            if (n < maxAttempts) {
                by = (await askRetry(shouldRetry, outcomeOf(o), n)) ? '' : 'stop'
            }
            if (by === '') {
                let ms = await delayOf(delayMs, n, rd)

                //onRetry, 觀察類回調: 拋錯與rejected忽略(R-CALLBACK-01規則1)
                if (onRetry) {
                    try {
                        pmMarkHandled(onRetry(outcomeOf(o), n, ms))
                    }
                    catch (err) {}
                }
                if (trace) {
                    trace('wait', { n, ms })
                }
                await delay(ms)
                continue
            }
        }
        catch (err) {
            //述詞、delayMs、等待之錯誤: 停止重試並以該錯誤reject, settle仍恰通知一次
            settle(n, false, 'error')
            throw err
        }
        settle(n, o.ok, by)
        if (o.ok) {
            return o.value
        }
        throw o.reason

    }
}


export default pmRetry
