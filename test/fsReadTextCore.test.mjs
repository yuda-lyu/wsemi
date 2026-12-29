import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsReadTextCore from '../src/fsReadTextCore.mjs'
import fsReadText from '../src/fsReadText.mjs'


//fsReadTextCore之opt.useSync(R-SYNC-ASYNC-01; 預設true為原行為之同步, 須恰為false才非同步)
//  依規格〈同步與非同步模式之統一〉: S3(預設取原行為)、S4(兩模式之成功值相同)、S5(回結果物件者兩模式皆回結果物件, 非同步一律resolve)、S6(做不到即報錯, 不默默改用另一模式)
describe(`fsReadTextCore opt.useSync`, function() {

    let fdt = path.resolve('./test/_tmp/fsReadTextCore')
    let fp = (n) => path.join(fdt, n)

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fp('d'), { recursive: true })
        fs.writeFileSync(fp('a.txt'), 'abc 測試中文\r\n')
        fs.writeFileSync(fp('empty.txt'), '')
        fs.writeFileSync(fp('bom.txt'), '\uFEFFabc')
        fs.writeFileSync(fp('notUtf8.txt'), Buffer.from([0x61, 0xB4, 0xFA, 0x62])) //非UTF-8之位元組: 解碼為替代字元
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //toPlain, 結果物件轉可比對之純值(Error取名稱、訊息、錯誤碼)
    let toPlain = (r) => (r && r.error instanceof Error ? { error: [r.error.name, r.error.message, r.error.code] } : r)

    //mkFs, 只提供非同步讀取之fs(沒有readFileSync)
    let mkFs = (readFile) => ({ promises: { readFile } })

    //S3: 未給與非預期之值皆取原行為之同步, 回傳結果物件而非Promise
    let getterThrow = Object.defineProperty({ fs }, 'useSync', {
        enumerable: true,
        get() {
            throw new Error('boom')
        },
    })
    let syncs = [
        ['not given', () => ({ fs })],
        ['true', () => ({ fs, useSync: true })],
        ['undefined', () => ({ fs, useSync: undefined })],
        ['null', () => ({ fs, useSync: null })],
        [`'false'`, () => ({ fs, useSync: 'false' })],
        ['0', () => ({ fs, useSync: 0 })],
        ['new Boolean(false)', () => ({ fs, useSync: new Boolean(false) })], // eslint-disable-line no-new-wrappers
        ['a getter that throws', () => getterThrow],
    ]
    for (let [lab, mk] of syncs) {
        it(`useSync ${lab}: sync mode, returns the result object itself`, function() {
            assert.strict.deepStrictEqual(fsReadTextCore(fp('a.txt'), mk()), { success: 'abc 測試中文\r\n' })
        })
    }

    it(`useSync false inherited from a polluted prototype is not used (own properties only)`, function() {
        Object.prototype.useSync = false // eslint-disable-line no-extend-native
        try {
            assert.strict.deepStrictEqual(fsReadTextCore(fp('empty.txt'), { fs }), { success: '' })
        }
        finally {
            delete Object.prototype.useSync
        }
    })

    it(`the public fsReadText has no async mode: opt.useSync and opt.fs are ignored`, function() {
        assert.strict.deepStrictEqual(fsReadText(fp('empty.txt'), { useSync: false, fs: {} }), { success: '' })
    })

    //S4、S5: 同一輸入兩模式之結果相同(成功值、Node原生錯誤、無效路徑), 非同步為Promise且不reject
    let inputs = [
        ['a text file', () => fp('a.txt')],
        ['an empty file', () => fp('empty.txt')],
        ['a file with BOM (kept as is)', () => fp('bom.txt')],
        ['a file that is not UTF-8', () => fp('notUtf8.txt')],
        ['a missing file', () => fp('nope.txt'), 'operation failed (code ENOENT)'],
        ['a folder', () => fp('d'), 'operation failed (code EISDIR)'],
        ['an empty path', () => '', 'invalid fp: must be a non-empty string'],
        ['a path with NUL', () => 'a\0b', 'invalid fp: must not contain a NUL character'],
        ['a path that is not a string', () => 5, 'invalid fp: must be a non-empty string'],
    ]
    for (let [lab, mk, msg] of inputs) {
        it(`${lab}: the async mode resolves to the same result object as the sync mode`, async function() {
            let r1 = fsReadTextCore(mk(), { fs })
            let p = fsReadTextCore(mk(), { fs, useSync: false })
            assert.strict.ok(p instanceof Promise)
            let r2 = await p
            assert.strict.deepStrictEqual(toPlain(r2), toPlain(r1))
            assert.strict.deepStrictEqual(Object.keys(r2), [msg ? 'error' : 'success'])
            if (msg) {
                assert.strict.strictEqual(r2.error instanceof Error ? r2.error.message : r2.error, msg) //訊息不帶路徑
            }
        })
    }

    it(`the async mode calls opt.fs.promises.readFile(fp, 'utf8') once, as a method, and never touches readFileSync`, async function() {
        let calls = []
        let promises = {
            readFile(...args) {
                calls.push([this === promises, ...args])
                return Promise.resolve('x')
            },
        }
        let fsx = {
            promises,
            readFileSync() {
                calls.push('readFileSync')
                return 'y'
            },
        }
        assert.strict.deepStrictEqual(await fsReadTextCore('/a.txt', { fs: fsx, useSync: false }), { success: 'x' })
        assert.strict.deepStrictEqual(calls, [[true, '/a.txt', 'utf8']])
    })

    //S6: 該模式所需之方法缺漏即相依無效, 不改用另一模式
    let msgAsync = 'invalid opt.fs: must be an object providing promises.readFile'
    let missing = [
        ['fs not given', undefined],
        ['fs null', null],
        ['fs {}', {}],
        ['only readFileSync', { readFileSync: () => 'x' }],
        ['promises null', { promises: null }],
        ['promises without readFile', { promises: {} }],
        ['promises.readFile not a function', { promises: { readFile: 'x' } }],
        ['promises getter throws', {
            get promises() {
                throw new Error('boom')
            },
        }],
    ]
    for (let [lab, fsx] of missing) {
        it(`async mode, ${lab}: resolves { error } of an invalid opt.fs`, async function() {
            let p = fsReadTextCore('/a.txt', { fs: fsx, useSync: false })
            assert.strict.ok(p instanceof Promise)
            assert.strict.deepStrictEqual(await p, { error: msgAsync })
        })
    }

    it(`sync mode with an fs that can only read asynchronously: { error } of an invalid opt.fs, nothing is read`, function() {
        let n = 0
        let fsx = mkFs(() => {
            n++
            return Promise.resolve('x')
        })
        assert.strict.deepStrictEqual(fsReadTextCore('/a.txt', { fs: fsx }), { error: 'invalid opt.fs: must be an object providing readFileSync' })
        assert.strict.strictEqual(n, 0)
    })

    //S5: 注入之fs以任何方式失敗皆resolve結果物件, error恆為truthy
    let nativeErr = () => Object.assign(new Error(`EACCES: permission denied, open 'C:\\secret\\a.txt'`), { code: 'EACCES', path: 'C:\\secret\\a.txt' })
    let fails = [
        ['rejects with a native error', () => Promise.reject(nativeErr()), 'operation failed (code EACCES)'],
        ['throws synchronously', () => {
            throw nativeErr()
        }, 'operation failed (code EACCES)'],
        ['rejects with an error without a code (as a browser DOMException)', () => Promise.reject(new Error('The file could not be read')), 'The file could not be read'],
        ['rejects with null', () => Promise.reject(null), 'null'], // eslint-disable-line prefer-promise-reject-errors
        ['rejects with undefined', () => Promise.reject(undefined), 'undefined'], // eslint-disable-line prefer-promise-reject-errors
        ['rejects with a string', () => Promise.reject('no'), 'no'], // eslint-disable-line prefer-promise-reject-errors
    ]
    for (let [lab, f, msg] of fails) {
        it(`promises.readFile ${lab}: resolves { error }`, async function() {
            let r = await fsReadTextCore('/a.txt', { fs: mkFs(f), useSync: false })
            assert.strict.deepStrictEqual(Object.keys(r), ['error'])
            assert.strict.strictEqual(r.error instanceof Error ? r.error.message : r.error, msg)
        })
    }

    //不理會編碼參數而回傳位元組者不得當成功(呼叫端會把Uint8Array當字串用)
    for (let [lab, v] of [['a Uint8Array', new Uint8Array([97])], ['undefined', undefined], ['null', null]]) {
        it(`promises.readFile that gives ${lab} instead of a string: { error } of an invalid opt.fs`, async function() {
            let r = await fsReadTextCore('/a.txt', { fs: mkFs(async () => v), useSync: false })
            assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing promises.readFile returning a string' })
        })
    }

    //同步模式: 注入之readFileSync不理會編碼參數(或其為非同步函數)而回傳非字串者為相依無效(R-FS-DEPS-01), 不當成功回傳; 不屬讀檔失敗, 不出診斷
    let nonStrs = [
        ['a Buffer', () => Buffer.from('abc')],
        ['a Uint8Array', () => new Uint8Array([97])],
        ['undefined', () => undefined],
        ['null', () => null],
        ['a number', () => 5],
        ['a String object', () => new String('abc')], // eslint-disable-line no-new-wrappers
        ['a Promise', () => Promise.resolve('abc')],
    ]
    for (let [lab, mk] of nonStrs) {
        it(`readFileSync that gives ${lab} instead of a string: returns { error } of an invalid opt.fs`, function() {
            let logs = []
            let r = fsReadTextCore('/a.txt', { fs: { readFileSync: mk }, funLog: (...args) => logs.push(args) })
            assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing readFileSync returning a string' })
            assert.strict.deepStrictEqual(logs, [])
        })
    }

    it(`readFileSync that gives a Promise which rejects: returns { error }, the rejection is not left unhandled`, async function() {
        let unhandled = []
        let on = (err) => unhandled.push(err)
        process.on('unhandledRejection', on)
        try {
            let r = fsReadTextCore('/a.txt', { fs: { readFileSync: () => Promise.reject(new Error('late')) } })
            assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing readFileSync returning a string' })
            await new Promise((resolve) => setImmediate(() => setImmediate(resolve))) //unhandledRejection於微任務佇列清空後即發出
        }
        finally {
            process.off('unhandledRejection', on)
        }
        assert.strict.deepStrictEqual(unhandled, [])
    })

    //R-FS-DIAG-01: 診斷出口於入口取快照, 讀取進行中改寫opt不影響
    it(`the diag output of the async mode is the snapshot taken at the call`, async function() {
        let calls = []
        let opt = {
            fs: mkFs(() => Promise.reject(nativeErr())),
            useSync: false,
            funLog: (label, safe) => calls.push(['given', label, safe]),
        }
        let p = fsReadTextCore('/a.txt', opt)
        opt.funLog = () => calls.push(['changed'])
        await p
        assert.strict.deepStrictEqual(calls, [['given', '[wsemi fsReadText] can not read file', { errType: 'Error', errCode: 'EACCES' }]])
    })

    //原錯誤由結果物件之cause取得(不可列舉), 錯誤碼照樣保留; 過長之檔案以替身所拋之Node錯誤碼驗證(不建立實際大檔)
    let longs = [
        ['a file longer than the string limit', 'ERR_STRING_TOO_LONG', `Cannot create a string longer than 0x1fffffe8 characters`],
        ['a file larger than 2 GiB', 'ERR_FS_FILE_TOO_LARGE', `File size (3000000000) is greater than 2 GiB`],
        ['a file without permission', 'EACCES', `EACCES: permission denied, open 'C:\\secret\\a.txt'`],
    ]
    for (let [lab, code, msg] of longs) {
        it(`${lab}: both modes give { error } with the code ${code}, and the original error in the non-enumerable cause`, async function() {
            let e = Object.assign(new Error(msg), { code })
            let r1 = fsReadTextCore('/a.txt', {
                fs: {
                    readFileSync: () => {
                        throw e
                    },
                },
            })
            let r2 = await fsReadTextCore('/a.txt', { fs: mkFs(() => Promise.reject(e)), useSync: false })
            for (let r of [r1, r2]) {
                assert.strict.deepStrictEqual([r.error.message, r.error.code], [`operation failed (code ${code})`, code])
                assert.strict.ok(r.cause === e)
                assert.strict.deepStrictEqual([Object.keys(r), 'cause' in { ...r }], [['error'], false])
            }
        })
    }

    it(`the public fsReadText gives the cause as well; an invalid path and a success have none`, function() {
        let r = fsReadText(fp('nope.txt'))
        assert.strict.deepStrictEqual([r.error.message, r.cause.code, r.cause.path], ['operation failed (code ENOENT)', 'ENOENT', fp('nope.txt')])
        assert.strict.deepStrictEqual(['cause' in fsReadText(''), 'cause' in fsReadText(fp('a.txt'))], [false, false])
    })

})
