import assert from 'assert'
import cp from 'child_process'
import isPidAlive from '../src/isPidAlive.mjs'
import { revokedFn } from './tools/caseKit.mjs'


//規格(JSDoc): process.kill(pid, 0)探測; 成功為true, ESRCH為false, EPERM與其他錯誤為true; pid無效(非1~2147483647整數)回false且不探測

//withKill, 暫換process.kill為替身(記錄呼叫), 結束還原; 本檔任何案例皆不對他行程發訊號(替身內不呼叫真實kill)
let withKill = (impl, fn) => {
    let orig = process.kill
    let calls = []
    process.kill = (...args) => {
        calls.push(args)
        return impl(...args)
    }
    try {
        return { r: fn(), calls }
    }
    finally {
        process.kill = orig
    }
}

let errCode = (code) => {
    let e = new Error('x')
    e.code = code
    return e
}


describe(`isPidAlive`, function() {

    describe(`真行程(只探本行程與本測試所起之子行程)`, function() {

        it(`should be true for this process, as number or numeric string`, function() {
            assert.strict.strictEqual(isPidAlive(process.pid), true)
            assert.strict.strictEqual(isPidAlive(String(process.pid)), true)
            assert.strict.strictEqual(isPidAlive(` ${process.pid} `), true)
        })

        it(`should be true while a child of this test runs and false after it exits`, async function() {
            this.timeout(30000)
            let c = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, stdio: 'ignore' })
            await new Promise((resolve, reject) => {
                c.once('spawn', resolve)
                c.once('error', reject)
            })
            try {
                assert.strict.strictEqual(isPidAlive(c.pid), true)
            }
            finally {
                c.kill()
                await new Promise((resolve) => {
                    if (c.exitCode !== null || c.signalCode !== null) {
                        resolve()
                        return
                    }
                    c.once('exit', resolve)
                })
            }
            assert.strict.strictEqual(isPidAlive(c.pid), false)
        })

    })

    describe(`錯誤碼語意(process.kill以替身)`, function() {

        it(`should probe once with signal 0 and the numeric pid`, function() {
            let { r, calls } = withKill(() => true, () => isPidAlive(' 4242 '))
            assert.strict.strictEqual(r, true)
            assert.strict.deepStrictEqual(calls, [[4242, 0]])
        })

        it(`should be false only for ESRCH`, function() {
            let { r } = withKill(() => {
                throw errCode('ESRCH')
            }, () => isPidAlive(4242))
            assert.strict.strictEqual(r, false)
        })

        it(`should be true for EPERM and for any other failure`, function() {
            for (let thrown of [errCode('EPERM'), errCode('EINVAL'), errCode('EACCES'), new Error('no code'), 'text', null, undefined]) {
                let { r } = withKill(() => {
                    throw thrown
                }, () => isPidAlive(4242))
                assert.strict.strictEqual(r, true, String(thrown))
            }
        })

        it(`should be true when there is no process.kill to probe with`, function() {
            let orig = process.kill
            process.kill = undefined
            try {
                assert.strict.strictEqual(isPidAlive(4242), true)
            }
            finally {
                process.kill = orig
            }
        })

    })

    describe(`無效pid不探測`, function() {

        it(`should be false and never call process.kill for invalid pids (including 0 and negatives)`, function() {
            let bad = [0, -1, -4242, 1.5, 2147483648, 9007199254740992, NaN, Infinity, -Infinity, '', ' ', 'abc', '0x10', '1e', '12px', null, undefined, true, false, [], [1], {}, Object(5), Object('5'), BigInt(5), Symbol('p'), () => 1, revokedFn()]
            for (let v of bad) {
                let { r, calls } = withKill(() => true, () => isPidAlive(v))
                assert.strict.strictEqual(r, false)
                assert.strict.strictEqual(calls.length, 0)
            }
        })

        it(`should accept the whole valid range 1 to 2147483647`, function() {
            for (let v of [1, 2147483647, '1', '2147483647', '1.0', '4.2e5']) {
                let { r, calls } = withKill(() => true, () => isPidAlive(v))
                assert.strict.strictEqual(r, true)
                assert.strict.strictEqual(calls.length, 1)
                assert.strict.strictEqual(calls[0][0], Number(v))
            }
        })

    })

})
