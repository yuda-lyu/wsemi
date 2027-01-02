import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import ispm from './ispm.mjs'
import isbol from './isbol.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'
import isThenable from './isThenable.mjs'
import getTrace from './getTrace.mjs'
import isAbortSignal from './isAbortSignal.mjs'
import readNewKey from './_optNewKey.mjs'
import pmMarkHandled, { isNativePm } from './_pmMarkHandled.mjs'


/**
 * 為Promise添加逾時限制
 *
 * 以Promise.race令pm與計時器競速，pm先完成則原樣回傳其resolve或reject之結果，逾時則reject一個Error
 * 該Error之message為'timeout[ms數ms]'(有label時置於前綴)，並帶有code為'TIMEOUT'與timeout為逾時毫秒數等欄位，供呼叫端辨別為逾時而非pm自身之錯誤
 * 注意JavaScript無法中止已啟動之Promise，逾時僅代表不再等待其結果，pm內之工作仍會繼續執行至自然結束，若需一併中止內部工作(如子進程)須由pm自行處理
 * 本函數為async function，參數錯誤亦以reject傳出而非同步throw，故可與逾時錯誤一併由.catch或try/catch接住
 * 逾時計時器不unref：pm未落定時行程會存活至逾時
 * 要提早結束等待者(如服務停止)，給opt.signal(AbortSignal)並於停止時中止之；或傳入Promise.race([pm, pmStop])，pmStop落定時本函數即以其結果落定並清除計時器；pmStop須每次呼叫各建一個、停止時逐一resolve，共用同一個長期未落定之Promise會使各次呼叫之回呼持續累積於其上
 * pm之落定、逾時與opt.signal之中止以先發生者定案：同一段同步程式內pm先落定而後中止者由pm定案，中止在先者由中止定案；opt.onTrace之settle事件其by與ok即實際定案者
 * pm其後之reject一律視為已處理，不成為未處理之rejection：逾時或中止而定案者，以及因ms或opt.signal無效、呼叫時已中止而拒絕者皆同
 * pm自身亦可能以code為'TIMEOUT'之錯誤reject(如巢狀之pmTimeout)，須確知是否為本層逾時者以opt.onTrace之timeout事件判定，或給opt.useResolve
 * 逾時不視為錯誤者給opt.useResolve為true，逾時即以opt.valueTimeout完成(resolve)而不拒絕；只改變逾時之結果，pm自身之reject、opt.signal之取消與輸入無效仍為拒絕，ms之有效範圍亦不變(負數仍拒絕，以剩餘時間計算ms者須自行限制為不小於0)。pm可能以與opt.valueTimeout相同之值完成者，以自建之物件或Symbol為opt.valueTimeout辨別
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pmTimeout.test.mjs Github}
 * @memberOf wsemi
 * @param {Promise} pm 輸入Promise物件，非Promise時reject錯誤'invalid pm: must be a Promise'
 * @param {Integer} ms 輸入逾時毫秒數，必須參數，須為有效整數且在0至2147483647(計時器上限)之內(數字字串亦可)，為0代表下一輪事件迴圈即逾時；非預期(負數、小數、Infinity、超過2147483647、'0x10'、包裝物件、非數字等)reject錯誤'invalid ms: must be an integer within 0 to 2147483647'(訊息固定、不帶輸入值)，不夾至上限
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.label=''] 輸入識別字串，將置於逾時錯誤訊息之前綴以利辨識來源，非有效字串時回退為空字串，預設''
 * @param {AbortSignal} [opt.signal=null] 輸入取消等待用之AbortSignal，中止時立即清除逾時計時器並以signal.reason(原值，abort()未給者為名稱'AbortError'之DOMException)reject，以signal.aborted判別取消；呼叫時已中止者不啟動計時器即reject(pm已完成者亦同)；pm或逾時先發生者不受其後之中止影響，並移除於signal上之監聽；只取消等待，pm內之工作仍繼續，pm其後之reject不成為未處理之rejection；給了而非AbortSignal者(AbortController、形狀相似之物件等)reject錯誤'invalid opt.signal: must be an AbortSignal'，undefined與null視為未給，預設null
 * @param {Boolean} [opt.useResolve=false] 輸入逾時是否改以opt.valueTimeout完成(resolve)布林值，給了而非布林者reject錯誤'invalid opt.useResolve: must be a boolean'，undefined與null視為未給，預設false
 * @param {*} [opt.valueTimeout=undefined] 輸入opt.useResolve為true而逾時者之完成值，可為null等任意值，為Promise者reject錯誤'invalid opt.valueTimeout: must be a value other than a Promise'，不論因何提早拒絕，該Promise其後之拒絕皆不成為未處理之拒絕；opt.useResolve未給或為false、null者不讀取，預設undefined
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'start'時為已啟動逾時計時器(含ms為逾時毫秒數)，'timeout'時為逾時計時器已到期而即將reject逾時錯誤，或以opt.valueTimeout完成(含ms)，'settle'時為本函數即將resolve或reject(含by為'pm'代表pm先完成、'timeout'代表逾時勝出、'abort'代表由opt.signal取消、'invalid'代表輸入檢核失敗，ok為pm先完成時是否resolve，其餘皆為false，以opt.valueTimeout完成者亦為false)；每次呼叫恰通知一次settle，檢核失敗與呼叫時已中止者不通知start與timeout；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響逾時判定，預設null
 * @returns {Promise} 回傳Promise，pm先完成則resolve或reject其結果，逾時則reject一個code為'TIMEOUT'之Error(opt.useResolve為true者改為resolve其opt.valueTimeout)，由opt.signal取消則reject其signal.reason
 * @example
 * //need test in nodejs
 *
 * async function test() {
 *
 *     //pm先完成則原樣回傳其結果
 *     let r1 = await pmTimeout(delay(10).then(() => 'ok'), 1000)
 *     console.log('r1', r1)
 *     // => r1 ok
 *
 *     //逾時則reject一個code為'TIMEOUT'之Error
 *     try {
 *         await pmTimeout(delay(3000), 100)
 *     }
 *     catch (err) {
 *         console.log('r2', err.message, err.code, err.timeout)
 *         // => r2 timeout[100ms] TIMEOUT 100
 *     }
 *
 *     //有label時置於訊息前綴
 *     try {
 *         await pmTimeout(delay(3000), 100, { label: 'fetchUser' })
 *     }
 *     catch (err) {
 *         console.log('r3', err.message)
 *         // => r3 fetchUser timeout[100ms]
 *     }
 *
 *     //pm自身之reject原樣傳出, 其code非'TIMEOUT'故可與逾時區分
 *     try {
 *         await pmTimeout(Promise.reject(new Error('mine')), 1000)
 *     }
 *     catch (err) {
 *         console.log('r4', err.message, err.code)
 *         // => r4 mine undefined
 *     }
 *
 *     //提早結束: 每次呼叫各建一個pmStop並登記, 停止時逐一resolve, 結束後移除登記
 *     let stops = new Set()
 *     let runOnce = async () => {
 *         let pmStop = genPm()
 *         stops.add(pmStop)
 *         try {
 *             return await pmTimeout(Promise.race([delay(3000), pmStop]), 2000)
 *         }
 *         finally {
 *             stops.delete(pmStop)
 *         }
 *     }
 *     setTimeout(() => {
 *         for (let pmStop of stops) {
 *             pmStop.resolve('stopped')
 *         }
 *     }, 100)
 *     console.log('r5', await runOnce())
 *     // => r5 stopped
 *
 *     //逾時改回指定值: 只轉換本層之逾時, 其他錯誤照拋
 *     let r6 = await pmTimeout(delay(3000).then(() => 'ok'), 100, { useResolve: true, valueTimeout: 'no response' })
 *     console.log('r6', r6)
 *     // => r6 no response
 *
 *     //以AbortSignal取消等待, 拒絕值為signal.reason
 *     let ac = new AbortController()
 *     setTimeout(() => {
 *         ac.abort('stopped')
 *     }, 100)
 *     try {
 *         await pmTimeout(delay(3000), 2000, { signal: ac.signal })
 *     }
 *     catch (err) {
 *         console.log('r7', err, ac.signal.aborted)
 *         // => r7 stopped true
 *     }
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function pmTimeout(pm, ms, opt = {}) {

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //useResolve, 逾時改以valueTimeout完成; 給了而無效者拒絕(決定逾時時為完成或拒絕, 不視為未給); valueTimeout只於useResolve給了而不是false、null時讀取
    //  先於各項檢查讀取, 無效者於signal之檢查之後才拒絕: valueTimeout誤給Promise者不採用, 不論因哪一項檢查而提早拒絕, 其後之拒絕皆不得成為未處理之拒絕
    let { err: msgUse, v: useResolve = false } = readNewKey(opt, 'useResolve', isbol, 'a boolean')
    let valueTimeout
    if (useResolve) {
        let rv = readNewKey(opt, 'valueTimeout', (v) => {
            pmMarkHandled(v)
            return !isThenable(v)
        }, 'a value other than a Promise', true)
        msgUse = rv.err
        valueTimeout = rv.v
    }
    else if (msgUse !== null) {
        try {
            pmMarkHandled(opt.valueTimeout)
        }
        catch (err) {} //讀取拋錯者無從承接
    }

    //check, pm與ms給錯視為程式撰寫錯誤
    //本函數為async function, 故此處throw會轉為reject傳出, 與pm*家族之錯誤傳遞管道一致(見pmSeries/pmChain)
    if (!ispm(pm)) {
        if (trace) {
            trace('settle', { by: 'invalid', ok: false })
        }
        throw new Error('invalid pm: must be a Promise')
    }

    //quiet, 不再等待pm而拒絕者, pm其後之reject另行承接, 不成為未處理之rejection; 不拋錯
    let quiet = () => {
        pmMarkHandled(pm)
        if (isNativePm(pm)) {
            return
        }
        try {
            Promise.resolve(pm).then(() => {}, () => {}) //非原生之Promise
        }
        catch (err) {}
    }

    //check, 必須參數: 須為有效整數且在0至2147483647(計時器上限)之內(iseint, use: 'timer'), 超過上限、Infinity、'0x10'等非預期之輸入reject, 不夾至上限
    if (!iseint(ms, { use: 'timer' })) {
        quiet()
        if (trace) {
            trace('settle', { by: 'invalid', ok: false })
        }
        throw new Error('invalid ms: must be an integer within 0 to 2147483647')
    }

    //取值(檢測之值即使用之值)
    ms = Number(ms)

    //signal, 未給為null, 給了而無效者無從取消故拒絕, 不視為未給
    let { err: msgSignal, v: signal = null } = readNewKey(opt, 'signal', isAbortSignal, 'an AbortSignal')
    if (msgSignal !== null) {
        quiet()
        if (trace) {
            trace('settle', { by: 'invalid', ok: false })
        }
        throw new Error(msgSignal)
    }

    //check, useResolve與valueTimeout
    if (msgUse !== null) {
        quiet()
        if (trace) {
            trace('settle', { by: 'invalid', ok: false })
        }
        throw new Error(msgUse)
    }

    //check, 呼叫時已中止者不啟動計時器
    if (signal !== null && signal.aborted) {
        quiet()
        if (trace) {
            trace('settle', { by: 'abort', ok: false })
        }
        throw signal.reason
    }

    //label
    let label = get(opt, 'label', null)
    if (!isestr(label)) {
        label = ''
    }

    //msgErr, label為空時不加前綴, 避免訊息出現多餘之前導空白
    let msgErr = `timeout[${ms}ms]`
    if (isestr(label)) {
        msgErr = `${label} ${msgErr}`
    }

    //stop, 供逾時與取消用之Promise, 先發生者以end定案, kind為其來源
    let t
    let stop = genPm()
    let kind = null
    let end = (k, err) => {
        if (kind === null) {
            kind = k
            stop.reject(err)
        }
    }
    t = setTimeout(() => {
        if (trace) {
            trace('timeout', { ms })
        }
        let e = new Error(msgErr)
        e.code = 'TIMEOUT' //供呼叫端辨別為逾時而非pm自身之錯誤
        e.timeout = ms
        end('timeout', e)
    }, ms)

    //onAbort, 取消: 立即清除計時器並以signal.reason落定
    let onAbort = () => {
        clearTimeout(t)
        end('abort', signal.reason)
    }
    if (signal !== null) {
        signal.addEventListener('abort', onAbort, { once: true })
    }

    if (trace) {
        trace('start', { ms })
    }

    //race, 先完成者勝出(同Promise.race: 兩者皆已完成者以先完成者為準, 如同一時刻pm先resolve而後取消者為pm); by與ok於勝出當下記錄, 與實際落定者一致
    //無論勝負皆須clearTimeout: pm先完成時若不清除, 計時器會持續佔住event loop而延後process結束
    //pm逾時落敗後其自身之reject仍由此處掛載之handler接住, 不會產生unhandled rejection
    let won = null
    let win = (by, ok, settle) => (v) => {
        if (won === null) {
            won = { by: by === 'stop' ? kind : by, ok }
        }
        settle(v)
    }
    let r = new Promise((resolve, reject) => {
        Promise.resolve(pm).then(win('pm', true, resolve), win('pm', false, reject))
        stop.then(() => {}, win('stop', false, (err) => (useResolve && kind === 'timeout' ? resolve(valueTimeout) : reject(err)))) //取消者不論useResolve一律拒絕
    })
        .finally(() => {
            clearTimeout(t)
            if (signal !== null) {
                signal.removeEventListener('abort', onAbort) //signal常為長期共用, 不移除則各次呼叫之監聽持續累積
            }
            if (trace) {
                trace('settle', won)
            }
        })

    return r
}


export default pmTimeout
