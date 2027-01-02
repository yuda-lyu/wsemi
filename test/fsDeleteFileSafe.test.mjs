import assert from 'assert'
import fs from 'fs'
import path from 'path'
import getOptReader from '../src/getOptReader.mjs'
import fsDeleteFileSafe from '../src/fsDeleteFileSafe.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import { mkRoot, rmRoot, holdLocked, mkErr, thrower } from './tools/fsSafeKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { revoked } from './tools/caseKit.mjs'
import { seqFs, recFs, traceOf, errOf, PROTECTED, NOT_PROTECTED } from './tools/fsDelSafeKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: fsDeleteFileSafeCore與fsDeleteFileSafe之JSDoc(ws765b, 第765項, Gitea #253、#255; 規則R-FS-SAFE-01、R-FS-PROTECTED-01、R-FS-ERRMSG-01、R-TRACE-01)
//  同步結果物件; 一次嘗試為「單一lstat判種類＋unlinkSync」; 占用類(EPERM、EBUSY、EACCES)重試至多retries次, 第n次重試前等待50*n毫秒; 不存在者成功並帶absent
let NAME = 'delFileSafe'
let MSG_KIND = 'invalid fp: must be a file or not exist'
let MSG_PATH = 'invalid fp: must be a file path' //受保護路徑與以分隔字元結尾者之拒收訊息(c774起, 原同MSG_KIND)


describe(`fsDeleteFileSafe`, function() {

    this.timeout(60000)
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    let mkFile = (d, n = 't.txt', c = 't') => {
        let fp = path.join(d, n)
        fs.writeFileSync(fp, c)
        return fp
    }

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
        getOptReader.resetWarned()
    })

    describe(`JSDoc範例與同步契約`, function() {

        it(`should delete, report absent for a missing file and reject a folder, synchronously (JSDoc @example)`, function() {
            let d = dir()
            let fp = mkFile(d, 'a.txt', 'a')
            let r1 = fsDeleteFileSafe(fp)
            let ex = fs.existsSync(fp)
            let r2 = fsDeleteFileSafe(fp)
            let r3 = fsDeleteFileSafe(d)
            //JSDoc @returns: success 'done: <fp>'; 不存在為'file does not exist: <fp>'並帶absent為true; 標的為資料夾回種類錯誤
            assert.deepStrictEqual([r1, ex, r2, r3], [{ success: 'done: ' + fp }, false, { success: 'file does not exist: ' + fp, absent: true }, { error: stateErr(MSG_KIND, 'EISDIR') }])
            assert.ok(fs.existsSync(d)) //資料夾不刪
        })

        it(`should return a plain result object, not a Promise (JSDoc @returns: 同步)`, function() {
            let d = dir()
            let r = fsDeleteFileSafe(mkFile(d))
            let rc = fsDeleteFileSafeCore(mkFile(d, 'u.txt'), { fs })
            assert.deepStrictEqual([typeof r.then, typeof rc.then, Object.getPrototypeOf(r) === Object.prototype], ['undefined', 'undefined', true])
        })

    })

    describe(`預期結果表(注入fs之依序結果, 第1～7列)`, function() {

        //run, 夾具建t.txt, 以seqFs注入unlinkSync之依序結果呼叫Core
        let run = (plan, { opt = {}, noFile = false } = {}) => {
            let d = dir()
            let fp = noFile ? path.join(d, 't.txt') : mkFile(d)
            let s = seqFs('unlinkSync', plan)
            let tr = traceOf()
            let r = fsDeleteFileSafeCore(fp, { fs: s.fs, onTrace: tr.onTrace, ...opt })
            return { fp, r, st: s.st, sum: tr.sum(), exists: fs.existsSync(fp) }
        }

        it(`列1 EPERM, EPERM, 成功 → success after 3 attempts, waiting 50 then 100 ms`, function() {
            let { fp, r, st, sum, exists } = run(['EPERM', 'EPERM'])
            //JSDoc: 占用類重試, 第n次重試前等待50*n毫秒; done之reason為'deleted'
            assert.deepStrictEqual({ r, calls: st.n, exists, sum }, { r: { success: 'done: ' + fp }, calls: 3, exists: false, sum: { attempts: 3, waits: [50, 100], codes: ['EPERM', 'EPERM'], steps: ['delete'], done: ['true:deleted'], frozen: true } })
        })

        it(`列2 EBUSY, 成功 → success after 2 attempts`, function() {
            let { fp, r, st, sum } = run(['EBUSY'])
            assert.deepStrictEqual({ r, calls: st.n, attempts: sum.attempts, codes: sum.codes }, { r: { success: 'done: ' + fp }, calls: 2, attempts: 2, codes: ['EBUSY'] })
        })

        it(`列3 EACCES, 成功 → success after 2 attempts`, function() {
            let { fp, r, st, sum } = run(['EACCES'])
            assert.deepStrictEqual({ r, calls: st.n, attempts: sum.attempts, codes: sum.codes }, { r: { success: 'done: ' + fp }, calls: 2, attempts: 2, codes: ['EACCES'] })
        })

        it(`列4 標的不存在 → success with absent, 1 attempt and no unlinkSync call (done reason 'absent')`, function() {
            let { fp, r, st, sum } = run([], { noFile: true })
            //JSDoc: 第1次嘗試即不存在者未刪除任何東西, absent為true
            assert.deepStrictEqual({ r, calls: st.n, sum: [sum.attempts, sum.done] }, { r: { success: 'file does not exist: ' + fp, absent: true }, calls: 0, sum: [1, ['true:absent']] })
        })

        it(`列4b 標的仍在而unlinkSync拋ENOENT → error with code ENOENT, file kept (不當成已刪)`, function() {
            let { r, st, exists, sum } = run(['ghost'])
            //JSDoc: 刪除拋ENOENT而重判為不存在者才視為不存在; 標的仍在者為error
            assert.deepStrictEqual({ e: errOf(r), success: r.success, calls: st.n, exists, done: sum.done }, { e: { message: 'operation failed (code ENOENT)', code: 'ENOENT', keys: ['code'] }, success: undefined, calls: 1, exists: true, done: ['false:delete'] })
        })

        it(`列5 EPERM, ENOENT(他方已刪) → success with absent after 2 attempts (done reason 'vanished')`, function() {
            let { fp, r, st, sum } = run(['EPERM', 'gone'])
            assert.deepStrictEqual({ r, calls: st.n, attempts: sum.attempts, done: sum.done }, { r: { success: 'file does not exist: ' + fp, absent: true }, calls: 2, attempts: 2, done: ['true:vanished'] })
        })

        it(`列5b 兩次嘗試之間被他方刪除 → success with absent, unlinkSync called once (vanished)`, function() {
            let d = dir()
            let fp = mkFile(d)
            let s = seqFs('unlinkSync', ['EPERM'])
            let tr = traceOf()
            let r = fsDeleteFileSafeCore(fp, {
                fs: s.fs,
                onTrace: (e) => {
                    tr.onTrace(e)
                    if (e.type === 'retry') {
                        fs.unlinkSync(fp) //他方於兩次嘗試之間刪除
                    }
                },
            })
            assert.deepStrictEqual({ r, calls: s.st.n, done: tr.sum().done }, { r: { success: 'file does not exist: ' + fp, absent: true }, calls: 1, done: ['true:vanished'] })
        })

        it(`列6 EISDIR → error 'operation failed (code EISDIR)' without the path, 1 attempt`, function() {
            let { fp, r, sum, exists } = run(['EISDIR'])
            //R-FS-ERRMSG-01: 原生錯誤改固定詞彙加錯誤碼, 只保留code, 不含路徑(注入之訊息含路徑)
            assert.deepStrictEqual({ e: errOf(r), noPath: !r.error.message.includes(fp), attempts: sum.attempts, exists, done: sum.done }, { e: { message: 'operation failed (code EISDIR)', code: 'EISDIR', keys: ['code'] }, noPath: true, attempts: 1, exists: true, done: ['false:delete'] })
        })

        it(`列7 EPERM × 4 → error code EPERM after 4 attempts (retries 3), waiting 50, 100, 150 ms, file kept`, function() {
            let { r, st, sum, exists } = run(['EPERM', 'EPERM', 'EPERM', 'EPERM', 'EPERM'])
            assert.deepStrictEqual({ code: r.error.code, calls: st.n, waits: sum.waits, exists, done: sum.done }, { code: 'EPERM', calls: 4, waits: [50, 100, 150], exists: true, done: ['false:delete'] })
        })

        it(`should stop at once for non-busy codes (EMFILE, ENFILE, UNKNOWN, EIO) and for thrown non-Error values`, function() {
            for (let c of ['EMFILE', 'ENFILE', 'UNKNOWN', 'EIO']) {
                let { r, st } = run([c])
                assert.deepStrictEqual([c, r.error.code, st.n], [c, c, 1])
            }
            //注入之fs拋非Error之值: 字串原樣、null為'null'(R-FS-ERRMSG-01, 同Safe系)
            for (let [v, want] of [['str', 'str'], [null, 'null']]) {
                let d = dir()
                let fp = mkFile(d)
                let r = fsDeleteFileSafeCore(fp, { fs: { ...fs, unlinkSync: thrower(v) } })
                assert.deepStrictEqual([r.error, fs.existsSync(fp)], [want, true])
            }
        })

    })

    describe(`種類、受保護路徑與尾端分隔字元`, function() {

        it(`should reject a folder or a link to a folder without deleting it (unlinkSync not called; done reason 'kind')`, function() {
            let d = dir()
            fs.mkdirSync(path.join(d, 'sub'))
            fs.writeFileSync(path.join(d, 'sub', 'keep.txt'), 'K')
            makeLink(path.join(d, 'sub'), path.join(d, 'jn'))
            for (let [p, code] of [[path.join(d, 'sub'), 'EISDIR'], [path.join(d, 'jn'), 'EINVAL']]) { //資料夾為EISDIR, 連結為EINVAL(R-FS-STATEERR-01)
                let s = seqFs('unlinkSync', [])
                let tr = traceOf()
                let r = fsDeleteFileSafeCore(p, { fs: s.fs, onTrace: tr.onTrace })
                assert.deepStrictEqual({ r, calls: s.st.n, done: tr.sum().done }, { r: { error: stateErr(MSG_KIND, code) }, calls: 0, done: ['false:kind'] })
            }
            assert.deepStrictEqual([fs.lstatSync(path.join(d, 'jn')).isSymbolicLink(), fs.readFileSync(path.join(d, 'sub', 'keep.txt'), 'utf8')], [true, 'K']) //連結本身與其指向處皆不動
        })

        it(`should return the kind error when the file is replaced by a folder during the retry (unlinkSync called once)`, function() {
            let d = dir()
            let fp = mkFile(d)
            let s = seqFs('unlinkSync', ['EPERM'])
            let tr = traceOf()
            let r = fsDeleteFileSafeCore(fp, {
                fs: s.fs,
                onTrace: (e) => {
                    tr.onTrace(e)
                    if (e.type === 'retry') {
                        fs.unlinkSync(fp)
                        fs.mkdirSync(fp) //他方換成資料夾
                    }
                },
            })
            assert.deepStrictEqual({ r, calls: s.st.n, done: tr.sum().done, isDir: fs.statSync(fp).isDirectory() }, { r: { error: stateErr(MSG_KIND, 'EISDIR') }, calls: 1, done: ['false:kind'], isDir: true })
        })

        it(`should reject every protected path form without any fs call (R-FS-PROTECTED-01; 只記錄之替身)`, function() {
            for (let p of PROTECTED) {
                let rec = recFs('file')
                let tr = traceOf()
                let r = fsDeleteFileSafeCore(p, { fs: rec.fs, onTrace: tr.onTrace })
                //JSDoc: 受保護路徑不查狀態即回傳'invalid fp: must be a file path'; done之reason為'prepare'
                assert.deepStrictEqual({ p, r, calls: rec.calls, done: tr.sum().done }, { p, r: { error: MSG_PATH }, calls: [], done: ['false:prepare'] })
            }
            //對照: 一般路徑照常判種類與刪除(替身之lstat回報為檔案)
            for (let p of NOT_PROTECTED) {
                let rec = recFs('file')
                let r = fsDeleteFileSafeCore(p, { fs: rec.fs })
                assert.deepStrictEqual({ p, r, ops: rec.calls.map((c) => c[0]) }, { p, r: { success: 'done: ' + p }, ops: ['lstatSync', 'unlinkSync', 'lstatSync'] }) //末次lstatSync為刪除後之確認(R-FS-SAFE-01規則20)
            }
        })

        it(`should reject a path ending with a separator without any fs call (Windows lstat treats 'a.txt/' as a.txt)`, function() {
            let d = dir()
            let fp = mkFile(d, 'a.txt')
            for (let p of [fp + '/', fp + '\\']) {
                let rec = recFs('file')
                assert.deepStrictEqual([fsDeleteFileSafeCore(p, { fs: rec.fs }), rec.calls], [{ error: MSG_PATH }, []])
                assert.deepStrictEqual(fsDeleteFileSafe(p), { error: MSG_PATH }) //對外函數以真實fs: 檔案仍在
            }
            assert.ok(fs.existsSync(fp))
        })

        it(`should remove only this name of a hard link and delete a read-only file (wsemi does not change attributes)`, function() {
            let d = dir()
            let a = mkFile(d, 'a.txt', 'HL')
            let b = path.join(d, 'b.txt')
            fs.linkSync(a, b)
            assert.deepStrictEqual(fsDeleteFileSafe(b), { success: 'done: ' + b })
            assert.deepStrictEqual([fs.existsSync(b), fs.readFileSync(a, 'utf8')], [false, 'HL'])
            let ro = mkFile(d, 'ro.txt')
            fs.chmodSync(ro, 0o444)
            let r = fsDeleteFileSafe(ro)
            if (fs.existsSync(ro)) {
                fs.chmodSync(ro, 0o666)
            }
            assert.deepStrictEqual(r, { success: 'done: ' + ro })
        })

    })

    describe(`輸入、相依與opt`, function() {

        it(`should return the fixed path messages for invalid fp without any fs call`, function() {
            for (let v of [null, undefined, '', 1, Buffer.from('a'), {}]) {
                let rec = recFs('file')
                assert.deepStrictEqual([fsDeleteFileSafeCore(v, { fs: rec.fs }), rec.calls.length], [{ error: 'invalid fp: must be a non-empty string' }, 0])
            }
            assert.deepStrictEqual(fsDeleteFileSafe('a\0b'), { error: 'invalid fp: must not contain a NUL character' })
        })

        it(`should return the dependency message when opt.fs is missing or incomplete, without touching the file (R-FS-DEPS-01)`, function() {
            let d = dir()
            let fp = mkFile(d)
            let msg = 'invalid opt.fs: must be an object providing statSync, lstatSync, unlinkSync'
            let bads = [undefined, null, {}, 'fs', { ...fs, unlinkSync: undefined }, { ...fs, lstatSync: 1 }, Object.defineProperty({ ...fs }, 'unlinkSync', { get: thrower(new Error('getter')) })]
            for (let b of bads) {
                assert.deepStrictEqual(fsDeleteFileSafeCore(fp, { fs: b }), { error: msg })
            }
            assert.deepStrictEqual(fsDeleteFileSafeCore(fp), { error: msg }) //未給opt
            assert.ok(fs.existsSync(fp))
        })

        it(`should read opt.retries as a non-negative integer (0 → 1 attempt, '2' → 3 attempts, invalid → default 3 with a fixed warning when debug)`, function() {
            let busy = new Array(10).fill('EBUSY')
            let tries = (retries, extra = {}) => {
                let d = dir()
                let s = seqFs('unlinkSync', busy)
                fsDeleteFileSafeCore(mkFile(d), { fs: s.fs, retries, ...extra })
                return s.st.n
            }
            getOptReader.resetWarned()
            let logs = []
            let got = [tries(0), tries('2'), tries(-1, { debug: true, funLog: (...a) => logs.push(a) }), tries(1.5), tries(Infinity), tries('SECRET')]
            assert.deepStrictEqual(got, [1, 3, 4, 4, 4, 4])
            //K3、K9: 固定詞彙之警告, 不含輸入值(主控裁示6: 只比對第2引數帶reason者)
            let warns = logs.filter((a) => a[1] !== null && typeof a[1] === 'object' && 'reason' in a[1]).map((a) => a[0])
            assert.deepStrictEqual(warns, ['[wsemi fsDeleteFileSafe] invalid opt.retries: must be a non-negative integer, using default 3'])
            //R-FS-DIAG-01: 重試用盡之EBUSY於同一funLog出診斷恰1次(step為'delete')
            let diags = logs.filter((a) => a[1] !== null && typeof a[1] === 'object' && 'errType' in a[1])
            assert.deepStrictEqual(diags.map((a) => [a[0], a[1], a[2].step, a[2].err.code]), [['[wsemi fsDeleteFileSafe] can not delete file', { errType: 'Error', errCode: 'EBUSY' }, 'delete', 'EBUSY']])
            assert.deepStrictEqual(logs.length, 2)
            getOptReader.resetWarned()
        })

        it(`should not throw when opt is unreadable: the Core reports opt.fs as invalid (getter throws, revoked Proxy; nothing deleted), the public function takes every key as not given (V4丙, 774b); and succeed when onTrace throws`, function() {
            let d = dir()
            let fp = mkFile(d)
            let og = Object.defineProperty({}, 'fs', { enumerable: true, get: thrower(new Error('getter boom')) })
            let a = fsDeleteFileSafeCore(fp, og)
            let b = fsDeleteFileSafeCore(fp, revoked())
            let MSG = 'invalid opt.fs: must be an object providing statSync, lstatSync, unlinkSync'
            assert.deepStrictEqual([a.error, b.error, a.success, b.success], [MSG, MSG, undefined, undefined])
            assert.ok(fs.existsSync(fp))
            assert.deepStrictEqual(fsDeleteFileSafe(fp, revoked()), { success: 'done: ' + fp })
            fp = mkFile(d)
            //回調拋錯不影響結果, done恰一次
            let n = 0
            let r = fsDeleteFileSafe(fp, {
                onTrace: (e) => {
                    n += e.type === 'done' ? 1 : 0
                    throw new Error('trace boom')
                },
            })
            assert.deepStrictEqual([r, n, fs.existsSync(fp)], [{ success: 'done: ' + fp }, 1, false])
        })

        it(`should emit frozen events with step 'delete', retry before each wait with the next attempt number, and exactly one done`, function() {
            let d = dir()
            let fp = mkFile(d)
            let s = seqFs('unlinkSync', ['EBUSY'])
            let evs = []
            fsDeleteFileSafeCore(fp, { fs: s.fs, onTrace: (e) => evs.push(e) })
            assert.deepStrictEqual(evs.map((e) => ({ ...e })), [
                { type: 'attempt', step: 'delete', n: 1 },
                { type: 'retry', step: 'delete', n: 2, ms: 50, code: 'EBUSY' },
                { type: 'attempt', step: 'delete', n: 2 },
                { type: 'done', ok: true, reason: 'deleted' },
            ])
            assert.ok(evs.every((e) => Object.isFrozen(e)))
        })

    })

    describe(`對外函數固定使用內建fs(呼叫時才取用其方法)`, function() {

        it(`should ignore opt.fs and opt.path of the caller and delete with the built-in fs`, function() {
            for (let o of [{ fs: null }, { fs: { statSync() {}, lstatSync() {}, unlinkSync() {} } }, { path: null }]) {
                let d = dir()
                let fp = mkFile(d)
                assert.deepStrictEqual([fsDeleteFileSafe(fp, o), fs.existsSync(fp)], [{ success: 'done: ' + fp }, false])
            }
        })

        it(`should use a replaced global fs.unlinkSync at call time (not taken at load time; 下游以替換全域方法模擬失敗之前提)`, function() {
            let d = dir()
            let fp = mkFile(d)
            let orig = fs.unlinkSync
            let n = 0
            fs.unlinkSync = (...a) => {
                n++
                if (n === 1) {
                    throw mkErr('EBUSY')
                }
                return orig(...a)
            }
            let r = null
            try {
                r = fsDeleteFileSafe(fp)
            }
            finally {
                fs.unlinkSync = orig
            }
            assert.deepStrictEqual([r, n, fs.existsSync(fp)], [{ success: 'done: ' + fp }, 2, false])
        })

    })

    describe(`列10 實機持檔(他行程不共用開啟; Windows)`, function() {

        it(`should succeed on the 2nd attempt when the holder releases at the first retry event (以事件放開, 不依時間預算)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            let fp = mkFile(d)
            let h = await holdLocked(fp, root)
            let released = null
            let codes = []
            let r = fsDeleteFileSafe(fp, {
                retries: 3,
                onTrace: (e) => {
                    if (e.type === 'retry') {
                        codes.push(e.code)
                        if (released === null) {
                            released = h.release() //同步等到持有者確已關閉
                        }
                    }
                },
            })
            await h.exited
            //JSDoc: 被他行程開著時unlinkSync得占用類(EBUSY)而重試, 放開後即成功
            assert.deepStrictEqual({ r, codes, released, exists: fs.existsSync(fp), exit: h.child.exitCode }, { r: { success: 'done: ' + fp }, codes: ['EBUSY'], released: true, exists: false, exit: 0 })
        })

        it(`should return error code EBUSY and keep the file when the holder keeps it open through all retries`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            let fp = mkFile(d)
            let h = await holdLocked(fp, root)
            let r = null
            try {
                r = fsDeleteFileSafe(fp, { retries: 2 })
            }
            finally {
                h.release()
            }
            await h.exited
            assert.deepStrictEqual({ e: errOf(r), exists: fs.existsSync(fp), exit: h.child.exitCode }, { e: { message: 'operation failed (code EBUSY)', code: 'EBUSY', keys: ['code'] }, exists: true, exit: 0 })
        })

    })

})
