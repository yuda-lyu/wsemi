import assert from 'assert'
import vm from 'vm'
import isPlainObj from '../src/isPlainObj.mjs'
import * as nsSelf from '../src/isPlainObj.mjs'
import { hostileValues, revoked, boom } from './tools/hostileValues.mjs'


//第774項(排程第770項; ws774審計報告§3.1、主控補充「isPlainObj對外」; dspec〈輸入參數之檢測機制〉表O1、§4 V4)
//  需求(斷言註解以此編號對應):
//  P1 一般物件: 原型為Object.prototype或null, 或他realm之原生Object原型 → true
//  P2 判定只看原型: 不讀Symbol.toStringTag(偽標籤、讀取標籤即拋錯者照判), 陣列、函數、Date、Map、類別實例等 → false
//  P3 永不拋錯: 判型拋錯(已撤銷之Proxy、getPrototypeOf陷阱拋錯)回false
//  P4 不寫入受檢物、不呼叫存取器: Proxy只觸發getPrototypeOf(他realm原型者另觸發該原型之getPrototypeOf與getOwnPropertyDescriptor)
//  P5 載入時取得之內建: 其後改寫全域之Object.getPrototypeOf等不影響


//counting, 計數陷阱之Proxy
let TRAPS = ['get', 'set', 'has', 'ownKeys', 'getPrototypeOf', 'getOwnPropertyDescriptor', 'defineProperty', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']
let counting = (target) => {
    let cnt = {}
    let h = {}
    for (let t of TRAPS) {
        h[t] = (...a) => {
            cnt[t] = (cnt[t] || 0) + 1
            return Reflect[t](...a)
        }
    }
    return { p: new Proxy(target, h), cnt }
}


describe(`isPlainObj`, function() {

    describe(`P1 一般物件為true`, function() {

        let cases = [
            ['{}', () => ({})],
            ['{ a: 1 }', () => ({ a: 1 })],
            ['Object.create(null)', () => Object.create(null)],
            ['new Object()', () => new Object()], // eslint-disable-line no-new-object
            ['Object.create(Object.prototype)', () => Object.create(Object.prototype)],
            ['frozen', () => Object.freeze({ a: 1 })],
            ['sealed', () => Object.seal({ a: 1 })],
            ['non-extensible null prototype', () => Object.preventExtensions(Object.create(null))],
            ['other realm {}', () => vm.runInNewContext('({ a: 1 })')],
            ['other realm Object.create(null)', () => vm.runInNewContext('Object.create(null)')],
            ['other realm new Object()', () => vm.runInNewContext('new Object()')],
            ['JSON.parse', () => JSON.parse('{"a":1}')],
            ['Proxy of {} without traps', () => new Proxy({}, {})],
            ['Proxy whose get throws', () => new Proxy({ a: 1 }, { get: boom })],
            ['Proxy whose ownKeys throws', () => new Proxy({ a: 1 }, { ownKeys: boom })],
            ['Proxy whose getOwnPropertyDescriptor throws', () => new Proxy({ a: 1 }, { getOwnPropertyDescriptor: boom })],
            ['arguments object (prototype is Object.prototype)', function() {
                return arguments
            }],
            ['module namespace object (prototype is null)', () => nsSelf],
        ]
        for (let [title, mk] of cases) {
            it(`${title} → true`, function() {
                assert.strict.deepStrictEqual(isPlainObj(mk()), true)
            })
        }

    })

    describe(`P2 只看原型, 非一般物件為false`, function() {

        it(`帶偽Symbol.toStringTag之一般物件仍為true; 讀取標籤即拋錯之一般物件為true(不讀標籤)`, function() {
            assert.strict.deepStrictEqual([
                isPlainObj({ [Symbol.toStringTag]: 'Array' }),
                isPlainObj({ [Symbol.toStringTag]: 'Map' }),
                isPlainObj(Object.defineProperty({}, Symbol.toStringTag, { value: 'Date', writable: false })),
                isPlainObj({
                    get [Symbol.toStringTag]() {
                        throw new Error('boom')
                    },
                }),
            ], [true, true, true, true])
        })

        it(`原始值與null、undefined為false`, function() {
            for (let v of [undefined, null, 0, 1, NaN, '', 'x', true, false, Symbol('s'), 10n]) {
                assert.ok(isPlainObj(v) === false, typeof v)
            }
        })

        class C {
            constructor() {
                this.a = 1
            }
        }
        let cases = [
            ['array', () => []],
            ['array of another realm', () => vm.runInNewContext('[]')],
            ['function', () => function() {}],
            ['arrow function', () => () => {}],
            ['class', () => C],
            ['class instance', () => new C()],
            ['class instance of another realm', () => vm.runInNewContext('new (class D {})()')],
            ['Object.create(class instance)', () => Object.create(new C())],
            ['Object.create({}) (prototype chain of 2)', () => Object.create({})],
            ['Object.create(Object.create(null)) (prototype without constructor)', () => Object.create(Object.create(null))],
            ['Map', () => new Map()],
            ['Set', () => new Set()],
            ['Date', () => new Date()],
            ['RegExp', () => /a/],
            ['Error', () => new Error('x')],
            ['Promise', () => Promise.resolve()],
            ['Number wrapper', () => new Number(1)], // eslint-disable-line no-new-wrappers
            ['String wrapper', () => new String('a')], // eslint-disable-line no-new-wrappers
            ['Uint8Array', () => new Uint8Array(2)],
            ['Buffer', () => Buffer.from('a')],
            ['ArrayBuffer', () => new ArrayBuffer(2)],
            ['Proxy of []', () => new Proxy([], {})],
            ['Proxy whose getPrototypeOf returns Array.prototype', () => new Proxy({}, { getPrototypeOf: () => Array.prototype })],
        ]
        for (let [title, mk] of cases) {
            it(`${title} → false`, function() {
                assert.strict.deepStrictEqual(isPlainObj(mk()), false)
            })
        }

        it(`他realm判定看原型之constructor: 自有資料屬性且為原生Object才算(綁定之Object、包裝Object之Proxy、自寫函數、存取器皆為false)`, function() {
            let mk = (desc) => Object.create(Object.create(null, { constructor: desc }))
            assert.strict.deepStrictEqual([
                isPlainObj(mk({ value: Object })), //結構同他realm之Object.prototype(只檢constructor), 判為一般物件
                isPlainObj(mk({ value: Object.bind(null) })),
                isPlainObj(mk({ value: new Proxy(Object, {}) })),
                isPlainObj(mk({ value: function Object() {} })),
                isPlainObj(mk({ value: 'Object' })),
            ], [true, false, false, false, false])
        })

    })

    describe(`P3 永不拋錯`, function() {

        it(`惡意值集: 不拋錯且回布林; 型別無法判定者(已撤銷之Proxy、陷阱全拋錯之Proxy)為false, 讀取標籤即拋錯之一般物件為true`, function() {
            for (let h of hostileValues()) {
                let r
                assert.doesNotThrow(() => {
                    r = isPlainObj(h.value)
                }, h.name)
                assert.ok(typeof r === 'boolean', h.name)
                if (h.unjudgeable) {
                    assert.ok(r === (h.name === 'toStringTag-getter-throws'), h.name)
                }
            }
        })

        it(`getPrototypeOf陷阱拋錯、已撤銷之Proxy、他realm原型之判定中拋錯(原型為Proxy)皆為false`, function() {
            let protoProxy = new Proxy(Object.create(null), { getOwnPropertyDescriptor: boom })
            assert.strict.deepStrictEqual([
                isPlainObj(new Proxy({}, { getPrototypeOf: boom })),
                isPlainObj(revoked({})),
                isPlainObj(Object.create(protoProxy)),
                isPlainObj(Object.create(new Proxy(Object.create(null), { getPrototypeOf: boom }))),
            ], [false, false, false, false])
        })

    })

    describe(`P4 不寫入、不呼叫存取器`, function() {

        it(`包裝一般物件之Proxy: 只觸發getPrototypeOf一次(不讀Symbol.toStringTag、不set、不deleteProperty)`, function() {
            let { p, cnt } = counting({ a: 1 })
            assert.strict.deepStrictEqual(isPlainObj(p), true)
            assert.strict.deepStrictEqual(cnt, { getPrototypeOf: 1 })
        })

        it(`原型為存取器constructor之物件: 存取器不被呼叫, 判為false`, function() {
            let n = 0
            let proto = Object.create(null, {
                constructor: {
                    get() {
                        n++
                        return Object
                    },
                },
            })
            assert.strict.deepStrictEqual([isPlainObj(Object.create(proto)), n], [false, 0])
        })

        it(`原型為Proxy時只觸發其getPrototypeOf與getOwnPropertyDescriptor('constructor')各一次`, function() {
            let { p, cnt } = counting(Object.create(null, { constructor: { value: Object } }))
            assert.strict.deepStrictEqual(isPlainObj(Object.create(p)), true)
            assert.strict.deepStrictEqual(cnt, { getPrototypeOf: 1, getOwnPropertyDescriptor: 1 })
        })

    })

    describe(`P5 載入時取得之內建`, function() {

        it(`改寫全域之Object.getPrototypeOf、Object.getOwnPropertyDescriptor、Function.prototype.toString後判定不變`, function() {
            let saved = [Object.getPrototypeOf, Object.getOwnPropertyDescriptor, Function.prototype.toString]
            let r
            try {
                Object.getPrototypeOf = () => Array.prototype
                Object.getOwnPropertyDescriptor = boom
                Function.prototype.toString = () => 'x' // eslint-disable-line no-extend-native
                r = [isPlainObj({}), isPlainObj([]), isPlainObj(vm.runInNewContext('({})'))]
            }
            finally {
                [Object.getPrototypeOf, Object.getOwnPropertyDescriptor] = saved
                Function.prototype.toString = saved[2] // eslint-disable-line no-extend-native
            }
            assert.strict.deepStrictEqual(r, [true, false, true])
        })

    })

})
