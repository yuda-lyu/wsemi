import assert from 'assert'
import datems2strTZ from '../src/datems2strTZ.mjs'
import badValues from './tools/badValues864.mjs'
import { zoneIsoRef, wallMsRef } from './tools/timeRef864.mjs'


//規格: JSDoc(Date物件或epoch毫秒轉IANA時區之'YYYY-MM-DDTHH:mm:ss.SSS±HH:mm'; 同date2strTZ, 含毫秒; 無效回'')
describe(`datems2strTZ`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(datems2strTZ(1546300800123, 'Asia/Taipei'), '2019-01-01T08:00:00.123+08:00')
        assert.strict.deepStrictEqual(datems2strTZ(new Date('2019-01-01T00:00:00.123Z'), 'UTC'), '2019-01-01T00:00:00.123+00:00')
        assert.strict.deepStrictEqual(datems2strTZ(1546300800123, ''), '')
    })

    it(`should equal the reference with milliseconds and parse back to the exact instant (negative epoch, DST, LMT, 0000~0099)`, function() {
        for (let ms of [-1, -999, -1001, 0, wallMsRef(2026, 3, 8, 6, 59, 59, 999), wallMsRef(2026, 11, 1, 5, 59, 59, 999), wallMsRef(1900, 1, 1, 6, 0, 0, 1), wallMsRef(50, 2, 28, 23, 59, 59, 999)]) {
            for (let z of ['America/New_York', 'Asia/Kathmandu', 'Australia/Lord_Howe', 'Asia/Taipei', 'UTC']) {
                let want = zoneIsoRef(z, ms, 'ms')
                assert.strict.deepStrictEqual(datems2strTZ(ms, z), want, `${z} ${ms}`)
                assert.strict.deepStrictEqual(Date.parse(want), ms)
            }
        }
    })

    it(`should return '' without throwing for invalid inputs`, function() {
        badValues().forEach((v, i) => {
            assert.ok(datems2strTZ(0, v) === '', `timeZone #${i}`)
            if (v !== 0 && v !== 1 && v !== -1) {
                assert.ok(datems2strTZ(v, 'UTC') === '', `v #${i}`)
            }
        })
    })

})
