import assert from 'assert'
import time2msTZ from '../src/time2msTZ.mjs'
import date2strTZ from '../src/date2strTZ.mjs'
import badValues from './tools/badValues864.mjs'
import { time2msRef, offsetMsRef, wallMsRef, wallStrRef } from './tools/timeRef864.mjs'


//規格: JSDoc(不帶時區之牆鐘字串於IANA時區之時刻; 空窗與重疊依opt.disambiguation, 同TC39 Temporal: compatible(預設)空窗往後推移、重疊取早, earlier, later, reject回null; 無效回null)
describe(`time2msTZ`, function() {

    let DIS = ['compatible', 'earlier', 'later', 'reject']

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(time2msTZ('2019-01-01T08:00:00', 'Asia/Taipei'), 1546300800000)
        assert.strict.deepStrictEqual(time2msTZ('2019-01-01T08:00:00.123', 'Asia/Taipei'), 1546300800123)
        assert.strict.deepStrictEqual(time2msTZ('2026-03-08T02:30:00', 'America/New_York'), 1772955000000)
        assert.strict.deepStrictEqual(time2msTZ('2026-11-01T01:30:00', 'America/New_York'), 1793511000000)
        assert.strict.deepStrictEqual(time2msTZ('2026-11-01T01:30:00', 'America/New_York', { disambiguation: 'later' }), 1793514600000)
        assert.strict.deepStrictEqual(time2msTZ('2026-03-08T02:30:00', 'America/New_York', { disambiguation: 'reject' }), null)
        assert.strict.deepStrictEqual(time2msTZ('2019-01-01T08:00:00+08:00', 'Asia/Taipei'), null)
    })

    it(`should equal the reference (hourly offset candidates over ±36 hours, verified by Intl longOffset) every 15 minutes over two days around each offset change of 2011~2012 and 2024~2026, in 8 zones and for the 4 modes`, function() {
        let zones = ['Pacific/Apia', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'America/Asuncion', 'America/New_York', 'Europe/London', 'America/Sao_Paulo', 'Pacific/Chatham']
        let nGap = 0
        let nDup = 0
        let n = 0
        for (let z of zones) {
            //各年之偏移變化點(以參考解之偏移逐小時掃描)
            let changes = []
            for (let [y0, y1] of [[2011, 2012], [2024, 2026]]) {
                let a = wallMsRef(y0, 1, 1)
                let b = wallMsRef(y1 + 1, 1, 1)
                let prev = offsetMsRef(z, a)
                for (let t = a; t < b; t += 3600000) {
                    let o = offsetMsRef(z, t)
                    if (o !== prev) {
                        changes.push(t + o)
                        prev = o
                    }
                }
            }
            for (let w0 of changes) {
                for (let k = -96; k <= 96; k++) {
                    let t = wallStrRef(Math.floor(w0 / 900000) * 900000 + k * 900000, false)
                    for (let dis of DIS) {
                        let want = time2msRef(t, z, dis)
                        assert.strict.deepStrictEqual(time2msTZ(t, z, { disambiguation: dis }), want, `${z} ${t} ${dis}`)
                        n++
                        if (dis === 'reject' && want === null) {
                            let e = time2msRef(t, z, 'earlier')
                            let l = time2msRef(t, z, 'later')
                            if (date2strTZ(e, z).slice(0, 19) === t) {
                                nDup++
                            }
                            else {
                                nGap++
                            }
                            assert.ok(e !== l)
                        }
                    }
                }
            }
        }
        //鑑別前提: 軸上有空窗與重疊
        assert.strict.ok(n > 10000 && nGap > 50 && nDup > 50, `${n} ${nGap} ${nDup}`)
    })

    it(`should map a unique wall time back by date2strTZ (round trip) for the years 0000~0099 and 9999, LMT and a skipped day`, function() {
        let rows = [['0000-01-01T00:00:00', 'Asia/Taipei'], ['0050-06-01T12:34:56.789', 'Asia/Taipei'], ['0099-12-31T23:59:59', 'UTC'], ['9999-12-31T23:59:59', 'Pacific/Kiritimati'], ['1900-01-01T00:00:00', 'Asia/Kathmandu'], ['2011-12-31T00:00:00', 'Pacific/Apia'], ['2018-11-05', 'America/Sao_Paulo']]
        for (let [t, z] of rows) {
            let ms = time2msTZ(t, z)
            assert.strict.deepStrictEqual(ms, time2msRef(t, z, 'compatible'), `${z} ${t}`)
            assert.strict.ok(Number.isInteger(ms))
        }
        assert.strict.deepStrictEqual(time2msTZ('2018-11-04', 'America/Sao_Paulo'), time2msTZ('2018-11-04T01:00:00', 'America/Sao_Paulo')) //午夜不存在之日: 00:00推移至01:00
        assert.strict.deepStrictEqual(time2msTZ('2011-12-30T12:00:00', 'Pacific/Apia', { disambiguation: 'reject' }), null) //整日跳過
        assert.strict.deepStrictEqual(date2strTZ(time2msTZ('2011-12-30T12:00:00', 'Pacific/Apia'), 'Pacific/Apia'), '2011-12-31T12:00:00+14:00')
        assert.strict.deepStrictEqual(date2strTZ(time2msTZ('2011-12-30T12:00:00', 'Pacific/Apia', { disambiguation: 'earlier' }), 'Pacific/Apia'), '2011-12-29T12:00:00-10:00')
    })

    it(`should read opt.disambiguation only once (the checked value is the used value: a getter giving 'later' then 'earlier' is read once and 'later' applies)`, function() {
        let n = 0
        let opt = {
            get disambiguation() {
                n++
                return n === 1 ? 'later' : 'earlier'
            },
        }
        assert.strict.deepStrictEqual(time2msTZ('2026-11-01T01:30:00', 'America/New_York', opt), 1793514600000)
        assert.strict.deepStrictEqual(n, 1)
    })

    it(`should convert the real wall clock under an offset with seconds back to the exact instant (Asia/Kathmandu 1900 +05:41:16, Africa/Monrovia 1900 -00:43:08)`, function() {
        let ms = Date.parse('1900-01-01T06:00:00.123Z')
        assert.strict.deepStrictEqual(time2msTZ('1900-01-01T11:41:16.123', 'Asia/Kathmandu'), ms)
        assert.strict.deepStrictEqual(time2msTZ('1900-01-01T05:16:52.123', 'Africa/Monrovia'), ms)
    })

    it(`should treat an unexpected opt.disambiguation as not given ('compatible') and an unreadable opt as not given`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let want = time2msTZ('2026-11-01T01:30:00', 'America/New_York')
        for (let opt of [{ disambiguation: 'LATER' }, { disambiguation: 1 }, { disambiguation: null }, {}, null, 'later', proxy, { get disambiguation() {
            throw new Error('x')
        } }]) {
            assert.ok(time2msTZ('2026-11-01T01:30:00', 'America/New_York', opt) === want)
        }
    })

    it(`should return null for invalid t (with an offset, nonexistent, other formats) and invalid timeZone, without throwing`, function() {
        for (let t of ['2019-02-29T00:00:00', '2019-01-01T24:00:00', '2019-01-01T00:00', '2019-01-01T00:00:00Z', '2019-01-01T00:00:00.000-05:00', '10000-01-01T00:00:00', '2019-01-01 00:00:00']) {
            assert.strict.deepStrictEqual([t, time2msTZ(t, 'UTC')], [t, null])
        }
        badValues().concat(['Asia/Taipeii']).forEach((v, i) => {
            assert.ok(time2msTZ(v, 'UTC') === null, `t #${i}`)
            assert.ok(time2msTZ('2019-01-01T00:00:00', v) === null, `timeZone #${i}`)
        })
    })

})
