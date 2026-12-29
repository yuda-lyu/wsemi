import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'


//規格(R-FS-ATOMIC-04, 使用端回報): fsWriteTextAtomic、fsWriteBufferAtomic(含Core)之opt.mtime(毫秒之有限數或有效之Date, 預設不設定)
//  就位之前即設好暫存檔之修改時間; 設不了者不就位、清除暫存檔並回error, 原檔不變; 給了而無效者寫入前即回error; 注入之fs沒有utimesSync者為相依無效
//WSEMI_ATOMIC_SRC可指定src資料夾(供改前版驗證)
let __dirname = path.dirname(fileURLToPath(import.meta.url))
let fdSrc = process.env.WSEMI_ATOMIC_SRC || path.resolve(__dirname, '../src')
let load = async (n) => (await import(pathToFileURL(path.join(fdSrc, `${n}.mjs`)).href)).default
let wText = await load('fsWriteTextAtomic')
let wBuf = await load('fsWriteBufferAtomic')
let wTextCore = await load('fsWriteTextAtomicCore')
let wBufCore = await load('fsWriteBufferAtomicCore')

let u8 = new Uint8Array([110, 101, 119])
let isWin = process.platform === 'win32'
let MSG_BAD = 'invalid opt.mtime: must be a finite number of milliseconds or a valid Date'
let MSG_STORE = 'invalid opt.mtime: must be a time that the file system can store'


describe('atomic write opt.mtime (R-FS-ATOMIC-04)', function() {

    let root = path.join(__dirname, '_tmp', 'fsWriteAtomicMtime')
    let n = 0

    //fresh, 每案一個新資料夾, 內含舊檔old.txt(修改時間2001年)
    let fresh = () => {
        let fd = path.join(root, `${++n}`)
        fs.mkdirSync(fd, { recursive: true })
        let fp = path.join(fd, 'old.txt')
        fs.writeFileSync(fp, 'old')
        fs.utimesSync(fp, 1e9, 1e9)
        return { fd, fp }
    }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
        assert.ok(!fs.existsSync(root))
    })

    //四個函數: [名稱, 呼叫(fp, opt, 注入之fs)]
    let funs = [
        ['fsWriteTextAtomic', (fp, o) => wText(fp, 'new', o), false],
        ['fsWriteBufferAtomic', (fp, o) => wBuf(fp, u8, o), false],
        ['fsWriteTextAtomicCore', (fp, o, f = fs) => wTextCore(fp, 'new', { fs: f, path, ...o }), true],
        ['fsWriteBufferAtomicCore', (fp, o, f = fs) => wBufCore(fp, u8, { fs: f, path, ...o }), true],
    ]

    for (let [name, w, core] of funs) {
        describe(name, function() {

            it('should give the file the time, for a new and an existing file, as a number or a Date', function() {
                let ts = [0, 1, 1e12, 1700000000123, 1700000000123.456, Date.UTC(2038, 0, 20), Date.UTC(2106, 0, 1), new Date(1700000000123), new Date(0)]
                for (let t of ts) {
                    let { fd, fp } = fresh()
                    for (let p of [fp, path.join(fd, 'n1', 'new.txt')]) {
                        assert.deepEqual(w(p, { mtime: t }), { success: p })
                        let got = fs.statSync(p).mtimeMs
                        //NTFS、ext4等之單位小於0.001毫秒; 秒數以雙精度表示之捨入約0.0002毫秒
                        assert.ok(Math.abs(got - Number(t)) < 0.01, `${Number(t)}: ${got}`)
                        assert.equal(fs.readFileSync(p, 'utf8'), 'new')
                    }
                    assert.deepEqual(fs.readdirSync(fd).sort(), ['n1', 'old.txt']) //不留暫存檔
                }
            })

            it('should leave the time alone when it is not given, undefined or null', function() {
                for (let o of [{}, { mtime: undefined }, { mtime: null }]) {
                    let { fp } = fresh()
                    let t0 = Date.now()
                    assert.deepEqual(w(fp, o), { success: fp })
                    let got = fs.statSync(fp).mtimeMs
                    assert.ok(got >= t0 - 2000 && got <= Date.now() + 2000, `${got - t0}`)
                }
            })

            it('should refuse an invalid time before writing, and make nothing', function() {
                let fake = { getTime: () => 1e12, valueOf: () => 1e12 }
                for (let v of [NaN, Infinity, -Infinity, new Date(NaN), new Date('x'), '1700000000000', '', true, false, 1700000000000n, {}, [], [1e12], fake, Object.create(Date.prototype), () => 1e12, Symbol('x'), new Number(1e12)]) { // eslint-disable-line no-new-wrappers
                    let { fd, fp } = fresh()
                    for (let p of [fp, path.join(fd, 'n1', 'new.txt')]) {
                        assert.deepEqual(w(p, { mtime: v }), { error: MSG_BAD })
                    }
                    assert.deepEqual(fs.readdirSync(fd), ['old.txt'])
                    assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                    assert.equal(fs.statSync(fp).mtimeMs, 1e12)
                }
                //讀取拋錯; opt非一般物件而有此鍵: 不略過而拒收
                let { fp } = fresh()
                let bad = Object.defineProperty({}, 'mtime', {
                    enumerable: true,
                    get: () => {
                        throw new Error('secret')
                    },
                })
                if (!core) {
                    assert.deepEqual(w(fp, bad), { error: MSG_BAD })
                    class Opt {
                        constructor() {
                            this.mtime = 1e12
                        }
                    }
                    assert.deepEqual(w(fp, new Opt()), { error: 'invalid opt: must be a readable object' })
                }
                assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
            })

            it('should check the path and the content first', function() {
                assert.deepEqual(w('', { mtime: NaN }), { error: 'invalid fp: must be a non-empty string' })
                let f = name.includes('Buffer') ? wBuf : wText
                assert.match(f('a.txt', 5, { mtime: NaN }).error, /^invalid (c|buf): /)
            })

            //Windows之Node把1970年以前與2106年2月7日以後之時刻存成另一個時刻而不報錯: 回讀核對後拒收
            it('should not replace the file when the time can not be stored', function() {
                if (!isWin) {
                    this.skip()
                }
                for (let v of [-1000, -1e12, new Date(-1e12), Date.UTC(2107, 0, 1), Date.UTC(9999, 0, 1), 8.64e15, 1e300]) {
                    let { fd, fp } = fresh()
                    let r = w(fp, { mtime: v })
                    assert.equal(r.error.code, 'EINVAL', String(Number(v)))
                    assert.ok([MSG_STORE, 'operation failed (code EINVAL)'].includes(r.error.message), r.error.message)
                    assert.deepEqual(Object.keys(r), ['error'])
                    assert.deepEqual(fs.readdirSync(fd), ['old.txt'])
                    assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                    assert.equal(fs.statSync(fp).mtimeMs, 1e12)
                }
            })

            if (!core) {
                return
            }

            it('should set the time before the file takes its place', function() {
                let { fp } = fresh()
                let seen = []
                let f = {
                    ...fs,
                    renameSync: (a, b) => {
                        seen.push(['rename', path.basename(b), fs.statSync(a).mtimeMs, fs.statSync(b).mtimeMs])
                        return fs.renameSync(a, b)
                    },
                    utimesSync: (p, a, m) => {
                        seen.push(['utimes', p !== fp && path.dirname(p) === path.dirname(fp)])
                        return fs.utimesSync(p, a, m)
                    },
                }
                let t0 = Date.now()
                assert.deepEqual(w(fp, { mtime: 1500000000000 }, f), { success: fp })
                assert.deepEqual(seen, [['utimes', true], ['rename', 'old.txt', 1500000000000, 1e12]])
                assert.ok(fs.statSync(fp).atimeMs >= t0 - 2000) //存取時間為寫入當下
            })

            it('should not replace the file, and should remove the temporary file, when setting the time fails', function() {
                let boom = (code) => () => {
                    throw Object.assign(new Error('x'), { code })
                }
                for (let [utimesSync, message, code] of [
                    [boom('EPERM'), 'operation failed (code EPERM)', 'EPERM'],
                    [boom('ENOSYS'), 'operation failed (code ENOSYS)', 'ENOSYS'],
                    [() => {}, MSG_STORE, 'EINVAL'], //什麼也沒做而不報錯
                    [(p) => fs.utimesSync(p, 1, 1.5e9 + 2.5), MSG_STORE, 'EINVAL'], //差2.5秒
                    [(p) => fs.unlinkSync(p), MSG_STORE, 'EINVAL'], //暫存檔不見
                ]) {
                    let { fd, fp } = fresh()
                    let types = []
                    let r = w(fp, { mtime: 1.5e12, onTrace: (e) => types.push(e.type === 'done' ? `done ${e.ok} ${e.reason}` : e.type + e.step) }, { ...fs, utimesSync })
                    assert.deepEqual([r.error.message, r.error.code, Object.keys(r)], [message, code, ['error']])
                    assert.deepEqual(fs.readdirSync(fd), ['old.txt'])
                    assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                    assert.equal(types.at(-1), 'done false write')
                    assert.ok(!types.includes('attemptcommit'))
                }
            })

            it('should accept a time within the unit of the file system (2 seconds on FAT)', function() {
                for (let d of [-2, -1, 1, 2]) {
                    let { fp } = fresh()
                    let f = { ...fs, utimesSync: (p, a, m) => fs.utimesSync(p, a, m + d) }
                    assert.deepEqual(w(fp, { mtime: 1.5e12 }, f), { success: fp })
                }
                //界線: 逾2秒者即使只多1毫秒亦拒收
                for (let d of [-2.001, 2.001]) {
                    let { fp } = fresh()
                    let f = { ...fs, utimesSync: (p, a, m) => fs.utimesSync(p, a, m + d) }
                    assert.equal(w(fp, { mtime: 1.5e12 }, f).error.message, MSG_STORE)
                }
            })

            it('should pass a time before 1970 as a Date, because Node takes a negative number as now', function() {
                let { fp } = fresh()
                let got = []
                let st = (f) => (p, o) => {
                    let s = f(p, o)
                    if (got.length > 0 && !(o && o.bigint) && p !== fp) {
                        return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { mtimeMs: -1500 })
                    }
                    return s
                }
                let f = { ...fs, utimesSync: (p, a, m) => got.push(m), lstatSync: st(fs.lstatSync) }
                assert.deepEqual(w(fp, { mtime: -1500 }, f), { success: fp })
                assert.ok(got.length === 1 && got[0] instanceof Date && got[0].getTime() === -1500)
            })

            it('should ask for utimesSync only when the time is given', function() {
                let { fp } = fresh()
                let { utimesSync, ...part } = fs
                assert.equal(typeof utimesSync, 'function')
                assert.deepEqual(w(fp, { mtime: 1e12 }, part), { error: 'invalid opt.fs: must be an object providing lstatSync, mkdirSync, writeFileSync, renameSync, unlinkSync, utimesSync' })
                assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                assert.deepEqual(w(fp, {}, part), { success: fp })
            })

            it('should read the time once, at the start', function() {
                let { fp } = fresh()
                let d = new Date(1.5e12)
                let reads = 0
                let f = {
                    ...fs,
                    lstatSync: (...a) => {
                        d.setTime(NaN) //呼叫後才改寫者不影響
                        return fs.lstatSync(...a)
                    },
                }
                let o = Object.defineProperty({ fs: f, path }, 'mtime', {
                    enumerable: true,
                    get: () => {
                        reads++
                        return d
                    },
                })
                let r = name.includes('Buffer') ? wBufCore(fp, u8, o) : wTextCore(fp, 'new', o)
                assert.deepEqual(r, { success: fp })
                assert.equal(reads, 1)
                assert.equal(fs.statSync(fp).mtimeMs, 1.5e12)
            })

        })
    }

})
