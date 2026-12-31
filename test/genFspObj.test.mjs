import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import * as mod from 'module'
import genFspObj from '../src/genFspObj.mjs'
import fsChkFileTargetCore from '../src/fsChkFileTargetCore.mjs'
import fsExistsCore from '../src/fsExistsCore.mjs'
import fsGetEntryKindCore from '../src/fsGetEntryKindCore.mjs'
import fsGetFilesInFolderCore from '../src/fsGetFilesInFolderCore.mjs'
import fsGetFoldersInFolderCore from '../src/fsGetFoldersInFolderCore.mjs'
import fsIsFileCore from '../src/fsIsFileCore.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import fsIsPathOverlapCore from '../src/fsIsPathOverlapCore.mjs'
import fsIsSameFileCore from '../src/fsIsSameFileCore.mjs'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'
import fsReadTextCore from '../src/fsReadTextCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import isPathInside from '../src/isPathInside.mjs'
import getFileXxHash from '../src/getFileXxHash.mjs'
import { hostileValues } from './tools/hostileValues.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import { CALLS, bin, runCores } from './tools/genFspObjCores.mjs'
import hooksMode from './tools/hooksMode.mjs'


//規格: genFspObj(files, opt)之行為表; 每案標明對應之列
//  列1 回傳一般物件{ fs, path }, 內容為選入之檔案, path以「/」分隔
//  列2 files為必須參數: 未給者同其他無效之輸入而拋錯, 於Node亦不取執行環境內建之fs; 由回傳物之屬性與原型皆取不到真實之fs
//  列3 files無效: 拋固定訊息, 不帶輸入值; 空清單為只有根資料夾
//  列4 元素為File(webkitRelativePath或name)、{ path, file }(File或Blob)、{ path, type: 'folder' }
//  列5 唯讀fs之方法清單; 沒有readFileSync與寫入方法, fs*Core回報缺少之方法
//  列6 狀態、列舉(次序同Windows之Node)、讀取(BOM保留、只支援utf8)、錯誤之code與syscall同Node且不帶路徑
//  列7 選入後被刪除為ENOENT、被改動為EIO, 過長為ERR_STRING_TOO_LONG, 皆不得為空內容
//  列8 預設區分大小寫, opt.useIgnoreCase為true者不分, 列舉仍回原名稱
//  列9 不支援之選項拋錯而不忽略
//  列10 不可信之檔名('__proto__'、含'..')安全
//  列11 path各函數之結果同path.posix(工作路徑為「/」)
//  列12 不依賴Node內建模組與全域process、Buffer
describe(`genFspObj`, function() {

    let eq = assert.strict.deepStrictEqual
    let isWin = process.platform === 'win32'
    let fdt = path.resolve('./test/_tmp/genFspObj')
    let blob = (...cs) => new Blob(cs)
    let file = (name, c = 'x', ms = 1700000000000) => new File([c], name, { lastModified: ms })

    //errOf, 取拋出或reject之錯誤, 未拋錯者為null
    let errOf = async (f) => {
        try {
            await f()
        }
        catch (err) {
            return err
        }
        return null
    }

    //msgOf, 取同步拋出之訊息
    let msgOf = (f) => {
        try {
            f()
        }
        catch (err) {
            return err.message
        }
        return 'ok'
    }

    //rand, 固定種子之亂數(0至n-1之整數)
    let genRand = (seed) => (n) => {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
        return Math.floor(seed / 0x80000000 * n)
    }

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })


    describe(`列2: files is required, the real fs is never given out`, function() {

        //reach, 由v之屬性(含不可列舉、Symbol鍵、存取器之回傳值與函數本身)與原型鏈可取得之全部物件與函數
        let reach = (v) => {
            let seen = new Set()
            let todo = [v]
            while (todo.length > 0) {
                let o = todo.pop()
                if (o === null || (typeof o !== 'object' && typeof o !== 'function') || seen.has(o)) {
                    continue
                }
                seen.add(o)
                todo.push(Object.getPrototypeOf(o))
                for (let k of Reflect.ownKeys(o)) {
                    let d = Object.getOwnPropertyDescriptor(o, k)
                    todo.push(d.value, d.get, d.set)
                    if (d.get) {
                        try {
                            todo.push(o[k])
                        }
                        catch (err) {}
                    }
                }
            }
            return seen
        }

        //reals, 真實之fs、其promises與兩者之全部函數
        let reals = [fs, fs.promises, ...[fs, fs.promises].flatMap((o) => Object.keys(o).map((k) => o[k]).filter((f) => typeof f === 'function'))]

        it(`without files, or with undefined, it throws in Node.js as well, also when opt is given`, function() {
            let msg = 'invalid files: must be a FileList or an array'
            eq([msgOf(() => genFspObj()), msgOf(() => genFspObj(undefined)), msgOf(() => genFspObj(undefined, { useIgnoreCase: true }))], [msg, msg, msg])
        })

        it(`does not ask Node.js for a built-in module`, function() {
            let ori = process.getBuiltinModule
            let n = 0
            process.getBuiltinModule = function(...args) {
                n++
                return Reflect.apply(ori, process, args)
            }
            try {
                genFspObj([file('a.txt')])
                msgOf(() => genFspObj())
                eq(n, 0)
                process.getBuiltinModule('fs') //對照: 有呼叫者會被計入
                eq(n, 1)
            }
            finally {
                process.getBuiltinModule = ori
            }
        })

        it(`no property and no prototype of the result leads to the real fs or to one of its functions`, function() {
            let r = genFspObj([file('a.txt'), { path: 'd/b.txt', file: blob('b') }, { path: 'e', type: 'folder' }])
            let sts = [r.fs.statSync('a.txt'), r.fs.lstatSync('d'), r.fs.readdirSync('/', { withFileTypes: true }), genFspObj([])]
            let got = reach([r, ...sts])
            eq(reals.filter((v) => got.has(v)).length, 0)
            assert.strict.ok(got.has(r.fs.promises.readFile) && got.has(r.path.join) && got.has(Object.prototype), 'the walk covers nested members and prototypes')
            //對照: 藏於屬性、原型、存取器、不可列舉屬性、Symbol鍵或函數之屬性者皆走得到
            let hides = [
                { a: { b: fs } },
                Object.create(Object.create(fs)),
                { a: Object.defineProperty({}, 'b', { get: () => fs }) },
                Object.defineProperty({}, 'b', { value: fs.promises }),
                { [Symbol('b')]: fs.writeFileSync },
                { f: Object.assign(() => {}, { raw: fs.promises.rm }) },
            ]
            for (let [i, h] of hides.entries()) {
                assert.strict.ok(reals.some((v) => reach(h).has(v)), String(i))
            }
        })

        it(`no name of a function of the real fs is found except the read methods`, function() {
            let r = genFspObj([file('a.txt')])
            let names = (o, real) => Object.keys(real).filter((k) => typeof real[k] === 'function' && k in o).sort()
            eq(names(r.fs, fs), ['existsSync', 'lstatSync', 'openAsBlob', 'readdirSync', 'realpathSync', 'statSync'])
            eq(names(r.fs.promises, fs.promises), ['lstat', 'readFile', 'readdir', 'stat'])
        })

    })


    describe(`files`, function() {

        it(`列1: gives a plain object { fs, path }; the result does not share content with another call`, function() {
            let a = genFspObj([file('a.txt')])
            let b = genFspObj([file('b.txt')])
            eq(Object.getPrototypeOf(a), Object.prototype)
            eq(Object.keys(a), ['fs', 'path'])
            eq([a.fs.existsSync('a.txt'), a.fs.existsSync('b.txt'), b.fs.existsSync('a.txt'), b.fs.existsSync('b.txt')], [true, false, false, true])
            assert.strict.ok(a.fs !== fs && a.path !== path)
        })

        it(`列4: accepts File (webkitRelativePath, else name), { path, file } with a File or a Blob, and { path, type: 'folder' }`, async function() {
            let f = file('b.txt', 'B')
            Object.defineProperty(f, 'webkitRelativePath', { value: 'data/sub/b.txt' })
            let e = file('c.txt', 'C')
            Object.defineProperty(e, 'webkitRelativePath', { value: '' }) //非以資料夾選入者為空字串
            let r = genFspObj([
                f,
                e,
                file('d.txt', 'D'),
                { path: 'data/e.txt', file: file('other.txt', 'E') }, //以path為準, 不看File之名稱
                { path: '/data/f.bin', file: blob('F') },
                { path: 'data/empty', type: 'folder' },
                { type: 'folder', path: '/data/empty2', name: 'empty2', entry: {}, file: null }, //拖放之資料夾項目
                { type: 'file', path: '/data/g.txt', name: 'g.txt', entry: {}, file: file('g.txt', 'G') }, //拖放之檔案項目
            ])
            eq(r.fs.readdirSync('/'), ['c.txt', 'd.txt', 'data'])
            eq(r.fs.readdirSync('/data'), ['e.txt', 'empty', 'empty2', 'f.bin', 'g.txt', 'sub'])
            eq(r.fs.readdirSync('/data/empty'), [])
            for (let [fp, c] of [['data/sub/b.txt', 'B'], ['c.txt', 'C'], ['d.txt', 'D'], ['data/e.txt', 'E'], ['data/f.bin', 'F'], ['data/g.txt', 'G']]) {
                eq(await r.fs.promises.readFile(fp, 'utf8'), c)
            }
        })

        it(`列4: a path property of a File is not used, and { path, file } does not use webkitRelativePath`, function() {
            let f = file('a.txt')
            Object.defineProperty(f, 'path', { value: 'x/other.txt' }) //有些執行環境之File自帶path
            eq(genFspObj([f]).fs.readdirSync('/'), ['a.txt'])
            let g = file('b.txt')
            Object.defineProperty(g, 'webkitRelativePath', { value: 'data/b.txt' })
            eq(genFspObj([{ path: 'c.txt', file: g }]).fs.readdirSync('/'), ['c.txt'])
        })

        it(`列3, 列4: accepts a FileList; an empty list gives only the root folder`, function() {
            //FileList只有瀏覽器有, 此以同標籤之類陣列物件代之
            let fl = { 0: file('a.txt'), 1: file('b.txt'), length: 2, [Symbol.toStringTag]: 'FileList' }
            eq(genFspObj(fl).fs.readdirSync('/'), ['a.txt', 'b.txt'])
            for (let v of [[], { length: 0, [Symbol.toStringTag]: 'FileList' }]) {
                let r = genFspObj(v)
                eq([r.fs.readdirSync('/'), r.fs.existsSync('/'), r.fs.statSync('/').isDirectory(), r.fs.existsSync('a')], [[], true, true, false])
                eq(fsTreeFolderCore('/', { ...r, levelLimit: null }), [])
            }
        })

        it(`列4: the given list is not changed, and changing it afterwards has no effect`, function() {
            let it0 = Object.freeze({ path: 'a.txt', file: blob('a') })
            let fls = [it0]
            let r = genFspObj(fls)
            eq(fls.length === 1 && fls[0] === it0, true)
            fls.push({ path: 'b.txt', file: blob('b') })
            eq(r.fs.readdirSync('/'), ['a.txt'])
        })

        it(`列3: a list that is not a FileList or an array throws`, function() {
            let msg = 'invalid files: must be a FileList or an array'
            for (let v of [undefined, null, 0, 1, '', 'a.txt', true, false, {}, { length: 0 }, { length: 1, 0: file('a.txt') }, () => {}, new Map(), new Set([file('a.txt')]), file('a.txt'), blob('a'), Symbol('a')]) {
                eq(msgOf(() => genFspObj(v)), msg)
            }
        })

        it(`列3: a hostile list throws a fixed message, the thrown text of the caller is not passed on`, function() {
            for (let { name, value } of hostileValues()) {
                assert.strict.match(msgOf(() => genFspObj(value)), /^invalid files(\[0\])?: must be /, name)
                assert.strict.match(msgOf(() => genFspObj([value])), /^invalid files\[0\](\.path|\.file)?: must be /, name)
            }
            //length不可信之陣列Proxy: 少報會使其後之檔案靜默略過
            for (let n of [NaN, 0, 1, -1, 1.5, '2']) {
                let p = new Proxy([file('a.txt'), file('b.txt')], { get: (o, k, r) => (k === 'length' ? n : Reflect.get(o, k, r)) })
                eq(msgOf(() => genFspObj(p)), 'invalid files: must be a FileList or an array')
            }
            //標籤為FileList而length無效者, 不當成空清單
            for (let n of [undefined, null, NaN, -1, 1.5, '1']) {
                eq(msgOf(() => genFspObj({ length: n, 0: file('a.txt'), [Symbol.toStringTag]: 'FileList' })), 'invalid files: must be a FileList or an array')
            }
        })

        it(`列3: a File whose size or lastModified can not be read throws with its index, the thrown text is not passed on`, function() {
            let boom = () => {
                throw new Error('secret')
            }
            for (let d of [{ get: boom }, { value: Symbol('secret') }, { value: 5n }]) {
                eq(msgOf(() => genFspObj([file('a.txt'), Object.defineProperty(file('b.txt'), 'lastModified', d)])), 'invalid files[1].file: must be a Blob or a File')
            }
            eq(msgOf(() => genFspObj([{ path: 'a.txt', file: Object.defineProperty(blob('a'), 'size', { get: boom }) }])), 'invalid files[0].file: must be a Blob or a File')
        })

        it(`列3: an invalid element throws with its index, without the name of the file`, function() {
            let ok = file('a.txt')
            let msg = `invalid files[1]: must be a File, { path, file } or { path, type: 'folder' }`
            let getter = Object.defineProperty({}, 'path', {
                get: () => {
                    throw new Error('secret')
                },
                enumerable: true
            })
            let cases = [
                ...[undefined, null, 1, 'b.txt', {}, [], [ok], blob('b'), { file: blob('b') }, { path: undefined, file: blob('b') }, getter].map((v) => [v, msg]),
                ...[null, 1, '', {}, ['b']].map((v) => [{ path: v, file: blob('b') }, 'invalid files[1].path: must be a non-empty string']),
                [{ path: 'b\0', file: blob('b') }, 'invalid files[1].path: must not contain a NUL character'],
                [file(''), 'invalid files[1].path: must be a non-empty string'],
                ...[undefined, null, 'b', {}, new Uint8Array(1), new ArrayBuffer(1)].map((v) => [{ path: 'b.txt', file: v }, 'invalid files[1].file: must be a Blob or a File']),
                [{ path: 'b.txt', type: 'unknow', file: null }, 'invalid files[1].file: must be a Blob or a File'],
                [{ path: 'b', type: 'folder', file: blob('b') }, 'invalid files[1].file: must not be given for a folder'],
            ]
            for (let [v, m] of cases) {
                eq(msgOf(() => genFspObj([ok, v])), m)
            }
            // eslint-disable-next-line no-sparse-arrays
            eq(msgOf(() => genFspObj([ok, , ok])), msg)
        })

        it(`列3: a path given twice, and a path used as both a file and a folder, throw`, function() {
            let f = (p) => ({ path: p, file: blob('x') })
            let d = (p) => ({ path: p, type: 'folder' })
            let dup = 'invalid files[1].path: must be a unique file path (duplicated with files[0])'
            let dupFd = 'invalid files[1].path: must be a unique folder path (duplicated with files[0])'
            let both = 'invalid files[1].path: must not be both a file and a folder (conflicts with files[0])'
            let root = 'invalid files[1].path: must be a file path'
            let cases = [
                [[f('a'), f('a')], dup],
                [[f('a/b'), f('/a/./c/../b')], dup], //寫法不同而為同一路徑
                [[f('a'), f('../a')], dup],
                [[d('a'), d('/a/')], dupFd],
                [[d('/'), d('.')], dupFd],
                [[f('a'), f('b'), f('a')], 'invalid files[2].path: must be a unique file path (duplicated with files[0])'], //指出對方而非前一個
                [[f('a/b'), d('a'), d('a')], 'invalid files[2].path: must be a unique folder path (duplicated with files[1])'], //指出明確給過者, 而非由其推得資料夾者
                [[f('b/c'), f('a/b'), d('a'), f('a')], 'invalid files[3].path: must not be both a file and a folder (conflicts with files[1])'],
                [[f('a'), d('a')], both],
                [[d('a'), f('a')], both],
                [[f('a'), f('a/b')], both],
                [[f('a/b'), f('a')], both],
                [[f('a'), f('a/b/c')], both],
                [[f('a'), d('a/b')], both],
                [[f('a'), f('/')], root], //根恆為資料夾
                [[f('a'), f('b/..')], root],
                [[f('..')], 'invalid files[0].path: must be a file path'],
                [[file('.')], 'invalid files[0].path: must be a file path'],
                //合法: 由檔案路徑推得之上層資料夾, 另外明確給出者不為重複
                [[f('a/b'), d('a')], 'ok'],
                [[d('a'), f('a/b')], 'ok'],
                [[d('a'), d('a/b')], 'ok'],
                [[f('a/b'), d('/')], 'ok'],
                [[f('a'), f('A')], 'ok'],
            ]
            for (let [files, msg] of cases) {
                eq(msgOf(() => genFspObj(files)), msg, JSON.stringify(files.map((v) => v.path)))
            }
        })

        it(`列8: opt that is not as expected is treated as not given, without throwing`, function() {
            let fls = [{ path: 'a', file: blob('') }, { path: 'A', file: blob('') }] //區分大小寫才不重複
            for (let { name, value } of hostileValues()) {
                eq(msgOf(() => genFspObj(fls, value)), 'ok', name)
                eq(msgOf(() => genFspObj(fls, { useIgnoreCase: value })), 'ok', name)
            }
            for (let v of [null, 1, 'true', 0, {}, []]) {
                eq(msgOf(() => genFspObj(fls, { useIgnoreCase: v })), 'ok')
            }
            //debug為true時警告, 固定詞彙
            let logs = []
            genFspObj(fls, { useIgnoreCase: 'secret', debug: true, funLog: (msg) => logs.push(msg) })
            eq(logs.length, 1)
            eq(logs[0], '[wsemi genFspObj] invalid opt.useIgnoreCase: must be a boolean, using default false')
            //每鍵只讀一次, useIgnoreCase於入口先讀
            let keys = []
            let opt = {}
            for (let k of ['debug', 'funLog', 'useIgnoreCase']) {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get: () => {
                        keys.push(k)
                        return undefined
                    }
                })
            }
            genFspObj(fls, opt)
            eq(keys, ['useIgnoreCase', 'debug'])
        })

    })


    describe(`same as the fs of Node.js for the same folder`, function() {

        //names, 供次序與名稱對照之檔名: 符號、數字、大小寫混合、中文、全形、輔助平面
        let names = ['b.txt', 'A.txt', 'a1.txt', '_u.txt', 'Z.txt', '^c.txt', '~t.txt', '-m.txt', '測試.txt', '說明.txt', 'éa.txt', 'Éb.txt', 'ßa.txt', 'sz.txt', 'SSa.txt', 'µ.txt', 'Ω1.txt', 'ω2.txt', 'ız.txt', 'iz.txt', 'Iy.txt', '10.txt', '9.txt', '.hidden', 'name with space.txt', '\u{1F600}.txt', '\uE000.txt', '\uFF21.txt', '\uFF42.txt', 'noext', 'x.tar.gz', '[b].txt', '{c}.txt', `it's.txt`, '__proto__', 'constructor']
        let rels = [...names, ...names.map((n) => `sub/${n}`), 'sub/deep/er/t.txt', 'zero.bin', 'bom.txt', 'bad utf8.bin']
        let r = null
        let fd = path.join(fdt, 'same')

        before(function() {
            for (let [i, rel] of rels.entries()) {
                let fp = path.join(fd, rel)
                fs.mkdirSync(path.dirname(fp), { recursive: true })
                let c = Buffer.from(`content ${i} 內容`)
                c = rel === 'zero.bin' ? Buffer.alloc(0) : rel === 'bom.txt' ? Buffer.from('\uFEFFabc') : rel === 'bad utf8.bin' ? Buffer.from([0x61, 0xff, 0xe4, 0xb8, 0x62, 0xf0, 0x9f, 0xc0]) : c
                fs.writeFileSync(fp, c)
                fs.utimesSync(fp, 1700000000 + i, 1700000000 + i)
            }
            fs.mkdirSync(path.join(fd, 'empty'))
            let files = [...rels].reverse().map((rel) => ({ path: rel, file: new File([fs.readFileSync(path.join(fd, rel))], 'x', { lastModified: fs.statSync(path.join(fd, rel)).mtimeMs }) }))
            r = genFspObj([...files, { path: 'empty', type: 'folder' }])
        })

        //snap, 執行並取可比對之結果: 錯誤只取code與syscall
        let snap = async (f) => {
            try {
                return await f()
            }
            catch (err) {
                return { code: err.code, syscall: err.syscall }
            }
        }

        //pickStat, 資料夾之大小與時間依檔案系統而異, 只比種類; mtime為由mtimeMs產生之日期, 另以chkDate驗, 不與Node比對(Node 26.15.1曾於mtimeMs有效時給出無效之日期1次)
        let pickStat = (s) => (s === undefined ? 'undefined' : { f: s.isFile(), d: s.isDirectory(), l: s.isSymbolicLink(), ...(s.isFile() ? { size: s.size, mtimeMs: s.mtimeMs } : {}) })
        let chkDate = (s) => {
            eq(s.mtime instanceof Date, true)
            eq(s.mtime.getTime(), s.mtimeMs)
            return s
        }

        it(`列6: readdirSync lists the same names in the same order as Windows, with the same kinds`, async function() {
            let sort = (vs) => (isWin ? vs : [...vs].sort()) //他平台之次序依檔案系統而異, 只比集合
            for (let rel of ['.', 'sub', 'sub/deep', 'empty', 'sub/']) {
                let [a, b] = [r.fs.readdirSync(rel), fs.readdirSync(path.join(fd, rel))]
                eq(sort(a), sort(b), rel)
                let kinds = (vs) => sort(vs.map((v) => `${v.name}|${v.isFile()}|${v.isDirectory()}|${v.isSymbolicLink()}`))
                let da = r.fs.readdirSync(rel, { withFileTypes: true })
                eq(kinds(da), kinds(fs.readdirSync(path.join(fd, rel), { withFileTypes: true })), rel)
                eq([...new Set(da.map((v) => v.parentPath))], rel === 'empty' ? [] : [rel])
                eq(await r.fs.promises.readdir(rel), a)
            }
            eq(r.fs.readdirSync('/').length, names.length + 5)
        })

        it(`列6: the order is fixed: letters without regard to case, by UTF-16 code unit`, function() {
            let ns = ['b', 'A', '_', '^', 'Z', 'a1', '9', '10', '-', 'é', 'z', '測', '\u{1F600}', '\uE000', 'B2']
            let want = ['-', '10', '9', 'A', 'a1', 'b', 'B2', 'Z', '^', '_', 'é', '測', '\u{1F600}', '\uE000']
            let mk = (vs) => genFspObj(vs.map((n) => ({ path: `d/${n}`, file: blob('') }))).fs.readdirSync('d')
            eq(mk(ns.filter((n) => n !== 'z')), want)
            eq(mk(ns.filter((n) => n !== 'z').reverse()), want)
            for (let vs of [ns, [...ns].reverse()]) {
                eq(mk(vs), [...want.slice(0, 8), 'z', ...want.slice(8)]) //只有大小寫不同者依原字, 大寫在前
            }
            //含非ASCII字者與不含者以相同之規則比較: '!'在'$'之前, 其後之字不影響
            eq(mk(['a$', 'a!é', 'a!測', 'a!b']), ['a!b', 'a!é', 'a!測', 'a$'])
        })

        it(`列6: two names compare with opposite signs in the two directions, so the order does not depend on the engine`, function() {
            let f = genFspObj(['b', 'A', 'a', 'é', '_'].map((n) => ({ path: n, file: blob('') }))).fs
            let proto = Array.prototype
            let ori = proto.sort
            let [n, bad, names] = [0, 0, null]
            proto.sort = function(cmp) {
                for (let x of this) {
                    for (let y of this) {
                        if (x !== y) {
                            n++
                            bad += cmp(x, y) * cmp(y, x) < 0 ? 0 : 1
                        }
                    }
                }
                return ori.call(this, cmp)
            }
            try {
                names = f.readdirSync('/')
            }
            finally {
                proto.sort = ori
            }
            eq([n, bad, names], [20, 0, ['A', 'a', 'b', '_', 'é']])
        })

        it(`列6: statSync, lstatSync and existsSync give the same result for random paths`, async function() {
            let rand = genRand(20261223)
            let toks = ['sub', 'deep', 'er', 't.txt', 'A.txt', 'b.txt', 'empty', 'zero.bin', 'nope', '.', '..', '', '測試.txt', '__proto__', 'toString']
            let nErr = 0
            let nOk = 0
            for (let i = 0; i < 1500; i++) {
                let rel = Array.from({ length: 1 + rand(5) }, () => toks[rand(toks.length)]).join('/').replace(/^\/+/, '')
                if (rel === '' || path.posix.normalize(rel).startsWith('..')) {
                    continue
                }
                let real = path.resolve(fd, rel) //「..」依字面消去(同Windows之Node)
                eq(r.fs.existsSync(rel), fs.existsSync(real), rel)
                for (let m of ['statSync', 'lstatSync']) {
                    let a = await snap(() => pickStat(chkDate(r.fs[m](rel))))
                    let b = await snap(() => pickStat(fs[m](real)))
                    if (b.code === 'ENOTDIR') {
                        b.code = 'ENOENT' //檔案之下之路徑, Linux與macOS為ENOTDIR, Windows為ENOENT
                    }
                    eq(a, b, `${m} ${rel}`)
                    eq(await snap(async () => pickStat(await r.fs.promises[m.replace('Sync', '')](rel))), a)
                    let c = await snap(() => pickStat(fs[m](real, { throwIfNoEntry: false }))) //檔案之下之路徑: Node於Windows回undefined, 於Linux仍拋ENOTDIR(throwIfNoEntry只管ENOENT); 本函數各平台一律同Windows
                    eq(pickStat(r.fs[m](`/${rel}`, { throwIfNoEntry: false })), c.code === 'ENOTDIR' ? 'undefined' : c)
                    a.code ? nErr++ : nOk++
                }
            }
            assert.strict.ok(nErr > 200 && nOk > 200, `${nErr} ${nOk}`) //兩類皆有足夠樣本
        })

        it(`列6: promises.readFile gives the same bytes and the same text (the BOM is kept)`, async function() {
            for (let rel of rels) {
                let real = path.join(fd, rel)
                let u = await r.fs.promises.readFile(rel)
                eq([Object.prototype.toString.call(u), Buffer.from(u).equals(fs.readFileSync(real))], ['[object Uint8Array]', true], rel)
                for (let opt of ['utf8', 'utf-8', 'UTF-8', { encoding: 'utf8' }]) {
                    eq(await r.fs.promises.readFile(rel, opt), await fs.promises.readFile(real, opt), rel)
                }
                for (let opt of [null, {}, { encoding: null }, { encoding: undefined }]) {
                    eq((await r.fs.promises.readFile(rel, opt)).constructor, Uint8Array)
                }
            }
            eq((await r.fs.promises.readFile('bom.txt', 'utf8')).charCodeAt(0), 0xFEFF)
        })

        it(`列6: errors have the code and syscall of Node.js, are Error or TypeError, and do not hold the path`, async function() {
            let secret = 'secret_name'
            let ways = {
                'statSync': (f, p) => f.statSync(p),
                'lstatSync': (f, p) => f.lstatSync(p),
                'readdirSync': (f, p) => f.readdirSync(p),
                'realpathSync': (f, p) => f.realpathSync(p),
                'promises.stat': (f, p) => f.promises.stat(p),
                'promises.lstat': (f, p) => f.promises.lstat(p),
                'promises.readdir': (f, p) => f.promises.readdir(p),
                'promises.readFile': (f, p) => f.promises.readFile(p),
            }
            for (let [name, f] of Object.entries(ways)) {
                for (let p of [secret, `sub/${secret}/a`, `A.txt`, 'sub']) {
                    let a = await errOf(() => f(r.fs, p))
                    let b = await errOf(() => f(fs, path.join(fd, p)))
                    eq(a === null, b === null, `${name} ${p}`)
                    if (a === null) {
                        continue
                    }
                    eq([a.code, a instanceof Error, Object.keys(a), 'cause' in a], [b.code, true, ['syscall', 'code'], false], `${name} ${p}`)
                    if (a.code !== 'EISDIR' && name !== 'realpathSync') { //此二者之syscall依平台與Node版本而異
                        eq(a.syscall, b.syscall, `${name} ${p}`)
                    }
                    assert.strict.ok(!`${a.message} ${JSON.stringify(a)}`.includes(p === 'sub' ? 'sub' : p), a.message)
                }
                //引數無效
                for (let p of [undefined, null, 1, {}, [], 'a\0b']) {
                    let a = await errOf(() => f(r.fs, p))
                    let b = await errOf(() => (name === 'realpathSync' ? fs.realpathSync.native(p) : f(fs, p))) //Node之realpathSync先將引數轉為字串, native者才檢查型別
                    eq([a.code, a instanceof TypeError], [b.code, b instanceof TypeError], `${name} ${String(p)}`)
                    eq(a.message, p === 'a\0b' ? 'invalid path: must not contain a NUL character' : 'invalid path: must be a string', name)
                }
            }
            eq((await errOf(() => r.fs.statSync('nope'))).message, 'ENOENT: no such file or directory, stat')
            eq((await errOf(() => r.fs.readdirSync('A.txt'))).message, 'ENOTDIR: not a directory, scandir')
            eq((await errOf(() => r.fs.promises.readFile('sub'))).message, 'EISDIR: illegal operation on a directory, read')
            eq((await errOf(() => r.fs.realpathSync('nope'))).syscall, 'lstat')
            //空字串不是目前資料夾
            for (let f of Object.values(ways)) {
                eq((await errOf(() => f(r.fs, ''))).code, 'ENOENT')
            }
            //openAsBlob: 不存在者同Node; 資料夾者Node照回Blob而讀取才失敗, 此直接拋錯
            eq(await snap(() => r.fs.openAsBlob('nope')), { code: 'ENOENT', syscall: 'stat' })
            eq(await snap(() => r.fs.openAsBlob('sub')), { code: 'EISDIR', syscall: 'read' })
            //existsSync不拋錯
            for (let p of [undefined, null, 1, {}, [], '', 'a\0b', Symbol('a')]) {
                eq(r.fs.existsSync(p), false)
            }
        })

        it(`列6: the fs*Core functions give the same result as with the fs of Node.js`, function() {
            //rw, 內容同r而置於資料夾w之下(根資料夾與一般資料夾之處置不同, 與實體資料夾對照者須非根)
            let rw = genFspObj([...rels.map((rel) => ({ path: `w/${rel}`, file: blob('') })), { path: 'w/empty', type: 'folder' }])

            //conv, 以Node之fs執行之結果, 其路徑換為封裝版之寫法
            let toRel = (v) => (typeof v === 'string' && v.startsWith(fd) ? `/w${v.slice(fd.length).split(path.sep).join('/')}` : v)
            let conv = (v) => (Array.isArray(v) ? v.map(conv) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conv(x)])) : toRel(v))
            let same = (name, f) => {
                let run = (o, mk) => {
                    try {
                        let v = f(o, mk)
                        return v && v.error instanceof Error ? { error: v.error.message } : v
                    }
                    catch (err) {
                        return { thrown: err.message }
                    }
                }
                let a = run(rw, (rel) => path.posix.join('/w', rel))
                let b = conv(run({ fs, path }, (rel) => path.join(fd, rel)))
                if (!isWin && Array.isArray(a)) { //他平台之列舉次序依檔案系統而異
                    let by = (vs) => [...vs].sort((x, y) => (x.path < y.path ? -1 : 1))
                    a = by(a)
                    b = by(b)
                }
                eq(a, b, name)
                return a
            }
            for (let rel of ['', 'sub', 'empty', 'sub/deep', 'A.txt', 'nope', 'A.txt/x']) {
                let tree = same(`fsTreeFolderCore ${rel}`, (o, p) => fsTreeFolderCore(p(rel), { ...o, levelLimit: null }))
                same(`fsTreeFolderCore 1 ${rel}`, (o, p) => fsTreeFolderCore(p(rel), { ...o, levelLimit: 1, excludeNames: ['deep'] }))
                same(`fsTreeFolderCore link ${rel}`, (o, p) => fsTreeFolderCore(p(rel), { ...o, useLinkKind: true }))
                same(`fsGetFilesInFolderCore ${rel}`, (o, p) => fsGetFilesInFolderCore(p(rel), o))
                same(`fsGetFoldersInFolderCore ${rel}`, (o, p) => fsGetFoldersInFolderCore(p(rel), o))
                same(`fsExistsCore ${rel}`, (o, p) => fsExistsCore(p(rel), o))
                same(`fsIsFileCore ${rel}`, (o, p) => fsIsFileCore(p(rel), o))
                same(`fsIsFolderCore ${rel}`, (o, p) => fsIsFolderCore(p(rel), o))
                same(`fsGetEntryKindCore ${rel}`, (o, p) => fsGetEntryKindCore(p(rel), o))
                same(`fsChkFileTargetCore ${rel}`, (o, p) => fsChkFileTargetCore(p(rel), 'fp', o))
                for (let rel2 of ['', 'sub', 'empty', 'A.txt', 'b.txt', 'nope', 'nope/x']) {
                    same(`fsIsPathOverlapCore ${rel} ${rel2}`, (o, p) => fsIsPathOverlapCore([p(rel), p(rel2)], o))
                    same(`fsIsSameFileCore ${rel} ${rel2}`, (o, p) => fsIsSameFileCore(p(rel), p(rel2), { ...o, whenUnknown: true }))
                    same(`isPathInside ${rel} ${rel2}`, (o, p) => isPathInside(p(rel), p(rel2), { ...o, real: true }))
                }
                if (rel === '') {
                    eq(tree.length, rels.length + 4) //sub、sub/deep、sub/deep/er、empty
                }
            }
            //前提: 兩種結果皆有出現
            eq([fsIsPathOverlapCore(['/w/sub', '/w/sub/deep'], rw), fsIsPathOverlapCore(['/w/sub', '/w/empty'], rw)], [true, false])
            eq([fsIsSameFileCore('/w/A.txt', 'w/sub/../A.txt', rw), fsIsSameFileCore('/w/A.txt', '/w/b.txt', rw)], [true, false])
            eq([isPathInside('/w', '/w/sub', { ...rw, real: true }), isPathInside('/w/sub', '/w', { ...rw, real: true })], [true, false])
        })

    })


    describe(`the read-only fs`, function() {

        it(`列5: has exactly the read methods; a fs*Core that needs another method names it`, function() {
            let r = genFspObj([file('a.txt')])
            eq(Object.keys(r.fs).sort(), ['existsSync', 'lstatSync', 'openAsBlob', 'promises', 'readdirSync', 'realpathSync', 'statSync'])
            eq(Object.keys(r.fs.promises).sort(), ['lstat', 'readFile', 'readdir', 'stat'])
            eq(fsReadTextCore('a.txt', r), { error: 'invalid opt.fs: must be an object providing readFileSync' })
            eq(fsWriteTextCore('b.txt', 'c', r), { error: 'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync' })
        })

        it(`列6: statSync gives the size and time of the moment of the call, the same dev and a unique ino; a Blob has time 0`, function() {
            let r = genFspObj([file('a.txt', 'abc', 1700000000123), { path: 'd/b.bin', file: blob('abcd') }])
            let a = r.fs.statSync('a.txt')
            eq([a.size, a.mtimeMs, a.mtime.toISOString(), a.nlink, a.dev], [3, 1700000000123, '2023-11-14T22:13:20.123Z', 1, 1]) //dev、nlink固定為1
            let b = r.fs.statSync('d/b.bin')
            eq([b.size, b.mtimeMs, b.mtime.getTime()], [4, 0, 0])
            let d = r.fs.statSync('d')
            eq([d.size, d.mtimeMs, d.isDirectory(), d.isFile()], [0, 0, true, false])
            let inos = ['/', 'a.txt', 'd', 'd/b.bin'].map((p) => r.fs.statSync(p).ino)
            eq([new Set(inos).size, inos.every((v) => Number.isSafeInteger(v) && v > 0), inos[0]], [4, true, 1])
            eq(new Set(['/', 'a.txt', 'd', 'd/b.bin'].map((p) => r.fs.statSync(p).dev)).size, 1) //同一磁碟區
            //bigint: 數值皆為BigInt而值相同
            let g = r.fs.statSync('a.txt', { bigint: true })
            for (let k of ['dev', 'ino', 'nlink', 'size', 'mtimeMs']) {
                eq(g[k], BigInt(a[k]), k)
            }
            eq(g.mtime.getTime(), 1700000000123)
            //改寫回傳值不影響其後之結果
            a.mtime.setTime(0)
            a.size = 9
            eq([r.fs.statSync('a.txt').mtime.getTime(), r.fs.statSync('a.txt').size], [1700000000123, 3])
        })

        it(`列6: the size and time are taken once, when genFspObj is called`, async function() {
            let f = file('a.txt', 'abc', 5000)
            let r = genFspObj([f])
            Object.defineProperty(f, 'size', { value: 0 })
            Object.defineProperty(f, 'lastModified', { value: 0 })
            let s = r.fs.statSync('a.txt')
            eq([s.size, s.mtimeMs, s.mtime.getTime()], [3, 5000, 5000])
            //讀得之長度以當時之大小比對
            Object.defineProperty(f, 'arrayBuffer', { value: async () => new ArrayBuffer(0) })
            eq((await errOf(() => r.fs.promises.readFile('a.txt'))).code, 'EIO')
        })

        it(`列6: the promises methods pass the options on, and reject instead of throwing`, async function() {
            let r = genFspObj([{ path: 'a.txt', file: blob('abc') }])
            for (let m of ['stat', 'lstat']) {
                eq((await r.fs.promises[m]('a.txt', { bigint: true })).size, 3n)
                eq((await errOf(() => r.fs.promises[m]('a.txt', { secret: 1 }))).code, 'ERR_INVALID_ARG_VALUE')
            }
            eq((await r.fs.promises.readdir('/', { withFileTypes: true }))[0].name, 'a.txt')
            for (let m of ['stat', 'lstat', 'readdir', 'readFile']) {
                let p = r.fs.promises[m]('nope') //同步拋錯者於此列即失敗
                eq((await errOf(() => p)).code, 'ENOENT', m)
            }
        })

        it(`列6: changing a returned list does not change the content`, function() {
            let r = genFspObj([file('a.txt'), file('b.txt')])
            r.fs.readdirSync('/').length = 0
            r.fs.readdirSync('/', { withFileTypes: true })[0].name = 'x'
            eq(r.fs.readdirSync('/'), ['a.txt', 'b.txt'])
        })

        it(`列6: realpathSync gives the absolute path`, function() {
            let r = genFspObj([{ path: 'd/a.txt', file: blob('') }])
            eq(['/', '.', 'd', 'd/../d//a.txt', '/../d/'].map((p) => r.fs.realpathSync(p)), ['/', '/', '/d', '/d/a.txt', '/d'])
        })

        it(`列6: openAsBlob gives the selected File or Blob itself, also for an empty file`, async function() {
            let [f, b, z] = [file('a.txt', 'abc'), blob('abcd'), blob()]
            let r = genFspObj([f, { path: 'b', file: b }, { path: 'z', file: z }])
            assert.strict.ok(await r.fs.openAsBlob('a.txt') === f)
            assert.strict.ok(await r.fs.openAsBlob('b') === b)
            assert.strict.ok(await r.fs.openAsBlob('z') === z)
        })

        it(`列6: openAsBlob does not read the whole content`, async function() {
            let nRead = 0
            let b = blob('abcd')
            Object.defineProperty(b, 'arrayBuffer', {
                value: async () => {
                    nRead++
                    return new ArrayBuffer(4)
                }
            })
            assert.strict.ok(await genFspObj([{ path: 'b', file: b }]).fs.openAsBlob('b') === b)
            eq(nRead, 0)
        })

        it(`列9: an option that is not supported throws, it is not ignored`, async function() {
            let r = genFspObj([{ path: 'd/a.txt', file: blob('abc') }])
            let v = async (f) => {
                let err = await errOf(f)
                return err === null ? 'ok' : `${err.code} ${err.message}`
            }
            let bad = (keys) => `ERR_INVALID_ARG_VALUE invalid opt: must only contain ${keys}`
            let enc = 'ERR_INVALID_ARG_VALUE invalid opt.encoding: must be utf8'
            eq(await v(() => r.fs.readdirSync('d', { recursive: true })), bad('withFileTypes, encoding'))
            eq(await v(() => r.fs.promises.readdir('d', { recursive: true })), bad('withFileTypes, encoding'))
            eq(await v(() => r.fs.readdirSync('d', { recursive: 1, withFileTypes: true })), bad('withFileTypes, encoding'))
            eq(await v(() => r.fs.statSync('d', { secret: 1 })), bad('bigint, throwIfNoEntry'))
            eq(await v(() => r.fs.realpathSync('d', { secret: 1 })), bad('encoding'))
            eq(await v(() => r.fs.promises.readFile('d/a.txt', { encoding: 'utf8', signal: {} })), bad('encoding'))
            eq(await v(() => r.fs.openAsBlob('d/a.txt', { type: 'text/plain' })), 'ERR_INVALID_ARG_VALUE invalid opt: must not contain any option')
            for (let e of ['latin1', 'buffer', 'base64', 'utf16le', 'utf88', '', 'ascii', 1, true, {}]) {
                eq(await v(() => r.fs.promises.readFile('d/a.txt', { encoding: e })), enc)
                eq(await v(() => r.fs.readdirSync('d', { encoding: e })), enc)
            }
            eq(await v(() => r.fs.promises.readFile('d/a.txt', 'latin1')), enc)
            eq(await v(() => r.fs.readdirSync('d', 'buffer')), enc)
            //選項非物件, 或為非一般物件(其繼承之鍵不讀, 故拒收而非忽略)
            for (let o of [1, true, [], () => {}, Object.create({ recursive: true }), new Map()]) {
                eq(await v(() => r.fs.readdirSync('d', o)), 'ERR_INVALID_ARG_TYPE invalid opt: must be an object')
            }
            eq(await v(() => r.fs.statSync('d', 'utf8')), 'ERR_INVALID_ARG_TYPE invalid opt: must be an object')
            //等同未使用者
            for (let o of [undefined, null, {}, { recursive: false }, { recursive: undefined, encoding: null }, 'utf8', { encoding: 'UTF-8' }]) {
                eq(r.fs.readdirSync('d', o), ['a.txt'])
            }
            eq(typeof r.fs.readdirSync('d', { withFileTypes: false })[0], 'string')
            eq(typeof r.fs.statSync('d', { bigint: false, throwIfNoEntry: true }).size, 'number')
            eq(await v(() => r.fs.statSync('nope', { throwIfNoEntry: true })), 'ENOENT ENOENT: no such file or directory, stat')
            //throwIfNoEntry只免除不存在之錯誤
            eq(r.fs.statSync('nope', { throwIfNoEntry: false }), undefined)
            eq((await errOf(() => r.fs.statSync(1, { throwIfNoEntry: false }))).code, 'ERR_INVALID_ARG_TYPE')
        })

    })


    describe(`列7: a file that can no longer be read as it was selected`, function() {

        //broken, 讀取(含分段)即以指定之錯誤失敗之Blob
        let broken = (name, size) => {
            let b = blob('x'.repeat(size))
            let cause = new DOMException('secret', name)
            let arrayBuffer = async () => {
                throw cause
            }
            Object.defineProperty(b, 'arrayBuffer', { value: arrayBuffer })
            if (size > 0) { //空檔之分段為空, 讀取時不會失敗, 故須讀其本身才知已無法讀取
                Object.defineProperty(b, 'slice', { value: () => ({ arrayBuffer }) })
            }
            return { b, cause }
        }

        it(`deleted: ENOENT; changed or not readable: EIO; the original error is the cause`, async function() {
            for (let size of [3, 0]) {
                for (let [name, code] of [['NotFoundError', 'ENOENT'], ['NotReadableError', 'EIO'], ['SecurityError', 'EIO']]) {
                    let { b, cause } = broken(name, size)
                    let { fs: f } = genFspObj([{ path: 'secret.txt', file: b }])
                    for (let [g, open] of [[() => f.promises.readFile('secret.txt'), 'open'], [() => f.promises.readFile('secret.txt', 'utf8'), 'open'], [() => f.openAsBlob('secret.txt'), 'stat']]) { //檔案不存在時Node之openAsBlob為stat, readFile為open
                        let err = await errOf(g)
                        eq([err.code, err.syscall, err.cause === cause], [code, code === 'ENOENT' ? open : 'read', true], `${name} ${size}`)
                        assert.strict.ok(!err.message.includes('secret'))
                    }
                }
            }
        })

        it(`the content has another length than when it was selected: EIO`, async function() {
            for (let n of [0, 2, 4]) {
                let b = blob('abc')
                Object.defineProperty(b, 'arrayBuffer', { value: async () => new ArrayBuffer(n) })
                Object.defineProperty(b, 'slice', { value: () => ({ arrayBuffer: async () => new ArrayBuffer(n) }) })
                let { fs: f } = genFspObj([{ path: 'a', file: b }])
                for (let g of [() => f.promises.readFile('a'), () => f.promises.readFile('a', 'utf8'), () => f.openAsBlob('a')]) {
                    let err = await errOf(g)
                    eq([err && err.code, err && err.syscall], ['EIO', 'read'], String(n))
                    eq(err.message, 'EIO: i/o error, the file can not be read or was changed after it was selected, read')
                }
            }
        })

        it(`a real file changed or deleted after it was opened is rejected, never read as empty`, async function() {
            for (let act of ['change', 'delete']) {
                let fp = path.join(fdt, `real_${act}.txt`)
                fs.writeFileSync(fp, 'abc')
                let { fs: f } = genFspObj([{ path: 'a.txt', file: await fs.openAsBlob(fp) }])
                eq(await f.promises.readFile('a.txt', 'utf8'), 'abc')
                act === 'change' ? fs.writeFileSync(fp, 'changed content') : fs.rmSync(fp)
                for (let g of [() => f.promises.readFile('a.txt'), () => f.promises.readFile('a.txt', 'utf8'), () => f.openAsBlob('a.txt')]) {
                    eq((await errOf(g)).code, 'EIO', act)
                }
                eq(f.statSync('a.txt').size, 3)
            }
        })

        it(`too large: ERR_FS_FILE_TOO_LARGE before reading; too long for a string: ERR_STRING_TOO_LONG, not an empty string`, async function() {
            let b = blob('abc')
            let nRead = 0
            Object.defineProperty(b, 'arrayBuffer', {
                value: async () => {
                    nRead++
                    return new ArrayBuffer(3)
                }
            })
            Object.defineProperty(b, 'size', { value: 2147483648, configurable: true })
            eq((await errOf(() => genFspObj([{ path: 'a', file: b }]).fs.promises.readFile('a'))).code, 'ERR_FS_FILE_TOO_LARGE')
            eq(nRead, 0)
            Object.defineProperty(b, 'size', { value: 2147483647 }) //恰為上限者讀取(此替身之內容較短, 故為EIO)
            eq((await errOf(() => genFspObj([{ path: 'a', file: b }]).fs.promises.readFile('a'))).code, 'EIO')
            eq(nRead, 1)

            //解碼超過字串長度上限: 執行環境或拋錯或回空字串, 以替身重現兩者(實際須約512MB之檔案)
            let { fs: f } = genFspObj([{ path: 'a', file: blob('abc') }, { path: 'one', file: blob('a') }, { path: 'zero', file: blob() }])
            let Ori = globalThis.TextDecoder
            let cause = new Error('inner')
            try {
                for (let decode of [() => '', () => {
                    throw cause
                }]) {
                    globalThis.TextDecoder = class {
                        decode() {
                            return decode()
                        }
                    }
                    let err = await errOf(() => f.promises.readFile('a', 'utf8'))
                    eq(err && err.code, 'ERR_STRING_TOO_LONG')
                    eq((await errOf(() => f.promises.readFile('one', 'utf8'))).code, 'ERR_STRING_TOO_LONG') //有內容而得空字串者, 不論長短皆不當成空檔
                    eq((await f.promises.readFile('a')).length, 3) //不解碼者不受影響
                }
                eq((await errOf(() => f.promises.readFile('a', 'utf8'))).cause, cause)
            }
            finally {
                globalThis.TextDecoder = Ori
            }
            eq(await f.promises.readFile('zero', 'utf8'), '')
        })

        it(`without TextDecoder: the original error, not reported as too long`, async function() {
            let { fs: f } = genFspObj([{ path: 'a', file: blob('abc') }])
            let Ori = globalThis.TextDecoder
            try {
                delete globalThis.TextDecoder
                let err = await errOf(() => f.promises.readFile('a', 'utf8'))
                eq([err.name, err.code], ['ReferenceError', undefined])
                eq((await f.promises.readFile('a')).length, 3) //不解碼者不受影響
            }
            finally {
                globalThis.TextDecoder = Ori
            }
        })

    })


    describe(`列8: letter case`, function() {

        it(`is regarded by default; with useIgnoreCase true it is not, and listing gives the original names`, async function() {
            let fls = [{ path: 'Data/ReadMe.TXT', file: blob('a') }, { path: 'data/b.txt', file: blob('b') }]
            let a = genFspObj(fls)
            eq([a.fs.readdirSync('/'), a.fs.existsSync('data/readme.txt'), a.fs.existsSync('Data/ReadMe.TXT')], [['Data', 'data'], false, true])
            eq(fsIsSameFileCore('Data/ReadMe.TXT', 'DATA/readme.txt', a), false)

            let b = genFspObj(fls, { useIgnoreCase: true })
            eq(b.fs.readdirSync('/'), ['Data']) //合為同一資料夾, 名稱取先給者
            eq(b.fs.readdirSync('DATA'), ['b.txt', 'ReadMe.TXT'])
            eq(await b.fs.promises.readFile('dATA/README.txt', 'utf8'), 'a')
            eq(b.fs.realpathSync('dATA/README.txt'), '/Data/ReadMe.TXT')
            eq(fsIsSameFileCore('Data/ReadMe.TXT', 'DATA/readme.txt', b), true)
            eq(fsIsPathOverlapCore(['/data', '/DATA/x'], b), true)
        })

        it(`with useIgnoreCase true, paths that differ only in case are the same path`, function() {
            let f = (p) => ({ path: p, file: blob('') })
            eq(msgOf(() => genFspObj([f('a.txt'), f('A.TXT')], { useIgnoreCase: true })), 'invalid files[1].path: must be a unique file path (duplicated with files[0])')
            eq(msgOf(() => genFspObj([f('a'), f('A/b')], { useIgnoreCase: true })), 'invalid files[1].path: must not be both a file and a folder (conflicts with files[0])')
            eq(msgOf(() => genFspObj([f('a.txt'), f('A.TXT')], { useIgnoreCase: false })), 'ok')
        })

        it(`the same pairs of letters are equal as in the file system of Windows`, function() {
            //[小寫, 大寫, 是否視為相同]; 期望值為NTFS之對照結果, 於Windows另以實際檔案驗證
            let cases = [['a', 'A', true], ['é', 'É', true], ['ω', 'Ω', true], ['я', 'Я', true], ['ÿ', 'Ÿ', true], ['ｂ', 'Ｂ', true], ['ß', 'SS', false], ['ß', 'ẞ', false], ['ı', 'I', false], ['i', 'İ', false], ['µ', 'Μ', false], ['ς', 'Σ', false], ['ſ', 'S', false], ['測', '試', false], ['\u{10428}', '\u{10400}', false]]
            let fd = path.join(fdt, 'case')
            fs.mkdirSync(fd, { recursive: true })
            for (let [i, [x, y, want]] of cases.entries()) {
                let r = genFspObj([{ path: `${i}${x}`, file: blob('') }], { useIgnoreCase: true })
                eq([r.fs.existsSync(`${i}${x}`), r.fs.existsSync(`${i}${y}`)], [true, want], `${x} ${y}`)
                if (isWin) {
                    fs.writeFileSync(path.join(fd, `${i}${x}`), '')
                    eq(fs.existsSync(path.join(fd, `${i}${y}`)), want, `NTFS ${x} ${y}`)
                }
            }
        })

    })


    describe(`列10: names that can not be trusted`, function() {

        it(`names of Object.prototype are ordinary names, and are not found when they were not given`, async function() {
            let ns = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']
            let none = genFspObj([file('a.txt')])
            for (let n of ns) {
                eq([none.fs.existsSync(n), none.fs.existsSync(`${n}/x`), none.fs.existsSync(`a.txt/${n}`)], [false, false, false])
            }
            let r = genFspObj([...ns.map((n) => ({ path: `d/${n}`, file: blob(n) })), { path: '__proto__/polluted', file: blob('1') }])
            eq(r.fs.readdirSync('d').sort(), [...ns].sort())
            for (let n of ns) {
                eq(await r.fs.promises.readFile(`d/${n}`, 'utf8'), n)
            }
            eq(await r.fs.promises.readFile('__proto__/polluted', 'utf8'), '1')
            eq(({}).polluted, undefined)
        })

        it(`'..' stays inside the root; a backslash, a drive letter and other characters are part of the name`, function() {
            let ps = ['../../etc/a', 'x/../../../b', '/../c', 'w\\x\\d', 'E:\\e', 'a?b*c', ' ', '...', '\uD800']
            let r = genFspObj(ps.map((p) => ({ path: p, file: blob('') })))
            eq(r.fs.readdirSync('/').sort(), ['b', 'c', 'etc', 'w\\x\\d', 'E:\\e', 'a?b*c', ' ', '...', '\uD800'].sort())
            eq(r.fs.existsSync('/etc/a'), true)
            eq(r.fs.existsSync('w/x/d'), false)
            let fps = fsTreeFolderCore('/', { ...r, levelLimit: null }).map((v) => v.path)
            assert.strict.ok(fps.length === 10 && fps.every((p) => p.startsWith('/') && !p.split('/').includes('..')))
        })

        it(`a very deep path does not overflow the stack`, async function() {
            let fp = `${'d/'.repeat(20000)}a.txt`
            let r = genFspObj([{ path: fp, file: blob('deep') }])
            eq(await r.fs.promises.readFile(fp, 'utf8'), 'deep')
            eq([r.fs.realpathSync(fp).length, r.fs.existsSync(`${fp}/x`)], [fp.length + 1, false])
        })

    })


    describe(`列11: path`, function() {

        let p = genFspObj([]).path
        let q = path.posix

        it(`has the listed members and can not be changed`, function() {
            eq(Object.keys(p).sort(), ['basename', 'dirname', 'extname', 'isAbsolute', 'join', 'normalize', 'relative', 'resolve', 'sep'])
            eq(p.sep, '/')
            eq(Object.isFrozen(p), true)
        })

        //與path.posix之差異只有工作路徑: 封裝版固定為「/」, 故path.posix之resolve、relative於最前補上「/」
        let same = (name, args) => {
            let b = name === 'resolve' ? q.resolve('/', ...args) : name === 'relative' ? q.relative(...args.map((v) => q.resolve('/', v))) : q[name](...args)
            eq(p[name](...args), b, `${name} ${JSON.stringify(args)}`)
        }

        it(`gives the same result as path.posix for known special forms`, function() {
            let ps = ['', '.', '..', '/', '//', '///', 'a', '/a', '//a', 'a/', 'a//', '/a/', '/a//b', 'a//b', '/a//b//', './a', '../a', '/..', '/../a', 'a/..', 'a/../..', 'a/./b', '.a', '.a.b', 'a.', 'a..', '...', '..a', 'a.b/c', 'a.b/', 'a b.txt', '測試.檔', 'a\\b.c', '/a/b/../../../c', '..//..', 'a.txt/']
            for (let a of ps) {
                for (let name of ['isAbsolute', 'normalize', 'basename', 'dirname', 'extname', 'join', 'resolve']) {
                    same(name, [a])
                }
                for (let b of ps) {
                    for (let name of ['join', 'resolve', 'relative', 'basename']) {
                        same(name, [a, b])
                    }
                }
            }
            for (let name of ['join', 'resolve']) {
                same(name, [])
            }
        })

        it(`gives the same result as path.posix for random strings`, function() {
            let rand = genRand(7)
            let toks = ['/', '/', '/', 'a', 'b', '.', '..', '.', 'ab', '中', ' ', '\\', 'c.txt', '...', '-']
            let mk = () => Array.from({ length: rand(8) }, () => toks[rand(toks.length)]).join('')
            for (let i = 0; i < 20000; i++) {
                let [a, b, c] = [mk(), mk(), mk()]
                for (let name of ['isAbsolute', 'normalize', 'basename', 'dirname', 'extname']) {
                    same(name, [a])
                }
                for (let name of ['join', 'resolve']) {
                    same(name, [a, b, c])
                }
                same('relative', [a, b])
                same('basename', [a, b])
                same('basename', [a, a.slice(rand(a.length + 1))])
            }
        })

        it(`relative regards letter case`, function() {
            same('relative', ['/a/b', '/A/b'])
            eq(p.relative('/a/b', '/A/b'), '../../A/b')
        })

        it(`an argument that is not a string throws as path.posix does, without its value`, async function() {
            for (let v of [undefined, null, 1, {}, [], true]) {
                let calls = [
                    ['isAbsolute', v], ['normalize', v], ['basename', v], ['dirname', v], ['extname', v],
                    ['join', 'a', v], ['resolve', 'a', v], ['resolve', v, '/a'], ['resolve', v, 'a'],
                    ['relative', v, 'a'], ['relative', 'a', v], ['basename', 'a', v],
                ]
                for (let [name, ...args] of calls) {
                    let a = await errOf(() => p[name](...args))
                    let b = await errOf(() => q[name](...args))
                    eq(a && [a.code, a instanceof TypeError], b && [b.code, b instanceof TypeError], `${name} ${String(v)}`)
                    if (a !== null) {
                        assert.strict.match(a.message, /^invalid (path|ext|from|to): must be a string$/)
                    }
                }
            }
        })

    })


    describe(`with every fs*Core function`, function() {

        let rs = null

        before(async function() {
            rs = await runCores(async (name) => (await import(`../src/${name}.mjs`)).default)
        })

        it(`the list of calls holds every fs*Core of the package`, function() {
            let names = fs.readdirSync(path.resolve('./src')).filter((n) => /^fs.*Core\.mjs$/.test(n)).map((n) => n.replace('.mjs', ''))
            eq([...Object.keys(CALLS.read), ...Object.keys(CALLS.write)].sort(), names.sort())
        })

        it(`these reading functions work`, async function() {
            let h = (type, c) => crypto.createHash(type).update(c).digest('hex')
            let [txt, json] = [Buffer.from('abc中文'), Buffer.from('\uFEFF{"n":[1,"測試"]}')]
            let zero = Buffer.alloc(0)
            let picks = (name, ks) => rs[name].r.map((v) => ks.map((k) => v[k]))
            let sync = (r) => ({ mode: 'sync', r })
            let pm = (r) => ({ mode: 'async', r })
            eq(rs.fsChkFileTargetCore, sync(''))
            eq(rs.fsExistsCore, sync(true))
            eq(rs.fsGetEntryKindCore, sync({ success: 'folder' }))
            eq(rs.fsIsFileCore, sync(true))
            eq(rs.fsIsFolderCore, sync(true))
            eq(rs.fsIsPathOverlapCore, sync(true))
            eq(rs.fsIsSameFileCore, sync(true))
            eq(picks('fsGetFilesInFolderCore', ['path', 'name']), [['/d/a.json', 'a.json'], ['/d/a.txt', 'a.txt'], ['/d/sub/b.bin', 'b.bin'], ['/d/sub/zero.bin', 'zero.bin']])
            eq(picks('fsGetFoldersInFolderCore', ['path']), [['/d/empty'], ['/d/sub']])
            eq(picks('fsTreeFolderCore', ['path', 'isFolder', 'level']), [['/d/a.json', false, 1], ['/d/a.txt', false, 1], ['/d/empty', true, 1], ['/d/sub', true, 1], ['/d/sub/b.bin', false, 2], ['/d/sub/zero.bin', false, 2]])
            eq(rs['fsReadTextCore useSync false'], pm({ success: 'abc中文' }))
            eq(rs['fsReadJsonCore useSync false'], pm({ success: { n: [1, '測試'] } }))
            eq(rs.fsGetFileHashCore, pm(h('sha512', bin)))
            eq(rs.fsGetFileBasicHashCore, pm(h('sha512', bin)))
            eq(rs.fsGetFileXxHashCore, pm(await getFileXxHash(new Blob([bin]))))
            eq(picks('fsGetFilesWithHashInFolderCore', ['path', 'hash']), [['/d/a.json', h('md5', json)], ['/d/a.txt', h('md5', txt)], ['/d/sub/b.bin', h('md5', bin)], ['/d/sub/zero.bin', h('md5', zero)]])
            eq(picks('fsTreeFolderWithHashCore', ['path', 'hash']), [['/d/a.json', h('md5', json)], ['/d/a.txt', h('md5', txt)], ['/d/empty', ''], ['/d/sub', `${h('md5', bin)}|${h('md5', zero)}`], ['/d/sub/b.bin', h('md5', bin)], ['/d/sub/zero.bin', h('md5', zero)]])
            eq(rs.fsGetFolderBasicHashCore, pm(`${h('md5', bin)}|${h('md5', zero)}`))
        })

        it(`the others say which methods opt.fs must provide, and name the ones that are not there`, function() {
            let f = genFspObj([]).fs
            let has = (n) => n.split('.').reduce((o, k) => (o ? o[k] : undefined), f) !== undefined
            let miss = {}
            for (let [name, v] of Object.entries(rs)) {
                if ('err' in v) {
                    let m = /invalid opt\.fs: must be an object providing (.+)$/.exec(v.err)
                    miss[name] = m ? m[1].split(', ').filter((n) => !has(n)).join(' ') : `unexpected: ${v.err}`
                }
            }
            let nameHashSync = 'fsGetFileHashCore useSync true'
            eq(miss, {
                fsReadTextCore: 'readFileSync',
                fsReadJsonCore: 'readFileSync',
                fsRealPathCore: 'readlinkSync',
                [nameHashSync]: 'openSync readSync closeSync',
                fsAppendLineCore: 'openSync fstatSync readSync writeSync closeSync',
                fsCleanFolderCore: 'rmSync unlinkSync',
                fsCopyFileCore: 'copyFileSync',
                fsCopyFileSafeCore: 'mkdirSync copyFileSync renameSync unlinkSync',
                fsCopyFolderCore: 'copyFileSync',
                fsCopyFolderSafeCore: 'copyFileSync mkdirSync renameSync rmSync',
                fsCreateFileCore: 'writeFileSync',
                fsCreateFolderCore: 'mkdirSync',
                fsDeleteFileCore: 'unlinkSync',
                fsDeleteFileSafeCore: 'unlinkSync',
                fsDeleteFolderCore: 'rmSync',
                fsDeleteFolderSafeCore: 'rmdirSync rmSync',
                fsDownloadFileCore: 'createWriteStream renameSync',
                fsDownloadFileVerifyCore: 'mkdirSync openSync closeSync createWriteStream createReadStream renameSync unlinkSync',
                fsEnsureBinsCore: 'mkdirSync openSync closeSync writeSync readFileSync createReadStream createWriteStream renameSync unlinkSync rmSync',
                fsMergeFilesCore: 'openSync closeSync createReadStream createWriteStream unlinkSync',
                fsRenameFileCore: 'renameSync',
                fsRenameFileSafeCore: 'mkdirSync renameSync',
                fsRenameFolderCore: 'renameSync',
                fsRenameFolderSafeCore: 'mkdirSync renameSync',
                fsSyncFolderCore: 'mkdirSync createReadStream createWriteStream renameSync unlinkSync rmSync', //renameSync: 先寫暫存檔再改名就位(R-FS-SYNC-ATOMIC-01)
                fsWriteBufferAtomicCore: 'mkdirSync writeFileSync renameSync unlinkSync',
                fsWriteJsonCore: 'writeFileSync',
                fsWriteTextAtomicCore: 'mkdirSync writeFileSync renameSync unlinkSync',
                fsWriteTextCore: 'writeFileSync',
            })
            eq(Object.keys(rs).length - Object.keys(miss).length, 18) //可用者: 10支列舉與判定、讀文字、讀JSON、6支雜湊
        })

    })


    //封鎖內建模組須用module.registerHooks, 主版本24以上(package.json之engines範圍)而沒有者以失敗案報出, 低於24者沒有時略過(標題寫明原因, 見hooksMode)
    let mode = hooksMode(process.versions.node, mod.registerHooks)
    if (mode === 'fail') {
        it(`this Node.js (${process.versions.node}) should provide module.registerHooks`, function() {
            assert.fail('module.registerHooks is missing: the cases without Node built-in modules can not run')
        })
    }
    let des = mode === 'run' ? describe : describe.skip
    des(`列12: without Node built-in modules, global process and Buffer${mode === 'run' ? '' : ' (skipped: this Node.js has no module.registerHooks)'}`, function() {

        let run = (name) => runChildCase(path.resolve('./test/tools/genFspObjRunner.mjs'), name, { timeout: 60000 }).r

        it(`the runner really blocks them`, function() {
            eq(run('blocked'), ['undefined', 'undefined', 'BLOCKED fs'])
        })

        it(`an invalid list throws the same message as in Node.js, also with a process that can give built-in modules`, function() {
            let msg = 'invalid files: must be a FileList or an array'
            let exp = [...Array(8).fill(msg), 'ok']
            eq(run('invalid'), [exp, exp])
        })

        it(`every fs*Core gives the same result as in Node.js`, async function() {
            eq(run('cores'), await runCores(async (name) => (await import(`../src/${name}.mjs`)).default))
        })

        it(`listing and reading work`, function() {
            eq(run('files'), {
                tree: [['/data/a.txt', false], ['/data/empty', true], ['/data/sub', true], ['/data/sub/b.txt', false]],
                isFile: true,
                isFolder: true,
                overlap: true,
                text: 'abc中文',
                bytes: [98],
                blob: 9,
                missing: 'ENOENT',
            })
        })

    })

})
