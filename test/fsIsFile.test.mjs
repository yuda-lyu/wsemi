import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsIsFile from '../src/fsIsFile.mjs'
import fsIsFileCore from '../src/fsIsFileCore.mjs'
import { removeSandbox } from './tools/linkSandbox.mjs'


describe(`fsIsFile`, function() {

    let test = () => {

        let ms = []

        let fdt = './_test_fsIsFile'
        fsCreateFolder(fdt) //創建臨時任務資料夾

        let fn = 't1.txt'
        let fp = `${fdt}/${fn}`

        let b1 = fsIsFile(fp)
        // console.log('fsIsFile(before)', b1)
        ms.push({ 'fsIsFile(before)': b1 })

        fsCreateFile(fp, 'abc')

        let b2 = fsIsFile(fp)
        // console.log('fsIsFile(after)', b2)
        ms.push({ 'fsIsFile(after)': b2 })

        fsDeleteFile(fdt)

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // test()
    // fsIsFile(before) false
    // fsIsFile(after) true
    let ms = [{ 'fsIsFile(before)': false }, { 'fsIsFile(after)': true }]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsIsFile opt.followLink、opt.minSize(排程第917項第2項B-1)與lstatSync錯誤不拋出(第3項)`, function() {

    //規則(R-FS-ENTRY-01, sgud/rule/rulebook_fsentry.md): 預設(followLink: false)只認一般檔案本身(lstat, 連結為false, 現行); followLink: true以statSync跟進連結, 任何錯誤為false
    //  minSize(預設null不限): 非負整數(含可轉之字串型數字), 檔案大小 >= minSize才為true; 非預期之值視為未給(K3)
    let root = path.resolve('./test/_tmp/fsIsFile917')
    let R = (...a) => path.join(root, ...a)
    let isF = (size) => ({ isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false, size })
    let isL = { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true, size: 0 }

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(R('d'), { recursive: true })
        fs.writeFileSync(R('abc.txt'), 'abc')
        fs.writeFileSync(R('empty.txt'), '')
        fs.linkSync(R('abc.txt'), R('h.txt'))
    })

    after(function() {
        removeSandbox(root)
    })

    it(`minSize: 大小 >= minSize為true(含界線與0、空檔), 小於為false; 資料夾、不存在為false`, function() {
        assert.strict.deepStrictEqual([0, 1, 2, 3, 4].map((n) => fsIsFile(R('abc.txt'), { minSize: n })), [true, true, true, true, false])
        assert.strict.deepStrictEqual([fsIsFile(R('empty.txt'), { minSize: 0 }), fsIsFile(R('empty.txt'), { minSize: 1 }), fsIsFile(R('empty.txt'))], [true, false, true])
        assert.strict.deepStrictEqual([fsIsFile(R('d'), { minSize: 0 }), fsIsFile(R('nope.txt'), { minSize: 0 })], [false, false])
        assert.strict.strictEqual(fsIsFile(R('h.txt'), { minSize: 3 }), true) //硬連結為一般檔案
    })

    it(`minSize: 字串型數字可用('3'、' 4 '); 非預期之值(負數、小數、NaN、非數字字串、布林、null)視為未給(不限大小)`, function() {
        assert.strict.deepStrictEqual([fsIsFile(R('abc.txt'), { minSize: '3' }), fsIsFile(R('abc.txt'), { minSize: '4' })], [true, false])
        for (let v of [-1, 1.5, NaN, Infinity, 'abc', true, null, {}, []]) {
            assert.strict.strictEqual(fsIsFile(R('empty.txt'), { minSize: v }), true, String(v))
        }
    })

    it(`minSize於followLink: true時以所指之檔之大小判定; 以注入之fs驗大小比較取自實際取得之狀態`, function() {
        let f = { statSync: () => isF(10), lstatSync: () => isL }
        assert.strict.deepStrictEqual([fsIsFileCore('/l', { fs: f, minSize: 10 }), fsIsFileCore('/l', { fs: f, followLink: true, minSize: 10 }), fsIsFileCore('/l', { fs: f, followLink: true, minSize: 11 })], [false, true, false])
        let g = { statSync: () => isL, lstatSync: () => isF(5) }
        assert.strict.deepStrictEqual([fsIsFileCore('/a', { fs: g, minSize: 5 }), fsIsFileCore('/a', { fs: g, minSize: 6 })], [true, false])
    })

    it(`followLink: 預設與false以lstatSync(連結為false), true以statSync(指向檔案之連結為true); 非原始布林視為未給(false)`, function() {
        let f = { statSync: () => isF(1), lstatSync: () => isL }
        assert.strict.deepStrictEqual([fsIsFileCore('/l', { fs: f }), fsIsFileCore('/l', { fs: f, followLink: false }), fsIsFileCore('/l', { fs: f, followLink: true })], [false, false, true])
        for (let v of ['true', 1, new Boolean(true), null]) { // eslint-disable-line no-new-wrappers
            assert.strict.strictEqual(fsIsFileCore('/l', { fs: f, followLink: v }), false)
        }
    })

    it(`followLink: true且statSync拋錯(懸空連結、無權限)為false, 不拋錯`, function() {
        for (let thrown of [Object.assign(new Error('ENOENT'), { code: 'ENOENT' }), Object.assign(new Error('EPERM'), { code: 'EPERM' }), null]) {
            let f = {
                statSync: () => {
                    throw thrown
                },
                lstatSync: () => isL
            }
            assert.strict.strictEqual(fsIsFileCore('/l', { fs: f, followLink: true }), false)
        }
    })

    it(`指向檔案之符號連結(建立需權限, 無權限者略過): 預設false, followLink: true為true`, function() {
        try {
            fs.symlinkSync(R('abc.txt'), R('s.txt'), 'file')
        }
        catch (err) {
            this.skip() //EPERM: 無建立檔案符號連結之權限(未測)
        }
        assert.strict.deepStrictEqual([fsIsFile(R('s.txt')), fsIsFile(R('s.txt'), { followLink: true }), fsIsFile(R('s.txt'), { followLink: true, minSize: 4 })], [false, true, false])
    })

    it(`第3項(ds916回饋#10): 注入之lstatSync拋出不存在以外之錯誤(含帶路徑之訊息)而statSync可取得者回false, 不拋錯`, function() {
        for (let thrown of [Object.assign(new Error(`EPERM: operation not permitted, lstat 'C:\\secret\\a.txt'`), { code: 'EPERM' }), Object.assign(new Error('EBUSY'), { code: 'EBUSY' }), new Error('no code'), null, 'str']) {
            let f = {
                statSync: () => isF(3),
                lstatSync: () => {
                    throw thrown
                }
            }
            assert.strict.strictEqual(fsIsFileCore('C:\\secret\\a.txt', { fs: f }), false)
            assert.strict.strictEqual(fsIsFileCore('C:\\secret\\a.txt', { fs: f, minSize: 0 }), false)
        }
    })

    it(`opt非一般物件、不可讀(已撤銷之Proxy)視為未給; 對外函數不讀opt.fs; Windows具名管道不取狀態`, function() {
        let revoked = (() => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        })()
        for (let opt of [null, 'x', [], revoked]) {
            assert.strict.strictEqual(fsIsFile(R('abc.txt'), opt), true)
        }
        assert.strict.strictEqual(fsIsFile(R('abc.txt'), { fs: {} }), true)
        let calls = 0
        let f = {
            statSync: () => {
                calls++; return isF(1)
            },
            lstatSync: () => {
                calls++; return isF(1)
            }
        }
        assert.strict.strictEqual(fsIsFileCore('\\\\.\\pipe\\x', { fs: f, followLink: true, minSize: 0 }), false)
        assert.strict.strictEqual(calls, 0)
    })

    it(`followLink: true之一般檔案與硬連結(實際檔案系統)為true, 以所給路徑取狀態(statSync收到fp)`, function() {
        assert.strict.deepStrictEqual([fsIsFile(R('abc.txt'), { followLink: true }), fsIsFile(R('h.txt'), { followLink: true, minSize: 3 }), fsIsFile(R('d'), { followLink: true }), fsIsFile(R('nope.txt'), { followLink: true })], [true, true, false, false])
        let seen = []
        let f = {
            statSync: (p) => {
                seen.push(['stat', p]); return isF(1)
            },
            lstatSync: (p) => {
                seen.push(['lstat', p]); return isF(1)
            }
        }
        assert.strict.deepStrictEqual([fsIsFileCore('/x/a', { fs: f, followLink: true }), fsIsFileCore('/x/b', { fs: f })], [true, true])
        assert.strict.deepStrictEqual(seen, [['stat', '/x/a'], ['lstat', '/x/b']])
    })

    it(`debug: true時followLink、minSize之非預期值以固定詞彙警告(不含輸入值); minSize之0與字串型數字為有效值不警告`, function() {
        let logs = []
        let funLog = (msg, info) => logs.push([msg, info])
        //先以有效值(0、'3')呼叫: 不警告(去重表以tag與鍵計, 有效值不占用)
        assert.strict.strictEqual(fsIsFile(R('empty.txt'), { minSize: 0, debug: true, funLog }), true)
        assert.strict.strictEqual(fsIsFile(R('abc.txt'), { minSize: '3', debug: true, funLog }), true)
        assert.strict.deepStrictEqual(logs, [])
        assert.strict.strictEqual(fsIsFile(R('empty.txt'), { followLink: 'SECRET-VALUE', minSize: -1, debug: true, funLog }), true)
        assert.strict.deepStrictEqual(logs.map((x) => x[0]).sort(), [
            '[wsemi fsIsFile] invalid opt.followLink: must be a boolean, using default false',
            '[wsemi fsIsFile] invalid opt.minSize: must be a non-negative integer, using default null',
        ])
        assert.ok(logs.every((x) => x[1].fn === 'wsemi fsIsFile'), JSON.stringify(logs))
    })

    it(`followLink、minSize於入口快照(getOptReader之keys預讀, 每鍵只讀一次): 其後讀取opt.debug時改寫此二鍵不影響本次判定`, function() {
        let f = { statSync: () => isF(1), lstatSync: () => isL }
        let opt = {
            fs: f,
            followLink: true,
            minSize: 1,
            get debug() {
                this.followLink = false
                this.minSize = 5
                return false
            },
        }
        assert.strict.strictEqual(fsIsFileCore('/l', opt), true)
    })

    it(`注入之fs所回之狀態不合(非物件、isFile非函數或拋錯、size之讀取拋錯)者為false, 不拋錯(任何錯誤皆false; 排程第917項外審)`, function() {
        let boom = () => {
            throw new Error('boom SECRET')
        }
        let sizeBoom = {
            isFile: () => true,
            get size() {
                return boom()
            }
        }
        let bads = [null, undefined, 1, {}, { isFile: boom }, { isFile: 'x' }]
        for (let s of [...bads, sizeBoom]) {
            let f = { statSync: () => s, lstatSync: () => s }
            //sizeBoom只在給了minSize時讀size
            let opts = s === sizeBoom ? [{ minSize: 1 }, { followLink: true, minSize: 1 }] : [{}, { followLink: true }, { minSize: 1 }, { followLink: true, minSize: 1 }]
            for (let o of opts) {
                let fn = () => fsIsFileCore('/x', { fs: f, ...o })
                assert.doesNotThrow(fn, JSON.stringify(o))
                assert.strict.strictEqual(fn(), false, JSON.stringify(o))
            }
        }
        //size之讀取只在給了minSize時發生: 未給者照常為true
        let f2 = {
            statSync: () => ({
                isFile: () => true,
                get size() {
                    return boom()
                }
            }),
            lstatSync: () => ({
                isFile: () => true,
                get size() {
                    return boom()
                }
            })
        }
        assert.strict.strictEqual(fsIsFileCore('/x', { fs: f2 }), true)
    })

})
