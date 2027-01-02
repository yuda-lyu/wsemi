import assert from 'assert/strict'
import path from 'path'
import fs from 'fs'
import fsIsRoot from '../src/fsIsRoot.mjs'
import isRootWith from '../src/_fsIsRoot.mjs'
import chkPath from '../src/chkPath.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { isProtectedPath } from '../src/_fsProtected.mjs'


//規格(R-FS-ROOT-01, sgud/rule/rulebook_fsroot.md)
//  規則8 磁碟區之裝置寫法與命名空間本身為根; 具名管道、實體磁碟、NUL等裝置不是, 由chkPath之opt.file拒收
//  規則9 opt.onlyText為true時只看寫法, 不呼叫fs之任何函數; 未給、無效者同預設
//  一律以替身fs判定寫法, 不對這些位置操作


//genFs, 記錄呼叫之fs替身: real為realpath所回之實際位置, 未給者一切查詢皆為不存在
function genFs(real) {
    let calls = []
    let no = (name) => (p) => {
        calls.push(`${name} ${p}`)
        if (name === 'realpath' && real !== undefined) {
            return real
        }
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }
    return {
        calls,
        realpathSync: Object.assign(no('realpath'), { native: no('realpath') }),
        lstatSync: no('lstat'),
        readlinkSync: no('readlink'),
        statSync: no('stat'),
    }
}


//run, 回傳{ r, n }: 判定結果與fs之呼叫次數
function run(fp, opt, { real, p = path.win32 } = {}) {
    let f = genFs(real)
    let r = opt === undefined ? isRootWith(fp, { fs: f, path: p }) : isRootWith(fp, { fs: f, path: p }, opt)
    return { r, n: f.calls.length }
}


//變化: 前綴'\\.\', 尾端分隔字元, '/', 大小寫, 經'.'與'..'化簡
let variants = (name) => [
    `\\\\?\\${name}`, `\\\\?\\${name}\\`, `\\\\.\\${name}`, `\\\\.\\${name}\\`,
    `//?/${name.replace(/\\/g, '/')}/`, `//./${name.replace(/\\/g, '/')}`,
    `\\\\?\\${name.toLowerCase()}\\`, `\\\\?\\${name.toUpperCase()}\\`,
    `\\\\?\\${name}\\.\\`, `\\\\?\\${name}\\a\\..\\`,
]


describe(`fsIsRoot: 磁碟區之裝置寫法與命名空間本身(規則8, 替身fs)`, function() {

    let volumes = [
        'HarddiskVolume1', 'HarddiskVolume12', 'HarddiskVolumeShadowCopy1', 'Harddisk0Partition1', 'Harddisk12Partition10', 'BootPartition', 'SystemPartition',
        'GLOBALROOT\\Device\\HarddiskVolume1', 'GLOBALROOT\\Device\\HarddiskVolumeShadowCopy3', 'GLOBALROOT\\Device\\Harddisk0\\Partition1',
        'Volume{01234567-89ab-cdef-0123-456789abcdef}',
    ]
    let spaces = ['UNC', 'GLOBALROOT']

    it(`磁碟區之各種寫法回true, 且不查檔案系統`, function() {
        for (let name of volumes) {
            for (let p of variants(name)) {
                assert.deepEqual(run(p), { r: true, n: 0 }, p)
            }
        }
    })

    it(`命名空間本身之各種寫法回true, 且不查檔案系統`, function() {
        for (let name of spaces) {
            for (let p of variants(name)) {
                assert.deepEqual(run(p), { r: true, n: 0 }, p)
            }
        }
    })

    it(`其下之項目與相近之名稱不是根`, function() {
        let ps = [
            '\\\\?\\BootPartition\\a', '\\\\?\\HarddiskVolume1\\a\\', '\\\\?\\Harddisk0Partition1\\a', '\\\\?\\GLOBALROOT\\Device\\Harddisk0\\Partition1\\a', '\\\\?\\HarddiskVolumeShadowCopy1\\a',
            '\\\\?\\BootPartitionX\\', '\\\\?\\XBootPartition\\', '\\\\?\\XHarddiskVolume1\\', '\\\\?\\Harddisk0', '\\\\?\\Harddisk0\\Partition1', '\\\\?\\HarddiskPartition1',
            '\\\\?\\GLOBALROOT\\Device', '\\\\?\\GLOBALROOT\\Device\\Harddisk0', '\\\\?\\GLOBALROOT\\BootPartition', '\\\\?\\GLOBALROOT\\HarddiskVolume1', '\\\\?\\UNC\\srv', '\\\\?\\UNCX',
            '\\\\srv\\share\\BootPartition', 'C:\\BootPartition', 'C:\\HarddiskVolume1\\', 'C:\\UNC', 'BootPartition', 'UNC\\',
        ]
        for (let p of ps) {
            assert.equal(run(p).r, false, p)
            assert.equal(run(p, { onlyText: true }).r, false, p)
        }
    })

    it(`具名管道、實體磁碟、整個磁碟之分割區0、NUL不是根, chkPath之opt.file皆拒收`, function() {
        for (let p of ['\\\\.\\pipe', '\\\\?\\pipe', '\\\\.\\PhysicalDrive0', '\\\\.\\NUL', '\\\\?\\Harddisk0Partition0', '\\\\?\\GLOBALROOT\\Device\\Harddisk0\\Partition0']) {
            for (let q of [p, `${p}\\`]) {
                assert.equal(run(q).r, false, q)
                assert.equal(run(q, { onlyText: true }).r, false, q)
                assert.equal(chkPath(q, 'fd', { file: true }), 'invalid fd: must be a file path', q)
            }
        }
        assert.equal(chkPath('C:\\a', 'fd', { file: true }), '')
    })

    it(`實際位置為此類寫法者亦為根`, function() {
        assert.equal(run('C:\\w\\l', undefined, { real: '\\\\?\\HarddiskVolume3\\' }).r, true)
        assert.equal(run('C:\\w\\l', undefined, { real: '\\\\?\\HarddiskVolume3\\a' }).r, false)
    })

    it(`刪除類函數之入口原即拒收此類寫法`, function() {
        for (let name of [...volumes, ...spaces]) {
            for (let p of variants(name)) {
                assert.equal(isProtectedPath(p), true, p)
            }
        }
    })

    it(`posix語意下為一般之名稱`, function() {
        for (let p of ['\\\\?\\BootPartition\\', '\\\\?\\UNC', '//?/GLOBALROOT']) {
            assert.equal(run(p, { onlyText: true }, { p: path.posix }).r, false, p)
        }
    })

})


describe(`fsIsRoot: opt.onlyText(規則9)`, function() {

    let T = { onlyText: true }

    it(`true時只看寫法: 寫法為根者true, 其餘false, 皆不呼叫fs`, function() {
        let t = ['C:\\', 'C:/', '\\\\?\\C:\\', '\\\\.\\C:', '\\\\srv\\share', '//srv/share/', '\\\\?\\UNC\\srv\\share', 'C:\\a\\..', '\\\\srv\\share\\a\\..', '\\\\?\\Volume{a-1}\\', '\\\\?\\BootPartition\\', '\\\\?\\UNC\\']
        let f = ['C:\\a', 'C:/a/b/', '\\\\?\\C:\\a', '\\\\srv\\share\\a', '\\\\?\\UNC\\srv\\share\\a', '\\\\?\\Volume{a-1}\\a', '\\\\?\\BootPartition\\a']
        for (let p of t) {
            assert.deepEqual(run(p, T), { r: true, n: 0 }, p)
        }
        for (let p of f) {
            assert.deepEqual(run(p, T), { r: false, n: 0 }, p)
            assert.ok(run(p).n > 0, p) //對照: 預設者會查
        }
    })

    it(`true時posix之'/'與化簡後為'/'者為根, 皆不呼叫fs`, function() {
        for (let p of ['/', '//', '/.', '/a/..', '/a/b/../..']) {
            assert.deepEqual(run(p, T, { p: path.posix }), { r: true, n: 0 }, p)
        }
        for (let p of ['/a', '/a/', 'C:\\', 'a']) {
            assert.deepEqual(run(p, T, { p: path.posix }), { r: false, n: 0 }, p)
        }
    })

    it(`true時看不出實際位置為根之連結, 預設者看得出`, function() {
        for (let real of ['C:\\', '\\\\srv\\share\\']) {
            assert.deepEqual(run('C:\\w\\l', T, { real }), { r: false, n: 0 })
            assert.equal(run('C:\\w\\l', undefined, { real }).r, true)
        }
    })

    it(`true時相對路徑與'C:'以工作目錄化為絕對路徑後判定`, function() {
        let at = (cwd) => ({ ...path.win32, resolve: (...a) => path.win32.resolve(cwd, ...a.map((s) => (s === 'C:' ? '.' : s))) })
        for (let p of ['.', './', 'C:', 'a\\..']) {
            assert.deepEqual(run(p, T, { p: at('C:\\') }), { r: true, n: 0 }, p)
            assert.deepEqual(run(p, T, { p: at('C:\\w') }), { r: false, n: 0 }, p)
        }
        assert.deepEqual(run('..', T, { p: at('C:\\w') }), { r: true, n: 0 })
    })

    it(`未給、false、無效者同預設(查實際位置)`, function() {
        let bad = Object.defineProperty({}, 'onlyText', {
            enumerable: true,
            get: () => {
                throw new Error('can not read')
            },
        })
        for (let opt of [undefined, null, {}, [], 0, 3, '', 'onlyText', () => true, { onlyText: false }, { onlyText: undefined }, { onlyText: null }, { onlyText: 1 }, { onlyText: 'true' }, Object.create({ onlyText: true }), bad]) {
            let r = run('C:\\w\\l', opt, { real: 'C:\\' })
            assert.equal(r.r, true)
            assert.ok(r.n > 0)
        }
    })

    it(`無效之fp一律回false, 不拋錯, 不讀取opt`, function() {
        let n = 0
        let opt = new Proxy({ onlyText: true }, {
            getOwnPropertyDescriptor: (t, k) => {
                n++
                return Reflect.getOwnPropertyDescriptor(t, k)
            },
        })
        for (let v of [undefined, null, 1, {}, [], ['C:\\'], '', ' ', '\u3000', 'C:\\\u0000']) {
            assert.deepEqual(run(v, opt), { r: false, n: 0 })
        }
        assert.equal(n, 0)
        assert.equal(run('C:\\', opt).r, true)
        assert.ok(n > 0)
    })

    it(`opt.debug為true而非布林者警告一次, 未給debug者不警告`, function() {
        getOptReader.resetWarned()
        let ms = []
        let funLog = (...a) => {
            ms.push(a.map(String).join(' '))
        }
        run('C:\\', { onlyText: 1, funLog })
        assert.equal(ms.length, 0)
        run('C:\\', { onlyText: 1, debug: true, funLog })
        run('C:\\', { onlyText: 1, debug: true, funLog })
        assert.equal(ms.length, 1)
        assert.ok(ms[0].startsWith('[wsemi fsIsRoot] invalid opt.onlyText: must be a boolean, using default false'), ms[0])
        getOptReader.resetWarned()
    })

    it(`對外函數以第二參數給予, 作為陣列方法之回呼時(第二參數為索引)同預設`, function() {
        let root = path.parse(process.cwd()).root
        assert.equal(fsIsRoot(root, T), true)
        assert.equal(fsIsRoot('/a/..', T), true)
        assert.equal(fsIsRoot('./test', T), false)
        assert.equal(fsIsRoot('./none', T), false)
        assert.deepEqual([root, './test', ''].map(fsIsRoot), [true, false, false])
        //於本案內使內建fs對./test回報實際位置為根: 預設者查得而true給予者不查
        let org = fs.realpathSync.native
        let n = 0
        try {
            fs.realpathSync.native = () => {
                n++
                return root
            }
            assert.equal(fsIsRoot('./test', T), false)
            assert.equal(n, 0)
            assert.equal(fsIsRoot('./test'), true)
            assert.ok(n > 0)
        }
        finally {
            fs.realpathSync.native = org
        }
    })

})
