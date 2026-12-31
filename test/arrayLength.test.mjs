import assert from 'assert'
import fs from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import pmSeries from '../src/pmSeries.mjs'
import pmMap from '../src/pmMap.mjs'
import pmChain from '../src/pmChain.mjs'
import blobs2u8arrs from '../src/blobs2u8arrs.mjs'
import blobs2b64s from '../src/blobs2b64s.mjs'
import files2data from '../src/files2data.mjs'
import fsMergeFiles from '../src/fsMergeFiles.mjs'
import execProcess from '../src/execProcess.mjs'
import execCli from '../src/execCli.mjs'
import execCliSession from '../src/execCliSession.mjs'
import execCliJsonRpc from '../src/execCliJsonRpc.mjs'
import execCliJsonFile from '../src/execCliJsonFile.mjs'
import isArrayLengthOk from '../src/_arrayLength.mjs'
import { collectUnhandled, settleOf } from './tools/callbackKit.mjs'


//規則R-ARRAY-LENGTH-01(排程第845項②、第867項): 陣列Proxy之length非合法陣列長度(0~2^32-1之整數)或小於自有可列舉索引鍵(小於2^32-1者)所示者,
//  以各函數之固定訊息回報(不回顯值), 不呼叫任何任務、不讀寫檔案、不啟動子程序; 真陣列與透明Proxy行為不變. importResources之案在callbackErrors.test.mjs


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'arrayLength')


//BAD_LENGTHS, 兩元素陣列之不可信length; 0與1為少報(修前靜默略過元素)
let BAD_LENGTHS = [NaN, -1, 1.5, '2', 4294967296, Infinity, undefined, null, 0, 1]


//lying, length讀取回len之陣列Proxy
function lying(arr, len) {
    return new Proxy(arr, {
        get: (t, k, r) => (k === 'length' ? len : Reflect.get(t, k, r)),
    })
}


//withFileReader, 假window與FileReader(回data url), 供blob系於Node執行; onRead於讀取啟動時被呼叫(供順序斷言)
async function withFileReader(fn, onRead = () => {}) {
    let hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window')
    let rawWindow = globalThis.window
    let hadFR = Object.prototype.hasOwnProperty.call(globalThis, 'FileReader')
    let rawFR = globalThis.FileReader
    globalThis.window = { document: {} }
    globalThis.FileReader = class FileReader {
        readAsDataURL(bb) {
            onRead(bb)
            this.result = `data:${bb.type};base64,B64-${bb.size}`
            setTimeout(() => this.onload(), 0)
        }

        readAsArrayBuffer(bb) {
            bb.arrayBuffer().then((ab) => {
                this.result = ab
                this.onload()
            })
        }
    }
    try {
        return await fn()
    }
    finally {
        if (hadWindow) {
            globalThis.window = rawWindow
        }
        else {
            delete globalThis.window
        }
        if (hadFR) {
            globalThis.FileReader = rawFR
        }
        else {
            delete globalThis.FileReader
        }
    }
}


describe(`R-ARRAY-LENGTH-01 陣列Proxy之length(第845項②、第867項)`, function() {

    //第4欄為稀疏陣列[ , 5, ]之既有結果(pmSeries跳過空洞, pmMap保留)
    let cases = [
        ['pmSeries', (v, fun) => pmSeries(v, fun), 'invalid rs: must be an array or an object', [5]],
        ['pmMap', (v, fun) => pmMap(v, fun), 'invalid rs: must be an array or an object', ['hole', 5, 'hole']],
    ]
    for (let [name, run, msg, expSparse] of cases) {
        it(`${name}: 不可信之length以固定訊息reject, fun一次都不呼叫`, async function() {
            for (let len of BAD_LENGTHS) {
                let n = 0
                let r = await settleOf(run(lying([1, 2], len), () => {
                    n++
                }))
                assert.strictEqual(r.state, 'rejected', `len=${String(len)}`)
                assert.strictEqual(r.v, msg, `len=${String(len)}`)
                assert.strictEqual(n, 0, `len=${String(len)}`)
            }
            //空陣列無索引鍵可比對, 非法值只靠值域檢查擋下
            for (let len of [-1, 1.5, NaN, '0', 4294967296]) {
                let r = await settleOf(run(lying([], len), (v) => v))
                assert.strictEqual(r.v, msg, `empty len=${String(len)}`)
            }
        })

        it(`${name}: 未給fun之Promise陣列被拒收時, 元素之拒絕標記已處理(無未處理之拒絕)`, async function() {
            let { res, unhandled } = await collectUnhandled(() => {
                let arr = [Promise.reject(new Error('a')), Promise.reject(new Error('b'))]
                return settleOf(run(lying(arr, 1)))
            })
            assert.strictEqual(res.v, msg)
            assert.deepStrictEqual(unhandled, [])
        })

        it(`${name}: 真陣列(空、稀疏、帶非索引鍵與2^32-1以上之數字鍵)與透明Proxy照舊(守門)`, async function() {
            let keys = [7]
            keys.foo = 1
            keys['01'] = 1
            keys[4294967295] = 1
            keys['9999999999'] = 1
            let sparse = new Array(3)
            sparse[1] = 5
            let f = (v) => v
            assert.deepStrictEqual(await run([], f), [])
            assert.deepStrictEqual(await run(keys, f), [7])
            assert.deepStrictEqual(await run(new Proxy([1, 2], {}), f), [1, 2])
            assert.deepStrictEqual(await run(sparse, (v) => (v === undefined ? 'hole' : v)), expSparse)
        })

        it(`${name}: length只讀一次, 檢查之值即走訪之值`, async function() {
            let reads = 0
            let p = new Proxy([1, 2], {
                get: (t, k, r) => {
                    if (k === 'length') {
                        reads++
                        return reads === 1 ? 2 : 0
                    }
                    return Reflect.get(t, k, r)
                },
            })
            assert.deepStrictEqual(await run(p, (v) => v), [1, 2])
        })

        it(`${name}: 拒收時某元素之getter拋錯不改拒絕值, 其後之Promise仍標記已處理`, async function() {
            let { res, unhandled } = await collectUnhandled(() => {
                let arr = [Promise.reject(new Error('a')), null, Promise.reject(new Error('b'))]
                Object.defineProperty(arr, 1, {
                    enumerable: true,
                    configurable: true,
                    get: () => {
                        throw new Error('getter boom')
                    },
                })
                return settleOf(run(lying(arr, 1)))
            })
            assert.strictEqual(res.state, 'rejected')
            assert.strictEqual(res.v, msg)
            assert.deepStrictEqual(unhandled, [])
        })
    }

    it(`isArrayLengthOk: 值域上界為2^32-1, 最大索引鍵亦納入比對`, function() {
        assert.strictEqual(isArrayLengthOk([], 4294967295), true)
        assert.strictEqual(isArrayLengthOk([], 4294967296), false)
        let a = []
        a[4294967294] = 1
        assert.strictEqual(isArrayLengthOk(a, 4294967295), true)
        assert.strictEqual(isArrayLengthOk(a, 1), false)
    })

    it(`pmChain: 不可信之length以固定訊息reject, 任一函數都不呼叫; 真陣列照舊`, async function() {
        let n = 0
        let f = (v) => {
            n++
            return v + 1
        }
        for (let len of BAD_LENGTHS) {
            let r = await settleOf(pmChain(lying([f, f], len), 0))
            assert.strictEqual(r.v, 'invalid pms: must be an array', `len=${String(len)}`)
        }
        assert.strictEqual(n, 0)
        assert.strictEqual(await pmChain([f, f], 0), 2)
    })

    let blobCases = [
        ['blobs2u8arrs', blobs2u8arrs, 'invalid bbs: must be an array', () => [new Blob(['ab']), new Blob(['c'])]],
        ['blobs2b64s', blobs2b64s, 'invalid bbs: must be an array', () => [new Blob(['ab']), new Blob(['c'])]],
        ['files2data', files2data, 'invalid files: must be an array of File', () => [new File(['ab'], 'a.txt'), new File(['c'], 'b.txt')]],
    ]
    for (let [name, fun, msg, make] of blobCases) {
        it(`${name}: 不可信之length以固定訊息reject(不同步拋出); 透明Proxy與真陣列照舊`, async function() {
            await withFileReader(async () => {
                for (let len of BAD_LENGTHS) {
                    let p
                    assert.doesNotThrow(() => {
                        p = fun(lying(make(), len))
                    }, `len=${String(len)}`)
                    let r = await settleOf(p)
                    assert.strictEqual(r.state, 'rejected', `len=${String(len)}`)
                    assert.strictEqual(r.v, msg, `len=${String(len)}`)
                }
                let a = await fun(make())
                let b = await fun(new Proxy(make(), {}))
                assert.strictEqual(a.length, 2)
                assert.deepStrictEqual(b, a)
                assert.deepStrictEqual(await fun([]), [])
            })
        })
    }

    for (let [name, fun] of [['blobs2u8arrs', blobs2u8arrs], ['blobs2b64s', blobs2b64s]]) {
        it(`${name}: 逐一取值後即啟動該元素之讀取(順序不變, 守門)`, async function() {
            let log = []
            class LogBlob extends Blob {
                constructor(tag) {
                    super([tag])
                    this.tag = tag
                }

                arrayBuffer() {
                    log.push(`read ${this.tag}`)
                    return super.arrayBuffer()
                }
            }
            let arr = []
            for (let i of [0, 1]) {
                let bb = new LogBlob(`b${i}`)
                Object.defineProperty(arr, i, {
                    enumerable: true,
                    get: () => {
                        log.push(`get ${i}`)
                        return bb
                    },
                })
            }
            let onRead = (bb) => {
                log.push(`read ${bb.tag}`)
            }
            await withFileReader(async () => {
                await fun(arr)
            }, onRead)
            assert.deepStrictEqual(log, ['get 0', 'read b0', 'get 1', 'read b1'])
        })
    }

    it(`files2data: 第一個非File元素即回報, 其後之元素不讀(守門)`, async function() {
        let arr = [null, 0]
        Object.defineProperty(arr, 1, {
            enumerable: true,
            get: () => {
                throw new Error('getter boom')
            },
        })
        let r = await settleOf(files2data(arr))
        assert.strictEqual(r.v, 'invalid files[0]: must be a File')
    })

    it(`blobs2u8arrs: 讀取length之屬性描述之陷阱拋錯以固定訊息reject`, async function() {
        let p = new Proxy([new Blob(['a'])], {
            getOwnPropertyDescriptor: () => {
                throw new Error('desc boom')
            },
        })
        let r = await settleOf(blobs2u8arrs(p))
        assert.strictEqual(r.v, 'invalid bbs: must be an array')
    })

    describe(`fsMergeFiles(真實檔案)`, function() {

        before(function() {
            fs.rmSync(fdFix, { recursive: true, force: true })
            fs.mkdirSync(fdFix, { recursive: true })
        })

        after(function() {
            fs.rmSync(fdFix, { recursive: true, force: true })
        })

        let mk = (tag) => {
            let a = join(fdFix, `${tag}-a.part`)
            let b = join(fdFix, `${tag}-b.part`)
            fs.writeFileSync(a, 'AA')
            fs.writeFileSync(b, 'BB')
            return [a, b]
        }

        it(`不可信之length(含少報與NaN)以固定訊息reject: 不建立輸出、不刪任何切片`, async function() {
            let i = 0
            for (let len of [NaN, 1, 1.5, '2', 4294967296]) {
                let tag = `bad${i++}`
                let parts = mk(tag)
                let out = join(fdFix, `${tag}.out`)
                let r = await settleOf(fsMergeFiles(lying(parts, len), out))
                assert.strictEqual(r.state, 'rejected', `len=${String(len)}`)
                assert.strictEqual(r.v, 'invalid fpsIn: must be a non-empty array', `len=${String(len)}`)
                assert.strictEqual(fs.existsSync(out), false, `len=${String(len)}`)
                assert.deepStrictEqual(parts.map((p) => fs.existsSync(p)), [true, true], `len=${String(len)}`)
            }
        })

        it(`逐次讀得不同length(判型時2、檢核時0)以固定訊息reject, 不建立空輸出`, async function() {
            let reads = 0
            let p = new Proxy([], {
                get: (t, k, r) => {
                    if (k === 'length') {
                        reads++
                        return reads <= 2 ? 2 : 0
                    }
                    return Reflect.get(t, k, r)
                },
            })
            let out = join(fdFix, 'seq.out')
            let r = await settleOf(fsMergeFiles(p, out))
            assert.strictEqual(r.v, 'invalid fpsIn: must be a non-empty array')
            assert.strictEqual(fs.existsSync(out), false)
        })

        it(`帶Symbol.toStringTag之偽陣列物件照舊reject: 不建立輸出、不刪任何切片(守門)`, async function() {
            let parts = mk('fake')
            let fake = { [Symbol.toStringTag]: 'Array', length: 2, 0: parts[0], 1: parts[1] }
            let out = join(fdFix, 'fake.out')
            let r = await settleOf(fsMergeFiles(fake, out))
            assert.strictEqual(r.state, 'rejected')
            assert.strictEqual(fs.existsSync(out), false)
            assert.deepStrictEqual(parts.map((p) => fs.existsSync(p)), [true, true])
        })

        it(`真陣列與透明Proxy照舊合併(守門)`, async function() {
            for (let [tag, wrap] of [['real', (v) => v], ['proxy', (v) => new Proxy(v, {})]]) {
                let out = join(fdFix, `${tag}.out`)
                await fsMergeFiles(wrap(mk(tag)), out)
                assert.strictEqual(fs.readFileSync(out, 'utf8'), 'AABB', tag)
            }
        })

    })

    //少報與小數(修前即以缺漏之參數啟動); 不以NaN實跑: 修前會以空參數啟動node而等待stdin
    describe(`exec家族(真子程序)`, function() {
        this.timeout(60000)

        let fd = join(__dirname, '_tmp', 'arrayLengthExec')
        let script = join(fd, 'mark.cjs')
        let fpRan = join(fd, 'ran.txt')
        let LENS = [1, 1.5, '2']
        let msgArgs = 'invalid args: must be a readable array'

        before(function() {
            fs.rmSync(fd, { recursive: true, force: true })
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(script, `require('fs').writeFileSync(require('path').join(__dirname, 'ran.txt'), 'x')\n`)
        })

        beforeEach(function() {
            fs.rmSync(fpRan, { force: true })
        })

        after(function() {
            fs.rmSync(fd, { recursive: true, force: true })
        })

        it(`execProcess: 以固定訊息reject, 不啟動子程序; 透明Proxy照舊啟動`, async function() {
            for (let len of LENS) {
                let r = await settleOf(execProcess(process.execPath, lying([script, 'x'], len)))
                assert.strictEqual(r.state, 'rejected', `len=${String(len)}`)
                assert.strictEqual(r.v, 'invalid args: must be an array or a string', `len=${String(len)}`)
                assert.strictEqual(fs.existsSync(fpRan), false, `len=${String(len)}`)
            }
            await execProcess(process.execPath, new Proxy([script, 'x'], {}))
            assert.strictEqual(fs.existsSync(fpRan), true)
        })

        it(`execCli: 回ok false之固定訊息, 不啟動子程序; 透明Proxy照舊啟動`, async function() {
            for (let len of LENS) {
                let r = await execCli(process.execPath, lying([script, 'x'], len), { timeoutMs: 30000 })
                assert.strictEqual(r.ok, false, `len=${String(len)}`)
                assert.strictEqual(r.error, msgArgs, `len=${String(len)}`)
                assert.strictEqual(fs.existsSync(fpRan), false, `len=${String(len)}`)
            }
            let r = await execCli(process.execPath, new Proxy([script, 'x'], {}), { timeoutMs: 30000 })
            assert.strictEqual(r.ok, true)
        })

        it(`execCliSession: stop()回固定訊息, 不啟動子程序`, async function() {
            for (let len of LENS) {
                let s = execCliSession(process.execPath, lying([script, 'x'], len))
                let r = await s.stop()
                assert.strictEqual(r.error, msgArgs, `len=${String(len)}`)
                assert.strictEqual(fs.existsSync(fpRan), false, `len=${String(len)}`)
            }
        })

        it(`execCliJsonRpc: args與requests不可信者回固定訊息, 不啟動子程序`, async function() {
            for (let len of LENS) {
                let a = await execCliJsonRpc(process.execPath, lying([script, 'x'], len), [{ notify: 'a' }], { timeoutMs: 30000 })
                assert.strictEqual(a.ok, false, `len=${String(len)}`)
                assert.strictEqual(a.error.endsWith(msgArgs), true, `len=${String(len)}`)
            }
            for (let len of [1, 1.5, '2', NaN, -1]) {
                let r = await execCliJsonRpc(process.execPath, [script], lying([{ notify: 'a' }, { notify: 'b' }], len), { timeoutMs: 30000 })
                assert.strictEqual(r.errorType, 'params', `len=${String(len)}`)
                assert.strictEqual(r.error, 'invalid requests: must be a readable array', `len=${String(len)}`)
            }
            assert.strictEqual(fs.existsSync(fpRan), false)
        })

        it(`execCliJsonFile: opt.args不可信者回失敗物件, 不啟動子程序`, async function() {
            for (let len of LENS) {
                let r = await execCliJsonFile({ script, outputPath: join(fd, 'o.json'), exe: process.execPath, args: lying(['a', 'b'], len), timeoutMs: 30000 })
                assert.deepStrictEqual(r, { status: 'error', message: 'invalid opt.args: must be a readable array', failReason: 'params' }, `len=${String(len)}`)
                assert.strictEqual(fs.existsSync(fpRan), false, `len=${String(len)}`)
            }
        })

    })

})
