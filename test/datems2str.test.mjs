import assert from 'assert'
import datems2str from '../src/datems2str.mjs'
import badValues from './tools/badValues864.mjs'
import { zoneIsoRef, wallMsRef } from './tools/timeRef864.mjs'


//規格: JSDoc(Date物件或epoch毫秒轉本機'YYYY-MM-DDTHH:mm:ss.SSS±HH:mm'; 年份0000~9999; 偏移同date2str; 無效回'')
//  本檔於目前行程之系統時區驗證; 多時區見test/time864.test.mjs
describe(`datems2str`, function() {

    let zone = Intl.DateTimeFormat().resolvedOptions().timeZone

    it(`should equal the reference of the system time zone with milliseconds, and parse back to the same instant`, function() {
        let insts = [wallMsRef(2019, 1, 1, 0, 0, 0, 123), wallMsRef(2026, 3, 8, 7, 0, 0, 1), wallMsRef(1900, 1, 1, 6, 0, 0, 500), wallMsRef(50, 6, 1, 12, 0, 0, 999), wallMsRef(0, 1, 1, 12), -1, 0]
        for (let ms of insts) {
            let want = zoneIsoRef(zone, ms, 'ms')
            assert.strict.deepStrictEqual(datems2str(new Date(ms)), want, String(ms))
            assert.strict.deepStrictEqual(datems2str(ms), want, String(ms))
            assert.strict.deepStrictEqual(Date.parse(want), ms)
        }
    })

    it(`should return '' without throwing for invalid inputs`, function() {
        badValues().concat(['2019-01-01T00:00:00.000Z']).forEach((v, i) => {
            if (v === 0 || v === 1 || v === -1) {
                return
            }
            assert.ok(datems2str(v) === '', `bad value #${i}`)
        })
    })

})
