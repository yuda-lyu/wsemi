import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsCopyFolderSafe from '../src/fsCopyFolderSafe.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import { makeLink, makeMountLink } from './tools/linkSandbox.mjs'
import makeCapFs from './tools/capFs.mjs'
import { trimSep } from '../src/_fsSafe.mjs'
import { mkRoot, rmRoot, put, tree, tmpsIn, holdOpen, mkErr, mkRig, evOf } from './tools/fsSafeKit.mjs'


//規格: src/fsCopyFolderSafeCore.mjs、src/fsCopyFolderSafe.mjs之JSDoc; 規則帳本R-FS-SAFE-01(sgud/rule/rulebook_fssafe.md), 並沿用R-FS-OVERLAP-01、R-FS-COPY-LINK-01、R-FS-REALDIR-01、R-FS-ATOMIC-01規則1、2、R-FS-ERRMSG-01
describe(`fsCopyFolderSafe`, function() {

    this.timeout(60000)
    let NAME = 'copyFolder'
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    let core = (a, b, o = {}) => fsCopyFolderSafeCore(a, b, { fs: makeCapFs(), path, ...o }) //帶寫入上限之fs: 改壞之版本複製到自身時以失敗結束
    let SRC = { 'src/a.txt': 'A', 'src/sub/b.txt': 'B中文', 'src/empty': null }
    let SRC_TREE = ['f a.txt=A', 'd empty', 'd sub', 'f sub/b.txt=B中文']

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    describe(`正常路徑與目標已存在之選項`, function() {

        it(`should copy the whole tree (incl. empty folders) to a missing target with missing parents and leave no staging folder`, function() {
            let d = dir()
            put(d, SRC)
            let tar = path.join(d, 'x', 'y', 'tar')
            let ev = []
            let r = fsCopyFolderSafe(path.join(d, 'src'), tar, { onTrace: (e) => ev.push(evOf(e)) })
            assert.deepStrictEqual(r, { success: 'done: ' + tar })
            assert.deepStrictEqual(tree(tar), SRC_TREE)
            assert.deepStrictEqual(tmpsIn(path.dirname(tar)), [])
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'done:true:renamed'])
        })

        it(`should copy an empty source folder (staging folder created before copying)`, function() {
            let d = dir()
            put(d, { 'src': null })
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'))
            assert.ok(r.success)
            assert.deepStrictEqual(tree(path.join(d, 'tar')), [])
        })

        it(`should give the same tree as fsCopyFolderCore for a missing target (新舊對拍)`, function() {
            let d1 = dir()
            let d2 = dir()
            put(d1, SRC)
            put(d2, SRC)
            let r1 = fsCopyFolderSafe(path.join(d1, 'src'), path.join(d1, 'n', 'tar'))
            let r2 = fsCopyFolderCore(path.join(d2, 'src'), path.join(d2, 'n', 'tar'), { fs, path })
            assert.strictEqual(r1.success.replace(d1, '<d>'), r2.success.replace(d2, '<d>'))
            assert.deepStrictEqual(tree(path.join(d1, 'n', 'tar')), tree(path.join(d2, 'n', 'tar')))
            assert.deepStrictEqual(tree(path.join(d1, 'src')), tree(path.join(d2, 'src')))
        })

        it(`should treat a trailing separator of fpTar as the same folder (暫存資料夾不落在目標之內)`, function() {
            let d = dir()
            put(d, SRC)
            let tar = path.join(d, 'tar') + path.sep
            let r = fsCopyFolderSafe(path.join(d, 'src'), tar)
            assert.deepStrictEqual(r, { success: 'done: ' + tar })
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(fs.readdirSync(d).sort(), ['src', 'tar'])
            put(d, { 'tar/extra.txt': 'E' })
            let r2 = fsCopyFolderSafe(path.join(d, 'src'), tar, { overwrite: true }) //取代時亦同
            assert.deepStrictEqual(r2, { success: 'done: ' + tar })
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(fs.readdirSync(d).sort(), ['src', 'tar'])
        })

        it(`should reject an existing target unless overwrite is the primitive true, writing nothing (規格: 不合併)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let before = tree(d)
            for (let ow of [undefined, false, 'true', 1, new Boolean(true)]) { // eslint-disable-line no-new-wrappers
                let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: ow })
                assert.deepStrictEqual(r, { error: 'invalid fpTar: must not already exist' })
            }
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should replace an existing folder as a whole with overwrite: backup, commit, cleanup (規格: 舊目標多出之項目不保留)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O', 'tar/sub/b.txt': 'oldB' })
            let ev = []
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true, onTrace: (e) => ev.push(evOf(e)) })
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'tar') })
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(fs.readdirSync(d).sort(), ['src', 'tar']) //無暫存資料夾、無移開之舊目標
            assert.deepStrictEqual(ev, ['attempt:backup:1', 'attempt:commit:1', 'attempt:cleanup:1', 'done:true:replaced'])
        })

        it(`should reject a file, a junction or a mount-point junction as target even with overwrite, leaving the link target unchanged`, function() {
            let d = dir()
            put(d, { ...SRC, 'f.txt': 'F', 'outside/keep.txt': 'k' })
            makeLink(path.join(d, 'outside'), path.join(d, 'j'))
            let ts = ['f.txt', 'j']
            if (process.platform === 'win32') {
                assert.ok(makeMountLink(path.join(d, 'outside'), path.join(d, 'm')))
                ts.push('m')
            }
            for (let t of ts) {
                let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, t), { overwrite: true })
                assert.deepStrictEqual(r, { error: 'invalid fpTar: must be a folder or not exist' }, t)
            }
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should remove an old target containing a junction (and a mount-point junction on Windows) to an outside folder without entering it (cleanup經fsDeleteFolderCore)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O', 'outside/keep.txt': 'k' })
            makeLink(path.join(d, 'outside'), path.join(d, 'tar', 'j'))
            if (process.platform === 'win32') {
                assert.ok(makeMountLink(path.join(d, 'outside'), path.join(d, 'tar', 'm')))
            }
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true })
            assert.ok(r.success)
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k']) //連結之指向不變
        })

        it(`should not move aside or replace an existing target whose last segment is '.' or '..' (根、目前或上層資料夾)`, function() {
            let d = dir()
            put(d, { ...SRC, 'p/q/old.txt': 'O' })
            let before = tree(d)
            for (let t of [path.join(d, 'p', 'q') + path.sep + '..', path.join(d, 'p', 'q') + path.sep + '.']) { //不經path.join(會正規化掉'.'與'..')
                assert.deepStrictEqual(core(path.join(d, 'src'), t, { overwrite: true }), { error: 'invalid fpTar: must be a folder or not exist' }, t)
                assert.deepStrictEqual(core(path.join(d, 'src'), t), { error: 'invalid fpTar: must not already exist' }, t)
            }
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should strip only '/' as a trailing separator under posix path rules (posix之反斜線為合法之檔名字元)`, function() {
            assert.strictEqual(trimSep('a/b\\', path.posix), 'a/b\\')
            assert.strictEqual(trimSep('a/b//', path.posix), 'a/b')
            assert.strictEqual(trimSep('a\\b\\/', path.win32), 'a\\b')
            assert.strictEqual(trimSep('C:\\', path.win32), 'C:\\') //磁碟根原樣
            assert.strictEqual(trimSep('/', path.posix), '/')
        })

        it(`should replace an old target containing a read-only file (Windows之rmSync可刪唯讀檔, 實測)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/ro.txt': 'R' })
            fs.chmodSync(path.join(d, 'tar', 'ro.txt'), 0o444)
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true })
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'tar') }) //無leftovers
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(fs.readdirSync(d).sort(), ['src', 'tar'])
        })

        it(`should keep the other hard link of an old target file unchanged (硬連結只移除名稱)`, function() {
            let d = dir()
            put(d, { ...SRC, 'victim.txt': 'V' })
            fs.mkdirSync(path.join(d, 'tar'))
            fs.linkSync(path.join(d, 'victim.txt'), path.join(d, 'tar', 'a.txt'))
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true })
            assert.ok(r.success)
            assert.strictEqual(fs.readFileSync(path.join(d, 'victim.txt'), 'utf8'), 'V')
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar', 'a.txt'), 'utf8'), 'A')
        })

    })

    describe(`重疊與來源之連結(先於任何寫入)`, function() {

        it(`should reject the same folder, a target inside the source, a source inside the target and a junction to the source (R-FS-OVERLAP-01)`, function() {
            let d = dir()
            put(d, { ...SRC, 'outer/src2/a.txt': 'a' })
            makeLink(path.join(d, 'src'), path.join(d, 'js'))
            let pairs = [
                ['src', 'src', false], ['src', 'src/sub/new', false], ['outer/src2', 'outer', true], ['src', 'js', true], ['src', 'js/inner', false],
            ]
            if (process.platform === 'win32') {
                pairs.push(['src', 'SRC/new', false])
            }
            let before = tree(d)
            for (let [s, t, ow] of pairs) {
                let r = core(path.join(d, s), path.join(d, t), { overwrite: ow })
                assert.deepStrictEqual(r, { error: 'invalid fpTar: must not be the same as, inside, or contain fpSrc' }, `${s} -> ${t}`)
            }
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should reject a source containing a link before creating parents or the staging folder (R-FS-COPY-LINK-01規則1)`, function() {
            let d = dir()
            put(d, { ...SRC, 'outside/keep.txt': 'k' })
            makeLink(path.join(d, 'outside'), path.join(d, 'src', 'sub', 'j'))
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'p', 'tar'))
            assert.deepStrictEqual(r, { error: 'invalid fpSrc: must not contain a link' })
            assert.ok(!fs.existsSync(path.join(d, 'p'))) //不先建上層
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should reject a source that is not a real folder (junction, file, missing)`, function() {
            let d = dir()
            put(d, { ...SRC, 'f.txt': 'F' })
            makeLink(path.join(d, 'src'), path.join(d, 'js'))
            for (let s of ['js', 'f.txt', 'nope']) {
                assert.deepStrictEqual(fsCopyFolderSafe(path.join(d, s), path.join(d, 'tar')), { error: 'invalid fpSrc: must be an existing folder' })
            }
            assert.ok(!fs.existsSync(path.join(d, 'tar')))
        })

    })

    describe(`中途失敗之還原與清除(依觀察回調之步驟注入fs)`, function() {

        let setup = () => {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            return d
        }
        let OLD = ['f old.txt=O']

        it(`should keep the old target and remove the staging folder when copying a deep file fails (reason 'copy')`, function() {
            let d = setup()
            let rig = mkRig({ copyFail: { nth: 2, code: 'ENOSPC', partial: true } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true })
            assert.strictEqual(r.error.code, 'ENOSPC')
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:copy')
            assert.deepStrictEqual(tree(path.join(d, 'tar')), OLD)
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should keep the old target and remove the staging folder when backup stays busy (reason 'backup')`, function() {
            let d = setup()
            let rig = mkRig({ backup: { always: 'EPERM' } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 1 })
            assert.strictEqual(r.error.code, 'EPERM')
            assert.strictEqual(rig.events.filter((e) => e.type === 'attempt' && e.step === 'backup').length, 2)
            assert.ok(!rig.events.some((e) => e.step === 'commit'))
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:backup')
            assert.deepStrictEqual(tree(path.join(d, 'tar')), OLD)
            assert.deepStrictEqual(tmpsIn(d), [])
            assert.strictEqual(r.leftovers, undefined)
        })

        it(`should restore the old target when commit fails and remove the staging folder (reason 'rename')`, function() {
            let d = setup()
            let rig = mkRig({ commit: { always: 'EBUSY' } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 2 })
            assert.strictEqual(r.error.code, 'EBUSY')
            let steps = rig.events.filter((e) => e.type === 'attempt').map((e) => `${e.step}:${e.n}`)
            assert.deepStrictEqual(steps, ['backup:1', 'commit:1', 'commit:2', 'commit:3', 'restore:1', 'cleanup:1'])
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
            assert.deepStrictEqual(tree(path.join(d, 'tar')), OLD) //舊目標已移回
            assert.deepStrictEqual(tmpsIn(d), []) //暫存資料夾已清除
            assert.strictEqual(r.leftovers, undefined)
        })

        it(`should retry restore on busy codes and restore after it frees`, function() {
            let d = setup()
            let rig = mkRig({ commit: { always: 'EIO' }, restore: { codes: ['EBUSY'] } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true })
            assert.strictEqual(r.error.code, 'EIO') //回報commit之錯誤
            assert.ok(rig.events.map(evOf).includes('retry:restore:2:50:EBUSY'))
            assert.deepStrictEqual(tree(path.join(d, 'tar')), OLD)
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should leave the old content at its backup name and report leftovers when commit and restore both fail (reason 'restore')`, function() {
            let d = setup()
            let rig = mkRig({ commit: { always: 'EIO' }, restore: { always: 'EIO' } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true })
            assert.strictEqual(r.error.code, 'EIO')
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
            assert.ok(rig.events.map(evOf).includes('leftover:restore:EIO'))
            assert.strictEqual(r.leftovers.length, 1)
            let bak = r.leftovers[0].fp
            assert.strictEqual(r.leftovers[0].error.message, 'operation failed (code EIO)')
            assert.deepStrictEqual(tree(bak), OLD) //舊內容留在暫存名, 未被刪除
            assert.ok(!fs.existsSync(path.join(d, 'tar')))
            assert.deepStrictEqual(tmpsIn(d), [path.basename(bak)]) //暫存資料夾已清除, 只剩移開之舊目標
            fs.renameSync(bak, path.join(d, 'tar'))
        })

        it(`should succeed with leftovers when removing the old target stays busy (新目標已就位)`, function() {
            let d = setup()
            let rig = mkRig({ cleanup: { always: 'EBUSY' } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, overwrite: true, retries: 1 })
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'tar'))
            assert.strictEqual(r.leftovers.length, 1)
            assert.strictEqual(r.leftovers[0].error.code, 'EBUSY')
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(tree(r.leftovers[0].fp), OLD)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:true:replaced')
            fs.rmSync(r.leftovers[0].fp, { recursive: true })
        })

        it(`should report leftovers for a staging folder that can not be removed after a failed commit`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig({ commit: { always: 'EIO' }, cleanup: { always: 'EBUSY' } })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: rig.onTrace, retries: 0 })
            assert.strictEqual(r.error.code, 'EIO')
            assert.strictEqual(r.leftovers.length, 1)
            assert.deepStrictEqual(tree(r.leftovers[0].fp), SRC_TREE) //殘留者為暫存資料夾(新內容)
            assert.ok(!fs.existsSync(path.join(d, 'tar')))
            fs.rmSync(r.leftovers[0].fp, { recursive: true })
        })

        it(`should not delete through a staging name that became a junction before cleanup, and report it (清除只刪實體資料夾, 經fsDeleteFolderCore)`, function() {
            let d = dir()
            put(d, { ...SRC, 'outside/keep.txt': 'k' })
            let rig = mkRig({ commit: { always: 'EIO' } })
            let swapped = ''
            let onTrace = (e) => {
                rig.onTrace(e)
                if (e.type === 'attempt' && e.step === 'cleanup' && swapped === '') {
                    let stage = path.join(d, tmpsIn(d)[0])
                    swapped = stage
                    fs.renameSync(stage, path.join(d, 'moved-stage')) //他方於清除前把暫存名換成連結
                    makeLink(path.join(d, 'outside'), stage)
                }
            }
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace, retries: 0 })
            assert.strictEqual(r.error.code, 'EIO')
            assert.deepStrictEqual(r.leftovers.map((v) => v.fp), [swapped]) //不刪除而回報
            assert.strictEqual(r.leftovers[0].error, 'invalid fd: must be a folder or not exist')
            assert.ok(fs.lstatSync(swapped).isSymbolicLink())
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k']) //連結之指向不變
            fs.rmdirSync(swapped)
            fs.rmSync(path.join(d, 'moved-stage'), { recursive: true })
        })

        it(`should not remove a staging name it did not create (mkdir EEXIST)`, function() {
            let d = dir()
            put(d, SRC)
            let made = ''
            let mkdirForeign = (p, o) => {
                if (!o && /\.tmp$/.test(p)) {
                    made = p
                    fs.mkdirSync(p)
                    fs.writeFileSync(path.join(p, 'foreign.txt'), 'F')
                    throw mkErr('EEXIST') //他方已建立同名項目
                }
                return fs.mkdirSync(p, o)
            }
            let mfs = { ...makeCapFs(), mkdirSync: mkdirForeign }
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: mfs })
            assert.strictEqual(r.error.code, 'EEXIST')
            assert.deepStrictEqual(tree(made), ['f foreign.txt=F'])
            fs.rmSync(made, { recursive: true })
        })

    })

    describe(`Windows真實占用: 子行程開著舊目標內之檔`, function() {

        it(`(win32) should retry backup while a file inside the old target is open and replace it after release`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let h = await holdOpen(path.join(d, 'tar', 'old.txt'), path.join(root, `flag${nCase}`))
            let ev = []
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), {
                overwrite: true,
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
            assert.deepStrictEqual([rt.step, rt.code], ['backup', 'EPERM']) //實測: 內有開著之檔之資料夾改名回EPERM
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(fs.readdirSync(d).sort(), ['src', 'tar'])
        })

        it(`(win32) should give up while the file stays open, keep the old target and remove the staging folder`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let h = await holdOpen(path.join(d, 'tar', 'old.txt'), path.join(root, `flag${nCase}`))
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true, retries: 1 })
            h.release()
            await h.exited
            assert.strictEqual(r.error.code, 'EPERM')
            assert.deepStrictEqual(tree(path.join(d, 'tar')), ['f old.txt=O'])
            assert.deepStrictEqual(fs.readdirSync(d).sort(), ['src', 'tar'])
        })

    })

})
