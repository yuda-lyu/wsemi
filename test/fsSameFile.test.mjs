import assert from 'assert'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import treeBytes from './tools/treeBytes.mjs'
import { removeSandbox } from './tools/linkSandbox.mjs'


//規則: R-FS-SAMEFILE-01(sgud/rule/rulebook_fssync.md)之資料夾部分; 來源與目標相同或互相包含者由R-FS-OVERLAP-01事前拒收(test/fsOverlap.test.mjs), 本檔驗其後之第二道
//  1. 覆寫既存目標檔之前以dev、ino(bigint)比對來源與目標, 不論連結數, 同一檔(含經不同路徑到達)者不寫入, 視為已同步
//  2. 差異同步列為多出而要刪除之目標項目, 與來源資料夾本身或來源任一項目為同一檔者(含來源檔之硬連結)不刪除, 目標內含有該等項目之資料夾亦不刪除; 不計入回傳之是否同步
//  3. 取不到ino(未回傳或為0)者無法判定, 沿原行為(照常寫入、刪除)
//  4. 只改上述輸入之結果: 內容相同之不同檔照常覆寫與刪除
let ok = (tar) => ({ success: `done: ${tar}` })
let run = (pm) => pm.then((r) => ({ state: 'resolved', value: r }), (e) => ({ state: 'rejected', value: e }))
let resolved = (value) => ({ state: 'resolved', value })

let w = (fp, c) => {
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, c)
}


describe(`同一檔: 複製與同步不寫到來源本身(實體檔案系統)(R-FS-SAMEFILE-01)`, function() {

    let root = path.resolve('./test/_tmp/fsSameFile')
    let n = 0
    let box = () => {
        n++
        let b = path.join(root, `c${n}`)
        fs.mkdirSync(b, { recursive: true })
        return (...a) => path.join(b, ...a)
    }

    before(function() {
        removeSandbox(root)
    })

    after(function() {
        removeSandbox(root)
    })

    for (let useSync of [true, false]) {

        it(`fsCopyFolderCore(useSync=${useSync}): 目標檔為來源檔之硬連結而fs缺unlinkSync: 不需移除, 成功且來源不變(規則1)`, async function() {
            let J = box()
            w(J('src', 'f'), 'CONTENT-F')
            w(J('src', 'g'), 'CONTENT-G')
            fs.mkdirSync(J('tar'))
            fs.linkSync(J('src', 'f'), J('tar', 'f'))
            let r = await fsCopyFolderCore(J('src'), J('tar'), { fs: { ...fs, unlinkSync: undefined }, path, useSync })
            assert.deepStrictEqual(r, ok(J('tar')))
            assert.strictEqual(fs.readFileSync(J('src', 'f'), 'utf8'), 'CONTENT-F')
            assert.strictEqual(fs.readFileSync(J('tar', 'g'), 'utf8'), 'CONTENT-G')
        })

        it(`fsCopyFolder(useSync=${useSync}): 內容相同之不同檔照常覆寫(規則4)`, async function() {
            let J = box()
            w(J('src', 'f'), 'SAME-TEXT')
            w(J('tar', 'f'), 'SAME-TEXT')
            let ino = fs.lstatSync(J('tar', 'f'), { bigint: true }).ino
            let m0 = fs.lstatSync(J('tar', 'f')).mtimeMs
            fs.utimesSync(J('tar', 'f'), new Date(0), new Date(0))
            assert.deepStrictEqual(await fsCopyFolder(J('src'), J('tar'), { useSync }), ok(J('tar')))
            assert.strictEqual(fs.lstatSync(J('tar', 'f'), { bigint: true }).ino, ino)
            assert.ok(fs.lstatSync(J('tar', 'f')).mtimeMs > 1000, `${m0}`)
        })

    }

    it(`fsSyncFolder: 目標內多出之項目為來源檔之硬連結(及含有它之資料夾)不刪除, 其他多出項目照刪; 只剩受保護項目時回false(規則2)`, async function() {
        let J = box()
        w(J('src', 'a'), 'A-CONTENT')
        w(J('tar', 'a'), 'A-CONTENT')
        w(J('tar', 'plain'), 'A-CONTENT') //內容相同之不同檔: 照刪(規則4)
        w(J('tar', 'keepdir', 'plain2'), 'p2')
        w(J('tar', 'gonedir', 'p3'), 'p3')
        fs.linkSync(J('src', 'a'), J('tar', 'hl'))
        fs.mkdirSync(J('tar', 'keepdir', 'deep'))
        fs.linkSync(J('src', 'a'), J('tar', 'keepdir', 'deep', 'hl2'))
        let r = await run(fsSyncFolder(J('src'), J('tar')))
        assert.deepStrictEqual(r, resolved(true))
        assert.deepStrictEqual(Object.keys(treeBytes(J('tar'))).sort(), ['a', 'hl', 'keepdir', 'keepdir/deep', 'keepdir/deep/hl2'])
        assert.strictEqual(fs.readFileSync(J('src', 'a'), 'utf8'), 'A-CONTENT')
        assert.deepStrictEqual(await run(fsSyncFolder(J('src'), J('tar'))), resolved(false))
    })

    it(`fsSyncFolder: 差異分支要寫入之路徑即保留下來之來源檔硬連結(不分大小寫之檔案系統上, 目標以另一大小寫之名稱為硬連結): 不寫入, 來源逐位元組不變且該硬連結保留(規則1、2)`, async function() {
        let J = box()
        w(J('src', 'Data'), crypto.randomBytes(200000))
        w(J('src', 'other'), 'OTHER')
        fs.mkdirSync(J('tar'))
        fs.linkSync(J('src', 'Data'), J('tar', 'data'))
        let b0 = treeBytes(J('src'))
        let r = await run(fsSyncFolder(J('src'), J('tar')))
        assert.deepStrictEqual(r, resolved(true))
        assert.deepStrictEqual(treeBytes(J('src')), b0)
        assert.strictEqual(fs.lstatSync(J('tar', 'data'), { bigint: true }).ino, fs.lstatSync(J('src', 'Data'), { bigint: true }).ino)
        assert.strictEqual(fs.readFileSync(J('tar', 'other'), 'utf8'), 'OTHER')
        assert.deepStrictEqual(await run(fsSyncFolder(J('src'), J('tar'))), resolved(false)) //再同步: 同一檔視為已同步, 保留項目與不寫之檔皆不計入
        assert.deepStrictEqual(treeBytes(J('src')), b0)
    })

})


describe(`同一檔: 記憶體fs(R-FS-SAMEFILE-01)`, function() {

    let px = path.posix

    //aliasDirs, 讓指定之目標資料夾回報來源某資料夾之識別碼(同一資料夾之他處掛載, 如bind mount: 識別碼相同而路徑不同)
    let aliasDirs = (m, map) => {
        let through = (fp, opt, f) => {
            let s = f(fp, opt)
            if (map[fp] === undefined) {
                return s
            }
            let t = m.fs.statSync(map[fp], opt)
            return { ...s, ino: t.ino, dev: t.dev }
        }
        return {
            ...m.fs,
            statSync: (fp, opt) => through(fp, opt, m.fs.statSync),
            lstatSync: (fp, opt) => through(fp, opt, m.fs.lstatSync),
        }
    }

    it(`目標內之多出資料夾與來源資料夾本身或其子資料夾為同一資料夾(他處掛載): 該項與含有它之資料夾不刪除, 其他多出項目照刪(規則2)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/d/x': 'X', '/r/tar/old': 'O' }, dirs: ['/r/tar/p/mroot', '/r/tar/q/msub'] })
        let fsx = aliasDirs(m, { '/r/tar/p/mroot': '/r/src', '/r/tar/q/msub': '/r/src/d' })
        let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: fsx, crypto }))
        assert.deepStrictEqual(r, resolved(true))
        assert.strictEqual(m.has('/r/tar/p/mroot'), true)
        assert.strictEqual(m.has('/r/tar/q/msub'), true)
        assert.strictEqual(m.has('/r/tar/old'), false)
        assert.strictEqual(m.read('/r/tar/d/x'), 'X')
    })

    it(`目標多出者只有含來源資料夾他處掛載之空資料夾鏈: 不刪除, 回false(規則2)`, async function() {
        let m = makeMemFs(px, { dirs: ['/r/src', '/r/tar/p/m'] })
        let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: aliasDirs(m, { '/r/tar/p/m': '/r/src' }), crypto }))
        assert.deepStrictEqual(r, resolved(false))
        assert.deepStrictEqual(m.ops, [])
    })

    //wrap, 讓lstatSync與statSync回報經fn改寫之狀態
    let wrap = (m, fn) => ({
        ...m.fs,
        lstatSync: (fp, opt) => fn(m.fs.lstatSync(fp, opt), opt),
        statSync: (fp, opt) => fn(m.fs.statSync(fp, opt), opt),
    })

    //linked, 目標之f與hl皆為來源f之硬連結
    let linked = () => makeMemFs(px, { files: { '/r/src/f': 'F', '/r/tar/old': 'O' }, hardLinks: { '/r/tar/f': '/r/src/f', '/r/tar/hl': '/r/src/f' } })

    it(`取不到ino(0或未回傳): 無法判定, 照常覆寫與刪除(規則3)`, async function() {
        for (let ino of [0, undefined]) {
            let strip = (s) => ({ ...s, ino, dev: ino })
            let m = linked()
            let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: wrap(m, strip), crypto }))
            assert.deepStrictEqual(r, resolved(true), `${ino}`)
            assert.strictEqual(m.has('/r/tar/hl'), false, `${ino}`) //無法判定而沿原行為: 列為多出之硬連結照刪
            let m2 = linked()
            let r2 = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: wrap(m2, strip) })
            assert.deepStrictEqual(r2, ok('/r/tar'), `${ino}`)
            assert.deepStrictEqual(m2.ops, ['unlink /r/tar/f', 'write /r/tar/f'], `${ino}`) //照硬連結處理: 移除後寫入
        }
    })

    it(`只回傳Number識別碼(忽略bigint)之fs: 同一檔仍判定(規則1、2)`, async function() {
        let num = (s) => ({ ...s, ino: Number(s.ino), dev: Number(s.dev), nlink: Number(s.nlink) })
        let m = linked()
        assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: wrap(m, num) }), ok('/r/tar'))
        assert.deepStrictEqual(m.ops, [])
        let m2 = linked()
        assert.deepStrictEqual(await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: wrap(m2, num), crypto })), resolved(true))
        assert.strictEqual(m2.has('/r/tar/hl'), true)
    })

    it(`目標檔皆為來源檔之硬連結(兩模式): 不寫任何檔(規則1)`, async function() {
        for (let useSync of [true, false]) {
            let m = makeMemFs(px, { files: { '/r/src/f': 'F', '/r/src/d/g': 'G' }, hardLinks: { '/r/tar/f': '/r/src/f', '/r/tar/d/g': '/r/src/d/g' } })
            assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: m.fs, useSync }), ok('/r/tar'))
            assert.deepStrictEqual(m.ops, [])
        }
    })

    //aliasA, 讓來源與目標之a回報同一識別碼(列舉雜湊仍不同)
    let aliasA = (m) => {
        //ino取記憶體fs自身編號不會用到之值, 免與其他項目撞號
        let alias = (s, opt) => ({ ...s, ino: opt && opt.bigint ? BigInt(999999) : 999999, dev: opt && opt.bigint ? BigInt(1) : 1 })
        return {
            ...m.fs,
            lstatSync: (fp, opt) => {
                let s = m.fs.lstatSync(fp, opt)
                return fp === '/r/src/a' || fp === '/r/tar/a' ? alias(s, opt) : s
            },
        }
    }

    it(`差異分支: 寫檔前比對為同一檔者不寫(列舉所得之雜湊不同亦然), 不計入回傳, 回false(規則1、2)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/a': 'NEW', '/r/tar/a': 'OLD' } })
        let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: aliasA(m), crypto }))
        assert.deepStrictEqual(r, resolved(false))
        assert.strictEqual(m.read('/r/tar/a'), 'OLD')
        assert.deepStrictEqual(m.ops, [])
    })

    it(`差異分支: 同一檔之外另有寫入、刪除或新增資料夾者回true(規則2、4)`, async function() {
        for (let [tag, files, dirs] of [
            ['另有新增之檔', { '/r/src/b': 'B' }, []],
            ['另有變更之檔', { '/r/src/b': 'B', '/r/tar/b': 'OLD-B' }, []],
            ['另有多出之檔', { '/r/tar/old': 'O' }, []],
            ['另有新增之資料夾', {}, ['/r/src/d']],
        ]) {
            let m = makeMemFs(px, { files: { '/r/src/a': 'NEW', '/r/tar/a': 'OLD', ...files }, dirs })
            let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: aliasA(m), crypto }))
            assert.deepStrictEqual(r, resolved(true), tag)
            assert.strictEqual(m.read('/r/tar/a'), 'OLD', tag)
        }
    })

    it(`識別碼相同而dev不同之多出項目: 非同一檔, 照刪(規則2、4)`, async function() {
        //目標多出之檔與來源檔ino相同而dev不同(不同磁碟區)
        let m = makeMemFs(px, { files: { '/r/src/a': 'A', '/r/tar/a': 'A', '/r/tar/other': 'O' } })
        let same = (s, opt) => ({ ...s, ino: opt && opt.bigint ? BigInt(7) : 7 })
        let fs2 = {
            ...m.fs,
            lstatSync: (fp, opt) => {
                let s = m.fs.lstatSync(fp, opt)
                if (fp === '/r/src/a') {
                    return { ...same(s, opt), dev: opt && opt.bigint ? BigInt(1) : 1 }
                }
                if (fp === '/r/tar/other') {
                    return { ...same(s, opt), dev: opt && opt.bigint ? BigInt(2) : 2 }
                }
                return s
            },
        }
        let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, crypto }))
        assert.deepStrictEqual(r, resolved(true))
        assert.strictEqual(m.has('/r/tar/other'), false)
    })

})
