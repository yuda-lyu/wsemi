import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import { makeLink, makeMountLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, tree, tmpsIn, holdOpen, mkRig, evOf } from './tools/fsSafeKit.mjs'
import { recFs } from './tools/fsDelSafeKit.mjs'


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
    let MSG_OVERLAP = 'invalid fdNew: must not be the same as, inside, or contain fdOld'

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
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, 'b'), { overwrite: ow }), { error: 'invalid fdNew: must not already exist' })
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
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, 'a'), path.join(d, t), { overwrite: true }), { error: 'invalid fdNew: must be a folder or not exist' }, t)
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
            for (let s of ['ja', 'f.txt', 'nope']) {
                assert.deepStrictEqual(fsRenameFolderSafe(path.join(d, s), path.join(d, 'b')), { error: 'invalid fdOld: must be an existing folder' })
            }
        })

    })

    describe(`受保護之目標路徑(R-FS-PROTECTED-01, ws765b)`, function() {

        it(`should reject a protected fdNew ('..', drive root, UNC share root, …) even with overwrite, before any rename (只記錄之替身)`, function() {
            //JSDoc: opt.overwrite為true時新路徑須為實體資料夾, 特殊項目回'invalid fdNew: must be a folder or not exist'; 受保護路徑不論存在與否歸特殊項目, 不得被移開或取代
            let forms = ['C:\\', 'C:', '\\\\localhost\\C$', '\\\\localhost\\C$\\', '//localhost/C$', '\\\\?\\C:\\', '\\', '/', 'C:\\w\\..', 'C:\\w\\q\\.']
            for (let p of forms) {
                let rec = recFs('dir')
                let r = fsRenameFolderSafeCore('D:\\w\\a', p, { fs: rec.fs, path: path.win32, overwrite: true }) //原資料夾在另一磁碟, 不與目標重疊(重疊之判定先於目標種類)
                assert.deepStrictEqual({ p, r, ops: rec.calls.map((c) => c[0]).filter((m) => ['renameSync', 'rmSync', 'rmdirSync', 'mkdirSync'].includes(m)) }, { p, r: { error: 'invalid fdNew: must be a folder or not exist' }, ops: [] })
            }
        })

    })

    describe(`重疊(先於任何寫入)`, function() {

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
                pairs.push(['outer/a', 'OUTER/A', true])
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

})
