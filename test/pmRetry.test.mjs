import assert from 'assert'
import { mock } from 'node:test'
import pmRetry from '../src/pmRetry.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { nonFunValues } from './tools/caseKit.mjs'


//規格(JSDoc): fun(n)之結果(回傳/resolve與拋錯/rejected)交shouldRetry(r, n)判定, r為{ status, value | reason }; 恰為true才重試; 僅在尚有剩餘次數時呼叫;
//  預設maxAttempts=3、shouldRetry只在rejected時、退避min(1000*n, 15000); 最後一次結果原樣resolve/reject; onTrace事件'attempt'、'result'、'wait'、'settle'

//tickOnce, 讓微任務與setImmediate跑一輪(假時鐘只換setTimeout)
let tickOnce = () => new Promise((resolve) => setImmediate(resolve))

//until, 以事件(而非時間)同步: 最多2000輪setImmediate, 逾即失敗
let until = async (cond) => {
    for (let i = 0; i < 2000; i++) {
        if (cond()) {
            return
        }
        await tickOnce()
    }
    assert.fail('event not reached')
}

//rec, 事件收集器
let rec = () => {
    let list = []
    return {
        list,
        on: (e) => list.push(e),
        of: (type) => list.filter((e) => e.type === type),
    }
}

//failTimes, 前k次拋err_i, 之後回'ok'
let failTimes = (k) => {
    let calls = []
    let errs = []
    let fun = async (n) => {
        calls.push(n)
        if (calls.length <= k) {
            let e = new Error(`e${calls.length}`)
            errs.push(e)
            throw e
        }
        return `ok${n}`
    }
    return { calls, errs, fun }
}


describe(`pmRetry`, function() {

    describe(`預設行為與次數`, function() {

        it(`should resolve the first value without retrying`, async function() {
            let ev = rec()
            let seen = []
            let r = await pmRetry((n) => {
                seen.push(n)
                return { v: 1 }
            }, { onTrace: ev.on })
            assert.strict.deepStrictEqual(r, { v: 1 })
            assert.strict.deepStrictEqual(seen, [1])
            assert.strict.deepStrictEqual(ev.of('wait'), [])
            assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 1, ok: true, by: 'stop' }])
        })

        it(`should retry only rejected attempts by default, wait 1000 then 2000 ms, and resolve`, async function() {
            let { calls, fun } = failTimes(2)
            let ev = rec()
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                let pm = pmRetry(fun, { onTrace: ev.on })
                await until(() => ev.of('wait').length === 1)
                assert.strict.deepStrictEqual(ev.of('wait')[0], { type: 'wait', n: 1, ms: 1000 })
                mock.timers.tick(999)
                await tickOnce()
                await tickOnce()
                assert.strict.deepStrictEqual(calls, [1]) //未到1000ms不得再試
                mock.timers.tick(1)
                await until(() => ev.of('wait').length === 2)
                assert.strict.deepStrictEqual(calls, [1, 2])
                assert.strict.deepStrictEqual(ev.of('wait')[1], { type: 'wait', n: 2, ms: 2000 })
                mock.timers.tick(1999)
                await tickOnce()
                await tickOnce()
                assert.strict.deepStrictEqual(calls, [1, 2])
                mock.timers.tick(1)
                assert.strict.strictEqual(await pm, 'ok3')
                assert.strict.deepStrictEqual(calls, [1, 2, 3])
                assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 3, ok: true, by: 'max' }])
            }
            finally {
                mock.timers.reset()
            }
        })

        it(`should cap the default back-off at 15000 ms`, async function() {
            let ev = rec()
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                let pm = pmRetry(() => {
                    throw new Error('x')
                }, { maxAttempts: 18, onTrace: ev.on })
                pm.catch(() => {})
                for (let k = 1; k <= 17; k++) {
                    await until(() => ev.of('wait').length === k)
                    mock.timers.tick(ev.of('wait')[k - 1].ms)
                }
                await assert.rejects(pm, /x/)
                let ms = ev.of('wait').map((e) => e.ms)
                assert.strict.deepStrictEqual(ms, [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000, 14000, 15000, 15000, 15000])
            }
            finally {
                mock.timers.reset()
            }
        })

        it(`should reject with the very reason of the last attempt after maxAttempts, without waiting after it`, async function() {
            let { calls, errs, fun } = failTimes(10)
            let ev = rec()
            let err = null
            await pmRetry(fun, { delayMs: 0, onTrace: ev.on }).catch((e) => {
                err = e
            })
            assert.strict.deepStrictEqual(calls, [1, 2, 3])
            assert.strict.strictEqual(err, errs[2])
            assert.strict.strictEqual(ev.of('wait').length, 2)
            assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 3, ok: false, by: 'max' }])
        })

        it(`should pass the attempt number from 1 and treat a synchronous throw as a rejected attempt`, async function() {
            let seen = []
            let r = await pmRetry((n) => {
                seen.push(n)
                if (n === 1) {
                    throw new Error('sync')
                }
                return n
            }, { delayMs: 0 })
            assert.strict.strictEqual(r, 2)
            assert.strict.deepStrictEqual(seen, [1, 2])
        })

        it(`should not rewrite reasons of any kind (undefined, string, object)`, async function() {
            for (let reason of [undefined, 'plain string', 0, { a: 1 }]) {
                let got = 'not-set'
                await pmRetry(() => Promise.reject(reason), { maxAttempts: 2, delayMs: 0 }).catch((e) => {
                    got = e
                })
                assert.strict.strictEqual(got, reason)
            }
        })

    })

    describe(`maxAttempts之邊界與非預期值`, function() {

        let countAttempts = async (opt) => {
            let n = 0
            await pmRetry(() => {
                n++
                throw new Error('x')
            }, { delayMs: 0, ...opt }).catch(() => {})
            return n
        }

        it(`should run exactly maxAttempts times (1, 2, 5, numeric string)`, async function() {
            let got = []
            for (let m of [1, 2, 5, '4', ' 2 ']) {
                got.push(await countAttempts({ maxAttempts: m }))
            }
            assert.strict.deepStrictEqual(got, [1, 2, 5, 4, 2])
        })

        it(`should use the default 3 for an invalid maxAttempts (never unlimited)`, async function() {
            for (let m of [0, -1, 1.5, Infinity, NaN, 'abc', '0x10', null, undefined, true, [5], {}, Object(5)]) {
                assert.strict.strictEqual(await countAttempts({ maxAttempts: m }), 3)
            }
        })

        it(`should not call shouldRetry when maxAttempts is 1`, async function() {
            let asked = 0
            await pmRetry(() => Promise.reject(new Error('x')), {
                maxAttempts: 1,
                shouldRetry: () => {
                    asked++
                    return true
                },
            }).catch(() => {})
            assert.strict.strictEqual(asked, 0)
        })

        it(`should call shouldRetry only while attempts remain`, async function() {
            let asked = []
            await pmRetry(() => Promise.reject(new Error('x')), {
                maxAttempts: 3,
                delayMs: 0,
                shouldRetry: (r, n) => {
                    asked.push(n)
                    return true
                },
            }).catch(() => {})
            assert.strict.deepStrictEqual(asked, [1, 2])
        })

    })

    describe(`delayMs`, function() {

        //waitsOf, 以delayMs跑3次全敗, 回wait事件之ms(假時鐘推進)
        let waitsOf = async (delayMs, maxAttempts = 3) => {
            let ev = rec()
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                let pm = pmRetry(() => Promise.reject(new Error('x')), { maxAttempts, delayMs, onTrace: ev.on })
                pm.catch(() => {})
                for (let k = 1; k < maxAttempts; k++) {
                    await until(() => ev.of('wait').length === k)
                    mock.timers.tick(Math.ceil(ev.of('wait')[k - 1].ms))
                }
                await pm.catch(() => {})
                return ev.of('wait').map((e) => e.ms)
            }
            finally {
                mock.timers.reset()
            }
        }

        it(`should wait a constant number of milliseconds (number or numeric string, 0 allowed)`, async function() {
            assert.strict.deepStrictEqual(await waitsOf(250), [250, 250])
            assert.strict.deepStrictEqual(await waitsOf('300'), [300, 300])
            assert.strict.deepStrictEqual(await waitsOf(0), [0, 0])
            assert.strict.deepStrictEqual(await waitsOf(2147483647), [2147483647, 2147483647])
        })

        it(`should call a function with the number of attempts made`, async function() {
            let seen = []
            let got = await waitsOf((n) => {
                seen.push(n)
                return n * 7
            }, 4)
            assert.strict.deepStrictEqual(seen, [1, 2, 3])
            assert.strict.deepStrictEqual(got, [7, 14, 21])
        })

        it(`should fall back to the default back-off for an invalid delayMs option`, async function() {
            for (let v of [-5, NaN, Infinity, 2147483648, 'abc', {}, true, []]) {
                assert.strict.deepStrictEqual(await waitsOf(v), [1000, 2000])
            }
        })

        it(`should fall back to the default back-off when the function returns an invalid value, without unhandled rejections`, async function() {
            let got = []
            let onRej = (e) => got.push(e)
            process.on('unhandledRejection', onRej)
            try {
                for (let v of [-1, NaN, Infinity, 2147483648, 'x', undefined, null, Promise.resolve(-3), (function* () {}())]) {
                    assert.strict.deepStrictEqual(await waitsOf(() => v), [1000, 2000])
                }
                await tickOnce()
                await tickOnce()
                assert.strict.deepStrictEqual(got, [])
            }
            finally {
                process.off('unhandledRejection', onRej)
            }
        })

        it(`should wait for an async delayMs and use the milliseconds it resolves`, async function() {
            assert.strict.deepStrictEqual(await waitsOf(async (n) => n * 11), [11, 22])
        })

        it(`should stop and reject with the reason of a rejected delayMs`, async function() {
            let got = []
            let onRej = (e) => got.push(e)
            process.on('unhandledRejection', onRej)
            try {
                let boom = new Error('delay rejected')
                let ev = rec()
                let n = 0
                let err = null
                await pmRetry(() => {
                    n++
                    throw new Error('x')
                }, { delayMs: () => Promise.reject(boom), onTrace: ev.on }).catch((e) => {
                    err = e
                })
                assert.strict.strictEqual(err, boom)
                assert.strict.strictEqual(n, 1)
                assert.strict.deepStrictEqual(ev.of('wait'), [])
                assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 1, ok: false, by: 'error' }])
                await tickOnce()
                await tickOnce()
                assert.strict.deepStrictEqual(got, [])
            }
            finally {
                process.off('unhandledRejection', onRej)
            }
        })

        it(`should still settle exactly once when the wait itself fails`, async function() {
            let orig = globalThis.setTimeout
            let ev = rec()
            let boom = new Error('no timers')
            let err = null
            try {
                await pmRetry(() => Promise.reject(new Error('x')), {
                    delayMs: 5,
                    onRetry: () => {
                        globalThis.setTimeout = () => {
                            throw boom
                        }
                    },
                    onTrace: ev.on,
                }).catch((e) => {
                    err = e
                })
            }
            finally {
                globalThis.setTimeout = orig
            }
            assert.strict.strictEqual(err, boom)
            assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 1, ok: false, by: 'error' }])
        })

        it(`should warn once with debug when the function returns an invalid value`, async function() {
            getOptReader.resetWarned()
            let msgs = []
            await pmRetry(() => Promise.reject(new Error('x')), { maxAttempts: 3, delayMs: () => 'x', debug: true, funLog: (m) => msgs.push(m), onTrace: () => {}, shouldRetry: (r, n) => n < 2 }).catch(() => {})
            assert.strict.deepStrictEqual(msgs, ['[wsemi pmRetry] invalid opt.delayMs: must be a function returning milliseconds from 0 to 2147483647, using default min(1000 * n, 15000)'])
        })

        it(`should stop and reject with the error thrown by delayMs`, async function() {
            let boom = new Error('delay boom')
            let ev = rec()
            let n = 0
            let err = null
            await pmRetry(() => {
                n++
                throw new Error('x')
            }, {
                delayMs: () => {
                    throw boom
                },
                onTrace: ev.on,
            }).catch((e) => {
                err = e
            })
            assert.strict.strictEqual(err, boom)
            assert.strict.strictEqual(n, 1)
            assert.strict.deepStrictEqual(ev.of('wait'), [])
            assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 1, ok: false, by: 'error' }])
        })

        it(`should reject with a fixed message when delayMs is a revoked function proxy`, async function() {
            let p = Proxy.revocable(() => 1, {})
            p.revoke()
            await assert.rejects(pmRetry(() => Promise.reject(new Error('x')), { delayMs: p.proxy }), { message: 'invalid opt.delayMs: must be a callable function' })
        })

    })

    describe(`shouldRetry`, function() {

        it(`should receive the settled result shape and retry on fulfilled values`, async function() {
            let seen = []
            let v = await pmRetry(async (n) => {
                if (n === 2) {
                    throw new Error('bad2')
                }
                return { ok: n >= 3, n }
            }, {
                maxAttempts: 5,
                delayMs: 0,
                shouldRetry: (r, n) => {
                    seen.push([n, r.status, r.status === 'fulfilled' ? r.value.n : r.reason.message, Object.keys(r).sort()])
                    return r.status === 'rejected' || !r.value.ok
                },
            })
            assert.strict.deepStrictEqual(v, { ok: true, n: 3 })
            assert.strict.deepStrictEqual(seen, [
                [1, 'fulfilled', 1, ['status', 'value']],
                [2, 'rejected', 'bad2', ['reason', 'status']],
                [3, 'fulfilled', 3, ['status', 'value']],
            ])
        })

        it(`should resolve the last fulfilled value when attempts run out`, async function() {
            let ev = rec()
            let v = await pmRetry(async (n) => ({ ok: false, n }), { maxAttempts: 2, delayMs: 0, shouldRetry: () => true, onTrace: ev.on })
            assert.strict.deepStrictEqual(v, { ok: false, n: 2 })
            assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 2, ok: true, by: 'max' }])
        })

        it(`should retry only when the answer is exactly true (sync or resolved)`, async function() {
            let run = async (answer) => {
                let n = 0
                await pmRetry(() => {
                    n++
                    throw new Error('x')
                }, { delayMs: 0, shouldRetry: () => answer }).catch(() => {})
                return n
            }
            for (let a of [false, undefined, null, 0, 1, 'true', {}, [], Promise.resolve(false), Promise.resolve(1)]) {
                assert.strict.strictEqual(await run(a), 1)
            }
            assert.strict.strictEqual(await run(true), 3)
            assert.strict.strictEqual(await run(Promise.resolve(true)), 3)
        })

        it(`should wait for an async predicate before the next attempt`, async function() {
            let order = []
            await pmRetry((n) => {
                order.push(`attempt${n}`)
                throw new Error('x')
            }, {
                maxAttempts: 2,
                delayMs: 0,
                shouldRetry: async () => {
                    await tickOnce()
                    order.push('predicate-done')
                    return true
                },
            }).catch(() => {})
            assert.strict.deepStrictEqual(order, ['attempt1', 'predicate-done', 'attempt2'])
        })

        it(`should stop and reject with the error thrown or rejected by the predicate`, async function() {
            for (let make of [
                (e) => () => {
                    throw e
                },
                (e) => async () => {
                    throw e
                },
            ]) {
                let boom = new Error('predicate boom')
                let ev = rec()
                let n = 0
                let err = null
                await pmRetry(() => {
                    n++
                    throw new Error('x')
                }, { delayMs: 0, shouldRetry: make(boom), onTrace: ev.on }).catch((e) => {
                    err = e
                })
                assert.strict.strictEqual(err, boom)
                assert.strict.strictEqual(n, 1)
                assert.strict.deepStrictEqual(ev.of('settle'), [{ type: 'settle', n: 1, ok: false, by: 'error' }])
            }
        })

        it(`should reject with a fixed message when the predicate returns a generator object`, async function() {
            for (let fun of [
                function* () {},
                async function* () {},
            ]) {
                let n = 0
                await assert.rejects(pmRetry(() => {
                    n++
                    throw new Error('x')
                }, { delayMs: 0, shouldRetry: fun }), { message: 'invalid opt.shouldRetry: must not return a generator object' })
                assert.strict.strictEqual(n, 1)
            }
        })

        it(`should reject with a fixed message when the predicate is a revoked function proxy`, async function() {
            let p = Proxy.revocable(() => true, {})
            p.revoke()
            await assert.rejects(pmRetry(() => Promise.reject(new Error('x')), { delayMs: 0, shouldRetry: p.proxy }), { message: 'invalid opt.shouldRetry: must be a callable function' })
        })

        it(`should use the default predicate when shouldRetry is not a function`, async function() {
            for (let v of [false, true, 'x', 5, {}, null]) {
                let n = 0
                await pmRetry(() => {
                    n++
                    return 'fine'
                }, { delayMs: 0, shouldRetry: v })
                assert.strict.strictEqual(n, 1) //預設不重試fulfilled(即使給true)
            }
        })

        it(`should not let the predicate change what pmRetry returns or what onRetry sees`, async function() {
            let seenByRetry = []
            let v = await pmRetry(async (n) => `v${n}`, {
                maxAttempts: 2,
                delayMs: 0,
                shouldRetry: (r) => {
                    r.value = 'changed'
                    r.status = 'rejected'
                    return true
                },
                onRetry: (r) => seenByRetry.push([r.status, r.value]),
            })
            assert.strict.strictEqual(v, 'v2')
            assert.strict.deepStrictEqual(seenByRetry, [['fulfilled', 'v1']])
        })

    })

    describe(`onRetry`, function() {

        it(`should be called before each wait with (r, n, ms)`, async function() {
            let order = []
            let ev = rec()
            await pmRetry(async (n) => {
                order.push(`attempt${n}`)
                throw new Error(`e${n}`)
            }, {
                maxAttempts: 3,
                delayMs: (n) => n,
                onRetry: (r, n, ms) => order.push(`retry:${n}:${ms}:${r.status}:${r.reason.message}`),
                onTrace: (e) => {
                    ev.on(e)
                    if (e.type === 'wait') {
                        order.push(`wait${e.n}`)
                    }
                },
            }).catch(() => {})
            assert.strict.deepStrictEqual(order, ['attempt1', 'retry:1:1:rejected:e1', 'wait1', 'attempt2', 'retry:2:2:rejected:e2', 'wait2', 'attempt3'])
        })

        it(`should ignore errors and rejections of onRetry`, async function() {
            let got = []
            let onRej = (e) => got.push(e)
            process.on('unhandledRejection', onRej)
            try {
                let r1 = await pmRetry((n) => (n < 2 ? Promise.reject(new Error('x')) : 'a'), {
                    delayMs: 0,
                    onRetry: () => {
                        throw new Error('onRetry boom')
                    },
                })
                let r2 = await pmRetry((n) => (n < 2 ? Promise.reject(new Error('x')) : 'b'), {
                    delayMs: 0,
                    onRetry: async () => {
                        throw new Error('onRetry rejected')
                    }
                })
                await tickOnce()
                await tickOnce()
                assert.strict.deepStrictEqual([r1, r2], ['a', 'b'])
                assert.strict.deepStrictEqual(got, [])
            }
            finally {
                process.off('unhandledRejection', onRej)
            }
        })

        it(`should not wait for onRetry`, async function() {
            let r = await pmRetry((n) => (n < 2 ? Promise.reject(new Error('x')) : 'a'), { delayMs: 0, onRetry: () => new Promise(() => {}) })
            assert.strict.strictEqual(r, 'a')
        })

    })

    describe(`onTrace與輸入檢核`, function() {

        it(`should emit attempt, result, wait and settle in order, frozen`, async function() {
            let ev = rec()
            await pmRetry((n) => (n < 2 ? Promise.reject(new Error('x')) : 'a'), { delayMs: 3, onTrace: ev.on })
            assert.strict.deepStrictEqual(ev.list, [
                { type: 'attempt', n: 1 },
                { type: 'result', n: 1, ok: false },
                { type: 'wait', n: 1, ms: 3 },
                { type: 'attempt', n: 2 },
                { type: 'result', n: 2, ok: true },
                { type: 'settle', n: 2, ok: true, by: 'stop' },
            ])
            assert.ok(ev.list.every((e) => Object.isFrozen(e)))
        })

        it(`should keep working when onTrace throws`, async function() {
            let r = await pmRetry(() => 'a', {
                onTrace: () => {
                    throw new Error('trace boom')
                },
            })
            assert.strict.strictEqual(r, 'a')
        })

        it(`should reject a fixed string for a non-function fun without calling anything`, async function() {
            for (let [, v] of nonFunValues()) {
                let ev = rec()
                let asked = 0
                let got = null
                await pmRetry(v, {
                    onTrace: ev.on,
                    shouldRetry: () => {
                        asked++
                        return true
                    }
                }).catch((e) => {
                    got = e
                })
                assert.strict.strictEqual(got, 'invalid fun: must be a function')
                assert.strict.strictEqual(asked, 0)
                assert.strict.deepStrictEqual(ev.list, [{ type: 'settle', n: 0, ok: false, by: 'invalid' }])
            }
        })

        it(`should use defaults for an unreadable or non-plain opt`, async function() {
            class A {}
            let a = new A()
            a.maxAttempts = 1
            let p = Proxy.revocable({}, {})
            p.revoke()
            let getterThrows = {}
            Object.defineProperty(getterThrows, 'maxAttempts', {
                enumerable: true,
                get: () => {
                    throw new Error('getter')
                }
            })
            for (let opt of [null, undefined, 5, 'x', [], a, p.proxy, getterThrows]) {
                //預設: 成功不重試, 全敗跑3次且等1000、2000(假時鐘推進)
                let n = 0
                await pmRetry(() => {
                    n++
                    return 'fine'
                }, opt)
                assert.strict.strictEqual(n, 1)
                let m = 0
                mock.timers.enable({ apis: ['setTimeout'] })
                try {
                    let pm = pmRetry(() => {
                        m++
                        throw new Error('x')
                    }, opt)
                    pm.catch(() => {})
                    await until(() => m === 1)
                    await tickOnce()
                    mock.timers.tick(1000)
                    await until(() => m === 2)
                    await tickOnce()
                    mock.timers.tick(2000)
                    await assert.rejects(pm, /x/)
                }
                finally {
                    mock.timers.reset()
                }
                assert.strict.strictEqual(m, 3)
            }
        })

        it(`should warn for invalid option values when debug is true`, async function() {
            getOptReader.resetWarned()
            let msgs = []
            await pmRetry(() => 'a', { maxAttempts: 0, delayMs: -1, shouldRetry: 1, onRetry: 2, onTrace: 3, debug: true, funLog: (m) => msgs.push(m) })
            assert.strict.deepStrictEqual(msgs, [
                '[wsemi pmRetry] invalid opt.maxAttempts: must be a positive integer, using default 3',
                '[wsemi pmRetry] invalid opt.delayMs: must be a function or a number of milliseconds from 0 to 2147483647, using default min(1000 * n, 15000)',
                '[wsemi pmRetry] invalid opt.shouldRetry: must be a function, using default retry when rejected',
                '[wsemi pmRetry] invalid opt.onRetry: must be a function, using default null',
                '[wsemi pmRetry] invalid opt.onTrace: must be a function, using default null',
            ])
        })

    })

})
