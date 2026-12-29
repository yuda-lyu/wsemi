import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import realUp from '../src/_fsUpSeg.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import fsIsPathOverlap from '../src/fsIsPathOverlap.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規則: R-FS-OVERLAP-01規則6(sgud/rule/rulebook_fssync.md)
//  posix之路徑含'..'者, 複製、同步與改名於入口依作業系統之次序展開(連結之後之'..'為其所指處之上層), 判定與全部操作為同一位置; Windows由系統先依字面消去, 照舊
let px = path.posix
let MSG_C = stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL')
let MSG_S = stateErr('invalid fdTar: must not be the same as, inside, or contain fdSrc', 'EINVAL')
let run = (pm) => pm.then((r) => ({ state: 'resolved', value: r }), (e) => ({ state: 'rejected', value: e }))


//asOs, 使記憶體fs之各方法依posix作業系統之次序解析路徑內之'..'(由左而右, 連結之後之'..'為其所指處之上層); 記憶體fs本身以path.resolve先依字面消去
let asOs = (fs) => {
    let real = (p) => {
        try {
            return fs.realpathSync(p)
        }
        catch (err) {
            return p
        }
    }
    let phys = (p) => {
        if (typeof p !== 'string' || !p.split('/').includes('..')) {
            return p
        }
        let segs = p.split('/').filter((s) => s !== '' && s !== '.')
        return segs.reduce((cur, s, i) => (s === '..' ? px.dirname(cur) : (i < segs.length - 1 ? real(px.join(cur, s)) : px.join(cur, s))), '/')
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

    })

})
