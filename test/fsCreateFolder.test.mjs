import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsCreateFolderCore from '../src/fsCreateFolderCore.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import { runFsFail, ev, ev0, rErr, itOptUnreadable } from './tools/fsFailRun.mjs'
import parseNumOpt from '../src/_numOpt.mjs'


describe(`fsCreateFolder`, function() {

    let test = () => {

        let ms = []

        let fdt = './_test_fsCreateFolder'

        let b1 = fsIsFolder(fdt)
        // console.log('fsCreateFolder(before)', b1)
        ms.push({ 'fsCreateFolder(before)': b1 })

        fsCreateFolder(fdt) //創建臨時任務資料夾

        let b2 = fsIsFolder(fdt)
        // console.log('fsCreateFolder(after)', b2)
        ms.push({ 'fsCreateFolder(after)': b2 })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // test()
    // fsCreateFolder(before) false
    // fsCreateFolder(after) true
    let ms = [
        { 'fsCreateFolder(before)': false },
        { 'fsCreateFolder(after)': true }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsCreateFolderCore 結果物件(R-FS-RESULT-01)`, function() {

    //於獨立子行程執行(test/tools/fsFailRunner.mjs之RO27、RO33), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除; 結果物件經執行器之dv描述
    this.timeout(60000)

    it(`RO27 should return a truthy error ('null' / 'undefined' / the Error object) when the injected fs.mkdirSync throws null, undefined or an Error`, function() {
        let { r } = runFsFail('RO27')
        //R-FS-RESULT-01 規則5: error恆為truthy, 捕捉之值為Error者原樣, null、undefined等非Error非字串之值經_errToStr轉字串(原{ error: null }、{ error: undefined })
        assert.strict.deepStrictEqual({ null: r.out.null, undefined: r.out.undefined, Error: r.out.Error, ...ev(r) }, {
            null: rErr('null'),
            undefined: rErr('undefined'),
            Error: rErr('Error: boom', true),
            ...ev0,
        })
    })

    it(`RO33 should return { error } instead of throwing synchronously when the injected fs.lstatSync of the pre-check throws`, function() {
        let { r } = runFsFail('RO33')
        //R-FS-RESULT-01 規則7: 前置檢查在try內, 不同步拋出
        //R-FS-ENTRY-01(排程第917項第3項): 判定函數(fsIsFolderCore)於lstatSync拋出不存在以外之錯誤時回false而不拋錯, 前置檢查依「已存在而非資料夾」回固定訊息(修前為lstatSync之錯誤原樣'Error: lstat boom'、'null')
        assert.strict.deepStrictEqual({ Error: r.out.Error, null: r.out.null, ...ev(r) }, {
            Error: rErr('invalid fd: must be a folder or not exist'),
            null: rErr('invalid fd: must be a folder or not exist'),
            ...ev0,
        })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-RESULT-01 規則7); 對外fsCreateFolder之opt(排程第917項起只讀followLink)見下方opt.followLink之案
    itOptUnreadable('fsCreateFolderCore', 'result')

})


describe(`fsCreateFolder opt.followLink(排程第917項第7項, dp916回饋#12)`, function() {

    //規則(R-FS-ENTRY-01, sgud/rule/rulebook_fsentry.md): 預設(followLink: false)連結不算資料夾, 指向資料夾之連結回'invalid fd: must be a folder or not exist'(現行); followLink: true時指向資料夾之連結視為已存在而成功, 不建立、不改動; 懸空連結仍為錯誤
    let root = path.resolve('./test/_tmp/fsCreateFolder917')
    let R = (...a) => path.join(root, ...a)

    before(function() {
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

    it(`預設與followLink: false: 指向資料夾之連結為錯誤(現行行為不變)`, function() {
        assert.strict.deepStrictEqual(fsCreateFolder(R('j')), { error: 'invalid fd: must be a folder or not exist' })
        assert.strict.deepStrictEqual(fsCreateFolder(R('j'), { followLink: false }), { error: 'invalid fd: must be a folder or not exist' })
        assert.strict.deepStrictEqual(fsCreateFolderCore(R('j'), { fs }), { error: 'invalid fd: must be a folder or not exist' })
    })

    it(`followLink: true: 指向資料夾之連結視為已存在(成功訊息同實體資料夾), 連結與所指之資料夾皆不變`, function() {
        assert.strict.deepStrictEqual(fsCreateFolder(R('j'), { followLink: true }), { success: 'input folder is already exists: ' + R('j') })
        assert.strict.deepStrictEqual(fsCreateFolderCore(R('j'), { fs, followLink: true }), { success: 'input folder is already exists: ' + R('j') })
        assert.strict.strictEqual(fs.lstatSync(R('j')).isSymbolicLink(), true)
        assert.strict.deepStrictEqual(fs.readdirSync(R('real')), [])
    })

    it(`followLink: true: 懸空連結、檔案仍為錯誤; 實體資料夾照常; 不存在者照常建立`, function() {
        assert.strict.deepStrictEqual(fsCreateFolder(R('dangling'), { followLink: true }), { error: 'invalid fd: must be a folder or not exist' })
        assert.strict.deepStrictEqual(fsCreateFolder(R('f.txt'), { followLink: true }), { error: 'invalid fd: must be a folder or not exist' })
        assert.strict.deepStrictEqual(fsCreateFolder(R('real'), { followLink: true }), { success: 'input folder is already exists: ' + R('real') })
        assert.strict.deepStrictEqual(fsCreateFolder(R('new', 'sub'), { followLink: true }), { success: 'done: ' + R('new', 'sub') })
        assert.strict.strictEqual(fs.statSync(R('new', 'sub')).isDirectory(), true)
    })

    it(`followLink非原始布林('true'、1、包裝物件)與opt非一般物件、不可讀(已撤銷之Proxy)視為未給(false), 不拋錯`, function() {
        let revoked = (() => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        })()
        for (let opt of [{ followLink: 'true' }, { followLink: 1 }, { followLink: new Boolean(true) }, null, 'x', [], revoked]) { // eslint-disable-line no-new-wrappers
            assert.strict.deepStrictEqual(fsCreateFolder(R('j'), opt), { error: 'invalid fd: must be a folder or not exist' })
        }
    })

    it(`對外函數不讀opt.fs(固定使用內建fs)`, function() {
        assert.strict.deepStrictEqual(fsCreateFolder(R('real'), { fs: {} }), { success: 'input folder is already exists: ' + R('real') })
    })

    it(`debug: followLink為非預期之輸入時輸出固定詞彙之警告(不含輸入值), 原始布林不警告`, function() {
        parseNumOpt.resetWarned()
        let logs = []
        let funLog = (msg, info) => logs.push([msg, info.fn])
        fsCreateFolderCore(R('real'), { fs, followLink: true, debug: true, funLog })
        fsCreateFolder(R('real'), { followLink: false, debug: true, funLog })
        assert.strict.deepStrictEqual(logs, [])
        assert.strict.deepStrictEqual(fsCreateFolderCore(R('j'), { fs, followLink: 'SECRET-VALUE', debug: true, funLog }), { error: 'invalid fd: must be a folder or not exist' })
        assert.strict.deepStrictEqual(logs, [['[wsemi fsCreateFolder] invalid opt.followLink: must be a boolean, using default false', 'wsemi fsCreateFolder']])
        parseNumOpt.resetWarned()
    })

    it(`followLink於入口快照: 其後讀其他鍵之存取器改寫之亦不影響`, function() {
        let opt = {
            followLink: true,
            get debug() {
                this.followLink = false; return false
            }
        }
        assert.strict.deepStrictEqual(fsCreateFolder(R('j'), opt), { success: 'input folder is already exists: ' + R('j') })
        let opt2 = {
            fs,
            followLink: true,
            get debug() {
                this.followLink = false; return false
            }
        }
        assert.strict.deepStrictEqual(fsCreateFolderCore(R('j'), opt2), { success: 'input folder is already exists: ' + R('j') })
    })

})
