import fs from 'fs'
import net from 'net'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import fsExists from '../src/fsExists.mjs'
import fsIsFile from '../src/fsIsFile.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsExistsCore from '../src/fsExistsCore.mjs'
import fsIsFileCore from '../src/fsIsFileCore.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape, stateShape } from './tools/fsErrExpect.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))


//規格: fsExists、fsIsFile、fsIsFolder(及Core)之JSDoc; 規則帳本R-FS-ENTRY-01: 存在=有項目(lstat, 含懸空連結), 檔案=一般檔案本身, 資料夾=實體資料夾本身, Windows具名管道不取狀態; 刪除與建立類依之判定
describe(`fs 判定函數之項目種類(R-FS-ENTRY-01)`, function() {

    let root = path.join(__dirname, '_tmp', 'fsEntryKind')
    before(function() {
        removeSandbox(root)
        fs.mkdirSync(root, { recursive: true })
    })
    after(function() {
        removeSandbox(root)
        assert.ok(!fs.existsSync(root))
    })

    let judge = (fp) => [fsExists(fp), fsIsFile(fp), fsIsFolder(fp)]

    describe(`實體檔案系統`, function() {

        it(`file: [exists, isFile, isFolder] = [true, true, false]`, function() {
            let fp = path.join(root, 'f.txt')
            fs.writeFileSync(fp, 'x')
            assert.strict.deepStrictEqual(judge(fp), [true, true, false])
        })

        it(`folder: [true, false, true]`, function() {
            let fd = path.join(root, 'd')
            fs.mkdirSync(fd)
            assert.strict.deepStrictEqual(judge(fd), [true, false, true])
        })

        it(`directory link (junction or symlink) to a folder: [true, false, false]`, function() {
            let fd = path.join(root, 'lt')
            fs.mkdirSync(fd)
            makeLink(fd, path.join(root, 'l'))
            assert.strict.deepStrictEqual(judge(path.join(root, 'l')), [true, false, false])
        })

        it(`dangling directory link: [true, false, false] (exists as an entry)`, function() {
            let fd = path.join(root, 'gone')
            fs.mkdirSync(fd)
            makeLink(fd, path.join(root, 'dl'))
            fs.rmdirSync(fd)
            assert.strict.deepStrictEqual(judge(path.join(root, 'dl')), [true, false, false])
        })

        it(`'.', '..', a path ending with a separator and the drive root are folders (the second check is not applied to them)`, function() {
            assert.strict.strictEqual(fsIsFolder('.'), true)
            assert.strict.strictEqual(fsIsFolder('..'), true)
            assert.strict.strictEqual(fsIsFolder(root + path.sep), true)
            assert.strict.strictEqual(fsIsFolder(path.join(root, '.')), true)
            assert.strict.strictEqual(fsIsFolder(path.parse(root).root), true)
            assert.strict.strictEqual(fsIsFolder(path.relative(process.cwd(), root)), true) //相對路徑
        })

        it(`missing path and a path under a file: [false, false, false]`, function() {
            fs.writeFileSync(path.join(root, 'pf'), 'x')
            assert.strict.deepStrictEqual(judge(path.join(root, 'none')), [false, false, false])
            assert.strict.deepStrictEqual(judge(path.join(root, 'pf', 'x')), [false, false, false])
        })

        it(`Windows named pipe: [false, false, false] and no connection consumed`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //具名管道路徑只存在於Windows; posix之FIFO以注入之fs驗(下方)
            }
            let p = `\\\\.\\pipe\\wsemi-fsEntryKind-${process.pid}`
            let n = 0
            let srv = net.createServer((c) => {
                n++
                c.end()
            })
            await new Promise((resolve) => srv.listen(p, resolve))
            try {
                assert.strict.deepStrictEqual(judge(p), [false, false, false])
                assert.strict.deepStrictEqual(judge(p.replace('\\\\.\\', '\\\\?\\')), [false, false, false])
                //連線計數: 判定不連上管道; 以一個真連線為對照, 證明計數有鑑別力
                await new Promise((resolve) => setTimeout(resolve, 200))
                assert.strict.strictEqual(n, 0)
                await new Promise((resolve) => {
                    let c = net.connect(p, () => {
                        c.end()
                        resolve()
                    })
                })
                await new Promise((resolve) => setTimeout(resolve, 200))
                assert.strict.strictEqual(n, 1)
            }
            finally {
                await new Promise((resolve) => srv.close(resolve))
            }
        })

    })

    describe(`刪除與建立類依同一判定(懸空連結為「存在而非資料夾或檔案」)`, function() {

        let mkDangling = (name) => {
            let fd = path.join(root, name + '-t')
            fs.mkdirSync(fd)
            let fl = path.join(root, name)
            makeLink(fd, fl)
            fs.rmdirSync(fd)
            return fl
        }
        let exists = (fl) => {
            try {
                fs.lstatSync(fl)
                return true
            }
            catch (err) {
                return false
            }
        }

        it(`fsDeleteFolder of a dangling link returns an Error 'invalid fd: must be a folder or not exist' with code ENOTDIR and leaves it`, function() {
            let fl = mkDangling('dd1')
            let r = fsDeleteFolder(fl)
            assert.strict.deepStrictEqual(errShape(r.error), stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR')) //狀態不合(R-FS-STATEERR-01)
            assert.strict.strictEqual(r.success, undefined)
            assert.ok(exists(fl))
        })

        it(`fsCreateFolder of a dangling link returns an Error 'invalid fd: must be a folder or not exist' with code ENOTDIR`, function() {
            let fl = mkDangling('dd2')
            let r = fsCreateFolder(fl)
            assert.strict.deepStrictEqual(errShape(r.error), stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR')) //狀態不合(R-FS-STATEERR-01)
            assert.ok(exists(fl))
        })

        it(`fsCleanFolder of a dangling link returns an Error 'invalid fd: must be a folder or not exist' with code ENOTDIR`, function() {
            let fl = mkDangling('dd3')
            let r = fsCleanFolder(fl)
            assert.strict.deepStrictEqual(errShape(r.error), stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR')) //狀態不合(R-FS-STATEERR-01)
            assert.ok(exists(fl))
        })

        it(`fsDeleteFile of a dangling link returns an Error 'invalid fp: must be a file or not exist' with code EINVAL`, function() {
            let fl = mkDangling('dd4')
            let r = fsDeleteFile(fl)
            assert.strict.deepStrictEqual(errShape(r.error), stateShape('invalid fp: must be a file or not exist', 'EINVAL')) //狀態不合(R-FS-STATEERR-01)
            assert.ok(exists(fl))
        })

        it(`a missing path is still a success of deletion ('does not exist') (control)`, function() {
            let r1 = fsDeleteFolder(path.join(root, 'nonexistent-d'))
            let r2 = fsDeleteFile(path.join(root, 'nonexistent-f'))
            assert.ok(String(r1.success).startsWith('folder does not exist: '))
            assert.ok(String(r2.success).startsWith('file does not exist: '))
        })

    })

    describe(`注入之fs: 非檔案非連結之特殊項目(具名管道FIFO、socket、裝置檔)`, function() {

        let special = (kind) => ({
            isFile: () => false,
            isDirectory: () => false,
            isSymbolicLink: () => false,
            isFIFO: () => kind === 'fifo',
            isSocket: () => kind === 'socket',
            isCharacterDevice: () => kind === 'cdev',
            isBlockDevice: () => false,
        })
        for (let kind of ['fifo', 'socket', 'cdev']) {
            it(`${kind}: exists true, isFile false, isFolder false (前版皆判為資料夾與檔案)`, function() {
                let st = special(kind)
                let ifs = { statSync: () => st, lstatSync: () => st }
                assert.strict.strictEqual(fsExistsCore('/x/p', { fs: ifs }), true)
                assert.strict.strictEqual(fsIsFileCore('/x/p', { fs: ifs }), false)
                assert.strict.strictEqual(fsIsFolderCore('/x/p', { fs: ifs }), false)
            })
        }

        it(`dangling symbolic link (memory fs): exists true, isFile false, isFolder false`, function() {
            let m = makeMemFs(path.posix, { dirs: ['/a'], links: { '/a/l': '/a/missing' } })
            assert.strict.strictEqual(fsExistsCore('/a/l', { fs: m.fs }), true)
            assert.strict.strictEqual(fsIsFileCore('/a/l', { fs: m.fs }), false)
            assert.strict.strictEqual(fsIsFolderCore('/a/l', { fs: m.fs }), false)
        })

        it(`lstatSync ENOENT/ENOTDIR is false; other lstatSync errors give false from isFile/isFolder even when statSync succeeds (task 917 item 3: no throw, no path)`, function() {
            let mk = (code) => Object.assign(new Error('lstat ' + code), { code })
            let thrower = (code) => () => {
                throw mk(code)
            }
            for (let code of ['ENOENT', 'ENOTDIR']) {
                let ifs = { statSync: () => ({}), lstatSync: thrower(code) }
                assert.strict.strictEqual(fsExistsCore('/x', { fs: ifs }), false)
                assert.strict.strictEqual(fsIsFileCore('/x', { fs: ifs }), false)
                assert.strict.strictEqual(fsIsFolderCore('/x', { fs: ifs }), false)
            }
            let ifsA = { statSync: thrower('EACCES'), lstatSync: thrower('EACCES') }
            assert.strict.deepStrictEqual([fsExistsCore('/x', { fs: ifsA }), fsIsFileCore('/x', { fs: ifsA }), fsIsFolderCore('/x', { fs: ifsA })], [false, false, false])
            //R-FS-ENTRY-01(排程第917項第3項, ds916回饋#10): lstatSync拋出不存在以外之錯誤而statSync可取得者, 判定函數回false(項目本身之種類判不出即為否), 不拋出(修前照拋lstatSync之錯誤, Node原生錯誤之訊息帶路徑); fsExistsCore仍為true(項目存在)
            let ifsB = { statSync: () => ({ isFile: () => true, isDirectory: () => true }), lstatSync: thrower('EPERM') }
            assert.strict.strictEqual(fsExistsCore('/x', { fs: ifsB }), true)
            assert.strict.strictEqual(fsIsFileCore('/x', { fs: ifsB }), false)
            assert.strict.strictEqual(fsIsFolderCore('/x', { fs: ifsB }), false)
        })

        it(`Windows named pipe paths are not passed to the injected fs`, function() {
            let calls = 0
            let st = special('fifo')
            let count = () => {
                calls++
                return st
            }
            let ifs = { statSync: count, lstatSync: count }
            for (let p of ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./pipe/x', '\\\\.\\PIPE\\x']) {
                assert.strict.deepStrictEqual([fsExistsCore(p, { fs: ifs }), fsIsFileCore(p, { fs: ifs }), fsIsFolderCore(p, { fs: ifs })], [false, false, false])
            }
            assert.strict.strictEqual(calls, 0)
        })

    })

})
