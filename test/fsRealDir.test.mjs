import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import { fileURLToPath } from 'url'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsExists from '../src/fsExists.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeMountLink, snapshot, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape, stateShape } from './tools/fsErrExpect.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))

let MSG_COPY_TAR = 'invalid copy target: must not be or cross a link inside fpTar'
let MSG_COPY_SRC = 'invalid fpSrc: must not contain a link'
let MSG_SYNC_TAR = 'invalid sync target: must not be or cross a link inside fdTar'
let MSG_SYNC_SRC = 'invalid fdSrc: must not contain a link'


//規格: 規則帳本R-FS-REALDIR-01: lstat回報為資料夾而實際位於他處者(Windows之掛載點型目錄連結)視同連結: 判定為非資料夾、複製與同步拒收、清空只移除其本身
describe(`fs lstat為資料夾而實際位於他處者(掛載點型目錄連結, R-FS-REALDIR-01)`, function() {

    describe(`實體檔案系統(Windows: junction之指向以磁碟區GUID路徑表示; 指向處為本測試之夾具)`, function() {

        let root = path.join(__dirname, '_tmp', 'fsRealDir')
        let n = 0

        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //此類連結只在Windows; 其他平台以下方之記憶體fs驗
            }
            removeSandbox(root)
            fs.mkdirSync(root, { recursive: true })
        })
        after(function() {
            removeSandbox(root)
            assert.ok(!fs.existsSync(root))
        })

        //mk, 建立夾具: tgt(指向處, 含哨兵檔)、base(含own.txt與掛載點型連結m→tgt); 回傳路徑與指向處之快照
        let mk = () => {
            n++
            let d = path.join(root, `c${n}`)
            fs.mkdirSync(path.join(d, 'tgt', 'sub'), { recursive: true })
            fs.writeFileSync(path.join(d, 'tgt', 'sentinel.txt'), 'S')
            fs.writeFileSync(path.join(d, 'tgt', 'sub', 's2.txt'), 'S2')
            fs.mkdirSync(path.join(d, 'base'))
            fs.writeFileSync(path.join(d, 'base', 'own.txt'), 'O')
            let ok = makeMountLink(path.join(d, 'tgt'), path.join(d, 'base', 'm'))
            assert.ok(ok, 'can not create a mount-type junction on this Windows machine') //本機實測可建立(不需系統管理員); 建不出即失敗, 不靜默略過
            let st = fs.lstatSync(path.join(d, 'base', 'm'))
            assert.ok(st.isDirectory() && !st.isSymbolicLink(), 'precondition: lstat reports the link as a folder')
            return { d, tgtSnap: () => snapshot(path.join(d, 'tgt')) }
        }
        let tgt0 = ['f sentinel.txt=S', 'd sub', 'f sub/s2.txt=S2']

        it(`fsIsFolder is false, fsExists is true; fsCreateFolder and fsDeleteFolder return 'invalid fd: must be a folder or not exist' and change nothing`, function() {
            let { d, tgtSnap } = mk()
            let m = path.join(d, 'base', 'm')
            assert.strict.strictEqual(fsIsFolder(m), false)
            assert.strict.strictEqual(fsIsFolder(path.join(d, 'base')), true) //對照
            assert.strict.strictEqual(fsIsFolder(path.join(d, 'tgt')), true) //對照
            assert.strict.strictEqual(fsExists(m), true)
            assert.strict.deepStrictEqual(errShape(fsCreateFolder(m).error), stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR')) //狀態不合(R-FS-STATEERR-01)
            assert.strict.deepStrictEqual(errShape(fsDeleteFolder(m).error), stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR'))
            assert.ok(fs.existsSync(m))
            assert.strict.deepStrictEqual(tgtSnap(), tgt0)
        })

        it(`fsCleanFolder removes only the link itself (the pointed folder is unchanged)`, function() {
            let { d, tgtSnap } = mk()
            let r = fsCleanFolder(path.join(d, 'base'))
            assert.ok(r.success, String(r.error))
            assert.strict.deepStrictEqual(fs.readdirSync(path.join(d, 'base')), [])
            assert.strict.deepStrictEqual(tgtSnap(), tgt0)
        })

        for (let useSync of [true, false]) {

            it(`fsCopyFolder(useSync=${useSync}) into a target containing the link returns '${MSG_COPY_TAR}' and writes nothing`, async function() {
                let { d, tgtSnap } = mk()
                fs.mkdirSync(path.join(d, 'from', 'm'), { recursive: true })
                fs.writeFileSync(path.join(d, 'from', 'm', 'sentinel.txt'), 'COPIED')
                fs.writeFileSync(path.join(d, 'from', 'm', 'new.txt'), 'NEW')
                let r = await fsCopyFolder(path.join(d, 'from'), path.join(d, 'base'), { useSync })
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_TAR, 'EINVAL'))
                assert.strict.deepStrictEqual(tgtSnap(), tgt0)
            })

            it(`fsCopyFolder(useSync=${useSync}) from a source containing the link returns '${MSG_COPY_SRC}' and writes nothing`, async function() {
                let { d, tgtSnap } = mk()
                let r = await fsCopyFolder(path.join(d, 'base'), path.join(d, 'to'), { useSync })
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_SRC, 'EINVAL'))
                assert.ok(!fs.existsSync(path.join(d, 'to', 'm')))
                assert.strict.deepStrictEqual(tgtSnap(), tgt0)
            })

        }

        it(`fsSyncFolder into a target containing the link rejects '${MSG_SYNC_TAR}' and deletes or writes nothing`, async function() {
            let { d, tgtSnap } = mk()
            fs.mkdirSync(path.join(d, 'from', 'm'), { recursive: true })
            fs.writeFileSync(path.join(d, 'from', 'own.txt'), 'O')
            fs.writeFileSync(path.join(d, 'from', 'm', 'new.txt'), 'NEW')
            let err = await fsSyncFolder(path.join(d, 'from'), path.join(d, 'base')).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(err), stateShape(MSG_SYNC_TAR, 'EINVAL'))
            assert.strict.deepStrictEqual(tgtSnap(), tgt0)
        })

        it(`fsSyncFolder from a source containing the link rejects '${MSG_SYNC_SRC}'`, async function() {
            let { d, tgtSnap } = mk()
            fs.mkdirSync(path.join(d, 'to'))
            let err = await fsSyncFolder(path.join(d, 'base'), path.join(d, 'to')).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(err), stateShape(MSG_SYNC_SRC, 'EINVAL'))
            assert.strict.deepStrictEqual(fs.readdirSync(path.join(d, 'to')), [])
            assert.strict.deepStrictEqual(tgtSnap(), tgt0)
        })

        it(`sync and copy without such links behave as before (control)`, async function() {
            let { d } = mk()
            fs.rmdirSync(path.join(d, 'base', 'm')) //移除連結本身
            fs.mkdirSync(path.join(d, 'from', 'x'), { recursive: true })
            fs.writeFileSync(path.join(d, 'from', 'x', 'a.txt'), 'A')
            let b = await fsSyncFolder(path.join(d, 'from'), path.join(d, 'base'))
            assert.strict.strictEqual(b, true)
            assert.strict.deepStrictEqual(snapshot(path.join(d, 'base')), ['d x', 'f x/a.txt=A'])
        })

    })

    describe(`記憶體fs(Windows語意path.win32; 與執行平台無關)`, function() {

        let p = path.win32
        let init = () => makeMemFs(p, {
            files: { 'C:\\w\\tgt\\sentinel.txt': 'S', 'C:\\w\\base\\own.txt': 'O', 'C:\\w\\from\\own.txt': 'O', 'C:\\w\\from\\m\\new.txt': 'NEW' },
            dirs: ['C:\\w\\to'],
            mounts: { 'C:\\w\\base\\m': 'C:\\w\\tgt' },
        })
        let tgtOf = (m) => m.snapshot().filter((s) => s.slice(2).startsWith('C:\\w\\tgt')) //指向處(連結本身之列不計)

        it(`precondition: lstat reports the mount as a folder (not a link) and realpathSync resolves it`, function() {
            let m = init()
            let s = m.fs.lstatSync('C:\\w\\base\\m')
            assert.ok(s.isDirectory() && !s.isSymbolicLink())
            assert.strict.strictEqual(m.fs.realpathSync('C:\\w\\base\\m'), 'C:\\w\\tgt')
        })

        it(`fsIsFolderCore is false for the mount, true for real folders; without realpathSync in fs no second check is made (documented)`, function() {
            let m = init()
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\base\\m', { fs: m.fs, path: p }), false)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\base', { fs: m.fs, path: p }), true)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\tgt', { fs: m.fs, path: p }), true)
            let noReal = { statSync: m.fs.statSync, lstatSync: m.fs.lstatSync }
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\base\\m', { fs: noReal, path: p }), true)
        })

        it(`posix semantics (path.posix) do not apply the second check (no such links on posix)`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/tgt/s.txt': 'S' }, mounts: { '/w/base/m': '/w/tgt' } })
            assert.strict.strictEqual(fsIsFolderCore('/w/base/m', { fs: m.fs, path: path.posix }), true)
        })

        it(`a realpathSync that throws makes the folder judged as not a real folder (fail closed)`, function() {
            let m = init()
            let bad = {
                ...m.fs,
                realpathSync: () => {
                    throw Object.assign(new Error('x'), { code: 'EPERM' })
                },
            }
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\base', { fs: bad, path: p }), false)
        })

        it(`fsCleanFolderCore removes only the mount itself with rmdirSync`, function() {
            let m = init()
            let r = fsCleanFolderCore('C:\\w\\base', { fs: m.fs, path: p })
            assert.ok(r.success, String(r.error))
            assert.strict.deepStrictEqual(tgtOf(m), ['d C:\\w\\tgt', 'f C:\\w\\tgt\\sentinel.txt=S'])
            assert.ok(m.ops.includes('rmdir C:\\w\\base\\m'))
            assert.ok(!m.has('C:\\w\\base\\m'))
        })

        it(`fsCleanFolderCore returns the deps message when rmdirSync is missing and the mount is met`, function() {
            let m = init()
            let fsNo = { ...m.fs }
            delete fsNo.rmdirSync
            let r = fsCleanFolderCore('C:\\w\\base', { fs: fsNo, path: p })
            assert.strict.strictEqual(r.error, 'invalid opt.fs: must be an object providing rmdirSync')
            assert.strict.deepStrictEqual(tgtOf(m), ['d C:\\w\\tgt', 'f C:\\w\\tgt\\sentinel.txt=S'])
        })

        for (let useSync of [true, false]) {

            it(`fsCopyFolderCore(useSync=${useSync}) into a target containing the mount returns '${MSG_COPY_TAR}'`, async function() {
                let m = init()
                let r = await fsCopyFolderCore('C:\\w\\from', 'C:\\w\\base', { fs: m.fs, path: p, useSync })
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_TAR, 'EINVAL'))
                assert.strict.deepStrictEqual(tgtOf(m), ['d C:\\w\\tgt', 'f C:\\w\\tgt\\sentinel.txt=S'])
                assert.ok(!m.ops.some((o) => o.startsWith('write') || o.startsWith('mkdir')))
            })

            it(`fsCopyFolderCore(useSync=${useSync}) from a source containing the mount returns '${MSG_COPY_SRC}'`, async function() {
                let m = init()
                let r = await fsCopyFolderCore('C:\\w\\base', 'C:\\w\\to', { fs: m.fs, path: p, useSync })
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_SRC, 'EINVAL'))
                assert.ok(!m.ops.some((o) => o.startsWith('write') || o.startsWith('mkdir')))
            })

            it(`fsCopyFolderCore(useSync=${useSync}) rejects a mount that appears in the target after the pre-check (guard at write time)`, async function() {
                let m = makeMemFs(p, { files: { 'C:\\w\\tgt\\s.txt': 'S', 'C:\\w\\from\\a\\x.txt': 'X', 'C:\\w\\from\\b.txt': 'B' }, dirs: ['C:\\w\\to'] })
                let lst = m.fs.lstatSync
                //事前走訪讀C:\w\from\a一次(第1次), 複製期間再讀(第2次): 於第2次置換目標為掛載點型連結(他行程改動)
                let count = 0
                let fsHook = {
                    ...m.fs,
                    lstatSync: (fp, ...a) => {
                        if (fp === 'C:\\w\\from\\a') {
                            count++
                            if (count === 2) {
                                m.setMount('C:\\w\\to\\a', 'C:\\w\\tgt')
                            }
                        }
                        return lst(fp, ...a)
                    },
                }
                let r = await fsCopyFolderCore('C:\\w\\from', 'C:\\w\\to', { fs: fsHook, path: p, useSync })
                assert.ok(count >= 2, 'precondition: replaced during the copy')
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_TAR, 'EINVAL'))
                assert.strict.deepStrictEqual(tgtOf(m), ['d C:\\w\\tgt', 'f C:\\w\\tgt\\s.txt=S'])
            })

            it(`fsCopyFolderCore(useSync=${useSync}) rejects a source folder replaced by a mount after the pre-check (check at copy time) and writes nothing of the pointed folder`, async function() {
                let m = makeMemFs(p, { files: { 'C:\\w\\tgt\\s.txt': 'S', 'C:\\w\\from\\a\\x.txt': 'X', 'C:\\w\\from\\b.txt': 'B' }, dirs: ['C:\\w\\to'] })
                let lst = m.fs.lstatSync
                //事前走訪讀C:\w\from\a一次(第1次); 複製期間讀取之前(第2次)把來源之該資料夾換成指向tgt之掛載點型連結
                let count = 0
                let fsHook = {
                    ...m.fs,
                    lstatSync: (fp, ...a) => {
                        if (fp === 'C:\\w\\from\\a') {
                            count++
                            if (count === 2) {
                                m.setMount('C:\\w\\from\\a', 'C:\\w\\tgt')
                            }
                        }
                        return lst(fp, ...a)
                    },
                }
                let r = await fsCopyFolderCore('C:\\w\\from', 'C:\\w\\to', { fs: fsHook, path: p, useSync })
                assert.ok(count >= 2, 'precondition: replaced during the copy')
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_SRC, 'EINVAL'))
                assert.ok(!m.has('C:\\w\\to\\a\\s.txt'))
            })

        }

        it(`fsSyncFolderCore into a target containing the mount rejects '${MSG_SYNC_TAR}' before any delete or write`, async function() {
            let m = init()
            let err = await fsSyncFolderCore('C:\\w\\from', 'C:\\w\\base', { fs: m.fs, path: p, crypto }).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(err), stateShape(MSG_SYNC_TAR, 'EINVAL'))
            assert.strict.deepStrictEqual(tgtOf(m), ['d C:\\w\\tgt', 'f C:\\w\\tgt\\sentinel.txt=S'])
            assert.ok(!m.ops.some((o) => /^(write|unlink|rm|rmdir|mkdir) /.test(o)))
        })

        it(`fsSyncFolderCore from a source containing the mount rejects '${MSG_SYNC_SRC}'`, async function() {
            let m = init()
            let err = await fsSyncFolderCore('C:\\w\\base', 'C:\\w\\to', { fs: m.fs, path: p, crypto }).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(err), stateShape(MSG_SYNC_SRC, 'EINVAL'))
            assert.ok(!m.ops.some((o) => /^(write|unlink|rm|rmdir|mkdir) /.test(o)))
        })

        it(`fsSyncFolderCore whose target is a deeper path through a mount in a middle segment rejects '${MSG_SYNC_TAR}'`, async function() {
            let m = makeMemFs(p, {
                files: { 'C:\\w\\tgt\\deep\\old.txt': 'OLD', 'C:\\w\\from\\m\\deep\\n.txt': 'N' },
                dirs: ['C:\\w\\base'],
                mounts: { 'C:\\w\\base\\m': 'C:\\w\\tgt' },
            })
            let err = await fsSyncFolderCore('C:\\w\\from', 'C:\\w\\base', { fs: m.fs, path: p, crypto }).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(err), stateShape(MSG_SYNC_TAR, 'EINVAL'))
            assert.strict.strictEqual(m.read('C:\\w\\tgt\\deep\\old.txt'), 'OLD')
        })

    })

})
