import assert from 'assert'
import getltdtkeys from '../src/getltdtkeys.mjs'


describe(`getltdtkeys 列物件只依自有鍵(R-OBJ-ITER-01 候選11)`, function() {

    it(`should return the own keys of a row that fakes Arguments with a non-writable Symbol.toStringTag`, function() {
        //lodash keys 對不可寫偽稱 Arguments 之物件走 baseTimes(length), 修前得 ['0','1','a']
        let row = Object.defineProperty({ a: 1, length: 2 }, Symbol.toStringTag, { value: 'Arguments' })
        assert.strict.deepStrictEqual(getltdtkeys([row]), ['a', 'length'])
        assert.strict.deepStrictEqual(getltdtkeys([{ x: 1 }, row, { y: 2 }]), ['x', 'a', 'length', 'y'])
    })

    it(`should return the own keys of a row that fakes Array or Arguments with a writable tag`, function() {
        assert.strict.deepStrictEqual(getltdtkeys([{ a: 1, length: 2, [Symbol.toStringTag]: 'Arguments' }]), ['a', 'length'])
        assert.strict.deepStrictEqual(getltdtkeys([{ a: 1, length: 2, [Symbol.toStringTag]: 'Array' }]), ['a', 'length'])
    })

    it(`should treat length as an ordinary key of a row (any non-negative integer, small values)`, function() {
        assert.strict.deepStrictEqual(getltdtkeys([{ length: 2, a: 'x' }]), ['length', 'a'])
        assert.strict.deepStrictEqual(getltdtkeys([{ length: 0, a: 'x' }, { length: 1000, b: 'y' }]), ['length', 'a', 'b'])
        assert.strict.deepStrictEqual(getltdtkeys([{ a: 1, length: -0 }]), ['a', 'length'])
    })

    //規格: 使用者2026-11-14裁定(裁定表〈六〉): 列為字串、陣列、TypedArray、函數者不貢獻鍵(只有非陣列、非函數之物件列貢獻); 原陣列列取索引鍵(含空洞)、字串列取字元索引鍵
    it(`should take no keys from rows that are arrays (including holes), strings, typed arrays, functions, null and primitives`, function() {
        assert.strict.deepStrictEqual(getltdtkeys([[1, 2]]), [])
        assert.strict.deepStrictEqual(getltdtkeys([[, 1]]), []) // eslint-disable-line no-sparse-arrays
        assert.strict.deepStrictEqual(getltdtkeys([new Uint8Array(2)]), [])
        assert.strict.deepStrictEqual(getltdtkeys([new DataView(new ArrayBuffer(2))]), [])
        assert.strict.deepStrictEqual(getltdtkeys([null, undefined, 5, true, 'ab', Object('ab'), { a: 1 }]), ['a'])
        let fn = () => 1
        fn.k = 1 //函數之自有鍵亦不取
        assert.strict.deepStrictEqual(getltdtkeys([fn, { b: 2 }]), ['b'])
        assert.strict.deepStrictEqual(getltdtkeys([new Map([['k', 1]]), new Date(0), /a/, () => 1]), [])
    })

    it(`should return the own enumerable string keys of class instances, null-prototype rows and rows with inherited keys`, function() {
        class Foo {
            constructor() {
                this.a = 1
            }
        }
        let np = Object.create(null)
        np.n = 1
        let inh = Object.create({ p: 1 })
        inh.q = 2
        assert.strict.deepStrictEqual(getltdtkeys([new Foo(), np, inh]), ['a', 'n', 'q'])
    })

    it(`should return the same keys as the lodash keys on 500 random rows without length keys`, function() {
        let seed = 20261020
        let rnd = () => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return seed / 2147483648
        }
        let names = ['a', 'b', 'c', '0', '1', '10', 'constructor', 'toString', 'x y', '中文']
        let rows = []
        for (let i = 0; i < 500; i++) {
            let o = {}
            let n = Math.floor(rnd() * 5)
            for (let j = 0; j < n; j++) {
                o[names[Math.floor(rnd() * names.length)]] = j
            }
            rows.push(o)
        }
        let expected = []
        for (let o of rows) {
            for (let k of Object.keys(o)) {
                if (!expected.includes(k)) {
                    expected.push(k)
                }
            }
        }
        assert.strict.deepStrictEqual(getltdtkeys(rows), expected)
    })

})

describe(`getltdtkeys`, function() {
    let k
    let o = {}

    k = 1
    o[k] = {
        in: [{ a: 123, b: 'xyz', c: '45op', d: null }, { a: 123.456, b: 'xyz', d: '45op', e: '' }],
        out: ['a', 'b', 'c', 'd', 'e']
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${o[k].in}`, function() {
        k = 1
        let r = getltdtkeys(o[k].in)
        let rr = o[k].out
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input { a: 123, b: 'xyz', c: '45op', d: null }`, function() {
        let r = getltdtkeys({ a: 123, b: 'xyz', c: '45op', d: null })
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return '' when input ''`, function() {
        let r = getltdtkeys('')
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return '' when input []`, function() {
        let r = getltdtkeys([])
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return '' when input {}`, function() {
        let r = getltdtkeys({})
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return '' when input null`, function() {
        let r = getltdtkeys(null)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return '' when input undefined`, function() {
        let r = getltdtkeys(undefined)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return '' when input NaN`, function() {
        let r = getltdtkeys(NaN)
        assert.strict.deepStrictEqual(r, [])
    })

    //String包裝物件之列不貢獻鍵, 以內部槽判定而不看原型與標籤; 沒有自有屬性length者先行排除(R-ELEM-LEVEL-01)
    it(`should ignore a String object whatever its prototype, tag or length, and keep the keys of objects that only look like one`, function() {
        let S = (s) => Object.assign(new String(s), { x: 1 }) // eslint-disable-line no-new-wrappers
        let strs = [
            S('ab'),
            S(''), //空字串: 沒有索引鍵
            Object.setPrototypeOf(S('ab'), Object.prototype),
            Object.setPrototypeOf(S(''), null),
            Object.defineProperty(S('ab'), Symbol.toStringTag, { value: 'Object' }),
        ]
        for (let v of strs) {
            assert.strict.deepStrictEqual(getltdtkeys([{ a: 1 }, v, { b: 1 }]), ['a', 'b'])
        }
        let boom = () => {
            throw new Error('x')
        }
        let objs = [
            Object.assign(Object.create(String.prototype), { k: 1 }),
            { [Symbol.toStringTag]: 'String', k: 1 },
            Object.defineProperty({ k: 1 }, 'length', { value: 2, enumerable: false }),
            Object.defineProperty({ k: 1 }, 'length', { get: boom, enumerable: false }), //不讀取其值
            Object.assign(Object.create({ length: 1, up: 1 }), { k: 1 }),
            new Proxy({ k: 1 }, { getOwnPropertyDescriptor: (t, p) => (p === 'length' ? boom() : Reflect.getOwnPropertyDescriptor(t, p)) }), //查length之陷阱拋錯者仍取其鍵
        ]
        for (let v of objs) {
            assert.strict.deepStrictEqual(getltdtkeys([{ a: 1 }, v, { b: 1 }]), ['a', 'k', 'b'])
        }
        assert.strict.deepStrictEqual(getltdtkeys([{ length: 2, k: 1 }]), ['length', 'k'])
        assert.strict.deepStrictEqual(getltdtkeys([new Proxy(S('ab'), {})]), ['0', '1', 'x']) //代理物件沒有字串之內部槽
    })

    it(`should not test the internal slot by a thrown error for a row that has no own length`, function() {
        //逐列以拋錯判定占大部分時間: 以替換後之方法計次, 不以耗時判定
        let old = Object.getOwnPropertyDescriptor(String.prototype, 'valueOf')
        let n = 0
        let r = null
        try {
            Object.defineProperty(String.prototype, 'valueOf', { // eslint-disable-line no-extend-native -- 計次, finally還原
                ...old,
                value: function() {
                    n++
                    return old.value.call(this)
                },
            })
            r = [getltdtkeys([{ a: 1 }, { b: 1 }, Object.create(null)]), n, getltdtkeys([{ length: 1 }]), n]
        }
        finally {
            Object.defineProperty(String.prototype, 'valueOf', old) // eslint-disable-line no-extend-native -- 還原
        }
        assert.strict.deepStrictEqual(r, [['a', 'b'], 0, ['length'], 1]) //對照: 有length者才判定
    })

})
