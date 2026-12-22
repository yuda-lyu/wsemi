import assert from 'assert'
import fs from 'fs'
import vm from 'vm'
import cvErr from '../src/cvErr.mjs'
import isErr from '../src/isErr.mjs'
import isPlainObj from '../src/isPlainObj.mjs'
import getErrorMessage from '../src/getErrorMessage.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'
import { hostileValues, withGetter, revoked, boom } from './tools/hostileValues.mjs'


//cvErr: 把catch或reject收到之任意值轉為可傳輸(可JSON.stringify)之一般物件{ err, name?, code? }, 供伺服器端回傳給呼叫端
//  規格: 派工ws1443之行為表與規則1~6(輸入參數之檢測機制V4、V6、V11、V19、K3、K9及§11); 規則見sgud/rule/rulebook_judge_nothrow.md R-CV-ERR-01
//  行為表之每列至少一案(以【表】標示), 規則1~6以【規則N】標示


let PW = 'pa55word'


//rt, JSON往返(傳輸前後須相等)
let rt = (r) => JSON.parse(JSON.stringify(r))


describe(`cvErr`, function() {

    describe(`行為表: 錯誤`, function() {

        it(`【表】Object.assign(new TypeError('x'), { code: 'E1' }) 為{ err: 'x', name: 'TypeError', code: 'E1' }`, function() {
            let r = cvErr(Object.assign(new TypeError('x'), { code: 'E1' }))
            assert.deepStrictEqual(r, { err: 'x', name: 'TypeError', code: 'E1' })
            assert.deepStrictEqual(Object.keys(r), ['err', 'name', 'code'])
        })

        it(`【表】錯誤之code為有限數字(含0)原樣保留`, function() {
            for (let c of [0, 1, -1, 3.5, 404, Number.MAX_SAFE_INTEGER]) {
                assert.deepStrictEqual(cvErr(Object.assign(new Error('x'), { code: c })), { err: 'x', name: 'Error', code: c }, String(c))
            }
        })

        it(`【表】錯誤之code為-0時轉為0(JSON傳輸後相等)`, function() {
            let r = cvErr(Object.assign(new Error('x'), { code: -0 }))
            assert.ok(Object.is(r.code, 0))
            assert.deepStrictEqual(rt(r), r)
        })

        it(`【表】錯誤之code為空字串、NaN、Infinity、物件、布林等無code鍵`, function() {
            let bad = ['', NaN, Infinity, -Infinity, {}, [], { a: 1 }, true, false, null, undefined, () => 1, Symbol('c'), 10n, new Date(0)]
            for (let c of bad) {
                let r = cvErr(Object.assign(new Error('x'), { code: c }))
                assert.deepStrictEqual(r, { err: 'x', name: 'Error' }, String(typeof c))
                assert.ok(!('code' in r))
            }
        })

        it(`【表】new Error('')為{ err: 'Error', name: 'Error' }, 其他錯誤類別取其name`, function() {
            assert.deepStrictEqual(cvErr(new Error('')), { err: 'Error', name: 'Error' })
            assert.deepStrictEqual(cvErr(new TypeError('')), { err: 'TypeError', name: 'TypeError' })
            assert.deepStrictEqual(cvErr(new AggregateError([], '')), { err: 'AggregateError', name: 'AggregateError' })
        })

        it(`【表】new Error('', { cause })取name, 不帶出cause之文字`, function() {
            let r1 = cvErr(new Error('', { cause: new Error('CAUSE-TEXT-77') }))
            assert.deepStrictEqual(r1, { err: 'Error', name: 'Error' })
            let r2 = cvErr(new Error('', { cause: 'CAUSE-STR-78' }))
            assert.deepStrictEqual(r2, { err: 'Error', name: 'Error' })
            //有message者亦不帶cause
            let r3 = cvErr(new Error('top', { cause: new Error('CAUSE-TEXT-79') }))
            assert.deepStrictEqual(r3, { err: 'top', name: 'Error' })
            assert.ok(!JSON.stringify([r1, r2, r3]).includes('CAUSE'))
        })

        it(`【表】錯誤之message與name皆為空, err為'unknown error'且無name鍵`, function() {
            let e = Object.assign(new Error(''), { name: '' })
            let r = cvErr(e)
            assert.deepStrictEqual(r, { err: 'unknown error' })
            assert.ok(!('name' in r))
            //name非字串、message非字串亦視為空
            assert.deepStrictEqual(cvErr(Object.assign(new Error(''), { name: 5 })), { err: 'unknown error' })
            assert.deepStrictEqual(cvErr(Object.assign(new Error('x'), { message: 5 })), { err: 'Error', name: 'Error' })
        })

        it(`【表】他realm之錯誤(vm之new RangeError('r'))為{ err: 'r', name: 'RangeError' }`, function() {
            let e = vm.runInNewContext('new RangeError("r")')
            assert.ok(!(e instanceof RangeError)) //確為他realm
            assert.deepStrictEqual(cvErr(e), { err: 'r', name: 'RangeError' })
            let e2 = vm.runInNewContext('Object.assign(new TypeError("t"), { code: "E2" })')
            assert.deepStrictEqual(cvErr(e2), { err: 't', name: 'TypeError', code: 'E2' })
        })

        it(`原型存取器之name、code(DOMException)照取`, function() {
            let e = new DOMException('aborted', 'AbortError')
            assert.deepStrictEqual(cvErr(e), { err: 'aborted', name: 'AbortError', code: 20 })
        })

        it(`類別子類之name取自類別(原型)`, function() {
            class MyErr extends Error {
                get name() {
                    return 'MyErr'
                }
            }
            assert.deepStrictEqual(cvErr(new MyErr('m')), { err: 'm', name: 'MyErr' })
        })

    })

    describe(`行為表: 非錯誤`, function() {

        it(`【表】字串'no permission'為{ err: 'no permission' }`, function() {
            assert.deepStrictEqual(cvErr('no permission'), { err: 'no permission' })
        })

        it(`【表】物件{ a: 1 }為{ err: '{"a":1}' }`, function() {
            assert.deepStrictEqual(cvErr({ a: 1 }), { err: '{"a":1}' })
            assert.deepStrictEqual(cvErr([1, 'b']), { err: '[1,"b"]' })
        })

        it(`【表】循環參照之物件err為getErrorMessage之結果, 不拋錯`, function() {
            let o = { a: 1 }
            o.self = o
            let r = cvErr(o)
            assert.deepStrictEqual(r, { err: getErrorMessage(o) })
            assert.strictEqual(r.err, '{"a":1,"self":"[Circular]"}')
        })

        it(`【表】數字、布林、BigInt、Symbol、Date為其文字(同getErrorMessage)`, function() {
            let d = new Date(0)
            let cs = [[12, '12'], [-1.5, '-1.5'], [0, '0'], [true, 'true'], [false, 'false'], [10n, '10'], [Symbol('s'), 'Symbol(s)'], [d, '1970-01-01T00:00:00.000Z'], [Infinity, 'Infinity']]
            for (let [v, s] of cs) {
                assert.deepStrictEqual(cvErr(v), { err: s }, String(typeof v))
                assert.strictEqual(cvErr(v).err, getErrorMessage(v))
            }
        })

        it(`【表】getErrorMessage結果為空之原始值取String(值), NaN為'NaN'`, function() {
            assert.strictEqual(getErrorMessage(NaN), '') //前提: getErrorMessage對NaN回空
            assert.deepStrictEqual(cvErr(NaN), { err: 'NaN' })
        })

        it(`【表】undefined與null為{ err: 'undefined' }、{ err: 'null' }`, function() {
            assert.deepStrictEqual(cvErr(undefined), { err: 'undefined' })
            assert.deepStrictEqual(cvErr(null), { err: 'null' })
            assert.deepStrictEqual(cvErr(), { err: 'undefined' })
        })

        it(`【表】空字串與toJSON拋錯仍得不到文字者為{ err: 'unknown error' }`, function() {
            assert.deepStrictEqual(cvErr(''), { err: 'unknown error' })
            assert.deepStrictEqual(cvErr({
                toJSON() {
                    throw new Error('t')
                }
            }), { err: 'unknown error' })
            assert.deepStrictEqual(cvErr(Object.create(null, { toJSON: { value: boom } })), { err: 'unknown error' })
        })

        it(`【表】函數為{ err: '[Function]' }, 不輸出函數原始碼`, function() {
            let SRC = 'SRC-MARK-9931' //函數本體內之字串字面量, 使其原始碼文字含此標記
            function f() {
                return 'SRC-MARK-9931'
            }
            class K {
                m() {
                    return 'SRC-MARK-9931'
                }
            }
            let fs2 = [f, () => 'SRC-MARK-9931', async() => 'SRC-MARK-9931', function*() {
                yield 'SRC-MARK-9931'
            }, K, f.bind(null), Math.max, Object.assign(function() {
                return 'SRC-MARK-9931'
            }, { message: 'fn-message', code: 'FN' })]
            //前提: 夾具之原始碼文字含標記, 且getErrorMessage會輸出(現行四套件之String(err)同)
            assert.ok(String(f).includes(SRC) && getErrorMessage(f).includes(SRC) && String(K).includes(SRC))
            for (let v of fs2) {
                let r = cvErr(v)
                assert.deepStrictEqual(r, { err: '[Function]' })
            }
            assert.ok(!JSON.stringify(fs2.map(cvErr)).includes(SRC))
        })

        it(`【表】已撤銷之函數Proxy為'[Function]'(typeof為function, 不經陷阱)`, function() {
            assert.deepStrictEqual(cvErr(revoked(function() {})), { err: '[Function]' })
        })

        it(`【表】已撤銷之Proxy與讀取即拋錯之存取器不拋錯, err為非空字串`, function() {
            let rs = [cvErr(revoked({})), cvErr(revoked([])), cvErr(withGetter({}, 'message')), cvErr(withGetter(new Error('x'), 'name')), cvErr(withGetter(new Error('x'), 'message')), cvErr(withGetter(Object.assign(new Error('x'), {}), 'code'))]
            for (let r of rs) {
                assert.ok(typeof r.err === 'string' && r.err !== '', JSON.stringify(r))
            }
            assert.deepStrictEqual(cvErr(revoked({})), { err: '***', name: 'Error' })
        })

        it(`非錯誤之物件其message或cause鏈上有函數亦為'[Function]'(不輸出函數原始碼)`, function() {
            let SRC = 'SRC-MARK-4417'
            let fn = function() {
                return 'SRC-MARK-4417'
            }
            assert.ok(getErrorMessage({ message: fn }).includes(SRC)) //前提: getErrorMessage對函數之message取String, 會輸出原始碼
            let deep = { message: '', cause: { message: '', cause: fn } }
            let cases = [{ message: fn }, { message: '', cause: fn }, deep, { message: { x: 1 }, cause: { cause: { message: fn } } }]
            for (let v of cases) {
                assert.deepStrictEqual(cvErr(v), { err: '[Function]' })
            }
            //錯誤之message、cause為函數: 不取
            assert.ok(!JSON.stringify([cvErr(Object.assign(new Error('x'), { message: fn })), cvErr(new Error('', { cause: fn }))]).includes(SRC))
            //無函數者照常: cause鏈超過上限者不被getErrorMessage展開, 亦不查
            let long = { message: 'm' }
            let cur = long
            for (let i = 0; i < 12; i++) {
                cur.cause = { message: '' }
                cur = cur.cause
            }
            cur.cause = fn
            assert.strictEqual(cvErr(long).err, 'm')
            //函數在cause鏈之第n層: 淺者(maskDiagErr不需處理, 原物件交給getErrorMessage)由本函數之檢查擋下; 深者(超過maskDiagErr之深度上限)已被其副本替換為'[Function]'; 兩者皆不含原始碼
            let at = (n) => {
                let o = { message: '' }
                let c = o
                for (let i = 0; i < n; i++) {
                    c.cause = { message: '' }
                    c = c.cause
                }
                c.message = fn
                return o
            }
            for (let n of [0, 1, 3, 4, 5, 6, 8, 9, 12]) {
                assert.ok(!cvErr(at(n)).err.includes(SRC), `message為函數於cause第${n}層`)
            }
            assert.strictEqual(cvErr(at(1)).err, '[Function]')
            assert.strictEqual(cvErr(at(3)).err, '[Function]')
        })

    })

    describe(`規則`, function() {

        it(`【規則1】先遮罩再取值: 錯誤之message、name、code與非錯誤之字串、物件皆不含憑證`, function() {
            let url = `mongodb://user:${PW}@db.local/x`
            let r1 = cvErr(new Error(`connect ${url}`))
            assert.deepStrictEqual(r1, { err: 'connect mongodb://***@db.local/x', name: 'Error' })
            let r2 = cvErr({ password: PW, a: 1 })
            assert.deepStrictEqual(r2, { err: '{"password":"***","a":1}' })
            let r3 = cvErr(Object.assign(new Error('m'), { name: url }))
            assert.deepStrictEqual(r3, { err: 'm', name: 'mongodb://***@db.local/x' })
            let r4 = cvErr(Object.assign(new Error('m'), { code: url }))
            assert.deepStrictEqual(r4, { err: 'm', name: 'Error', code: 'mongodb://***@db.local/x' })
            let r5 = cvErr(`connect ${url}`)
            assert.deepStrictEqual(r5, { err: 'connect mongodb://***@db.local/x' })
            //錯誤之原型存取器(name)與他realm之錯誤同
            let r6 = cvErr(vm.runInNewContext(`new RangeError("connect ${url}")`))
            assert.deepStrictEqual(r6, { err: 'connect mongodb://***@db.local/x', name: 'RangeError' })
            assert.ok(!JSON.stringify([r1, r2, r3, r4, r5, r6]).includes(PW))
        })

        it(`【規則1】toJSON、toString產出之文字(第一次遮罩看不到)於輸出時再遮罩一次`, function() {
            let url = `mongodb://user:${PW}@db.local/x`
            let r1 = cvErr({
                toJSON() {
                    return url
                }
            })
            assert.deepStrictEqual(r1, { err: 'mongodb://***@db.local/x' })
            let r2 = cvErr({
                message: {
                    toJSON() {
                        return `x ${url}`
                    }
                }
            })
            assert.ok(!JSON.stringify(r2).includes(PW), JSON.stringify(r2))
            class E2 extends Error {
                get message() {
                    return `get ${url}`
                }
            }
            let r3 = cvErr(new E2('m'))
            assert.ok(!JSON.stringify(r3).includes(PW), JSON.stringify(r3))
        })

        it(`【規則2】不附stack、cause與其他自有屬性`, function() {
            let e = Object.assign(new Error('m', { cause: new Error('c') }), { code: 'E1', extra: 'EXTRA-1', info: { a: 1 } })
            let r = cvErr(e)
            assert.deepStrictEqual(r, { err: 'm', name: 'Error', code: 'E1' })
            assert.deepStrictEqual(Object.keys(r).sort(), ['code', 'err', 'name'])
            let s = JSON.stringify(r)
            assert.ok(!s.includes('stack') && !s.includes('EXTRA-1') && !s.includes('at '))
            //非錯誤之物件只有err
            assert.deepStrictEqual(Object.keys(cvErr({ stack: 'S', code: 'C', name: 'N' })), ['err'])
        })

        it(`【規則3】永不拋錯: 惡意值集(含已撤銷之Proxy、陷阱全拋錯、存取內部標籤即拋錯、Symbol.toPrimitive拋錯)`, function() {
            let vals = hostileValues().map((x) => x.value)
            vals.push(
                { [Symbol.toPrimitive]: boom, toString: boom, valueOf: boom },
                Object.create(null),
                new Proxy(new Error('x'), { get: boom, getOwnPropertyDescriptor: boom, ownKeys: boom, getPrototypeOf: boom }),
                Object.defineProperty(new Error('x'), Symbol.toStringTag, { get: boom }),
                new Proxy({}, { get: boom, has: boom, ownKeys: boom }),
                Promise.reject(new Error('rejected-never-handled')).catch(() => 1) && Promise.resolve(2),
                new Map([['a', 1]]), new Set([1]), new WeakMap(), new Uint8Array(3), new ArrayBuffer(4),
                Object.freeze(new Error('frozen')),
                new Error('x', { cause: Symbol('c') }),
            )
            for (let v of vals) {
                let r
                assert.doesNotThrow(() => {
                    r = cvErr(v)
                })
                assert.ok(isPlainObj(r))
                assert.ok(typeof r.err === 'string' && r.err !== '', JSON.stringify(r))
                assert.deepStrictEqual(rt(r), r) //可傳輸: JSON往返後相等
                assert.ok(!('stack' in r) && !('cause' in r))
                assert.ok(Object.keys(r).every((k) => ['err', 'name', 'code'].includes(k)))
            }
        })

        it(`【規則3】不改動輸入: 凍結之錯誤與物件、含憑證之錯誤(回傳副本, 原物件不變)`, function() {
            let e = Object.freeze(Object.assign(new Error(`p ${PW}`), {}))
            let msg = e.message
            let r = cvErr(Object.assign(new Error(`connect mongodb://user:${PW}@db.local/x`), { code: 'E1' }))
            assert.strictEqual(r.err, 'connect mongodb://***@db.local/x')
            cvErr(e)
            assert.strictEqual(e.message, msg)
            let src = new Error(`connect mongodb://user:${PW}@db.local/x`)
            let before = Object.getOwnPropertyNames(src).map((k) => [k, src[k]])
            cvErr(src)
            assert.deepStrictEqual(Object.getOwnPropertyNames(src).map((k) => [k, src[k]]), before)
            let o = Object.freeze({ a: { b: [1, 2] }, password: PW })
            cvErr(o)
            assert.strictEqual(o.password, PW)
            assert.deepStrictEqual(o.a.b, [1, 2])
        })

        it(`【規則3】內部任一步驟拋錯(此處以呼叫期間Object.keys被改寫為拋錯造成)亦不拋錯, 回{ err: 'unknown error' }`, function() {
            let keysOrg = Object.keys
            let r
            let thrown = null
            Object.keys = () => {
                throw new Error('keys-broken')
            }
            try {
                r = cvErr('abc')
            }
            catch (err) {
                thrown = err
            }
            finally {
                Object.keys = keysOrg
            }
            assert.strictEqual(thrown, null)
            assert.deepStrictEqual(r, { err: 'unknown error' })
            assert.deepStrictEqual(cvErr('abc'), { err: 'abc' }) //已還原
        })

        it(`【規則4】函數檢測掃cause鏈之前提: maskDiagErr對深度5層以上之cause鏈(資料、不可列舉、存取器)皆已副本化而不含函數; 5層內(資料、不可列舉)為'[Function]', 皆不輸出原始碼`, function() {
            let MARK = 'SRC-DEEP-1443'
            let leaf = function() {
                return 'SRC-DEEP-1443'
            }
            assert.ok(String(leaf).includes(MARK)) //前置: 函數之原始碼確含標記
            let mk = (d, kind) => {
                let o = leaf
                for (let i = 0; i < d; i++) {
                    let inner = o
                    let p = { message: '' }
                    if (kind === 'data') {
                        p.cause = inner
                    }
                    else if (kind === 'hidden') {
                        Object.defineProperty(p, 'cause', { value: inner, enumerable: false, configurable: true, writable: true })
                    }
                    else {
                        Object.defineProperty(p, 'cause', {
                            get() {
                                return inner
                            },
                            enumerable: true,
                            configurable: true
                        })
                    }
                    o = p
                }
                return o
            }
            //沿cause走(只看自有之cause): 遇函數或仍為存取器(讀取會執行)即為true
            let fnIn = (v) => {
                let cur = v
                for (let i = 0; i < 40; i++) {
                    if (typeof cur === 'function') {
                        return true
                    }
                    if (cur === null || typeof cur !== 'object') {
                        return false
                    }
                    let dm = Object.getOwnPropertyDescriptor(cur, 'message')
                    if (dm !== undefined && (!('value' in dm) || typeof dm.value === 'function')) {
                        return true
                    }
                    let d = Object.getOwnPropertyDescriptor(cur, 'cause')
                    if (d === undefined) {
                        return false
                    }
                    if (!('value' in d)) {
                        return true
                    }
                    cur = d.value
                }
                return false
            }
            for (let kind of ['data', 'hidden', 'getter']) {
                for (let d = 1; d <= 12; d++) {
                    let o = mk(d, kind)
                    let r = cvErr(o)
                    assert.ok(!JSON.stringify(r).includes(MARK), `${kind} ${d}`)
                    if (d >= 5) {
                        assert.strictEqual(fnIn(maskDiagErr(o)), false, `${kind} ${d}`)
                    }
                    else if (kind !== 'getter') {
                        assert.deepStrictEqual(r, { err: '[Function]' }, `${kind} ${d}`)
                    }
                }
            }
            //message為函數、位於鏈之末端亦同
            let tailMsg = (d) => {
                let o = { message: leaf }
                for (let i = 0; i < d; i++) {
                    o = { message: '', cause: o }
                }
                return o
            }
            for (let d = 0; d <= 12; d++) {
                let r = cvErr(tailMsg(d))
                assert.ok(!JSON.stringify(r).includes(MARK), `message ${d}`)
                if (d >= 5) {
                    assert.strictEqual(fnIn(maskDiagErr(tailMsg(d))), false, `message ${d}`)
                }
            }
        })

        it(`【規則3】回傳全新之一般物件(每次不同, 不與輸入共用)`, function() {
            let e = new Error('x')
            let a = cvErr(e)
            let b = cvErr(e)
            assert.notStrictEqual(a, b)
            assert.ok(isPlainObj(a) && Object.getPrototypeOf(a) === Object.prototype)
            a.err = 'changed'
            assert.strictEqual(cvErr(e).err, 'x')
            let o = { err: 'input-err' }
            assert.notStrictEqual(cvErr(o), o)
        })

        it(`【規則4】錯誤之判定同isErr: 非錯誤者(含具message之一般物件、鴨子型別之一般物件)不帶name與code`, function() {
            let duck = { message: 'dm', name: 'DN', code: 'DC' }
            assert.strictEqual(isErr(duck), false)
            assert.deepStrictEqual(cvErr(duck), { err: 'dm' }) //getErrorMessage取message
            assert.strictEqual(isErr(new Error('x')), true)
            //類別實例具字串message與name者isErr為true, 取其name與code
            class Duck {
                constructor() {
                    this.message = 'dm2'
                    this.name = 'DN2'
                    this.code = 'DC2'
                }
            }
            assert.strictEqual(isErr(new Duck()), true)
            assert.deepStrictEqual(cvErr(new Duck()), { err: 'dm2', name: 'DN2', code: 'DC2' })
        })

        it(`【規則4】非錯誤之文字同getErrorMessage(語料逐值相等), 不另寫序列化`, function() {
            let o = { a: 1, b: [1, 2, { c: 'd' }], d: null }
            let c = { n: 1 }
            c.self = c
            let vals = ['abc', 12, true, 10n, Symbol('q'), new Date(86400000), o, c, [1, 2], /ab/g, { message: 123 }, { message: { x: 1 } }, { v: 10n }, new Map(), 'x'.repeat(5000)]
            for (let v of vals) {
                assert.strictEqual(cvErr(v).err, getErrorMessage(v), String(typeof v))
            }
        })

        it(`【規則5】前後端皆可用: 靜態匯入閉包不取用Node內建模組(fs、path、os、util、child_process、node:)`, function() {
            let deps = (f) => {
                let src = fs.readFileSync('./src/' + f, 'utf8')
                let out = []
                for (let m of src.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"\n]*?from\s+['"]([^'"]+)['"]/g)) {
                    out.push(m[1])
                }
                for (let m of src.matchAll(/(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g)) {
                    out.push(m[1])
                }
                return out
            }
            let seen = new Set()
            let ext = new Set()
            let walk = (f) => {
                if (seen.has(f)) {
                    return
                }
                seen.add(f)
                for (let d of deps(f)) {
                    if (d.startsWith('./')) {
                        walk(d.slice(2))
                    }
                    else {
                        ext.add(d)
                    }
                }
            }
            walk('cvErr.mjs')
            assert.ok(seen.has('isErr.mjs') && seen.has('getErrorMessage.mjs') && seen.has('maskDiagErr.mjs'))
            let builtin = ['fs', 'path', 'os', 'util', 'child_process', 'crypto', 'stream', 'url', 'http', 'https', 'net', 'zlib', 'vm', 'worker_threads', 'perf_hooks', 'readline', 'buffer', 'events']
            for (let d of ext) {
                assert.ok(!d.startsWith('node:') && !builtin.includes(d) && !builtin.includes(d.split('/')[0]), `Node內建模組不得在匯入閉包內: ${d}`)
            }
            let own = fs.readFileSync('./src/cvErr.mjs', 'utf8')
            assert.ok(!/\brequire\(|process\./.test(own.replace(/\/\*\*[\s\S]*?\*\//, '')), 'cvErr.mjs不取用require與process')
        })

        it(`【規則6】src/index.mjs匯出cvErr(由toolg/gPackageIndex.mjs產生)`, function() {
            let idx = fs.readFileSync('./src/index.mjs', 'utf8')
            assert.ok(idx.includes(`export { default as cvErr } from './cvErr.mjs'`))
        })

        it(`cvErr.mjs使用isErr與getErrorMessage與maskDiagErr, 不自寫第二份判定與序列化(守門)`, function() {
            let own = fs.readFileSync('./src/cvErr.mjs', 'utf8').replace(/\/\*\*[\s\S]*?\*\//, '')
            assert.ok(/import isErr from '\.\/isErr\.mjs'/.test(own) && /isErr\(/.test(own))
            assert.ok(/import getErrorMessage from '\.\/getErrorMessage\.mjs'/.test(own) && /getErrorMessage\(/.test(own))
            assert.ok(/import maskDiagErr from '\.\/maskDiagErr\.mjs'/.test(own) && /maskDiagErr\(/.test(own))
            assert.ok(!/JSON\.stringify|instanceof Error|Object\.prototype\.toString/.test(own))
        })

    })

})
