import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsIsFile from '../src/fsIsFile.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsDeleteFolderCore from '../src/fsDeleteFolderCore.mjs'
import { runFsFail, ev, ev0, rErr, itOptUnreadable } from './tools/fsFailRun.mjs'
import { recFs, PROTECTED, NOT_PROTECTED } from './tools/fsDelSafeKit.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeMountLink } from './tools/linkSandbox.mjs'


describe(`fsDeleteFolder`, function() {

    let test = () => {

        let ms = []

        let fdt = './_test_fsDeleteFolder'

        fsCreateFolder(fdt) //創建臨時任務資料夾

        let rfl = fsCreateFile(`${fdt}/abc/abc.txt`, 'abc', { encoding: 'utf8' })
        // console.log('rfl', rfl)
        ms.push({ 'fsCreateFile(before)': rfl })

        let rfd = fsCreateFolder(`${fdt}/def/mno`)
        // console.log('rfd', rfd)
        ms.push({ 'fsCreateFolder(before)': rfd })

        let b1 = fsIsFile(`${fdt}/abc/abc.txt`)
        // console.log('fsIsFile(before)', b1)
        ms.push({ 'fsIsFile(before)': b1 })

        let b2 = fsIsFolder(`${fdt}/def/mno`)
        // console.log('fsIsFolder(before)', b2)
        ms.push({ 'fsIsFolder(before)': b2 })

        fsDeleteFolder(fdt)

        let b3 = fsIsFile(`${fdt}/abc/abc.txt`)
        // console.log('fsIsFile(after)', b3)
        ms.push({ 'fsIsFile(after)': b3 })

        let b4 = fsIsFolder(`${fdt}/def/mno`)
        // console.log('fsIsFolder(after)', b4)
        ms.push({ 'fsIsFolder(after)': b4 })

        // console.log('ms', ms)
        return ms
    }
    // test()
    // rfl { success: 'done: ./_test_fsDeleteFolder/abc/abc.txt' }
    // rfd { success: 'done: ./_test_fsDeleteFolder/def/mno' }
    // fsIsFile(before) true
    // fsIsFolder(before) true
    // fsIsFile(after) false
    // fsIsFolder(after) false
    let ms = [
        {
            'fsCreateFile(before)': { success: 'done: ./_test_fsDeleteFolder/abc/abc.txt' }
        },
        {
            'fsCreateFolder(before)': { success: 'done: ./_test_fsDeleteFolder/def/mno' }
        },
        { 'fsIsFile(before)': true },
        { 'fsIsFolder(before)': true },
        { 'fsIsFile(after)': false },
        { 'fsIsFolder(after)': false }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsDeleteFolderCore 結果物件(R-FS-RESULT-01)`, function() {

    //於獨立子行程執行(test/tools/fsFailRunner.mjs之RO26、RO32), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除; 結果物件經執行器之dv描述
    this.timeout(60000)

    it(`RO26 should return a truthy error ('null' / 'undefined' / the Error object) when the injected fs.rmSync throws null, undefined or an Error`, function() {
        let { r } = runFsFail('RO26')
        //R-FS-RESULT-01 規則5: error恆為truthy, 捕捉之值為Error者原樣, null、undefined等非Error非字串之值經_errToStr轉字串(原{ error: null }、{ error: undefined })
        assert.strict.deepStrictEqual({ null: r.out.null, undefined: r.out.undefined, Error: r.out.Error, ...ev(r) }, {
            null: rErr('null'),
            undefined: rErr('undefined'),
            Error: rErr('Error: boom', true),
            ...ev0,
        })
    })

    it(`RO32 should return { error } instead of throwing synchronously when the injected fs.lstatSync of the pre-check throws`, function() {
        let { r } = runFsFail('RO32')
        //R-FS-RESULT-01 規則7: 前置檢查在try內, 不同步拋出
        //R-FS-ENTRY-01(排程第917項第3項): 判定函數(fsIsFolderCore)於lstatSync拋出不存在以外之錯誤時回false而不拋錯, 前置檢查依「已存在而非資料夾」回固定訊息, 不刪除(修前為lstatSync之錯誤原樣'Error: lstat boom'、'null')
        assert.strict.deepStrictEqual({ Error: r.out.Error, null: r.out.null, ...ev(r) }, {
            Error: rErr('invalid fd: must be a folder or not exist'),
            null: rErr('invalid fd: must be a folder or not exist'),
            ...ev0,
        })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-RESULT-01 規則7); 對外fsDeleteFolder不收opt
    itOptUnreadable('fsDeleteFolderCore', 'result')

})


describe(`fsDeleteFolderCore 受保護路徑(R-FS-PROTECTED-01, ws765b)`, function() {

    it(`should reject every protected path form (root, drive root, UNC share root, '.', '..', …) without any fs call, keeping the result shape (no absent key)`, function() {
        //JSDoc @returns: 受保護路徑不查狀態即回傳'invalid fd: must be a folder or not exist', 不刪除(只記錄之替身, 不以真實fs呼叫)
        for (let p of PROTECTED) {
            let rec = recFs('dir')
            assert.strict.deepStrictEqual({ p, r: fsDeleteFolderCore(p, { fs: rec.fs, path }), calls: rec.calls }, { p, r: { error: 'invalid fd: must be a folder or not exist' }, calls: [] })
        }
        for (let p of NOT_PROTECTED) {
            let rec = recFs('dir')
            let r = fsDeleteFolderCore(p, { fs: rec.fs, path }) //ws765c起另需opt.path(rmTree之join)
            assert.strict.deepStrictEqual({ p, r, rm: rec.calls.filter((c) => c[0] === 'rmSync').length }, { p, r: { success: 'done: ' + p }, rm: 1 })
        }
    })

})


describe(`fsDeleteFolderCore 經rmTree: 其內之掛載點型目錄連結先只移除(R-FS-REALDIR-01, ws765c)`, function() {

    //JSDoc opt.fs: 資料夾內之項目先走訪, lstat為資料夾而實際位於他處者(Windows之掛載點型目錄連結; 含其內各層之子資料夾內者)以rmdirSync只移除該項目本身、不進入, 再以rmSync遞迴刪除(與fsDeleteFolderSafeCore、fsCleanFolderCore同一實作)
    //記憶體fs(path.win32語意, 與平台無關; 只在記憶體內操作): C:\w\d之下有直接之掛載點m0與深層之a\b\m, 皆指向d之外之C:\w\out
    let W = path.win32
    let mk = () => makeMemFs(W, {
        dirs: ['C:\\w\\d\\a\\b', 'C:\\w\\out\\sub'],
        files: { 'C:\\w\\d\\a\\f.txt': 'f', 'C:\\w\\d\\g.txt': 'g', 'C:\\w\\out\\keep.txt': 'keep', 'C:\\w\\out\\sub\\deep.txt': 'deep' },
        mounts: { 'C:\\w\\d\\m0': 'C:\\w\\out', 'C:\\w\\d\\a\\b\\m': 'C:\\w\\out' },
    })
    let MOUNTS = ['C:\\w\\d\\m0', 'C:\\w\\d\\a\\b\\m']

    //worstRm, 模擬「遞迴刪除會進入其內之掛載點型目錄連結」之Node版本(本機Node 24實測不進入; 規格不依賴Node版本): 仍為連結之掛載點, 先刪除其指向處再刪除
    let worstFs = (m) => ({
        ...m.fs,
        rmSync: (fp, o) => {
            for (let ml of MOUNTS) {
                if (m.isLink(ml) && (ml === W.resolve(fp) || ml.startsWith(W.resolve(fp) + '\\'))) {
                    m.fs.rmSync('C:\\w\\out', o)
                }
            }
            return m.fs.rmSync(fp, o)
        },
    })

    it(`should keep the content outside (pointed by direct and deep mount-point links) even when the recursive delete would enter such links, and remove the folder`, function() {
        //端到端不變式: 刪除fd不得刪到fd以外之內容(指向處C:\w\out); 修前直接遞迴刪除整棵樹, 依Node版本會進入連結而刪除指向處
        let m = mk()
        let outBefore = m.outsideOf('C:\\w\\d')
        let r = fsDeleteFolderCore('C:\\w\\d', { fs: worstFs(m), path: W })
        assert.strict.deepStrictEqual(r, { success: 'done: C:\\w\\d' })
        assert.strict.deepStrictEqual(m.outsideOf('C:\\w\\d'), outBefore)
        assert.strict.deepStrictEqual([m.has('C:\\w\\d'), m.read('C:\\w\\out\\keep.txt'), m.read('C:\\w\\out\\sub\\deep.txt')], [false, 'keep', 'deep'])
    })

    it(`should remove each mount-point link with rmdirSync (direct and deep) before the single recursive delete of fd`, function() {
        //JSDoc: 以rmdirSync只移除該項目本身, 再以rmSync遞迴刪除; 刪除之順序與對象為規格之可觀察部分(ops為記憶體fs記錄之實際刪除)
        let m = mk()
        let r = fsDeleteFolderCore('C:\\w\\d', { fs: m.fs, path: W })
        assert.strict.deepStrictEqual(r, { success: 'done: C:\\w\\d' })
        assert.strict.deepStrictEqual(m.ops.filter((s) => /^(rmdir|rm|unlink) /.test(s)), ['rmdir C:\\w\\d\\a\\b\\m', 'rmdir C:\\w\\d\\m0', 'rm C:\\w\\d'])
    })

    it(`should pass recursive, force, maxRetries 0 and retryDelay 0 to rmSync (no retry and no inner wait in this function)`, function() {
        //JSDoc @returns: 不重試(占用類之重試見fsDeleteFolderSafeCore); rmTree之rmSync選項
        let rec = recFs('dir')
        let r = fsDeleteFolderCore('C:\\w\\e', { fs: rec.fs, path: W })
        assert.strict.deepStrictEqual(r, { success: 'done: C:\\w\\e' })
        let args = []
        let f2 = { ...rec.fs, rmSync: (...a) => args.push(a) }
        fsDeleteFolderCore('C:\\w\\e', { fs: f2, path: W })
        assert.strict.deepStrictEqual(args, [['C:\\w\\e', { recursive: true, force: true, maxRetries: 0, retryDelay: 0 }]])
    })

    it(`should return { error } listing rmdirSync and delete nothing when such a link is inside and the injected fs lacks rmdirSync`, function() {
        //JSDoc opt.fs: rmdirSync用到時才檢查; 缺漏時不得退回遞迴刪除(否則依Node版本進入連結)
        let m = mk()
        let before = m.snapshot()
        let f = { ...m.fs }
        delete f.rmdirSync
        let r = fsDeleteFolderCore('C:\\w\\d', { fs: f, path: W })
        assert.strict.deepStrictEqual([r, m.snapshot()], [{ error: 'invalid opt.fs: must be an object providing rmdirSync' }, before])
    })

    it(`should still delete when realpathSync is not provided (optional: no way to check, the same as fsCleanFolderCore)`, function() {
        //JSDoc opt.fs: 選配realpathSync; 未提供者無從核對, 照常遞迴刪除
        let m = makeMemFs(W, { dirs: ['C:\\w\\d\\a'], files: { 'C:\\w\\d\\a\\f.txt': 'f' } })
        let f = { ...m.fs }
        delete f.realpathSync
        assert.strict.deepStrictEqual([fsDeleteFolderCore('C:\\w\\d', { fs: f, path: W }), m.has('C:\\w\\d')], [{ success: 'done: C:\\w\\d' }, false])
    })

    describe(`實體fs(Windows之掛載點型目錄連結)`, function() {

        let fdTmp = path.resolve('./test/_tmp/fsDeleteFolderRmTree') //夾具, 測完即刪(其內之連結先只移除, 不跟進)

        let cleanup = () => {
            if (!fs.existsSync(fdTmp)) {
                return
            }
            let walk = (d) => {
                for (let e of fs.readdirSync(d, { withFileTypes: true })) {
                    let p = path.join(d, e.name)
                    if (e.isSymbolicLink()) {
                        fs.rmdirSync(p) //連結(含掛載點型)只移除本身
                    }
                    else if (e.isDirectory()) {
                        walk(p)
                    }
                }
            }
            walk(fdTmp)
            fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        }

        before(cleanup)
        after(cleanup)

        it(`fsDeleteFolder should remove a deep mount-point link with rmdirSync before rmSync and keep the content it points to`, function() {
            //JSDoc(fsDeleteFolder): 資料夾內(含各層之子資料夾內)之Windows掛載點型目錄連結只移除該連結本身, 不進入其指向處
            let fdOut = path.join(fdTmp, 'outside')
            let fdD = path.join(fdTmp, 'd')
            fs.mkdirSync(path.join(fdOut, 'sub'), { recursive: true })
            fs.writeFileSync(path.join(fdOut, 'keep.txt'), 'keep')
            fs.writeFileSync(path.join(fdOut, 'sub', 'deep.txt'), 'deep')
            fs.mkdirSync(path.join(fdD, 'a', 'b'), { recursive: true })
            fs.writeFileSync(path.join(fdD, 'a', 'f.txt'), 'f')
            let fpLnk = path.join(fdD, 'a', 'b', 'm')
            if (!makeMountLink(fdOut, fpLnk)) {
                this.skip() //非Windows或取不到磁碟區GUID: 無掛載點型目錄連結
            }
            let log = []
            let fsRec = {
                ...fs,
                rmdirSync: (...a) => {
                    log.push(['rmdirSync', a[0]])
                    return fs.rmdirSync(...a)
                },
                rmSync: (...a) => {
                    log.push(['rmSync', a[0]])
                    return fs.rmSync(...a)
                },
            }
            let r = fsDeleteFolderCore(fdD, { fs: fsRec, path })
            assert.strict.deepStrictEqual(r, { success: 'done: ' + fdD })
            assert.strict.deepStrictEqual(log, [['rmdirSync', fpLnk], ['rmSync', fdD]]) //先只移除深層之連結, 再遞迴刪除
            assert.strict.deepStrictEqual([fs.existsSync(fdD), fs.readFileSync(path.join(fdOut, 'keep.txt'), 'utf8'), fs.readFileSync(path.join(fdOut, 'sub', 'deep.txt'), 'utf8')], [false, 'keep', 'deep'])

            //對外fsDeleteFolder: 同一實作(內建fs、path)
            fs.mkdirSync(path.join(fdD, 'x'), { recursive: true })
            let fpLnk2 = path.join(fdD, 'x', 'm2')
            assert.ok(makeMountLink(fdOut, fpLnk2))
            assert.strict.deepStrictEqual(fsDeleteFolder(fdD), { success: 'done: ' + fdD })
            assert.strict.deepStrictEqual([fs.existsSync(fdD), fs.readdirSync(fdOut).sort(), fs.readFileSync(path.join(fdOut, 'sub', 'deep.txt'), 'utf8')], [false, ['keep.txt', 'sub'], 'deep'])
        })

    })

})
