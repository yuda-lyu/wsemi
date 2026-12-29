import assert from 'assert'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import makeCapFs from './tools/capFs.mjs'
import treeBytes from './tools/treeBytes.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { stateErr, sysErr } from './tools/fsErrExpect.mjs'


//規則: R-FS-OVERLAP-01(sgud/rule/rulebook_fssync.md)
//  1. 資料夾複製與同步任何寫入與刪除之前, 以實際路徑(realpathSync)判定來源與目標: 相同, 或目標(尚不存在者取其最近之既存上層)在來源內, 或來源在目標內, 即以固定訊息拒收, 0變動
//  2. 不重疊者(含同層字首相同、目標為指向他處之連結)照舊
//  3. 判定所需之讀取出錯(不存在除外)即回該錯誤
//實體fs案一律注入帶寫入上限之fs(makeCapFs): 舊版或改壞之版本遞迴寫入自身時逾上限即失敗, 不寫滿磁碟
let MSG_C = stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL')
let MSG_C_KIND = stateErr('invalid fpTar: must be a folder or not exist', 'ENOTDIR') //目標為既存之檔者先以種類拒收(走訪來源與重疊判定之前)
let MSG_S = stateErr('invalid fdTar: must not be the same as, inside, or contain fdSrc', 'EINVAL')
let MSG_S_KIND = stateErr('invalid fdTar: must be a folder or not exist', 'ENOTDIR') //同上
let run = (pm) => pm.then((r) => ({ state: 'resolved', value: r }), (e) => ({ state: 'rejected', value: e }))
let resolved = (value) => ({ state: 'resolved', value })
let rejected = (value) => ({ state: 'rejected', value })
let w = (fp, c) => {
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, c)
}


//entries, 各入口: 回傳呼叫並斷言拒收之函數(src, tar, fsx, isFile), isFile為true者目標為既存之檔而預期以種類拒收, 預設預期以重疊拒收
let entries = [
    ['fsCopyFolder(同步)', async (src, tar, fsx, isFile) => {
        assert.deepStrictEqual(fsCopyFolder(src, tar, { fs: fsx }), { error: isFile ? MSG_C_KIND : MSG_C }, tar)
    }],
    ['fsCopyFolder(非同步)', async (src, tar, fsx, isFile) => {
        assert.deepStrictEqual(await fsCopyFolder(src, tar, { fs: fsx, useSync: false }), { error: isFile ? MSG_C_KIND : MSG_C }, tar)
    }],
    ['fsCopyFolderCore(同步)', async (src, tar, fsx, isFile) => {
        assert.deepStrictEqual(fsCopyFolderCore(src, tar, { fs: fsx, path }), { error: isFile ? MSG_C_KIND : MSG_C }, tar)
    }],
    ['fsCopyFolderCore(非同步)', async (src, tar, fsx, isFile) => {
        assert.deepStrictEqual(await fsCopyFolderCore(src, tar, { fs: fsx, path, useSync: false }), { error: isFile ? MSG_C_KIND : MSG_C }, tar)
    }],
    ['fsSyncFolder', async (src, tar, fsx, isFile) => {
        assert.deepStrictEqual(await run(fsSyncFolder(src, tar, { fs: fsx })), rejected(isFile ? MSG_S_KIND : MSG_S), tar)
    }],
    ['fsSyncFolderCore', async (src, tar, fsx, isFile) => {
        assert.deepStrictEqual(await run(fsSyncFolderCore(src, tar, { fs: fsx, path, crypto })), rejected(isFile ? MSG_S_KIND : MSG_S), tar)
    }],
]


describe(`重疊: 資料夾複製與同步拒收來源與目標相同或互相包含(實體檔案系統)(R-FS-OVERLAP-01)`, function() {

    let root = path.resolve('./test/_tmp/fsOverlap')
    let n = 0
    let box = () => {
        n++
        let b = path.join(root, `c${n}`)
        fs.mkdirSync(b, { recursive: true })
        return (...a) => path.join(b, ...a)
    }

    //fill, 案例夾: outer/src(含子資料夾與檔)、outer/keep、sibling
    let fill = (J) => {
        w(J('outer', 'src', 'a'), crypto.randomBytes(3000))
        w(J('outer', 'src', 'sub', 'x'), crypto.randomBytes(500))
        w(J('outer', 'src', 'sub', 'deep', 'y'), 'Y')
        w(J('outer', 'keep', 'k'), 'K')
        w(J('outer', 'a'), 'OUTER-A')
        return J('outer', 'src')
    }

    before(function() {
        removeSandbox(root)
    })

    after(function() {
        removeSandbox(root)
    })

    for (let [name, call] of entries) {

        it(`${name}: 目標即來源(同一字串、尾端分隔、相對路徑、經目錄連結、目標本身為指向來源之連結、Windows大小寫): 拒收, 0變動(規則1)`, async function() {
            let J = box()
            let src = fill(J)
            makeLink(J('outer'), J('alias'))
            makeLink(src, J('jsrc'))
            let tars = [src, `${src}${path.sep}`, path.relative(process.cwd(), src), J('alias', 'src'), J('jsrc')]
            if (process.platform === 'win32') {
                tars.push(J('outer', 'SRC'))
            }
            let b0 = treeBytes(J())
            for (let tar of tars) {
                await call(src, tar, makeCapFs())
                assert.deepStrictEqual(treeBytes(J()), b0, tar)
            }
        })

        it(`${name}: 目標在來源內(既存、尚不存在之多層、經指向子資料夾之連結、指向子資料夾之連結下尚不存在者、目標為子資料夾內之檔): 拒收, 0變動(規則1)`, async function() {
            let J = box()
            let src = fill(J)
            makeLink(J('outer', 'src', 'sub'), J('jsub'))
            let tars = [J('outer', 'src', 'sub'), J('outer', 'src', 'new'), J('outer', 'src', 'sub', 'new', 'deeper'), J('jsub'), J('jsub', 'new')]
            let b0 = treeBytes(J())
            for (let tar of tars) {
                await call(src, tar, makeCapFs())
                assert.deepStrictEqual(treeBytes(J()), b0, tar)
            }
            await call(src, J('outer', 'src', 'a'), makeCapFs(), true)
            assert.deepStrictEqual(treeBytes(J()), b0)
        })

        it(`${name}: 來源在目標內(上層、更上層、目標為指向上層之連結、來源經指向其他寫法之連結): 拒收, 0變動(規則1)`, async function() {
            let J = box()
            let src = fill(J)
            makeLink(J('outer'), J('jouter'))
            let b0 = treeBytes(J())
            for (let [s, tar] of [[src, J('outer')], [src, J()], [src, J('jouter')], [J('jouter', 'src'), J('outer')]]) {
                await call(s, tar, makeCapFs())
                assert.deepStrictEqual(treeBytes(J()), b0, tar)
            }
        })

    }

    it(`不重疊者照舊: 同層字首相同之兩向、他夾下尚不存在之多層、目標本身為指向他處之連結(規則2)`, async function() {
        let J = box()
        let src = fill(J)
        w(J('outer', 'src2', 'z'), 'Z')
        fs.mkdirSync(J('elsewhere'))
        makeLink(J('elsewhere'), J('jelse'))
        for (let [s, tar] of [[src, J('outer', 'src3')], [src, J('outer', 'sr')], [src, J('new', 'deep', 'tar')], [src, J('jelse')], [J('outer', 'src2'), src]]) { //末項以來源為目標(差異同步會刪src多出之項目), 排最後
            for (let useSync of [true, false]) {
                assert.deepStrictEqual(await fsCopyFolder(s, tar, { fs: makeCapFs(), useSync }), { success: `done: ${tar}` }, tar)
            }
            assert.strictEqual((await run(fsSyncFolder(s, tar, { fs: makeCapFs() }))).state, 'resolved', tar)
        }
        assert.strictEqual(fs.readFileSync(J('elsewhere', 'sub', 'deep', 'y'), 'utf8'), 'Y')
        assert.strictEqual(fs.readFileSync(J('outer', 'sr', 'sub', 'deep', 'y'), 'utf8'), 'Y')
        assert.strictEqual(fs.readFileSync(J('outer', 'src', 'z'), 'utf8'), 'Z')
    })

})


describe(`重疊: 記憶體fs(R-FS-OVERLAP-01)`, function() {

    let px = path.posix
    let wn = path.win32

    let all = async (p, m, src, tar, tag) => {
        let o = { fs: m.fs, path: p }
        assert.deepStrictEqual(fsCopyFolderCore(src, tar, o), { error: MSG_C }, tag)
        assert.deepStrictEqual(await fsCopyFolderCore(src, tar, { ...o, useSync: false }), { error: MSG_C }, tag)
        assert.deepStrictEqual(await run(fsSyncFolderCore(src, tar, { ...o, crypto })), rejected(MSG_S), tag)
        assert.deepStrictEqual(m.ops, [], tag)
    }

    for (let [p, R] of [[px, '/r/'], [wn, 'C:\\r\\']]) {

        it(`${p === px ? 'posix' : 'Windows'}語意: 相同、互相包含、經指向子資料夾之符號連結: 拒收零操作(規則1)`, async function() {
            let fp = (s) => R + s.split('/').join(p.sep)
            let m = makeMemFs(p, { files: { [fp('o/src/sub/x')]: 'X' }, links: { [fp('l')]: fp('o/src/sub') } })
            for (let [s, tar] of [['o/src', 'o/src'], ['o/src', 'o/src/new'], ['o/src', 'o'], ['o/src', 'l'], ['o/src', 'l/new/deep']]) {
                await all(p, m, fp(s), fp(tar), tar)
            }
        })

        it(`${p === px ? 'posix' : 'Windows'}語意: 取不到ino者以實際路徑字串判定(規則1)`, async function() {
            let fp = (s) => R + s.split('/').join(p.sep)
            let m = makeMemFs(p, { files: { [fp('o/src/x')]: 'X' }, links: { [fp('l')]: fp('o') } })
            let cut = (s) => ({ ...s, ino: undefined })
            let m2 = { ...m, fs: { ...m.fs, statSync: (v, o) => cut(m.fs.statSync(v, o)), lstatSync: (v, o) => cut(m.fs.lstatSync(v, o)) } }
            for (let tar of ['o/src', 'o/src/new', 'o', 'l/src', 'l']) {
                await all(p, m2, fp('o/src'), fp(tar), tar)
            }
        })

    }

    it(`同一資料夾之他處掛載(識別碼相同而路徑不同, 如bind mount)之目標內於來源: 拒收零操作(規則1)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/x': 'X' }, dirs: ['/r/mnt/sub'] })
        let alias = (v) => (v === '/r/mnt' ? '/r/src' : v)
        let fsx = { ...m.fs, statSync: (v, o) => m.fs.statSync(alias(v), o) }
        await all(px, { fs: fsx, ops: m.ops }, '/r/src', '/r/mnt/sub', 'mnt')
    })

    it(`realpathSync有native者用native; 非同步複製之path未提供resolve者照原字串判定(規則1)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/x': 'X' } })
        let fsx = {
            ...m.fs,
            realpathSync: Object.assign(() => {
                throw new Error('should use native')
            }, { native: m.fs.realpathSync }),
        }
        assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/src', { fs: fsx, path: px }), { error: MSG_C })
        assert.deepStrictEqual(fsCopyFolderCore('/r/src', '/r/tar', { fs: fsx, path: px }), { success: 'done: /r/tar' })
        let pj = { dirname: px.dirname, join: px.join }
        let m2 = makeMemFs(px, { files: { '/r/src/x': 'X' } })
        assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/src/new', { fs: m2.fs, path: pj, useSync: false }), { error: MSG_C })
        assert.deepStrictEqual(m2.ops, [])
        assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/tar', { fs: m2.fs, path: pj, useSync: false }), { success: 'done: /r/tar' })
    })

    it(`判定時讀取出錯(非ENOENT、ENOTDIR): 回該錯誤且零操作(規則3)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/x': 'X' }, dirs: ['/r/tar'] })
        let fsx = {
            ...m.fs,
            realpathSync: (v) => {
                if (v === '/r/tar') {
                    throw Object.assign(new Error('EACCES: /r/tar'), { code: 'EACCES' })
                }
                return m.fs.realpathSync(v)
            },
        }
        for (let useSync of [true, false]) {
            let r = await fsCopyFolderCore('/r/src', '/r/tar', { fs: fsx, path: px, useSync })
            assert.strictEqual(r.error && r.error.code, 'EACCES', `${useSync}`)
        }
        assert.deepStrictEqual(await run(fsSyncFolderCore('/r/src', '/r/tar', { fs: fsx, path: px, crypto })), rejected(sysErr('EACCES')))
        assert.deepStrictEqual(m.ops, [])
    })

    it(`相對路徑以path.resolve之結果判定(規則1)`, async function() {
        let cwd = px.resolve('.')
        let m = makeMemFs(px, { files: { [px.join(cwd, 'r/src/x')]: 'X' } })
        await all(px, m, 'r/src', 'r/src/new', '相對')
        await all(px, m, 'r/src', 'r/other/../src', '點段')
    })

    it(`上層資料夾屬性不可讀(EPERM、EACCES)者以實際路徑字串判定: 不重疊照常複製與同步, 巢狀仍拒收; 其他錯誤即失敗(規則1、3)`, async function() {
        let m = makeMemFs(px, { files: { '/r/a/src/x': 'X' }, dirs: ['/r/b'] })
        let deny = (code, ...fds) => ({
            ...m.fs,
            statSync: (v, o) => {
                if (fds.includes(v)) {
                    throw Object.assign(new Error(code), { code })
                }
                return m.fs.statSync(v, o)
            },
        })
        for (let code of ['EPERM', 'EACCES']) {
            let fsx = deny(code, '/r', '/r/a')
            let tar = `/r/b/tar-${code}`
            assert.deepStrictEqual(await fsCopyFolderCore('/r/a/src', tar, { fs: fsx, path: px, useSync: false }), { success: `done: ${tar}` }, code)
            assert.deepStrictEqual(await run(fsSyncFolderCore('/r/a/src', `${tar}-s`, { fs: fsx, path: px, crypto })), resolved(true), code)
            assert.deepStrictEqual(await fsCopyFolderCore('/r/a/src', '/r/a/src/new', { fs: fsx, path: px, useSync: false }), { error: MSG_C }, code)
            assert.deepStrictEqual(await fsCopyFolderCore('/r/a/src', '/r/a', { fs: fsx, path: px, useSync: false }), { error: MSG_C }, code)
        }
        let r = await fsCopyFolderCore('/r/a/src', '/r/b/t2', { fs: deny('EIO', '/r'), path: px, useSync: false })
        assert.strictEqual(r.error && r.error.code, 'EIO')
    })

    it(`含'..'之路徑: posix(path.sep為'/')依作業系統之次序展開後判定與操作(規則6), 其餘依path.join或path.resolve之結果(規則1)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/x': 'X', '/r/x/y/z': 'Z' }, links: { '/r/lnk': '/r/x/y' } })
        //posix之實體解析: '/r/lnk/../src/sub'為'/r/x/src/sub'; path.resolve與path.join之結果為'/r/src/sub'
        assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/lnk/../src/sub', { fs: m.fs, path: { dirname: px.dirname, join: px.join }, useSync: false }), { error: MSG_C })
        assert.deepStrictEqual(m.ops, [])
        assert.deepStrictEqual(await fsCopyFolderCore('/r/src', '/r/lnk/../src/sub', { fs: m.fs, path: px, useSync: false }), { success: 'done: /r/lnk/../src/sub' })
        assert.deepStrictEqual([m.read('/r/x/src/sub/x'), m.has('/r/src/sub')], ['X', false])
    })

    it(`整份複製分支於事前判定之後才重疊(由複製端發現): 以同步之訊息reject(規則1)`, async function() {
        let m = makeMemFs(px, { files: { '/r/src/x': 'X' } })
        let nStat = 0
        let nPre = 0
        //目標之種類各以一次lstatSync判定, 先為本函數者, 後為複製端者(R-FS-STATEERR-01), 其間為本函數之重疊判定; 自複製端判定種類起, 讓目標之實際路徑變為來源
        let fsx = {
            ...m.fs,
            lstatSync: (v, o) => {
                if (v === '/r/tar') {
                    nStat++
                }
                return m.fs.lstatSync(v, o)
            },
            realpathSync: (v) => {
                if (v !== '/r/tar') {
                    return m.fs.realpathSync(v)
                }
                if (nStat > 1) {
                    return '/r/src'
                }
                nPre++
                return m.fs.realpathSync(v)
            },
        }
        assert.deepStrictEqual(await run(fsSyncFolderCore('/r/src', '/r/tar', { fs: fsx, path: px, crypto })), rejected(MSG_S))
        assert.ok(nPre > 0, '本函數之重疊判定須已通過')
        assert.deepStrictEqual(m.ops, [])
    })

})
