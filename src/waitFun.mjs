import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import isfun from './isfun.mjs'
import ispm from './ispm.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'
import nowMono from './_nowMono.mjs'


//attemptNum: opt類參數, 有效整數且為個數(iseint, use: 'count', min: 1), 非預期(含Infinity)改用預設200; timeInterval: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給setInterval), 非預期改用預設1000
let RULE_ATTEMPT_NUM = { fn: 'waitFun', name: 'opt.attemptNum', kind: 'eint', chk: { use: 'count', min: 1 } }
let RULE_TIME_INTERVAL = { fn: 'waitFun', name: 'opt.timeInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }
//timeoutMs: opt類參數, 總時限(排程第895項B13), 有效整數且為正數計時毫秒, 未給或非預期改用預設null(不限)
let RULE_TIMEOUT_MS = { fn: 'waitFun', name: 'opt.timeoutMs', kind: 'eint', chk: { use: 'timer', min: 1 } }

//OVER, 立即呼叫與總時限競速時代表逾時之記號
let OVER = Symbol('waitFun.over')


/**
 * 等待f函數回傳true
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/waitFun.test.mjs Github}
 * @memberOf wsemi
 * @param {Function} fun 輸入判斷用函數
 * @param {Object} opt 輸入設定物件，預設{}
 * @param {Integer} [opt.attemptNum=200] 輸入最大嘗試次數，為正整數(1至4294967295，數字字串亦可)，預設200，以輪詢週期計(立即呼叫不計)，計數超過attemptNum後於該次呼叫完成時仍未成立即reject，故fun最多被呼叫attemptNum+2次(立即1次與輪詢)；非預期(0、負數、小數、Infinity、超過4294967295、'0x10'等)視為未給而改用預設200，不報錯(Infinity不代表無限次輪詢)
 * @param {Integer} [opt.timeInterval=1000] 輸入嘗試時間週期，為正整數(1至2147483647，數字字串亦可)，單位為ms，預設1000；每個週期計1次，前一次呼叫未完成時該週期不呼叫fun(輪詢不重疊)但仍計入嘗試次數；非預期(0、負數、小數、Infinity、超過2147483647、'0x10'等)視為未給而改用預設1000，不報錯、不夾至上限
 * @param {Integer} [opt.timeoutMs=null] 輸入總時限毫秒，為正整數(1至2147483647，數字字串亦可)，自呼叫起算(含立即呼叫)；到時仍未成立即停止輪詢並reject固定字串'exceeded timeoutMs'，其後fun之結果與拒絕一律忽略(含fun永不settle之情形)；事件迴圈被同步佔住致計時器遲到時，另以單調時鐘比對期限：期限之後才取得之非同步結果與拒絕視為逾時，亦不再開始下一次呼叫；同步之fun執行中無法中斷，其回傳true者仍resolve；與attemptNum並用時先到者定案；不大於opt.timeInterval(預設1000)者於第一個週期之前或當下即到時，只有立即呼叫之一次而不再輪詢，須輪詢者另給較小之opt.timeInterval；非預期(0、負數、小數、Infinity、超過2147483647等)視為未給(不限時)，不報錯，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.attemptNum、opt.timeInterval或opt.timeoutMs為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, n, ... }，n為當下已計之週期數(立即呼叫為0)，供測試以事件(而非等待時間)同步與診斷；type為'call'時為即將呼叫fun，'result'時為fun已完成(含ok為其回傳是否為true)，'tick'時為每個週期(含busy為前一次呼叫是否仍未完成而本週期不呼叫)，'stop'時為計數超過attemptNum而前一次呼叫仍未完成時停止計時器，'resolve'時為即將resolve，'reject'時為即將reject(含reason為'error'fun拋錯或reject、'exceeded'超過最大嘗試次數、'timeout'超過opt.timeoutMs、'invalid'fun非函數)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響輪詢與結果，預設null
 * @returns {Promise} 回傳Promise，resolve回傳為空代表f函數回傳true；fun拋錯或其Promise被reject時(立即呼叫與輪詢皆同)停止輪詢並reject該錯誤，超過最大嘗試次數時reject固定字串'exceeded attemptNum'(不帶數值)；fun非函數時reject字串'invalid fun: must be a function'；fun回傳永不settle之Promise時亦不settle(不再累積呼叫)，計數超過attemptNum後停止計時器(本函數仍不settle，但不使行程無法結束)，需總時限者給opt.timeoutMs(逾時reject'exceeded timeoutMs'並停止輪詢)
 * @example
 *
 * async function topAsync() {
 *
 *     function test1() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let i = 0
 *             waitFun(function() {
 *                 i++
 *                 console.log('waiting: ' + i)
 *                 ms.push('waiting: ' + i)
 *                 return i >= 2
 *             })
 *                 .then(function() {
 *                     console.log('test1 then')
 *                     ms.push('test1 then')
 *                 })
 *
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 1100)
 *
 *         })
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // waiting: 1
 *     // waiting: 2
 *     // test1 then
 *     // ["waiting: 1","waiting: 2","test1 then"]
 *
 *     function test2() {
 *         let ms = []
 *         let i = 0
 *
 *         let f = () => {
 *             return new Promise((resolve, reject) => {
 *                 setTimeout(function() {
 *                     i++
 *                     console.log('waiting: ' + i)
 *                     ms.push('waiting: ' + i)
 *                     resolve(i >= 2)
 *                 }, 1100)
 *             })
 *         }
 *
 *         return waitFun(f)
 *             .then(function() {
 *                 console.log('test2 then')
 *                 ms.push('test2 then')
 *                 return ms
 *             })
 *
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // waiting: 1
 *     // waiting: 2
 *     // test2 then
 *     // ["waiting: 1","waiting: 2","test2 then"]
 *
 * }
 * topAsync().catch(() => {})
 *
 * //總時限: 到時停止輪詢並reject
 * waitFun(() => false, { timeInterval: 100, timeoutMs: 250 })
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // => exceeded timeoutMs
 *
 */
async function waitFun(fun, opt = {}) {
    let r = null

    //pm
    let pm = genPm()

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //check
    if (!isfun(fun)) {
        if (trace) {
            trace('reject', { n: 0, reason: 'invalid' })
        }
        pm.reject('invalid fun: must be a function')
        return pm
    }

    //func, asyncResult為最近一次fun是否回傳Promise(同步之fun執行中無法中斷, 其回傳不以總時限否決)
    let asyncResult = false
    let func = async () => {
        asyncResult = false //fun同步拋錯者不沿用前次之值
        let r = fun()
        asyncResult = ispm(r)
        if (asyncResult) {
            r = await r
        }
        return r
    }

    //timeoutMs, 總時限(自呼叫起算, 含立即呼叫); 數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11)
    let col = optVal.defer()
    let timeoutMs = col.take(get(opt, 'timeoutMs', null), null, RULE_TIMEOUT_MS)

    //deadline, 總時限之計時器: 到時即停止輪詢並reject'exceeded timeoutMs', 其後fun之結果一律忽略; 各定案路徑清除之
    let n = 0
    let t = null
    let over = false
    let tmr = null
    let pmOver = null
    let wake = null
    let tStart = 0
    let clearDeadline = () => {
        if (tmr !== null) {
            clearTimeout(tmr)
            tmr = null
        }
    }
    let expire = () => {
        clearDeadline()
        over = true
        if (t !== null) {
            clearInterval(t)
        }
        if (trace) {
            trace('reject', { n, reason: 'timeout' })
        }
        pm.reject('exceeded timeoutMs')
        wake(OVER)
    }
    //isPast, 是否已過總時限(事件迴圈被同步佔住時計時器晚於微任務執行, 接受非同步結果或開始下一次呼叫前另以單調時鐘比對)
    let isPast = () => timeoutMs !== null && nowMono() - tStart > timeoutMs
    if (timeoutMs !== null) {
        pmOver = new Promise((resolve) => {
            wake = resolve
        })
        tStart = nowMono()
        tmr = setTimeout(expire, timeoutMs)
    }

    //immediate call
    if (trace) {
        trace('call', { n: 0 })
    }
    try {
        r = timeoutMs === null ? await func() : await Promise.race([func(), pmOver]) //逾時者以race結束等待, fun之其後rejection由race承接
        if (r !== OVER && asyncResult && isPast() && !over) {
            expire()
            r = OVER
        }
    }
    catch (err) {
        if (asyncResult && isPast() && !over) {
            expire() //期限之後之拒絕一律忽略
            col.flush(opt)
            return pm
        }
        clearDeadline()
        if (trace) {
            trace('reject', { n: 0, reason: 'error' })
        }
        throw err
    }
    if (r === OVER) {
        col.flush(opt)
        return pm
    }
    if (trace) {
        trace('result', { n: 0, ok: r === true })
    }

    //其後讀取opt拋錯時(存取器)亦須清除總時限計時器, 否則計時器稍後reject一個無人承接之Promise
    let attemptNum = null
    let timeInterval = null
    try {
        if (r === true) {
            clearDeadline()
            col.flush(opt)
            if (trace) {
                trace('resolve', { n: 0 })
            }
            pm.resolve()
            return pm
        }

        //attemptNum, 有效則取Number(v), 非預期(含Infinity、超過個數上限)改用預設
        attemptNum = col.take(get(opt, 'attemptNum', null), 200, RULE_ATTEMPT_NUM)

        //timeInterval, 有效則取Number(v), 非預期(含Infinity、超出計時器上限)改用預設, 不夾至上限
        timeInterval = col.take(get(opt, 'timeInterval', null), 1000, RULE_TIME_INTERVAL)
        col.flush(opt)
    }
    catch (err) {
        clearDeadline()
        throw err
    }

    //check, 總時限於判定本段之前已到(立即呼叫之fun為同步而耗時超過總時限者, 計時器回呼於下一輪執行)
    if (over) {
        return pm
    }

    //setInterval, 每個週期計1次; 前一次呼叫未完成時該週期只計次不呼叫fun(輪詢不重疊), 逾次仍於呼叫完成時判定
    let running = false
    t = setInterval(async() => {
        if (over) {
            return
        }
        if (isPast()) {
            expire() //期限已過, 不再開始下一次呼叫
            return
        }
        n += 1
        //console.log('waitFun: ', n)

        //check
        if (running) {
            if (trace) {
                trace('tick', { n, busy: true })
            }
            if (n > attemptNum) {
                clearInterval(t) //已逾次則停止計時器, 逾次判定仍由執行中之該次呼叫完成時為之; 使fun永不settle時計時器不續跑而行程可自然結束
                if (trace) {
                    trace('stop', { n })
                }
            }
            return
        }
        running = true
        if (trace) {
            trace('tick', { n, busy: false })
            trace('call', { n })
        }

        //輪詢中fun拋錯或其Promise被reject, 同立即呼叫之處理: 停止輪詢並reject該錯誤, 不得使計時器之async回呼reject(未處理之rejection且輪詢永不停止)
        try {
            r = await func()
        }
        catch (err) {
            if (!over && asyncResult && isPast()) {
                expire() //期限之後之拒絕一律忽略
            }
            if (over) {
                return //已因總時限定案
            }
            clearInterval(t)
            clearDeadline()
            if (trace) {
                trace('reject', { n, reason: 'error' })
            }
            pm.reject(err)
            return
        }
        finally {
            running = false
        }
        if (!over && asyncResult && isPast()) {
            expire() //期限之後之非同步結果一律忽略
        }
        if (over) {
            return
        }
        if (trace) {
            trace('result', { n, ok: r === true })
        }
        if (r === true) {
            //console.log('resolve', n)
            clearInterval(t)
            clearDeadline()
            if (trace) {
                trace('resolve', { n })
            }
            pm.resolve()
            return
        }
        if (n > attemptNum) {
            //console.log('reject', n, attemptNum)
            clearInterval(t)
            clearDeadline()
            if (trace) {
                trace('reject', { n, reason: 'exceeded' })
            }
            pm.reject('exceeded attemptNum') //已超過最大次數, 固定詞彙不帶數值
        }

    }, timeInterval)

    return pm
}


export default waitFun
