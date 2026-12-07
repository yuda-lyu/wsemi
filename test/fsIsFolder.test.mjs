import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'


describe(`fsIsFolder`, function() {

    let test = () => {

        let ms = []

        let fdt = './_test_fsIsFolder'

        let b1 = fsIsFolder(fdt)
        // console.log('fsIsFolder(before)', b1)
        ms.push({ 'fsIsFolder(before)': b1 })

        fsCreateFolder(fdt)

        let b2 = fsIsFolder(fdt)
        // console.log('fsIsFolder(after)', b2)
        ms.push({ 'fsIsFolder(after)': b2 })

        fsDeleteFolder(fdt)

        // console.log('ms', ms)

        return ms
    }
    // test()
    // fsIsFolder(before) false
    // fsIsFolder(after) true
    let ms = [{ 'fsIsFolder(before)': false }, { 'fsIsFolder(after)': true }]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsIsFolder opt.followLink(排程第917項第2項B-1)與lstatSync錯誤不拋出(第3項)`, function() {

    //規則(R-FS-ENTRY-01, sgud/rule/rulebook_fsentry.md): 預設(followLink: false)只認實體資料夾本身(lstat, 連結與掛載點型junction為false, 現行); followLink: true以statSync跟進連結判定, 指向資料夾之連結為true, 任何錯誤(懸空連結等)為false, 不做REALDIR第二道核對
    let root = path.resolve('./test/_tmp/fsIsFolder917')
    let R = (...a) => path.join(root, ...a)
    let mount = false

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(R('real'), { recursive: true })
        makeLink(R('real'), R('j'))
        fs.mkdirSync(R('gone'))
        makeLink(R('gone'), R('dangling'))
        fs.rmdirSync(R('gone'))
        fs.writeFileSync(R('f.txt'), 'x')
        mount = makeMountLink(R('real'), R('m'))
    })

    after(function() {
        removeSandbox(root)
    })

    it(`預設與followLink: false: 連結為false、實體資料夾為true(現行行為不變)`, function() {
        assert.strict.deepStrictEqual([fsIsFolder(R('j')), fsIsFolder(R('j'), { followLink: false }), fsIsFolder(R('real'))], [false, false, true])
    })

    it(`followLink: true: 指向資料夾之連結為true; 懸空連結、檔案、不存在為false; 實體資料夾為true`, function() {
        assert.strict.deepStrictEqual([R('j'), R('dangling'), R('f.txt'), R('nope'), R('real')].map((p) => fsIsFolder(p, { followLink: true })), [true, false, false, false, true])
        assert.strict.deepStrictEqual([R('j'), R('dangling'), R('real')].map((p) => fsIsFolderCore(p, { fs, followLink: true })), [true, false, true])
    })

    it(`掛載點型junction(lstat回報為資料夾): 預設false(REALDIR第二道), followLink: true為true(不支援者略過)`, function() {
        if (!mount) {
            this.skip()
        }
        assert.strict.strictEqual(fsIsFolder(R('m')), false)
        assert.strict.strictEqual(fsIsFolder(R('m'), { followLink: true }), true)
    })

    it(`followLink非原始布林('true'、1、包裝物件)與opt非一般物件、不可讀視為未給(false)`, function() {
        let revoked = (() => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        })()
        for (let opt of [{ followLink: 'true' }, { followLink: 1 }, { followLink: new Boolean(true) }, null, 'x', [], revoked]) { // eslint-disable-line no-new-wrappers
            assert.strict.strictEqual(fsIsFolder(R('j'), opt), false)
        }
    })

    it(`對外函數不讀opt.fs(固定使用內建fs)`, function() {
        assert.strict.strictEqual(fsIsFolder(R('real'), { fs: {} }), true)
    })

    it(`第3項(ds916回饋#10): 注入之lstatSync拋出不存在以外之錯誤(含帶路徑之訊息)而statSync可取得者回false, 不拋錯; followLink: true時依statSync`, function() {
        let isDir = { isDirectory: () => true, isFile: () => false, isSymbolicLink: () => false }
        for (let thrown of [Object.assign(new Error(`EPERM: operation not permitted, lstat 'C:\\secret\\d'`), { code: 'EPERM' }), Object.assign(new Error('EBUSY'), { code: 'EBUSY' }), new Error('no code'), null, 'str']) {
            let f = {
                statSync: () => isDir,
                lstatSync: () => {
                    throw thrown
                }
            }
            assert.strict.strictEqual(fsIsFolderCore('C:\\secret\\d', { fs: f }), false)
            assert.strict.strictEqual(fsIsFolderCore('C:\\secret\\d', { fs: f, followLink: true }), true)
        }
        //statSync亦拋錯: 兩種模式皆false
        let f2 = {
            statSync: () => {
                throw new Error('stat boom')
            },
            lstatSync: () => {
                throw new Error('lstat boom')
            }
        }
        assert.strict.deepStrictEqual([fsIsFolderCore('/d', { fs: f2 }), fsIsFolderCore('/d', { fs: f2, followLink: true })], [false, false])
    })

    it(`followLink: true亦不取Windows具名管道之狀態`, function() {
        let calls = 0
        let f = {
            statSync: () => {
                calls++; return {}
            },
            lstatSync: () => {
                calls++; return {}
            }
        }
        assert.strict.strictEqual(fsIsFolderCore('\\\\.\\pipe\\x', { fs: f, followLink: true }), false)
        assert.strict.strictEqual(calls, 0)
    })

    it(`debug: true時followLink之非預期值以固定詞彙警告(不含輸入值)`, function() {
        let logs = []
        assert.strict.strictEqual(fsIsFolder(R('j'), { followLink: 'SECRET-VALUE', debug: true, funLog: (msg, info) => logs.push([msg, info]) }), false)
        assert.strict.deepStrictEqual(logs.map((x) => x[0]), ['[wsemi fsIsFolder] invalid opt.followLink: must be a boolean, using default false'])
        assert.strict.strictEqual(logs[0][1].fn, 'wsemi fsIsFolder')
    })

    it(`followLink於入口快照(getOptReader之keys預讀, 每鍵只讀一次): 其後讀取opt.debug時改寫不影響本次判定`, function() {
        let isDir = { isDirectory: () => true, isFile: () => false, isSymbolicLink: () => false }
        let isLink = { isDirectory: () => false, isFile: () => false, isSymbolicLink: () => true }
        let f = { statSync: () => isDir, lstatSync: () => isLink }
        let opt = {
            fs: f,
            followLink: true,
            get debug() {
                this.followLink = false
                return false
            },
        }
        assert.strict.strictEqual(fsIsFolderCore('/j', opt), true)
    })

    it(`注入之fs所回之狀態不合(非物件、isDirectory非函數或拋錯)者為false, 不拋錯(兩種模式; 排程第917項外審)`, function() {
        let boom = () => {
            throw new Error('boom SECRET')
        }
        for (let s of [null, undefined, 1, {}, { isDirectory: boom }, { isDirectory: 'x' }]) {
            let f = { statSync: () => s, lstatSync: () => s }
            for (let o of [{}, { followLink: true }]) {
                let fn = () => fsIsFolderCore('/d', { fs: f, ...o })
                assert.doesNotThrow(fn, JSON.stringify(o))
                assert.strict.strictEqual(fn(), false, JSON.stringify(o))
            }
        }
        //followLink: true而statSync之狀態不合者即為false, 不改以lstatSync判定(lstatSync為資料夾亦然)
        let dirSt = { isDirectory: () => true }
        for (let s of [{ isDirectory: boom }, {
            get isDirectory() {
                return boom()
            }
        }]) {
            let f = { statSync: () => s, lstatSync: () => dirSt }
            assert.strict.strictEqual(fsIsFolderCore('/d', { fs: f, followLink: true }), false)
            assert.strict.strictEqual(fsIsFolderCore('/d', { fs: f }), true) //對照: 預設以lstatSync判定
        }
    })

})
