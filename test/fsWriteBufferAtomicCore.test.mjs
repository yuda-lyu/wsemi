import fs from 'fs'
import vm from 'vm'
import assert from 'assert'
import { fileURLToPath } from 'url'
import path, { dirname, join, basename, resolve } from 'path'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, rmLink } from './tools/linkSandbox.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'fsWriteBufferAtomicCore') //測試夾具, after刪除
let runner = join(__dirname, 'tools', 'fsWriteBufferAtomicRunner.mjs')

let nCase = 0
let newDir = () => {
    nCase++
    let d = join(fdFix, `c${nCase}`)
    fs.mkdirSync(d, { recursive: true })
    return d
}

let err = (code, msg = 'x') => {
    return Object.assign(new Error(`${code}: ${msg}`), { code })
}

//可控之fs替身: 取自真實fs, mkdirSync/writeFileSync/renameSync/unlinkSync逐次記錄呼叫(calls之每項為[方法名, ...引數]), hooks[名稱](orig, args, n)可改寫第n次(由1起算)呼叫之行為
let mkFs = (hooks = {}) => {
    let calls = []
    let counts = {}
    let f = { ...fs }
    for (let k of ['mkdirSync', 'writeFileSync', 'renameSync', 'unlinkSync']) {
        let orig = fs[k]
        f[k] = (...a) => {
            counts[k] = (counts[k] || 0) + 1
            calls.push([k, ...a])
            if (hooks[k]) {
                return hooks[k](orig, a, counts[k])
            }
            return orig(...a)
        }
    }
    return { fs: f, calls, count: (k) => counts[k] || 0 }
}

let tmps = (d) => fs.readdirSync(d).filter((v) => v.endsWith('.tmp'))
let rd = (fp) => fs.readFileSync(fp) //Buffer, 不經編碼

//eq, 逐位元組相同(實際值為二進位, 失敗時不以inspect組訊息: 以assert.ok加固定訊息, 不內插該值)
let eq = (actual, want, msg) => {
    assert.ok(Buffer.from(actual).equals(Buffer.from(want)), `bytes differ: ${msg}`)
}

//事件收集(含凍結檢查)
let mkTrace = () => {
    let evs = []
    return {
        evs,
        onTrace: (e) => {
            assert.ok(Object.isFrozen(e), 'trace event must be frozen')
            evs.push(e)
        },
    }
}
let types = (evs) => evs.map((e) => e.type)
let done = (evs) => evs.filter((e) => e.type === 'done')


//內容夾具: 逐筆相異, 且經utf-8字串往返或換行轉換即改變
//  ALL256: 位元組值0~255各一個(0x80~0xff單獨出現皆非合法之utf-8)
//  NASTY: BOM、CRLF、單獨之LF與CR、NUL、0x1a、過長編碼(c0 80)、代理對(ed a0 80)、5位元組起首(f8…)、ff fe、截斷之起首(c3)
//  NEW12: 12位元組, 皆為非法之utf-8位元組
let ALL256 = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
let NASTY = Buffer.from([0xef, 0xbb, 0xbf, 0x0d, 0x0a, 0x0a, 0x0d, 0x00, 0x1a, 0xc0, 0x80, 0xed, 0xa0, 0x80, 0xf8, 0x88, 0x80, 0x80, 0x80, 0xff, 0xfe, 0xc3])
let NEW12 = Buffer.from([0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xfb])
let OLD = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07])


describe(`fsWriteBufferAtomicCore`, function() {

    this.timeout(120000)

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true })
        fs.mkdirSync(fdFix, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdFix, { recursive: true, force: true })
    })

    //鑑別力之前提(若不成立, 以utf-8字串往返之變異將測不到): 內容經字串往返後位元組必改變
    describe(`夾具之前提`, function() {

        it(`premise: a round trip through a utf-8 string changes ALL256 and NASTY (otherwise a lossy write could not be told from a byte-exact one)`, function() {
            assert.ok(!Buffer.from(ALL256.toString('utf8'), 'utf8').equals(ALL256), 'ALL256 must not survive a utf-8 round trip')
            assert.ok(!Buffer.from(NASTY.toString('utf8'), 'utf8').equals(NASTY), 'NASTY must not survive a utf-8 round trip')
            assert.ok(!Buffer.from(NEW12.toString('utf8'), 'utf8').equals(NEW12), 'NEW12 must not survive a utf-8 round trip')
            assert.strictEqual(new Set(ALL256).size, 256)
        })

    })

    //規格(R-FS-ATOMIC-02): 暫存檔為同目錄 ${file}.${pid}-${base36時間}-${隨機4碼}.tmp; fs.writeFileSync(tmp, buf)不帶編碼; renameSync(tmp, file)成功回file; 信封式
    describe(`成功路徑`, function() {

        it(`should write the buffer as is to a same-folder temp file named <fp>.<pid>-<time36>-<rand4>.tmp (created exclusively with { flag: 'wx' }, no string encoding, the very bytes), then rename it onto fp, and return { success: fp }`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            let { fs: f, calls } = mkFs()
            let r = fsWriteBufferAtomicCore(fp, NASTY, { fs: f })
            assert.strict.deepStrictEqual(r, { success: fp })
            eq(rd(fp), NASTY, 'NASTY')
            let w = calls.filter((c) => c[0] === 'writeFileSync')
            let rn = calls.filter((c) => c[0] === 'renameSync')
            assert.strict.deepStrictEqual([w.length, rn.length], [1, 1])
            assert.strict.deepStrictEqual(w[0][3], { flag: 'wx' }, 'writeFileSync(tmp, bytes, { flag: wx }): exclusive, no encoding') //774b(審計§1第3、13列)
            assert.ok(w[0][2] instanceof Uint8Array && typeof w[0][2] !== 'string', 'the bytes are handed as a Uint8Array (no conversion through a string)')
            eq(w[0][2], NASTY, 'the bytes handed to writeFileSync equal the input')
            let tmp = w[0][1]
            assert.ok(tmp.startsWith(`${fp}.${process.pid}-`) && tmp.endsWith('.tmp'), basename(tmp))
            assert.ok(/\.\d+-[0-9a-z]+-[0-9a-z]{1,4}\.tmp$/.test(tmp), basename(tmp))
            assert.strict.deepStrictEqual(dirname(tmp), dirname(fp)) //同資料夾
            assert.strict.deepStrictEqual(rn[0].slice(1), [tmp, fp])
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`should write every byte value 0..255 and invalid utf-8 / BOM / CRLF / NUL sequences byte for byte (no encoding or newline conversion)`, function() {
            let d = newDir()
            for (let [name, buf] of [['ALL256', ALL256], ['NASTY', NASTY], ['NEW12', NEW12]]) {
                let fp = join(d, `${name}.bin`)
                assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, buf, { fs }), { success: fp })
                eq(rd(fp), buf, name)
                assert.strict.deepStrictEqual(fs.statSync(fp).size, buf.length)
            }
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`should accept a plain Uint8Array, a Buffer, and views with a non-zero byteOffset (only the viewed range is written)`, function() {
            let d = newDir()
            let ab = new ArrayBuffer(16)
            let full = new Uint8Array(ab)
            for (let i = 0; i < 16; i++) {
                full[i] = 100 + i //逐筆相異
            }
            let cases = [
                ['Uint8Array', new Uint8Array([9, 8, 7, 0, 255]), [9, 8, 7, 0, 255]],
                ['Buffer', Buffer.from([1, 128, 255, 0]), [1, 128, 255, 0]],
                ['Uint8Array view', new Uint8Array(ab, 3, 5), [103, 104, 105, 106, 107]],
                ['Buffer view', Buffer.from(ab, 6, 4), [106, 107, 108, 109]],
                ['subarray', ALL256.subarray(250), [250, 251, 252, 253, 254, 255]],
            ]
            for (let [name, buf, want] of cases) {
                let fp = join(d, `${name.replace(' ', '_')}.bin`)
                assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, buf, { fs }), { success: fp }, name)
                eq(rd(fp), want, name)
            }
        })

        it(`should accept a Uint8Array created in another realm (vm context) and a subclass of Uint8Array (judged by the internal slot, not by instanceof)`, function() {
            let d = newDir()
            let other = vm.runInNewContext('new Uint8Array([4, 5, 6, 250])')
            assert.ok(!(other instanceof Uint8Array), 'premise: a cross-realm Uint8Array is not an instance of this realm Uint8Array')
            let fp = join(d, 'x.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, other, { fs }), { success: fp })
            eq(rd(fp), [4, 5, 6, 250], 'cross-realm')
            class MyU8 extends Uint8Array {}
            let fp2 = join(d, 'y.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp2, new MyU8([7, 8, 9]), { fs }), { success: fp2 })
            eq(rd(fp2), [7, 8, 9], 'subclass')
        })

        it(`should use a different temp name on every call (no collision between calls)`, function() {
            let d = newDir()
            let names = new Set()
            for (let i = 0; i < 20; i++) {
                let { fs: f, calls } = mkFs()
                fsWriteBufferAtomicCore(join(d, 'a.bin'), Buffer.from([i, 255 - i]), { fs: f })
                names.add(calls.find((c) => c[0] === 'writeFileSync')[1])
            }
            assert.ok(names.size >= 19, `distinct temp names: ${names.size}`) //時間戳加4碼隨機, 極小機率碰撞
        })

        it(`should overwrite an existing file with the complete new bytes and create missing parent folders`, function() {
            let d = newDir()
            let fp = join(d, 'x', 'y', 'z.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, OLD, { fs }), { success: fp })
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, NEW12, { fs }), { success: fp })
            eq(rd(fp), NEW12, 'second write replaces the whole content (the new one is longer, then shorter)')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, Buffer.from([0xaa]), { fs }), { success: fp })
            eq(rd(fp), [0xaa], 'shorter content leaves no tail of the old one')
            assert.strict.deepStrictEqual(tmps(dirname(fp)), [])
        })

        it(`should accept a zero-length buffer (a zero-length file), replacing a non-empty file`, function() {
            let d = newDir()
            let fp = join(d, 'e.bin')
            fs.writeFileSync(fp, OLD)
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, Buffer.alloc(0), { fs }), { success: fp })
            assert.strict.deepStrictEqual(fs.statSync(fp).size, 0)
            let fp2 = join(d, 'e2.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp2, new Uint8Array(0), { fs }), { success: fp2 })
            assert.strict.deepStrictEqual(fs.statSync(fp2).size, 0)
        })

        it(`should not carry the overwritten key on the normal success path`, function() {
            let d = newDir()
            let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs, fallbackOverwrite: true })
            assert.strict.deepStrictEqual(Object.keys(r), ['success'])
        })

    })

    //規格(R-FS-ATOMIC-01規則2): rename失敗且錯誤碼在EPERM/EBUSY/EACCES時重試(間隔50、100、150…ms,至多retries次); 非占用類錯誤立即停止
    describe(`占用類錯誤重試`, function() {

        for (let code of ['EPERM', 'EBUSY', 'EACCES']) {
            it(`should retry rename on ${code} with intervals 50, 100, 150 ms and succeed on the 4th attempt (retries=3 by default)`, function() {
                let d = newDir()
                let fp = join(d, 'a.bin')
                fs.writeFileSync(fp, OLD)
                let { fs: f, count } = mkFs({
                    renameSync: (orig, a, n) => {
                        if (n <= 3) {
                            throw err(code)
                        }
                        return orig(...a)
                    },
                })
                let { evs, onTrace } = mkTrace()
                let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace })
                assert.strict.deepStrictEqual(r, { success: fp })
                eq(rd(fp), NEW12, code)
                assert.strict.deepStrictEqual(count('renameSync'), 4)
                assert.strict.deepStrictEqual(evs, [ //事件帶step(同Safe系, 774b)
                    { type: 'attempt', step: 'commit', n: 1 },
                    { type: 'retry', step: 'commit', n: 2, ms: 50, code },
                    { type: 'attempt', step: 'commit', n: 2 },
                    { type: 'retry', step: 'commit', n: 3, ms: 100, code },
                    { type: 'attempt', step: 'commit', n: 3 },
                    { type: 'retry', step: 'commit', n: 4, ms: 150, code },
                    { type: 'attempt', step: 'commit', n: 4 },
                    { type: 'done', ok: true, reason: 'renamed' },
                ])
                assert.strict.deepStrictEqual(tmps(d), [])
            })
        }

        it(`should really wait between retries (lower bound only: at least the sum of the intervals 50 + 100 ms; load can only lengthen it)`, function() {
            let d = newDir()
            let { fs: f } = mkFs({
                renameSync: () => {
                    throw err('EBUSY')
                }
            })
            let t0 = process.hrtime.bigint()
            let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f, retries: 2 })
            let ms = Number(process.hrtime.bigint() - t0) / 1e6
            assert.ok(r.error)
            assert.ok(ms >= 145, `elapsed ${ms} ms`) //下界(留5 ms給計時粒度)
        })

        it(`should give up after retries are exhausted: return { error } with the LAST rename error, keep the old bytes, remove the temp file`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let k = 0
            let { fs: f, count } = mkFs({
                renameSync: () => {
                    k++
                    throw err(k < 4 ? 'EBUSY' : 'EPERM', `n${k}`) //前3次EBUSY, 第4次(最後一次)EPERM, 同為占用類而皆重試; 以code辨別最後一次之錯誤
                }
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace })
            assert.strict.deepStrictEqual(Object.keys(r), ['error'])
            assert.strict.deepStrictEqual(r.error.code, 'EPERM') //最後一次(第4次)之錯誤
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code EPERM)') //原生錯誤為新建之Error, 固定訊息, 只保留code
            assert.strict.deepStrictEqual(count('renameSync'), 4)
            eq(rd(fp), OLD, 'old bytes kept')
            assert.strict.deepStrictEqual(tmps(d), [])
            assert.strict.deepStrictEqual(done(evs), [{ type: 'done', ok: false, reason: 'rename' }])
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'retry').map((e) => e.ms), [50, 100, 150])
        })

        it(`should honor opt.retries (0: no retry; 1: one retry of 50 ms; 5: five retries 50..250)`, function() {
            let attempts = {}
            for (let retries of [0, 1, 5]) {
                let d = newDir()
                let { fs: f, count } = mkFs({
                    renameSync: () => {
                        throw err('EPERM')
                    }
                })
                let { evs, onTrace } = mkTrace()
                let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f, retries, onTrace })
                assert.ok(r.error)
                attempts[retries] = [count('renameSync'), evs.filter((e) => e.type === 'retry').map((e) => e.ms)]
                assert.strict.deepStrictEqual(tmps(d), [])
            }
            assert.strict.deepStrictEqual(attempts, { 0: [1, []], 1: [2, [50]], 5: [6, [50, 100, 150, 200, 250]] })
        })

        it(`should treat an unexpected retries (negative, non-integer, NaN, non-number) as not given and use 3, and accept a numeric string (K3, K4)`, function() {
            for (let retries of [-1, 1.5, NaN, Infinity, 'x', '', null, undefined, true, {}, [], 10n]) {
                let d = newDir()
                let { fs: f, count } = mkFs({
                    renameSync: () => {
                        throw err('EBUSY')
                    }
                })
                let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f, retries })
                assert.ok(r.error)
                assert.strict.deepStrictEqual(count('renameSync'), 4, `retries=${typeof retries}`)
            }
            let d2 = newDir()
            let { fs: f2, count: count2 } = mkFs({
                renameSync: () => {
                    throw err('EBUSY')
                }
            })
            fsWriteBufferAtomicCore(join(d2, 'a.bin'), OLD, { fs: f2, retries: '1' })
            assert.strict.deepStrictEqual(count2('renameSync'), 2)
        })

    })

    //規格(R-FS-ATOMIC-01規則2): 非占用類錯誤立即停止(不重試), 清暫存檔
    describe(`非占用類錯誤不重試`, function() {

        for (let code of ['ENOENT', 'EISDIR', 'EEXIST', 'ENOSPC', 'EINVAL', 'ENOTEMPTY', 'EXDEV', 'eperm', 'EBUSYX']) {
            it(`should stop immediately on ${code} without retry, clean the temp file and keep the old bytes`, function() {
                let d = newDir()
                let fp = join(d, 'a.bin')
                fs.writeFileSync(fp, OLD)
                let { fs: f, count } = mkFs({
                    renameSync: () => {
                        throw err(code)
                    }
                })
                let { evs, onTrace } = mkTrace()
                let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, retries: 5, onTrace })
                assert.strict.deepStrictEqual(r.error.code, code)
                assert.strict.deepStrictEqual(count('renameSync'), 1)
                eq(rd(fp), OLD, code)
                assert.strict.deepStrictEqual(tmps(d), [])
                assert.strict.deepStrictEqual(evs, [ //暫存檔之清除經removeOwned(step 'cleanup')
                    { type: 'attempt', step: 'commit', n: 1 },
                    { type: 'attempt', step: 'cleanup', n: 1 },
                    { type: 'done', ok: false, reason: 'rename' },
                ])
            })
        }

        it(`should not retry when the error has no code, or the code is not a string, or reading code throws`, function() {
            let errs = [new Error('plain'), Object.assign(new Error('c'), { code: 5 }), Object.assign(new Error('c'), { code: null }), new Proxy(new Error('p'), {
                get() {
                    throw new Error('getter')
                }
            })]
            for (let e of errs) {
                let d = newDir()
                let { fs: f, count } = mkFs({
                    renameSync: () => {
                        throw e
                    }
                })
                let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f })
                assert.ok(r.error)
                assert.strict.deepStrictEqual(count('renameSync'), 1)
                assert.strict.deepStrictEqual(tmps(d), [])
            }
        })

    })

    //規格(R-FS-ATOMIC-01規則4, 774b D10): 原opt.fallbackOverwrite已移除——占用類用盡即回error, 目標維持原內容, 一律不退回就地覆寫
    describe(`不退回就地覆寫(fallbackOverwrite已移除)`, function() {

        it(`should keep the target untouched when retries are exhausted by a busy error: only the temp file is written, no fallback event`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f, calls } = mkFs({
                renameSync: () => {
                    throw err('EBUSY')
                }
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace, fallbackOverwrite: true })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.code], [['error'], 'EBUSY'])
            eq(rd(fp), OLD, 'old bytes kept')
            assert.strict.deepStrictEqual(calls.filter((x) => x[0] === 'writeFileSync').map((x) => x[1] === fp), [false]) //只寫過暫存檔
            assert.ok(!types(evs).includes('fallback'))
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`should not fall back on an injected EXDEV either: no direct write to the target, old bytes kept (外審B-R11)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f, calls } = mkFs({
                renameSync: () => {
                    throw err('EXDEV')
                }
            })
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, fallbackOverwrite: true })
            assert.strict.deepStrictEqual(r.error.code, 'EXDEV')
            assert.strict.deepStrictEqual(calls.filter((x) => x[0] === 'writeFileSync').length, 1)
            assert.strict.deepStrictEqual(calls.filter((x) => x[0] === 'renameSync').length, 1)
            eq(rd(fp), OLD, 'old bytes kept')
            assert.strict.deepStrictEqual(tmps(d), [])
        })

    })

    //規格(R-FS-ATOMIC-01規則4): writeFileSync(tmp)失敗 → 清暫存檔並回報; 目標檔不被動到
    describe(`暫存檔寫入失敗與清理`, function() {

        it(`should return { error } and not touch the target or call rename when writing the temp file fails`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f, count } = mkFs({
                writeFileSync: () => {
                    throw err('ENOSPC', 'disk full')
                }
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace })
            assert.strict.deepStrictEqual(r.error.code, 'ENOSPC')
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code ENOSPC)')
            assert.strict.deepStrictEqual(count('renameSync'), 0)
            eq(rd(fp), OLD, 'old bytes kept')
            assert.strict.deepStrictEqual(tmps(d), [])
            assert.strict.deepStrictEqual(done(evs), [{ type: 'done', ok: false, reason: 'write' }])
        })

        it(`should remove a partially written temp file and keep the old target (writes half, then fails)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f } = mkFs({
                writeFileSync: (orig, a) => {
                    orig(a[0], a[1].subarray(0, 3)) //半份
                    throw err('EIO', 'io failed midway')
                }
            })
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f })
            assert.ok(r.error)
            eq(rd(fp), OLD, 'old bytes kept')
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`should return the original error even if removing the temp file also fails: retried on busy codes, then reported in leftovers (cleanup never masks or throws)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            let { fs: f, count, calls } = mkFs({
                renameSync: () => {
                    throw err('ENOENT', 'rename failed')
                },
                unlinkSync: () => {
                    throw err('EPERM', 'unlink failed')
                },
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, OLD, { fs: f, onTrace })
            assert.strict.deepStrictEqual(r.error.code, 'ENOENT') //以code(ENOENT, 非清理時unlink之EPERM)辨別為rename之原錯誤
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code ENOENT)')
            assert.strict.deepStrictEqual(count('unlinkSync'), 4) //清除遇占用類重試(retries預設3)
            let tmpW = calls.filter((x) => x[0] === 'writeFileSync')[0][1]
            assert.strict.deepStrictEqual(r.leftovers.map((v) => [v.fp, v.error.code, v.error.message.includes(d)]), [[tmpW, 'EPERM', false]])
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'leftover'), [{ type: 'leftover', step: 'cleanup', code: 'EPERM' }])
            assert.strict.deepStrictEqual(done(evs), [{ type: 'done', ok: false, reason: 'rename' }]) //ok為主操作之成敗
        })

        it(`should not call unlink when the temp file has already become the target`, function() {
            let d = newDir()
            let { fs: f, count } = mkFs()
            fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f })
            assert.strict.deepStrictEqual(count('unlinkSync'), 0)
        })

        it(`should clean the temp file after busy exhaustion (the temp is written once, removed once)`, function() {
            let d = newDir()
            let { fs: f, calls } = mkFs({
                renameSync: () => {
                    throw err('EBUSY')
                }
            })
            fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f, retries: 1 })
            let tmpW = calls.filter((c) => c[0] === 'writeFileSync')[0][1]
            assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'unlinkSync').map((c) => c[1]), [tmpW])
        })

    })

    //規格(R-FS-ATOMIC-02): fp為必須參數(同R-FS-ATOMIC-01), buf須為Uint8Array, 不合回說明字串, 不建立任何檔案或資料夾; 不同步拋錯
    describe(`輸入檢測(K2/K3)與不同步拋錯`, function() {

        let BAD_FP = 'invalid fp: must be a non-empty string'
        let BAD_BUF = 'invalid buf: must be a Uint8Array'

        it(`should return { error: 'invalid fp: ...' } and touch nothing when fp is not a non-empty string`, function() {
            for (let fp of [undefined, null, '', 5, true, {}, [], ['a.bin'], () => 'a', Symbol('x'), 10n, Object('a.bin')]) {
                let { fs: f, calls } = mkFs()
                let r = fsWriteBufferAtomicCore(fp, OLD, { fs: f })
                assert.strict.deepStrictEqual(r, { error: BAD_FP }, String(typeof fp))
                assert.strict.deepStrictEqual(calls, [])
            }
        })

        it(`should return { error: 'invalid buf: must be a Uint8Array' } and touch nothing when buf is a string, null, ArrayBuffer, DataView, another TypedArray, an array, a look-alike or anything but a Uint8Array`, function() {
            let d = newDir()
            let revoked = Proxy.revocable(new Uint8Array(2), {})
            revoked.revoke()
            let bads = [
                ['undefined', undefined],
                ['null', null],
                ['string', 'abc'],
                ['empty string', ''],
                ['String object', Object('abc')],
                ['number', 5],
                ['boolean', true],
                ['object', {}],
                ['array of bytes', [1, 2, 3]],
                ['ArrayBuffer', new ArrayBuffer(4)],
                ['SharedArrayBuffer', new SharedArrayBuffer(4)],
                ['DataView', new DataView(new ArrayBuffer(4))],
                ['Uint8ClampedArray', new Uint8ClampedArray(2)],
                ['Int8Array', new Int8Array(2)],
                ['Uint16Array', new Uint16Array(2)],
                ['Float32Array', new Float32Array(2)],
                ['BigUint64Array', new BigUint64Array(2)],
                ['function', () => 'x'],
                ['symbol', Symbol('x')],
                ['bigint', 10n],
                ['fake toStringTag', { [Symbol.toStringTag]: 'Uint8Array', length: 2, 0: 1, 1: 2 }],
                ['Proxy of Uint8Array', new Proxy(new Uint8Array(2), {})],
                ['revoked Proxy', revoked.proxy],
            ]
            for (let [name, c] of bads) {
                let { fs: f, calls } = mkFs()
                let r
                assert.doesNotThrow(() => {
                    r = fsWriteBufferAtomicCore(join(d, 'never', 'a.bin'), c, { fs: f })
                }, name)
                assert.ok(r.error === BAD_BUF && Object.keys(r).join() === 'error', `${name}: must be the fixed invalid-buf message`)
                assert.strict.deepStrictEqual(calls, [], name)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(d), []) //連父資料夾都不建
        })

        it(`should report fp problems before buf problems (both invalid -> fp first), and not echo the values`, function() {
            let r = fsWriteBufferAtomicCore('', 5, { fs })
            assert.strict.deepStrictEqual(r, { error: BAD_FP })
            let d = newDir() //路徑置於夾具內(含密語之檔名), 即使內容檢查被繞過而寫入, 也不會落在工作目錄
            let r2 = fsWriteBufferAtomicCore(join(d, 'SECRET-PATH-12345'), { toString: () => 'SECRET-CONTENT' }, { fs })
            assert.ok(!JSON.stringify(r2).includes('SECRET'), 'the message must not echo the input')
            let r3 = fsWriteBufferAtomicCore(join(d, 'SECRET-PATH-12345'), 'SECRET-CONTENT', { fs })
            assert.ok(!JSON.stringify(r3).includes('SECRET'), 'the message must not echo the input')
        })

        it(`should not throw for an unreadable opt or key (V4丙, 774b): opt.fs unreadable, opt unreadable or not a plain object → dependency invalid and nothing written; retries, onTrace or debug unreadable → not given and written`, function() {
            let MSG_DEPS = 'invalid opt.fs: must be an object providing lstatSync, mkdirSync, writeFileSync, renameSync, unlinkSync'
            let thrower = (o, k) => Object.defineProperty(o, k, {
                enumerable: true,
                get() {
                    throw new Error(`getter ${k}`)
                },
            })
            class C {
                constructor() {
                    this.fs = fs
                }
            }
            let p = Proxy.revocable({}, {})
            p.revoke()
            let d = newDir()
            for (let o of [thrower({}, 'fs'), p.proxy, {}, { fs: null }, { fs: undefined }, new C(), Object.assign(() => {}, { fs }), Object.assign([], { fs })]) {
                let r
                assert.doesNotThrow(() => {
                    r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, o)
                })
                assert.strict.deepStrictEqual(r, { error: MSG_DEPS })
            }
            assert.strict.deepStrictEqual(fs.readdirSync(d), [])
            let n = 0
            for (let k of ['retries', 'debug', 'onTrace']) {
                n++
                let fp = join(d, `b${n}.bin`)
                assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, OLD, thrower({ fs }, k)), { success: fp }, k)
                eq(rd(fp), OLD, k)
            }
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`should read an opt.fs getter exactly once (each key is read once, V4丙; 外審B-R25)`, function() {
            let d = newDir()
            let k = 0
            let o = Object.defineProperty({}, 'fs', {
                enumerable: true,
                get() {
                    k++
                    return fs
                },
            })
            let fp = join(d, 'g.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, OLD, o), { success: fp })
            assert.strict.deepStrictEqual(k, 1)
        })

        it(`should return { error } (not throw) when opt is null, undefined or a primitive, because opt.fs is required`, function() {
            for (let o of [undefined, null, 5, 'x', true]) {
                let r = fsWriteBufferAtomicCore(join(newDir(), 'a.bin'), OLD, o)
                assert.ok(r.error, typeof o)
            }
        })

        it(`should return { error } (not throw) when the injected fs functions throw non-Error values (null, undefined, string, object)`, function() {
            let d = newDir()
            let cases = [[null, 'null'], [undefined, 'undefined'], ['str-throw', 'str-throw'], [{ k: 1 }, null]]
            for (let [v, want] of cases) {
                for (let which of ['writeFileSync', 'renameSync']) {
                    let { fs: f } = mkFs({
                        [which]: () => {
                            throw v
                        }
                    })
                    let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f })
                    assert.ok(r.error, `${which}:${typeof v}`) //error恆為truthy
                    if (want !== null) {
                        assert.strict.deepStrictEqual(r.error, want, `${which}`)
                    }
                    assert.strict.deepStrictEqual(r.success, undefined)
                }
            }
        })

        it(`should return { error } (not throw) when creating the parent folder (mkdirSync) throws, and write nothing`, function() {
            let d = newDir()
            let { fs: f, calls } = mkFs({
                mkdirSync: () => {
                    throw err('EACCES', 'mkdir boom')
                }
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs: f, onTrace })
            assert.strict.deepStrictEqual(r.error.code, 'EACCES')
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code EACCES)')
            assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'writeFileSync'), [])
            assert.strict.deepStrictEqual(done(evs), [{ type: 'done', ok: false, reason: 'prepare' }])
        })

        it(`should not try to create a folder for a bare file name (no folder part) and write it by name (the current folder)`, function() {
            let { fs: f, calls } = mkFs({
                writeFileSync: () => {},
                renameSync: () => {},
                unlinkSync: () => {},
            })
            let r = fsWriteBufferAtomicCore('bare.bin', OLD, { fs: f })
            assert.strict.deepStrictEqual(r, { success: 'bare.bin' })
            assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'mkdirSync'), [])
            let rn = calls.find((c) => c[0] === 'renameSync')
            assert.strict.deepStrictEqual(rn[2], 'bare.bin')
            assert.ok(rn[1].startsWith('bare.bin.') && rn[1].endsWith('.tmp'), rn[1])
        })

        it(`should create the parent folder with mkdirSync recursive (an existing folder, or a link to a folder, is not an error)`, function() {
            let d = newDir()
            let fp = join(d, 'x', 'y', 'a.bin')
            let { fs: f, calls } = mkFs()
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, OLD, { fs: f }), { success: fp })
            let mk = calls.filter((c) => c[0] === 'mkdirSync')
            assert.strict.deepStrictEqual(mk.length, 1)
            assert.strict.deepStrictEqual(mk[0][2], { recursive: true })
            assert.strict.deepStrictEqual(resolve(mk[0][1]), resolve(join(d, 'x', 'y')))
        })

        it(`should return { error } when a parent folder cannot be created (a parent path is a file) and write nothing`, function() {
            let d = newDir()
            fs.writeFileSync(join(d, 'afile'), 'x')
            let { fs: f, calls } = mkFs()
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(join(d, 'afile', 'sub', 'a.bin'), OLD, { fs: f, onTrace })
            assert.ok(r.error)
            assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'writeFileSync'), [])
            assert.strict.deepStrictEqual(done(evs), [{ type: 'done', ok: false, reason: 'prepare' }])
        })

    })

    //規格(R-FS-ATOMIC-01規則6): opt.debug為true時, 非預期之retries經getOptReader輸出固定詞彙之警告, 函數名為本函數(fsWriteBufferAtomic), 不含輸入值
    describe(`opt.debug(固定詞彙之警告)`, function() {

        before(function() {
            getOptReader.resetWarned()
        })

        after(function() {
            getOptReader.resetWarned()
        })

        it(`should warn once through opt.funLog with the wording of fsWriteBufferAtomic (not of fsWriteTextAtomic), without the input value`, function() {
            getOptReader.resetWarned()
            let logs = []
            let d = newDir()
            let o = { fs, retries: 'SECRET-123', fallbackOverwrite: 'SECRET-456', debug: true, funLog: (msg, info) => logs.push([msg, info.key]) }
            let r1 = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, o)
            let r2 = fsWriteBufferAtomicCore(join(d, 'b.bin'), NEW12, o) //同一行程同鍵只警告一次
            assert.ok(r1.success && r2.success)
            assert.strict.deepStrictEqual(logs, [
                ['[wsemi fsWriteBufferAtomic] invalid opt.retries: must be a non-negative integer, using default 3', 'retries'], //已移除之fallbackOverwrite不讀亦不警告(D10)
            ])
            assert.ok(!JSON.stringify(logs).includes('SECRET'), 'the warning must not echo the input')
        })

        it(`should not warn for valid values or when opt.debug is not exactly true (undefined, false, 'true', 1)`, function() {
            let d = newDir()
            let logs = []
            getOptReader.resetWarned()
            fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs, retries: 2, fallbackOverwrite: true, debug: true, funLog: (msg) => logs.push(msg) })
            assert.strict.deepStrictEqual(logs, [])
            for (let debug of [undefined, false, 'true', 1]) {
                getOptReader.resetWarned()
                fsWriteBufferAtomicCore(join(d, 'b.bin'), OLD, { fs, retries: -1, debug, funLog: (msg) => logs.push(msg) })
            }
            assert.strict.deepStrictEqual(logs, [])
        })

    })

    //規格: 計時器相關函數之觀察回調(R-TRACE-01): 同步, 凍結事件, 拋錯與rejection忽略, 未傳回調時行為不變
    describe(`觀察回調 onTrace(R-TRACE-01)`, function() {

        it(`should emit 'done' exactly once for every outcome (success, invalid fp, invalid buf, errors), with ok and reason`, function() {
            let d = newDir()
            let rs = []
            let run = (fp, c, opt) => {
                let { evs, onTrace } = mkTrace()
                fsWriteBufferAtomicCore(fp, c, { onTrace, ...opt })
                rs.push(done(evs).map((e) => [e.ok, e.reason]))
            }
            run(join(d, 'ok.bin'), OLD, { fs })
            run('', OLD, { fs })
            run(join(d, 'ok2.bin'), 'a string', { fs })
            run(join(d, 'w.bin'), OLD, {
                fs: mkFs({
                    writeFileSync: () => {
                        throw err('EIO')
                    }
                }).fs
            })
            run(join(d, 'r.bin'), OLD, {
                fs: mkFs({
                    renameSync: () => {
                        throw err('ENOENT')
                    }
                }).fs
            })
            assert.strict.deepStrictEqual(rs, [[[true, 'renamed']], [[false, 'prepare']], [[false, 'prepare']], [[false, 'write']], [[false, 'rename']]])
        })

        it(`should not break the write when the callback throws or returns a rejected promise (errors and rejections are ignored)`, function() {
            let d = newDir()
            let r1 = fsWriteBufferAtomicCore(join(d, 'a.bin'), Buffer.from([1]), {
                fs,
                onTrace: () => {
                    throw new Error('trace-boom')
                }
            })
            let r2 = fsWriteBufferAtomicCore(join(d, 'b.bin'), Buffer.from([2]), { fs, onTrace: () => Promise.reject(new Error('trace-rej')) })
            assert.strict.deepStrictEqual([r1, r2], [{ success: join(d, 'a.bin') }, { success: join(d, 'b.bin') }])
            eq(rd(join(d, 'a.bin')), [1], 'a')
            eq(rd(join(d, 'b.bin')), [2], 'b')
        })

        it(`should return the same results with no onTrace, a non-function onTrace (undefined, null, number, string, object) and a function onTrace`, function() {
            let expectErr = []
            for (let t of [undefined, null, 5, 'x', {}, () => {}]) {
                let d = newDir()
                let { fs: f } = mkFs({
                    renameSync: () => {
                        throw err('ENOENT', 'same')
                    }
                })
                let r1 = fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs, onTrace: t })
                let r2 = fsWriteBufferAtomicCore(join(d, 'b.bin'), OLD, { fs: f, onTrace: t })
                expectErr.push([r1.success === join(d, 'a.bin'), r2.error.message])
            }
            assert.strict.deepStrictEqual(expectErr, new Array(6).fill([true, 'operation failed (code ENOENT)']))
        })

        it(`should call the callback synchronously, before the function returns, and without a receiver; its return value is ignored`, function() {
            let d = newDir()
            let seen = []
            fsWriteBufferAtomicCore(join(d, 'a.bin'), OLD, { fs, onTrace: (e) => seen.push(e.type) })
            assert.strict.deepStrictEqual(seen, ['attempt', 'done'])
            let thisSeen = 'unset'
            let r = fsWriteBufferAtomicCore(join(d, 'b.bin'), OLD, {
                fs,
                onTrace: function() {
                    thisSeen = this
                    return { shouldBeIgnored: true }
                }
            })
            assert.strict.deepStrictEqual(thisSeen, undefined)
            assert.strict.deepStrictEqual(r, { success: join(d, 'b.bin') })
        })

    })

    //規格(核心保證): 寫到一半行程被終止時, 目標檔不會是半份; 直接以fs.writeFileSync寫目標檔則會(子行程以process.exit模擬中止)
    describe(`寫到一半行程被終止(子行程)`, function() {

        it(`should leave the target as the complete old bytes when the process dies midway through writing the temp file (the temp residue is documented)`, function() {
            let d = newDir()
            let fp = join(d, 'state.bin')
            fs.writeFileSync(fp, OLD)
            let { status } = runChildCase(runner, 'crashAtomic', { env: { ...process.env, WSEMI_BUFATOMIC_TARGET: fp }, allowNoResult: true })
            assert.strict.deepStrictEqual(status, 7)
            eq(rd(fp), OLD, 'old bytes complete')
            let left = tmps(d)
            assert.strict.deepStrictEqual(left.length, 1) //強制終止無從清理: 殘留之暫存檔(文件已載)
            assert.ok(left[0].startsWith('state.bin.') && basename(left[0]).endsWith('.tmp'))
            eq(rd(join(d, left[0])), NEW12.subarray(0, 4), 'the half written bytes are in the temp file only')
        })

        it(`對照(不呼叫受測函數): should show a direct fs.writeFileSync to the target leaving a half file under the same crash (contrast)`, function() {
            let d = newDir()
            let fp = join(d, 'state.bin')
            fs.writeFileSync(fp, OLD)
            let { status } = runChildCase(runner, 'crashPlain', { env: { ...process.env, WSEMI_BUFATOMIC_TARGET: fp }, allowNoResult: true })
            assert.strict.deepStrictEqual(status, 7)
            eq(rd(fp), NEW12.subarray(0, 4), 'half file')
        })

    })

    //規格(審計報告§1第2~7、14列, 774b): 目標種類(資料夾、連結、管道拒收, D9)、以分隔字元結尾之fp、暫存檔之排他建立與所有權、清除遇占用、buf之可讀性與以內建存取器重建檢視
    describe(`目標種類、暫存檔之排他建立與所有權、buf之可讀性(774b)`, function() {

        let MSG_KIND = 'invalid fp: must be a file or not exist'
        let MSG_PATH = 'invalid fp: must be a file path'
        let MSG_READ = 'invalid buf: must be readable binary'

        //recFs, 只記錄之替身(不動真實檔案): 任何方法被呼叫即記錄方法名; 狀態查詢一律回不存在
        let recFs = () => {
            let calls = []
            let f = {}
            for (let k of ['lstatSync', 'statSync', 'mkdirSync', 'writeFileSync', 'renameSync', 'unlinkSync', 'readdirSync', 'realpathSync']) {
                f[k] = () => {
                    calls.push(k)
                    if (k === 'lstatSync' || k === 'statSync') {
                        throw err('ENOENT')
                    }
                }
            }
            return { fs: f, calls }
        }

        it(`should reject an existing folder target with the kind message before creating anything (no folder, no temp file, no rename, no retry)`, function() {
            let d = newDir()
            let target = join(d, 'adir')
            fs.mkdirSync(target)
            fs.writeFileSync(join(target, 'in.bin'), OLD)
            let { fs: f, calls } = mkFs()
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(target, NEW12, { fs: f, onTrace })
            assert.strict.deepStrictEqual(r, { error: stateErr(MSG_KIND, 'EISDIR') })
            assert.strict.deepStrictEqual(calls, []) //mkdirSync、writeFileSync、renameSync、unlinkSync皆0次
            assert.strict.deepStrictEqual(evs.map((e) => ({ ...e })), [{ type: 'done', ok: false, reason: 'prepare' }])
            eq(rd(join(target, 'in.bin')), OLD, 'folder content kept')
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['adir'])
        })

        it(`should reject a symbolic link target (D9): neither written through to the link target nor replaced (memory fs, posix)`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.bin': 'VICTIM' }, links: { '/w/tar.bin': '/w/victim.bin', '/w/dang.bin': '/w/none.bin' } })
            for (let fp of ['/w/tar.bin', '/w/dang.bin']) {
                let evs = []
                let nWrite = 0
                let fsx = {
                    ...m.fs,
                    writeFileSync: (...a) => {
                        nWrite++
                        return m.fs.writeFileSync(...a)
                    },
                }
                let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: fsx, path: path.posix, onTrace: (e) => evs.push({ ...e }) })
                assert.strict.deepStrictEqual(r, { error: stateErr(MSG_KIND, 'EINVAL') }, fp)
                assert.ok(m.isLink(fp), `${fp} is still a link`)
                //入口即拒(建暫存檔之前): 不寫暫存檔、不嘗試就位(與就位前之重判互為備援, 此處只有入口之判定抓得到)
                assert.strict.deepStrictEqual([nWrite, evs], [0, [{ type: 'done', ok: false, reason: 'prepare' }]], fp)
            }
            assert.strict.strictEqual(m.read('/w/victim.bin'), 'VICTIM')
            assert.ok(!m.has('/w/none.bin'), 'nothing written through a dangling link')
        })

        it(`(win32) should reject a junction target (D9) and leave the junction and its target folder as they are`, function() {
            if (process.platform !== 'win32') {
                this.skip() //junction只存在於Windows
            }
            let d = newDir()
            let real = join(d, 'real')
            fs.mkdirSync(real)
            fs.writeFileSync(join(real, 'x.bin'), OLD)
            let j = join(d, 'j')
            fs.symlinkSync(real, j, 'junction')
            try {
                let evs = []
                let r = fsWriteBufferAtomicCore(j, NEW12, { fs, onTrace: (e) => evs.push({ ...e }) })
                assert.strict.deepStrictEqual(r, { error: stateErr(MSG_KIND, 'EINVAL') })
                assert.strict.deepStrictEqual(evs, [{ type: 'done', ok: false, reason: 'prepare' }]) //入口即拒, 不建暫存檔
                assert.ok(fs.lstatSync(j).isSymbolicLink())
                assert.strict.deepStrictEqual(fs.readdirSync(real), ['x.bin'])
                eq(rd(join(real, 'x.bin')), OLD, 'junction target kept')
                assert.strict.deepStrictEqual(tmps(d), [])
            }
            finally {
                fs.rmdirSync(j) //只拆連結
            }
            assert.ok(fs.existsSync(join(real, 'x.bin')))
        })

        it(`should reject a Windows named pipe, a device or root path and a path ending with a separator before any fs call (R-FS-PROTECTED-01; not even lstat)`, function() {
            let ps = ['\\\\.\\pipe\\wsemi-b774', '\\\\?\\pipe\\wsemi-b774', '//./pipe/wsemi-b774', 'C:\\', '\\\\localhost\\C$', `${fdFix}/x/..`, `${fdFix}/x/.`, join(fdFix, 'a.bin') + '/', join(fdFix, 'a.bin') + '\\', join(fdFix, 'a.bin') + '//']
            for (let p of ps) {
                let { fs: f, calls } = recFs()
                assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(p, NEW12, { fs: f }), { error: MSG_PATH }, p)
                assert.strict.deepStrictEqual(calls, [], p)
            }
            //真實fs: 以分隔字元結尾之fp不建立上層資料夾(原先建了才失敗, 審計§1第5列)
            let d = newDir()
            for (let tail of ['/', '\\']) {
                let r = fsWriteBufferAtomicCore(join(d, 'n', 'a.bin') + tail, NEW12, { fs })
                assert.strict.deepStrictEqual(r, { error: MSG_PATH })
            }
            assert.strict.deepStrictEqual(fs.readdirSync(d), [])
        })

        it(`should create the temp file exclusively: an entry placed at the temp name right before it is written (a hard link of another file) makes it fail with EEXIST, and that entry is neither written through nor removed (審計§1第3列)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let victim = join(d, 'victim.bin')
            fs.writeFileSync(victim, 'VICTIM')
            let planted = ''
            let { fs: f, count } = mkFs({
                writeFileSync: (orig, a, n) => {
                    if (n === 1) {
                        planted = a[0]
                        fs.linkSync(victim, a[0]) //他方於寫入之前預放同名之硬連結
                    }
                    return orig(...a)
                },
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace })
            assert.strict.deepStrictEqual(r.error.code, 'EEXIST')
            assert.strict.deepStrictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM') //未經硬連結寫到他檔
            assert.ok(planted !== '' && fs.existsSync(planted), 'the planted entry is not ours and is not removed')
            assert.strict.deepStrictEqual(fs.readFileSync(planted, 'utf8'), 'VICTIM')
            assert.strict.deepStrictEqual([count('unlinkSync'), count('renameSync')], [0, 0])
            assert.strict.deepStrictEqual(done(evs), [{ type: 'done', ok: false, reason: 'write' }])
            eq(rd(fp), OLD, 'target kept')
        })

        it(`should not remove its temp file once it was replaced by another entry (dev/ino differ), reporting it in leftovers instead (外審B-R08)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let other = join(d, 'other.bin')
            fs.writeFileSync(other, 'OTHER')
            let { fs: f, count } = mkFs({
                renameSync: (orig, a) => {
                    fs.renameSync(other, a[0]) //他方以他檔取代本次之暫存檔(不同之dev/ino)
                    throw err('EIO')
                },
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace })
            assert.strict.deepStrictEqual(r.error.code, 'EIO')
            assert.strict.deepStrictEqual(r.leftovers.map((v) => v.error), [stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')])
            assert.strict.deepStrictEqual(count('unlinkSync'), 0)
            let left = tmps(d)
            assert.ok(left.length === 1 && fs.readFileSync(join(d, left[0]), 'utf8') === 'OTHER', 'the foreign entry is kept')
            assert.strict.deepStrictEqual(r.leftovers[0].fp, join(d, left[0]))
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'leftover').map((e) => e.step), ['cleanup'])
            eq(rd(fp), OLD, 'target kept')
        })

        //規格(第802項③, 主控裁定; R-FS-SAFE-01規則11): 取不到暫存檔之識別者清除時不刪除(fail-closed)而記入leftovers(與fsWriteTextAtomicCore同一實作_fsWriteAtomic之接線)
        it(`should not remove its temp file when the identity is unavailable (lstatSync bigint without ino), listing it in leftovers (fail-closed, 第802項③)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f, count, calls } = mkFs({
                renameSync: () => {
                    throw err('EIO')
                },
            })
            let nId = 0
            f.lstatSync = (p, o) => {
                if (o && o.bigint && String(p).endsWith('.tmp')) {
                    nId++
                    let s = fs.lstatSync(p, o)
                    return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n })
                }
                return fs.lstatSync(p, o)
            }
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f })
            let tmp = calls.find((x) => x[0] === 'writeFileSync')[1]
            assert.ok(nId >= 1, 'the identity was requested')
            assert.strict.deepStrictEqual(r.error.code, 'EIO')
            assert.strict.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[tmp, stateErr('not removed: the temporary file identity is unavailable', 'E_NO_ID')]])
            assert.strict.deepStrictEqual(count('unlinkSync'), 0)
            assert.ok(fs.existsSync(tmp), 'the temp file is kept')
            eq(rd(fp), OLD, 'target kept')
            fs.rmSync(tmp)
        })

        //規格: 注入之lstatSync須提供之識別欄位與缺者之結果(上案所示)寫於opt.fs一行, 與fsWriteTextAtomicCore同文; fsRenameFileSafeCore之opt.fs另含nlink(同一目錄項之判定用)
        it(`should document in the opt.fs line which identity fields the injected lstatSync must provide and what happens without them`, function() {
            let fsLine = (name) => {
                let ls = fs.readFileSync(join(__dirname, '..', 'src', `${name}.mjs`), 'utf8').split(/\r?\n/).filter((v) => v.startsWith(' * @param {Object} opt.fs '))
                assert.strictEqual(ls.length, 1, name)
                return ls[0]
            }
            let same = '須提供lstatSync(不存在須以錯誤碼ENOENT或ENOTDIR回報，其餘錯誤使本次失敗；{ bigint: true }時須提供dev與非0之ino，否則就位時不比對識別、失敗時暫存檔不刪除而記入leftovers)、'
            for (let name of ['fsWriteTextAtomicCore', 'fsWriteBufferAtomicCore']) {
                assert.ok(fsLine(name).includes(same), name)
            }
            assert.ok(fsLine('fsRenameFileSafeCore').includes('；lstatSync(含以第2參數{ bigint: true }呼叫者)須提供dev、非0之ino與nlink(同Node)，否則無從判定新舊路徑是否為同一檔或同一目錄項，亦無從確認移開之舊目標仍為本次所移開者，不刪除而列入leftovers'))
        })

        //規格(774b外審sol R11): 每次就位(rename)前於attempt事件之後重判暫存檔之識別與目標種類
        it(`should not commit a temp file that another entry replaced before the rename (checked after the attempt event): fails, keeps the target and the foreign entry, lists it in leftovers`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let other = join(d, 'other.bin')
            fs.writeFileSync(other, 'OTHER')
            let tmp = ''
            let { fs: f, count, calls } = mkFs()
            let r = fsWriteBufferAtomicCore(fp, NEW12, {
                fs: f,
                onTrace: (e) => {
                    if (e.type === 'attempt' && e.step === 'commit') {
                        tmp = calls.find((x) => x[0] === 'writeFileSync')[1]
                        fs.renameSync(other, tmp) //他方於就位前換掉暫存檔
                    }
                },
            })
            assert.strict.deepStrictEqual(r.error, stateErr('not committed: the temporary file was replaced by another entry', 'E_REPLACED'))
            assert.strict.deepStrictEqual(r.leftovers.map((v) => [v.fp, v.error]), [[tmp, stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')]])
            assert.strict.deepStrictEqual([count('renameSync'), count('unlinkSync')], [0, 0])
            eq(rd(fp), OLD, 'target kept, foreign content not committed')
            assert.strict.deepStrictEqual(fs.readFileSync(tmp, 'utf8'), 'OTHER')
        })

        //規格(第805項, 主控裁定需裁示1⇒A; R-FS-SAFE-01規則11): 同fsWriteTextAtomicCore之JSDoc「暫存檔已被他方換掉(dev與ino不同, 或已非一般檔案〔被換成資料夾、連結(含junction)等〕)者不刪而記入leftovers」, 訊息'not removed: the temporary file was replaced by another entry'; 原種類不合者為'invalid fp: must be a file or not exist'
        it(`should report a temp file replaced by a junction before its cleanup as 'replaced by another entry' in leftovers, keeping the link and its target (第805項)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let outside = join(d, 'outside')
            fs.mkdirSync(outside)
            fs.writeFileSync(join(outside, 'keep.txt'), 'k')
            let { fs: f, count } = mkFs({
                renameSync: (orig, a) => {
                    fs.rmSync(a[0])
                    makeLink(outside, a[0]) //他方於清除前把暫存檔換成junction
                    throw err('EIO')
                },
            })
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, retries: 0 })
            let tmp = (r.leftovers || [{ fp: '' }])[0].fp
            assert.strict.deepStrictEqual(r.error.code, 'EIO') //主操作之錯誤不被遮蔽
            assert.strict.deepStrictEqual((r.leftovers || []).map((v) => v.error), [stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')])
            assert.ok(basename(tmp).endsWith('.tmp') && fs.lstatSync(tmp).isSymbolicLink(), 'the junction is kept at the temp name')
            assert.strict.deepStrictEqual(fs.readFileSync(join(outside, 'keep.txt'), 'utf8'), 'k') //連結之指向不變
            assert.strict.deepStrictEqual(count('unlinkSync'), 0)
            eq(rd(fp), OLD, 'target kept')
            rmLink(tmp)
        })

        it(`should re-check the target kind before every rename attempt: a target that became a folder after the first check is rejected with the kind message, without retrying (Windows EPERM is not a busy case here)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f, count } = mkFs()
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, {
                fs: f,
                onTrace: (e) => {
                    if (e.type === 'attempt' && e.step === 'commit') {
                        fs.rmSync(fp)
                        fs.mkdirSync(fp) //初檢之後目標被換成資料夾
                    }
                    onTrace(e)
                },
            })
            assert.strict.deepStrictEqual(r, { error: stateErr('invalid fp: must be a file or not exist', 'EISDIR') })
            assert.strict.deepStrictEqual(count('renameSync'), 0)
            assert.strict.deepStrictEqual(evs.filter((e) => e.step === 'commit').map((e) => e.type), ['attempt']) //不重試
            assert.ok(fs.statSync(fp).isDirectory())
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`(memory fs, posix) should not replace a target that became a symbolic link after the first check (D9 re-applied at the rename)`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/tar.bin': 'OLD', '/w/victim.bin': 'VICTIM' } })
            let r = fsWriteBufferAtomicCore('/w/tar.bin', NEW12, {
                fs: m.fs,
                path: path.posix,
                onTrace: (e) => {
                    if (e.type === 'attempt' && e.step === 'commit') {
                        m.fs.unlinkSync('/w/tar.bin')
                        m.setLink('/w/tar.bin', '/w/victim.bin') //初檢之後目標被換成符號連結
                    }
                },
            })
            assert.strict.deepStrictEqual(r, { error: stateErr('invalid fp: must be a file or not exist', 'EINVAL') })
            assert.ok(m.isLink('/w/tar.bin'), 'the link itself is not replaced')
            assert.strict.strictEqual(m.read('/w/victim.bin'), 'VICTIM')
        })

        //規格(774b外審sol R13): 入口檢查之後, 注入之fs可使緩衝區分離; 寫入前重判, 不把失效之檢視寫成0位元組
        it(`should re-check the content right before writing: a buffer that injected fs code detached after the entry check is rejected as not readable, nothing is written`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let ab = new ArrayBuffer(8)
            let v = new Uint8Array(ab, 1, 4)
            v.set([1, 2, 3, 4])
            let { fs: f, count } = mkFs({
                mkdirSync: (orig, a) => {
                    structuredClone(ab, { transfer: [ab] }) //注入之fs於建上層資料夾時分離緩衝區
                    return orig(...a)
                },
            })
            let r = fsWriteBufferAtomicCore(fp, v, { fs: f })
            assert.strict.deepStrictEqual(r, { error: MSG_READ })
            assert.strict.deepStrictEqual([count('mkdirSync'), count('writeFileSync'), count('renameSync')], [1, 0, 0])
            eq(rd(fp), OLD, 'not replaced by an empty file')
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        //規格(774b外審sol R15、M04): 同一次失敗只取一次錯誤碼(清除之unlink: 不存在之判定與是否重試共用)
        it(`should read the error code of a failed cleanup unlink only once (a code getter returning EBUSY then EIO keeps the busy retry), and succeed without leftovers`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let reads = 0
            let { fs: f, count } = mkFs({
                renameSync: () => {
                    throw err('ENOENT')
                },
                unlinkSync: (orig, a, n) => {
                    if (n === 1) {
                        let e = new Error('busy')
                        Object.defineProperty(e, 'code', {
                            get() {
                                reads++
                                return reads === 1 ? 'EBUSY' : 'EIO' //重讀者會改判為非占用類而停止
                            },
                        })
                        throw e
                    }
                    return orig(...a)
                },
            })
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.code, count('unlinkSync')], [['error'], 'ENOENT', 2])
            assert.strict.deepStrictEqual(reads, 1)
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        //規格(774b外審sol R19、M02、M03): 清除之每次嘗試皆比對識別; dev不同者亦為他檔
        it(`should compare the identity on every cleanup attempt: a temp file replaced during the retry after a busy failure is not removed`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let other = join(d, 'other.bin')
            fs.writeFileSync(other, 'OTHER')
            let tmp = ''
            let { fs: f, count, calls } = mkFs({
                renameSync: () => {
                    throw err('ENOENT')
                },
                unlinkSync: (orig, a, n) => {
                    if (n === 1) {
                        throw err('EBUSY')
                    }
                    return orig(...a)
                },
            })
            let r = fsWriteBufferAtomicCore(fp, NEW12, {
                fs: f,
                onTrace: (e) => {
                    if (e.type === 'retry' && e.step === 'cleanup') {
                        tmp = calls.find((x) => x[0] === 'writeFileSync')[1]
                        fs.renameSync(other, tmp) //第一次清除失敗之後、重試之前被換掉
                    }
                },
            })
            assert.strict.deepStrictEqual(r.leftovers.map((v) => v.error), [stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')])
            assert.strict.deepStrictEqual(count('unlinkSync'), 1)
            assert.strict.deepStrictEqual(fs.readFileSync(tmp, 'utf8'), 'OTHER')
        })

        it(`should treat the same ino on another device (dev differs) as another file at the cleanup`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let armed = false
            let nUnlink = 0
            let fsx = {
                ...fs,
                renameSync: () => {
                    armed = true
                    throw err('ENOENT')
                },
                lstatSync: (p, o) => {
                    let s = fs.lstatSync(p, o)
                    if (armed && o && o.bigint === true && p.endsWith('.tmp')) {
                        return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { dev: s.dev + 1n }) //同ino、他dev
                    }
                    return s
                },
                unlinkSync: (...a) => {
                    nUnlink++
                    return fs.unlinkSync(...a)
                },
            }
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: fsx })
            assert.strict.deepStrictEqual(r.leftovers.map((v) => v.error), [stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')])
            assert.strict.deepStrictEqual(nUnlink, 0)
        })

        //規格(V4丙, 774b外審sol M05): opt之鍵於入口依序預讀fs、path、onTrace、retries, 其後debug(快照)
        it(`should read the keys of opt once each at the entry in the order fs, path, onTrace, retries, debug`, function() {
            let d = newDir()
            let order = []
            let o = {}
            for (let [k, v] of [['debug', false], ['retries', 1], ['onTrace', null], ['path', undefined], ['fs', fs]]) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    get() {
                        order.push(k)
                        return v
                    },
                })
            }
            let fp = join(d, 'k.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, OLD, o), { success: fp })
            assert.strict.deepStrictEqual(order, ['fs', 'path', 'onTrace', 'retries', 'debug'])
        })

        it(`should treat a temp file that vanishes between the kind check and the identity check of the cleanup as already removed (no leftovers, no unlink)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let armed = false
            let nUnlink = 0
            let fsx = {
                ...fs,
                renameSync: () => {
                    armed = true //其後之清除: 判種類(lstat)為一般檔案, 取識別(lstat bigint)前他方已刪
                    throw err('ENOENT')
                },
                lstatSync: (p, o) => {
                    if (armed && o && o.bigint === true && p.endsWith('.tmp')) {
                        armed = false
                        fs.unlinkSync(p)
                    }
                    return fs.lstatSync(p, o)
                },
                unlinkSync: (...a) => {
                    nUnlink++
                    return fs.unlinkSync(...a)
                },
            }
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: fsx })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.code], [['error'], 'ENOENT'])
            assert.strict.deepStrictEqual([nUnlink, armed], [0, false]) //競爭確實發生(armed已用掉), 不再刪除
            assert.strict.deepStrictEqual(tmps(d), [])
            eq(rd(fp), OLD, 'target kept')
        })

        it(`should retry removing the temp file when the cleanup meets a busy code, and succeed without leftovers`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            let { fs: f, count } = mkFs({
                renameSync: () => {
                    throw err('ENOENT')
                },
                unlinkSync: (orig, a, n) => {
                    if (n === 1) {
                        throw err('EBUSY') //防毒等暫時占用新暫存檔
                    }
                    return orig(...a)
                },
            })
            let { evs, onTrace } = mkTrace()
            let r = fsWriteBufferAtomicCore(fp, NEW12, { fs: f, onTrace })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.code], [['error'], 'ENOENT'])
            assert.strict.deepStrictEqual(count('unlinkSync'), 2)
            assert.strict.deepStrictEqual(tmps(d), [])
            assert.strict.deepStrictEqual(evs.filter((e) => e.step === 'cleanup').map((e) => ({ ...e })), [
                { type: 'attempt', step: 'cleanup', n: 1 },
                { type: 'retry', step: 'cleanup', n: 2, ms: 50, code: 'EBUSY' },
                { type: 'attempt', step: 'cleanup', n: 2 },
            ])
        })

        it(`should reject a view whose buffer is detached (transferred), out of bounds after a resizable ArrayBuffer shrinks, or length-tracking and out of bounds, before any fs call; the target is not truncated (審計§1第7列)`, function() {
            let cases = []
            let ab1 = new ArrayBuffer(8)
            let v1 = new Uint8Array(ab1, 2, 3)
            structuredClone(ab1, { transfer: [ab1] })
            cases.push(['detached view', v1])
            let ab2 = new ArrayBuffer(8)
            let v2 = Buffer.from(ab2, 1, 4)
            structuredClone(ab2, { transfer: [ab2] })
            cases.push(['detached Buffer', v2])
            let rab1 = new ArrayBuffer(8, { maxByteLength: 16 })
            let v3 = new Uint8Array(rab1, 4, 4)
            rab1.resize(6)
            cases.push(['out of bounds', v3])
            let rab2 = new ArrayBuffer(8, { maxByteLength: 16 })
            let v4 = new Uint8Array(rab2, 7)
            rab2.resize(4)
            cases.push(['length-tracking out of bounds', v4])
            for (let [name, v] of cases) {
                assert.strict.strictEqual(v.byteLength, 0, `${name}: premise (without the check it would be written as a zero-length file)`)
                let { fs: f, calls } = recFs()
                assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(join(fdFix, 'v.bin'), v, { fs: f }), { error: MSG_READ }, name)
                assert.strict.deepStrictEqual(calls, [], name)
            }
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, OLD)
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, v1, { fs }), { error: MSG_READ })
            eq(rd(fp), OLD, 'not truncated to zero bytes')
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['a.bin'])
        })

        it(`should accept a zero-length view, a length-tracking view still in bounds and a view on a SharedArrayBuffer, writing exactly the viewed bytes`, function() {
            let d = newDir()
            let rab = new ArrayBuffer(8, { maxByteLength: 16 })
            new Uint8Array(rab).set([10, 11, 12, 13, 14, 15, 16, 17])
            let vt = new Uint8Array(rab, 2)
            rab.resize(5)
            let sab = new SharedArrayBuffer(6)
            new Uint8Array(sab).set([1, 2, 3, 4, 5, 6])
            let gsab = new SharedArrayBuffer(4, { maxByteLength: 8 })
            new Uint8Array(gsab).set([21, 22, 23, 24])
            let cases = [
                ['length-tracking in bounds', vt, [12, 13, 14]],
                ['SharedArrayBuffer view', new Uint8Array(sab, 1, 3), [2, 3, 4]],
                ['growable SharedArrayBuffer length-tracking view', new Uint8Array(gsab, 1), [22, 23, 24]], //外審sol M08
                ['zero-length view at the end', new Uint8Array(new ArrayBuffer(4), 4, 0), []],
            ]
            for (let [name, v, want] of cases) {
                let fp = join(d, `${name.replace(/ /g, '_')}.bin`)
                fs.writeFileSync(fp, OLD)
                assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, v, { fs }), { success: fp }, name)
                eq(rd(fp), want, name)
            }
        })

        it(`should write through the built-in accessors, not overridable properties: a subclass lying about byteLength, length, byteOffset and buffer still writes its real view (外審A-R25)`, function() {
            class Liar extends Uint8Array {
                get byteLength() {
                    return 1
                }

                get length() {
                    return 1
                }

                get byteOffset() {
                    return 0
                }

                get buffer() {
                    return new ArrayBuffer(1)
                }
            }
            let ab = new ArrayBuffer(8)
            new Uint8Array(ab).set([0, 1, 2, 3, 4, 5, 6, 7])
            let v = new Liar(ab, 2, 4)
            let d = newDir()
            let fp = join(d, 'l.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp, v, { fs }), { success: fp })
            eq(rd(fp), [2, 3, 4, 5], 'the real view')
            let own = new Uint8Array([9, 8, 7])
            Object.defineProperty(own, 'byteLength', { value: 1 })
            let fp2 = join(d, 'o.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomicCore(fp2, own, { fs }), { success: fp2 })
            eq(rd(fp2), [9, 8, 7], 'own property ignored')
        })

    })

})
