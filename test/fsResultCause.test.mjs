//結果物件型fs寫入、刪除函數之失敗結果另附不列舉之cause(原錯誤)(第1369項⓪-2)
//  規格: error為Node原生錯誤被淨化之固定詞彙(R-FS-ERRMSG-01)者, 結果物件另附cause(原錯誤本身); cause不列舉(列舉屬性、JSON.stringify與console.log之輸出不變); 固定訊息、字串與無code之Error不附
import assert from 'assert'
import fs from 'fs'
import path from 'path'
import util from 'util'
import fsWriteText from '../src/fsWriteText.mjs'
import fsAppendLine from '../src/fsAppendLine.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsWriteJson from '../src/fsWriteJson.mjs'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsDeleteFileCore from '../src/fsDeleteFileCore.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsDeleteFolderCore from '../src/fsDeleteFolderCore.mjs'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsCreateFileCore from '../src/fsCreateFileCore.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsCreateFolderCore from '../src/fsCreateFolderCore.mjs'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsRenameFile from '../src/fsRenameFile.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import fsRenameFolder from '../src/fsRenameFolder.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'


describe(`fs write/delete failure results carry the non-enumerable cause`, function() {

    let root = path.resolve('./test/_tmp/fsResultCause')
    let n = 0

    //dir, 本案之夾具: 一般檔案a.txt、資料夾sub(含b.txt); 每案一個新資料夾
    let dir = () => {
        n++
        let d = path.join(root, `c${n}`)
        fs.mkdirSync(path.join(d, 'sub'), { recursive: true })
        fs.writeFileSync(path.join(d, 'a.txt'), 'a')
        fs.writeFileSync(path.join(d, 'sub', 'b.txt'), 'b')
        return d
    }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    //mkErr, 帶code與path之原生錯誤(path供「console.log不帶出路徑」之斷言)
    let mkErr = (code, p = path.join(root, 'SECRET-PATH')) => Object.assign(new Error(`${code}: injected, op '${p}'`), { code, path: p })

    //thr, 呼叫即拋e之替身方法, hits記次數
    let thr = (e, hits) => () => {
        hits.n++
        throw e
    }

    //chk, 失敗結果: error為淨化之Error、列舉鍵與JSON.stringify不含cause、cause不列舉且即為原錯誤、console.log不帶出原錯誤之路徑
    let chk = (r, code, orig, keys = ['error']) => {
        assert.ok(r.error instanceof Error, util.inspect(r))
        assert.strictEqual(r.error.message, `operation failed (code ${code})`)
        assert.deepStrictEqual(Object.keys(r), keys)
        assert.strictEqual(JSON.stringify(r), JSON.stringify(Object.fromEntries(keys.map((k) => [k, r[k]]))))
        let d = Object.getOwnPropertyDescriptor(r, 'cause')
        assert.ok(d !== undefined && d.enumerable === false, `no non-enumerable cause: ${util.inspect(r)}`)
        assert.deepStrictEqual([d.writable, d.configurable], [true, true], 'cause如一般Error之cause屬性, 可改寫與刪除')
        if (orig !== null) {
            assert.strictEqual(r.cause, orig)
        }
        assert.strictEqual(r.cause.code, code)
        assert.ok(!util.inspect(r).includes('SECRET-PATH'))
    }

    //patch, 暫時改寫fs預設匯出物件之方法(公開函數固定傳入之fs即此物件), 只於引數指向本案夾具時拋e; 回傳命中次數
    let patch = (method, d, e, fn) => {
        let org = fs[method]
        let hits = { n: 0 }
        fs[method] = (...args) => {
            if (args.some((a) => typeof a === 'string' && path.resolve(a).startsWith(d))) {
                hits.n++
                throw e
            }
            return org(...args)
        }
        try {
            let r = fn()
            return { r, hits: hits.n }
        }
        finally {
            fs[method] = org
        }
    }

    it(`fsWriteTextCore, fsCreateFileCore, fsWriteTextAtomicCore, fsWriteBufferAtomicCore`, function() {
        let d = dir()
        for (let [name, core, inp, keys] of [
            ['fsWriteTextCore', fsWriteTextCore, 'x', ['error']],
            ['fsCreateFileCore', fsCreateFileCore, 'x', ['error']],
            ['fsWriteTextAtomicCore', fsWriteTextAtomicCore, 'x', ['error']],
            ['fsWriteBufferAtomicCore', fsWriteBufferAtomicCore, new Uint8Array([1]), ['error']],
        ]) {
            let e = mkErr('EIO')
            let hits = { n: 0 }
            let r = core(path.join(d, `${name}.txt`), inp, { fs: { ...fs, writeFileSync: thr(e, hits) }, path, retries: 0 })
            assert.ok(hits.n > 0, name)
            chk(r, 'EIO', e, keys)
        }
    })

    it(`fsAppendLineCore`, function() {
        let d = dir()
        for (let method of ['openSync', 'fstatSync', 'readSync', 'writeSync', 'closeSync']) {
            let e = mkErr('EIO')
            let hits = { n: 0 }
            let fp = path.join(d, `fsAppendLineCore-${method}.txt`)
            fs.writeFileSync(fp, 'a')
            let bad = thr(e, hits)
            if (method === 'closeSync') {
                bad = (fd) => {
                    fs.closeSync(fd)
                    return thr(e, hits)()
                }
            }
            let r = fsAppendLineCore(fp, 'x', { fs: { ...fs, [method]: bad }, path })
            assert.strictEqual(hits.n, 1, method)
            chk(r, 'EIO', e)
        }
    })

    it(`fsDeleteFileCore, fsDeleteFolderCore, fsDeleteFileSafeCore, fsDeleteFolderSafeCore, fsCleanFolderCore`, function() {
        for (let [name, method, run] of [
            ['fsDeleteFileCore', 'unlinkSync', (d, x) => fsDeleteFileCore(path.join(d, 'a.txt'), { fs: x })],
            ['fsDeleteFolderCore', 'rmSync', (d, x) => fsDeleteFolderCore(path.join(d, 'sub'), { fs: x, path })],
            ['fsDeleteFileSafeCore', 'unlinkSync', (d, x) => fsDeleteFileSafeCore(path.join(d, 'a.txt'), { fs: x, retries: 0 })],
            ['fsDeleteFolderSafeCore', 'rmSync', (d, x) => fsDeleteFolderSafeCore(path.join(d, 'sub'), { fs: x, path, retries: 0 })],
            ['fsCleanFolderCore', 'unlinkSync', (d, x) => fsCleanFolderCore(path.join(d, 'sub'), { fs: x, path })],
        ]) {
            let d = dir()
            let e = mkErr('EIO')
            let hits = { n: 0 }
            let r = run(d, { ...fs, [method]: thr(e, hits) })
            assert.ok(hits.n > 0, name)
            chk(r, 'EIO', e)
        }
    })

    it(`fsCreateFolderCore, fsCopyFileCore, fsCopyFolderCore, fsRenameFileCore, fsRenameFolderCore`, function() {
        for (let [name, method, run] of [
            ['fsCreateFolderCore', 'mkdirSync', (d, x) => fsCreateFolderCore(path.join(d, 'new'), { fs: x })],
            ['fsCopyFileCore', 'copyFileSync', (d, x) => fsCopyFileCore(path.join(d, 'a.txt'), path.join(d, 'a2.txt'), { fs: x, path })],
            ['fsCopyFolderCore', 'copyFileSync', (d, x) => fsCopyFolderCore(path.join(d, 'sub'), path.join(d, 'sub2'), { fs: x, path })],
            ['fsRenameFileCore', 'renameSync', (d, x) => fsRenameFileCore(path.join(d, 'a.txt'), path.join(d, 'a2.txt'), { fs: x })],
            ['fsRenameFolderCore', 'renameSync', (d, x) => fsRenameFolderCore(path.join(d, 'sub'), path.join(d, 'sub2'), { fs: x })],
        ]) {
            let d = dir()
            let e = mkErr('EPERM')
            let hits = { n: 0 }
            let r = run(d, { ...fs, [method]: thr(e, hits) })
            assert.ok(hits.n > 0, name)
            chk(r, 'EPERM', e)
        }
    })

    it(`fsCopyFileCore and fsCopyFolderCore with useSync=false resolve the same kind of result`, async function() {
        let d = dir()
        let e = mkErr('EPERM')
        let hits = { n: 0 }
        let x = { ...fs, createReadStream: thr(e, hits) }
        let r1 = await fsCopyFileCore(path.join(d, 'a.txt'), path.join(d, 'a2.txt'), { fs: x, path, useSync: false })
        chk(r1, 'EPERM', e)
        let r2 = await fsCopyFolderCore(path.join(d, 'sub'), path.join(d, 'sub2'), { fs: x, path, useSync: false })
        chk(r2, 'EPERM', e)
        assert.ok(hits.n >= 2)
    })

    it(`fsCopyFileSafeCore, fsCopyFolderSafeCore, fsRenameFileSafeCore, fsRenameFolderSafeCore`, function() {
        for (let [name, method, run] of [
            ['fsCopyFileSafeCore', 'copyFileSync', (d, x) => fsCopyFileSafeCore(path.join(d, 'a.txt'), path.join(d, 'a2.txt'), { fs: x, path, retries: 0 })],
            ['fsCopyFolderSafeCore', 'copyFileSync', (d, x) => fsCopyFolderSafeCore(path.join(d, 'sub'), path.join(d, 'sub2'), { fs: x, path, retries: 0 })],
            ['fsRenameFileSafeCore', 'renameSync', (d, x) => fsRenameFileSafeCore(path.join(d, 'a.txt'), path.join(d, 'a2.txt'), { fs: x, retries: 0 })],
            ['fsRenameFolderSafeCore', 'renameSync', (d, x) => fsRenameFolderSafeCore(path.join(d, 'sub'), path.join(d, 'sub2'), { fs: x, path, retries: 0 })],
        ]) {
            let d = dir()
            let e = mkErr('EXDEV')
            let hits = { n: 0 }
            let r = run(d, { ...fs, [method]: thr(e, hits) })
            assert.ok(hits.n > 0, name)
            chk(r, 'EXDEV', e)
        }
    })

    it(`wrappers fsCopyFile, fsCopyFolder, fsCreateFile: an opt getter that throws a native error`, async function() {
        let d = dir()
        for (let [name, run] of [
            ['fsCopyFile', (o) => fsCopyFile(path.join(d, 'a.txt'), path.join(d, 'a2.txt'), o)],
            ['fsCopyFolder', (o) => fsCopyFolder(path.join(d, 'sub'), path.join(d, 'sub2'), o)],
            ['fsCreateFile', (o) => fsCreateFile(path.join(d, 'n.txt'), 'x', o)],
        ]) {
            let e = mkErr('EPERM')
            let r = run({
                get boom() {
                    throw e
                },
            })
            assert.ok(r.error instanceof Error, name)
            chk(r, 'EPERM', e)
        }
    })

    it(`fsCopyFolderCore: a failure of the source walk before any write, and a throwing funSkip getter`, function() {
        let d = dir()
        let e = mkErr('EPERM')
        let hits = { n: 0 }
        let r1 = fsCopyFolderCore(path.join(d, 'sub'), path.join(d, 'sub2'), { fs: { ...fs, readdirSync: thr(e, hits) }, path })
        assert.ok(hits.n > 0)
        chk(r1, 'EPERM', e)
        let r2 = fsCopyFolderCore(path.join(d, 'sub'), path.join(d, 'sub2'), {
            fs,
            path,
            get funSkip() {
                throw e
            },
        })
        chk(r2, 'EPERM', e)
    })

    it(`fsCleanFolderCore: creating a missing folder fails`, function() {
        let d = dir()
        let e = mkErr('EPERM')
        let hits = { n: 0 }
        let r = fsCleanFolderCore(path.join(d, 'none'), { fs: { ...fs, mkdirSync: thr(e, hits) }, path })
        assert.ok(hits.n > 0)
        chk(r, 'EPERM', e)
    })

    it(`keeps the cause when the result also carries leftovers (commit fails and cleanup fails)`, function() {
        let d = dir()
        let e = mkErr('EXDEV')
        let e2 = mkErr('EIO')
        let hits = { n: 0 }
        let r = fsWriteTextAtomicCore(path.join(d, 'a.txt'), 'x', { fs: { ...fs, renameSync: thr(e, hits), unlinkSync: thr(e2, hits) }, path, retries: 0 })
        assert.ok(hits.n >= 2)
        assert.strictEqual(r.leftovers.length, 1)
        assert.strictEqual(Object.getOwnPropertyDescriptor(r.leftovers[0], 'cause'), undefined, 'leftovers各項不附cause(R-FS-DIAG-01規則10)')
        chk(r, 'EXDEV', e, ['error', 'leftovers'])
    })

    it(`public fsWriteText, fsAppendLine, fsWriteJson, fsCreateFile and fsCreateFolder under a regular file (real native errors)`, function() {
        let d = dir()
        let fpUnder = path.join(d, 'a.txt', 'x')
        for (let [name, run, codeCause = 'EEXIST'] of [ //codeCause: 建立上層資料夾之系統錯誤碼(該路徑本身即為檔案者為EEXIST, 其上層為檔案者為ENOTDIR)
            ['fsWriteText', () => fsWriteText(fpUnder, 'x')],
            ['fsAppendLine', () => fsAppendLine(fpUnder, 'x')],
            ['fsWriteJson', () => fsWriteJson(fpUnder, { a: 1 })],
            ['fsCreateFile', () => fsCreateFile(fpUnder, 'x')],
            ['fsCreateFolder', () => fsCreateFolder(fpUnder), 'ENOTDIR'],
        ]) {
            let r = run()
            assert.ok(r.error instanceof Error, name)
            assert.strictEqual(r.error.code, 'ENOTDIR', name) //上層為檔案一律ENOTDIR(R-FS-MKDIR-CHK-01規則2)
            let d0 = Object.getOwnPropertyDescriptor(r, 'cause')
            assert.ok(d0 !== undefined && d0.enumerable === false, name)
            assert.strictEqual(r.cause.code, codeCause, name) //cause為系統之原錯誤, 其碼不改
            assert.ok(typeof r.cause.path === 'string' && r.cause.path.length > 0, name)
            assert.deepStrictEqual(Object.keys(r), ['error'], name)
        }
    })

    it(`public fsDeleteFile, fsDeleteFolder, fsCleanFolder, fsCopyFile, fsCopyFolder, fsRenameFile, fsRenameFolder`, function() {
        for (let [name, method, run] of [
            ['fsDeleteFile', 'unlinkSync', (d) => fsDeleteFile(path.join(d, 'a.txt'))],
            ['fsDeleteFolder', 'rmSync', (d) => fsDeleteFolder(path.join(d, 'sub'))],
            ['fsCleanFolder', 'unlinkSync', (d) => fsCleanFolder(path.join(d, 'sub'))],
            ['fsCopyFile', 'copyFileSync', (d) => fsCopyFile(path.join(d, 'a.txt'), path.join(d, 'a2.txt'))],
            ['fsCopyFolder', 'copyFileSync', (d) => fsCopyFolder(path.join(d, 'sub'), path.join(d, 'sub2'))],
            ['fsRenameFile', 'renameSync', (d) => fsRenameFile(path.join(d, 'a.txt'), path.join(d, 'a2.txt'))],
            ['fsRenameFolder', 'renameSync', (d) => fsRenameFolder(path.join(d, 'sub'), path.join(d, 'sub2'))],
        ]) {
            let d = dir()
            let e = mkErr('EPERM')
            let { r, hits } = patch(method, d, e, () => run(d))
            assert.ok(hits > 0, name)
            chk(r, 'EPERM', e)
        }
    })

    it(`adds no cause when the error is not a sanitized native error (fixed messages, non-native errors, strings)`, function() {
        let d = dir()
        let boom = new Error('boom')
        for (let [name, r] of [
            ['invalid path', fsWriteText('', 'x')],
            ['folder target', fsDeleteFile(path.join(d, 'sub'))],
            ['invalid input', fsWriteJson(path.join(d, 'j.json'), 1)],
            ['non-native error', fsWriteTextCore(path.join(d, 'w.txt'), 'x', { fs: { ...fs, writeFileSync: thr(boom, { n: 0 }) }, path })],
            ['string thrown', fsDeleteFileCore(path.join(d, 'a.txt'), { fs: { ...fs, unlinkSync: thr('s', { n: 0 }) } })],
            ['success', fsWriteText(path.join(d, 'ok.txt'), 'x')],
        ]) {
            assert.strictEqual(Object.getOwnPropertyDescriptor(r, 'cause'), undefined, name)
        }
    })

})
