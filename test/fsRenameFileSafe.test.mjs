import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsRenameFileSafe from '../src/fsRenameFileSafe.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, tree, holdOpen, mkErr, thrower, mkRig, evOf } from './tools/fsSafeKit.mjs'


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
                assert.deepStrictEqual(r, { error: 'invalid fpNew: must not already exist' }, `overwrite=${String(ow)}`)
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
                assert.deepStrictEqual(r, { error: 'invalid fpNew: must not be the same file as fpOld' })
            }
            assert.deepStrictEqual(tree(d), ['f a.txt=A', 'f h.txt=A'])
        })

        it(`(win32) should reject overwriting the same entry written with other letter cases`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'A.TXT'), { overwrite: true })
            assert.deepStrictEqual(r, { error: 'invalid fpNew: must not be the same file as fpOld' })
            assert.deepStrictEqual(fs.readdirSync(d), ['a.txt'])
        })

        it(`should reject a folder or junction target even with overwrite (規格: 'invalid fpNew: must be a file or not exist')`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'dd/k.txt': 'k', 'outside/keep.txt': 'o' })
            makeLink(path.join(d, 'outside'), path.join(d, 'j'))
            for (let t of ['dd', 'j']) {
                let ev = []
                let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, t), { overwrite: true, onTrace: (e) => ev.push(evOf(e)) })
                assert.deepStrictEqual(r, { error: 'invalid fpNew: must be a file or not exist' })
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
            for (let s of ['nope.txt', 'sd', 'j']) {
                assert.deepStrictEqual(fsRenameFileSafe(path.join(d, s), path.join(d, 'n.txt')), { error: 'invalid fpOld: must be an existing file' })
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

        it(`should give up after retries+1 attempts and leave both names unchanged (規格: 用盡即回error)`, function() {
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let rig = mkRig({ commit: { always: 'EPERM' } })
            let r = core(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 1, overwrite: true })
            assert.strictEqual(r.error.message, 'operation failed (code EPERM)')
            assert.strictEqual(rig.events.filter((e) => e.type === 'attempt').length, 2)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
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

        it(`should warn once for unexpected retries and overwrite when debug is true (K3、K9)`, function() {
            getOptReader.resetWarned()
            let d = dir()
            put(d, { 'a.txt': 'A' })
            let logs = []
            fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { retries: -1, overwrite: 'yes', debug: true, funLog: (msg) => logs.push(msg) })
            assert.deepStrictEqual(logs, [
                '[wsemi fsRenameFileSafe] invalid opt.retries: must be a non-negative integer, using default 3',
                '[wsemi fsRenameFileSafe] invalid opt.overwrite: must be a boolean, using default false',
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

        it(`(win32) should give up while the target stays open and keep both files`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 'a.txt': 'A', 'b.txt': 'B' })
            let h = await holdOpen(path.join(d, 'b.txt'), path.join(root, `flag${nCase}`))
            let r = fsRenameFileSafe(path.join(d, 'a.txt'), path.join(d, 'b.txt'), { overwrite: true, retries: 1 })
            h.release()
            await h.exited
            assert.strictEqual(r.error.code, 'EPERM')
            assert.deepStrictEqual(tree(d), ['f a.txt=A', 'f b.txt=B'])
        })

    })

})
