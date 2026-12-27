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
import { stateErr } from './tools/fsErrExpect.mjs'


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

    describe(`暫存資料夾與移開之舊目標之暫存名不得相同(R-FS-SAFE-01)`, function() {

        it(`should give the moved-aside old target a name different from the staging folder even when the name generator repeats itself`, function() {
            //同一次呼叫內兩個暫存名(暫存資料夾、移開之舊目標)以固定之時間戳與前兩次回同值之亂數重現撞名: 撞名者須另取
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rand = Math.random
            let now = Date.now
            let n = 0
            let r = null
            try {
                Date.now = () => 1700000000000
                Math.random = () => {
                    n++
                    return n <= 2 ? 0.5 : rand()
                }
                r = core(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true, retries: 0 })
            }
            finally {
                Date.now = now
                Math.random = rand
            }
            assert.ok(n >= 3, `name generator called ${n} times`) //前提: 兩名各取一次而撞名一次
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'tar') })
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(tmpsIn(d), [])
        })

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
                assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must not already exist', 'EEXIST') })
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
                assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must be a folder or not exist', 'ENOTDIR') }, t)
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
                assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL') }, `${s} -> ${t}`)
            }
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should reject a source containing a link before creating parents or the staging folder (R-FS-COPY-LINK-01規則1)`, function() {
            let d = dir()
            put(d, { ...SRC, 'outside/keep.txt': 'k' })
            makeLink(path.join(d, 'outside'), path.join(d, 'src', 'sub', 'j'))
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'p', 'tar'))
            assert.deepStrictEqual(r, { error: stateErr('invalid fpSrc: must not contain a link', 'EINVAL') })
            assert.ok(!fs.existsSync(path.join(d, 'p'))) //不先建上層
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should reject a source that is not a real folder (junction, file, missing)`, function() {
            let d = dir()
            put(d, { ...SRC, 'f.txt': 'F' })
            makeLink(path.join(d, 'src'), path.join(d, 'js'))
            for (let [s, code] of [['js', 'ENOTDIR'], ['f.txt', 'ENOTDIR'], ['nope', 'ENOENT']]) { //連結與檔案、不存在之代碼(R-FS-STATEERR-01)
                assert.deepStrictEqual(fsCopyFolderSafe(path.join(d, s), path.join(d, 'tar')), { error: stateErr('invalid fpSrc: must be an existing folder', code) })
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

        it(`should not delete through a staging name that became a junction before cleanup, and report it as replaced by another entry (清除只刪實體資料夾; 第805項③: 原為刪除之種類訊息)`, function() {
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
            assert.deepStrictEqual(r.leftovers[0].error, stateErr('not removed: the folder was replaced by another entry', 'E_REPLACED')) //JSDoc: 已被他方換成另一項目(…已非實體資料夾〔被換成連結(含junction)、檔案等〕)者不刪除而記入leftovers; 原為'invalid fd: must be a folder or not exist'(第805項③)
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

    describe(`清除前比對資料夾之識別(第793項: 暫存資料夾與移開之舊目標)`, function() {

        //規格: fsCopyFolderSafeCore之JSDoc「暫存資料夾於建立後、舊目標於移開後即以lstatSync({ bigint: true })記其dev與ino; 清除前(每次嘗試)重取比對: 已被他方換成另一項目者不刪除而記入leftovers…; 取不到識別者亦不刪除(fail-closed)」; R-FS-SAFE-01規則11
        let MSG_FOREIGN = stateErr('not removed: the folder was replaced by another entry', 'E_REPLACED')
        let MSG_NOID = stateErr('not removed: the folder identity is unavailable', 'E_NO_ID')
        let reTmpName = /\.\d+-[0-9a-z]+-[0-9a-z]*\.tmp$/
        let FOREIGN = ['d inner', 'f inner/keep.txt=他方', 'f keep.txt=F']

        //swapAt, 於第一個符合之事件時, 把暫存名(stage或移開之舊目標)改名移走, 並於原名建立他方之實體資料夾(內含檔與子夾); 回傳{ onTrace, info }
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

        //noIdFs, 對暫存名與所給之目標路徑(判定種類時記舊目標之識別)以lstatSync({ bigint: true })取識別時給無ino之結果(mode 'zero')或拋錯(mode 'throw'): 模擬不提供ino之檔案系統; 其餘照實體fs
        let noIdFs = (base, mode, tarPath = '') => {
            let cnt = { n: 0 }
            let lstatSync = (p, o) => {
                if (o && o.bigint && (reTmpName.test(String(p)) || String(p) === tarPath)) {
                    cnt.n++
                    if (mode === 'throw') {
                        throw mkErr('EIO')
                    }
                    let s = base.lstatSync(p, o)
                    return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n })
                }
                return base.lstatSync(p, o)
            }
            return { fs: { ...base, lstatSync }, cnt }
        }

        it(`should not remove a staging folder replaced by another real folder before its cleanup, and report it in leftovers (commit failed)`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig({ commit: { always: 'EIO' } })
            let sw = swapAt(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'cleanup')
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, retries: 0 })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup attempt') //前提: 注入確實發生
            assert.strictEqual(r.error.code, 'EIO') //主操作之錯誤不被遮蔽
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]]) //不刪除而回報(訊息不帶路徑)
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN) //他方之資料夾完整
            assert.deepStrictEqual(tree(sw.info.moved), SRC_TREE) //被移走之原暫存資料夾不受影響
            assert.ok(rig.events.map(evOf).includes('leftover:cleanup:E_REPLACED')) //事件之code即error之代碼(R-FS-STATEERR-01)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
            assert.ok(!fs.existsSync(path.join(d, 'tar')))
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        it(`should not remove a moved-aside old target replaced by another real folder before its cleanup; the new target stays in place (overwrite)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rig = mkRig()
            let sw = swapAt(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'cleanup')
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup attempt')
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'tar')) //新目標已就位, 結果為成功
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
            assert.deepStrictEqual(tree(sw.info.moved), ['f old.txt=O'])
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:true:replaced')
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        it(`should not remove an old target that was replaced by another real folder after its kind was checked and before it was moved aside (識別於判定種類時記錄)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rig = mkRig()
            let info = { swapped: false }
            let onTrace = (e) => {
                rig.onTrace(e)
                if (!info.swapped && e.type === 'attempt' && e.step === 'backup') { //判定之後(已複製至暫存資料夾)、移開之前
                    info.swapped = true
                    fs.renameSync(path.join(d, 'tar'), path.join(d, 'moved-away'))
                    put(path.join(d, 'tar'), { 'keep.txt': 'F', 'inner/keep.txt': '他方' })
                }
            }
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace, overwrite: true })
            assert.ok(info.swapped, 'the swap happened before the backup')
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'tar')) //新目標已就位
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_FOREIGN]) //被移開者(他方之資料夾)非判定時之目標: 不刪而回報
            assert.deepStrictEqual(tree(lo[0].fp), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'moved-away')), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            fs.rmSync(lo[0].fp, { recursive: true })
            fs.rmSync(path.join(d, 'moved-away'), { recursive: true })
        })

        it(`should compare the identity on every cleanup attempt: a staging folder replaced during the retry after a busy failure is not removed`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig({ commit: { always: 'EIO' }, cleanup: { codes: ['EBUSY'] } })
            let sw = swapAt(d, rig.onTrace, (e) => e.type === 'retry' && e.step === 'cleanup')
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, retries: 2 })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup retry')
            assert.ok(rig.events.map(evOf).includes('retry:cleanup:2:50:EBUSY')) //前提: 第1次嘗試以占用失敗
            assert.strictEqual(r.error.code, 'EIO')
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        for (let mode of ['zero', 'throw']) {
            it(`should not remove the staging folder or the moved-aside old target when their identity is unavailable (lstatSync bigint ${mode === 'zero' ? 'without ino' : 'throws'}; fail-closed)`, function() {

                //暫存資料夾: commit失敗後之清除
                let d1 = dir()
                put(d1, SRC)
                let n1 = noIdFs(fs, mode)
                let rig1 = mkRig({ commit: { always: 'EIO' } }, n1.fs)
                let r1 = core(path.join(d1, 'src'), path.join(d1, 'tar'), { fs: rig1.fs, onTrace: rig1.onTrace, retries: 0 })
                assert.strictEqual(r1.error.code, 'EIO')
                assert.deepStrictEqual((r1.leftovers || []).map((v) => v.error), [MSG_NOID])
                assert.deepStrictEqual(tree(r1.leftovers[0].fp), SRC_TREE) //暫存資料夾未刪除
                assert.ok(n1.cnt.n >= 1, 'the identity was requested') //前提: 確實取過識別(注入之fs有作用)
                fs.rmSync(r1.leftovers[0].fp, { recursive: true })

                //移開之舊目標: 取代成功後之清除
                let d2 = dir()
                put(d2, { ...SRC, 'tar/old.txt': 'O' })
                let n2 = noIdFs(fs, mode, path.join(d2, 'tar'))
                let rig2 = mkRig({}, n2.fs)
                let r2 = core(path.join(d2, 'src'), path.join(d2, 'tar'), { fs: rig2.fs, onTrace: rig2.onTrace, overwrite: true })
                assert.strictEqual(r2.success, 'done: ' + path.join(d2, 'tar'))
                assert.deepStrictEqual((r2.leftovers || []).map((v) => v.error), [MSG_NOID])
                assert.deepStrictEqual(tree(r2.leftovers[0].fp), ['f old.txt=O']) //舊目標未刪除
                assert.deepStrictEqual(tree(path.join(d2, 'tar')), SRC_TREE)
                fs.rmSync(r2.leftovers[0].fp, { recursive: true })
            })
        }

        it(`fsCopyFolderSafe (built-in fs): should not remove a moved-aside old target replaced by another real folder at its cleanup (接線)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let evs = []
            let sw = swapAt(d, (e) => evs.push(e), (e) => e.type === 'attempt' && e.step === 'cleanup')
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { overwrite: true, onTrace: sw.onTrace })
            assert.ok(sw.info.fp !== '', 'the swap happened at the cleanup attempt')
            assert.strictEqual(r.success, 'done: ' + path.join(d, 'tar'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
            assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
            assert.deepStrictEqual(tree(path.join(d, 'tar')), SRC_TREE)
            fs.rmSync(sw.info.fp, { recursive: true })
            fs.rmSync(sw.info.moved, { recursive: true })
        })

        describe(`就位與移回前亦比對識別(第802項②)`, function() {

            //規格: fsCopyFolderSafeCore之JSDoc「就位(commit)與移回(restore)亦於每次嘗試之rename前(該次attempt事件之後)重取比對: 暫存資料夾已被他方換掉者不就位而回傳error說明字串'not committed: the folder was replaced by another entry'(他方之項目不搬到目標, 其後之清除依上述比對不刪而記入leftovers); 移開之舊目標已被他方換掉者不移回而記入leftovers, 訊息'not restored: the folder was replaced by another entry'(目標維持不存在, error仍為commit之錯誤); 識別取不到者就位與移回時不比對」; R-FS-SAFE-01規則10
            let MSG_NOT_COMMITTED = stateErr('not committed: the folder was replaced by another entry', 'E_REPLACED')
            let MSG_NOT_RESTORED = stateErr('not restored: the folder was replaced by another entry', 'E_REPLACED')
            let renames = (rig, step) => rig.calls.filter((c) => c.method === 'renameSync' && c.step === step).length

            //swapOf, 同swapAt, 但依內容挑選暫存名: want為'stage'(暫存資料夾, 內有a.txt)或'bak'(移開之舊目標, 內有old.txt); 取代時兩者並存, 不能只取第一個暫存名
            let swapOf = (d, rigTrace, match, want) => {
                let info = { fp: '', moved: '' }
                let onTrace = (e) => {
                    rigTrace(e)
                    if (info.fp === '' && match(e)) {
                        let name = tmpsIn(d).find((n) => fs.existsSync(path.join(d, n, want === 'stage' ? 'a.txt' : 'old.txt')))
                        info.fp = path.join(d, name)
                        info.moved = path.join(d, 'moved-away')
                        fs.renameSync(info.fp, info.moved)
                        put(info.fp, { 'keep.txt': 'F', 'inner/keep.txt': '他方' })
                    }
                }
                return { onTrace, info }
            }

            it(`should not commit a staging folder replaced by another real folder at the commit attempt; the target is not created and the foreign folder is kept`, function() {
                let d = dir()
                put(d, SRC)
                let rig = mkRig()
                let sw = swapOf(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'commit', 'stage')
                let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace })
                assert.ok(sw.info.fp !== '', 'the swap happened at the commit attempt') //前提: 注入確實發生
                assert.deepStrictEqual(r.error, MSG_NOT_COMMITTED)
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]]) //他方之資料夾亦不被清除
                assert.ok(!fs.existsSync(path.join(d, 'tar')), 'the foreign folder is not moved to the target')
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                assert.deepStrictEqual(tree(sw.info.moved), SRC_TREE) //被移走之原暫存資料夾不受影響
                assert.strictEqual(renames(rig, 'commit'), 0) //未對他方之資料夾呼叫rename
                assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should compare the staging identity on every commit attempt: a staging folder replaced during the retry after a busy failure is not committed`, function() {
                let d = dir()
                put(d, SRC)
                let rig = mkRig({ commit: { codes: ['EBUSY'] } })
                let sw = swapOf(d, rig.onTrace, (e) => e.type === 'retry' && e.step === 'commit', 'stage')
                let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, retries: 2 })
                assert.ok(sw.info.fp !== '', 'the swap happened at the commit retry')
                assert.ok(rig.events.map(evOf).includes('retry:commit:2:50:EBUSY')) //前提: 第1次就位以占用失敗
                assert.deepStrictEqual(r.error, MSG_NOT_COMMITTED)
                assert.ok(!fs.existsSync(path.join(d, 'tar')))
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                assert.strictEqual(renames(rig, 'commit'), 1) //第2次嘗試比對不符而不呼叫rename
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should move the old target back when the staging folder was replaced at the commit (overwrite): the target keeps its old content`, function() {
                let d = dir()
                put(d, { ...SRC, 'tar/old.txt': 'O' })
                let rig = mkRig()
                let sw = swapOf(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'commit', 'stage')
                let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
                assert.ok(sw.info.fp !== '', 'the swap happened at the commit attempt')
                assert.deepStrictEqual(r.error, MSG_NOT_COMMITTED)
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
                assert.deepStrictEqual(tree(path.join(d, 'tar')), ['f old.txt=O']) //舊目標之識別相符而移回
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should not move back a moved-aside old target replaced by another real folder at the restore attempt; the staging folder is removed and the target stays missing`, function() {
                let d = dir()
                put(d, { ...SRC, 'tar/old.txt': 'O' })
                let rig = mkRig({ commit: { always: 'EIO' } })
                let sw = swapOf(d, rig.onTrace, (e) => e.type === 'attempt' && e.step === 'restore', 'bak')
                let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 0 })
                assert.ok(sw.info.fp !== '', 'the swap happened at the restore attempt')
                assert.strictEqual(r.error.code, 'EIO') //error仍為commit之錯誤
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_NOT_RESTORED]])
                assert.ok(!fs.existsSync(path.join(d, 'tar')), 'the foreign folder is not moved to the target')
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                assert.deepStrictEqual(tree(sw.info.moved), ['f old.txt=O'])
                assert.deepStrictEqual(tmpsIn(d), [path.basename(sw.info.fp)]) //本次之暫存資料夾已清除, 只留他方之資料夾
                assert.strictEqual(renames(rig, 'restore'), 0)
                assert.ok(rig.events.map(evOf).includes('leftover:restore:E_REPLACED'))
                assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should compare the old target identity on every restore attempt: replaced during the retry after a busy failure is not moved back`, function() {
                let d = dir()
                put(d, { ...SRC, 'tar/old.txt': 'O' })
                let rig = mkRig({ commit: { always: 'EIO' }, restore: { codes: ['EBUSY'] } })
                let sw = swapOf(d, rig.onTrace, (e) => e.type === 'retry' && e.step === 'restore', 'bak')
                let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 2 })
                assert.ok(sw.info.fp !== '', 'the swap happened at the restore retry')
                assert.ok(rig.events.map(evOf).includes('retry:restore:2:50:EBUSY'))
                assert.strictEqual(r.error.code, 'EIO')
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_NOT_RESTORED]])
                assert.ok(!fs.existsSync(path.join(d, 'tar')))
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                assert.strictEqual(renames(rig, 'restore'), 1)
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

            it(`should still commit and move back when the identity is unavailable (rename deletes nothing; fail-closed is only for removal)`, function() {
                //暫存資料夾之識別取不到: 照常就位
                let d1 = dir()
                put(d1, SRC)
                let n1 = noIdFs(fs, 'zero')
                let rig1 = mkRig({}, n1.fs)
                let r1 = core(path.join(d1, 'src'), path.join(d1, 'tar'), { fs: rig1.fs, onTrace: rig1.onTrace })
                assert.deepStrictEqual(r1, { success: 'done: ' + path.join(d1, 'tar') })
                assert.deepStrictEqual(tree(path.join(d1, 'tar')), SRC_TREE)
                assert.ok(n1.cnt.n >= 1, 'the identity was requested')

                //舊目標之識別取不到: commit失敗後照常移回(暫存資料夾之識別亦取不到而不刪, 記入leftovers)
                let d2 = dir()
                put(d2, { ...SRC, 'tar/old.txt': 'O' })
                let n2 = noIdFs(fs, 'zero', path.join(d2, 'tar'))
                let rig2 = mkRig({ commit: { always: 'EIO' } }, n2.fs)
                let r2 = core(path.join(d2, 'src'), path.join(d2, 'tar'), { fs: rig2.fs, onTrace: rig2.onTrace, overwrite: true, retries: 0 })
                assert.strictEqual(r2.error.code, 'EIO')
                assert.deepStrictEqual(tree(path.join(d2, 'tar')), ['f old.txt=O']) //已移回
                assert.strictEqual(renames(rig2, 'restore'), 1)
                assert.deepStrictEqual((r2.leftovers || []).map((v) => v.error), [MSG_NOID])
                fs.rmSync(r2.leftovers[0].fp, { recursive: true })
            })

            it(`fsCopyFolderSafe (built-in fs): should not commit a staging folder replaced by another real folder (接線)`, function() {
                let d = dir()
                put(d, SRC)
                let sw = swapOf(d, () => {}, (e) => e.type === 'attempt' && e.step === 'commit', 'stage')
                let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { onTrace: sw.onTrace })
                assert.ok(sw.info.fp !== '', 'the swap happened at the commit attempt')
                assert.deepStrictEqual(r.error, MSG_NOT_COMMITTED)
                assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[sw.info.fp, MSG_FOREIGN]])
                assert.ok(!fs.existsSync(path.join(d, 'tar')))
                assert.deepStrictEqual(tree(sw.info.fp), FOREIGN)
                fs.rmSync(sw.info.fp, { recursive: true })
                fs.rmSync(sw.info.moved, { recursive: true })
            })

        })

    })

    describe(`就位與移回前重判目標之種類、暫存資料夾被換成連結或檔案之訊息(第805項②③)`, function() {

        //規格: fsCopyFolderSafeCore之JSDoc「就位與移回亦於每次嘗試之rename前以lstatSync重判目標之種類(就位時先於識別之比對, 移回時後於之): 目標於入口檢查之後(含舊目標移開之後)被他方放入項目者不就位, error為入口檢查同一組說明字串(opt.overwrite非true或放入者為實體資料夾: 'invalid fpTar: must not already exist'…; opt.overwrite為true而放入者為檔案、連結或特殊項目: 'invalid fpTar: must be a folder or not exist'), 不重試…; 移回時目標已被他方放入項目者不移回(不蓋掉他方之項目)而記入leftovers, 訊息'not restored: the target already exists'」
        //  「清除前(每次嘗試)重取比對: 已被他方換成另一項目(dev或ino不同, 或已非實體資料夾〔被換成連結(含junction)、檔案等〕…)者不刪除而記入leftovers, 訊息'not removed: the folder was replaced by another entry'」; R-FS-SAFE-01規則8、10、11
        let MSG_NOT_COMMITTED = stateErr('not committed: the folder was replaced by another entry', 'E_REPLACED')
        let MSG_TAKEN = stateErr('not restored: the target already exists', 'EEXIST')
        let MSG_FOREIGN = stateErr('not removed: the folder was replaced by another entry', 'E_REPLACED')
        let MSG_EXISTS = stateErr('invalid fpTar: must not already exist', 'EEXIST')
        let MSG_KIND = stateErr('invalid fpTar: must be a folder or not exist', 'ENOTDIR')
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
        let stageOf = (d) => tmpsIn(d).find((n) => fs.existsSync(path.join(d, n, 'a.txt'))) //暫存資料夾(內有a.txt; 取代時與移開之舊目標並存)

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

        it(`②should not commit onto a file put at the target after the entry check (no overwrite): error 'must not already exist', the file is kept and the staging folder is removed`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => mkForeignFile(path.join(d, 'tar')))
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the file was put at the commit attempt') //前提: 注入確實發生
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔') //Windows之rename可把資料夾改名蓋掉既存之檔案: 不得發生
            assert.deepStrictEqual(tmpsIn(d), []) //本次之暫存資料夾已清除
            assert.strictEqual(renames(rig, 'commit'), 0)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
        })

        it(`②should not commit onto a real folder put at a missing target even with overwrite: error 'must not already exist' (not the target checked at entry)`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => mkForeignDir(path.join(d, 'tar')))
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.done, 'the folder was put at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.deepStrictEqual(tree(path.join(d, 'tar')), FOREIGN) //其他平台之rename可取代空資料夾: 不取代
            assert.deepStrictEqual(tmpsIn(d), [])
            assert.strictEqual(renames(rig, 'commit'), 0)
        })

        it(`②should not commit onto a file put after the old target was moved aside (overwrite), and not move the old target back over it: leftovers 'not restored: the target already exists'`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rig = mkRig()
            let sw = at(rig.onTrace, isCommit, () => mkForeignFile(path.join(d, 'tar'))) //backup之後
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true })
            assert.ok(sw.info.done, 'the file was put at the commit attempt')
            assert.deepStrictEqual(r.error, MSG_KIND)
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_TAKEN])
            assert.deepStrictEqual(tree(lo[0].fp), ['f old.txt=O']) //舊目標留在其暫存名, 不刪除
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔') //不被移回之舊目標蓋掉
            assert.deepStrictEqual(tmpsIn(d), [path.basename(lo[0].fp)]) //暫存資料夾已清除, 只留移開之舊目標
            assert.strictEqual(renames(rig, 'commit'), 0)
            assert.strictEqual(renames(rig, 'restore'), 0)
            assert.ok(rig.events.map(evOf).includes('leftover:restore:EEXIST'))
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
            fs.rmSync(lo[0].fp, { recursive: true })
        })

        it(`②should re-check the target on every commit attempt: a file put during the retry after a busy failure stops the commit without further retry`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig({ commit: { codes: ['EBUSY'] } })
            let sw = at(rig.onTrace, (e) => e.type === 'retry' && e.step === 'commit', () => mkForeignFile(path.join(d, 'tar')))
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, retries: 3 })
            assert.ok(sw.info.done, 'the file was put at the commit retry')
            assert.ok(rig.events.map(evOf).includes('retry:commit:2:50:EBUSY')) //前提: 第1次就位以占用失敗
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔')
            assert.strictEqual(renames(rig, 'commit'), 1) //第2次嘗試重判即失敗, 不呼叫rename
            assert.ok(!rig.events.map(evOf).includes('attempt:commit:3'), 'no retry after the kind failure')
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`②should not move the old target back over a file put at the target before the restore (commit failed otherwise)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rig = mkRig({ commit: { always: 'EIO' } })
            let sw = at(rig.onTrace, (e) => e.type === 'attempt' && e.step === 'restore', () => mkForeignFile(path.join(d, 'tar')))
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 0 })
            assert.ok(sw.info.done, 'the file was put at the restore attempt')
            assert.strictEqual(r.error.code, 'EIO') //error仍為commit之錯誤
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_TAKEN])
            assert.deepStrictEqual(tree(lo[0].fp), ['f old.txt=O'])
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔')
            assert.strictEqual(renames(rig, 'restore'), 0)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:restore')
            fs.rmSync(lo[0].fp, { recursive: true })
        })

        it(`②should not move the old target back onto a real folder put at the target before the restore (any entry, not only a file; other platforms can replace an empty folder)`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rig = mkRig({ commit: { always: 'EIO' } })
            let sw = at(rig.onTrace, (e) => e.type === 'attempt' && e.step === 'restore', () => mkForeignDir(path.join(d, 'tar')))
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 0 })
            assert.ok(sw.info.done, 'the folder was put at the restore attempt')
            assert.strictEqual(r.error.code, 'EIO')
            let lo = r.leftovers || []
            assert.deepStrictEqual(lo.map((v) => v.error), [MSG_TAKEN]) //原: Windows回EPERM而記'operation failed (code EPERM)'
            assert.deepStrictEqual(tree(lo[0].fp), ['f old.txt=O'])
            assert.deepStrictEqual(tree(path.join(d, 'tar')), FOREIGN)
            assert.strictEqual(renames(rig, 'restore'), 0)
            fs.rmSync(lo[0].fp, { recursive: true })
        })

        it(`②the target check comes before the staging identity at the commit: both failing gives the target message (the foreign folder at the staging name is kept)`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig()
            let info = { fp: '' }
            let sw = at(rig.onTrace, isCommit, () => {
                info.fp = path.join(d, stageOf(d))
                fs.renameSync(info.fp, path.join(d, 'moved-stage'))
                mkForeignDir(info.fp)
                mkForeignFile(path.join(d, 'tar'))
            })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'both changes happened at the commit attempt')
            assert.deepStrictEqual(r.error, MSG_EXISTS) //JSDoc: 就位時先於識別之比對
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.fp, MSG_FOREIGN]])
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔')
            assert.deepStrictEqual(tree(info.fp), FOREIGN)
            fs.rmSync(info.fp, { recursive: true })
            fs.rmSync(path.join(d, 'moved-stage'), { recursive: true })
        })

        it(`②the old target identity comes before the target check at the restore: both failing gives 'not restored: the folder was replaced by another entry'`, function() {
            let d = dir()
            put(d, { ...SRC, 'tar/old.txt': 'O' })
            let rig = mkRig({ commit: { always: 'EIO' } })
            let info = { fp: '' }
            let sw = at(rig.onTrace, (e) => e.type === 'attempt' && e.step === 'restore', () => {
                info.fp = path.join(d, tmpsIn(d).find((n) => fs.existsSync(path.join(d, n, 'old.txt'))))
                fs.renameSync(info.fp, path.join(d, 'moved-away'))
                mkForeignDir(info.fp)
                mkForeignFile(path.join(d, 'tar'))
            })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, overwrite: true, retries: 0 })
            assert.ok(sw.info.done, 'both changes happened at the restore attempt')
            assert.strictEqual(r.error.code, 'EIO')
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.fp, stateErr('not restored: the folder was replaced by another entry', 'E_REPLACED')]]) //JSDoc: 移回時後於識別之比對
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔')
            assert.deepStrictEqual(tree(info.fp), FOREIGN)
            fs.rmSync(info.fp, { recursive: true })
            fs.rmSync(path.join(d, 'moved-away'), { recursive: true })
        })

        it(`③should report a staging folder replaced by a junction at the commit attempt as 'replaced by another entry' in both error and leftovers (the junction is not committed)`, function() {
            let d = dir()
            put(d, { ...SRC, 'outside/keep.txt': 'k' })
            let rig = mkRig()
            let info = { fp: '' }
            let sw = at(rig.onTrace, isCommit, () => {
                info.fp = path.join(d, stageOf(d))
                fs.renameSync(info.fp, path.join(d, 'moved-stage'))
                makeLink(path.join(d, 'outside'), info.fp)
            })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r.error, MSG_NOT_COMMITTED)
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.fp, MSG_FOREIGN]]) //原為'invalid fd: must be a folder or not exist'(vws802注記N1)
            assert.ok(gone(path.join(d, 'tar')), 'the junction is not moved to the target')
            assert.ok(fs.lstatSync(info.fp).isSymbolicLink())
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
            assert.deepStrictEqual(tree(path.join(d, 'moved-stage')), SRC_TREE)
            fs.rmdirSync(info.fp)
            fs.rmSync(path.join(d, 'moved-stage'), { recursive: true })
        })

        it(`③should report a staging folder replaced by a file before its cleanup as 'replaced by another entry' (the file is kept)`, function() {
            let d = dir()
            put(d, SRC)
            let rig = mkRig({ commit: { always: 'EIO' } })
            let info = { fp: '' }
            let sw = at(rig.onTrace, (e) => e.type === 'attempt' && e.step === 'cleanup', () => {
                info.fp = path.join(d, stageOf(d))
                fs.renameSync(info.fp, path.join(d, 'moved-stage'))
                mkForeignFile(info.fp)
            })
            let r = core(path.join(d, 'src'), path.join(d, 'tar'), { fs: rig.fs, onTrace: sw.onTrace, retries: 0 })
            assert.ok(sw.info.done, 'the swap happened at the cleanup attempt')
            assert.strictEqual(r.error.code, 'EIO')
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.fp, MSG_FOREIGN]])
            assert.strictEqual(fs.readFileSync(info.fp, 'utf8'), '他方之檔')
            fs.rmSync(info.fp)
            fs.rmSync(path.join(d, 'moved-stage'), { recursive: true })
        })

        it(`fsCopyFolderSafe (built-in fs): should not commit onto a file put at the target after the entry check (接線)`, function() {
            let d = dir()
            put(d, SRC)
            let sw = at(() => {}, isCommit, () => mkForeignFile(path.join(d, 'tar')))
            let r = fsCopyFolderSafe(path.join(d, 'src'), path.join(d, 'tar'), { onTrace: sw.onTrace })
            assert.ok(sw.info.done, 'the file was put at the commit attempt')
            assert.deepStrictEqual(r, { error: MSG_EXISTS })
            assert.strictEqual(fs.readFileSync(path.join(d, 'tar'), 'utf8'), '他方之檔')
            assert.deepStrictEqual(tmpsIn(d), [])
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
