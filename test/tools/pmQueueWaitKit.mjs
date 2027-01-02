//pmQueueWaitKit.mjs: pmQueue之等候上限、等候時限、離開、停止與恢復之測試情境(R-QUEUE-WAIT-01), 各函數回傳可直接比對之結果
//  先後皆以閘門(使任務完成之函數)與讓出決定, 不以延時; 時間本身為規格者用假時鐘
import { getEventListeners } from 'node:events'
import v8 from 'node:v8'
import pmQueue from '../../src/pmQueue.mjs'
import parseNumOpt from '../../src/_numOpt.mjs'
import { useFakeClock } from './timeKit.mjs'


//flush, 讓出數次, 使已可進行者皆已進行
async function flush(n = 5) {
    for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}


//mkBoard, 記錄板: send(k)送入名為k之任務, 其結果與開始依發生順序記於ms; done(k)使其完成
function mkBoard(takeLimit, takeLast, opt) {
    let ms = []
    let gates = {}
    let pmq = pmQueue(takeLimit, takeLast, opt)
    let task = (k) => (...input) => {
        ms.push(`start ${[k, ...input].join(' ')}`)
        return new Promise((resolve, reject) => {
            gates[k] = { resolve, reject }
        })
    }
    let log = (k, pm) => pm.then((r) => {
        ms.push(`ok ${k} ${r}`)
    }, (err) => {
        ms.push(`ng ${k} ${err && err.reason ? err.reason : err}`)
    })
    return {
        ms,
        pmq,
        send: (k, ...input) => log(k, pmq(task(k), ...input)),
        sendBy: (signal, k, ...input) => log(k, pmq.withSignal(signal, task(k), ...input)),
        done: async (k, err) => {
            err === undefined ? gates[k].resolve(k.toUpperCase()) : gates[k].reject(err)
            await flush()
        },
        stop: (name = 'stop') => pmq.stop().then((v) => {
            ms.push(`${name} end ${v}`)
        }),
    }
}


//withTimers, 於fun執行期間以假計時器取代setTimeout與clearTimeout並計待辦者; count為目前待辦數, fire使全部待辦者到期
async function withTimers(fun) {
    let ori = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout }
    let ts = new Map()
    let id = 0
    globalThis.setTimeout = (f, ms) => {
        id += 1
        ts.set(id, { f, ms })
        return id
    }
    globalThis.clearTimeout = (t) => {
        ts.delete(t)
    }
    try {
        return await fun({
            count: () => ts.size,
            list: () => [...ts.values()].map((t) => t.ms),
            fire: () => {
                let fs = [...ts.values()].map((t) => t.f)
                ts.clear()
                fs.forEach((f) => f())
            },
        })
    }
    finally {
        Object.assign(globalThis, ori)
    }
}


//withMono, 於fun執行期間以自定之時刻取代performance.now, set改變時刻
async function withMono(fun) {
    let now = 5000
    Object.defineProperty(performance, 'now', { value: () => now, configurable: true, writable: true })
    try {
        return await fun({
            add: (ms) => {
                now += ms
            },
        })
    }
    finally {
        delete performance.now //還原為原型上之原函數
    }
}


//maxWaiting, 送入ks後依序完成; 回傳完成任何一件之前已有之紀錄pre與全部紀錄ms
async function busy(takeLimit, maxWaiting, ks) {
    let b = mkBoard(takeLimit, false, { maxWaiting })
    ks.forEach((k) => b.send(k))
    await flush()
    let pre = [...b.ms]
    for (let k of ks) {
        if (b.ms.includes(`start ${k}`)) {
            await b.done(k)
        }
    }
    return { pre, ms: b.ms }
}


//busyThenRoom, 等候者離開或開始後, 其位置可再送入
async function busyThenRoom() {
    let b = mkBoard(1, false, { maxWaiting: 1 })
    let ac = new AbortController()
    b.send('a')
    b.sendBy(ac.signal, 'b')
    b.send('c') //滿
    await flush()
    ac.abort()
    b.send('d') //b離開後之位置
    await flush()
    await b.done('a')
    b.send('e') //d開始後之位置
    b.send('f') //滿
    await flush()
    await b.done('d')
    await b.done('e')
    return b.ms
}


//timeout, 等候時限: 假時鐘推進至at時之紀錄, 其後完成執行中者而看是否開始
async function timeout(waitMs, at) {
    let clock = useFakeClock()
    try {
        let b = mkBoard(1, false, { waitMs })
        b.send('a')
        b.send('b')
        await clock.advance(at)
        let pre = [...b.ms]
        await b.done('a')
        if (b.ms.includes('start b')) {
            await clock.advance(waitMs) //已開始者不受限
            await b.done('b')
        }
        return { pre, ms: b.ms }
    }
    finally {
        clock.restore()
    }
}


//timeoutFromPush, 各件自其送入起算
async function timeoutFromPush() {
    let clock = useFakeClock()
    let rs = []
    try {
        let b = mkBoard(1, false, { waitMs: 50 })
        b.send('a')
        b.send('b')
        await clock.advance(30)
        b.send('c')
        for (let ms of [19, 1, 29, 1]) {
            await clock.advance(ms)
            rs.push(b.ms.filter((m) => m.startsWith('ng')).join())
        }
        await b.done('a')
        return { rs, ms: b.ms }
    }
    finally {
        clock.restore()
    }
}


//late, 事件迴圈被佔住而計時器晚到: 輪到時已過over毫秒(計時器未觸發), 以單調時鐘判定; 送入時即有名額者不限
async function late(over) {
    return withMono((mono) => withTimers(async (tm) => {
        let b = mkBoard(1, false, { waitMs: 1000 })
        b.send('a')
        mono.add(99999) //a送入時即有名額
        await flush()
        b.send('b')
        b.send('c')
        let timers = tm.list()
        mono.add(1000 + over)
        await b.done('a')
        let r = { ms: [...b.ms], timers, left: tm.count() }
        tm.fire() //晚到之計時器
        await flush()
        return { ...r, after: b.ms.length - r.ms.length }
    }))
}


//leaveReady, 已取得名額而尚未開始(讓出執行權中)時以by離開: 不執行, 名額由後一件遞補
async function leaveReady(by) {
    return withTimers(async (tm) => {
        let es = []
        let b = mkBoard(1, false, { waitMs: 1000, onTrace: (e) => es.push(e.type === 'leave' ? `${e.type} ${e.n} ${e.reason}` : `${e.type} ${e.n}`) })
        let ac = new AbortController()
        b.send('a')
        await flush()
        let pmB = b.sendBy(ac.signal, 'b')
        //a完成之後續處理於微任務進行, 早於b之開始(下一個巨任務)
        let pmDone = new Promise((resolve) => {
            b.ms.push = function(m) {
                Array.prototype.push.call(this, m)
                if (m === 'ok a A') {
                    resolve(by === 'abort' ? ac.abort() : tm.fire())
                }
            }
        })
        let done = b.done('a')
        await pmDone
        b.send('c')
        await pmB
        await done
        await flush()
        await b.done('c')
        return { ms: [...b.ms], es, left: tm.count(), listeners: getEventListeners(ac.signal, 'abort').length }
    })
}


//signals, 離開信號於各時點中止之結果; listeners為各時點於signal上之監聽數
async function signals() {
    let b = mkBoard(1, false, {})
    let acs = [1, 2, 3, 4].map(() => new AbortController())
    let n = (i) => getEventListeners(acs[i].signal, 'abort').length
    let listeners = []
    acs[0].abort()
    b.sendBy(acs[0].signal, 'a') //送出前已中止
    b.sendBy(acs[1].signal, 'b', 1, undefined, 'x')
    b.sendBy(acs[2].signal, 'c')
    b.sendBy(acs[3].signal, 'd')
    listeners.push([0, 1, 2, 3].map(n))
    await flush()
    listeners.push([0, 1, 2, 3].map(n)) //b已開始
    acs[1].abort() //開始後中止
    acs[2].abort() //等候中中止
    listeners.push([0, 1, 2, 3].map(n))
    await flush()
    let pre = [...b.ms]
    await b.done('b')
    await b.done('d')
    listeners.push([0, 1, 2, 3].map(n))
    return { pre, ms: b.ms, listeners }
}


//signalSync, 送入後同一同步區段內即中止: 尚未開始, 不執行
async function signalSync(takeLimit) {
    let b = mkBoard(takeLimit, false, {})
    let ac = new AbortController()
    b.sendBy(ac.signal, 'a')
    ac.abort()
    b.send('b')
    await flush()
    await b.done('b')
    return b.ms
}


//signalInvalid, 非AbortSignal者視為沒有離開信號
async function signalInvalid() {
    let ac = new AbortController()
    ac.abort()
    let ms = []
    for (let signal of [undefined, null, ac, { aborted: true, addEventListener() {} }, 'x', 0]) {
        ms.push(await pmQueue(1).withSignal(signal, (...a) => a, 1, 2).then((r) => r.join(), (err) => err))
    }
    return ms
}


//cleanTimers, 各種落定後待辦計時器之數: 等候中、中止後、開始後、停止後
async function cleanTimers() {
    return withTimers(async (tm) => {
        let rs = []
        let b = mkBoard(1, false, { waitMs: 500 })
        let ac = new AbortController()
        let sigs = [new AbortController().signal, new AbortController().signal]
        b.send('a')
        rs.push(tm.count()) //送入時即有名額
        b.sendBy(ac.signal, 'b')
        b.sendBy(sigs[0], 'c')
        b.sendBy(sigs[1], 'd')
        rs.push(tm.count())
        ac.abort()
        rs.push(tm.count())
        await flush()
        await b.done('a')
        rs.push(tm.count()) //c開始
        b.pmq.stop()
        rs.push(tm.count())
        await flush()
        await b.done('c')
        return { rs, listeners: sigs.map((s) => getEventListeners(s, 'abort').length), ms: b.ms }
    })
}


//released, 離開者之輸入於落定後即可回收(以v8.queryObjects計仍存活之實例), 名額仍被占用; 對照: 等候中者仍在
async function released(by) {
    class Payload {}
    let count = () => v8.queryObjects(Payload, { format: 'count' })
    return withTimers(async (tm) => {
        let gate = null
        let pmq = pmQueue(1, false, { waitMs: 1000 })
        let pmA = pmq(() => new Promise((resolve) => {
            gate = resolve
        }))
        await flush()
        let ac = new AbortController()
        let send = () => {
            let v = new Payload()
            return pmq.withSignal(ac.signal, () => v, new Payload()).then(() => 'ok', (err) => err.reason)
        }
        let pm = send()
        await flush()
        let n = count()
        if (by === 'abort') {
            ac.abort()
        }
        else if (by === 'timer') {
            tm.fire()
        }
        else {
            pmq.stop()
        }
        let r = await pm
        await flush()
        let m = count()
        gate()
        await pmA
        return [n, r, m]
    })
}


//finished, 執行完畢者之輸入亦不留於佇列
async function finished() {
    class Payload {}
    let pmq = pmQueue(1, true, {})
    let send = () => pmq.withSignal(new AbortController().signal, () => 1, new Payload())
    await send()
    await flush()
    return [v8.queryObjects(Payload, { format: 'count' }), typeof pmq]
}


//stops, 停止: 等候中與已取得名額而尚未開始者被拒絕, 執行中者照常完成, 其結果先於stop之結束
async function stops() {
    let b = mkBoard(2, false, {})
    b.send('a')
    await flush()
    b.send('b') //有名額而尚未開始
    b.send('c') //等候
    b.stop('s1')
    b.send('d')
    b.sendBy(new AbortController().signal, 'e')
    await flush()
    b.stop('s2')
    await flush()
    let pre = [...b.ms]
    await b.done('a')
    return { pre, ms: b.ms.slice(pre.length) }
}


//stopIdle, 沒有執行中者: 不經巨任務即resolve, 值為undefined
async function stopIdle() {
    let b = mkBoard(1, false, {})
    b.stop('s1')
    b.stop('s2')
    await new Promise((resolve) => process.nextTick(resolve))
    for (let i = 0; i < 10; i++) {
        await null
    }
    return [...b.ms]
}


//stopOpen, 停止後恢復: 前一次stop只等其當下執行中者, 不等恢復後送入者; 已被拒絕者不復原
async function stopOpen() {
    let b = mkBoard(2, false, {})
    b.send('a')
    await flush()
    b.stop('s1')
    b.pmq.open()
    b.pmq.open()
    b.send('b')
    await flush()
    await b.done('a')
    let pre = [...b.ms]
    b.stop('s2')
    b.send('c')
    await flush()
    await b.done('b')
    b.pmq.open()
    b.send('d')
    await flush()
    await b.done('d')
    return { pre, ms: b.ms.slice(pre.length) }
}


//stopFailed, 執行中者失敗亦視為結束; first與last為a、b之結束先後
async function stopFailed(first, last) {
    let b = mkBoard(0, false, {})
    b.send('a')
    b.send('b')
    await flush()
    b.stop('s')
    await b.done(first, 'E1')
    let pre = [...b.ms]
    await b.done(last, { reason: 'cancelled' })
    return { pre, ms: b.ms.slice(pre.length) }
}


//takeLasts, 與takeLast並用: 不受理者不計為最後一件, 受理後離開者仍計
async function takeLasts(by) {
    let b = mkBoard(1, true, { maxWaiting: 1 })
    let ac = new AbortController()
    b.send('a')
    await flush()
    b.sendBy(ac.signal, 'b')
    if (by === 'busy') {
        b.send('c')
    }
    else if (by === 'aborted') {
        b.sendBy(AbortSignal.abort(), 'c')
    }
    else if (by === 'leave') {
        ac.abort()
    }
    await flush()
    await b.done('a')
    if (by !== 'leave') {
        await b.done('b')
    }
    return b.ms
}


//traces, 新情形之觀察回調事件與既有事件之先後; 欄位固定
async function traces() {
    let clock = useFakeClock()
    try {
        let es = []
        let b = mkBoard(1, false, { maxWaiting: 2, waitMs: 50, onTrace: (e) => es.push(Object.isFrozen(e) ? JSON.stringify(e) : 'not frozen') })
        let ac = new AbortController()
        b.send('a')
        b.sendBy(ac.signal, 'b')
        b.send('c')
        b.send('d') //busy
        b.sendBy(AbortSignal.abort(), 'e') //aborted
        await flush()
        ac.abort() //b
        await clock.advance(50) //c逾時
        b.send('f')
        b.stop() //f
        b.send('g') //stopped
        await flush()
        await b.done('a')
        return es
    }
    finally {
        clock.restore()
    }
}


//inPush, 於push事件之回調內停止或中止者: 該件不執行
async function inPush(by) {
    let ac = new AbortController()
    let b = mkBoard(1, false, {
        onTrace: (e) => {
            if (e.type === 'push') {
                by === 'stop' ? b.pmq.stop() : ac.abort()
            }
        },
    })
    b.sendBy(ac.signal, 'a')
    await flush()
    return [...b.ms, getEventListeners(ac.signal, 'abort').length]
}


//inPushOpen, 於push事件之回調內停止後即恢復: 該件已於停止時離開, 其後送入者照常執行; 回調內之stop沒有執行中者可等
async function inPushOpen() {
    let es = []
    let b = mkBoard(1, false, {
        onTrace: (e) => {
            es.push(`${e.type} ${e.n}`)
            if (e.type === 'push' && e.n === 1) {
                b.stop()
                b.pmq.open()
            }
        },
    })
    b.send('a')
    b.send('b')
    await flush()
    await b.done('b')
    return { ms: b.ms, es }
}


//inPushSend, 於push事件之回調內再送入: 依送入順序執行, 並同受等候件數上限; 先有a執行中
async function inPushSend(maxWaiting) {
    let es = []
    let b = mkBoard(1, false, {
        maxWaiting,
        onTrace: (e) => {
            es.push(`${e.type} ${e.type === 'refuse' ? e.reason : e.n}`)
            if (e.type === 'push' && e.n === 2) {
                b.send('c')
            }
        },
    })
    b.send('a')
    await flush()
    b.send('b')
    await flush()
    for (let k of ['a', 'b', 'c']) {
        if (b.ms.includes(`start ${k}`)) {
            await b.done(k)
        }
    }
    return { ms: b.ms, es }
}


//inPushLate, push事件之回調占用over毫秒(計時器未觸發): 等候時限自送入起算, 回調所占之時間計入
async function inPushLate(over) {
    return withMono((mono) => withTimers(async (tm) => {
        let b = mkBoard(1, false, {
            waitMs: 1000,
            onTrace: (e) => {
                if (e.type === 'push' && e.n === 2) {
                    mono.add(1000 + over)
                }
            },
        })
        b.send('a')
        await flush()
        b.send('b')
        let n = tm.count()
        await b.done('a')
        return [...b.ms, n, tm.count()]
    }))
}


//silentAbort, 他人之監聽函數先攔下abort事件(stopImmediatePropagation)者: 輪到時以signal之狀態判定; over為true者等候亦已逾時限
async function silentAbort(over = false) {
    return withMono((mono) => withTimers(async () => {
        let es = []
        let b = mkBoard(1, false, { waitMs: 1000, onTrace: (e) => es.push(e.type === 'leave' ? `leave ${e.n} ${e.reason}` : `${e.type} ${e.n}`) })
        let ac = new AbortController()
        ac.signal.addEventListener('abort', (e) => e.stopImmediatePropagation())
        b.send('a')
        await flush()
        b.sendBy(ac.signal, 'b')
        b.send('c')
        ac.abort()
        if (over) {
            mono.add(1001)
        }
        await b.done('a')
        if (!over) {
            await b.done('c')
        }
        return { ms: b.ms, es, listeners: getEventListeners(ac.signal, 'abort').length }
    }))
}


//silentAbortFree, 同上, 送入時即有名額而同一同步區段內中止
async function silentAbortFree() {
    let b = mkBoard(0, false, {})
    let ac = new AbortController()
    ac.signal.addEventListener('abort', (e) => e.stopImmediatePropagation())
    b.sendBy(ac.signal, 'a')
    ac.abort()
    await flush()
    return b.ms
}


//thenables, 任務同步回傳只有then之物件: 等其落定才發end、讓出名額、結束stop; how為'ok'、'ng'(拒絕)、'throw'(then拋錯)、'fun'(帶then之函數)
async function thenables(how) {
    let es = []
    let b = mkBoard(1, false, { onTrace: (e) => es.push(e.type === 'end' ? `end ${e.n} ${e.ok}` : `${e.type} ${e.n}`) })
    let n = 0
    let fin = null
    let err = { reason: 'cancelled', own: 1 }
    let got = []
    let then = (resolve, reject) => {
        n++
        fin = () => (how === 'ng' ? reject(err) : resolve('v'))
        if (how === 'throw') {
            throw err
        }
    }
    b.pmq(() => {
        b.ms.push('start t')
        return how === 'fun' ? Object.assign(() => {}, { then, subscribe() {} }) : { then }
    }).then((v) => {
        got.push(v)
        b.ms.push('ok t')
    }, (e) => {
        got.push(e === err)
        b.ms.push('ng t')
    })
    b.send('b')
    await flush()
    if (how !== 'throw') {
        b.ms.push('wait')
        b.stop()
        b.pmq.open()
        b.send('c')
        await flush()
        b.ms.push(`called ${n}`)
        fin()
        await flush()
    }
    await flush()
    return { ms: b.ms, es, n, got }
}


//thenableLast, takeLast: 回傳只有then之物件時已有後一件者不啟動該物件; 等其落定期間才有後一件者亦取消
async function thenableLast(when) {
    let b = mkBoard(0, true, {})
    let n = 0
    let fin = null
    let pm = b.pmq(() => {
        if (when === 'before') {
            b.send('b')
        }
        return {
            then: (resolve) => {
                n++
                fin = () => resolve('v')
            },
        }
    }).then((v) => b.ms.push(`ok t ${v}`), (e) => b.ms.push(`ng t ${e.reason}`))
    await flush()
    if (when === 'during') {
        b.send('b')
        await flush()
    }
    if (fin !== null) {
        fin()
    }
    await pm
    if (when !== 'none') {
        await b.done('b')
    }
    return [...b.ms, n]
}


//order, 名額已滿且同時符合多項者之原因
async function order() {
    let b = mkBoard(1, false, { maxWaiting: 0 })
    b.send('a')
    await flush()
    b.send('b')
    b.stop()
    b.send('c')
    b.sendBy(AbortSignal.abort(), 'd')
    await flush()
    await b.done('a')
    return b.ms
}


//opts, 選項給opt時之等候上限(以名額1送入6件, 數立即被拒絕者)、等候時限(記錄所建計時器之毫秒)與警告
async function opts(opt) {
    return withTimers(async (tm) => {
        let msgs = []
        opt.funLog = (msg, info) => msgs.push([msg, info.key])
        parseNumOpt.resetWarned() //同一行程只警告一次
        let b = mkBoard(1, false, opt)
        'abcdef'.split('').forEach((k) => b.send(k))
        let timers = [...new Set(tm.list())]
        await flush()
        let nBusy = b.ms.filter((m) => m.endsWith('busy')).length
        b.pmq.stop()
        await flush()
        await b.done('a')
        return { nBusy, timers, msgs }
    })
}


//reads, 讀取opt各鍵之次序(經Proxy之get)
function reads(raw) {
    let gets = []
    pmQueue(1, false, new Proxy(raw, {
        get: (t, k) => {
            gets.push(k)
            return t[k]
        },
    }))
    return gets
}


//many, 等候中離開n件後, 其餘依序照常執行, 同時執行數不逾上限
async function many(n) {
    let nRun = 0
    let nMax = 0
    let rs = []
    let pmq = pmQueue(2, false, { maxWaiting: n * 2 })
    let task = async (i) => {
        nRun += 1
        nMax = Math.max(nMax, nRun)
        rs.push(i)
        await new Promise((resolve) => setImmediate(resolve))
        nRun -= 1
        return i
    }
    let ps = []
    let ac = new AbortController()
    for (let i = 0; i < n * 2; i++) {
        ps.push((i % 2 === 1 ? pmq.withSignal(ac.signal, task, i) : pmq(task, i)).then(() => 'ok', (err) => err.reason))
    }
    ac.abort()
    let vs = await Promise.all(ps)
    return { nMax, sorted: rs.every((v, i) => v === i * 2), nRun: rs.length, nLeave: vs.filter((v) => v === 'aborted').length }
}


//unaffected, 未給新選項者: 不建立計時器, 不限等候件數
async function unaffected() {
    return withTimers(async (tm) => {
        let pmq = pmQueue(1)
        let ps = Array.from({ length: 300 }, (_, i) => pmq(async () => i))
        let n = tm.count()
        return [n, (await Promise.all(ps)).every((v, i) => v === i), tm.count(), pmq.length, pmq.name]
    })
}


export {
    busy,
    busyThenRoom,
    timeout,
    timeoutFromPush,
    late,
    leaveReady,
    signals,
    signalSync,
    signalInvalid,
    cleanTimers,
    released,
    finished,
    stops,
    stopIdle,
    stopOpen,
    stopFailed,
    takeLasts,
    traces,
    inPush,
    inPushOpen,
    inPushSend,
    inPushLate,
    silentAbort,
    silentAbortFree,
    thenables,
    thenableLast,
    order,
    opts,
    reads,
    many,
    unaffected
}
