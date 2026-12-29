import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import fsGetEntryKind from '../src/fsGetEntryKind.mjs'
import fsGetEntryKindCore from '../src/fsGetEntryKindCore.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import fsIsFileCore from '../src/fsIsFileCore.mjs'
import fsExistsCore from '../src/fsExistsCore.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import chkFsResult from '../src/chkFsResult.mjs'
import { isRedirectDir } from '../src/_fsLink.mjs'
import { kindOne } from '../src/_fsSafe.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'
import { errShape, sysShape } from './tools/fsErrExpect.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))

let MSG_FP = 'invalid fp: must be a non-empty string without NUL'
let MSG_FS = 'invalid opt.fs: must be an object providing lstatSync'
let LABEL = '[wsemi fsGetEntryKind] can not get entry kind'
let SECRET = 'SECRET-path-1081'


//mkErr, Node原生風格之錯誤(message、path帶出路徑)
let mkErr = (code, fp) => Object.assign(new Error(`${code}: operation failed, lstat '${fp}'`), { code, errno: -1, syscall: 'lstat', path: fp })

//statOf, 注入之fs所回之狀態: kind為'link'、'dir'、'file'、'other'(FIFO、socket、裝置檔: 三者皆false)
let statOf = (kind) => ({ isSymbolicLink: () => kind === 'link', isDirectory: () => kind === 'dir', isFile: () => kind === 'file' })

//stubFs, 只提供lstatSync之fs替身(impl回狀態或拋錯), calls記錄被查詢之路徑
let stubFs = (impl) => {
    let calls = []
    return {
        calls,
        fs: {
            lstatSync: (fp, ...a) => {
                calls.push(fp); return impl(fp, ...a)
            }
        }
    }
}

//規格(使用者2026-12-12裁收; 規則帳本R-FS-ENTRYKIND-01): fsGetEntryKind(fp, opt)與fsGetEntryKindCore(fp, opt): 同步取項目種類(不跟進連結), 回{ success: kind }或{ error }
describe(`fsGetEntryKind、fsGetEntryKindCore(第1081項⑧, R-FS-ENTRYKIND-01)`, function() {

    describe(`實體檔案系統: 種類`, function() {

        let root = path.join(__dirname, '_tmp', 'fsGetEntryKind')
        let fd = (...a) => path.join(root, ...a)

        before(function() {
            removeSandbox(root)
            fs.mkdirSync(fd('d'), { recursive: true })
            fs.writeFileSync(fd('a.txt'), 'A')
            fs.linkSync(fd('a.txt'), fd('hard.txt'))
        })
        after(function() {
            removeSandbox(root)
            assert.ok(!fs.existsSync(root))
        })

        it(`不存在(ENOENT)為{ success: 'none' }; 上層不是資料夾(ENOTDIR)為'none'(公開版與Core一致)`, function() {
            for (let f of [(p) => fsGetEntryKind(p), (p) => fsGetEntryKindCore(p, { fs })]) {
                assert.strict.deepStrictEqual(f(fd('nope')), { success: 'none' })
                assert.strict.deepStrictEqual(f(fd('nope', 'deeper', 'x')), { success: 'none' })
                assert.strict.deepStrictEqual(f(fd('a.txt', 'sub')), { success: 'none' }) //a.txt為檔案, 其下之路徑: 上層不是資料夾
            }
        })

        it(`一般檔案為'file', 含硬連結; 實體資料夾為'folder'`, function() {
            for (let f of [(p) => fsGetEntryKind(p), (p) => fsGetEntryKindCore(p, { fs })]) {
                assert.strict.deepStrictEqual(f(fd('a.txt')), { success: 'file' })
                assert.strict.deepStrictEqual(f(fd('hard.txt')), { success: 'file' })
                assert.strict.deepStrictEqual(f(fd('d')), { success: 'folder' })
                assert.strict.deepStrictEqual(f(root), { success: 'folder' })
            }
        })

        it(`指向資料夾之連結(Windows: junction; 其他平台: 符號連結)為'link', 不跟進; 懸空之連結亦為'link'`, function() {
            fs.mkdirSync(fd('tgt'))
            makeLink(fd('tgt'), fd('lnk'))
            assert.strict.deepStrictEqual(fsGetEntryKind(fd('lnk')), { success: 'link' })
            assert.strict.deepStrictEqual(fsGetEntryKindCore(fd('lnk'), { fs }), { success: 'link' })
            assert.strict.deepStrictEqual(fsGetEntryKind(fd('tgt')), { success: 'folder' }) //對照: 指向處本身
            fs.rmdirSync(fd('tgt')) //指向處消失而連結仍在: 懸空
            assert.strict.deepStrictEqual(fsGetEntryKind(fd('lnk')), { success: 'link' })
            assert.strict.deepStrictEqual(fsExistsCore(fd('lnk'), { fs }), true) //同fsExists: 懸空連結仍為存在(連結由after之removeSandbox移除)
        })

        //指向檔案之符號連結(含懸空者): Windows未開啟開發人員模式且非系統管理員者建立不出, 實體檔案系統之案會成為環境相依之略過; 改由下方記憶體fs之「與fsIsFolderCore、fsIsFileCore、fsExistsCore一致」案涵蓋(links: 指向檔案、指向資料夾、懸空), 實體之連結以junction(不需權限)驗

        it(`Windows具名管道路徑不取其狀態而為'other'(本機與遠端寫法; 同fsIsFolderCore)`, function() {
            for (let p of ['\\\\.\\pipe\\wsemi_t1081', '\\\\?\\pipe\\wsemi_t1081', '\\\\srv\\pipe\\wsemi_t1081', '\\\\?\\UNC\\srv\\pipe\\wsemi_t1081']) {
                let s = stubFs(() => {
                    throw new Error('must not be called')
                })
                assert.strict.deepStrictEqual(fsGetEntryKindCore(p, { fs: s.fs }), { success: 'other' }, p)
                assert.strict.deepStrictEqual(s.calls, [], `${p}: lstat is not called`)
                assert.strict.deepStrictEqual(fsGetEntryKind(p), { success: 'other' }, p)
                //既有函數對具名管道皆為false(不取狀態): 「非'none'⇔fsExists為true」之對照不含此類(外審B 20、C 1; 規則帳本R-FS-ENTRYKIND-01規則3之界線①)
                let o = { fs: { lstatSync: s.fs.lstatSync, statSync: s.fs.lstatSync } }
                assert.strict.deepStrictEqual([fsExistsCore(p, o), fsIsFileCore(p, o), fsIsFolderCore(p, o)], [false, false, false], `${p}: the boolean functions give false`)
            }
        })

        it(`Windows之掛載點型目錄連結(lstat回報為資料夾而實際位於他處, R-FS-REALDIR-01)為'link', 其所在資料夾與指向處為'folder'`, function() {
            if (process.platform !== 'win32') {
                this.skip() //此類連結只在Windows; 其他平台以下方之記憶體fs驗
            }
            fs.mkdirSync(fd('mt', 'tgt'), { recursive: true })
            fs.mkdirSync(fd('mt', 'base'))
            if (!makeMountLink(fd('mt', 'tgt'), fd('mt', 'base', 'm'))) {
                this.skip() //取不到磁碟區GUID(如工作目錄在UNC分享上): 無掛載點型目錄連結(同fsDeleteFolder、fsCleanFolder之作法; 外審B 11), 以下方之記憶體fs驗
            }
            assert.strict.deepStrictEqual(fsGetEntryKind(fd('mt', 'base', 'm')), { success: 'link' })
            assert.strict.deepStrictEqual(fsGetEntryKind(fd('mt', 'base')), { success: 'folder' })
            assert.strict.deepStrictEqual(fsGetEntryKind(fd('mt', 'tgt')), { success: 'folder' })
            assert.strict.strictEqual(fsIsFolder(fd('mt', 'base', 'm')), false) //與fsIsFolder一致
            fs.rmdirSync(fd('mt', 'base', 'm'))
        })

        it(`根與延伸前綴(外審C 7; 實體fs, 與fsIsFolder一致): 磁碟根(其他平台為/)與本機之系統管理分享根為'folder'; 延伸前綴之根(其上層無從解析)只為'folder'或{ error }, 不誤歸為'none'、'file'、'link'、'other', 且'folder'⇔fsIsFolder為true`, function() {
            let root = path.parse(__dirname).root
            let one = (p) => {
                let r = fsGetEntryKind(p)
                let isF = fsIsFolder(p)
                if (r.success !== undefined) {
                    assert.strict.strictEqual(r.success, 'folder', `${p}: ${JSON.stringify(r)}`)
                    assert.strict.strictEqual(isF, true, `${p}: fsIsFolder`)
                }
                else {
                    assert.ok(r.error, `${p}: error`)
                    assert.strict.strictEqual(isF, false, `${p}: fsIsFolder agrees with the error`)
                }
                return r
            }
            assert.strict.deepStrictEqual(one(root), { success: 'folder' })
            if (process.platform !== 'win32') {
                return
            }
            let share = `\\\\localhost\\${root[0]}$`
            if (/^[A-Za-z]:\\$/.test(root) && fs.existsSync(share)) {
                assert.strict.deepStrictEqual(one(share), { success: 'folder' }, 'UNC share root')
                one(`\\\\?\\UNC\\localhost\\${root[0]}$`)
            }
            one(`\\\\?\\${root}`)
            one(`\\\\?\\${root.slice(0, 2)}`)
        })

        it(`公開版之回傳物件只含success或error其一; 以chkFsResult取kind或拋錯`, function() {
            assert.strict.deepStrictEqual(Object.keys(fsGetEntryKind(fd('d'))), ['success'])
            assert.strict.deepStrictEqual(Object.keys(fsGetEntryKind(null)), ['error'])
            assert.strict.strictEqual(chkFsResult(fsGetEntryKind(fd('d')), 'cannot get kind'), 'folder')
            assert.strict.throws(() => chkFsResult(fsGetEntryKind(null), 'cannot get kind'), /cannot get kind/)
        })

    })

    describe(`其他種類與lstat之錯誤(替身fs; 與執行平台無關)`, function() {

        it(`FIFO、socket、裝置檔(不是一般檔案、資料夾、連結者)為'other'`, function() {
            let s = stubFs(() => statOf('other'))
            assert.strict.deepStrictEqual(fsGetEntryKindCore('/x/fifo', { fs: s.fs }), { success: 'other' })
            assert.strict.deepStrictEqual(s.calls, ['/x/fifo'], '單一lstat')
        })

        it(`種類對照(link、dir、file、other)與ENOENT、ENOTDIR(任一為none)`, function() {
            let tab = { link: 'link', dir: 'folder', file: 'file', other: 'other' }
            for (let [k, want] of Object.entries(tab)) {
                assert.strict.deepStrictEqual(fsGetEntryKindCore('/x/p', { fs: stubFs(() => statOf(k)).fs }), { success: want }, k)
            }
            for (let code of ['ENOENT', 'ENOTDIR']) {
                assert.strict.deepStrictEqual(fsGetEntryKindCore('/x/p', {
                    fs: stubFs(() => {
                        throw mkErr(code, '/x/p')
                    }).fs
                }), { success: 'none' }, code)
            }
        })

        it(`lstat之其他錯誤(EPERM、EACCES、EBUSY、ELOOP、ENAMETOOLONG、EIO)為{ error }: Error物件、固定訊息'operation failed (code X)'、不帶路徑、code設於error.code, 不歸入任何種類`, function() {
            for (let code of ['EPERM', 'EACCES', 'EBUSY', 'ELOOP', 'ENAMETOOLONG', 'EIO']) {
                let p = `/x/${SECRET}`
                let r = fsGetEntryKindCore(p, {
                    fs: stubFs(() => {
                        throw mkErr(code, p)
                    }).fs
                })
                assert.strict.deepStrictEqual(Object.keys(r), ['error'], code)
                assert.ok(r.error instanceof Error, code)
                assert.strict.strictEqual(r.error.message, `operation failed (code ${code})`)
                assert.strict.strictEqual(r.error.code, code)
                assert.ok(!r.error.message.includes(SECRET) && !r.error.message.includes('/x/'), 'no path in the message')
                assert.ok(!('path' in r.error) && !('syscall' in r.error), 'no path or syscall property')
            }
        })

        it(`lstat拋出非Error之值、無code之錯誤、狀態不合(缺方法、undefined)皆不拋錯而回傳{ error }(恆為truthy)`, function() {
            let thr = (v) => () => {
                throw v
            }
            let cases = [thr(null), thr(undefined), thr('str'), thr(0), thr({ a: 1 }), thr(revoked({})), thr(new Error('plain')), () => undefined, () => ({}), () => ({ isSymbolicLink: () => false })]
            for (let [i, impl] of cases.entries()) {
                let r = null
                assert.doesNotThrow(() => {
                    r = fsGetEntryKindCore('/x/p', { fs: stubFs(impl).fs })
                }, `case ${i}`)
                assert.ok(r.error, `case ${i}: error is truthy`)
                assert.strict.strictEqual(r.success, undefined, `case ${i}: no success`)
            }
        })

        it(`lstatSync回傳null(外審B 17)不是狀態, 亦不是「不存在」(不存在以拋出ENOENT、ENOTDIR表示): 回傳{ error }(固定訊息, 不帶路徑); 不存在照舊為'none'; kindOne同拋(刪除類流程不當成不存在)`, function() {
            let r = fsGetEntryKindCore('/x/p', { fs: stubFs(() => null).fs })
            assert.strict.strictEqual(r.success, undefined)
            assert.ok(r.error instanceof Error)
            assert.strict.strictEqual(r.error.message, 'invalid lstatSync result: must be an object')
            assert.strict.deepStrictEqual(fsGetEntryKindCore('/x/p', {
                fs: stubFs(() => {
                    throw mkErr('ENOENT', '/x/p')
                }).fs
            }), { success: 'none' })
            assert.throws(() => kindOne('/x/p', stubFs(() => null).fs), /invalid lstatSync result/)
        })

        it(`讀取錯誤碼即拋錯之錯誤不視為不存在(ENOENT判定失敗者照錯誤處理), 不拋錯`, function() {
            let e = new Error('x')
            Object.defineProperty(e, 'code', {
                get() {
                    throw new Error('boom')
                }
            })
            let r = fsGetEntryKindCore('/x/p', {
                fs: stubFs(() => {
                    throw e
                }).fs
            })
            assert.ok(r.error && r.success === undefined)
        })

    })

    //第1627項: 名稱取自外部清單者逐一查有無時, 過長之名稱不可能存在, 由呼叫端指定視為不存在; 預設不變
    describe(`opt.tooLongAsNone(第1627項)`, function() {

        let F = `/a/${SECRET}.txt`

        it(`恰為true時, 取項目本身之狀態得ENAMETOOLONG為{ success: 'none' }, 不呼叫funLog; 未給、false與非布林者為{ error }(對照)`, function() {
            let run = (opt) => {
                let logs = []
                let s = stubFs((fp) => {
                    throw mkErr('ENAMETOOLONG', fp)
                })
                let r = fsGetEntryKindCore(F, { fs: s.fs, funLog: (...a) => logs.push(a[0]), ...opt })
                return [r.success, r.error === undefined ? undefined : r.error.message, logs]
            }
            assert.strict.deepStrictEqual(run({ tooLongAsNone: true }), ['none', undefined, []])
            for (let v of [undefined, null, false, 1, 'true', {}]) {
                assert.strict.deepStrictEqual(run({ tooLongAsNone: v }), [undefined, 'operation failed (code ENAMETOOLONG)', [LABEL]], String(v))
            }
        })

        it(`其他錯誤碼不受影響: EPERM、EACCES、EBUSY、ELOOP、EIO仍為{ error }, ENOENT、ENOTDIR仍為'none', 存在之項目照其種類`, function() {
            for (let c of ['EPERM', 'EACCES', 'EBUSY', 'ELOOP', 'EIO']) {
                let s = stubFs((fp) => {
                    throw mkErr(c, fp)
                })
                assert.strict.deepStrictEqual(errShape(fsGetEntryKindCore(F, { fs: s.fs, tooLongAsNone: true }).error), sysShape(c), c)
            }
            for (let c of ['ENOENT', 'ENOTDIR']) {
                let s = stubFs((fp) => {
                    throw mkErr(c, fp)
                })
                assert.strict.deepStrictEqual(fsGetEntryKindCore(F, { fs: s.fs, tooLongAsNone: true }), { success: 'none' }, c)
            }
            assert.strict.deepStrictEqual(fsGetEntryKindCore(F, { fs: stubFs(() => statOf('file')).fs, tooLongAsNone: true }), { success: 'file' })
        })

        it(`只取一次狀態, 由該次之錯誤判定: 第一次為EACCES者即為失敗, 其後才會得ENAMETOOLONG者不影響`, function() {
            let n = 0
            let fsx = {
                lstatSync: (fp) => {
                    n++
                    throw mkErr(n === 1 ? 'EACCES' : 'ENAMETOOLONG', fp)
                },
            }
            assert.strict.deepStrictEqual([errShape(fsGetEntryKindCore(F, { fs: fsx, tooLongAsNone: true }).error), n], [sysShape('EACCES'), 1])
        })

        it(`項目存在(狀態取得到)而核對實際位置得ENAMETOOLONG者不當成不存在: 仍為{ error }`, function() {
            let m = makeMemFs(path.win32, { dirs: ['C:\\w\\d'] })
            let fsx = {
                ...m.fs,
                realpathSync: (fp) => {
                    throw mkErr('ENAMETOOLONG', fp)
                },
            }
            for (let opt of [{ tooLongAsNone: true }, {}]) {
                let r = fsGetEntryKindCore('C:\\w\\d', { fs: fsx, path: path.win32, ...opt })
                assert.strict.deepStrictEqual([r.success, errShape(r.error)], [undefined, sysShape('ENAMETOOLONG')])
            }
        })

        it(`公開版: 實體檔案系統上超過系統上限之路徑, 未給為{ error }(code ENAMETOOLONG), 給true為'none'; 單段超過255字元者給true亦為'none'`, function() {
            let long = path.join(__dirname, 'x'.repeat(40000))
            assert.strict.deepStrictEqual(errShape(fsGetEntryKind(long).error), sysShape('ENAMETOOLONG'))
            assert.strict.deepStrictEqual(fsGetEntryKind(long, { tooLongAsNone: true }), { success: 'none' })
            assert.strict.deepStrictEqual(fsGetEntryKind(path.join(__dirname, 'x'.repeat(300)), { tooLongAsNone: true }), { success: 'none' })
        })
    })

    describe(`第二道核對(R-FS-REALDIR-01; 記憶體fs, Windows語意path.win32)與三態`, function() {

        let p = path.win32
        let init = (extra = {}) => makeMemFs(p, {
            files: { 'C:\\w\\base\\own.txt': 'O', 'C:\\w\\tgt\\s.txt': 'S' },
            dirs: ['C:\\w\\base\\x'],
            mounts: { 'C:\\w\\base\\m': 'C:\\w\\tgt', 'C:\\w\\base\\sib': 'C:\\w\\base\\x' },
            ...extra,
        })

        it(`掛載點型目錄連結(上層之實際位置不同; 或指向同一上層內他項而列舉為連結)為'link', 一般資料夾為'folder'`, function() {
            let m = init()
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base\\m', { fs: m.fs }), { success: 'link' })
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base\\sib', { fs: m.fs }), { success: 'link' })
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base', { fs: m.fs }), { success: 'folder' })
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base\\x', { fs: m.fs }), { success: 'folder' })
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\tgt', { fs: m.fs }), { success: 'folder' })
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base\\own.txt', { fs: m.fs }), { success: 'file' })
        })

        it(`fs未提供realpathSync者不做第二道核對(同fsIsFolderCore之說明): 掛載點為'folder'`, function() {
            let m = init()
            let noReal = { statSync: m.fs.statSync, lstatSync: m.fs.lstatSync }
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base\\m', { fs: noReal }), { success: 'folder' })
        })

        it(`posix語意(path.posix)不做第二道核對`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/tgt/s.txt': 'S' }, mounts: { '/w/base/m': '/w/tgt' } })
            assert.strict.deepStrictEqual(fsGetEntryKindCore('/w/base/m', { fs: m.fs }), { success: 'folder' })
        })

        it(`第二道核對出錯(realpathSync拋錯、readdirSync拋錯)為{ error }(判不出不歸為他種: 不回'link'亦不回'folder'), 訊息不帶路徑`, function() {
            let m = init()
            let badReal = {
                ...m.fs,
                realpathSync: () => {
                    throw mkErr('EPERM', `C:\\w\\${SECRET}`)
                }
            }
            let r1 = fsGetEntryKindCore('C:\\w\\base', { fs: badReal })
            assert.strict.deepStrictEqual([r1.success, r1.error.message, r1.error.code], [undefined, 'operation failed (code EPERM)', 'EPERM'])
            let badList = {
                ...m.fs,
                readdirSync: () => {
                    throw mkErr('EACCES', `C:\\w\\${SECRET}`)
                }
            }
            let r2 = fsGetEntryKindCore('C:\\w\\base\\sib', { fs: badList }) //需列舉上層才能判定之掛載點
            assert.strict.deepStrictEqual([r2.success, r2.error.message, r2.error.code], [undefined, 'operation failed (code EACCES)', 'EACCES'])
            assert.ok(!r1.error.message.includes(SECRET) && !r2.error.message.includes(SECRET))
        })

        it(`realpathSync回傳非字串(undefined、null、數字、物件、陣列; 外審B 6)亦為第二道核對出錯(目標與上層各一): { error }, 不歸為'folder'或'link'; kindOne拋出該原因; 刪除類流程回該原因而不刪除`, function() {
            let m = init()
            let MSG = 'invalid realpathSync result: must be a string'
            for (let bad of [undefined, null, 5, {}, ['C:\\w']]) {
                let name = Array.isArray(bad) ? 'array' : String(bad)
                let allBad = { ...m.fs, realpathSync: () => bad } //目標之實際路徑無效
                let r1 = fsGetEntryKindCore('C:\\w\\base', { fs: allBad })
                assert.strict.deepStrictEqual([r1.success, r1.error instanceof Error && r1.error.message], [undefined, MSG], `target ${name}`)
                let parentBad = { ...m.fs, realpathSync: (q) => (q === 'C:\\w\\base' ? bad : m.fs.realpathSync(q)) } //目標有效而上層之實際路徑無效
                let r2 = fsGetEntryKindCore('C:\\w\\base\\x', { fs: parentBad })
                assert.strict.deepStrictEqual([r2.success, r2.error instanceof Error && r2.error.message], [undefined, MSG], `parent ${name}`)
                assert.throws(() => kindOne('C:\\w\\base', allBad), (e) => e instanceof TypeError && e.message === MSG)
                let rd = fsDeleteFolderSafeCore('C:\\w\\base\\x', { fs: allBad, path: p })
                assert.strict.deepStrictEqual([Object.keys(rd), errShape(rd.error)], [['error'], ['Error', MSG, null]], `delete ${name}`) //讀不到狀態者為原因本身(R-FS-STATE-01)
                assert.ok(m.has('C:\\w\\base\\x'), 'the folder is still there')
            }
            assert.ok(!m.ops.some((o) => /^(rm|rmdir|unlink)/.test(o)), `no delete op: ${m.ops.join(' | ')}`)
            //對照: 字串(Windows形式)為正常核對, 位於原處為'folder'
            assert.strict.deepStrictEqual(fsGetEntryKindCore('C:\\w\\base\\x', { fs: m.fs }), { success: 'folder' })
        })

        it(`第二道核對出錯之原因(原錯誤)經opt.funLog交出恰一次(label固定, 路徑於細節內遮罩)`, function() {
            let m = init()
            let out = []
            let badReal = {
                ...m.fs,
                realpathSync: () => {
                    throw mkErr('EPERM', `C:\\w\\${SECRET}`)
                }
            }
            fsGetEntryKindCore('C:\\w\\base', { fs: badReal, funLog: (label, safe, detail) => out.push([label, safe, detail]) })
            assert.strict.deepStrictEqual(out.length, 1)
            assert.strict.deepStrictEqual([out[0][0], out[0][1].errCode], [LABEL, 'EPERM'])
        })

        it(`刪除類流程維持fail-closed: 同一個realpathSync出錯時不刪除(fsDeleteFolderSafeCore回該錯誤, 無任何rm)`, function() {
            let m = init()
            let badReal = {
                ...m.fs,
                realpathSync: () => {
                    throw mkErr('EPERM', 'C:\\w\\base\\x')
                }
            }
            let r = fsDeleteFolderSafeCore('C:\\w\\base\\x', { fs: badReal, path: p, retries: 0 })
            assert.strict.deepStrictEqual([Object.keys(r), errShape(r.error)], [['error'], sysShape('EPERM')]) //R-FS-STATE-01: 不以種類不符回報
            assert.ok(m.has('C:\\w\\base\\x'), 'the folder is still there')
            assert.ok(!m.ops.some((o) => /^(rm|rmdir|unlink)/.test(o)), `no delete op: ${m.ops.join(' | ')}`)
        })

        it(`kindOne(fp, fs): 核對實際位置出錯者拋出原錯誤, 不歸為'link'(R-FS-STATE-01); 位於他處者為'link', 位於原處者為'dir'`, function() {
            let m = init()
            let boom = mkErr('EPERM', 'x')
            let badReal = {
                ...m.fs,
                realpathSync: () => {
                    throw boom
                }
            }
            assert.throws(() => kindOne('C:\\w\\base', badReal), (e) => e === boom)
            assert.strict.strictEqual(kindOne('C:\\w\\base', m.fs), 'dir')
            assert.strict.strictEqual(kindOne('C:\\w\\base\\m', m.fs), 'link')
        })

        it(`isRedirectDir之st: 只有核對出錯才記錄(位於他處、位於原處、無realpathSync、名稱為'.'皆不記錄); 不給st時行為不變`, function() {
            let m = init()
            let bad = {
                ...m.fs,
                realpathSync: () => {
                    throw new Error('e')
                }
            }
            let run = (fp, f) => {
                let st = { failed: false, err: null }
                let r = isRedirectDir(fp, { fs: f }, st)
                return [r, st.failed]
            }
            assert.strict.deepStrictEqual(run('C:\\w\\base', m.fs), [false, false])
            assert.strict.deepStrictEqual(run('C:\\w\\base\\m', m.fs), [true, false])
            assert.strict.deepStrictEqual(run('C:\\w\\base', bad), [true, true])
            assert.strict.deepStrictEqual(run('C:\\w\\base', { lstatSync: m.fs.lstatSync }), [false, false])
            assert.strict.deepStrictEqual(run('C:\\w\\base\\.', bad), [false, false])
            assert.strict.strictEqual(isRedirectDir('C:\\w\\base', { fs: bad }), true)
            assert.strict.strictEqual(isRedirectDir('C:\\w\\base\\m', { fs: m.fs }), true)
        })

        it(`與fsIsFolderCore、fsIsFileCore、fsExistsCore一致(同一fs、同一狀態): 'folder'⇔fsIsFolderCore、'file'⇔fsIsFileCore、非'none'⇔fsExistsCore`, function() {
            let m = init({ links: { 'C:\\w\\base\\lf': 'C:\\w\\base\\own.txt', 'C:\\w\\base\\ld': 'C:\\w\\base\\x', 'C:\\w\\base\\dang': 'C:\\w\\base\\nowhere' } })
            for (let fp of ['C:\\w\\base', 'C:\\w\\base\\x', 'C:\\w\\base\\own.txt', 'C:\\w\\base\\m', 'C:\\w\\base\\sib', 'C:\\w\\base\\lf', 'C:\\w\\base\\ld', 'C:\\w\\base\\dang', 'C:\\w\\base\\none', 'C:\\w\\tgt']) {
                let o = { fs: m.fs, path: p }
                let k = fsGetEntryKindCore(fp, o).success
                assert.ok(['none', 'file', 'folder', 'link', 'other'].includes(k), `${fp}: ${k}`)
                assert.strict.strictEqual(k === 'folder', fsIsFolderCore(fp, o), `${fp}: folder (${k})`)
                assert.strict.strictEqual(k === 'file', fsIsFileCore(fp, o), `${fp}: file (${k})`)
                assert.strict.strictEqual(k !== 'none', fsExistsCore(fp, o), `${fp}: exists (${k})`)
            }
            assert.strict.deepStrictEqual(['lf', 'ld', 'dang'].map((n) => fsGetEntryKindCore(`C:\\w\\base\\${n}`, { fs: m.fs }).success), ['link', 'link', 'link'])
        })

    })

    describe(`fp無效(R-FS-INVALID-PATH-01之判定, 固定訊息)`, function() {

        let bads = [undefined, null, 0, 1, true, {}, [], ['a'], () => 'a', Buffer.from('a'), new Uint8Array([97]), new URL('file:///a'), Object('a'), Symbol('a'), 10n, '', 'a\0b', '\0', ...hostileValues().map((h) => h.value)]

        it(`非字串、空字串、含NUL字元皆為{ error: '${MSG_FP}' }(公開版與Core), 不回顯值, 不走到fs, 不呼叫funLog`, function() {
            for (let v of bads) {
                let s = stubFs(() => statOf('file'))
                let out = []
                let funLog = (...a) => out.push(a)
                assert.strict.deepStrictEqual(fsGetEntryKindCore(v, { fs: s.fs, funLog }), { error: MSG_FP })
                assert.strict.deepStrictEqual(fsGetEntryKind(v, { funLog }), { error: MSG_FP })
                assert.strict.deepStrictEqual(s.calls, [])
                assert.strict.deepStrictEqual(out, [])
            }
        })

        it(`公開版亦不走到fs(外審B 14): 無效之fp不呼叫內建fs之lstatSync(替換內建fs.lstatSync計數), 有效之fp照呼叫(對照)`, function() {
            let orig = fs.lstatSync
            let n = 0
            fs.lstatSync = function(...a) {
                n++
                return orig.apply(this, a)
            }
            try {
                for (let v of bads) {
                    assert.strict.deepStrictEqual(fsGetEntryKind(v), { error: MSG_FP })
                    assert.strict.deepStrictEqual(fsGetEntryKind(v, { funLog: () => {} }), { error: MSG_FP })
                }
                assert.strict.strictEqual(n, 0, 'invalid fp must not reach lstatSync')
                assert.strict.deepStrictEqual(fsGetEntryKind(__dirname), { success: 'folder' })
                assert.ok(n >= 1, 'a valid fp reaches lstatSync (the counter works)')
            }
            finally {
                fs.lstatSync = orig
            }
            assert.strict.strictEqual(fs.lstatSync, orig)
        })

        it(`無效之fp先於fs相依檢查: Core未給fs時仍回{ error }而不拋錯`, function() {
            assert.strict.deepStrictEqual(fsGetEntryKindCore('', {}), { error: MSG_FP })
            assert.strict.deepStrictEqual(fsGetEntryKindCore(null), { error: MSG_FP })
        })

        it(`有效但不存在之路徑(含空白字串、中文)為'none', 與無效分開`, function() {
            for (let v of [' ', '   ', '中文不存在', 'a'.repeat(50)]) {
                assert.strict.deepStrictEqual(fsGetEntryKindCore(v, {
                    fs: stubFs(() => {
                        throw mkErr('ENOENT', v)
                    }).fs
                }), { success: 'none' })
            }
        })

    })

    describe(`Core之opt.fs缺漏與opt之讀取(R-FS-DEPS-01、K3)`, function() {

        let real = { fs }

        it(`opt.fs缺必要方法(lstatSync)者同步拋出Error('${MSG_FS}'), 不回傳{ error }: 未給opt、{}、fs為null、undefined、空物件、缺lstatSync、lstatSync非函數、fs為函數以外之原始值`, function() {
            let cases = [undefined, {}, { fs: null }, { fs: undefined }, { fs: {} }, { fs: { statSync() {} } }, { fs: { lstatSync: 1 } }, { fs: 'x' }, { fs: 5 }]
            for (let [i, o] of cases.entries()) {
                let call = () => (i === 0 ? fsGetEntryKindCore('/x/p') : fsGetEntryKindCore('/x/p', o))
                assert.strict.throws(call, (e) => e instanceof Error && e.message === MSG_FS, `case ${i}`)
            }
        })

        it(`opt非一般物件(陣列、函數、類別實例、Map、原始值、已撤銷之Proxy)或相依為繼承而來、讀取拋錯者同缺漏而拋出, 即使其帶有可用之fs`, function() {
            class C {
                constructor() {
                    this.fs = fs
                }
            }
            let arr = Object.assign([], real)
            let fn = Object.assign(() => {}, real)
            let inherited = Object.create({ fs })
            let thrower = withGetter({}, 'fs')
            for (let o of [arr, fn, new C(), new Map(), 'x', 7, true, revoked({ fs }), inherited, thrower]) {
                assert.strict.throws(() => fsGetEntryKindCore('/x/p', o), (e) => e.message === MSG_FS)
            }
        })

        it(`一般物件(含Object.create(null)、以存取器給fs者)可用; fs之其他方法未提供者(只有lstatSync)可用`, function() {
            let o1 = Object.create(null)
            o1.fs = fs
            assert.strict.deepStrictEqual(fsGetEntryKindCore(__dirname, o1), { success: 'folder' })
            let calls = 0
            let o2 = {
                get fs() {
                    calls++
                    return { lstatSync: () => statOf('file') }
                }
            }
            assert.strict.deepStrictEqual(fsGetEntryKindCore('/x/p', o2), { success: 'file' })
            assert.strict.strictEqual(calls, 1, 'fs is read once')
        })

        it(`opt.funLog、opt.logDetail於非一般物件之opt為未給(不輸出)、非函數或非true者未給; funLog拋錯或回傳rejected Promise不影響結果`, function() {
            let fsErr = stubFs(() => {
                throw mkErr('EPERM', '/x/p')
            }).fs
            let out = []
            let funLog = (...a) => out.push(a)
            let r1 = fsGetEntryKindCore('/x/p', { fs: fsErr, funLog: 'not fun', logDetail: 'yes' })
            assert.ok(r1.error && out.length === 0)
            let r2 = fsGetEntryKindCore('/x/p', {
                fs: fsErr,
                funLog: () => {
                    throw new Error('log boom')
                }
            })
            assert.strict.strictEqual(r2.error.message, 'operation failed (code EPERM)')
            let r3 = fsGetEntryKindCore('/x/p', { fs: fsErr, funLog: () => Promise.reject(new Error('rej')) })
            assert.strict.strictEqual(r3.error.message, 'operation failed (code EPERM)')
            fsGetEntryKindCore('/x/p', { fs: fsErr, funLog })
            assert.strict.deepStrictEqual([out.length, out[0][0], out[0][1].errCode], [1, LABEL, 'EPERM'])
        })

        it(`lstat出錯之診斷: 每次失敗只交出一次原錯誤, 成功與'none'不交出`, function() {
            let out = []
            let funLog = (...a) => out.push(a)
            let boom = mkErr('EBUSY', `/x/${SECRET}`)
            fsGetEntryKindCore('/x/p', {
                fs: stubFs(() => {
                    throw boom
                }).fs,
                funLog
            })
            assert.strict.deepStrictEqual([out.length, out[0][0], out[0][1].errCode], [1, LABEL, 'EBUSY'])
            fsGetEntryKindCore('/x/p', { fs: stubFs(() => statOf('file')).fs, funLog })
            fsGetEntryKindCore('/x/p', {
                fs: stubFs(() => {
                    throw mkErr('ENOENT', '/x/p')
                }).fs,
                funLog
            })
            assert.strict.strictEqual(out.length, 1)
        })

    })

    describe(`公開版: 固定使用內建fs(不讀opt.fs), opt之讀取(K3)`, function() {

        it(`不讀opt.fs: 給了替身、存取器拋錯、已撤銷者皆不影響, 結果取自內建fs`, function() {
            let s = stubFs(() => {
                throw new Error('must not be called')
            })
            assert.strict.deepStrictEqual(fsGetEntryKind(__dirname, { fs: s.fs }), { success: 'folder' })
            assert.strict.deepStrictEqual(s.calls, [])
            let g = {}
            Object.defineProperty(g, 'fs', {
                get() {
                    throw new Error('fs must not be read')
                },
                enumerable: true
            })
            assert.strict.deepStrictEqual(fsGetEntryKind(__dirname, g), { success: 'folder' })
        })

        it(`opt非一般物件或不可讀(陣列、函數、類別實例、原始值、null、已撤銷之Proxy、各鍵讀取拋錯)時各鍵取預設, 不拋錯`, function() {
            class C {}
            let thrower = withGetter(withGetter({}, 'funLog'), 'logDetail')
            for (let o of [undefined, null, [], () => {}, new C(), 'x', 5, true, revoked({}), thrower, Object.assign([], { funLog: () => {} })]) {
                assert.strict.deepStrictEqual(fsGetEntryKind(__dirname, o), { success: 'folder' })
            }
        })

        it(`內建fs之lstatSync出錯(EPERM)時回{ error }(固定訊息加code, 不帶路徑), 並經opt.funLog交出原錯誤恰一次; 非一般物件之opt之funLog不被呼叫`, function() {
            let orig = fs.lstatSync
            fs.lstatSync = () => {
                throw mkErr('EPERM', `/x/${SECRET}`)
            }
            try {
                let out = []
                let r = fsGetEntryKind('x', { funLog: (...a) => out.push(a) })
                assert.strict.deepStrictEqual([r.error.message, r.error.code, out.length, out[0][0]], ['operation failed (code EPERM)', 'EPERM', 1, LABEL])
                let out2 = []
                let r2 = fsGetEntryKind('x', Object.assign([], { funLog: (...a) => out2.push(a) }))
                assert.strict.strictEqual(r2.error.code, 'EPERM')
                assert.strict.deepStrictEqual(out2, [])
            }
            finally {
                fs.lstatSync = orig
            }
        })

    })

    describe(`單一實作與不改變(R-FS-ENTRYKIND-01)`, function() {

        let src = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', n), 'utf8')

        it(`種類之判定只經_fsSafe之kindOne: Core檔不自行呼叫lstatSync、statSync、realpathSync、readdirSync, 且自_fsSafe匯入kindOne`, function() {
            let s = src('fsGetEntryKindCore.mjs')
            let code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
            assert.ok(/import \{[^}]*\bkindOne\b[^}]*\} from '\.\/_fsSafe\.mjs'/.test(code))
            assert.strict.deepStrictEqual(code.match(/\.(lstatSync|statSync|realpathSync|readdirSync)\b/g), null) //相依檢查之名稱字串('lstatSync')不是呼叫
            assert.ok(/kindOne\(fp, fs, dep\.tooLongAsNone === true\)/.test(code))
        })

        it(`index.mjs匯出fsGetEntryKind與fsGetEntryKindCore(外審B 15; 為整行, 被註解掉者不算)`, function() {
            let c = fs.readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8')
            assert.strict.strictEqual(/^export \{ default as fsGetEntryKind \} from '\.\/fsGetEntryKind\.mjs'\r?$/m.test(c), true)
            assert.strict.strictEqual(/^export \{ default as fsGetEntryKindCore \} from '\.\/fsGetEntryKindCore\.mjs'\r?$/m.test(c), true)
        })

        it(`kindOne之第3個引數(tooLongAsNone)只有fsGetEntryKindCore給: _fsSafe內之呼叫(寫入目標、刪除)皆不給, 過長者照拋; 呼叫站點為fsGetEntryKindCore 1處與_fsSafe 4處`, function() {
            let hits = []
            let sites = {}
            let unparsed = []
            for (let f of fs.readdirSync(path.join(__dirname, '..', 'src')).filter((n) => n.endsWith('.mjs'))) {
                let code = src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
                let simple = [...code.matchAll(/\bkindOne\(([^()]*)\)/g)]
                //引數內含括號之呼叫(如kindOne(fp, getFs()))簡單之正則取不到, 其數量不符即紅(外審C 6): 不得靜默漏掉
                if (simple.length !== (code.match(/\bkindOne\(/g) || []).length) {
                    unparsed.push(f)
                }
                for (let m of simple) {
                    sites[f] = (sites[f] || 0) + 1
                    if (m[1].split(',').length >= 3) {
                        hits.push(f)
                    }
                }
            }
            assert.strict.deepStrictEqual(unparsed, [], 'kindOne之呼叫之引數含括號, 守門之正則無法判定引數數')
            assert.strict.deepStrictEqual([...hits].sort(), ['_fsSafe.mjs', 'fsGetEntryKindCore.mjs'], '_fsSafe之1處為定義')
            assert.strict.deepStrictEqual(sites, { '_fsSafe.mjs': 5, 'fsGetEntryKindCore.mjs': 1 }, '_fsSafe: 定義1處、entryOf 1處、targetKind 1處、removeEntry 2處')
        })

        it(`刪除檔案之Safe流程不受影響(對照: 無第二道核對)`, function() {
            let m = makeMemFs(path.win32, { files: { 'C:\\w\\f.txt': 'F' } })
            let r = fsDeleteFileSafeCore('C:\\w\\f.txt', { fs: m.fs })
            assert.ok(r.success, String(r.error))
            assert.ok(!m.has('C:\\w\\f.txt'))
        })

    })

})
