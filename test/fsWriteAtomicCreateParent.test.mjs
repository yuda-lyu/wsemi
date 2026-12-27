import assert from 'assert'
import path from 'path'
import fs from 'fs'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsWriteBufferAtomic from '../src/fsWriteBufferAtomic.mjs'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規則: R-FS-ATOMIC-01/02之上層資料夾(sgud/rule/rulebook_fs.md; 排程第917項第9項, gm916b裁5)
//  1. 預設(opt.createParent未給或為true)上層資料夾不存在時自動建立(mkdirSync recursive, 現行行為)
//  2. opt.createParent為false時不建立: 上層須為既存之資料夾或指向資料夾之連結(statSync跟進連結), 否則回{ error: 'invalid fp: must be in an existing folder' }, 不建立任何項目、不留暫存檔
//  3. 只有原始布林false才不建立, 非預期之輸入('false'、0、包裝物件、null)視為未給(取預設true)
//  4. Core於createParent為false時另需注入之fs提供statSync, 缺者為相依無效(固定訊息), 不動任何檔案
let MSG = 'invalid fp: must be in an existing folder'
let kinds = [
    ['fsWriteTextAtomic', (fp, opt) => fsWriteTextAtomic(fp, 'T', opt), (fp) => fs.readFileSync(fp, 'utf8') === 'T'],
    ['fsWriteTextAtomicCore', (fp, opt) => fsWriteTextAtomicCore(fp, 'T', { fs, path, ...opt }), (fp) => fs.readFileSync(fp, 'utf8') === 'T'],
    ['fsWriteBufferAtomic', (fp, opt) => fsWriteBufferAtomic(fp, Buffer.from([7, 8]), opt), (fp) => fs.readFileSync(fp).equals(Buffer.from([7, 8]))],
    ['fsWriteBufferAtomicCore', (fp, opt) => fsWriteBufferAtomicCore(fp, Buffer.from([7, 8]), { fs, path, ...opt }), (fp) => fs.readFileSync(fp).equals(Buffer.from([7, 8]))],
]


describe(`原子寫入之opt.createParent(排程第917項第9項)`, function() {

    let root = path.resolve('./test/_tmp/fsWriteAtomicCreateParent')
    let R = (...a) => path.join(root, ...a)

    beforeEach(function() {
        removeSandbox(root)
        fs.mkdirSync(R('real'), { recursive: true })
        makeLink(R('real'), R('j'))
        fs.mkdirSync(R('gone'))
        makeLink(R('gone'), R('dangling'))
        fs.rmdirSync(R('gone'))
        fs.writeFileSync(R('f.txt'), 'x')
    })

    after(function() {
        removeSandbox(root)
    })

    for (let [name, write, check] of kinds) {

        it(`${name}: 規則1 預設與createParent: true建立不存在之上層(多層)`, function() {
            assert.ok(write(R('n1', 'a', 'x.bin'), undefined).success)
            assert.ok(check(R('n1', 'a', 'x.bin')))
            assert.ok(write(R('n2', 'b', 'x.bin'), { createParent: true }).success)
            assert.ok(check(R('n2', 'b', 'x.bin')))
        })

        it(`${name}: 規則2 createParent: false而上層不存在、為檔案、為懸空連結者回錯誤, 不建立任何項目`, function() {
            for (let [fp, code] of [[R('n3', 'x.bin'), 'ENOENT'], [R('n3', 'deep', 'x.bin'), 'ENOENT'], [R('f.txt', 'x.bin'), 'ENOTDIR'], [R('dangling', 'x.bin'), 'ENOENT']]) { //上層不存在或為懸空連結為ENOENT, 為檔案為ENOTDIR(R-FS-STATEERR-01)
                assert.strict.deepStrictEqual(write(fp, { createParent: false }), { error: stateErr(MSG, code) }, fp)
            }
            assert.strict.strictEqual(fs.existsSync(R('n3')), false)
            assert.strict.deepStrictEqual(fs.readdirSync(root).sort(), ['dangling', 'f.txt', 'j', 'real'])
        })

        it(`${name}: 規則2 createParent: false而上層為既存資料夾、指向資料夾之連結者照常寫入, 不留暫存檔`, function() {
            assert.ok(write(R('real', 'x.bin'), { createParent: false }).success)
            assert.ok(check(R('real', 'x.bin')))
            assert.ok(write(R('j', 'y.bin'), { createParent: false }).success)
            assert.ok(check(R('real', 'y.bin')))
            assert.strict.deepStrictEqual(fs.readdirSync(R('real')).sort(), ['x.bin', 'y.bin'])
        })

        it(`${name}: 規則3 非原始布林('false'、0、包裝物件、null)視為未給而建立`, function() {
            let i = 0
            for (let v of ['false', 0, new Boolean(false), null]) { // eslint-disable-line no-new-wrappers
                i++
                assert.ok(write(R(`k${i}`, 'x.bin'), { createParent: v }).success, String(v))
                assert.ok(check(R(`k${i}`, 'x.bin')))
            }
        })

    }

    it(`規則4: Core於createParent: false時注入之fs缺statSync為相依無效(固定訊息), 不呼叫mkdirSync、不動任何檔案; createParent: true時不需statSync`, function() {
        let calls = []
        let { statSync, ...noStat } = fs
        let f = {
            ...noStat,
            mkdirSync: (...a) => {
                calls.push('mkdir'); return fs.mkdirSync(...a)
            }
        }
        assert.ok(statSync)
        let r1 = fsWriteTextAtomicCore(R('real', 'x.txt'), 'T', { fs: f, path, createParent: false })
        assert.strict.deepStrictEqual(r1, { error: 'invalid opt.fs: must be an object providing lstatSync, mkdirSync, writeFileSync, renameSync, unlinkSync, statSync' })
        let r2 = fsWriteBufferAtomicCore(R('real', 'x.bin'), Buffer.from([1]), { fs: f, path, createParent: false })
        assert.strict.deepStrictEqual(r2, { error: 'invalid opt.fs: must be an object providing lstatSync, mkdirSync, writeFileSync, renameSync, unlinkSync, statSync' })
        assert.strict.deepStrictEqual(fs.readdirSync(R('real')), [])
        assert.strict.deepStrictEqual(calls, [])
        let r3 = fsWriteTextAtomicCore(R('n9', 'x.txt'), 'T', { fs: f, path })
        assert.ok(r3.success, JSON.stringify(r3))
        assert.strict.deepStrictEqual(calls, ['mkdir'])
    })

    it(`規則2: createParent: false時注入之mkdirSync不被呼叫(以記錄之fs驗)`, function() {
        let calls = []
        let f = {
            ...fs,
            mkdirSync: (...a) => {
                calls.push('mkdir'); return fs.mkdirSync(...a)
            }
        }
        assert.ok(fsWriteTextAtomicCore(R('real', 'x.txt'), 'T', { fs: f, path, createParent: false }).success)
        assert.strict.deepStrictEqual(fsWriteTextAtomicCore(R('n8', 'x.txt'), 'T', { fs: f, path, createParent: false }), { error: stateErr(MSG, 'ENOENT') })
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`規則3: debug時非預期之輸入輸出固定詞彙之警告(不含輸入值), 原始布林不警告`, function() {
        parseNumOpt.resetWarned()
        let logs = []
        let funLog = (msg, meta) => {
            logs.push([msg, meta.fn])
        }
        assert.ok(fsWriteTextAtomicCore(R('real', 'a.txt'), 'T', { fs, path, createParent: false, debug: true, funLog }).success)
        assert.ok(fsWriteBufferAtomicCore(R('real', 'b.bin'), Buffer.from([1]), { fs, path, createParent: true, debug: true, funLog }).success)
        assert.strict.deepStrictEqual(logs, [])
        assert.ok(fsWriteTextAtomicCore(R('w1', 'a.txt'), 'T', { fs, path, createParent: 'SECRET-VALUE', debug: true, funLog }).success)
        assert.ok(fsWriteBufferAtomicCore(R('w2', 'b.bin'), Buffer.from([1]), { fs, path, createParent: 0, debug: true, funLog }).success)
        assert.strict.deepStrictEqual(logs, [
            ['[wsemi fsWriteTextAtomic] invalid opt.createParent: must be a boolean, using default true', 'wsemi fsWriteTextAtomic'],
            ['[wsemi fsWriteBufferAtomic] invalid opt.createParent: must be a boolean, using default true', 'wsemi fsWriteBufferAtomic'],
        ])
        parseNumOpt.resetWarned()
    })

    it(`規則2: createParent於入口快照(其後讀其他鍵之存取器改寫之亦不影響), 且只讀一次`, function() {
        //opt直接交給被測函數(不經展開: 展開即呼叫存取器), Core另於同一物件給fs、path
        let calls = [
            ['fsWriteTextAtomic', (fp, opt) => fsWriteTextAtomic(fp, 'T', opt), false],
            ['fsWriteTextAtomicCore', (fp, opt) => fsWriteTextAtomicCore(fp, 'T', opt), true],
            ['fsWriteBufferAtomic', (fp, opt) => fsWriteBufferAtomic(fp, Buffer.from([1]), opt), false],
            ['fsWriteBufferAtomicCore', (fp, opt) => fsWriteBufferAtomicCore(fp, Buffer.from([1]), opt), true],
        ]
        for (let [name, write, isCore] of calls) {
            let n = 0
            let opt = {
                get createParent() {
                    n++; return false
                },
                get debug() {
                    Object.defineProperty(this, 'createParent', { value: true, configurable: true, enumerable: true }); return false
                },
            }
            if (isCore) {
                opt.fs = fs
                opt.path = path
            }
            assert.strict.deepStrictEqual(write(R(`s-${name}`, 'x.bin'), opt), { error: stateErr(MSG, 'ENOENT') }, name)
            assert.strict.strictEqual(n, 1, name)
            assert.strict.strictEqual(fs.existsSync(R(`s-${name}`)), false, name)
        }
    })

    it(`規則5: Safe系6個Core(複製、改名、刪除)不讀opt.createParent(只原子寫入家族讀之)`, function() {
        fs.mkdirSync(R('src'))
        fs.writeFileSync(R('src', 'a.txt'), 'A')
        let n = 0
        let opt = () => ({
            fs,
            path,
            get createParent() {
                n++; return false
            }
        })
        let rs = [
            fsCopyFileSafeCore(R('src', 'a.txt'), R('c1', 'a.txt'), opt()),
            fsCopyFolderSafeCore(R('src'), R('c2'), opt()),
            fsRenameFileSafeCore(R('c1', 'a.txt'), R('c3', 'a.txt'), opt()),
            fsRenameFolderSafeCore(R('c2'), R('c4'), opt()),
            fsDeleteFileSafeCore(R('c3', 'a.txt'), opt()),
            fsDeleteFolderSafeCore(R('c4'), opt()),
        ]
        for (let r of rs) {
            assert.ok(r && r.success, JSON.stringify(r))
        }
        assert.strict.strictEqual(n, 0)
    })

})
