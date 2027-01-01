import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import getTrace from './getTrace.mjs'
import fifo from './_fifo.mjs'
import optVal from './_optVal.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import readNewKey from './_optNewKey.mjs'
import parseNumOpt from './_numOpt.mjs'


//takeLimit: opt類參數(位置參數, 預設0=不限), 有效整數且為個數(iseint, use: 'count'), 非預期(含Infinity、小數)改用預設0(不限)
let RULE_TAKE_LIMIT = { fn: 'queue', name: 'takeLimit', kind: 'eint', chk: { use: 'count' } }


/**
 * 佇列處理器，單生產者單消費者模式，具有消息堵塞與可限定同時處理上限數量功能
 *
 * message監聽器內同步呼叫cb或push者，其觸發之message於目前之監聽器全部返回後才派發(不於呼叫當下遞迴派發)，故同步取用並同步呼叫cb者之積壓數不受呼叫堆疊限制；輪到時佇列已空、或處理中數量已因其後之取用而達takeLimit者不派發。監聽器每次都同步再推入新消息者不會自行停止，須由監聽器自行決定何時不再推入
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/queue.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer} [takeLimit=0] 輸入同時處理數量整數(0至4294967295，數字字串亦可)，預設0，代表無限制；非預期(負數、小數、Infinity、超過4294967295、'0x10'、包裝物件、非數字等)視為未給而改用預設0(無限制)，不報錯
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.debug=false] 輸入是否於takeLimit為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯之通報(無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)；給予時皆只交給它而不寫console，未給則警告用console.warn、通報用console.error，預設null
 * @param {Boolean} [opt.useSnapshot=true] 輸入message事件是否傳入佇列快照布林值，須恰為false才不傳(監聽器之參數為undefined)，供以get取消息而不看快照之使用端：每次派發免複製整個佇列，積壓數很大時總成本由平方成長降為線性；給了而非布林者視為未給取預設true(opt.debug為true時另輸出警告)，預設true
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'push'時為消息加入佇列(含size為加入後之佇列長度)，'hold'時為push後(或監聽器內同步呼叫push、cb所記下之派發輪到時)因同時處理數量已達takeLimit而暫不派發message(含size為佇列長度，taking為目前處理中數量)，'message'時為即將派發message事件(含by為'push'或'cb'代表由何者觸發，size為派發當下之佇列長度)，'get'時為呼叫get(含hit為佇列是否有消息可取，size為取出後之佇列長度，taking為取出後之處理中數量)，'cb'時為呼叫cb(含size為佇列長度，taking為扣減後之處理中數量)，'clear'時為呼叫clear(含size與taking為清空前之佇列長度與處理中數量)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響佇列，預設null
 * @returns {Object} 回傳事件物件，可呼叫函數on、push、get、cb、clear。on為監聽事件，需自行監聽message事件，message事件傳入派發當下佇列之快照(淺複製之陣列，各消息本身不複製；opt.useSnapshot為false者不傳)，監聽器修改該快照不影響佇列，其後佇列之push、get、clear亦不改變已傳出之快照，所有監聽器收到的是同一份快照，每次派發需複製一次佇列，成本與積壓數成正比，push為加入最新佇列消息，get為回傳當前最早佇列消息，cb為於message事件內回調使迭代器可取得下一個佇列消息，clear為清空佇列；get之成本與積壓數無關。事件物件為原生EventEmitter(eventemitter3)。message事件以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其餘監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要
 * @example
 *
 * async function topAsync() {
 *
 *     async function test(takeLimit, timeCallBack) {
 *         return new Promise((resolve, reject) => {
 *
 *             //queue
 *             let q = queue(takeLimit)
 *             let n = 0
 *             let ms = []
 *
 *             //message
 *             q.on('message', function(qs) {
 *                 console.log('message', JSON.stringify(qs))
 *
 *                 //ms
 *                 ms.push(JSON.parse(JSON.stringify(qs)))
 *
 *                 //get
 *                 let v = q.get()
 *                 if (!v) {
 *                     return
 *                 }
 *                 console.log('get', v)
 *
 *                 setTimeout(function() {
 *                     console.log('cb', v)
 *
 *                     //cb
 *                     q.cb()
 *
 *                     //resolve
 *                     if (v === '$10') {
 *                         resolve(ms)
 *                     }
 *
 *                 }, timeCallBack)
 *
 *             })
 *
 *             //queues push 1~5
 *             setTimeout(function() {
 *                 console.log('queues push 1~5')
 *                 let t = setInterval(function() {
 *                     n += 1
 *                     q.push('$' + n)
 *                     if (n === 5) {
 *                         clearInterval(t)
 *                     }
 *                 }, 50)
 *             }, 1)
 *
 *             //queues push 6~10 by delay 1s
 *             setTimeout(function() {
 *                 console.log('queues push 6~10')
 *                 let t = setInterval(function() {
 *                     n += 1
 *                     q.push('$' + n)
 *                     if (n === 10) {
 *                         clearInterval(t)
 *                     }
 *                 }, 50)
 *             }, 500)
 *
 *         })
 *     }
 *
 *     console.log('test1')
 *     let r1 = await test(2, 1000)
 *     console.log(JSON.stringify(r1))
 *     // queues push 1~5
 *     // message ["$1"]
 *     // get $1
 *     // message ["$2"]
 *     // get $2
 *     // queues push 6~10
 *     // cb $1
 *     // message ["$3","$4","$5","$6","$7","$8","$9","$10"]
 *     // get $3
 *     // cb $2
 *     // message ["$4","$5","$6","$7","$8","$9","$10"]
 *     // get $4
 *     // cb $3
 *     // message ["$5","$6","$7","$8","$9","$10"]
 *     // get $5
 *     // cb $4
 *     // message ["$6","$7","$8","$9","$10"]
 *     // get $6
 *     // cb $5
 *     // message ["$7","$8","$9","$10"]
 *     // get $7
 *     // cb $6
 *     // message ["$8","$9","$10"]
 *     // get $8
 *     // cb $7
 *     // message ["$9","$10"]
 *     // get $9
 *     // cb $8
 *     // message ["$10"]
 *     // get $10
 *     // cb $9
 *     // cb $10
 *     // [["$1"],["$2"],["$3","$4","$5","$6","$7","$8","$9","$10"],["$4","$5","$6","$7","$8","$9","$10"],["$5","$6","$7","$8","$9","$10"],["$6","$7","$8","$9","$10"],["$7","$8","$9","$10"],["$8","$9","$10"],["$9","$10"],["$10"]]
 *
 *     console.log('test2')
 *     let r2 = await test(0, 500) //takeLimit=0, timeCallBack=500ms
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // queues push 1~5
 *     // message ["$1"]
 *     // get $1
 *     // message ["$2"]
 *     // get $2
 *     // message ["$3"]
 *     // get $3
 *     // message ["$4"]
 *     // get $4
 *     // message ["$5"]
 *     // get $5
 *     // queues push 6~10
 *     // message ["$6"]
 *     // get $6
 *     // cb $1
 *     // message ["$7"]
 *     // get $7
 *     // cb $2
 *     // message ["$8"]
 *     // get $8
 *     // cb $3
 *     // message ["$9"]
 *     // get $9
 *     // cb $4
 *     // message ["$10"]
 *     // get $10
 *     // cb $5
 *     // cb $6
 *     // cb $7
 *     // cb $8
 *     // cb $9
 *     // cb $10
 *     // [["$1"],["$2"],["$3"],["$4"],["$5"],["$6"],["$7"],["$8"],["$9"],["$10"]]
 *
 * }
 * topAsync().catch(() => {})
 *
 * //一次推入大量消息而只以get逐一取用者: 不傳快照
 * let q = queue(1, { useSnapshot: false })
 * let rs = []
 * q.on('message', (qs) => {
 *     rs.push([qs, q.get()])
 *     queueMicrotask(q.cb)
 * })
 * q.push('a')
 * q.push('b')
 * setTimeout(() => {
 *     console.log(rs)
 *     // => [ [ undefined, 'a' ], [ undefined, 'b' ] ]
 * }, 1)
 *
 */
function queue(takeLimit = 0, opt = {}) {
    let takeNow = 0 //目前執行數量
    let qs = fifo() //等候中之消息, 取出不搬移其餘消息

    //check, 有效則取Number(v), 非預期(含Infinity、小數)改用預設0(無限制)
    //  數值類opt判定時只收集, opt之讀取(getTrace)全部完成後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    takeLimit = col.take(takeLimit, 0, RULE_TAKE_LIMIT)

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //useSnapshot, message事件是否傳入佇列快照, 須恰為false才不傳; 只於呼叫端給了該自有鍵時才判定, 非預期者視為未給(true)
    let { err: msgSnapshot, v: vSnapshot } = readNewKey(opt, 'useSnapshot', (v) => typeof v === 'boolean', 'a boolean')
    let useSnapshot = vSnapshot !== false

    //optEmit, evEmit之設定: 監聽器拋錯之通報經opt.logDetail、opt.funLog之快照(R-DIAG-01規則14)
    let optEmit = { tag: 'queue', ...pickDiagOpt(opt) }

    //dbg, 警告非預期之takeLimit與useSnapshot; 兩者皆無非預期時不讀opt.debug
    let dbg = col.flush(opt, msgSnapshot !== null)
    if (dbg.debug && msgSnapshot !== null) {
        parseNumOpt.warnOnce('queue|invalid|opt.useSnapshot', `[wsemi queue] ${msgSnapshot}, using default true`, { fn: 'queue', reason: 'invalid', key: 'opt.useSnapshot' }, dbg.funLog)
    }

    //ev
    let ev = evem() //message監聽器通常為async: 同步拋錯與回傳之Promise之拒絕由派發處以evEmit攔截

    //get, like iterator
    function get() {
        if (qs.size() > 0) {

            //add
            takeNow += 1

            //take first
            let r = qs.shift()

            if (trace) {
                trace('get', { hit: true, size: qs.size(), taking: takeNow })
            }

            return r
        }
        else {

            //null
            let r = null

            if (trace) {
                trace('get', { hit: false, size: 0, taking: takeNow })
            }

            return r
        }
    }

    //emitMessage, 派發message事件, by為觸發者
    function emitMessage(by) {
        if (trace) {
            trace('message', { by, size: qs.size() })
        }
        evEmit(ev, 'message', useSnapshot ? [qs.toArray()] : [], optEmit) //傳快照而非內部qs
    }

    //dispatching, 是否派發中; waits, 派發途中(監聽器同步呼叫push、cb)所記下之待派發者{ by, taking }, taking為記下當時之處理中數量
    let dispatching = false
    let waits = fifo()

    //isDue, 記下之派發輪到時是否仍應派發: 佇列已空者否; 記下後處理中數量已增加且達takeLimit者否, 增加者完成時其cb會再派發
    //  處理中數量未增加而仍達takeLimit者(一次取用多筆而只呼叫一次cb)照常派發, 否則其餘消息不再有人觸發
    function isDue(w) {
        if (qs.size() === 0) {
            return false
        }
        return takeLimit <= 0 || takeNow < takeLimit || takeNow <= w.taking
    }

    //dispatch, 派發message事件: 派發途中再呼叫者只記下, 由最外層依序續派, 使同步取用並同步呼叫cb者不逐筆遞迴(積壓數千筆即超過呼叫堆疊而中斷)
    function dispatch(by) {
        if (dispatching) {
            waits.push({ by, taking: takeNow })
            return
        }
        dispatching = true
        try {
            emitMessage(by)
            while (waits.size() > 0) {
                let w = waits.shift()
                if (isDue(w)) {
                    emitMessage(w.by)
                }
                else if (trace && qs.size() > 0) {
                    trace('hold', { size: qs.size(), taking: takeNow })
                }
            }
        }
        finally {
            dispatching = false //呼叫堆疊將盡時派發仍可能拋錯, 不復原則其後之消息都不再派發
        }
    }

    //cb
    function cb() {

        //minu
        takeNow -= 1
        if (takeNow < 0) {
            takeNow = 0
        }

        if (trace) {
            trace('cb', { size: qs.size(), taking: takeNow })
        }

        //emit
        if (qs.size() > 0) {
            dispatch('cb')
        }

    }

    //push
    function push(v) {

        //push
        qs.push(v)
        //console.log('push', v, qs)

        if (trace) {
            trace('push', { size: qs.size() })
        }

        //emit
        if (takeLimit <= 0 || takeNow < takeLimit) {
            dispatch('push')
        }
        else if (trace) {
            trace('hold', { size: qs.size(), taking: takeNow })
        }

    }

    //clear
    function clear() {
        if (trace) {
            trace('clear', { size: qs.size(), taking: takeNow })
        }
        takeNow = 0
        qs.clear()
        waits.clear() //清空前所記之派發一併取消, 其後加入者各自觸發
    }

    //save
    ev.get = get
    ev.cb = cb
    ev.push = push
    ev.clear = clear

    return ev
}


export default queue
