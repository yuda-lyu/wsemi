import assert from 'assert'
import vm from 'vm'
import getOptReader from '../src/getOptReader.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { revoked, boom } from './tools/hostileValues.mjs'


//getOptReader ropt.removed: 已移除或改名之鍵, 給了即拒(輸入參數之檢測機制V6; 派工ws1443)
//  規則見sgud/rule/rulebook_judge_nothrow.md R-OPT-READER-01 規則20
//  行為表之每列至少一案(以【表】標示); 未給removed之既有行為由test/getOptReader.test.mjs等既有案(全數未改)證明


let SECRET = 'SECRET-removed-value-1443'


//msgOf, 執行f並回傳其拋出之訊息(未拋錯回'(未拋錯)')
let msgOf = (f) => {
    try {
        f()
    }
    catch (err) {
        return err.message
    }
    return '(未拋錯)'
}


describe(`getOptReader ropt.removed`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    describe(`行為表: 給了即拒`, function() {

        it(`【表】該鍵給了於建立時同步拋Error('invalid opt.<key>: removed, use <說明>')`, function() {
            let err = null
            try {
                getOptReader('t', { fdTools: './bin', other: 1 }, { removed: { fdTools: 'env W_BIN_CACHE' } })
            }
            catch (e) {
                err = e
            }
            assert.ok(err instanceof Error)
            assert.strictEqual(err.message, 'invalid opt.fdTools: removed, use env W_BIN_CACHE')
        })

        it(`【表】說明為空字串者為'invalid opt.<key>: removed'`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', { k: 1 }, { removed: { k: '' } })), 'invalid opt.k: removed')
        })

        it(`【表】說明非字串者視為空字串(不拋錯, 訊息無說明)`, function() {
            for (let h of [123, null, undefined, true, {}, [], () => 'use x', Symbol('s'), 10n]) {
                assert.strictEqual(msgOf(() => getOptReader('t', { k: 1 }, { removed: { k: h } })), 'invalid opt.k: removed', String(typeof h))
            }
            //說明為存取器: 不呼叫, 視為空字串
            let n = 0
            let removed = {}
            Object.defineProperty(removed, 'k', {
                get() {
                    n++
                    return 'use y'
                },
                enumerable: true
            })
            assert.strictEqual(msgOf(() => getOptReader('t', { k: 1 }, { removed })), 'invalid opt.k: removed')
            assert.strictEqual(n, 0)
        })

        it(`【表】給了之判定: 非undefined、null者皆算給了(含false、0、空字串、NaN、物件)`, function() {
            for (let v of [false, 0, '', NaN, {}, [], () => 1, 'x', 1, true, 0n, Symbol('s')]) {
                assert.strictEqual(msgOf(() => getOptReader('t', { k: v }, { removed: { k: 'z' } })), 'invalid opt.k: removed, use z', String(typeof v))
            }
        })

        it(`【表】該鍵未給(缺、undefined、null)不拋, 讀取器照常`, function() {
            for (let opt of [{}, { k: undefined }, { k: null }, { a: 1 }, undefined, null]) {
                let rd
                assert.doesNotThrow(() => {
                    rd = getOptReader('t', opt, { removed: { k: 'z' } })
                })
                assert.strictEqual(typeof rd, 'function')
                assert.strictEqual(rd('a', 5, (v) => typeof v === 'number', 'a number'), opt && opt.a === 1 ? 1 : 5)
            }
        })

        it(`【表】讀取拋錯(存取器拋錯、Proxy之getOwnPropertyDescriptor陷阱拋錯)亦拋, 訊息不含錯誤之文字`, function() {
            let o1 = {}
            Object.defineProperty(o1, 'k', { get: boom, enumerable: true })
            assert.strictEqual(msgOf(() => getOptReader('t', o1, { removed: { k: 'z' } })), 'invalid opt.k: removed, use z')
            let o2 = new Proxy({}, { getOwnPropertyDescriptor: boom })
            assert.strictEqual(msgOf(() => getOptReader('t', o2, { removed: { k: 'z' } })), 'invalid opt.k: removed, use z')
            //不可列舉之自有存取器亦讀(同規則2: 含不可列舉)
            let o3 = {}
            Object.defineProperty(o3, 'k', { get: boom, enumerable: false })
            assert.strictEqual(msgOf(() => getOptReader('t', o3, { removed: { k: 'z' } })), 'invalid opt.k: removed, use z')
            let o4 = {}
            Object.defineProperty(o4, 'k', { value: 'v', enumerable: false })
            assert.strictEqual(msgOf(() => getOptReader('t', o4, { removed: { k: 'z' } })), 'invalid opt.k: removed, use z')
        })

        it(`【表】多個已移除之鍵同時給了, 依removed宣告之順序拋第一個(與opt之鍵序無關)`, function() {
            let removed = { b: 'use B', a: 'use A', c: 'use C' }
            assert.strictEqual(msgOf(() => getOptReader('t', { a: 1, b: 1, c: 1 }, { removed })), 'invalid opt.b: removed, use use B')
            assert.strictEqual(msgOf(() => getOptReader('t', { c: 1, a: 1 }, { removed })), 'invalid opt.a: removed, use use A')
            assert.strictEqual(msgOf(() => getOptReader('t', { c: 1 }, { removed })), 'invalid opt.c: removed, use use C')
        })

        it(`【表】opt非一般物件、不可讀: 各鍵視為未給, 不因removed拋錯(rd.opt照現行)`, function() {
            class Cls {
                constructor() {
                    this.k = 1
                }
            }
            let cases = [
                [[], 'invalid'], [Object.assign([], { k: 1 }), 'invalid'], [() => 1, 'invalid'], ['str', 'invalid'], [5, 'invalid'], [true, 'invalid'],
                [new Cls(), 'invalid'], [new Map([['k', 1]]), 'invalid'], [Object.assign(() => 1, { k: 1 }), 'invalid'],
                [revoked({}), 'unreadable'], [new Proxy({}, { getPrototypeOf: boom }), 'unreadable'],
                [undefined, 'absent'], [null, 'absent'],
            ]
            for (let [opt, st] of cases) {
                let rd
                assert.doesNotThrow(() => {
                    rd = getOptReader('t', opt, { removed: { k: 'z', length: 'z2' } })
                }, st)
                assert.strictEqual(rd.opt, st)
                assert.strictEqual(rd.status('k'), 'absent')
            }
        })

        it(`【表】已移除之鍵與known並用: opt.debug為true時先於任何警告即拋; 未給時該鍵不列為未宣告之鍵`, function() {
            //給了: 先於任何警告(含未宣告鍵之提示、其他鍵之警告)即拋
            let logs = []
            let funLog = (m) => logs.push(m)
            let msg = msgOf(() => getOptReader('t', { old: 1, extra: 1, bad: 1, debug: true, funLog }, { known: ['bad'], removed: { old: 'use opt.next' } }))
            assert.strictEqual(msg, 'invalid opt.old: removed, use use opt.next')
            assert.deepStrictEqual(logs, [])
            //未給(缺、undefined、null): 不列為未宣告; 其餘未宣告之鍵仍提示
            for (let opt of [{ extra: 1 }, { old: undefined, extra: 1 }, { old: null, extra: 1 }, { old: null, old2: undefined, extra: 1 }]) {
                parseNumOpt.resetWarned()
                logs = []
                getOptReader('t', { ...opt, a: 1, debug: true, funLog }, { known: ['a'], removed: { old: 'x', old2: 'y' } })
                assert.deepStrictEqual(logs, ['[t] invalid opt.extra: unknown option, ignored'], JSON.stringify(Object.keys(opt)))
            }
            //未並用removed者(對照): 值為undefined之鍵仍列為未宣告
            parseNumOpt.resetWarned()
            logs = []
            getOptReader('t', { old: undefined, debug: true, funLog }, { known: ['a'] })
            assert.deepStrictEqual(logs, ['[t] invalid opt.old: unknown option, ignored'])
        })

        it(`【表】removed本身非一般物件或不可讀, 或某項之說明非字串: 比照keys、known、name處置(不拋錯)`, function() {
            class Cls {
                constructor() {
                    this.k = 'z'
                }
            }
            let bad = [null, undefined, [], ['k'], 'k', 5, true, () => 1, new Cls(), new Map([['k', 'z']]), revoked({}), new Proxy({}, { ownKeys: boom }), new Proxy({}, { getPrototypeOf: boom })]
            for (let removed of bad) {
                let rd
                assert.doesNotThrow(() => {
                    rd = getOptReader('t', { k: 1 }, { removed })
                })
                assert.strictEqual(rd.status('k'), 'given')
            }
            //removed為存取器: 不呼叫
            let n = 0
            let ropt = {}
            Object.defineProperty(ropt, 'removed', {
                get() {
                    n++
                    return { k: 'z' }
                },
                enumerable: true
            })
            assert.doesNotThrow(() => getOptReader('t', { k: 1 }, ropt))
            assert.strictEqual(n, 0)
            //ropt本身非一般物件: 不讀removed
            for (let r of [Object.assign([], { removed: { k: 'z' } }), Object.assign(() => 1, { removed: { k: 'z' } }), revoked({}), null, undefined, 'removed', 5]) {
                assert.doesNotThrow(() => getOptReader('t', { k: 1 }, r))
            }
            //removed之原型鏈上之鍵、不可列舉之鍵、Symbol鍵不算
            let rm = Object.create(null)
            Object.defineProperty(rm, 'k', { value: 'z', enumerable: false })
            rm[Symbol('k')] = 'z'
            assert.doesNotThrow(() => getOptReader('t', { k: 1 }, { removed: rm }))
            //說明非字串之其他項不影響下一項
            assert.strictEqual(msgOf(() => getOptReader('t', { b: 1 }, { removed: { a: 5, b: 'use B' } })), 'invalid opt.b: removed, use use B')
        })

        it(`【表】未給removed(含undefined、null、{}、空物件之說明)行為與現行相同`, function() {
            for (let ropt of [undefined, null, {}, { removed: undefined }, { removed: null }, { removed: {} }, { keys: ['a'] }, { known: ['a'] }, { name: 'cfg' }]) {
                let rd
                assert.doesNotThrow(() => {
                    rd = getOptReader('t', { a: 1, k: 2 }, ropt)
                })
                assert.strictEqual(rd.read('a'), 1)
                assert.strictEqual(rd.status('k'), 'given')
            }
        })

    })

    describe(`規則20: 讀取與訊息`, function() {

        it(`每鍵只取一次描述子、只讀自有屬性: keys與removed並列同一鍵只讀一次; 繼承鍵不讀`, function() {
            let n = 0
            let opt = {}
            Object.defineProperty(opt, 'k', {
                get() {
                    n++
                    return undefined
                },
                enumerable: true
            })
            let rd = getOptReader('t', opt, { keys: ['k'], removed: { k: 'z' } })
            rd('k', 0, () => true, 'a thing')
            rd.read('k')
            assert.strictEqual(n, 1)
            //給了而拋: 亦只讀一次
            let n2 = 0
            let opt2 = {}
            Object.defineProperty(opt2, 'k', {
                get() {
                    n2++
                    return 1
                },
                enumerable: true
            })
            assert.strictEqual(msgOf(() => getOptReader('t', opt2, { keys: ['k'], removed: { k: 'z' } })), 'invalid opt.k: removed, use z')
            assert.strictEqual(n2, 1)
            //繼承鍵(原型被污染)不讀
            Object.prototype.k1443 = 1 // eslint-disable-line no-extend-native -- 暫時汙染原型(finally還原)驗證不讀繼承鍵
            try {
                assert.doesNotThrow(() => getOptReader('t', {}, { removed: { k1443: 'z' } }))
            }
            finally {
                delete Object.prototype.k1443
            }
        })

        it(`讀取時點: keys之各鍵、debug、funLog之後, removed之各鍵依宣告順序(未給removed者讀取順序不變)`, function() {
            let reads = []
            let p = new Proxy({ debug: true, funLog: () => {} }, {
                getOwnPropertyDescriptor(t, k) {
                    reads.push(k)
                    return Reflect.getOwnPropertyDescriptor(t, k)
                }
            })
            getOptReader('t', p, { keys: ['a', 'b'], removed: { r1: '', r2: '' } })
            assert.deepStrictEqual(reads, ['a', 'b', 'debug', 'funLog', 'r1', 'r2'])
            reads.length = 0
            getOptReader('t', p, { keys: ['a', 'b'] })
            assert.deepStrictEqual(reads, ['a', 'b', 'debug', 'funLog'])
        })

        it(`removed為debug、funLog本身: 給了即拒`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', { debug: true }, { removed: { debug: 'use funLog' } })), 'invalid opt.debug: removed, use use funLog')
        })

        it(`訊息之名稱用ropt.name(規則19)`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', { old: 1 }, { name: 'cfg.claims', removed: { old: 'cfg.claims.next' } })), 'invalid cfg.claims.old: removed, use cfg.claims.next')
            assert.strictEqual(msgOf(() => getOptReader('t', { old: 1 }, { name: '', removed: { old: '' } })), 'invalid opt.old: removed')
        })

        it(`訊息只含程式常數: 不含傳入之值與讀取拋錯之文字`, function() {
            let m1 = msgOf(() => getOptReader('t', { k: SECRET }, { removed: { k: 'z' } }))
            let o = {}
            Object.defineProperty(o, 'k', {
                get() {
                    throw new Error(SECRET)
                },
                enumerable: true
            })
            let m2 = msgOf(() => getOptReader('t', o, { removed: { k: 'z' } }))
            assert.strictEqual(m1, 'invalid opt.k: removed, use z')
            assert.strictEqual(m2, 'invalid opt.k: removed, use z')
            assert.ok(!m1.includes(SECRET) && !m2.includes(SECRET))
        })

        it(`鍵名與說明經淨化(控制字元、零寬字元換成?)與長度上限(鍵名至多64字元, 說明至多200字元)`, function() {
            let k1 = 'a\nb\u200bc\u202ed'
            let m1 = msgOf(() => getOptReader('t', { [k1]: 1 }, { removed: { [k1]: 'x\ty\u2028z\u0085w' } }))
            assert.strictEqual(m1, 'invalid opt.a?b?c?d: removed, use x?y?z?w')
            let long = 'k'.repeat(100)
            let m2 = msgOf(() => getOptReader('t', { [long]: 1 }, { removed: { [long]: 'h'.repeat(201) } }))
            assert.strictEqual(m2, `invalid opt.${'k'.repeat(64)}: removed, use ${'h'.repeat(200)}`)
            //孤立之代理碼元(含截斷而成者)
            let m3 = msgOf(() => getOptReader('t', { k: 1 }, { removed: { k: `${'a'.repeat(199)}\u{1F600}` } }))
            assert.strictEqual(m3, `invalid opt.k: removed, use ${'a'.repeat(199)}?`)
            //空字串之鍵名以?代
            assert.strictEqual(msgOf(() => getOptReader('t', { '': 1 }, { removed: { '': 'z' } })), 'invalid opt.?: removed, use z')
        })

        it(`removed之鍵至多取1024個(超過者不判定)`, function() {
            let removed = {}
            for (let i = 0; i < 1030; i++) {
                removed[`k${i}`] = ''
            }
            assert.doesNotThrow(() => getOptReader('t', { k1024: 1, k1029: 1 }, { removed }))
            assert.strictEqual(msgOf(() => getOptReader('t', { k1023: 1 }, { removed })), 'invalid opt.k1023: removed')
        })

        it(`removed為他realm之一般物件亦收; 為null原型之物件亦收`, function() {
            let rm = Object.assign(Object.create(null), { k: 'z' })
            assert.strictEqual(msgOf(() => getOptReader('t', { k: 1 }, { removed: rm })), 'invalid opt.k: removed, use z')
            let rm2 = vm.runInNewContext('({ k: "z2" })')
            assert.ok(!(rm2 instanceof Object)) //確為他realm
            assert.strictEqual(msgOf(() => getOptReader('t', { k: 1 }, { removed: rm2 })), 'invalid opt.k: removed, use z2')
        })

        it(`removed之某項之說明取不到(描述子第二次讀取為undefined): 該鍵仍列為已移除(說明為空), 其後之鍵照常讀; 只對removed自有之鍵取描述子`, function() {
            //Object.keys列舉時各鍵之描述子讀第一次(須為可列舉), readRemoved讀第二次: a之第二次回undefined(以Proxy之陷阱造成)
            let calls = []
            let rm = new Proxy({ a: 'A', b: 'B' }, {
                getOwnPropertyDescriptor(t, k) {
                    calls.push(k)
                    let n = calls.filter((x) => x === k).length
                    if (k === 'a' && n >= 2) {
                        return undefined
                    }
                    return Reflect.getOwnPropertyDescriptor(t, k)
                }
            })
            //a給了: 說明取不到而視為空字串, 仍拋(fail-closed)
            assert.strictEqual(msgOf(() => getOptReader('t', { a: 1 }, { removed: rm })), 'invalid opt.a: removed')
            //只給b: a之說明取不到不使其後之b被略過
            calls.length = 0
            assert.strictEqual(msgOf(() => getOptReader('t', { b: 1 }, { removed: rm })), 'invalid opt.b: removed, use B')
            //取描述子之鍵限於removed自有之鍵(不對其他鍵名取描述子)
            assert.ok(calls.length > 0)
            assert.ok(calls.every((k) => k === 'a' || k === 'b'), JSON.stringify(calls))
        })

        it(`拋錯後不留副作用: 其他讀取器不受影響, 去重表不被污染`, function() {
            let logs = []
            let funLog = (m) => logs.push(m)
            assert.ok(msgOf(() => getOptReader('t', { old: 1, a: 'x', debug: true, funLog }, { removed: { old: '' } })).startsWith('invalid'))
            let rd = getOptReader('t', { a: 'x', debug: true, funLog })
            rd('a', 1, (v) => typeof v === 'number', 'a number', '1')
            assert.deepStrictEqual(logs, ['[t] invalid opt.a: must be a number, using default 1'])
        })

    })

})
