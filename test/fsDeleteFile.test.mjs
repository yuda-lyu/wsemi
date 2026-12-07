import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsIsFile from '../src/fsIsFile.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsDeleteFileCore from '../src/fsDeleteFileCore.mjs'
import { runFsFail, ev, ev0, rErr, itOptUnreadable } from './tools/fsFailRun.mjs'
import { recFs, PROTECTED, NOT_PROTECTED } from './tools/fsDelSafeKit.mjs'


describe(`fsDeleteFile`, function() {

    let test = () => {

        let ms = []

        let fdt = './_test_fsDeleteFile'

        fsCreateFolder(fdt) //創建臨時任務資料夾

        let fn = 'abc.txt'
        let fp = `${fdt}/${fn}`

        fsCreateFile(fp, 'abc', 'utf8')

        let b1 = fsIsFile(fp)
        // console.log('fsDeleteFile(before)', b1)
        ms.push({ 'fsDeleteFile(before)': b1 })

        fsDeleteFile(fp)

        let b2 = fsIsFile(fp)
        // console.log('fsDeleteFile(after)', b2)
        ms.push({ 'fsDeleteFile(after)': b2 })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // test()
    // fsDeleteFile(before) true
    // fsDeleteFile(after) false
    let ms = [{ 'fsDeleteFile(before)': true }, { 'fsDeleteFile(after)': false }]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsDeleteFileCore 結果物件(R-FS-RESULT-01)`, function() {

    //於獨立子行程執行(test/tools/fsFailRunner.mjs之RO25、RO31), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除; 結果物件經執行器之dv描述
    this.timeout(60000)

    it(`RO25 should return a truthy error ('null' / 'undefined' / the Error object) when the injected fs.unlinkSync throws null, undefined or an Error`, function() {
        let { r } = runFsFail('RO25')
        //R-FS-RESULT-01 規則5: error恆為truthy, 捕捉之值為Error者原樣, null、undefined等非Error非字串之值經_errToStr轉字串(原{ error: null }、{ error: undefined })
        assert.strict.deepStrictEqual({ null: r.out.null, undefined: r.out.undefined, Error: r.out.Error, ...ev(r) }, {
            null: rErr('null'),
            undefined: rErr('undefined'),
            Error: rErr('Error: boom', true),
            ...ev0,
        })
    })

    it(`RO39 should return a new fixed-message Error keeping the code for a cross-realm Error with code, and the thrown Error as is for a null-prototype Error without code, when the injected fs.unlinkSync throws it`, function() {
        let { r } = runFsFail('RO39')
        //R-FS-RESULT-01 規則5、R-FS-ERRMSG-01(W-23): 捕捉之值為Error者其判定同R-CODEC-ERR-01規則1之真Error(經_isRealError, 含跨realm與無原型者), 不得轉成字串而失去code; 帶字串code(ENOENT)者為Node原生錯誤, 回新建之Error(message為固定詞彙'operation failed (code ENOENT)', 只保留code, 非原拋出之同一物件); 無code者(無原型之Error)原樣(同一物件)
        assert.strict.deepStrictEqual({ ...r.out, ...ev(r) }, {
            crossRealm: { same: false, code: 'ENOENT', message: 'operation failed (code ENOENT)' },
            nullProto: { same: true, message: 'np' },
            ...ev0,
        })
    })

    it(`RO31 should return { error } instead of throwing synchronously when the injected fs.lstatSync of the pre-check throws`, function() {
        let { r } = runFsFail('RO31')
        //R-FS-RESULT-01 規則7: 前置檢查在try內, 不同步拋出
        //R-FS-ENTRY-01(排程第917項第3項): 判定函數(fsIsFileCore)於lstatSync拋出不存在以外之錯誤時回false而不拋錯, 前置檢查依「已存在而非檔案」回固定訊息, 不刪除(修前為lstatSync之錯誤原樣'Error: lstat boom'、'null')
        assert.strict.deepStrictEqual({ Error: r.out.Error, null: r.out.null, ...ev(r) }, {
            Error: rErr('invalid fp: must be a file or not exist'),
            null: rErr('invalid fp: must be a file or not exist'),
            ...ev0,
        })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-RESULT-01 規則7); 對外fsDeleteFile不收opt
    itOptUnreadable('fsDeleteFileCore', 'result')

})


describe(`fsDeleteFileCore 受保護路徑(R-FS-PROTECTED-01, ws765b)`, function() {

    it(`should reject every protected path form (root, drive root, UNC share root, pipes, '.', '..', …) without any fs call, keeping the result shape`, function() {
        //JSDoc @returns: 受保護路徑不查狀態即回傳'invalid fp: must be a file path', 不刪除(只記錄之替身)
        for (let p of PROTECTED) {
            let rec = recFs('file')
            assert.strict.deepStrictEqual({ p, r: fsDeleteFileCore(p, { fs: rec.fs }), calls: rec.calls }, { p, r: { error: 'invalid fp: must be a file path' }, calls: [] })
        }
        for (let p of NOT_PROTECTED) {
            let rec = recFs('file')
            let r = fsDeleteFileCore(p, { fs: rec.fs })
            assert.strict.deepStrictEqual({ p, r, unlink: rec.calls.filter((c) => c[0] === 'unlinkSync').length }, { p, r: { success: 'done: ' + p }, unlink: 1 })
        }
    })

})


describe(`fsDeleteFileCore 以分隔字元結尾之路徑(R-FS-PROTECTED-01之檔案刪除, ws765c)`, function() {

    //JSDoc @returns: 以分隔字元('/'或'\')結尾之路徑不查狀態即回傳'invalid fp: must be a file path', 不刪除(同fsDeleteFileSafeCore; Windows之lstat把'a.txt/'當成a.txt)
    let fdTmp = path.resolve('./test/_tmp/fsDeleteFileTailSep') //夾具, 測完即刪

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    it(`should reject paths ending with '/' or '\\' (existing or not) without any fs call`, function() {
        for (let p of ['a.txt/', 'a.txt\\', 'C:\\w\\a.txt\\', 'C:/w/a.txt/', 'd/a.txt//', 'nope/', '\\\\localhost\\C$\\w\\a.txt\\']) {
            let rec = recFs('file')
            assert.strict.deepStrictEqual({ p, r: fsDeleteFileCore(p, { fs: rec.fs }), calls: rec.calls }, { p, r: { error: 'invalid fp: must be a file path' }, calls: [] })
        }
    })

    it(`should keep a real file when fsDeleteFileCore or fsDeleteFile is given its path with a trailing separator, and delete it by its plain path`, function() {
        //Windows: 修前lstat('a.txt/')回報該檔而照刪; posix: 修前回「不存在」之成功; 兩者皆須拒收(c774起訊息為'invalid fp: must be a file path')且檔案仍在
        let fp = path.join(fdTmp, 'a.txt')
        fs.writeFileSync(fp, 'a')
        for (let tail of ['/', '\\']) {
            assert.strict.deepStrictEqual(fsDeleteFileCore(fp + tail, { fs }), { error: 'invalid fp: must be a file path' })
            assert.strict.deepStrictEqual(fsDeleteFile(fp + tail), { error: 'invalid fp: must be a file path' })
            assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'a')
        }
        assert.strict.deepStrictEqual(fsDeleteFile(fp), { success: 'done: ' + fp })
        assert.strict.deepStrictEqual(fs.existsSync(fp), false)
    })

})
