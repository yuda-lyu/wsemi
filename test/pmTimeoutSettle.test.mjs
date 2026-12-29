import assert from 'assert/strict'
import pmTimeout from '../src/pmTimeout.mjs'
import genPm from '../src/genPm.mjs'


//規格(src/pmTimeout.mjs之JSDoc)
//  settle事件之by與ok為實際落定者: 同一時刻pm與取消(或逾時)皆已發生者, 以先完成者為準, 回傳之Promise與事件一致
//  因ms或signal無效而拒絕者, 或呼叫時已中止者, pm其後之reject由本函數承接, 不成為未處理之rejection
describe(`pmTimeout: settle event and later rejections of pm`, function() {

    //outcome, 執行一次並取落定結果與settle事件
    let outcome = async (pm, ms, opt, act = () => {}) => {
        let evs = []
        let r = pmTimeout(pm, ms, { ...opt, onTrace: (e) => evs.push(e) })
        act()
        let res = await r.then((v) => ['resolved', v], (e) => ['rejected', e])
        let settles = evs.filter((e) => e.type === 'settle')
        assert.equal(settles.length, 1)
        return { res, by: settles[0].by, ok: settles[0].ok }
    }

    it(`should notify the one that settled first when pm and the abort happen in the same synchronous code`, async function() {
        let cases = [
            ['pm resolves, then abort', (pm, ac) => {
                pm.resolve(1); ac.abort('stop')
            }, { res: ['resolved', 1], by: 'pm', ok: true }],
            ['pm rejects, then abort', (pm, ac) => {
                pm.reject('mine'); ac.abort('stop')
            }, { res: ['rejected', 'mine'], by: 'pm', ok: false }],
        ]
        for (let [name, act, expected] of cases) {
            let pm = genPm()
            let ac = new AbortController()
            assert.deepEqual(await outcome(pm, 60000, { signal: ac.signal }, () => act(pm, ac)), expected, name)
        }
    })

    it(`should keep the outcome and the event the same for a thenable or a native promise settled in any order with the abort`, async function() {
        //不論何者勝出, 事件須與回傳之Promise一致
        for (let kind of ['native', 'genPm']) {
            for (let ok of [true, false]) {
                for (let order of ['pm first', 'abort first']) {
                    let on
                    let pm = kind === 'genPm'
                        ? genPm()
                        : new Promise((resolve, reject) => {
                            on = { resolve, reject }
                        })
                    if (kind === 'genPm') {
                        on = pm
                    }
                    let ac = new AbortController()
                    let r = await outcome(pm, 60000, { signal: ac.signal }, () => {
                        let settle = () => (ok ? on.resolve('p') : on.reject('p'))
                        let steps = order === 'pm first' ? [settle, () => ac.abort('s')] : [() => ac.abort('s'), settle]
                        for (let f of steps) {
                            f()
                        }
                    })
                    let name = `${kind} ${ok} ${order}`
                    let isPm = r.res[1] === 'p'
                    assert.equal(isPm, order === 'pm first', name)
                    assert.deepEqual([r.by, r.ok], isPm ? ['pm', ok] : ['abort', false], name)
                    assert.equal(r.res[0], isPm && ok ? 'resolved' : 'rejected', name)
                }
            }
        }
    })

    it(`should notify pm when pm settles inside the timeout event before the timeout takes effect`, async function() {
        //逾時事件之觀察回調內pm先完成者, 以先完成者為準
        let pm = genPm()
        let evs = []
        let r = pmTimeout(pm, 1, {
            onTrace: (e) => {
                evs.push([e.type, e.by, e.ok])
                if (e.type === 'timeout') {
                    pm.resolve('late')
                }
            }
        })
        assert.equal(await r, 'late')
        assert.deepEqual(evs, [['start', undefined, undefined], ['timeout', undefined, undefined], ['settle', 'pm', true]])
    })

    it(`should take over the later rejection of pm when ms or opt.signal is invalid, or the signal is already aborted`, async function() {
        let un = []
        let onUn = (e) => un.push(e)
        process.on('unhandledRejection', onUn)
        try {
            let aborted = AbortSignal.abort('stop')
            let cases = [
                ['ms', -1, {}, (e) => e.message === 'invalid ms: must be an integer within 0 to 2147483647'],
                ['signal', 10, { signal: 'x' }, (e) => e.message === 'invalid opt.signal: must be an AbortSignal'],
                ['aborted', 10, { signal: aborted }, (e) => e === 'stop'],
            ]
            for (let [name, ms, opt, chk] of cases) {
                let on
                let pm = new Promise((resolve, reject) => {
                    on = reject
                })
                await assert.rejects(pmTimeout(pm, ms, opt), chk, name)
                on(new Error(`late ${name}`))
                //非原生而可通過pm檢查者(如以toStringTag標示之他套件Promise)內含之原生Promise亦同
                let inner = Promise.reject(new Error(`thenable ${name}`))
                let thenable = { [Symbol.toStringTag]: 'Promise', then: (a, b) => inner.then(a, b) }
                await assert.rejects(pmTimeout(thenable, ms, opt), chk, name)
                //原生Promise而其constructor讀取即拋錯者亦同
                let odd = Object.defineProperty(Promise.reject(new Error(`odd ${name}`)), 'constructor', {
                    configurable: true,
                    get: () => {
                        throw new Error('ctor boom')
                    },
                })
                await assert.rejects(pmTimeout(odd, ms, opt), chk, name)
            }
            await new Promise((resolve) => setTimeout(resolve, 20))
            assert.deepEqual(un.map((e) => e.message), [])
        }
        finally {
            process.off('unhandledRejection', onUn)
        }
    })

    it(`should not throw when pm cannot be subscribed, and still reject with the message for ms`, async function() {
        let bad = Object.defineProperty({ [Symbol.toStringTag]: 'Promise' }, 'then', {
            get: () => {
                throw new Error('then boom')
            },
        })
        await assert.rejects(pmTimeout(bad, -1), (e) => /^invalid ms: /.test(e.message))
        let native = Promise.resolve(1)
        Object.defineProperty(native, 'constructor', {
            get: () => {
                throw new Error('ctor boom')
            }
        })
        await assert.rejects(pmTimeout(native, -1), (e) => /^invalid ms: /.test(e.message))
    })

})
