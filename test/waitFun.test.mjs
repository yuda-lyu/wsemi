import assert from 'assert'
import waitFun from '../src/waitFun.mjs'
import { runPmSettle } from './tools/pmSettleRun.mjs'
import { traceRec, useFakeClock } from './tools/timeKit.mjs'


describe(`waitFun`, function() {

    function test1() {
        return new Promise((resolve, reject) => {
            let ms = []

            let i = 0
            waitFun(function() {
                i++
                // console.log('waiting: ' + i)
                ms.push('waiting: ' + i)
                return i >= 2
            })
                .then(function() {
                    // console.log('test1 then')
                    ms.push('test1 then')
                })

            setTimeout(function() {
                resolve(ms)
            }, 1100)

        })
    }
    let r1 = '["waiting: 1","waiting: 2","test1 then"]'
    it(`should return '${r1}' when run test1`, async function() {
        let ms = await test1()
        assert.strict.deepStrictEqual(JSON.stringify(ms), r1)
    })

    function test2() {
        let ms = []
        let i = 0

        let f = () => {
            return new Promise((resolve, reject) => {
                setTimeout(function() {
                    i++
                    // console.log('waiting: ' + i)
                    ms.push('waiting: ' + i)
                    resolve(i >= 2)
                }, 1100)
            })
        }

        return waitFun(f)
            .then(function() {
                // console.log('test2 then')
                ms.push('test2 then')
                return ms
            })

    }
    let r2 = '["waiting: 1","waiting: 2","test2 then"]'
    it(`should return '${r2}' when run test2`, async function() {
        let ms = await test2()
        assert.strict.deepStrictEqual(JSON.stringify(ms), r2)
    })

    function test3() {
        let ms = []
        let i = 0

        let f = () => {
            return new Promise((resolve, reject) => {
                setTimeout(function() {
                    i++
                    // console.log('waiting: ' + i)
                    ms.push('waiting: ' + i)
                    resolve(false)
                }, 1100)
            })
        }

        return waitFun(f, { attemptNum: 1 })
            .then(function() {
                // console.log('test3 then')
                ms.push('test3 then')
                return ms
            })
            .catch(function() {
                // console.log('test3 catch')
                ms.push('test3 catch')
                return ms
            })

    }
    let r3 = '["waiting: 1","waiting: 2","test3 catch"]'
    it(`should return '${r3}' when run test3`, async function() {
        let ms = await test3()
        assert.strict.deepStrictEqual(JSON.stringify(ms), r3)
    })

})


describe(`waitFun settle(R-PM-SETTLE-01)`, function() {

    it(`waitFun: 輪詢中拋錯或reject即reject該錯誤並停止輪詢, 同立即呼叫; 超過次數reject固定字串'exceeded attemptNum'(不帶數值) [規則1、2、5、文件]`, function() {
        let { r } = runPmSettle('waitFunIntervalFail')
        assert.strict.deepStrictEqual(r.out, {
            intervalReject: { s: 'reject', same: true, calls: 2 },
            intervalSyncThrow: { s: 'reject', same: true, calls: 2 },
            immediateReject: { s: 'reject', same: true },
            exceeded: { s: 'reject', v: 'exceeded attemptNum' },
        })
        assert.strict.deepStrictEqual(r.unhandled, [])
    })

    it(`exitWaitFun: 任務失敗後計時器已釋放, 行程自然結束 [規則3、5]`, function() {
        //以是否被逾時終止判定(殘留之interval會使行程永不結束), 不以牆鐘門檻判定, 避免並行高負載誤判
        let { status, signal } = runPmSettle('exitWaitFun', 'natural')
        assert.strict.deepStrictEqual({ status, signal }, { status: 0, signal: null })
    })

})


describe(`waitFun 輪詢不重疊(R-PM-SETTLE-01規則13)`, function() {

    describe(`子行程: fun慢於timeInterval、同步回傳、先啟動之慢輪回true`, function() {
        let r = null
        before(function() {
            r = runPmSettle('waitFunNoOverlap').r
        })

        it(`fun(250ms, 恆false)慢於timeInterval(100ms): 最大並行1, 執行中之週期只計次不呼叫, 逾次於呼叫完成時reject, reject時無執行中之呼叫 [規則13]`, function() {
            //R-PM-SETTLE-01 規則13: 前一次呼叫未完成時該週期不呼叫fun(只計次); 逾次於呼叫完成時判定; JSDoc waitFun:17「前一次呼叫未完成時該週期不呼叫fun(輪詢不重疊)但仍計入嘗試次數」、:26「超過最大嘗試次數時reject固定字串'exceeded attemptNum'(不帶數值)」
            //以觀察回調之事件序列判定(R-TRACE-01 P2): 原斷言呼叫恰3次(立即1次後, 第1、4週期呼叫), 次數隨週期與fun耗時之真實比例而變, 負載下不穩; 改驗各週期之busy與呼叫之對應、計次與reject之時點
            assert.strict.deepStrictEqual(r.out.s1, { s: 'reject', v: 'exceeded attemptNum', maxConc: 1, inflightAtSettle: 0, overlapFree: true, ticksCounted: true, callsMatch: true, rejectAtResult: true })
        })

        it(`fun同步回傳false: 呼叫attemptNum+2次後reject [規則13]`, function() {
            //R-PM-SETTLE-01 規則13: fun最多被呼叫attemptNum+2次(立即1次+輪詢); JSDoc waitFun:16「故fun最多被呼叫attemptNum+2次」
            assert.strict.deepStrictEqual(r.out.s3, { s: 'reject', v: 'exceeded attemptNum', calls: 7 })
        })

        it(`先啟動之慢輪(500ms)回true, 其間之週期不呼叫: resolve [規則13]`, function() {
            //R-PM-SETTLE-01 規則13: 逾次於呼叫完成時判定(不被其後之週期搶先判逾次); JSDoc waitFun:18「resolve回傳為空代表f函數回傳true」; 觀察回調: 最後為該慢輪完成(ok為true)而resolve
            assert.strict.deepStrictEqual(r.out.s5, { s: 'resolve', maxConc: 1, last: [['result', true], ['resolve', null]] })
        })

        it(`無未處理之rejection與未捕捉例外 [規則2]`, function() {
            //R-PM-SETTLE-01 規則2
            assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
        })
    })

    it(`立即呼叫為false而其後之呼叫永不settle: 不settle且不再累積呼叫 [規則13]`, function() {
        let { r } = runPmSettle('waitFunHang')
        //R-PM-SETTLE-01 規則13: fun回傳永不settle之Promise時亦不settle(不再累積呼叫); JSDoc waitFun:18「fun回傳永不settle之Promise時亦不settle(不再累積呼叫)」; 懸置以子行程看門狗(600ms)判定
        assert.strict.deepStrictEqual(r.out, { s: 'pending', calls: 2 })
        //R-PM-SETTLE-01 規則2
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

    it(`立即呼叫為false而其後之呼叫永不settle, 以pmTimeout包裝: pmTimeout逾時reject, 逾次後計時器停止而行程自然結束 [規則13、5]`, function() {
        //以是否被逾時終止判定(殘留之interval會使行程永不結束), 不以牆鐘門檻判定, 避免並行高負載誤判
        let { r, status, signal } = runPmSettle('waitFunHangExit', 'natural')
        //R-PM-SETTLE-01 規則5: 失敗路徑之清理(計時器); 規則13: 需逾時者以pmTimeout包裝; JSDoc waitFun:18「fun回傳永不settle之Promise時亦不settle…計數超過attemptNum後停止計時器」
        assert.strict.deepStrictEqual({ status, signal }, { status: 0, signal: null })
        //R-PM-SETTLE-01 規則13: 不再累積呼叫(立即1次+輪詢1次); pmTimeout JSDoc「逾時則reject一個code為'TIMEOUT'之Error」
        assert.strict.deepStrictEqual(r.out, { s: 'reject', code: 'TIMEOUT', calls: 2 })
        //R-PM-SETTLE-01 規則2
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

    it(`觀察回調: 依序通知呼叫、週期(含busy)、結果、停止與settle之原因; 未傳回調或回調拋錯、回傳rejection、非函數時結果相同 [R-TRACE-01]`, async function() {
        //JSDoc waitFun opt.onTrace; R-TRACE-01 P3(未傳回調時行為不變)、P4(回調之拋錯與回傳值不影響結果、不產生未處理之rejection); 以假時鐘使各次之時序相同(P5)
        let slow = () => new Promise((resolve) => setTimeout(() => resolve(false), 250))
        let scenarios = () => {
            let i = 0
            let k = 0
            return [
                ['resolve3', () => {
                    i++
                    return i >= 3
                }, { timeInterval: 100 }, 400],
                ['exceeded', () => false, { attemptNum: 2, timeInterval: 100 }, 400],
                ['tickError', async () => {
                    k++
                    if (k === 2) {
                        throw new Error('boom')
                    }
                    return false
                }, { timeInterval: 100 }, 300],
                ['slowBusy', slow, { attemptNum: 3, timeInterval: 100 }, 1000],
                ['invalid', 'abc', {}, 10],
                ['immediateThrow', () => {
                    throw new Error('first')
                }, {}, 10],
            ]
        }
        //ats, 紀錄器那次各情境settle時已收到之事件數, 供驗證settle發生於最後一個事件(resolve或reject)之後
        let ats = {}
        let run = async (onTrace, count) => {
            let out = {}
            for (let [name, fun, opt, ms] of scenarios()) {
                let clock = useFakeClock()
                try {
                    let res = null
                    let calls = 0
                    let f = fun
                    if (typeof fun === 'function') {
                        f = (...args) => {
                            calls++
                            return fun(...args)
                        }
                    }
                    let fin = (v) => {
                        res = v
                        if (count) {
                            ats[name] = count(name)
                        }
                    }
                    waitFun(f, { ...opt, onTrace: onTrace ? onTrace(name) : undefined }).then(() => {
                        fin('resolve')
                    }, (e) => {
                        fin(`reject:${e instanceof Error ? e.message : e}`)
                    })
                    await clock.advance(ms)
                    out[name] = [res, calls]
                }
                finally {
                    clock.restore()
                }
            }
            return out
        }
        let un = []
        let onUn = (v) => un.push(String(v))
        process.on('unhandledRejection', onUn)
        let recs = {}
        let outs = []
        try {
            outs.push(await run(null))
            outs.push(await run((name) => {
                recs[name] = traceRec()
                return recs[name].on
            }, (name) => recs[name].events.length))
            outs.push(await run(() => () => {
                throw new Error('trace boom')
            }))
            outs.push(await run(() => () => Promise.reject(new Error('trace reject'))))
            outs.push(await run(() => 'abc'))
            await new Promise((resolve) => setImmediate(resolve))
        }
        finally {
            process.removeListener('unhandledRejection', onUn)
        }
        let expOut = {
            resolve3: ['resolve', 3],
            exceeded: ['reject:exceeded attemptNum', 4],
            tickError: ['reject:boom', 2],
            slowBusy: ['reject:exceeded attemptNum', 3],
            invalid: ['reject:invalid fun: must be a function', 0],
            immediateThrow: ['reject:first', 1],
        }
        assert.strict.deepStrictEqual([outs, un], [[expOut, expOut, expOut, expOut, expOut], []])
        let pick = (e) => [e.type, e.n, ...(e.type === 'tick' ? [e.busy] : e.type === 'result' ? [e.ok] : e.type === 'reject' ? [e.reason] : [])]
        let seq = Object.fromEntries(Object.entries(recs).map(([k, v]) => [k, v.events.map(pick)]))
        assert.strict.deepStrictEqual(seq, {
            resolve3: [['call', 0], ['result', 0, false], ['tick', 1, false], ['call', 1], ['result', 1, false], ['tick', 2, false], ['call', 2], ['result', 2, true], ['resolve', 2]],
            exceeded: [['call', 0], ['result', 0, false], ['tick', 1, false], ['call', 1], ['result', 1, false], ['tick', 2, false], ['call', 2], ['result', 2, false], ['tick', 3, false], ['call', 3], ['result', 3, false], ['reject', 3, 'exceeded']],
            tickError: [['call', 0], ['result', 0, false], ['tick', 1, false], ['call', 1], ['reject', 1, 'error']],
            //慢於週期: 執行中之週期只計次(busy), 計數超過attemptNum而仍執行中時停止計時器, 該次完成時reject
            slowBusy: [['call', 0], ['result', 0, false], ['tick', 1, false], ['call', 1], ['tick', 2, true], ['tick', 3, true], ['result', 3, false], ['tick', 4, false], ['call', 4], ['tick', 5, true], ['stop', 5], ['result', 5, false], ['reject', 5, 'exceeded']],
            invalid: [['reject', 0, 'invalid']],
            immediateThrow: [['call', 0], ['reject', 0, 'error']],
        })
        //settle於最後一個事件(resolve或reject)之後: 逾次者於該次呼叫完成時才reject, 不於執行中之週期reject(規則13)
        assert.strict.deepStrictEqual(Object.keys(recs).filter((k) => ats[k] !== recs[k].events.length), [])
        //事件為凍結物件
        assert.strict.deepStrictEqual(Object.values(recs).every((v) => v.events.every((e) => Object.isFrozen(e))), true)
    })

    it(`fun非函數(6值)時reject字串'invalid fun: must be a function' [規則12]`, async function() {
        for (let v of [undefined, null, 0, 'abc', {}, Promise.resolve(1)]) {
            let r = await waitFun(v).then(() => 'resolve', (e) => e)
            //R-PM-SETTLE-01 規則12: waitFun reject字串(寫入JSDoc); JSDoc waitFun:26「fun非函數時reject字串'invalid fun: must be a function'」
            assert.strict.deepStrictEqual(r, 'invalid fun: must be a function')
        }
    })

})


describe(`waitFun opt.timeoutMs (排程第895項B13)`, function() {

    //traceFor, 事件序列只取型別與reason
    let brief = (es) => es.map((e) => e.reason === undefined ? e.type : `${e.type}:${e.reason}`)

    it(`should reject 'exceeded timeoutMs' and stop polling at the time limit`, async function() {
        let clock = useFakeClock()
        try {
            let calls = 0
            let rec = traceRec()
            let out = null
            let pm = waitFun(() => {
                calls++
                return false
            }, { timeInterval: 100, timeoutMs: 250, onTrace: rec.on })
            pm.then(() => {
                out = 'ok'
            }, (e) => {
                out = e
            })
            await clock.advance(249)
            assert.strict.deepStrictEqual(out, null)
            await clock.advance(1)
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(out, 'exceeded timeoutMs')
            let n = calls
            await clock.advance(1000)
            assert.strict.deepStrictEqual(calls, n) //停止輪詢
            assert.strict.deepStrictEqual(n, 3) //立即呼叫、100、200
            assert.strict.deepStrictEqual(brief(rec.events).filter((s) => s.startsWith('reject')), ['reject:timeout'])
            assert.strict.deepStrictEqual(rec.events[rec.events.length - 1].type, 'reject')
        }
        finally {
            clock.restore()
        }
    })

    it(`should cover a never-settling fun (immediate call) and ignore its later result`, async function() {
        let clock = useFakeClock()
        try {
            let release = null
            let out = []
            let rec = traceRec()
            waitFun(() => new Promise((resolve) => {
                release = resolve
            }), { timeoutMs: 50, onTrace: rec.on }).then(() => out.push('ok'), (e) => out.push(e))
            await clock.advance(50)
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(out, ['exceeded timeoutMs'])
            release(true)
            await clock.advance(5000)
            assert.strict.deepStrictEqual(out, ['exceeded timeoutMs'])
            assert.strict.deepStrictEqual(brief(rec.events), ['call', 'reject:timeout'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should ignore the outcome of an in-flight poll after the time limit, including its rejection`, async function() {
        let clock = useFakeClock()
        let unhandled = []
        let on = (e) => unhandled.push(e)
        process.on('unhandledRejection', on)
        try {
            for (let late of ['reject', 'resolve']) {
                let calls = 0
                let settle = null
                let out = []
                let rec = traceRec()
                waitFun(() => {
                    calls++
                    if (calls === 1) {
                        return false
                    }
                    return new Promise((resolve, reject) => {
                        settle = late === 'reject' ? () => reject(new Error('late')) : () => resolve(true)
                    })
                }, { timeInterval: 10, timeoutMs: 35, onTrace: rec.on }).then(() => out.push('ok'), (e) => out.push(e))
                await clock.advance(35)
                await new Promise((resolve) => setImmediate(resolve))
                assert.strict.deepStrictEqual(out, ['exceeded timeoutMs'])
                let n = rec.events.length
                settle()
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
                assert.strict.deepStrictEqual(out, ['exceeded timeoutMs'])
                assert.strict.deepStrictEqual(calls, 2)
                //定案後不再通知(不得有result、resolve、第二個reject)
                assert.strict.deepStrictEqual([rec.events.length, brief(rec.events).slice(-1)], [n, ['reject:timeout']], late)
            }
            assert.strict.deepStrictEqual(unhandled, [])
        }
        finally {
            process.off('unhandledRejection', on)
            clock.restore()
        }
    })

    it(`should resolve normally before the time limit and keep attemptNum behaviour`, async function() {
        let clock = useFakeClock()
        try {
            let n = 0
            let out = []
            waitFun(() => ++n >= 3, { timeInterval: 10, timeoutMs: 1000 }).then(() => out.push('ok'), (e) => out.push(e))
            await clock.advance(25)
            waitFun(() => false, { timeInterval: 10, attemptNum: 2, timeoutMs: 1000 }).then(() => out.push('ok'), (e) => out.push(e))
            await clock.advance(40)
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(out, ['ok', 'exceeded attemptNum'])
        }
        finally {
            clock.restore()
        }
    })

    //定案後不留總時限計時器: 追蹤以60123毫秒排定之計時器是否皆被清除
    it(`should clear the time limit timer once settled`, async function() {
        let st = globalThis.setTimeout
        let ct = globalThis.clearTimeout
        let live = new Set()
        let made = 0
        globalThis.setTimeout = (f, ms, ...a) => {
            let h = st(f, ms, ...a)
            if (ms === 60123) {
                made++
                live.add(h)
            }
            return h
        }
        globalThis.clearTimeout = (h) => {
            live.delete(h)
            return ct(h)
        }
        try {
            await waitFun(() => true, { timeoutMs: 60123 })
            await waitFun(() => {
                throw new Error('e')
            }, { timeoutMs: 60123 }).catch(() => {})
            let i = 0
            await waitFun(() => ++i >= 2, { timeInterval: 1, timeoutMs: 60123 })
            i = 0
            await waitFun(() => {
                i++
                if (i >= 2) {
                    throw new Error('e2')
                }
                return false
            }, { timeInterval: 1, timeoutMs: 60123 }).catch(() => {})
            await waitFun(() => false, { timeInterval: 1, attemptNum: 1, timeoutMs: 60123 }).catch(() => {})
            assert.strict.deepStrictEqual([made, live.size], [5, 0])
        }
        finally {
            globalThis.setTimeout = st
            globalThis.clearTimeout = ct
        }
    })

    //非預期之timeoutMs視為未給(K3)
    it(`should treat an invalid timeoutMs as absent`, async function() {
        for (let v of [0, -1, 1.5, Infinity, '0x10', true, new Number(5), 2147483648]) { //eslint-disable-line no-new-wrappers
            let clock = useFakeClock()
            try {
                let out = []
                waitFun(() => false, { timeInterval: 10, attemptNum: 3, timeoutMs: v }).then(() => out.push('ok'), (e) => out.push(e))
                await clock.advance(60)
                await new Promise((resolve) => setImmediate(resolve))
                assert.strict.deepStrictEqual(out, ['exceeded attemptNum'], String(v))
            }
            finally {
                clock.restore()
            }
        }
    })

})


describe(`waitFun opt.timeoutMs之期限與清理 (排程第895項外審)`, function() {

    let block = (ms) => {
        let t = Date.now()
        while (Date.now() - t < ms) {
            //同步佔住事件迴圈
        }
    }

    it(`should not let an async success that arrives after the limit win over a late timer`, async function() {
        //立即呼叫
        let r1 = waitFun(() => Promise.resolve().then(() => true), { timeoutMs: 5 }).then(() => 'ok', (e) => e)
        block(40)
        assert.strict.deepStrictEqual(await r1, 'exceeded timeoutMs')
        //輪詢中
        let n = 0
        let r2 = await waitFun(() => {
            if (++n === 1) {
                return false
            }
            return Promise.resolve().then(() => {
                block(60)
                return true
            })
        }, { timeInterval: 5, timeoutMs: 30 }).then(() => 'ok', (e) => e)
        assert.strict.deepStrictEqual([r2, n], ['exceeded timeoutMs', 2])
        //期限之後之拒絕同樣忽略
        let r3 = waitFun(() => Promise.resolve().then(() => {
            throw new Error('late')
        }), { timeoutMs: 5 }).then(() => 'ok', (e) => e)
        block(40)
        assert.strict.deepStrictEqual(await r3, 'exceeded timeoutMs')
    })

    it(`should not start another poll once the limit has passed`, async function() {
        let n = 0
        let r = waitFun(() => {
            n++
            return false
        }, { timeInterval: 5, timeoutMs: 20 }).then(() => 'ok', (e) => e)
        await new Promise((resolve) => setImmediate(resolve)) //立即呼叫之後續(設定輪詢)已完成
        block(60)
        assert.strict.deepStrictEqual(await r, 'exceeded timeoutMs')
        assert.strict.deepStrictEqual(n, 1)
    })

    it(`should report a synchronous throw as is even after an async poll and past the limit`, async function() {
        let n = 0
        let boom = new Error('sync')
        let r = await waitFun(() => {
            if (++n === 1) {
                return Promise.resolve(false)
            }
            block(60)
            throw boom
        }, { timeInterval: 5, timeoutMs: 30 }).then(() => 'ok', (e) => e)
        assert.strict.ok(r === boom, String(r))
    })

    it(`should still resolve a synchronous true even when it took longer than the limit`, async function() {
        let r = await waitFun(() => {
            block(30)
            return true
        }, { timeoutMs: 5 }).then(() => 'ok', (e) => e)
        assert.strict.deepStrictEqual(r, 'ok')
    })

    it(`should clear the limit timer when reading another option throws`, async function() {
        let events = []
        let boom = new Error('bad')
        let r = await waitFun(() => false, {
            timeoutMs: 20,
            onTrace: (e) => events.push(e.type),
            get attemptNum() {
                throw boom
            },
        }).then(() => 'ok', (e) => e)
        assert.strict.ok(r === boom)
        await new Promise((resolve) => setTimeout(resolve, 80))
        assert.strict.deepStrictEqual(events, ['call', 'result']) //其後無timeout事件
    })

})
