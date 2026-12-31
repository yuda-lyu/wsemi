import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsCopyFileSafe from '../src/fsCopyFileSafe.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import chkFsResult from '../src/chkFsResult.mjs'
import { makeLink, rmLink, makeMountLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, tree, tmpsIn, holdOpen, mkErr, thrower, counted, mkRig, evOf } from './tools/fsSafeKit.mjs'
import { recFs, PROTECTED } from './tools/fsDelSafeKit.mjs'
import crypto from 'crypto'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: src/fsCopyFileSafeCore.mjs、src/fsCopyFileSafe.mjs之JSDoc; 規則帳本R-FS-SAFE-01(sgud/rule/rulebook_fssafe.md), 並沿用R-FS-ATOMIC-01規則1、2(上層建立、占用類重試)、R-FS-SAMEFILE-01規則6、R-FS-HARDLINK-01(改名只取代目錄項)、R-FS-ERRMSG-01
describe(`fsCopyFileSafe`, function() {

    this.timeout(60000)
    let NAME = 'copyFile'
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    let rd = (fp) => fs.readFileSync(fp, 'utf8')
    let core = (a, b, o = {}) => fsCopyFileSafeCore(a, b, { fs, path, ...o })

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    describe(`正常路徑`, function() {

        it(`should copy to a missing target, create missing parent folders and leave no temp file (規格: 上層資料夾不存在時自動建立; 成功回'done: <fpTar>')`, function() {
            let d = dir()
            put(d, { 's.txt': 'new' })
            let fpTar = path.join(d, 'x', 'y', 't.txt')
            let r = fsCopyFileSafe(path.join(d, 's.txt'), fpTar)
            assert.deepStrictEqual(r, { success: 'done: ' + fpTar }) //成功訊息同fsCopyFile
            assert.strictEqual(rd(fpTar), 'new')
            assert.deepStrictEqual(tmpsIn(path.dirname(fpTar)), []) //不留暫存檔
        })

        it(`should replace an existing file target with the full new content (規格: 既存之一般檔案被取代)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new-content', 't.txt': 'old' })
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 't.txt'))
            assert.strictEqual(r.success, 'done: ' + path.join(d, 't.txt'))
            assert.strictEqual(rd(path.join(d, 't.txt')), 'new-content')
            assert.strictEqual(rd(path.join(d, 's.txt')), 'new-content') //來源不變
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should give the same tree and success text as fsCopyFileCore for missing and existing targets (新舊對拍: 共同定義域內結果相同)`, function() {
            for (let pre of [null, 'old']) {
                let d1 = dir()
                let d2 = dir()
                for (let d of [d1, d2]) {
                    put(d, { 's.txt': 'abc\n中文' })
                    if (pre !== null) {
                        put(d, { 'sub/t.txt': pre })
                    }
                }
                let r1 = fsCopyFileSafe(path.join(d1, 's.txt'), path.join(d1, 'sub', 't.txt'))
                let r2 = fsCopyFileCore(path.join(d2, 's.txt'), path.join(d2, 'sub', 't.txt'), { fs, path })
                assert.strictEqual(r1.success.replace(d1, '<d>'), r2.success.replace(d2, '<d>'))
                assert.deepStrictEqual(tree(d1), tree(d2))
            }
        })

        it(`should copy a bare file name relative to the working folder (規格: 純檔名為本進程工作目錄, 不建上層)`, function() {
            let d = dir()
            put(d, { 's.txt': 'bare' })
            let cwd = process.cwd()
            process.chdir(d)
            let r = null
            try {
                r = fsCopyFileSafe('s.txt', 't.txt')
            }
            finally {
                process.chdir(cwd)
            }
            assert.deepStrictEqual(r, { success: 'done: t.txt' })
            assert.strictEqual(rd(path.join(d, 't.txt')), 'bare')
        })

        it(`should report the same result with and without onTrace (規格: 未傳回調時行為不變, P3)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 'a.txt': 'o', 'b.txt': 'o' })
            let ev = []
            let r1 = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'a.txt'), { onTrace: (e) => ev.push(evOf(e)) })
            let r2 = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'b.txt'))
            assert.strictEqual(r1.success.replace('a.txt', 'X'), r2.success.replace('b.txt', 'X'))
            assert.deepStrictEqual(ev, ['attempt:commit:1', 'done:true:renamed']) //事件: 一次commit嘗試、done
        })

    })

    describe(`目標之種類`, function() {

        it(`should reject a protected target path ('.', '..', drive root, UNC share root, …) before any copy or rename (R-FS-PROTECTED-01, ws765b; 只記錄之替身)`, function() {
            //JSDoc: 受保護路徑不論存在與否於入口不查狀態即回'invalid fpTar: must be a file path'(c774起; 原歸特殊項目回'invalid fpTar: must be a file or not exist'), 不寫入
            for (let p of PROTECTED) {
                let rec = recFs('file')
                let r = fsCopyFileSafeCore('C:\\w\\s.txt', p, { fs: rec.fs, path })
                assert.deepStrictEqual({ p, r, ops: rec.calls.map((c) => c[0]).filter((m) => ['copyFileSync', 'renameSync', 'mkdirSync', 'unlinkSync'].includes(m)) }, { p, r: { error: 'invalid fpTar: must be a file path' }, ops: [] })
            }
        })

        it(`should reject a folder target and write nothing (規格: 目標為資料夾回'invalid fpTar: must be a file or not exist')`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 'tar/keep.txt': 'k' })
            let before = tree(d)
            let ev = []
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'tar'), { onTrace: (e) => ev.push(evOf(e)) })
            assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must be a file or not exist', 'EISDIR') })
            assert.deepStrictEqual(tree(d), before)
            assert.deepStrictEqual(ev, ['done:false:prepare']) //未嘗試rename(Windows之資料夾目標回EPERM, 不得被當占用類重試)
        })

        it(`should reject a junction target and leave the linked folder unchanged (規格: 連結不經之寫入, 亦不取代連結本身)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 'outside/keep.txt': 'k' })
            makeLink(path.join(d, 'outside'), path.join(d, 'j'))
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'j'))
            assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must be a file or not exist', 'EINVAL') })
            assert.ok(fs.lstatSync(path.join(d, 'j')).isSymbolicLink()) //連結仍在
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should reject a mount-point junction target (lstat reports a folder; R-FS-REALDIR-01)`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 's.txt': 'n', 'outside/keep.txt': 'k' })
            assert.ok(makeMountLink(path.join(d, 'outside'), path.join(d, 'm')), 'mount-point junction must be created')
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'm'))
            assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must be a file or not exist', 'EINVAL') })
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k'])
        })

        it(`should reject a symbolic-link target without writing through it (injected lstat reports a link)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 'victim.txt': 'v' })
            let fpLink = path.join(d, 'l.txt')
            fs.copyFileSync(path.join(d, 'victim.txt'), fpLink)
            let lfs = { ...fs, lstatSync: (p, ...a) => (p === fpLink ? Object.assign(fs.lstatSync(p, ...a), { isSymbolicLink: () => true, isFile: () => false }) : fs.lstatSync(p, ...a)) }
            let r = core(path.join(d, 's.txt'), fpLink, { fs: lfs })
            assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must be a file or not exist', 'EINVAL') })
            assert.strictEqual(rd(path.join(d, 'victim.txt')), 'v')
        })

        it(`should replace a hard-linked target by name and keep the other hard link's old content (R-FS-HARDLINK-01: 改名只取代目錄項)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new', 'victim.txt': 'old' })
            fs.linkSync(path.join(d, 'victim.txt'), path.join(d, 't.txt'))
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 't.txt'))
            assert.strictEqual(r.success, 'done: ' + path.join(d, 't.txt'))
            assert.strictEqual(rd(path.join(d, 't.txt')), 'new')
            assert.strictEqual(rd(path.join(d, 'victim.txt')), 'old') //其他硬連結不變
            assert.strictEqual(fs.statSync(path.join(d, 'victim.txt')).nlink, 1)
        })

        it(`should not write when the target is the source itself: same string or a hard link of it (R-FS-SAMEFILE-01規則6)`, function() {
            let d = dir()
            put(d, { 's.txt': 'same' })
            fs.linkSync(path.join(d, 's.txt'), path.join(d, 'h.txt'))
            let cnt = { n: 0 }
            let cfs = { ...fs, copyFileSync: counted(fs.copyFileSync, cnt), renameSync: counted(fs.renameSync, cnt) }
            for (let t of ['s.txt', 'h.txt']) {
                let ev = []
                let r = core(path.join(d, 's.txt'), path.join(d, t), { fs: cfs, onTrace: (e) => ev.push(evOf(e)) })
                assert.deepStrictEqual(r, { success: 'done: ' + path.join(d, t) })
                assert.deepStrictEqual(ev, ['done:true:same'])
            }
            assert.strictEqual(cnt.n, 0) //不複製、不改名
            assert.strictEqual(fs.statSync(path.join(d, 's.txt')).nlink, 2)
        })

        it(`should reject a source that is not a regular file, including a junction (同fsCopyFileCore之訊息)`, function() {
            let d = dir()
            put(d, { 'sd/a.txt': 'a' })
            makeLink(path.join(d, 'sd'), path.join(d, 'j'))
            for (let [s, code] of [['nope.txt', 'ENOENT'], ['sd', 'EISDIR'], ['j', 'EINVAL']]) { //不存在、資料夾、連結之代碼(R-FS-STATEERR-01)
                let r = fsCopyFileSafe(path.join(d, s), path.join(d, 't.txt'))
                assert.deepStrictEqual(r, { error: stateErr('invalid fpSrc: must be an existing file', code) })
            }
            assert.ok(!fs.existsSync(path.join(d, 't.txt')))
        })

    })

    describe(`占用類錯誤之重試(注入fs)`, function() {

        for (let code of ['EPERM', 'EBUSY', 'EACCES']) {
            it(`should retry rename on ${code} with 50/100/150 ms steps and succeed on the 4th attempt (規格: 占用類重試至多retries次, 間隔依序50、100、150)`, function() {
                let d = dir()
                put(d, { 's.txt': 'new', 't.txt': 'old' })
                let rig = mkRig({ commit: { codes: [code, code, code] } })
                let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace })
                assert.strictEqual(r.success, 'done: ' + path.join(d, 't.txt'))
                assert.deepStrictEqual(rig.events.map(evOf), [
                    'attempt:commit:1', `retry:commit:2:50:${code}`, 'attempt:commit:2', `retry:commit:3:100:${code}`, 'attempt:commit:3', `retry:commit:4:150:${code}`, 'attempt:commit:4', 'done:true:renamed',
                ])
                assert.strictEqual(rd(path.join(d, 't.txt')), 'new')
                assert.deepStrictEqual(tmpsIn(d), [])
            })
        }

        it(`should give up after retries+1 attempts, keep the old target and remove the temp file (規格: 用盡即回error, 不退回就地覆寫)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let rig = mkRig({ commit: { always: 'EBUSY' } })
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 2 })
            assert.ok(r.error instanceof Error)
            assert.strictEqual(r.error.message, 'operation failed (code EBUSY)') //R-FS-ERRMSG-01: 固定詞彙加錯誤碼, 不帶路徑
            assert.strictEqual(r.error.code, 'EBUSY')
            assert.strictEqual(rig.events.filter((e) => e.type === 'attempt' && e.step === 'commit').length, 3)
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:rename')
            assert.strictEqual(rd(path.join(d, 't.txt')), 'old')
            assert.deepStrictEqual(tmpsIn(d), [])
            assert.ok(!rig.calls.some((c) => c.method === 'copyFileSync' && c.args[1] === path.join(d, 't.txt'))) //未就地覆寫目標
        })

        it(`should really wait between attempts (lower bound only; 規格: 同步阻塞等待)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let rig = mkRig({ commit: { always: 'EBUSY' } })
            let t0 = Date.now()
            core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 2 })
            assert.ok(Date.now() - t0 >= 145, 'two retries wait 50+100 ms')
        })

        it(`should stop immediately on non-busy codes (ENOENT, EXDEV, EIO), no code, a non-string code and a code getter that throws (規格: 非占用類立即停止)`, function() {
            let bads = [mkErr('ENOENT'), mkErr('EXDEV'), mkErr('EIO'), new Error('nocode'), Object.assign(new Error('x'), { code: 5 }), Object.defineProperty(new Error('g'), 'code', { get: thrower(new Error('boom')) })]
            for (let bad of bads) {
                let d = dir()
                put(d, { 's.txt': 'new', 't.txt': 'old' })
                let ev = []
                let rfs = { ...fs, renameSync: thrower(bad) }
                let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rfs, onTrace: (e) => ev.push(e) })
                assert.ok(r.error)
                assert.strictEqual(ev.filter((e) => e.type === 'attempt' && e.step === 'commit').length, 1)
                assert.strictEqual(rd(path.join(d, 't.txt')), 'old')
                assert.deepStrictEqual(tmpsIn(d), [])
            }
        })

        it(`should honor retries 0 and numeric strings, and use 3 for unexpected values (K3、K4)`, function() {
            let cases = [[0, 1], ['2', 3], [1, 2], [-1, 4], [1.5, 4], ['x', 4], [null, 4], [new Number(1), 4], [Infinity, 4]] // eslint-disable-line no-new-wrappers
            for (let [retries, attempts] of cases) {
                let d = dir()
                put(d, { 's.txt': 'new', 't.txt': 'old' })
                let rig = mkRig({ commit: { always: 'EPERM' } })
                core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries })
                assert.strictEqual(rig.events.filter((e) => e.type === 'attempt' && e.step === 'commit').length, attempts, `retries=${String(retries)}`)
            }
        })

        it(`should warn once through opt.funLog when debug is true and retries is unexpected (K3、K9: 固定詞彙不含輸入值)`, function() {
            getOptReader.resetWarned()
            let d = dir()
            put(d, { 's.txt': 'n' })
            let logs = []
            for (let i = 0; i < 2; i++) {
                fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, `t${i}.txt`), { retries: 'secret-x', debug: true, funLog: (msg) => logs.push(msg) })
            }
            assert.deepStrictEqual(logs, ['[wsemi fsCopyFileSafe] invalid opt.retries: must be a non-negative integer, using default 3'])
            getOptReader.resetWarned()
        })

    })

    describe(`複製暫存檔之失敗與清除(注入fs)`, function() {

        it(`should remove a partially copied temp file and keep the old target (規格: 任何失敗路徑清除暫存檔)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let rig = mkRig({ copyFail: { nth: 1, code: 'ENOSPC', partial: true } })
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace })
            assert.strictEqual(r.error.code, 'ENOSPC')
            assert.strictEqual(evOf(rig.events.at(-1)), 'done:false:copy')
            assert.strictEqual(rd(path.join(d, 't.txt')), 'old')
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`should create the temp file exclusively and not remove an entry it did not create (EEXIST)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let rig = mkRig({ copyExist: true })
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs })
            assert.strictEqual(r.error.code, 'EEXIST')
            let cp = rig.calls.find((c) => c.method === 'copyFileSync')
            assert.strictEqual(cp.args[2], fs.constants.COPYFILE_EXCL) //排他建立
            assert.deepStrictEqual(tmpsIn(d).map((n) => rd(path.join(d, n))), ['FOREIGN']) //他方之項目未被刪除
            assert.ok(!rig.calls.some((c) => c.method === 'unlinkSync'))
            fs.unlinkSync(path.join(d, tmpsIn(d)[0]))
        })

        it(`should report leftovers when the temp file can not be removed, still with the error (規格: 無法清除者附leftovers)`, function() {
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let rig = mkRig({ commit: { always: 'EIO' }, cleanup: { always: 'EBUSY' } })
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 1 })
            assert.strictEqual(r.error.code, 'EIO') //回報原錯誤, 不被清除之錯誤遮蔽
            assert.strictEqual(r.leftovers.length, 1)
            assert.strictEqual(path.dirname(r.leftovers[0].fp), d)
            assert.strictEqual(r.leftovers[0].error.message, 'operation failed (code EBUSY)')
            assert.ok(rig.events.map(evOf).includes('leftover:cleanup:EBUSY'))
            assert.strictEqual(rig.events.filter((e) => e.type === 'attempt' && e.step === 'cleanup').length, 2) //清除亦重試
            fs.unlinkSync(r.leftovers[0].fp)
        })

        //規格(第802項③, 主控裁定; R-FS-SAFE-01規則11): 取不到暫存檔之識別(lstatSync拋錯、檔案系統不提供ino)者清除時不刪除(fail-closed)而記入leftovers, 訊息'not removed: the temporary file identity is unavailable'; 複製中途失敗者亦同(失敗當下記識別); 原只依種類清除
        for (let mode of ['zero', 'throw']) {
            for (let plan of [{ commit: { always: 'EIO' } }, { copyFail: { nth: 1, code: 'EIO', partial: true } }]) {
                it(`should not remove its temp file when the identity is unavailable (lstatSync bigint ${mode === 'zero' ? 'without ino' : 'throws'}; ${plan.commit ? 'the rename fails' : 'the copy fails midway'}), listing it in leftovers (fail-closed, 第802項③)`, function() {
                    let d = dir()
                    put(d, { 's.txt': 'new', 't.txt': 'old' })
                    let nId = 0
                    let lstatSync = (p, o) => {
                        if (o && o.bigint && String(p).endsWith('.tmp')) {
                            nId++
                            if (mode === 'throw') {
                                throw mkErr('EIO')
                            }
                            let s = fs.lstatSync(p, o)
                            return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n })
                        }
                        return fs.lstatSync(p, o)
                    }
                    let rig = mkRig(plan, { ...fs, lstatSync })
                    let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 0 })
                    assert.ok(nId >= 1, 'the identity was requested') //前提: 注入之fs有作用
                    assert.strictEqual(r.error.code, 'EIO')
                    let left = tmpsIn(d)
                    assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[path.join(d, left[0] || ''), stateErr('not removed: the temporary file identity is unavailable', 'E_NO_ID')]])
                    assert.strictEqual(left.length, 1) //暫存檔未刪除
                    assert.ok(!rig.calls.some((c) => c.method === 'unlinkSync'))
                    assert.ok(rig.events.map(evOf).includes('leftover:cleanup:E_NO_ID')) //事件之code即error之代碼(R-FS-STATEERR-01)
                    assert.strictEqual(rd(path.join(d, 't.txt')), 'old')
                    fs.unlinkSync(path.join(d, left[0]))
                })
            }
        }

    })

    describe(`輸入與opt`, function() {

        it(`should not throw for an unreadable opt (Core: opt.fs not readable → dependency invalid; public: every key not given → copies, V4丙 774b) and return { error } for injected fs throwing non-Error values`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o' })
            let p = Proxy.revocable({}, {})
            p.revoke()
            let rc = fsCopyFileSafeCore(path.join(d, 's.txt'), path.join(d, 't.txt'), p.proxy)
            assert.ok(/^invalid opt\.fs: must be an object providing /.test(rc.error), 'Core: opt.fs not readable')
            assert.strictEqual(rd(path.join(d, 't.txt')), 'o')
            assert.deepStrictEqual(fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'u.txt'), p.proxy), { success: 'done: ' + path.join(d, 'u.txt') })
            assert.strictEqual(rd(path.join(d, 'u.txt')), 'n')
            for (let v of [null, undefined, 'str', { a: 1 }]) {
                let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: { ...fs, renameSync: thrower(v) } })
                assert.ok(r.error)
            }
            assert.strictEqual(rd(path.join(d, 't.txt')), 'o')
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        //規格(R-FS-SAFE-01規則11, 774b; 外審B-R08): 以排他方式建立之暫存檔記其dev/ino, 清除前比對, 已被他方換掉者不刪而記入leftovers
        it(`should not remove its temp file once another entry replaced it (dev/ino differ), listing it in leftovers with a fixed message (774b)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o', 'other.txt': 'OTHER' })
            let nUnlink = 0
            let fsx = {
                ...fs,
                renameSync: (a) => {
                    fs.renameSync(path.join(d, 'other.txt'), a) //他方以他檔取代本次之暫存檔
                    throw mkErr('EIO')
                },
                unlinkSync: (...a) => {
                    nUnlink++
                    return fs.unlinkSync(...a)
                },
            }
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: fsx })
            assert.strictEqual(r.error.code, 'EIO')
            assert.deepStrictEqual(r.leftovers.map((v) => v.error), [stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')])
            assert.strictEqual(nUnlink, 0)
            let left = tmpsIn(d)
            assert.ok(left.length === 1 && rd(path.join(d, left[0])) === 'OTHER', 'the foreign entry is kept')
            assert.strictEqual(rd(path.join(d, 't.txt')), 'o')
        })

        //規格(R-FS-SAFE-01, 774b外審sol R11): 每次就位前重判目標種類與暫存檔之識別(commitTmp, 與原子寫入家族共用)
        it(`should re-check before the rename: a target that became a folder is rejected with the kind message without retrying, and a temp file replaced by another entry is not committed (774b)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o' })
            let tar = path.join(d, 't.txt')
            let n = 0
            let r = core(path.join(d, 's.txt'), tar, {
                onTrace: (e) => {
                    if (e.type === 'attempt' && e.step === 'commit') {
                        n++
                        fs.rmSync(tar)
                        fs.mkdirSync(tar) //初檢之後目標被換成資料夾
                    }
                },
            })
            assert.deepStrictEqual([r, n], [{ error: stateErr('invalid fpTar: must be a file or not exist', 'EISDIR') }, 1])
            assert.ok(fs.statSync(tar).isDirectory())
            assert.deepStrictEqual(tmpsIn(d), [])
            let d2 = dir()
            put(d2, { 's.txt': 'n', 't.txt': 'o', 'other.txt': 'OTHER' })
            let r2 = core(path.join(d2, 's.txt'), path.join(d2, 't.txt'), {
                onTrace: (e) => {
                    if (e.type === 'attempt' && e.step === 'commit') {
                        fs.renameSync(path.join(d2, 'other.txt'), path.join(d2, tmpsIn(d2)[0])) //他方於就位前換掉暫存檔
                    }
                },
            })
            assert.deepStrictEqual(r2.error, stateErr('not committed: the temporary file was replaced by another entry', 'E_REPLACED'))
            assert.deepStrictEqual(r2.leftovers.map((v) => v.error), [stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')])
            assert.strictEqual(rd(path.join(d2, 't.txt')), 'o')
        })

        //規格(第805項, 主控裁定需裁示1⇒A; R-FS-SAFE-01規則11): fsCopyFileSafeCore之JSDoc「已被他方換掉者(dev或ino不同, 或已非一般檔案〔被換成資料夾、連結(含junction)等〕)不刪而記入leftovers, 訊息'not removed: the temporary file was replaced by another entry'」; 原種類不合者為'invalid fp: must be a file or not exist'
        it(`should report a temp file replaced by a folder at the commit attempt as 'replaced by another entry' in leftovers (not removed; was the delete kind message, 第805項)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o' })
            let info = { tmp: '' }
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), {
                onTrace: (e) => {
                    if (info.tmp === '' && e.type === 'attempt' && e.step === 'commit') {
                        info.tmp = path.join(d, tmpsIn(d)[0])
                        fs.renameSync(info.tmp, path.join(d, 'moved.tmp-away'))
                        put(info.tmp, { 'keep.txt': '他方' }) //他方於就位前把暫存檔換成資料夾
                    }
                },
            })
            assert.ok(info.tmp !== '', 'the swap happened at the commit attempt') //前提: 注入確實發生
            assert.deepStrictEqual(r.error, stateErr('not committed: the temporary file was replaced by another entry', 'E_REPLACED'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.tmp, stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')]])
            assert.deepStrictEqual(tree(info.tmp), ['f keep.txt=他方']) //他方之資料夾不刪
            assert.strictEqual(rd(path.join(d, 't.txt')), 'o')
            fs.rmSync(info.tmp, { recursive: true })
        })

        it(`should report a temp file replaced by a junction before its cleanup as 'replaced by another entry' in leftovers (the link and its target are kept, 第805項)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o', 'outside/keep.txt': 'k' })
            let info = { tmp: '' }
            let fsx = {
                ...fs,
                renameSync: (a) => {
                    info.tmp = a
                    fs.renameSync(a, path.join(d, 'moved.tmp-away'))
                    makeLink(path.join(d, 'outside'), a) //他方於清除前把暫存檔換成junction
                    throw mkErr('EIO')
                },
            }
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: fsx })
            assert.ok(info.tmp !== '', 'the swap happened at the rename')
            assert.strictEqual(r.error.code, 'EIO') //主操作之錯誤不被遮蔽
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.tmp, stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')]])
            assert.ok(fs.lstatSync(info.tmp).isSymbolicLink())
            assert.deepStrictEqual(tree(path.join(d, 'outside')), ['f keep.txt=k']) //連結之指向不變
            assert.strictEqual(rd(path.join(d, 't.txt')), 'o')
            rmLink(info.tmp)
        })

        it(`fsCopyFileSafe (built-in fs): should report a temp file replaced by a folder at the commit attempt as 'replaced by another entry' (接線)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o' })
            let info = { tmp: '' }
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 't.txt'), {
                onTrace: (e) => {
                    if (info.tmp === '' && e.type === 'attempt' && e.step === 'commit') {
                        info.tmp = path.join(d, tmpsIn(d)[0])
                        fs.renameSync(info.tmp, path.join(d, 'moved.tmp-away'))
                        put(info.tmp, { 'keep.txt': '他方' })
                    }
                },
            })
            assert.ok(info.tmp !== '', 'the swap happened at the commit attempt')
            assert.deepStrictEqual(r.error, stateErr('not committed: the temporary file was replaced by another entry', 'E_REPLACED'))
            assert.deepStrictEqual((r.leftovers || []).map((v) => [v.fp, v.error]), [[info.tmp, stateErr('not removed: the temporary file was replaced by another entry', 'E_REPLACED')]])
            assert.deepStrictEqual(tree(info.tmp), ['f keep.txt=他方'])
            assert.strictEqual(rd(path.join(d, 't.txt')), 'o')
            fs.rmSync(info.tmp, { recursive: true })
        })

        it(`should give results that chkFsResult converts: success text returned, failure thrown with the system code (R-FS-RESULT-THROW-01)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n', 't.txt': 'o' })
            assert.strictEqual(chkFsResult(fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 'a.txt')), 'copy failed'), 'done: ' + path.join(d, 'a.txt'))
            let rig = mkRig({ commit: { always: 'EBUSY' } })
            let r = core(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: rig.fs, onTrace: rig.onTrace, retries: 0 })
            assert.throws(() => chkFsResult(r, 'copy failed'), (err) => err.message === 'copy failed' && err.code === 'EBUSY')
        })

        it(`should ignore opt.fs and opt.path given to the public function (固定內建fs與path)`, function() {
            let d = dir()
            put(d, { 's.txt': 'n' })
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 't.txt'), { fs: {}, path: {} })
            assert.strictEqual(r.success, 'done: ' + path.join(d, 't.txt'))
        })

    })

    describe(`Windows真實占用: 子行程以openSync開著目標檔`, function() {

        it(`(win32) should retry while the target is open and succeed after the holder releases it`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let h = await holdOpen(path.join(d, 't.txt'), path.join(root, `flag${nCase}`))
            let ev = []
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 't.txt'), {
                retries: 14,
                onTrace: (e) => {
                    ev.push(e)
                    if (e.type === 'retry' && ev.filter((x) => x.type === 'retry').length === 1) {
                        h.release() //第一次重試時放開(被測函數同步阻塞, 子行程自行偵測旗標)
                    }
                },
            })
            await h.exited
            assert.strictEqual(r.success, 'done: ' + path.join(d, 't.txt'))
            assert.strictEqual(ev.find((e) => e.type === 'retry').code, 'EPERM') //實測: 被開著之目標改名取代回EPERM
            assert.strictEqual(rd(path.join(d, 't.txt')), 'new')
            assert.deepStrictEqual(tmpsIn(d), [])
        })

        it(`(win32) should give up while the target stays open, keep the old content and leave no temp file`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let d = dir()
            put(d, { 's.txt': 'new', 't.txt': 'old' })
            let h = await holdOpen(path.join(d, 't.txt'), path.join(root, `flag${nCase}`))
            let r = fsCopyFileSafe(path.join(d, 's.txt'), path.join(d, 't.txt'), { retries: 1 })
            h.release()
            await h.exited
            assert.strictEqual(r.error.code, 'EPERM')
            assert.strictEqual(rd(path.join(d, 't.txt')), 'old')
            assert.deepStrictEqual(tmpsIn(d), [])
        })

    })

})


describe(`fsCopyFileSafe opt.expected (排程第895項B10)`, function() {

    let fd = './test/_tmp/fsCopyFileSafeExpected'
    let src = `${fd}/s.bin`
    let tar = `${fd}/t.bin`
    let body = 'new content 中文'
    let sha = crypto.createHash('sha256').update(body, 'utf8').digest('hex')
    let size = Buffer.byteLength(body, 'utf8')
    let MSG_OPT = 'invalid opt.expected: must be an object with sha256 (64 hex characters) and/or size (a non-negative integer)'

    beforeEach(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(src, body)
        fs.writeFileSync(tar, 'old')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    let files = () => fs.readdirSync(fd).sort()

    it(`should copy as before when expected matches (sha256, size, or both)`, function() {
        for (let expected of [{ sha256: sha }, { sha256: sha.toUpperCase() }, { size }, { size: String(size) }, { sha256: sha, size }, undefined, null]) {
            fs.writeFileSync(tar, 'old')
            let events = []
            let r = fsCopyFileSafe(src, tar, { expected, onTrace: (e) => events.push([e.type, e.reason]) })
            assert.strict.deepStrictEqual(r, { success: `done: ${tar}` }, JSON.stringify(expected))
            assert.strict.deepStrictEqual(fs.readFileSync(tar, 'utf8'), body)
            assert.strict.deepStrictEqual(events[events.length - 1], ['done', 'renamed'])
            assert.strict.deepStrictEqual(files(), ['s.bin', 't.bin'])
        }
    })

    it(`should not rename and remove the temporary file when verification fails`, function() {
        let other = crypto.createHash('sha256').update('x').digest('hex')
        let cases = [
            [{ sha256: other }, stateErr('verification failed: sha256 differs from opt.expected.sha256', 'E_HASH_MISMATCH')],
            [{ size: size + 1 }, stateErr('verification failed: size differs from opt.expected.size', 'E_SIZE_MISMATCH')],
            [{ sha256: sha, size: 0 }, stateErr('verification failed: size differs from opt.expected.size', 'E_SIZE_MISMATCH')],
            [{ sha256: other, size }, stateErr('verification failed: sha256 differs from opt.expected.sha256', 'E_HASH_MISMATCH')],
        ]
        for (let [expected, msg] of cases) {
            let events = []
            let r = fsCopyFileSafe(src, tar, { expected, onTrace: (e) => events.push([e.type, e.reason, e.ok]) })
            assert.strict.deepStrictEqual(r, { error: msg })
            assert.strict.deepStrictEqual(fs.readFileSync(tar, 'utf8'), 'old')
            assert.strict.deepStrictEqual(files(), ['s.bin', 't.bin'])
            assert.strict.deepStrictEqual(events[events.length - 1], ['done', 'verify', false])
        }
    })

    //驗的是暫存檔(複製後之內容), 非來源: 複製出之內容與來源不同即擋下
    it(`should verify the temporary copy, not the source`, function() {
        let cfs = {
            ...fs,
            copyFileSync: (a, b, m) => {
                fs.copyFileSync(a, b, m)
                fs.appendFileSync(b, '!')
            },
            statSync: fs.statSync,
            lstatSync: fs.lstatSync
        }
        let r = fsCopyFileSafeCore(src, tar, { fs: cfs, crypto, expected: { sha256: sha } })
        assert.strict.deepStrictEqual(r, { error: stateErr('verification failed: sha256 differs from opt.expected.sha256', 'E_HASH_MISMATCH') })
        assert.strict.deepStrictEqual(fs.readFileSync(tar, 'utf8'), 'old')
        assert.strict.deepStrictEqual(files(), ['s.bin', 't.bin'])
    })

    it(`should verify the file itself when the target is the source`, function() {
        assert.strict.deepStrictEqual(fsCopyFileSafe(src, src, { expected: { size } }), { success: `done: ${src}` })
        assert.strict.deepStrictEqual(fsCopyFileSafe(src, src, { expected: { size: size + 1 } }), { error: stateErr('verification failed: size differs from opt.expected.size', 'E_SIZE_MISMATCH') })
    })

    it(`should reject an invalid expected without touching any file`, function() {
        let bad = [{}, { sha256: 'abc' }, { sha256: sha.slice(0, 63) }, { size: -1 }, { size: 1.5 }, { sha512: sha }, { sha256: sha, sha512: 'x' }, 'x', 1, [], { sha256: 1 }]
        for (let expected of bad) {
            let r = fsCopyFileSafe(src, `${fd}/new/n.bin`, { expected })
            assert.strict.deepStrictEqual(r, { error: MSG_OPT }, JSON.stringify(expected))
            assert.strict.deepStrictEqual(files(), ['s.bin', 't.bin'])
        }
    })

    it(`Core should require the injected methods only when expected needs them`, function() {
        let min = { statSync: fs.statSync, lstatSync: fs.lstatSync, mkdirSync: fs.mkdirSync, copyFileSync: fs.copyFileSync, renameSync: fs.renameSync, unlinkSync: fs.unlinkSync }
        assert.strict.ok(fsCopyFileSafeCore(src, tar, { fs: min }).success)
        assert.strict.ok(fsCopyFileSafeCore(src, tar, { fs: min, expected: { size } }).success)
        assert.strict.deepStrictEqual(fsCopyFileSafeCore(src, tar, { fs: min, expected: { sha256: sha } }), { error: 'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync, copyFileSync, renameSync, unlinkSync, openSync, readSync, closeSync' })
        assert.strict.deepStrictEqual(fsCopyFileSafeCore(src, tar, { fs, expected: { sha256: sha } }), { error: 'invalid opt.crypto: must be an object providing createHash' })
        assert.strict.ok(fsCopyFileSafeCore(src, tar, { fs, crypto, expected: { sha256: sha } }).success)
    })

})


describe(`fsCopyFileSafe opt.expected緊接改名比對 (排程第895項外審)`, function() {

    let fd = './test/_tmp/fsCopyFileSafeCommitVerify'
    let src = `${fd}/s.bin`
    let tar = `${fd}/t.bin`
    let sha = crypto.createHash('sha256').update('new content', 'utf8').digest('hex')

    beforeEach(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(src, 'new content')
        fs.writeFileSync(tar, 'old')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it(`should not commit a temporary file rewritten in place after the commit attempt began`, function() {
        let n = 0
        let r = fsCopyFileSafe(src, tar, {
            expected: { sha256: sha },
            onTrace: (e) => {
                if (e.type === 'attempt' && e.step === 'commit') {
                    n++
                    let tmp = fs.readdirSync(fd).find((v) => v !== 's.bin' && v !== 't.bin')
                    fs.writeFileSync(`${fd}/${tmp}`, 'NEW CONTENT') //同長度原地改寫, 檔案識別不變
                }
            },
        })
        assert.strict.deepStrictEqual([n, r], [1, { error: stateErr('verification failed: sha256 differs from opt.expected.sha256', 'E_HASH_MISMATCH') }])
        assert.strict.deepStrictEqual(fs.readFileSync(tar, 'utf8'), 'old')
        assert.strict.deepStrictEqual(fs.readdirSync(fd).sort(), ['s.bin', 't.bin'])
    })

})
