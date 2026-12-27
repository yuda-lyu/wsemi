import fs from 'fs'
import path from 'path'
import assert from 'assert'
import chkFsResult from '../src/chkFsResult.mjs'
import getDiagBriefErr from '../src/getDiagBriefErr.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsCreateFolderCore from '../src/fsCreateFolderCore.mjs'
import fsGetFileHash from '../src/fsGetFileHash.mjs'
import fsRenameFile from '../src/fsRenameFile.mjs'
import fsRenameFolder from '../src/fsRenameFolder.mjs'
import { CODES } from '../src/_diagCodes.mjs'
import { genWsemiCodeTriggers, errOf, sysErr } from './tools/wsemiCodeKit.mjs'


//規格: chkFsResult之JSDoc(error為真值即拋new Error(msg)、系統錯誤碼設code、非物件或不可讀即拋、成功回success); 規則帳本R-FS-RESULT-THROW-01
describe(`chkFsResult`, function() {

    let thrownBy = (fn) => {
        try {
            fn()
        }
        catch (err) {
            return err
        }
        return null
    }

    it(`should return success when error is falsy`, function() {
        assert.strict.strictEqual(chkFsResult({ success: 'done: x' }, 'm'), 'done: x')
        assert.strict.strictEqual(chkFsResult({}, 'm'), undefined)
        assert.strict.strictEqual(chkFsResult({ error: '', success: 1 }, 'm'), 1)
        assert.strict.strictEqual(chkFsResult({ error: null, success: 2 }, 'm'), 2)
        assert.strict.strictEqual(chkFsResult({ error: 0, success: 3 }, 'm'), 3)
    })

    it(`should throw new Error(msg) keeping the system error code when error is an Error with code`, function() {
        let e = Object.assign(new Error('operation failed (code EPERM)'), { code: 'EPERM', path: 'C:\\secret\\p' })
        let err = thrownBy(() => chkFsResult({ error: e }, 'failed to copy result'))
        assert.ok(err instanceof Error)
        assert.strict.strictEqual(err.message, 'failed to copy result')
        assert.strict.strictEqual(err.code, 'EPERM')
        assert.ok(err !== e)
        assert.strict.strictEqual(err.path, undefined) //不帶原錯誤之路徑
        for (let code of ['EBUSY', 'ENOSPC', 'ENOENT', 'ENOTDIR', 'EISDIR']) {
            let err2 = thrownBy(() => chkFsResult({ error: Object.assign(new Error('x'), { code }) }, 'm'))
            assert.strict.strictEqual(err2.code, code)
        }
    })

    it(`should throw new Error(msg) without code when error is a string or an Error without an allowed code`, function() {
        //引數無效者為說明字串(無code); 使用端自訂之E_*、多字與大小寫不符者不是固定代碼, 不抄錄
        let mk = (code) => Object.assign(new Error('x'), { code })
        for (let error of ['invalid fd: must be a non-empty string', fsCreateFolder('').error, new Error('boom'), mk('not a code'), mk(42), mk('E_MY_NAME'), mk('E_ARG x'), mk('e_arg'), mk('E_UNKNOWN'), 1, true, {}]) {
            let err = thrownBy(() => chkFsResult({ error }, 'failed to delete result folder'))
            assert.ok(err instanceof Error)
            assert.strict.strictEqual(err.message, 'failed to delete result folder')
            assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(err, 'code'), false)
        }
    })

    describe(`code from the results of the functions of this package`, function() {
        this.timeout(60000)

        let fdt = path.resolve('./test/_tmp/chkFsResultCodes')
        before(function() {
            fs.rmSync(fdt, { recursive: true, force: true })
            fs.mkdirSync(path.join(fdt, 'dir'), { recursive: true })
            fs.writeFileSync(path.join(fdt, 'file'), 'a')
            fs.writeFileSync(path.join(fdt, 'file2'), 'b')
        })
        after(function() {
            fs.rmSync(fdt, { recursive: true, force: true })
        })

        //chk, 轉拋者只有固定訊息與代碼, 不帶原錯誤之訊息與其他屬性
        let chk = (error, code) => {
            let err = thrownBy(() => chkFsResult({ error }, 'failed'))
            assert.strict.deepStrictEqual([err instanceof Error, err.message, err.code, Object.keys(err)], [true, 'failed', code, ['code']])
            assert.strict.deepStrictEqual(getDiagBriefErr(error).errCode, code)
        }

        it(`should keep every fixed 'E_...' code of this package, taken from real failures`, async function() {
            //錯誤由本套件之函數產生(注入之fs、fetch, 不連網), 不由測試自建
            let triggers = genWsemiCodeTriggers(fdt)
            let codes = CODES.WSEMI.filter((c) => c.startsWith('E_'))
            assert.strict.deepStrictEqual(codes.length, 18)
            for (let code of codes) {
                let error = await triggers[code]()
                assert.strict.deepStrictEqual([code, error instanceof Error], [code, true])
                chk(error, code)
            }
        })

        it(`should keep the system code of a state that does not fit (ENOENT, EISDIR, ENOTDIR, EINVAL, EEXIST), taken from real calls`, async function() {
            //狀態不合之Error帶固定說明與系統錯誤碼; 轉拋者保留代碼
            let P = (n) => path.join(fdt, n)
            let cases = [
                ['ENOENT', () => fsGetFileHash(P('nope')), 'invalid fp: must be an existing file'],
                ['EISDIR', () => fsGetFileHash(P('dir')), 'invalid fp: must be an existing file'],
                ['ENOTDIR', () => fsCreateFolder(P('file')), 'invalid fd: must be a folder or not exist'],
                ['EINVAL', () => fsRenameFolder(P('dir'), P('dir/in')), 'invalid fdNew: must not be the same as, inside, or contain fdOld'],
                ['EEXIST', () => fsRenameFile(P('file'), P('file2')), 'invalid fpNew: must not already exist'],
            ]
            for (let [code, f, msg] of cases) {
                let error = await errOf(f)
                assert.strict.deepStrictEqual([code, error instanceof Error, error && error.message], [code, true, msg])
                chk(error, code)
            }
        })

        it(`should keep UNKNOWN when the state can not be read (injected lstatSync)`, function() {
            //讀不到狀態者為'operation failed (code X)'; UNKNOWN為libuv之代碼
            let r = fsCreateFolderCore(path.join(fdt, 'nx'), {
                fs: {
                    ...fs,
                    lstatSync: () => {
                        throw sysErr('UNKNOWN')
                    },
                },
                path,
            })
            assert.strict.deepStrictEqual([r.error instanceof Error, r.error.message], [true, 'operation failed (code UNKNOWN)'])
            chk(r.error, 'UNKNOWN')
        })

    })

    it(`should throw new Error(msg) without code when the result is not an object or cannot be read`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let bad = {
            get error() {
                throw new Error('boom')
            },
        }
        for (let r of [null, undefined, 'done', 1, true, proxy, bad]) {
            let err = thrownBy(() => chkFsResult(r, 'failed to write'))
            assert.ok(err instanceof Error)
            assert.strict.strictEqual(err.message, 'failed to write')
            assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(err, 'code'), false)
        }
    })

    it(`should throw 'invalid msg: must be a non-empty string' before checking the result when msg is invalid`, function() {
        for (let msg of [undefined, null, '', 1, {}, new String('m')]) { // eslint-disable-line no-new-wrappers
            let err = thrownBy(() => chkFsResult({ success: 'ok' }, msg))
            assert.ok(err instanceof Error)
            assert.strict.strictEqual(err.message, 'invalid msg: must be a non-empty string')
        }
    })

    it(`should behave as the downstream copies on the same inputs (error truthy throws msg with code, otherwise passes)`, function() {
        //使用端之同類函數(收錄依據): 失敗時以呼叫端給定之固定訊息拋出, 代碼取getDiagBriefErr之errCode, 成功不拋
        let e = Object.assign(new Error('operation failed (code EBUSY)'), { code: 'EBUSY' })
        let err = thrownBy(() => chkFsResult({ error: e }, 'failed to clean fdDwAttime'))
        assert.strict.deepStrictEqual([err.message, err.code], ['failed to clean fdDwAttime', 'EBUSY'])
        assert.strict.strictEqual(thrownBy(() => chkFsResult({ success: 'done: x' }, 'failed')), null)
    })

})
