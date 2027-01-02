import assert from 'assert/strict'
import cacheSt from '../src/cacheSt.mjs'
import getOptReader from '../src/getOptReader.mjs'


//cacheSt之setWithFree(keys, fn, opt)之opt.errInUse: 占用時之拒絕值(R-PM-INUSE-01)
describe(`cacheSt setWithFree opt.errInUse`, function() {

    let MSG = 'setWithFree: key in use: c'
    let WARN_TYPE = '[wsemi cacheSt.setWithFree] invalid opt.errInUse: must be a non-empty string or a function, using default the message of the key in use'
    let WARN_RET = '[wsemi cacheSt.setWithFree] invalid opt.errInUse: must be a function returning the value to reject with, using default the message of the key in use'

    let css = []
    afterEach(function() {
        for (let cs of css) {
            cs.clear()
        }
        css = []
    })

    let create = () => {
        let cs = cacheSt({ timeDetect: 60000 })
        css.push(cs)
        return cs
    }

    //run, c已被占用, 依序占用a、b、c; 回傳拒絕值、事後三鍵之占用、fn之呼叫次數、事件
    let run = async (genArgs) => {
        let cs = create()
        let evs = []
        cs.on('setWithFree', (e) => evs.push(e))
        cs.checkWithSet('c')
        let n = 0
        let err = null
        let state = ''
        await cs.setWithFree(['a', 'b', 'c'], () => {
            n++
        }, ...genArgs(cs))
            .then(() => {
                state = 'resolve'
            }, (e) => {
                state = 'reject'
                err = e
            })
        return { state, err, used: [await cs.check('a'), await cs.check('b'), await cs.check('c')], n, evs }
    }

    //check, 占用時之共同結果: 已占者回滾、他人所占者保留、fn不執行、事件之msg不受errInUse影響
    let check = (r, err) => {
        assert.equal(r.state, 'reject')
        assert.ok(r.err === err, 'the value to reject with')
        assert.deepEqual(r.used, [false, false, true])
        assert.equal(r.n, 0)
        assert.deepEqual(r.evs, [{ state: 'start' }, { state: 'error', msg: MSG }])
    }

    it(`should reject with the default message when opt or opt.errInUse is not given`, async function() {
        for (let args of [[], [undefined], [null], [{}], [{ errInUse: undefined }], [{ errInUse: null }]]) {
            check(await run(() => args), MSG)
        }
    })

    it(`should reject with the given string as it is`, async function() {
        for (let s of ['saveInProgress', ' ', 'setWithFree: key in use: other']) {
            check(await run(() => [{ errInUse: s }]), s)
        }
    })

    it(`should reject with the value returned by the function`, async function() {
        let o = { code: 'IN_USE' }
        let e = new Error('in use')
        for (let v of ['busy', o, e, 0, false]) {
            check(await run(() => [{ errInUse: () => v }]), v)
        }
    })

    it(`should call the function once with only the key in use and without a receiver`, async function() {
        let calls = []
        let r = await run(() => [{
            errInUse: function(...args) {
                calls.push({ args, self: this })
                return `busy: ${args[0]}`
            },
        }])
        check(r, 'busy: c')
        assert.deepEqual(calls, [{ args: ['c'], self: undefined }])
    })

    it(`should release the keys taken by this call before calling the function`, async function() {
        let got = null
        let r = await run((cs) => [{
            errInUse: () => {
                got = [cs.checkWithSet('a'), cs.checkWithSet('b'), cs.checkWithSet('c')]
                return 'busy'
            },
        }])
        assert.deepEqual(got, [true, true, false])
        assert.equal(r.err, 'busy')
        assert.deepEqual(r.used, [true, true, true]) //函數內所占者不被本次呼叫釋放
    })

    it(`should use the default message and release the keys when the function throws`, async function() {
        for (let e of [new Error('boom'), null, undefined, 'x']) {
            check(await run(() => [{
                errInUse: () => {
                    throw e
                },
            }]), MSG)
        }
    })

    it(`should use the default message when the function returns undefined, null or an empty string`, async function() {
        for (let v of [undefined, null, '']) {
            check(await run(() => [{ errInUse: () => v }]), MSG)
        }
    })

    it(`should use the default message when the function returns a Promise, without an unhandled rejection`, async function() {
        let errs = []
        let onErr = (e) => errs.push(e)
        let ls = process.listeners('unhandledRejection')
        process.removeAllListeners('unhandledRejection')
        process.on('unhandledRejection', onErr)
        try {
            check(await run(() => [{
                errInUse: async () => {
                    throw new Error('later')
                },
            }]), MSG)
            check(await run(() => [{ errInUse: async () => 'later' }]), MSG)
            await new Promise((resolve) => setImmediate(() => setImmediate(resolve)))
        }
        finally {
            process.removeListener('unhandledRejection', onErr)
            for (let f of ls) {
                process.on('unhandledRejection', f)
            }
        }
        assert.equal(errs.length, 0)
    })

    it(`should use the default message when the function returns an object having only then, without calling its then`, async function() {
        let n = 0
        check(await run(() => [{
            errInUse: () => ({
                then: () => {
                    n++
                },
            }),
        }]), MSG)
        await new Promise((resolve) => setImmediate(resolve))
        assert.equal(n, 0)
    })

    it(`should use the default message when opt.errInUse is invalid or can not be read`, async function() {
        let bad = Object.defineProperty({}, 'errInUse', {
            enumerable: true,
            get: () => {
                throw new Error('can not read')
            },
        })
        for (let opt of [{ errInUse: '' }, { errInUse: 0 }, { errInUse: 5 }, { errInUse: false }, { errInUse: true }, { errInUse: NaN }, { errInUse: {} }, { errInUse: ['x'] }, { errInUse: new Error('x') }, bad]) {
            check(await run(() => [opt]), MSG)
        }
    })

    it(`should ignore opt which is not a plain object, and errInUse which is inherited`, async function() {
        class Opt {
            constructor() {
                this.errInUse = 'x'
            }
        }
        for (let opt of ['x', 5, true, ['x'], () => 'x', new Opt(), Object.create({ errInUse: 'x' })]) {
            check(await run(() => [opt]), MSG)
        }
    })

    it(`should warn once through funLog of its own opt only when opt.debug is true`, async function() {
        let logs = []
        let funLog = (...args) => logs.push(args)
        let info = { fn: 'wsemi cacheSt.setWithFree', reason: 'invalid', key: 'errInUse' }

        getOptReader.resetWarned()
        await run(() => [{ errInUse: 0, funLog }])
        await run(() => [{ errInUse: () => null, funLog }])
        await run(() => [{ errInUse: 0, debug: 'true', funLog }])
        assert.deepEqual(logs, [])

        await run(() => [{ errInUse: 'x', debug: true, funLog }])
        await run(() => [{ errInUse: () => 0, debug: true, funLog }])
        await run(() => [{ debug: true, funLog }])
        assert.deepEqual(logs, [])

        await run(() => [{ errInUse: 0, debug: true, funLog }])
        await run(() => [{ errInUse: '', debug: true, funLog }])
        assert.deepEqual(logs, [[WARN_TYPE, info]])

        logs = []
        await run(() => [{ errInUse: () => null, debug: true, funLog }])
        await run(() => [{ errInUse: () => '', debug: true, funLog }])
        assert.deepEqual(logs, [[WARN_RET, info]])

        getOptReader.resetWarned()
    })

    it(`should warn for an invalid errInUse even when no key is in use, and still run fn`, async function() {
        let logs = []
        getOptReader.resetWarned()
        let cs = create()
        let r = await cs.setWithFree(['a'], async () => 'done', { errInUse: 0, debug: true, funLog: (msg) => logs.push(msg) })
        getOptReader.resetWarned()
        assert.equal(r, 'done')
        assert.deepEqual(logs, [WARN_TYPE])
    })

    it(`should pass the rejection of fn through as it is and not call errInUse`, async function() {
        let e = new Error('z')
        for (let v of ['setWithFree: key in use: a', e, null, undefined]) {
            for (let errInUse of ['busy', null]) {
                let n = 0
                let cs = create()
                let got = []
                await cs.setWithFree(['a'], () => Promise.reject(v), {
                    errInUse: errInUse || (() => {
                        n++
                        return 'busy'
                    }),
                }).then(() => got.push('resolve'), (err) => got.push('reject', err))
                assert.equal(got[0], 'reject')
                assert.ok(got[1] === v, 'the value rejected by fn')
                assert.equal(n, 0)
                assert.equal(await cs.check('a'), false)
            }
        }
    })

    it(`should run only the first of two calls for the same key and let the next call run after it ends`, async function() {
        let cs = create()
        let free = null
        let gate = new Promise((resolve) => {
            free = resolve
        })
        let opt = { errInUse: 'saveInProgress' }
        let p1 = cs.setWithFree(['save'], () => gate, opt)
        let r2 = await cs.setWithFree(['save'], async () => 2, opt).then((v) => ['resolve', v], (err) => ['reject', err])
        assert.deepEqual(r2, ['reject', 'saveInProgress'])
        assert.equal(await cs.check('save'), true) //被拒者不釋放他人所占之key
        free(1)
        assert.equal(await p1, 1)
        assert.equal(await cs.setWithFree(['save'], async () => 3, opt), 3)
    })

})
