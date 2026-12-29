import assert from 'assert/strict'
import chkOrmData from '../src/chkOrmData.mjs'


//規格(chkOrmData之JSDoc第8點): opt.onlyOwnKeys為true時只走自有可列舉字串鍵, 原型上之存取器不執行


let BAD = 'b\uD800'
let LONE = 'string contains lone surrogate'


describe('chkOrmData opt.onlyOwnKeys', function() {

    it('未給者檢查繼承之可列舉鍵(鍵名與值), 為true者不檢查', function() {
        let v = Object.create({ note: BAD }, { id: { value: 'a', enumerable: true } })
        assert.deepEqual(chkOrmData(v), { reason: LONE, path: 'data.note' })
        assert.equal(chkOrmData(v, { onlyOwnKeys: true }), null)
        let k = Object.create({ [BAD]: 1 }, { id: { value: 'a', enumerable: true } })
        assert.deepEqual(chkOrmData(k), { reason: LONE, path: 'data.<invalid key>' })
        assert.equal(chkOrmData(k, { onlyOwnKeys: true }), null)
    })

    it('原型上之可列舉存取器: 未給者執行一次, 為true者不執行(含巢狀、陣列、Map、Set、RegExp、Error內者)', function() {
        let n = 0
        let proto = {}
        Object.defineProperty(proto, 'p', {
            enumerable: true,
            get() {
                n++
                return 'ok'
            }
        })
        let inst = () => Object.assign(Object.create(proto), { id: 'a' })
        let chain = (v) => {
            Object.setPrototypeOf(v, Object.create(Object.getPrototypeOf(v), Object.getOwnPropertyDescriptors(proto)))
            return v
        }
        let mk = {
            root: () => inst(),
            nested: () => ({ a: { b: inst() } }),
            list: () => [inst()],
            map: () => new Map([['k', inst()]]),
            set: () => new Set([inst()]),
            mapItself: () => chain(new Map([['k', 1]])),
            regexp: () => chain(/a/),
            error: () => chain(new Error('x')),
        }
        for (let k of Object.keys(mk)) {
            n = 0
            assert.equal(chkOrmData(mk[k]()), null, k)
            assert.equal(n, 1, k)
            n = 0
            assert.equal(chkOrmData(mk[k](), { onlyOwnKeys: true }), null, k)
            assert.equal(n, 0, k)
        }
    })

    it('為true者: 自有鍵之鍵名與值、陣列元素、Map、Set、String包裝、RegExp、Error之文字照檢; 自有之存取器仍呼叫一次', function() {
        let o = { onlyOwnKeys: true }
        let P = (v) => (chkOrmData(v, o) || {}).path
        assert.equal(P({ a: { b: [1, BAD] } }), 'data.a.b[1]')
        assert.equal(P({ [BAD]: 1 }), 'data.<invalid key>')
        assert.equal(P({ m: new Map([['k', BAD]]) }), 'data.m[0]')
        assert.equal(P({ s: new Set([BAD]) }), 'data.s[0]')
        assert.equal(P({ s: Object(BAD) }), 'data.s')
        assert.equal(P({ e: new Error(BAD) }), 'data.e.message')
        assert.equal(P({ e: new Error('x', { cause: { c: BAD } }) }), 'data.e.cause.c')
        assert.equal(P(BAD), 'data')
        assert.equal(chkOrmData({ a: 'x\u0000' }, o), null)
        assert.equal(chkOrmData({ a: 'x\u0000' }, { onlyOwnKeys: true, nul: true, root: 'data[3]' }).path, 'data[3].a')
        let n = 0
        let acc = {
            get a() {
                n++
                return BAD
            }
        }
        assert.equal(P(acc), 'data.a')
        assert.equal(n, 1)
    })

    it('為true者: Error之name取自原型上之資料屬性者照檢, 取自原型上之存取器者不執行亦不檢查', function() {
        class E1 extends Error {}
        E1.prototype.name = BAD
        let n = 0
        class E2 extends Error {

            get name() {
                n++
                return BAD
            }

        }
        assert.equal(chkOrmData({ e: new E1('x') }, { onlyOwnKeys: true }).path, 'data.e.name')
        assert.equal(chkOrmData({ e: new E2('x') }).path, 'data.e.name')
        assert.equal(n, 1)
        assert.equal(chkOrmData({ e: new E2('x') }, { onlyOwnKeys: true }), null)
        assert.equal(n, 1)
        let own = Object.defineProperty(new Error('x'), 'name', { get: () => BAD })
        assert.equal(chkOrmData({ own }, { onlyOwnKeys: true }).path, 'data.own.name')
    })

    it('為true者: RegExp之內容取自內部槽, 照檢', function() {
        assert.deepEqual(chkOrmData({ r: new RegExp(BAD) }, { onlyOwnKeys: true }), { reason: LONE, path: 'data.r.source' })
    })

    it('恰為自有資料屬性之true才生效', function() {
        let v = Object.create({ note: BAD }, { id: { value: 'a', enumerable: true } })
        let opts = [{}, { onlyOwnKeys: false }, { onlyOwnKeys: 1 }, { onlyOwnKeys: 'true' }, Object.create({ onlyOwnKeys: true }), Object.defineProperty({}, 'onlyOwnKeys', { get: () => true })]
        for (let o of opts) {
            assert.deepEqual(chkOrmData(v, o), { reason: LONE, path: 'data.note' })
        }
    })

})
