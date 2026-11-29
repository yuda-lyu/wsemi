import assert from 'assert'
import chkFsResult from '../src/chkFsResult.mjs'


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
        for (let error of ['invalid fd: must be a folder or not exist', new Error('boom'), Object.assign(new Error('x'), { code: 'not a code' }), Object.assign(new Error('x'), { code: 42 }), 1, true, {}]) {
            let err = thrownBy(() => chkFsResult({ error }, 'failed to delete result folder'))
            assert.ok(err instanceof Error)
            assert.strict.strictEqual(err.message, 'failed to delete result folder')
            assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(err, 'code'), false)
        }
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
