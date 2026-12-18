import assert from 'assert'
import setOwnKey from '../src/setOwnKey.mjs'


//規格: 第1332項(使用者裁示: 收進wsemi, 只對'__proto__'用defineProperty); 介面見setOwnKey之JSDoc
describe(`setOwnKey`, function() {

    let MSG_O = 'invalid o: must be an object'
    let MSG_K = 'invalid k: must be a string or a symbol'

    it(`should write '__proto__' as an own enumerable writable configurable data property without changing the prototype`, function() {
        let o = {}
        let v = { p: 1 }
        assert.strict.strictEqual(setOwnKey(o, '__proto__', v), undefined)
        assert.strict.strictEqual(Object.getPrototypeOf(o), Object.prototype)
        assert.strict.deepStrictEqual(Object.keys(o), ['__proto__'])
        assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptor(o, '__proto__'), { value: v, writable: true, enumerable: true, configurable: true })
        setOwnKey(o, '__proto__', 'x') //覆寫既有之自有欄位
        assert.strict.strictEqual(Object.getOwnPropertyDescriptor(o, '__proto__').value, 'x')
        assert.strict.strictEqual(Object.getPrototypeOf(o), Object.prototype)
    })

    it(`should write a normal key, keep 'a.b' and 'a[0]' literal, and write 'constructor' and 'prototype'`, function() {
        let o = {}
        setOwnKey(o, 'x', 1)
        setOwnKey(o, 'a.b', 2)
        setOwnKey(o, 'a[0]', 3)
        setOwnKey(o, '', 4)
        setOwnKey(o, 'constructor', 5)
        setOwnKey(o, 'prototype', 6)
        assert.strict.deepStrictEqual(o, { 'x': 1, 'a.b': 2, 'a[0]': 3, '': 4, 'constructor': 5, 'prototype': 6 })
        setOwnKey(o, 'x', undefined)
        assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(o, 'x'), true)
        assert.strict.strictEqual(o.x, undefined)
    })

    it(`should write a Symbol key`, function() {
        let o = {}
        let s = Symbol('k')
        setOwnKey(o, s, 7)
        assert.strict.strictEqual(o[s], 7)
        assert.strict.deepStrictEqual(Object.keys(o), [])
        assert.strict.deepStrictEqual(Object.getOwnPropertySymbols(o), [s])
    })

    it(`should run a setter on the prototype (normal assignment for keys other than '__proto__')`, function() {
        let got = []
        let proto = {
            set w(v) { // eslint-disable-line accessor-pairs
                got.push(v)
            },
        }
        let o = Object.create(proto)
        setOwnKey(o, 'w', 'a')
        assert.strict.deepStrictEqual(got, ['a'])
        assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(o, 'w'), false)
    })

    it(`should keep an accessor (Vue 2 style reactive key) and notify it`, function() {
        let notified = []
        let val = 1
        let o = {}
        Object.defineProperty(o, 'r', {
            enumerable: true,
            configurable: true,
            get: () => val,
            set: (v) => {
                notified.push(v)
                val = v
            }
        })
        setOwnKey(o, 'r', 2)
        assert.strict.deepStrictEqual(notified, [2])
        assert.strict.strictEqual(typeof Object.getOwnPropertyDescriptor(o, 'r').set, 'function')
    })

    it(`should accept arrays (length is writable), functions and class instances`, function() {
        let a = [1, 2, 3]
        setOwnKey(a, 'length', 1)
        assert.strict.deepStrictEqual(a, [1])
        setOwnKey(a, '1', 'b')
        assert.strict.deepStrictEqual(a, [1, 'b'])
        let f = () => {}
        setOwnKey(f, 'x', 1)
        assert.strict.strictEqual(f.x, 1)
        class C {}
        let c = new C()
        setOwnKey(c, 'y', 2)
        assert.strict.strictEqual(c.y, 2)
        setOwnKey(a, '__proto__', 'p')
        assert.strict.strictEqual(Object.getPrototypeOf(a), Array.prototype)
        assert.strict.strictEqual(Object.getOwnPropertyDescriptor(a, '__proto__').value, 'p')
    })

    it(`should throw the fixed message for a non-object o (null, undefined, primitives), without echoing the value`, function() {
        for (let o of [undefined, null, 0, 1, NaN, '', 'secret', true, false, 1n, Symbol('s')]) {
            assert.throws(() => setOwnKey(o, 'a', 1), { message: MSG_O }, String(o))
        }
    })

    it(`should throw the fixed message for k that is neither a string nor a symbol, without writing`, function() {
        let o = {}
        // eslint-disable-next-line no-new-wrappers
        for (let k of [undefined, null, 0, 1, true, 1n, {}, [], ['a'], new String('a'), () => {}]) {
            assert.throws(() => setOwnKey(o, k, 1), { message: MSG_K })
        }
        assert.strict.deepStrictEqual(Object.keys(o), [])
        assert.strict.deepStrictEqual(Object.getOwnPropertySymbols(o), [])
    })

    it(`should let the native error through when the write itself fails (frozen object, setter throws)`, function() {
        assert.throws(() => setOwnKey(Object.freeze({}), 'a', 1), TypeError)
        assert.throws(() => setOwnKey(Object.preventExtensions({}), '__proto__', 1), TypeError)
        let o = {}
        Object.defineProperty(o, 'e', { // eslint-disable-line accessor-pairs
            set: () => {
                throw new Error('from setter')
            }
        })
        assert.throws(() => setOwnKey(o, 'e', 1), { message: 'from setter' })
    })

})
