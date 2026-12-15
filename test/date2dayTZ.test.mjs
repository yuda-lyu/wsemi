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

    //第1215c項(第4項): timeZone恰為'UTC'時走快路徑(以getUTC*取日, 不經Intl), 輸出須與一般路徑逐位相同; 一般路徑以'Etc/UTC'取得(同為偏移0之IANA時區, 走Intl之zoneFormatter)
    describe(`the 'UTC' fast path (bit-identical to the general path)`, function() {

        //以固定種子之線性同餘產生語料(不用Math.random: 失敗須可重現)
        let seed = 20261215
        let rnd = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
            return seed / 4294967296
        }

        //corpus, 語料: 年界(含前後1毫秒)、閏日、1970前、年份0~99(不對映1900年代)、可表示範圍之兩端與0000~9999之界、小數與-0、隨機
        let corpus = []
        let yUtc = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => {
            let dt = new Date(0)
            dt.setUTCFullYear(y, mo - 1, d)
            dt.setUTCHours(h, mi, s, ms)
            return dt.getTime()
        }
        for (let y of [0, 1, 4, 50, 99, 100, 400, 1000, 1582, 1600, 1899, 1900, 1969, 1970, 1971, 1999, 2000, 2023, 2024, 2026, 2100, 9998, 9999]) {
            for (let [mo, d, h, mi, s, ms] of [[1, 1, 0, 0, 0, 0], [12, 31, 23, 59, 59, 999], [2, 28, 23, 59, 59, 999], [3, 1, 0, 0, 0, 0], [6, 15, 12, 30, 30, 500]]) {
                let t = yUtc(y, mo, d, h, mi, s, ms)
                corpus.push(t - 1, t, t + 1)
            }
            let t29 = yUtc(y, 2, 29, 12) //非閏年時為3月1日
            corpus.push(t29)
        }
        corpus.push(0, -0, 1, -1, 999, 1000, -999, -1000, 86399999, 86400000, 86400001, -86399999, -86400000, -86400001, 1.9, -1.9, 0.5, -0.5)
        corpus.push(-62167219200000, -62167219200001, -62167219199999, 253402300799999, 253402300800000, 253402300799998, -8.64e15, 8.64e15, -8.64e15 - 1, 8.64e15 + 1, -62135596800000, 951782400000, 4107542400000)
        for (let i = 0; i < 6000; i++) {
            corpus.push(Math.floor((rnd() * 2 - 1) * 8.64e15)) //可表示之全範圍(多數落在0000~9999之外)
            corpus.push(Math.floor(-62167219200000 + rnd() * (253402300799999 + 62167219200000))) //0000~9999內
            corpus.push(Math.floor((rnd() * 2 - 1) * 4e12)) //1970前後各約百餘年
        }

        //oracle, 獨立於兩個路徑之預言機: 年份0000~9999時為toISOString之日期, 否則''
        let oracle = (ms) => {
            let dt = new Date(ms)
            let y = dt.getUTCFullYear()
            return y >= 0 && y <= 9999 ? dt.toISOString().slice(0, 10) : ''
        }

        it(`should equal the general path ('Etc/UTC') and the oracle for every number in the corpus (premise: the corpus has both days and '' results)`, function() {
            let nEmpty = 0
            let days = new Set()
            for (let v of corpus) {
                let fast = date2dayTZ(v, 'UTC')
                let slow = date2dayTZ(v, 'Etc/UTC')
                assert.ok(fast === slow, `v=${v}: fast ${fast} vs general ${slow}`)
                let ms = new Date(v).getTime()
                if (Number.isFinite(ms)) {
                    assert.ok(fast === oracle(ms), `v=${v}: ${fast} vs oracle ${oracle(ms)}`)
                }
                if (fast === '') {
                    nEmpty++
                }
                else {
                    days.add(fast)
                }
            }
            assert.ok(corpus.length > 18000 && nEmpty > 1000 && days.size > 5000, `premise: corpus ${corpus.length}, empty ${nEmpty}, distinct days ${days.size}`)
        })

        it(`should equal the general path for Date objects (also those with a time value of -0 or an out-of-range year) and give '' for invalid ones`, function() {
            let ds = [new Date(0), new Date(-0), new Date(-1), new Date(253402300799999), new Date(253402300800000), new Date(-62167219200001), new Date(NaN), new Date(8.64e15), new Date(-8.64e15), new Date('2024-02-29T23:59:59.999Z'), new Date(yUtc(50, 6, 1, 12))]
            for (let v of ds) {
                assert.ok(date2dayTZ(v, 'UTC') === date2dayTZ(v, 'Etc/UTC'), `v=${String(v)}`)
            }
            assert.ok(date2dayTZ(new Date(NaN), 'UTC') === '' && date2dayTZ(new Date(253402300800000), 'UTC') === '' && date2dayTZ(new Date(yUtc(50, 6, 1, 12)), 'UTC') === '0050-06-01')
        })

        it(`should keep the invalid-input behavior ('' without throwing) for every bad v with 'UTC' (the fast path is after the check of v)`, function() {
            for (let v of ['2026', '', null, undefined, {}, [], true, NaN, Infinity, -Infinity, 10n, Symbol('s'), () => 0, new Proxy({}, {}), { getTime: () => 0 }, Object.assign(Object.create(Date.prototype), {})]) {
                let r = null
                assert.doesNotThrow(() => {
                    r = date2dayTZ(v, 'UTC')
                })
                assert.ok(r === '', `v=${typeof v}`)
            }
        })

        it(`should not format through Intl for 'UTC' (zero formatToParts calls) but still do for other names of the same zone ('Etc/UTC', 'utc', 'GMT') and for other zones`, function() {
            let proto = Intl.DateTimeFormat.prototype
            let orig = proto.formatToParts
            let n = 0
            proto.formatToParts = function(...args) {
                n++
                return orig.apply(this, args)
            }
            let res = {}
            try {
                res.fast = [date2dayTZ(0, 'UTC'), date2dayTZ(Date.UTC(2026, 0, 1), 'UTC'), date2dayTZ(new Date(Date.UTC(2026, 11, 31, 23, 59, 59, 999)), 'UTC')]
                res.fastN = n
                n = 0
                res.slow = [date2dayTZ(0, 'Etc/UTC'), date2dayTZ(0, 'utc'), date2dayTZ(0, 'GMT'), date2dayTZ(0, 'Asia/Taipei')]
                res.slowN = n
            }
            finally {
                proto.formatToParts = orig
            }
            assert.ok(res.fastN === 0, `'UTC' should not call formatToParts, got ${res.fastN}`)
            assert.ok(res.slowN === 4, `premise: the general path calls formatToParts once per call, got ${res.slowN}`)
            assert.strict.deepStrictEqual(res.fast, ['1970-01-01', '2026-01-01', '2026-12-31'])
            assert.strict.deepStrictEqual(res.slow, ['1970-01-01', '1970-01-01', '1970-01-01', '1970-01-01'])
        })

        it(`should not take the fast path for a non-string or a different spelling (those stay on the general path: '' for invalid, same date for valid)`, function() {
            for (let z of [undefined, null, 0, ['UTC'], new String('UTC'), { toString: () => 'UTC' }, '', ' UTC', 'UTC ', 'Utc']) { // eslint-disable-line no-new-wrappers
                let r = date2dayTZ(86400000, z)
                assert.ok(r === '' || r === '1970-01-02', `z=${typeof z}: ${r}`)
            }
            //'UTC'前後有空白或非字串者無效(同Intl不接受), 不因快路徑而變為有效
            assert.ok(date2dayTZ(86400000, ' UTC') === '' && date2dayTZ(86400000, 'UTC ') === '' && date2dayTZ(86400000, new String('UTC')) === '' && date2dayTZ(86400000, ['UTC']) === '') // eslint-disable-line no-new-wrappers
        })

    })

})
