import assert from 'assert/strict'
import pmTimeout from '../src/pmTimeout.mjs'


//pmTimeout(pm, ms, opt)之opt.useResolve與opt.valueTimeout: 逾時改以指定值完成, 其餘之拒絕不變(R-PM-TIMEVALUE-01)
describe(`pmTimeout opt.useResolve`, function() {

    let never = () => new Promise(() => {})
    let of = (pm) => pm.then((v) => ({ v }), (err) => ({ err }))

    //run, 回傳{ v }或{ err }與觀察事件
    let run = async (pm, ms, opt) => {
        let evs = []
        let r = await of(pmTimeout(pm, ms, { ...opt, onTrace: (e) => evs.push(e) }))
        return { ...r, evs }
    }

    it(`should resolve opt.valueTimeout when the time is up`, async function() {
        let o = { k: 1 }
        for (let v of ['d', null, undefined, false, 0, '', o]) {
            let r = await run(never(), 1, { useResolve: true, valueTimeout: v })
            assert.ok('v' in r && r.v === v)
            assert.deepEqual(r.evs, [{ type: 'start', ms: 1 }, { type: 'timeout', ms: 1 }, { type: 'settle', by: 'timeout', ok: false }])
        }
        assert.deepEqual(await of(pmTimeout(never(), 1, { useResolve: true })), { v: undefined })
    })

    it(`should give the result of pm when it settles first`, async function() {
        let U = { useResolve: true, valueTimeout: 'd' }
        let r = await run(Promise.resolve('ok'), 60000, U)
        assert.equal(r.v, 'ok')
        assert.deepEqual(r.evs[r.evs.length - 1], { type: 'settle', by: 'pm', ok: true })
        let e = new Error('mine')
        assert.equal((await run(Promise.reject(e), 60000, U)).err, e)
        let t = Object.assign(new Error('inner'), { code: 'TIMEOUT' })
        assert.equal((await run(Promise.reject(t), 60000, U)).err, t) //pm自身之TIMEOUT錯誤照樣拒絕
    })

    it(`should reject as before when opt.useResolve is false, null or not given, and not read opt.valueTimeout`, async function() {
        let bad = (o) => Object.defineProperty(o, 'valueTimeout', {
            enumerable: true,
            get: () => {
                throw new Error('must not be read')
            },
        })
        for (let opt of [bad({}), bad({ useResolve: false }), bad({ useResolve: null }), bad({ useResolve: undefined })]) {
            let r = await of(pmTimeout(never(), 1, opt))
            assert.equal(r.err.message, 'timeout[1ms]')
            assert.equal(r.err.code, 'TIMEOUT')
            assert.equal(r.err.timeout, 1)
        }
    })

    it(`should still reject when opt.signal aborts or has aborted`, async function() {
        let U = { useResolve: true, valueTimeout: 'd' }
        assert.equal((await run(never(), 1, { ...U, signal: AbortSignal.abort('before') })).err, 'before')
        let ac = new AbortController()
        let pm = run(never(), 60000, { ...U, signal: ac.signal })
        ac.abort('cut')
        let r = await pm
        assert.equal(r.err, 'cut')
        assert.deepEqual(r.evs[r.evs.length - 1], { type: 'settle', by: 'abort', ok: false })
    })

    it(`should still reject an invalid pm or ms, including a negative ms`, async function() {
        let U = { useResolve: true, valueTimeout: 'd' }
        assert.equal((await run(5, 1, U)).err.message, 'invalid pm: must be a Promise')
        for (let ms of [-1, 1.5, NaN, Infinity, 2147483648, undefined]) {
            assert.equal((await run(never(), ms, U)).err.message, 'invalid ms: must be an integer within 0 to 2147483647')
        }
        assert.equal((await run(never(), 0, U)).v, 'd')
    })

    it(`should reject an opt.useResolve that is not a boolean and an opt.valueTimeout that is a Promise`, async function() {
        for (let v of [0, 1, '', 'true', {}, () => true]) {
            let r = await run(never(), 1, { useResolve: v })
            assert.equal(r.err.message, 'invalid opt.useResolve: must be a boolean')
            assert.deepEqual(r.evs, [{ type: 'settle', by: 'invalid', ok: false }])
        }
        for (let v of [Promise.resolve(1), { then: () => {} }]) {
            let r = await run(never(), 1, { useResolve: true, valueTimeout: v })
            assert.equal(r.err.message, 'invalid opt.valueTimeout: must be a value other than a Promise')
            assert.deepEqual(r.evs, [{ type: 'settle', by: 'invalid', ok: false }])
        }
    })

    it(`should not leave an unhandled rejection when pm rejects after the time is up or after an invalid option`, async function() {
        let errs = []
        let onUnhandled = (err) => errs.push(err)
        process.on('unhandledRejection', onUnhandled)
        try {
            for (let opt of [{ useResolve: true, valueTimeout: 'd' }, { useResolve: 1 }, { useResolve: true, valueTimeout: Promise.resolve(1) }]) {
                let cut = null
                let pm = new Promise((resolve, reject) => {
                    cut = reject
                })
                await of(pmTimeout(pm, 1, opt))
                cut(new Error('late'))
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
            }

            //不採用之valueTimeout自身拒絕者
            let r = await of(pmTimeout(never(), 1, { useResolve: true, valueTimeout: Promise.reject(new Error('unused')) }))
            assert.equal(r.err.message, 'invalid opt.valueTimeout: must be a value other than a Promise')
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))

            //同上, 而因其他檢查提早拒絕者: 錯誤依pm、ms、signal、useResolve之順序, 不因valueTimeout無效而改變
            class Opt {

                constructor(o) {
                    Object.assign(this, o)
                }

            }
            let ac = new AbortController()
            ac.abort('gone')
            for (let [pm, ms, o, want] of [
                [5, 1, {}, 'invalid pm: must be a Promise'],
                [5, -1, { signal: 1 }, 'invalid pm: must be a Promise'],
                [never(), -1, { signal: 1 }, 'invalid ms: must be an integer within 0 to 2147483647'],
                [never(), 1, { signal: 1 }, 'invalid opt.signal: must be an AbortSignal'],
                [never(), 1, { useResolve: 1 }, 'invalid opt.useResolve: must be a boolean'],
                [never(), 1, { signal: ac.signal }, 'invalid opt.valueTimeout: must be a value other than a Promise'],
                [never(), 1, null, 'invalid opt: must be a readable object'],
            ]) {
                let opt = { useResolve: true, ...o, valueTimeout: Promise.reject(new Error('unused')) }
                let r = await of(pmTimeout(pm, ms, o === null ? new Opt(opt) : opt))
                assert.equal(r.err.message, want)
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
                assert.deepEqual([want, errs.length], [want, 0])
            }
        }
        finally {
            process.removeListener('unhandledRejection', onUnhandled)
        }
        assert.equal(errs.length, 0)
    })

})
