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
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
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

    //leftovers(R-FS-RESULT-THROW-01): 未能清除而留下之項目之路徑只經該屬性帶出, 訊息不含路徑
    it(`should carry a copy of the 'leftovers' of the error when it is an array of strings, never in the message`, function() {
        let lefts = ['C:\\d\\.a.tmp', 'C:\\d\\.b.tmp']
        for (let [lab, e, code] of [
            ['with code', Object.assign(new Error('operation failed (code EPERM)'), { code: 'EPERM' }), 'EPERM'],
            ['without code', new Error('boom'), undefined],
            ['a plain object', {}, undefined],
        ]) {
            e.leftovers = [...lefts]
            let err = thrownBy(() => chkFsResult({ error: e }, 'failed to replace'))
            assert.strict.deepStrictEqual([lab, err.message, err.code, err.leftovers], [lab, 'failed to replace', code, lefts])
            assert.strict.ok(err.leftovers !== e.leftovers)
            assert.strict.ok(!err.message.includes('.tmp') && !String(err).includes('.tmp'))
            e.leftovers.push('later') //其後改寫原陣列不影響已拋出者
            assert.strict.deepStrictEqual(err.leftovers, lefts)
        }
        let empty = thrownBy(() => chkFsResult({ error: Object.assign(new Error('x'), { leftovers: [] }) }, 'm'))
        assert.strict.deepStrictEqual(empty.leftovers, [])
    })

    it(`should not carry 'leftovers' of any other shape, nor the one of the result object, and never fail because of it`, function() {
        let hostile = Object.defineProperty(new Error('x'), 'leftovers', {
            get() {
                throw new Error('secret')
            },
        })
        let bad = [
            ...['a', 1, true, null, {}, { length: 1, 0: 'a' }, [{ fp: 'a', error: 'b' }], ['a', 1], ['a', undefined], [new String('a')], new Set(['a'])].map((v) => Object.assign(new Error('x'), { leftovers: v })), // eslint-disable-line no-new-wrappers
            new Error('x'),
            hostile,
            'operation failed',
        ]
        for (let error of bad) {
            let err = thrownBy(() => chkFsResult({ error, leftovers: ['a'] }, 'm'))
            assert.strict.deepStrictEqual([err.message, Object.keys(err)], ['m', []])
        }
        assert.strict.strictEqual(chkFsResult({ success: 'done', leftovers: ['a'] }, 'm'), 'done') //成功者照舊回success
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

        //chk, 轉拋者只有固定訊息、代碼與原錯誤之leftovers(原錯誤帶字串陣列者; fsDownloadFileVerify之錯誤沒有殘留時為空陣列), 不帶原錯誤之訊息與其他屬性
        let chk = (error, code) => {
            let err = thrownBy(() => chkFsResult({ error }, 'failed'))
            let keys = Array.isArray(error.leftovers) && error.leftovers.length === 0 ? ['code', 'leftovers'] : ['code']
            assert.strict.deepStrictEqual([err instanceof Error, err.message, err.code, Object.keys(err)], [true, 'failed', code, keys])
            assert.strict.deepStrictEqual(getDiagBriefErr(error).errCode, code)
        }

        it(`should keep every fixed 'E_...' code of this package, taken from real failures`, async function() {
            //錯誤由本套件之函數產生(注入之fs、fetch, 不連網), 不由測試自建
            let triggers = genWsemiCodeTriggers(fdt)
            let codes = CODES.WSEMI.filter((c) => c.startsWith('E_'))
            assert.strict.deepStrictEqual(codes.length, 24)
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

    //規格(使用端回報; R-FS-RESULT-THROW-01): 原錯誤為輸入檢測之說明字串('invalid <名稱>: …')者, 拋出之Error帶reason; 訊息仍只為msg; 其他字串不帶(可能含路徑)
    describe(`reason`, function() {

        let own = (err, k) => Object.prototype.hasOwnProperty.call(err, k)

        it(`should carry the fixed text of an invalid argument, taken from real calls, and keep the message`, function() {
            for (let [r, want] of [
                [fsCreateFolder(''), 'invalid fd: must be a non-empty string'],
                [fsWriteTextAtomic('a\0b', 'x'), 'invalid fp: must not contain a NUL character'],
                [fsWriteTextAtomic('a.txt', 1), 'invalid c: must be a string'],
                [fsWriteTextAtomicCore('a.txt', 'x', {}), 'invalid opt.fs: must be an object providing lstatSync, mkdirSync, writeFileSync, renameSync, unlinkSync'],
                [{ error: 'invalid files[0].path: must be a file path' }, 'invalid files[0].path: must be a file path'],
                [{ error: 'invalid opt.fpOut-1: must be a file path' }, 'invalid opt.fpOut-1: must be a file path'],
            ]) {
                let err = thrownBy(() => chkFsResult(r, 'failed to write result'))
                assert.strict.deepStrictEqual([err.message, err.reason, own(err, 'code')], ['failed to write result', want, false])
            }
        })

        it(`should not carry any other text, an Error or another value`, function() {
            for (let e of ['can not read C:\\secret\\a.txt', 'invalid', 'invalid fp', 'invalid : x', 'invalid fp:', 'invalid fp: ', 'invalid fp:x', 'invalid C:\\secret\\a: x', 'invalid /home/u: x', 'invalid a b: x', ' invalid fp: x', 'Invalid fp: x', 'x invalid fp: y', 'invalid 1a: x', 'x\ninvalid fp: y', 1, true, { reason: 'x' }, ['invalid fp: x'], new Error('invalid fp: must be a file'), Object.assign(new Error('x'), { reason: 'invalid fp: y', code: 'EPERM' })]) {
                let err = thrownBy(() => chkFsResult({ error: e }, 'failed'))
                assert.strict.strictEqual(err.message, 'failed')
                assert.strict.strictEqual(own(err, 'reason'), false, String(e))
            }
        })

        it(`should not carry a text whose body holds a path or an address`, function() {
            for (let body of [
                'C:\\Users\\a\\key.pem', 'C:/Users/a/key.pem', '\\\\server\\share', '//server/share', '/etc/passwd', 'a folder /srv/data', '(/home/u)', './a', '../a/b', '~/x', 'secret/key', 'a/b/c.txt', 'x\\y',
                'https://user:pw@host/x', 'file:///x', '目錄/檔案.txt', `must be under "/var/lib"`, `must be '/opt/app'`, 'got=/tmp/x', 'at:/tmp/x',
            ]) {
                let err = thrownBy(() => chkFsResult({ error: `invalid fp: ${body}` }, 'failed'))
                assert.strict.strictEqual(err.message, 'failed')
                assert.strict.strictEqual(own(err, 'reason'), false, body)
            }
        })

        it(`should keep the fixed texts that only look a little like paths`, function() {
            for (let s of [
                'invalid opt.expected: must be an object with sha256 (64 hex characters) and/or size (a non-negative integer)',
                'invalid opt.names: must only have keys a, b (/ separators)',
                'invalid opt.unit: must be a number from 1 to 5, e.g. 2.5',
            ]) {
                let err = thrownBy(() => chkFsResult({ error: s }, 'failed'))
                assert.strict.strictEqual(err.reason, s)
            }
        })

        it(`should mask credentials in the body and keep the name part as it is`, function() {
            let err = thrownBy(() => chkFsResult({ error: 'invalid cookie: x; authorization: Basic zzA1x' }, 'failed'))
            assert.strict.strictEqual(err.reason, 'invalid cookie: x; authorization: ***')
            err = thrownBy(() => chkFsResult({ error: 'invalid opt.token: must be a string' }, 'failed'))
            assert.strict.strictEqual(err.reason, 'invalid opt.token: must be a string')
        })

        it(`should only look at the front of a very long text`, function() {
            let err = thrownBy(() => chkFsResult({ error: `invalid fp: ${'x'.repeat(2000)}/etc/passwd` }, 'failed'))
            assert.strict.strictEqual(err.reason, `invalid fp: ${'x'.repeat(288)}`)
            let s = `invalid fp: ${'y'.repeat(100)}${'a:'.repeat(200000)}`
            let t0 = process.hrtime.bigint()
            thrownBy(() => chkFsResult({ error: s }, 'failed'))
            assert.strict.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 2000)
        })

        it(`should judge a path only within the first 1024 characters`, function() {
            //'/x'之'x'為第1024字元者仍認得為路徑; 其後者不看(reason只取前300字元)
            let s = (n) => `invalid fp: ${'y'.repeat(n)} /x`
            let err = thrownBy(() => chkFsResult({ error: s(1009) }, 'failed'))
            assert.strict.strictEqual(own(err, 'reason'), false)
            err = thrownBy(() => chkFsResult({ error: s(1010) }, 'failed'))
            assert.strict.strictEqual(err.reason, `invalid fp: ${'y'.repeat(288)}`)
        })

        it(`should only treat a stand-alone 'and/or' as not being a path`, function() {
            let err = thrownBy(() => chkFsResult({ error: 'invalid opt.a: must be a text and/or a number' }, 'failed'))
            assert.strict.strictEqual(err.reason, 'invalid opt.a: must be a text and/or a number')
            err = thrownBy(() => chkFsResult({ error: 'invalid fp: see a/and/or' }, 'failed'))
            assert.strict.strictEqual(own(err, 'reason'), false)
            let s = 'invalid opt.op: must be one of + - * / and/or %' //除號後之'and/or'移除時須留其前之空白, 否則除號會與其後文字相接
            err = thrownBy(() => chkFsResult({ error: s }, 'failed'))
            assert.strict.strictEqual(err.reason, s)
        })

        it(`should clean control characters and cut the text to 300 characters`, function() {
            let zw = String.fromCharCode(0x200b)
            let err = thrownBy(() => chkFsResult({ error: `invalid fp: a\nb${zw}c` }, 'failed'))
            assert.strict.strictEqual(err.reason, 'invalid fp: a?b?c')
            err = thrownBy(() => chkFsResult({ error: `invalid fp: ${'x'.repeat(1000)}` }, 'failed'))
            assert.strict.strictEqual(err.reason, `invalid fp: ${'x'.repeat(288)}`)
        })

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
