import assert from 'assert'
import pmKeyMutex from '../src/pmKeyMutex.mjs'
import { nonFunValues } from './tools/caseKit.mjs'
import { useFakeClock, traceRec } from './tools/timeKit.mjs'
import { fiveOnTrace, watchUnhandled, keysByType, allPrimitive, badProp, recMeta } from './tools/execCliTraceKit.mjs'


describe(`pmKeyMutex`, function() {

    //test1: 相同key循序執行(排隊), 不同key並行
    let test1 = async () => {
        let ms = []
        let mx = pmKeyMutex()

        let fun = (key, v, d) => {
            ms.push('call ' + key + '-' + v)
            return new Promise(function(resolve) {
                setTimeout(function() {
                    ms.push('resolve ' + key + '-' + v)
                    resolve('#' + v)
                }, d)
            })
        }

        //同key 'A' 之 a1(300ms)、a2(100ms) 須循序: a1先執行完才換a2, 即使a2較快
        //不同key 'B' 之 b1(200ms) 與 'A' 並行
        let pms = []
        pms.push(mx('A', () => fun('A', 'a1', 300)).then((r) => ms.push('then A-a1: ' + r)))
        pms.push(mx('A', () => fun('A', 'a2', 100)).then((r) => ms.push('then A-a2: ' + r)))
        pms.push(mx('B', () => fun('B', 'b1', 200)).then((r) => ms.push('then B-b1: ' + r)))
        await Promise.all(pms)

        return ms
    }
    // await test1()
    let ms1 = ['call A-a1', 'call B-b1', 'resolve B-b1', 'then B-b1: #b1', 'resolve A-a1', 'call A-a2', 'then A-a1: #a1', 'resolve A-a2', 'then A-a2: #a2']
    it(`should return '${JSON.stringify(ms1)}' when run test1'`, async function() {
        let ms = await test1()
        assert.strict.deepStrictEqual(ms, ms1)
    })

    //test2: 同key某caller拋錯只傳回該caller, 不阻擋後續同key之caller
    let test2 = async () => {
        let ms = []
        let mx = pmKeyMutex()

        let funOk = (v, d) => {
            return new Promise(function(resolve) {
                setTimeout(function() {
                    resolve('#' + v)
                }, d)
            })
        }
        let funErr = (v, d) => {
            return new Promise(function(resolve, reject) {
                setTimeout(function() {
                    reject('err-' + v)
                }, d)
            })
        }

        let pms = []
        pms.push(mx('K', () => funOk('k1', 100)).then((r) => ms.push('then k1: ' + r), (e) => ms.push('catch k1: ' + e)))
        pms.push(mx('K', () => funErr('k2', 100)).then((r) => ms.push('then k2: ' + r), (e) => ms.push('catch k2: ' + e)))
        pms.push(mx('K', () => funOk('k3', 100)).then((r) => ms.push('then k3: ' + r), (e) => ms.push('catch k3: ' + e)))
        await Promise.all(pms)

        return ms
    }
    // await test2()
    let ms2 = ['then k1: #k1', 'catch k2: err-k2', 'then k3: #k3']
    it(`should return '${JSON.stringify(ms2)}' when run test2'`, async function() {
        let ms = await test2()
        assert.strict.deepStrictEqual(ms, ms2)
    })

    //test3: run resolve回傳fn之結果, reject回傳fn之錯誤
    let test3 = async () => {
        let ms = []
        let mx = pmKeyMutex()

        //resolve路徑
        let r = await mx('A', async () => 'ok-value')
        ms.push({ resolved: r })

        //reject路徑
        try {
            await mx('A', async () => {
                throw new Error('boom')
            })
        }
        catch (err) {
            ms.push({ rejected: err.message })
        }

        return ms
    }
    // await test3()
    let ms3 = [
        { resolved: 'ok-value' },
        { rejected: 'boom' },
    ]
    it(`should return '${JSON.stringify(ms3)}' when run test3'`, async function() {
        let ms = await test3()
        assert.strict.deepStrictEqual(ms, ms3)
    })

    //test4: 同key嚴格序列化 - 用共享變數驗證無交錯(每次進入fn時前一個必已離開)
    let test4 = async () => {
        let ms = []
        let mx = pmKeyMutex()

        let active = 0 //同時進入臨界區之數量, 同key應恆為1
        let maxActive = 0

        let critical = (tag, d) => {
            return mx('SHARED', async () => {
                active += 1
                maxActive = Math.max(maxActive, active)
                await new Promise((resolve) => setTimeout(resolve, d))
                active -= 1
                return tag
            })
        }

        await Promise.all([
            critical('t1', 80),
            critical('t2', 30),
            critical('t3', 50),
        ])
        ms.push({ maxActive }) //同key串行, 臨界區同時進入數恆為1

        return ms
    }
    // await test4()
    let ms4 = [
        { maxActive: 1 },
    ]
    it(`should return '${JSON.stringify(ms4)}' when run test4'`, async function() {
        let ms = await test4()
        assert.strict.deepStrictEqual(ms, ms4)
    })

    //test5: 不同key可並行 - 兩個不同key之臨界區可同時進入
    let test5 = async () => {
        let ms = []
        let mx = pmKeyMutex()

        let active = 0
        let maxActive = 0

        let critical = (key, d) => {
            return mx(key, async () => {
                active += 1
                maxActive = Math.max(maxActive, active)
                await new Promise((resolve) => setTimeout(resolve, d))
                active -= 1
                return key
            })
        }

        await Promise.all([
            critical('keyX', 80),
            critical('keyY', 80),
        ])
        ms.push({ maxActive }) //不同key並行, 兩臨界區可同時進入故為2

        return ms
    }
    // await test5()
    let ms5 = [
        { maxActive: 2 },
    ]
    it(`should return '${JSON.stringify(ms5)}' when run test5'`, async function() {
        let ms = await test5()
        assert.strict.deepStrictEqual(ms, ms5)
    })

    //test6: key佇列全數結束後可重複使用同一key(內部entry已清除但不影響後續正確排隊)
    let test6 = async () => {
        let ms = []
        let mx = pmKeyMutex()

        //第一批
        let r1 = await mx('reuse', async () => 'first')
        ms.push({ first: r1 })

        //第一批已drain, 再用同key
        let r2 = await mx('reuse', async () => 'second')
        ms.push({ second: r2 })

        //再次序列化驗證仍正確
        let order = []
        await Promise.all([
            mx('reuse', async () => {
                order.push('p1-in')
                await new Promise((resolve) => setTimeout(resolve, 50))
                order.push('p1-out')
            }),
            mx('reuse', async () => {
                order.push('p2-in')
                await new Promise((resolve) => setTimeout(resolve, 10))
                order.push('p2-out')
            }),
        ])
        ms.push({ order })

        return ms
    }
    // await test6()
    let ms6 = [
        { first: 'first' },
        { second: 'second' },
        { order: ['p1-in', 'p1-out', 'p2-in', 'p2-out'] },
    ]
    it(`should return '${JSON.stringify(ms6)}' when run test6'`, async function() {
        let ms = await test6()
        assert.strict.deepStrictEqual(ms, ms6)
    })

})


describe(`pmKeyMutex 非函數之任務(dspec §11 W-15甲②; 比照pmQueue、pmThrottle)`, function() {

    it(`fn非函數(10值,含已撤銷之物件Proxy)時不同步拋錯, 回傳之Promise以固定字串'invalid fn: must be a function'被reject [W-15甲②]`, async function() {
        //dspec §11 W-15甲②「執行期提交之工作無效即以固定訊息(V19)reject該工作(…pmKeyMutex比照，不再排隊後拋原生TypeError)」; V20不回顯值
        let mx = pmKeyMutex()
        for (let [k, v] of nonFunValues()) {
            let p = null
            let threw = false
            try {
                p = mx('K', v)
            }
            catch (err) {
                threw = true
            }
            let r = threw ? 'sync-throw' : await p.then(() => 'resolve', (e) => e)
            assert.strict.deepStrictEqual([k, threw, r], [k, false, 'invalid fn: must be a function'])
        }
    })

    it(`非函數之fn不排入該key之佇列: 不等待同key執行中之任務即reject, 不影響同key其後有效任務之順序與結果 [W-15甲②]`, async function() {
        //以事件迴圈之一輪(setImmediate)而非延時判定: 若非函數之呼叫被排入同key之佇列(原行為), 須等gate放行後才輪到並reject, 於放行前不會reject
        let mx = pmKeyMutex()
        let order = []
        let release = null
        let gate = new Promise((resolve) => {
            release = resolve
        })
        let pa = mx('K', async () => {
            order.push('a-start')
            await gate
            order.push('a-end')
            return 'A'
        })
        let bad = []
        let pb = mx('K', 5).then(() => {
            bad.push('resolve')
        }, (e) => {
            bad.push(e)
        })
        let pc = mx('K', async () => {
            order.push('c')
            return 'C'
        })
        //讓出事件迴圈一輪: 非函數者已reject(gate尚未放行, a尚未結束, c尚未開始)
        await new Promise((resolve) => setImmediate(resolve))
        assert.strict.deepStrictEqual({ bad, order }, { bad: ['invalid fn: must be a function'], order: ['a-start'] })
        release()
        let rs = await Promise.all([pa, pb, pc])
        assert.strict.deepStrictEqual({ rs, order }, { rs: ['A', undefined, 'C'], order: ['a-start', 'a-end', 'c'] })
    })

    it(`非函數之呼叫不留下該key之記錄: 其後同key之有效任務立即執行(不被無效呼叫佔住鏈尾) [W-15甲②]`, async function() {
        let mx = pmKeyMutex()
        let order = []
        for (let [, v] of nonFunValues()) {
            await mx('Z', v).catch(() => {})
        }
        await mx('Z', async () => {
            order.push('z')
        })
        assert.strict.deepStrictEqual(order, ['z'])
    })

})


describe(`pmKeyMutex run(key, fn, { waitMs }) (排程第895項B15)`, function() {

    let tick = () => new Promise((resolve) => setImmediate(resolve))
    let gate = () => {
        let open = null
        let pm = new Promise((resolve) => {
            open = resolve
        })
        return { pm, open }
    }

    it(`should reject 'exceeded waitMs' for a waiter, never run its fn, and keep the queue order`, async function() {
        let clock = useFakeClock()
        try {
            let mx = pmKeyMutex()
            let log = []
            let g1 = gate()
            let p1 = mx('k', async () => {
                log.push('1s')
                await g1.pm
                log.push('1e')
                return 'v1'
            })
            let p2 = mx('k', () => log.push('2'), { waitMs: 10 })
            let e2 = null
            p2.catch((e) => {
                e2 = e
            })
            let p3 = mx('k', () => {
                log.push('3')
                return 'v3'
            })
            await clock.advance(10)
            await tick()
            assert.strict.deepStrictEqual(e2, 'exceeded waitMs')
            assert.strict.deepStrictEqual(log, ['1s'])
            //放棄者未使佇列清除: 之後來者仍排在持有者之後, 不並行
            let p4 = mx('k', () => {
                log.push('4')
                return 'v4'
            })
            await tick()
            assert.strict.deepStrictEqual(log, ['1s'])
            g1.open()
            assert.strict.deepStrictEqual([await p1, await p3, await p4], ['v1', 'v3', 'v4'])
            assert.strict.deepStrictEqual(log, ['1s', '1e', '3', '4'])
            await clock.advance(100)
            assert.strict.deepStrictEqual(log, ['1s', '1e', '3', '4'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should not apply waitMs once fn has started, and clear the counts afterwards`, async function() {
        let clock = useFakeClock()
        try {
            let mx = pmKeyMutex()
            let g = gate()
            let p = mx('k', async () => {
                await g.pm
                return 'done'
            }, { waitMs: 5 })
            await clock.advance(50)
            g.open()
            assert.strict.deepStrictEqual(await p, 'done')
            let pErr = mx('k', () => Promise.reject('boom'), { waitMs: 5 })
            await assert.rejects(pErr, (e) => e === 'boom')
            //waitMs為0: 空佇列照常執行
            assert.strict.deepStrictEqual(await mx('k', () => 'z', { waitMs: 0 }), 'z')
        }
        finally {
            clock.restore()
        }
    })

    it(`should treat an invalid waitMs as no limit, and ignore opt when absent`, async function() {
        for (let v of [-1, 1.5, '0x1', Infinity, true, null, undefined]) {
            let clock = useFakeClock()
            try {
                let mx = pmKeyMutex()
                let g = gate()
                let p1 = mx('k', () => g.pm)
                let got = []
                mx('k', () => 'v2', { waitMs: v }).then((r) => got.push(r), (e) => got.push(e))
                await clock.advance(20)
                assert.strict.deepStrictEqual(got, [], String(v))
                g.open('x')
                await p1
                await tick()
                assert.strict.deepStrictEqual(got, ['v2'], String(v))
            }
            finally {
                clock.restore()
            }
        }
    })

})


describe(`pmKeyMutex opt.waitMs於事件迴圈被佔住時 (排程第895項外審)`, function() {

    it(`should not start a job whose wait limit passed before its turn, even when the timer is late`, async function() {
        let mx = pmKeyMutex()
        let ran = []
        let p1 = mx('K', async () => {
            let t = Date.now()
            while (Date.now() - t < 40) {
                //同步佔住事件迴圈, 計時器遲到
            }
            ran.push('a')
            return 'a'
        })
        let p2 = mx('K', () => {
            ran.push('b')
            return 'b'
        }, { waitMs: 5 }).then((v) => v, (e) => e)
        let p3 = mx('K', () => {
            ran.push('c')
            return 'c'
        })
        assert.strict.deepStrictEqual(await Promise.all([p1, p2, p3]), ['a', 'exceeded waitMs', 'c'])
        assert.strict.deepStrictEqual(ran, ['a', 'c'])
    })

    it(`should run a job with nobody ahead even when the caller keeps the event loop busy past waitMs`, async function() {
        let mx = pmKeyMutex()
        let p = mx('K', () => 'x', { waitMs: 5 }).then((v) => v, (e) => e)
        let t = Date.now()
        while (Date.now() - t < 40) {
            //呼叫端其後之同步工作
        }
        assert.strict.deepStrictEqual(await p, 'x')
    })

})


//觀察回調(R-TRACE-01): 事件queue{ahead}、start、done{ok}、timeout{ms,by}、skip; 測試以事件同步, 時間規格以假時鐘
describe(`pmKeyMutex run(key, fn, { onTrace }) (排程第895項續)`, function() {

    let gate = () => {
        let open = null
        let pm = new Promise((resolve) => {
            open = resolve
        })
        return { pm, open }
    }
    let block = (ms) => {
        let t = Date.now()
        while (Date.now() - t < ms) {
            //同步佔住事件迴圈, 使等候計時器遲到
        }
    }
    let pick = (e) => {
        let o = { ...e }
        delete o.type
        return Object.keys(o).length === 0 ? e.type : [e.type, o]
    }

    it(`should notify queue (with the number ahead), start and done in mutex order, done before the caller settles`, async function() {
        let mx = pmKeyMutex()
        let log = []
        let on = (tag) => (e) => log.push([tag, pick(e)])
        let g = gate()
        let a = mx('k', () => g.pm, { onTrace: on('A') }).then((v) => log.push(['A', 'resolved', v]))
        let b = mx('k', () => Promise.reject('boom'), { onTrace: on('B'), waitMs: 60000 }).catch((e) => log.push(['B', 'rejected', e]))
        let c = mx('k', () => {
            throw new Error('sync')
        }, { onTrace: on('C') }).catch((e) => log.push(['C', 'rejected', e.message]))
        let d = mx('other', () => 'd', { onTrace: on('D') }).then((v) => log.push(['D', 'resolved', v]))
        //排入時即通知(同步於run呼叫內), 不待輪到
        assert.strict.deepStrictEqual(log, [['A', ['queue', { ahead: 0 }]], ['B', ['queue', { ahead: 1 }]], ['C', ['queue', { ahead: 2 }]], ['D', ['queue', { ahead: 0 }]]])
        await d
        g.open('va')
        await Promise.all([a, b, c])
        let seq = (tag) => log.filter((x) => x[0] === tag).map((x) => x.slice(1))
        assert.strict.deepStrictEqual(seq('A'), [[['queue', { ahead: 0 }]], ['start'], [['done', { ok: true }]], ['resolved', 'va']])
        assert.strict.deepStrictEqual(seq('B'), [[['queue', { ahead: 1 }]], ['start'], [['done', { ok: false }]], ['rejected', 'boom']])
        assert.strict.deepStrictEqual(seq('C'), [[['queue', { ahead: 2 }]], ['start'], [['done', { ok: false }]], ['rejected', 'sync']])
        assert.strict.deepStrictEqual(seq('D'), [[['queue', { ahead: 0 }]], ['start'], [['done', { ok: true }]], ['resolved', 'd']])
        //互斥: 同key者於前一呼叫done之後才start
        let at = (tag, type) => log.findIndex((x) => x[0] === tag && (x[1] === type || x[1][0] === type))
        assert.strict.ok(at('A', 'done') < at('B', 'start') && at('B', 'done') < at('C', 'start'), JSON.stringify(log))
        //同key排隊全部結束後重新計數
        let r = traceRec()
        await mx('k', () => 1, { onTrace: r.on })
        assert.strict.deepStrictEqual(pick(r.events[0]), ['queue', { ahead: 0 }])
    })

    it(`should notify timeout by the timer at exactly waitMs before rejecting, and skip when the turn comes`, async function() {
        let clock = useFakeClock()
        try {
            let mx = pmKeyMutex()
            let g = gate()
            let rec = traceRec()
            let ran = 0
            let log = []
            let holder = mx('k', () => g.pm)
            let w = mx('k', () => ++ran, {
                waitMs: 5000,
                onTrace: (e) => {
                    log.push(pick(e))
                    rec.on(e)
                },
            }).catch((e) => log.push(['rejected', e]))
            await clock.advance(4999)
            assert.strict.deepStrictEqual(log, [['queue', { ahead: 1 }]])
            await clock.advance(1)
            await rec.wait((e) => e.type === 'timeout')
            await w
            assert.strict.deepStrictEqual(log, [['queue', { ahead: 1 }], ['timeout', { ms: 5000, by: 'timer' }], ['rejected', 'exceeded waitMs']])
            g.open('x')
            await holder
            await rec.wait((e) => e.type === 'skip')
            assert.strict.deepStrictEqual([log.slice(3), ran], [['skip'], 0])
        }
        finally {
            clock.restore()
        }
    })

    it(`should notify timeout once, by the deadline check, when the event loop is held past waitMs`, async function() {
        let mx = pmKeyMutex()
        let rec = traceRec()
        let log = []
        let holder = mx('k', async () => {
            block(40)
        })
        let w = mx('k', () => 'w', {
            waitMs: 5,
            onTrace: (e) => {
                log.push(pick(e))
                rec.on(e)
            },
        }).catch((e) => log.push(['rejected', e]))
        await Promise.all([holder, w])
        await rec.wait((e) => e.type === 'skip')
        await new Promise((resolve) => setTimeout(resolve, 20)) //否定斷言之觀察窗: 其後不得再有timeout事件
        assert.strict.deepStrictEqual(log, [['queue', { ahead: 1 }], ['timeout', { ms: 5, by: 'deadline' }], 'skip', ['rejected', 'exceeded waitMs']])
    })

    it(`should not notify timeout again when a job abandoned by the timer reaches its turn after waitMs`, async function() {
        let mx = pmKeyMutex()
        let g = gate()
        let rec = traceRec()
        let holder = mx('k', () => g.pm)
        let w = mx('k', () => 'w', { waitMs: 5, onTrace: rec.on }).catch((e) => e)
        assert.strict.deepStrictEqual(await w, 'exceeded waitMs')
        block(20) //輪到時距呼叫必已逾waitMs
        g.open()
        await holder
        await rec.wait((e) => e.type === 'skip')
        assert.strict.deepStrictEqual(rec.events.map(pick), [['queue', { ahead: 1 }], ['timeout', { ms: 5, by: 'timer' }], 'skip'])
    })

    it(`should append a call made from inside the queue event behind the one being queued`, async function() {
        let mx = pmKeyMutex()
        let order = []
        let g = gate()
        let inner = null
        let outer = mx('k', async () => {
            order.push('outer-start')
            await g.pm
            order.push('outer-end')
        }, {
            onTrace: (e) => {
                if (e.type === 'queue' && inner === null) {
                    inner = mx('k', () => order.push('inner'))
                }
            },
        })
        await new Promise((resolve) => setImmediate(resolve))
        assert.strict.deepStrictEqual(order, ['outer-start'])
        g.open()
        await Promise.all([outer, inner])
        assert.strict.deepStrictEqual(order, ['outer-start', 'outer-end', 'inner'])
    })

    it(`should give the same results without onTrace, with a recording, throwing, rejecting or invalid onTrace, and with an unreadable one`, async function() {
        let run = async (opt) => {
            let clock = useFakeClock()
            try {
                let mx = pmKeyMutex()
                let g = gate()
                let out = []
                let add = (p) => p.then((v) => out.push(['ok', v]), (e) => out.push(['ng', e]))
                let ps = [
                    add(mx('k', () => g.pm, opt())),
                    add(mx('k', () => 'late', Object.assign(opt(), { waitMs: 10 }))),
                    add(mx('k', () => Promise.reject('boom'), opt())),
                    add(mx('k', () => 'c', opt())),
                    add(mx('k', 'not-a-function', opt())),
                ]
                await clock.advance(10)
                g.open('a')
                await Promise.all(ps)
                return out
            }
            finally {
                clock.restore()
            }
        }
        let unh = watchUnhandled()
        try {
            let want = await run(() => ({}))
            assert.strict.deepStrictEqual(want, [['ng', 'invalid fn: must be a function'], ['ng', 'exceeded waitMs'], ['ok', 'a'], ['ng', 'boom'], ['ok', 'c']])
            let rec = traceRec()
            for (let onTrace of fiveOnTrace(rec.on)) {
                assert.strict.deepStrictEqual(await run(() => ({ onTrace })), want, String(onTrace))
            }
            assert.strict.ok(rec.events.length > 0)
            assert.strict.deepStrictEqual(await run(() => badProp({}, 'onTrace', 'boom')), want, 'unreadable onTrace')
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(unh.list, [])
        }
        finally {
            unh.stop()
        }
    })

    it(`should pass frozen events of primitive fields without a receiver, and notify nothing for an invalid fn`, async function() {
        let mx = pmKeyMutex()
        let tr = recMeta()
        let g = gate()
        let holder = mx('k', () => g.pm, { onTrace: tr.on })
        let w = mx('k', () => 'w', { onTrace: tr.on, waitMs: 0 }).catch((e) => e)
        assert.strict.deepStrictEqual(await w, 'exceeded waitMs')
        g.open()
        await holder
        await tr.wait((e) => e.type === 'skip')
        await assert.rejects(mx('k', 1, { onTrace: tr.on }))
        assert.strict.ok(tr.meta.every(([self, frozen]) => self === undefined && frozen === true))
        assert.strict.ok(allPrimitive(tr.events))
        assert.strict.deepStrictEqual(keysByType(tr.events), { queue: 'ahead,type', start: 'type', timeout: 'by,ms,type', done: 'ok,type', skip: 'type' })
        assert.strict.deepStrictEqual(tr.events.length, 6) //holder: queue,start,done; 放棄者: queue,timeout,skip; 非函數: 無
    })

})


describe(`pmKeyMutex 等候計時器與續行之時序(排程第917項b輪, 第912項)`, function() {

    //規格(pmKeyMutex之JSDoc): ①「waitMs之等候計時器不unref: 等候中之呼叫必於waitMs內落定, 即使前面執行中之fn不佔事件迴圈, 行程亦會存活至等候到期並如實reject」
    //②「fn落定後, 同key之下一個fn於微任務中即開始(其同步部分先執行), 先於本次呼叫端在await run(...)之後之續行; 互斥只涵蓋fn本身」

    it(`①前面之fn等待永不落定之Promise(不佔事件迴圈)時, 等候者仍於waitMs後reject而行程不提前結束(子行程); 未給waitMs者行程照常結束而不等候`, async function() {
        this.timeout(80000) //依序2個子行程, 各30000, 加20000(R-TEST-PERF-01規則6)
        let { spawnSync } = await import('child_process')
        let url = new URL('../src/pmKeyMutex.mjs', import.meta.url).href
        let code = (w) => `import pmKeyMutex from ${JSON.stringify(url)}; let mx = pmKeyMutex(); mx('k', () => new Promise(() => {})); let t0 = Date.now(); mx('k', () => 'never', ${w}).then((v) => console.log('RESOLVED ' + v), (e) => console.log('REJECTED ' + e + ' ' + (Date.now() - t0 >= 150 ? 'late' : 'early')))`
        let r1 = spawnSync(process.execPath, ['--input-type=module', '-e', code('{ waitMs: 200 }')], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.strict.strictEqual(r1.error, undefined, String(r1.error))
        assert.strict.strictEqual(String(r1.stdout).trim(), 'REJECTED exceeded waitMs late', String(r1.stderr))
        let r2 = spawnSync(process.execPath, ['--input-type=module', '-e', code('undefined')], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.strict.strictEqual(r2.error, undefined, String(r2.error))
        assert.strict.strictEqual(r2.status, 0) //未給waitMs: 無計時器, 事件迴圈空即結束, 等候者未落定(不輸出)
        assert.strict.strictEqual(String(r2.stdout).trim(), '')
    })

    for (let mode of ['none', 'waitMs']) {
        it(`②fn落定後同key下一個fn之開始先於本次呼叫端之續行(${mode === 'none' ? '未限等候' : '限等候'})`, async function() {
            let mx = pmKeyMutex()
            let log = []
            let o = mode === 'waitMs' ? { waitMs: 60000 } : undefined
            let pa = (async () => {
                await mx('k', async () => {
                    log.push('A fn')
                    return 'a'
                }, o)
                log.push('A cont')
            })()
            let pb = mx('k', async () => {
                log.push('B start')
                return 'b'
            }, o)
            await Promise.all([pa, pb])
            assert.strict.deepStrictEqual(log, ['A fn', 'B start', 'A cont'])
        })
    }

})
