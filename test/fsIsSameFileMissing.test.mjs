import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import fsIsSameFile from '../src/fsIsSameFile.mjs'
import fsIsSameFileCore from '../src/fsIsSameFileCore.mjs'
import { mkRoot, rmRoot, mkErr } from './tools/fsSafeKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'


//規格: fsIsSameFile之JSDoc之opt.missingByPath; 規則帳本R-FS-SAMEFILE-01
//  ①兩路徑皆不存在時: 各自最近之既存上層為同一資料夾(dev與ino), 且其下各段名稱相同(Windows不分大小寫)者為同一處, 回true
//  ②任一存在者、其下名稱不同者為false; 識別取不到、連根皆不存在、名稱不同而其間有懸空連結者無從判定, 依opt.whenUnknown
//  ③未給(預設false)者不變: 不存在者為false
//  ④給了而非布林者拋錯
let NAME = 'sameMissing'
let win = process.platform === 'win32'


describe(`fsIsSameFile opt.missingByPath (R-FS-SAMEFILE-01)`, function() {

    describe(`real folders`, function() {

        let root = ''
        let R = (...a) => path.join(root, ...a)

        before(function() {
            root = mkRoot(NAME)
            fs.mkdirSync(R('longfoldername_abcdef', 'sub'), { recursive: true })
            fs.writeFileSync(R('a.txt'), 'A')
            fs.mkdirSync(R('other'))
            makeLink(R('longfoldername_abcdef'), R('j'))
            fs.mkdirSync(R('gone'))
            makeLink(R('gone'), R('dl'))
            fs.rmdirSync(R('gone'))
        })

        after(function() {
            rmRoot(NAME)
        })

        //row, [未給, 給true, 給true與whenUnknown], 且兩側對調後相同
        let row = (a, b) => {
            let of = (x, y) => [{}, { missingByPath: true }, { missingByPath: true, whenUnknown: true }].map((o) => fsIsSameFile(x, y, o))
            let r = of(a, b)
            assert.deepEqual(of(b, a), r)
            assert.deepEqual([{}, { missingByPath: true }].map((o) => fsIsSameFileCore(a, b, { ...o, fs, path })), r.slice(0, 2))
            return r
        }

        it(`both missing: the same place reached through a folder link is the same, a different name or folder is not`, function() {
            let L = (...a) => R('longfoldername_abcdef', ...a)
            assert.deepEqual(row(L('x.txt'), R('j', 'x.txt')), [false, true, true])
            assert.deepEqual(row(L('n1', 'n2', 'x.txt'), R('j', 'n1', 'n2', 'x.txt')), [false, true, true])
            assert.deepEqual(row(L('x.txt'), R('j', 'y.txt')), [false, false, false])
            assert.deepEqual(row(L('x.txt'), R('j', 'n1', 'x.txt')), [false, false, false]) //段數不同
            assert.deepEqual(row(L('x.txt'), R('other', 'x.txt')), [false, false, false])
            assert.deepEqual(row(L('x.txt'), L('x.txt')), [true, true, true]) //同一路徑字串
        })

        it(`letter case of the missing parts: not significant on Windows, significant elsewhere`, function() {
            assert.deepEqual(row(R('N1', 'X.txt'), R('n1', 'x.TXT')), [false, win, win])
            assert.deepEqual(row(R('É.txt'), R('é.txt')), [false, win, win])
        })

        it(`one exists and the other does not: not the same`, function() {
            assert.deepEqual(row(R('a.txt'), R('b.txt')), [false, false, false])
            assert.deepEqual(row(R('other'), R('other', 'x')), [false, false, false])
            assert.deepEqual(row(R('a.txt', 'x'), R('a.txt')), [false, false, false]) //上層為檔案
        })

        it(`a broken link on the way: different names can not be decided, the same name is the same`, function() {
            assert.deepEqual(row(R('dl', 'x.txt'), R('gone', 'x.txt')), [false, false, true])
            assert.deepEqual(row(R('dl'), R('gone')), [false, false, true])
            assert.deepEqual(row(R('dl', 'x.txt'), R('other', 'x.txt')), [false, false, false]) //最近之既存上層不同
            assert.deepEqual(row(path.join(R('j'), '..', 'dl', 'x.txt') + '', R('.', 'dl', 'x.txt')), [true, true, true])
        })

        it(`followLink false: a broken link itself exists, so it is not the same as a missing path`, function() {
            for (let o of [{ missingByPath: true }, { missingByPath: true, whenUnknown: true }]) {
                assert.deepEqual(fsIsSameFile(R('dl'), R('gone'), { ...o, followLink: false }), false)
                assert.deepEqual(fsIsSameFile(R('j', 'x'), R('longfoldername_abcdef', 'x'), { ...o, followLink: false }), true) //上層之連結仍跟進
            }
        })

        it(`Windows: the 8.3 short name of the parent (skipped where the volume has none), and the UNC path of the administrative share (skipped where not available)`, function() {
            if (!win) {
                this.skip()
            }
            let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
            let short = String(r.stdout || '').trim()
            let unc = `\\\\localhost\\${root[0]}$` + root.slice(2)
            let n = 0
            if (short !== '' && short.toLowerCase() !== 'longfoldername_abcdef') {
                n++
                assert.deepEqual(row(R(short, 'x.txt'), R('longfoldername_abcdef', 'x.txt')), [false, true, true])
            }
            if (fs.existsSync(unc)) {
                n++
                assert.deepEqual(row(unc + '\\n1\\x.txt', R('n1', 'x.txt')), [false, true, true])
            }
            if (n === 0) {
                this.skip()
            }
        })

    })

    describe(`injected fs`, function() {

        //mkFs, 依識別表ids取狀態([dev, ino]; Error者拋出), 不在表者為不存在; links為懸空連結(只有lstat取得到)
        let mkFs = (ids, links = []) => {
            let of = (withLink) => (p) => {
                let v = ids[p]
                if (v === undefined && withLink && links.includes(p)) {
                    v = [1, 99]
                }
                if (v === undefined) {
                    throw mkErr('ENOENT')
                }
                if (v instanceof Error) {
                    throw v
                }
                return { dev: BigInt(v[0]), ino: BigInt(v[1]) }
            }
            return { statSync: of(false), lstatSync: of(true) }
        }
        let both = (a, b, f, p = path.posix) => [false, true].map((whenUnknown) => fsIsSameFileCore(a, b, { fs: f, path: p, missingByPath: true, whenUnknown }))

        it(`the nearest existing parents are compared by dev and ino; the names below them exactly (posix)`, function() {
            let f = mkFs({ '/': [1, 1], '/a': [1, 5], '/b': [1, 5], '/c': [2, 5] })
            assert.deepEqual(both('/a/x/y', '/b/x/y', f), [true, true])
            assert.deepEqual(both('/a/x/y', '/b/X/y', f), [false, false])
            assert.deepEqual(both('/a/x', '/c/x', f), [false, false])
            assert.deepEqual(both('/a/x', '/x', f), [false, false])
        })

        it(`win32: names below the parent are compared without letter case`, function() {
            let f = mkFs({ 'C:\\': [1, 1], 'C:\\a': [1, 5], 'D:\\': [2, 1], 'D:\\b': [1, 5] })
            assert.deepEqual(both('C:\\a\\New\\X.txt', 'D:\\b\\new\\x.TXT', f, path.win32), [true, true])
            assert.deepEqual(both('C:\\a\\new\\x.txt', 'D:\\b\\new\\y.txt', f, path.win32), [false, false])
        })

        //規格: 名稱之比較經winNameKey; 磁碟上可並存為兩檔之名稱, 不因整串大寫相同或foldFileName相同而視為同一檔
        it(`win32: two names that only share the same upper case text, and are two files on the disk, are not the same`, function() {
            let f = mkFs({ 'C:\\': [1, 1], 'C:\\a': [1, 5], 'D:\\': [2, 1], 'D:\\b': [1, 5] })
            for (let [x, y] of [['Stra\u00dfe', 'STRASSE'], ['\u0131', 'I'], ['\u017f', 'S'], ['\u00b5', '\u03bc'], ['\ufb01', 'FI']]) {
                assert.equal(x.toUpperCase(), y.toUpperCase()) //前提: 整串轉大寫相同
                assert.deepEqual([both(`C:\\a\\${x}`, `D:\\b\\${y}`, f, path.win32), both(`C:\\a\\${x}\\n`, `D:\\b\\${y}\\n`, f, path.win32)], [[false, false], [false, false]], x)
            }
            for (let [x, y] of [['k', '\u212a'], ['\u00e5', '\u212b'], ['\u00df', '\u1e9e']]) {
                assert.deepEqual(both(`C:\\a\\${x}`, `D:\\b\\${y}`, f, path.win32), [false, false], x)
            }
            for (let [x, y] of [['\u00c4', '\u00e4'], ['\u03a3', '\u03c3'], ['\u1fb3', '\u1fbc'], ['\u0416', '\u0436']]) {
                assert.deepEqual(both(`C:\\a\\${x}`, `D:\\b\\${y}`, f, path.win32), [true, true], x)
            }
        })

        it(`it can not be decided when a parent has no ino, its state can not be read, or not even the root exists`, function() {
            assert.deepEqual(both('/a/x', '/b/x', mkFs({ '/': [1, 1], '/a': [1, 0], '/b': [1, 0] })), [false, true])
            assert.deepEqual(both('/a/x', '/b/x', mkFs({ '/': [1, 1], '/a': mkErr('EACCES'), '/b': [1, 5] })), [false, true])
            assert.deepEqual(both('E:\\a', 'F:\\a', mkFs({}), path.win32), [false, true])
            assert.deepEqual(both('E:\\a', 'C:\\a', mkFs({ 'C:\\': [1, 1] }), path.win32), [false, true])
        })

        it(`a broken link among the missing parts: undecided only when the names differ`, function() {
            let f = mkFs({ '/': [1, 1], '/a': [1, 5], '/b': [1, 5] }, ['/a/l'])
            assert.deepEqual(both('/a/l/x', '/b/m/x', f), [false, true])
            assert.deepEqual(both('/a/l/x', '/b/l/x', f), [true, true])
            assert.deepEqual(both('/a/k/x', '/b/m/x', f), [false, false])
        })

        it(`a value that is not a boolean throws; null and undefined are the same as not given; opt.path then also needs dirname and basename`, function() {
            let f = mkFs({ '/': [1, 1], '/a': [1, 5], '/b': [1, 5] })
            for (let v of ['true', 1, 0, '', {}, new Boolean(true)]) { // eslint-disable-line no-new-wrappers
                assert.throws(() => fsIsSameFileCore('/a/x', '/b/x', { fs: f, path: path.posix, missingByPath: v }), { message: 'invalid opt.missingByPath: must be a boolean' })
                assert.throws(() => fsIsSameFile('./a', './b', { missingByPath: v }), { message: 'invalid opt.missingByPath: must be a boolean' })
            }
            for (let v of [undefined, null, false]) {
                assert.deepEqual(fsIsSameFileCore('/a/x', '/b/x', { fs: f, path: path.posix, missingByPath: v }), false)
                assert.deepEqual(fsIsSameFileCore('/a/x', '/b/x', { fs: f, path: { resolve: path.posix.resolve }, missingByPath: v }), false)
            }
            for (let k of ['dirname', 'basename']) {
                assert.throws(() => fsIsSameFileCore('/a/x', '/b/x', { fs: f, path: { ...path.posix, [k]: undefined }, missingByPath: true }), { message: 'invalid opt.path: must be an object providing resolve, dirname, basename' })
            }
        })

    })

})
