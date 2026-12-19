import assert from 'assert'
import date2strTZ from '../src/date2strTZ.mjs'
import badValues from './tools/badValues864.mjs'
import { zoneIsoRef, wallMsRef, offsetMsRef } from './tools/timeRef864.mjs'


//規格: JSDoc(Date物件或epoch毫秒轉IANA時區之'YYYY-MM-DDTHH:mm:ss±HH:mm'; Intl取偏移, 含秒者取最接近之整分且時刻欄位依之換算; 年份0000~9999; 無效回'')
describe(`date2strTZ`, function() {

    let ZONES = ['Pacific/Apia', 'Pacific/Kiritimati', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'America/Asuncion', 'America/New_York', 'Europe/London', 'America/Sao_Paulo', 'Asia/Taipei', 'Africa/Monrovia', 'America/St_Johns', 'Pacific/Chatham', 'UTC']

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(date2strTZ(new Date('2019-01-01T00:00:00Z'), 'Asia/Taipei'), '2019-01-01T08:00:00+08:00')
        assert.strict.deepStrictEqual(date2strTZ(1774677600000, 'America/New_York'), '2026-03-28T02:00:00-04:00')
        assert.strict.deepStrictEqual(date2strTZ(1546300800000, 'Asia/Kathmandu'), '2019-01-01T05:45:00+05:45')
        assert.strict.deepStrictEqual(date2strTZ(1546300800000, 'Asia/Taipeii'), '')
    })

    it(`should equal the reference (Intl longOffset) every 30 minutes over two days around 2026-03-08, 2026-04-05, 2026-10-04, 2026-11-01 and 2011-12-30, in 13 zones, and parse back to the instant`, function() {
        let n = 0
        for (let [y, m, d] of [[2026, 3, 8], [2026, 4, 5], [2026, 10, 4], [2026, 11, 1], [2011, 12, 30], [2024, 3, 24]]) {
            let base = wallMsRef(y, m, d)
            for (let k = -48; k <= 48; k++) {
                let ms = base + k * 1800000 + 7
                for (let z of ZONES) {
                    let want = zoneIsoRef(z, ms, 'sec')
                    assert.strict.deepStrictEqual(date2strTZ(ms, z), want, `${z} ${ms}`)
                    assert.strict.deepStrictEqual(Date.parse(want), ms - 7)
                    n++
                }
            }
        }
        assert.strict.ok(n > 7000)
    })

    it(`should write LMT offsets to the nearest minute and keep the instant (Kathmandu 1900 +05:41:16 → +05:41, Monrovia 1900 -00:43:08 → -00:43), and handle the years 0000~0099 and 9999`, function() {
        let t1900 = wallMsRef(1900, 1, 1, 6)
        assert.strict.deepStrictEqual(offsetMsRef('Asia/Kathmandu', t1900), (5 * 3600 + 41 * 60 + 16) * 1000) //鑑別前提: 偏移含秒
        assert.strict.deepStrictEqual(date2strTZ(t1900, 'Asia/Kathmandu'), '1900-01-01T11:41:00+05:41')
        assert.strict.deepStrictEqual(date2strTZ(t1900, 'Africa/Monrovia'), '1900-01-01T05:17:00-00:43')
        //負偏移之半分遠離0(外審sol測試缺口: America/Indiana/Knox於1850年為-05:46:30, 取-05:47; Math.round(-346.5)為-346而得-05:46)
        let t1850 = Date.parse('1850-01-01T00:00:00Z')
        assert.strict.deepStrictEqual(offsetMsRef('America/Indiana/Knox', t1850), -(5 * 3600 + 46 * 60 + 30) * 1000) //鑑別前提
        assert.strict.deepStrictEqual(date2strTZ(t1850, 'America/Indiana/Knox'), '1849-12-31T18:13:00-05:47')
        assert.strict.deepStrictEqual(Date.parse(date2strTZ(t1850, 'America/Indiana/Knox')), t1850)
        for (let ms of [wallMsRef(0, 1, 1), wallMsRef(0, 1, 1, 12), wallMsRef(99, 12, 31, 20), wallMsRef(9999, 12, 31, 12)]) {
            for (let z of ZONES) {
                assert.strict.deepStrictEqual(date2strTZ(ms, z), zoneIsoRef(z, ms, 'sec'), `${z} ${ms}`)
            }
        }
        assert.strict.deepStrictEqual(date2strTZ(wallMsRef(0, 1, 1), 'America/New_York'), '') //當地為西元前1年(-0001)
        assert.strict.deepStrictEqual(date2strTZ(wallMsRef(9999, 12, 31, 20), 'Asia/Taipei'), '') //當地為10000年
    })

    it(`should return '' for an invalid timeZone (not a string, empty, unknown name, wrapper object)`, function() {
        // eslint-disable-next-line no-new-wrappers
        badValues().concat(['Asia/Taipeii', 'Mars/Base', ' Asia/Taipei', new String('Asia/Taipei')]).forEach((v, i) => {
            assert.ok(date2strTZ(0, v) === '', `timeZone #${i}`)
        })
    })

    it(`should return '' without throwing for an invalid time value`, function() {
        badValues().concat(['2019-01-01T00:00:00Z']).forEach((v, i) => {
            if (v === 0 || v === 1 || v === -1) {
                return
            }
            assert.ok(date2strTZ(v, 'Asia/Taipei') === '', `v #${i}`)
        })
    })

})
