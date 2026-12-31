import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsRenameFileSafe from '../src/fsRenameFileSafe.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, tree, holdOpen, holdLocked, mkErr, thrower, mkRig, evOf } from './tools/fsSafeKit.mjs'
import { collectUnhandled } from './tools/callbackKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: src/fsRenameFileSafeCore.mjs、src/fsRenameFileSafe.mjs之JSDoc; 規則帳本R-FS-SAFE-01(sgud/rule/rulebook_fssafe.md), 並沿用R-FS-ATOMIC-01規則1、2、R-FS-HARDLINK-01(改名只取代目錄項)、R-FS-ERRMSG-01
describe(`fsRenameFileSafe`, function() {

    this.timeout(60000)
    let NAME = 'renameFile'
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    let rd = (fp) => fs.readFileSync(fp, 'utf8')
    let core = (a, b, o = {}) => fsRenameFileSafeCore(a, b, { fs, path, ...o })

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    describe(`正常路徑與目標已存在之選項`, function() {

        it(`should rename to a missing target and create missing parent folders (規格: 成功回'done: <fpNew>')`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let fpNew = path.join(d, 'x', 'y', 'b.txt')
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), fpNew)
            assert.deepStrictEqual(r, { success: 'done: ' + fpNew })
            assert.deepStrictEqual(tree(d), ['d x', 'd x/y', 'f x/y/b.txt=A'])
        })

        it(`should give the same tree and success text as fsRenameFileCore for a missing target (新舊對拍)`, function() {
            let d1 = dir()
            let d2 = dir()
            for (let d of [d1, d2]) {
                put(d, { 'a.txt': 'A中文', 'k.txt': 'k' })
            }
            let r1 = fsRenameFileSafe(path.join(d1, 'a.txt'), path.join(d1, 'n', 'b.txt'))
            let r2 = fsRenameFileCore(path.join(d2, 'a.txt'), path.join(d2, 'n', 'b.txt'), { fs })
            assert.strictEqual(r1.success.replace(d1, '<d>'), r2.success.replace(d2, '<d>'))
            assert.deepStrictEqual(tree(d1), tree(d2))
        })

        it(`should reject an existing target unless overwrite is the primitive true (規格: 同fsRenameFile; K5)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let before = tree(d)
            for (let ow of [undefined, false, 'true', 1, new Boolean(true), {}]) { // eslint-disable-line no-new-wrappers
                let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: ow })
                assert.deepStrictEqual(r, { error: stateErr('invalid fpNew: must not already exist', 'EEXIST') }, `overwrite=${String(ow)}`)
            }
            assert.deepStrictEqual(tree(d), before)
        })

        it(`should replace an existing file when overwrite is true (規格: opt.overwrite為true時以rename取代)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true })
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'b.txt') })
            assert.deepStrictEqual(tree(d), ['f b.txt=A'])
        })

        it(`should replace a hard-linked target by name and keep the other hard link (R-FS-HARDLINK-01)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'victim.txt': 'V' })
            fs.linkSync(path.join(d, 'victim.txt'), path.join(d, 'b.txt'))
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true })
            assert.ok(r.success)
            assert.deepStrictEqual(tree(d), ['f b.txt=A', 'f victim.txt=V'])
        })

        it(`should reject overwriting the same file: same string or a hard link of fpOld (各平台之rename結果不同)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A' })
            fs.linkSync(path.join(d, 'a.txt'), path.join(d, 'h.txt'))
            for (let t of ['a.txt', 'h.txt']) {
                let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, t), { overwrite: true })
                assert.deepStrictEqual(r, { error: stateErr('invalid fpNew: must not be the same file as fpOld', 'EINVAL') })
            }
            assert.deepStrictEqual(tree(d), ['f a.txt=A', 'f h.txt=A'])
        })

        it(`(win32) should rename the same entry written with other letter cases in place (同一目錄項之另一寫法, 全部格見fsRenameSameEntry.test.mjs)`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'A.TXT'), { overwrite: true })
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'A.TXT') })
            assert.deepStrictEqual(fs.readdirSync(d), ['A.TXT'])
        })

        it(`should reject a folder or junction target even with overwrite (規格: 'invalid fpNew: must be a file or not exist')`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'dd/k.txt': 'k', 'outside/keep.txt': 'o' })
            makeLink(path.join(d, 'outside'), path.join(d, 'j'))
            for (let [t, code] of [['dd', 'EISDIR'], ['j', 'EINVAL']]) { //資料夾、連結之代碼(R-FS-STATEERR-01)
                let ev = []
                let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, t), { overwrite: true, onTrace: (e) => ev.push(evOf(e)) })
                assert.deepStrictEqual(r, { error: stateErr('invalid fpNew: must be a file or not exist', code) })
                assert.deepStrictEqual(ev, ['done:false:prepare'])
            }
            assert.strictEqual(rd(path.join(d, 'a.txt')), 'A')
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=o'])
            assert.ok(fs.lstatSync(path.join(d, 'j')).isSymbolicLink())
        })

        it(`should reject an old path that is not a regular file (同fsRenameFileCore之訊息)`, function() {
            let d = dir()
            put(d, { 'sd/a.txt': 'a' })
            makeLink(path.join(d, 'sd'), path.join(d, 'j'))
            for (let [s, code] of [['nope.txt', 'ENOENT'], ['sd', 'EISDIR'], ['j', 'EINVAL']]) { //不存在、資料夾、連結之代碼(R-FS-STATEERR-01)
                assert.deepStrictEqual(fsRenameFileSafe(path.join(d, s), path.join(d, 'n.txt')), { error: stateErr('invalid fpOld: must be an existing file', code) })
            }
        })

    })

    describe(`占用類錯誤之重試(注入fs)`, function() {

        for (let code of ['EPERM', 'EBUSY', 'EACCES']) {
            it(`should retry rename on ${code} and succeed on the 4th attempt (50/100/150 ms)`, function() {
                let d = dir()
                put(d, { 'a.txt': 'A' })
                let rig = mkRig({ commit: { codes: [code, code, code] } })
                let r = core(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { fs: rig.fs, onTrace: rig.onTrace })
                assert.ok(r.success)
                assert.deepStrictEqual(rig.events.map(evOf), [
                    'attempt:commit:1', `retry:commit:2:50:${code}`, 'attempt:commit:2', `retry:commit:3:100:${code}`, 'attempt:commit:3', `retry:commit:4:150:${code}`, 'attempt:commit:4', 'done:true:renamed',
                ])
                assert.deepStrictEqual(tree(d), ['f b.txt=A'])
            })
        }

        it(`should give up after retries+1 attempts and leave the name unchanged when there is no target to move aside (規格: 用盡即回error)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let rig = mkRig({ commit: { always: 'EPERM' } })
            let r = core(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 1, overwrite: true })
            assert.strictEqual(r.error.message, 'operation failed (code EPERM)')
            assert.strictEqual(rig.events.filter((e) => e.type === 'attempt').length, 2)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
            assert.deepStrictEqual(tree(d), ['f a.txt=A'])
        })

        //第1342項①: 覆蓋改名重試用盡且為占用類者, 開啟退路(opt.useBackupFallback)者目標移開再就位; 就位失敗即還原
        it(`should move the target aside after the retries and restore it when the commit keeps failing, keeping both files`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let rig = mkRig({ commit: { always: 'EPERM' } })
            let r = core(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 1, overwrite: true, useBackupFallback: true })
            assert.strictEqual(r.error.message, 'operation failed (code EPERM)')
            assert.strictEqual(r.leftovers, undefined)
            assert.deepStrictEqual(rig.events.map(evOf), [
                'attempt:commit:1', 'retry:commit:2:50:EPERM', 'attempt:commit:2',
                'attempt:backup:1',
                'attempt:commit:1', 'retry:commit:2:50:EPERM', 'attempt:commit:2',
                'attempt:restore:1',
                'done:false:rename',
            ])
            assert.deepStrictEqual(tree(d), ['f a.txt=A', 'f b.txt=B'])
        })

        it(`should stop immediately on EXDEV and other non-busy codes (規格: 不退回複製加刪除)`, function() {
            for (let bad of [mkErr('EXDEV'), mkErr('ENOENT'), new Error('nocode')]) {
                let d = dir()
                put(d, { 'a.txt': 'A' })
                let ev = []
                let r = core(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { fs: { ...fs, renameSync: thrower(bad) }, onTrace: (e) => ev.push(e) })
                assert.ok(r.error)
                assert.strictEqual(ev.filter((e) => e.type === 'attempt').length, 1)
                assert.deepStrictEqual(tree(d), ['f a.txt=A'])
            }
        })

        it(`should warn once for unexpected retries, overwrite and useBackupFallback when debug is true (K3、K9)`, function() {
            getOptReader.resetWarned()
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let logs = []
            fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { retries: -1, overwrite: 'yes', useBackupFallback: 'yes', debug: true, funLog: (msg) => logs.push(msg) })
            assert.deepStrictEqual(logs, [
                '[wsemi fsRenameFileSafe] invalid opt.retries: must be a non-negative integer, using default 3',
                '[wsemi fsRenameFileSafe] invalid opt.overwrite: must be a boolean, using default false',
                '[wsemi fsRenameFileSafe] invalid opt.useBackupFallback: must be a boolean, using default false',
            ])
            getOptReader.resetWarned()
        })

        it(`should not throw for an unreadable opt: the Core gets no opt.fs (dependency invalid, nothing touched), the public function takes every key as not given and renames (V4丙, 774b)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let p = Proxy.revocable({}, {})
            p.revoke()
            let rc = fsRenameFileSafeCore(path.join(d, 'a.txt'), path.join(d, 'b.txt'), p.proxy)
            assert.ok(/^invalid opt\.fs: must be an object providing /.test(rc.error), 'Core: opt.fs not readable')
            assert.deepStrictEqual(tree(d), ['f a.txt=A'])
            assert.deepStrictEqual(fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), p.proxy), { success: 'done: ' + path.join(d, 'b.txt') })
            assert.deepStrictEqual(tree(d), ['f b.txt=A'])
        })

    })

    describe(`Windows真實占用: 子行程以openSync開著目標檔`, function() {

        it(`(win32) should retry while the target is open and replace it after the holder releases it`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let h = await holdOpen(path.join(d, 'b.txt'), path.join(root, `flag${nCase}`))
            let ev = []
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), {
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
            assert.ok(r.success)
            assert.strictEqual(ev.find((e) => e.type === 'retry').code, 'EPERM')
            assert.deepStrictEqual(tree(d), ['f b.txt=A'])
        })

        //未開啟退路(預設, 同1.9.116): 目標被一般方式開著者重試用盡即回error, 目標全程存在, 兩檔不動
        it(`(win32) should return the error and keep both files while the target stays open in the normal shared way, without opt.useBackupFallback (same as 1.9.116)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let h = await holdOpen(path.join(d, 'b.txt'), path.join(root, `flag${nCase}`))
            let ev = []
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true, retries: 1, onTrace: (e) => ev.push(evOf(e)) })
            let t = tree(d)
            h.release()
            await h.exited
            assert.strictEqual(r.error.code, 'EPERM')
            assert.strictEqual(r.leftovers, undefined)
            assert.deepStrictEqual(t, ['f a.txt=A', 'f b.txt=B'])
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'retry:commit:2:50:EPERM', 'attempt:commit:2', 'done:false:rename'])
        })

        it(`(win32) should return the error and keep both files for a read-only target without opt.useBackupFallback (same as 1.9.116)`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            fs.chmodSync(path.join(d, 'b.txt'), 0o444)
            let ev = []
            let r = null
            let t = null
            try {
                r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true, retries: 1, onTrace: (e) => ev.push(evOf(e)) })
                t = tree(d)
            }
            finally {
                for (let n of fs.readdirSync(d)) {
                    fs.chmodSync(path.join(d, n), 0o666)
                }
            }
            assert.strictEqual(r.error.code, 'EPERM')
            assert.strictEqual(r.leftovers, undefined)
            assert.deepStrictEqual(t, ['f a.txt=A', 'f b.txt=B'])
            assert.strictEqual(ev.at(-1), 'done:false:rename')
        })

        //第1342項①: 一般開檔(共用刪除)之目標覆蓋改名回EPERM而重試無用, 開啟退路者移開再就位可成功
        it(`(win32) should replace a target that stays open in the normal shared way by moving it aside`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let h = await holdOpen(path.join(d, 'b.txt'), path.join(root, `flag${nCase}`))
            let ev = []
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true, useBackupFallback: true, retries: 1, onTrace: (e) => ev.push(evOf(e)) })
            let t = tree(d)
            h.release()
            await h.exited
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'b.txt') })
            assert.deepStrictEqual(t, ['f b.txt=A'])
            assert.deepStrictEqual(ev.slice(-3), ['attempt:commit:1', 'attempt:cleanup:1', 'done:true:replaced'])
            assert.ok(ev.includes('attempt:backup:1'))
        })

        it(`(win32) should replace a read-only target by moving it aside`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            fs.chmodSync(path.join(d, 'b.txt'), 0o444)
            let r = null
            try {
                r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true, useBackupFallback: true, retries: 1 })
            }
            finally {
                for (let n of fs.readdirSync(d)) {
                    fs.chmodSync(path.join(d, n), 0o666)
                }
            }
            assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, 'b.txt') })
            assert.deepStrictEqual(tree(d), ['f b.txt=A'])
        })

        //holdLocked不共用刪除: 移開亦不可行, 目標與原檔皆不動
        it(`(win32) should give up and keep both files while the target is held without delete sharing (backup fails)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let h = await holdLocked(path.join(d, 'b.txt'), root)
            let ev = []
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true, useBackupFallback: true, retries: 1, onTrace: (e) => ev.push(evOf(e)) })
            h.release()
            await h.exited
            assert.strictEqual(r.error.code, 'EBUSY')
            assert.strictEqual(ev.at(-1), 'done:false:backup')
            assert.deepStrictEqual(tree(d), ['f a.txt=A', 'f b.txt=B'])
        })

    })

    describe(`覆蓋改名之退路: 移開再就位(第1342項①, 注入fs)`, function() {

        //mkCase, 夾具: a.txt(原檔)、b.txt(既有目標)
        let mkCase = () => {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            return { d, a: path.join(d, 'a.txt'), b: path.join(d, 'b.txt') }
        }

        //held, 模擬「目標被占用」: 原檔直接改名蓋掉既有目標時拋code, 其餘改名照常(移開後目標不存在即可就位); hook可另攔指定之改名
        let held = (c, hook = null, code = 'EPERM') => ({
            ...fs,
            renameSync: (from, to) => {
                if (hook) {
                    hook(from, to)
                }
                if (from === c.a && to === c.b && fs.existsSync(c.b)) {
                    throw mkErr(code)
                }
                return fs.renameSync(from, to)
            },
        })

        let run = (c, fsx, o = {}) => {
            let ev = []
            let r = core(c.a, c.b, { fs: fsx, overwrite: true, useBackupFallback: true, retries: 1, onTrace: (e) => ev.push(evOf(e)), ...o })
            return { r, ev }
        }

        //規格(主控裁定, R-FS-SAFE-01規則7): 只有原始布林true開啟退路; 未給或其他值同1.9.116(重試用盡回error, 兩檔不動, 不移開)
        it(`should not take the fallback unless opt.useBackupFallback is the primitive true: same error and both files stay`, function() {
            for (let v of [undefined, null, false, 'true', 1, new Boolean(true), {}]) { // eslint-disable-line no-new-wrappers
                let c = mkCase()
                let { r, ev } = run(c, held(c), { useBackupFallback: v })
                assert.strictEqual(r.error.code, 'EPERM', String(v))
                assert.strictEqual(r.leftovers, undefined, String(v))
                assert.deepStrictEqual(ev, ['attempt:commit:1', 'retry:commit:2:50:EPERM', 'attempt:commit:2', 'done:false:rename'], String(v))
                assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'], String(v))
            }
        })

        for (let code of ['EPERM', 'EBUSY', 'EACCES']) {
            it(`should replace the target through the move-aside path when the direct rename keeps failing with ${code}`, function() {
                let c = mkCase()
                let { r, ev } = run(c, held(c, null, code))
                assert.deepStrictEqual(r, { success: 'done: ' + c.b })
                assert.deepStrictEqual(ev, [
                    'attempt:commit:1', `retry:commit:2:50:${code}`, 'attempt:commit:2',
                    'attempt:backup:1', 'attempt:commit:1', 'attempt:cleanup:1', 'done:true:replaced',
                ])
                assert.deepStrictEqual(tree(c.d), ['f b.txt=A'])
            })
        }

        it(`should not move the target aside for non-busy errors, without overwrite, or for a target that appeared after the check`, function() {
            let c = mkCase()
            let { r, ev } = run(c, held(c, null, 'EXDEV'))
            assert.strictEqual(r.error.code, 'EXDEV')
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'done:false:rename'])
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])

            let d = dir()
            put(d, { 'a.txt': 'A' })
            let fpB = path.join(d, 'b.txt')
            let fsx = {
                ...fs,
                renameSync: () => {
                    fs.writeFileSync(fpB, 'FOREIGN')
                    throw mkErr('EPERM')
                },
            }
            let ev2 = []
            let r2 = core(path.join(d, 'a.txt'), fpB, { fs: fsx, overwrite: true, useBackupFallback: true, retries: 0, onTrace: (e) => ev2.push(evOf(e)) })
            assert.strictEqual(r2.error.code, 'EPERM')
            assert.deepStrictEqual(ev2, ['attempt:commit:1', 'done:false:rename'])
            assert.deepStrictEqual(tree(d), ['f a.txt=A', 'f b.txt=FOREIGN'])
        })

        it(`should not move aside a target that became a folder after the check (rename over a folder also gives EPERM)`, function() {
            let c = mkCase()
            let fsx = {
                ...fs,
                renameSync: (from, to) => {
                    if (from === c.a && to === c.b) {
                        fs.unlinkSync(c.b)
                        fs.mkdirSync(c.b)
                        throw mkErr('EPERM')
                    }
                    return fs.renameSync(from, to)
                },
            }
            let { r, ev } = run(c, fsx, { retries: 0 })
            assert.strictEqual(r.error.code, 'EPERM')
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'done:false:rename'])
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'd b.txt'])
        })

        it(`should report the rename error and move nothing when the kind of the target cannot be read at the recheck before moving it aside`, function() {
            //規格(第1342項①): 退路移開前重判目標仍為一般檔案, 取不到狀態者照原錯誤回報(不移開)
            let c = mkCase()
            let failed = false
            let unread = true
            let fsx = {
                ...held(c, null),
                renameSync: (from, to) => {
                    if (from === c.a && to === c.b && !failed) {
                        failed = true
                        throw mkErr('EPERM')
                    }
                    return fs.renameSync(from, to)
                },
                lstatSync: (fp, o) => {
                    if (failed && unread && path.resolve(fp) === path.resolve(c.b)) {
                        unread = false
                        throw mkErr('EIO')
                    }
                    return fs.lstatSync(fp, o)
                },
            }
            let { r, ev } = run(c, fsx, { retries: 0 })
            assert.strictEqual(unread, false, 'the recheck read the target') //前提: 注入確實發生
            assert.strictEqual(r.error.code, 'EPERM')
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'done:false:rename'])
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
        })

        for (let [what, msg, code] of [['file', 'invalid fpNew: must not already exist', 'EEXIST'], ['folder', 'invalid fpNew: must be a file or not exist', 'EISDIR']]) {
            it(`should not commit onto a ${what} put at the target after it was moved aside: '${msg}', the ${what} is kept and the old target stays in leftovers`, function() {
                //規格(R-FS-SAFE-01規則10、15): 就位前重判目標, 其間出現之一般檔案回「不得已存在」、他種項目回種類訊息; 不移回蓋掉他方之項目
                let c = mkCase()
                let fsx = held(c, null)
                let base = fsx.renameSync
                fsx.renameSync = (from, to) => {
                    base(from, to)
                    if (from === c.b) {
                        if (what === 'file') {
                            fs.writeFileSync(c.b, 'FOREIGN')
                        }
                        else {
                            fs.mkdirSync(c.b)
                        }
                    }
                }
                let { r, ev } = run(c, fsx)
                assert.deepStrictEqual(r.error, stateErr(msg, code))
                assert.deepStrictEqual((r.leftovers || []).map((v) => v.error), [stateErr('not restored: the target already exists', 'EEXIST')])
                assert.strictEqual(rd(r.leftovers[0].fp), 'B') //舊目標留在移開位置
                assert.strictEqual(rd(c.a), 'A') //原檔未就位
                assert.strictEqual(fs.statSync(c.b).isDirectory(), what === 'folder')
                assert.strictEqual(ev.at(-1), 'done:false:restore')
            })
        }

        it(`失敗點: 移開失敗 should report the backup error and keep the target (nothing moved)`, function() {
            let c = mkCase()
            let fsx = held(c, (from) => {
                if (from === c.b) {
                    throw mkErr('EBUSY')
                }
            })
            let { r, ev } = run(c, fsx)
            assert.strictEqual(r.error.code, 'EBUSY')
            assert.strictEqual(r.leftovers, undefined)
            assert.strictEqual(ev.at(-1), 'done:false:backup')
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
        })

        it(`失敗點: 就位失敗 should restore the moved target and report the commit error`, function() {
            let c = mkCase()
            let fsx = held(c, (from, to) => {
                if (from === c.a && to === c.b && !fs.existsSync(c.b)) {
                    throw mkErr('EXDEV') //移開後之就位失敗
                }
            })
            let { r, ev } = run(c, fsx)
            assert.strictEqual(r.error.code, 'EXDEV')
            assert.strictEqual(r.leftovers, undefined)
            assert.strictEqual(ev.at(-1), 'done:false:rename')
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
        })

        it(`失敗點: 還原失敗 should keep the moved target at its temporary name and report it in leftovers`, function() {
            let c = mkCase()
            let fsx = held(c, (from, to) => {
                if (from === c.a && to === c.b && !fs.existsSync(c.b)) {
                    throw mkErr('EXDEV')
                }
                if (from !== c.a && to === c.b) {
                    throw mkErr('EIO') //移回失敗
                }
            })
            let { r, ev } = run(c, fsx)
            assert.strictEqual(r.error.code, 'EXDEV')
            assert.strictEqual(ev.at(-1), 'done:false:restore')
            assert.strictEqual(r.leftovers.length, 1)
            assert.strictEqual(r.leftovers[0].error.code, 'EIO')
            let fpBak = r.leftovers[0].fp
            assert.strictEqual(path.dirname(fpBak), c.d)
            assert.ok(/\.\d+-[0-9a-z]+-[0-9a-z]*\.tmp$/.test(fpBak))
            assert.strictEqual(rd(fpBak), 'B')
            assert.strictEqual(rd(c.a), 'A')
            assert.ok(!fs.existsSync(c.b))
        })

        it(`失敗點: 刪除移開者失敗 should succeed with the new content and report the moved target in leftovers`, function() {
            let c = mkCase()
            let fsx = {
                ...held(c),
                unlinkSync: () => {
                    throw mkErr('EIO')
                },
            }
            let { r, ev } = run(c, fsx)
            assert.strictEqual(r.success, 'done: ' + c.b)
            assert.strictEqual(ev.at(-1), 'done:true:replaced')
            assert.strictEqual(r.leftovers.length, 1)
            assert.strictEqual(r.leftovers[0].error.code, 'EIO')
            assert.strictEqual(rd(c.b), 'A')
            assert.strictEqual(rd(r.leftovers[0].fp), 'B')
            assert.ok(!fs.existsSync(c.a))
        })

        //replaceBy, 以另建之檔案改名蓋過fp: 兩檔曾同時存在故ino必不同(先刪除再新建者, Linux可取得同一ino而分不出已被換掉, R-FS-SAFE-01之已知限制)
        let replaceBy = (fp, txt) => {
            fs.writeFileSync(fp + '.other', txt)
            fs.renameSync(fp + '.other', fp)
        }

        it(`should not commit a source replaced by another file after the check, and restore the target`, function() {
            let c = mkCase()
            let fsx = held(c, (from) => {
                if (from === c.b) {
                    replaceBy(c.a, 'OTHER')
                }
            })
            let { r } = run(c, fsx)
            assert.deepStrictEqual(r.error, stateErr('not committed: the file was replaced by another entry', 'E_REPLACED'))
            assert.deepStrictEqual(tree(c.d), ['f a.txt=OTHER', 'f b.txt=B'])
        })

        it(`should not restore a moved target replaced by another file, keeping it in leftovers`, function() {
            let c = mkCase()
            let fsx = held(c, (from, to) => {
                if (from === c.a && to === c.b && !fs.existsSync(c.b)) {
                    for (let n of fs.readdirSync(c.d).filter((n) => n.endsWith('.tmp'))) {
                        replaceBy(path.join(c.d, n), 'OTHER')
                    }
                    throw mkErr('EXDEV')
                }
            })
            let { r } = run(c, fsx)
            assert.strictEqual(r.error.code, 'EXDEV')
            assert.strictEqual(r.leftovers.length, 1)
            assert.deepStrictEqual(r.leftovers[0].error, stateErr('not restored: the file was replaced by another entry', 'E_REPLACED'))
            assert.strictEqual(rd(r.leftovers[0].fp), 'OTHER')
            assert.ok(!fs.existsSync(c.b))
        })

        it(`should not restore over an entry created at the target while it was moved aside`, function() {
            let c = mkCase()
            let fsx = held(c, (from, to) => {
                if (from === c.a && to === c.b && !fs.existsSync(c.b)) {
                    fs.writeFileSync(c.b, 'FOREIGN')
                }
            })
            let { r } = run(c, fsx, { retries: 0 })
            assert.ok(r.error)
            assert.deepStrictEqual(r.leftovers[0].error, stateErr('not restored: the target already exists', 'EEXIST'))
            assert.strictEqual(rd(c.b), 'FOREIGN')
            assert.strictEqual(rd(r.leftovers[0].fp), 'B')
        })

        it(`should keep a foreign file that took the target name before the move aside (not deleted in cleanup)`, function() {
            let c = mkCase()
            let swapped = false
            let fsx = held(c, (from) => {
                if (from === c.b && !swapped) {
                    swapped = true
                    replaceBy(c.b, 'OTHER')
                }
            })
            let { r } = run(c, fsx)
            assert.strictEqual(r.success, 'done: ' + c.b)
            assert.deepStrictEqual(r.leftovers[0].error, stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED'))
            assert.strictEqual(rd(r.leftovers[0].fp), 'OTHER')
        })

        it(`should require unlinkSync (for deleting the moved target) only when overwrite and useBackupFallback are both true`, function() {
            let c = mkCase()
            let noUnlink = { statSync: fs.statSync, lstatSync: fs.lstatSync, mkdirSync: fs.mkdirSync, renameSync: fs.renameSync }
            let r = core(c.a, c.b, { fs: noUnlink, overwrite: true, useBackupFallback: true })
            assert.ok(/^invalid opt\.fs: must be an object providing .*unlinkSync/.test(r.error), r.error)
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
            let r2 = core(c.a, c.b, { fs: noUnlink, overwrite: true }) //退路未開啟: 同1.9.116不需unlinkSync
            assert.deepStrictEqual(r2, { success: 'done: ' + c.b })
            let r3 = core(c.b, path.join(c.d, 'c.txt'), { fs: noUnlink, useBackupFallback: true }) //未同意取代: 同不需unlinkSync
            assert.ok(r3.success)
        })

    })

    //檢查之值即使用之值: 目標之識別只在同一檔判定時取一次; 其後被換入之他方檔案不得於清除時當成移開之舊目標而刪除
    it(`should record the identity of the target once and keep a file swapped in right after that check`, function() {
        let d = dir()
        put(d, { 'a.txt': 'A', 'b.txt': 'B', 'f.txt': 'FOREIGN' })
        let a = path.join(d, 'a.txt')
        let b = path.join(d, 'b.txt')
        let swapped = false
        let failed = false
        let fsx = {
            ...fs,
            lstatSync: (p, o) => {
                let s = fs.lstatSync(p, o)
                if (!swapped && p === b && o && o.bigint) {
                    swapped = true
                    fs.renameSync(path.join(d, 'f.txt'), b)
                }
                return s
            },
            renameSync: (from, to) => {
                if (!failed && from === a && to === b) {
                    failed = true
                    throw mkErr('EPERM')
                }
                return fs.renameSync(from, to)
            },
        }
        let r = core(a, b, { fs: fsx, overwrite: true, useBackupFallback: true, retries: 0 })
        assert.strictEqual(r.success, 'done: ' + b)
        assert.strictEqual(rd(b), 'A')
        assert.ok(Array.isArray(r.leftovers), '換入之他方檔案應留於leftovers而非被刪除')
        assert.strictEqual(r.leftovers.length, 1)
        assert.deepStrictEqual(r.leftovers[0].error, stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED'))
        assert.strictEqual(rd(r.leftovers[0].fp), 'FOREIGN')
    })

    describe(`opt.backupName(第1342項②)`, function() {

        let mkCase = () => {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            return { d, a: path.join(d, 'a.txt'), b: path.join(d, 'b.txt') }
        }

        //heldKeep, 目標被占用(直接覆蓋拋EPERM)且移開者刪不掉(unlinkSync拋EIO): 移開者留在其備份名而可觀察
        let heldKeep = (c) => ({
            ...fs,
            renameSync: (from, to) => {
                if (from === c.a && to === c.b && fs.existsSync(c.b)) {
                    throw mkErr('EPERM')
                }
                return fs.renameSync(from, to)
            },
            unlinkSync: () => {
                throw mkErr('EIO')
            },
        })

        it(`should move the target aside to the name returned by opt.backupName in the folder of the target, calling it once with fpNew`, function() {
            let c = mkCase()
            let args = []
            let r = core(c.a, c.b, {
                fs: heldKeep(c),
                overwrite: true,
                useBackupFallback: true,
                retries: 0,
                backupName: (...a) => {
                    args.push(a)
                    return 'b.txt.bak'
                }
            })
            assert.deepStrictEqual(args, [[c.b]])
            assert.strictEqual(r.success, 'done: ' + c.b)
            assert.strictEqual(r.leftovers[0].fp, path.join(c.d, 'b.txt.bak'))
            assert.strictEqual(rd(path.join(c.d, 'b.txt.bak')), 'B')
            assert.strictEqual(rd(c.b), 'A')
        })

        it(`should call opt.backupName once even when the direct rename succeeds, and not when the target is missing or overwrite is not true`, function() {
            let c = mkCase()
            let n = 0
            let bn = () => {
                n++
                return 'b.bak'
            }
            assert.ok(fsRenameFileSafe(c.a, c.b, { overwrite: true, useBackupFallback: true, backupName: bn }).success)
            assert.strictEqual(n, 1)
            assert.deepStrictEqual(tree(c.d), ['f b.txt=A'])
            assert.ok(fsRenameFileSafe(c.b, path.join(c.d, 'c.txt'), { overwrite: true, useBackupFallback: true, backupName: bn }).success)
            assert.deepStrictEqual(fsRenameFileSafe(path.join(c.d, 'c.txt'), path.join(c.d, 'c2.txt'), { useBackupFallback: true, backupName: 'not a function' }), { success: 'done: ' + path.join(c.d, 'c2.txt') })
            put(c.d, { 'k.txt': 'K' })
            assert.deepStrictEqual(fsRenameFileSafe(path.join(c.d, 'k.txt'), path.join(c.d, 'c2.txt'), { useBackupFallback: true, backupName: bn }), { error: stateErr('invalid fpNew: must not already exist', 'EEXIST') })
            assert.strictEqual(n, 1)
        })

        //規格(主控裁定): 退路未開啟者opt.backupName不使用(不呼叫、不檢查, 給了非函數亦忽略, 同1.9.116)
        it(`should not call or check opt.backupName without opt.useBackupFallback`, function() {
            let c = mkCase()
            let n = 0
            let bn = () => {
                n++
                return 'b.bak'
            }
            assert.deepStrictEqual(fsRenameFileSafe(c.a, c.b, { overwrite: true, backupName: bn }), { success: 'done: ' + c.b })
            assert.strictEqual(n, 0)
            for (let v of ['not a function', 1, () => '..']) {
                let c2 = mkCase()
                assert.deepStrictEqual(fsRenameFileSafe(c2.a, c2.b, { overwrite: true, backupName: v }), { success: 'done: ' + c2.b }, String(v))
            }
        })

        it(`should reject an opt.backupName that is not a function, or an invalid or existing name, before changing anything`, function() {
            let c = mkCase()
            put(c.d, { 'other.txt': 'O' })
            let before = tree(c.d)
            let M_FUN = 'invalid opt.backupName: must be a function'
            let M_NAME = 'invalid opt.backupName: must return a file name'
            let M_TAKEN = stateErr('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST')
            for (let [bn, msg] of [
                ['b.bak', M_FUN], [1, M_FUN], [{}, M_FUN],
                [() => 1, M_NAME], [() => undefined, M_NAME], [() => new String('x.bak'), M_NAME], // eslint-disable-line no-new-wrappers
                [() => '', M_NAME], [() => '..', M_NAME], [() => 'x/y', M_NAME], [() => 'x\\y', M_NAME], [() => 'a:b', M_NAME], [() => 'nul', M_NAME], [() => 'x.', M_NAME],
                [() => 'a.txt', M_TAKEN], [() => 'b.txt', M_TAKEN], [() => 'B.TXT', process.platform === 'win32' ? M_TAKEN : null], [() => 'other.txt', M_TAKEN],
            ]) {
                if (msg === null) {
                    continue
                }
                let r = fsRenameFileSafe(c.a, c.b, { overwrite: true, useBackupFallback: true, backupName: bn })
                assert.deepStrictEqual(r, { error: msg }, String(bn))
                assert.deepStrictEqual(tree(c.d), before, String(bn))
            }
            let getter = { overwrite: true, useBackupFallback: true }
            Object.defineProperty(getter, 'backupName', {
                enumerable: true,
                get: () => {
                    throw new Error('x')
                },
            })
            assert.deepStrictEqual(fsRenameFileSafe(c.a, c.b, getter), { error: M_FUN })
            assert.deepStrictEqual(tree(c.d), before)
        })

        it(`should return the error thrown by opt.backupName without changing anything, and treat null as not given`, function() {
            let c = mkCase()
            let err = new Error('boom')
            let r = fsRenameFileSafe(c.a, c.b, {
                overwrite: true,
                useBackupFallback: true,
                backupName: () => {
                    throw err
                }
            })
            assert.strictEqual(r.error, err)
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
            assert.deepStrictEqual(fsRenameFileSafe(c.a, c.b, { overwrite: true, useBackupFallback: true, backupName: null }), { success: 'done: ' + c.b })
        })

        it(`should reject a promise returned by opt.backupName and mark its rejection handled`, async function() {
            //R-CALLBACK-01規則4: 回傳值由本庫消費, 回傳之原生Promise被reject不得成為未處理之拒絕
            let c = mkCase()
            for (let bn of [async () => {
                throw new Error('async boom')
            }, () => Promise.reject(new Error('rejected'))]) {
                let { res, unhandled } = await collectUnhandled(() => fsRenameFileSafe(c.a, c.b, { overwrite: true, useBackupFallback: true, backupName: bn }))
                assert.deepStrictEqual(res, { error: 'invalid opt.backupName: must return a file name' })
                assert.deepStrictEqual(unhandled, [])
                assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
            }
        })

        it(`should not move the target onto a backup name taken after the check`, function() {
            let c = mkCase()
            let fsx = {
                ...heldKeep(c),
                renameSync: (from, to) => {
                    if (from === c.a && to === c.b && fs.existsSync(c.b)) {
                        fs.writeFileSync(path.join(c.d, 'b.bak'), 'FOREIGN')
                        throw mkErr('EPERM')
                    }
                    return fs.renameSync(from, to)
                },
            }
            let r = core(c.a, c.b, { fs: fsx, overwrite: true, useBackupFallback: true, retries: 0, backupName: () => 'b.bak' })
            assert.deepStrictEqual(r.error, stateErr('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST'))
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.bak=FOREIGN', 'f b.txt=B'])
        })

    })

    describe(`opt.backupName所命名之備份位置(分隔字元依注入之path.sep, 取不到者依執行平台)`, function() {

        //虛擬fs: 只有fpOld與fpNew兩個檔, 第1次rename(即直接改名)拋EPERM以走覆蓋退路; 記錄其後之rename, 不碰磁碟
        let vfs = (files) => {
            let m = new Map(files.map((f, i) => [f, BigInt(i + 1)]))
            let log = []
            let busy = true
            let st = (fp, o) => {
                if (!m.has(fp)) {
                    throw mkErr('ENOENT')
                }
                let big = !!(o && o.bigint)
                return { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false, dev: big ? 1n : 1, ino: big ? m.get(fp) : Number(m.get(fp)) }
            }
            return {
                log,
                fs: {
                    statSync: st,
                    lstatSync: st,
                    mkdirSync: () => {},
                    unlinkSync: (fp) => {
                        m.delete(fp)
                    },
                    renameSync: (a, b) => {
                        if (busy) {
                            busy = false
                            throw mkErr('EPERM')
                        }
                        log.push([a, b])
                        m.set(b, m.get(a))
                        m.delete(a)
                    },
                },
            }
        }

        let onPlatform = (platform, fn) => {
            let d = Object.getOwnPropertyDescriptor(process, 'platform')
            Object.defineProperty(process, 'platform', { ...d, value: platform })
            try {
                return fn()
            }
            finally {
                Object.defineProperty(process, 'platform', d)
            }
        }

        //[執行平台, 注入之path.sep(undefined為不提供), fpOld, fpNew, 預期之備份路徑]
        for (let [platform, sep, fpOld, fpNew, bak] of [
            ['win32', undefined, 'C:\\d\\a.txt', 'C:\\d\\b.txt', 'C:\\d\\bak'],
            ['win32', '\\', 'C:/d/a.txt', 'C:/d/b.txt', 'C:/d/bak'],
            ['win32', '\\', 'C:a.txt', 'C:b.txt', 'C:bak'],
            ['win32', '\\', '\\a.txt', '\\b.txt', '\\bak'],
            ['win32', '\\', 'a.txt', 'b.txt', 'bak'],
            ['linux', undefined, '/d/a.txt', '/d/x\\b.txt', '/d/bak'], //posix之反斜線為檔名字元
            ['win32', '/', '/d/a.txt', '/d/x\\b.txt', '/d/bak'], //注入之path.sep先於執行平台
            ['linux', '/', '/a.txt', '/b.txt', '/bak'],
        ]) {
            it(`should put the backup at ${JSON.stringify(bak)} beside ${JSON.stringify(fpNew)} (platform ${platform}, path.sep ${JSON.stringify(sep)})`, function() {
                let v = vfs([fpOld, fpNew])
                let r = onPlatform(platform, () => fsRenameFileSafeCore(fpOld, fpNew, { fs: v.fs, path: sep === undefined ? {} : { sep }, overwrite: true, useBackupFallback: true, retries: 0, backupName: () => 'bak' }))
                assert.deepStrictEqual(r, { success: 'done: ' + fpNew })
                assert.deepStrictEqual(v.log, [[fpNew, bak], [fpOld, fpNew]])
            })
        }

        it(`should take the last segment of the target by opt.path.sep: a backslash in a posix name is part of the name, so no '_' is added`, function() {
            let v = vfs(['/d/a.txt', '/d/x\\con.zip'])
            let r = fsRenameFileSafeCore('/d/a.txt', '/d/x\\con.zip', { fs: v.fs, path: { sep: '/' }, overwrite: true, useBackupFallback: true, retries: 0, backupName: () => 'con.zip.bak' })
            assert.deepStrictEqual(r, { error: 'invalid opt.backupName: must return a file name' })
            assert.deepStrictEqual(v.log, [])
        })

        it(`should check the backup name by the Windows rules even off Windows`, function() {
            let v = vfs(['/d/a.txt', '/d/b.txt'])
            let r = onPlatform('linux', () => fsRenameFileSafeCore('/d/a.txt', '/d/b.txt', { fs: v.fs, path: { sep: '/' }, overwrite: true, useBackupFallback: true, retries: 0, backupName: () => 'a:b' }))
            assert.deepStrictEqual(r, { error: 'invalid opt.backupName: must return a file name' })
            assert.deepStrictEqual(v.log, [])
        })

    })

    //第1369項⓪-4①: opt.backupFallbackCodes擴大覆蓋退路之錯誤碼(與預設之EPERM、EBUSY、EACCES聯集), 預設不變
    describe(`opt.backupFallbackCodes`, function() {

        let mkCase = () => {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            return { d, a: path.join(d, 'a.txt'), b: path.join(d, 'b.txt') }
        }

        //busy, 直接覆蓋(b存在時a改名為b)拋code之注入fs
        let busy = (c, code) => ({
            ...fs,
            renameSync: (from, to) => {
                if (from === c.a && to === c.b && fs.existsSync(c.b)) {
                    throw mkErr(code)
                }
                return fs.renameSync(from, to)
            },
        })

        let run = (code, o) => {
            let c = mkCase()
            let r = core(c.a, c.b, { fs: busy(c, code), overwrite: true, useBackupFallback: true, retries: 0, ...o })
            return { r, c, t: tree(c.d) }
        }

        it(`should not take the fallback for a code outside the default ones when not given (預設不變)`, function() {
            let { r, t } = run('EEXIST')
            assert.strictEqual(r.error.code, 'EEXIST')
            assert.deepStrictEqual(t, ['f a.txt=A', 'f b.txt=B'])
        })

        it(`should take the fallback for the listed codes in addition to the default busy codes`, function() {
            for (let code of ['EEXIST', 'UNKNOWN', 'EPERM', 'EBUSY', 'EACCES']) {
                let { r, c, t } = run(code, { backupFallbackCodes: ['EEXIST', 'UNKNOWN'] })
                assert.deepStrictEqual(r, { success: 'done: ' + c.b }, code)
                assert.deepStrictEqual(t, ['f b.txt=A'], code)
            }
        })

        it(`should not take the fallback for a code not listed, and ignore the list without opt.useBackupFallback`, function() {
            let a = run('EIO', { backupFallbackCodes: ['EEXIST'] })
            assert.strictEqual(a.r.error.code, 'EIO')
            assert.deepStrictEqual(a.t, ['f a.txt=A', 'f b.txt=B'])
            let b = run('EEXIST', { backupFallbackCodes: ['EEXIST'], useBackupFallback: false })
            assert.strictEqual(b.r.error.code, 'EEXIST')
            assert.deepStrictEqual(b.t, ['f a.txt=A', 'f b.txt=B'])
        })

        //R-FS-SAFE-01規則16: 清單內之非占用類錯誤碼不參與重試, 直接走覆蓋退路
        it(`should not retry a listed non-busy code: the backup fallback is taken after one rename attempt`, function() {
            let c = mkCase()
            let n = 0
            let fsx = {
                ...fs,
                renameSync: (from, to) => {
                    if (from === c.a && to === c.b && fs.existsSync(c.b)) {
                        n++
                        throw mkErr('EEXIST')
                    }
                    return fs.renameSync(from, to)
                },
            }
            let r = core(c.a, c.b, { fs: fsx, overwrite: true, useBackupFallback: true, retries: 3, backupFallbackCodes: ['EEXIST'] })
            assert.deepStrictEqual(r, { success: 'done: ' + c.b })
            assert.strictEqual(n, 1)
            assert.deepStrictEqual(tree(c.d), ['f b.txt=A'])
        })

        it(`should treat a value that is not an array of non-empty strings as not given, warning only when opt.debug is true`, function() {
            for (let v of ['EEXIST', 1, {}, ['EEXIST', 1], ['']]) {
                let a = run('EEXIST', { backupFallbackCodes: v })
                assert.strictEqual(a.r.error.code, 'EEXIST', JSON.stringify(v))
                assert.deepStrictEqual(a.t, ['f a.txt=A', 'f b.txt=B'], JSON.stringify(v))
            }
            //同一鍵每行程只警告一次, 逐值各自重設; 有效之陣列不警告
            let warned = (v) => {
                getOptReader.resetWarned()
                let ms = []
                run('EEXIST', { backupFallbackCodes: v, debug: true, funLog: (msg) => typeof msg === 'string' && msg.includes('backupFallbackCodes') && ms.push(msg) })
                getOptReader.resetWarned()
                return ms
            }
            let msg = '[wsemi fsRenameFileSafe] invalid opt.backupFallbackCodes: must be an array of non-empty strings, using default []'
            for (let v of ['EEXIST', ['EEXIST', 1], ['']]) {
                assert.deepStrictEqual(warned(v), [msg], JSON.stringify(v))
            }
            assert.deepStrictEqual(warned(['EEXIST']), [])
        })

        it(`should snapshot opt.useBackupFallback and opt.backupFallbackCodes at entry, before opt.debug is read`, function() {
            let c = mkCase()
            let o = { fs: busy(c, 'EEXIST'), path, overwrite: true, useBackupFallback: true, retries: 0, backupFallbackCodes: ['EEXIST'] }
            Object.defineProperty(o, 'debug', {
                enumerable: true,
                get: () => {
                    o.useBackupFallback = false
                    o.backupFallbackCodes = []
                    return false
                },
            })
            assert.deepStrictEqual(fsRenameFileSafeCore(c.a, c.b, o), { success: 'done: ' + c.b })
            assert.deepStrictEqual(tree(c.d), ['f b.txt=A'])
        })

        it(`should read the list once at entry: a change made during the call has no effect`, function() {
            let c = mkCase()
            let codes = []
            let r = core(c.a, c.b, { fs: busy(c, 'EEXIST'), overwrite: true, useBackupFallback: true, retries: 0, backupFallbackCodes: codes, onTrace: () => codes.push('EEXIST') })
            assert.strictEqual(r.error.code, 'EEXIST')
            assert.deepStrictEqual(tree(c.d), ['f a.txt=A', 'f b.txt=B'])
        })

    })

    //第1369項⓪-4②: 目標為Windows保留裝置名者, 由目標名衍生之備份名亦為保留名而使整個操作被拒; 改加前綴'_'
    //  本庫守則: 磁碟上不建保留裝置名之項目, 以注入之fs將邏輯路徑之保留名段對應到加'__dev__'前綴之實體名(回傳之realpath與readdir結果再還原)
    describe(`opt.backupName與保留裝置名之目標`, function() {

        let reDevSeg = /(^|[\\/])(con|prn|aux|nul|com\d|lpt\d)(?=$|[.\\/])/gi
        let toPhys = (p) => (typeof p === 'string' ? p.replace(reDevSeg, '$1__dev__$2') : p)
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

        let mkCase = (tar, files = {}) => {
            let d = dir()
            put(d, Object.fromEntries(Object.entries({ 'a.txt': 'A', [tar]: 'B', ...files }).map(([k, v]) => [toPhys(k), v])))
            return { d, a: path.join(d, 'a.txt'), b: path.join(d, tar) }
        }
        let list = (c) => fs.readdirSync(c.d).map(toLogic).sort()

        //kept, 直接覆蓋拋EPERM且移開者刪不掉: 移開者留在備份名而可由leftovers觀察
        let kept = (c) => {
            let fsx = devFs()
            fsx.renameSync = (from, to) => {
                if (from === c.a && to === c.b && fs.existsSync(toPhys(c.b))) {
                    throw mkErr('EPERM')
                }
                return fs.renameSync(toPhys(from), toPhys(to))
            }
            fsx.unlinkSync = () => {
                throw mkErr('EIO')
            }
            return fsx
        }

        let ren = (c, fsx, bn) => fsRenameFileSafeCore(c.a, c.b, { fs: fsx, path, overwrite: true, useBackupFallback: true, retries: 0, backupName: bn })
        let M_NAME = 'invalid opt.backupName: must return a file name'
        let M_TAKEN = stateErr('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST')

        for (let tar of ['con.zip', 'nul.zip', 'com1.zip', 'CON.tar.gz']) {
            it(`should replace the target ${tar} with a backup name derived from it, prefixed with '_'`, function() {
                let c = mkCase(tar)
                assert.deepStrictEqual(ren(c, devFs(), (fp) => path.basename(fp) + '.bak'), { success: 'done: ' + c.b })
                assert.deepStrictEqual(list(c), [tar])
                let c2 = mkCase(tar)
                let r = ren(c2, kept(c2), (fp) => path.basename(fp) + '.bak')
                assert.strictEqual(r.success, 'done: ' + c2.b)
                assert.strictEqual(r.leftovers[0].fp, path.join(c2.d, `_${tar}.bak`))
                assert.strictEqual(rd(path.join(c2.d, `_${tar}.bak`)), 'B')
                assert.strictEqual(rd(toPhys(c2.b)), 'A')
            })
        }

        it(`should refuse a target that is a reserved name without an extension, without calling opt.backupName or changing anything (R-FS-WINNAME-01)`, function() {
            for (let tar of ['aux', 'prn']) {
                let c = mkCase(tar)
                let n = 0
                let r = fsRenameFileSafeCore(c.a, c.b, { fs: devFs(), path: path.win32, overwrite: true, useBackupFallback: true, retries: 0, backupName: () => `n${n++}` })
                assert.deepStrictEqual([r, n, list(c)], [{ error: 'invalid fpNew: must not contain a name that is reserved on Windows or ends with a dot or space' }, 0, ['a.txt', tar].sort()])
            }
        })

        it(`should use a returned non-reserved name as is, and still reject other invalid or taken names`, function() {
            let c = mkCase('con.zip')
            let r = ren(c, kept(c), () => 'bak-con.zip')
            assert.strictEqual(r.leftovers[0].fp, path.join(c.d, 'bak-con.zip'))
            for (let [bn, msg] of [
                [() => 'con.zip', M_NAME], //目標本身之名稱: 照舊拒收(不因前綴而改移到別處)
                [() => 'CON.ZIP', M_NAME],
                [() => 'con.', M_NAME],
                [() => 'nul ', M_NAME],
                [() => 'con/x', M_NAME],
                [() => 'a.txt', M_TAKEN],
            ]) {
                let c2 = mkCase('con.zip')
                assert.deepStrictEqual(ren(c2, devFs(), bn), { error: msg }, String(bn))
                assert.deepStrictEqual(list(c2), ['a.txt', 'con.zip'], String(bn))
            }
            let c3 = mkCase('con.zip', { '_con.zip.bak': 'X' })
            assert.deepStrictEqual(ren(c3, devFs(), () => 'con.zip.bak'), { error: M_TAKEN })
            assert.deepStrictEqual(list(c3), ['_con.zip.bak', 'a.txt', 'con.zip'])
        })

        it(`should keep rejecting a reserved backup name when the target name is not reserved`, function() {
            let c = mkCase('b.txt')
            assert.deepStrictEqual(ren(c, devFs(), () => 'nul.bak'), { error: M_NAME })
            assert.deepStrictEqual(list(c), ['a.txt', 'b.txt'])
        })

    })

})
