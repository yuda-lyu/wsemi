import assert from 'assert'
import fs from 'fs'
import crypto from 'crypto'
import { Readable } from 'stream'
import fsGetFileHash from '../src/fsGetFileHash.mjs'
import fsGetFileHashCore from '../src/fsGetFileHashCore.mjs'
import fsGetFileHashSync from '../src/fsGetFileHashSync.mjs'
import fsGetFileHashSyncCore from '../src/fsGetFileHashSyncCore.mjs'
import { omitUseSync } from '../src/_fsGetFileHashRun.mjs'
import readUseSync from '../src/_readUseSync.mjs'
import { both, runSync, runAsync, withMode, hostileOpts } from './tools/useSyncKit.mjs'


//規格〈同步與非同步模式之統一〉(S1、S2、S4、S5、S6、S8、S9): fsGetFileHash與fsGetFileHashCore新增opt.useSync; 同一組輸入(有效、無效、執行失敗)兩種模式之成功值相同、失敗訊息相同;
//  同步不支援xxhash64(S6, 拋Error); 舊名fsGetFileHashSync、fsGetFileHashSyncCore保留且契約不變(失敗本即拋錯)


describe(`fsGetFileHash opt.useSync`, function() {

    let fd = './test/_tmp/fsGetFileHashUseSync'
    let fp = `${fd}/a.txt`
    let big = `${fd}/big.bin`
    let empty = `${fd}/empty`
    let sha = (type, b) => crypto.createHash(type).update(b).digest('hex')
    let bigBuf = null

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(fp, 'xyz', 'utf8')
        bigBuf = Buffer.alloc(3 * 1024 * 1024 + 17) //跨多個同步分塊(1 MiB)
        for (let i = 0; i < bigBuf.length; i++) {
            bigBuf[i] = (i * 31 + (i >> 12)) & 255
        }
        fs.writeFileSync(big, bigBuf)
        fs.writeFileSync(empty, '')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    //S4: 同一組有效輸入, 同步直接回傳之值等於非同步resolve之值, 且等於獨立算出之雜湊
    it(`should give the same hash string in both modes for valid inputs (S4), equal to the independent digest`, async function() {
        for (let [f, buf] of [[fp, 'xyz'], [big, bigBuf], [empty, '']]) {
            for (let type of [undefined, 'sha512', 'sha256', 'sha1', 'md5']) {
                let opt = type === undefined ? {} : { type }
                let { sync } = await both((u) => fsGetFileHash(f, withMode(opt, u)), `${f} ${type}`)
                assert.strict.deepStrictEqual(sync.value, sha(type || 'sha512', buf), `${f} ${type}`)
            }
        }
    })

    it(`should give the same results through fsGetFileHashCore with injected fs and crypto`, async function() {
        let dep = { fs, crypto }
        let { sync } = await both((u) => fsGetFileHashCore(fp, withMode({ ...dep, type: 'sha256' }, u)))
        assert.strict.deepStrictEqual(sync.value, '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282')
    })

    //S5: 同一組無效輸入, 同步拋出Error之message等於非同步reject之字串
    it(`should fail with the same message in both modes for invalid inputs (S5)`, async function() {
        let cases = [
            ['empty fp', '', {}, 'invalid fp: must be a non-empty string'],
            ['null fp', null, {}, 'invalid fp: must be a non-empty string'],
            ['number fp', 1, {}, 'invalid fp: must be a non-empty string'],
            ['NUL in fp', 'a\0b', {}, 'invalid fp: must not contain a NUL character'],
            ['missing file', `${fd}/none`, {}, 'invalid fp: must be an existing file'],
            ['a folder', `${fd}/sub`, {}, 'invalid fp: must be an existing file'],
        ]
        for (let [name, f, opt, msg] of cases) {
            let { sync, async } = await both((u) => fsGetFileHash(f, withMode(opt, u)), name)
            assert.strict.deepStrictEqual([sync.ok, sync.message, async.message], [false, msg, msg], name)
        }
    })

    it(`should reject an invalid opt.fs or opt.crypto dependency with its own mode's wording (the required fs methods differ by mode)`, async function() {
        //相依之必要方法依模式而異(同步另需openSync、readSync、closeSync): 訊息列出該模式所需之方法
        let a = await runAsync((u) => fsGetFileHashCore(fp, withMode({}, u)))
        let s = runSync((u) => fsGetFileHashCore(fp, withMode({}, u)))
        assert.strict.deepStrictEqual([a.ok, a.message], [false, 'invalid opt.fs: must be an object providing statSync, lstatSync'])
        assert.strict.deepStrictEqual([s.ok, s.message], [false, 'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, readSync, closeSync'])
        //crypto缺漏: 兩種模式同訊息
        let { sync, async } = await both((u) => fsGetFileHashCore(fp, withMode({ fs }, u)), 'no crypto')
        assert.strict.deepStrictEqual([sync.ok, sync.message, async.message], [false, 'invalid opt.crypto: must be an object providing createHash', 'invalid opt.crypto: must be an object providing createHash'])
    })

    //S6: 某模式不支援之組合依S5報錯, 不默默改用另一種模式
    it(`should throw for xxhash64 in the sync mode (S6) while the async mode resolves the hash`, async function() {
        let a = await runAsync(() => fsGetFileHash(fp))
        assert.strict.ok(a.ok)
        let ax = await runAsync((u) => fsGetFileHash(fp, withMode({ type: 'xxhash64' }, u)))
        assert.strict.ok(ax.ok)
        assert.strict.ok(/^[0-9a-f]{16}$/.test(ax.value), ax.value)
        let s = runSync((u) => fsGetFileHash(fp, withMode({ type: 'xxhash64' }, u)))
        assert.strict.deepStrictEqual([s.ok, s.message], [false, 'invalid opt.type: must be one of crypto.getHashes()'])
    })

    //無效之type: 兩種模式皆拋錯/reject; 各模式之說明列出該模式可用之演算法(非同步另含xxhash64), 其餘輸入之訊息兩種模式相同
    it(`should refuse an invalid opt.type in both modes, naming the algorithms usable in that mode`, async function() {
        for (let type of ['nope', '', 1, 'SHA256', new String('sha1')]) { // eslint-disable-line no-new-wrappers
            let a = await runAsync((u) => fsGetFileHash(fp, withMode({ type }, u)))
            let s = runSync((u) => fsGetFileHash(fp, withMode({ type }, u)))
            assert.strict.deepStrictEqual([a.ok, s.ok], [false, false], String(type))
            assert.strict.strictEqual(a.message, `invalid opt.type: must be 'xxhash64' or one of crypto.getHashes()`, String(type))
            assert.strict.strictEqual(s.message, 'invalid opt.type: must be one of crypto.getHashes()', String(type))
        }
    })

    //執行失敗(讀檔途中失敗): 注入之fs使開檔或讀取失敗, 兩種模式之失敗訊息相同(原生錯誤改固定詞彙加錯誤碼, 同步保留code)
    it(`should fail with the same message in both modes when reading the file fails (execution failure)`, async function() {
        let eio = () => Object.assign(new Error(`EIO: i/o error, read '${fp}'`), { code: 'EIO' })
        let fakeFs = {
            statSync: fs.statSync,
            lstatSync: fs.lstatSync,
            openSync: fs.openSync,
            readSync: () => {
                throw eio()
            },
            closeSync: fs.closeSync,
            createReadStream: () => {
                let r = new Readable({ read() {} })
                setImmediate(() => r.destroy(eio()))
                return r
            },
        }
        let { sync, async } = await both((u) => fsGetFileHashCore(fp, withMode({ fs: fakeFs, crypto, type: 'sha256' }, u)), 'EIO')
        assert.strict.deepStrictEqual([sync.ok, sync.message], [false, 'operation failed (code EIO)'])
        assert.strict.strictEqual(sync.err.code, 'EIO') //有code者保留(S5)
        assert.strict.strictEqual(async.message, 'operation failed (code EIO)')
    })

    //同步模式分塊讀取: 每次讀取之位元組數為1 MiB(緩衝長度與readSync之length引數), 讀到檔尾(回0)才結束
    it(`should read the file in 1 MiB chunks in the sync mode`, function() {
        let CH = 1024 * 1024
        let calls = []
        let spyFs = {
            statSync: fs.statSync,
            lstatSync: fs.lstatSync,
            openSync: fs.openSync,
            readSync: (h, b, off, len, pos) => {
                calls.push({ blen: b.length, off, len, pos })
                return fs.readSync(h, b, off, len, pos)
            },
            closeSync: fs.closeSync,
        }
        let s = runSync((u) => fsGetFileHashCore(big, withMode({ fs: spyFs, crypto, type: 'sha256' }, u)))
        assert.strict.deepStrictEqual([s.ok, s.value], [true, sha('sha256', bigBuf)])
        //3 MiB + 17 位元組: 3 個整塊 + 1 個17位元組 + 1 次回0
        assert.strict.strictEqual(calls.length, 5)
        assert.strict.deepStrictEqual(calls.map((c) => [c.blen, c.off, c.len, c.pos]), Array.from({ length: 5 }, () => [CH, 0, CH, null]))
    })

    //回報之位元組數: 恰為1 MiB(邊界)可, 多1者、負數、NaN、null、undefined皆拒絕(0為檔尾); 以同一替身逐值驗證
    it(`should accept a readSync result of exactly one chunk and refuse a larger, negative or non-numeric one in the sync mode`, function() {
        let CH = 1024 * 1024
        let msg = 'invalid opt.fs: must be an object providing readSync returning the number of bytes read'
        let mk = (first) => {
            let n = 0
            return {
                statSync: fs.statSync,
                lstatSync: fs.lstatSync,
                openSync: fs.openSync,
                readSync: (h, b) => {
                    if (n++ === 0) {
                        b.fill(1) //緩衝填1: 回報幾位元組即相當於雜湊幾個1
                        return first
                    }
                    return 0
                },
                closeSync: fs.closeSync,
            }
        }
        let run = (first) => runSync((u) => fsGetFileHashCore(fp, withMode({ fs: mk(first), crypto, type: 'sha256' }, u)))
        let a = run(CH)
        assert.strict.deepStrictEqual([a.ok, a.value], [true, sha('sha256', Buffer.alloc(CH, 1))])
        let b = run(1)
        assert.strict.deepStrictEqual([b.ok, b.value], [true, sha('sha256', Buffer.alloc(1, 1))])
        let z = run(0)
        assert.strict.deepStrictEqual([z.ok, z.value], [true, sha('sha256', '')])
        for (let bad of [CH + 1, 2 * CH, -1, NaN, null, undefined]) {
            let r = run(bad)
            assert.strict.deepStrictEqual([r.ok, r.message], [false, msg], String(bad))
        }
    })

    //同步模式之開檔與關檔: 以唯讀('r')開啟, 成功與讀取失敗兩條路徑都關閉同一個檔案描述子(傳入closeSync者即openSync所回)
    it(`should open the file read-only and close the same file descriptor in the sync mode, on success and when the read fails`, function() {
        let opens = []
        let closes = []
        let mk = (readSync) => ({
            statSync: fs.statSync,
            lstatSync: fs.lstatSync,
            openSync: (...a) => {
                let h = fs.openSync(...a)
                opens.push({ a, h })
                return h
            },
            readSync,
            closeSync: (h) => {
                closes.push(h)
                fs.closeSync(h)
            },
        })
        let ok = runSync((u) => fsGetFileHashCore(fp, withMode({ fs: mk(fs.readSync), crypto, type: 'sha256' }, u)))
        assert.strict.deepStrictEqual([ok.ok, ok.value], [true, sha('sha256', 'xyz')])
        assert.strict.deepStrictEqual(opens.map((o) => o.a), [[fp, 'r']])
        assert.strict.deepStrictEqual(closes, opens.map((o) => o.h))

        opens.length = 0
        closes.length = 0
        let failRead = () => {
            throw Object.assign(new Error('x'), { code: 'EIO' })
        }
        let bad = runSync((u) => fsGetFileHashCore(fp, withMode({ fs: mk(failRead), crypto }, u)))
        assert.strict.deepStrictEqual([bad.ok, bad.message], [false, 'operation failed (code EIO)'])
        assert.strict.strictEqual(opens.length, 1)
        assert.strict.deepStrictEqual(closes, opens.map((o) => o.h))
    })

    //讀取opt之鍵拋錯(getter拋Node原生錯誤)於前置檢測內被攔截: 兩種模式之訊息相同, 為固定詞彙加錯誤碼(不帶路徑), 同步保留code
    it(`should fail with the same sanitized message in both modes when reading an opt key throws (Core, prep error path)`, async function() {
        let boom = () => Object.assign(new Error(`EACCES: permission denied, open '${fp}'`), { code: 'EACCES' })
        let mkOpt = (u) => {
            let o = { fs, crypto }
            Object.defineProperty(o, 'type', {
                enumerable: true,
                get() {
                    throw boom()
                },
            })
            if (u) {
                o.useSync = true
            }
            return o
        }
        let { sync, async } = await both((u) => fsGetFileHashCore(fp, mkOpt(u)), 'type getter throws')
        assert.strict.deepStrictEqual([sync.ok, sync.message], [false, 'operation failed (code EACCES)'])
        assert.strict.strictEqual(sync.err.code, 'EACCES')
        assert.strict.strictEqual(async.message, 'operation failed (code EACCES)')
    })

    //展開opt時拋錯(fsGetFileHash之合併, getter拋Node原生錯誤): 同步拋Error(message同非同步reject之字串, 保留code), 非同步reject字串且不同步拋錯
    it(`should fail with the same sanitized message in both modes when expanding opt throws (fsGetFileHash, merge error path)`, async function() {
        let mkOpt = (u) => {
            let o = { type: 'sha256' }
            Object.defineProperty(o, 'fs', {
                enumerable: true,
                get() {
                    throw Object.assign(new Error(`EACCES: permission denied, open '${fp}'`), { code: 'EACCES' })
                },
            })
            if (u) {
                o.useSync = true
            }
            return o
        }
        let { sync, async } = await both((u) => fsGetFileHash(fp, mkOpt(u)), 'fs getter throws')
        assert.strict.deepStrictEqual([sync.ok, sync.message], [false, 'operation failed (code EACCES)'])
        assert.strict.strictEqual(sync.err.code, 'EACCES')
        assert.strict.strictEqual(async.message, 'operation failed (code EACCES)')
    })

    //readUseSync(S2): 只有一般物件之自有useSync恰為布林true才回true, 其餘一律回布林false(含讀取拋錯、已撤銷之Proxy), 不拋錯
    it(`should read useSync as exactly true only from an own property of a plain object, else exactly false, never throwing (S2)`, function() {
        class K {
            constructor() {
                this.useSync = true
            }
        }
        let getter = {}
        Object.defineProperty(getter, 'useSync', {
            enumerable: true,
            get() {
                throw new Error('boom')
            },
        })
        let { proxy, revoke } = Proxy.revocable({ useSync: true }, {})
        revoke()
        assert.strict.strictEqual(readUseSync({ useSync: true }), true)
        let falses = [undefined, null, 'x', 5, true, [], Object.assign([], { useSync: true }), new K(), {}, { useSync: false }, { useSync: 'true' }, { useSync: 1 }, { useSync: null }, Object.create({ useSync: true }), getter, proxy]
        for (let [i, v] of falses.entries()) {
            assert.strict.strictEqual(readUseSync(v), false, `case ${i}`)
        }
    })

    //omitUseSync: 非一般物件或無useSync自有鍵者原樣回傳(同一個參照); 有者回新的淺複本, 不含useSync(其存取器拋錯亦不拋出), 其餘可列舉之自有鍵(含存取器之描述子與Symbol鍵)原樣帶過而不觸發存取器, 不可列舉者不帶
    it(`should return opt itself unless it is a plain object owning useSync, else a shallow copy without useSync keeping the other enumerable own keys`, function() {
        class K {
            constructor() {
                this.useSync = true
            }
        }
        let plain = { a: 1 }
        assert.strict.strictEqual(omitUseSync(plain), plain)
        let arr = Object.assign([1], { useSync: true })
        assert.strict.strictEqual(omitUseSync(arr), arr)
        let k = new K()
        assert.strict.strictEqual(omitUseSync(k), k)
        for (let v of [null, undefined, 5, 'x']) {
            assert.strict.strictEqual(omitUseSync(v), v)
        }

        let calls = 0
        let sym = Symbol('s')
        let src = { a: 1, useSync: true, [sym]: 2 }
        Object.defineProperty(src, 'g', {
            enumerable: true,
            get() {
                calls++
                return 3
            },
        })
        Object.defineProperty(src, 'hidden', { enumerable: false, value: 4 })
        let out = omitUseSync(src)
        assert.strict.notStrictEqual(out, src)
        assert.strict.deepStrictEqual(Reflect.ownKeys(out), ['a', 'g', sym])
        assert.strict.strictEqual(out.a, 1)
        assert.strict.strictEqual(out[sym], 2)
        assert.strict.strictEqual(typeof Object.getOwnPropertyDescriptor(out, 'g').get, 'function')
        assert.strict.strictEqual(calls, 0) //存取器未被觸發
        assert.strict.strictEqual(out.g, 3)

        let t = { a: 1 }
        Object.defineProperty(t, 'useSync', {
            enumerable: true,
            get() {
                throw new Error('boom')
            },
        })
        let o2 = omitUseSync(t)
        assert.strict.deepStrictEqual(Reflect.ownKeys(o2), ['a'])
    })

    //只認一般檔案本身: 注入之lstatSync回報為連結時不開檔(兩種模式)
    it(`should refuse a link and not open the file in both modes (injected lstatSync)`, async function() {
        let opened = 0
        let linkStat = { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true }
        let fakeFs = { statSync: fs.statSync, lstatSync: () => linkStat, openSync: () => ++opened, readSync: () => 0, closeSync: () => {}, createReadStream: () => ++opened }
        let { sync, async } = await both((u) => fsGetFileHashCore(fp, withMode({ fs: fakeFs, crypto }, u)), 'link')
        assert.strict.deepStrictEqual([sync.message, async.message, opened], ['invalid fp: must be an existing file', 'invalid fp: must be an existing file', 0])
    })

    //S2: useSync非布林true者取預設(非同步), 不得同步完成或同步拋錯
    it(`should take the default async mode when useSync is not the boolean true (S2)`, async function() {
        for (let [name, opt] of hostileOpts({ type: 'sha256' })) {
            let p = null
            try {
                p = fsGetFileHash(fp, opt)
            }
            catch (err) {
                assert.fail(`${name}: must not throw synchronously: ${err.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            assert.strict.strictEqual(await p, sha('sha256', 'xyz'), name)
        }
        //無效之路徑亦不同步拋錯, 以reject回報
        for (let [name, opt] of hostileOpts({})) {
            let p = null
            try {
                p = fsGetFileHash('', opt)
            }
            catch (err) {
                assert.fail(`${name}: must not throw synchronously: ${err.message}`)
            }
            await assert.rejects(p, (m) => m === 'invalid fp: must be a non-empty string', name)
        }
    })

    it(`should not take the sync mode from an inherited useSync (prototype pollution) nor from a non-plain opt`, async function() {
        Object.prototype.useSync = true // eslint-disable-line no-extend-native -- 刻意汙染原型以驗不採用繼承鍵
        try {
            let p = fsGetFileHash(fp)
            assert.strict.ok(p instanceof Promise)
            assert.strict.strictEqual(await p, sha('sha512', 'xyz'))
        }
        finally {
            delete Object.prototype.useSync
        }
    })

    //S1: 預設false, 即非同步; 回傳Promise且不同步拋錯
    it(`should default to the async mode and never throw synchronously`, async function() {
        for (let f of ['', null, `${fd}/none`, `${fd}/sub`, fp]) {
            let p = fsGetFileHash(f)
            assert.strict.ok(p instanceof Promise)
            await p.catch(() => {})
        }
    })

    //舊名: 契約不變(本即拋錯), 與新寫法同值同訊息
    it(`should keep the old names fsGetFileHashSync and fsGetFileHashSyncCore with unchanged contracts, equal to the useSync mode`, async function() {
        assert.strict.strictEqual(fsGetFileHashSync(fp, { type: 'sha256' }), fsGetFileHash(fp, { type: 'sha256', useSync: true }))
        assert.strict.strictEqual(fsGetFileHashSync(big), sha('sha512', bigBuf))
        let dep = { fs, crypto }
        assert.strict.strictEqual(fsGetFileHashSyncCore(fp, dep), fsGetFileHashCore(fp, { ...dep, useSync: true }))
        for (let [f, opt] of [['', {}], [`${fd}/none`, {}], [`${fd}/sub`, {}], [fp, { type: 'xxhash64' }], [fp, { type: 'nope' }]]) {
            let o = runSync(() => fsGetFileHashSync(f, opt))
            let n = runSync((u) => fsGetFileHash(f, withMode(opt, u)))
            assert.strict.deepStrictEqual([o.ok, o.message], [n.ok, n.message], `${f} ${JSON.stringify(opt)}`)
        }
        //舊名不讀opt.useSync: 永遠同步(給false亦同)
        let r = fsGetFileHashSync(fp, { useSync: false })
        assert.strict.strictEqual(typeof r, 'string')
    })

    //S3、S10: JSDoc寫明預設值與兩種模式之回傳、同步模式阻塞整個執行緒
    it(`should document opt.useSync, both modes of @returns, the blocking warning and the deprecation of the old names (S3、S10)`, function() {
        let read = (n) => fs.readFileSync(new URL(`../src/${n}.mjs`, import.meta.url), 'utf8')
        for (let n of ['fsGetFileHash', 'fsGetFileHashCore']) {
            let s = read(n)
            assert.strict.ok(/不能處理其他事/.test(s) && /一般情況用非同步/.test(s), `${n} S10`)
            assert.strict.ok(/@param \{Boolean\} \[opt\.useSync=false\]/.test(s), n)
            assert.strict.ok(/@returns \{Promise\|String\}/.test(s), n)
            assert.strict.ok(/@throws \{Error\}/.test(s), n)
            assert.strict.ok(/useSync: true/.test(s), `${n} sync example`)
        }
        for (let [n, to] of [['fsGetFileHashSync', 'fsGetFileHash'], ['fsGetFileHashSyncCore', 'fsGetFileHashCore']]) {
            let s = read(n)
            assert.strict.ok(/@deprecated 將於下一版移除，改用/.test(s), n)
            assert.strict.ok(s.includes(`${to}(`), n)
        }
    })

})
