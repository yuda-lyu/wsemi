import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import { tmpPathOf } from '../src/_fsSafe.mjs'


//占用類錯誤之重試(R-FS-ATOMIC-01規則2)於不能同步等待之環境(瀏覽器主執行緒之Atomics.wait拋錯): 略過等待而照樣重試至opt.retries次, 用盡時回報原占用錯誤, 不以等待失敗之訊息蓋掉
//  規格〈同步與非同步模式之統一〉S6: 不默默改用另一種方式; 重試次數不因此改變
describe(`retry of a busy target where Atomics.wait is not allowed`, function() {

    let fdt = path.resolve('./test/_tmp/fsRetryNoSleep')
    let fp = (...n) => path.join(fdt, ...n)

    let wait = Atomics.wait
    let waits = []

    beforeEach(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
        fs.writeFileSync(fp('s.txt'), 'new')
        fs.writeFileSync(fp('t.txt'), 'old')
        waits = []
        Atomics.wait = (...args) => {
            waits.push(args[3])
            throw new TypeError('Atomics.wait cannot be called in this context')
        }
    })

    afterEach(function() {
        Atomics.wait = wait
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //mkFs, 前nBusy次改名拋占用錯誤, 其後照常
    let mkFs = (nBusy, code = 'EPERM') => {
        let st = { n: 0, errs: [] }
        let fsx = {
            ...fs,
            renameSync: (a, b) => {
                st.n++
                if (st.n <= nBusy) {
                    let e = Object.assign(new Error(`${code}: operation not permitted, rename '${a}' -> '${b}'`), { code })
                    st.errs.push(e)
                    throw e
                }
                return fs.renameSync(a, b)
            },
        }
        return { fsx, st }
    }

    let funs = {
        fsWriteTextAtomicCore: (o) => fsWriteTextAtomicCore(fp('t.txt'), 'new', o),
        fsCopyFileSafeCore: (o) => fsCopyFileSafeCore(fp('s.txt'), fp('t.txt'), o),
    }

    for (let [name, f] of Object.entries(funs)) {

        for (let [lab, o, nTry] of [['default retries', {}, 4], ['retries 0', { retries: 0 }, 1], ['retries 2', { retries: 2 }, 3]]) {
            it(`${name}, ${lab}, always busy: { error } of the busy error after ${nTry} attempts, one diagnosis, the target is unchanged and no temporary file is left`, function() {
                let logs = []
                let evs = []
                let { fsx, st } = mkFs(Infinity)
                let r = f({ fs: fsx, path, ...o, funLog: (...args) => logs.push(args), onTrace: (e) => evs.push(e) })
                assert.strict.deepStrictEqual(Object.keys(r), ['error'])
                assert.strict.strictEqual(r.error.code, 'EPERM')
                assert.strict.strictEqual(r.error.message, 'operation failed (code EPERM)')
                assert.strict.ok(r.cause === st.errs[nTry - 1])
                assert.strict.strictEqual(st.n, nTry)
                assert.strict.deepStrictEqual(waits, [50, 100, 150].slice(0, nTry - 1)) //每次重試前仍先試著等待, 第n次重試前為50*n毫秒
                assert.strict.strictEqual(logs.length, 1)
                assert.strict.deepStrictEqual(logs[0][1], { errType: 'Error', errCode: 'EPERM' })
                assert.strict.strictEqual(logs[0][2].step, 'commit')
                assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'retry').map((e) => e.code), new Array(nTry - 1).fill('EPERM'))
                assert.strict.deepStrictEqual(fs.readdirSync(fdt).sort(), ['s.txt', 't.txt'])
                assert.strict.strictEqual(fs.readFileSync(fp('t.txt'), 'utf8'), 'old')
            })
        }

        for (let nBusy of [1, 3]) {
            it(`${name}, busy ${nBusy} time(s): succeeds`, function() {
                let logs = []
                let { fsx, st } = mkFs(nBusy, 'EBUSY')
                let r = f({ fs: fsx, path, funLog: (...args) => logs.push(args) })
                assert.strict.strictEqual(r.error, undefined)
                assert.strict.strictEqual(st.n, nBusy + 1)
                assert.strict.deepStrictEqual(logs, [])
                assert.strict.deepStrictEqual(fs.readdirSync(fdt).sort(), ['s.txt', 't.txt'])
                assert.strict.strictEqual(fs.readFileSync(fp('t.txt'), 'utf8'), 'new')
            })
        }

    }

    it(`the temporary name has process number 0 when there is no global process, no pid, or reading it throws`, function() {
        let desc = Object.getOwnPropertyDescriptor(globalThis, 'process')
        let vs = [undefined, {}, { pid: 0 }, Object.defineProperty({}, 'pid', {
            get: () => {
                throw new Error('pid')
            }
        })]
        for (let v of vs) {
            let r = ''
            Object.defineProperty(globalThis, 'process', { value: v, configurable: true, writable: true })
            try {
                r = tmpPathOf('a/b.txt')
            }
            finally {
                Object.defineProperty(globalThis, 'process', desc)
            }
            assert.strict.match(r, /^a\/b\.txt\.0-[0-9a-z]+-[0-9a-z]+\.tmp$/)
        }
    })

})
