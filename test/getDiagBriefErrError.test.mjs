import assert from 'assert'
import fs from 'fs'
import getDiagBriefErr from '../src/getDiagBriefErr.mjs'
import { CODES } from '../src/_diagCodes.mjs'
import { OP_FAILED, opFailedMsg, opFailedErr } from '../src/_opFailed.mjs'
import fsErrMsg, { fsErrSan, fsErrMsgNet, fsErrCause } from '../src/_fsErrMsg.mjs'


//getDiagBriefErr之opt.format為'error'(排程第1184項③, 規則見sgud/rule/rulebook_diag_ext.md之R-DIAG-01規則27):
//  回傳每次新建之固定說明Error: 代碼在允許集合內(SYS、NODE、WSEMI與opt.codes, opt.nested)者message為'operation failed (code X)'並帶自有code, 否則'operation failed'且無code;
//  不含原錯誤之訊息、堆疊、cause; 詞彙與_fsErrMsg之fsErrCause共用_opFailed(單一來源)


let mk = (msg, code) => Object.assign(new Error(msg), { code })
let fe = (e, o) => getDiagBriefErr(e, { format: 'error', ...o })


describe(`getDiagBriefErr format error`, function() {

    it(`should return a new Error with 'operation failed (code X)' and an own code for an allowed code (SYS, NODE, declared sets, integers, nested)`, function() {
        //規則27: 代碼在允許集合內(同object/text格式之判定)者帶code
        let cases = [
            [mk('connect failed 10.0.0.5:5432', 'ECONNREFUSED'), {}, 'ECONNREFUSED'],
            [mk('bad url http://u:p@h/', 'ERR_INVALID_URL'), {}, 'ERR_INVALID_URL'],
            [mk('und', 'UND_ERR_SOCKET'), {}, 'UND_ERR_SOCKET'],
            [mk('dup key (id)=(alice)', '23505'), { codes: ['sqlstate'] }, '23505'],
            [mk('locked', 'SQLITE_BUSY'), { codes: ['sqlite'] }, 'SQLITE_BUSY'],
            [mk('mongo', 11000), { codes: ['mongoServer'] }, 11000],
            [mk('mssql', 2627), { codes: ['mssql'] }, 2627],
            [Object.assign(new TypeError('fetch failed'), { cause: mk('c', 'ENOTFOUND') }), { nested: ['cause'] }, 'ENOTFOUND'],
            [Object.assign(new Error('x'), { original: mk('o', 'SQLITE_CONSTRAINT') }), { codes: ['sqlite'], nested: ['original', 'parent'] }, 'SQLITE_CONSTRAINT'],
            [{ code: 'ENOENT' }, {}, 'ENOENT'], //非Error物件之code依集合(同object格式)
        ]
        for (let [e, o, code] of cases) {
            let r = fe(e, o)
            assert.ok(r instanceof Error, 'is Error')
            assert.strict.deepStrictEqual(r.message, `operation failed (code ${code})`)
            assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptor(r, 'code'), { value: code, writable: true, enumerable: true, configurable: true }) //自有資料屬性, 同值同型別
            assert.strict.deepStrictEqual(getDiagBriefErr(e, { ...o }).errCode, code) //與object格式之errCode一致
        }
    })

    it(`should return 'operation failed' without a code when the code is not allowed or absent`, function() {
        //規則27: 不在允許集合(含未宣告之集合、含路徑之code、自編code、整數未明列)者無code
        let cases = [
            [mk('dup', '23505'), {}],
            [mk('x', 'EFOO'), {}],
            [mk('x', 'C:\\secret\\x.node'), {}],
            [mk('x', 'alice@example.com'), {}],
            [mk('x', 'E_ARG'), {}, 'E_ARG'], //本套件之固定代碼(WSEMI)在允許集合內
            [mk('x', 'E_MY_NAME'), {}], //使用端自訂之E_*不收
            [mk('x', 12345), {}],
            [mk('x', 2627), { codes: ['mongoServer'] }],
            [mk('x', 'ENOENT'), { codes: ['nope', 'toString'] }, 'ENOENT'], //集合名不存在不影響SYS(此列有code)
            [new Error('no code'), {}],
            [Object.assign(new Error('x'), {
                code: {
                    toString() {
                        return 'ENOENT'
                    }
                }
            }), {}],
            [{ code: 'alice' }, {}],
            ['plain string', {}],
            [null, {}],
            [undefined, {}],
            [42, {}],
            [() => 1, {}],
            [Symbol('s'), {}],
            [BigInt(1), {}],
        ]
        for (let [e, o, has] of cases) {
            let r = fe(e, o)
            assert.ok(r instanceof Error)
            if (has === undefined) {
                assert.strict.deepStrictEqual(r.message, 'operation failed')
                assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(r, 'code'), false)
            }
            else {
                assert.strict.deepStrictEqual(r.message, `operation failed (code ${has})`)
            }
        }
    })

    it(`should not carry the original message, stack, cause or any other property of the input`, function() {
        //規則27: 不含原訊息(路徑、網址、帳密)、堆疊、cause與其他屬性
        let secret = 'pw-S3cr3t-9981'
        let e = mk(`connect to postgres://alice:${secret}@10.1.2.3/db failed at C:\\app\\x.js`, 'ECONNREFUSED')
        e.cause = new Error(`inner ${secret}`)
        e.path = `C:\\data\\${secret}.txt`
        e.syscall = 'connect'
        e.extra = { token: secret }
        let r = fe(e)
        let seen = [r.message, r.stack, JSON.stringify(Object.getOwnPropertyNames(r)), String(r)]
        for (let t of seen) {
            assert.ok(!t.includes(secret) && !t.includes('alice') && !t.includes('10.1.2.3') && !t.includes('C:\\app'), t)
        }
        assert.strict.deepStrictEqual(Object.getOwnPropertyNames(r).sort(), ['code', 'message', 'stack'])
        assert.strict.deepStrictEqual(r.cause, undefined)
        assert.ok(r !== e)
    })

    it(`should build a new Error on every call (never the input, never shared)`, function() {
        let e = mk('x', 'ENOENT')
        let a = fe(e)
        let b = fe(e)
        assert.ok(a !== b && a !== e && b !== e)
        a.message = 'changed'
        a.extra = 1
        assert.strict.deepStrictEqual([fe(e).message, Object.prototype.hasOwnProperty.call(fe(e), 'extra')], ['operation failed (code ENOENT)', false])
        let n1 = fe(null)
        let n2 = fe(null)
        assert.ok(n1 !== n2)
    })

    it(`should never throw and not run user code for hostile inputs (Proxy, revoked Proxy, accessors, poisoned prototypes)`, function() {
        let hits = 0
        let rev = Proxy.revocable(mk('x', 'ENOENT'), {})
        rev.revoke()
        let acc = Object.defineProperty(new Error('x'), 'code', {
            get() {
                hits++; return 'ENOENT'
            },
            enumerable: true
        })
        let poisoned = Object.create({
            get code() {
                hits++; return 'ENOENT'
            }
        })
        let px = new Proxy(mk('x', 'ENOENT'), {
            get() {
                hits++; return 'ENOENT'
            },
            getOwnPropertyDescriptor() {
                hits++; return undefined
            }
        })
        let thrower = Object.defineProperty({}, 'code', {
            get() {
                throw new Error('boom')
            },
            enumerable: true
        })
        for (let e of [rev.proxy, acc, poisoned, px, thrower]) {
            let r = fe(e)
            assert.ok(r instanceof Error)
            assert.strict.deepStrictEqual(r.message, 'operation failed')
        }
        assert.strict.deepStrictEqual(hits, 0)
        //opt為敵意物件: 視為未給(依object格式之既有慣例), 不拋錯
        for (let o of [null, 'x', 5, new Proxy({ format: 'error' }, {}), rev.proxy]) {
            assert.doesNotThrow(() => getDiagBriefErr(mk('x', 'ENOENT'), o))
        }
    })

    it(`should keep the own code (and not throw) when Object.prototype or Error.prototype carries a read-only code or a throwing setter`, function() {
        //規則27(原型污染): 原型鏈上有唯讀之code或會拋錯之setter時, 以指派寫入自有code會拋錯(嚴格模式)或落空; opFailedErr以defineProperty定義, 不受影響
        let e = mk('x', 'ECONNREFUSED')
        let rs = []
        let errs = []
        for (let proto of [Object.prototype, Error.prototype]) {
            for (let desc of [{ value: 'POLLUTED', writable: false, configurable: true }, {
                set() {
                    throw new Error('setter')
                },
                configurable: true
            }]) {
                Object.defineProperty(proto, 'code', desc)
                try {
                    rs.push([fe(e), opFailedErr('EPERM')])
                }
                catch (err) {
                    errs.push(String(err && err.message))
                }
                finally {
                    delete proto.code
                }
            }
        }
        assert.strict.deepStrictEqual(errs, [])
        // eslint-disable-next-line no-useless-call
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(Object.prototype, 'code') || Object.prototype.hasOwnProperty.call(Error.prototype, 'code'), false) //已還原
        assert.strict.deepStrictEqual(rs.length, 4)
        for (let [a, b] of rs) {
            assert.strict.deepStrictEqual([a.message, Object.getOwnPropertyDescriptor(a, 'code')], ['operation failed (code ECONNREFUSED)', { value: 'ECONNREFUSED', writable: true, enumerable: true, configurable: true }])
            assert.strict.deepStrictEqual([b.message, Object.getOwnPropertyDescriptor(b, 'code')], ['operation failed (code EPERM)', { value: 'EPERM', writable: true, enumerable: true, configurable: true }])
        }
    })

    it(`should not take a code from Object.prototype.errCode (own errCode only) in the error and text formats, and not run a throwing getter there`, function() {
        //ws1215d外審F4: 摘要物件於無代碼時不含errCode鍵, 'error'與'text'格式轉換時以自有判定, 不經原型鏈取到Object.prototype.errCode(自編代碼不在允許集合, 不得輸出; 存取器不得執行)
        let ran = 0
        let outs = []
        let noCode = [new Error('input'), mk('x', 'EFOO'), { x: 1 }, 'str', null]
        let getter = function() {
            ran++
            throw new Error('prototype getter')
        }
        let descs = [
            { value: 'not-an-allowed-code', configurable: true, writable: true },
            { get: getter, configurable: true },
        ]
        for (let desc of descs) {
            Object.defineProperty(Object.prototype, 'errCode', desc) // eslint-disable-line no-extend-native -- 外審F4: 以原型污染驗只讀自有errCode, finally內刪除
            try {
                for (let e of noCode) {
                    let r = fe(e)
                    let t = getDiagBriefErr(e, { format: 'text' })
                    outs.push([r.message, Object.hasOwn(r, 'code'), t])
                }
            }
            finally {
                delete Object.prototype.errCode
            }
        }
        assert.strictEqual(ran, 0)
        assert.strict.deepStrictEqual(Object.hasOwn(Object.prototype, 'errCode'), false) //已還原
        for (let [msg, hasCode, text] of outs) {
            assert.strictEqual(msg, 'operation failed')
            assert.strictEqual(hasCode, false)
            assert.ok(!text.includes('not-an-allowed-code'), text)
        }
        assert.strict.deepStrictEqual(outs.map((x) => x[2]), ['(Error)', '(Error)', '(object)', '(string)', '(null)', '(Error)', '(Error)', '(object)', '(string)', '(null)'])
        //前提(對照): 有自有之允許代碼者仍帶出
        assert.strictEqual(fe(mk('x', 'ENOENT')).message, 'operation failed (code ENOENT)')
        assert.strictEqual(getDiagBriefErr(mk('x', 'ENOENT'), { format: 'text' }), '(Error ENOENT)')
    })

    it(`should read format only as an own data property equal to 'error' and keep text/object unchanged`, function() {
        //規則27: format之讀法同'text'(自有資料屬性、恰為'error'); text與object格式不變
        let e = mk('no such file /home/u/secret.txt', 'ENOENT')
        let n = 0
        let acc = {}
        Object.defineProperty(acc, 'format', {
            get: () => {
                n++; return 'error'
            },
            enumerable: true
        })
        for (let o of [undefined, null, {}, { format: 'ERROR' }, { format: 'Error' }, { format: 'error ' }, { format: ' error' }, { format: true }, { format: ['error'] }, { format: 'object' }, acc, Object.create({ format: 'error' }), new Proxy({ format: 'error' }, {}), 'error']) {
            assert.strict.deepStrictEqual(getDiagBriefErr(e, o), { errType: 'Error', errCode: 'ENOENT' }, String(o))
        }
        assert.strict.deepStrictEqual(n, 0)
        assert.strict.deepStrictEqual(getDiagBriefErr(e, { format: 'text' }), '(Error ENOENT)')
        assert.ok(getDiagBriefErr(e, { format: 'error' }) instanceof Error)
    })

    it(`should share the wording with the fs error helpers (single source _opFailed): same message for every code of SYS, NODE, HTTP and ZLIB, and for TIMEOUT`, function() {
        //規則27: 與_fsErrMsg之fsErrCause、fsErrSan、fsErrMsg、fsErrMsgNet之訊息逐字相同(全部SYS、NODE、HTTP、ZLIB代碼與TIMEOUT; 本套件之E_*見下一案)
        let n = 0
        for (let c of [...CODES.SYS, ...CODES.NODE, ...CODES.HTTP, ...CODES.ZLIB, ...CODES.WSEMI.filter((c) => !c.startsWith('E_'))]) {
            let e = mk('whatever C:\\p\\q', c)
            let r = fe(e)
            assert.strict.deepStrictEqual(r.message, fsErrCause(e).message, c)
            assert.strict.deepStrictEqual(r.message, fsErrSan(e).message, c)
            assert.strict.deepStrictEqual(r.message, fsErrMsg(e), c)
            assert.strict.deepStrictEqual(r.message, fsErrMsgNet(e), c)
            assert.strict.deepStrictEqual(r.message, opFailedMsg(c), c)
            assert.strict.deepStrictEqual(r.code, fsErrCause(e).code, c)
            n++
        }
        assert.ok(n > 100, `codes: ${n}`)
        assert.strict.deepStrictEqual(OP_FAILED, 'operation failed')
        assert.strict.deepStrictEqual(opFailedMsg(undefined), 'operation failed')
        assert.strict.deepStrictEqual(opFailedMsg(null), 'operation failed')
        assert.strict.deepStrictEqual(opFailedMsg(0), 'operation failed (code 0)')
        let o = opFailedErr('EPERM')
        assert.strict.deepStrictEqual([o.message, o.code, Object.getOwnPropertyNames(o).sort()], ['operation failed (code EPERM)', 'EPERM', ['code', 'message', 'stack']])
        let p = opFailedErr(undefined)
        assert.strict.deepStrictEqual([p.message, Object.prototype.hasOwnProperty.call(p, 'code')], ['operation failed', false])
    })

    it(`should build 'operation failed (code E_...)' for the fixed codes of this package, while the fs error helpers keep the message of such errors`, function() {
        //規則27: 本套件之固定代碼在允許集合內; fs系之錯誤轉換(fsErrCode)不認E_*, 本套件自建錯誤之訊息(固定詞彙)不被改寫為operation failed
        let cs = CODES.WSEMI.filter((c) => c.startsWith('E_'))
        assert.strict.deepStrictEqual(cs.length, 30)
        for (let c of cs) {
            let e = mk(`fixed words of ${c}`, c)
            let r = fe(e)
            assert.strict.deepStrictEqual([r.message, r.code], [`operation failed (code ${c})`, c])
            assert.strict.deepStrictEqual(fsErrSan(e) === e, true, c)
            assert.strict.deepStrictEqual([fsErrMsg(e), fsErrMsgNet(e)], [`Error: fixed words of ${c}`, `Error: fixed words of ${c}`], c)
        }
    })

    it(`should keep the fs helpers' messages unchanged (fsErrMsg, fsErrSan, fsErrMsgNet, fsErrCause)`, function() {
        //規則27: _fsErrMsg改以_opFailed組詞彙, 訊息與形狀不變(fs訊息不得變)
        let e = mk('open C:\\x\\y.txt', 'ENOENT')
        assert.strict.deepStrictEqual(fsErrMsg(e), 'operation failed (code ENOENT)')
        assert.strict.deepStrictEqual(fsErrMsgNet(e), 'operation failed (code ENOENT)')
        let s = fsErrSan(e)
        assert.strict.deepStrictEqual([s instanceof Error, s.message, s.code, Object.getOwnPropertyNames(s).sort()], [true, 'operation failed (code ENOENT)', 'ENOENT', ['code', 'message', 'stack']])
        let c = fsErrCause(e)
        assert.strict.deepStrictEqual([c.message, c.code], ['operation failed (code ENOENT)', 'ENOENT'])
        let net = Object.assign(new TypeError('fetch failed'), { cause: mk('x', 'ECONNREFUSED') })
        assert.strict.deepStrictEqual(fsErrMsgNet(net), 'TypeError: fetch failed (code ECONNREFUSED)')
        assert.strict.deepStrictEqual(fsErrCause(net).message, 'TypeError: fetch failed (code ECONNREFUSED)')
        assert.strict.deepStrictEqual(fsErrMsgNet(new Error('no code')), 'Error: no code')
        assert.strict.deepStrictEqual(fsErrSan('str'), 'str')
        let nc = new Error('no code')
        assert.ok(fsErrSan(nc) === nc)
    })

    it(`should have a single place that builds 'operation failed (code X)' for the two modules (no second literal builder)`, function() {
        //規則27: 兩模組皆經_opFailed, 不各自以樣板字串組詞彙
        let read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
        let strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/[^\n'"`]*$/gm, '')
        for (let f of ['_fsErrMsg.mjs', 'getDiagBriefErr.mjs']) {
            let t = strip(read(f))
            assert.ok(/from '\.\/_opFailed\.mjs'/.test(t), `${f} imports _opFailed`)
            assert.ok(!/operation failed \(code/.test(t), `${f} must not build the wording itself`)
        }
        let o = strip(read('_opFailed.mjs'))
        assert.ok(/operation failed/.test(o) && /\(code \$\{code\}\)/.test(o))
        assert.ok(!/^import\s/m.test(o), '_opFailed has no imports (dependency closure)')
    })

})
