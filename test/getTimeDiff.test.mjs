import assert from 'assert'
import getTimeDiff from '../src/getTimeDiff.mjs'
import badValues from './tools/badValues864.mjs'
import { parseRef } from './tools/timeRef864.mjs'


//規格: JSDoc(tEnd減tStart, 依unit; 同為帶時區者依偏移換算為時刻, 同為不帶時區者為牆鐘差; 一帶一不帶或無效回null; unit須為五者之一; 不取整)
describe(`getTimeDiff`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(getTimeDiff('2019-01-01T00:00:00+08:00', '2019-01-01T01:30:00+08:00', 'hours'), 1.5)
        assert.strict.deepStrictEqual(getTimeDiff('2019-01-01T00:00:00Z', '2019-01-01T08:00:00+08:00', 'milliseconds'), 0)
        assert.strict.deepStrictEqual(getTimeDiff('1974-04-01', '1974-04-02T12:00:00', 'days'), 1.5)
        assert.strict.deepStrictEqual(getTimeDiff('2019-01-01T00:00:00.500Z', '2019-01-01T00:00:01.000Z', 'seconds'), 0.5)
        assert.strict.deepStrictEqual(getTimeDiff('2019-01-01T00:00:00Z', '2019-01-01T08:00:00', 'hours'), null)
    })

    it(`should equal the reference (fields by Hinnant day numbers, offsets parsed by characters) for every unit and every combination of formats`, function() {
        let ts = ['0000-01-01', '0000-02-29T23:59:59', '0099-12-31T23:59:59.999', '1974-04-01', '1974-04-01T00:30:00', '2026-03-08T02:30:00', '2026-11-01T01:30:00.250', '9999-12-31T23:59:59.999']
        let tzs = ['0000-01-01T00:00:00Z', '0099-12-31T23:59:59.999+14:00', '1974-04-01T00:30:00+08:00', '2026-03-08T02:30:00-05:00', '2026-03-08T03:30:00-04:00', '2026-11-01T01:30:00.250-23:59', '9999-12-31T23:59:59.999-00:00']
        let units = { milliseconds: 1, seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 }
        let inst = (t) => {
            let p = parseRef(t)
            return p.off === null ? p.wall : p.wall - p.off * 60000
        }
        for (let group of [ts, tzs]) {
            for (let a of group) {
                for (let b of group) {
                    for (let [u, k] of Object.entries(units)) {
                        let want = (inst(b) - inst(a)) / k
                        assert.strict.deepStrictEqual(getTimeDiff(a, b, u), want === 0 ? 0 : want, `${a} ${b} ${u}`)
                    }
                }
            }
        }
        //兩組混用回null
        for (let a of ts) {
            for (let b of tzs) {
                assert.strict.deepStrictEqual(getTimeDiff(a, b, 'milliseconds'), null)
                assert.strict.deepStrictEqual(getTimeDiff(b, a, 'milliseconds'), null)
            }
        }
    })

    it(`should treat a time without an offset as a wall clock of one fixed zone (a local DST day still has 24 hours)`, function() {
        assert.strict.deepStrictEqual(getTimeDiff('2026-03-08T00:00:00', '2026-03-09T00:00:00', 'hours'), 24)
        assert.strict.deepStrictEqual(getTimeDiff('2026-03-08T01:00:00-05:00', '2026-03-08T03:00:00-04:00', 'hours'), 1)
    })

    it(`should return null for an invalid unit (singular, other case, not given) and for invalid times (invalid offset, nonexistent time)`, function() {
        for (let u of ['day', 'Days', 'weeks', 'months', '', undefined, null, 1, 'constructor', 'toString', '__proto__']) {
            assert.ok(getTimeDiff('2019-01-01', '2019-01-02', u) === null, String(u))
        }
        for (let [a, b] of [['2019-01-01T00:00:00+24:00', '2019-01-01T00:00:00Z'], ['2019-02-29', '2019-03-01'], ['2019-01-01T24:00:00', '2019-01-02'], ['2019-01-01T00:00', '2019-01-02'], ['2019-01-01Z', '2019-01-02T00:00:00Z']]) {
            assert.strict.deepStrictEqual([a, b, getTimeDiff(a, b, 'days')], [a, b, null])
        }
    })

    it(`should return null without throwing for non-string inputs`, function() {
        badValues().forEach((v, i) => {
            assert.ok(getTimeDiff(v, '2019-01-01', 'days') === null, `tStart #${i}`)
            assert.ok(getTimeDiff('2019-01-01', v, 'days') === null, `tEnd #${i}`)
            assert.ok(getTimeDiff('2019-01-01', '2019-01-02', v) === null, `unit #${i}`)
        })
    })

})
