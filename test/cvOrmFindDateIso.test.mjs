import assert from 'assert/strict'
import cvOrmFind from '../src/cvOrmFind.mjs'


//cvOrmFind(find, opt)之opt.dateIso: 複本內之Date換成UTC之ISO字串, 年份不在0000~9999者拋錯(R-FIND-01規則17)
describe(`cvOrmFind opt.dateIso`, function() {

    let T = { dateIso: true }
    let s1 = '2026-01-02T03:04:05.678Z'
    let plain = (v) => JSON.parse(JSON.stringify(v))
    let msg = (find, opt = T) => {
        try {
            cvOrmFind(find, opt)
        }
        catch (err) {
            return err.message
        }
        return ''
    }

    it(`should turn every Date of the copy into an ISO string`, function() {
        let d = () => new Date(s1)
        let find = { a: d(), b: { $gte: d(), $ne: null }, c: { $in: [d(), 'x', 3] }, $or: [{ e: d() }, { $and: [{ f: { $lt: d() } }] }] }
        let r = cvOrmFind(find, T)
        assert.deepEqual(plain(r), { a: s1, b: { $gte: s1, $ne: null }, c: { $in: [s1, 'x', 3] }, $or: [{ e: s1 }, { $and: [{ f: { $lt: s1 } }] }] })
        assert.equal(typeof r.a, 'string')
        assert.equal(Object.getPrototypeOf(r), null)
        //輸入不變
        assert.ok(find.a instanceof Date && find.b.$gte instanceof Date && find.c.$in[0] instanceof Date && find.$or[0].e instanceof Date)
    })

    it(`should work together with other options, in any order`, function() {
        for (let opt of [{ dateIso: true, maxDepth: 3 }, { maxDepth: 3, dateIso: true }, { maxKey: 5, dateIso: true, maxList: 9 }]) {
            assert.equal(cvOrmFind({ a: new Date(s1) }, opt).a, s1)
        }
        assert.ok(cvOrmFind({ a: new Date(s1) }, { dateIso: false, maxDepth: 3 }).a instanceof Date)
    })

    it(`should keep Date objects when opt.dateIso is not given, undefined or false`, function() {
        for (let opt of [undefined, null, {}, { dateIso: undefined }, { dateIso: false }, { maxDepth: 3 }]) {
            let r = cvOrmFind({ a: new Date('+010000-01-01T00:00:00.000Z'), b: { $in: [new Date(s1)] } }, opt)
            assert.ok(r.a instanceof Date && r.b.$in[0] instanceof Date)
            assert.equal(r.a.getTime(), Date.parse('+010000-01-01T00:00:00.000Z'))
        }
    })

    it(`should accept the years 0000 and 9999 and reject the milliseconds next to them`, function() {
        let lo = Date.parse('0000-01-01T00:00:00.000Z')
        let hi = Date.parse('9999-12-31T23:59:59.999Z')
        assert.equal(cvOrmFind({ a: new Date(lo) }, T).a, '0000-01-01T00:00:00.000Z')
        assert.equal(cvOrmFind({ a: new Date(hi) }, T).a, '9999-12-31T23:59:59.999Z')
        for (let ms of [lo - 1, hi + 1, 8.64e15, -8.64e15]) {
            assert.equal(msg({ a: new Date(ms) }), 'invalid find: Date year is out of range 0000-9999 at [find.a]')
        }
        assert.equal(msg({ a: 1, $or: [{ b: 1 }, { c: { $in: [1, new Date(hi + 1)] } }] }), 'invalid find: Date year is out of range 0000-9999 at [find.$or[1].c.$in[1]]')
    })

    it(`should use the time value and not the methods of the given Date`, function() {
        let d = Object.assign(new Date('+012026-01-01T00:00:00.000Z'), { toISOString: () => s1, toJSON: () => s1 })
        assert.equal(msg({ a: d }), 'invalid find: Date year is out of range 0000-9999 at [find.a]')
        assert.equal(cvOrmFind({ a: Object.assign(new Date(s1), { toISOString: () => 'x' }) }, T).a, s1)
    })

    it(`should still reject invalid Dates and other values, and leave strings as they are`, function() {
        assert.equal(msg({ a: new Date(NaN) }), 'invalid find: invalid Date at [find.a]')
        assert.equal(msg({ a: { $regex: 'x' } }), 'invalid find: unsupported operator [$regex] at [find.a.$regex]')
        assert.equal(msg(null), 'invalid find: condition must be a plain object, got [null] at [find]')
        assert.equal(cvOrmFind({ a: '+012026-01-01' }, T).a, '+012026-01-01')
        assert.deepEqual(Object.keys(cvOrmFind(undefined, T)), [])
    })

    it(`should reject a dateIso that is not a boolean, and not call an accessor`, function() {
        for (let v of [null, 0, 1, '', 'true', {}, []]) {
            assert.equal(msg({ a: 1 }, { dateIso: v }), 'invalid opt: dateIso must be a boolean')
        }
        let acc = Object.defineProperty({}, 'dateIso', {
            enumerable: true,
            get: () => {
                throw new Error('must not be called')
            },
        })
        assert.equal(msg({ a: 1 }, acc), 'invalid opt: accessor option [dateIso] is not allowed')
        assert.equal(msg({ a: 1 }, { dateIso: true, dateISO: true }), 'invalid opt: unknown option [dateISO]')
    })

    it(`should work together with the limits`, function() {
        let d = new Date(s1)
        assert.equal(msg({ a: { $in: [d, d, d] } }, { dateIso: true, maxIn: 2 }).startsWith('invalid find: '), true)
        assert.deepEqual(plain(cvOrmFind({ a: { $in: [d, d] } }, { dateIso: true, maxIn: 2 })), { a: { $in: [s1, s1] } })
    })

})
