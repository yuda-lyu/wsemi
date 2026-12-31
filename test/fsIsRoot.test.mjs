/* eslint-disable no-new-wrappers */ //本檔刻意以包裝物件(new String)作為無效輸入
import assert from 'assert/strict'
import path from 'path'
import fs from 'fs'
import fsIsRoot from '../src/fsIsRoot.mjs'
import isRootWith from '../src/_fsIsRoot.mjs'
import { isProtectedPath } from '../src/_fsProtected.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'


//規格(R-FS-ROOT-01, sgud/rule/rulebook_fsroot.md): 路徑是否為磁碟或網路分享之根
//  規則1 磁碟根(含'\\?\'、'\\.\'前綴)、posix之'/' → true
//  規則2 網路分享之根(含'\\?\UNC\'、'\\.\UNC\'), 有無尾端分隔字元皆同 → true
//  規則3 經'.'、'..'、重複分隔字元化簡後為根者 → true
//  規則4 'C:'與相對路徑以實際所指判定
//  規則5 實際位置為根者(連結、junction、掛載)  → true
//  規則6 不存在而寫法不是根、不是根者 → false
//  規則7 非字串、空字串、純空白、含NUL、讀不到實際位置 → false, 不拋錯
//  指向磁碟根之連結、網路位址、掛載之磁碟區一律以替身fs驗, 不建立真實之連結, 不連線


let enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })


//genFs, 只由一張表回答之fs替身: 鍵為路徑(win32不分大小寫), 值為{ real, link, dev, ino, err }; 不在表上者為不存在. 只提供讀取狀態之方法, 並記錄呼叫
function genFs(items, isWin) {
    let calls = []
    let key = (p) => (isWin ? p.toLowerCase() : p)
    let map = new Map(Object.entries(items).map(([k, v]) => [key(k), v]))
    let of = (name, p) => {
        calls.push(`${name} ${p}`)
        let v = map.get(key(p))
        if (v === undefined) {
            throw enoent()
        }
        if (v.err) {
            throw Object.assign(new Error(v.err), { code: v.err })
        }
        return v
    }
    let native = (p) => {
        let v = of('realpath', p)
        if (v.link !== undefined) {
            throw enoent() //懸空連結
        }
        return v.real === undefined ? p : v.real
    }
    let realpathSync = Object.assign((p) => native(p), { native })
    return {
        calls,
        realpathSync,
        lstatSync: (p) => {
            let v = of('lstat', p)
            return { isSymbolicLink: () => v.link !== undefined }
        },
        readlinkSync: (p) => of('readlink', p).link,
        statSync: (p) => {
            let v = of('stat', p)
            let s = v.real === undefined ? v : of('stat', v.real)
            return { dev: BigInt(s.dev || 1), ino: BigInt(s.ino === undefined ? 5 : s.ino) }
        },
    }
}


let w32 = (fp, items = {}) => {
    let f = genFs(items, true)
    return { r: isRootWith(fp, { fs: f, path: path.win32 }), calls: f.calls }
}
let psx = (fp, items = {}) => {
    let f = genFs(items, false)
    return { r: isRootWith(fp, { fs: f, path: path.posix }), calls: f.calls }
}


//寫法即為根者(Windows語意)
let rootsWin = [
    //規則1
    'C:\\', 'C:/', 'c:\\', 'C:\\\\', 'C://', '\\\\?\\C:\\', '\\\\?\\C:', '\\\\.\\C:\\', '\\\\.\\C:', '//?/C:/', '//./c:/',
    //規則2
    '\\\\srv\\share', '\\\\srv\\share\\', '//srv/share', '//srv/share/', '\\\\srv\\share\\\\',
    '\\\\?\\UNC\\srv\\share', '\\\\?\\UNC\\srv\\share\\', '\\\\?\\unc\\srv\\share', '\\\\.\\UNC\\srv\\share', '\\\\.\\UNC\\srv\\share\\', '//?/UNC/srv/share', '//./UNC/srv/share/',
    //規則3
    'C:\\a\\..', 'C:/a//../', 'C:\\.', 'C:\\.\\', 'C:\\..', 'C:\\a\\b\\..\\..\\', '\\\\?\\C:\\a\\..', '\\\\srv\\share\\a\\..', '\\\\srv\\share\\..', '\\\\?\\UNC\\srv\\share\\a\\..',
    //不帶磁碟代號之磁碟區根
    '\\\\?\\Volume{0b1c-1}\\', '\\\\?\\Volume{0b1c-1}', '\\\\.\\volume{0b1c-1}\\', '\\\\?\\GLOBALROOT\\Device\\HarddiskVolume3\\', '\\\\?\\GLOBALROOT\\Device\\HarddiskVolume3',
]


//寫法不是根, 且不存在者(Windows語意)
let othersWin = [
    'C:\\a', 'C:\\a\\', 'C:/a/b', 'C:\\a\\..\\b', '\\\\?\\C:\\a', '\\\\.\\C:\\a', '\\\\srv\\share\\a', '//srv/share/a/', '\\\\?\\UNC\\srv\\share\\a',
    '\\\\?\\Volume{0b1c-1}\\a', '\\\\?\\GLOBALROOT\\Device\\HarddiskVolume3\\a', '\\\\?\\GLOBALROOT\\Device\\Other\\',
    '\\\\.\\pipe\\x', '\\\\srv\\pipe\\x', 'a', './a', '..\\a',
]


describe(`fsIsRoot: 寫法(Windows語意, 替身fs)`, function() {

    it(`規則1、2、3: 磁碟根與網路分享之根回true, 且不查檔案系統(不連線)`, function() {
        for (let p of rootsWin) {
            assert.deepEqual(w32(p), { r: true, calls: [] }, p)
        }
    })

    it(`規則6: 寫法不是根而不存在者回false`, function() {
        for (let p of othersWin) {
            assert.equal(w32(p).r, false, p)
        }
    })

    it(`寫法為根者, 刪除類函數之入口亦皆拒收(兩者之範圍為包含關係)`, function() {
        for (let p of rootsWin) {
            assert.equal(isProtectedPath(p), true, p)
        }
    })

    it(`規則4: 'C:'為該磁碟之目前資料夾, 依實際所指判定`, function() {
        //path.win32.resolve('C:')以目前資料夾解析, 以替身之resolve給定其所指
        let at = (cwd) => ({ ...path.win32, resolve: (...a) => path.win32.resolve(cwd, ...a.map((s) => (s === 'C:' ? '.' : s))) })
        let run = (cwd) => isRootWith('C:', { fs: genFs({ 'C:\\w': {}, 'C:\\': {} }, true), path: at(cwd) })
        assert.equal(run('C:\\'), true)
        assert.equal(run('C:\\w'), false)
    })

})


describe(`fsIsRoot: 寫法(posix語意, 替身fs)`, function() {

    it(`規則1、3: '/'及化簡後為'/'者回true, 且不查檔案系統`, function() {
        for (let p of ['/', '//', '///', '/.', '/./', '/..', '/a/..', '/a//../', '/a/b/../..']) {
            assert.deepEqual(psx(p), { r: true, calls: [] }, p)
        }
    })

    it(`規則6: Windows之寫法為一般之名稱, 不是根`, function() {
        for (let p of ['/a', '/a/', 'C:\\', '\\\\srv\\share', '//srv/share', 'C:']) {
            assert.equal(psx(p, { '/': {} }).r, false, p)
        }
    })

    it(`規則5: 連結指向'/'者回true; '..'依連結所指處計算`, function() {
        let items = { '/': { ino: 2 }, '/w': { ino: 7 }, '/w/l': { real: '/' }, '/w/m': { real: '/d/e' }, '/d': { ino: 8 }, '/d/e': { ino: 9 } }
        assert.equal(psx('/w/l', items).r, true)
        assert.equal(psx('/w/l/', items).r, true)
        assert.equal(psx('/w/m', items).r, false)
        assert.equal(psx('/w/m/..', items).r, false) //連結所指之上層/d
        assert.equal(psx('/w/m/../..', items).r, true) //連結所指之上二層, 字面為'/w'之上層'/'
        assert.equal(psx('/w/x/../m/../..', items).r, true)
    })

    it(`規則5: 字面不是根而實際為根者: 連結之後之'..'`, function() {
        let items = { '/': { ino: 2 }, '/w': { ino: 7 }, '/w/s': { ino: 6 }, '/w/s/m': { real: '/d' }, '/d': { ino: 8 } }
        assert.equal(psx('/w/s/m/..', items).r, true) //字面為/w/s, 實際為/d之上層
    })

    it(`規則5: 與'/'為同一資料夾(同dev與ino)者回true; 其他掛載點(dev不同)不是根`, function() {
        let items = { '/': { dev: 1, ino: 2 }, '/bind': { dev: 1, ino: 2 }, '/home': { dev: 9, ino: 2 }, '/etc': { dev: 1, ino: 3 }, '/zero': { dev: 1, ino: 0 } }
        assert.equal(psx('/bind', items).r, true)
        assert.equal(psx('/home', items).r, false)
        assert.equal(psx('/etc', items).r, false)
        assert.equal(psx('/zero', items).r, false) //取不到ino, 無從判定為同一資料夾
    })

})


describe(`fsIsRoot: 實際位置(Windows語意, 替身fs)`, function() {

    it(`規則5: 連結或junction指向磁碟根、網路分享之根者回true, 指向一般資料夾者回false`, function() {
        let items = {
            'C:\\': { dev: 1 },
            'C:\\w': { dev: 1 },
            'C:\\w\\toC': { real: 'C:\\' },
            'C:\\w\\toShare': { real: '\\\\srv\\share' },
            'C:\\w\\toShare2': { real: '\\\\srv\\share\\' },
            'C:\\w\\toDir': { real: 'C:\\d' },
            'C:\\d': { dev: 1 },
        }
        assert.equal(w32('C:\\w\\toC', items).r, true)
        assert.equal(w32('C:/w/toC/', items).r, true)
        assert.equal(w32('C:\\w\\toShare', items).r, true)
        assert.equal(w32('C:\\w\\toShare2', items).r, true)
        assert.equal(w32('C:\\w\\toDir', items).r, false)
        assert.equal(w32('C:\\w', items).r, false)
    })

    it(`規則5: 懸空連結之目標為根者(如未連線之磁碟)依其目標判定`, function() {
        let items = { 'C:\\': {}, 'C:\\w': {}, 'C:\\w\\z': { link: 'Z:\\' }, 'C:\\w\\y': { link: 'Z:\\y' } }
        assert.equal(w32('C:\\w\\z', items).r, false) //各層皆不存在, 讀不到實際位置
        assert.equal(w32('C:\\w\\y', items).r, false)
        assert.equal(w32('C:\\w\\z', { ...items, 'C:\\w\\z': { link: 'C:\\' } }).r, true)
    })

    it(`規則5: 掛載於資料夾之磁碟區(與上層不在同一磁碟區)回true`, function() {
        let items = { 'C:\\': { dev: 1 }, 'C:\\mnt': { dev: 1 }, 'C:\\mnt\\d': { dev: 2 }, 'C:\\mnt\\d\\a': { dev: 2 } }
        assert.equal(w32('C:\\mnt\\d', items).r, true)
        assert.equal(w32('C:\\mnt\\d\\a', items).r, false)
        assert.equal(w32('C:\\mnt', items).r, false)
    })

    it(`規則7: 讀不到實際位置或狀態者回false, 不拋錯`, function() {
        assert.equal(w32('C:\\w', { 'C:\\w': { err: 'EACCES' } }).r, false)
        assert.equal(w32('C:\\w', { 'C:\\w': { err: 'EIO' } }).r, false)
        let base = { 'C:\\': { dev: 1 }, 'C:\\w': { dev: 1 } }
        let f = genFs(base, true)
        f.statSync = () => {
            throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
        }
        assert.equal(isRootWith('C:\\w', { fs: f, path: path.win32 }), false)
        let g = genFs({ ...base, 'C:\\': { err: 'EPERM' } }, true) //上層之狀態讀不到
        assert.equal(isRootWith('C:\\w', { fs: g, path: path.win32 }), false)
        let h = genFs(base, true)
        delete base['C:\\']
        h.statSync = genFs({ 'C:\\w': { dev: 2 } }, true).statSync //上層不存在(取狀態之間被移除)
        assert.equal(isRootWith('C:\\w', { fs: h, path: path.win32 }), false)
    })

    it(`規則7: path.resolve拋錯(如工作目錄已被刪除)回false`, function() {
        let bad = {
            ...path.posix,
            resolve: () => {
                throw enoent()
            },
        }
        assert.equal(isRootWith('a', { fs: genFs({}, false), path: bad }), false)
    })

})


describe(`fsIsRoot: 實體檔案系統`, function() {

    let fd = path.resolve('./test/_tmp/fsIsRoot')
    let root = path.parse(process.cwd()).root
    let isWin = process.platform === 'win32'

    before(function() {
        removeSandbox(fd)
        fs.mkdirSync(path.join(fd, 'a', 'b'), { recursive: true })
        fs.writeFileSync(path.join(fd, 'a', 'f.txt'), 'x')
        makeLink(path.join(fd, 'a'), path.join(fd, 'l'))
        makeMountLink(path.join(fd, 'a'), path.join(fd, 'm'))
    })

    after(function() {
        removeSandbox(fd)
    })

    it(`規則1、3: 本機之根與化簡後為根者`, function() {
        assert.equal(fsIsRoot(root), true)
        assert.equal(fsIsRoot(root + 'a/..'), true)
        assert.equal(fsIsRoot(root + '.'), true)
        assert.equal(fsIsRoot(path.relative(process.cwd(), root)), true) //相對路徑所指為根
        assert.equal(fsIsRoot('/'), true)
        if (isWin) {
            assert.equal(fsIsRoot(root.replace('\\', '/')), true)
            assert.equal(fsIsRoot('\\\\?\\' + root), true)
            assert.equal(fsIsRoot('\\\\.\\' + root), true)
        }
        else {
            assert.equal(fsIsRoot('C:\\'), false)
        }
    })

    it(`規則4、6: 資料夾、檔案、連結、不存在、相對路徑`, function() {
        for (let p of ['a', 'a/b', 'a/f.txt', 'l', 'l/b', 'm', 'none', 'none/x', '.']) {
            assert.equal(fsIsRoot(path.join(fd, p)), false, p)
        }
        assert.equal(fsIsRoot('.'), false)
        assert.equal(fsIsRoot('./test/_tmp'), false)
        assert.equal(fsIsRoot(path.join(fd, 'a') + '/..'), false)
        if (isWin) {
            assert.equal(fsIsRoot(root.slice(0, 2)), false) //該磁碟之目前資料夾為套件根
            assert.equal(fsIsRoot('\\\\?\\' + path.join(fd, 'a')), false)
        }
    })

    //不建立指向根之真實連結: 只於本案內使內建fs對此一連結回報實際位置為根, 驗對外函數所取者為內建fs
    it(`規則5: 對外函數以內建fs取得之實際位置判定`, function() {
        let native = fs.realpathSync.native
        let p = path.join(fd, 'l')
        let n = 0
        try {
            fs.realpathSync.native = (q, ...a) => {
                if (path.resolve(q) === p) {
                    n++
                    return root
                }
                return native(q, ...a)
            }
            assert.equal(fsIsRoot(p), true)
            assert.equal(fsIsRoot(path.join(fd, 'a')), false)
        }
        finally {
            fs.realpathSync.native = native
        }
        assert.ok(n > 0)
        assert.equal(fsIsRoot(p), false)
    })

    it(`規則7: 無效輸入回false, 不拋錯`, function() {
        let bad = {
            toString() {
                throw new Error('x')
            },
        }
        for (let v of [undefined, null, 0, 1, NaN, true, {}, [], ['/'], () => '/', new String('/'), new Date(), Symbol('/'), bad, '', ' ', '\t\n', '\u3000', '\u0000', root + '\u0000', root + 'a\u0000/..']) {
            assert.equal(fsIsRoot(v), false)
        }
        assert.equal(fsIsRoot(), false)
    })

    it(`不改動檔案系統: 只取狀態`, function() {
        let ls = () => fs.readdirSync(fd, { recursive: true }).sort().join('|')
        let a = ls()
        for (let p of ['a', 'l', 'none', 'none/x']) {
            fsIsRoot(path.join(fd, p))
        }
        assert.equal(ls(), a)
    })

})
