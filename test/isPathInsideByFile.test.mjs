import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import isPathInside from '../src/isPathInside.mjs'
import { mkRoot, rmRoot, mkErr } from './tools/fsSafeKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'


//規格: isPathInside之JSDoc之opt.byFile; 規則帳本R-FS-INSIDE-01
//  ①byFile為true者: 路徑之任一層(含本身)與基準夾為同一檔案或資料夾(dev與ino)者亦為在內, 不論includeSelf; 其餘同未給byFile之判定
//  ②取不到識別之層略過而由路徑比對判定, 不拋錯
//  ③反向(基準夾之上層與路徑相同)不在內
//  ④未給byFile者不取任何狀態; 給了而非布林、缺所需之方法者拋錯
let NAME = 'insideByFile'
let win = process.platform === 'win32'


describe(`isPathInside opt.byFile (R-FS-INSIDE-01)`, function() {

    describe(`real folders`, function() {

        let root = ''
        let R = (...a) => path.join(root, ...a)

        before(function() {
            root = mkRoot(NAME)
            fs.mkdirSync(R('longfoldername_abcdef', 'sub'), { recursive: true })
            fs.writeFileSync(R('longfoldername_abcdef', 'sub', 'a.txt'), 'A')
            fs.mkdirSync(R('other'))
            fs.linkSync(R('longfoldername_abcdef', 'sub', 'a.txt'), R('other', 'h.txt'))
            makeLink(R('longfoldername_abcdef'), R('j'))
        })

        after(function() {
            rmRoot(NAME)
        })

        let base = () => R('longfoldername_abcdef')

        //rows: [路徑, 只依路徑, byFile, byFile與real並用]; 三欄皆未給includeSelf
        let chk = (b, rows) => {
            for (let [p, plain, byFile, both] of rows) {
                assert.deepEqual([p, isPathInside(b, p), isPathInside(b, p, { byFile: true }), isPathInside(b, p, { byFile: true, real: true })], [p, plain, byFile, both])
            }
        }

        it(`a path that goes through a folder link to the base is inside, also with parts that do not exist; the base itself is inside without opt.includeSelf`, function() {
            chk(base(), [
                [R('j', 'sub', 'a.txt'), false, true, true],
                [R('j', 'new', 'deep', 'x.txt'), false, true, true],
                [R('j'), false, true, true],
                [base(), false, true, true],
                [R('longfoldername_abcdef', 'sub'), true, true, true],
                [R('other'), false, false, false],
                [R('other', 'x.txt'), false, false, false],
                [R('other', 'h.txt'), false, false, false], //硬連結檔依其所在之夾
                [root, false, false, false], //反向: 基準夾之上層
                [`${base()}${path.sep}..${path.sep}other`, false, false, false], //經'..'離開基準夾
                [`${base()}${path.sep}..${path.sep}j${path.sep}x.txt`, false, true, true],
            ])
        })

        it(`the base given through a link, and a base that is a file (all names of the same file are inside)`, function() {
            chk(R('j'), [
                [base(), false, true, true],
                [R('longfoldername_abcdef', 'sub'), false, true, true],
                [R('other'), false, false, false],
            ])
            chk(R('longfoldername_abcdef', 'sub', 'a.txt'), [
                [R('other', 'h.txt'), false, true, true],
                [R('other'), false, false, false],
            ])
        })

        it(`includeSelf given as false does not remove the base itself; values that do not exist are compared by path only`, function() {
            assert.deepEqual(isPathInside(base(), base(), { byFile: true, includeSelf: false }), true)
            assert.deepEqual(isPathInside(base(), base(), { byFile: false, includeSelf: false }), false)
            assert.deepEqual(isPathInside(R('nope'), R('nope'), { byFile: true }), false)
            assert.deepEqual(isPathInside(R('nope'), R('nope'), { byFile: true, includeSelf: true }), true)
            assert.deepEqual(isPathInside(R('nope'), R('nope', 'x'), { byFile: true }), true)
            assert.deepEqual(isPathInside(R('nope'), R('j', 'x'), { byFile: true }), false)
        })

        it(`Windows: the 8.3 short name (skipped where the volume has none)`, function() {
            if (!win) {
                this.skip()
            }
            let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
            let short = String(r.stdout || '').trim()
            if (short === '' || short.toLowerCase() === 'longfoldername_abcdef') {
                this.skip() //此磁碟區停用8.3短名
            }
            chk(base(), [[R(short, 'new', 'x.txt'), false, true, true], [R(short), false, true, true]])
            chk(R(short), [[R('longfoldername_abcdef', 'new', 'x.txt'), false, true, true]])
        })

        it(`Windows: the UNC path of the administrative share and the long-path prefix (the former skipped where the share is not available)`, function() {
            if (!win) {
                this.skip()
            }
            chk(base(), [['\\\\?\\' + R('j', 'sub'), false, true, true]])
            let unc = `\\\\localhost\\${root[0]}$` + base().slice(2)
            if (!fs.existsSync(unc)) {
                this.skip()
            }
            chk(base(), [[unc + '\\sub\\a.txt', false, true, true], [unc, false, true, true]])
            chk(unc, [[R('longfoldername_abcdef', 'new.txt'), false, true, true]])
        })

    })

    describe(`injected fs (posix paths)`, function() {

        //fakeFs, 依識別表ids取狀態([dev, ino]; Error者拋出), 不在表者為不存在; calls為取狀態之路徑
        let fakeFs = (ids) => {
            let calls = []
            return {
                calls,
                statSync: (p) => {
                    calls.push(p)
                    let v = ids[p]
                    if (v === undefined) {
                        throw mkErr('ENOENT')
                    }
                    if (v instanceof Error) {
                        throw v
                    }
                    return { dev: BigInt(v[0]), ino: BigInt(v[1]) }
                },
            }
        }
        let px = { path: path.posix, byFile: true }

        it(`any level of the path with the dev and ino of the base makes it inside; a different dev or ino does not`, function() {
            let ids = { '/': [1, 1], '/b': [1, 7], '/m': [1, 7], '/n': [2, 7], '/o': [1, 8], '/x': [1, 9], '/x/m': [1, 7] }
            assert.deepEqual(['/m', '/m/a/b', '/x/m', '/x/m/z', '/n/a', '/o/a', '/x', '/'].map((p) => [p, isPathInside('/b', p, { ...px, fs: fakeFs(ids) })]), [
                ['/m', true],
                ['/m/a/b', true],
                ['/x/m', true],
                ['/x/m/z', true],
                ['/n/a', false],
                ['/o/a', false],
                ['/x', false],
                ['/', false],
            ])
        })

        //physFs, posix之實際位置語意(連結之後之'..'為所指處之上層): dirs為既存資料夾{ 實際路徑: ino }, links為{ 連結: 所指之實際路徑 }
        let physFs = (dirs, links = {}) => ({
            statSync: (p) => {
                let cur = '/'
                for (let seg of p.split('/').filter((v) => v !== '' && v !== '.')) {
                    cur = seg === '..' ? path.posix.dirname(cur) : path.posix.join(cur, seg)
                    cur = links[cur] ?? cur
                    if (dirs[cur] === undefined) {
                        throw mkErr('ENOENT')
                    }
                }
                return { dev: 1n, ino: BigInt(dirs[cur]) }
            },
        })

        it(`a path that leaves the base by a parent segment is not inside; the segment is followed from the real position, also after a link`, function() {
            let f = physFs({ '/': 1, '/b': 2, '/b/s': 3, '/b/s/t': 8, '/etc': 4, '/t': 5, '/t/sub': 6, '/t/x': 7 }, { '/l': '/t/sub', '/m': '/b' })
            let rows = [
                ['/b', '/b/../etc/passwd', false],
                ['/b', '/b/../etc', false],
                ['/b', '/b/s/../../etc', false],
                ['/b', '/b/..', false],
                ['/b', '/b/none/../../etc/x', false],
                ['/b', '/b/none/../..', false],
                ['/b', '/m/../etc/x', false],
                ['/l', '/l/../x', false], //實際為/t/x
                ['/b', '/etc/../b/x', true],
                ['/b', '/m/s/../x', true],
                ['/b', '/m/none/../x', true],
                ['/b', '/m/s/..', true],
                ['/b', '/m/s/t/../x', true], //'..'所指之/b/s不是基準夾, 須再往上一層才是
                ['/b', '/m/s/t/..', true],
                ['/t', '/l/../x', true],
                ['/t', '/l/..', true],
                ['/t', '/l/../sub/../x', true],
            ]
            assert.deepEqual(rows.map(([a, b]) => [a, b, isPathInside(a, b, { ...px, fs: f })]), rows)
            let at = { ...path.posix, resolve: (...a) => path.posix.resolve('/b', ...a) } //工作目錄為/b
            assert.deepEqual(['../etc/x', '../b/x', 's'].map((p) => isPathInside('/b', p, { byFile: true, fs: f, path: at })), [false, true, true])
        })

        it(`a parent segment on a file system without ino, or whose parent can not be read, ends without a match`, function() {
            let noIno = { statSync: (p) => ({ dev: 1n, ino: p === '/b' ? 7n : 0n }) }
            assert.deepEqual(isPathInside('/b', '/etc/../x/..', { ...px, fs: noIno }), false)
            let n = 0
            let blocked = {
                statSync: (p) => {
                    n++
                    if (p.endsWith('/../..')) {
                        throw mkErr('EACCES')
                    }
                    return { dev: 1n, ino: p === '/b' ? 7n : 8n }
                },
            }
            assert.deepEqual([isPathInside('/b', '/x/../y', { ...px, fs: blocked }), n < 10], [false, true])
        })

        it(`Windows paths: both paths are resolved before their state is read`, function() {
            let f = fakeFs({ 'C:\\': [1, 1], 'C:\\b': [1, 7], 'C:\\m': [1, 7], 'C:\\o': [1, 8] })
            let o = { path: path.win32, byFile: true, fs: f }
            assert.deepEqual(['C:\\m\\y', 'C:\\o\\..\\m\\y', 'C:\\m\\..\\o\\y'].map((p) => isPathInside('C:\\o\\..\\b', p, o)), [true, true, false])
            assert.deepEqual(f.calls.filter((p) => p.includes('..')), [])
        })

        it(`a level whose identity can not be read, or has no ino, is skipped without throwing; the path comparison still decides`, function() {
            for (let bad of [mkErr('EACCES'), mkErr('EIO'), new Error('no code'), [1, 0]]) {
                let ids = { '/': [1, 1], '/b': [1, 7], '/m': [1, 7], '/m/x': bad, '/z': bad }
                assert.deepEqual(isPathInside('/b', '/m/x/y', { ...px, fs: fakeFs(ids) }), true) //其上一層取得到
                assert.deepEqual(isPathInside('/b', '/z/y', { ...px, fs: fakeFs(ids) }), false)
                assert.deepEqual(isPathInside('/z', '/z/y', { ...px, fs: fakeFs(ids) }), true) //基準取不到識別: 路徑比對
                assert.deepEqual(isPathInside('/z', '/m/y', { ...px, fs: fakeFs(ids) }), false)
                assert.deepEqual(isPathInside('/z', '/z', { ...px, fs: fakeFs({ ...ids, '/z': bad }) }), false)
            }
        })

        it(`without opt.byFile no state is read; false and null are the same as not given`, function() {
            for (let o of [{}, { byFile: false }, { byFile: null }, { byFile: undefined }]) {
                let f = fakeFs({ '/b': [1, 7], '/m': [1, 7] })
                assert.deepEqual([isPathInside('/b', '/m/x', { path: path.posix, fs: f, ...o }), isPathInside('/b', '/b/x', { path: path.posix, fs: f, ...o }), f.calls], [false, true, []])
            }
        })

        it(`a value that is not a boolean throws, and so does a missing method of opt.fs or opt.path`, function() {
            let f = fakeFs({})
            for (let v of ['true', 1, 0, '', {}, [], new Boolean(true), () => true]) { // eslint-disable-line no-new-wrappers
                assert.throws(() => isPathInside('/b', '/b/x', { path: path.posix, fs: f, byFile: v }), { message: 'invalid opt.byFile: must be a boolean' })
            }
            assert.throws(() => isPathInside('/b', '/m', { ...px, fs: {} }), { message: 'invalid opt.fs: must be an object providing statSync' })
            for (let k of ['resolve', 'dirname', 'basename']) {
                assert.throws(() => isPathInside('/b', '/m', { ...px, fs: f, path: { ...path.posix, [k]: undefined } }), { message: 'invalid opt.path: must be an object providing relative, isAbsolute, sep, resolve, dirname, basename' })
            }
            assert.deepEqual(isPathInside('', '/m', { ...px, byFile: 'x' }), false) //無效路徑先於選項
        })

        it(`with opt.real a real location that can not be read still throws; the identity is compared for the real locations`, function() {
            let real = { '/': '/', '/b': '/b', '/l': '/v', '/v': '/v' }
            let of = (tb) => (p) => {
                if (tb[p] === undefined) {
                    throw mkErr('ENOENT')
                }
                return tb[p]
            }
            let f = { ...fakeFs({ '/b': [1, 7], '/v': [1, 7], '/l': [1, 7] }), realpathSync: of(real), lstatSync: of(real) }
            assert.deepEqual(isPathInside('/b', '/l', { ...px, fs: f, real: true }), true)
            assert.deepEqual(isPathInside('/b', '/l', { path: path.posix, fs: f, real: true }), false) //只給real者不含本身
            let bad = {
                ...f,
                realpathSync: () => {
                    throw mkErr('EACCES')
                },
            }
            assert.throws(() => isPathInside('/b', '/l', { ...px, fs: bad, real: true }), { message: 'invalid opt.real: must be used with paths whose real location can be read' })
        })

    })

})
