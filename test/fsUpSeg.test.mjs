import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import realUp, { realUpExist, realUpDiff, upCode } from '../src/_fsUpSeg.mjs'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsDeleteFolderCore from '../src/fsDeleteFolderCore.mjs'
import fsDeleteFolderSafe from '../src/fsDeleteFolderSafe.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import fsTreeFolder from '../src/fsTreeFolder.mjs'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'
import fsTreeFolderWithHash from '../src/fsTreeFolderWithHash.mjs'
import fsGetFilesInFolder from '../src/fsGetFilesInFolder.mjs'
import fsGetFilesInFolderCore from '../src/fsGetFilesInFolderCore.mjs'
import fsGetFoldersInFolder from '../src/fsGetFoldersInFolder.mjs'
import fsGetFoldersInFolderCore from '../src/fsGetFoldersInFolderCore.mjs'
import fsGetFilesWithHashInFolder from '../src/fsGetFilesWithHashInFolder.mjs'
import fsGetFolderBasicHash from '../src/fsGetFolderBasicHash.mjs'
import fsEvem from '../src/fsEvem.mjs'
import genTmpFilePath from '../src/genTmpFilePath.mjs'
import { tmpPathWith } from '../src/_tmpPath.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsCopyFolderSafe from '../src/fsCopyFolderSafe.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsRenameFolder from '../src/fsRenameFolder.mjs'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsWatchFile from '../src/fsWatchFile.mjs'
import fsWatchFolder from '../src/fsWatchFolder.mjs'
import fsEnsureBins from '../src/fsEnsureBins.mjs'
import fsEnsureBinsCore from '../src/fsEnsureBinsCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import fsIsPathOverlap from '../src/fsIsPathOverlap.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'
import { traceRec } from './tools/timeKit.mjs'


//規則: R-FS-OVERLAP-01規則6(sgud/rule/rulebook_fssync.md)
//  posix之路徑含'..'者, 複製、同步與改名於入口依作業系統之次序展開(連結之後之'..'為其所指處之上層), 判定與全部操作為同一位置; Windows由系統先依字面消去, 照舊
let px = path.posix
let MSG_C = stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL')
let MSG_S = stateErr('invalid fdTar: must not be the same as, inside, or contain fdSrc', 'EINVAL')
let run = (pm) => pm.then((r) => ({ state: 'resolved', value: r }), (e) => ({ state: 'rejected', value: e }))


//asOs, 使記憶體fs之各方法依posix作業系統之次序解析路徑內之'..'(由左而右, 連結之後之'..'為其所指處之上層; 中間之段不存在者ENOENT, 為檔案者ENOTDIR); 記憶體fs本身以path.resolve先依字面消去
let asOs = (fs) => {
    let dirOf = (p) => {
        let st = fs.statSync(p) //不存在者拋ENOENT
        if (!st.isDirectory()) {
            throw Object.assign(new Error('ENOTDIR'), { code: 'ENOTDIR' })
        }
        return fs.realpathSync(p)
    }
    let phys = (p) => {
        if (typeof p !== 'string' || !p.split('/').includes('..')) {
            return p
        }
        let segs = p.split('/').filter((s) => s !== '' && s !== '.')
        return segs.reduce((cur, s, i) => (s === '..' ? px.dirname(cur) : (i < segs.length - 1 ? dirOf(px.join(cur, s)) : px.join(cur, s))), '/')
    }
    let two = ['renameSync', 'copyFileSync', 'linkSync']
    return Object.fromEntries(Object.entries(fs).map(([k, f]) => [k, typeof f === 'function' ? (p, q, ...r) => f(phys(p), two.includes(k) ? phys(q) : q, ...r) : f]))
}


//world, 連結/r/lnk → /q/x/y: '/r/lnk/..'依作業系統為/q/x, 依字面為/r
let world = () => {
    let m = makeMemFs(px, {
        files: { '/r/src/a': 'A', '/r/src/sub/b': 'B', '/q/x/src/c': 'C', '/q/x/y/z': 'Z' },
        dirs: ['/r/out'],
        links: { '/r/lnk': '/q/x/y', '/q/x/in': '/r/src/sub' },
    })
    return { ...m, fs: asOs(m.fs) }
}


describe(`posix路徑內'..'之展開(R-FS-OVERLAP-01規則6)`, function() {

    describe('realUp', function() {

        it(`should replace the part up to the last '..' with its real location and keep the rest as written`, function() {
            let { fs } = world()
            let f = (p) => realUp(p, { fs, path: px })
            assert.equal(f('/r/lnk/../n'), '/q/x/n')
            assert.equal(f('/r/lnk/..'), '/q/x')
            assert.equal(f('/r/lnk/../in'), '/q/x/in') //最末段為連結者不跟進
            assert.equal(f('/r/lnk/../in/../k/m'), '/r/src/k/m') //取至最後一個'..'
            assert.equal(f('/r/src/../out/n'), '/r/out/n')
        })

        it(`should return the path as is when it has no '..', or path.sep is not '/', or the real location is not available`, function() {
            let { fs } = world()
            for (let p of ['/r/lnk/n', '/r/src/', '/r/a..b/c', '/r/..a/b..', 'r/x']) {
                assert.equal(realUp(p, { fs, path: px }), p)
            }
            let bad = {
                ...fs,
                realpathSync: () => {
                    throw Object.assign(new Error('x'), { code: 'EACCES' })
                }
            }
            assert.equal(realUp('/r/lnk/../n', { fs: bad, path: px }), '/r/lnk/../n')
            assert.equal(realUp('/r/lnk/../n', { fs, path: { dirname: px.dirname, join: px.join } }), '/r/lnk/../n')
            assert.equal(realUp('C:/r/lnk/../n', { fs, path: path.win32 }), 'C:/r/lnk/../n')
            assert.equal(realUp('/r/lnk/../n', { fs: {}, path: px }), '/r/lnk/../n') //相依缺漏由各函數自己回報
        })

        it(`should not read the file system for a path without '..' or on Windows`, function() {
            let { fs } = world()
            let reads = 0
            let spy = new Proxy(fs, {
                get(t, k) {
                    reads++
                    return t[k]
                }
            })
            realUp('/r/lnk/n', { fs: spy, path: px })
            realUp('/r/lnk/../n', { fs: spy, path: path.win32 })
            assert.equal(reads, 0)
            realUp('/r/lnk/../n', { fs: spy, path: px }) //對照: 會讀取者
            assert.ok(reads > 0)
        })

        it(`realUpExist and realUpDiff should leave the path as is when the system can not reach the part before '..'`, function() {
            let { fs } = world()
            for (let f of [realUpExist, realUpDiff]) {
                assert.equal(f('/r/lnk/../n', { fs, path: px }), '/q/x/n')
                assert.equal(f('/r/lnk/../none/k', { fs, path: px }), '/q/x/none/k') //最後一個'..'之後者可不存在
                //不存在、為檔案, 及其後另有連結者
                for (let p of ['/r/none/../src', '/r/src/a/../../src', '/r/none/../lnk/../src', '/r/src/a/../../lnk/../src']) {
                    assert.equal(f(p, { fs, path: px }), p)
                }
                assert.equal(f('/r/lnk/../n', { fs: { ...fs, statSync: undefined }, path: px }), '/r/lnk/../n')
                assert.equal(f('/r/lnk/../n', { fs: { ...fs, statSync: () => ({ isDirectory: () => false }) }, path: px }), '/r/lnk/../n') //注入之fs回非資料夾者
            }
        })

        it(`upCode should tell why the system refuses the part up to the last '..', and be null otherwise`, function() {
            let { fs } = world()
            let f = (p, over = {}, path = px) => upCode(p, { fs: { ...fs, ...over }, path })
            assert.deepEqual(['/r/none/../src', '/r/none/..', '/r/out/../none/../src', '/r/src/a/../../src', '/r/src/a/..'].map((p) => f(p)), ['ENOENT', 'ENOENT', 'ENOENT', 'ENOTDIR', 'ENOTDIR'])
            //到得了者, 含最後一個'..'之後尚不存在者, 與不含'..'之段者
            assert.deepEqual(['/r/out/../src', '/r/lnk/../new/deep', '/r/none/src', '/r/none/..a/b', ''].map((p) => f(p)), [null, null, null, null, null])
            //因其他原因讀不到狀態者由其後之操作回報原錯誤; 注入之fs回非資料夾者視為檔案
            let deny = () => {
                throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
            }
            assert.deepEqual([f('/r/none/../src', { statSync: deny }), f('/r/none/../src', { statSync: undefined }), f('/r/out/../src', { statSync: () => ({ isDirectory: () => false }) })], [null, null, 'ENOTDIR'])
            //Windows與不提供sep者不讀取
            let bad = { statSync: () => assert.fail('must not read') }
            assert.deepEqual([f('C:/r/none/../src', bad, path.win32), f('/r/none/../src', bad, { ...px, sep: undefined }), f('/r/none/src', bad)], [null, null, null])
        })

        it('realUpDiff should change the path only when its text leads to another place', function() {
            let { fs } = world()
            let f = (p, path = px) => realUpDiff(p, { fs, path })
            assert.equal(f('/r/lnk/../n'), '/q/x/n') //'..'接在連結之後
            assert.equal(f('/r/lnk/..'), '/q/x')
            //依字面消去後為同一位置者原樣: '..'不接在連結之後, 含其前另有連結者(/q/x/in指向/r/src/sub)
            for (let p of ['/r/out/../src', '/r/src/sub/../../src/', '/q/x/y/../in/b', '/r/lnk/n', 'r/x', '/r/none/../src']) {
                assert.equal(f(p), p)
            }
            assert.equal(f('C:/r/lnk/../n', path.win32), 'C:/r/lnk/../n')
            assert.equal(realUpDiff('/r/lnk/../n', { fs: {}, path: px }), '/r/lnk/../n')
        })

        it('realUpDiff should use the real location when the text can not be resolved for the comparison', function() {
            //path.resolve於展開時正常而於其後之比較拋錯(如相對路徑而工作目錄已被刪除)
            let { fs } = world()
            let mk = (max) => {
                let n = 0
                let path = {
                    ...px,
                    resolve: (...a) => {
                        n++
                        if (n > max) {
                            throw Object.assign(new Error('uv_cwd'), { code: 'ENOENT' })
                        }
                        return px.resolve(...a)
                    },
                }
                return { path, count: () => n }
            }
            let all = mk(Infinity)
            assert.equal(realUpExist('/r/lnk/../n', { fs, path: all.path }), '/q/x/n')
            assert.equal(realUpDiff('/r/lnk/../n', { fs, path: mk(all.count()).path }), '/q/x/n')
        })

    })

    //world2, 同world, 另有連結/L → /r(其後之資料夾再接'..'者, 依字面與依作業系統為同一位置)
    let world2 = () => {
        let m = makeMemFs(px, {
            files: { '/r/src/a': 'A', '/r/src/sub/b': 'B', '/q/x/src/c': 'C', '/q/x/src/d/e': 'E', '/q/x/y/z': 'Z' },
            links: { '/r/lnk': '/q/x/y', '/L': '/r' },
        })
        return { ...m, fs: asOs(m.fs) }
    }

    describe('clean, delete and list with the injected fs', function() {

        it('fsCleanFolderCore should empty the folder that is listed, not the one the text leads to', function() {
            let m = world2()
            assert.deepEqual(fsCleanFolderCore('/r/lnk/../src', { fs: m.fs, path: px }), { success: 'done: /r/lnk/../src' })
            assert.deepEqual([m.has('/q/x/src'), m.has('/q/x/src/c'), m.has('/q/x/src/d')], [true, false, false])
            assert.deepEqual([m.read('/r/src/a'), m.read('/r/src/sub/b')], ['A', 'B'])
        })

        it('fsCleanFolderCore should create the missing folder at the real location', function() {
            let m = world2()
            assert.deepEqual(fsCleanFolderCore('/r/lnk/../n', { fs: m.fs, path: px }), { success: 'done: /r/lnk/../n' })
            assert.deepEqual([m.has('/q/x/n'), m.has('/r/n')], [true, false])
            //名稱之規則依注入之path(posix可含冒號), 不依執行測試之系統
            assert.deepEqual(fsCleanFolderCore('/r/lnk/../a:b', { fs: m.fs, path: px }), { success: 'done: /r/lnk/../a:b' })
            assert.equal(m.has('/q/x/a:b'), true)
        })

        it('the path of a temporary file should be in the real location, for a given folder and for the system folder', function() {
            let { fs } = world2()
            let deps = { fs, path: { ...px, posix: px }, os: { tmpdir: () => '/r/lnk/../src' }, randomBytes: (n) => new Uint8Array(n), pid: 7 }
            for (let opt of [{ fd: '/r/lnk/../src' }, {}]) {
                assert.equal(px.dirname(tmpPathWith('txt', opt, deps)), '/q/x/src')
            }
        })

        for (let [name, f] of [['fsDeleteFolderCore', fsDeleteFolderCore], ['fsDeleteFolderSafeCore', fsDeleteFolderSafeCore]]) {

            it(`${name} should walk and delete only the real location`, function() {
                let m = world2()
                let seen = []
                let fs = {
                    ...m.fs,
                    readdirSync: (p, ...a) => {
                        seen.push(p)
                        return m.fs.readdirSync(p, ...a)
                    },
                    rmdirSync: m.fs.rmdirSync || (() => {}),
                }
                assert.deepEqual(f('/r/lnk/../src', { fs, path: px }), { success: 'done: /r/lnk/../src' })
                assert.deepEqual([m.has('/q/x/src'), m.read('/r/src/a'), m.read('/r/src/sub/b')], [false, 'A', 'B'])
                assert.ok(seen.length > 0)
                assert.deepEqual(seen.filter((p) => !p.startsWith('/q/x/src')), [])
            })

        }

        it(`the three should not touch a folder that the system refuses to reach through a missing part or a file before '..'`, function() {
            for (let [p, code] of [['/r/none/../src', 'ENOENT'], ['/r/src/a/../../src', 'ENOTDIR'], ['/r/none/../lnk/../src', 'ENOENT'], ['/r/src/a/../../lnk/../src', 'ENOTDIR']]) {
                for (let f of [fsCleanFolderCore, fsDeleteFolderCore, fsDeleteFolderSafeCore]) {
                    let m = world2()
                    assert.throws(() => m.fs.lstatSync(p), { code }) //對照: 作業系統到不了
                    let r = f(p, { fs: m.fs, path: px })
                    if (f === fsCleanFolderCore) {
                        assert.equal(r.error.code, code)
                    }
                    else {
                        assert.equal(r.success, `folder does not exist: ${p}`)
                    }
                    assert.deepEqual([m.read('/r/src/a'), m.read('/r/src/sub/b'), m.read('/q/x/src/c'), m.ops], ['A', 'B', 'C', []])
                }
            }
        })

        it(`the three should still refuse a path whose last segment is '..', and a real location that is the root`, function() {
            let msg = { error: 'invalid fd: must be a folder or not exist' }
            for (let f of [fsCleanFolderCore, fsDeleteFolderCore, fsDeleteFolderSafeCore]) {
                let m = world2()
                assert.deepEqual(f('/r/lnk/..', { fs: m.fs, path: px }), msg)
                assert.deepEqual(m.ops, [])
                //展開後為根者: 注入之join回傳根(實際之path不會如此), 判定之值即其後使用之值
                let r = f('/r/lnk/../src', { fs: m.fs, path: { ...px, join: (...a) => (a[0] === '/q/x' ? '/' : px.join(...a)) } })
                assert.equal(typeof r.error === 'string' ? r.error : r.error.message, msg.error)
                assert.deepEqual(m.ops, [])
            }
        })

        it('the list functions should return the path of the items that are listed', function() {
            let m = world2()
            let opt = { fs: m.fs, path: px }
            assert.deepEqual(fsTreeFolderCore('/r/lnk/../src', opt).map((v) => v.path), ['/q/x/src/c', '/q/x/src/d', '/q/x/src/d/e'])
            assert.deepEqual(fsGetFilesInFolderCore('/r/lnk/../src', opt).map((v) => v.path), ['/q/x/src/c', '/q/x/src/d/e'])
            assert.deepEqual(fsGetFoldersInFolderCore('/r/lnk/../src', opt).map((v) => v.path), ['/q/x/src/d'])
        })

        it(`the list functions should keep the path of a folder whose '..' does not follow a link, also below another link`, function() {
            let m = world2()
            let opt = { fs: m.fs, path: px }
            let f = (p) => fsTreeFolderCore(p, opt).map((v) => v.path)
            assert.deepEqual(f('/q/../r/src'), ['/r/src/a', '/r/src/sub', '/r/src/sub/b'])
            assert.deepEqual(f('/L/src/../src'), ['/L/src/a', '/L/src/sub', '/L/src/sub/b'])
        })

        it('the functions should work as before when the injected fs has no realpathSync', function() {
            let m = world2()
            let { realpathSync, ...fs } = m.fs
            assert.equal(typeof realpathSync, 'function')
            assert.deepEqual(fsTreeFolderCore('/r/lnk/../src', { fs, path: px }).map((v) => v.path), ['/r/src/c', '/r/src/d'])
        })

    })

    describe(`a target whose last segment is '..' (R-FS-PROTECTED-01)`, function() {

        it('fsRenameFolderSafeCore and fsCopyFolderSafeCore should refuse it before any writing, with or without overwrite', function() {
            for (let [f, k] of [[fsRenameFolderSafeCore, 'fdNew'], [fsCopyFolderSafeCore, 'fpTar']]) {
                for (let t of ['/q/x/y/..', '/q/x/y/../', '/r/lnk/..']) {
                    let m = world2()
                    assert.deepEqual(f('/r/src', t, { fs: m.fs, path: px, overwrite: true }), { error: `invalid ${k}: must be a folder or not exist` }, t)
                    assert.deepEqual(f('/r/src', t, { fs: m.fs, path: px }), { error: `invalid ${k}: must not already exist` }, t)
                    assert.deepEqual(m.ops, [])
                    assert.deepEqual([m.read('/q/x/src/c'), m.read('/r/src/a')], ['C', 'A'])
                }
            }
        })

    })

    describe('copy, sync and rename with the injected fs', function() {

        let copies = [
            ['fsCopyFolderCore (sync)', async (s, t, fs) => fsCopyFolderCore(s, t, { fs, path: px })],
            ['fsCopyFolderCore (async)', async (s, t, fs) => fsCopyFolderCore(s, t, { fs, path: px, useSync: false })],
            ['fsCopyFolderSafeCore', async (s, t, fs) => fsCopyFolderSafeCore(s, t, { fs, path: px })],
        ]

        for (let [name, copy] of copies) {

            it(`${name} should read from and write to the real location, and report the path as given`, async function() {
                let m = world()
                assert.deepEqual(await copy('/r/lnk/../src', '/r/out/n', m.fs), { success: 'done: /r/out/n' })
                assert.equal(m.read('/r/out/n/c'), 'C')
                assert.deepEqual(await copy('/r/src', '/r/lnk/../new', m.fs), { success: 'done: /r/lnk/../new' })
                assert.deepEqual([m.read('/q/x/new/a'), m.read('/q/x/new/sub/b')], ['A', 'B'])
                assert.ok(!m.has('/r/new'), '不寫至依字面消去之位置')
            })

            it(`${name} should decide the overlap by the real location, not by the text`, async function() {
                let m = world()
                //實際在來源內: /r/lnk/../in為連結, 指向/r/src/sub
                assert.deepEqual(await copy('/r/src', '/r/lnk/../in/n', m.fs), { error: MSG_C })
                assert.deepEqual(m.ops, [])
                //字面在來源內(/r/src/new)而實際不在(/q/x/src/new)
                assert.deepEqual(await copy('/r/src', '/r/lnk/../src/new', m.fs), { success: 'done: /r/lnk/../src/new' })
                assert.equal(m.read('/q/x/src/new/a'), 'A')
                assert.ok(!m.has('/r/src/new'))
            })

        }

        it('fsSyncFolderCore should sync at the real location and decide the overlap by it', async function() {
            let m = world()
            let sync = (s, t) => run(fsSyncFolderCore(s, t, { fs: m.fs, path: px, crypto }))
            assert.deepEqual(await sync('/r/src', '/r/lnk/../in'), { state: 'rejected', value: MSG_S })
            assert.deepEqual(m.ops, [])
            assert.deepEqual(await sync('/r/src', '/r/lnk/../src'), { state: 'resolved', value: true })
            assert.deepEqual([m.read('/q/x/src/a'), m.read('/q/x/src/sub/b'), m.has('/q/x/src/c')], ['A', 'B', false])
            assert.deepEqual([m.read('/r/src/a'), m.read('/r/src/sub/b')], ['A', 'B'])
            //來源為連結之後接'..'而目標為既存之資料夾(逐項比對而非整份複製): 各項目落於目標之同名位置
            m = world()
            assert.deepEqual(await sync('/r/lnk/../src', '/r/out'), { state: 'resolved', value: true })
            assert.deepEqual([m.read('/r/out/c'), m.has('/r/out/a'), m.has('/r/out/q'), m.read('/q/x/src/c'), m.read('/r/src/a')], ['C', false, false, 'C', 'A'])
        })

        it('fsRenameFolderSafeCore should move a replaced target aside next to its real location', function() {
            let m = world()
            let r = fsRenameFolderSafeCore('/r/src', '/r/lnk/../src', { fs: m.fs, path: px, overwrite: true, backupName: () => 'old' })
            assert.deepEqual(r, { success: 'done: /r/lnk/../src' })
            assert.deepEqual(m.ops, ['rename /q/x/src -> /q/x/old', 'rename /r/src -> /q/x/src', 'rm /q/x/old'])
        })

        it('fsRenameFolderSafeCore should rename at the real location and reject a target that is really inside', function() {
            let m = world()
            let rename = (a, b) => fsRenameFolderSafeCore(a, b, { fs: m.fs, path: px })
            assert.ok(rename('/r/src', '/r/lnk/../in/n').error)
            assert.deepEqual(m.ops, [])
            assert.deepEqual(rename('/r/lnk/../src', '/r/lnk/../moved'), { success: 'done: /r/lnk/../moved' })
            assert.deepEqual([m.read('/q/x/moved/c'), m.has('/q/x/src/c'), m.read('/r/src/a')], ['C', false, 'A'])
        })

        it('fsRenameFolderCore should reject a target that is really inside, for each side written with ..', function() {
            let msg = stateErr('invalid fdNew: must not be the same as, inside, or contain fdOld', 'EINVAL')
            for (let [a, b] of [['/r/src', '/r/lnk/../in/n'], ['/r/lnk/../src', '/q/x/src/n'], ['/r/lnk/../src', '/r/lnk/../src/n']]) {
                let m = world()
                assert.deepEqual(fsRenameFolderCore(a, b, { fs: m.fs, path: px }), { error: msg }, `${a} → ${b}`)
                assert.deepEqual(m.ops, [])
            }
        })

        it(`the Safe versions should strip only '/' at the end of the target by the given path (posix之反斜線為合法之檔名字元)`, function() {
            let m = world()
            assert.deepEqual(fsCopyFolderSafeCore('/r/src', '/r/out/n\\', { fs: m.fs, path: px }), { success: 'done: /r/out/n\\' })
            assert.deepEqual([m.read('/r/out/n\\/a'), m.has('/r/out/n')], ['A', false])
            assert.deepEqual(fsRenameFolderSafeCore('/r/src', '/r/out/m\\/', { fs: m.fs, path: px }), { success: 'done: /r/out/m\\/' })
            assert.deepEqual([m.read('/r/out/m\\/a'), m.has('/r/out/m'), m.has('/r/src')], ['A', false, false])
            //取代既有之目標: 交給opt.backupName者同樣只去除尾端之'/'
            let gots = []
            let r = fsRenameFolderSafeCore('/q/x/src', '/r/out/m\\/', {
                fs: m.fs,
                path: px,
                overwrite: true,
                backupName: (p) => {
                    gots.push(p)
                    return 'old'
                }
            })
            assert.deepEqual([r, gots, m.read('/r/out/m\\/c')], [{ success: 'done: /r/out/m\\/' }, ['/r/out/m\\'], 'C'])
            //刪除亦同: 刪除的是名稱以反斜線結尾者, 不是去除反斜線後之另一項目
            assert.deepEqual(fsDeleteFolderSafeCore('/r/out/m\\/', { fs: m.fs, path: px }), { success: 'done: /r/out/m\\/' })
            assert.deepEqual([m.has('/r/out/m\\'), m.has('/r/out/n\\')], [false, true])
        })

        //fives, 複製、同步與改名: 各函數之來源與目標參數名
        let fives = [
            ...copies.map(([name, f]) => [name, f, 'fpSrc', 'fpTar']),
            ['fsCopyFolderSafeCore (overwrite)', async (s, t, fs) => fsCopyFolderSafeCore(s, t, { fs, path: px, overwrite: true }), 'fpSrc', 'fpTar'],
            ['fsRenameFolderSafeCore', async (s, t, fs) => fsRenameFolderSafeCore(s, t, { fs, path: px }), 'fdOld', 'fdNew'],
            ['fsRenameFolderSafeCore (overwrite)', async (s, t, fs) => fsRenameFolderSafeCore(s, t, { fs, path: px, overwrite: true }), 'fdOld', 'fdNew'],
            ['fsSyncFolderCore', async (s, t, fs) => fsSyncFolderCore(s, t, { fs, path: px, crypto }).then((v) => ({ success: v }), (error) => ({ error })), 'fdSrc', 'fdTar'],
        ]

        for (let [name, f, nSrc, nTar] of fives) {

            it(`${name} should refuse a path that the system can not reach through a missing part or a file before '..', and touch nothing`, async function() {
                let badSrc = ['/r/none/../src', '/r/src/a/../../src', '/r/none/../lnk/../src'] //到不了之來源一律視為不存在
                let badTar = [
                    ['/r/none/../out', 'ENOENT'], //依字面消去後為既存之資料夾
                    ['/r/none/../out/', 'ENOENT'],
                    ['/r/none/../new', 'ENOENT'], //依字面消去後尚不存在
                    ['/r/none/../new/deep', 'ENOENT'],
                    ['/r/none/../lnk/../src', 'ENOENT'],
                    ['/r/src/a/../../out', 'ENOTDIR'],
                    ['/r/src/a/../../new', 'ENOTDIR'],
                    ['/r/none/../src/in', 'ENOENT'], //依字面消去後在來源之內: 先於重疊判定
                ]
                let srcErr = { error: stateErr(`invalid ${nSrc}: must be an existing folder`, 'ENOENT') }
                let tarErr = (code) => ({ error: stateErr(`invalid ${nTar}: must be a folder or not exist`, code) })
                let rows = [
                    ...badSrc.map((p) => [p, '/r/new', srcErr]),
                    ...badTar.map(([p, code]) => ['/r/src', p, tarErr(code)]),
                    ['/r/none/../src', '/r/none/../out', srcErr], //兩者皆不可用: 先回報來源
                ]
                for (let [s, t, exp] of rows) {
                    let m = world()
                    let before = m.snapshot()
                    assert.deepEqual(await f(s, t, m.fs), exp, `${s} -> ${t}`)
                    assert.deepEqual([m.ops, m.snapshot()], [[], before], `${s} -> ${t}`)
                }
            })

            it(`${name} should still create the missing parents of a target that has no such '..'`, async function() {
                for (let t of ['/r/new/deep', '/r/out/../new/deep', '/r/lnk/../new/deep']) {
                    let m = world()
                    let r = await f('/r/src', t, m.fs)
                    assert.equal(r.error, undefined, t)
                    assert.equal(m.read(t === '/r/lnk/../new/deep' ? '/q/x/new/deep/a' : '/r/new/deep/a'), 'A', t)
                }
            })

        }

        it(`fsRenameFolderCore should refuse a new path that the system can not reach through a missing part or a file before '..', and create nothing`, function() {
            let rows = [
                ['/r/none/../out', 'ENOENT'],
                ['/r/none/../new', 'ENOENT'], //依字面消去後尚不存在: 改前先建立none而改名成功
                ['/r/none/../new/deep', 'ENOENT'],
                ['/r/none/../new//', 'ENOENT'],
                ['/r/none/../lnk/../n', 'ENOENT'],
                ['/r/none/../src/in', 'ENOENT'], //依字面消去後在來源之內: 先於重疊判定, 同fsRenameFolderSafeCore
                ['/r/src/a/../../new', 'ENOTDIR'],
            ]
            for (let [t, code] of rows) {
                for (let f of [fsRenameFolderCore, fsRenameFolderSafeCore]) {
                    let m = world()
                    let before = m.snapshot()
                    assert.deepEqual(f('/r/src', t, { fs: m.fs, path: px }), { error: stateErr('invalid fdNew: must be a folder or not exist', code) }, `${f.name} ${t}`)
                    assert.deepEqual([m.ops, m.snapshot()], [[], before], `${f.name} ${t}`)
                }
            }
            //來源不可用者先回報來源
            let m = world()
            assert.deepEqual(fsRenameFolderCore('/r/none/../src', '/r/none/../out', { fs: m.fs, path: px }), { error: stateErr('invalid fdOld: must be an existing folder', 'ENOENT') })
        })

        it(`fsRenameFolderCore should still create the missing parents of a new path that has no such '..', and should not judge it without path.sep`, function() {
            for (let [t, at] of [['/r/new/deep', '/r/new/deep/a'], ['/r/out/../new/deep', '/r/new/deep/a'], ['/r/lnk/../new/deep', '/q/x/new/deep/a']]) {
                let m = world()
                assert.deepEqual(fsRenameFolderCore('/r/src', t, { fs: m.fs, path: px }), { success: `done: ${t}` })
                assert.equal(m.read(at), 'A', t)
            }
            let m = world()
            let r = fsRenameFolderCore('/r/src', '/r/none/../new', { fs: m.fs, path: { dirname: px.dirname } }) //未給sep: 由建立上層與改名之結果決定
            assert.notEqual(r.error && r.error.message, 'invalid fdNew: must be a folder or not exist')
        })

        ;(process.platform === 'win32' ? it.skip : it)(`fsRenameFolder should create nothing for 'missing/../a' on a real posix file system`, function() {
            let fd = path.resolve('./test/_tmp/fsUpSegRename')
            removeSandbox(fd)
            fs.mkdirSync(path.join(fd, 'src'), { recursive: true })
            fs.writeFileSync(path.join(fd, 'f'), 'F')
            try {
                assert.deepEqual(fsRenameFolder(`${fd}/src`, `${fd}/none/../a`), { error: stateErr('invalid fdNew: must be a folder or not exist', 'ENOENT') })
                assert.deepEqual(fsRenameFolder(`${fd}/src`, `${fd}/f/../a`), { error: stateErr('invalid fdNew: must be a folder or not exist', 'ENOTDIR') })
                assert.deepEqual(fs.readdirSync(fd).sort(), ['f', 'src'])
                assert.deepEqual(fsRenameFolder(`${fd}/src`, `${fd}/src/../n/a`), { success: `done: ${fd}/src/../n/a` }) //對照: 到得了者照建上層
                assert.deepEqual(fs.readdirSync(fd).sort(), ['f', 'n'])
            }
            finally {
                removeSandbox(fd)
            }
        })

        it(`Windows should remove the missing part before '..' by the text, as before`, async function() {
            let pw = path.win32
            let mk = () => makeMemFs(pw, { files: { 'C:/r/src/a': 'A' } })
            let rows = [
                (m) => fsCopyFolderCore('C:/r/none/../src', 'C:/r/none/../n', { fs: m.fs, path: pw }),
                (m) => fsCopyFolderSafeCore('C:/r/none/../src', 'C:/r/none/../n', { fs: m.fs, path: pw }),
                (m) => fsRenameFolderSafeCore('C:/r/none/../src', 'C:/r/none/../n', { fs: m.fs, path: pw }),
                (m) => fsRenameFolderCore('C:/r/none/../src', 'C:/r/none/../n', { fs: m.fs, path: pw }),
            ]
            for (let f of rows) {
                let m = mk()
                assert.deepEqual(f(m), { success: 'done: C:/r/none/../n' })
                assert.equal(m.read('C:/r/n/a'), 'A')
            }
            let m = mk()
            assert.equal(await fsSyncFolderCore('C:/r/none/../src', 'C:/r/none/../n', { fs: m.fs, path: pw, crypto }), true)
            assert.equal(m.read('C:/r/n/a'), 'A')
        })

        it(`should keep the result of a path whose '..' does not follow a link`, async function() {
            for (let [, copy] of copies) {
                let m = world()
                assert.deepEqual(await copy('/r/out/../src', '/r/src/../out/n', m.fs), { success: 'done: /r/src/../out/n' })
                assert.deepEqual([m.read('/r/out/n/a'), m.read('/r/out/n/sub/b')], ['A', 'B'])
                assert.deepEqual(await copy('/r/src', '/r/out/../src/n', m.fs), { error: MSG_C })
            }
        })

    })

    describe('fsEnsureBins with the injected fs', function() {

        //rejOf, 離線而缺檔: 錯誤之missing列出快取位置, 不連網
        let rejOf = (opt, path = px) => {
            let { fs } = world()
            let full = { ...Object.fromEntries(['openSync', 'closeSync', 'writeSync', 'readFileSync', 'createReadStream', 'createWriteStream', 'renameSync', 'unlinkSync', 'rmSync'].map((k) => [k, () => assert.fail(k)])), ...fs, ...opt.fs }
            let noNet = () => assert.fail('must not use the network')
            let manifest = opt.manifest || { schema: 1, pkg: 'w-t', mode: 'pinned', repo: 'a/b', commit: '0'.repeat(40), files: [{ name: 't.exe', path: 'bin/t.exe', sha256: 'a'.repeat(64), size: 3 }] }
            return run(fsEnsureBinsCore(manifest, { pkgRoot: '/r/out', env: {}, offline: true, ...opt, fs: full, path, crypto, Readable, pipeline, spawn: noNet, fetch: noNet }))
        }
        let cacheOf = async (opt, path) => {
            let r = await rejOf(opt, path)
            assert.equal(r.value.code, 'E_OFFLINE_MISSING', String(r.value))
            return r.value.missing[0].cachePath
        }
        let tail = `${'a'.repeat(64)}/t.exe`

        it('should keep the cache at the real location of the package root, opt.cacheDir and W_BIN_CACHE', async function() {
            assert.equal(await cacheOf({ pkgRoot: '/r/lnk/../out' }), `/q/x/out/bin-cache/${tail}`)
            assert.equal(await cacheOf({ cacheDir: '/r/lnk/../c' }), `/q/x/c/${tail}`)
            assert.equal(await cacheOf({ env: { W_BIN_CACHE: '/r/lnk/../c' } }), `/q/x/c/w-t/${tail}`)
        })

        it(`should keep the text of a path whose '..' does not follow a link, and of a path module without sep`, async function() {
            assert.equal(await cacheOf({ pkgRoot: '/r/src/../out' }), `/r/out/bin-cache/${tail}`)
            assert.equal(await cacheOf({ cacheDir: '/r/none/../c' }), `/r/c/${tail}`)
            assert.equal(await cacheOf({ cacheDir: '/r/lnk/../c' }, { resolve: px.resolve, join: px.join }), `/r/c/${tail}`)
        })

        it('should read the manifest below the real location of the package root', async function() {
            let fps = []
            let readFileSync = (fp) => {
                fps.push(fp)
                throw Object.assign(new Error('x'), { code: 'ENOENT' })
            }
            let r = await rejOf({ pkgRoot: '/r/lnk/../out', manifest: 'bin.json', fs: { readFileSync } })
            assert.deepEqual([r.value.code, fps], ['E_MANIFEST', ['/q/x/out/bin.json']])
        })

        it(`should read the manifest file at the place that the system finds for '..' after a link, relative or absolute`, async function() {
            let fpOf = async (opt, path) => {
                let fps = []
                let readFileSync = (fp) => {
                    fps.push(fp)
                    throw Object.assign(new Error('x'), { code: 'ENOENT' })
                }
                let r = await rejOf({ pkgRoot: '/r', ...opt, fs: { readFileSync } }, path)
                assert.equal(r.value.code, 'E_MANIFEST', String(r.value))
                return fps.join()
            }
            assert.equal(await fpOf({ manifest: 'lnk/../m.json' }), '/q/x/m.json')
            assert.equal(await fpOf({ manifest: '/r/lnk/../m.json' }), '/q/x/m.json')
            assert.equal(await fpOf({ manifest: 'src/../m.json' }), '/r/m.json') //不接在連結之後者
            assert.equal(await fpOf({ manifest: './none/../m.json' }), '/r/m.json') //到不了者照字面
            assert.equal(await fpOf({ manifest: '/r/src/m.json' }), '/r/src/m.json')
            assert.equal(await fpOf({ manifest: 'lnk/../m.json' }, { resolve: px.resolve, join: px.join }), '/r/m.json') //沒有sep者
        })

        it(`should look for the files in the mirror folder that the system finds for '..' after a link`, async function() {
            let mirrorOf = async (opt, path) => {
                let r = await rejOf(opt, path)
                assert.equal(r.value.code, 'E_OFFLINE_MISSING', String(r.value))
                return r.value.missing[0].mirrorPath
            }
            let rel = await mirrorOf({ mirror: '/m' })
            assert.ok(rel.startsWith('/m/w-t/'), rel)
            rel = rel.slice(2)
            assert.equal(await mirrorOf({ mirror: '/r/lnk/../m' }), `/q/x/m${rel}`)
            assert.equal(await mirrorOf({ env: { W_BIN_MIRROR: '/r/lnk/../m' } }), `/q/x/m${rel}`)
            assert.equal(await mirrorOf({ mirror: '/r/src/../m' }), `/r/m${rel}`)
            assert.equal(await mirrorOf({ mirror: '/r/lnk/../m' }, { resolve: px.resolve, join: px.join }), `/r/m${rel}`)
        })

    })

    describe('with real symbolic links (platforms whose path.sep is /)', function() {

        let root = path.resolve('./test/_tmp/fsUpSeg')

        beforeEach(function() {
            if (path.sep !== '/') {
                this.skip()
            }
            removeSandbox(root)
            for (let [fp, c] of [['b/src/a', 'A'], ['b/src/sub/b', 'B'], ['q/x/src/c', 'C'], ['q/x/y/z', 'Z']]) {
                fs.mkdirSync(path.dirname(path.join(root, fp)), { recursive: true })
                fs.writeFileSync(path.join(root, fp), c)
            }
            makeLink(path.join(root, 'q/x/y'), path.join(root, 'b/lnk'))
            makeLink(path.join(root, 'b/src/sub'), path.join(root, 'q/x/in'))
        })

        afterEach(function() {
            removeSandbox(root)
        })

        it('copy, sync and fsIsPathOverlap should agree with the operating system', async function() {
            let at = (s) => `${root}/${s}` //不以path.join組成, 其會先消去'..'
            let read = (s) => fs.readFileSync(path.join(root, s), 'utf8')
            assert.deepEqual(fsCopyFolder(at('b/lnk/../src'), at('n1')), { success: `done: ${at('n1')}` })
            assert.equal(read('n1/c'), 'C')
            assert.deepEqual(fsCopyFolder(at('b/src'), at('b/lnk/../in/n')), { error: MSG_C })
            assert.deepEqual(fs.readdirSync(path.join(root, 'b/src/sub')), ['b'])
            assert.deepEqual(await fsCopyFolder(at('b/src'), at('b/lnk/../src/new'), { useSync: false }), { success: `done: ${at('b/lnk/../src/new')}` })
            assert.equal(read('q/x/src/new/sub/b'), 'B')
            assert.deepEqual(await run(fsSyncFolder(at('b/src'), at('b/lnk/../in'))), { state: 'rejected', value: MSG_S })
            assert.deepEqual(await run(fsSyncFolder(at('b/src'), at('b/lnk/../src'))), { state: 'resolved', value: true })
            assert.deepEqual(fs.readdirSync(path.join(root, 'q/x/src')).sort(), ['a', 'sub'])
            assert.equal(fsIsPathOverlap([at('b/src'), at('b/lnk/../in')]), true)
            assert.equal(fsIsPathOverlap([at('b/src'), at('b/lnk/../src')]), false)
        })

        it('fsEnsureBins should read the manifest file and the mirror folder that the operating system finds', async function() {
            let c = 'tool'
            let sha256 = crypto.createHash('sha256').update(c).digest('hex')
            fs.writeFileSync(path.join(root, 'q/x/m.json'), JSON.stringify({ schema: 1, pkg: 'w-t', mode: 'pinned', repo: 'a/b', commit: '0'.repeat(40), files: [{ name: 't.bin', path: 'bin/t.bin', sha256, size: c.length }] }))
            let opt = { pkgRoot: path.join(root, 'b'), cacheDir: path.join(root, 'cache'), mirror: `${root}/b/lnk/../m`, env: {}, offline: true }
            let r = await run(fsEnsureBins('lnk/../m.json', opt))
            assert.equal(r.value.code, 'E_OFFLINE_MISSING', String(r.value))
            let fp = r.value.missing[0].mirrorPath
            assert.ok(fp.startsWith(path.join(root, 'q/x/m/')), fp)
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, c)
            r = await run(fsEnsureBins('lnk/../m.json', opt))
            assert.equal(r.state, 'resolved', String(r.value))
            assert.ok(!fs.existsSync(path.join(root, 'b/m')))
        })

        it('clean, delete and list should agree with the operating system', async function() {
            let at = (s) => `${root}/${s}`
            let p = at('b/lnk/../src')
            let real = path.join(root, 'q/x/src')
            fs.mkdirSync(path.join(real, 'd'))
            let list = [path.join(real, 'c'), path.join(real, 'd')]
            assert.deepEqual(fsTreeFolder(p).map((v) => v.path), list)
            assert.deepEqual(fsGetFilesInFolder(p).map((v) => v.path), [list[0]])
            assert.deepEqual(fsGetFoldersInFolder(p).map((v) => v.path), [list[1]])
            let md5 = crypto.createHash('md5').update('C').digest('hex')
            assert.deepEqual((await fsTreeFolderWithHash(p)).map((v) => [v.path, v.hash]), [[list[0], md5], [list[1], '']])
            assert.deepEqual((await fsGetFilesWithHashInFolder(p)).map((v) => [v.path, v.hash]), [[list[0], md5]])
            assert.equal(await fsGetFolderBasicHash(p), await fsGetFolderBasicHash(real))
            assert.deepEqual(fsCleanFolder(p), { success: `done: ${p}` })
            assert.deepEqual([fs.readdirSync(real), fs.readdirSync(path.join(root, 'b/src')).sort()], [[], ['a', 'sub']])
            for (let f of [fsDeleteFolder, fsDeleteFolderSafe]) {
                fs.mkdirSync(path.join(real, 'sub'), { recursive: true })
                assert.deepEqual(f(p), { success: `done: ${p}` })
                assert.deepEqual([fs.existsSync(real), fs.readdirSync(path.join(root, 'b/src')).sort()], [false, ['a', 'sub']])
            }
        })

        it(`clean and delete should not follow '..' after a missing part or a file`, function() {
            for (let s of ['b/none/../src', 'b/src/a/../../src', 'b/none/../lnk/../src']) {
                let p = `${root}/${s}`
                assert.throws(() => fs.readdirSync(p))
                for (let f of [fsDeleteFolder, fsDeleteFolderSafe]) {
                    assert.equal(f(p).success, `folder does not exist: ${p}`)
                }
                let r = fsCleanFolder(p) //不存在之路徑先建立: 建立含上層, 故b/none成為既存; 為檔案者建立失敗. 兩者皆未清空
                assert.equal(r.success ? null : r.error.code, s.startsWith('b/src/a/') ? 'ENOTDIR' : null)
                fs.rmSync(path.join(root, 'b/none'), { recursive: true, force: true })
                assert.deepEqual([fs.readdirSync(path.join(root, 'b/src')).sort(), fs.readdirSync(path.join(root, 'q/x/src'))], [['a', 'sub'], ['c']])
            }
        })

        it(`copy, sync and rename should refuse '..' after a missing part or a file, and create nothing`, async function() {
            let at = (s) => `${root}/${s}`
            let sync = (s, t) => fsSyncFolder(s, t).then((v) => ({ success: v }), (error) => ({ error }))
            let fs5 = [
                ['fpSrc', 'fpTar', async (s, t) => fsCopyFolder(s, t)],
                ['fpSrc', 'fpTar', async (s, t) => fsCopyFolder(s, t, { useSync: false })],
                ['fpSrc', 'fpTar', async (s, t) => fsCopyFolderSafe(s, t, { overwrite: true })],
                ['fdOld', 'fdNew', async (s, t) => fsRenameFolderSafe(s, t, { overwrite: true })],
                ['fdSrc', 'fdTar', sync],
            ]
            fs.mkdirSync(path.join(root, 'b/keep'))
            fs.writeFileSync(path.join(root, 'b/keep/k'), 'K')
            for (let [nSrc, nTar, f] of fs5) {
                for (let [p, code] of [['b/none/..', 'ENOENT'], ['b/src/a/../..', 'ENOTDIR'], ['b/none/../lnk/..', 'ENOENT']]) {
                    assert.throws(() => fs.readdirSync(at(`${p}/src`)), { code }) //對照: 作業系統到不了
                    assert.deepEqual(await f(at(`${p}/src`), at('n')), { error: stateErr(`invalid ${nSrc}: must be an existing folder`, 'ENOENT') })
                    for (let t of ['keep', 'n', 'n/deep']) {
                        assert.deepEqual(await f(at('b/src'), at(`${p}/${t}`)), { error: stateErr(`invalid ${nTar}: must be a folder or not exist`, code) })
                    }
                }
                assert.deepEqual([fs.readdirSync(root).sort(), fs.readdirSync(path.join(root, 'b')).sort(), fs.readdirSync(path.join(root, 'b/keep')), fs.readdirSync(path.join(root, 'b/src')).sort()], [['b', 'q'], ['keep', 'lnk', 'src'], ['k'], ['a', 'sub']])
            }
        })

        it('fsWatchFolder should watch the folder that the operating system finds, and follow the link when it changes', async function() {
            let rec = traceRec({ guard: 40000 })
            let ms = []
            fs.unlinkSync(path.join(root, 'b/lnk')) //連結於呼叫之後才出現者亦同
            let ev = fsWatchFolder(`${root}/b/lnk/../src`, { timeInterval: 50, onTrace: rec.on })
            ev.on('change', (m) => ms.push([m.type, path.relative(root, m.fp)]))
            try {
                await rec.wait((e) => e.type === 'tick' && !e.exists)
                makeLink(path.join(root, 'q/x/y'), path.join(root, 'b/lnk'))
                await rec.wait((e) => e.type === 'emit' && e.fp === path.join(root, 'q/x/src/c'))
                assert.deepEqual(ms, [['addDir', 'q/x/src'], ['add', 'q/x/src/c']])
                //連結改指/b/src: '..'成為/b, 即所給之字面位置; 視同原資料夾消失後再出現
                let from = rec.mark()
                fs.unlinkSync(path.join(root, 'b/lnk'))
                makeLink(path.join(root, 'b/src'), path.join(root, 'b/lnk'))
                await rec.wait((e) => e.type === 'emit' && e.fp === path.join(root, 'b/src/sub/b'), from)
                assert.deepEqual(ms.slice(2, 4), [['unlinkDir', 'q/x/src'], ['addDir', 'b/src']])
                //監看之資料夾隨其上層搬走而連結改指: 為同一資料夾(識別碼不變), 但原路徑已不存在
                fs.unlinkSync(path.join(root, 'b/lnk'))
                makeLink(path.join(root, 'q/x/y'), path.join(root, 'b/lnk'))
                from = rec.mark()
                await rec.wait((e) => e.type === 'emit' && e.fp === path.join(root, 'q/x/src/c'), from)
                let n = ms.length
                from = rec.mark()
                fs.unlinkSync(path.join(root, 'b/lnk'))
                fs.renameSync(path.join(root, 'q'), path.join(root, 'q2'))
                makeLink(path.join(root, 'q2/x/y'), path.join(root, 'b/lnk'))
                await rec.wait((e) => e.type === 'emit' && e.fp === path.join(root, 'q2/x/src/c'), from)
                let roots = ms.slice(n).filter((m) => m[0] === 'unlinkDir' || m[0] === 'addDir')
                assert.deepEqual([roots[0], roots.at(-1)], [['unlinkDir', 'q/x/src'], ['addDir', 'q2/x/src']])
            }
            finally {
                ev.clear()
            }
        })

        it('fsWatchFile should watch the file that the operating system finds', async function() {
            let rec = traceRec({ guard: 40000 })
            let ms = []
            fs.writeFileSync(path.join(root, 'b/src/c'), 'text place')
            let ev = fsWatchFile(`${root}/b/lnk/../src/c`, { timeInterval: 50, onTrace: rec.on })
            ev.on('change', (m) => ms.push([m.type, path.relative(root, m.fp)]))
            try {
                await rec.wait((e) => e.type === 'emit' && e.kind === 'add')
                assert.deepEqual(ms, [['add', 'q/x/src/c']])
                //連結改指: '..'成為/b, 到達另一檔, 派發原檔之unlink後改看該檔; 改指處沒有該檔者(懸空)不動作
                let from = rec.mark()
                fs.unlinkSync(path.join(root, 'b/lnk'))
                await rec.wait((e) => e.type === 'tick', from)
                await rec.wait((e) => e.type === 'tick', rec.mark())
                assert.deepEqual(ms.length, 1)
                makeLink(path.join(root, 'b/src'), path.join(root, 'b/lnk'))
                await rec.wait((e) => e.type === 'emit' && e.fp === path.join(root, 'b/src/c'), from)
                assert.deepEqual(ms.slice(1), [['unlink', 'q/x/src/c'], ['add', 'b/src/c']])
                //其後之變更由新位置之檔得知, 原檔之變更不再通知
                from = rec.mark()
                fs.writeFileSync(path.join(root, 'q/x/src/c'), 'old place changed')
                fs.writeFileSync(path.join(root, 'b/src/c'), 'text place changed')
                await rec.wait((e) => e.type === 'emit' && e.kind === 'change', from)
                assert.deepEqual(ms.slice(3), [['change', 'b/src/c']])
                //原檔先消失(已派發unlink), 連結其後才改指: 不重複派發unlink
                from = rec.mark()
                fs.unlinkSync(path.join(root, 'b/src/c'))
                await rec.wait((e) => e.type === 'emit' && e.kind === 'unlink', from)
                fs.unlinkSync(path.join(root, 'b/lnk'))
                fs.renameSync(path.join(root, 'q/x/src/c'), path.join(root, 'q/x/src/real'))
                fs.symlinkSync('real', path.join(root, 'q/x/src/c')) //改指後之檔本身為連結者依其所指
                makeLink(path.join(root, 'q/x/y'), path.join(root, 'b/lnk'))
                await rec.wait((e) => e.type === 'emit' && e.kind === 'add', from)
                assert.deepEqual(ms.slice(4), [['unlink', 'b/src/c'], ['add', 'q/x/src/c']])
            }
            finally {
                ev.clear()
            }
        })

        it('clean and delete should refuse a folder that really holds the working directory', function() {
            let cwd = process.cwd()
            fs.mkdirSync(path.join(root, 'q/x/src/wd'))
            process.chdir(path.join(root, 'q/x/src/wd'))
            try {
                for (let f of [fsCleanFolder, fsDeleteFolder, fsDeleteFolderSafe]) {
                    assert.deepEqual(f(`${root}/b/lnk/../src`), { error: 'invalid fd: must not be the working directory or contain it' })
                }
            }
            finally {
                process.chdir(cwd)
            }
            assert.deepEqual(fs.readdirSync(path.join(root, 'q/x/src')).sort(), ['c', 'wd'])
        })

        it('fsEvem and genTmpFilePath should write into the folder that the operating system finds', async function() {
            let ev = fsEvem({ fd: `${root}/b/lnk/../ev` })
            try {
                let got = await new Promise((resolve) => {
                    ev.on('e1', resolve)
                    ev.emit('e1', 'hi')
                })
                assert.equal(got, 'hi')
                assert.deepEqual([fs.existsSync(path.join(root, 'q/x/ev')), fs.existsSync(path.join(root, 'b/ev'))], [true, false])
            }
            finally {
                ev.clear()
            }
            let fp = genTmpFilePath('txt', { fd: `${root}/b/lnk/../src`, reserve: true })
            assert.equal(path.dirname(fp), path.join(root, 'q/x/src'))
            assert.ok(fs.existsSync(fp))
            let fp2 = genTmpFilePath('txt', { fd: `${root}/b/src/sub/..` })
            assert.equal(path.dirname(fp2), path.join(root, 'b/src'))
            //未給fd者為系統暫存資料夾, 其寫法亦同
            let old = process.env.TMPDIR
            process.env.TMPDIR = `${root}/b/lnk/../src`
            try {
                assert.equal(path.dirname(genTmpFilePath('txt')), path.join(root, 'q/x/src'))
            }
            finally {
                if (old === undefined) {
                    delete process.env.TMPDIR
                }
                else {
                    process.env.TMPDIR = old
                }
            }
        })

    })

})
