import genPm from './genPm.mjs'
import pm2resolve from './pm2resolve.mjs'
import pmSettleByState from './_pmSettleByState.mjs'
import isfun from './isfun.mjs'
import isbol from './isbol.mjs'
import isAbortSignal from './isAbortSignal.mjs'
import isThenable from './isThenable.mjs'
import yieldTask from './_yieldTask.mjs'
import nowMono from './_nowMono.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'
import readNewKey from './_optNewKey.mjs'


//takeLimit: opt類參數(位置參數, 預設0=不限), 有效整數且為個數(iseint, use: 'count'), 非預期(含Infinity)改用預設0(不限)
let RULE_TAKE_LIMIT = { fn: 'pmQueue', name: 'takeLimit', kind: 'eint', chk: { use: 'count' } }

//maxWaiting, waitMs: opt類參數, 有效整數且為個數(可為0)、正數計時毫秒, 非預期改用預設null(不限)
let RULE_MAX_WAITING = { fn: 'pmQueue', name: 'opt.maxWaiting', kind: 'eint', chk: { use: 'count' }, defDesc: 'null (no limit)' }
let RULE_WAIT_MS = { fn: 'pmQueue', name: 'opt.waitMs', kind: 'eint', chk: { use: 'timer', min: 1 }, defDesc: 'null (no limit)' }


/**
 * 通過佇列限制與呼叫非同步(Promise)函數，可推入不同之非同步函數，將一併受限
 *
 * 通過new建構，呼叫時輸入不同之非同步函數，以及其輸入參數，會推入佇列後並循序等待執行
 *
 * 每個任務開始前皆先讓出執行權一次(不經計時器)：任務不於呼叫當下同步開始；takeLimit大於0而後一任務接續前一任務者，前一任務之後續處理(含呼叫端鏈接之多段then、以async函數包裝者)先於後一任務之開始
 *
 * 可限制同時運行的非同步函數總數量(takeLimit>0)，可只取最後呼叫的非同步函數進行防抖功能(takeLast=true)，代表前面的呼叫皆自動轉為catch，而其回傳訊息為物件{reason:'cancelled'}
 *
 * 可限制等候件數(opt.maxWaiting)與等候時間(opt.waitMs)，並可使尚未開始之任務離開(withSignal、stop)。沒有執行者一律以物件{reason}被reject，其任務函數永不執行，離開當下即釋放任務函數與其輸入；已開始者不受影響，由任務函數自行處理。reason為：
 * 'busy'為名額已滿且等候者已達opt.maxWaiting；'timeout'為等候逾opt.waitMs；'aborted'為送出者之signal於開始前已中止；'stopped'為佇列已停止。同時符合多項時依'aborted'、'stopped'、'busy'之順序取其一
 *
 * 名額為同時處理數量；任務自取得名額至開始執行之間另讓出執行權一次，此期間仍屬尚未開始，可因signal、stop或逾時而離開，其名額即由後一件遞補
 *
 * 任務函數同步回傳只有then之物件(自訂之thenable、資料庫查詢建構器等)者與回傳Promise相同：等其落定才視為結束而讓出名額，then只呼叫一次；takeLast下回傳時已有後一件者不啟動之，直接取消
 *
 * 與takeLast並用時，「最後呼叫者」為最後受理者：送出當下即被拒絕者(busy、stopped、aborted)不計；受理後因逾時、中止或停止而離開者仍計，此時其前已執行之各件照樣得'cancelled'，即該輪沒有任何一件得到結果
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pmQueue.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer} [takeLimit=0] 輸入同時處理數量整數(0至4294967295，數字字串亦可)，預設0，代表無限制；非預期(負數、小數、Infinity、超過4294967295、'0x10'、包裝物件、非數字等)視為未給而改用預設0(無限制)，不報錯
 * @param {Boolean} [takeLast=false] 輸入多次觸發時是否只取最後呼叫的非同步函數，預設false，搭配takeLimit=0進行非同步函數防抖
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.maxWaiting=null] 輸入等候件數上限整數(0至4294967295，數字字串亦可)，不含執行中者，0代表名額已滿時不等候；達上限時其後送入者立即以{reason:'busy'}被reject；takeLimit為0(無限制)時沒有等候故不起作用；非預期(負數、小數、Infinity、非數字等，含讀取拋錯、opt非一般物件)視為未給即不限，預設null
 * @param {Integer} [opt.waitMs=null] 輸入等候開始執行之時限整數，單位毫秒(1至2147483647，數字字串亦可)，自送入起算，逾時未開始者以{reason:'timeout'}被reject；只限等候名額者，送入時即有名額者不限；以單調時鐘計，不受系統校時影響；takeLimit為0(無限制)時不起作用；非預期(0、負數、小數、Infinity、非數字等，含讀取拋錯、opt非一般物件)視為未給即不限，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於takeLimit、opt.maxWaiting、opt.waitMs為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'push'時為任務已排入佇列而開始計等候時間(含n為依呼叫順序由1起算之任務序號；回調內停止或中止者該件即離開，回調內再送入者排在其後)，'start'時為任務開始執行(含n、running為含該任務之執行中任務數)，'end'時為任務執行完畢而即將依結果resolve或reject其Promise(含n、running為不含該任務之執行中任務數、ok為任務是否成功)，'cancel'時為takeLast下非最後呼叫者之結果被捨棄而即將reject{ reason: 'cancelled' }(含n)，'refuse'時為送入當下不受理而即將reject(含reason為'aborted'、'stopped'或'busy'；不給任務序號，亦無push事件)，'leave'時為已受理而尚未開始者離開，即將reject(含n、reason為'timeout'、'aborted'或'stopped'；其後無start與end事件)；任務非函數時仍通知start與end(ok為false)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響佇列，預設null
 * @returns {Function} 回傳Function，第1參數為非同步函數，第2參數之後為欲輸入非同步函數之參數。回傳為Promise，resolve回傳成功結果而reject回傳失敗訊息；任務之取消(其reject值之reason為'cancelled')以{ reason: 'cancelled' }傳出；第1參數(任務)非函數時(執行期提交之工作，不同步拋錯)該任務照常排入佇列(takeLast下非函數為最後一筆時其前之任務照常被取消)，輪到時其Promise以固定字串'invalid fun: must be a function'被reject，不影響佇列中其他任務。
 * 回傳之Function另有下列方法：
 * withSignal(signal, fun, ...input)：同直接呼叫(fun, ...input)，另以AbortSignal表示送出者離開：送出前已中止者立即以{ reason: 'aborted' }被reject而不占名額，尚未開始而中止者亦同，開始執行後之中止不起作用；監聽於開始或離開時移除。signal非AbortSignal(含未給、AbortController)者視為沒有離開信號；
 * stop()：停止受理，尚未開始者與其後送入者以{ reason: 'stopped' }被reject，執行中者照常完成並得到其結果；回傳Promise，於呼叫當下執行中之各件全部結束(其Promise已依結果resolve或reject)時resolve(無值)，沒有執行中者即resolve；可重複呼叫，各次分別以其當下執行中者計；任務函數內等待本函數之結果者會等到自己，不會結束；
 * open()：恢復受理，可重複呼叫；已被拒絕者不復原；先前stop()之Promise仍只等其當下執行中者，不計恢復後送入者
 * @example
 *
 * async function topAsync() {
 *
 *     async function test1() {
 *         return new Promise((resolve, reject) => {
 *
 *             let ms = []
 *             let pmq = pmQueue(1) //同時處理1個
 *
 *             function fun1(v) {
 *                 console.log('call fun1')
 *                 ms.push('call fun1')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun1 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 300)
 *                 })
 *             }
 *
 *             function fun2(v) {
 *                 console.log('call fun2')
 *                 ms.push('call fun2')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun2 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 200)
 *                 })
 *             }
 *
 *             function fun3(v) {
 *                 console.log('call fun3')
 *                 ms.push('call fun3')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun3 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 100)
 *                 })
 *             }
 *
 *             pmq(fun1, 'inp1')
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun2, 'inp2')
 *                 .then(function(msg) {
 *                     console.log('t2 then', msg)
 *                     ms.push('t2 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t2 catch', msg)
 *                     ms.push('t2 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun3, 'inp3')
 *                 .then(function(msg) {
 *                     console.log('t3 then', msg)
 *                     ms.push('t3 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t3 catch', msg)
 *                     ms.push('t3 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 700)
 *         })
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // call fun1
 *     // t1 then #inp1
 *     // call fun2
 *     // t2 then #inp2
 *     // call fun3
 *     // t3 then #inp3
 *     // ["call fun1","fun1 resolve: inp1","t1 then: #inp1","call fun2","fun2 resolve: inp2","t2 then: #inp2","call fun3","fun3 resolve: inp3","t3 then: #inp3"]
 *
 *     async function test2() {
 *         return new Promise((resolve, reject) => {
 *
 *             let ms = []
 *             let pmq = pmQueue(2) //同時處理2個
 *
 *             function fun1(v) {
 *                 console.log('call fun1')
 *                 ms.push('call fun1')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun1 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 300)
 *                 })
 *             }
 *
 *             function fun2(v) {
 *                 console.log('call fun2')
 *                 ms.push('call fun2')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun2 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 200)
 *                 })
 *             }
 *
 *             function fun3(v) {
 *                 console.log('call fun3')
 *                 ms.push('call fun3')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun3 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 100)
 *                 })
 *             }
 *
 *             pmq(fun1, 'inp1')
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun2, 'inp2')
 *                 .then(function(msg) {
 *                     console.log('t2 then', msg)
 *                     ms.push('t2 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t2 catch', msg)
 *                     ms.push('t2 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun3, 'inp3')
 *                 .then(function(msg) {
 *                     console.log('t3 then', msg)
 *                     ms.push('t3 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t3 catch', msg)
 *                     ms.push('t3 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 700)
 *         })
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // call fun1
 *     // call fun2
 *     // t2 then #inp2
 *     // call fun3
 *     // t1 then #inp1
 *     // t3 then #inp3
 *     // ["call fun1","call fun2","fun2 resolve: inp2","t2 then: #inp2","call fun3","fun1 resolve: inp1","t1 then: #inp1","fun3 resolve: inp3","t3 then: #inp3"]
 *
 *     async function test3() {
 *         return new Promise((resolve, reject) => {
 *
 *             let ms = []
 *             let pmq = pmQueue(null) //同時處理全部
 *
 *             function fun1(v) {
 *                 console.log('call fun1')
 *                 ms.push('call fun1')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun1 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 300)
 *                 })
 *             }
 *
 *             function fun2(v) {
 *                 console.log('call fun2')
 *                 ms.push('call fun2')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun2 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 200)
 *                 })
 *             }
 *
 *             function fun3(v) {
 *                 console.log('call fun3')
 *                 ms.push('call fun3')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun3 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 100)
 *                 })
 *             }
 *
 *             pmq(fun1, 'inp1')
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun2, 'inp2')
 *                 .then(function(msg) {
 *                     console.log('t2 then', msg)
 *                     ms.push('t2 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t2 catch', msg)
 *                     ms.push('t2 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun3, 'inp3')
 *                 .then(function(msg) {
 *                     console.log('t3 then', msg)
 *                     ms.push('t3 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t3 catch', msg)
 *                     ms.push('t3 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 700)
 *         })
 *     }
 *     console.log('test3')
 *     let r3 = await test3()
 *     console.log(JSON.stringify(r3))
 *     // test3
 *     // call fun1
 *     // call fun2
 *     // call fun3
 *     // t3 then #inp3
 *     // t2 then #inp2
 *     // t1 then #inp1
 *     // ["call fun1","call fun2","call fun3","fun3 resolve: inp3","t3 then: #inp3","fun2 resolve: inp2","t2 then: #inp2","fun1 resolve: inp1","t1 then: #inp1"]
 *
 *     async function test4() {
 *         return new Promise((resolve, reject) => {
 *
 *             let ms = []
 *             let pmq = pmQueue(null, true) //同時處理全部, 但只拿最後執行者的結果
 *
 *             function fun1(v) {
 *                 console.log('call fun1')
 *                 ms.push('call fun1')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun1 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 300)
 *                 })
 *             }
 *
 *             function fun2(v) {
 *                 console.log('call fun2')
 *                 ms.push('call fun2')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun2 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 200)
 *                 })
 *             }
 *
 *             function fun3(v) {
 *                 console.log('call fun3')
 *                 ms.push('call fun3')
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         ms.push('fun3 resolve: ' + v)
 *                         resolve('#' + v)
 *                     }, 100)
 *                 })
 *             }
 *
 *             pmq(fun1, 'inp1')
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun2, 'inp2')
 *                 .then(function(msg) {
 *                     console.log('t2 then', msg)
 *                     ms.push('t2 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t2 catch', msg)
 *                     ms.push('t2 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             pmq(fun3, 'inp3')
 *                 .then(function(msg) {
 *                     console.log('t3 then', msg)
 *                     ms.push('t3 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t3 catch', msg)
 *                     ms.push('t3 catch: ' + 'reason ' + msg.reason)
 *                 })
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 700)
 *         })
 *     }
 *     console.log('test4')
 *     let r4 = await test4()
 *     console.log(JSON.stringify(r4))
 *     // test4
 *     // call fun1
 *     // call fun2
 *     // call fun3
 *     // t3 then #inp3
 *     // t2 catch { reason: 'cancelled' }
 *     // t1 catch { reason: 'cancelled' }
 *     // ["call fun1","call fun2","call fun3","fun3 resolve: inp3","t3 then: #inp3","fun2 resolve: inp2","t2 catch: reason cancelled","fun1 resolve: inp1","t1 catch: reason cancelled"]
 *
 *     async function test5() {
 *         let ms = []
 *         let pmq = pmQueue(1, false, { maxWaiting: 2, waitMs: 100 }) //同時處理1個, 至多2個等候, 等候至多100毫秒
 *         let wait = (t) => new Promise((resolve) => setTimeout(resolve, t))
 *         let fun = async (name, t) => {
 *             await wait(t)
 *             return name
 *         }
 *         let log = (name, pm) => pm.then((r) => ms.push(`${name} then: ${r}`), (err) => ms.push(`${name} catch: ${err.reason}`))
 *         let ac = new AbortController()
 *         let ps = [
 *             log('t1', pmq(fun, 'inp1', 300)),
 *             log('t2', pmq.withSignal(ac.signal, fun, 'inp2', 10)),
 *             log('t3', pmq(fun, 'inp3', 10)),
 *             log('t4', pmq(fun, 'inp4', 10)), //等候者已有2個
 *         ]
 *         ac.abort() //t2之送出者離開
 *         await wait(200)
 *         let pmStop = pmq.stop().then(() => ms.push('stopped'))
 *         ps.push(log('t5', pmq(fun, 'inp5', 10)))
 *         await Promise.all([...ps, pmStop])
 *         pmq.open()
 *         await log('t6', pmq(fun, 'inp6', 10))
 *         return ms
 *     }
 *     console.log('test5')
 *     let r5 = await test5()
 *     console.log(JSON.stringify(r5))
 *     // test5
 *     // ["t4 catch: busy","t2 catch: aborted","t3 catch: timeout","t5 catch: stopped","t1 then: inp1","stopped","t6 then: inp6"]
 *
 * }
 * topAsync().catch(() => {})
 *
 */
function pmQueue(takeLimit = 0, takeLast = false, opt = {}) {

    function ClsPmQueue(takeLimit, takeLast) {

        //trace, 觀察回調(opt.onTrace), 未給時為null
        let trace = getTrace(opt)

        //takeLimit, 有效則取Number(v), 非預期(含Infinity)改用預設0(無限制)
        //  數值類opt判定時只收集, opt之其他讀取(getTrace)已完成, 才至多讀一次opt.debug(V11, 排程第437項①)
        let col = optVal.defer()
        takeLimit = col.take(takeLimit, 0, RULE_TAKE_LIMIT)

        //maxWaiting, waitMs, 只於給了該自有鍵時才讀; 讀取拋錯、opt非一般物件者以無效值計而同一警告
        let takeNew = (key, rule) => {
            let { err, v } = readNewKey(opt, key, () => true, 'readable')
            return col.take(err === null ? v : NaN, null, rule)
        }
        let maxWaiting = takeNew('maxWaiting', RULE_MAX_WAITING)
        let waitMs = takeNew('waitMs', RULE_WAIT_MS)
        col.flush(opt)

        //takeLast
        if (!isbol(takeLast)) {
            takeLast = false
        }

        //waits, 等候名額者; readys, 已取得名額而尚未開始者(讓出執行權中); runs, 執行中者. 三者互斥, 名額由後兩者占用
        let waits = new Map()
        let readys = new Set()
        let runs = new Set()

        //kHead, kTail, waits之鍵為加入順序之連號, 取用時由kHead往後找, 每號至多跳過一次: 若每次自Map之開頭列舉, 引擎須跳過已移除之格而耗時隨積壓平方成長
        let kHead = 1
        let kTail = 0

        //seq, 任務序號; nLast, 最後受理者之序號(只存序號, 不留其fun與輸入)
        let seq = 0
        let nLast = 0

        let isStopped = false

        let isFull = () => takeLimit > 0 && readys.size + runs.size >= takeLimit

        //isSuperseded, takeLast時是否非最後受理者
        let isSuperseded = (p) => takeLast && p.n !== nLast

        //getOut, 不可受理之原因, 無則為null
        let getOut = (signal) => {
            if (signal !== null && signal.aborted) {
                return 'aborted'
            }
            return isStopped ? 'stopped' : null
        }

        //off, 移除計時器與中止監聽
        let off = (p) => {
            clearTimeout(p.timer)
            if (p.signal !== null) {
                p.signal.removeEventListener('abort', p.onAbort)
            }
        }

        //leave, 尚未開始者離開: 立即釋放其fun與輸入並以reason拒絕; 已開始或已離開者不處理, 故同時發生之逾時、中止、停止與開始只有先到者生效
        let leave = (p, reason) => {
            if (!waits.delete(p.key) && !readys.delete(p)) {
                return
            }
            off(p)
            p.fun = null
            p.input = null
            if (trace) {
                trace('leave', { n: p.n, reason })
            }
            p.pm.reject({ reason })
            next()
        }

        //exec, 執行已取得名額者
        let exec = async (p) => {

            //yieldTask, 執行前讓出至下一個巨任務, 使前一個任務先完成promise(含呼叫端鏈接之多段then); 不用計時器(Windows約15毫秒一次)
            await yieldTask()

            //開始之前另查signal之狀態(abort事件可被他人之監聽函數攔下), 並以單調時鐘比對期限(事件迴圈被同步佔住時計時器晚於此處執行)
            if (p.signal !== null && p.signal.aborted) {
                leave(p, 'aborted')
            }
            else if (p.tWait !== null && nowMono() - p.tWait > waitMs) {
                leave(p, 'timeout')
            }

            //start
            if (!readys.delete(p)) {
                return //已離開
            }
            off(p)
            runs.add(p)
            if (trace) {
                trace('start', { n: p.n, running: runs.size })
            }

            //res, 任務為執行期提交之工作: 無效以固定字串(不回顯值)reject該任務, 判定本身拋錯(如已撤銷之Proxy)亦視為無效
            let res
            if (!isfun(p.fun)) {
                res = {
                    state: 'error',
                    msg: 'invalid fun: must be a function',
                }
            }
            else {
                res = await pm2resolve(p.fun)(...p.input)

                //pm2resolve只等Promise: 只有then之物件於此等其落定, 其後才視為結束; 已非最後受理者必取消, 不啟動惰性者
                if (res.state === 'success' && !isSuperseded(p) && isThenable(res.msg)) {
                    try {
                        res = { state: 'success', msg: await res.msg }
                    }
                    catch (err) {
                        res = { state: 'error', msg: err }
                    }
                }
            }

            //end, 於依結果settle該任務之Promise之前通知
            if (trace) {
                trace('end', { n: p.n, running: runs.size - 1, ok: res.state === 'success' })
            }

            //settle, takeLast時非最後受理者一律取消; 其餘依結果狀態決定, 任務自身之取消亦以{ reason: 'cancelled' }傳出
            if (isSuperseded(p)) {
                if (trace) {
                    trace('cancel', { n: p.n })
                }
                p.pm.reject({ reason: 'cancelled' })
            }
            else {
                pmSettleByState(p.pm, res.state, res.msg)
            }

            //讓出名額, 於settle之後: end與cancel事件之回調內送入者排在既有等候者之後
            runs.delete(p)
            for (let f of p.ends) { //等其結束之stop
                f()
            }
            next()
        }

        //next, 有名額時依加入順序使等候者取得名額
        let next = () => {
            while (waits.size > 0 && !isFull()) {
                while (!waits.has(kHead)) { //已離開者
                    kHead += 1
                }
                let p = waits.get(kHead)
                waits.delete(kHead)
                readys.add(p)
                exec(p)
            }
        }

        //submit, 送入任務, signal為null代表沒有離開信號
        let submit = (signal, fun, input) => {
            let pm = genPm()

            //out, 不受理者: 不占名額, 亦不計為takeLast之最後一件
            let out = getOut(signal)
            if (out === null && maxWaiting !== null && isFull() && waits.size >= maxWaiting) {
                out = 'busy'
            }
            if (out !== null) {
                if (trace) {
                    trace('refuse', { reason: out })
                }
                pm.reject({ reason: out })
                return pm
            }

            //p, 下方之監聽與計時器只引用p而不引用fun與input, 離開時清空p之兩欄即可釋放
            seq += 1
            nLast = seq
            kTail += 1
            let p = { n: seq, key: kTail, fun, input, pm, signal, onAbort: null, timer: null, tWait: null, ends: [] }
            waits.set(p.key, p)
            next() //取得名額者讓出執行權後才開始, 故push事件仍先於start事件

            //onAbort, 中止監聽, 開始執行時移除
            if (signal !== null) {
                p.onAbort = () => leave(p, 'aborted')
                signal.addEventListener('abort', p.onAbort, { once: true })
            }

            //timer, 只有須等候名額者才計時
            if (waitMs !== null && waits.has(p.key)) {
                p.tWait = nowMono()
                p.timer = setTimeout(() => leave(p, 'timeout'), waitMs)
            }

            //push, 於登記(排入、監聽、計時)完成之後: 回調內停止、恢復、中止、再送入者皆依登記後之狀態處理, 回調所占之時間計入等候
            if (trace) {
                trace('push', { n: p.n })
            }

            return pm
        }

        //run
        let run = (fun, ...input) => submit(null, fun, input)

        //withSignal, 非AbortSignal者視為沒有離開信號
        run.withSignal = (signal, fun, ...input) => submit(isAbortSignal(signal) ? signal : null, fun, input)

        //stop, 令尚未開始者離開並不再受理; 呼叫當下執行中者全部結束時resolve, 其後open而送入者不計
        run.stop = async () => {
            isStopped = true
            for (let p of [...waits.values(), ...readys]) { //先等候者: 已取得名額者離開時由等候者遞補
                leave(p, 'stopped')
            }
            await Promise.all([...runs].map((p) => new Promise((resolve) => {
                p.ends.push(resolve)
            })))
        }

        //open, 恢復受理
        run.open = () => {
            isStopped = false
        }

        return run
    }

    return new ClsPmQueue(takeLimit, takeLast)
}


export default pmQueue
