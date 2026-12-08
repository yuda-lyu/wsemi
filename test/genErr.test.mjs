import assert from 'assert'
import genErr from '../src/genErr.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第920項b輪 genErr(code, message, extra) 之行為表(R-GEN-ERR-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 回傳new Error(message): instanceof Error、name為'Error'、message原樣(不併入code與extra之值)
//  列2 code為自有可列舉屬性
//  列3 extra之自有可列舉字串鍵逐一設為自有屬性(defineProperty: '__proto__'等鍵不改原型); cause為不可列舉(同原生); code、message、name、stack不採用; Symbol鍵與繼承鍵不採用
//  列4 extra未給、非一般物件或讀取拋錯 → 整份視為未給(K3), 不拋錯
//  列5 code、message須為非空原始字串, 否則同步拋Error(固定訊息, 不帶值)
//  列6 堆疊自呼叫端起算(V8)


describe(`genErr`, function() {

    it(`列1、列2: 基本形狀`, function() {
        let err = genErr('E_COPY', 'can not copy the file', { step: 'place' })
        assert.strict.ok(err instanceof Error)
        assert.strict.deepStrictEqual(Object.getPrototypeOf(err), Error.prototype)
        assert.strict.deepStrictEqual(err.name, 'Error')
        assert.strict.deepStrictEqual(err.message, 'can not copy the file')
        assert.strict.deepStrictEqual(err.code, 'E_COPY')
        assert.strict.deepStrictEqual(err.step, 'place')
        assert.strict.deepStrictEqual(Object.keys(err), ['step', 'code'])
        assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptor(err, 'code'), { value: 'E_COPY', writable: true, enumerable: true, configurable: true })
        //String(err)只含name與message
        assert.strict.deepStrictEqual(String(err), 'Error: can not copy the file')
    })

    it(`列1: message不併入code與extra之值(V20)`, function() {
        let err = genErr('E_SECRET_CODE', 'fixed text', { path: 'C:/secret/dir', token: 'tk-123' })
        assert.strict.deepStrictEqual(err.message, 'fixed text')
        assert.strict.ok(String(err.stack).indexOf('tk-123') < 0)
        assert.strict.ok(String(err.stack).indexOf('C:/secret/dir') < 0)
        assert.strict.ok(String(err.stack).indexOf('E_SECRET_CODE') < 0)
        //值仍以欄位提供
        assert.strict.deepStrictEqual([err.path, err.token], ['C:/secret/dir', 'tk-123'])
    })

    it(`列3: cause為自有不可列舉屬性(同原生Error之cause)`, function() {
        let inner = new Error('inner')
        let err = genErr('E_READ', 'can not read', { cause: inner, n: 1 })
        let native = new Error('x', { cause: inner })
        assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptor(err, 'cause'), Object.getOwnPropertyDescriptor(native, 'cause'))
        assert.strict.deepStrictEqual(err.cause, inner)
        assert.strict.deepStrictEqual(Object.keys(err), ['n', 'code'])
        //cause之值為undefined亦設(鍵存在即設, 同new Error(msg, { cause: undefined }))
        let e2 = genErr('E', 'm', { cause: undefined })
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(e2, 'cause'), true)
    })

    it(`列3: code、message、name、stack四鍵不採用`, function() {
        let err = genErr('E_REAL', 'real message', { code: 'E_FAKE', message: 'fake', name: 'FakeError', stack: 'fake stack', ok: 1 })
        assert.strict.deepStrictEqual(err.code, 'E_REAL')
        assert.strict.deepStrictEqual(err.message, 'real message')
        assert.strict.deepStrictEqual(err.name, 'Error')
        assert.strict.ok(String(err.stack).indexOf('fake stack') < 0)
        assert.strict.deepStrictEqual(Object.keys(err), ['ok', 'code'])
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(err, 'name'), false)
    })

    it(`列3: '__proto__'鍵只成為一般屬性, 不改原型; Symbol鍵與繼承鍵不採用`, function() {
        let extra = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}')
        let err = genErr('E', 'm', extra)
        assert.strict.deepStrictEqual(Object.getPrototypeOf(err), Error.prototype)
        assert.strict.deepStrictEqual(err.polluted, undefined)
        assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptor(err, '__proto__').value, { polluted: true })
        assert.strict.deepStrictEqual(({}).polluted, undefined)
        //Symbol鍵、繼承鍵、不可列舉鍵
        let sym = Symbol('s')
        let base = { inherited: 1 }
        let ex = Object.create(base)
        ex[sym] = 2
        Object.defineProperty(ex, 'hidden', { value: 3, enumerable: false })
        ex.own = 4
        //Object.create(base)之原型非Object.prototype, 非一般物件 → 整份不採用
        let e1 = genErr('E', 'm', ex)
        assert.strict.deepStrictEqual(Object.keys(e1), ['code'])
        //一般物件之Symbol鍵與不可列舉鍵
        let ex2 = { own: 4 }
        ex2[sym] = 2
        Object.defineProperty(ex2, 'hidden', { value: 3, enumerable: false })
        let e2 = genErr('E', 'm', ex2)
        assert.strict.deepStrictEqual(Object.keys(e2), ['own', 'code'])
        assert.strict.deepStrictEqual(e2[sym], undefined)
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(e2, 'hidden'), false)
        //Object.create(null)為一般物件
        let bare = Object.create(null)
        bare.b = 5
        assert.strict.deepStrictEqual(genErr('E', 'm', bare).b, 5)
    })

    it(`列3: 欄位之值原樣(不複製); extra其後之改寫不影響已建立之錯誤物件之欄位集合`, function() {
        let obj = { deep: 1 }
        let extra = { obj }
        let err = genErr('E', 'm', extra)
        assert.strict.ok(err.obj === obj)
        extra.later = 1
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(err, 'later'), false)
    })

    it(`列3: extra之存取器只讀一次, 不經錯誤物件之setter`, function() {
        let n = 0
        let extra = {}
        Object.defineProperty(extra, 'v', {
            get() {
                n++
                return 'val'
            },
            enumerable: true
        })
        let err = genErr('E', 'm', extra)
        assert.strict.deepStrictEqual([n, err.v], [1, 'val'])
        assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptor(err, 'v').value, 'val')
    })

    it(`列3: 存取器於讀取時移除其後之自有鍵 → 該鍵略過, 不取原型鏈上同名之繼承值`, function() {
        let extra = {
            get step() {
                delete this.toString
                delete this.note
                return 1
            },
            toString: 'own',
            note: 'n',
        }
        let err = genErr('E', 'm', extra)
        assert.strict.deepStrictEqual(err.step, 1)
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(err, 'toString'), false)
        assert.strict.deepStrictEqual(Object.prototype.hasOwnProperty.call(err, 'note'), false)
        assert.strict.deepStrictEqual(err.toString, Error.prototype.toString)
    })

    it(`列4: extra未給、非一般物件或讀取拋錯 → 整份視為未給, 不拋錯`, function() {
        for (let ex of [undefined, null, 1, 'abc', true, [1, 2], ['a'], () => {}, new Error('x'), new Date(0), new Map([['a', 1]]), new (class A {
            constructor() {
                this.a = 1
            }
        })()]) {
            let err
            assert.strict.doesNotThrow(() => {
                err = genErr('E', 'm', ex)
            })
            assert.strict.deepStrictEqual(Object.keys(err), ['code'])
        }
        for (let h of hostileValues()) {
            let err
            assert.strict.doesNotThrow(() => {
                err = genErr('E', 'm', h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, Object.keys(err)], [h.name, ['code']])
        }
        //部分鍵讀取拋錯: 整份不採用(原子)
        let ex = { a: 1 }
        Object.defineProperty(ex, 'b', {
            get() {
                throw new Error('boom')
            },
            enumerable: true
        })
        let err = genErr('E', 'm', ex)
        assert.strict.deepStrictEqual(Object.keys(err), ['code'])
        assert.strict.deepStrictEqual(err.a, undefined)
    })

    it(`列5: code、message須為非空原始字串, 否則拋固定訊息之Error(不帶值)`, function() {
        let bads = [undefined, null, '', 0, 1, true, {}, [], ['E'], new String('E'), () => 'E', 1n, Symbol('E')]
        for (let c of bads) {
            assert.strict.throws(() => genErr(c, 'm'), (e) => e instanceof Error && e.message === 'invalid code: must be a non-empty string')
        }
        for (let m of bads) {
            assert.strict.throws(() => genErr('E', m), (e) => e instanceof Error && e.message === 'invalid message: must be a non-empty string')
        }
        //code先於message檢查
        assert.strict.throws(() => genErr('', ''), { message: 'invalid code: must be a non-empty string' })
        //惡意值: 拋固定訊息, 不因讀取而拋其他錯
        for (let h of hostileValues()) {
            assert.strict.throws(() => genErr(h.value, 'm'), { message: 'invalid code: must be a non-empty string' }, h.name)
            assert.strict.throws(() => genErr('E', h.value), { message: 'invalid message: must be a non-empty string' }, h.name)
        }
        //code、message無效時不讀extra
        let n = 0
        let ex = {}
        Object.defineProperty(ex, 'v', {
            get() {
                n++
                return 1
            },
            enumerable: true
        })
        assert.strict.throws(() => genErr('', 'm', ex))
        assert.strict.deepStrictEqual(n, 0)
    })

    it(`列5: 空白字串、含換行之字串為有效(只要求非空)`, function() {
        assert.strict.deepStrictEqual(genErr(' ', 'm').code, ' ')
        assert.strict.deepStrictEqual(genErr('E', 'line1\nline2').message, 'line1\nline2')
    })

    it(`列6: 堆疊自呼叫端起算(不含genErr之框)`, function() {
        function callerFrameMarkerWs920b() {
            return genErr('E', 'm')
        }
        let err = callerFrameMarkerWs920b()
        let lines = String(err.stack).split('\n')
        assert.strict.deepStrictEqual(lines[0], 'Error: m')
        assert.strict.ok(lines[1].indexOf('callerFrameMarkerWs920b') >= 0, lines[1])
        assert.strict.ok(String(err.stack).indexOf('at genErr') < 0, err.stack)
    })

    it(`可被throw與以code判別; JSON序列化含code與一般欄位`, function() {
        try {
            throw genErr('E_TIMEOUT', 'timeout', { ms: 1000 })
        }
        catch (e) {
            assert.strict.deepStrictEqual([e.code, e.ms], ['E_TIMEOUT', 1000])
            assert.strict.deepStrictEqual(JSON.parse(JSON.stringify(e)), { ms: 1000, code: 'E_TIMEOUT' })
        }
    })

})
