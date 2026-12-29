import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import fsRealPath from '../src/fsRealPath.mjs'
import fsRealPathCore from '../src/fsRealPathCore.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第920項b輪 fsRealPath(p) 與 fsRealPathCore(p, { fs, path }) 之行為表(R-FS-REALPATH-01, sgud/rule/rulebook_fspath.md); 每案標明對應之列
//  列1 p非字串、空字串、含NUL → null(先於相依檢查); Windows具名管道 → null, 不取狀態
//  列2 本身可解析 → realpathSync.native之結果(展開8.3、解開junction與符號連結、還原大小寫、去除'\\?\')
//  列3 本身不存在 → 最近之既存上層之實際位置接上其餘段(其餘段依所給之寫法); 相對路徑以工作目錄解析, '.'與'..'依字面消去(Linux、macOS上經連結之'..'依作業系統之次序, 見fsPathTreeDetail.test.mjs)
//  列4 懸空連結(連結存在而目標不存在) → 依連結之目標續解(相對目標以連結所在之實際資料夾為基準)再接其餘段; 至多續解40次(讀目標至多40次), 其後又遇懸空連結(循環) → null
//  列5 '\\?\X:\'前綴先去除(含磁碟根: realpathSync.native對'\\?\C:\'拋EISDIR)
//  列6 無法取得(各層皆不存在、ENOENT與ENOTDIR以外之錯誤、注入之fs與path回傳不合) → null, 不拋錯
//  列7 Core: opt.fs缺realpathSync、lstatSync、readlinkSync或opt.path缺resolve、dirname、basename、join → 同步拋Error(固定訊息)
let win = process.platform === 'win32'
let P = path.posix


//makeVfs, 以posix路徑之虛擬檔案系統替身(tree: 路徑 → 'dir'、'file'或['link', 目標]); 記錄呼叫
function makeVfs(tree, opt = {}) {
    let calls = []
    let nLoop = opt.nLoop || 40
    let mkErr = (code) => {
        let e = new Error(`${code}: fake`)
        e.code = code
        return e
    }
    let nodeOf = (p) => (p === '/' ? 'dir' : tree[p])
    function realpath(p, hops) {
        let parts = p.split('/').filter((s) => s !== '')
        let cur = '/'
        for (let i = 0; i < parts.length; i++) {
            let next = P.join(cur, parts[i])
            let node = nodeOf(next)
            if (node === undefined) {
                throw mkErr('ENOENT')
            }
            if (Array.isArray(node)) {
                if (opt.linkAsMissing) {
                    throw mkErr('ENOENT') //模擬: 對連結一律回不存在(驗續解上限)
                }
                if (hops >= nLoop) {
                    throw mkErr('ELOOP')
                }
                cur = realpath(P.resolve(cur, node[1]), hops + 1)
                continue
            }
            if (node === 'file' && i < parts.length - 1) {
                throw mkErr('ENOTDIR')
            }
            cur = next
        }
        return cur
    }
    function lookup(p) {
        let parent = realpath(P.dirname(p), 0)
        let q = P.join(parent, P.basename(p))
        let node = nodeOf(q)
        if (node === undefined) {
            throw mkErr('ENOENT')
        }
        return node
    }
    let realpathSync = (p) => {
        calls.push(['realpath', p])
        if (opt.realErr) {
            throw mkErr(opt.realErr)
        }
        let r = realpath(p, 0)
        return opt.realRet !== undefined ? opt.realRet : r
    }
    let vfs = {
        realpathSync: opt.noNative ? realpathSync : Object.assign((p) => realpathSync(p), { native: realpathSync }),
        lstatSync(p) {
            calls.push(['lstat', p])
            if (opt.lstatErr) {
                throw mkErr(opt.lstatErr)
            }
            let node = lookup(p)
            return { isSymbolicLink: () => Array.isArray(node) }
        },
        readlinkSync(p) {
            calls.push(['readlink', p])
            if (opt.readlinkErr) {
                throw mkErr(opt.readlinkErr)
            }
            let node = lookup(p)
            if (!Array.isArray(node)) {
                throw mkErr('EINVAL')
            }
            return node[1]
        },
    }
    return { vfs, calls }
}


//core, 以虛擬檔案系統與path.posix呼叫Core
function core(p, tree, opt = {}) {
    let { vfs, calls } = makeVfs(tree, opt)
    let r = fsRealPathCore(p, { fs: vfs, path: P })
    return { r, calls }
}


describe(`realLocation: fsRealPathCore與資料夾重疊判定共用之單一實作(內部)`, function() {

    it(`列3、列6: 本身可解析者whole為true; 取最近之既存上層者whole為false; 各層皆不存在(含根)為null; 注入之dirname不往上時Core回null; 於有限時間內結束(子行程限時10秒)`, function() {
        this.timeout(60000)
        let urlLoc = pathToFileURL(path.resolve('./src/_fsRealLocation.mjs')).href
        let urlCore = pathToFileURL(path.resolve('./src/fsRealPathCore.mjs')).href
        let code = [
            `import { realLocation } from ${JSON.stringify(urlLoc)}`,
            `import fsRealPathCore from ${JSON.stringify(urlCore)}`,
            `import path from 'path'`,
            `let P = path.posix`,
            `let mk = (code) => { let e = new Error(code); e.code = code; return e }`,
            `let none = { realpathSync: (p) => { throw mk('ENOENT') } }`,
            `let only = { realpathSync: (p) => { if (p === '/' || p === '/r') { return p } throw mk('ENOENT') } }`,
            //alt: dirname於'/a'與'/b'之間往返(不往上)
            `let alt = { ...P, dirname: (p) => (p === '/a' ? '/b' : p === '/b' ? '/a' : P.dirname(p)) }`,
            //alt2: 第3次單一引數之resolve(Core取其餘段時)改回'/zz/q', 其dirname於'/zz/q'與'/zz/w'之間往返
            `let n = 0`,
            `let alt2 = { ...P, resolve: (...a) => (a.length === 1 && ++n === 3 ? '/zz/q' : P.resolve(...a)), dirname: (p) => (p === '/zz/q' ? '/zz/w' : p === '/zz/w' ? '/zz/q' : P.dirname(p)) }`,
            `let fsN = { realpathSync: none.realpathSync, lstatSync: () => { throw mk('ENOENT') }, readlinkSync: () => { throw mk('EINVAL') } }`,
            `let fsR = { realpathSync: only.realpathSync, lstatSync: () => { throw mk('ENOENT') }, readlinkSync: () => { throw mk('EINVAL') } }`,
            `let got = [realLocation('/', { fs: none, path: P }), realLocation('/a/b', { fs: none, path: P }), realLocation('/r', { fs: only, path: P }), realLocation('/r/x/y', { fs: only, path: P }), fsRealPathCore('/a/x', { fs: fsN, path: alt }), fsRealPathCore('/r/nope/x', { fs: fsR, path: alt2 }), n]`,
            `console.log(JSON.stringify(got.map((v) => (v === undefined ? '<undefined>' : v))))`,
        ].join('\n')
        let cp = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
        let want = JSON.stringify([null, null, { real: '/r', whole: true, at: '/r' }, { real: '/r', whole: false, at: '/r' }, null, null, 3])
        assert.strict.deepStrictEqual([cp.status, String(cp.stdout).trim()], [0, want], String(cp.stderr))
    })

})


describe(`fsRealPathCore: 虛擬檔案系統(posix路徑)`, function() {

    let tree = {
        '/r': 'dir',
        '/r/a': 'dir',
        '/r/a/f.txt': 'file',
        '/r/ln': ['link', 'a'], //相對目標, 指向既存
        '/r/abs': ['link', '/r/a'],
        '/r/dl': ['link', '../t/u'], //相對目標, 懸空
        '/r/d1': ['link', '/r/d2'], //懸空鏈
        '/r/d2': ['link', '/q/z'],
        '/r/l1': ['link', 'l2'], //循環
        '/r/l2': ['link', 'l1'],
        '/r/sub': 'dir',
        '/r/sub/up': ['link', '../a/new'], //相對於連結所在之資料夾/r/sub
    }

    it(`列2: 本身可解析`, function() {
        assert.strict.deepStrictEqual(core('/r/a/f.txt', tree).r, '/r/a/f.txt')
        assert.strict.deepStrictEqual(core('/r/a', tree).r, '/r/a')
        assert.strict.deepStrictEqual(core('/', tree).r, '/')
        assert.strict.deepStrictEqual(core('/r/ln/f.txt', tree).r, '/r/a/f.txt')
        assert.strict.deepStrictEqual(core('/r/abs', tree).r, '/r/a')
    })

    it(`列3: 不存在之尾段接於最近之既存上層之實際位置; '.'、'..'依字面`, function() {
        assert.strict.deepStrictEqual(core('/r/a/nope/x.txt', tree).r, '/r/a/nope/x.txt')
        assert.strict.deepStrictEqual(core('/r/ln/nope/x.txt', tree).r, '/r/a/nope/x.txt')
        assert.strict.deepStrictEqual(core('/r/a/./nope/../y.txt', tree).r, '/r/a/y.txt')
        assert.strict.deepStrictEqual(core('/nope1/nope2', tree).r, '/nope1/nope2')
        //尾段之寫法不變(大小寫)
        assert.strict.deepStrictEqual(core('/r/ln/NoPe/X.TXT', tree).r, '/r/a/NoPe/X.TXT')
        //上層為檔(ENOTDIR)視同不存在
        assert.strict.deepStrictEqual(core('/r/a/f.txt/x', tree).r, '/r/a/f.txt/x')
        //不帶尾端分隔字元
        assert.strict.deepStrictEqual(core('/r/a/nope/', tree).r, '/r/a/nope')
    })

    it(`列4: 懸空連結依其目標續解(相對目標以連結所在之實際資料夾為基準), 再接其餘段`, function() {
        assert.strict.deepStrictEqual(core('/r/dl', tree).r, '/t/u')
        assert.strict.deepStrictEqual(core('/r/dl/x/y.txt', tree).r, '/t/u/x/y.txt')
        assert.strict.deepStrictEqual(core('/r/d1/k', tree).r, '/q/z/k')
        assert.strict.deepStrictEqual(core('/r/sub/up/k.txt', tree).r, '/r/a/new/k.txt')
        //經既存連結到達之懸空連結: /r/ln → /r/a, 於/r/a下建懸空連結
        let t2 = { ...tree, '/r/a/dd': ['link', 'gone'] }
        assert.strict.deepStrictEqual(core('/r/ln/dd/z', t2).r, '/r/a/gone/z')
    })

    it(`列4: 懸空連結之目標落在既存連結之下 → 續解後仍取實際位置`, function() {
        let t2 = { ...tree, '/r/dx': ['link', '/r/ln/nope'] }
        assert.strict.deepStrictEqual(core('/r/dx/k', t2).r, '/r/a/nope/k')
    })

    it(`列4: 循環 → null(底層報ELOOP)`, function() {
        assert.strict.deepStrictEqual(core('/r/l1', tree).r, null)
        assert.strict.deepStrictEqual(core('/r/l1/x', tree).r, null)
    })

    it(`列4: 續解上限40次(底層對連結一律報不存在時亦終止)`, function() {
        //鏈: /c/n0 → /c/n1 → … → /c/nK → /c/end(不存在)
        let chain = (K) => {
            let t = { '/c': 'dir' }
            for (let i = 0; i <= K; i++) {
                t[`/c/n${i}`] = ['link', i === K ? '/c/end' : `/c/n${i + 1}`]
            }
            return t
        }
        //40個連結(續解40次) → 可解; 41個 → null
        assert.strict.deepStrictEqual(core('/c/n0/x', chain(39), { nLoop: 1000 }).r, '/c/end/x')
        assert.strict.deepStrictEqual(core('/c/n0/x', chain(40), { nLoop: 1000 }).r, null)
        //循環而底層一律報不存在: 依上限終止, 讀取目標恰40次(第41個連結不再讀)
        let { r, calls } = core('/r/l1/x', tree, { linkAsMissing: true })
        assert.strict.deepStrictEqual(r, null)
        assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'readlink').length, 40)
        let c41 = core('/c/n0/x', chain(40), { nLoop: 1000 })
        assert.strict.deepStrictEqual(c41.calls.filter((c) => c[0] === 'readlink').length, 40)
    })

    it(`列6: ENOENT、ENOTDIR以外之錯誤 → null, 不拋錯`, function() {
        for (let code of ['EACCES', 'EPERM', 'ELOOP', 'EIO', 'EBUSY']) {
            assert.strict.deepStrictEqual([code, core('/r/a/f.txt', tree, { realErr: code }).r], [code, null])
        }
        //realpath為ENOENT而lstat報其他錯誤
        assert.strict.deepStrictEqual(core('/r/dl/x', tree, { lstatErr: 'EACCES' }).r, null)
        //readlink失敗
        assert.strict.deepStrictEqual(core('/r/dl/x', tree, { readlinkErr: 'EINVAL' }).r, null)
    })

    it(`列6: 注入之fs、path回傳不合 → null, 不拋錯`, function() {
        assert.strict.deepStrictEqual(core('/r/a/f.txt', tree, { realRet: 123 }).r, null)
        assert.strict.deepStrictEqual(core('/r/a/f.txt', tree, { realRet: null }).r, null)
        let { vfs } = makeVfs(tree)
        let pBad = { ...P, resolve: () => 123 }
        assert.strict.deepStrictEqual(fsRealPathCore('/r/a/f.txt', { fs: vfs, path: pBad }), null)
        let pThrow = {
            ...P,
            resolve: () => {
                throw new Error('boom')
            }
        }
        assert.strict.deepStrictEqual(fsRealPathCore('/r/a/f.txt', { fs: vfs, path: pThrow }), null)
        //lstat回傳不合(無isSymbolicLink)
        let vfs2 = { ...vfs, lstatSync: () => ({}) }
        assert.strict.deepStrictEqual(fsRealPathCore('/r/dl/x', { fs: vfs2, path: P }), null)
        //readlink回非字串
        let vfs3 = { ...vfs, readlinkSync: () => 123 }
        assert.strict.deepStrictEqual(fsRealPathCore('/r/dl/x', { fs: vfs3, path: P }), null)
        //realpath回空字串、相對路徑(含開頭為'..'者: 自淺基準解析可消去至根)、含NUL(前提: 同一替身回正常值時可解)
        assert.strict.deepStrictEqual(core('/r/a', tree).r, '/r/a')
        for (let v of ['', 'r/a', '..', '../r/a', '../../..', '/r/a\u0000x', '\u0000/r/a']) {
            assert.strict.deepStrictEqual([v, core('/r/a', tree, { realRet: v }).r], [v, null])
            assert.strict.deepStrictEqual([v, core('/r/a/nope', tree, { realRet: v }).r], [v, null])
        }
        //win32: realpath回'..\x'、'..'為相對路徑 → null; 回磁碟代號之絕對路徑者照回(前提)
        let fsW = (ret) => ({ realpathSync: () => ret, lstatSync: () => ({ isSymbolicLink: () => false }), readlinkSync: () => 'x' })
        assert.strict.deepStrictEqual(fsRealPathCore('C:\\r\\a', { fs: fsW('C:\\r\\a'), path: path.win32 }), 'C:\\r\\a')
        for (let v of ['..\\x', '..', '..\\..\\r']) {
            assert.strict.deepStrictEqual([v, fsRealPathCore('C:\\r\\a', { fs: fsW(v), path: path.win32 })], [v, null])
        }
        //win32: 無磁碟代號之根路徑('\r\a'、'/r/a')同Node之isAbsolute為絕對, 照回(判定須以兩個有效之基準解析, 不可依賴其左之引數)
        for (let v of ['\\r\\a', '/r/a']) {
            assert.strict.deepStrictEqual([v, fsRealPathCore('C:\\r\\a', { fs: fsW(v), path: path.win32 })], [v, v])
        }
        //readlink回空字串、含NUL(前提: 同一連結回正常目標時可解為'/t/u/x')
        assert.strict.deepStrictEqual(core('/r/dl/x', tree).r, '/t/u/x')
        for (let v of ['', '../t/u\u0000', '\u0000../t/u']) {
            let vfs4 = { ...vfs, readlinkSync: () => v }
            assert.strict.deepStrictEqual([v, fsRealPathCore('/r/dl/x', { fs: vfs4, path: P })], [v, null])
        }
    })

    it(`列6: 注入之path使其餘段接不回可解析者(正規化結果不在其下) → null`, function() {
        let { vfs } = makeVfs(tree)
        let n = 0
        //第3次單一引數之resolve(取其餘段時)改回不相干之路徑: 逐層往上至根仍未遇可解析者
        let pOdd = { ...P, resolve: (...a) => (a.length === 1 && ++n === 3 ? '/zz/q' : P.resolve(...a)) }
        assert.strict.deepStrictEqual(fsRealPathCore('/r/a/nope/x', { fs: vfs, path: pOdd }), null)
        assert.strict.deepStrictEqual(n, 3)
    })

    it(`列5: '\\\\?\\X:'前綴之去除(path.win32與替身fs, 不依平台; 底層對帶前綴者拋EISDIR)`, function() {
        let W = path.win32
        let seen = []
        let mkErr = (code) => {
            let e = new Error(code)
            e.code = code
            return e
        }
        let native = (p) => {
            seen.push(p)
            if (p.startsWith('\\\\?\\')) {
                throw mkErr('EISDIR')
            }
            if (p === 'C:\\' || p === 'C:\\Dir') {
                return p
            }
            throw mkErr('ENOENT')
        }
        let fsW = {
            realpathSync: Object.assign(native, { native }),
            lstatSync: () => {
                throw mkErr('ENOENT')
            },
            readlinkSync: () => {
                throw mkErr('EINVAL')
            }
        }
        let f = (p) => fsRealPathCore(p, { fs: fsW, path: W })
        assert.strict.deepStrictEqual(f('\\\\?\\C:\\'), 'C:\\')
        assert.strict.deepStrictEqual(f('\\\\?\\C:'), 'C:\\')
        assert.strict.deepStrictEqual(f('\\\\?\\C:\\Dir'), 'C:\\Dir')
        assert.strict.deepStrictEqual(f('\\\\?\\C:\\Dir\\nope\\x.txt'), 'C:\\Dir\\nope\\x.txt')
        assert.strict.deepStrictEqual(f('\\\\?\\C:\\Dir\\..'), 'C:\\')
        assert.strict.deepStrictEqual(f('C:/Dir/nope'), 'C:\\Dir\\nope')
        //底層從未收到帶前綴之路徑
        assert.strict.deepStrictEqual(seen.filter((p) => p.startsWith('\\\\?\\')), [])
        //'\\?\Volume{…}\'不去除前綴(交由底層); '\\?\UNC\…'之處置見下一組案(排程第920項c輪起去除)
        seen.length = 0
        assert.strict.deepStrictEqual(f('\\\\?\\Volume{0000}\\x'), null)
        assert.strict.ok(seen.length >= 1 && seen.every((p) => p.startsWith('\\\\?\\')), JSON.stringify(seen))
    })

    //列5(排程第920項c輪, ws920b需裁示9): '\\?\UNC\伺服器\分享…'比照磁碟代號去前綴為'\\伺服器\分享…'再解析, '..'不越過分享根
    //  替身fs模擬Windows: 帶'\\?\UNC\'之路徑照樣解析(回去前綴者), 故未去前綴時'..'越過分享根之結果可被看見
    let makeUnc = (links = {}) => {
        let seen = []
        let mkErr = (code) => {
            let e = new Error(code)
            e.code = code
            return e
        }
        let exist = new Set(['\\\\srv\\A\\', '\\\\srv\\A', '\\\\srv\\B\\', '\\\\srv\\B', 'C:\\', 'C:\\Dir'])
        let native = (p) => {
            seen.push(p)
            let q = p.replace(/^\\\\\?\\UNC\\/i, '\\\\')
            if (exist.has(q)) {
                return q
            }
            throw mkErr('ENOENT')
        }
        let fsW = {
            realpathSync: Object.assign(native, { native }),
            lstatSync: (p) => {
                if (links[p] !== undefined) {
                    return { isSymbolicLink: () => true }
                }
                throw mkErr('ENOENT')
            },
            readlinkSync: (p) => {
                if (links[p] !== undefined) {
                    return links[p]
                }
                throw mkErr('EINVAL')
            },
        }
        return { fsW, seen }
    }

    it(`列5: '\\\\?\\UNC\\伺服器\\分享'前綴去除後再解析, '..'不越過分享根(path.win32與替身fs, 不依平台)`, function() {
        let { fsW, seen } = makeUnc()
        let f = (p) => fsRealPathCore(p, { fs: fsW, path: path.win32 })
        let cases = [
            ['\\\\?\\UNC\\srv\\A\\..\\B\\x', '\\\\srv\\A\\B\\x'],
            ['\\\\?\\UNC\\srv\\A\\..\\..\\..\\..\\x', '\\\\srv\\A\\x'],
            ['//?/unc/srv/A/d/../../..', '\\\\srv\\A\\'],
            ['\\\\?\\Unc\\srv\\A', '\\\\srv\\A\\'],
            ['\\\\?\\UNC\\srv\\A\\nope\\y.txt', '\\\\srv\\A\\nope\\y.txt'],
        ]
        for (let [p, want] of cases) {
            assert.strict.deepStrictEqual([p, f(p)], [p, want])
        }
        //底層從未收到帶前綴之路徑
        assert.strict.deepStrictEqual(seen.filter((p) => p.startsWith('\\\\?\\')), [])
    })

    it(`列4、列5: 懸空連結之目標為'\\\\?\\UNC\\…'者同樣去前綴再解析`, function() {
        let { fsW, seen } = makeUnc({ 'C:\\Dir\\ln': '\\\\?\\UNC\\srv\\A\\t\\..\\..\\B' })
        assert.strict.deepStrictEqual(fsRealPathCore('C:\\Dir\\ln\\z', { fs: fsW, path: path.win32 }), '\\\\srv\\A\\B\\z')
        assert.strict.deepStrictEqual(seen.filter((p) => p.startsWith('\\\\?\\')), [])
    })

    it(`列5: 缺伺服器名或分享名、或伺服器名為'.'與'?'(裝置命名空間)之'\\\\?\\UNC\\'形式不改寫`, function() {
        let list = [
            '\\\\?\\UNC',
            '\\\\?\\UNC\\',
            '\\\\?\\UNC\\srv',
            '\\\\?\\UNC\\srv\\',
            '\\\\?\\UNC\\\\srv\\share',
            '\\\\?\\UNC\\.\\pipe\\x',
            '\\\\?\\UNC\\?\\C:\\x',
        ]
        for (let p of list) {
            let { fsW, seen } = makeUnc()
            fsRealPathCore(p, { fs: fsW, path: path.win32 })
            //前提: 確有向底層查詢; 查詢者皆仍帶'\\?\'前綴(未改寫)
            assert.strict.ok(seen.length >= 1 && seen.every((q) => q.startsWith('\\\\?\\')), `${p} ${JSON.stringify(seen)}`)
        }
        //伺服器名與分享名之間之連續分隔字元依path.resolve之正規化折疊(分享名非缺漏), 照樣改寫
        let dbl = makeUnc()
        assert.strict.deepStrictEqual(fsRealPathCore('\\\\?\\UNC\\srv\\\\A\\x', { fs: dbl.fsW, path: path.win32 }), '\\\\srv\\A\\x')
        //伺服器名以'.'起首之一般名稱仍改寫
        let { fsW, seen } = makeUnc()
        assert.strict.deepStrictEqual(fsRealPathCore('\\\\?\\UNC\\.s\\A\\..\\..', { fs: fsW, path: path.win32 }), null)
        assert.strict.ok(seen.length >= 1 && seen.every((q) => q.startsWith('\\\\.s\\A')), JSON.stringify(seen))
    })

    it(`列5: posix語意之path不改寫(該字串為一般目錄名)`, function() {
        let { vfs, calls } = makeVfs({ '/?': 'dir', '/?/UNC': 'dir', '/?/UNC/srv': 'dir' })
        assert.strict.deepStrictEqual(fsRealPathCore('//?/UNC/srv/share/..', { fs: vfs, path: P }), '/?/UNC/srv')
        assert.strict.ok(calls.length >= 1)
    })

    it(`列1、列4: 懸空連結之目標為具名管道 → null, 不對管道取狀態(path.win32與替身fs, 不依平台)`, function() {
        let W = path.win32
        let seen = []
        let mkErr = (code) => {
            let e = new Error(code)
            e.code = code
            return e
        }
        let isPipe = (p) => /^[\\/]{2}[.?][\\/]pipe[\\/]/i.test(p)
        let links = { 'C:\\Dir\\ln': '\\\\.\\pipe\\foo', 'C:\\Dir\\ln2': '\\\\?\\pipe\\bar' }
        let native = (p) => {
            seen.push(['realpath', p])
            if (p === 'C:\\' || p === 'C:\\Dir') {
                return p
            }
            throw mkErr('ENOENT')
        }
        let fsW = {
            realpathSync: Object.assign(native, { native }),
            lstatSync: (p) => {
                seen.push(['lstat', p])
                if (links[p] !== undefined) {
                    return { isSymbolicLink: () => true }
                }
                throw mkErr('ENOENT')
            },
            readlinkSync: (p) => {
                seen.push(['readlink', p])
                if (links[p] !== undefined) {
                    return links[p]
                }
                throw mkErr('EINVAL')
            },
        }
        for (let p of ['C:\\Dir\\ln', 'C:\\Dir\\ln\\x.txt', 'C:\\Dir\\ln2\\y']) {
            seen.length = 0
            assert.strict.deepStrictEqual([p, fsRealPathCore(p, { fs: fsW, path: W })], [p, null])
            //前提: 確有讀到連結(續解有發生); 底層從未收到具名管道之路徑
            assert.strict.ok(seen.some((c) => c[0] === 'readlink'), JSON.stringify(seen))
            assert.strict.deepStrictEqual(seen.filter((c) => isPipe(c[1])), [])
        }
    })

    it(`列2: 無realpathSync.native者用realpathSync`, function() {
        let { r, calls } = core('/r/ln/f.txt', tree, { noNative: true })
        assert.strict.deepStrictEqual(r, '/r/a/f.txt')
        assert.strict.ok(calls.length >= 1)
    })

    it(`列1: 無效路徑與具名管道 → null, 不呼叫注入之fs`, function() {
        for (let p of ['', 'a\u0000b', null, undefined, 1, {}, [], ['/r/a'], new String('/r/a'), Buffer.from('/r/a'), new URL('file:///r/a'), Symbol('x'), () => '/r/a', '\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./pipe/x']) {
            let { vfs, calls } = makeVfs(tree)
            assert.strict.deepStrictEqual(fsRealPathCore(p, { fs: vfs, path: P }), null)
            assert.strict.deepStrictEqual(calls, [])
        }
        for (let h of hostileValues()) {
            let { vfs } = makeVfs(tree)
            let r
            assert.strict.doesNotThrow(() => {
                r = fsRealPathCore(h.value, { fs: vfs, path: P })
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, null])
        }
    })

    it(`列7: 相依無效 → 同步拋固定訊息之Error; 無效路徑先於相依檢查回null`, function() {
        let { vfs } = makeVfs(tree)
        let msgFs = 'invalid opt.fs: must be an object providing realpathSync, lstatSync, readlinkSync'
        let msgPath = 'invalid opt.path: must be an object providing resolve, dirname, basename, join'
        for (let o of [undefined, {}, { fs: null, path: P }, { fs: {}, path: P }, { fs: { realpathSync: vfs.realpathSync, lstatSync: vfs.lstatSync }, path: P }]) {
            assert.strict.throws(() => fsRealPathCore('/r/a', o), (e) => e instanceof Error && e.message === msgFs)
        }
        for (let o of [{ fs: vfs }, { fs: vfs, path: null }, { fs: vfs, path: { resolve: P.resolve, dirname: P.dirname, basename: P.basename } }]) {
            assert.strict.throws(() => fsRealPathCore('/r/a', o), (e) => e instanceof Error && e.message === msgPath)
        }
        assert.strict.deepStrictEqual(fsRealPathCore('', {}), null)
        assert.strict.deepStrictEqual(fsRealPathCore(123), null)
    })

})


describe(`fsRealPath: 實體檔案系統`, function() {

    let root = path.resolve('./test/_tmp/fsRealPath')
    let R = (...a) => path.join(root, ...a)
    let realRoot = null

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(R('longfoldername_abcdef', 'sub'), { recursive: true })
        fs.writeFileSync(R('longfoldername_abcdef', 'sub', 'a.txt'), 'a')
        fs.mkdirSync(R('target'), { recursive: true })
        fs.writeFileSync(R('target', 't.txt'), 't')
        makeLink(R('target'), R('link'))
        //懸空連結: 建立後刪除其目標
        fs.mkdirSync(R('gone'), { recursive: true })
        makeLink(R('gone'), R('dangling'))
        fs.rmdirSync(R('gone'))
        realRoot = fs.realpathSync.native(root)
    })

    after(function() {
        removeSandbox(root)
        assert.strict.deepStrictEqual(fs.existsSync(root), false)
    })

    it(`列2: 既存之檔與資料夾同realpathSync.native`, function() {
        let fa = R('longfoldername_abcdef', 'sub', 'a.txt')
        assert.strict.deepStrictEqual(fsRealPath(fa), fs.realpathSync.native(fa))
        assert.strict.deepStrictEqual(fsRealPath(root), realRoot)
        assert.strict.deepStrictEqual(fsRealPathCore(fa, { fs, path }), fs.realpathSync.native(fa))
    })

    it(`列3: 相對路徑、不存在之尾段、'..'依字面`, function() {
        assert.strict.deepStrictEqual(fsRealPath('./test/_tmp/fsRealPath/longfoldername_abcdef/sub/a.txt'), path.join(realRoot, 'longfoldername_abcdef', 'sub', 'a.txt'))
        assert.strict.deepStrictEqual(fsRealPath(R('nope', 'x.txt')), path.join(realRoot, 'nope', 'x.txt'))
        assert.strict.deepStrictEqual(fsRealPath(R('longfoldername_abcdef', 'sub', '..', 'nope.txt')), path.join(realRoot, 'longfoldername_abcdef', 'nope.txt'))
        assert.strict.deepStrictEqual(fsRealPath(R('nope') + path.sep), path.join(realRoot, 'nope'))
        //上層為檔
        assert.strict.deepStrictEqual(fsRealPath(R('target', 't.txt', 'x')), path.join(realRoot, 'target', 't.txt', 'x'))
    })

    it(`列2、列3: 經連結(Windows為junction)之資料夾 → 目標之實際位置`, function() {
        assert.strict.deepStrictEqual(fsRealPath(R('link')), path.join(realRoot, 'target'))
        assert.strict.deepStrictEqual(fsRealPath(R('link', 't.txt')), path.join(realRoot, 'target', 't.txt'))
        assert.strict.deepStrictEqual(fsRealPath(R('link', 'nope', 'n.txt')), path.join(realRoot, 'target', 'nope', 'n.txt'))
    })

    it(`列4: 懸空連結(目標已刪除之junction) → 依其目標續解`, function() {
        //前提: 連結本身存在而目標不存在
        assert.strict.ok(fs.lstatSync(R('dangling')).isSymbolicLink())
        assert.strict.deepStrictEqual(fs.existsSync(R('dangling')), false)
        assert.strict.deepStrictEqual(fsRealPath(R('dangling')), path.join(realRoot, 'gone'))
        assert.strict.deepStrictEqual(fsRealPath(R('dangling', 'sub', 'x.txt')), path.join(realRoot, 'gone', 'sub', 'x.txt'))
        //依連結自身之位置判定會不同(此即採續解之理由: 寫入經懸空連結之路徑落在其目標處)
        assert.notStrictEqual(fsRealPath(R('dangling', 'x.txt')), path.join(realRoot, 'dangling', 'x.txt'))
    })

    it(`列4: 循環之連結 → null`, function() {
        let a = R('loopA')
        let b = R('loopB')
        try {
            makeLink(b, a) //目標尚不存在
            makeLink(a, b)
        }
        catch (err) {
            this.skip() //平台不允許建立指向不存在目標之連結
        }
        assert.strict.deepStrictEqual(fsRealPath(path.join(a, 'x.txt')), null)
        assert.strict.deepStrictEqual(fsRealPath(a), null)
        //連結由after之removeSandbox移除(先移除連結本身)
    })

    it(`列1: 無效路徑與具名管道 → null`, function() {
        for (let p of ['', 'a\u0000b', null, undefined, 1, {}, Buffer.from(root), new String(root), '\\\\.\\pipe\\nope-ws920b', '\\\\?\\pipe\\nope-ws920b']) {
            assert.strict.deepStrictEqual(fsRealPath(p), null)
        }
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, fsRealPath(h.value)], [h.name, null])
        }
    })

    it(`列2: Windows之大小寫還原(既存部分), 尾段依所給之寫法`, function() {
        if (!win) {
            this.skip()
        }
        let up = R('LONGFOLDERNAME_ABCDEF', 'SUB', 'A.TXT')
        assert.strict.deepStrictEqual(fsRealPath(up), path.join(realRoot, 'longfoldername_abcdef', 'sub', 'a.txt'))
        assert.strict.deepStrictEqual(fsRealPath(R('LONGFOLDERNAME_ABCDEF', 'NoPe.TXT')), path.join(realRoot, 'longfoldername_abcdef', 'NoPe.TXT'))
        //'/'分隔
        assert.strict.deepStrictEqual(fsRealPath(up.split(path.sep).join('/')), path.join(realRoot, 'longfoldername_abcdef', 'sub', 'a.txt'))
    })

    it(`列2: Windows之8.3短名展開(此磁碟區停用8.3者略過)`, function() {
        if (!win) {
            this.skip()
        }
        let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
        let short = String(r.stdout || '').trim()
        if (short === '' || short.toLowerCase() === 'longfoldername_abcdef') {
            this.skip()
        }
        assert.strict.deepStrictEqual(fsRealPath(R(short, 'sub', 'a.txt')), path.join(realRoot, 'longfoldername_abcdef', 'sub', 'a.txt'))
        assert.strict.deepStrictEqual(fsRealPath(R(short, 'nope.txt')), path.join(realRoot, 'longfoldername_abcdef', 'nope.txt'))
    })

    it(`列5: Windows之'\\\\?\\'前綴(含磁碟根)去除`, function() {
        if (!win) {
            this.skip()
        }
        assert.strict.deepStrictEqual(fsRealPath('\\\\?\\' + R('longfoldername_abcdef', 'sub', 'a.txt')), path.join(realRoot, 'longfoldername_abcdef', 'sub', 'a.txt'))
        assert.strict.deepStrictEqual(fsRealPath('\\\\?\\' + R('nope', 'x.txt')), path.join(realRoot, 'nope', 'x.txt'))
        let drive = path.parse(root).root //如'C:\'
        //底層對'\\?\C:\'拋EISDIR(本函數須先去除前綴)之情形, 由虛擬檔案系統之列5案以替身固定(替身對帶前綴者拋EISDIR); 此處只驗公開結果
        assert.strict.deepStrictEqual(fsRealPath('\\\\?\\' + drive), fs.realpathSync.native(drive))
        assert.strict.deepStrictEqual(fsRealPath('\\\\?\\' + drive.slice(0, 2)), fs.realpathSync.native(drive)) //'\\?\C:'(path.resolve去除尾端分隔字元之形)
        assert.strict.deepStrictEqual(fsRealPath('\\\\?\\' + drive.toLowerCase()), fs.realpathSync.native(drive.toLowerCase()))
        assert.strict.deepStrictEqual(fsRealPath('\\\\?\\' + drive + 'nope-ws920b\\x'), path.join(fs.realpathSync.native(drive), 'nope-ws920b', 'x'))
    })

    it(`列2、列3: Windows之UNC管理分享(無法存取者略過)`, function() {
        if (!win) {
            this.skip()
        }
        let drive = path.parse(root).root
        let unc = `\\\\localhost\\${drive[0]}$\\${root.slice(3)}`
        if (!fs.existsSync(unc)) {
            this.skip()
        }
        let want = fs.realpathSync.native(unc)
        assert.strict.deepStrictEqual(fsRealPath(unc), want)
        assert.strict.deepStrictEqual(fsRealPath(path.join(unc, 'nope', 'x.txt')), path.join(want, 'nope', 'x.txt'))
        assert.strict.deepStrictEqual(fsRealPath(`\\\\?\\UNC\\localhost\\${drive[0]}$\\${root.slice(3)}\\nope`), path.join(want, 'nope'))
        //'..'不越過分享根: 同'\\localhost\C$\'
        assert.strict.deepStrictEqual(fsRealPath(`\\\\?\\UNC\\localhost\\${drive[0]}$\\Windows\\..\\..\\..`), fsRealPath(`\\\\localhost\\${drive[0]}$\\`))
    })

    it(`列6: Windows之不存在磁碟代號 → null`, function() {
        if (!win) {
            this.skip()
        }
        let letter = null
        for (let c of 'ZYXWVUTSRQPONMLKJIHG') {
            if (!fs.existsSync(`${c}:\\`)) {
                letter = c
                break
            }
        }
        if (letter === null) {
            this.skip()
        }
        assert.strict.deepStrictEqual(fsRealPath(`${letter}:\\nope-ws920b\\x.txt`), null)
        assert.strict.deepStrictEqual(fsRealPath(`${letter}:\\`), null)
    })

})
