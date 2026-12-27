import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsCreateFolderCore from '../src/fsCreateFolderCore.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import { runFsFail, ev, ev0, rErr, itOptUnreadable } from './tools/fsFailRun.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'
import parseNumOpt from '../src/_numOpt.mjs'


//dv, 結果物件之描述: error改為errShape之描述([形狀, message, code]), success原樣
let dv = (r) => (r.error === undefined ? { ...r } : { ...r, error: errShape(r.error) })


//KIND, 路徑已存在但不是資料夾: 狀態不合(R-FS-STATEERR-01), 固定訊息(不帶路徑)與代碼ENOTDIR
let KIND = { error: stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR') }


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
        //R-FS-STATE-01: 讀不到狀態者回該錯誤, 不當成「已存在而非資料夾」; 無code之Error原樣, 非Error之值轉字串(R-FS-RESULT-01 規則5)
        assert.strict.deepStrictEqual({ Error: r.out.Error, null: r.out.null, ...ev(r) }, {
            Error: rErr('Error: lstat boom', true),
            null: rErr('null'),
            ...ev0,
        })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-RESULT-01 規則7); 對外fsCreateFolder之opt(排程第917項起只讀followLink)見下方opt.followLink之案
    itOptUnreadable('fsCreateFolderCore', 'result')

})


describe(`fsCreateFolder opt.followLink(排程第917項第7項, dp916回饋#12)`, function() {

    //規則(R-FS-ENTRY-01, sgud/rule/rulebook_fsentry.md): 預設(followLink: false)連結不算資料夾, 指向資料夾之連結回'invalid fd: must be a folder or not exist'(code為'ENOTDIR'); followLink: true時指向資料夾之連結視為已存在而成功, 不建立、不改動; 懸空連結仍為錯誤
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
        assert.strict.deepStrictEqual(dv(fsCreateFolder(R('j'))), KIND)
        assert.strict.deepStrictEqual(dv(fsCreateFolder(R('j'), { followLink: false })), KIND)
        assert.strict.deepStrictEqual(dv(fsCreateFolderCore(R('j'), { fs })), KIND)
    })

    it(`followLink: true: 指向資料夾之連結視為已存在(成功訊息同實體資料夾), 連結與所指之資料夾皆不變`, function() {
        assert.strict.deepStrictEqual(fsCreateFolder(R('j'), { followLink: true }), { success: 'input folder is already exists: ' + R('j') })
        assert.strict.deepStrictEqual(fsCreateFolderCore(R('j'), { fs, followLink: true }), { success: 'input folder is already exists: ' + R('j') })
        assert.strict.strictEqual(fs.lstatSync(R('j')).isSymbolicLink(), true)
        assert.strict.deepStrictEqual(fs.readdirSync(R('real')), [])
    })

    it(`followLink: true: 懸空連結、檔案仍為錯誤; 實體資料夾照常; 不存在者照常建立`, function() {
        assert.strict.deepStrictEqual(dv(fsCreateFolder(R('dangling'), { followLink: true })), KIND)
        assert.strict.deepStrictEqual(dv(fsCreateFolder(R('f.txt'), { followLink: true })), KIND)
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
            assert.strict.deepStrictEqual(dv(fsCreateFolder(R('j'), opt)), KIND)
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
        assert.strict.deepStrictEqual(dv(fsCreateFolderCore(R('j'), { fs, followLink: 'SECRET-VALUE', debug: true, funLog })), KIND)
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


describe(`fsCreateFolder 狀態只取一次, 讀不到狀態不當成不存在(R-FS-STATE-01、R-FS-STATEERR-01)`, function() {

    //規格: 取狀態一次並依種類分流——不存在才建立, 資料夾為成功, 檔案、連結、特殊項目為ENOTDIR, 讀不到狀態者回該錯誤碼; 後三者皆不呼叫mkdirSync
    let root = path.resolve('./test/_tmp/fsCreateFolderState')
    let R = (...a) => path.join(root, ...a)
    let EXISTS = (fd) => ({ success: 'input folder is already exists: ' + fd })
    let DONE = (fd) => ({ success: 'done: ' + fd })

    //countFs, 轉呼真fs並計數之替身; over之各鍵為(參數, 該方法第幾次呼叫(自1起), 真方法)之改寫函數
    let countFs = (over = {}) => {
        let calls = { lstatSync: 0, statSync: 0, mkdirSync: 0 }
        let o = { ...fs }
        for (let k of Object.keys(calls)) {
            o[k] = (...a) => {
                calls[k]++
                return over[k] ? over[k](a, calls[k], fs[k]) : fs[k](...a)
            }
        }
        if (over.realpathSync) {
            o.realpathSync = Object.assign(over.realpathSync, { native: over.realpathSync })
        }
        return { fs: o, calls }
    }
    let nOf = (calls) => [calls.lstatSync, calls.statSync, calls.mkdirSync]

    //sysErr, 帶路徑之Node原生錯誤之仿製
    let sysErr = (code) => Object.assign(new Error(`${code}: some text, lstat '${R('secret')}'`), { code, path: R('secret') })

    //run, 執行fsCreateFolderCore, 回傳{ r, logs }: logs為診斷出口收到之[安全摘要之錯誤碼]
    let run = (fd, fsx, opt = {}) => {
        let logs = []
        let r = fsCreateFolderCore(fd, { fs: fsx, ...opt, funLog: (label, safe) => logs.push(safe.errCode) })
        return { r, logs }
    }

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(R('dir'), { recursive: true })
        fs.writeFileSync(R('f.txt'), 'f')
        makeLink(R('dir'), R('j'))
        fs.mkdirSync(R('gone'))
        makeLink(R('gone'), R('dangling'))
        fs.rmdirSync(R('gone'))
        makeLink(R('m2'), R('m1'))
        makeLink(R('m1'), R('m2'))
    })

    after(function() {
        removeSandbox(root)
    })

    //ROWS, [案名, 相對路徑, followLink, 期望結果, 期望次數[lstatSync, statSync, mkdirSync]]
    let ROWS = [
        ['missing', 'new1/sub', false, DONE, [1, 0, 1]],
        ['missing', 'new2/sub', true, DONE, [1, 0, 1]],
        ['folder', 'dir', false, EXISTS, [1, 0, 0]],
        ['folder', 'dir', true, EXISTS, [1, 0, 0]],
        ['file', 'f.txt', false, () => KIND, [1, 0, 0]],
        ['file', 'f.txt', true, () => KIND, [1, 0, 0]],
        ['link to a folder', 'j', false, () => KIND, [1, 0, 0]],
        ['link to a folder', 'j', true, EXISTS, [1, 1, 0]],
        ['broken link', 'dangling', false, () => KIND, [1, 0, 0]],
        ['broken link', 'dangling', true, () => KIND, [1, 1, 0]],
        ['links pointing at each other', 'm1', false, () => KIND, [1, 0, 0]],
        ['links pointing at each other', 'm1', true, () => KIND, [1, 1, 0]],
    ]

    for (let [name, rel, followLink, exp, n] of ROWS) {
        it(`${name}, followLink ${followLink}: lstatSync ${n[0]}, statSync ${n[1]}, mkdirSync ${n[2]}; the public function gives the same result, no diagnostics`, function() {
            let fd = R(...rel.split('/'))
            let c = countFs()
            let { r, logs } = run(fd, c.fs, { followLink })
            assert.strict.deepStrictEqual(dv(r), exp(fd))
            assert.strict.deepStrictEqual(nOf(c.calls), n)
            //狀態不合不出診斷、不附cause
            assert.strict.deepStrictEqual([logs, 'cause' in r], [[], false])
            if (n[2] === 1) {
                assert.strict.strictEqual(fs.statSync(fd).isDirectory(), true)
                fs.rmdirSync(fd)
            }
            assert.strict.deepStrictEqual(dv(fsCreateFolder(fd, { followLink })), exp(fd))
        })
    }

    it(`a Windows named pipe path: ENOTDIR, no state read, not created`, function() {
        let c = countFs()
        let { r, logs } = run('\\\\.\\pipe\\wsemi-none', c.fs)
        assert.strict.deepStrictEqual([dv(r), nOf(c.calls), logs], [KIND, [0, 0, 0], []])
    })

    for (let code of ['EPERM', 'EACCES', 'EBUSY', 'EMFILE', 'UNKNOWN', 'ELOOP', 'ENAMETOOLONG']) {
        it(`${code} while reading the state (lstat, stat of a link, real place): that code, one diagnostic with the original error as cause, nothing created`, function() {
            let e = sysErr(code)
            let thr = () => {
                throw e
            }
            let cases = [
                [R('n1'), { lstatSync: thr }, false], //路徑其實不存在: 亦不建立
                [R('n1'), { lstatSync: thr }, true],
                [R('dir'), { lstatSync: thr }, false],
                [R('dir'), { realpathSync: thr }, false],
            ]
            if (code !== 'ELOOP') { //連結之statSync得ELOOP者為互相指向之連結, 屬種類不合
                cases.push([R('j'), { statSync: thr }, true])
            }
            for (let [fd, over, followLink] of cases) {
                let c = countFs(over)
                let { r, logs } = run(fd, c.fs, { followLink })
                assert.strict.deepStrictEqual(dv(r), { error: sysShape(code) })
                assert.strict.deepStrictEqual([c.calls.mkdirSync, r.cause === e, logs.length], [0, true, 1])
            }
            assert.strict.strictEqual(fs.existsSync(R('n1')), false)
        })
    }

    it(`an existing folder whose real place can not be resolved (ENOENT, ENOTDIR, EISDIR) is EINVAL, not one of these codes; a folder that is gone meanwhile is created`, function() {
        for (let code of ['ENOENT', 'ENOTDIR', 'EISDIR']) {
            let e = sysErr(code)
            let c = countFs({
                realpathSync: () => {
                    throw e
                }
            })
            let { r } = run(R('dir'), c.fs)
            assert.strict.deepStrictEqual([dv(r), r.cause === e, nOf(c.calls)], [{ error: sysShape('EINVAL') }, true, [2, 0, 0]])
        }
        //核對途中被移除: 視為不存在
        let fd = R('vanish')
        fs.mkdirSync(fd)
        let c = countFs({
            realpathSync: (p) => {
                if (fs.existsSync(fd)) {
                    fs.rmdirSync(fd)
                }
                return fs.realpathSync.native(p)
            }
        })
        assert.strict.deepStrictEqual([dv(run(fd, c.fs).r), nOf(c.calls)], [DONE(fd), [2, 0, 1]])
    })

    it(`a caller can decide by error.code alone: with a state that is busy twice, a loop over EBUSY, EPERM, EACCES succeeds the third time and nothing is created before`, function() {
        let fd = R('busy', 'sub')
        let c = countFs({
            lstatSync: (a, n, f) => {
                if (n <= 2) {
                    throw sysErr('EBUSY')
                }
                return f(...a)
            }
        })
        let seen = []
        let r = null
        for (let i = 0; i < 5; i++) {
            r = fsCreateFolderCore(fd, { fs: c.fs })
            seen.push([r.error ? r.error.code : 'ok', c.calls.mkdirSync])
            if (!r.error || !['EBUSY', 'EPERM', 'EACCES'].includes(r.error.code)) {
                break
            }
        }
        assert.strict.deepStrictEqual(seen, [['EBUSY', 0], ['EBUSY', 0], ['ok', 1]])
        assert.strict.strictEqual(fs.statSync(fd).isDirectory(), true)
    })

    it(`a file that appears at the path between the state and mkdir: ENOTDIR with the fixed message, no diagnostics, no cause, the file unchanged`, function() {
        let fd = R('race')
        let made = 0
        let c = countFs({
            mkdirSync: (a, n, f) => {
                fs.writeFileSync(fd, 'other')
                made++
                return f(...a)
            }
        })
        let { r, logs } = run(fd, c.fs)
        assert.strict.strictEqual(made, 1)
        assert.strict.deepStrictEqual([dv(r), 'cause' in r, logs], [KIND, false, []])
        assert.strict.strictEqual(fs.readFileSync(fd, 'utf8'), 'other')
        fs.unlinkSync(fd)
    })

    it(`mkdirSync fails: a part of the path is a file gives ENOTDIR, ENOSPC and EPERM keep their code; one diagnostic, the original error as cause`, function() {
        let a = run(R('f.txt', 'sub'), countFs().fs)
        assert.strict.deepStrictEqual([dv(a.r), a.r.cause.code, a.logs], [{ error: sysShape('ENOTDIR') }, 'ENOTDIR', ['ENOTDIR']])
        assert.strict.strictEqual(fs.readFileSync(R('f.txt'), 'utf8'), 'f')
        for (let code of ['ENOSPC', 'EPERM']) {
            let e = sysErr(code)
            let c = countFs({
                mkdirSync: () => {
                    throw e
                }
            })
            let { r, logs } = run(R('n2'), c.fs)
            assert.strict.deepStrictEqual([dv(r), r.cause === e, logs], [{ error: sysShape(code) }, true, [code]])
        }
    })

})
