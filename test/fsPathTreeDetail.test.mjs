import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import fsRealPath from '../src/fsRealPath.mjs'
import fsRealPathCore from '../src/fsRealPathCore.mjs'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'
import fsGetFilesInFolderCore from '../src/fsGetFilesInFolderCore.mjs'
import fsGetFoldersInFolderCore from '../src/fsGetFoldersInFolderCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import fsGetFilesWithHashInFolderCore from '../src/fsGetFilesWithHashInFolderCore.mjs'
import fsGetFolderBasicHashCore from '../src/fsGetFolderBasicHashCore.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import fsIsPathOverlap from '../src/fsIsPathOverlap.mjs'
import fsIsPathOverlapCore from '../src/fsIsPathOverlapCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape } from './tools/fsErrExpect.mjs'


//規格:
//  R-FS-REALPATH-01 posix語意(path.sep為'/')之'..'依作業系統之次序解析(連結之後之'..'為其所指處之上層), Windows語意照舊依字面消去
//  R-FS-LIST-01 fsTreeFolder之耗時隨項目數線性, 結果與次序不變; 讀不到子資料夾之錯誤帶rel(相對於起點, 以'/'相接)
//  R-FS-PATHOVERLAP-01 opt.returnDetail回傳{ overlap, indexes }, 實際位置取不到之錯誤帶index
let P = path.posix
let fail = (code) => {
    throw Object.assign(new Error('x'), { code })
}


describe('fsRealPath: ".." after a link', function() {

    //  /b/c為資料夾, /l指向/b/c; '/l/..'依作業系統為/b, 依字面為/
    let mem = () => makeMemFs(P, {
        files: { '/b/x.txt': 'b', '/x.txt': 'root' },
        dirs: ['/b/c/d', '/z'],
        links: { '/l': '/b/c', '/z/rel': '../b/c/d', '/z/abs': '/b/gone2/t', '/z/near': 'sub/t', '/dang': '/b/c/../gone/t', '/viaLink': '/l/../new', '/m1': '/m2', '/m2': '/m1', '/up': '../../b', '/tail': 'l/../new2' },
    })
    let core = (p, m = mem()) => fsRealPathCore(p, { fs: m.fs, path: P })

    for (let [p, want] of [
        ['/l/../x.txt', '/b/x.txt'], //規格: 連結之後之'..'為其所指處之上層
        ['/l/..', '/b'],
        ['/l/../..', '/'],
        ['/z/rel/../../x.txt', '/b/x.txt'],
        ['/l/./../x.txt', '/b/x.txt'],
        ['/l//..//x.txt', '/b/x.txt'],
        ['/b/c/../x.txt', '/b/x.txt'], //不經連結者同依字面
        ['/../../b', '/b'], //根之上層為根
        ['/l/../none/deep.txt', '/b/none/deep.txt'], //尾段不存在者接於實際位置之後
        ['/none/../b/x.txt', '/b/x.txt'], //不存在之段後之'..'退回一段
        ['/none/../l/../x.txt', '/b/x.txt'], //退回之後續段仍跟進連結
        ['/l/../../l/d/..', '/b/c'],
        ['/b/x.txt/../y', '/b/y'], //檔案之後之'..'同退回一段
        ['/dang/../q', '/b/gone/q'], //懸空連結依其目標續解
        ['/dang', '/b/gone/t'],
        ['/z/abs/../q', '/b/gone2/q'], //子資料夾內之懸空連結: 絕對目標自根起, 相對目標自連結所在之資料夾起
        ['/z/near/../q', '/z/sub/q'],
        ['/viaLink/../y', '/b/y'], //懸空連結之目標為'/l/../new'(即/b/new)者, 其後之'..'為/b
        ['/tail/../y', '/b/y'],
        ['/viaLink', '/b/new'], //懸空連結之目標含連結與'..'者亦依作業系統之次序
        ['/viaLink/e', '/b/new/e'],
        ['/tail/e', '/b/new2/e'], //相對之目標
        ['/up/x.txt', '/b/x.txt'],
    ]) {
        it(`should resolve ${p} to ${want}`, function() {
            assert.equal(core(p), want)
        })
    }

    it('should return null for links that point to each other and for a folder that can not be read', function() {
        assert.equal(core('/m1/../x.txt'), null)
        let m = mem()
        let real = m.fs.realpathSync
        m.fs.realpathSync = Object.assign((p) => (p === '/b/c' || p === '/l' ? fail('EACCES') : real(p)), {})
        assert.equal(core('/l/../x.txt', m), null)
    })

    it('should stop after 40 dangling links', function() {
        let links = {}
        for (let i = 0; i < 45; i++) {
            links[`/k${i}`] = `/k${i + 1}`
        }
        let m = makeMemFs(P, { files: {}, dirs: ['/b'], links })
        assert.equal(core('/k5/../t', m), '/t') //前提: 40個以內者解得出
        assert.equal(core('/k4/../t', m), null)
        //先經一個不含'..'之懸空連結再進入含'..'之目標者, 次數合計
        let m2 = makeMemFs(P, { files: {}, dirs: ['/b'], links: { ...links, '/in6': '/b/../k6', '/in5': '/b/../k5' } })
        assert.equal(core('/in6', m2), '/k45')
        assert.equal(core('/in5', m2), null)
    })

    it('should give the same as without ".." when the path has none', function() {
        for (let [a, b] of [['/l/d', '/b/c/d'], ['/l/q/w', '/b/c/q/w'], ['/z/rel', '/b/c/d']]) {
            assert.equal(core(a), b)
        }
    })

    it('should return null when the injected functions return something that is not a path', function() {
        for (let v of ['', 'rel', 123, 'a\0b']) {
            let m = mem()
            m.fs.realpathSync = () => v
            assert.equal(core('/l/../x', m), null)
        }
        for (let v of ['', 123, 'a\0b']) {
            let m = mem()
            m.fs.readlinkSync = () => v
            assert.equal(core('/dang/../x', m), null)
        }
        //中途一段不是絕對路徑者即無法取得, 不因其後各段又得絕對路徑而當成有效
        let m = mem()
        m.fs.realpathSync = (q) => (q === '/b' ? 'rel' : '/z')
        assert.equal(core('/b/c/d/../x', m), null)
        //最後一段亦同
        for (let v of ['rel', '/a\0b']) {
            m.fs.realpathSync = (q) => (q === '/b' ? '/b' : v)
            assert.equal(core('/b/../x.txt', m), null)
        }
    })

    it('should not ask the file system about empty and "." segments', function() {
        let m = mem()
        let asked = []
        let real = m.fs.realpathSync
        m.fs.realpathSync = (q) => {
            asked.push(q)
            return real(q)
        }
        assert.equal(core('/b//./c/./../x.txt', m), '/b/x.txt')
        assert.deepEqual(asked, ['/b', '/b/c', '/b/x.txt'])
    })

    it('should keep removing ".." by the text for the Windows path rules', function() {
        //規格: Windows行為不變(作業系統於解析連結之前即消去'..')
        let W = path.win32
        let m = makeMemFs(W, { files: { 'C:\\x.txt': 'r', 'C:\\b\\x.txt': 'b' }, dirs: ['C:\\b\\c'], links: { 'C:\\l': 'C:\\b\\c' } })
        assert.equal(fsRealPathCore('C:\\l\\..\\x.txt', { fs: m.fs, path: W }), 'C:\\x.txt')
        assert.equal(fsRealPathCore('/l/../x.txt', { fs: mem().fs, path: { ...P, sep: undefined } }), '/x.txt')
    })

    it('should agree with the operating system for real links', function() {
        let root = path.resolve('./test/_tmp/fsPathTreeDetail')
        removeSandbox(root)
        fs.mkdirSync(path.join(root, 'b', 'c'), { recursive: true })
        fs.writeFileSync(path.join(root, 'b', 'x.txt'), 'b')
        fs.writeFileSync(path.join(root, 'x.txt'), 'root')
        makeLink(path.join(root, 'b', 'c'), path.join(root, 'l'))
        try {
            let p = `${root}${path.sep}l${path.sep}..${path.sep}x.txt`
            //規格: 所得位置之內容與作業系統以同一寫法開檔所得相同
            assert.equal(fs.readFileSync(fsRealPath(p), 'utf8'), fs.readFileSync(p, 'utf8'))
            let q = path.relative(process.cwd(), root) + `${path.sep}l${path.sep}..${path.sep}x.txt`
            assert.equal(fsRealPath(q), fsRealPath(p))
        }
        finally {
            removeSandbox(root)
        }
    })

})


describe('fsTreeFolder: wide folders and unreadable subfolders', function() {

    let dirSt = { isDirectory: () => true, isFile: () => false, isSymbolicLink: () => false }
    let fileSt = { isDirectory: () => false, isFile: () => true, isSymbolicLink: () => false }

    //wide, n個子資料夾各含一檔之替身fs
    let wide = (n) => {
        let names = Array.from({ length: n }, (_, i) => `d${i}`)
        let st = (fp) => (fp.endsWith('.txt') ? fileSt : dirSt)
        return { statSync: st, lstatSync: st, readdirSync: (fp) => (/d\d+$/.test(fp) ? ['a.txt'] : names.slice()) }
    }

    it('should list the folders depth first in the order of readdirSync', function() {
        let m = makeMemFs(P, { files: { '/r/a/1.txt': '', '/r/a/s/2.txt': '', '/r/b.txt': '', '/r/c/3.txt': '' }, dirs: ['/r/e'] })
        let rs = fsTreeFolderCore('/r', { fs: m.fs, path: P })
        assert.deepEqual(rs.map((v) => [v.path, v.level, v.isFolder]), [
            ['/r/a', 1, true],
            ['/r/a/1.txt', 2, false],
            ['/r/a/s', 2, true],
            ['/r/a/s/2.txt', 3, false],
            ['/r/b.txt', 1, false],
            ['/r/c', 1, true],
            ['/r/c/3.txt', 2, false],
            ['/r/e', 1, true],
        ])
        assert.deepEqual(fsTreeFolderCore('/r', { fs: m.fs, path: P, levelLimit: 1 }).map((v) => v.path), ['/r/a', '/r/b.txt', '/r/c', '/r/e'])
    })

    it('should not copy the collected result again for every subfolder', function() {
        //規格: 結果陣列不隨子資料夾數重複複製; 以計次驗(不以時間): 列舉期間對結果陣列之concat為0次
        let n0 = 0
        let concat = Array.prototype.concat
        Array.prototype.concat = function(...a) { // eslint-disable-line no-extend-native
            if (this.length > 0 && this[0] && this[0].isFolder !== undefined) {
                n0 += 1
            }
            return concat.apply(this, a)
        }
        let rs = null
        try {
            rs = fsTreeFolderCore('/r', { fs: wide(300), path: P })
        }
        finally {
            Array.prototype.concat = concat // eslint-disable-line no-extend-native
        }
        assert.equal(rs.length, 600)
        assert.equal(n0, 0)
    })

    //規格: 讀不到某一子夾時錯誤帶rel(相對於起點, 以'/'相接), 訊息與code不變; 起點本身讀不到者不帶
    let broken = (opt) => {
        let m = makeMemFs(P, { files: { '/r/a/s/2.txt': '' }, dirs: [] })
        let { readdirSync, statSync, lstatSync } = m.fs
        let at = (list, fp) => (list || []).includes(fp)
        return {
            ...m.fs,
            readdirSync: (fp, ...a) => (at(opt.readdir, fp) ? fail('EACCES') : readdirSync(fp, ...a)),
            statSync: (fp, ...a) => (at(opt.stat, fp) ? fail('EACCES') : statSync(fp, ...a)),
            lstatSync: (fp, ...a) => (at(opt.lstat, fp) ? fail('EACCES') : lstatSync(fp, ...a)),
        }
    }
    for (let [title, opt, rel] of [
        ['a subfolder that can not be listed', { readdir: ['/r/a/s'] }, 'a/s'],
        ['a first-level subfolder that can not be listed', { readdir: ['/r/a'] }, 'a'],
        ['a subfolder whose state can not be read before it is entered', { lstat: ['/r/a/s'] }, 'a/s'],
        ['an entry whose kind can not be read at all', { stat: ['/r/a/s'], lstat: ['/r/a/s'], readdir: [] }, 'a/s'],
        ['the start folder itself', { readdir: ['/r'] }, undefined],
    ]) {
        for (let [name, fn] of Object.entries({ fsTreeFolderCore, fsGetFilesInFolderCore, fsGetFoldersInFolderCore })) {
            it(`${name}: should name ${title}`, function() {
                let err = null
                try {
                    fn('/r', { fs: broken(opt), path: P })
                }
                catch (e) {
                    err = e
                }
                assert.deepEqual(errShape(err), ['Error', 'operation failed (code EACCES)', 'EACCES'])
                assert.equal(err.rel, rel)
                assert.equal('rel' in err, rel !== undefined)
            })
        }
    }

    it('should name the subfolder in the errors of the functions built on it, and never take the field from a native error', async function() {
        let bad = broken({ readdir: ['/r/a/s'] })
        let native = {
            ...broken({}),
            readdirSync: () => {
                throw Object.assign(new Error('x'), { code: 'EIO', rel: 'fake' })
            },
        }
        for (let [name, fn] of Object.entries({ fsTreeFolderWithHashCore, fsGetFilesWithHashInFolderCore, fsGetFolderBasicHashCore })) {
            for (let [f, code, rel] of [[bad, 'EACCES', 'a/s'], [native, 'EIO', undefined]]) {
                let err = await fn('/r', { fs: { ...fs, ...f }, path: P, crypto }).then(() => null, (e) => e)
                assert.deepEqual([errShape(err), err.rel], [['Error', `operation failed (code ${code})`, code], rel], name)
            }
        }
        //規格: fsSyncFolder列舉來源或目標失敗者皆帶rel
        for (let side of ['/r/a/s', '/t/b']) {
            let m = makeMemFs(P, { files: { '/r/a/s/2.txt': '', '/t/b/3.txt': '' }, dirs: [] })
            let { readdirSync } = m.fs
            let f = { ...fs, ...m.fs, readdirSync: (fp, ...a) => (fp === side ? fail('EACCES') : readdirSync(fp, ...a)) }
            let err = await fsSyncFolderCore('/r', '/t', { fs: f, path: P, crypto }).then(() => null, (e) => e)
            assert.deepEqual([err.code, err.rel], ['EACCES', side.slice(3)])
        }
    })

    it('should use "/" between the names for the Windows path rules too', function() {
        let W = path.win32
        let m = makeMemFs(W, { files: { 'C:\\r\\a\\s\\2.txt': '' }, dirs: [] })
        let { readdirSync } = m.fs
        let f = { ...m.fs, readdirSync: (fp, ...a) => (fp === 'C:\\r\\a\\s' ? fail('EPERM') : readdirSync(fp, ...a)) }
        assert.throws(() => fsTreeFolderCore('C:\\r', { fs: f, path: W }), { code: 'EPERM', rel: 'a/s' })
    })

    it('should pass on a thrown value that can not carry the field', function() {
        //規格: 注入之fs所拋而不可附加者照原樣, 不因附加而改拋他種錯誤
        for (let v of [Object.freeze(new Error('frozen')), 'text', null]) {
            let m = makeMemFs(P, { files: { '/r/a/2.txt': '' }, dirs: [] })
            let { readdirSync } = m.fs
            let f = {
                ...m.fs,
                readdirSync: (fp, ...a) => {
                    if (fp === '/r/a') {
                        throw v
                    }
                    return readdirSync(fp, ...a)
                },
            }
            let got = 'none'
            try {
                fsTreeFolderCore('/r', { fs: f, path: P })
            }
            catch (e) {
                got = e
            }
            assert.ok(got === v)
        }
    })

})


describe('fsIsPathOverlap opt.returnDetail', function() {

    let mem = () => makeMemFs(P, { files: { '/a/f.txt': '' }, dirs: ['/a/b', '/c', '/d'], links: { '/l': '/a/b', '/gone': '/none' } })
    let core = (ps, opt = {}, m = mem()) => fsIsPathOverlapCore(ps, { fs: m.fs, path: P, ...opt })

    //規格: 回傳是否重疊與重疊之兩個索引; 多對者取第1個索引最小、其次第2個索引最小之一對
    for (let [ps, indexes] of [
        [[], null],
        [['/a'], null],
        [['/a', '/c'], null],
        [['/a', '/c', '/a/b'], [0, 2]],
        [['/c', '/a/b', '/a'], [1, 2]],
        [['/c', '/d', '/c'], [0, 2]],
        [['/c', '/l', '/a'], [1, 2]],
        [['/a', '/a/b', '/a/b/x'], [0, 1]],
        [['/c', '/a/b', '/d', '/a', '/d'], [1, 3]],
    ]) {
        it(`should give ${JSON.stringify(indexes)} for ${JSON.stringify(ps)}`, function() {
            assert.deepEqual(core(ps, { returnDetail: true }), { overlap: indexes !== null, indexes })
            assert.equal(core(ps), indexes !== null) //預設仍回布林
        })
    }

    it('should be enabled only by the boolean true', function() {
        for (let v of [undefined, null, false, 'true', 1, {}]) {
            assert.equal(core(['/a', '/a/b'], { returnDetail: v }), true)
        }
    })

    it('should carry the index of the element whose real location can not be read', function() {
        let msg = 'invalid ps: must be paths whose real location can be read'
        for (let [ps, i] of [[['/gone', '/a'], 0], [['/a', '/gone'], 1], [['/a', '/c', '/gone', '/gone'], 2]]) {
            assert.throws(() => core(ps, { returnDetail: true }), { message: msg, code: 'EINVAL', index: i })
            //規格: 未給選項者錯誤不變(不帶index)
            let err = null
            try {
                core(ps)
            }
            catch (e) {
                err = e
            }
            assert.deepEqual([errShape(err), 'index' in err], [['Error', msg, 'EINVAL'], false])
        }
    })

    it('should carry the index when only the state of an element or of a folder above it can not be read', function() {
        //規格: 身分判定取不到狀態者: 該路徑本身失敗者為該元素; 其上層失敗者為其下之元素
        for (let [bad, ps, i] of [
            ['/c', ['/a', '/c'], 1],
            ['/c', ['/c', '/a'], 0],
            ['/c', ['/a', '/d', '/c'], 2],
            ['/c', ['/a', '/c/k'], 1],
            ['/c', ['/c/k', '/a'], 0],
        ]) {
            let m = mem()
            let { statSync } = m.fs
            m.fs.statSync = (fp, ...a) => (fp === bad ? fail('EACCES') : statSync(fp, ...a))
            assert.throws(() => core(ps, { returnDetail: true }, m), { code: 'EACCES', index: i }, `${bad} ${JSON.stringify(ps)}`)
        }
    })

    it('should not add an index to errors that are not about one element', function() {
        let get = (f) => {
            try {
                f()
            }
            catch (e) {
                return ['index' in e, e.message]
            }
        }
        assert.deepEqual(get(() => core([''], { returnDetail: true })), [false, 'invalid ps: must be an array of non-empty strings without NUL characters'])
        let bad = {
            ...P,
            dirname: () => {
                throw new Error('x')
            },
        }
        assert.deepEqual(get(() => core(['/none/x', '/a'], { returnDetail: true, path: bad })), [false, 'invalid opt.path: must be an object whose methods do not throw'])
    })

    it('should work through the public function', function() {
        let d = path.resolve('./test')
        assert.deepEqual(fsIsPathOverlap([path.join(d, 'tools'), path.resolve('./src'), d], { returnDetail: true }), { overlap: true, indexes: [0, 2] })
        assert.equal(fsIsPathOverlap([path.join(d, 'tools'), path.resolve('./src'), d]), true)
        assert.deepEqual(fsIsPathOverlap([path.join(d, 'tools'), path.resolve('./src')], { returnDetail: true }), { overlap: false, indexes: null })
    })

})
