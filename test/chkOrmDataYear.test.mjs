import assert from 'assert/strict'
import vm from 'vm'
import chkOrmData from '../src/chkOrmData.mjs'


//chkOrmData(data, opt)之opt.dateYear: 走訪範圍內之Date其年份(UTC)須在{ min, max }之內(R-ORMSTR-01規則19)
describe(`chkOrmData opt.dateYear`, function() {

    let Y = { dateYear: { min: 0, max: 9999 } }
    let why = 'Date year is out of range 0000-9999'
    let lo = Date.parse('0000-01-01T00:00:00.000Z')
    let hi = Date.parse('9999-12-31T23:59:59.999Z')
    let out = () => new Date(hi + 1)

    it(`should accept the years at both ends and return the path for the others`, function() {
        assert.equal(chkOrmData({ a: new Date(lo), b: new Date(hi), c: new Date(0) }, Y), null)
        for (let ms of [lo - 1, hi + 1, 8.64e15, -8.64e15]) {
            assert.deepEqual(chkOrmData({ a: new Date(ms) }, Y), { reason: why, path: 'data.a' })
        }
        assert.deepEqual(chkOrmData({ id: 'x', m: { t: [new Date(0), out()] } }, { ...Y, root: 'data[3]' }), { reason: why, path: 'data[3].m.t[1]' })
        assert.deepEqual(chkOrmData(out(), Y), { reason: why, path: 'data' })
    })

    it(`should not check Dates when opt.dateYear is not given, undefined or null`, function() {
        for (let opt of [undefined, null, {}, { dateYear: undefined }, { dateYear: null }, { nul: true }]) {
            assert.equal(chkOrmData({ a: out(), b: [new Date(NaN)] }, opt), null)
        }
    })

    it(`should not count an invalid Date as out of range`, function() {
        assert.equal(chkOrmData({ a: new Date(NaN) }, Y), null)
    })

    it(`should check the Dates inside Map, Set, inherited keys and the cause of an Error, as the other checks do`, function() {
        assert.deepEqual(chkOrmData({ m: new Map([['k', out()]]) }, Y), { reason: why, path: 'data.m[0]' })
        assert.deepEqual(chkOrmData({ s: new Set([1, out()]) }, Y), { reason: why, path: 'data.s[1]' })
        assert.deepEqual(chkOrmData({ e: new Error('x', { cause: out() }) }, Y), { reason: why, path: 'data.e.cause' })
        let inh = Object.create({ t: out() }, { id: { value: 'a', enumerable: true } })
        assert.deepEqual(chkOrmData(inh, Y), { reason: why, path: 'data.t' })
        assert.equal(chkOrmData(inh, { ...Y, onlyOwnKeys: true }), null)
    })

    it(`should return the first failure in the order of the document`, function() {
        assert.equal(chkOrmData({ a: out(), b: '\ud800' }, Y).reason, why)
        assert.equal(chkOrmData({ a: '\ud800', b: out() }, Y).reason, 'string contains lone surrogate')
    })

    it(`should use the time value of the Date, also of another realm, and not its methods`, function() {
        let d = Object.assign(out(), { getUTCFullYear: () => 2026, toJSON: () => '2026-01-01T00:00:00.000Z' })
        assert.deepEqual(chkOrmData({ a: d }, Y), { reason: why, path: 'data.a' })
        assert.deepEqual(chkOrmData({ a: vm.runInNewContext(`new Date(${hi + 1})`) }, Y), { reason: why, path: 'data.a' })
        assert.equal(chkOrmData({ a: { toJSON: () => '+012026-01-01T00:00:00.000Z' } }, Y), null)
    })

    it(`should use the given range`, function() {
        let opt = { dateYear: { min: 1900, max: 2100 } }
        assert.equal(chkOrmData([new Date('1900-01-01T00:00:00Z'), new Date('2100-12-31T23:59:59.999Z')], opt), null)
        assert.deepEqual(chkOrmData([new Date('1899-12-31T23:59:59.999Z')], opt), { reason: 'Date year is out of range 1900-2100', path: 'data[0]' })
        assert.equal(chkOrmData([new Date('2026-06-01T00:00:00Z')], { dateYear: { min: 2026, max: 2026 } }), null)
    })

    it(`should give the years of the range in 4 digits from 0 to 9999, and others as they are`, function() {
        for (let [min, max, text] of [[-1, 0, '-1-0000'], [1, 9, '0001-0009'], [10, 99, '0010-0099'], [100, 999, '0100-0999'], [1000, 9999, '1000-9999'], [-10, 10000, '-10-10000']]) {
            assert.deepEqual(chkOrmData([new Date(Date.UTC(20000, 0, 1))], { dateYear: { min, max } }), { reason: `Date year is out of range ${text}`, path: 'data[0]' })
        }
    })

    it(`should throw when opt.dateYear is given but not valid`, function() {
        let acc = (k, o) => Object.defineProperty(o, k, {
            enumerable: true,
            get: () => {
                throw new Error('must not be called')
            },
        })
        let bads = [0, 'x', true, {}, [0, 9999], { min: 0 }, { max: 9999 }, { min: '0', max: 9999 }, { min: 0, max: 1.5 }, { min: 0, max: Infinity }, { min: NaN, max: 1 }, { min: 5, max: 4 }, Object.create({ min: 0, max: 9999 }), Object.assign(() => {}, { min: 0, max: 9999 }), acc('min', { max: 9999 })]
        let msg = 'invalid opt.dateYear: must be an object with integer min and max (min not greater than max)'
        for (let v of bads) {
            assert.throws(() => chkOrmData({ a: 1 }, { dateYear: v }), (err) => err.message === msg)
        }
        assert.throws(() => chkOrmData({ a: 1 }, acc('dateYear', {})), (err) => err.message === msg)
        let getOwnPropertyDescriptor = (t, k) => {
            if (k === 'dateYear') {
                throw new Error('can not be read')
            }
            return Reflect.getOwnPropertyDescriptor(t, k)
        }
        assert.throws(() => chkOrmData({ a: 1 }, new Proxy({ ...Y }, { getOwnPropertyDescriptor })), (err) => err.message === msg) //讀不出者不當成未給
    })

})
