import assert from 'assert'
import vm from 'vm'
import util from 'util'
import maskDiagErr from '../src/maskDiagErr.mjs'


//排程第920項子項4: name、message只在原型存取器上之錯誤(DOMException、跨realm之同形類別)
//規格: 無自有name、message而原型鏈上首個該鍵為存取器者, 以原物件呼叫其getter一次取值檢查; 含秘密者回副本, 副本以自有資料屬性(不可列舉)定義遮罩後之name、message(遮蔽原型存取器, 讀取不拋錯)
//規格: getter拋錯者視為需處理(fail-closed), 副本之該鍵為'[Getter/Setter]'; 不含秘密者回原物件(身分不變)


let SS = ['pw1234']
let ctx = vm.createContext({})

//PE, 跨realm: name、message為原型上之getter且取私有欄位(副本無私有欄位)
let PE = vm.runInContext(`(class PE extends Error { #m; #n; constructor(m, n) { super(); delete this.message; this.#m = m; this.#n = n } get message() { return this.#m } get name() { return this.#n } })`, ctx)

//PH, 跨realm: message之getter取WeakMap內之值(副本取不到), name之getter回固定字串; 無stack
let mkPH = vm.runInContext(`(function() { let P = Object.create(Error.prototype); let s = new WeakMap(); let cnt = { n: 0 }; Object.defineProperty(P, 'message', { get() { cnt.n++; return s.get(this) }, configurable: true }); Object.defineProperty(P, 'name', { get() { return 'HX' }, configurable: true }); let mk = function(m) { let e = Reflect.construct(Error, []); delete e.message; Object.setPrototypeOf(e, P); s.set(e, m); delete e.stack; return e }; return { mk, cnt } })()`, ctx)

//PG, 跨realm: message之getter由自有資料組成(自有資料已含秘密, 修前即產生副本; 對照)
let PG = vm.runInContext(`(function() { function PG(m) { let e = Reflect.construct(Error, [], PG); delete e.message; Object.defineProperty(e, 'stack', { value: 'PG', writable: true, configurable: true }); e._m = m; return e } PG.prototype = Object.create(Error.prototype, { message: { get() { return 'vm ' + this._m }, configurable: true }, constructor: { value: PG, writable: true, configurable: true } }); return PG })()`, ctx)


//allText, 副本可觀察之文字(含stack、inspect)
let allText = (r) => {
    return [String(r.message), String(r.name), String(r.stack), util.inspect(r)].join('\n')
}


describe(`maskDiagErr: 原型存取器之name、message`, function() {

    it(`DOMException之message含秘密: 回副本, message遮罩, 原型與類別保留, stack與inspect不含秘密`, function() {
        let e = new DOMException('auth pw1234 failed', 'SecurityError')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.message, 'auth *** failed')
        assert.strictEqual(r.name, 'SecurityError')
        assert.strictEqual(Object.getPrototypeOf(r), DOMException.prototype)
        assert.strictEqual(util.types.isNativeError(r), true)
        assert.ok(!allText(r).includes('pw1234'))
        //副本之name、message為自有資料屬性且不可列舉
        let dm = Object.getOwnPropertyDescriptor(r, 'message')
        let dn = Object.getOwnPropertyDescriptor(r, 'name')
        assert.deepStrictEqual([dm.enumerable, 'value' in dm, dn.enumerable, 'value' in dn], [false, true, false, true])
        //原物件不變
        assert.strictEqual(e.message, 'auth pw1234 failed')
    })

    it(`DOMException之name含秘密: 回副本, name遮罩`, function() {
        let e = new DOMException('x', 'pw1234Error')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.name, '***Error')
        assert.strictEqual(r.message, 'x')
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`DOMException已讀過stack: 仍遮罩`, function() {
        let e = new DOMException('auth pw1234 failed', 'SecurityError')
        assert.strictEqual(typeof e.stack, 'string') //先讀stack(V8以當時之訊息格式化並快取)
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`DOMException不含秘密: 回原物件(身分不變)`, function() {
        let e = new DOMException('timeout', 'TimeoutError')
        assert.strictEqual(maskDiagErr(e, SS), e)
    })

    it(`跨realm私有欄位之getter: 副本之message可讀(不拋TypeError)且已遮罩`, function() {
        let e = new PE('tok pw1234', 'PEX')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.message, 'tok ***')
        assert.strictEqual(r.name, 'PEX')
        assert.ok(r instanceof PE)
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`跨realm私有欄位之getter之name含秘密: name遮罩`, function() {
        let e = new PE('ok', 'pw1234X')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.name, '***X')
        assert.strictEqual(r.message, 'ok')
    })

    it(`跨realm之WeakMap getter(無stack): 回副本, message遮罩; getter每次呼叫至多執行一次`, function() {
        let e = mkPH.mk('tok pw1234')
        mkPH.cnt.n = 0
        let r = maskDiagErr(e, SS)
        assert.strictEqual(mkPH.cnt.n, 1)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.message, 'tok ***')
        assert.strictEqual(r.name, 'HX')
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`跨realm之WeakMap getter不含秘密: 回原物件, getter至多執行一次`, function() {
        let e = mkPH.mk('hello')
        mkPH.cnt.n = 0
        assert.strictEqual(maskDiagErr(e, SS), e)
        assert.strictEqual(mkPH.cnt.n, 1)
    })

    it(`對照: 跨realm getter由自有資料組成者(修前即遮)`, function() {
        let e = PG('pw1234')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`原型getter拋錯: 視為需處理(fail-closed), 副本之message為'[Getter/Setter]'`, function() {
        class TE extends Error {
            get message() {
                throw new Error('boom pw1234')
            }
        }
        let e = new TE()
        delete e.message
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.message, '[Getter/Setter]')
        assert.ok(r instanceof TE)
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`原型getter回含秘密之物件: 副本之name為'[Object]'`, function() {
        class TO extends Error {
            get name() {
                return { token: 'pw1234' }
            }
        }
        let e = new TO('m')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.name, '[Object]')
        assert.strictEqual(r.message, 'm')
    })

    it(`自有message為資料而name為原型getter(不含秘密): 回原物件`, function() {
        let n = 0
        class MG extends Error {
            get name() {
                n++
                return 'MGError'
            }
        }
        let e = new MG('fine')
        assert.strictEqual(maskDiagErr(e, SS), e)
        assert.ok(n <= 1)
    })

    it(`一般Error(name、message皆為資料屬性): 不受影響`, function() {
        let e = new TypeError('pw1234 here')
        let r = maskDiagErr(e, SS)
        assert.strictEqual(r.message, '*** here')
        assert.ok(r instanceof TypeError)
        let e2 = new RangeError('ok')
        assert.strictEqual(maskDiagErr(e2, SS), e2)
    })

    //外審修正(排程第920項, sol #02): getter執行後重取自有鍵; 原型鏈超過上限而未走到底者視為需處理
    it(`外審修正: 原型getter於檢查中新增自有message者, 該自有message亦檢查`, function() {
        class AM extends Error {
            get name() {
                Object.defineProperty(this, 'message', { value: 'x pw1234', writable: true, configurable: true })
                return 'AM'
            }
        }
        let e = new AM()
        delete e.stack
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.message, 'x ***')
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`外審修正: 原型鏈超過32層而未走到底者視為需處理, 副本之name、非自有之message為'[Getter/Setter]'`, function() {
        let n = 0
        class Base extends Error {
            get message() {
                n++
                return 'pw1234'
            }
        }
        let C = Base
        for (let i = 0; i < 32; i++) {
            C = class extends C {}
        }
        let e = new C()
        delete e.stack
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.message, '[Getter/Setter]')
        assert.strictEqual(r.name, '[Getter/Setter]')
        assert.strictEqual(n, 0) //超過上限之getter不執行
        assert.ok(r instanceof C)
        assert.ok(!allText(r).includes('pw1234'))
        //對照: 31層(未超過上限)者照常取原型getter之值遮罩
        let C2 = Base
        for (let i = 0; i < 30; i++) {
            C2 = class extends C2 {}
        }
        let e2 = new C2()
        delete e2.stack
        let r2 = maskDiagErr(e2, SS)
        assert.strictEqual(r2.message, '***')
        assert.strictEqual(r2.name, 'Error')
    })

    it(`外審修正: 原型鏈走到底(長度0、1、2)而無name者為原型鏈上無該鍵, 不需處理(回原物件)`, function() {
        //原型為null(鏈長0)、無原型之空物件(鏈長1)、一般空物件(鏈長2: 該物件與Object.prototype); 走到底之判定依鏈之末端
        for (let p of [null, Object.create(null), {}]) {
            let e = new Error('ok')
            delete e.stack
            Object.setPrototypeOf(e, p)
            assert.strictEqual(maskDiagErr(e, SS), e)
        }
    })

    it(`外審修正: 原型getter新增自有鍵後之節點上限: 恰為上限者(1999鍵)照常檢查(不含秘密回原物件), 超過者(2000鍵)視為需處理`, function() {
        //節點上限2000: 錯誤本身計1, 其餘1999個自有鍵各計1(值為原始值不另計)
        let mk = (cnt) => {
            class KN extends Error {
                get name() {
                    for (let i = Reflect.ownKeys(this).length; i < cnt; i++) {
                        this[`k${i}`] = i
                    }
                    return 'KN'
                }
            }
            let e = new KN('ok')
            delete e.stack
            return e
        }
        let e1 = mk(1999)
        assert.strictEqual(maskDiagErr(e1, SS), e1)
        assert.strictEqual(Reflect.ownKeys(e1).length, 1999)
        let e2 = mk(2000)
        assert.notStrictEqual(maskDiagErr(e2, SS), e2)
        assert.strictEqual(Reflect.ownKeys(e2).length, 2000)
    })

    it(`有自有message者不讀原型之message存取器(自有者遮蔽原型者)`, function() {
        let n = 0
        class OM extends Error {
            get message() {
                n++
                return 'pw1234'
            }
        }
        let e = new OM()
        Object.defineProperty(e, 'message', { value: 'clean', writable: true, configurable: true })
        delete e.stack
        assert.strictEqual(maskDiagErr(e, SS), e)
        assert.strictEqual(n, 0)
    })

    it(`原型鏈上之Proxy(無陷阱)視為需處理: 副本之name為'[Getter/Setter]', 自有message照常`, function() {
        let e = new Error('fine')
        Object.setPrototypeOf(e, new Proxy(Error.prototype, {}))
        delete e.stack
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.name, '[Getter/Setter]')
        assert.strictEqual(r.message, 'fine')
    })

    it(`原型上之name存取器無getter: 取得undefined; 不含秘密者回原物件, 含秘密者副本之name為undefined`, function() {
        class SN extends Error {}
        Object.defineProperty(SN.prototype, 'name', { set(x) {}, configurable: true }) // eslint-disable-line accessor-pairs
        let e = new SN('fine')
        delete e.stack
        assert.strictEqual(maskDiagErr(e, SS), e)
        let e2 = new SN('pw1234')
        delete e2.stack
        let r2 = maskDiagErr(e2, SS)
        assert.notStrictEqual(r2, e2)
        assert.strictEqual(r2.message, '***')
        let dn = Object.getOwnPropertyDescriptor(r2, 'name')
        assert.deepStrictEqual([dn.value, dn.enumerable], [undefined, false])
    })

    it(`原型getter回原生Promise: 副本之message為'[Object]', 該Promise標記已處理(不成為未處理之rejection)`, async function() {
        let p = Promise.reject(new Error('x'))
        class PP extends Error {
            get message() {
                return p
            }
        }
        let e = new PP()
        delete e.stack
        let seen = []
        let h = (reason, q) => {
            if (q === p) {
                seen.push(1)
            }
        }
        process.on('unhandledRejection', h)
        try {
            let r = maskDiagErr(e, SS)
            assert.notStrictEqual(r, e)
            assert.strictEqual(r.message, '[Object]')
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
        }
        finally {
            process.off('unhandledRejection', h)
        }
        assert.deepStrictEqual(seen, [])
    })

    it(`原型getter取得之值視同自有屬性之值檢查深度(深度上限5): 5層之物件不需處理, 6層者需處理`, function() {
        let mk = (n) => {
            let o = {}
            for (let i = 1; i < n; i++) {
                o = { a: o }
            }
            return o
        }
        let C5 = class extends Error {
            get message() {
                return mk(5)
            }
        }
        let e5 = new C5()
        delete e5.stack
        assert.strictEqual(maskDiagErr(e5, SS), e5)
        let C6 = class extends Error {
            get message() {
                return mk(6)
            }
        }
        let e6 = new C6()
        delete e6.stack
        let r6 = maskDiagErr(e6, SS)
        assert.notStrictEqual(r6, e6)
        assert.strictEqual(r6.message, '[Object]')
    })

    it(`stack為非字串時副本之stack以「類別名: message」組成: 原型getter之name取遮罩後之值, 無則為類別名`, function() {
        let e = new PE('tok pw1234', 'PEX')
        Object.defineProperty(e, 'stack', { value: 42, writable: true, configurable: true })
        let r = maskDiagErr(e, SS)
        assert.strictEqual(r.stack, 'PEX: tok ***')
        class MyErr extends Error {}
        let e2 = new MyErr('pw1234')
        Object.defineProperty(e2, 'stack', { value: 42, writable: true, configurable: true })
        let r2 = maskDiagErr(e2, SS)
        assert.strictEqual(r2.stack, 'MyErr: ***')
    })

    it(`副本之message: 原物件無message者副本亦無自有message; 原型getter於取值時新增可列舉之自有message者, 副本保留其可列舉性且不重複定義`, function() {
        let e = new TypeError()
        e.detail = 'x pw1234'
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(Object.prototype.hasOwnProperty.call(r, 'message'), false)
        assert.strictEqual(r.message, '')
        assert.strictEqual(r.detail, 'x ***')
        class EM extends Error {
            get message() {
                Object.defineProperty(this, 'message', { value: 'x pw1234', enumerable: true, writable: true, configurable: true })
                return 'y'
            }
        }
        let e2 = new EM()
        delete e2.stack
        let r2 = maskDiagErr(e2, SS)
        assert.notStrictEqual(r2, e2)
        let dm = Object.getOwnPropertyDescriptor(r2, 'message')
        assert.deepStrictEqual([dm.value, dm.enumerable], ['x ***', true])
        assert.deepStrictEqual(Reflect.ownKeys(r2).filter((k) => String(k).startsWith('message')), ['message'])
    })

})


//排程第1014項: 副本之標準欄位code、cause、errors只在原型存取器上者(DOMException之code等), 建副本時以原物件取值一次並定義為自有資料屬性(不可列舉), 讀取不拋錯
describe(`maskDiagErr: 副本之標準欄位code、cause、errors(原型存取器)`, function() {

    let mk = () => new DOMException('aborted pw1234', 'AbortError')

    //readStd, 讀取下游常讀之欄位(讀取不得拋錯)
    let readStd = (r) => [r.name, r.message, r.code, r.cause, r.errors]

    it(`含秘密之DOMException: 讀code、name、message不拋錯, code同原物件(20)`, function() {
        let e = mk()
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.deepStrictEqual(readStd(r), ['AbortError', 'aborted ***', 20, undefined, undefined])
        let d = Object.getOwnPropertyDescriptor(r, 'code')
        assert.deepStrictEqual([d.value, d.enumerable, 'get' in d], [20, false, false])
        assert.ok(!allText(r).includes('pw1234'))
        assert.strictEqual(Object.getPrototypeOf(r), DOMException.prototype)
    })

    it(`巢狀(物件、陣列、cause、AggregateError.errors)之DOMException副本亦可讀code`, function() {
        let inObj = maskDiagErr({ d: mk() }, SS).d
        let inArr = maskDiagErr([mk()], SS)[0]
        let asCause = maskDiagErr(new Error('x', { cause: mk() }), SS).cause
        let asErrors = maskDiagErr(new AggregateError([mk()], 'agg'), SS).errors[0]
        for (let r of [inObj, inArr, asCause, asErrors]) {
            assert.deepStrictEqual([r.code, r.name, r.message], [20, 'AbortError', 'aborted ***'])
        }
    })

    it(`不含秘密之DOMException原樣回傳, 讀code等不受影響`, function() {
        let e = new DOMException('timeout', 'TimeoutError')
        let r = maskDiagErr(e, SS)
        assert.strictEqual(r, e)
        assert.deepStrictEqual([r.code, r.name, r.message], [23, 'TimeoutError', 'timeout'])
        assert.deepStrictEqual(Reflect.ownKeys(r), Reflect.ownKeys(new DOMException('timeout', 'TimeoutError')))
    })

    it(`同一副本內同一錯誤物件出現兩次: 各副本皆可讀, getter至多執行一次`, function() {
        let n = 0
        class CE extends Error {
            get code() {
                n++
                return 'E_pw1234'
            }
        }
        let e = new CE('pw1234')
        let r = maskDiagErr([e, e], SS)
        assert.deepStrictEqual([r[0].code, r[1].code], ['E_***', 'E_***'])
        assert.strictEqual(n, 1)
    })

    it(`原型getter之code、cause、errors取得之值照自有屬性之值遮罩(字串、物件、陣列、錯誤)`, function() {
        class SE extends Error {
            #secret = 'pw1234'
            get code() {
                return `E-${this.#secret}`
            }

            get cause() {
                return new Error(`inner ${this.#secret}`)
            }

            get errors() {
                return [this.#secret, 5, 'ok']
            }
        }
        let e = new SE('auth pw1234')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.code, 'E-***')
        assert.strictEqual(r.cause.message, 'inner ***')
        assert.ok(r.cause instanceof Error)
        assert.deepStrictEqual(r.errors, ['***', 5, 'ok'])
        assert.ok(!allText(r).includes('pw1234'))
        for (let k of ['code', 'cause', 'errors']) {
            assert.strictEqual(Object.getOwnPropertyDescriptor(r, k).enumerable, false, k)
        }
    })

    it(`原型getter回自身(cause)者指向副本`, function() {
        class LE extends Error {
            get cause() {
                return this
            }
        }
        let r = maskDiagErr(new LE('pw1234'), SS)
        assert.strictEqual(r.cause, r)
    })

    it(`code之getter拋錯者副本為'[Getter/Setter]'; getter回undefined者副本為undefined`, function() {
        class TE extends Error {
            get code() {
                throw new Error('boom pw1234')
            }

            get cause() {
                return undefined
            }
        }
        let r = maskDiagErr(new TE('pw1234'), SS)
        assert.strictEqual(r.code, '[Getter/Setter]')
        assert.strictEqual(r.cause, undefined)
        assert.ok(Object.prototype.hasOwnProperty.call(r, 'cause'))
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`原型鏈上無該欄位或為資料屬性者不新增自有屬性`, function() {
        let r = maskDiagErr(new Error('pw1234'), SS)
        for (let k of ['code', 'cause', 'errors']) {
            assert.strictEqual(Object.prototype.hasOwnProperty.call(r, k), false, k)
        }
        class DE extends Error {}
        DE.prototype.code = 'E_PROTO'
        let r2 = maskDiagErr(new DE('pw1234'), SS)
        assert.strictEqual(Object.prototype.hasOwnProperty.call(r2, 'code'), false)
        assert.strictEqual(r2.code, 'E_PROTO')
    })

    it(`自有之code照既有規則(可列舉性保留, 遮罩), 原型getter不執行`, function() {
        let n = 0
        class OE extends Error {
            get code() {
                n++
                return 'proto'
            }
        }
        let e = new OE('m')
        Object.defineProperty(e, 'code', { value: 'own pw1234', enumerable: true, writable: true, configurable: true })
        let r = maskDiagErr(e, SS)
        let d = Object.getOwnPropertyDescriptor(r, 'code')
        assert.deepStrictEqual([d.value, d.enumerable], ['own ***', true])
        assert.strictEqual(n, 0)
    })

    it(`原型鏈超過32層(無從確認欄位)之DOMException子類: 副本讀code不拋錯(undefined)`, function() {
        let C = DOMException
        for (let i = 0; i < 33; i++) {
            C = class extends C {}
        }
        let e = new C('pw1234', 'AbortError')
        let r = maskDiagErr(e, SS)
        assert.notStrictEqual(r, e)
        assert.strictEqual(r.code, undefined)
    })

    it(`只依自有屬性與name、message判定需否處理: 判定不需處理者回原物件, 標準欄位之原型getter不執行(已知限制)`, function() {
        let n = 0
        class QE extends Error {
            get code() {
                n++
                return 'pw1234'
            }

            get cause() {
                n++
                return 'pw1234'
            }

            get errors() {
                n++
                return ['pw1234']
            }
        }
        let e = new QE('plain')
        assert.strictEqual(maskDiagErr(e, SS), e)
        assert.strictEqual(n, 0)
    })

    it(`errors之getter拋錯者副本為'[Getter/Setter]'`, function() {
        class TE extends Error {
            get errors() {
                throw new Error('boom pw1234')
            }
        }
        let r = maskDiagErr(new TE('pw1234'), SS)
        assert.strictEqual(r.errors, '[Getter/Setter]')
        assert.ok(!allText(r).includes('pw1234'))
    })

    it(`原型getter於取值時建立同名自有屬性者: 副本只有一個該鍵, 值為遮罩後之自有值`, function() {
        class LZ extends Error {
            get code() {
                Object.defineProperty(this, 'code', { value: 'lazy pw1234', enumerable: true, configurable: true })
                return 'lazy pw1234'
            }
        }
        let r = maskDiagErr(new LZ('pw1234'), SS)
        assert.deepStrictEqual(Reflect.ownKeys(r).filter((k) => String(k).startsWith('code')), ['code'])
        assert.strictEqual(r.code, 'lazy ***')
    })

    it(`原型getter取得之值與自有屬性之值同一深度上限`, function() {
        let deep = () => ({ a: { b: { c: { d: { e: { f: { g: 'pw1234' } } } } } } })
        let val = null
        class PE extends Error {
            get cause() {
                return val
            }
        }
        let own = new Error('pw1234')
        own.cause = deep()
        val = deep()
        assert.deepStrictEqual(maskDiagErr(new PE('pw1234'), SS).cause, maskDiagErr(own, SS).cause)

        //超過深度上限而不含秘密之值: 無從檢查完即視為需處理, 與自有屬性同樣交出副本而非原參照
        let clean = () => ({ a: { b: { c: { d: { e: { f: { g: 'ok' } } } } } } })
        let own2 = new Error('pw1234')
        own2.cause = clean()
        val = clean()
        let r = maskDiagErr(new PE('pw1234'), SS)
        assert.notStrictEqual(r.cause, val)
        assert.deepStrictEqual(r.cause, maskDiagErr(own2, SS).cause)
    })

    it(`原型getter取得之errors陣列: 其內之錯誤與自有屬性同樣保型`, function() {
        class AE extends Error {
            get errors() {
                return [new RangeError('pw1234')]
            }
        }
        let r = maskDiagErr(new AE('pw1234'), SS)
        assert.ok(r.errors[0] instanceof RangeError)
        assert.strictEqual(r.errors[0].message, '***')
    })

})
