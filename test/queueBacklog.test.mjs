import assert from 'assert/strict'
import queue from '../src/queue.mjs'


//R-QUEUE-YIELD-01規則6: 監聽器內同步呼叫cb、push所觸發之message只記下, 由最外層依序續派; 皆以事件閘門控制先後, 不以時間斷言


//traceRec, 觀察回調之紀錄: 事件類型與佇列長度
let traceRec = () => {
    let events = []
    return { events, on: (ev) => events.push(`${ev.type}${ev.by ? '-' + ev.by : ''}${ev.size}`) }
}


//seqTo, 1至n
let seqTo = (n) => Array.from({ length: n }, (_, i) => i + 1)


//diffAt, 兩陣列第一個不同之位置, 相同為-1(大陣列不用deepEqual, 不同時會展開全部差異)
let diffAt = (a, b) => (a.length !== b.length ? Math.min(a.length, b.length) : a.findIndex((v, i) => v !== b[i]))


describe(`queue 大量積壓與派發途中再呼叫(R-QUEUE-YIELD-01)`, function() {

    //backlog, 先積壓n筆再開始同步取用並同步呼叫cb
    let backlog = (n, limit) => {
        let q = queue(limit, { useSnapshot: false })
        let started = false
        let taken = []
        let depth = 0
        let maxDepth = 0
        let errs = 0
        q.on('error', () => {
            errs++
        })
        q.on('message', () => {
            if (!started) {
                return
            }
            depth++
            maxDepth = Math.max(maxDepth, depth)
            let v = q.get()
            if (v !== null) {
                taken.push(v)
                q.cb()
            }
            depth--
        })
        for (let i = 1; i <= n; i++) {
            q.push(i)
        }
        started = true
        q.cb()
        return { taken, maxDepth, errs }
    }

    for (let limit of [0, 1, 3]) {
        it(`同步取用並同步呼叫cb者, 積壓20萬筆全數依序處理, 監聽器不重入(takeLimit=${limit})`, function() {
            let r = backlog(200000, limit)
            assert.equal(r.taken.length, 200000)
            assert.equal(diffAt(r.taken, seqTo(200000)), -1)
            assert.equal(r.maxDepth, 1)
            assert.equal(r.errs, 0)
        })
    }

    it(`監聽器內再推入20萬筆(每筆處理後推入下一筆)全數處理`, function() {
        let q = queue(1, { useSnapshot: false })
        let n = 0
        q.on('message', () => {
            let v = q.get()
            n++
            if (v < 200000) {
                q.push(v + 1)
            }
            q.cb()
        })
        q.push(1)
        assert.equal(n, 200000)
        assert.equal(q.get(), null)
    })

    it(`同步與非同步完成混用: 同時處理中數量不超過takeLimit, 依推入先後取用, 全數完成`, function() {
        for (let limit of [1, 2, 3]) {
            let q = queue(limit)
            let taken = []
            let done = []
            let run = 0
            let max = 0
            let gates = []
            q.on('message', () => {
                let v = q.get()
                taken.push(v)
                run++
                max = Math.max(max, run)
                let finish = () => {
                    run--
                    done.push(v)
                    q.cb()
                }
                if (v % 3 === 0) {
                    gates.push(finish) //非同步: 由閘門完成
                }
                else {
                    finish()
                }
            })
            for (let v of seqTo(30)) {
                q.push(v)
            }
            while (gates.length > 0) {
                assert.ok(run <= limit)
                gates.shift()()
            }
            assert.deepEqual(taken, seqTo(30))
            assert.deepEqual([...done].sort((a, b) => a - b), seqTo(30))
            assert.equal(max, limit)
            assert.equal(run, 0)
        }
    })

    it(`呼叫cb後再推入: 前一筆記下之派發取走非同步之消息後已達takeLimit, 推入者暫不派發, 待其完成才處理`, function() {
        let q = queue(1)
        let run = 0
        let max = 0
        let taken = []
        let gate = null
        q.on('message', () => {
            let v = q.get()
            taken.push(v)
            run++
            max = Math.max(max, run)
            if (v === 'b') {
                gate = () => {
                    run--
                    q.cb()
                }
                return
            }
            if (v === 'a') {
                q.push('b') //處理中1已達上限, 不派發
            }
            run--
            q.cb()
            if (v === 'a') {
                q.push('c') //b尚未取走, 處理中為0而記下
            }
        })
        q.push('a')
        assert.deepEqual(taken, ['a', 'b'])
        assert.equal(run, 1)
        gate()
        assert.deepEqual(taken, ['a', 'b', 'c'])
        assert.equal(max, 1)
        assert.equal(run, 0)
    })

    it(`一次取用兩筆而只呼叫一次cb: 處理中數量維持在takeLimit以上時, 其餘消息仍全數派發`, function() {
        let q = queue(1)
        let taken = []
        let started = false
        q.on('message', () => {
            if (!started) {
                return
            }
            for (let i = 0; i < 2; i++) {
                let v = q.get()
                if (v !== null) {
                    taken.push(v)
                }
            }
            q.cb()
        })
        for (let v of seqTo(9)) {
            q.push(v)
        }
        started = true
        q.cb()
        assert.deepEqual(taken, seqTo(9))
    })

    it(`先呼叫cb再取用者, 每筆各處理一次`, function() {
        let q = queue(1)
        let taken = []
        let errs = 0
        q.on('error', () => {
            errs++
        })
        q.on('message', () => {
            q.cb()
            let v = q.get()
            if (v !== null) {
                taken.push(v)
            }
        })
        q.push('a')
        q.push('b')
        q.cb()
        assert.deepEqual(taken, ['a', 'b'])
        assert.equal(errs, 0)
    })

    it(`不限處理中數量(takeLimit=0)者, 監聽器內推入後才取用且尚未呼叫cb, 所推入者仍於返回後觸發`, function() {
        let q = queue(0)
        let taken = []
        q.on('message', () => {
            if (taken.length === 0) {
                q.push('b') //記下時處理中0筆, 輪到時已為1筆
            }
            taken.push(q.get())
        })
        q.push('a')
        assert.deepEqual(taken, ['a', 'b'])
        assert.equal(q.get(), null)
    })

    it(`監聽器內清空: 清空前記下之派發取消, 清空後推入者各觸發一次`, function() {
        let q = queue(0)
        let sizes = []
        let first = true
        q.on('message', (qs) => {
            sizes.push([...qs])
            if (first) {
                first = false
                q.push('b')
                q.push('c')
                q.clear()
                q.push('d')
            }
        })
        q.push('a')
        assert.deepEqual(sizes, [['a'], ['d']])
        assert.equal(q.get(), 'd')
        assert.equal(q.get(), null)
    })

    it(`監聽器拋錯: 逐一以error事件回報, 其後之消息照常派發`, function() {
        let q = queue(1)
        let taken = []
        let errs = []
        q.on('error', (e) => errs.push(e.msg.message))
        q.on('message', () => {
            let v = q.get()
            taken.push(v)
            q.cb()
            if (v % 2 === 0) {
                throw new Error(`e${v}`)
            }
        })
        for (let v of seqTo(5)) {
            q.push(v)
        }
        assert.deepEqual(taken, seqTo(5))
        assert.deepEqual(errs, ['e2', 'e4'])
    })

    it(`多個監聽器: 一筆消息之全部監聽器返回後才派發下一筆`, function() {
        let q = queue(1)
        let logs = []
        let cur = null
        let started = false
        q.on('message', () => {
            if (started) {
                cur = q.get()
                logs.push(`A${cur}`)
                q.cb()
            }
        })
        q.on('message', () => {
            if (started) {
                logs.push(`B${cur}`)
            }
        })
        q.push(1)
        q.push(2)
        started = true
        q.cb()
        assert.deepEqual(logs, ['A1', 'B1', 'A2', 'B2'])
    })

    it(`觀察回調: 記下者於輪到時才通知message; 因已達takeLimit而不派發者通知hold, 佇列已空者不通知`, function() {
        let { events, on } = traceRec()
        let holds = []
        let q = queue(1, {
            onTrace: (ev) => {
                on(ev)
                if (ev.type === 'hold') {
                    holds.push([ev.size, ev.taking])
                }
            }
        })
        q.on('message', () => {
            let v = q.get()
            if (v === 'a') {
                q.cb()
                q.push('b')
                q.push('c')
            }
            else if (v === 'c') {
                q.cb()
            }
        })
        q.push('a')
        assert.deepEqual(events, [
            'push1', 'message-push1', 'get0', 'cb0', 'push1', 'push2', //a於其監聽器內推入b、c, 兩者皆記下
            'message-push2', 'get1', //b取走後處理中1已達上限
            'hold1', //推入c所記下者不派發
        ])
        assert.deepEqual(holds, [[1, 1]]) //佇列尚有1筆, 處理中1筆
        events.length = 0
        q.cb() //b完成
        assert.deepEqual(events, ['cb1', 'message-cb1', 'get0', 'cb0'])
        events.length = 0

        //佇列已空: 監聽器一次取走兩筆, 第二筆所記之派發輪到時不派發亦不通知
        let q2 = queue(0, { onTrace: on })
        let first = true
        q2.on('message', () => {
            if (first) {
                first = false
                q2.push('y')
                q2.get()
                q2.get()
            }
        })
        q2.push('x')
        assert.deepEqual(events, ['push1', 'message-push1', 'push2', 'get1', 'get0'])
    })

    it(`呼叫堆疊將盡時推入而拋錯者, 其後之消息仍會派發`, function() {
        let q = queue(0, { useSnapshot: false })
        let taken = 0
        q.on('error', () => {})
        q.on('message', () => {
            if (q.get() !== null) {
                taken++
            }
        })
        let thrown = 0
        let deep = () => {
            try {
                deep()
            }
            catch (err) {}
            if (thrown < 50) {
                try {
                    q.push(1)
                }
                catch (err) {
                    thrown++
                }
            }
        }
        deep()
        let before = taken
        q.clear()
        q.push(1)
        assert.equal(taken, before + 1)
        assert.ok(thrown > 0) //前提: 確有拋錯者
    })

})
