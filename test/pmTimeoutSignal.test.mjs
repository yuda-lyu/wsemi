import assert from 'assert/strict'
import { mock } from 'node:test'
import pmTimeout from '../src/pmTimeout.mjs'
import genPm from '../src/genPm.mjs'


//pmTimeout之opt.signal(規格句見src/pmTimeout.mjs之JSDoc)
describe(`pmTimeout opt.signal`, function() {

    //spyTimer, 計次setTimeout與clearTimeout(仍呼叫真實者)
    let spyTimer = () => {
        let set = mock.method(globalThis, 'setTimeout')
        let clear = mock.method(globalThis, 'clearTimeout')
        return {
            set,
            clear,
            restore: () => {
                set.mock.restore()
                clear.mock.restore()
            }
        }
    }

    //spySignal, 真實signal與其監聽之增減次數
    let spySignal = () => {
        let ac = new AbortController()
        let add = mock.method(ac.signal, 'addEventListener')
        let del = mock.method(ac.signal, 'removeEventListener')
        return { ac, add, del }
    }

    it(`should reject with signal.reason itself and clear the timer synchronously on abort`, async function() {
        //規格: 中止時立即清除逾時計時器並以signal.reason(原值)reject
        let { ac, add, del } = spySignal()
        let evs = []
        let sp = spyTimer()
        let reason = { why: 'stop' }
        try {
            let pm = pmTimeout(genPm(), 60000, { signal: ac.signal, onTrace: (e) => evs.push(e) })
            assert.equal(sp.set.mock.callCount(), 1)
            assert.equal(sp.clear.mock.callCount(), 0)
            ac.abort(reason)
            assert.equal(sp.clear.mock.callCount(), 1) //中止之當下即已清除, 不待下一個微任務
            assert.ok(sp.clear.mock.calls[0].arguments[0] === sp.set.mock.calls[0].result, '清除者為本次之計時器')
            await assert.rejects(pm, (e) => e === reason)
        }
        finally {
            sp.restore()
        }
        assert.deepEqual(evs.map((e) => [e.type, e.by, e.ok]), [['start', undefined, undefined], ['settle', 'abort', false]])
        assert.deepEqual([add.mock.callCount(), del.mock.callCount()], [1, 1])
    })

    it(`should reject with an AbortError when abort is called without a reason, and with an undefined-like reason as given`, async function() {
        //規格: abort()未給者為名稱'AbortError'之DOMException; 其餘為原值
        let ac = new AbortController()
        let pm = pmTimeout(genPm(), 60000, { signal: ac.signal })
        ac.abort()
        await assert.rejects(pm, (e) => e.name === 'AbortError' && e === ac.signal.reason)
        let ac2 = new AbortController()
        let pm2 = pmTimeout(genPm(), 60000, { signal: ac2.signal })
        ac2.abort(null)
        await assert.rejects(pm2, (e) => e === null)
    })

    it(`should not start a timer when the signal is already aborted, even if pm has settled`, async function() {
        //規格: 呼叫時已中止者不啟動計時器即reject(pm已完成者亦同), 不通知start與timeout; pm其後之reject不成為未處理之rejection
        let unhandled = []
        let onUn = (e) => unhandled.push(e)
        process.on('unhandledRejection', onUn)
        let evs = []
        let sp = spyTimer()
        let late = genPm()
        try {
            let opt = { signal: AbortSignal.abort('gone'), onTrace: (e) => evs.push([e.type, e.by, e.ok]) }
            await assert.rejects(pmTimeout(Promise.resolve('ok'), 60000, opt), (e) => e === 'gone')
            await assert.rejects(pmTimeout(late, 60000, opt), (e) => e === 'gone')
            assert.equal(sp.set.mock.callCount(), 0)
            late.reject(new Error('late'))
            await new Promise((resolve) => setImmediate(resolve))
        }
        finally {
            sp.restore()
            process.removeListener('unhandledRejection', onUn)
        }
        assert.deepEqual(evs, [['settle', 'abort', false], ['settle', 'abort', false]])
        assert.equal(unhandled.length, 0)
    })

    it(`should keep the result of pm or the timeout when the abort comes later, and remove its listener`, async function() {
        //規格: pm或逾時先發生者不受其後之中止影響, 並移除於signal上之監聽
        let a = spySignal()
        let evs = []
        let onTrace = (e) => evs.push([e.type, e.by, e.ok])
        assert.equal(await pmTimeout(Promise.resolve('ok'), 60000, { signal: a.ac.signal, onTrace }), 'ok')
        a.ac.abort('late')
        assert.deepEqual([a.add.mock.callCount(), a.del.mock.callCount()], [1, 1])
        assert.ok(a.add.mock.calls[0].arguments[1] === a.del.mock.calls[0].arguments[1], '移除者為所加之監聽')
        let b = spySignal()
        await assert.rejects(pmTimeout(genPm(), 1, { signal: b.ac.signal, onTrace }), (e) => e.code === 'TIMEOUT')
        b.ac.abort('late')
        assert.deepEqual([b.add.mock.callCount(), b.del.mock.callCount()], [1, 1])
        assert.deepEqual(evs.filter((e) => e[0] === 'settle'), [['settle', 'pm', true], ['settle', 'timeout', false]])
    })

    it(`should settle by the abort when it happens inside the timeout event`, async function() {
        //規格: 先發生者定案: 於timeout事件內中止者早於逾時之落定
        let ac = new AbortController()
        let evs = []
        let onTrace = (e) => {
            evs.push([e.type, e.by])
            if (e.type === 'timeout') {
                ac.abort('in')
            }
        }
        await assert.rejects(pmTimeout(genPm(), 1, { signal: ac.signal, onTrace }), (e) => e === 'in')
        assert.deepEqual(evs, [['start', undefined], ['timeout', undefined], ['settle', 'abort']])
    })

    it(`should reject a signal which is given but is not an AbortSignal, after checking pm and ms, without starting a timer`, async function() {
        //規格: 給了而非AbortSignal者reject固定訊息; undefined與null視為未給
        let sp = spyTimer()
        try {
            let bads = [new AbortController(), { aborted: false, addEventListener() {}, removeEventListener() {} }, 'x', 0, false, {}]
            for (let signal of bads) {
                let evs = []
                await assert.rejects(pmTimeout(genPm(), 60000, { signal, onTrace: (e) => evs.push([e.type, e.by, e.ok]) }), (e) => e instanceof Error && e.message === 'invalid opt.signal: must be an AbortSignal')
                assert.deepEqual(evs, [['settle', 'invalid', false]])
            }
            let thrower = Object.defineProperty({}, 'signal', {
                enumerable: true,
                get: () => {
                    throw new Error('SECRET')
                }
            })
            await assert.rejects(pmTimeout(genPm(), 60000, thrower), (e) => e.message === 'invalid opt.signal: must be an AbortSignal')
            await assert.rejects(pmTimeout(1, 60000, { signal: 'x' }), (e) => e.message === 'invalid pm: must be a Promise')
            await assert.rejects(pmTimeout(genPm(), -1, { signal: 'x' }), (e) => e.message === 'invalid ms: must be an integer within 0 to 2147483647')
            assert.equal(sp.set.mock.callCount(), 0)
            for (let signal of [undefined, null]) {
                assert.equal(await pmTimeout(Promise.resolve(1), 60000, { signal }), 1)
            }
        }
        finally {
            sp.restore()
        }
    })

})
