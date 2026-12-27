import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'


//規格: src/fsAppendLineCore.mjs之JSDoc; 規則帳本R-FS-APPEND-LINE-01(sgud/rule/rulebook_fs.md)
//  缺相依、無效路徑、受保護路徑、上層資料夾推導、診斷出口之各形態另見fsDepsFailClosed、fsInvalidPath、fsWriteTargetSep、fsParentDir、fsMkdirChk、fsDiagOut、fsResultCause之站點表
let fdt = path.resolve('./test/_tmp/fsAppendLineCore')
let nCase = 0

//box, 每案專屬資料夾, 回傳其內路徑之組合函數
let box = () => {
    nCase++
    let fd = path.join(fdt, `c${nCase}`)
    fs.mkdirSync(fd, { recursive: true })
    return (...n) => path.join(fd, ...n)
}

let r8 = (fp) => fs.readFileSync(fp, 'utf8')

//plain, 結果物件轉可比對之純值(Error取訊息與錯誤碼)
let plain = (r) => (r.error instanceof Error ? { error: [r.error.message, r.error.code] } : r)

//native, 帶code與path之原生錯誤
let native = (code) => Object.assign(new Error(`${code}: injected, op 'SECRET-PATH'`), { code, path: 'SECRET-PATH' })

//recFs, 以實體fs為底並記錄各方法之呼叫(o為要取代之方法)
let recFs = (o = {}) => {
    let calls = []
    let f = {}
    for (let k of ['statSync', 'lstatSync', 'mkdirSync', 'openSync', 'fstatSync', 'readSync', 'writeSync', 'closeSync', 'unlinkSync', 'rmSync', 'truncateSync', 'ftruncateSync', 'writeFileSync', 'appendFileSync', 'renameSync']) {
        f[k] = (...args) => {
            calls.push([k, ...args])
            return (o[k] || fs[k])(...args)
        }
    }
    return { fs: f, calls, n: (k) => calls.filter((c) => c[0] === k).length }
}


describe(`fsAppendLineCore`, function() {

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    describe(`the end of the file (R-FS-APPEND-LINE-01 rules 1, 2)`, function() {

        //[案名, 原內容(null為檔案不存在), 附寫'x'後之內容前段]: 檔尾只看最後一個位元組是否為'\n'
        let ROWS = [
            ['no file: it is created', null, ''],
            ['an empty file', '', ''],
            ['a file that ends with LF', 'a\n', 'a\n'],
            ['a file that ends with CRLF', 'a\r\n', 'a\r\n'],
            ['a file that ends with two LF', 'a\n\n', 'a\n\n'],
            ['a file with only LF', '\n', '\n'],
            ['a file without a final line break', 'a', 'a\n'],
            ['a file with a broken last line', 'a\nb', 'a\nb\n'],
            ['a file that ends with CR only', 'a\r', 'a\r\n'],
            ['a file that ends with a multi-byte character', '中', '中\n'],
            ['a file that ends with U+2028', 'a\u2028', 'a\u2028\n'],
        ]
        for (let [lab, before, head] of ROWS) {
            for (let [labText, text, tail] of [['one line', 'x', 'x\n'], ['three lines', ['x', '中文', 'z'], 'x\n中文\nz\n']]) {
                it(`${lab}, ${labText}: written by one write call`, function() {
                    let J = box()
                    let fp = J('a.jsonl')
                    if (before !== null) {
                        fs.writeFileSync(fp, before)
                    }
                    let rec = recFs()
                    assert.deepEqual(fsAppendLineCore(fp, text, { fs: rec.fs }), { success: fp })
                    assert.equal(r8(fp), head + tail)
                    //補之換行與本次各列為同一次寫入, 不逐列寫, 不另寫換行
                    let exp = Buffer.byteLength(head + tail) - Buffer.byteLength(before || '')
                    assert.deepEqual(rec.calls.filter((c) => c[0] === 'writeSync').map((c) => [c[4], c[5]]), [[exp, null]])
                    assert.deepEqual(['openSync', 'closeSync', 'writeFileSync', 'appendFileSync'].map((k) => rec.n(k)), [1, 1, 0, 0])
                    assert.deepEqual(rec.calls.find((c) => c[0] === 'openSync').slice(1), [fp, 'a+'])
                })
            }
        }

        it(`the parent folders are created, a relative path is accepted`, function() {
            let J = box()
            let fp = path.relative(process.cwd(), J('p', 'q', 'a.jsonl')).replaceAll(path.sep, '/')
            assert.deepEqual(fsAppendLineCore(fp, 'x', { fs }), { success: fp })
            assert.deepEqual(fsAppendLineCore(fp, 'y', { fs }), { success: fp })
            assert.equal(r8(J('p', 'q', 'a.jsonl')), 'x\ny\n')
        })

        it(`a line break is added once when another program leaves a broken line between two calls`, function() {
            let J = box()
            let fp = J('a.jsonl')
            fsAppendLineCore(fp, ['1', '2'], { fs })
            fs.appendFileSync(fp, '{"broken":')
            fsAppendLineCore(fp, ['3', '4'], { fs })
            fsAppendLineCore(fp, '5', { fs })
            assert.equal(r8(fp), '1\n2\n{"broken":\n3\n4\n5\n')
        })

    })

    describe(`text (rule 3)`, function() {

        it(`characters that are not CR or LF are written as they are, the array is not changed`, function() {
            let J = box()
            let lines = ['a\u2028b\u2029c', '\u0085\v\f\t', ' ', '\u0000', '\uFEFF', '😀', '\\n\\r']
            let kept = [...lines]
            assert.deepEqual(fsAppendLineCore(J('a.txt'), lines, { fs }), { success: J('a.txt') })
            assert.equal(r8(J('a.txt')), lines.map((v) => `${v}\n`).join(''))
            assert.deepEqual(lines, kept)
        })

        //同一行程內之其他程式可改寫內建原型之方法: 寫入之內容不得因此變成別的內容而仍回成功
        it(`Array.prototype.join replaced by another program in the same process: the content is still the given lines`, function() {
            let J = box()
            let fp = J('a.jsonl')
            let join = Array.prototype.join
            let r1 = null
            let r2 = null
            let bad = null
            Array.prototype.join = function() { // eslint-disable-line no-extend-native
                return 'CHANGED'
            }
            try {
                bad = ['a', 'b'].join('') //對照: 替換確已生效
                r1 = fsAppendLineCore(fp, ['{"n":1}', '{"n":2}'], { fs })
                r2 = fsAppendLineCore(fp, '{"n":3}', { fs })
            }
            finally {
                Array.prototype.join = join // eslint-disable-line no-extend-native
            }
            assert.deepEqual([bad, r1, r2], ['CHANGED', { success: fp }, { success: fp }])
            assert.equal(r8(fp), '{"n":1}\n{"n":2}\n{"n":3}\n')
        })

        let MSG = 'invalid text: must be a non-empty string or a non-empty array of non-empty strings'
        let el = (i) => `invalid text[${i}]: must be a non-empty string`
        let br = 'must not contain a CR or LF character'
        let revoked = () => {
            let p = Proxy.revocable([], {})
            p.revoke()
            return p.proxy
        }
        let ROWS = [
            ['an empty string', () => '', MSG],
            ['an empty array', () => [], MSG],
            ['undefined', () => undefined, MSG],
            ['null', () => null, MSG],
            ['a number', () => 5, MSG],
            ['true', () => true, MSG],
            ['a function', () => () => 'x', MSG],
            ['a symbol', () => Symbol('x'), MSG],
            ['an object', () => ({ 0: 'x', length: 1 }), MSG],
            ['a String object', () => Object('x'), MSG], //包裝物件不是字串
            ['a Buffer', () => Buffer.from('x'), MSG],
            ['a Set', () => new Set(['x']), MSG],
            ['a revoked Proxy', revoked, MSG],
            ['an array whose length can not be read', () => new Proxy(['SECRET'], {
                get(t, k) {
                    if (k === 'length') {
                        throw new Error('SECRET')
                    }
                    return t[k]
                },
            }), MSG],
            ['an array whose length is not a length', () => new Proxy(['SECRET'], { get: (t, k) => (k === 'length' ? -1 : t[k]) }), MSG],
            ['an array with a number', () => ['x', 5], el(1)],
            ['an array with an empty string', () => ['', 'x'], el(0)],
            ['an array with null', () => ['x', 'y', null], el(2)],
            ['an array with an array', () => [['x']], el(0)],
            ['an array with a String object', () => ['x', Object('y')], el(1)],
            ['an array with a hole', () => ['x', , 'y'], el(1)], // eslint-disable-line no-sparse-arrays -- 稀疏元素
            ['an array with an element that can not be read', () => Object.defineProperty(['x', 'y'], 1, {
                get() {
                    throw new Error('SECRET')
                },
            }), el(1)],
            ['a string with LF', () => 'SECRET\n', `invalid text: ${br}`],
            ['a string with CR', () => 'a\rSECRET', `invalid text: ${br}`],
            ['a string with only LF', () => '\n', `invalid text: ${br}`],
            ['an array with LF in the last element', () => ['x', 'y', 'a\nSECRET'], `invalid text[2]: ${br}`],
            ['an array with CRLF', () => ['SECRET\r\n', 'x'], `invalid text[0]: ${br}`],
            ['the first bad element is named', () => ['x', 'a\n', 5], `invalid text[1]: ${br}`],
        ]
        for (let [lab, mk, msg] of ROWS) {
            it(`${lab}: { error } without the value, nothing is written, no folder is created and the fs is not used`, function() {
                let J = box()
                fs.writeFileSync(J('a.txt'), 'a')
                let rec = recFs()
                assert.deepEqual(fsAppendLineCore(J('a.txt'), mk(), { fs: rec.fs }), { error: msg })
                assert.deepEqual(fsAppendLineCore(J('p', 'a.txt'), mk(), { fs: rec.fs }), { error: msg })
                assert.deepEqual([rec.calls, fs.readdirSync(J()), r8(J('a.txt'))], [[], ['a.txt'], 'a'])
            })
        }

        it(`each element is read once: the value that is checked is the value that is written`, function() {
            let J = box()
            let n = [0, 0]
            let text = new Proxy(['x', 'y'], {
                get(t, k) {
                    if (k === '0' || k === '1') {
                        n[k]++
                        return n[k] === 1 ? t[k] : 'changed\n'
                    }
                    return t[k]
                },
            })
            assert.deepEqual(fsAppendLineCore(J('a.txt'), text, { fs }), { success: J('a.txt') })
            assert.deepEqual([n, r8(J('a.txt'))], [[1, 1], 'x\ny\n'])
        })

        it(`the checks run in the order fp, text, opt.fs`, function() {
            assert.deepEqual(fsAppendLineCore('', 5, {}), { error: 'invalid fp: must be a non-empty string' })
            assert.deepEqual(fsAppendLineCore('a/', 5, {}), { error: 'invalid fp: must be a file path' })
            assert.deepEqual(fsAppendLineCore('a.txt', 5, {}), { error: MSG })
            assert.deepEqual(fsAppendLineCore('a.txt', 'x', {}), { error: 'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, fstatSync, readSync, writeSync, closeSync' })
        })

        it(`text that can not be encoded: { error }, no folder and no empty file is left`, function() {
            let J = box()
            let org = globalThis.TextEncoder
            let r = null
            globalThis.TextEncoder = class {
                encode() {
                    throw new RangeError('too large')
                }
            }
            try {
                r = fsAppendLineCore(J('p', 'a.txt'), 'x', { fs })
            }
            finally {
                globalThis.TextEncoder = org
            }
            assert.ok(r.error instanceof RangeError)
            assert.deepEqual(fs.readdirSync(J()), [])
        })

    })

    describe(`what fp is (rules 4, 5)`, function() {

        it(`a path that is not a file path, and a Windows named pipe (also a local one, unlike fsWriteTextCore): { error }, the fs is not used`, function() {
            //受保護路徑只交給只記錄之替身; 管道無檔尾可讀, 不在fsWriteTextCore之例外
            let calls = []
            let f = Object.fromEntries(['statSync', 'lstatSync', 'mkdirSync', 'openSync', 'fstatSync', 'readSync', 'writeSync', 'closeSync'].map((k) => [k, (...args) => {
                calls.push([k, ...args])
            }]))
            for (let p of ['a.txt/', 'a.txt\\', '/', 'C:\\', '.', '..', '\\\\.\\pipe\\x', '//./pipe/x', '\\\\?\\pipe\\x', '\\\\srv\\pipe\\x']) {
                assert.deepEqual(fsAppendLineCore(p, 'x', { fs: f }), { error: 'invalid fp: must be a file path' }, p)
            }
            assert.deepEqual(calls, [])
        })

        it(`a folder: the same { error } as fsWriteTextCore (EISDIR), nothing is opened`, function() {
            let J = box()
            fs.mkdirSync(J('d'))
            let rec = recFs()
            let r = fsAppendLineCore(J('d'), 'x', { fs: rec.fs })
            assert.deepEqual(plain(r), { error: ['operation failed (code EISDIR)', 'EISDIR'] })
            assert.deepEqual(plain(r), plain(fsWriteTextCore(J('d'), 'x', { fs })))
            assert.deepEqual([rec.n('openSync'), fs.readdirSync(J('d'))], [0, []])
        })

        //種類之替身: 開檔前以statSync(跟進連結)判定, 開檔後再以fstatSync判定(其間可能被換掉)
        let kind = (k) => ({ size: 1, isFile: () => k === 'file', isDirectory: () => k === 'folder', isFIFO: () => k === 'fifo' })
        it(`a path that is not a regular file is not opened`, function() {
            let J = box()
            fs.writeFileSync(J('a.txt'), 'a')
            let rec = recFs({ statSync: (p, ...a) => (p === J('a.txt') ? kind('fifo') : fs.statSync(p, ...a)) })
            assert.deepEqual(plain(fsAppendLineCore(J('a.txt'), 'x', { fs: rec.fs })), { error: ['invalid fp: must be a file or not exist', 'EINVAL'] })
            assert.deepEqual([rec.n('openSync'), r8(J('a.txt'))], [0, 'a'])
        })

        for (let [k, exp] of [['fifo', { error: ['invalid fp: must be a file or not exist', 'EINVAL'] }], ['folder', { error: ['operation failed (code EISDIR)', 'EISDIR'] }]]) {
            it(`a path that turns into a ${k} before it is opened: closed, not read and not written`, function() {
                let J = box()
                fs.writeFileSync(J('a.txt'), 'a')
                let rec = recFs({ fstatSync: () => kind(k) })
                assert.deepEqual(plain(fsAppendLineCore(J('a.txt'), 'x', { fs: rec.fs })), exp)
                assert.deepEqual(['openSync', 'readSync', 'writeSync', 'closeSync'].map((m) => rec.n(m)), [1, 0, 0, 1])
                assert.equal(r8(J('a.txt')), 'a')
            })
        }

        it(`a hard link: appended in place, the other name has the same content and both stay linked`, function() {
            let J = box()
            fs.writeFileSync(J('a.txt'), 'a')
            fs.linkSync(J('a.txt'), J('b.txt'))
            let ino = fs.statSync(J('a.txt'), { bigint: true }).ino
            let rec = recFs()
            assert.deepEqual(fsAppendLineCore(J('a.txt'), 'x', { fs: rec.fs }), { success: J('a.txt') })
            assert.deepEqual([r8(J('a.txt')), r8(J('b.txt'))], ['a\nx\n', 'a\nx\n'])
            let s = fs.statSync(J('b.txt'), { bigint: true })
            assert.deepEqual([s.ino, s.nlink], [ino, 2n])
            assert.deepEqual([rec.n('unlinkSync'), rec.n('rmSync')], [0, 0])
        })

        it(`a symbolic link (in-memory fs): appended to the file it points to, the link stays`, function() {
            let m = makeMemFs(path.posix, { files: { '/r/t/real.txt': 'a' }, links: { '/r/link.txt': 't/real.txt', '/r/gone.txt': 't/new.txt' } })
            assert.deepEqual(fsAppendLineCore('/r/link.txt', 'x', { fs: m.fs, path: path.posix }), { success: '/r/link.txt' })
            assert.deepEqual(fsAppendLineCore('/r/gone.txt', 'y', { fs: m.fs, path: path.posix }), { success: '/r/gone.txt' }) //指向不存在之檔: 於該處建立
            assert.deepEqual([m.read('/r/t/real.txt'), m.read('/r/t/new.txt')], ['a\nx\n', 'y\n'])
            assert.deepEqual([m.isLink('/r/link.txt'), m.isLink('/r/gone.txt')], [true, true])
        })

        it(`a symbolic link (real fs): appended to the file it points to, the link stays`, function() {
            let J = box()
            fs.writeFileSync(J('real.txt'), 'a')
            try {
                fs.symlinkSync(J('real.txt'), J('link.txt'), 'file')
            }
            catch (err) {
                this.skip() //Windows之一般帳號不能建立檔案之符號連結(EPERM)
            }
            assert.deepEqual(fsAppendLineCore(J('link.txt'), 'x', { fs }), { success: J('link.txt') })
            assert.equal(r8(J('real.txt')), 'a\nx\n')
            assert.equal(fs.lstatSync(J('link.txt')).isSymbolicLink(), true)
        })

    })

    describe(`failures: { error }, never thrown, the file is always closed (rules 6 to 8)`, function() {

        //io, 以替身方法執行一次附寫, 回傳{ r, rec, J, logs }(logs為診斷出口所收者); 檔案原內容為'a'
        let io = (o, text = ['x', 'y']) => {
            let J = box()
            fs.writeFileSync(J('a.txt'), 'a')
            let rec = recFs(o)
            let logs = []
            let r = fsAppendLineCore(J('a.txt'), text, { fs: rec.fs, funLog: (...a) => logs.push(a) })
            return { r, rec, J, logs }
        }
        let boom = (e) => () => {
            throw e
        }

        it(`only a part is written: E_WRITE_PARTIAL, not truncated and not written again; the next call starts a new line`, function() {
            for (let n of [0, 1, 2, 4]) {
                let { r, rec, J, logs } = io({ writeSync: (fd, buf, off) => (n === 0 ? 0 : fs.writeSync(fd, buf, off, n, null)) }) //應寫5位元組: '\nx\ny\n'
                assert.deepEqual([plain(r), logs], [{ error: ['can not write all of text', 'E_WRITE_PARTIAL'] }, []]) //本函數自訂之碼不是原生錯誤, 不經診斷出口
                assert.deepEqual(['writeSync', 'closeSync', 'truncateSync', 'ftruncateSync', 'writeFileSync'].map((k) => rec.n(k)), [1, 1, 0, 0, 0])
                let left = 'a' + '\nx\ny\n'.slice(0, n)
                assert.equal(r8(J('a.txt')), left)
                assert.deepEqual(fsAppendLineCore(J('a.txt'), 'z', { fs }), { success: J('a.txt') })
                assert.equal(r8(J('a.txt')), left.endsWith('\n') ? `${left}z\n` : `${left}\nz\n`)
            }
        })

        it(`the write fails after a part is written (disk full): the native code, the part is left as it is`, function() {
            let e = native('ENOSPC')
            let { r, rec, J } = io({
                writeSync: (fd, buf, off) => {
                    fs.writeSync(fd, buf, off, 2, null)
                    throw e
                },
            })
            assert.deepEqual(plain(r), { error: ['operation failed (code ENOSPC)', 'ENOSPC'] })
            assert.equal(r.cause, e)
            assert.deepEqual([r8(J('a.txt')), rec.n('writeSync'), rec.n('closeSync')], ['a\nx', 1, 1])
        })

        it(`the end of the file can not be read: nothing is written`, function() {
            for (let [readSync, exp] of [
                [boom(native('EIO')), ['operation failed (code EIO)', 'EIO']],
                [() => 0, ['can not read the last byte of the file', 'E_READ_TAIL']], //取得大小後檔案被截短
            ]) {
                let { r, rec, J } = io({ readSync })
                assert.deepEqual(plain(r), { error: exp })
                assert.deepEqual([r8(J('a.txt')), rec.n('writeSync'), rec.n('closeSync')], ['a', 0, 1])
            }
        })

        it(`the size is not a finite number of 0 or more: the end of the file is unknown, nothing is read or written`, function() {
            let isFile = () => true
            let isDirectory = () => false
            for (let s of [{ isFile, isDirectory }, ...[undefined, null, NaN, -1, Infinity, -Infinity, '1', 1n].map((size) => ({ isFile, isDirectory, size }))]) {
                let { r, rec, J } = io({ fstatSync: () => s })
                let lab = 'size' in s ? String(s.size) : 'no size'
                assert.deepEqual(plain(r), { error: ['can not read the last byte of the file', 'E_READ_TAIL'] }, lab)
                assert.deepEqual([r8(J('a.txt')), ...['readSync', 'writeSync', 'closeSync'].map((k) => rec.n(k))], ['a', 0, 0, 1], lab)
            }
        })

        it(`only the last byte is read, at the size taken after opening`, function() {
            let { rec } = io({})
            let [, , buf, off, len, pos] = rec.calls.find((c) => c[0] === 'readSync')
            assert.deepEqual([buf.length, off, len, pos, rec.n('readSync')], [1, 0, 1, 0, 1])
        })

        it(`the status can not be read: nothing is opened, no folder is created`, function() {
            for (let m of ['statSync', 'fstatSync']) {
                let { r, rec, J } = io({ [m]: boom(native('EACCES')) })
                assert.deepEqual(plain(r), { error: ['operation failed (code EACCES)', 'EACCES'] })
                assert.deepEqual([r8(J('a.txt')), rec.n('writeSync'), rec.n('openSync') - rec.n('closeSync')], ['a', 0, 0], m)
            }
        })

        it(`the file can not be closed: the error of closeSync is reported, but not in place of an earlier one`, function() {
            let close = (fd) => {
                fs.closeSync(fd)
                throw native('EIO')
            }
            let a = io({ closeSync: close })
            assert.deepEqual([plain(a.r), a.rec.n('closeSync')], [{ error: ['operation failed (code EIO)', 'EIO'] }, 1])
            let b = io({ closeSync: close, writeSync: boom(native('ENOSPC')) })
            assert.deepEqual([plain(b.r), b.rec.n('closeSync')], [{ error: ['operation failed (code ENOSPC)', 'ENOSPC'] }, 1])
        })

        it(`a value that is not an Error is thrown by the fs: { error } with its text, never { success }`, function() {
            for (let m of ['openSync', 'fstatSync', 'readSync', 'writeSync']) {
                for (let v of [null, undefined]) {
                    assert.deepEqual(io({ [m]: boom(v) }).r, { error: String(v) }, m)
                }
            }
            let close = (fd) => {
                fs.closeSync(fd)
                throw null // eslint-disable-line no-throw-literal
            }
            assert.deepEqual(io({ closeSync: close }).r, { error: 'null' })
            assert.deepEqual(io({ closeSync: close, writeSync: boom(native('ENOSPC')) }).r.error.code, 'ENOSPC')
            assert.deepEqual(io({ closeSync: close, writeSync: boom(null) }).r, { error: 'null' })
        })

        it(`a file held by another handle without sharing (Windows): EBUSY, the content is unchanged`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let J = box()
            fs.writeFileSync(J('a.txt'), 'a')
            let fd = fs.openSync(J('a.txt'), fs.constants.O_RDONLY | 0x10000000) //UV_FS_O_EXLOCK: 不共用存取
            let r = null
            try {
                r = fsAppendLineCore(J('a.txt'), 'x', { fs })
            }
            finally {
                fs.closeSync(fd)
            }
            assert.deepEqual(plain(r), { error: ['operation failed (code EBUSY)', 'EBUSY'] })
            assert.equal(r8(J('a.txt')), 'a')
            assert.deepEqual(fsAppendLineCore(J('a.txt'), 'x', { fs }), { success: J('a.txt') }) //放開後可附寫
        })

        it(`a read-only file: EPERM or EACCES, the content is unchanged`, function() {
            if (process.getuid && process.getuid() === 0) {
                this.skip() //root不受檔案權限限制
            }
            let J = box()
            fs.writeFileSync(J('a.txt'), 'a')
            fs.chmodSync(J('a.txt'), 0o444)
            let r = fsAppendLineCore(J('a.txt'), 'x', { fs })
            fs.chmodSync(J('a.txt'), 0o666)
            assert.ok(['EPERM', 'EACCES'].includes(r.error.code), String(r.error))
            assert.equal(r.error.message, `operation failed (code ${r.error.code})`)
            assert.equal(r8(J('a.txt')), 'a')
        })

        it(`a file in the place of a parent folder: ENOTDIR on every level, nothing is created`, function() {
            let J = box()
            fs.writeFileSync(J('f'), 'a')
            assert.deepEqual(plain(fsAppendLineCore(J('f', 'a.txt'), 'x', { fs })), { error: ['operation failed (code ENOTDIR)', 'ENOTDIR'] })
            assert.deepEqual(plain(fsAppendLineCore(J('f', 'g', 'a.txt'), 'x', { fs })), { error: ['operation failed (code ENOTDIR)', 'ENOTDIR'] })
            assert.deepEqual([fs.readdirSync(J()), r8(J('f'))], [['f'], 'a'])
        })

        it(`mkdirSync is needed only when the parent folder does not exist`, function() {
            let J = box()
            let f = { ...fs, mkdirSync: undefined }
            assert.deepEqual(fsAppendLineCore(J('a.txt'), 'x', { fs: f }), { success: J('a.txt') })
            let r = fsAppendLineCore(J('p', 'a.txt'), 'x', { fs: f })
            assert.match(String(r.error), /^invalid opt\.fs: must be an object providing .*mkdirSync/)
            assert.deepEqual(fs.readdirSync(J()), ['a.txt'])
        })

    })

})
