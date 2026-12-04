import assert from 'assert'
import pmHook from '../src/pmHook.mjs'
import pmHookReject from '../src/pmHookReject.mjs'
import evem from '../src/evem.mjs'
import evEmit from '../src/evEmit.mjs'
import evEmitDelay from '../src/evEmitDelay.mjs'
import strTruncate from '../src/strTruncate.mjs'
import verifyValue from '../src/verifyValue.mjs'
import filepathToTree from '../src/filepathToTree.mjs'
import treeObj from '../src/treeObj.mjs'
import arrLookupByMaxmin from '../src/arrLookupByMaxmin.mjs'
import importResources from '../src/importResources.mjs'
import execCli from '../src/execCli.mjs'
import domDragPointer from '../src/domDragPointer.mjs'
import domDragBarAndScroll from '../src/domDragBarAndScroll.mjs'
import { revokedFn } from './tools/caseKit.mjs'
import { captureRethrow, collectUnhandled, settleOf } from './tools/callbackKit.mjs'


//規則見sgud/rule/rulebook.md之R-CALLBACK-01: 選填回呼之呼叫錯誤承接(第843、845項)
//  回呼回傳拒絕中之Promise不得留下未處理之拒絕; 述詞回呼回傳generator物件視為呼叫失敗; 事件監聽器內之政策回呼失敗用預設值續作並重拋


//--- 假DOM(同domDragPointer.test.mjs之模型: 只記錄監聽器並由測試派發, 冒泡至window) ---
class Ele {
    constructor(name, parent) {
        this.nodeType = 1
        this.name = name
        this.parent = parent || null
        this.hs = {}
    }

    addEventListener(type, fn) {
        if (!this.hs[type]) {
            this.hs[type] = []
        }
        this.hs[type].push(fn)
    }

    removeEventListener(type, fn) {
        if (this.hs[type]) {
            this.hs[type] = this.hs[type].filter((h) => h !== fn)
        }
    }

    contains(node) {
        let n = node
        while (n) {
            if (n === this) {
                return true
            }
            n = n.parent
        }
        return false
    }

    dispatch(type, init = {}) {
        let e = {
            type, cancelable: true, target: this, ...init, defaultPrevented: false, propagationStopped: false,
        }
        e.preventDefault = () => {
            e.defaultPrevented = true
        }
        e.stopPropagation = () => {
            e.propagationStopped = true
        }
        let node = this
        while (node !== null) {
            for (let h of (node.hs[type] || []).slice()) {
                h(e)
            }
            if (e.propagationStopped) {
                break
            }
            node = node.parent
        }
        return e
    }
}


function mkWorld() {
    let win = new Ele('window')
    let doc = new Ele('document', win)
    globalThis.window = win
    globalThis.document = doc
    return { win, doc }
}


let md = (x, y = 0) => ({ pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y })
let mm = (x, y = 0) => ({ pointerType: 'mouse', pointerId: 1, isPrimary: true, buttons: 1, clientX: x, clientY: y })
let mu = () => ({ pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0, buttons: 0, clientX: 0, clientY: 0 })
let td = (id, x, y = 0) => ({ pointerType: 'touch', pointerId: id, isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y })
let tu = (id) => ({ pointerType: 'touch', pointerId: id, isPrimary: true, button: 0, buttons: 0, clientX: 0, clientY: 0 })


describe(`R-CALLBACK-01 選填回呼之呼叫錯誤承接(第843、845項)`, function() {

    let hadWindow
    let hadDocument

    before(function() {
        hadWindow = globalThis.window
        hadDocument = globalThis.document
    })

    after(function() {
        globalThis.window = hadWindow
        globalThis.document = hadDocument
    })


    describe(`pmHook／pmHookReject: cb回傳拒絕中之Promise(規則4: 視同cb拋錯, 不留未處理之拒絕)`, function() {

        it(`before之cb回傳被reject之Promise: 以該值交afterCatch之cb並reject, 不呼叫fun, 無未處理之拒絕`, async function() {
            let boom = new Error('before boom')
            let seen = []
            let nFun = 0
            let f = pmHook(async () => {
                nFun++
                return 'ok'
            }, (m) => {
                if (m.mode === 'before') {
                    return Promise.reject(boom)
                }
                seen.push([m.mode, m.data])
            })
            let { res, unhandled } = await collectUnhandled(() => settleOf(f('a')))
            assert.strictEqual(res.state, 'rejected')
            assert.strictEqual(res.v, boom)
            assert.deepStrictEqual(seen, [['afterCatch', boom]])
            assert.strictEqual(nFun, 0)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`before之cb回傳履行之Promise: 行為保持(Promise不可迭代而以TypeError reject, 不呼叫fun)`, async function() {
            let nFun = 0
            let f = pmHook(async () => {
                nFun++
            }, (m) => (m.mode === 'before' ? Promise.resolve(['x']) : undefined))
            let { res, unhandled } = await collectUnhandled(() => settleOf(f('a')))
            assert.strictEqual(res.state, 'rejected')
            assert.ok(res.v instanceof TypeError)
            assert.strictEqual(nFun, 0)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`afterCatch之cb回傳被reject之Promise: 以該拒絕值reject(同cb拋錯), 無未處理之拒絕`, async function() {
            let boom = new Error('catch boom')
            let f = pmHook(() => Promise.reject(new Error('fun fail')), (m) => (m.mode === 'afterCatch' ? Promise.reject(boom) : undefined))
            let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
            assert.strictEqual(res.state, 'rejected')
            assert.strictEqual(res.v, boom)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`afterCatch之cb回傳{ data: 被reject之Promise }: 同樣以該拒絕值reject`, async function() {
            let boom = new Error('data boom')
            let f = pmHook(() => Promise.reject(new Error('fun fail')), (m) => (m.mode === 'afterCatch' ? { data: Promise.reject(boom) } : undefined))
            let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
            assert.strictEqual(res.v, boom)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`afterCatch之cb回傳履行之Promise: 行為保持(以該Promise物件reject)`, async function() {
            let p = Promise.resolve('x')
            let f = pmHook(() => Promise.reject(new Error('fun fail')), (m) => (m.mode === 'afterCatch' ? p : undefined))
            let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
            assert.strictEqual(res.state, 'rejected')
            assert.ok(res.v === p)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`afterThen之cb回傳被reject之Promise: 以該值reject(行為保持, 守門)`, async function() {
            let boom = new Error('then boom')
            let f = pmHook(async () => 'ok', (m) => (m.mode === 'afterThen' ? Promise.reject(boom) : undefined))
            let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
            assert.strictEqual(res.v, boom)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`cb同步拋出之Promise(永不落定或被reject)照舊以該物件reject(不採納、不懸置), 無未處理之拒絕`, async function() {
            let makers = [() => new Promise(() => {}), () => Promise.reject(new Error('inner'))]
            for (let make of makers) {
                let thrown = null //於cb內建立, 避免在尚無人承接時即被收集
                let f = pmHook(() => Promise.reject(new Error('fun fail')), (m) => {
                    if (m.mode === 'afterCatch') {
                        thrown = make()
                        throw thrown
                    }
                })
                let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
                assert.strictEqual(res.state, 'rejected')
                assert.ok(res.v === thrown)
                assert.deepStrictEqual(unhandled, [])
            }
        })

        it(`cb回傳帶真值data屬性之被reject之Promise(getData取data而捨棄該Promise): 無未處理之拒絕`, async function() {
            for (let mode of ['afterThen', 'afterCatch']) {
                let f = pmHook(() => (mode === 'afterThen' ? Promise.resolve('ok') : Promise.reject(new Error('fun fail'))), (m) => {
                    if (m.mode === mode) {
                        let p = Promise.reject(new Error(`${mode} discarded`))
                        p.data = 'picked'
                        return p
                    }
                })
                let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
                assert.strictEqual(res.v, 'picked', mode)
                assert.deepStrictEqual(unhandled, [], mode)
            }
        })

        it(`pmHookReject之cb(async)拋錯: 以該錯誤reject, 無未處理之拒絕`, async function() {
            let boom = new Error('hr boom')
            let f = pmHookReject(() => Promise.reject(new Error('fun fail')), async () => {
                throw boom
            })
            let { res, unhandled } = await collectUnhandled(() => settleOf(f()))
            assert.strictEqual(res.state, 'rejected')
            assert.strictEqual(res.v, boom)
            assert.deepStrictEqual(unhandled, [])
        })

    })


    describe(`evEmit: funSettle與funEmit回傳拒絕中之Promise(規則4)`, function() {

        let mkEv = () => {
            let ev = evem()
            ev.on('ev', () => {
                throw new Error('listener boom')
            })
            return ev
        }

        it(`funSettle為async而reject: 忽略, 無未處理之拒絕, evEmit照常回false`, async function() {
            let ev = mkEv()
            let labels = []
            let { res, unhandled } = await collectUnhandled(() => evEmit(ev, 'ev', [], {
                funSettle: async () => {
                    throw new Error('settle boom')
                },
                funLog: (label) => labels.push(label),
            }))
            assert.strictEqual(res, false)
            assert.deepStrictEqual(labels, ['[wsemi evem] listener threw'])
            assert.deepStrictEqual(unhandled, [])
        })

        it(`funEmit回傳被reject之Promise: 視同派發拋錯(funSettle收到該值、通報), 回傳值仍為該Promise, 無未處理之拒絕`, async function() {
            let ev = evem()
            let boom = new Error('emit boom')
            let settled = []
            let labels = []
            let pm = Promise.reject(boom)
            let { res, unhandled } = await collectUnhandled(() => ({
                r: evEmit(ev, 'ev', [], {
                    funEmit: () => pm,
                    funSettle: (e) => settled.push(e),
                    funLog: (label) => labels.push(label),
                }),
            }))
            assert.ok(res.r === pm)
            assert.deepStrictEqual(settled, [boom])
            assert.deepStrictEqual(labels, ['[wsemi evem] listener threw'])
            assert.deepStrictEqual(unhandled, [])
        })

        it(`funEmit通報error亦回傳被reject之Promise: 以'reporting it also threw'通報, 無未處理之拒絕`, async function() {
            let ev = evem()
            ev.on('error', () => {})
            let labels = []
            let { unhandled } = await collectUnhandled(() => ({
                r: evEmit(ev, 'ev', [], {
                    funEmit: (nm) => Promise.reject(new Error(`${nm} boom`)),
                    funLog: (label) => labels.push(label),
                }),
            }))
            assert.deepStrictEqual(labels, ['[wsemi evem] listener threw, and reporting it also threw'])
            assert.deepStrictEqual(unhandled, [])
        })

        it(`evEmitDelay(回傳值丟棄)之funEmit回傳被reject之Promise: 通報而無未處理之拒絕`, async function() {
            let ev = evem()
            let labels = []
            let { unhandled } = await collectUnhandled(() => new Promise((resolve) => {
                evEmitDelay(ev, 'ev', [], {
                    funEmit: () => Promise.reject(new Error('delay boom')),
                    funLog: (label) => {
                        labels.push(label)
                        resolve()
                    },
                })
            }))
            assert.deepStrictEqual(labels, ['[wsemi evem] listener threw'])
            assert.deepStrictEqual(unhandled, [])
        })

    })


    describe(`回傳值由函式庫自行消費者: 拒絕中之Promise不成為未處理之拒絕(規則4)`, function() {

        it(`strTruncate之funWithMsg為async而reject: 視為無附註, 回傳照常`, async function() {
            let { res, unhandled } = await collectUnhandled(() => strTruncate('abcdefghij', 3, {
                funWithMsg: async () => {
                    throw new Error('msg boom')
                },
            }))
            assert.strictEqual(res, 'abc...')
            assert.deepStrictEqual(unhandled, [])
        })

        it(`verifyValue之funCustom為async而reject: 仍以固定訊息拋錯, 無未處理之拒絕`, async function() {
            let { unhandled } = await collectUnhandled(() => {
                assert.throws(() => verifyValue('1', 'custom', {
                    funCustom: async () => {
                        throw new Error('custom boom')
                    },
                }), /^Error: invalid return\.err: must be a boolean when type is 'custom'$/)
            })
            assert.deepStrictEqual(unhandled, [])
        })

        it(`同步運算回呼為已撤銷之函數Proxy: 拋固定訊息(strTruncate視為無附註); 一般拋錯之回呼原樣外拋`, function() {
            let boom = new Error('user boom')
            let thr = () => {
                throw boom
            }
            let fps = [{ type: 'file', path: '/a/b.txt' }]
            let cases = [
                ['soryItems', (f) => filepathToTree(fps, { soryItems: f }), /^Error: invalid opt\.soryItems: must be a callable function$/],
                ['hookFun', (f) => treeObj({ a: 1 }, f), /^Error: invalid hookFun: must be a callable function$/],
                ['beforeAddResult', (f) => arrLookupByMaxmin([{ value: 1 }], [{ max: 5, min: 0 }], { beforeAddResult: f }), /^Error: invalid opt\.beforeAddResult: must be a callable function$/],
                ['funCustom', (f) => verifyValue('1', 'custom', { funCustom: f }), /^Error: invalid opt\.funCustom: must be a callable function$/],
            ]
            for (let [label, run, re] of cases) {
                assert.throws(() => run(revokedFn()), re, label)
                assert.throws(() => run(thr), (e) => e === boom, label)
            }
            assert.strictEqual(strTruncate('abcdefghij', 3, { funWithMsg: revokedFn() }), 'abc...')
            assert.throws(() => strTruncate('abcdefghij', 3, { funWithMsg: thr }), (e) => e === boom)
        })

        it(`filepathToTree之soryItems為async而reject: 本函數照常以其錯誤通道拋錯, 無未處理之拒絕`, async function() {
            let { unhandled } = await collectUnhandled(() => {
                assert.throws(() => filepathToTree([{ type: 'file', path: '/a/b.txt' }, { type: 'file', path: '/a/c.txt' }], {
                    soryItems: async () => {
                        throw new Error('sort boom')
                    },
                }), TypeError)
            })
            assert.deepStrictEqual(unhandled, [])
        })

    })


    describe(`importResources: 陣列Proxy之length(第845項②)`, function() {

        let msg = 'invalid pathItems: must be a non-empty string, an object or an array of them'
        let mkProxy = (len, arr = ['a.js', 'b.js']) => new Proxy(arr, {
            get: (t, k, r) => (k === 'length' ? len : Reflect.get(t, k, r)),
        })

        it(`length非合法陣列長度(NaN、負數、小數、字串、超界、undefined): reject固定訊息(修前當空陣列而resolve或照走訪)`, async function() {
            for (let len of [NaN, -1, 1.5, '2', 4294967296, undefined, null, Infinity]) {
                let r = await settleOf(importResources(mkProxy(len)))
                assert.strictEqual(r.state, 'rejected', `len=${String(len)}`)
                assert.strictEqual(r.v, msg, `len=${String(len)}`)
            }
        })

        it(`length少報(小於自有索引鍵所示): reject固定訊息(修前靜默略過項目)`, async function() {
            for (let len of [0, 1]) {
                let r = await settleOf(importResources(mkProxy(len)))
                assert.strictEqual(r.state, 'rejected', `len=${len}`)
                assert.strictEqual(r.v, msg, `len=${len}`)
            }
        })

        it(`真陣列(空陣列、稀疏陣列、帶非索引鍵之陣列)與透明Proxy照舊判定`, async function() {
            let r0 = await settleOf(importResources([]))
            assert.strictEqual(r0.state, 'resolved')
            let r1 = await settleOf(importResources(new Proxy([], {})))
            assert.strictEqual(r1.state, 'resolved')
            let sparse = new Array(2)
            sparse[1] = 'a.js'
            let r2 = await settleOf(importResources(sparse))
            assert.strictEqual(r2.v, 'invalid pathItems[0]: must be a non-empty string or an object')
            let extra = ['']
            extra.foo = 1
            extra['01'] = 1
            extra[4294967295] = 1 //2^32-1以上之鍵為一般屬性, 不影響length
            extra['9999999999'] = 1
            let r3 = await settleOf(importResources(extra))
            assert.strictEqual(r3.v, 'invalid pathItems[0]: must be a non-empty string or an object')
        })

        it(`pathItem.func回傳generator物件(async function*、function*): 立即以固定訊息reject, 不輪詢至逾次, 路徑可重新載入`, async function() {
            let hadDoc = globalThis.document
            let loads = []
            globalThis.document = {
                createElement: () => ({
                    setAttribute() {},
                    addEventListener(type, fn) {
                        if (type === 'load') {
                            loads.push(fn)
                        }
                    },
                }),
                getElementsByTagName: () => [{ appendChild: () => setImmediate(() => loads.shift()()) }],
            }
            try {
                let n = 0
                for (let func of [async function* () {
                    n++
                }, function* () {
                    n++
                }]) {
                    let r = await settleOf(importResources({ path: 'gen-func.js', func }))
                    assert.strictEqual(r.state, 'rejected')
                    assert.strictEqual(String(r.v), 'Error: invalid pathItems.func: must not return a generator object')
                }
                assert.strictEqual(n, 0)
            }
            finally {
                globalThis.document = hadDoc
            }
        })

    })


    describe(`execCli之validate回傳generator物件(規則5)`, function() {

        let run = (validate) => execCli(process.execPath, ['-e', 'process.stdout.write("x")'], { validate, timeoutMs: 20000 })

        it(`async function*與function*之回傳(本體未執行)視同驗證失敗`, async function() {
            let n = 0
            let agen = async function* () {
                n++
            }
            let gen = function* () {
                n++
            }
            for (let v of [agen, gen]) {
                let r = await run(v)
                assert.strictEqual(r.ok, false)
                assert.strictEqual(r.error, 'OUTPUT_VALIDATION_FAILED')
                assert.ok(r.stderr.startsWith('invalid opt.validate: must not return a generator object'), r.stderr)
            }
            assert.strictEqual(n, 0)
        })

        it(`一般函數之布林與Promise回傳照舊判定(守門)`, async function() {
            assert.strictEqual((await run((s) => s === 'x')).ok, true)
            assert.strictEqual((await run(async (s) => s === 'x')).ok, true)
            assert.strictEqual((await run(() => 1)).ok, true)
            assert.strictEqual((await run(() => false)).ok, false)
        })

    })


    describe(`domDragPointer之政策回呼(規則3、5)`, function() {

        let mk = (opt) => {
            let { doc, win } = mkWorld()
            let ele = new Ele('ele', doc)
            let dp = domDragPointer(ele, opt)
            let seq = []
            dp.on('press', () => seq.push('press'))
            dp.on('free', () => seq.push('free'))
            return { ele, doc, win, seq }
        }

        it(`canPress回傳generator物件(async function*、function*): 不上鎖且拋固定訊息`, function() {
            for (let v of [async function* () {}, function* () {}]) {
                let t = mk({ canPress: v })
                assert.throws(() => t.ele.dispatch('pointerdown', md(10)), /^Error: invalid opt\.canPress: must not return a generator object$/)
                t.win.dispatch('pointerup', mu())
                assert.deepStrictEqual(t.seq, [])
            }
        })

        it(`canPress拋錯(含已撤銷之函數Proxy): 沿用既有契約, 外拋且不上鎖(守門)`, function() {
            let t = mk({ canPress: revokedFn() })
            assert.throws(() => t.ele.dispatch('pointerdown', md(10)), TypeError)
            t.win.dispatch('pointerup', mu())
            assert.deepStrictEqual(t.seq, [])
        })

        let cases = [
            ['拋錯之函數', () => {
                throw new Error('cancel boom')
            }, /^Error: cancel boom$/],
            ['已撤銷之函數Proxy', revokedFn(), /^TypeError/],
            ['async function*', async function* () {}, /^Error: invalid opt\.cancelTouchMove: must not return a generator object$/],
            ['function*', function* () {}, /^Error: invalid opt\.cancelTouchMove: must not return a generator object$/],
        ]
        for (let [label, fn, reErr] of cases) {
            it(`cancelTouchMove為${label}: 依預設值取消touchmove, 不外拋至監聽器, 錯誤以微任務重拋`, function() {
                let t = mk({ cancelTouchMove: fn })
                t.ele.dispatch('pointerdown', td(2, 10))
                let cap = captureRethrow()
                let e
                try {
                    e = t.ele.dispatch('touchmove', {})
                }
                finally {
                    cap.restore()
                }
                let errs = cap.errors()
                assert.strictEqual(e.defaultPrevented, true)
                assert.strictEqual(errs.length, 1)
                assert.ok(reErr.test(String(errs[0])), String(errs[0]))
                t.win.dispatch('pointerup', tu(2))
                assert.deepStrictEqual(t.seq, ['press', 'free'])
            })
        }

        it(`canPress、cancelTouchMove為async而reject: 判定照舊(Promise為真值), 拒絕以微任務重拋, 無未處理之拒絕`, async function() {
            let boomP = new Error('canPress async boom')
            let boomC = new Error('cancel async boom')
            let t = mk({
                canPress: async () => {
                    throw boomP
                },
                cancelTouchMove: async () => {
                    throw boomC
                },
            })
            let cap = captureRethrow()
            let e
            let res
            try {
                res = await collectUnhandled(async () => {
                    t.ele.dispatch('pointerdown', td(2, 10))
                    e = t.ele.dispatch('touchmove', {})
                })
            }
            finally {
                cap.restore()
            }
            assert.strictEqual(e.defaultPrevented, true)
            assert.deepStrictEqual(t.seq, ['press'])
            assert.deepStrictEqual(res.unhandled, [])
            assert.deepStrictEqual(cap.errors(), [boomP, boomC])
        })

        it(`無queueMicrotask之環境以setTimeout重拋`, function() {
            let ori = globalThis.queueMicrotask
            let oriTimeout = globalThis.setTimeout
            let funs = []
            let t = mk({
                cancelTouchMove: () => {
                    throw new Error('no qm')
                },
            })
            t.ele.dispatch('pointerdown', td(2, 10))
            globalThis.queueMicrotask = undefined
            globalThis.setTimeout = (f) => funs.push(f)
            let e
            try {
                e = t.ele.dispatch('touchmove', {})
            }
            finally {
                globalThis.queueMicrotask = ori
                globalThis.setTimeout = oriTimeout
            }
            assert.strictEqual(e.defaultPrevented, true)
            assert.strictEqual(funs.length, 1)
            assert.throws(funs[0], /^Error: no qm$/)
        })

        it(`cancelTouchMove回傳false或真值之一般函數照舊(守門), 不重拋`, function() {
            for (let [ret, exp] of [[false, false], [true, true], [1, true], [0, false]]) {
                let t = mk({ cancelTouchMove: () => ret })
                t.ele.dispatch('pointerdown', td(2, 10))
                let cap = captureRethrow()
                let e
                try {
                    e = t.ele.dispatch('touchmove', {})
                }
                finally {
                    cap.restore()
                }
                assert.strictEqual(e.defaultPrevented, exp, `ret=${ret}`)
                assert.strictEqual(cap.errors().length, 0)
            }
        })

    })


    describe(`domDragBarAndScroll之比例回調(規則3、5)`, function() {

        let mk = (opt) => {
            let { doc } = mkWorld()
            let panel = new Ele('panel', doc)
            let bar = new Ele('bar', panel)
            let das = domDragBarAndScroll(panel, bar, opt)
            let seq = []
            das.on('pressBar', (m) => seq.push(['press', m.clientY, m.clientX]))
            das.on('dragBar', (m) => seq.push(['drag', m.clientY, m.clientX]))
            das.on('freeBar', () => seq.push(['free']))
            return { panel, bar, seq, win: globalThis.window }
        }

        let swipe = (t) => {
            let cap = captureRethrow()
            try {
                t.panel.dispatch('pointerdown', td(1, 10, 20))
                t.win.dispatch('pointermove', { ...td(1, 30, 40) })
                t.win.dispatch('pointerup', tu(1))
            }
            finally {
                cap.restore()
            }
            return cap.errors()
        }

        let bad = [
            ['拋錯之函數', () => {
                throw new Error('ratio boom')
            }, /^Error: ratio boom$/],
            ['已撤銷之函數Proxy', revokedFn(), /^TypeError/],
            ['async function*', async function* () {}, /^Error: invalid opt\.get\w+Ratio: must not return a generator object$/],
            ['function*', function* () {}, /^Error: invalid opt\.get\w+Ratio: must not return a generator object$/],
        ]
        for (let [label, fn, reErr] of bad) {
            it(`getHeighRatio為${label}: 該次以比例1計算, pressBar與freeBar仍成對, 錯誤以微任務重拋`, function() {
                let t = mk({ getHeighRatio: fn, getWidthRatio: () => 2 })
                let errs = swipe(t)
                assert.deepStrictEqual(t.seq, [['press', -20, -20], ['drag', -40, -60], ['free']])
                assert.strictEqual(errs.length, 2)
                for (let err of errs) {
                    assert.ok(reErr.test(String(err)), String(err))
                }
            })
            it(`getWidthRatio為${label}: 同上(寬度軸)`, function() {
                let t = mk({ getHeighRatio: () => 2, getWidthRatio: fn })
                let errs = swipe(t)
                assert.deepStrictEqual(t.seq, [['press', -40, -10], ['drag', -80, -30], ['free']])
                assert.strictEqual(errs.length, 2)
                for (let err of errs) {
                    assert.ok(reErr.test(String(err)), String(err))
                }
            })
        }

        it(`比例回調為async(回傳Promise非數值): 以1計而非NaN, 其拒絕以微任務重拋, 無未處理之拒絕`, async function() {
            let boom = new Error('ratio async boom')
            let t = mk({
                getHeighRatio: async () => {
                    throw boom
                },
                getWidthRatio: async () => 3,
            })
            let cap = captureRethrow()
            let res
            try {
                res = await collectUnhandled(async () => {
                    t.panel.dispatch('pointerdown', td(1, 10, 20))
                    t.win.dispatch('pointerup', tu(1))
                })
            }
            finally {
                cap.restore()
            }
            assert.deepStrictEqual(t.seq, [['press', -20, -10], ['free']])
            assert.deepStrictEqual(res.unhandled, [])
            assert.deepStrictEqual(cap.errors(), [boom])
        })

        it(`一般比例函數照舊(守門), 不重拋`, function() {
            let t = mk({ getHeighRatio: () => 0.5, getWidthRatio: () => '3' })
            let errs = swipe(t)
            assert.deepStrictEqual(t.seq, [['press', -10, -30], ['drag', -20, -90], ['free']])
            assert.strictEqual(errs.length, 0)
        })

    })

})
