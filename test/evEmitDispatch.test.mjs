import assert from 'assert'
import vm from 'vm'
import { createRequire } from 'module'
import { spawnSync } from 'child_process'
import { EventEmitter as NodeEventEmitter } from 'events'
import EventEmitter from 'eventemitter3'
import evem from '../src/evem.mjs'
import evEmit from '../src/evEmit.mjs'
import evEmitCore from '../src/_evEmitCore.mjs'
import { getDiagEmit } from '../src/_getDiagEmit.mjs'
import genPm from '../src/genPm.mjs'
import { SENT, mkRec, captureOut, mkFunLog, dump } from './tools/diagSiteKit.mjs'


//evEmit之逐一派發與opt.funError(排程第1024項第0批)
//  規格: 行為表14列與契約五點(列號與本檔案名之「列N」對應)
//  可逐一派發之事件物件: eventemitter3之形狀(實例自身無emit; 沿原型鏈第一個自身有emit之原型P, 其原型為Object.prototype; P有removeListener、listenerCount而無rawListeners; 實例有_events物件);
//  其餘(覆寫emit、Node EventEmitter、只有emit之物件)與給了funEmit者, 整次以一個try派發


const LB = '[wsemi evem] listener threw'
const LB2 = '[wsemi evem] listener threw, and reporting it also threw'


//tick, 讓出事件迴圈兩次: 原生Promise之拒絕處理與unhandledRejection皆在此之後
async function tick() {
    await new Promise((resolve) => setImmediate(resolve))
    await new Promise((resolve) => setImmediate(resolve))
}


//collectUnhandled, 自行收集unhandledRejection(mocha不使案例失敗), 同一拒絕可能收2次故用Set
function collectUnhandled() {
    let got = []
    let h = (e) => {
        got.push((e && e.message) || String(e))
    }
    process.on('unhandledRejection', h)
    return {
        got: () => [...new Set(got)],
        stop: () => {
            process.removeListener('unhandledRejection', h)
        },
    }
}


//run, 於攔截console之下執行fn, 回傳{ r, thrown, out(console.error與warn、log之呼叫) }
async function run(fn) {
    let rec = mkRec()
    let cap = captureOut(rec)
    let r
    let thrown = null
    try {
        r = fn()
        await tick()
    }
    catch (err) {
        thrown = err
    }
    finally {
        cap.restore()
    }
    return { r, thrown, out: rec.calls.map((c) => [c.via, c.args[0], c.args[1]]) }
}


//boom, 拋出固定訊息之監聽器
function boom(msg) {
    return () => {
        throw new Error(msg)
    }
}


describe(`evEmit 逐一派發(行為表14列)`, function() {

    it(`列1: 可逐一派發、無監聽者: 回傳false, 不呼叫funSettle與funError, 無通報, 不拋`, async function() {
        let hit = []
        let ev = evem()
        let o = await run(() => evEmit(ev, 'ev', [1], { funSettle: () => hit.push('s'), funError: () => hit.push('e') }))
        assert.strict.deepStrictEqual([o.r, o.thrown, o.out, hit], [false, null, [], []])
    })

    it(`列2: 全部正常: 依註冊順序各呼叫一次、once先移除再呼叫、沿用註冊之context(未給者為ev本身)、回傳true, 不呼叫funSettle與funError`, async function() {
        let seq = []
        let ev = evem()
        let ctx = { n: 'ctx' }
        let onceFn = function(v) {
            seq.push(['once', v, ev.listenerCount('ev'), this === ev])
        }
        ev.on('ev', function(v) {
            seq.push(['a', v, this === ctx])
        }, ctx)
        ev.once('ev', onceFn)
        ev.on('ev', function(v) {
            seq.push(['c', v, this === ev])
        })
        let hit = []
        let opt = { funSettle: () => hit.push('s'), funError: () => hit.push('e') }
        let o = await run(() => [evEmit(ev, 'ev', [1], opt), evEmit(ev, 'ev', [2], opt)])
        assert.strict.deepStrictEqual(o.r, [true, true])
        assert.strict.deepStrictEqual(seq, [['a', 1, true], ['once', 1, 2, true], ['c', 1, true], ['a', 2, true], ['c', 2, true]])
        assert.strict.deepStrictEqual([o.thrown, o.out, hit], [null, [], []])
    })

    it(`列3: 通知型(無funSettle)某監聽器同步拋錯: 其餘照呼叫, 每個拋出值於拋出當下通報一次, 回傳false, 不拋`, async function() {
        let seq = []
        let ev = evem()
        ev.on('error', (m) => {
            seq.push(`report:${m.msg.message}`)
        })
        ev.on('ev', () => {
            seq.push('L1')
        })
        ev.on('ev', boom('b2'))
        ev.on('ev', () => {
            seq.push('L3')
        })
        ev.on('ev', boom('b4'))
        ev.on('ev', () => {
            seq.push('L5')
        })
        let o = await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual(seq, ['L1', 'report:b2', 'L3', 'report:b4', 'L5'])
        assert.strict.deepStrictEqual([o.r, o.thrown, o.out], [false, null, []])
    })

    it(`列3: 通知型, 拋出非Error之值(undefined、null、0、字串)亦逐一隔離且各通報一次`, async function() {
        let got = []
        let seq = []
        let ev = evem()
        ev.on('error', (m) => {
            got.push(m.msg)
        })
        for (let v of [undefined, null, 0, 'x']) {
            ev.on('ev', () => {
                throw v
            })
        }
        ev.on('ev', () => {
            seq.push('last')
        })
        let o = await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual([o.r, got, seq], [false, [undefined, null, 0, 'x'], ['last']])
    })

    it(`列4: 回覆型(有funSettle)某監聽器同步拋錯: 中止其餘, funSettle呼叫一次且先於通報, 通報一次, 回傳false, 不拋`, async function() {
        let seq = []
        let ev = evem()
        ev.on('error', (m) => {
            seq.push(`report:${m.msg.message}`)
        })
        ev.on('ev', () => {
            seq.push('L1')
        })
        ev.on('ev', boom('b2'))
        ev.on('ev', () => {
            seq.push('L3')
        })
        ev.on('ev', boom('b4'))
        let got = []
        let o = await run(() => evEmit(ev, 'ev', [], {
            funSettle: (err) => {
                got.push(err.message)
                seq.push('settle')
            },
        }))
        assert.strict.deepStrictEqual(seq, ['L1', 'settle', 'report:b2'])
        assert.strict.deepStrictEqual([o.r, o.thrown, got], [false, null, ['b2']])
    })

    it(`列4: 回覆型中止時, 尚未呼叫之once監聽器不被移除(同原生emit中止時)`, async function() {
        let ev = evem()
        ev.on('error', () => {})
        let seq = []
        ev.once('ev', boom('x'))
        ev.once('ev', () => {
            seq.push('late')
        })
        await run(() => evEmit(ev, 'ev', [], { funSettle: () => {} }))
        let n = ev.listenerCount('ev')
        ev.emit('ev')
        assert.strict.deepStrictEqual([n, seq], [1, ['late']])
    })

    it(`列5: 原生Promise之拒絕: 不影響其他監聽器、每個拒絕各通報一次、回傳依同步階段(true)、不成unhandledRejection`, async function() {
        let seq = []
        let got = []
        let ev = evem()
        ev.on('error', (m) => {
            got.push(m.msg.message)
        })
        ev.on('ev', async() => {
            throw new Error('r1')
        })
        ev.on('ev', () => {
            seq.push('L2')
        })
        ev.on('ev', () => Promise.reject(new Error('r3')))
        let u = collectUnhandled()
        let o = null
        try {
            o = await run(() => evEmit(ev, 'ev', []))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([o.r, o.thrown, seq, got, u.got(), o.out], [true, null, ['L2'], ['r1', 'r3'], [], []])
    })

    it(`列5: 回覆型之拒絕呼叫funSettle(整次派發至多一次, 含同時有同步拋錯與多個拒絕), 每個拋出值仍各通報一次`, async function() {
        let settles = []
        let got = []
        let ev = evem()
        ev.on('error', (m) => {
            got.push(m.msg.message)
        })
        ev.on('ev', () => Promise.reject(new Error('r1')))
        ev.on('ev', () => Promise.reject(new Error('r2')))
        ev.on('ev', boom('s3'))
        let u = collectUnhandled()
        let o = null
        try {
            o = await run(() => evEmit(ev, 'ev', [], { funSettle: (e) => settles.push(e.message) }))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([o.r, settles, got, u.got()], [false, ['s3'], ['s3', 'r1', 'r2'], []])
    })

    it(`列5: 非同步拒絕不中止其後之監聽器(回覆型只在同步拋錯時中止)`, async function() {
        let seq = []
        let ev = evem()
        ev.on('error', () => {})
        ev.on('ev', async() => {
            throw new Error('async gate')
        })
        ev.on('ev', () => {
            seq.push('after')
        })
        let settles = []
        let o = await run(() => evEmit(ev, 'ev', [], { funSettle: (e) => settles.push(e.message) }))
        assert.strict.deepStrictEqual([o.r, seq, settles], [true, ['after'], ['async gate']])
    })

    it(`列5: 一般thenable(非原生Promise)不呼叫其then`, async function() {
        let calls = 0
        let ev = evem()
        ev.on('ev', () => ({
            then: () => {
                calls += 1
            },
        }))
        let o = await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual([o.r, calls, o.out], [true, 0, []])
    })

    it(`列6: 給funError: 只呼叫funError(err), 不發error事件、不經診斷出口(含name為'error'、含無error監聽者、含非同步拒絕)`, async function() {
        let errs = []
        let errEv = []
        let thrown = new Error(`token=${SENT}`)
        let rec = mkRec()
        let opt = {
            funError: (e) => {
                errs.push(e)
            },
            funLog: mkFunLog(rec),
            logDetail: true,
        }
        let ev = evem()
        ev.on('error', (m) => {
            errEv.push(m)
        })
        ev.on('ev', () => {
            throw thrown
        })
        ev.on('ev', () => Promise.reject(thrown))
        let ev2 = evem() //無error監聽者
        ev2.on('ev', () => {
            throw thrown
        })
        let ev3 = evem() //name為error
        ev3.on('error', () => {
            throw thrown
        })
        let o = await run(() => [evEmit(ev, 'ev', [], opt), evEmit(ev2, 'ev', [], opt), evEmit(ev3, 'error', [], opt)])
        assert.strict.deepStrictEqual(o.r, [false, false, false])
        assert.strict.deepStrictEqual([errs.length, errs.every((e) => e === thrown), errEv, o.out, rec.calls], [4, true, [], [], []])
    })

    it(`列6: funError只讀一次; 非函數之funError視為未給(照列7、8)`, async function() {
        let reads = 0
        let seq = []
        let opt = {
            get funError() {
                reads += 1
                return reads === 1 ? () => seq.push('funError') : 'x'
            },
        }
        let ev = evem()
        ev.on('ev', boom('a'))
        ev.on('ev', boom('b'))
        await run(() => evEmit(ev, 'ev', [], opt))
        assert.strict.deepStrictEqual([reads, seq], [1, ['funError', 'funError']])
        for (let bad of ['x', 1, {}, null, true]) {
            let got = []
            let ev2 = evem()
            ev2.on('error', (m) => got.push(m.msg.message))
            ev2.on('ev', boom('z'))
            await run(() => evEmit(ev2, 'ev', [], { funError: bad }))
            assert.strict.deepStrictEqual(got, ['z'], String(bad))
        }
    })

    it(`列7: 未給funError且name非'error'且有error監聽者: error監聽者逐一呼叫(含其一拋錯), 內容為{ fun:'listener', name, msg, args }(args為原陣列)`, async function() {
        let seq = []
        let args = [{ a: 1 }]
        let thrown = new Error('t')
        let ev = evem()
        ev.on('error', boom('error listener'))
        ev.on('error', (m) => {
            seq.push([m.fun, m.name, m.msg === thrown, m.args === args])
        })
        ev.on('ev', () => {
            throw thrown
        })
        let o = await run(() => evEmit(ev, 'ev', args))
        assert.strict.deepStrictEqual(seq, [['listener', 'ev', true, true]])
        assert.strict.deepStrictEqual([o.r, o.out.map((v) => v[1])], [false, [LB2]])
    })

    it(`列7: error監聽者以once註冊者只呼叫一次即移除(同一次派發之第二個拋出值改走診斷出口)`, async function() {
        let ev = evem()
        let got = []
        ev.once('error', (m) => got.push(m.msg.message))
        ev.on('ev', boom('a'))
        ev.on('ev', boom('b'))
        let o = await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual([o.r, got, ev.listenerCount('error'), o.out], [false, ['a'], 0, [['console.error', LB, { errType: 'Error' }]]])
    })

    it(`列7: 非逐一派發者(Node EventEmitter)之error事件內容同為{ fun:'listener', name, msg, args }`, async function() {
        let ev = new NodeEventEmitter()
        let args = [1, 2]
        let got = []
        ev.on('error', (m) => got.push([m.fun, m.name, m.msg.message, m.args === args]))
        ev.on('ev', boom('x'))
        let o = await run(() => evEmit(ev, 'ev', args))
        assert.strict.deepStrictEqual([o.r, o.thrown, got, o.out], [false, null, [['listener', 'ev', 'x', true]], []])
    })

    it(`列9: 給funEmit而發error事件之回傳被拒: 走診斷出口'…reporting it also threw', 不成unhandledRejection`, async function() {
        let ev = evem()
        ev.on('error', () => {})
        let seen = []
        let u = collectUnhandled()
        let o = null
        try {
            o = await run(() => evEmit(ev, 'ev', [], {
                funEmit: (nm) => {
                    seen.push(nm)
                    if (nm === 'ev') {
                        throw new TypeError('first')
                    }
                    return Promise.reject(new RangeError('error emit rejected'))
                },
            }))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([o.r, seen, o.out, u.got()], [false, ['ev', 'error'], [['console.error', LB2, { errType: 'RangeError', origErrType: 'TypeError' }]], []])
    })

    it(`列8: 未給funError, 無error監聽者或name為'error': 診斷出口輸出固定label與安全摘要, 每個拋出值一次`, async function() {
        let ev = evem()
        ev.on('ev', boom(`token=${SENT}`))
        ev.on('ev', () => Promise.reject(new TypeError(`token=${SENT}`)))
        let o = await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual(o.out, [['console.error', LB, { errType: 'Error' }], ['console.error', LB, { errType: 'TypeError' }]])
        assert.strict.deepStrictEqual(dump(o.out).includes(SENT), false)
        let ev2 = evem()
        ev2.on('error', boom('x'))
        ev2.on('error', boom('y'))
        let o2 = await run(() => evEmit(ev2, 'error', []))
        assert.strict.deepStrictEqual(o2.out, [['console.error', LB, { errType: 'Error' }], ['console.error', LB, { errType: 'Error' }]])
    })

    it(`列9: funError自身拋錯或回傳被拒: 走診斷出口'…reporting it also threw', 不遞迴、不影響其他監聽器`, async function() {
        let errs = []
        let seq = []
        let ev = evem()
        ev.on('error', () => seq.push('error event'))
        ev.on('ev', boom('a'))
        ev.on('ev', boom('b'))
        ev.on('ev', () => seq.push('L3'))
        let u = collectUnhandled()
        let o = null
        try {
            o = await run(() => evEmit(ev, 'ev', [], {
                funError: (e) => {
                    errs.push(e.message)
                    if (e.message === 'a') {
                        throw new TypeError('funError sync')
                    }
                    return Promise.reject(new RangeError('funError async'))
                },
            }))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([o.r, o.thrown, errs, seq, u.got()], [false, null, ['a', 'b'], ['L3'], []])
        assert.strict.deepStrictEqual(o.out, [
            ['console.error', LB2, { errType: 'TypeError', origErrType: 'Error' }],
            ['console.error', LB2, { errType: 'RangeError', origErrType: 'Error' }],
        ])
    })

    it(`列9: error監聽器回傳被拒: 走診斷出口, 不遞迴`, async function() {
        let n = 0
        let ev = evem()
        ev.on('error', () => {
            n += 1
            return Promise.reject(new RangeError('error listener async'))
        })
        ev.on('ev', boom('a'))
        let u = collectUnhandled()
        let o = null
        try {
            o = await run(() => evEmit(ev, 'ev', []))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([n, o.out, u.got()], [1, [['console.error', LB2, { errType: 'RangeError', origErrType: 'Error' }]], []])
    })

    it(`列10: funSettle自身拋錯或回傳被拒: 靜默忽略, 原拋出值照列6~8通報, 不影響其他監聽器`, async function() {
        let got = []
        let ev = evem()
        ev.on('error', (m) => got.push(m.msg.message))
        ev.on('ev', boom('a'))
        let u = collectUnhandled()
        let o1 = null
        let o2 = null
        try {
            o1 = await run(() => evEmit(ev, 'ev', [], {
                funSettle: () => {
                    throw new Error('settle sync')
                },
            }))
            o2 = await run(() => evEmit(ev, 'ev', [], { funSettle: () => Promise.reject(new Error('settle async')) }))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([o1.r, o2.r, o1.out, o2.out, got, u.got()], [false, false, [], [], ['a', 'a'], []])
    })

    it(`列11: args於派發前快照, 監聽器改動原陣列不影響其後之監聽器`, async function() {
        let args = [1, 2]
        let seq = []
        let ev = evem()
        ev.on('ev', (a, b) => {
            args[0] = 'changed'
            args.push(3)
            seq.push([a, b])
        })
        ev.on('ev', (...v) => {
            seq.push(v)
        })
        await run(() => evEmit(ev, 'ev', args))
        assert.strict.deepStrictEqual(seq, [[1, 2], [1, 2]])
    })

    it(`列11: args不可迭代: 不呼叫任何監聽器、回傳false、通報一次; 回覆型另呼叫funSettle`, async function() {
        for (let bad of [5, null, {}]) {
            let seq = []
            let errs = []
            let settles = []
            let ev = evem()
            ev.on('ev', () => seq.push('x'))
            ev.on('ev', () => seq.push('y'))
            let o = await run(() => evEmit(ev, 'ev', bad, { funSettle: (e) => settles.push(e.constructor.name), funError: (e) => errs.push(e.constructor.name) }))
            assert.strict.deepStrictEqual([o.r, o.thrown, seq, errs, settles], [false, null, [], ['TypeError'], ['TypeError']], String(bad))
        }
    })

    it(`列12: 派發中以on、off改變監聽者不影響本次(同原生)`, async function() {
        let seq = []
        let ev = evem()
        let late = () => seq.push('late')
        let removed = () => seq.push('removed')
        ev.on('ev', () => {
            seq.push('first')
            ev.on('ev', late)
            ev.off('ev', removed)
        })
        ev.on('ev', removed)
        await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual(seq, ['first', 'removed'])
    })

    it(`列13: 回覆型且name為'error': 中止其餘、funSettle呼叫、依列6或列8通報、回傳false`, async function() {
        let seq = []
        let ev = evem()
        ev.on('error', () => {
            seq.push('E1')
            throw new Error('e1')
        })
        ev.on('error', () => seq.push('E2'))
        let settles = []
        let o = await run(() => evEmit(ev, 'error', [], { funSettle: (e) => settles.push(e.message) }))
        assert.strict.deepStrictEqual([o.r, seq, settles, o.out], [false, ['E1'], ['e1'], [['console.error', LB, { errType: 'Error' }]]])
        let errs = []
        let o2 = await run(() => evEmit(ev, 'error', [], { funSettle: () => {}, funError: (e) => errs.push(e.message) }))
        assert.strict.deepStrictEqual([o2.r, errs, o2.out], [false, ['e1'], []])
    })

    it(`列14: 給funEmit: 派發交給funEmit(整次try, 首個監聽器拋錯即中止), 回傳值原樣, 拋錯回false並呼叫funSettle`, async function() {
        let seq = []
        let ev = evem()
        ev.on('error', () => {})
        ev.on('ev', boom('a'))
        ev.on('ev', () => seq.push('L2'))
        let raw = ev.emit
        let settles = []
        let funEmit = (nm, ...a) => raw.call(ev, nm, ...a)
        let o = await run(() => evEmit(ev, 'ev', [], { funEmit, funSettle: (e) => settles.push(e.message) }))
        assert.strict.deepStrictEqual([o.r, seq, settles], [false, [], ['a']])
        let o2 = await run(() => evEmit(ev, 'none', [], { funEmit: () => 'raw return' }))
        assert.strict.deepStrictEqual(o2.r, 'raw return')
    })

    it(`列14: 給funEmit且funEmit回傳之原生Promise被拒: 同列6~8通報並呼叫funSettle, 回傳值原樣`, async function() {
        let settles = []
        let errs = []
        let pm = null
        let u = collectUnhandled()
        let o = null
        try {
            o = await run(() => evEmit(evem(), 'ev', [], {
                funEmit: () => {
                    pm = Promise.reject(new Error('emit rejected'))
                    return pm
                },
                funSettle: (e) => settles.push(e.message),
                funError: (e) => errs.push(e.message),
            }))
        }
        finally {
            u.stop()
        }
        assert.strict.deepStrictEqual([o.r === pm, settles, errs, u.got()], [true, ['emit rejected'], ['emit rejected'], []])
    })

    //whole, 非可逐一派發者: 首個監聽器拋錯即中止(整次try)
    let whole = async(ev) => {
        let seq = []
        ev.on('ev', boom('a'))
        ev.on('ev', () => seq.push('L2'))
        let errs = []
        let o = await run(() => evEmit(ev, 'ev', [], { funError: (e) => errs.push(e.message) }))
        return [o.r, seq, errs, o.thrown]
    }

    //each, 可逐一派發者: 其餘照呼叫
    let each = whole

    it(`列14: 實例自身覆寫emit、子類別覆寫emit、Node EventEmitter: 整次try(首個拋錯即中止)`, async function() {
        let own = evem()
        let raw = own.emit
        let ownCalls = []
        own.emit = function(...a) {
            ownCalls.push(a[0])
            return raw.apply(this, a)
        }
        class Sub extends EventEmitter {
            emit(...a) {
                return super.emit(...a)
            }
        }
        let proxied = new Proxy(evem(), {
            get(t, k) {
                if (k === 'emit') {
                    return (...a) => t.emit(...a)
                }
                return Reflect.get(t, k)
            },
        })
        for (let [label, ev] of [['own emit', own], ['subclass emit', new Sub()], ['node', new NodeEventEmitter()], ['proxy get emit', proxied]]) {
            assert.strict.deepStrictEqual(await whole(ev), [false, [], ['a'], null], label)
        }
        assert.strict.deepStrictEqual(ownCalls, ['ev'])
    })

    it(`列14: _events內容非eventemitter3結構(以函數直接存放之其他事件庫)者整次try, 不被誤判為逐一派發`, async function() {
        class Other {
            constructor() {
                this._events = {}
            }

            on(n, f) {
                this._events[n] = this._events[n] ? [].concat(this._events[n], f) : f
            }

            emit(n, ...a) {
                for (let f of [].concat(this._events[n] || [])) {
                    f.apply(this, a)
                }
                return true
            }

            removeListener() {}

            listenerCount(n) {
                return [].concat(this._events[n] || []).length
            }
        }
        //單一與多個監聽者兩種存放形狀
        let a = new Other()
        let seqA = []
        a.on('one', () => seqA.push('one'))
        let oa = await run(() => evEmit(a, 'one', []))
        assert.strict.deepStrictEqual([oa.r, seqA, oa.out], [true, ['one'], []])
        assert.strict.deepStrictEqual(await whole(new Other()), [false, [], ['a'], null])
    })

    //shaped, 以eventemitter3之方法組出直接繼承Object.prototype之原型(可略去一個方法或另加), 供逐項檢查可逐一派發之判定條件
    let shaped = (omit = '', extra = {}) => {
        let proto = {}
        for (let k of ['on', 'emit', 'removeListener', 'listenerCount']) {
            if (k !== omit) {
                proto[k] = EventEmitter.prototype[k]
            }
        }
        Object.assign(proto, extra)
        let ev = Object.create(proto)
        ev._events = {}
        ev._eventsCount = 0
        return ev
    }

    it(`列14: 原型缺removeListener、缺listenerCount、有rawListeners, 或_events非物件者整次try(四者皆具者逐一派發)`, async function() {
        assert.strict.deepStrictEqual(await each(shaped()), [false, ['L2'], ['a'], null], 'control')
        let fnStore = shaped()
        fnStore._events = function() {}
        let cases = [
            ['no removeListener', shaped('removeListener')],
            ['no listenerCount', shaped('listenerCount')],
            ['has rawListeners', shaped('', { rawListeners: () => [] })],
            ['_events is a function', fnStore],
        ]
        for (let [label, ev] of cases) {
            assert.strict.deepStrictEqual(await whole(ev), [false, [], ['a'], null], label)
        }
    })

    it(`列14: 函數型之事件物件, 或實例自身有emit屬性(即使即原型之emit)者整次try`, async function() {
        let fnEv = Object.setPrototypeOf(function() {}, EventEmitter.prototype)
        fnEv._events = {}
        fnEv._eventsCount = 0
        let own = evem()
        own.emit = EventEmitter.prototype.emit
        for (let [label, ev] of [['function', fnEv], ['own emit same as prototype', own]]) {
            assert.strict.deepStrictEqual(await whole(ev), [false, [], ['a'], null], label)
        }
    })

    it(`列14: 監聽記錄為物件而無fn函數(其他事件庫之記錄形狀)者整次try, 呼叫其自身之emit`, async function() {
        class Rec {
            constructor() {
                this._events = {}
            }

            on(n, f) {
                this._events[n] = (this._events[n] || []).concat({ handler: f })
            }

            emit(n, ...a) {
                for (let e of this._events[n] || []) {
                    e.handler.apply(this, a)
                }
                return true
            }

            removeListener() {}

            listenerCount(n) {
                return (this._events[n] || []).length
            }
        }
        assert.strict.deepStrictEqual(await whole(new Rec()), [false, [], ['a'], null])
    })

    it(`列14: 事件名無法轉為鍵(toString拋錯): 不呼叫監聽器, 通報原拋出值, 回傳false`, async function() {
        let ev = evem()
        let calls = 0
        ev.on('ev', () => {
            calls++
        })
        let errs = []
        let bad = {
            toString() {
                throw new Error('bad name')
            },
        }
        let o = await run(() => evEmit(ev, bad, [], { funError: (e) => errs.push(e.message) }))
        assert.strict.deepStrictEqual([o.r, o.thrown, calls, errs], [false, null, 0, ['bad name']])
    })

    it(`列1: 強制逐一派發(evEmitCore, 內部供fsEvem)無監聽者回傳false且不呼叫已覆寫之ev.emit`, function() {
        let ev = evem()
        let n = 0
        ev.emit = () => {
            n++
            return true
        }
        assert.strict.deepStrictEqual([evEmitCore(ev, 'ev', [], {}, true, getDiagEmit), n], [false, 0])
    })

    it(`可逐一派發之判定: 沿原型鏈至多找100層(第100層之emit仍逐一派發, 第101層走整次try)`, async function() {
        let deep = (level) => {
            let proto = EventEmitter.prototype
            for (let i = 1; i < level; i++) {
                proto = Object.create(proto)
            }
            let ev = Object.create(proto)
            ev._events = {}
            ev._eventsCount = 0
            return ev
        }
        assert.strict.deepStrictEqual(await each(deep(100)), [false, ['L2'], ['a'], null])
        assert.strict.deepStrictEqual(await whole(deep(101)), [false, [], ['a'], null])
    })

    it(`可逐一派發之判定: 監聽鍵帶前綴'~'之eventemitter3(無Object.create之舊環境)亦逐一派發`, async function() {
        let r = createRequire(import.meta.url)
        let fs = await import('fs')
        let src = fs.readFileSync(r.resolve('eventemitter3'), 'utf8')
        let load = vm.runInThisContext(`(function(module, Object){ ${src}\n return module.exports })`)
        let EEp = load({ exports: {} }, { prototype: Object.prototype }) //遮住Object.create使其走前綴模式
        assert.strict.strictEqual(EEp.prefixed, '~')
        assert.strict.deepStrictEqual(await each(new EEp()), [false, ['L2'], ['a'], null])
    })

    it(`列14: 只有emit之物件(無listenerCount): 整次try; 未給funError時通報落到'…reporting it also threw'`, async function() {
        let calls = []
        let only = {
            emit: (nm) => {
                calls.push(nm)
                throw new Error('x')
            },
        }
        let o = await run(() => evEmit(only, 'ev', []))
        assert.strict.deepStrictEqual([o.r, o.thrown, calls, o.out], [false, null, ['ev'], [['console.error', LB2, { errType: 'TypeError', origErrType: 'Error' }]]])
        let errs = []
        let o2 = await run(() => evEmit(only, 'ev', [], { funError: (e) => errs.push(e.message) }))
        assert.strict.deepStrictEqual([o2.r, errs, o2.out], [false, ['x'], []])
    })

    it(`可逐一派發之判定: 子類別(未覆寫emit)、另一份eventemitter3之實例亦逐一派發`, async function() {
        class Sub extends EventEmitter {
            extra() {}
        }
        let require = createRequire(import.meta.url)
        let fp = require.resolve('eventemitter3')
        let saved = require.cache[fp]
        delete require.cache[fp]
        let EE2
        try {
            EE2 = require('eventemitter3')
        }
        finally {
            delete require.cache[fp]
            if (saved) {
                require.cache[fp] = saved
            }
        }
        assert.strict.ok(EE2 !== EventEmitter && EE2.prototype !== EventEmitter.prototype, 'second copy must be a different class')
        for (let [label, ev] of [['plain', evem()], ['subclass', new Sub()], ['second copy', new EE2()]]) {
            assert.strict.deepStrictEqual(await each(ev), [false, ['L2'], ['a'], null], label)
        }
    })

    it(`可逐一派發之判定本身拋錯(getPrototypeOf陷阱拋錯)視為否: 不外拋, 走整次try`, async function() {
        let calls = []
        let ev = new Proxy(evem(), {
            getPrototypeOf() {
                throw new Error('trap')
            },
        })
        ev.on('ev', () => calls.push('L1'))
        let o = await run(() => evEmit(ev, 'ev', []))
        assert.strict.deepStrictEqual([o.r, o.thrown, calls], [true, null, ['L1']])
    })

    it(`原型鏈成環(getPrototypeOf回傳自身之Proxy)不掛住: 走整次try`, function() {
        this.timeout(20000)
        //於子行程限時執行: 判定若不終止即為同步無窮迴圈, 本行程內之測試逾時無法中斷
        let dir = new URL('../src/', import.meta.url).href
        let code = [
            `import evEmit from '${dir}evEmit.mjs'`,
            `import evem from '${dir}evem.mjs'`,
            `let calls = []`,
            `let raw = evem()`,
            `let ev = new Proxy(raw, { getPrototypeOf() { return ev } })`,
            `raw.on('ev', () => calls.push('L1'))`,
            `let r = evEmit(ev, 'ev', [])`,
            `process.stdout.write(JSON.stringify([r, calls]))`,
        ].join('\n')
        let o = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 10000, windowsHide: true })
        assert.strict.deepStrictEqual([o.status, o.stdout], [0, '[true,["L1"]]'])
    })

    it(`他realm(vm)之eventemitter3原型不繼承本realm之Object.prototype: 走整次try(行為同前版)`, async function() {
        let r = createRequire(import.meta.url)
        let fs = await import('fs')
        let src = fs.readFileSync(r.resolve('eventemitter3'), 'utf8')
        let ctx = vm.createContext({})
        let EE3 = vm.runInContext(`(function(){ var module = { exports: {} }; ${src}\n return module.exports })()`, ctx)
        let ev = new EE3()
        assert.strict.deepStrictEqual(await whole(ev), [false, [], ['a'], null])
    })

})


describe(`evEmit 契約(排程第1024項五點; 第1030項之回覆型邊界二點)`, function() {

    it(`契約1: funSettle可能於回覆通道已落定後才被呼叫, 須冪等(監聽者先回覆再拋錯)`, async function() {
        let state = []
        let settled = false
        let answer = (v) => {
            if (settled) {
                return
            }
            settled = true
            state.push(v)
        }
        let ev = evem()
        ev.on('error', () => {})
        ev.on('ev', (reply) => {
            reply('ok')
            throw new Error('after reply')
        })
        let o = await run(() => evEmit(ev, 'ev', [answer], { funSettle: () => answer('fail') }))
        assert.strict.deepStrictEqual([o.r, state], [false, ['ok']])
    })

    it(`契約3: 回覆型無監聽者回傳false且不呼叫funSettle(站點須自行查listenerCount)`, function() {
        let n = 0
        let ev = evem()
        let r = evEmit(ev, 'ev', [], { funSettle: () => n++ })
        assert.strict.deepStrictEqual([r, n, ev.listenerCount('ev')], [false, 0, 0])
    })

    it(`契約4: 帶pm之事件而不給funSettle時為通知型, 監聽者拋錯後其餘照呼叫(如全部失敗才回錯之站點以funError自行計數)`, async function() {
        let fails = 0
        let n = 2
        let done = null
        let ev = evem()
        ev.on('execute', boom('a'))
        ev.on('execute', () => Promise.reject(new Error('b')))
        let o = await run(() => evEmit(ev, 'execute', [], {
            funError: () => {
                fails += 1
                if (fails === n) {
                    done = 'all failed'
                }
            },
        }))
        assert.strict.deepStrictEqual([o.r, fails, done], [false, 2, 'all failed'])
    })

    it(`契約5: 給funError後evEmit不自行發任何事件; funError內自行發error事件時不帶同一funError即不遞迴`, async function() {
        let seq = []
        let ev = evem()
        ev.on('error', () => {
            seq.push('error event')
            throw new Error('error listener')
        })
        ev.on('ev', boom('a'))
        let o = await run(() => evEmit(ev, 'ev', [], {
            funError: (err) => {
                seq.push(`funError:${err.message}`)
                evEmit(ev, 'error', [err])
            },
        }))
        assert.strict.deepStrictEqual(seq, ['funError:a', 'error event'])
        assert.strict.deepStrictEqual(o.out, [['console.error', LB, { errType: 'Error' }]])
    })

    it(`監聽器回傳回覆用之Promise本身者, 其業務上之拒絕視同監聽器失敗通報(行為改變)`, async function() {
        let errs = []
        let shared = Promise.reject(new Error('business'))
        shared.catch(() => {})
        let ev = evem()
        ev.on('ev', () => shared)
        let o = await run(() => evEmit(ev, 'ev', [], { funError: (e) => errs.push(e.message) }))
        assert.strict.deepStrictEqual([o.r, errs], [true, ['business']])
    })

    it(`契約6: 監聽器以未落定之Promise回覆(pm.resolve(p))後他者同步拋錯: funSettle被呼叫但pm.reject無效, pm依p落定`, async function() {
        //JSDoc呼叫端須知6
        let pm = genPm()
        let release = null
        let p = new Promise((resolve) => {
            release = resolve
        })
        let state = 'pending'
        pm.then((v) => {
            state = `resolved ${v}`
        }, (e) => {
            state = `rejected ${e.message}`
        })
        let settles = []
        let ev = evem()
        ev.on('error', () => {})
        ev.on('ev', (q) => {
            q.resolve(p)
        })
        ev.on('ev', boom('later'))
        let o = await run(() => evEmit(ev, 'ev', [pm], {
            funSettle: (e) => {
                settles.push(e.message)
                pm.reject(e)
            },
        }))
        assert.strict.deepStrictEqual([o.r, settles, state], [false, ['later'], 'pending'])
        release('from p')
        await tick()
        assert.strict.strictEqual(state, 'resolved from p')
    })

    it(`契約7: 監聽器回傳回覆用之pm本身而pm因他者拋錯經funSettle被reject: 同一拋出值通報兩次, funSettle一次`, async function() {
        //JSDoc呼叫端須知7
        let pm = genPm()
        pm.catch(() => {})
        let err = new Error('same')
        let errs = []
        let settles = 0
        let ev = evem()
        ev.on('ev', (q) => q)
        ev.on('ev', () => {
            throw err
        })
        let o = await run(() => evEmit(ev, 'ev', [pm], {
            funSettle: (e) => {
                settles += 1
                pm.reject(e)
            },
            funError: (e) => errs.push(e),
        }))
        assert.strict.deepStrictEqual([o.r, settles, errs.length, errs.every((e) => e === err)], [false, 1, 2, true])
    })

})
