import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import fsDeleteFolderCore from '../src/fsDeleteFolderCore.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import holdsCwd from '../src/_fsHoldsCwd.mjs'
import { mkRoot, rmRoot, mkErr, thrower } from './tools/fsSafeKit.mjs'
import { recFs } from './tools/fsDelSafeKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


//規格: R-FS-PROTECTED-02與fsDeleteFolder、fsDeleteFolderSafe、fsCleanFolder(含*Core)之JSDoc
//  規則1: 資料夾為工作目錄本身或其上層者拒收, 任何寫法(絕對、相對、大小寫、\\?\、8.3短名、UNC管理分享、經連結)皆同, 回{ error: 固定訊息 }
//  規則2: 拒收先於任何刪除, 內容原樣
//  規則3: 其他資料夾(同層、下層、名稱以工作目錄之名稱起首者)照常刪除與清空
//  規則4: 注入之fs、path缺少判定所需之方法, 或其拋錯而無從判定者, 維持原行為
//  規則5: 資料夾同步移除目標多出之資料夾時不作此拒收: 刪除失敗以帶系統錯誤碼之Error回報
//真實之刪除只於子行程進行, 其工作目錄設在自建之夾具內; 本行程只以記錄用之替身呼叫
let NAME = 'deleteCwd'
let MSG = 'invalid fd: must not be the working directory or contain it'
let win = process.platform === 'win32'
let runner = path.resolve('./test/tools/fsDeleteCwdRunner.mjs')
let syncRunner = path.resolve('./test/tools/fsSyncCwdRunner.mjs')
let funNames = ['fsDeleteFolder', 'fsDeleteFolderCore', 'fsDeleteFolderSafe', 'fsDeleteFolderSafeCore', 'fsCleanFolder', 'fsCleanFolderCore']


describe(`folders that hold the working directory are not deleted (R-FS-PROTECTED-02)`, function() {

    this.timeout(60000)
    let root = ''
    let R = (...a) => path.join(root, ...a)

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    //run, 於工作目錄cwd對rows各路徑執行6個函數; 回傳{ 函數名: { 說明: [結果, 標記檔是否仍在] } }
    let nList = 0
    let run = (cwd, rows) => {
        nList++
        let fpList = R(`list${nList}.json`)
        fs.writeFileSync(fpList, JSON.stringify(rows))
        return runChildCase(runner, fpList, { cwd }).r
    }

    //expAll, 6個函數之期望值相同
    let expAll = (m) => Object.fromEntries(funNames.map((n) => [n, m]))

    //rows之路徑為工作目錄本身或其上層者: 全部拒收且標記檔仍在
    let chkRefused = (cwd, rows) => {
        let exp = Object.fromEntries(rows.map(([lab]) => [lab, [MSG, true]]))
        assert.deepEqual(run(cwd, rows), expAll(exp))
    }

    it(`the working directory itself, its parents and relative spellings are refused with the content untouched`, function() {
        let cwd = R('a', 'w', 'in')
        fs.mkdirSync(cwd, { recursive: true })
        let fp = path.join(cwd, 'x.txt')
        chkRefused(cwd, [
            ['itself', cwd, fp],
            ['parent', R('a', 'w'), fp],
            ['grandparent', R('a'), fp],
            ['trailing separator', cwd + path.sep, fp],
            ['parent, relative', path.join('..', '..', 'w'), fp],
            ['itself, relative', path.join('..', 'in'), fp],
            ['parent through .. in the middle', R('a', 'other', '..', 'w'), fp],
        ])
    })

    it(`Windows spellings of the same folder are refused: letter case, forward slashes, the long-path prefix`, function() {
        if (!win) {
            this.skip()
        }
        let cwd = R('b', 'w', 'in')
        fs.mkdirSync(cwd, { recursive: true })
        let fp = path.join(cwd, 'x.txt')
        chkRefused(cwd, [
            ['upper case', cwd.toUpperCase(), fp],
            ['parent, upper case', R('b', 'w').toUpperCase(), fp],
            ['forward slashes', cwd.split('\\').join('/'), fp],
            ['long-path prefix', '\\\\?\\' + cwd, fp],
            ['parent, long-path prefix', '\\\\?\\' + R('b', 'w'), fp],
        ])
    })

    it(`the 8.3 short name of a parent is refused (skipped where the volume has no short names)`, function() {
        if (!win) {
            this.skip()
        }
        let cwd = R('longfoldername_abcdef', 'in')
        fs.mkdirSync(cwd, { recursive: true })
        let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
        let short = String(r.stdout || '').trim()
        if (short === '' || short.toLowerCase() === 'longfoldername_abcdef') {
            this.skip() //此磁碟區停用8.3短名
        }
        chkRefused(cwd, [['short name', R(short), path.join(cwd, 'x.txt')]])
    })

    it(`the UNC path of the administrative share is refused (skipped where the share is not available)`, function() {
        let cwd = R('u', 'w', 'in')
        fs.mkdirSync(cwd, { recursive: true })
        let unc = (p) => `\\\\localhost\\${p[0]}$` + p.slice(2)
        if (!win || !fs.existsSync(unc(cwd))) {
            this.skip()
        }
        let fp = path.join(cwd, 'x.txt')
        chkRefused(cwd, [
            ['itself', unc(cwd), fp],
            ['parent', unc(R('u', 'w')), fp],
        ])
        chkRefused(unc(cwd), [ //工作目錄以UNC進入者, 以磁碟機寫法指定
            ['itself', cwd, fp],
            ['parent', R('u', 'w'), fp],
        ])
    })

    it(`a path that reaches a parent of the working directory through a folder link is refused`, function() {
        let cwd = R('l', 'real', 'w', 'in')
        fs.mkdirSync(cwd, { recursive: true })
        makeLink(R('l', 'real'), R('l', 'j'))
        chkRefused(cwd, [
            ['parent through a link', R('l', 'j', 'w'), path.join(cwd, 'x.txt')],
            ['itself through a link', R('l', 'j', 'w', 'in'), path.join(cwd, 'x.txt')],
        ])
    })

    it(`a working directory entered through a folder link: the real folder is refused, and on Windows also the folder that holds the link`, function() {
        let real = R('m', 'real', 'in')
        fs.mkdirSync(real, { recursive: true })
        fs.mkdirSync(R('m', 'x'))
        makeLink(R('m', 'real'), R('m', 'x', 'j'))
        let rows = [
            ['real folder', R('m', 'real'), path.join(real, 'x.txt')],
        ]
        if (win) {
            rows.push(['holder of the link', R('m', 'x'), R('m', 'x', 'y.txt')]) //刪除後工作目錄之路徑即失效(posix之工作目錄為實際路徑, 不受影響)
        }
        chkRefused(R('m', 'x', 'j', 'in'), rows)
    })

    it(`other folders are deleted or emptied as before: a sibling, a folder inside the working directory, names that begin with the same text`, function() {
        let cwd = R('c', 'w', 'in')
        fs.mkdirSync(cwd, { recursive: true })
        let rows = [
            ['sibling', R('c', 'w', 'in2'), R('c', 'w', 'in2', 'x.txt')],
            ['inside', path.join(cwd, 'sub'), path.join(cwd, 'sub', 'x.txt')],
            ['inside, relative', 'sub2', path.join(cwd, 'sub2', 'x.txt')],
            ['sibling of the parent', R('c', 'w2'), R('c', 'w2', 'x.txt')],
            ['name starts with the parent name', R('c', 'w.old'), R('c', 'w.old', 'x.txt')],
        ]
        let exp = Object.fromEntries(rows.map(([lab]) => [lab, ['success', false]]))
        assert.deepEqual(run(cwd, rows), expAll(exp))
    })

    it(`folder sync does not use this refusal: a surplus target folder that holds the working directory gives the system error on Windows and is removed elsewhere`, function() {
        let box = R('sync')
        fs.mkdirSync(path.join(box, 'src'), { recursive: true })
        fs.writeFileSync(path.join(box, 'src', 'a.txt'), 'new')
        let cwd = path.join(box, 'tar', 'extra')
        fs.mkdirSync(cwd, { recursive: true })
        assert.deepEqual(runChildCase(syncRunner, box, { cwd }).r, win ? ['reject', true, 'EPERM'] : ['resolve', true])
    })

    //以下只以記錄用之替身呼叫, 不刪除任何實體項目
    let cores = { fsDeleteFolderCore, fsDeleteFolderSafeCore, fsCleanFolderCore }
    let DEL = ['rmSync', 'unlinkSync', 'rmdirSync', 'readdirSync']

    for (let [name, f] of Object.entries(cores)) {

        it(`${name}: the refusal comes before any listing or deletion (recording stand-in, working directory of this process)`, function() {
            let cwd = path.resolve('.')
            for (let fd of [cwd, path.dirname(cwd), cwd + path.sep]) {
                let rec = recFs('dir')
                //工作目錄之上層即為根者(如工作目錄為'/w')先以受保護路徑拒收(R-FS-PROTECTED-01), 訊息為種類不合; 兩者皆先於任何列舉與刪除
                let isRoot = path.dirname(fd) === fd
                assert.deepEqual(f(fd, { fs: rec.fs, path }), { error: isRoot ? 'invalid fd: must be a folder or not exist' : MSG })
                assert.deepEqual(rec.calls.filter(([m]) => DEL.includes(m)), [])
            }
        })

        it(`${name}: an injected path without a method the check needs keeps the previous behaviour`, function() {
            let cwd = path.resolve('.')
            let rec = recFs('dir')
            assert.deepEqual(f(cwd, { fs: rec.fs, path: { ...path, relative: undefined } }).success, 'done: ' + cwd)
            assert.deepEqual(rec.calls.some(([m]) => DEL.includes(m)), true)
        })

    }

    it(`fsDeleteFolderSafeCore: onTrace gets one 'done' event with ok false and reason 'prepare', and no retry`, function() {
        let evs = []
        let rec = recFs('dir')
        let r = fsDeleteFolderSafeCore(path.resolve('.'), { fs: rec.fs, path, retries: 3, onTrace: (e) => evs.push(e) })
        assert.deepEqual(r, { error: MSG })
        assert.deepEqual(evs.filter((e) => e.type === 'done').map((e) => [e.ok, e.reason]), [[false, 'prepare']])
        assert.deepEqual(evs.filter((e) => e.type === 'retry'), [])
    })

    //holdsCwd: 替身之工作目錄為/w/in(posix)
    let mkPath = (cwd) => ({ ...path.posix, resolve: (...a) => path.posix.resolve(cwd, ...a) })
    let mkFs = ({ real = {}, ids = {}, bad = {} } = {}) => {
        let of = (tb, k) => (p) => {
            if (bad[k + p] !== undefined) {
                throw bad[k + p]
            }
            if (tb[p] === undefined) {
                throw mkErr('ENOENT')
            }
            return tb[p]
        }
        return {
            lstatSync: of(real, 'lstat:'),
            realpathSync: of(real, 'real:'),
            statSync: of(ids, 'stat:'),
        }
    }
    let same = (...ps) => Object.fromEntries(ps.map((p) => [p, p]))

    it(`holdsCwd: compares real locations, then the identity of each parent of the working directory`, function() {
        let p = mkPath('/w/in')
        let real = { ...same('/', '/w', '/w/in', '/v', '/v/in'), '/l': '/w' }
        let id = (ino) => ({ dev: 1n, ino })
        let ids = { '/': id(1n), '/w': id(2n), '/w/in': id(3n), '/v': id(2n), '/v/in': id(9n) }
        let f = mkFs({ real, ids })
        assert.deepEqual(['/w/in', '/w', '/', '/l', '/l/in', '/v', '/v/in', '/w/in/x', '/w/inn'].map((fd) => [fd, holdsCwd(fd, { fs: f, path: p })]), [
            ['/w/in', true],
            ['/w', true],
            ['/', true],
            ['/l', true], //連結所指即上層
            ['/l/in', true],
            ['/v', true], //路徑不同而dev、ino相同(同一資料夾之另一掛載位置)
            ['/v/in', false],
            ['/w/in/x', false],
            ['/w/inn', false],
        ])
        assert.deepEqual(holdsCwd('/v', { fs: mkFs({ real, ids: { ...ids, '/v': { dev: 1n, ino: 0n }, '/w': { dev: 1n, ino: 0n } } }), path: p }), false) //檔案系統不提供ino者不以此判定
    })

    it(`holdsCwd: which paths are compared when the working directory was entered through a link or a real location can not be read`, function() {
        let win32At = (cwd) => ({ ...path.win32, resolve: (...a) => path.win32.resolve(cwd, ...a) })
        let no = (...ps) => Object.fromEntries(ps.flatMap((p) => [[`real:${p}`, mkErr('EACCES')], [`lstat:${p}`, mkErr('EACCES')]]))
        let P = mkPath('/l/in') //工作目錄經連結/l(指向/w)進入
        let W = win32At('C:\\l\\in')
        let real = { ...same('/', '/w', '/w/in'), '/l': '/w', '/l/in': '/w/in' }
        let realW = { ...same('C:\\', 'C:\\w', 'C:\\w\\in'), 'C:\\l': 'C:\\w', 'C:\\l\\in': 'C:\\w\\in', 'C:\\h': 'C:\\r' }
        let rows = [
            ['posix, both real locations', P, mkFs({ real }), '/w', true],
            ['posix, both real locations, other folder', P, mkFs({ real: { ...real, '/z': '/z' } }), '/z', false],
            ['posix, the folder that holds the link is not a parent of the real working directory', mkPath('/x/l/in'), mkFs({ real: { ...real, '/x': '/x', '/x/l': '/w', '/x/l/in': '/w/in' } }), '/x', false],
            ['posix, the folder can not be read', P, mkFs({ real, bad: no('/l') }), '/l', true],
            ['posix, the working directory can not be read', P, mkFs({ real: { ...real, '/l': '/r' }, bad: no('/l/in') }), '/l', true],
            ['Windows, both real locations', W, mkFs({ real: realW }), 'C:\\w', true],
            ['Windows, the folder that holds the link', win32At('C:\\x\\l\\in'), mkFs({ real: { ...realW, 'C:\\x': 'C:\\x', 'C:\\x\\l': 'C:\\w', 'C:\\x\\l\\in': 'C:\\w\\in' } }), 'C:\\x', true],
            ['Windows, long-path prefix, nothing can be read', W, mkFs({ bad: no('C:\\l', 'C:\\l\\in', '\\\\?\\C:\\l') }), '\\\\?\\C:\\l', true],
            ['Windows, a throwing dirname: not refused', { ...W, dirname: thrower(mkErr('EIO')) }, mkFs(), 'C:\\l', false],
        ]
        assert.deepEqual(rows.map(([lab, p, f, fd]) => [lab, holdsCwd(fd, { fs: f, path: p })]), rows.map(([lab, , , , want]) => [lab, want]))
    })

    it(`holdsCwd: a real location that can not be read falls back to the resolved paths; nothing makes it throw`, function() {
        let p = mkPath('/w/in')
        let f = mkFs({ bad: { 'real:/w/in': mkErr('EACCES'), 'real:/w': mkErr('EACCES'), 'lstat:/w': mkErr('EACCES'), 'lstat:/w/in': mkErr('EACCES') } })
        assert.deepEqual([holdsCwd('/w', { fs: f, path: p }), holdsCwd('/z', { fs: f, path: p })], [true, false])
        for (let k of ['resolve', 'dirname', 'basename', 'relative', 'isAbsolute', 'sep']) {
            assert.deepEqual([k, holdsCwd('/w', { fs: f, path: { ...p, [k]: undefined } })], [k, false])
        }
        for (let k of ['resolve', 'relative']) {
            assert.deepEqual([k, holdsCwd('/w', { fs: f, path: { ...p, [k]: thrower(mkErr('EIO')) } })], [k, false])
        }
        assert.deepEqual(holdsCwd('/w', { fs: null, path: p }), false)
    })

})
