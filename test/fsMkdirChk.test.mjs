import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { scanDir, selfcheck, SELF } from './tools/fsMkdirChkScan.mjs'
import * as fcf from '../src/fsCreateFolderCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsCreateFileCore from '../src/fsCreateFileCore.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'


//規則: R-FS-MKDIR-CHK-01(sgud/rule/rulebook_fsdiag.md)
//  1. 建立資料夾(fsCreateFolderCore、createFolderWith、fsCreateFolder)之結果物件不得被丟棄; 允許清單為其後另以狀態核對可用者(fsEvem、fsTask、fsTaskCp)與刻意不改者(fsSrlog)
//  2. 以「該資料夾須可用」為前提之內部呼叫改用createFolderRaw: 已為資料夾者不動, 否則mkdirSync(recursive), 任何錯誤原樣拋出
//  夾具在test/_tmp/fsMkdirChk之下, after清除(linkSandbox.removeSandbox)
let fdBase = path.resolve('./test/_tmp/fsMkdirChk')


//ALLOW, 允許丟棄回傳之站點(檔 → 筆數): fsEvem、fsTask、fsTaskCp其後以狀態核對資料夾可用(不可用即走各自之錯誤通道), fsSrlog刻意不改(待辦, 見規則帳本)
let ALLOW = { 'fsEvem.mjs': 1, 'fsSrlog.mjs': 1, 'fsTask.mjs': 1, 'fsTaskCp.mjs': 1 }

//BLIND, 盲點寫法之出現處(檔 → 筆數): 兩檔之動態import來源非字面值(與建立資料夾無關), 釘住以使新增之盲點寫法現形
let BLIND = { 'downloadExcelFileFromData.mjs': 1, 'execJsCode.mjs': 1 }


describe(`建立資料夾之回傳須被處理(R-FS-MKDIR-CHK-01)`, function() {

    describe(`盤點(test/tools/fsMkdirChkScan.mjs)`, function() {

        it(`the scanner should pass its blind-spot self check (aliases, nested blocks, void, sequence, optional call, logical, conditional, await, unused declaration, for, comments, strings, namespace and dynamic imports)`, function() {
            //R-FS-MKDIR-CHK-01 盤點: 掃描器本身之盲點寫法各一正例
            assert.strict.deepStrictEqual(selfcheck(), [])
            assert.ok(SELF.length >= 21, 'self cases')
        })

        it(`./src should have no discarded result except the allow list, no unknown reference and only the pinned blind spots`, function() {
            let { n, files } = scanDir(path.resolve('./src'))
            //範圍檢查: 掃描檔數須為src之全部.mjs(數百檔), 0或明顯偏少即範圍壞了
            assert.ok(n >= 600, `scanned ${n} files`)
            //已知正例先驗: fsSrlog丟棄回傳1處須被掃到(掃描回空不等於沒有)
            assert.strict.deepStrictEqual(files['fsSrlog.mjs'] && files['fsSrlog.mjs'].discarded.length, 1)
            let discarded = {}
            let unknown = {}
            let blind = {}
            for (let [name, r] of Object.entries(files)) {
                if (r.discarded.length > 0) {
                    discarded[name] = r.discarded.length
                }
                if (r.unknown.length > 0) {
                    unknown[name] = r.unknown.length
                }
                if (r.blind.length > 0) {
                    blind[name] = r.blind.length
                }
            }
            //規則1: 丟棄回傳者逐檔計數等於允許清單(新增或消失皆失敗)
            assert.strict.deepStrictEqual(discarded, ALLOW)
            assert.strict.deepStrictEqual(unknown, {})
            assert.strict.deepStrictEqual(blind, BLIND)
        })

    })

    describe(`createFolderRaw(規則2)`, function() {

        before(function() {
            removeSandbox(fdBase)
            fs.mkdirSync(fdBase, { recursive: true })
        })

        after(function() {
            removeSandbox(fdBase)
        })

        //spyFs, 記錄方法呼叫; strict為true者任何方法被呼叫即記錄並拋出(證明不碰fs)
        let spyFs = (base, strict) => {
            let calls = []
            let o = {}
            for (let k of ['statSync', 'lstatSync', 'mkdirSync', 'realpathSync', 'existsSync', 'readdirSync']) {
                o[k] = (...args) => {
                    calls.push(k)
                    if (strict) {
                        throw new Error('must not be called')
                    }
                    return base[k](...args)
                }
            }
            if (base && base.realpathSync && base.realpathSync.native) {
                o.realpathSync.native = (...args) => {
                    calls.push('realpathSync.native')
                    return base.realpathSync.native(...args)
                }
            }
            return { fs: o, calls }
        }

        it(`should not touch fs for '' (no folder to create, R-FS-PARENT-01 rule 3), a non-string, a path with NUL and a local named pipe namespace`, function() {
            for (let fd of ['', undefined, null, 5, 'a\0b', '\\\\.\\pipe\\a', '\\\\?\\pipe\\x']) {
                let s = spyFs(fs, true)
                assert.strict.deepStrictEqual(fcf.createFolderRaw(fd, s.fs), undefined, String(fd))
                assert.strict.deepStrictEqual(s.calls, [], String(fd))
            }
        })

        it(`should not call mkdirSync for an existing folder and a link to a folder (written through the link as before)`, function() {
            let fdReal = path.join(fdBase, 'real')
            fs.mkdirSync(fdReal, { recursive: true })
            let fdLink = path.join(fdBase, 'lk')
            makeLink(fdReal, fdLink)
            for (let fd of [fdReal, fdLink]) {
                let s = spyFs(fs, false)
                fcf.createFolderRaw(fd, s.fs)
                assert.ok(!s.calls.includes('mkdirSync'), fd)
            }
        })

        it(`should create a missing folder (recursive)`, function() {
            let fd = path.join(fdBase, 'n1', 'n2')
            fcf.createFolderRaw(fd, fs)
            assert.strict.deepStrictEqual(fs.statSync(fd).isDirectory(), true)
        })

        it(`should throw the native error as is: EEXIST for a path that is a file, ENOTDIR for a path whose parent is a file`, function() {
            let fp = path.join(fdBase, 'f.txt')
            fs.writeFileSync(fp, 'f')
            let codeOf = (fd) => {
                try {
                    fcf.createFolderRaw(fd, fs)
                    return 'no throw'
                }
                catch (err) {
                    return err instanceof Error ? err.code : `non-Error ${typeof err}`
                }
            }
            assert.strict.deepStrictEqual([codeOf(fp), codeOf(path.join(fp, 'sub'))], ['EEXIST', 'ENOTDIR'])
        })

        it(`should rethrow the very error thrown by mkdirSync (identity, not sanitized)`, function() {
            let e = Object.assign(new Error('EPERM: operation not permitted, mkdir'), { code: 'EPERM', path: 'p' })
            let fsx = {
                ...fs,
                mkdirSync: () => {
                    throw e
                }
            }
            let got = null
            try {
                fcf.createFolderRaw(path.join(fdBase, 'm1'), fsx)
            }
            catch (err) {
                got = err
            }
            assert.ok(got === e, 'same error object')
        })

        it(`should throw the deps description string when mkdirSync is needed but missing, and not check it when the folder exists`, function() {
            let { mkdirSync, ...noMk } = fs //eslint-disable-line no-unused-vars
            let got = null
            try {
                fcf.createFolderRaw(path.join(fdBase, 'm2'), noMk)
            }
            catch (err) {
                got = err
            }
            assert.strict.deepStrictEqual(got, 'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync')
            //已存在者不需mkdirSync, 不檢查
            assert.strict.deepStrictEqual(fcf.createFolderRaw(fdBase, noMk), undefined)
        })

    })

    describe(`經Core之相依缺漏(規則2; rulebook_breaking_111on第124項③)`, function() {

        after(function() {
            removeSandbox(fdBase)
        })

        it(`fsWriteTextCore with an injected fs without mkdirSync: a missing parent gives the deps description (nothing created, no diag); an existing parent writes as before`, function() {
            let { mkdirSync, ...noMk } = fs //eslint-disable-line no-unused-vars
            let root = path.join(fdBase, 'core-deps')
            removeSandbox(root)
            fs.mkdirSync(root, { recursive: true })
            let calls = 0
            let funLog = () => {
                calls++
            }
            let r = fsWriteTextCore(path.join(root, 'sub', 'a.txt'), 'x', { fs: noMk, funLog })
            assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync' })
            assert.strict.deepStrictEqual(fs.existsSync(path.join(root, 'sub')), false)
            assert.strict.deepStrictEqual(calls, 0)
            //上層已存在: 不需mkdirSync, 照常寫入
            let r2 = fsWriteTextCore(path.join(root, 'b.txt'), 'y', { fs: noMk, funLog })
            assert.strict.deepStrictEqual([r2.error, fs.readFileSync(path.join(root, 'b.txt'), 'utf8')], [undefined, 'y'])
        })

    })

    //各站之接線(規則2; 同一實作套到各處之逐站案): 注入之mkdirSync對「須建立之上層」首次呼叫拋EPERM, 回傳(或reject)之碼須為EPERM
    //  鑑別: 改回丟棄建立之結果(修前)者, 其後之開檔、改名、複製於上層不存在時得ENOENT, 子資料夾之步驟則於其下之檔案步驟建成而成功, 皆與EPERM可分(逐站變異見ws1043b報告)
    //  fsDownloadFileCore之站點由test/fsDownloadFile.test.mjs之DL06覆蓋(需夾具伺服器); fsCleanFolderCore維持修前之fsCreateFolderCore(其B6見fsDiagOut)
    describe(`各站建立上層失敗回建立之碼(規則2)`, function() {

        after(function() {
            removeSandbox(fdBase)
        })

        //ROWS, [案名, 須建立而失敗之上層(相對夾具根), 呼叫(J為夾具內之路徑組合, fsx為注入之fs)]
        let ROWS = [
            ['fsCopyFileCore sync', ['n'], (J, fsx) => fsCopyFileCore(J('a.txt'), J('n', 'a.txt'), { fs: fsx, path, useSync: true })],
            ['fsCopyFileCore async', ['n'], (J, fsx) => fsCopyFileCore(J('a.txt'), J('n', 'a.txt'), { fs: fsx, path, useSync: false })],
            ['fsCopyFolderCore sync, parent of a file (fpTar)', ['n'], (J, fsx) => fsCopyFolderCore(J('src'), J('n'), { fs: fsx, path, useSync: true })],
            ['fsCopyFolderCore async, parent of a file (fpTar)', ['n'], (J, fsx) => fsCopyFolderCore(J('src'), J('n'), { fs: fsx, path, useSync: false })],
            ['fsCopyFolderCore sync, sub folder', ['n', 'sub'], (J, fsx) => fsCopyFolderCore(J('src2'), J('n'), { fs: fsx, path, useSync: true })],
            ['fsCopyFolderCore async, sub folder', ['n', 'sub'], (J, fsx) => fsCopyFolderCore(J('src2'), J('n'), { fs: fsx, path, useSync: false })],
            ['fsCreateFileCore', ['n'], (J, fsx) => fsCreateFileCore(J('n', 'c.txt'), 'c', { fs: fsx, path })],
            ['fsRenameFileCore', ['n'], (J, fsx) => fsRenameFileCore(J('a.txt'), J('n', 'a.txt'), { fs: fsx, path })],
            ['fsRenameFolderCore', ['n'], (J, fsx) => fsRenameFolderCore(J('src'), J('n', 'src'), { fs: fsx, path })],
            ['fsWriteTextCore', ['n'], (J, fsx) => fsWriteTextCore(J('n', 'w.txt'), 'w', { fs: fsx, path })],
            ['fsAppendLineCore', ['n'], (J, fsx) => fsAppendLineCore(J('n', 'w.txt'), 'w', { fs: fsx, path })],
            ['fsMergeFilesCore', ['n'], (J, fsx) => fsMergeFilesCore([J('a.txt')], J('n', 'm.bin'), { fs: fsx, path })],
        ]

        //outcome, 結果物件取error之code, reject者(fsMergeFilesCore)取其說明字串
        let outcome = async (run) => {
            try {
                let r = await run()
                return r && r.error instanceof Error ? `code ${r.error.code}` : `result ${JSON.stringify(r)}`
            }
            catch (err) {
                return `reject ${String(err)}`
            }
        }

        for (let [name, rel, run] of ROWS) {
            it(`${name}: a failed creation of the parent gives its code (EPERM), the target not written`, async function() {
                let root = path.join(fdBase, 'sites', name.replace(/[^A-Za-z0-9]+/g, '-'))
                removeSandbox(root)
                for (let [f, c] of [['a.txt', 'a'], ['src/b.txt', 'b'], ['src2/sub/x.txt', 'x']]) {
                    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
                    fs.writeFileSync(path.join(root, f), c)
                }
                let J = (...a) => path.join(root, ...a)
                let fdFail = J(...rel)
                let hit = 0
                let fsx = {
                    ...fs,
                    mkdirSync: (p, ...a) => {
                        if (hit === 0 && path.resolve(String(p)) === fdFail) {
                            hit++
                            throw Object.assign(new Error(`EPERM: operation not permitted, mkdir '${p}'`), { code: 'EPERM', errno: -4048, syscall: 'mkdir', path: p })
                        }
                        return fs.mkdirSync(p, ...a)
                    },
                }
                let got = await outcome(() => run(J, fsx))
                assert.strict.deepStrictEqual(hit, 1, 'the injected failure must be hit')
                assert.strict.deepStrictEqual(got, name === 'fsMergeFilesCore' ? 'reject operation failed (code EPERM)' : 'code EPERM')
                assert.strict.deepStrictEqual(fs.existsSync(fdFail), false)
            })
        }

    })

})
