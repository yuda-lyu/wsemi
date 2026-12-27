import fs from 'fs'
import assert from 'assert'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import fsWriteBufferAtomic from '../src/fsWriteBufferAtomic.mjs'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import { holdOpen } from './tools/fsSafeKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'fsWriteBufferAtomic') //測試夾具, after刪除
let runner = join(__dirname, 'tools', 'fsWriteBufferAtomicRunner.mjs')

let nCase = 0
let newDir = () => {
    nCase++
    let d = join(fdFix, `c${nCase}`)
    fs.mkdirSync(d, { recursive: true })
    return d
}
let tmps = (d) => fs.readdirSync(d).filter((v) => v.endsWith('.tmp'))
let rd = (fp) => fs.readFileSync(fp) //Buffer, 不經編碼

//eq, 逐位元組相同(實際值為二進位, 失敗時不以inspect組訊息: 以assert.ok加固定訊息, 不內插該值)
let eq = (actual, want, msg) => {
    assert.ok(Buffer.from(actual).equals(Buffer.from(want)), `bytes differ: ${msg}`)
}

//內容夾具: ALL256為位元組值0~255各一個; NASTY含BOM、CRLF、單獨LF與CR、NUL、0x1a與非法之utf-8序列(經utf-8字串往返或換行轉換即改變)
let ALL256 = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
let NASTY = Buffer.from([0xef, 0xbb, 0xbf, 0x0d, 0x0a, 0x0a, 0x0d, 0x00, 0x1a, 0xc0, 0x80, 0xed, 0xa0, 0x80, 0xf8, 0x88, 0x80, 0x80, 0x80, 0xff, 0xfe, 0xc3])
let OLD = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07])
let BUSY = ['EPERM', 'EBUSY', 'EACCES'] //占用類錯誤碼(R-FS-ATOMIC-01規則2)
let NEW = Buffer.from([0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9])

//mkBig, 決定性之偽隨機位元組(線性同餘, 每位元組取高位), 供大檔案
let mkBig = (n) => {
    let b = Buffer.alloc(n)
    let s = 123456789
    for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0
        b[i] = s >>> 24
    }
    return b
}


describe(`fsWriteBufferAtomic`, function() {

    this.timeout(120000)

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(fdFix, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    it(`should be exported by index from its own module (with its Core)`, function() {
        //R-SCOPE-01: 對外匯出, 與其他fs函數同為Fn加Core成對; index於Node內無法整份載入(viewerjs之css), 故檢查匯出行
        let c = fs.readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8')
        assert.strict.deepStrictEqual(c.includes(`export { default as fsWriteBufferAtomic } from './fsWriteBufferAtomic.mjs'`), true)
        assert.strict.deepStrictEqual(c.includes(`export { default as fsWriteBufferAtomicCore } from './fsWriteBufferAtomicCore.mjs'`), true)
    })

    //規格(R-FS-ATOMIC-02): 自動建父目錄、原子寫入不留暫存檔、回傳檔名(信封式 { success })、覆寫既有檔、逐位元組寫入
    describe(`寫入`, function() {

        it(`should create parent folders, write every byte value 0..255 byte for byte, return { success: fp } and leave no temp file`, function() {
            let d = newDir()
            let fp = join(d, 'a', 'b', 'c.bin')
            let r = fsWriteBufferAtomic(fp, ALL256)
            assert.strict.deepStrictEqual(r, { success: fp })
            eq(rd(fp), ALL256, 'ALL256')
            assert.strict.deepStrictEqual(tmps(dirname(fp)), [])
            assert.strict.deepStrictEqual(fs.readdirSync(dirname(fp)), ['c.bin'])
        })

        it(`should write BOM, CRLF, lone LF and CR, NUL, 0x1a and invalid utf-8 sequences unchanged (no encoding and no newline conversion)`, function() {
            let d = newDir()
            let fp = join(d, 'nasty.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, NASTY), { success: fp })
            eq(rd(fp), NASTY, 'NASTY')
            assert.strict.deepStrictEqual(fs.statSync(fp).size, NASTY.length)
        })

        it(`should write the same bytes as fsWriteTextAtomic does for the utf-8 bytes of a text (the two functions differ only in the content kind)`, function() {
            let d = newDir()
            let text = '中文abc😀\r\n第二行\n'
            let fpT = join(d, 't.txt')
            let fpB = join(d, 'b.bin')
            assert.strict.deepStrictEqual(fsWriteTextAtomic(fpT, text), { success: fpT })
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fpB, Buffer.from(text, 'utf8')), { success: fpB })
            eq(rd(fpB), rd(fpT), 'same bytes')
        })

        it(`should overwrite an existing file with the new complete bytes (longer, then shorter: no tail of the old content)`, function() {
            let d = newDir()
            let fp = join(d, 'a.bin')
            fs.writeFileSync(fp, ALL256)
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, NEW), { success: fp })
            eq(rd(fp), NEW, 'shorter')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, NASTY), { success: fp })
            eq(rd(fp), NASTY, 'longer')
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['a.bin'])
        })

        it(`should write a zero-length buffer as a zero-length file (replacing a non-empty one)`, function() {
            let d = newDir()
            let fp = join(d, 'e.bin')
            fs.writeFileSync(fp, OLD)
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, Buffer.alloc(0)), { success: fp })
            assert.strict.deepStrictEqual(fs.statSync(fp).size, 0)
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, new Uint8Array(0)), { success: fp })
            assert.strict.deepStrictEqual(fs.statSync(fp).size, 0)
        })

        it(`should write a large buffer (8 MB) completely`, function() {
            let d = newDir()
            let fp = join(d, 'big.bin')
            let big = mkBig(8 * 1024 * 1024)
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, big), { success: fp })
            assert.ok(rd(fp).equals(big), '8 MB must be written byte for byte')
        })

        it(`should write a Uint8Array view with a byteOffset (only the viewed range) and a Buffer subarray`, function() {
            let d = newDir()
            let ab = new ArrayBuffer(12)
            let full = new Uint8Array(ab)
            for (let i = 0; i < 12; i++) {
                full[i] = 200 + i //逐筆相異
            }
            let fp = join(d, 'view.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, new Uint8Array(ab, 4, 5)), { success: fp })
            eq(rd(fp), [204, 205, 206, 207, 208], 'view')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, ALL256.subarray(254)), { success: fp })
            eq(rd(fp), [254, 255], 'subarray')
        })

        it(`should work with a relative path and with spaces and Chinese characters in the path`, function() {
            let d = newDir()
            let fp = join(d, '空 格 資料夾', '圖 檔.png')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, ALL256), { success: fp })
            eq(rd(fp), ALL256, 'chinese path')
            let rel = join('test', '_tmp', 'fsWriteBufferAtomic', `c${nCase}`, 'rel.bin') //相對於本進程工作目錄(專案根)
            let r = fsWriteBufferAtomic(rel, NEW)
            assert.strict.deepStrictEqual(r, { success: rel })
            eq(rd(join(d, 'rel.bin')), NEW, 'relative path')
        })

        //純檔名(無資料夾部分)寫入工作目錄; 以子行程之工作目錄=夾具資料夾驗證(不在mocha行程內chdir)
        it(`should write a bare file name (no folder part) into the current folder`, function() {
            let d = newDir()
            let { r } = runChildCase(runner, 'bareName', { cwd: d })
            assert.strict.deepStrictEqual(r.r, { success: 'bare.bin' })
            eq(rd(join(d, 'bare.bin')), [0, 255, 128, 13, 10], 'bare name')
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['bare.bin'])
        })

        //直接上層為連結(junction/符號連結)時寫進連結所指之資料夾(同fsWriteTextAtomic)
        it(`should write through a parent folder that is a link (junction/symlink) to a real folder`, function() {
            let d = newDir()
            let real = join(d, 'real')
            let link = join(d, 'link')
            fs.mkdirSync(real)
            fs.symlinkSync(real, link, 'junction')
            try {
                let fp = join(link, 'a.bin')
                assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, NASTY), { success: fp })
                eq(rd(join(real, 'a.bin')), NASTY, 'via link')
                assert.strict.deepStrictEqual(tmps(real), [])
            }
            finally {
                try {
                    fs.rmdirSync(link) //只移除連結本身(不跟隨), 再由after刪除夾具
                }
                catch (e) {
                    fs.unlinkSync(link)
                }
            }
            assert.strict.deepStrictEqual(fs.existsSync(join(real, 'a.bin')), true) //連結目標完好
        })

        it(`should leave every file complete after many sequential writes of different sizes (each write replaces the whole content)`, function() {
            let d = newDir()
            let fp = join(d, 'seq.bin')
            let cs = [mkBig(10000), Buffer.from([1, 2, 3, 4, 5]), mkBig(200000), Buffer.alloc(0), Buffer.from([255])]
            for (let i = 0; i < 30; i++) {
                let c = cs[i % cs.length]
                assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, c), { success: fp })
                assert.ok(rd(fp).equals(c), `round ${i}`)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['seq.bin'])
        })

        it(`should keep several files of one folder independent (no cross-over between targets)`, function() {
            let d = newDir()
            for (let i = 0; i < 10; i++) {
                assert.ok(fsWriteBufferAtomic(join(d, `f${i}.bin`), Buffer.from([i, 255 - i, i * 3])).success)
            }
            for (let i = 0; i < 10; i++) {
                eq(rd(join(d, `f${i}.bin`)), [i, 255 - i, i * 3], `f${i}`)
            }
            assert.strict.deepStrictEqual(tmps(d), [])
        })

    })

    //規格(R-FS-ATOMIC-01, 774b): 目標須不存在或為一般檔案, 既存資料夾於建暫存檔之前即以種類訊息拒收(不重試、不留暫存檔); 原fallbackOverwrite已移除(D10)
    describe(`失敗(目標路徑為既存資料夾)`, function() {

        it(`should return the kind message before creating a temp file, keep the folder as it is and leave no temp file when the target path is an existing folder`, function() {
            let d = newDir()
            let target = join(d, 'adir')
            fs.mkdirSync(target)
            fs.writeFileSync(join(target, 'inner.bin'), OLD)
            let evs = []
            let r = fsWriteBufferAtomic(target, NEW, { onTrace: (e) => evs.push(e) })
            assert.strict.deepStrictEqual(r, { error: stateErr('invalid fp: must be a file or not exist', 'EISDIR') })
            assert.strict.deepStrictEqual(evs, [{ type: 'done', ok: false, reason: 'prepare' }]) //不嘗試rename(不重試)
            assert.ok(fs.statSync(target).isDirectory())
            eq(rd(join(target, 'inner.bin')), OLD, 'inner')
            assert.strict.deepStrictEqual(tmps(d), [])
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['adir'])
        })

        it(`should ignore the removed opt.fallbackOverwrite: a folder target is still rejected by kind, nothing overwritten (D10)`, function() {
            let d = newDir()
            let target = join(d, 'adir')
            fs.mkdirSync(target)
            let r = fsWriteBufferAtomic(target, NEW, { fallbackOverwrite: true })
            assert.strict.deepStrictEqual(r, { error: stateErr('invalid fp: must be a file or not exist', 'EISDIR') })
            assert.ok(fs.statSync(target).isDirectory())
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`should return { error } when a parent path is an existing file`, function() {
            let d = newDir()
            fs.writeFileSync(join(d, 'afile'), 'x')
            let r = fsWriteBufferAtomic(join(d, 'afile', 'a.bin'), NEW)
            assert.ok(r.error)
            assert.strict.deepStrictEqual(fs.readFileSync(join(d, 'afile'), 'utf8'), 'x')
            assert.strict.deepStrictEqual(tmps(d), [])
        })

    })

    //規格: 目標檔被他行程開著時(Windows: rename回EPERM)有上限地重試, 放開後成功; 持續占用則回error, 舊內容完整, 不留暫存檔(role-handler-for-command-windows §2.6)
    describe(`Windows真實占用: 子行程以openSync開著目標檔`, function() {

        it(`(win32) should retry while the target is open and replace it byte for byte after the holder releases it`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = newDir()
            let fp = join(d, 'held.bin')
            fs.writeFileSync(fp, OLD)
            let h = await holdOpen(fp, join(d, 'flag'))
            let ev = []
            let r = fsWriteBufferAtomic(fp, NASTY, {
                retries: 14,
                onTrace: (e) => {
                    ev.push(e)
                    if (e.type === 'retry' && ev.filter((x) => x.type === 'retry').length === 1) {
                        h.release()
                    }
                },
            })
            await h.exited
            assert.ok(r.success, 'must succeed after the holder released the file')
            assert.ok(BUSY.includes(ev.find((e) => e.type === 'retry').code), 'a busy code (EPERM, EBUSY or EACCES)') //他版可能回EBUSY或EACCES(審計§1第15列)
            assert.strict.deepStrictEqual(ev.find((e) => e.type === 'retry').step, 'commit')
            eq(rd(fp), NASTY, 'new bytes')
            assert.strict.deepStrictEqual(tmps(d), [])
        })

        it(`(win32) should give up while the target stays open: { error } with a busy code, the old bytes complete, no temp file`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = newDir()
            let fp = join(d, 'held.bin')
            fs.writeFileSync(fp, OLD)
            let h = await holdOpen(fp, join(d, 'flag'))
            let r = fsWriteBufferAtomic(fp, NASTY, { retries: 1 })
            h.release()
            await h.exited
            assert.ok(BUSY.includes(r.error.code), 'a busy code (EPERM, EBUSY or EACCES)')
            eq(rd(fp), OLD, 'old bytes')
            assert.strict.deepStrictEqual(tmps(d), [])
        })

    })

    //規格: 輸入參數之檢測機制 K2(必須參數不合即回報,fs系家族以結果物件error回報、不拋)/K3(opt非預期改用預設)
    describe(`輸入檢測(K2/K3)`, function() {

        it(`should return { error } with an explanatory string and create nothing when fp is invalid`, function() {
            let d = newDir()
            for (let fp of [undefined, null, '', 5, true, {}, [], ['a.bin']]) {
                assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, OLD), { error: 'invalid fp: must be a non-empty string' }, String(typeof fp))
            }
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(), { error: 'invalid fp: must be a non-empty string' })
            assert.strict.deepStrictEqual(fs.readdirSync(d), [])
        })

        it(`should return { error } with an explanatory string and create nothing (not even the parent folder) when buf is not a Uint8Array (string, null, ArrayBuffer, DataView, other TypedArray, array)`, function() {
            let d = newDir()
            let bads = [undefined, null, 'abc', '', 5, true, {}, [], [1, 2, 3], new ArrayBuffer(3), new DataView(new ArrayBuffer(3)), new Uint16Array(2), new Int8Array(2), new Float64Array(1)]
            for (let i = 0; i < bads.length; i++) {
                let r = fsWriteBufferAtomic(join(d, 'never', 'a.bin'), bads[i])
                assert.ok(r.error === 'invalid buf: must be a Uint8Array' && Object.keys(r).join() === 'error', `must be the fixed invalid-buf message for case #${i}`) //標籤只用索引(不對值求字串)
            }
            let ab = new ArrayBuffer(4)
            let v = new Uint8Array(ab)
            structuredClone(ab, { transfer: [ab] })
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(join(d, 'never', 'b.bin'), v), { error: 'invalid buf: must be readable binary' }) //已分離之檢視(審計§1第7列)
            assert.strict.deepStrictEqual(fs.readdirSync(d), []) //連父資料夾都不建
        })

        it(`should use defaults when opt is null, a primitive or an array (K3), and write normally`, function() {
            let d = newDir()
            let n = 0
            for (let o of [undefined, null, 5, 'x', true, [], () => 1, { retries: 'x', fallbackOverwrite: 'y', onTrace: 5 }]) {
                n++
                let fp = join(d, `a${n}.bin`)
                assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, NEW, o), { success: fp })
            }
        })

        it(`should not throw and write with defaults when opt or one of its keys is unreadable (getter throws, revoked Proxy; V4丙: not given, 774b)`, function() {
            let d = newDir()
            let p = Proxy.revocable({}, {})
            p.revoke()
            let o1 = {
                get retries() {
                    throw new Error('getter')
                }
            }
            let o2 = {
                get debug() {
                    throw new Error('getter')
                }
            }
            let o3 = {
                get onTrace() {
                    throw new Error('getter')
                }
            }
            let n = 0
            for (let o of [p.proxy, o1, o2, o3]) {
                n++
                let fp = join(d, `u${n}.bin`)
                let r
                assert.doesNotThrow(() => {
                    r = fsWriteBufferAtomic(fp, OLD, o)
                })
                assert.strict.deepStrictEqual(r, { success: fp })
                eq(rd(fp), OLD, `u${n}`)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['u1.bin', 'u2.bin', 'u3.bin', 'u4.bin'])
        })

        it(`should not read opt.fs or opt.path at all, not even call their getters (the built-in fs and path are fixed and opt is not spread; 外審B-R25、A-R4, 774b)`, function() {
            let d = newDir()
            let k = { fs: 0, path: 0, retries: 0 }
            let o = {}
            for (let key of ['fs', 'path', 'retries']) {
                Object.defineProperty(o, key, {
                    enumerable: true,
                    get() {
                        k[key]++
                        return key === 'retries' ? 0 : {}
                    },
                })
            }
            let fp = join(d, 'g.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, OLD, o), { success: fp })
            assert.strict.deepStrictEqual(k, { fs: 0, path: 0, retries: 1 }) //retries只讀一次
            eq(rd(fp), OLD, 'g')
        })

        it(`should always use the built-in fs (opt.fs given by the caller is ignored)`, function() {
            let d = newDir()
            let called = 0
            let fake = {
                lstatSync: () => {
                    called++
                    throw new Error('fake')
                },
                writeFileSync: () => {
                    called++
                    throw new Error('fake')
                },
            }
            let fp = join(d, 'a.bin')
            assert.strict.deepStrictEqual(fsWriteBufferAtomic(fp, NASTY, { fs: fake }), { success: fp })
            assert.strict.deepStrictEqual(called, 0)
            eq(rd(fp), NASTY, 'real fs bytes')
        })

        it(`should accept onTrace through the public function (events: attempt, done)`, function() {
            let d = newDir()
            let evs = []
            fsWriteBufferAtomic(join(d, 'a.bin'), OLD, { onTrace: (e) => evs.push(e.type) })
            assert.strict.deepStrictEqual(evs, ['attempt', 'done'])
        })

    })

    //與fsWriteTextAtomic之關係: 同為信封式, 成功時回傳形狀相同, 失敗時error恆為truthy
    describe(`與fsWriteTextAtomic之結果形狀一致`, function() {

        it(`should return the same envelope shape as fsWriteTextAtomic on success ({ success: fp }) and a truthy error on failure`, function() {
            let d = newDir()
            let a = fsWriteTextAtomic(join(d, 'p.txt'), 'x')
            let b = fsWriteBufferAtomic(join(d, 'q.bin'), OLD)
            assert.strict.deepStrictEqual([Object.keys(a), Object.keys(b)], [['success'], ['success']])
            fs.mkdirSync(join(d, 'dd'))
            let a2 = fsWriteTextAtomic(join(d, 'dd'), 'x')
            let b2 = fsWriteBufferAtomic(join(d, 'dd'), OLD)
            assert.ok(a2.error && b2.error)
            assert.strict.deepStrictEqual([Object.keys(a2), Object.keys(b2)], [['error'], ['error']])
        })

    })

})
