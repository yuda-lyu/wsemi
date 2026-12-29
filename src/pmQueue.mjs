import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import genID from './genID.mjs'
import pm2resolve from './pm2resolve.mjs'
import pmSettleByState from './_pmSettleByState.mjs'
import queue from './queue.mjs'
import isfun from './isfun.mjs'
import isbol from './isbol.mjs'
import yieldTask from './_yieldTask.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'


//takeLimit: opt類參數(位置參數, 預設0=不限), 有效整數且為個數(iseint, use: 'count'), 非預期(含Infinity)改用預設0(不限)
let RULE_TAKE_LIMIT = { fn: 'pmQueue', name: 'takeLimit', kind: 'eint', chk: { use: 'count' } }


/**
 * 通過佇列限制與呼叫非同步(Promise)函數，可推入不同之非同步函數，將一併受限
 *
 * 通過new建構，呼叫時輸入不同之非同步函數，以及其輸入參數，會推入佇列後並循序等待執行
 *
 * 每個任務開始前皆先讓出執行權一次(不經計時器)：任務不於呼叫當下同步開始；takeLimit大於0而後一任務接續前一任務者，前一任務之後續處理(含呼叫端鏈接之多段then、以async函數包裝者)先於後一任務之開始
 *
 * 可限制同時運行的非同步函數總數量(takeLimit>0)，可只取最後呼叫的非同步函數進行防抖功能(takeLast=true)，代表前面的呼叫皆自動轉為catch，而其回傳訊息為物件{reason:'cancelled'}
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pmQueue.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer} [takeLimit=0] 輸入同時處理數量整數(0至4294967295，數字字串亦可)，預設0，代表無限制；非預期(負數、小數、Infinity、超過4294967295、'0x10'、包裝物件、非數字等)視為未給而改用預設0(無限制)，不報錯
 * @param {Boolean} [takeLast=false] 輸入多次觸發時是否只取最後呼叫的非同步函數，預設false，搭配takeLimit=0進行非同步函數防抖
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.debug=false] 輸入是否於takeLimit為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'push'時為任務排入佇列(含n為依呼叫順序由1起算之任務序號)，'start'時為任務開始執行(含n、running為含該任務之執行中任務數)，'end'時為任務執行完畢而即將依結果resolve或reject其Promise(含n、running為不含該任務之執行中任務數、ok為任務是否成功)，'cancel'時為takeLast下非最後呼叫者之結果被捨棄而即將reject{ reason: 'cancelled' }(含n)；任務非函數時仍通知start與end(ok為false)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響佇列，預設null
 * @returns {Function} 回傳Function，第1參數為非同步函數，第2參數之後為欲輸入非同步函數之參數。回傳為Promise，resolve回傳成功結果而reject回傳失敗訊息；任務之取消(其reject值之reason為'cancelled')以{ reason: 'cancelled' }傳出；第1參數(任務)非函數時(執行期提交之工作，不同步拋錯)該任務照常排入佇列(takeLast下非函數為最後一筆時其前之任務照常被取消)，輪到時其Promise以固定字串'invalid fun: must be a function'被reject，不影響佇列中其他任務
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
 * }
 * topAsync().catch(() => {})
 *
 */
function pmQueue(takeLimit = 0, takeLast = false, opt = {}) {

    function ClsPmQueue(takeLimit, takeLast) {
        let gid = null

        //trace, 觀察回調(opt.onTrace), 未給時為null; seq為任務序號, nRun為執行中任務數, 皆僅於trace時計
        let trace = getTrace(opt)
        let seq = 0
        let nRun = 0

        //takeLimit, 有效則取Number(v), 非預期(含Infinity)改用預設0(無限制)
        //  數值類opt判定時只收集, opt之其他讀取(getTrace)已完成, 才至多讀一次opt.debug(V11, 排程第437項①)
        let col = optVal.defer()
        takeLimit = col.take(takeLimit, 0, RULE_TAKE_LIMIT)
        col.flush(opt)

        //takeLast
        if (!isbol(takeLast)) {
            takeLast = false
        }

        //queue
        let q = queue(takeLimit, { useSnapshot: false }) //監聽器以get取任務而不看快照, 不傳則派發免複製整個佇列

        //message
        q.on('message', async function() {

            //get
            let v = q.get()
            if (!v) {
                return
            }

            //yieldTask, 因emit與cb出去後外面promise會慢一點, 故執行前讓出至下一個巨任務, 使前一個佇列先完成promise(含呼叫端鏈接之多段then); 不用計時器(Windows約15毫秒一次)
            await yieldTask()

            //id
            let id = get(v, 'id')

            //fun
            let fun = get(v, 'fun')

            //input
            let input = get(v, 'input')

            //start
            if (trace) {
                nRun += 1
                trace('start', { n: v.n, running: nRun })
            }

            //res, 任務為執行期提交之工作: 無效以固定字串(不回顯值)reject該任務, 判定本身拋錯(如已撤銷之Proxy)亦視為無效
            let res
            if (!isfun(fun)) {
                res = {
                    state: 'error',
                    msg: 'invalid fun: must be a function',
                }
            }
            else {
                res = await pm2resolve(fun)(...input)
            }

            //end, 於emit(其後依結果settle該任務之Promise)之前通知
            if (trace) {
                nRun -= 1
                trace('end', { n: v.n, running: nRun, ok: res.state === 'success' })
            }

            //emit
            q.emit(id, res)

            //cb
            q.cb()

        })

        //run
        function run(fun, ...input) {

            //pm
            let pm = genPm()

            //id
            let id = genID()

            //save gid
            gid = id

            //n, 任務序號
            let n = 0
            if (trace) {
                seq += 1
                n = seq
            }

            //p
            let p = {
                id,
                fun,
                input,
                n,
            }

            //push
            if (trace) {
                trace('push', { n })
            }
            q.push(p)

            //once
            q.once(id, (res) => {
                //console.log('once', id, res)

                //takeLast, 非最後呼叫者一律取消
                if (takeLast && id !== gid) {
                    if (trace) {
                        trace('cancel', { n })
                    }
                    pm.reject({ reason: 'cancelled' })
                    return
                }

                //依結果狀態決定, 任務自身之取消亦以{ reason: 'cancelled' }傳出
                pmSettleByState(pm, res.state, res.msg)

            })

            return pm
        }

        return run
    }

    return new ClsPmQueue(takeLimit, takeLast)
}


export default pmQueue
