import assert from 'assert'
import pm2resolve from '../src/pm2resolve.mjs'
import pmConvertResolve from '../src/pmConvertResolve.mjs'


describe(`pm2resolve`, function() {

    //行為之完整測試見pmConvertResolve.test.mjs; 本檔釘住JSDoc所載之別名關係與範例(排程第993項)

    //spec: 與pmConvertResolve為同一個函數(pm2resolve === pmConvertResolve)
    it(`should be the same function as pmConvertResolve`, function() {
        assert.strict.equal(pm2resolve, pmConvertResolve)
    })

    //spec: 範例, resolve之值為{ state: 'success', msg }、reject之值為{ state: 'error', msg }
    it(`should resolve { state: 'success', msg } and { state: 'error', msg } as in the JSDoc example`, async function() {
        let fun = (c) => {
            return new Promise((resolve, reject) => {
                if (c === 'ok') {
                    resolve('fun: ' + c)
                }
                else {
                    reject('fun: ' + c)
                }
            })
        }
        assert.strict.deepStrictEqual(await pm2resolve(fun)('ok'), { state: 'success', msg: 'fun: ok' })
        assert.strict.deepStrictEqual(await pm2resolve(fun)('abc'), { state: 'error', msg: 'fun: abc' })
    })

    //spec: 收下已在手上之值, pm2resolve(() => v)()不加await, 該值為Promise者其後失敗不成為未處理之rejection; 對照: 不收下者會發生
    it(`should mark a value at hand as handled by pm2resolve(() => v)()`, async function() {
        let turn = () => new Promise((resolve) => setImmediate(resolve))
        let run = async (take) => {
            let msgs = []
            let on = (err) => {
                msgs.push(err.message)
            }
            let olds = process.listeners('unhandledRejection') //mocha之監聽器會以該錯誤中止執行
            process.removeAllListeners('unhandledRejection')
            process.on('unhandledRejection', on)
            try {
                take(Promise.reject(new Error('later')))
                await turn()
                await turn()
            }
            finally {
                process.removeListener('unhandledRejection', on)
                olds.forEach((f) => process.on('unhandledRejection', f))
            }
            return msgs
        }
        assert.strict.deepStrictEqual(await run((v) => {
            pm2resolve(() => v)()
        }), [])
        assert.strict.deepStrictEqual(await run(() => {}), ['later'])
    })

    //spec: 不適用之情形: 只有then之物件以其本身為成功之值而不執行, 包一層async函數者等其結果; { reason: 'cancelled' }之原值不保留; 以null失敗者msg為null
    it(`should give the values described for the cases where it is not suitable`, async function() {
        let n = 0
        let query = {
            then: (resolve) => {
                n++
                resolve('rows')
            },
        }
        let r = await pm2resolve(() => query)()
        assert.strict.deepStrictEqual([r.state, r.msg === query, n], ['success', true, 0])
        assert.strict.deepStrictEqual(await pm2resolve(async () => await query)(), { state: 'success', msg: 'rows' })
        assert.strict.deepStrictEqual(await pm2resolve(() => Promise.reject({ reason: 'cancelled', id: 7 }))(), { state: 'cancelled', msg: '' }) //eslint-disable-line prefer-promise-reject-errors
        assert.strict.deepStrictEqual(await pm2resolve(() => Promise.reject(null))(), { state: 'error', msg: null }) //eslint-disable-line prefer-promise-reject-errors
    })

    //spec: fn非函數時於呼叫當下同步拋出Error('invalid fn: must be a function')
    it(`should throw 'invalid fn: must be a function' synchronously when fn is not a function`, function() {
        assert.throws(() => pm2resolve('abc'), { message: 'invalid fn: must be a function' })
    })

})
