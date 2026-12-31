import assert from 'assert'
import fs from 'fs'
import path from 'path'
import getOptReader from '../src/getOptReader.mjs'
import fsDeleteFolderSafe from '../src/fsDeleteFolderSafe.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import { mkRoot, rmRoot, holdLocked, mkErr, thrower } from './tools/fsSafeKit.mjs'
import { makeLink, makeMountLink } from './tools/linkSandbox.mjs'
import { revoked } from './tools/caseKit.mjs'
import { seqFs, recFs, traceOf, errOf, PROTECTED, NOT_PROTECTED } from './tools/fsDelSafeKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: fsDeleteFolderSafeCore與fsDeleteFolderSafe之JSDoc(ws765b, 第765項, Gitea #253、#255; 規則R-FS-SAFE-01、R-FS-PROTECTED-01、R-FS-REALDIR-01、R-FS-ERRMSG-01、R-TRACE-01)
//  同步結果物件; 一次嘗試為「單一lstat判種類＋(先拆lstat為資料夾之內部連結)rmSync(maxRetries 0, retryDelay 0)」; 占用類(EPERM、EBUSY、EACCES)與ENOTEMPTY重試至多retries次
let NAME = 'delFolderSafe'
let MSG_KIND = 'invalid fd: must be a folder or not exist'


describe(`fsDeleteFolderSafe`, function() {

    this.timeout(60000)
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    //mkTree, 建資料夾w(含子資料夾s與檔案)
    let mkTree = (d, n = 'w') => {
        let w = path.join(d, n)
        fs.mkdirSync(path.join(w, 's'), { recursive: true })
        fs.writeFileSync(path.join(w, 's', 'x.txt'), 'x')
        fs.writeFileSync(path.join(w, 'y.txt'), 'y')
        return w
    }

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
        getOptReader.resetWarned()
    })

    describe(`JSDoc範例與同步契約`, function() {

        it(`should delete a folder tree, report absent for a missing one and reject a protected path, synchronously (JSDoc @example)`, function() {
            let d = dir()
            let w = mkTree(d)
            let r1 = fsDeleteFolderSafe(w)
            let ex = fs.existsSync(w)
            let r2 = fsDeleteFolderSafe(w)
            let rec = recFs('dir')
            let r3 = fsDeleteFolderSafeCore('.', { fs: rec.fs, path }) //受保護路徑只交給只記錄之替身(不以真實fs呼叫)
            assert.deepStrictEqual([r1, ex, r2, r3, rec.calls], [{ success: 'done: ' + w }, false, { success: 'folder does not exist: ' + w, absent: true }, { error: MSG_KIND }, []])
        })

        it(`should return a plain result object, not a Promise, and reject a file target (folder version)`, function() {
            let d = dir()
            let fp = path.join(d, 'f.txt')
            fs.writeFileSync(fp, 'f')
            let r = fsDeleteFolderSafe(fp)
            assert.deepStrictEqual([typeof r.then, r, fs.existsSync(fp)], ['undefined', { error: stateErr(MSG_KIND, 'ENOTDIR') }, true])
        })

    })

    describe(`預期結果表(注入fs之依序結果, 第8列與資料夾版之第1～7列)`, function() {

        let run = (plan, { opt = {}, noDir = false } = {}) => {
            let d = dir()
            let w = noDir ? path.join(d, 'w') : mkTree(d)
            let s = seqFs('rmSync', plan)
            let tr = traceOf()
            let r = fsDeleteFolderSafeCore(w, { fs: s.fs, path, onTrace: tr.onTrace, ...opt })
            return { w, r, st: s.st, sum: tr.sum(), exists: fs.existsSync(w) }
        }

        it(`列8 ENOTEMPTY, 成功 → success after 2 attempts (ENOTEMPTY is retried for folders)`, function() {
            let { w, r, st, sum, exists } = run(['ENOTEMPTY'])
            assert.deepStrictEqual({ r, calls: st.n, exists, sum }, { r: { success: 'done: ' + w }, calls: 2, exists: false, sum: { attempts: 2, waits: [50], codes: ['ENOTEMPTY'], steps: ['delete'], done: ['true:deleted'], frozen: true } })
        })

        it(`列8b ENOTEMPTY × 4 → error code ENOTEMPTY after 4 attempts`, function() {
            let { r, st, sum, exists } = run(['ENOTEMPTY', 'ENOTEMPTY', 'ENOTEMPTY', 'ENOTEMPTY', 'ENOTEMPTY'])
            assert.deepStrictEqual({ e: errOf(r), calls: st.n, waits: sum.waits, exists }, { e: { message: 'operation failed (code ENOTEMPTY)', code: 'ENOTEMPTY', keys: ['code'] }, calls: 4, waits: [50, 100, 150], exists: true })
        })

        it(`should retry EPERM, EBUSY and EACCES, stop at once for ENOTDIR and EMFILE, and report absent for a missing folder`, function() {
            for (let c of ['EPERM', 'EBUSY', 'EACCES']) {
                let { w, r, st } = run([c])
                assert.deepStrictEqual([c, r, st.n], [c, { success: 'done: ' + w }, 2])
            }
            for (let c of ['ENOTDIR', 'EMFILE', 'UNKNOWN']) {
                let { r, st, exists } = run([c])
                assert.deepStrictEqual([c, r.error.code, st.n, exists], [c, c, 1, true])
            }
            let a = run([], { noDir: true })
            assert.deepStrictEqual({ r: a.r, calls: a.st.n, done: a.sum.done }, { r: { success: 'folder does not exist: ' + a.w, absent: true }, calls: 0, done: ['true:absent'] })
        })

        it(`should report vanished when the folder is removed by another party during the retry, and EPERM × 4 → error`, function() {
            let a = run(['EPERM', 'gone'])
            assert.deepStrictEqual({ r: a.r, calls: a.st.n, done: a.sum.done }, { r: { success: 'folder does not exist: ' + a.w, absent: true }, calls: 2, done: ['true:vanished'] })
            let b = run(['EPERM', 'EPERM', 'EPERM', 'EPERM'])
            assert.deepStrictEqual({ code: b.r.error.code, calls: b.st.n, exists: b.exists, done: b.sum.done }, { code: 'EPERM', calls: 4, exists: true, done: ['false:delete'] })
        })

        it(`should still delete when a sub folder vanishes or becomes a file while the folder is walked (ENOENT/ENOTDIR of an inner listing is skipped)`, function() {
            //JSDoc: 遞迴刪除以force吸收他方已刪之項目; 走訪其內之連結時子資料夾消失者不得使整次刪除失敗
            for (let code of ['ENOENT', 'ENOTDIR']) {
                let d = dir()
                let w = mkTree(d)
                let sub = path.join(w, 's')
                let n = 0
                let f = {
                    ...fs,
                    readdirSync: (p, ...a) => {
                        if (p === sub) {
                            n++
                            throw mkErr(code) //他方於走訪中刪除(或換成檔案)
                        }
                        return fs.readdirSync(p, ...a)
                    },
                }
                let r = fsDeleteFolderSafeCore(w, { fs: f, path })
                assert.deepStrictEqual([code, r, n, fs.existsSync(w)], [code, { success: 'done: ' + w }, 1, false])
            }
            //標的本身之列舉失敗照常回報(不略過)
            let d = dir()
            let w = mkTree(d)
            let r = fsDeleteFolderSafeCore(w, { fs: { ...fs, readdirSync: thrower(mkErr('EIO')) }, path })
            assert.deepStrictEqual([r.error.code, fs.existsSync(w)], ['EIO', true])
            //標的本身於判種類後、走訪前被他方刪除: 重判為不存在而回vanished(不當成已刪除)
            let w2 = mkTree(dir())
            let tr = traceOf()
            let fsGone = {
                ...fs,
                readdirSync: (p, ...a) => {
                    if (p === w2) {
                        fs.rmSync(w2, { recursive: true, force: true })
                    }
                    return fs.readdirSync(p, ...a)
                },
            }
            let r2 = fsDeleteFolderSafeCore(w2, { fs: fsGone, path, onTrace: tr.onTrace })
            assert.deepStrictEqual([r2, tr.sum().done], [{ success: 'folder does not exist: ' + w2, absent: true }, ['true:vanished']])
        })

        it(`should call rmSync with recursive, force, maxRetries 0 and retryDelay 0 (重試只由本函數負責; Node之內層等待為0)`, function() {
            let { st } = run([])
            assert.deepStrictEqual(st.args.map((a) => a[1]), [{ recursive: true, force: true, maxRetries: 0, retryDelay: 0 }])
        })

    })

    describe(`連結(列9與資料夾內部之連結)`, function() {

        it(`列9 should reject a target that is a junction or a mount-point type link, without deleting the link or its target`, function() {
            let d = dir()
            let tgt = mkTree(d, 'tgt')
            let cases = [path.join(d, 'jn')]
            makeLink(tgt, cases[0])
            if (makeMountLink(tgt, path.join(d, 'mn'))) {
                cases.push(path.join(d, 'mn'))
            }
            for (let p of cases) {
                let s = seqFs('rmSync', [])
                let tr = traceOf()
                let r = fsDeleteFolderSafeCore(p, { fs: s.fs, path, onTrace: tr.onTrace })
                assert.deepStrictEqual({ p, r, calls: s.st.n, rmdir: s.st.log.filter((c) => c[0] === 'rmdirSync').length, done: tr.sum().done, still: fs.existsSync(p) }, { p, r: { error: stateErr(MSG_KIND, 'ENOTDIR') }, calls: 0, rmdir: 0, done: ['false:kind'], still: true })
                assert.deepStrictEqual(fsDeleteFolderSafe(p), { error: stateErr(MSG_KIND, 'ENOTDIR') })
            }
            assert.deepStrictEqual(fs.readFileSync(path.join(tgt, 's', 'x.txt'), 'utf8'), 'x')
            if (process.platform === 'win32') {
                assert.strictEqual(cases.length, 2, 'mount-point type link must be creatable on Windows')
            }
        })

        it(`should remove mount-point type links inside the folder (also deep) with rmdirSync before rmSync, keeping their targets`, function() {
            let d = dir()
            let keep = mkTree(d, 'keep')
            let w = mkTree(d)
            fs.mkdirSync(path.join(w, 'a', 'b'), { recursive: true })
            makeLink(keep, path.join(w, 'jn'))
            let mounts = []
            if (makeMountLink(keep, path.join(w, 'mn'))) {
                mounts.push(path.join(w, 'mn'))
            }
            if (makeMountLink(keep, path.join(w, 'a', 'b', 'mdeep'))) {
                mounts.push(path.join(w, 'a', 'b', 'mdeep'))
            }
            let s = seqFs('rmSync', [])
            let r = fsDeleteFolderSafeCore(w, { fs: s.fs, path })
            let iRm = s.st.log.findIndex((c) => c[0] === 'rmSync')
            let rmdirs = s.st.log.map((c, i) => [c, i]).filter(([c]) => c[0] === 'rmdirSync')
            //R-FS-REALDIR-01: lstat為資料夾之連結只移除該項目本身(rmdirSync)且於rmSync之前, 不進入指向處
            assert.deepStrictEqual({ r, rmdirPaths: rmdirs.map(([c]) => c[1]).sort(), before: rmdirs.every(([, i]) => i < iRm), exists: fs.existsSync(w) }, { r: { success: 'done: ' + w }, rmdirPaths: [...mounts].sort(), before: true, exists: false })
            assert.deepStrictEqual([fs.readFileSync(path.join(keep, 's', 'x.txt'), 'utf8'), fs.readFileSync(path.join(keep, 'y.txt'), 'utf8')], ['x', 'y'])
            if (process.platform === 'win32') {
                assert.strictEqual(mounts.length, 2)
            }
        })

    })

    describe(`受保護路徑與尾端分隔字元`, function() {

        it(`should reject every protected path form without any fs call (R-FS-PROTECTED-01; 只記錄之替身)`, function() {
            for (let p of PROTECTED) {
                let rec = recFs('dir')
                let tr = traceOf()
                let r = fsDeleteFolderSafeCore(p, { fs: rec.fs, path, onTrace: tr.onTrace })
                assert.deepStrictEqual({ p, r, calls: rec.calls, done: tr.sum().done }, { p, r: { error: MSG_KIND }, calls: [], done: ['false:prepare'] })
            }
            //opt.path為posix亦同(判定不依opt.path, 兩種分隔字元取聯集)
            let rec = recFs('dir')
            assert.deepStrictEqual([fsDeleteFolderSafeCore('C:\\w\\x\\..', { fs: rec.fs, path: path.posix }), rec.calls], [{ error: MSG_KIND }, []])
            //對照: 一般路徑照常判種類與刪除
            for (let p of NOT_PROTECTED) {
                let rc = recFs('dir')
                let r = fsDeleteFolderSafeCore(p, { fs: rc.fs, path })
                assert.deepStrictEqual({ p, r, rm: rc.calls.filter((c) => c[0] === 'rmSync').length }, { p, r: { success: 'done: ' + p }, rm: 1 })
            }
        })

        it(`should delete with the same trimmed path when fd ends with a separator ('w/', 'w\\')`, function() {
            for (let sep of process.platform === 'win32' ? ['/', '\\'] : ['/']) {
                let d = dir()
                let w = mkTree(d)
                let s = seqFs('rmSync', [])
                let r = fsDeleteFolderSafeCore(w + sep, { fs: s.fs, path })
                assert.deepStrictEqual({ r, rmPath: s.st.args[0][0], exists: fs.existsSync(w) }, { r: { success: 'done: ' + w + sep }, rmPath: w, exists: false })
            }
        })

        it(`should take a trailing backslash as part of the name outside Windows: 'w\\' is another folder and 'w' is kept`, function() {
            if (process.platform === 'win32') {
                this.skip() //Windows之反斜線為分隔字元, 見上案
            }
            let d = dir()
            let w = mkTree(d)
            assert.deepStrictEqual([fsDeleteFolderSafe(w + '\\'), fs.existsSync(w)], [{ success: 'folder does not exist: ' + w + '\\', absent: true }, true])
            let w2 = mkTree(d, 'w\\')
            assert.deepStrictEqual([fsDeleteFolderSafe(w + '\\'), fs.existsSync(w2), fs.existsSync(w)], [{ success: 'done: ' + w + '\\' }, false, true])
        })

        it(`should delete read-only files inside a folder (wsemi does not change attributes)`, function() {
            let d = dir()
            let w = mkTree(d)
            fs.chmodSync(path.join(w, 'y.txt'), 0o444)
            fs.chmodSync(path.join(w, 's', 'x.txt'), 0o444)
            assert.deepStrictEqual([fsDeleteFolderSafe(w), fs.existsSync(w)], [{ success: 'done: ' + w }, false])
        })

        it(`should delete a read-only folder on Windows, and report EACCES elsewhere when a folder with content has no write permission (wsemi does not change attributes)`, function() {
            let d = dir()
            let w = mkTree(d)
            fs.chmodSync(path.join(w, 'y.txt'), 0o444)
            fs.chmodSync(path.join(w, 's'), 0o555)
            let r = fsDeleteFolderSafe(w)
            let left = fs.existsSync(path.join(w, 's', 'x.txt'))
            if (fs.existsSync(w)) {
                fs.chmodSync(path.join(w, 's'), 0o777)
            }
            if (process.platform === 'win32') {
                assert.deepStrictEqual([r, left], [{ success: 'done: ' + w }, false]) //資料夾之唯讀屬性不影響其內之刪除
            }
            else if (process.getuid() === 0) {
                assert.deepStrictEqual([r, left], [{ success: 'done: ' + w }, false]) //root不受權限限制
            }
            else {
                assert.deepStrictEqual([r.success, r.error.code, left], [undefined, 'EACCES', true]) //刪除項目須有其上層資料夾之寫入權限
            }
        })

    })

    describe(`輸入、相依與opt`, function() {

        it(`should return the fixed path messages for invalid fd without any fs call`, function() {
            for (let v of [null, undefined, '', 1, Buffer.from('a'), {}]) {
                let rec = recFs('dir')
                assert.deepStrictEqual([fsDeleteFolderSafeCore(v, { fs: rec.fs, path }), rec.calls.length], [{ error: 'invalid fd: must be a non-empty string' }, 0])
            }
            assert.deepStrictEqual(fsDeleteFolderSafe('a\0b'), { error: 'invalid fd: must not contain a NUL character' })
        })

        it(`should require readdirSync, realpathSync and rmdirSync as well (fail-closed: without them a mount-point type link would look like a folder), and path.join`, function() {
            let d = dir()
            let w = mkTree(d)
            let msg = 'invalid opt.fs: must be an object providing statSync, lstatSync, readdirSync, realpathSync, rmdirSync, rmSync'
            for (let m of ['statSync', 'lstatSync', 'readdirSync', 'realpathSync', 'rmdirSync', 'rmSync']) {
                assert.deepStrictEqual([m, fsDeleteFolderSafeCore(w, { fs: { ...fs, [m]: undefined }, path })], [m, { error: msg }])
            }
            for (let b of [undefined, null, {}]) {
                assert.deepStrictEqual(fsDeleteFolderSafeCore(w, { fs: b, path }), { error: msg })
            }
            for (let p of [undefined, null, {}, { join: 1 }]) {
                assert.deepStrictEqual(fsDeleteFolderSafeCore(w, { fs, path: p }), { error: 'invalid opt.path: must be an object providing join' })
            }
            assert.ok(fs.existsSync(path.join(w, 's', 'x.txt')))
        })

        it(`should read opt.retries as a non-negative integer (0 → 1 attempt, '2' → 3 attempts, invalid → default 3 with a fixed warning when debug)`, function() {
            let busy = new Array(10).fill('EBUSY')
            let tries = (retries, extra = {}) => {
                let d = dir()
                let s = seqFs('rmSync', busy)
                fsDeleteFolderSafeCore(mkTree(d), { fs: s.fs, path, retries, ...extra })
                return s.st.n
            }
            getOptReader.resetWarned()
            let logs = []
            let got = [tries(0), tries('2'), tries(-1, { debug: true, funLog: (...a) => logs.push(a) }), tries(Infinity)]
            assert.deepStrictEqual(got, [1, 3, 4, 4])
            //主控裁示6: 只比對警告(第2引數帶reason者), 診斷另斷言
            let warns = logs.filter((a) => a[1] !== null && typeof a[1] === 'object' && 'reason' in a[1]).map((a) => a[0])
            assert.deepStrictEqual(warns, ['[wsemi fsDeleteFolderSafe] invalid opt.retries: must be a non-negative integer, using default 3'])
            //R-FS-DIAG-01: 重試用盡之EBUSY於同一funLog出診斷恰1次(step為'delete')
            let diags = logs.filter((a) => a[1] !== null && typeof a[1] === 'object' && 'errType' in a[1])
            assert.deepStrictEqual(diags.map((a) => [a[0], a[1], a[2].step, a[2].err.code]), [['[wsemi fsDeleteFolderSafe] can not delete folder', { errType: 'Error', errCode: 'EBUSY' }, 'delete', 'EBUSY']])
            assert.deepStrictEqual(logs.length, 2)
            getOptReader.resetWarned()
        })

        it(`should not throw when opt is unreadable (Core: opt.fs invalid, nothing deleted; public: every key not given → deletes, V4丙 774b), and report injected non-Error values as strings`, function() {
            let d = dir()
            let w = mkTree(d)
            let og = Object.defineProperty({}, 'fs', { enumerable: true, get: thrower(new Error('getter boom')) })
            let a = fsDeleteFolderSafeCore(w, og)
            assert.deepStrictEqual([/^invalid opt\.fs: must be an object providing /.test(a.error), a.success, fs.existsSync(w)], [true, undefined, true])
            let b = fsDeleteFolderSafe(w, revoked())
            assert.deepStrictEqual([b, fs.existsSync(w)], [{ success: 'done: ' + w }, false])
            w = mkTree(d)
            for (let [v, want] of [['str', 'str'], [null, 'null']]) {
                let r = fsDeleteFolderSafeCore(w, { fs: { ...fs, rmSync: thrower(v) }, path })
                assert.deepStrictEqual(r, { error: want })
            }
        })

        it(`should keep the native message out of the error and keep only code (R-FS-ERRMSG-01)`, function() {
            let d = dir()
            let w = mkTree(d)
            let s = seqFs('rmSync', ['EIO'])
            let r = fsDeleteFolderSafeCore(w, { fs: s.fs, path })
            assert.deepStrictEqual([errOf(r), r.error.message.includes(w), r.error.path], [{ message: 'operation failed (code EIO)', code: 'EIO', keys: ['code'] }, false, undefined])
        })

    })

    describe(`對外函數固定使用內建fs(呼叫時才取用其方法)`, function() {

        it(`should ignore opt.fs and opt.path of the caller and delete with the built-in fs and path`, function() {
            for (let o of [{ fs: null }, { fs: { statSync() {}, lstatSync() {}, rmSync() {} } }, { path: null }]) {
                let d = dir()
                let w = mkTree(d)
                assert.deepStrictEqual([fsDeleteFolderSafe(w, o), fs.existsSync(w)], [{ success: 'done: ' + w }, false])
            }
        })

        it(`should use a replaced global fs.rmSync at call time (not taken at load time; 下游以替換全域fs.rmSync模擬失敗之前提)`, function() {
            let d = dir()
            let w = mkTree(d)
            let orig = fs.rmSync
            let seen = []
            fs.rmSync = (...a) => {
                seen.push(a[0])
                if (seen.length === 1) {
                    throw mkErr('EPERM')
                }
                return orig(...a)
            }
            let r = null
            try {
                r = fsDeleteFolderSafe(w)
            }
            finally {
                fs.rmSync = orig
            }
            assert.deepStrictEqual([r, seen, fs.existsSync(w)], [{ success: 'done: ' + w }, [w, w], false])
        })

    })

    describe(`列10 實機持檔(資料夾內之檔被他行程不共用開啟; Windows)`, function() {

        it(`should succeed on the 2nd attempt when the holder releases at the first retry event (以事件放開, 不依時間預算)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            let w = mkTree(d)
            let h = await holdLocked(path.join(w, 's', 'x.txt'), root)
            let released = null
            let codes = []
            let r = fsDeleteFolderSafe(w, {
                onTrace: (e) => {
                    if (e.type === 'retry') {
                        codes.push(e.code)
                        if (released === null) {
                            released = h.release()
                        }
                    }
                },
            })
            await h.exited
            //JSDoc: 其內有檔被他行程開著時rmSync得占用類(EPERM)而重試, 放開後即成功
            assert.deepStrictEqual({ r, codes, released, exists: fs.existsSync(w), exit: h.child.exitCode }, { r: { success: 'done: ' + w }, codes: ['EPERM'], released: true, exists: false, exit: 0 })
        })

        it(`should return error code EPERM and keep the held file when the holder keeps it open through all retries`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            let w = mkTree(d)
            let held = path.join(w, 's', 'x.txt')
            let h = await holdLocked(held, root)
            let r = null
            try {
                r = fsDeleteFolderSafe(w, { retries: 2 })
            }
            finally {
                h.release()
            }
            await h.exited
            //JSDoc 已知限制④: 遞迴刪除失敗時已刪除之部分不還原(被持有之檔仍在)
            assert.deepStrictEqual({ e: errOf(r), held: fs.existsSync(held), exit: h.child.exitCode }, { e: { message: 'operation failed (code EPERM)', code: 'EPERM', keys: ['code'] }, held: true, exit: 0 })
        })

    })

})
