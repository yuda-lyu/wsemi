import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import net from 'net'
import path from 'path'
import { makeLink, removeSandbox, snapshot } from './tools/linkSandbox.mjs'
import { holdLocked } from './tools/fsSafeKit.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'
import { CODES, READS, WRITES, nativeErr, faultFs } from './tools/fsFaultKit.mjs'


//讀不到狀態者不當成不存在或種類不符(規則R-FS-STATE-01): 只有ENOENT、ENOTDIR算不存在, 其他錯誤碼X一律以X失敗, 其後不寫入、不改名、不刪除、不建立資料夾
//  以實體檔案系統加替身驗: 替身只使指定之一個路徑之取狀態方法拋錯, 其餘照真fs; 夾具在test/_tmp/fsStateUnreadable之下, 每案重建, after清除
let fdBase = path.resolve('./test/_tmp/fsStateUnreadable')
let J = (...a) => path.join(fdBase, ...a)


//build, 重建夾具: 檔案s.txt與t.txt、資料夾src(內有a.txt與子資料夾sub)、同結構之資料夾tar、資料夾d
let build = () => {
    removeSandbox(fdBase)
    fs.mkdirSync(J('src', 'sub'), { recursive: true })
    fs.mkdirSync(J('tar', 'sub'), { recursive: true })
    fs.mkdirSync(J('d'))
    for (let [fp, c] of [['s.txt', 's'], ['t.txt', 't'], ['src/a.txt', 'a'], ['src/sub/b.txt', 'b'], ['tar/a.txt', 'old a'], ['tar/sub/b.txt', 'old b'], ['d/x.txt', 'x']]) {
        fs.writeFileSync(J(...fp.split('/')), c)
    }
}


//w, 各函數之Core(注入fs)與本檔所需之對外函數
let w = {}
let load = async (...names) => {
    for (let name of names) {
        w[name] = (await import(`../src/${name}.mjs`)).default
    }
}
await load('fsDeleteFileCore', 'fsDeleteFolderCore', 'fsDeleteFileSafeCore', 'fsDeleteFolderSafeCore', 'fsCleanFolderCore', 'fsCreateFolderCore', 'fsCreateFileCore')
await load('fsRenameFileCore', 'fsRenameFolderCore', 'fsRenameFileSafeCore', 'fsRenameFolderSafeCore', 'fsCopyFileCore', 'fsCopyFileSafeCore', 'fsCopyFolderCore', 'fsCopyFolderSafeCore')
await load('fsWriteTextCore', 'fsWriteJsonCore', 'fsWriteTextAtomicCore', 'fsWriteBufferAtomicCore', 'fsAppendLineCore', 'fsGetEntryKindCore', 'fsIsPathOverlapCore', 'fsIsFileCore')
await load('fsDeleteFile', 'fsDeleteFolder', 'fsRenameFile', 'fsRenameFolder', 'fsRenameFolderSafe', 'fsCopyFile', 'fsCopyFolder', 'fsCopyFolderSafe', 'fsWriteText', 'fsAppendLine', 'fsWriteTextAtomic', 'fsGetEntryKind')


//sysErr, 帶路徑(夾具內)之Node原生錯誤之仿製
let sysErr = (code) => nativeErr(code, J('secret'))


//outcome, 執行並回傳: 結果物件之error與同步拋出者之形狀, 成功者為'ok'
let outcome = async (run) => {
    let r = null
    try {
        r = await run()
    }
    catch (err) {
        return errShape(err)
    }
    return r !== null && typeof r === 'object' && r.error !== undefined ? errShape(r.error) : 'ok'
}


//FILE、DIR, 讀不到狀態之方式: 檔案為只有lstatSync、lstatSync與statSync; 資料夾另有只有實際位置(realpathSync)
let FILE = { 'lstat': ['lstatSync'], 'lstat and stat': ['lstatSync', 'statSync'] }
let DIR = { ...FILE, 'the real location': ['realpathSync'] }


//固定訊息
let msg = {
    old: (n, want) => `invalid ${n}: must be an existing ${want}`,
    has: (n) => `invalid ${n}: must not already exist`,
}


//ROWS, [函數名, 角色, 讀不到之路徑, 方式, (fs, opt) => 呼叫Core, 其他]
//  其他之normal為關掉替身後之結果(未給者為'ok'), gone為lstat得ENOENT、ENOTDIR時之結果(未給者不驗: 目標會被視為不存在而寫入), inval為true者實際位置得ENOENT、ENOTDIR、EISDIR時為EINVAL, byId為true者判定種類之前另取一次識別
let ROWS = []
let row = (name, role, rel, modes, run, more = {}) => {
    ROWS.push({ name, role, rel, modes, run, normal: 'ok', gone: null, inval: false, byId: false, ...more })
}
let extra = {} //另加於各呼叫之opt(驗診斷出口時給opt.funLog)
let opt = (f, more = {}) => ({ fs: f, path, crypto, retries: 0, ...extra, ...more })
let has = (n) => ({ normal: stateShape(msg.has(n), 'EEXIST') })
let src = (n, want, more = {}) => ({ gone: stateShape(msg.old(n, want), 'ENOENT'), ...more })

row('fsDeleteFile', 'the file', 's.txt', FILE, (f) => w.fsDeleteFileCore(J('s.txt'), opt(f)), { gone: 'ok' })
row('fsDeleteFileSafe', 'the file', 's.txt', FILE, (f) => w.fsDeleteFileSafeCore(J('s.txt'), opt(f)), { gone: 'ok' })
row('fsDeleteFolder', 'the folder', 'src', DIR, (f) => w.fsDeleteFolderCore(J('src'), opt(f)), { gone: 'ok', inval: true })
row('fsDeleteFolderSafe', 'the folder', 'src', DIR, (f) => w.fsDeleteFolderSafeCore(J('src'), opt(f)), { gone: 'ok', inval: true })
row('fsCleanFolder', 'the folder', 'src', DIR, (f) => w.fsCleanFolderCore(J('src'), opt(f)), { gone: 'ok', inval: true })
row('fsCreateFolder', 'the folder', 'src', DIR, (f) => w.fsCreateFolderCore(J('src'), opt(f)), { gone: 'ok', inval: true })
row('fsCreateFile', 'the path (an existing file)', 't.txt', FILE, (f) => w.fsCreateFileCore(J('t.txt'), 'n', opt(f)), has('fp'))
row('fsRenameFile', 'the source', 's.txt', FILE, (f) => w.fsRenameFileCore(J('s.txt'), J('n.txt'), opt(f)), src('fpOld', 'file'))
row('fsRenameFile', 'the new path (an existing file)', 't.txt', FILE, (f) => w.fsRenameFileCore(J('s.txt'), J('t.txt'), opt(f)), has('fpNew'))
row('fsRenameFolder', 'the source', 'src', DIR, (f) => w.fsRenameFolderCore(J('src'), J('n'), opt(f)), src('fdOld', 'folder', { inval: true }))
row('fsRenameFolder', 'the new path (an existing file)', 't.txt', FILE, (f) => w.fsRenameFolderCore(J('src'), J('t.txt'), opt(f)), has('fdNew'))
row('fsRenameFolder', 'the new path (an existing folder)', 'tar', DIR, (f) => w.fsRenameFolderCore(J('src'), J('tar'), opt(f)), { ...has('fdNew'), inval: true })
row('fsRenameFileSafe', 'the source', 's.txt', FILE, (f) => w.fsRenameFileSafeCore(J('s.txt'), J('n.txt'), opt(f)), src('fpOld', 'file'))
row('fsRenameFileSafe', 'the new path (an existing file)', 't.txt', FILE, (f) => w.fsRenameFileSafeCore(J('s.txt'), J('t.txt'), opt(f)), has('fpNew'))
row('fsRenameFileSafe', 'the new path, overwrite', 't.txt', FILE, (f) => w.fsRenameFileSafeCore(J('s.txt'), J('t.txt'), opt(f, { overwrite: true })))
row('fsRenameFolderSafe', 'the source', 'src', DIR, (f) => w.fsRenameFolderSafeCore(J('src'), J('n'), opt(f)), src('fdOld', 'folder', { inval: true, byId: true }))
row('fsRenameFolderSafe', 'the new path (an existing folder)', 'tar', DIR, (f) => w.fsRenameFolderSafeCore(J('src'), J('tar'), opt(f)), has('fdNew'))
row('fsRenameFolderSafe', 'the new path, overwrite', 'tar', DIR, (f) => w.fsRenameFolderSafeCore(J('src'), J('tar'), opt(f, { overwrite: true })))
for (let useSync of [true, false]) {
    row(`fsCopyFile useSync ${useSync}`, 'the source', 's.txt', FILE, (f) => w.fsCopyFileCore(J('s.txt'), J('n.txt'), opt(f, { useSync })), src('fpSrc', 'file'))
    row(`fsCopyFile useSync ${useSync}`, 'the target', 't.txt', FILE, (f) => w.fsCopyFileCore(J('s.txt'), J('t.txt'), opt(f, { useSync })))
    row(`fsCopyFolder useSync ${useSync}`, 'the source', 'src', DIR, (f) => w.fsCopyFolderCore(J('src'), J('n'), opt(f, { useSync })), src('fpSrc', 'folder', { inval: true }))
    row(`fsCopyFolder useSync ${useSync}`, 'the target', 'tar', DIR, (f) => w.fsCopyFolderCore(J('src'), J('tar'), opt(f, { useSync })))
    row(`fsCopyFolder useSync ${useSync}`, 'a folder in the source', 'src/sub', DIR, (f) => w.fsCopyFolderCore(J('src'), J('tar'), opt(f, { useSync })), { inval: true })
    row(`fsCopyFolder useSync ${useSync}`, 'a folder in the target', 'tar/sub', DIR, (f) => w.fsCopyFolderCore(J('src'), J('tar'), opt(f, { useSync })), { inval: true })
    row(`fsCopyFolder useSync ${useSync}`, 'a file in the target', 'tar/a.txt', FILE, (f) => w.fsCopyFolderCore(J('src'), J('tar'), opt(f, { useSync })))
}
row('fsCopyFileSafe', 'the source', 's.txt', FILE, (f) => w.fsCopyFileSafeCore(J('s.txt'), J('n.txt'), opt(f)), src('fpSrc', 'file'))
row('fsCopyFileSafe', 'the target', 't.txt', FILE, (f) => w.fsCopyFileSafeCore(J('s.txt'), J('t.txt'), opt(f)))
row('fsCopyFolderSafe', 'the source', 'src', DIR, (f) => w.fsCopyFolderSafeCore(J('src'), J('n'), opt(f)), src('fpSrc', 'folder', { inval: true }))
row('fsCopyFolderSafe', 'a folder in the source', 'src/sub', DIR, (f) => w.fsCopyFolderSafeCore(J('src'), J('n'), opt(f)), { inval: true })
row('fsCopyFolderSafe', 'the target (an existing folder)', 'tar', DIR, (f) => w.fsCopyFolderSafeCore(J('src'), J('tar'), opt(f)), has('fpTar'))
row('fsCopyFolderSafe', 'the target, overwrite', 'tar', DIR, (f) => w.fsCopyFolderSafeCore(J('src'), J('tar'), opt(f, { overwrite: true })))
row('fsWriteText', 'the target', 't.txt', FILE, (f) => w.fsWriteTextCore(J('t.txt'), 'n', opt(f)))
row('fsWriteJson', 'the target', 't.txt', FILE, (f) => w.fsWriteJsonCore(J('t.txt'), { n: 1 }, opt(f)))
row('fsWriteTextAtomic', 'the target', 't.txt', FILE, (f) => w.fsWriteTextAtomicCore(J('t.txt'), 'n', opt(f)))
row('fsWriteBufferAtomic', 'the target', 't.txt', FILE, (f) => w.fsWriteBufferAtomicCore(J('t.txt'), new Uint8Array([1]), opt(f)))
let STAT = { 'stat': ['statSync'], 'lstat and stat': ['lstatSync', 'statSync'] } //跟進連結而只看stat者
row('fsWriteTextAtomic createParent false', 'the parent folder', 'd', STAT, (f) => w.fsWriteTextAtomicCore(J('d', 'n.txt'), 'n', opt(f, { createParent: false })))
row('fsWriteBufferAtomic createParent false', 'the parent folder', 'd', STAT, (f) => w.fsWriteBufferAtomicCore(J('d', 'n.txt'), new Uint8Array([1]), opt(f, { createParent: false })))
row('fsAppendLine', 'the target', 't.txt', STAT, (f) => w.fsAppendLineCore(J('t.txt'), 'n', opt(f)))
row('fsGetEntryKind', 'a file', 't.txt', FILE, (f) => w.fsGetEntryKindCore(J('t.txt'), opt(f)), { gone: 'ok' })
row('fsGetEntryKind', 'a folder', 'src', DIR, (f) => w.fsGetEntryKindCore(J('src'), opt(f)), { gone: 'ok', inval: true })


describe(`fsStateUnreadable`, function() {

    beforeEach(function() {
        build()
    })

    after(function() {
        removeSandbox(fdBase)
    })

    describe(`讀不到狀態(R-FS-STATE-01): 以該錯誤碼失敗, 不寫入、不改名、不刪除、不建立`, function() {

        for (let r of ROWS) {

            it(`${r.name}, ${r.role} can not be read (${Object.keys(r.modes).join('; ')}): every code is reported as it is and nothing changes; without the fault: ${r.normal === 'ok' ? 'success' : r.normal[2]}`, async function() {
                let old = snapshot(fdBase)
                for (let [what, methods] of Object.entries(r.modes)) {
                    for (let code of CODES) {
                        let { fs: f, rec } = faultFs(J(...r.rel.split('/')), methods, () => sysErr(code))
                        let res = await outcome(() => r.run(f))
                        assert.deepEqual([res, rec.writes], [sysShape(code), 0], `${what} ${code}`)
                        assert.ok(rec.hits > 0, `${what} ${code}: the fault was not reached`)
                        assert.deepEqual(snapshot(fdBase), old, `${what} ${code}`)
                    }
                }

                //對照: 同一呼叫不拋錯者得到原本之結果, 證明失敗只來自替身
                let { fs: f } = faultFs(J(...r.rel.split('/')), [], () => null)
                assert.deepEqual(await outcome(() => r.run(f)), r.normal)
            })

        }

        for (let r of ROWS.filter((r) => r.gone !== null)) {

            it(`${r.name}, ${r.role}: ENOENT and ENOTDIR still mean that it is missing (${r.gone === 'ok' ? 'success' : r.gone[1]})`, async function() {
                for (let code of ['ENOENT', 'ENOTDIR']) {
                    let { fs: f, rec } = faultFs(J(...r.rel.split('/')), ['lstatSync', 'statSync'], () => sysErr(code))
                    assert.deepEqual(await outcome(() => r.run(f)), r.gone, code)
                    assert.ok(rec.hits > 0)
                }
                assert.equal(fs.existsSync(J(...r.rel.split('/'))), true)
            })

        }

        for (let r of ROWS.filter((r) => r.inval)) {

            it(`${r.name}, ${r.role}: ENOENT, ENOTDIR and EISDIR of the real location of an existing folder become EINVAL, after lstat is read once more; nothing changes`, async function() {
                let old = snapshot(fdBase)
                for (let code of ['ENOENT', 'ENOTDIR', 'EISDIR']) {
                    let { fs: f, rec } = faultFs(J(...r.rel.split('/')), ['realpathSync'], () => sysErr(code))
                    assert.deepEqual([await outcome(() => r.run(f)), rec.writes], [sysShape('EINVAL'), 0], code)
                    assert.ok(rec.reads.lstatSync >= 2, `${code}: lstatSync ${rec.reads.lstatSync}`)
                    assert.deepEqual(snapshot(fdBase), old, code)
                }
            })

        }

        //PARENTS, 會建立上層資料夾之函數, 新項目位於尚不存在之兩層資料夾內(p/q/n): 目標之狀態先於建立資料夾取得, 讀不到者不留下空資料夾
        let N = () => J('p', 'q', 'n')
        let PARENTS = [
            ['fsWriteText', FILE, (f) => w.fsWriteTextCore(N(), 'n', opt(f))],
            ['fsWriteJson', FILE, (f) => w.fsWriteJsonCore(N(), { n: 1 }, opt(f))],
            ['fsAppendLine', STAT, (f) => w.fsAppendLineCore(N(), 'n', opt(f))],
            ['fsWriteTextAtomic', FILE, (f) => w.fsWriteTextAtomicCore(N(), 'n', opt(f))],
            ['fsWriteBufferAtomic', FILE, (f) => w.fsWriteBufferAtomicCore(N(), new Uint8Array([1]), opt(f))],
            ['fsCreateFile', FILE, (f) => w.fsCreateFileCore(N(), 'n', opt(f))],
            ['fsCopyFile useSync true', FILE, (f) => w.fsCopyFileCore(J('s.txt'), N(), opt(f, { useSync: true }))],
            ['fsCopyFile useSync false', FILE, (f) => w.fsCopyFileCore(J('s.txt'), N(), opt(f, { useSync: false }))],
            ['fsCopyFileSafe', FILE, (f) => w.fsCopyFileSafeCore(J('s.txt'), N(), opt(f))],
            ['fsRenameFile', FILE, (f) => w.fsRenameFileCore(J('s.txt'), N(), opt(f))],
            ['fsRenameFileSafe', FILE, (f) => w.fsRenameFileSafeCore(J('s.txt'), N(), opt(f))],
            ['fsRenameFolder', FILE, (f) => w.fsRenameFolderCore(J('src'), N(), opt(f))],
            ['fsRenameFolderSafe', FILE, (f) => w.fsRenameFolderSafeCore(J('src'), N(), opt(f))],
            ['fsCopyFolderSafe', FILE, (f) => w.fsCopyFolderSafeCore(J('src'), N(), opt(f))],
        ]

        for (let [name, modes, run] of PARENTS) {

            it(`${name}, the target can not be read and its parent folders do not exist: every code is reported as it is and no folder is created; without the fault the folders are created`, async function() {
                let old = snapshot(fdBase)
                for (let [what, methods] of Object.entries(modes)) {
                    for (let code of CODES) {
                        let { fs: f, rec } = faultFs(N(), methods, () => sysErr(code))
                        assert.deepEqual([await outcome(() => run(f)), rec.writes, fs.existsSync(J('p'))], [sysShape(code), 0, false], `${what} ${code}`)
                        assert.ok(rec.hits > 0, `${what} ${code}: the fault was not reached`)
                    }
                }
                assert.deepEqual(snapshot(fdBase), old)

                //對照: 不拋錯者建立兩層資料夾而成功
                let { fs: f } = faultFs(N(), [], () => null)
                assert.deepEqual([await outcome(() => run(f)), fs.existsSync(N())], ['ok', true])
            })

        }

        //判定以一次取狀態之結果分流: 取狀態失敗者即失敗, 不因其後再讀成功而改走「不存在」之流程(如清空資料夾者因此回報成功而內容仍在)
        //  byId為true之列於判定之前先以{ bigint: true }取識別(取不到者不比對), 該次不計
        it(`only the first reading of the state fails (EBUSY): the call still fails with that code and nothing changes, for every function and role of the table`, async function() {
            let old = snapshot(fdBase)
            for (let r of ROWS) {
                let n = 0
                let { fs: f, rec } = faultFs(J(...r.rel.split('/')), Object.values(r.modes)[0], (o) => (!(r.byId && o && o.bigint) && ++n === 1 ? sysErr('EBUSY') : null))
                assert.deepEqual([await outcome(() => r.run(f)), rec.hits, rec.writes], [sysShape('EBUSY'), 1, 0], `${r.name}, ${r.role}`)
                assert.deepEqual(snapshot(fdBase), old, `${r.name}, ${r.role}`)
            }
        })

        it(`the diagnostics give the unreadable state once with the system code, and the cause keeps the original error`, async function() {
            for (let r of ROWS.filter((r) => r.name !== 'fsGetEntryKind')) {
                let logs = []
                let e = sysErr('EMFILE')
                let { fs: f } = faultFs(J(...r.rel.split('/')), ['lstatSync', 'statSync'], () => e)
                let res = null
                extra = { funLog: (label, safe) => logs.push(safe.errCode) }
                try {
                    res = await r.run(f)
                }
                finally {
                    extra = {}
                }
                assert.deepEqual([logs, res.cause === e], [['EMFILE'], true], `${r.name}, ${r.role}`)
            }
        })

        it(`the Safe functions try again while the code may be temporary: a folder whose real location can not be read twice is deleted at the third try`, function() {
            let n = 0
            let events = []
            let { fs: f, rec } = faultFs(J('src'), ['realpathSync'], () => (++n <= 2 ? sysErr('EPERM') : null))
            let r = w.fsDeleteFolderSafeCore(J('src'), opt(f, { retries: 3, onTrace: (e) => events.push(e.type === 'retry' ? `retry ${e.code}` : e.type) }))
            assert.deepEqual([r.error, events, rec.hits], [undefined, ['attempt', 'retry EPERM', 'attempt', 'retry EPERM', 'attempt', 'done'], 2])
            assert.equal(fs.existsSync(J('src')), false)
        })

    })

    describe(`跟進連結而只看stat之判定`, function() {

        it(`fsAppendLine, and the parent folder of the Atomic functions with opt.createParent false: a failure of lstat alone does not matter`, function() {
            for (let [rel, run, fp, want] of [
                ['t.txt', (f) => w.fsAppendLineCore(J('t.txt'), 'n', opt(f)), 't.txt', 't\nn\n'],
                ['d', (f) => w.fsWriteTextAtomicCore(J('d', 'n.txt'), 'n', opt(f, { createParent: false })), 'd/n.txt', 'n'],
                ['d', (f) => w.fsWriteBufferAtomicCore(J('d', 'm.txt'), new Uint8Array([109]), opt(f, { createParent: false })), 'd/m.txt', 'm'],
            ]) {
                let { fs: f } = faultFs(J(...rel.split('/')), ['lstatSync'], () => sysErr('EPERM'))
                assert.throws(() => f.lstatSync(J(...rel.split('/'))), { code: 'EPERM' })
                assert.equal(run(f).error, undefined)
                assert.equal(fs.readFileSync(J(...fp.split('/')), 'utf8'), want)
            }
        })

    })

    describe(`上層資料夾讀不到狀態: 不判定, 由建立或寫檔之結果決定`, function() {

        let UP = [
            ['fsWriteText', (f) => w.fsWriteTextCore(J('d', 'n'), 'n', opt(f))],
            ['fsWriteJson', (f) => w.fsWriteJsonCore(J('d', 'n'), { n: 1 }, opt(f))],
            ['fsCreateFile', (f) => w.fsCreateFileCore(J('d', 'n'), 'n', opt(f))],
            ['fsAppendLine', (f) => w.fsAppendLineCore(J('d', 'n'), 'n', opt(f))],
            ['fsCopyFile useSync true', (f) => w.fsCopyFileCore(J('s.txt'), J('d', 'n'), opt(f, { useSync: true }))],
            ['fsCopyFile useSync false', (f) => w.fsCopyFileCore(J('s.txt'), J('d', 'n'), opt(f, { useSync: false }))],
            ['fsRenameFile', (f) => w.fsRenameFileCore(J('s.txt'), J('d', 'n'), opt(f))],
            ['fsRenameFolder', (f) => w.fsRenameFolderCore(J('src'), J('d', 'n'), opt(f))],
        ]

        for (let [name, run] of UP) {
            it(`${name}: the parent folder can not be read (${Object.keys(FILE).join('; ')}); the new entry is still made`, async function() {
                for (let methods of Object.values(FILE)) {
                    for (let code of CODES) {
                        build()
                        let { fs: f, rec } = faultFs(J('d'), methods, () => sysErr(code))
                        assert.equal(await outcome(() => run(f)), 'ok', code)
                        assert.ok(rec.hits > 0, code)
                        assert.equal(fs.existsSync(J('d', 'n')), true, code)
                    }
                }
            })
        }

        it(`fsRenameFolder: the real location of the parent of the new path can not be read: the check of overlapping is left out and the folder is renamed`, function() {
            let { fs: f, rec } = faultFs(J('d'), ['realpathSync'], () => sysErr('EPERM'))
            assert.equal(w.fsRenameFolderCore(J('src'), J('d', 'n'), opt(f)).error, undefined)
            assert.ok(rec.hits > 0)
            assert.deepEqual([fs.existsSync(J('src')), fs.readFileSync(J('d', 'n', 'a.txt'), 'utf8')], [false, 'a'])
        })

    })

    describe(`fsIsPathOverlap: 訊息不變而帶錯誤碼`, function() {

        let MSG = 'invalid ps: must be paths whose real location can be read'
        let run = (f) => w.fsIsPathOverlapCore([J('src'), J('tar')], opt(f))

        it(`the real location, or the state used for the comparison, can not be read: the fixed message with the code; a failure of lstat alone does not matter`, async function() {
            for (let methods of [['realpathSync'], ['statSync'], ['lstatSync', 'statSync', 'realpathSync']]) {
                for (let code of CODES) {
                    let { fs: f, rec } = faultFs(J('tar'), methods, () => sysErr(code))
                    assert.deepEqual(await outcome(() => run(f)), stateShape(MSG, code), `${methods} ${code}`)
                    assert.ok(rec.hits > 0)
                }
            }
            assert.equal(run(faultFs(J('tar'), ['lstatSync'], () => sysErr('EPERM')).fs), false)
        })

        it(`an error without a code (thrown by an injected fs) keeps the message without a code; a broken link gives EINVAL`, async function() {
            let { fs: f } = faultFs(J('tar'), ['realpathSync'], () => new Error('injected'))
            assert.deepEqual(await outcome(() => run(f)), ['Error', MSG, null])
            makeLink(J('d'), J('ln'))
            removeSandbox(J('d'))
            assert.deepEqual(await outcome(() => w.fsIsPathOverlapCore([J('src'), J('ln')], opt(fs))), stateShape(MSG, 'EINVAL'))
        })

    })

    describe(`Windows具名管道: 不取狀態(取狀態會連上管道)`, function() {

        //PIPE_ROWS, [說明, (管道路徑, fs) => 呼叫, 期望之結果]; 以替身執行, 寫入類方法只記錄
        let PIPE = '\\\\.\\pipe\\wsemi-state-none'
        let toPipe = [
            ['fsRenameFolder', (p, f, s) => w.fsRenameFolderCore(s, p, opt(f)), 'invalid fdNew: must not already exist'],
            ['fsRenameFolderSafe', (p, f, s) => w.fsRenameFolderSafeCore(s, p, opt(f)), 'invalid fdNew: must not already exist'],
            ['fsRenameFolderSafe overwrite', (p, f, s) => w.fsRenameFolderSafeCore(s, p, opt(f, { overwrite: true })), 'invalid fdNew: must be a folder or not exist'],
            ['fsCopyFolderSafe', (p, f, s) => w.fsCopyFolderSafeCore(s, p, opt(f)), 'invalid fpTar: must not already exist'],
            ['fsCopyFolderSafe overwrite', (p, f, s) => w.fsCopyFolderSafeCore(s, p, opt(f, { overwrite: true })), 'invalid fpTar: must be a folder or not exist'],
        ]

        //pipeFs, 只記錄之替身: 對管道(含其下與暫存名)之呼叫計次而不執行, 其餘照真fs
        let pipeFs = () => {
            let calls = {}
            let o = { ...fs }
            for (let name of [...READS, ...WRITES]) {
                let mk = (f) => (...a) => {
                    if (a.some((v) => typeof v === 'string' && v.startsWith('\\\\.\\pipe\\'))) {
                        calls[name] = (calls[name] || 0) + 1
                        if (READS.includes(name)) {
                            throw sysErr('ENOENT')
                        }
                        return undefined
                    }
                    return f(...a)
                }
                o[name] = mk(fs[name])
                if (name === 'realpathSync') {
                    o[name].native = mk(fs.realpathSync.native)
                }
            }
            return { fs: o, calls }
        }

        for (let [name, run, want] of toPipe) {
            it(`${name}: a pipe as the new path is refused with the string for a protected path; lstat, stat, realpath, rename and mkdir are not called for it, also when the source is missing`, function() {
                for (let s of ['src', 'no such folder']) {
                    let { fs: f, calls } = pipeFs()
                    let r = run(PIPE, f, J(s))
                    assert.deepEqual([errShape(r.error), calls], [['string', want], {}], s)
                }
                assert.equal(fs.existsSync(J('src', 'a.txt')), true)
            })
        }

        it(`a pipe as the source folder: ENOTDIR, the state of the pipe is not read`, async function() {
            for (let [name, n, run] of [
                ['fsRenameFolder', 'fdOld', (f) => w.fsRenameFolderCore(PIPE, J('n'), opt(f))],
                ['fsRenameFolderSafe', 'fdOld', (f) => w.fsRenameFolderSafeCore(PIPE, J('n'), opt(f))],
                ['fsRenameFolderSafe overwrite', 'fdOld', (f) => w.fsRenameFolderSafeCore(PIPE, J('tar'), opt(f, { overwrite: true }))],
                ['fsCopyFolder useSync true', 'fpSrc', (f) => w.fsCopyFolderCore(PIPE, J('n'), opt(f, { useSync: true }))],
                ['fsCopyFolder useSync false', 'fpSrc', (f) => w.fsCopyFolderCore(PIPE, J('n'), opt(f, { useSync: false }))],
                ['fsCopyFolderSafe', 'fpSrc', (f) => w.fsCopyFolderSafeCore(PIPE, J('n'), opt(f))],
            ]) {
                let { fs: f, calls } = pipeFs()
                assert.deepEqual([await outcome(() => run(f)), calls], [stateShape(msg.old(n, 'folder'), 'ENOTDIR'), {}], name)
            }
        })

        it(`fsGetEntryKind, fsIsFile, fsDeleteFile and fsWriteText: the state of a pipe is not read`, function() {
            for (let [run, want, written] of [
                [(f) => w.fsGetEntryKindCore(PIPE, opt(f)), { success: 'other' }, {}],
                [(f) => w.fsIsFileCore(PIPE, opt(f)), false, {}],
                [(f) => w.fsDeleteFileCore(PIPE, opt(f)), { error: 'invalid fp: must be a file path' }, {}],
                [(f) => w.fsWriteTextCore(PIPE, 'x', opt(f)), { success: `done: ${PIPE}` }, { writeFileSync: 1 }],
            ]) {
                let { fs: f, calls } = pipeFs()
                let r = run(f)
                assert.deepEqual([r && r.success !== undefined && want.success !== undefined && want.success !== 'other' ? { success: want.success } : r, calls], [want, written])
            }
        })

        it(`a real pipe gets no connection`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //具名管道只在Windows
            }
            let p = `\\\\.\\pipe\\wsemi-state-${process.pid}`
            let n = 0
            let server = net.createServer((s) => {
                n++
                s.on('error', () => {})
                s.end()
            })
            await new Promise((resolve, reject) => {
                server.on('error', reject)
                server.listen(p, resolve)
            })
            try {
                let rs = [
                    w.fsRenameFolder(J('src'), p),
                    w.fsRenameFolderSafe(J('src'), p, { retries: 0 }),
                    w.fsRenameFolderSafe(J('src'), p, { retries: 0, overwrite: true }),
                    w.fsCopyFolderSafe(J('src'), p, { retries: 0 }),
                    w.fsCopyFolderSafe(J('src'), p, { retries: 0, overwrite: true }),
                ]

                //哨兵: 自行連線一次, 其前之連線皆已由伺服端收到
                await new Promise((resolve, reject) => {
                    let c = net.connect(p)
                    c.on('error', reject)
                    c.on('data', () => {})
                    c.on('close', resolve)
                })
                assert.deepEqual([rs.map((r) => r.error), n], [toPipe.map((v) => v[2]), 1])
            }
            finally {
                await new Promise((resolve) => server.close(resolve))
            }
        })

    })

    describe(`實體檔案系統之錯誤碼`, function() {

        //probe, 先以node:fs直接取狀態, 確認本機確得該碼
        let probe = (p, code, f = 'lstatSync') => {
            try {
                fs[f](p)
            }
            catch (err) {
                return err.code === code
            }
            return false
        }

        for (let [code, mk] of [
            ['UNKNOWN', () => '\\\\127.0.0.1\\wsemi-no-such-share\\x'],
            ['ENAMETOOLONG', () => J('n'.repeat(40000))],
        ]) {
            it(`${code}${code === 'UNKNOWN' ? ' (a share that does not exist)' : ' (a very long path)'}: reported as it is by deleting, renaming, copying and fsGetEntryKind`, async function() {
                let p = mk()
                if (process.platform !== 'win32' || !probe(p, code)) {
                    this.skip() //本機之作業系統對此路徑不回該碼
                }
                let old = snapshot(fdBase)
                for (let [name, run] of [
                    ['fsDeleteFile', () => w.fsDeleteFile(p)],
                    ['fsDeleteFolder', () => w.fsDeleteFolder(p)],
                    ['fsRenameFile', () => w.fsRenameFile(p, J('n'))],
                    ['fsRenameFolder', () => w.fsRenameFolder(p, J('n'))],
                    ['fsCopyFile', () => w.fsCopyFile(p, J('n'))],
                    ['fsCopyFolder', () => w.fsCopyFolder(p, J('n'))],
                    ['fsGetEntryKind', () => w.fsGetEntryKind(p)],
                ]) {
                    assert.deepEqual(await outcome(run), sysShape(code), name)
                }
                assert.deepEqual(snapshot(fdBase), old)
            })
        }

        it(`ELOOP (two links pointing at each other): fsAppendLine, and the parent folder of fsWriteTextAtomic with opt.createParent false`, async function() {
            makeLink(J('m2'), J('m1'))
            makeLink(J('m1'), J('m2'))
            if (!probe(J('m1'), 'ELOOP', 'statSync')) {
                this.skip()
            }
            let old = snapshot(fdBase)
            assert.deepEqual(await outcome(() => w.fsAppendLine(J('m1'), 'x')), sysShape('ELOOP'))
            assert.deepEqual(await outcome(() => w.fsWriteTextAtomic(J('m1', 'n.txt'), 'x', { createParent: false })), sysShape('ELOOP'))
            assert.deepEqual(snapshot(fdBase), old)
        })

        it(`a file opened by another process without sharing: the state is readable, the operation itself fails with EBUSY or EPERM, and the same call succeeds after the file is closed`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //獨占開檔只在Windows
            }
            this.timeout(120000)
            for (let [name, run] of [
                ['fsDeleteFile', () => w.fsDeleteFile(J('s.txt'))],
                ['fsRenameFile', () => w.fsRenameFile(J('s.txt'), J('n.txt'))],
                ['fsCopyFile useSync true', () => w.fsCopyFile(J('s.txt'), J('n.txt'), { useSync: true })],
                ['fsCopyFile useSync false', () => w.fsCopyFile(J('s.txt'), J('n.txt'), { useSync: false })],
                ['fsWriteText', () => w.fsWriteText(J('s.txt'), 'n')],
                ['fsAppendLine', () => w.fsAppendLine(J('s.txt'), 'n')],
            ]) {
                build()
                let { release, exited } = await holdLocked(J('s.txt'), fdBase)
                let first = null
                try {
                    assert.throws(() => fs.readFileSync(J('s.txt')), { code: 'EBUSY' }) //確實占用
                    assert.equal(fs.lstatSync(J('s.txt')).isFile(), true)
                    first = await outcome(run)
                }
                finally {
                    assert.equal(release(), true)
                    await exited
                }
                assert.ok(['EBUSY', 'EPERM'].includes(first[2]), `${name}: ${first}`)
                assert.deepEqual(first, sysShape(first[2]), name)
                assert.equal(await outcome(run), 'ok', name)
            }
        })

        it(`C:/pagefile.sys (read only): fsGetEntryKind reports the system code`, async function() {
            let code = null
            try {
                fs.lstatSync('C:/pagefile.sys')
            }
            catch (err) {
                code = err.code
            }
            if (process.platform !== 'win32' || !['EPERM', 'EBUSY'].includes(code)) {
                this.skip() //本機取得到該檔之狀態, 或沒有該檔
            }
            assert.deepEqual(await outcome(() => w.fsGetEntryKind('C:/pagefile.sys')), sysShape(code))
        })

    })

})
