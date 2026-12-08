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

    //spec: fn非函數時於呼叫當下同步拋出Error('invalid fn: must be a function')
    it(`should throw 'invalid fn: must be a function' synchronously when fn is not a function`, function() {
        assert.throws(() => pm2resolve('abc'), { message: 'invalid fn: must be a function' })
    })

})
