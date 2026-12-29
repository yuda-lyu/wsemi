import assert from 'assert/strict'
import chkReadable from '../src/chkReadable.mjs'
import { boom } from './tools/hostileValues.mjs'


//規格(chkReadable之JSDoc第8、9點): opt.elements以實際陣列判定; opt.deep之判定與讀取範圍不因加速而改變


describe('chkReadable opt.elements 以實際陣列判定', function() {

    it('\'first\': 偽稱Array之物件不讀length與元素, 自訂其他標籤之陣列照讀', function() {
        let forged = Object.defineProperties({}, {
            [Symbol.toStringTag]: { value: 'Array' },
            length: { value: 1 },
            0: { get: boom },
        })
        assert.equal(chkReadable(forged, { elements: 'first' }), '')
        assert.equal(chkReadable(forged, { elements: 'all' }), '')
        for (let tag of ['Foo', 'Object']) {
            let a = [0]
            Object.defineProperty(a, Symbol.toStringTag, { value: tag })
            Object.defineProperty(a, '0', { get: boom })
            assert.equal(chkReadable(a, { elements: 'first' }), 'element is unreadable', tag)
        }
        let p = new Proxy([1], {
            get(t, k) {
                return k === Symbol.toStringTag ? 'Foo' : k === 'length' ? boom() : t[k]
            }
        })
        assert.equal(chkReadable(p, { elements: 'first' }), 'length is unreadable')
        assert.equal(chkReadable(p, { elements: 'all' }), 'length is unreadable')
    })

})


describe('chkReadable opt.elements 於陣列判定拋錯者', function() {

    it('讀取標籤時才撤銷之Proxy: 判定是否為陣列即拋錯, 視為不可讀', function() {
        for (let elements of ['first', 'all']) {
            let { proxy, revoke } = Proxy.revocable({}, {
                get() {
                    revoke()
                    return 'Foo'
                }
            })
            assert.equal(chkReadable(proxy, { elements }), 'tag is unreadable')
        }
    })

})


describe('chkReadable opt.deep 走訪', function() {

    //load, 以改寫後之內建載入另一份實例(模組於載入時取得內建), 載入後還原
    let seq = 0
    let load = async (patch) => {
        let undo = patch()
        try {
            seq++
            return (await import(`../src/chkReadable.mjs?deep=${seq}-${Date.now()}`)).default
        }
        finally {
            undo()
        }
    }

    it('一般物件不進入以拋錯分辨之內部槽判定; String包裝物件(含另自訂標籤者)仍視為葉節點而不列舉其鍵', async function() {
        let n = 0
        let listed = []
        let chk = await load(() => {
            let saved = [String.prototype.valueOf, Reflect.ownKeys]
            // eslint-disable-next-line no-extend-native
            String.prototype.valueOf = function() {
                n++
                return saved[0].call(this)
            }
            Reflect.ownKeys = (x) => {
                listed.push(x)
                return saved[1](x)
            }
            return () => {
                String.prototype.valueOf = saved[0] // eslint-disable-line no-extend-native
                Reflect.ownKeys = saved[1]
            }
        })
        let rows = Array.from({ length: 50 }, (_, i) => ({ id: i, list: [i] }))
        assert.equal(chk(rows, { deep: true }), '')
        assert.equal(n, 0)
        assert.equal(listed.length, 50) //每個物件列舉一次, 陣列不列舉
        listed = []
        let s1 = Object('abc')
        let s2 = Object.defineProperty(Object('abc'), Symbol.toStringTag, { value: 'Foo' })
        assert.equal(chk([s1, s2], { deep: true }), '')
        assert.equal(n, 2)
        assert.equal(listed.includes(s1) || listed.includes(s2), false)
    })

    it('逾Set之容量上限者改記於WeakSet: 判定不變, 每個物件仍只走訪一次', async function() {
        let cnt = 0
        let chk = await load(() => {
            let saved = Set.prototype.add
            // eslint-disable-next-line no-extend-native
            Set.prototype.add = function(x) {
                cnt++
                if (cnt > 10) {
                    throw new RangeError('Set maximum size exceeded')
                }
                return saved.call(this, x)
            }
            return () => {
                Set.prototype.add = saved // eslint-disable-line no-extend-native
            }
        })
        let hits = new Map()
        let nodes = Array.from({ length: 40 }, (_, i) => new Proxy({ i }, {
            ownKeys(t) {
                hits.set(i, (hits.get(i) || 0) + 1)
                return Reflect.ownKeys(t)
            }
        }))
        let root = { nodes, again: [...nodes] }
        root.self = root
        assert.equal(chk(root, { deep: true }), '')
        assert.equal(cnt, 11)
        assert.deepEqual([...new Set(hits.values())], [1])
        assert.equal(hits.size, 40)
        cnt = 0
        assert.equal(chk({ nodes, bad: new Proxy({}, { ownKeys: boom }) }, { deep: true }), 'keys are unreadable')
    })

    it('toJSON之資料屬性不可呼叫者、只有寫入器者皆不算有toJSON, 照常深入其內容', function() {
        let bad = new Proxy({}, { ownKeys: boom })
        assert.equal(chkReadable([Object.defineProperty({ bad }, 'toJSON', { get: undefined, set() {} })], { deep: true }), 'keys are unreadable')
        assert.equal(chkReadable([Object.create({ toJSON: 1 }, { bad: { value: bad, enumerable: true } })], { deep: true }), 'keys are unreadable')
    })

    it('DataView為葉節點, 不檢其上另掛之屬性', function() {
        let v = new DataView(new ArrayBuffer(4))
        v.bad = new Proxy({}, { ownKeys: boom })
        assert.equal(chkReadable([v], { deep: true }), '')
    })

    it('沿原型鏈查toJSON之層數上限(第999層原型上者算有, 其後者不查而改檢內容)', function() {
        let bad = new Proxy({}, { ownKeys: boom })
        let at = (n) => {
            let p = Object.create(null, { toJSON: { value: () => 1 } })
            for (let i = 1; i < n; i++) {
                p = Object.create(p)
            }
            return Object.create(p, { bad: { value: bad, enumerable: true } })
        }
        assert.deepEqual([998, 999, 1000, 1001].map((n) => chkReadable([at(n)], { deep: true })), ['', '', 'keys are unreadable', 'keys are unreadable'])
    })

    it('toJSON之查詢: 自有、原型鏈、存取器、以同一原型之多個實例皆同', function() {
        let bad = new Proxy({}, { ownKeys: boom })
        class T {

            constructor() {
                this.bad = bad
            }

            toJSON() {
                return boom()
            }

        }
        class U extends T {}
        class N {

            constructor() {
                this.bad = bad
            }

        }
        assert.equal(chkReadable([new T(), new T(), new U(), new U()], { deep: true }), '')
        assert.equal(chkReadable([{ bad, toJSON: () => 1 }, Object.defineProperty({ bad }, 'toJSON', { get: boom })], { deep: true }), '')
        assert.equal(chkReadable([{ bad, toJSON: 1 }], { deep: true }), 'keys are unreadable') //自有而不可呼叫者遮蔽原型
        let shadow = new T()
        shadow.toJSON = null
        assert.equal(chkReadable([new T(), shadow], { deep: true }), 'keys are unreadable')
        assert.equal(chkReadable([new T(), new N()], { deep: true }), 'keys are unreadable')
        assert.equal(chkReadable([new T(), new U(), { a: [{ bad }] }], { deep: true }), 'keys are unreadable')
    })

})
