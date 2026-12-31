import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { makeLink, rmLink, makeMountLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, tree, tmpsIn, holdOpen, mkRig, evOf } from './tools/fsSafeKit.mjs'
import { recFs } from './tools/fsDelSafeKit.mjs'
import { collectUnhandled } from './tools/callbackKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: src/fsRenameFolderSafeCore.mjs、src/fsRenameFolderSafe.mjs之JSDoc; 規則帳本R-FS-SAFE-01(sgud/rule/rulebook_fssafe.md), 並沿用R-FS-OVERLAP-01之判定、R-FS-REALDIR-01、R-FS-ATOMIC-01規則1、2、R-FS-ERRMSG-01
describe(`fsRenameFolderSafe`, function() {

    this.timeout(60000)
    let NAME = 'renameFolder'
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    let core = (a, b, o = {}) => fsRenameFolderSafeCore(a, b, { fs, path, ...o })
    let OLDDIR = { 'a/x.txt': 'X', 'a/sub/y.txt': 'Y' }
    let A_TREE = ['d sub', 'f sub/y.txt=Y', 'f x.txt=X']
    let MSG_OVERLAP = stateErr('invalid fdNew: must not be the same as, inside, or contain fdOld', 'EINVAL')

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    describe(`正常路徑與目標已存在之選項`, function() {

        it(`should rename to a missing target and create missing parent folders (規格: 成功回'done: <fdNew>')`, function() {
            let d = dir()
            put(d, OLDDIR)
            let fdNew = path.join(d, 'p', 'q', 'b')
            let ev = []
            let r = fsRenameFolderSafe(path.join(d, 'a'), fdNew, { onTrace: (e) => ev.push(evOf(e)) })
            assert.deepStrictEqual(r, { success: 'done: ' + fdNew })
            assert.deepStrictEqual(tree(fdNew), A_TREE)
            assert.ok(!fs.existsSync(path.join(d, 'a')))
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'done:true:renamed'])
        })

        it(`should give the same tree and success text as fsRenameFolderCore for a missing target (新舊對拍)`, function() {
            let d1 = dir()
            let d2 = dir()
            put(d1, OLDDIR)
            put(d2, OLDDIR)
            let r1 = fsRenameFolderSafe(path.join(d1, 'a'), path.join(d1, 'n', 'b'))
            let r2 = fsRenameFolderCore(path.join(d2, 'a'), path.join(d2, 'n', 'b'), { fs })
            assert.strictEqual(r1.success.replace(d1, '<d>'), r2.success.replace(d2, '<d>'))
            assert.deepStrictEqual(tree(d1), tree(d2))
        })

        it(`should treat a trailing separator of fdNew as the same folder, also when replacing (移開之暫存名不落在目標之內)`, function() {
            let d = dir()
            put(d, OLDDIR)
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b') + path.sep)
            assert.ok(r.success)
            assert.deepStrictEqual(fs.readdirSync(d), ['b'])
            put(d, { 'c/z.txt': 'Z' })
            let r2 = fsRenameFolderSafe(path.join(d, 'c'), path.join(d, 'b') + path.sep, { overwrite: true })
            assert.deepStrictEqual(r2, { success: 'done: ' + path.join(d, 'b') + path.sep })
            assert.deepStrictEqual(tree(d), ['d b', 'f b/z.txt=Z'])
        })

        it(`should reject an existing target unless overwrite is the primitive true (規格: 同fsRenameFolder; K5)`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            let before = tree(d)
            for (let ow of [undefined, false, 'true', 1]) {
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: ow }), { error: stateErr('invalid fdNew: must not already exist', 'EEXIST') })
            }
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should replace an existing folder as a whole with overwrite: backup, commit, cleanup`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            let ev = []
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, onTrace: (e) => ev.push(evOf(e)) })
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'b') })
            assert.deepStrictEqual(tree(d), ['d b', 'd b/sub', 'f b/sub/y.txt=Y', 'f b/x.txt=X'])
            assert.deepStrictEqual(ev, ['attempt:backup:1', 'attempt:commit:1', 'attempt:cleanup:1', 'done:true:replaced'])
        })

        it(`should reject a file, a junction or a mount-point junction as target even with overwrite (Windows之rename可把資料夾改名蓋掉既存之檔案)`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'f.txt': 'F', 'outside/keep.txt': 'k' })
            makeLink(path.join(d, 'outside'), path.join(d, 'j'))
            let ts = ['f.txt', 'j']
            if (process.platform === 'win32') {
                assert.ok(makeMountLink(path.join(d, 'outside'), path.join(d, 'm')))
                ts.push('m')
            }
            for (let t of ts) {
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, t), { overwrite: true }), { error: stateErr('invalid fdNew: must be a folder or not exist', 'ENOTDIR') }, t)
            }
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            assert.strictEqual(fs.readFileSync(path.join(d, 'f.txt'), 'utf8'), 'F')
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
        })

        it(`should not move aside or replace an existing target whose last segment is '..'`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'p/q/old.txt': 'O' })
            let before = tree(d)
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'p', 'q') + path.sep + '..', { overwrite: true }) //不經path.join(會正規化掉'..')
            assert.deepStrictEqual(r, { error: 'invalid fdNew: must be a folder or not exist' })
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should reject an old path that is not a real folder (junction, file, missing; 同fsRenameFolderCore之訊息)`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'f.txt': 'F' })
            makeLink(path.join(d, 'a'), path.join(d, 'ja'))
            for (let [s, code] of [['ja', 'ENOTDIR'], ['f.txt', 'ENOTDIR'], ['nope', 'ENOENT']]) { //連結與檔案、不存在之代碼(R-FS-STATEERR-01)
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, s), path.join(d, 'b')), { error: stateErr('invalid fdOld: must be an existing folder', code) })
            }
        })

    })

    describe(`受保護之目標路徑(R-FS-PROTECTED-01, ws765b)`, function() {

        //withCwd, 以替身之工作目錄執行(path.win32.resolve於呼叫當下讀process.cwd): '\\'、'/'依工作目錄之磁碟解析, 故結果不得依本測試於何磁碟執行而異; null為實際之工作目錄
        let withCwd = (cwd, fn) => {
            let org = process.cwd
            if (cwd !== null) {
                process.cwd = () => cwd
            }
            try {
                return fn((/^[A-Za-z]:/.exec(process.cwd()) || ['C:'])[0][0].toUpperCase())
            }
            finally {
                process.cwd = org
            }
        }
        let WRITES = ['renameSync', 'rmSync', 'rmdirSync', 'mkdirSync']
        let CWDS = [null, 'C:\\q\\cwd', 'D:\\q\\cwd', 'E:\\q\\cwd']

        it(`should reject a protected fdNew ('..', drive root, UNC share root, …) even with overwrite, before any rename (只記錄之替身)`, function() {
            //JSDoc: opt.overwrite為true時新路徑須為實體資料夾, 特殊項目回'invalid fdNew: must be a folder or not exist'; 受保護路徑不論存在與否歸特殊項目, 不得被移開或取代
            let forms = ['C:\\', 'C:', '\\\\localhost\\C$', '\\\\localhost\\C$\\', '//localhost/C$', '\\\\?\\C:\\', '\\', '/', 'C:\\w\\..', 'C:\\w\\q\\.']
            for (let cwd of CWDS) {
                withCwd(cwd, (drv) => {
                    let src = `${drv === 'D' ? 'E' : 'D'}:\\w\\a` //原資料夾在另一磁碟(非forms所寫之C, 亦非工作目錄之磁碟), 不與目標重疊(重疊之判定先於目標種類)
                    for (let p of forms) {
                        let rec = recFs('dir')
                        let r = fsRenameFolderSafeCore(src, p, { fs: rec.fs, path: path.win32, overwrite: true })
                        assert.deepStrictEqual({ cwd, p, r, ops: rec.calls.map((c) => c[0]).filter((m) => WRITES.includes(m)) }, { cwd, p, r: { error: 'invalid fdNew: must be a folder or not exist' }, ops: [] })
                    }
                })
            }
        })

        it(`should report the overlap when fdNew is the root of the drive holding fdOld (目標為原資料夾所在磁碟之根: 重疊之判定先於目標種類; 只記錄之替身)`, function() {
            //實際之工作目錄(null)只於Windows有磁碟機可解析'\\'; 其他平台只測替身之工作目錄, 另有下一案之posix對應
            for (let cwd of CWDS.filter((v) => v !== null || process.platform === 'win32')) {
                withCwd(cwd, (drv) => {
                    for (let p of ['\\', '/', `${drv}:\\`]) {
                        let rec = recFs('dir')
                        let r = fsRenameFolderSafeCore(`${drv}:\\w\\a`, p, { fs: rec.fs, path: path.win32, overwrite: true })
                        assert.deepStrictEqual({ cwd, p, r, ops: rec.calls.map((c) => c[0]).filter((m) => WRITES.includes(m)) }, { cwd, p, r: { error: MSG_OVERLAP }, ops: [] })
                    }
                })
            }
        })

    })

    describe(`重疊(先於任何寫入)`, function() {

        it(`should refuse the root as fdNew with posix paths, before any rename (上案之posix對應; 只記錄之替身)`, function() {
            for (let p of ['/', '//', '/w/..', '/w/a/../..']) {
                let rec = recFs('dir')
                let r = fsRenameFolderSafeCore('/w/a', p, { fs: rec.fs, path: path.posix, overwrite: true })
                assert.ok(r.error !== undefined && r.success === undefined, p)
                assert.deepStrictEqual([p, rec.calls.map((c) => c[0]).filter((m) => ['renameSync', 'rmSync', 'rmdirSync', 'mkdirSync'].includes(m))], [p, []])
            }
        })

        it(`should reject a new path inside the old folder without creating its parents there`, function() {
            let d = dir()
            put(d, OLDDIR)
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'a', 'p', 'q', 'b'))
            assert.deepStrictEqual(r, { error: MSG_OVERLAP })
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE) //未於原資料夾內先建上層
        })

        it(`should reject the same folder, other spellings and a containing target with overwrite`, function() {
            let d = dir()
            put(d, { 'outer/a/x.txt': 'X' })
            makeLink(path.join(d, 'outer', 'a'), path.join(d, 'ja'))
            let pairs = [['outer/a', 'outer/a', true], ['outer/a', 'ja', true], ['outer/a', 'outer', true], ['outer/a', 'ja/new', false]]
            if (process.platform === 'win32') {
                pairs.push(['outer/a', 'OUTER/a', true], ['outer/a', 'OUTER', true]) //上層之寫法不同而最末段相同者為同一路徑; 只差最末段大小寫者為改名(fsRenameSameEntry.test.mjs)
            }
            let before = tree(d)
            for (let [s, t, ow] of pairs) {
                assert.deepStrictEqual(core(path.join(d, s), path.join(d, t), { overwrite: ow }), { error: MSG_OVERLAP }, `${s} -> ${t}`)
            }
            assert.deepStrictEqual(tree(d), before)
        })

    })

    describe(`中途失敗之還原(依觀察回調之步驟注入fs)`, function() {

        let setup = () => {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            return d
        }

        it(`should keep both folders when backup stays busy (reason 'backup')`, function() {
            let d = setup()
            let before = tree(d)
            let rig = mkRig({ backup: { always: 'EBUSY' } })
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 2 })
            assert.strictEqual(r.error.code, 'EBUSY')
            assert.strictEqual(rig.events.filter((e) => e.type === 'attempt' && e.step === 'backup').length, 3)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:backup')
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should restore the old target and keep the old folder when commit fails (reason 'rename')`, function() {
            let d = setup()
            let before = tree(d)
            let rig = mkRig({ commit: { always: 'EPERM' } })
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 1 })
            assert.strictEqual(r.error.code, 'EPERM')
            assert.deepStrictEqual(rig.events.filter((e) => e.type === 'attempt').map((e) => `${e.step}:${e.n}`), ['backup:1', 'commit:1', 'commit:2', 'restore:1'])
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
            assert.deepStrictEqual(tree(d), before) //原資料夾不刪除, 舊目標已移回
        })

        it(`should leave the old target at its backup name with leftovers when commit and restore both fail (reason 'restore')`, function() {
            let d = setup()
            let rig = mkRig({ commit: { always: 'EIO' }, restore: { always: 'EIO' } })
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true })
            assert.strictEqual(r.error.code, 'EIO')
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
            assert.strictEqual(r.leftovers.length, 1)
            assert.deepStrictEqual(tree(r.leftovers[0].fp), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE) //原資料夾不刪除
            assert.deepStrictEqual(tmpsIn(d), [path.basename(r.leftovers[0].fp)])
            fs.renameSync(r.leftovers[0].fp, path.join(d, 'b'))
        })

        it(`should succeed with leftovers when removing the old target stays busy`, function() {
            let d = setup()
            let rig = mkRig({ cleanup: { always: 'EBUSY' } })
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 1 })
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
            assert.strictEqual(r.leftovers[0].error.code, 'EBUSY')
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
            assert.deepStrictEqual(tree(r.leftovers[0].fp), ['f old.txt=O'])
            fs.rmSync(r.leftovers[0].fp, { recursive: true })
        })

        it(`should retry ENOTEMPTY when removing the old target (same delete rule as fsDeleteFolderSafe, ws765b) and leave no leftovers`, function() {
            //JSDoc cleanup: 同fsDeleteFolderSafeCore之刪除, ENOTEMPTY亦重試(資料夾之可重試碼)
            let d = setup()
            let rig = mkRig({ cleanup: { codes: ['ENOTEMPTY'] } })
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true })
            assert.deepStrictEqual({ r, cleanup: rig.events.filter((e) => e.type === 'attempt' && e.step === 'cleanup').length, retry: rig.events.filter((e) => e.type === 'retry' && e.step === 'cleanup').map((e) => e.code) }, { r: { success: 'done: ' + path.join(d, 'b') }, cleanup: 2, retry: ['ENOTEMPTY'] })
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
            assert.deepStrictEqual(tmpsIn(d), []) //移開之舊目標已刪除
        })

        it(`should require readdirSync and rmSync only when overwrite is true (R-FS-DEPS-01: 取代時才列舉核對與刪除)`, function() {
            for (let m of ['readdirSync', 'rmSync']) {
                let d = dir()
                put(d, OLDDIR)
                let nfs = { ...fs, [m]: undefined }
                assert.deepStrictEqual(core(path.join(d, 'a'), path.join(d, 'b'), { fs: nfs, overwrite: true }), { error: 'invalid opt.fs: must be an object providing statSync, lstatSync, realpathSync, mkdirSync, renameSync, readdirSync, rmSync' })
                assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
                assert.ok(core(path.join(d, 'a'), path.join(d, 'b'), { fs: nfs }).success)
            }
        })

        it(`should not throw for an unreadable opt: the Core gets no opt.fs (dependency invalid, nothing touched), the public function takes every key as not given and renames (V4丙, 774b)`, function() {
            let d = dir()
            put(d, OLDDIR)
            let p = Proxy.revocable({}, {})
            p.revoke()
            let rc = fsRenameFolderSafeCore(path.join(d, 'a'), path.join(d, 'b'), p.proxy)
            assert.ok(/^invalid opt\.fs: must be an object providing /.test(rc.error), 'Core: opt.fs not readable')
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), p.proxy), { success: 'done: ' + path.join(d, 'b') })
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
        })

    })

    describe(`opt.backupName(第1342項②)`, function() {

        let setup = () => {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            return d
        }

        it(`should move the old target aside to the name returned by opt.backupName beside the target, calling it once with fdNew without the trailing separator`, function() {
            let d = setup()
            let args = []
            let rig = mkRig({ cleanup: { always: 'EIO' } })
            let r = core(path.join(d, 'a'), path.join(d, 'b') + path.sep, {
                fs: rig.fs,
                onTrace: rig.onTrace,
                overwrite: true,
                retries: 0,
                backupName: (...a) => {
                    args.push(a)
                    return 'b.old'
                }
            })
            assert.deepStrictEqual(args, [[path.join(d, 'b')]])
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b') + path.sep)
            assert.strictEqual(r.leftovers[0].fp, path.join(d, 'b.old'))
            assert.deepStrictEqual(tree(path.join(d, 'b.old')), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
        })

        it(`should use opt.backupName through the public function and leave nothing behind, and not call it when the target is missing`, function() {
            let d = setup()
            let n = 0
            let bn = () => {
                n++
                return 'b.old'
            }
            assert.ok(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, backupName: bn }).success)
            assert.strictEqual(n, 1)
            assert.deepStrictEqual(fs.readdirSync(d), ['b'])
            assert.ok(fsRenameFolderSafe(path.join(d, 'b'), path.join(d, 'c'), { overwrite: true, backupName: bn }).success)
            assert.strictEqual(n, 1)
        })

        it(`should reject an invalid opt.backupName before changing anything, and ignore it when overwrite is not true`, function() {
            let d = setup()
            put(d, { 'other/k.txt': 'k' })
            let before = tree(d)
            for (let [bn, msg] of [
                [1, 'invalid opt.backupName: must be a function'],
                [() => 'x/y', 'invalid opt.backupName: must return a file name'],
                [() => 'con', 'invalid opt.backupName: must return a file name'],
                [() => 'a', stateErr('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST')],
                [() => 'b', stateErr('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST')],
                [() => 'other', stateErr('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST')],
            ]) {
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, backupName: bn }), { error: msg }, String(bn))
                assert.deepStrictEqual(tree(d), before, String(bn))
            }
            assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { backupName: 1 }), { error: stateErr('invalid fdNew: must not already exist', 'EEXIST') })
        })

        it(`should reject a promise returned by opt.backupName and mark its rejection handled`, async function() {
            //R-CALLBACK-01規則4: 回傳值由本庫消費, 回傳之原生Promise被reject不得成為未處理之拒絕
            let d = setup()
            let before = tree(d)
            for (let bn of [async () => {
                throw new Error('async boom')
            }, () => Promise.reject(new Error('rejected'))]) {
                let { res, unhandled } = await collectUnhandled(() => fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, backupName: bn }))
                assert.deepStrictEqual(res, { error: 'invalid opt.backupName: must return a file name' })
                assert.deepStrictEqual(unhandled, [])
                assert.deepStrictEqual(tree(d), before)
            }
        })

        it(`should warn with the name of this function when opt.retries or opt.overwrite is unexpected and debug is true`, function() {
            getOptReader.resetWarned()
            let d = setup()
            let logs = []
            fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { retries: -1, overwrite: 'yes', debug: true, funLog: (msg) => logs.push(msg) })
            assert.deepStrictEqual(logs.filter((m) => m.includes('invalid opt.')), [
                '[wsemi fsRenameFolderSafe] invalid opt.retries: must be a non-negative integer, using default 3',
                '[wsemi fsRenameFolderSafe] invalid opt.overwrite: must be a boolean, using default false',
            ])
            getOptReader.resetWarned()
        })

        it(`should put the backup beside fdNew by the separator of the injected path, not by the platform`, function() {
            //R-FS-SAFE-01規則15: 備份置於目標之同一上層資料夾; posix之path下反斜線為名稱字元, 備份在'/d'而非'/d/x\'。虛擬fs只有兩個實體資料夾, 不碰磁碟
            let m = new Map([['/d/a', 1n], ['/d/x\\b', 2n]])
            let log = []
            let st = (fp, o) => {
                if (!m.has(fp)) {
                    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
                }
                let big = !!(o && o.bigint)
                return { isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false, dev: big ? 1n : 1, ino: big ? m.get(fp) : Number(m.get(fp)) }
            }
            let vfs = {
                statSync: st,
                lstatSync: st,
                realpathSync: (fp) => fp,
                mkdirSync: () => {},
                readdirSync: () => [],
                rmSync: (fp) => m.delete(fp),
                renameSync: (a, b) => {
                    log.push([a, b])
                    m.set(b, m.get(a))
                    m.delete(a)
                },
            }
            let r = fsRenameFolderSafeCore('/d/a', '/d/x\\b', { fs: vfs, path: path.posix, overwrite: true, retries: 0, backupName: () => 'bak' })
            assert.strictEqual(r.success, 'done: /d/x\\b', String(r.error))
            assert.deepStrictEqual(log, [['/d/x\\b', '/d/bak'], ['/d/a', '/d/x\\b']])
        })

    })

    describe(`清除前比對移開之舊目標之識別(第793項)`, function() {

        //規格: fsRenameFolderSafeCore之JSDoc「舊目標於移開後即以lstatSync({ bigint: true })記其dev與ino; cleanup前(每次嘗試)重取比對: 已被他方換成另一項目者不刪除而記入leftovers…; 取不到識別者亦不刪除(fail-closed)」; R-FS-SAFE-01規則10、11
        let MSG_FOREIGN = stateErr('not removed: the folder was replaced by another entry', 'E_REPLACED')
        let MSG_NOID = stateErr('not removed: the folder identity is unavailable', 'E_NO_ID')
        let reTmpName = /\.\d+-[0-9a-z]+-[0-9a-z]*\.tmp$/
        let FOREIGN = ['d inner', 'f inner/keep.txt=他方', 'f keep.txt=F']
        let setup = () => {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            return d
        }

        //swapAt, 於第一個符合之事件時, 把移開之舊目標改名移走, 並於其暫存名建立他方之實體資料夾
        let swapAt = (d, rigTrace, match) => {
            let info = { fp: '', moved: '' }
            let onTrace = (e) => {
                rigTrace(e)
                if (info.fp === '' && match(e)) {
                    let fp = path.join(d, tmpsIn(d)[0])
                    info.fp = fp
                    info.moved = path.join(d, 'moved-away')
                    fs.renameSync(fp, info.moved)
                    put(fp, { 'keep.txt': 'F', 'inner/keep.txt': '他方' })
                }
            }
            return { onTrace, info }
        }

        it(`should not remove a moved-aside old target replaced by another real folder before its cleanup; the renamed folder stays in place`, function() {
            let d = setup()
            let rig = mkRig()
            let sw = swapAt(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'cleanup')
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup attempt') //前提: 注入確實發生
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]]) //不刪除而回報(訊息不帶路徑)
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN) //他方之資料夾完整
            assert.deepStrictEqual(tree(sw.info.moved), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
            assert.ok(rig.events.map(evOf).includes('leftover:cleanup:E_REPLACED')) //事件之code即error之代碼(R-FS-STATEERR-01)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:true:replaced')
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        it(`should not remove an old target that was replaced by another real folder after its kind was checked and before it was moved aside (識別於判定種類時記錄)`, function() {
            let d = setup()
            let rig = mkRig()
            let info = { swapped: false }
            let onTrace = (e) => {
                rig.onTrace(e)
                if (!info.swapped && e.type === 'attempt' && e.step === 'backup') { //判定之後、移開之前
                    info.swapped = true
                    fs.renameSync(path.join(d, 'b'), path.join(d, 'moved-away'))
                    put(path.join(d, 'b'), { 'keep.txt': 'F', 'inner/keep.txt': '他方' })
                }
            }
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace, overwrite: true })
            assert.ok(info.swapped, 'the swap happened before the backup')
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_FOREIGN]) //被移開者(他方之資料夾)非判定時之目標: 不刪而回報
            assert.deepStrictEqual(tree(lo[0].fp), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'moved-away')), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
            fs.rmSync(lo[0].fp, { recursive: true })
            fs.rmSync(path.join(d, 'moved-away'), { recursive: true })
        })

        it(`should compare the identity on every cleanup attempt: an old target replaced during the retry after ENOTEMPTY is not removed`, function() {
            let d = setup()
            let rig = mkRig({ cleanup: { codes: ['ENOTEMPTY'] } })
            let sw = swapAt(d, rig.onTrace, (e) => e.type === 'retry' && e.step === 'cleanup')
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup retry')
            assert.ok(rig.events.map(evOf).includes('retry:cleanup:2:50:ENOTEMPTY')) //前提: 第1次嘗試失敗而重試
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        for (let mode of ['zero', 'throw']) {
            it(`should not remove the moved-aside old target when its identity is unavailable (lstatSync bigint ${mode === 'zero' ? 'without ino' : 'throws'}; fail-closed)`, function() {
                let d = setup()
                let cnt = { n: 0 }
                let tarPath = path.join(d, 'b') //判定種類時記舊目標之識別
                let lstatSync = (p, o) => {
                    if (o && o.bigint && (reTmpName.test(String(p)) || String(p) === tarPath)) {
                        cnt.n++
                        if (mode === 'throw') {
                            throw Object.assign(new Error('injected EIO'), { code: 'EIO' })
                        }
                        let s = fs.lstatSync(p, o)
                        return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n })
                    }
                    return fs.lstatSync(p, o)
                }
                let rig = mkRig({}, { ...fs, lstatSync })
                let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true })
                assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
                assert.deepStrictEqual((r.leftovers || []).map((v) => v.error), [MSG_NOID])
                assert.deepStrictEqual(tree(r.leftovers[0].fp), ['f old.txt=O']) //舊目標未刪除
                assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
                assert.ok(cnt.n >= 1, 'the identity was requested') //前提: 注入之fs有作用
                fs.rmSync(r.leftovers[0].fp, { recursive: true })
            })
        }

        it(`fsRenameFolderSafe (built-in fs): should not remove a moved-aside old target replaced by another real folder at its cleanup (接線)`, function() {
            let d = setup()
            let evs = []
            let sw = swapAt(d, (e) => evs.push(e), (e) => e.type === 'attempt' && e.step === 'cleanup')
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, onTrace: sw.onTrace })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup attempt')
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        describe(`移回前亦比對識別(第802項②)`, function() {

            //規格: fsRenameFolderSafeCore之JSDoc「restore亦於每次嘗試之rename前(該次attempt事件之後)重取比對: 移開之舊目標已被他方換掉者不移回(他方之項目不搬到目標)而記入leftovers, 訊息'not restored: the folder was replaced by another entry'(目標維持不存在, error仍為commit之錯誤); 識別取不到者移回時不比對」; R-FS-SAFE-01規則10
            let MSG_NOT_RESTORED = stateErr('not restored: the folder was replaced by another entry', 'E_REPLACED')
            let restoreCalls = (rig) => rig.calls.filter((c) => c.method === 'renameSync' && c.step === 'restore').length

            it(`should not move back a moved-aside old target replaced by another real folder at the restore attempt; the target stays missing and the foreign folder is kept`, function() {
                let d = setup()
                let rig = mkRig({ commit: { always: 'EIO' } })
                let sw = swapAt(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'restore')
                let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 0 })
                assert.ok(sw.info.fp !== '', 'the swap happened at the restore attempt') //前提: 注入確實發生
                assert.strictEqual(r.error.code, 'EIO') //error仍為commit之錯誤
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_NOT_RESTORED]])
                assert.ok(!fs.existsSync(path.join(d, 'b')), 'the foreign folder is not moved to the target')
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN) //他方之資料夾完整, 留在原處
                assert.deepStrictEqual(tree(sw.info.moved), ['f old.txt=O']) //被移走之舊目標不受影響
                assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE) //原資料夾不受影響
                assert.strictEqual(restoreCalls(rig), 0) //未對他方之資料夾呼叫rename
                assert.ok(rig.events.map(evOf).includes('leftover:restore:E_REPLACED'))
                assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should compare the identity on every restore attempt: an old target replaced during the retry after a busy failure is not moved back`, function() {
                let d = setup()
                let rig = mkRig({ commit: { always: 'EIO' }, restore: { codes: ['EBUSY'] } })
                let sw = swapAt(d, rig.onTrace, (e) => e.type === 'retry' && e.step === 'restore')
                let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 2 })
                assert.ok(sw.info.fp !== '', 'the swap happened at the restore retry')
                assert.ok(rig.events.map(evOf).includes('retry:restore:2:50:EBUSY')) //前提: 第1次移回以占用失敗
                assert.strictEqual(r.error.code, 'EIO')
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_NOT_RESTORED]])
                assert.ok(!fs.existsSync(path.join(d, 'b')))
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                assert.strictEqual(restoreCalls(rig), 1) //第2次嘗試比對不符而不呼叫rename
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should still move back the old target when its identity is unavailable (rename deletes nothing; fail-closed is only for removal)`, function() {
                let d = setup()
                let tarPath = path.join(d, 'b')
                let lstatSync = (p, o) => {
                    if (o && o.bigint && String(p) === tarPath) { //判定種類時記舊目標之識別: 取不到
                        let s = fs.lstatSync(p, o)
                        return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n })
                    }
                    return fs.lstatSync(p, o)
                }
                let rig = mkRig({ commit: { always: 'EIO' } }, { ...fs, lstatSync })
                let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 0 })
                assert.strictEqual(r.error.code, 'EIO')
                assert.strictEqual(r.leftovers, undefined)
                assert.deepStrictEqual(tree(path.join(d, 'b')), ['f old.txt=O']) //已移回
                assert.strictEqual(restoreCalls(rig), 1)
                assert.deepStrictEqual(tmpsIn(d), [])
            })

            it(`fsRenameFolderSafe (built-in fs): should not move back a moved-aside old target replaced by another real folder (commit fails as the folder vanished; 接線)`, function() {
                let d = setup()
                let info = { gone: false, fp: '', moved: '' }
                let onTrace = (e) => {
                    if (!info.gone && e.type === 'attempt' && e.step === 'commit') { //原資料夾被移走: commit以ENOENT失敗(不重試)而進入restore
                        info.gone = true
                        fs.renameSync(path.join(d, 'a'), path.join(d, 'a-away'))
                    }
                    if (info.fp === '' && e.type === 'attempt' && e.step === 'restore') {
                        info.fp = path.join(d, tmpsIn(d)[0])
                        info.moved = path.join(d, 'moved-away')
                        fs.renameSync(info.fp, info.moved)
                        put(info.fp, { 'keep.txt': 'F', 'inner/keep.txt': '他方' })
                    }
                }
                let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, onTrace })
                assert.ok(info.gone && info.fp !== '', 'the commit failed and the swap happened at the restore attempt')
                assert.strictEqual(r.error.code, 'ENOENT')
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.fp, MSG_NOT_RESTORED]])
                assert.ok(!fs.existsSync(path.join(d, 'b')))
                assert.deepStrictEqual(tree(info.fp), FOREIGN)
                assert.deepStrictEqual(tree(info.moved), ['f old.txt=O'])
                fs.rmSync(info.fp, { recursive: true })
                fs.rmSync(info.moved, { recursive: true })
            })

        })

    })

    describe(`原資料夾之識別比對與目標種類之重判(第805項①②③)`, function() {

        //規格: fsRenameFolderSafeCore之JSDoc「原資料夾於入口判定為實體資料夾時(緊接其後)亦以lstatSync({ bigint: true })記其dev與ino, commit之每次嘗試之rename前(該次attempt事件之後)重取比對: 其間被他方換成連結(含junction)或他方之資料夾、檔案者不改名而回傳error說明字串'not committed: the folder was replaced by another entry'(…他方之項目留在原路徑, 取代時舊目標照常移回); 識別取不到者不比對(照常改名)」
        //  「commit與restore亦於每次嘗試之rename前以lstatSync重判目標之種類: 新路徑於入口檢查之後(含舊目標移開之後)被他方放入項目者不就位, error為入口檢查同一組說明字串(opt.overwrite非true或放入者為實體資料夾: 'invalid fdNew: must not already exist'…; opt.overwrite為true而放入者為檔案、連結或特殊項目: 'invalid fdNew: must be a folder or not exist'), 不重試; restore時新路徑已被他方放入項目者不移回(不蓋掉他方之項目)而記入leftovers, 訊息'not restored: the target already exists'」
        //  「cleanup前…已被他方換成另一項目(dev或ino不同, 或已非實體資料夾〔被換成連結(含junction)、檔案等〕)者不刪除而記入leftovers, 訊息'not removed: the folder was replaced by another entry'」; R-FS-SAFE-01規則9、10、11
        let MSG_NOT_COMMITTED = stateErr('not committed: the folder was replaced by another entry', 'E_REPLACED')
        let MSG_TAKEN = stateErr('not restored: the target already exists', 'EEXIST')
        let MSG_FOREIGN = stateErr('not removed: the folder was replaced by another entry', 'E_REPLACED')
        let MSG_EXISTS = stateErr('invalid fdNew: must not already exist', 'EEXIST')
        let MSG_KIND = stateErr('invalid fdNew: must be a folder or not exist', 'ENOTDIR')
        let FOREIGN = ['d inner', 'f inner/keep.txt=他方', 'f keep.txt=F']
        let renames = (rig, step) => rig.calls.filter((c) => c.method === 'renameSync' && c.step === step).length
        let gone = (fp) => {
            try {
                fs.lstatSync(fp)
                return false
            }
            catch (err) {
                return true
            }
        }
        let mkForeignDir = (fp) => put(fp, { 'keep.txt': 'F', 'inner/keep.txt': '他方' })
        let mkForeignFile = (fp) => fs.writeFileSync(fp, '他方之檔', 'utf8')

        //at, 於第一個符合之事件時執行一次act(真實之檔案操作, 不令fs謊報)
        let at = (rigTrace, match, act) => {
            let info = { done: false }
            let onTrace = (e) => {
                rigTrace(e)
                if (!info.done && match(e)) {
                    info.done = true
                    act()
                }
            }
            return { onTrace, info }
        }
        let isCommit = (e) => e.type === 'attempt' && e.step === 'commit'

        //swapOld, 原資料夾改名移走, 原路徑放入他方之項目(make)
        let swapOld = (d, make) => () => {
            fs.renameSync(path.join(d, 'a'), path.join(d, 'a-moved'))
            make(path.join(d, 'a'))
        }

        it(`①should not rename an old folder replaced by another real folder at the commit attempt; the target is not created and both folders are kept`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, swapOld(d, mkForeignDir))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the swap happened at the commit attempt') //前提: 注入確實發生
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED }) //原路徑之他方項目非本次建立者, 不清除亦無leftovers
            assert.ok(gone(path.join(d, 'b')), 'the foreign folder is not moved to the target')
            assert.deepStrictEqual(tree(path.join(d, 'a')), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'a-moved')), A_TREE) //原資料夾不受影響
            assert.strictEqual(renames(rig, 'commit'), 0) //未對他方之資料夾呼叫rename
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
        })

        it(`①should not rename an old folder replaced by a junction at the commit attempt (the target does not become a link)`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'outside/keep.txt': 'k' })
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, swapOld(d, (fp) => makeLink(path.join(d, 'outside'), fp)))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d, 'b')), 'the junction is not moved to the target')
            assert.ok(fs.lstatSync(path.join(d, 'a')).isSymbolicLink())
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k']) //連結之指向不變
            assert.strictEqual(renames(rig, 'commit'), 0)
            rmLink(path.join(d, 'a'))
        })

        it(`①should not rename an old folder replaced by a file at the commit attempt`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, swapOld(d, mkForeignFile))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d, 'b')))
            assert.strictEqual(fs.readFileSync(path.join(d, 'a'), 'utf8'), '他方之檔')
            assert.strictEqual(renames(rig, 'commit'), 0)
        })

        it(`①should not rename an old folder replaced by a file that got the same inode number (Linux刪除後立即新建者可取得同一ino; 以替身之ino使兩種系統皆測到)`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig()
            let ino = fs.lstatSync(path.join(d, 'a'), { bigint: true }).ino
            let nSame = 0
            let f = {
                ...rig.fs,
                lstatSync: (p, o) => {
                    let s = rig.fs.lstatSync(p, o)
                    if (o && o.bigint && p === path.join(d, 'a') && s.isFile()) {
                        s.ino = ino
                        nSame++
                    }
                    return s
                },
            }
            let sw = at(rig.onTrace, isCommit, swapOld(d, mkForeignFile))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: f, onTrace: sw.onTrace })
            assert.ok(sw.info.done && nSame > 0, 'the file was seen with the recorded inode number') //前提
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d, 'b')))
            assert.strictEqual(fs.readFileSync(path.join(d, 'a'), 'utf8'), '他方之檔')
            assert.strictEqual(renames(rig, 'commit'), 0)
        })

        it(`①should move the old target back when the old folder was replaced at the commit (overwrite): the target keeps its old content`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, swapOld(d, mkForeignDir))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.done, 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.deepStrictEqual(tree(path.join(d, 'b')), ['f old.txt=O']) //舊目標之識別相符而移回
            assert.deepStrictEqual(tree(path.join(d, 'a')), FOREIGN)
            assert.deepStrictEqual(tmpsIn(d), [])
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
        })

        it(`①should record the old folder identity right at the entry check: an old folder replaced later during the target check (before any attempt event) is not renamed`, function() {
            let d = dir()
            put(d, OLDDIR)
            let tarPath = path.join(d, 'b')
            let info = { done: false }
            let lstatSync = (p, o) => {
                if (!info.done && String(p) === tarPath) { //入口之目標種類判定(原資料夾已判定之後, 任何attempt事件之前): 他方換掉原資料夾
                    info.done = true
                    swapOld(d, mkForeignDir)()
                }
                return fs.lstatSync(p, o)
            }
            let rig = mkRig({}, { ...fs, lstatSync })
            let r = core(path.join(d, 'a'), tarPath, { fs: rig.fs, onTrace: rig.onTrace })
            assert.ok(info.done, 'the swap happened at the target check')
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(tarPath))
            assert.deepStrictEqual(tree(path.join(d, 'a')), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'a-moved')), A_TREE)
            assert.strictEqual(renames(rig, 'commit'), 0)
        })

        it(`①should record the old folder identity before it is checked to be a real folder: an old folder replaced right after the check is not renamed (no window between check and record)`, function() {
            let d = dir()
            put(d, OLDDIR)
            let oldPath = path.join(d, 'a')
            let info = { done: false }
            let lstatSync = (p, o) => {
                let s = fs.lstatSync(p, o)
                if (!info.done && !(o && o.bigint) && String(p) === oldPath) { //入口之實體資料夾判定之lstat(非bigint)取得之後: 他方換掉原資料夾
                    info.done = true
                    swapOld(d, mkForeignDir)()
                }
                return s
            }
            let rig = mkRig({}, { ...fs, lstatSync })
            let r = core(oldPath, path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace })
            assert.ok(info.done, 'the swap happened right after the folder check')
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d, 'b')))
            assert.deepStrictEqual(tree(oldPath), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'a-moved')), A_TREE)
        })

        it(`①should record and compare the same entry when fdOld ends with a separator (replaced at the commit → not renamed; untouched → renamed)`, function() {
            let d1 = dir()
            put(d1, OLDDIR)
            let rig1 = mkRig()
            let sw1 = at(rig1.onTrace, isCommit, swapOld(d1, mkForeignDir))
            let r1 = core(path.join(d1, 'a') + path.sep, path.join(d1, 'b'), { fs: rig1.fs, onTrace: sw1.onTrace })
            assert.ok(sw1.info.done, 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r1, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d1, 'b')))
            assert.deepStrictEqual(tree(path.join(d1, 'a')), FOREIGN)

            let d2 = dir()
            put(d2, OLDDIR)
            let r2 = core(path.join(d2, 'a') + path.sep, path.join(d2, 'b'))
            assert.deepStrictEqual(r2, { success: 'done: ' + path.join(d2, 'b') })
            assert.deepStrictEqual(tree(path.join(d2, 'b')), A_TREE)
        })

        it(`①should compare the old folder identity on every commit attempt: replaced during the retry after a busy failure is not renamed`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig({ commit: { codes: ['EBUSY'] } })
            let sw = at(rig.onTrace, (e) => e.type === 'retry' && e.step === 'commit', swapOld(d, mkForeignDir))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, retries: 2 })
            assert.ok(sw.info.done, 'the swap happened at the commit retry')
            assert.ok(rig.events.map(evOf).includes('retry:commit:2:50:EBUSY')) //前提: 第1次就位以占用失敗
            assert.deepStrictEqual(r, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d, 'b')))
            assert.deepStrictEqual(tree(path.join(d, 'a')), FOREIGN)
            assert.strictEqual(renames(rig, 'commit'), 1) //第2次嘗試比對不符而不呼叫rename
        })

        it(`①should still rename when the old folder identity is unavailable at the entry (rename deletes nothing; same decision as 第802項)`, function() {
            let d = dir()
            put(d, OLDDIR)
            let oldPath = path.join(d, 'a')
            let cnt = { n: 0 }
            let lstatSync = (p, o) => {
                if (o && o.bigint && String(p) === oldPath) {
                    cnt.n++
                    let s = fs.lstatSync(p, o)
                    if (cnt.n === 1) { //只有入口之記錄取不到(無ino); 其後之比對可取得: 「null仍比對」之實作即判為不符而不改名
                        return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n })
                    }
                    return s
                }
                return fs.lstatSync(p, o)
            }
            let rig = mkRig({}, { ...fs, lstatSync })
            let r = core(oldPath, path.join(d, 'b'), { fs: rig.fs, onTrace: rig.onTrace })
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'b') })
            assert.deepStrictEqual(tree(path.join(d, 'b')), A_TREE)
            assert.ok(cnt.n >= 1, 'the identity was requested') //前提: 注入之fs有作用
        })

        it(`②should not rename onto a file put at the new path after the entry check (no overwrite): error 'must not already exist', the file is kept`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => mkForeignFile(path.join(d, 'b')))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the file was put at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.strictEqual(fs.readFileSync(path.join(d, 'b'), 'utf8'), '他方之檔') //Windows之rename可把資料夾改名蓋掉既存之檔案: 不得發生
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            assert.strictEqual(renames(rig, 'commit'), 0)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
        })

        it(`②should not rename onto a real folder put at a missing new path even with overwrite: error 'must not already exist' (not the target checked at entry)`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => mkForeignDir(path.join(d, 'b')))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.done, 'the folder was put at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.deepStrictEqual(tree(path.join(d, 'b')), FOREIGN) //其他平台之rename可取代空資料夾: 不取代
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            assert.strictEqual(renames(rig, 'commit'), 0)
        })

        it(`②should not rename onto a file put after the old target was moved aside (overwrite), and not move the old target back over it: leftovers 'not restored: the target already exists'`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => mkForeignFile(path.join(d, 'b'))) //backup之後
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.done, 'the file was put at the commit attempt')
            assert.deepStrictEqual(r.error, MSG_KIND)
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_TAKEN])
            assert.deepStrictEqual(tree(lo[0].fp), ['f old.txt=O']) //舊目標留在其暫存名, 不刪除
            assert.strictEqual(fs.readFileSync(path.join(d, 'b'), 'utf8'), '他方之檔') //不被移回之舊目標蓋掉
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            assert.strictEqual(renames(rig, 'commit'), 0)
            assert.strictEqual(renames(rig, 'restore'), 0)
            assert.ok(rig.events.map(evOf).includes('leftover:restore:EEXIST'))
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
            fs.rmSync(lo[0].fp, { recursive: true })
        })

        it(`②should not rename onto a junction put after the old target was moved aside (overwrite): error 'must be a folder or not exist'`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O', 'outside/keep.txt': 'k' })
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => makeLink(path.join(d, 'outside'), path.join(d, 'b')))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.done, 'the junction was put at the commit attempt')
            assert.deepStrictEqual(r.error, MSG_KIND)
            assert.deepStrictEqual((r.leftovers || []).map((v) => v.error), [MSG_TAKEN])
            assert.ok(fs.lstatSync(path.join(d, 'b')).isSymbolicLink())
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            rmLink(path.join(d, 'b'))
            fs.rmSync(r.leftovers[0].fp, { recursive: true })
        })

        it(`②should re-check the new path on every commit attempt: a file put during the retry after a busy failure stops the commit without further retry`, function() {
            let d = dir()
            put(d, OLDDIR)
            let rig = mkRig({ commit: { codes: ['EBUSY'] } })
            let sw = at(rig.onTrace, (e) => e.type === 'retry' && e.step === 'commit', () => mkForeignFile(path.join(d, 'b')))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, retries: 3 })
            assert.ok(sw.info.done, 'the file was put at the commit retry')
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.strictEqual(fs.readFileSync(path.join(d, 'b'), 'utf8'), '他方之檔')
            assert.strictEqual(renames(rig, 'commit'), 1) //第2次嘗試重判即失敗, 不呼叫rename
            assert.ok(!rig.events.map(evOf).includes('attempt:commit:3'), 'no retry after the kind failure') //種類不合不重試
        })

        it(`②should not move the old target back over a file put at the new path before the restore (commit failed otherwise)`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O' })
            let rig = mkRig({ commit: { always: 'EIO' } })
            let sw = at(rig.onTrace, (e) => e.type === 'attempt' && e.step === 'restore', () => mkForeignFile(path.join(d, 'b')))
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 0 })
            assert.ok(sw.info.done, 'the file was put at the restore attempt')
            assert.strictEqual(r.error.code, 'EIO') //error仍為commit之錯誤
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_TAKEN])
            assert.deepStrictEqual(tree(lo[0].fp), ['f old.txt=O'])
            assert.strictEqual(fs.readFileSync(path.join(d, 'b'), 'utf8'), '他方之檔')
            assert.strictEqual(renames(rig, 'restore'), 0)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
            fs.rmSync(lo[0].fp, { recursive: true })
        })

        it(`③should report a moved-aside old target replaced by a junction before its cleanup as 'replaced by another entry' (not removed, the link target is kept)`, function() {
            let d = dir()
            put(d, { ...OLDDIR, 'b/old.txt': 'O', 'outside/keep.txt': 'k' })
            let rig = mkRig()
            let info = { fp: '', moved: '' }
            let onTrace = (e) => {
                rig.onTrace(e)
                if (info.fp === '' && e.type === 'attempt' && e.step === 'cleanup') {
                    info.fp = path.join(d, tmpsIn(d)[0])
                    info.moved = path.join(d, 'moved-away')
                    fs.renameSync(info.fp, info.moved)
                    makeLink(path.join(d, 'outside'), info.fp)
                }
            }
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, onTrace, overwrite: true })
            assert.ok(info.fp !== '', 'the swap happened at the cleanup attempt')
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'b'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.fp, MSG_FOREIGN]]) //原為刪除之種類訊息'invalid fd: must be a folder or not exist'
            assert.ok(fs.lstatSync(info.fp).isSymbolicLink())
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
            assert.deepStrictEqual(tree(info.moved), ['f old.txt=O'])
            rmLink(info.fp)
            fs.rmSync(info.moved, { recursive: true })
        })

        it(`fsRenameFolderSafe (built-in fs): ①an old folder replaced at the commit attempt is not renamed, ②a file put at the new path is not overwritten (接線)`, function() {
            let d1 = dir()
            put(d1, OLDDIR)
            let sw1 = at(() => {}, isCommit, swapOld(d1, mkForeignDir))
            let r1 = fsRenameFolderSafe(path.join(d1, 'a'), path.join(d1, 'b'), { onTrace: sw1.onTrace })
            assert.ok(sw1.info.done, 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r1, { error: MSG_NOT_COMMITTED })
            assert.ok(gone(path.join(d1, 'b')))
            assert.deepStrictEqual(tree(path.join(d1, 'a')), FOREIGN)

            let d2 = dir()
            put(d2, OLDDIR)
            let sw2 = at(() => {}, isCommit, () => mkForeignFile(path.join(d2, 'b')))
            let r2 = fsRenameFolderSafe(path.join(d2, 'a'), path.join(d2, 'b'), { onTrace: sw2.onTrace })
            assert.ok(sw2.info.done, 'the file was put at the commit attempt')
            assert.deepStrictEqual(r2, { error: MSG_EXISTS })
            assert.strictEqual(fs.readFileSync(path.join(d2, 'b'), 'utf8'), '他方之檔')
            assert.deepStrictEqual(tree(path.join(d2, 'a')), A_TREE)
        })

    })

    describe(`Windows真實占用: 子行程開著原資料夾內之檔`, function() {

        it(`(win32) should retry while a file inside the old folder is open and rename after release`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, OLDDIR)
            let h = await holdOpen(path.join(d, 'a', 'x.txt'), path.join(root, `flag${nCase}`))
            let ev = []
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), {
                retries: 14,
                onTrace: (e) => {
                    ev.push(e)
                    if (e.type === 'retry' && ev.filter((x) => x.type === 'retry').length === 1) {
                        h.release()
                    }
                },
            })
            await h.exited
            assert.ok(r.success, String(r.error))
            let rt = ev.find((e) => e.type === 'retry')
            assert.deepStrictEqual([rt.step, rt.code], ['commit', 'EPERM'])
            assert.deepStrictEqual(fs.readdirSync(d), ['b'])
        })

        it(`(win32) should give up while the file stays open and keep the old folder`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, OLDDIR)
            let h = await holdOpen(path.join(d, 'a', 'x.txt'), path.join(root, `flag${nCase}`))
            let r = fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { retries: 1 })
            h.release()
            await h.exited
            assert.strictEqual(r.error.code, 'EPERM')
            assert.deepStrictEqual(tree(path.join(d, 'a')), A_TREE)
            assert.ok(!fs.existsSync(path.join(d, 'b')))
        })

    })

    //第1369項⓪-4②: 目標資料夾為Windows保留裝置名者, 由目標名衍生之備份名加前綴'_'(不建保留名之實體項目: 邏輯路徑之保留名段對應到加'__dev__'前綴之實體名)
    describe(`opt.backupName與保留裝置名之目標資料夾`, function() {

        let toPhys = (p) => (typeof p === 'string' ? p.replace(/(^|[\\/])(prn)(?=$|[.\\/])/gi, '$1__dev__$2') : p)
        let toLogic = (s) => s.replaceAll('__dev__', '')
        let devFs = (over = {}) => {
            let one = (name) => (p, ...args) => fs[name](toPhys(p), ...args)
            let real = (p, ...args) => toLogic(fs.realpathSync.native(toPhys(p), ...args))
            real.native = real
            return {
                statSync: one('statSync'),
                lstatSync: one('lstatSync'),
                mkdirSync: one('mkdirSync'),
                unlinkSync: one('unlinkSync'),
                rmSync: one('rmSync'),
                rmdirSync: one('rmdirSync'),
                realpathSync: real,
                renameSync: (a, b) => fs.renameSync(toPhys(a), toPhys(b)),
                readdirSync: (p, o) => fs.readdirSync(toPhys(p), o).map((e) => (typeof e === 'string' ? toLogic(e) : Object.assign(e, { name: toLogic(e.name) }))),
                ...over,
            }
        }

        it(`should replace the folder target prn.d with a backup name derived from it, prefixed with '_', keeping it in leftovers when it cannot be removed`, function() {
            let d = dir()
            put(d, { 'a/x.txt': 'X', [`${toPhys('prn.d')}/old.txt`]: 'O' })
            let rmFail = () => {
                throw Object.assign(new Error('EIO'), { code: 'EIO' })
            }
            let r = fsRenameFolderSafeCore(path.join(d, 'a'), path.join(d, 'prn.d'), { fs: devFs({ rmSync: rmFail }), path, overwrite: true, retries: 0, backupName: (fp) => path.basename(fp) + '.bak' })
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'prn.d'), String(r.error))
            assert.strictEqual(r.leftovers[0].fp, path.join(d, '_prn.d.bak'))
            assert.deepStrictEqual(tree(path.join(d, '_prn.d.bak')), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, toPhys('prn.d'))), ['f x.txt=X'])
        })

        it(`should refuse the folder target prn (a reserved name without an extension), without calling opt.backupName or changing anything (R-FS-WINNAME-01)`, function() {
            let d = dir()
            put(d, { 'a/x.txt': 'X', [`${toPhys('prn')}/old.txt`]: 'O' })
            let old = tree(d)
            let n = 0
            let r = fsRenameFolderSafeCore(path.join(d, 'a'), path.join(d, 'prn'), { fs: devFs(), path: path.win32, overwrite: true, retries: 0, backupName: () => `n${n++}` })
            assert.deepStrictEqual([r, n, tree(d)], [{ error: 'invalid fdNew: must not contain a name that is reserved on Windows or ends with a dot or space' }, 0, old])
        })

        it(`should keep rejecting a reserved backup name for a non-reserved folder target`, function() {
            let d = dir()
            put(d, { 'a/x.txt': 'X', 'b/old.txt': 'O' })
            let r = core(path.join(d, 'a'), path.join(d, 'b'), { overwrite: true, retries: 0, backupName: () => 'prn' })
            assert.deepStrictEqual(r, { error: 'invalid opt.backupName: must return a file name' })
        })

    })

})
