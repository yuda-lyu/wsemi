import assert from 'assert/strict'
import fs from 'fs'
import util from 'util'
import fsReadJson from '../src/fsReadJson.mjs'
import fsReadJsonCore from '../src/fsReadJsonCore.mjs'


//fsReadJson、fsReadJsonCore之opt.parse: 自給之解析函數(R-FS-JSON-STATE-01規則4)
describe(`fsReadJson opt.parse`, function() {

    let fdt = './test/_tmp/fsReadJsonParse'
    let fp = `${fdt}/a.json`
    let MSG = 'invalid content: must be a text accepted by opt.parse'
    let LABEL = '[wsemi fsReadJson] can not parse json'

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //modes, 對外函數與Core之兩種模式; 各以其自身之opt呼叫, opt之鍵以描述子併入(不觸發存取器)
    let withFs = (opt, more) => Object.defineProperties({ fs, ...more }, Object.getOwnPropertyDescriptors(opt))
    let modes = {
        'fsReadJson': (f, opt) => fsReadJson(f, opt),
        'fsReadJsonCore(sync)': (f, opt) => fsReadJsonCore(f, withFs(opt)),
        'fsReadJsonCore(async)': (f, opt) => fsReadJsonCore(f, withFs(opt, { useSync: false })),
    }

    for (let [name, run] of Object.entries(modes)) {

        describe(name, function() {

            it(`should return the value given by the function, including null and falsy values`, async function() {
                fs.writeFileSync(fp, '{a:1}')
                let o = { a: 1 }
                for (let v of [o, [1], 'x', null, 0, false, '', NaN]) {
                    let r = await run(fp, { parse: () => v })
                    assert.deepEqual(Object.keys(r), ['success'])
                    assert.ok(Object.is(r.success, v), 'the value given by the function')
                }
            })

            it(`should call the function once with only the text without the leading BOM, and without a receiver`, async function() {
                for (let c of ['{a:1}', '\uFEFF{a:1}', '\uFEFF\uFEFF{a:1}', '']) {
                    fs.writeFileSync(fp, c)
                    let calls = []
                    await run(fp, {
                        parse: function(...args) {
                            calls.push({ args, self: this })
                            return 1
                        },
                    })
                    assert.deepEqual(calls, [{ args: [c.replace('\uFEFF', '')], self: undefined }])
                }
            })

            it(`should use JSON.parse when opt.parse is undefined or null`, async function() {
                for (let opt of [{}, { parse: undefined }, { parse: null }]) {
                    fs.writeFileSync(fp, '{"a":1}')
                    assert.deepEqual(await run(fp, opt), { success: { a: 1 } })
                    fs.writeFileSync(fp, '{a:1}')
                    let r = await run(fp, opt)
                    assert.equal(r.error.message, 'invalid json: must be a valid JSON text')
                    assert.deepEqual(Object.keys(r.error), []) //沒有code與位置
                    assert.equal(r.state, 'corrupt')
                    assert.ok(r.cause instanceof SyntaxError)
                }
            })

            it(`should fail as invalid without using JSON.parse when opt.parse is not a function or can not be read`, async function() {
                fs.writeFileSync(fp, '{"a":1}')
                let bad = Object.defineProperty({}, 'parse', {
                    enumerable: true,
                    get: () => {
                        throw new Error('can not read')
                    },
                })
                for (let opt of [{ parse: 'JSON5' }, { parse: '' }, { parse: 0 }, { parse: 5 }, { parse: false }, { parse: true }, { parse: {} }, { parse: [] }, bad]) {
                    assert.deepEqual(await run(fp, opt), { error: 'invalid opt.parse: must be a function', state: 'invalid' })
                }
            })

            it(`should return the fixed error with the code and the position, without cause and without the text of the file`, async function() {
                fs.writeFileSync(fp, 'secret559')
                let r = await run(fp, {
                    parse: (s) => {
                        throw Object.assign(new Error(`invalid character '${s}' at 2:8`), { lineNumber: 2, columnNumber: 8 })
                    },
                })
                assert.deepEqual(Object.keys(r), ['error', 'state'])
                assert.equal(r.state, 'corrupt')
                assert.ok(r.error instanceof SyntaxError)
                assert.equal(r.error.message, MSG)
                assert.deepEqual({ ...r.error }, { code: 'E_PARSE', lineNumber: 2, columnNumber: 8 })
                assert.equal('cause' in r, false)
                assert.equal('cause' in r.error, false)
                let s = util.inspect(r, { showHidden: true, depth: null, getters: true })
                assert.equal(s.includes('secret559'), false)
            })

            it(`should treat undefined as a failure of parsing, without a position`, async function() {
                fs.writeFileSync(fp, '')
                let r = await run(fp, { parse: () => undefined })
                assert.equal(r.state, 'corrupt')
                assert.equal(r.error.message, MSG)
                assert.deepEqual({ ...r.error }, { code: 'E_PARSE' })
            })

            it(`should not wait for a Promise, and its later failure should not be an unhandled rejection`, async function() {
                fs.writeFileSync(fp, '{"a":1}')
                let errs = []
                let onErr = (e) => errs.push(e)
                let ls = process.listeners('unhandledRejection')
                process.removeAllListeners('unhandledRejection')
                process.on('unhandledRejection', onErr)
                let nThen = 0
                try {
                    for (let parse of [
                        async () => 1,
                        async () => {
                            throw new Error('later')
                        },
                        () => ({
                            then: () => {
                                nThen++
                            },
                        }),
                    ]) {
                        assert.deepEqual(await run(fp, { parse }), { error: 'invalid opt.parse: must return the parsed value and not a Promise', state: 'invalid' })
                    }
                    await new Promise((resolve) => setImmediate(() => setImmediate(resolve)))
                }
                finally {
                    process.removeListener('unhandledRejection', onErr)
                    for (let f of ls) {
                        process.on('unhandledRejection', f)
                    }
                }
                assert.equal(errs.length, 0)
                assert.equal(nThen, 0)
            })

            it(`should not call the function when the file can not be read, and keep the failure as it is`, async function() {
                let n = 0
                let opt = {
                    parse: () => {
                        n++
                    },
                }
                let r1 = await run(`${fdt}/none.json`, opt)
                assert.deepEqual([r1.state, r1.error.code, r1.cause.code], ['missing', 'ENOENT', 'ENOENT'])
                let r2 = await run(fdt, opt)
                assert.deepEqual([r2.state, r2.error.code], ['unreadable', 'EISDIR'])
                let r3 = await run('', opt)
                assert.deepEqual(r3, { error: 'invalid fp: must be a non-empty string', state: 'invalid' })
                assert.equal(n, 0)
            })

            it(`should hand the original error only to opt.funLog, once for each failure`, async function() {
                fs.writeFileSync(fp, 'x')
                let logs = []
                let funLog = (label, safe, detail) => logs.push([label, safe, detail && detail.message])
                await run(fp, { parse: () => 1, funLog })
                assert.deepEqual(logs, [])
                await run(fp, {
                    parse: () => {
                        throw new RangeError('bad text')
                    },
                    funLog,
                })
                assert.deepEqual(logs, [[LABEL, { errType: 'RangeError' }, 'bad text']])
                logs = []
                await run(fp, { parse: () => undefined, funLog })
                assert.equal(logs.length, 1)
                assert.equal(logs[0][0], LABEL)
            })

        })

    }

    it(`should not read the file when opt.parse is invalid, in both modes`, async function() {
        let n = 0
        let fsx = {
            readFileSync: () => {
                n++
                return '1'
            },
            promises: {
                readFile: async () => {
                    n++
                    return '1'
                },
            },
        }
        fsReadJsonCore('a.json', { fs: fsx, parse: 5 })
        let pm = fsReadJsonCore('a.json', { fs: fsx, parse: 5, useSync: false })
        assert.ok(pm instanceof Promise)
        await pm
        assert.equal(n, 0)
        assert.deepEqual(fsReadJsonCore('a.json', { fs: fsx, parse: Number }), { success: 1 })
        assert.deepEqual(await fsReadJsonCore('a.json', { fs: fsx, parse: Number, useSync: false }), { success: 1 })
        assert.equal(n, 2)
    })

    it(`should ignore parse which is inherited, and opt which is not a plain object`, function() {
        fs.writeFileSync(fp, '{"a":1}')
        class Opt {
            constructor() {
                this.parse = () => 9
            }
        }
        for (let opt of [Object.create({ parse: () => 9 }), new Opt(), () => 9, [], null, 5]) {
            assert.deepEqual(fsReadJson(fp, opt), { success: { a: 1 } })
        }
    })

    it(`should read opt.parse once`, function() {
        fs.writeFileSync(fp, '5')
        let n = 0
        let opt = {
            get parse() {
                n++
                return Number
            },
        }
        assert.deepEqual(fsReadJson(fp, opt), { success: 5 })
        assert.equal(n, 1)
    })

    it(`should read opt.funLog once and not read opt.debug when opt.parse is given`, function() {
        fs.writeFileSync(fp, '5')
        let ks = []
        let opt = {
            parse: Number,
            get funLog() {
                ks.push('funLog')
                return () => {}
            },
            get debug() {
                ks.push('debug')
                return true
            },
        }
        assert.deepEqual(fsReadJson(fp, opt), { success: 5 })
        assert.deepEqual(ks, ['funLog'])
    })

    describe(`position`, function() {

        let posOf = (parse) => {
            fs.writeFileSync(fp, 'x')
            let { code, ...pos } = fsReadJson(fp, { parse }).error
            assert.equal(code, 'E_PARSE')
            return pos
        }
        let thr = (e) => () => {
            throw e
        }

        it(`should take lineNumber and columnNumber of the error only when they are positive integers`, function() {
            let t = [
                [1, 1, { lineNumber: 1, columnNumber: 1 }],
                [3, 0, { lineNumber: 3 }],
                [3, -1, { lineNumber: 3 }],
                [3, '4', { lineNumber: 3 }],
                [3, 4.5, { lineNumber: 3 }],
                [3, undefined, { lineNumber: 3 }],
                [0, 2, {}],
                [-1, 2, {}],
                [1.5, 2, {}],
                ['3', 2, {}],
                [NaN, 2, {}],
                [Infinity, 2, {}],
                [undefined, 2, {}],
            ]
            for (let [lineNumber, columnNumber, exp] of t) {
                assert.deepEqual(posOf(thr(Object.assign(new Error('x'), { lineNumber, columnNumber }))), exp)
            }
        })

        it(`should take the position at the end of the message as given by JSON.parse`, function() {
            assert.deepEqual(posOf(thr(new Error('x (line 7 column 9)'))), { lineNumber: 7, columnNumber: 9 })
            for (let s of ['x (line 7 column 9) y', 'x line 7 column 9', 'x (line 0 column 9)', `x (line ${'9'.repeat(400)} column 9)`, 'x']) {
                assert.deepEqual(posOf(thr(new Error(s))), {})
            }
            fs.writeFileSync(fp, '{\n"a": 1,\n"b" 2}')
            let m = ''
            try {
                JSON.parse('{\n"a": 1,\n"b" 2}')
            }
            catch (err) {
                m = err.message
            }
            let { lineNumber, columnNumber } = fsReadJson(fp, { parse: JSON.parse }).error
            assert.deepEqual([lineNumber, columnNumber], m.endsWith('(line 3 column 5)') ? [3, 5] : [undefined, undefined]) //舊版Node之訊息沒有行與列
        })

        it(`should give no position for a value which is not an Error or can not be read`, function() {
            let p = Proxy.revocable({}, {})
            p.revoke()
            for (let e of [null, undefined, 5, 'x (line 7 column 9)', {}, p.proxy]) {
                assert.deepEqual(posOf(thr(e)), {})
            }
        })

    })

})
