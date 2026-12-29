import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsReadJson from '../src/fsReadJson.mjs'
import fsReadJsonCore from '../src/fsReadJsonCore.mjs'


//fsReadJsonCore: fsReadJson之可注入fs版(R-FS-DEPS-01), opt.useSync為false時非同步讀取(R-SYNC-ASYNC-01); 缺相依與無效路徑之各形態見fsDepsFailClosed、fsInvalidPath之站點表, 診斷出口見fsDiagOut
describe(`fsReadJsonCore`, function() {

    let fdt = path.resolve('./test/_tmp/fsReadJsonCore')
    let fp = (n) => path.join(fdt, n)

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
        fs.writeFileSync(fp('obj.json'), '{"str":"測試中文","val":123.45,"arr":[1,null]}')
        fs.writeFileSync(fp('arr.json'), '[1,2]')
        fs.writeFileSync(fp('bom.json'), '\uFEFF{"a":1}')
        fs.writeFileSync(fp('bom2.json'), '\uFEFF\uFEFF{"a":1}')
        fs.writeFileSync(fp('bad.json'), '{"secret": tru}')
        fs.writeFileSync(fp('empty.json'), '')
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //toPlain, 結果物件轉可比對之純值(Error取名稱、訊息、錯誤碼)
    let toPlain = (r) => (r && r.error instanceof Error ? { ...r, error: [r.error.name, r.error.message, r.error.code] } : r)

    let msgJson = 'invalid json: must be a valid JSON text'
    let cases = [
        ['obj.json', { success: { str: '測試中文', val: 123.45, arr: [1, null] } }],
        ['arr.json', { success: [1, 2] }],
        ['bom.json', { success: { a: 1 } }], //檔首之BOM移除恰一個
        ['bom2.json', { error: ['SyntaxError', msgJson, undefined], state: 'corrupt' }],
        ['bad.json', { error: ['SyntaxError', msgJson, undefined], state: 'corrupt' }], //固定訊息, 不帶檔案內容
        ['empty.json', { error: ['SyntaxError', msgJson, undefined], state: 'corrupt' }],
        ['nope.json', { error: ['Error', 'operation failed (code ENOENT)', 'ENOENT'], state: 'missing' }],
        ['nope/x.json', { error: ['Error', 'operation failed (code ENOENT)', 'ENOENT'], state: 'missing' }], //上層不存在
    ]
    for (let [n, exp] of cases) {
        it(`${n}: fsReadJson, the sync mode and the async mode give the same result object`, async function() {
            assert.strict.deepStrictEqual(toPlain(fsReadJson(fp(n))), exp)
            assert.strict.deepStrictEqual(toPlain(fsReadJsonCore(fp(n), { fs })), exp)
            let p = fsReadJsonCore(fp(n), { fs, useSync: false })
            assert.strict.ok(p instanceof Promise)
            assert.strict.deepStrictEqual(toPlain(await p), exp)
        })
    }

    //第1627項: 失敗之種類; 讀設定檔、狀態檔者只有'missing'可當成沒有資料(其餘用預設值會於下一次存檔覆寫原檔)
    it(`state follows the error code of the read: ENOENT and ENOTDIR are missing, every other code, no code and an unreadable code are unreadable; error is unchanged`, async function() {
        let codes = [['ENOENT', 'missing'], ['ENOTDIR', 'missing'], ['EISDIR', 'unreadable'], ['EACCES', 'unreadable'], ['EPERM', 'unreadable'], ['EBUSY', 'unreadable'], ['EMFILE', 'unreadable'], ['EIO', 'unreadable'], ['ENAMETOOLONG', 'unreadable'], [undefined, 'unreadable']]
        for (let [code, state] of codes) {
            let fail = () => {
                throw Object.assign(new Error('x'), code === undefined ? {} : { code })
            }
            let fsx = { readFileSync: fail, promises: { readFile: async () => fail() } }
            let msg = code === undefined ? 'x' : `operation failed (code ${code})`
            for (let r of [fsReadJsonCore('/a.json', { fs: fsx }), await fsReadJsonCore('/a.json', { fs: fsx, useSync: false })]) {
                assert.strict.deepStrictEqual([r.error.message, r.error.code, r.state, Object.keys(r)], [msg, code, state, ['error', 'state']], String(code))
            }
        }
        let e = new Error('x')
        Object.defineProperty(e, 'code', {
            get() {
                throw new Error('can not read')
            },
        })
        let r = fsReadJsonCore('/a.json', {
            fs: {
                readFileSync: () => {
                    throw e
                },
            },
        })
        assert.strict.deepStrictEqual([r.success, r.state], [undefined, 'unreadable'])
    })

    it(`state on the real file system: a folder is unreadable, a file used as the parent folder is missing, an invalid path is invalid; a success has no state`, async function() {
        fs.mkdirSync(fp('sub'), { recursive: true })
        for (let run of [(p) => fsReadJson(p), (p) => fsReadJsonCore(p, { fs }), (p) => fsReadJsonCore(p, { fs, useSync: false })]) {
            assert.strict.deepStrictEqual((await run(fp('sub'))).state, 'unreadable')
            assert.strict.deepStrictEqual((await run(fp('obj.json/x.json'))).state, 'missing')
            //路徑本身無效(非字串、空字串、含NUL): 重試無用, 與被占用、無權限等暫時讀不到者('unreadable')分開(使用端回報)
            for (let v of [undefined, null, '', 1, {}, [], ['a.json']]) {
                assert.strict.deepStrictEqual(await run(v), { error: 'invalid fp: must be a non-empty string', state: 'invalid' })
            }
            assert.strict.deepStrictEqual(await run('a\0b'), { error: 'invalid fp: must not contain a NUL character', state: 'invalid' })
            assert.strict.deepStrictEqual(Object.keys(await run(fp('obj.json'))), ['success'])
        }
    })

    it(`state is invalid when opt.fs is missing or lacks the reading method, in both modes, so a mistake of the caller is not taken for a file in use`, async function() {
        let S = 'invalid opt.fs: must be an object providing readFileSync'
        let A = 'invalid opt.fs: must be an object providing promises.readFile'
        for (let opt of [{}, undefined, null, { fs: null }, { fs: {} }, Object.create({ fs })]) {
            assert.strict.deepStrictEqual(fsReadJsonCore(fp('obj.json'), opt), { error: S, state: 'invalid' })
        }
        for (let opt of [{ useSync: false }, { fs: {}, useSync: false }]) {
            assert.strict.deepStrictEqual(await fsReadJsonCore(fp('obj.json'), opt), { error: A, state: 'invalid' })
        }
        //注入之fs拋出同文字之字串者為讀檔失敗, 不以訊息文字分辨
        let r = fsReadJsonCore(fp('obj.json'), {
            fs: {
                readFileSync: () => {
                    throw S // eslint-disable-line no-throw-literal
                }
            }
        })
        assert.strict.deepStrictEqual(r, { error: S, state: 'unreadable' })
    })

    it(`a failure carries the original error in the non-enumerable cause (read failure and JSON syntax); no cause for an invalid argument or a success`, async function() {
        let e = Object.assign(new Error('EBUSY: resource busy or locked, open C:/x/a.json'), { code: 'EBUSY', path: 'C:/x/a.json' })
        let fail = () => {
            throw e
        }
        let fsx = { readFileSync: fail, promises: { readFile: async () => fail() } }
        for (let r of [fsReadJsonCore('/a.json', { fs: fsx }), await fsReadJsonCore('/a.json', { fs: fsx, useSync: false })]) {
            assert.strict.ok(r.cause === e)
            assert.strict.deepStrictEqual(Object.keys(r), ['error', 'state'])
            assert.strict.deepStrictEqual(JSON.stringify(r).includes('C:/x'), false)
            assert.strict.deepStrictEqual([r.error.message, r.state], ['operation failed (code EBUSY)', 'unreadable'])
        }
        let bad = fsReadJsonCore('/a.json', { fs: { readFileSync: () => '{"k": secret' } })
        assert.strict.ok(bad.cause instanceof SyntaxError)
        assert.strict.deepStrictEqual([bad.error.message, bad.state, Object.keys(bad)], ['invalid json: must be a valid JSON text', 'corrupt', ['error', 'state']])
        assert.strict.notDeepStrictEqual(bad.cause.message, bad.error.message)
        //兩種失敗之cause其屬性形式相同: 不可列舉, 可改寫, 可刪除(同Error之cause)
        for (let r of [fsReadJsonCore('/a.json', { fs: fsx }), bad]) {
            let { enumerable, writable, configurable } = Object.getOwnPropertyDescriptor(r, 'cause')
            assert.strict.deepStrictEqual({ enumerable, writable, configurable }, { enumerable: false, writable: true, configurable: true })
        }
        for (let r of [fsReadJsonCore('', { fs }), fsReadJsonCore('/a.json', {}), fsReadJson(fp('obj.json'))]) {
            assert.strict.deepStrictEqual('cause' in r, false)
        }
        assert.strict.deepStrictEqual(fsReadJson(fp('nope.json')).cause.code, 'ENOENT')
    })

    it(`reads through the injected fs only: readFileSync in the sync mode, promises.readFile in the async mode`, async function() {
        let calls = []
        let fsx = {
            readFileSync: (...args) => {
                calls.push(['readFileSync', ...args])
                return '{"m":"sync"}'
            },
            promises: {
                readFile: async (...args) => {
                    calls.push(['readFile', ...args])
                    return '{"m":"async"}'
                },
            },
        }
        assert.strict.deepStrictEqual(fsReadJsonCore('/a.json', { fs: fsx }), { success: { m: 'sync' } })
        assert.strict.deepStrictEqual(await fsReadJsonCore('/a.json', { fs: fsx, useSync: false }), { success: { m: 'async' } })
        assert.strict.deepStrictEqual(calls, [['readFileSync', '/a.json', 'utf8'], ['readFile', '/a.json', 'utf8']])
    })

    //未給與非預期之useSync取原行為之同步(S3)
    for (let v of [undefined, null, 'false', 0, true]) {
        it(`useSync ${JSON.stringify(v)}: sync mode`, function() {
            assert.strict.deepStrictEqual(fsReadJsonCore(fp('arr.json'), { fs, useSync: v }), { success: [1, 2] })
        })
    }

    it(`the public fsReadJson has no async mode: opt.useSync and opt.fs are ignored`, function() {
        assert.strict.deepStrictEqual(fsReadJson(fp('arr.json'), { useSync: false, fs: {} }), { success: [1, 2] })
    })

    //同步模式: 注入之readFileSync不理會編碼參數而回傳非字串者為相依無效, 回結果物件而不拋錯(R-FS-RESULT-01規則7), 與非同步模式一致; 不屬讀檔失敗, 不出診斷
    let nonStrs = [
        ['a Uint8Array', () => new Uint8Array([91, 93])],
        ['a Buffer', () => Buffer.from('[]')],
        ['a Promise', () => Promise.resolve('[]')],
        ['undefined', () => undefined],
        ['null', () => null],
        ['a number', () => 5],
        ['an array', () => [91, 93]],
        ['a String object', () => new String('[]')], // eslint-disable-line no-new-wrappers
    ]
    for (let [lab, mk] of nonStrs) {
        it(`readFileSync that gives ${lab} instead of a string: returns { error }, does not throw`, function() {
            let logs = []
            let r = fsReadJsonCore('/a.json', { fs: { readFileSync: mk }, funLog: (...args) => logs.push(args) })
            assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing readFileSync returning a string', state: 'invalid' })
            assert.strict.deepStrictEqual(logs, [])
        })
        if (lab !== 'a Promise') {
            it(`promises.readFile that gives ${lab} instead of a string: resolves { error }, does not reject`, async function() {
                let logs = []
                let r = await fsReadJsonCore('/a.json', { fs: { promises: { readFile: async () => mk() } }, useSync: false, funLog: (...args) => logs.push(args) })
                assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing promises.readFile returning a string', state: 'invalid' })
                assert.strict.deepStrictEqual(logs, [])
            })
        }
    }

    it(`is exported by the index next to fsReadJson`, function() {
        let ls = fs.readFileSync('./src/index.mjs', 'utf8').split(/\r?\n/)
        let i = ls.indexOf(`export { default as fsReadJson } from './fsReadJson.mjs'`)
        assert.strict.ok(i >= 0)
        assert.strict.strictEqual(ls[i + 1], `export { default as fsReadJsonCore } from './fsReadJsonCore.mjs'`)
    })

})
