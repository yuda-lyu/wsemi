import genPm from './genPm.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'
import sleepSync from './_sleepSync.mjs'
import readUseSync from './_readUseSync.mjs'


//ms: opt類參數(位置參數, JSDoc與程式碼有預設10), 有效數字且為計時毫秒(isenum, use: 'timer', 0~2147483647, 可帶小數; 交給setTimeout), 非預期改用預設10
let RULE_MS = { fn: 'delay', name: 'ms', kind: 'enum', chk: { use: 'timer' } }


/**
 * Promise延遲毫秒，opt.useSync為true時改為同步等待(回傳undefined，不回傳Promise)
 *
 * 同步模式期間整個執行緒不能處理其他事(含計時器、I/O回調與畫面)，一般情況用非同步；僅供行程之exit、signal處理器等不可非同步之處使用。同步模式以Atomics.wait等待，環境不可Atomics.wait(如瀏覽器主執行緒、無SharedArrayBuffer)時拋Error，不默默改用非同步
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/delay.test.mjs Github}
 * @memberOf wsemi
 * @param {Number} [ms=10] 輸入延遲毫秒數，須為有效數字且在0至2147483647(計時器上限)之內，可帶小數，數字字串(去頭尾空白後為十進位寫法)亦可，預設10ms；非預期(NaN、負數、Infinity、超過2147483647、'0x10'、包裝物件、非數字等)視為未給而改用預設10ms，不報錯、不夾至上限
 * @param {Object} [opt=null] 輸入設定物件，預設null
 * @param {Boolean} [opt.useSync=false] 輸入是否同步等待布林值，須恰為true才同步(只讀一般物件之自有屬性)，給了而非布林或讀取拋錯者視為未給取預設false(非同步)，預設false
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'start'時為開始延遲(含ms為實際使用之延遲毫秒數，已套用預設值)，'done'時為延遲完畢而即將resolve(同步模式為等待完畢而即將返回)(含ms同上)；兩種模式之事件種類與次序相同；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響延遲，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於ms為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise|undefined} 非同步模式(預設)回傳Promise，resolve代表延遲完畢；opt.useSync為true時同步等待完畢後回傳undefined(無回傳值，同resolve)，環境不可同步等待時拋Error，其message為固定訊息'sync wait is not supported in this environment: Atomics.wait is unavailable'
 * @throws {Error} 僅opt.useSync為true且環境不可Atomics.wait時
 * @example
 * need test in browser
 *
 * delay(1000)
 * // => 延遲1s才執行
 *
 * //nodejs: 同步模式(期間整個執行緒不能處理其他事)
 * delay(1000, { useSync: true })
 * // => 阻塞1s後返回undefined
 *
 */
function delay(ms = 10, opt = null) {

    //check, 有效則取Number(ms), 非預期(含超出計時器上限、Infinity)改用預設, 不夾至上限
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    ms = col.take(ms, 10, RULE_MS)

    //trace, 觀察回調(opt.onTrace), 未給時為null; 本函數被多處以delay(ms)呼叫, 未傳opt時不取回調(免多一次取值與預設物件)
    let trace = opt ? getTrace(opt) : null

    //useSync, 須恰為true才同步(只讀一般物件之自有屬性, 讀取拋錯、非布林、未給皆取預設false); 未傳opt時不讀, 與未支援前同
    let useSync = opt ? readUseSync(opt) : false

    col.flush(opt)

    //同步模式, 事件種類與次序同非同步('start'、'done'), 只有等待之方式不同(S8)
    if (useSync) {
        if (trace) {
            trace('start', { ms })
        }
        sleepSync(ms)
        if (trace) {
            trace('done', { ms })
        }
        return undefined
    }

    let pm = genPm()
    if (trace) {
        trace('start', { ms })
    }
    setTimeout(function() {
        if (trace) {
            trace('done', { ms })
        }
        pm.resolve()
    }, ms)
    return pm
}


export default delay
