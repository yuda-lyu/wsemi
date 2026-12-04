import assert from 'assert'
import vm from 'vm'
import date2str from '../src/date2str.mjs'
import badValues from './tools/badValues864.mjs'
import { zoneIsoRef, wallMsRef } from './tools/timeRef864.mjs'


//規格: JSDoc(Date物件或epoch毫秒轉本機'YYYY-MM-DDTHH:mm:ss±HH:mm'; 年份0000~9999; 偏移不經dayjs, 取最接近之整分且字串所表之時刻即輸入; 無效回'')
//  本檔於目前行程之系統時區驗證(期望值取自參考解: 該時區之Intl longOffset); 多時區見test/time864.test.mjs
describe(`date2str`, function() {

    let zone = Intl.DateTimeFormat().resolvedOptions().timeZone

    //數字字串自排程第868項起無效(見test/instantInput.test.mjs)
    it(`should equal the reference of the system time zone for Date objects and numbers, and give '' for numeric strings (DST changes, LMT, years 0000~0099, 9999)`, function() {
        let insts = [wallMsRef(2019, 1, 1), wallMsRef(2026, 3, 8, 7), wallMsRef(2026, 11, 1, 5, 30), wallMsRef(1900, 1, 1, 6), wallMsRef(50, 6, 1, 12, 0, 0, 999), wallMsRef(0, 1, 1, 12), wallMsRef(9999, 12, 31), -1, 0, 1]
        for (let ms of insts) {
            let want = zoneIsoRef(zone, ms, 'sec')
            assert.strict.deepStrictEqual(date2str(new Date(ms)), want, String(ms))
            assert.strict.deepStrictEqual(date2str(ms), want, String(ms))
            assert.strict.deepStrictEqual(date2str(String(ms)), '', String(ms))
            assert.strict.deepStrictEqual(Date.parse(want), Math.floor(ms / 1000) * 1000) //字串解析回之時刻即輸入之時刻(至秒)
        }
    })

    it(`should accept a valid Date of another realm (node:vm) by its internal slot`, function() {
        let d = vm.runInNewContext('new Date(1546300800000)')
        assert.strict.deepStrictEqual(d instanceof Date, false) //鑑別前提: 他realm之Date不是本realm之instanceof
        assert.strict.deepStrictEqual(date2str(d), date2str(1546300800000))
        assert.strict.ok(date2str(d) !== '')
    })

    it(`should truncate a fractional number like the built-in Date, and return '' when the year is outside 0000~9999 in local time`, function() {
        assert.strict.deepStrictEqual(date2str(1546300800999.9), date2str(1546300800999))
        assert.strict.deepStrictEqual(date2str(wallMsRef(10001, 1, 1)), '')
        assert.strict.deepStrictEqual(date2str(wallMsRef(-1, 6, 1)), '')
        assert.strict.deepStrictEqual(date2str(8.64e15 + 1), '')
    })

    it(`should return '' without throwing for invalid inputs (Invalid Date, non-numeric strings, a time string, wrapper objects, revoked Proxy, an object with a fake Date tag)`, function() {
        let fake = { [Symbol.toStringTag]: 'Date', getTime: () => 0 }
        badValues().concat([fake, '2019-01-01T00:00:00Z', '0x10', '1e400']).forEach((v, i) => {
            if (v === 0 || v === 1 || v === -1) {
                return
            }
            assert.ok(date2str(v) === '', `bad value #${i}`)
        })
    })

})
