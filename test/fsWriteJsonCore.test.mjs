import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsWriteJson from '../src/fsWriteJson.mjs'
import fsWriteJsonCore from '../src/fsWriteJsonCore.mjs'


//fsWriteJsonCore: fsWriteJson之可注入fs版(R-FS-DEPS-01); 缺相依與無效路徑之各形態見fsDepsFailClosed、fsInvalidPath之站點表, 診斷出口見fsDiagOut
describe(`fsWriteJsonCore`, function() {

    let fdt = path.resolve('./test/_tmp/fsWriteJsonCore')
    let fp = (...n) => path.join(fdt, ...n)

    beforeEach(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //toPlain, 結果物件轉可比對之純值(Error取名稱、訊息、錯誤碼)
    let toPlain = (r) => (r && r.error instanceof Error ? { error: [r.error.name, r.error.message, r.error.code] } : r)

    let inp = { str: '測試中文', val: 123.45, arr: [1, null] }
    let loop = {}
    loop.a = loop
    let cases = [
        ['an object', inp, {}, '{"str":"測試中文","val":123.45,"arr":[1,null]}'],
        ['an array', [1, 2], {}, '[1,2]'],
        ['useFormat true', { a: 1 }, { useFormat: true }, '{\n  "a": 1\n}'],
        [`useFormat 'true' (not a boolean)`, { a: 1 }, { useFormat: 'true' }, '{"a":1}'],
    ]
    for (let [lab, v, o, exp] of cases) {
        it(`${lab}: writes the same file and returns the same result as fsWriteJson, the parent folder is created`, function() {
            assert.strict.deepStrictEqual(fsWriteJson(fp('p1', 'a.json'), v, o), { success: fp('p1', 'a.json') })
            assert.strict.deepStrictEqual(fsWriteJsonCore(fp('p2', 'a.json'), v, { fs, ...o }), { success: fp('p2', 'a.json') })
            assert.strict.strictEqual(fs.readFileSync(fp('p1', 'a.json'), 'utf8'), exp)
            assert.strict.strictEqual(fs.readFileSync(fp('p2', 'a.json'), 'utf8'), exp)
        })
    }

    let fails = [
        ['an input that is not an object or array', () => ['a.json', 5]],
        ['an empty path', () => ['', {}]],
        ['a folder path', () => ['a/', {}]],
        ['a circular input', () => [fp('a.json'), loop]],
        ['a target that is a folder', () => [fdt, {}]],
    ]
    for (let [lab, mk] of fails) {
        it(`${lab}: the same { error } as fsWriteJson, nothing is written`, function() {
            let r = toPlain(fsWriteJsonCore(...mk(), { fs }))
            assert.strict.deepStrictEqual(Object.keys(r), ['error'])
            assert.strict.deepStrictEqual(r, toPlain(fsWriteJson(...mk())))
            assert.strict.deepStrictEqual(fs.readdirSync(fdt), [])
        })
    }

    it(`an invalid fp or inp: the fixed message names the argument, without its value`, function() {
        let msgs = [
            ['', {}, 'invalid fp: must be a non-empty string'],
            [5, {}, 'invalid fp: must be a non-empty string'],
            ['a\0b', {}, 'invalid fp: must not contain a NUL character'],
            [fp('a.json'), 5, 'invalid inp: must be an object or array'],
        ]
        for (let [p, v, msg] of msgs) {
            assert.strict.deepStrictEqual(fsWriteJsonCore(p, v, { fs }), { error: msg })
            assert.strict.deepStrictEqual(fsWriteJson(p, v), { error: msg })
        }
    })

    it(`a path that is not a file path is rejected before toJSON runs and before the fs is used; a local named pipe is written`, function() {
        let calls = []
        let f = {}
        for (let k of ['statSync', 'lstatSync', 'mkdirSync', 'writeFileSync']) {
            f[k] = (...args) => {
                calls.push([k, ...args])
            }
        }
        let n = 0
        let v = {
            toJSON: () => {
                n++
                return { a: 1 }
            }
        }
        for (let p of ['a/', '\\\\srv\\pipe\\x']) {
            assert.strict.deepStrictEqual(fsWriteJsonCore(p, v, { fs: f }), { error: 'invalid fp: must be a file path' }, p)
        }
        assert.strict.deepStrictEqual([n, calls], [0, []])
        assert.strict.deepStrictEqual(fsWriteJsonCore('\\\\.\\pipe\\x', v, { fs: f }), { success: '\\\\.\\pipe\\x' })
        assert.strict.deepStrictEqual([n, calls], [1, [['writeFileSync', '\\\\.\\pipe\\x', '{"a":1}', 'utf8']]])
    })

    it(`writes through the injected fs and derives the parent folder with the optional opt.path`, function() {
        let calls = []
        let noent = () => {
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        }
        let fsx = {
            statSync: noent,
            lstatSync: noent,
            mkdirSync: (fd) => calls.push(['mkdirSync', fd]),
            writeFileSync: (...args) => calls.push(['writeFileSync', ...args]),
        }
        assert.strict.deepStrictEqual(fsWriteJsonCore('/x/a.json', { a: 1 }, { fs: fsx, path: { sep: '/', dirname: () => '/given' } }), { success: '/x/a.json' })
        assert.strict.deepStrictEqual(calls, [['mkdirSync', '/given'], ['writeFileSync', '/x/a.json', '{"a":1}', 'utf8']])
    })

    //相依無效先於序列化: 不得先執行使用端之toJSON
    it(`an invalid opt.fs is reported before the input is serialized`, function() {
        let n = 0
        let v = {
            toJSON() {
                n++
                return {}
            },
        }
        let r = fsWriteJsonCore(fp('a.json'), v, { fs: { writeFileSync: fs.writeFileSync } })
        assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync' })
        assert.strict.strictEqual(n, 0)
    })

    //序列化時拋出之Node原生錯誤: 淨化為固定詞彙, 原錯誤附於不列舉之cause(同fsResultCause之規格, 該檔只驗寫檔失敗者)
    it(`a native error thrown while serializing: the fixed message with the original as the non-enumerable cause, as fsWriteJson`, function() {
        let e = Object.assign(new Error(`EACCES: permission denied, open 'x'`), { code: 'EACCES' })
        let v = {
            toJSON() {
                throw e
            },
        }
        for (let r of [fsWriteJson(fp('a.json'), v), fsWriteJsonCore(fp('a.json'), v, { fs })]) {
            assert.strict.deepStrictEqual(toPlain(r), { error: ['Error', 'operation failed (code EACCES)', 'EACCES'] })
            assert.strict.deepStrictEqual(Object.keys(r), ['error'])
            assert.strict.ok(r.cause === e)
        }
        assert.strict.deepStrictEqual(fs.readdirSync(fdt), [])
    })

    //序列化結果不是字串者(JSON.stringify對頂層之undefined與函數回傳undefined): 於建立資料夾與寫檔之前回報, 兩支同
    for (let [lab, v] of [['undefined', undefined], ['a function', () => 1], ['a symbol', Symbol('a')]]) {
        it(`toJSON that gives ${lab}: { error } from fsWriteJson and fsWriteJsonCore, no folder is created`, function() {
            for (let useFormat of [false, true]) {
                let exp = { error: 'invalid inp: must be serializable to JSON' }
                let logs = []
                let funLog = (...args) => logs.push(args)
                assert.strict.deepStrictEqual(fsWriteJson(fp('p', 'a.json'), { toJSON: () => v }, { useFormat, funLog }), exp)
                assert.strict.deepStrictEqual(fsWriteJsonCore(fp('p', 'a.json'), { toJSON: () => v }, { fs, useFormat, funLog }), exp)
                assert.strict.deepStrictEqual(logs, [])
            }
            assert.strict.deepStrictEqual(fs.readdirSync(fdt), [])
        })
    }

    it(`toJSON that gives null or a string is written as is`, function() {
        for (let [v, exp] of [[null, 'null'], ['', '""']]) {
            for (let f of [(o) => fsWriteJson(fp('a.json'), { toJSON: () => v }, o), (o) => fsWriteJsonCore(fp('a.json'), { toJSON: () => v }, { fs, ...o })]) {
                assert.strict.deepStrictEqual(f({}), { success: fp('a.json') })
                assert.strict.strictEqual(fs.readFileSync(fp('a.json'), 'utf8'), exp)
            }
        }
    })

    //opt.useFormat於Core與相依同一次判定(R-FS-RESULT-01規則7之例外): 只讀自有屬性, 讀取拋錯取預設false
    let e = new Error('boom')
    let bad = () => Object.defineProperty({ fs }, 'useFormat', {
        enumerable: true,
        get() {
            throw e
        },
    })
    it(`useFormat getter that throws: fsWriteJsonCore uses the default, fsWriteJson gives { error } as before`, function() {
        assert.strict.deepStrictEqual(fsWriteJsonCore(fp('a.json'), { a: 1 }, bad()), { success: fp('a.json') })
        assert.strict.strictEqual(fs.readFileSync(fp('a.json'), 'utf8'), '{"a":1}')
        let r = fsWriteJson(fp('b.json'), { a: 1 }, bad())
        assert.strict.deepStrictEqual(Object.keys(r), ['error'])
        assert.strict.ok(r.error === e)
        assert.strict.deepStrictEqual(fs.readdirSync(fdt), ['a.json'])
    })

    it(`useFormat true from a polluted Object.prototype is not used by fsWriteJsonCore`, function() {
        let r
        Object.prototype.useFormat = true // eslint-disable-line no-extend-native
        try {
            r = fsWriteJsonCore(fp('a.json'), { a: 1 }, { fs })
        }
        finally {
            delete Object.prototype.useFormat
        }
        assert.strict.deepStrictEqual(r, { success: fp('a.json') })
        assert.strict.strictEqual(fs.readFileSync(fp('a.json'), 'utf8'), '{"a":1}')
    })

    it(`fsWriteJsonCore reads fs, path, useFormat, logDetail and funLog once each, in this order`, function() {
        let ks = []
        let opt = new Proxy({ fs, path, useFormat: true, logDetail: false, funLog: () => {} }, {
            get(o, k, r) {
                ks.push(k)
                return Reflect.get(o, k, r)
            },
        })
        assert.strict.deepStrictEqual(fsWriteJsonCore(fp('a.json'), { a: 1 }, opt), { success: fp('a.json') })
        assert.strict.deepStrictEqual(ks.filter((k) => typeof k === 'string'), ['fs', 'path', 'useFormat', 'logDetail', 'funLog'])
        assert.strict.strictEqual(fs.readFileSync(fp('a.json'), 'utf8'), '{\n  "a": 1\n}')
    })

    it(`the public fsWriteJson ignores opt.fs and opt.path`, function() {
        assert.strict.deepStrictEqual(fsWriteJson(fp('b.json'), [1], { fs: {}, path: { dirname: () => fp('no') } }), { success: fp('b.json') })
        assert.strict.deepStrictEqual(fs.readdirSync(fdt), ['b.json'])
    })

    it(`is exported by the index next to fsWriteJson`, function() {
        let ls = fs.readFileSync('./src/index.mjs', 'utf8').split(/\r?\n/)
        let i = ls.indexOf(`export { default as fsWriteJson } from './fsWriteJson.mjs'`)
        assert.strict.ok(i >= 0)
        assert.strict.strictEqual(ls[i + 1], `export { default as fsWriteJsonCore } from './fsWriteJsonCore.mjs'`)
    })

})
