import assert from 'assert/strict'
import vm from 'vm'
import cloneData from '../src/cloneData.mjs'
import { boom, withGetter, revoked, partialProxy } from './tools/hostileValues.mjs'


//cloneData之opt.skipUnreadable(R-CLONE-DATA-01規則10): 恰為true時略過讀取即拋錯之部分, 其餘照複製; 未給與其他值者照舊拋錯


let T = { skipUnreadable: true }


class Pt {

    constructor(x) {
        this.x = x
    }

}


describe('cloneData opt.skipUnreadable', function() {

    it('leaves out the key whose getter throws, at any depth, and copies the rest', function() {
        let sym = Symbol('s')
        let o = { a: 1, b: withGetter({ ok: [1, { z: 2 }] }, 'bad'), c: withGetter({ k: 1 }, sym) }
        let r = cloneData(o, T)
        assert.deepEqual(r, { a: 1, b: { ok: [1, { z: 2 }] }, c: { k: 1 } })
        assert.deepEqual(Reflect.ownKeys(r.b), ['ok'])
        assert.deepEqual(Reflect.ownKeys(r.c), ['k'])
        assert.ok(r.b !== o.b && r.b.ok !== o.b.ok && r.b.ok[1] !== o.b.ok[1], 'a copy')
        assert.throws(() => cloneData(o), /^Error: boom$/) //未給者原樣拋出
    })

    it('an array element that can not be read becomes undefined: same length, no shift', function() {
        for (let i of [0, 1, 2]) {
            let v = withGetter([10, 11, 12], i)
            let r = cloneData(v, T)
            let want = [10, 11, 12]
            want[i] = undefined
            assert.deepEqual(r, want)
            assert.ok(Object.hasOwn(r, i), 'an own element, not a hole')
            assert.throws(() => cloneData(v), /^Error: boom$/)
        }
        assert.deepEqual(cloneData({ list: partialProxy([1, { a: 2 }, 3], [], ['1']) }, T), { list: [1, undefined, 3] })
    })

    it('a value that can not be read as a whole counts as unreadable where it is', function() {
        for (let bad of [revoked({}), revoked([]), partialProxy({ q: 1 }, ['ownKeys']), partialProxy({ q: 1 }, ['getOwnPropertyDescriptor']), partialProxy([1, 2], [], ['length']), new Proxy({ q: 1 }, { get: boom })]) {
            assert.deepEqual(cloneData({ a: bad, b: 1 }, T), { b: 1 })
            assert.deepEqual(cloneData([1, bad, 3], T), [1, undefined, 3])
            assert.deepEqual(cloneData(new Map([['k', bad], ['m', { a: 1 }]]), T), new Map([['m', { a: 1 }]]))
            assert.deepEqual([...cloneData(new Set([bad, 1]), T)], [1])
            assert.equal(cloneData(bad, T), undefined)
            assert.throws(() => cloneData({ a: bad, b: 1 }))
        }
        //長度不可信之陣列(NaN), 走訪會成空陣列, 故同讀不到
        assert.deepEqual(cloneData({ a: new Proxy([1, 2], { get: (t, k) => (k === 'length' ? NaN : t[k]) }), b: 1 }, T), { b: 1 })
    })

    it('a key inside a Map value or a Set member is skipped alone; an own getter on a Map or Date too', function() {
        let r = cloneData(new Map([['k', withGetter({ ok: 1 }, 'bad')]]), T)
        assert.deepEqual([...r], [['k', { ok: 1 }]])
        assert.deepEqual([...cloneData(new Set([withGetter({ ok: 1 }, 'bad')]), T)], [{ ok: 1 }])
        let m = cloneData(withGetter(new Map([[1, 2]]), 'bad'), T)
        assert.deepEqual([[...m], Object.keys(m)], [[[1, 2]], []])
        let d = cloneData(withGetter(new Date(5), 'bad'), T)
        assert.deepEqual([d.getTime(), Object.keys(d)], [5, []])
    })

    it('keys that decide the kind of copy (constructor, length) may throw as well', function() {
        let r = cloneData(withGetter(new Pt(1), 'constructor'), T)
        assert.ok(Object.getPrototypeOf(r) === Pt.prototype, 'same prototype')
        assert.deepEqual(Object.keys(r), ['x'])
        assert.deepEqual(cloneData(withGetter({ a: 1 }, 'constructor'), T), { a: 1 })
        assert.deepEqual(cloneData(withGetter({ a: 1 }, 'length'), T), { a: 1 })
        let n = cloneData(withGetter(Object.assign(Object.create(null), { a: 1 }), 'constructor'), T)
        assert.deepEqual(n, { a: 1 }) //無原型者之複本為一般物件, 同未給時
        class Arr2 extends Array {}
        let a = cloneData(withGetter(Arr2.from([5, 6]), 0), T)
        assert.ok(Object.getPrototypeOf(a) === Arr2.prototype && a.length === 2 && a[0] === undefined && a[1] === 6)
        assert.deepEqual(cloneData(withGetter([], 'constructor'), T), []) //空陣列仍為空
    })

    it('circular and shared references are kept', function() {
        let o = withGetter({ a: 1 }, 'bad')
        o.self = o
        o.list = [o, revoked({}), o]
        let r = cloneData(o, T)
        assert.ok(r !== o && r.self === r && r.list[0] === r && r.list[2] === r && r.list[1] === undefined && r.list.length === 3)
        let s = { k: 1 }
        let q = cloneData([s, s, revoked({})], T)
        assert.ok(q[0] === q[1] && q[0] !== s)
    })

    it('data that can be read gives the same copy as without the option', function() {
        let fn = () => 1
        let err = new Error('x')
        let key = { id: 1 }
        let Ps = function() {}
        Ps.prototype = { constructor: Ps, a: 1 }
        let argsOf = function() {
            return arguments // eslint-disable-line prefer-rest-params
        }
        let o = {
            n: null,
            u: undefined,
            z: -0,
            big: BigInt(2),
            s: 'a',
            fn,
            err,
            date: Object.assign(new Date(7), { own: { a: 1 } }),
            re: /a/gi,
            num: Object(3),
            str: Object('ab'),
            sparse: [1, , { a: 1 }], // eslint-disable-line no-sparse-arrays
            map: new Map([[key, { v: 1 }], ['b', [1]]]),
            set: new Set([1, { c: 1 }]),
            u8: new Uint8Array([1, 2, 3]).subarray(1),
            pt: new Pt({ k: [1] }),
            match: 'xaby'.match(/a(b)/),
            args: argsOf(1, { a: 2 }),
            nul: Object.assign(Object.create(null), { a: { b: 1 } }),
            other: vm.runInNewContext('({ a: [1, new Map([[1, { b: 2 }]])] })'),
            [Symbol.for('wsemi-test')]: { q: 1 },
            like: { length: 2, 0: 'a' },
            own: Object.assign(new Pt(1), { constructor: 5 }), //自有之constructor不是函數
            proto: Ps.prototype, //本身為某類別之原型
        }
        let a = cloneData(o)
        let b = cloneData(o, T)
        assert.deepEqual(b, a)
        assert.deepEqual(Reflect.ownKeys(b), Reflect.ownKeys(a))
        assert.ok(Object.hasOwn(b.sparse, 1) === Object.hasOwn(a.sparse, 1))
        assert.ok(b.fn === fn && b.err === err && [...b.map.keys()][0] === key && b.map.get(key) !== o.map.get(key))
        assert.ok(b.u8.buffer !== o.u8.buffer && b.u8.byteLength === 2 && b.u8.byteOffset === 0)
        assert.ok(b.match.index === 1 && b.match.input === 'xaby')
        assert.ok(Object.getPrototypeOf(b.other.a) === Object.getPrototypeOf(o.other.a) && Object.getPrototypeOf(b.nul) === Object.prototype)
        //原資料不變
        b.pt.x.k[0] = 9
        b.map.get(key).v = 9
        b.date.own.a = 9
        assert.deepEqual([o.pt.x.k[0], o.map.get(key).v, o.date.own.a], [1, 1, 1])
    })

    it('getters run in the same order and as often as without the option', function() {
        let logs = [undefined, T].map((opt) => {
            let log = []
            let g = (name, val) => {
                let get = () => {
                    log.push(name)
                    return val
                }
                return { enumerable: true, get }
            }
            let inner = Object.defineProperties({}, { p: g('a.p', { z: 1 }), q: g('a.q', 2) })
            let m = Object.defineProperties(new Map([[1, Object.defineProperties({}, { s: g('m.1.s', 1) })]]), { own: g('m.own', 1) })
            cloneData(Object.defineProperties({}, { a: g('a', inner), m: g('m', m), c: g('c', 3) }), opt)
            return log
        })
        assert.deepEqual(logs[1], ['a', 'a.p', 'a.q', 'm', 'm.1.s', 'm.own', 'c'])
        assert.deepEqual(logs[0], logs[1])
    })

    it('together with keepInstance: class instances are handed back as they are, the rest is copied without the bad keys', function() {
        let pt = withGetter(new Pt(1), 'bad')
        let r = cloneData(withGetter({ pt, o: { a: 1 }, gone: revoked({}) }, 'bad'), { keepInstance: true, skipUnreadable: true })
        assert.ok(r.pt === pt, 'the same instance')
        assert.deepEqual(Object.keys(r), ['pt', 'o'])
        //交回原物件者不走訪, 其內讀取即拋錯之鍵仍在
        let f = withGetter(() => 1, 'bad')
        assert.ok(cloneData({ f }, T).f === f)
        assert.throws(() => cloneData({ f }, T).f.bad, /^Error: boom$/)
    })

    it('an inherited setter that throws does not lose the key', function() {
        class Fix {

            constructor() {
                Object.defineProperty(this, 'v', { value: 7, enumerable: true, writable: true, configurable: true })
            }

            get v() {
                return 0
            }

        }
        assert.throws(() => cloneData(new Fix()), TypeError) //原型上只有getter, 寫入拋錯
        assert.equal(cloneData(new Fix(), T).v, 7)
        assert.deepEqual(Object.getOwnPropertyDescriptor(cloneData(new Fix(), T), 'v'), { value: 7, writable: true, enumerable: true, configurable: true })
    })

    it('a Map or Set subclass that overrides set or add: members are put in as they are, so their content filled in later is there', function() {
        class M2 extends Map {

            set(k, v) {
                return super.set(k, { ...v })
            }

        }
        class S2 extends Set {

            add(v) {
                return super.add({ ...v })
            }

        }
        let m = new M2([['k', { id: 7, in: { a: 1 } }]])
        let s = new S2([{ id: 8 }])
        for (let opt of [undefined, T]) {
            let r = cloneData({ m, s }, opt)
            assert.deepEqual([...r.m], [['k', { id: 7, in: { a: 1 } }]])
            assert.deepEqual([...r.s], [{ id: 8 }])
            assert.ok(Object.getPrototypeOf(r.m) === M2.prototype && Object.getPrototypeOf(r.s) === S2.prototype)
            assert.ok(r.m.get('k') !== m.get('k') && r.m.get('k').in !== m.get('k').in)
        }
        m.self = m //循環
        let r = cloneData(m, T)
        assert.ok(r.self === r && r.get('k').id === 7)
    })

    it('a subclass of a built-in value is created by its own constructor, as without the option', function() {
        let mk = (C, ...args) => new (class extends C {

            #tag = 'own'

            tag() {
                return this.#tag //未經建構子建立者拋錯
            }

        })(...args)
        for (let v of [mk(Map, [['k', { a: 1 }]]), mk(Set, [1]), mk(Date, 5), mk(RegExp, 'a', 'g'), mk(Number, 3), mk(String, 'ab'), mk(Boolean, true)]) {
            for (let opt of [undefined, T]) {
                let r = cloneData({ v }, opt).v
                assert.ok(r !== v && r.tag() === 'own')
                assert.deepEqual(r.valueOf(), v.valueOf())
            }
        }
    })

    it('a Map or Set whose constructor gives another kind of object: members go in through the set or add of that object', function() {
        let own = (v, f) => Object.defineProperty(v, 'constructor', { value: f })
        let m = own(new Map([['k', { a: 1 }], ['q', 2]]), function() {
            return {
                got: [],
                set(k, v) {
                    this.got.push([k, v])
                }
            }
        })
        let s = own(new Set([{ a: 1 }, 2]), function() {
            return {
                got: [],
                add(v) {
                    this.got.push(v)
                }
            }
        })
        for (let opt of [undefined, T]) {
            assert.deepEqual(cloneData(m, opt).got, [['k', { a: 1 }], ['q', 2]])
            assert.deepEqual(cloneData(s, opt).got, [{ a: 1 }, 2])
        }
    })

    it('a built-in value whose own constructor can not be read, or whose class can not be created without arguments, keeps its kind, prototype and content', function() {
        class M3 extends Map {

            constructor(vs) {
                super(vs.slice())
            }

        }
        let sym = Symbol('q')
        let re = /a(b)/gi
        re.lastIndex = 2
        let vs = [
            [new Map([[1, { a: 2 }]]), (r) => [...r], [[1, { a: 2 }]]],
            [new Set([{ a: 1 }]), (r) => [...r], [{ a: 1 }]],
            [new Date(5), (r) => r.getTime(), 5],
            [re, (r) => [r.source, r.flags, r.lastIndex], ['a(b)', 'gi', 2]],
            [Object(true), (r) => r.valueOf(), true],
            [Object(3), (r) => r.valueOf(), 3],
            [Object('ab'), (r) => [r.valueOf(), r.length], ['ab', 2]],
            [Object(sym), (r) => r.valueOf() === sym, true],
        ]
        for (let [v, show, want] of vs) {
            v.own = { k: 1 }
            let proto = Object.getPrototypeOf(v)
            let r = cloneData({ v: withGetter(v, 'constructor') }, T).v
            assert.ok(r !== v && Object.getPrototypeOf(r) === proto, `${proto.constructor.name}: a copy with the same prototype`)
            assert.deepEqual(show(r), want)
            assert.deepEqual([Object.hasOwn(r, 'constructor'), r.own], [false, { k: 1 }])
            assert.ok(r.own !== v.own)
            assert.throws(() => cloneData({ v }), /^Error: boom$/)
        }
        let r = cloneData(new M3([['k', { a: 1 }]]), T)
        assert.ok(Object.getPrototypeOf(r) === M3.prototype)
        assert.deepEqual([...r], [['k', { a: 1 }]])
        let d = new Date(NaN)
        assert.ok(Number.isNaN(cloneData(withGetter(d, 'constructor'), T).getTime()))
    })

    it('an array element whose index is an accessor on the prototype is copied as an own element', function() {
        class A2 extends Array {

            get 0() {
                return 0
            }

        }
        let a = new A2(3)
        for (let [i, value] of [[0, { k: 7 }], [1, 8]]) {
            Object.defineProperty(a, i, { value, writable: true, enumerable: true, configurable: true })
        }
        assert.throws(() => cloneData(a), TypeError)
        let r = cloneData({ a }, T).a
        assert.ok(Object.getPrototypeOf(r) === A2.prototype && r[0] !== a[0])
        assert.deepEqual([r.length, r[0], r[1], r[2]], [3, { k: 7 }, 8, undefined])
        assert.deepEqual(Object.getOwnPropertyDescriptor(r, 0), { value: { k: 7 }, writable: true, enumerable: true, configurable: true })
        Object.defineProperty(a, 0, { get: boom, enumerable: true, configurable: true }) //該元素又讀不到者為undefined
        r = cloneData(a, T)
        assert.deepEqual([Object.hasOwn(r, 0), r[0], r[1]], [true, undefined, 8])
    })

    it('nesting: 10000 levels are copied, more throws, and a structure without an end stops', function() {
        let deep = (n) => { //n層物件(含最外層)
            let o = {}
            let top = o
            for (let i = 1; i < n; i++) {
                o = o.a = {}
            }
            return top
        }
        let r = cloneData(deep(10000), T)
        let n = 1
        while (r.a) {
            r = r.a
            n++
        }
        assert.equal(n, 10000)
        let msg = { name: 'RangeError', message: 'invalid data: must not be nested more than 10000 levels' }
        assert.throws(() => cloneData(deep(10001), T), msg)
        let endless = () => Object.defineProperties({}, { a: { enumerable: true, get: endless }, b: { enumerable: true, get: endless } })
        assert.throws(() => cloneData(endless(), T), msg)
    })

    it('a getter that overflows the stack by itself is skipped like any other', function() {
        let o = {
            a: 1,
            get b() {
                return this.b
            },
        }
        assert.deepEqual(cloneData(o, T), { a: 1 })
    })

    it('only exactly true turns it on; an invalid value is told once when opt.debug is true', function() {
        let bad = withGetter({ a: 1 }, 'bad')
        for (let opt of [undefined, null, {}, 1, 'skipUnreadable', { skipUnreadable: false }, { skipUnreadable: undefined }, { skipUnreadable: 1 }, { skipUnreadable: 'true' }, Object.create({ skipUnreadable: true }), withGetter({}, 'skipUnreadable'), revoked({ skipUnreadable: true })]) {
            assert.throws(() => cloneData(bad, opt), /^Error: boom$/)
        }
        assert.deepEqual(cloneData(bad, withGetter({ skipUnreadable: true }, 'keepInstance')), { a: 1 }) //另一鍵讀取拋錯者不影響
        let got = []
        cloneData({ a: 1 }, { skipUnreadable: 'yes', debug: true, funLog: (msg) => got.push(msg) })
        assert.deepEqual(got, ['[wsemi cloneData] invalid opt.skipUnreadable: must be a boolean, using default false'])
    })

    it('both options are read once each, before opt.debug', function() {
        let read = (src) => {
            let ks = []
            let opt = {}
            for (let [k, v] of Object.entries(src)) {
                let get = () => {
                    ks.push(k)
                    return v
                }
                Object.defineProperty(opt, k, { enumerable: true, get })
            }
            cloneData({ a: 1 }, opt)
            return ks
        }
        for (let keepInstance of [true, 1]) {
            assert.deepEqual(read({ debug: false, skipUnreadable: true, keepInstance }), ['keepInstance', 'skipUnreadable', 'debug'])
        }
    })

    it('primitives, functions and values that can not be copied are handed back', function() {
        let fn = () => 1
        let err = new Error('x')
        for (let v of [1, 'a', null, undefined, true, fn, err]) {
            assert.ok(cloneData(v, T) === v)
        }
    })

})
