import assert from 'assert'
import date2dayTZ from '../src/date2dayTZ.mjs'
import date2strTZ from '../src/date2strTZ.mjs'
import badValues from './tools/badValues864.mjs'
import { zoneIsoRef, wallMsRef } from './tools/timeRef864.mjs'


//規格: JSDoc(Date物件或epoch毫秒轉IANA時區之日'YYYY-MM-DD', 即date2strTZ之前10字元; 無效回'')
describe(`date2dayTZ`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(date2dayTZ(new Date('2019-01-01T16:00:00Z'), 'Asia/Taipei'), '2019-01-02')
        assert.strict.deepStrictEqual(date2dayTZ(1546358400000, 'America/New_York'), '2019-01-01')
        assert.strict.deepStrictEqual(date2dayTZ(NaN, 'Asia/Taipei'), '')
    })

    it(`should give the local date of the zone around midnight and across a skipped day (Apia 2011-12-30 does not appear), equal to the reference and to date2strTZ`, function() {
        let days = new Set()
        let base = wallMsRef(2011, 12, 29, 0)
        for (let k = 0; k < 96; k++) {
            let ms = base + k * 1800000
            let want = zoneIsoRef('Pacific/Apia', ms, 'day')
            assert.strict.deepStrictEqual(date2dayTZ(ms, 'Pacific/Apia'), want)
            assert.strict.deepStrictEqual(date2dayTZ(ms, 'Pacific/Apia'), date2strTZ(ms, 'Pacific/Apia').slice(0, 10))
            days.add(want)
        }
        assert.strict.ok(!days.has('2011-12-30') && days.has('2011-12-29') && days.has('2011-12-31'))
        //台北日界
        assert.strict.deepStrictEqual(date2dayTZ(wallMsRef(2026, 12, 3, 15, 59, 59, 999), 'Asia/Taipei'), '2026-12-03')
        assert.strict.deepStrictEqual(date2dayTZ(wallMsRef(2026, 12, 3, 16), 'Asia/Taipei'), '2026-12-04')
        assert.strict.deepStrictEqual(date2dayTZ(wallMsRef(50, 6, 1, 12), 'Asia/Taipei'), '0050-06-01')
    })

    it(`should take the real wall-clock date under an offset with seconds near midnight (外審sol第1條: Asia/Kathmandu +05:41:16 in 1900, 18:18:50Z is 00:00:06 on the next day), which may differ from date2strTZ (rounded offset) within 30 seconds`, function() {
        let ms = Date.parse('1900-01-01T18:18:50Z')
        assert.strict.deepStrictEqual(date2dayTZ(ms, 'Asia/Kathmandu'), '1900-01-02')
        assert.strict.deepStrictEqual(date2strTZ(ms, 'Asia/Kathmandu'), '1900-01-01T23:59:50+05:41')
        assert.strict.deepStrictEqual(zoneIsoRef('Asia/Kathmandu', ms, 'day'), '1900-01-02')
        //偏移為整分之時期兩者一致
        let ms2 = Date.parse('2026-12-03T18:15:00Z')
        assert.strict.deepStrictEqual(date2dayTZ(ms2, 'Asia/Kathmandu'), date2strTZ(ms2, 'Asia/Kathmandu').slice(0, 10))
    })

    it(`should return '' without throwing for invalid inputs`, function() {
        badValues().forEach((v, i) => {
            assert.ok(date2dayTZ(0, v) === '', `timeZone #${i}`)
            if (v !== 0 && v !== 1 && v !== -1) {
                assert.ok(date2dayTZ(v, 'UTC') === '', `v #${i}`)
            }
        })
    })

})
