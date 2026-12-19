import assert from 'assert'
import time2msTZ from '../src/time2msTZ.mjs'
import date2strTZ from '../src/date2strTZ.mjs'
import tz from '../src/_tz.mjs'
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
        for (let opt of [{ disambiguation: 'LATER' }, { disambiguation: 1 }, { disambiguation: null }, {}, null, 'later', proxy, {
            get disambiguation() {
                throw new Error('x')
            }
        }]) {
            assert.ok(time2msTZ('2026-11-01T01:30:00', 'America/New_York', opt) === want)
        }
    })

    //合成時區(Intl無法表示): 以偏移表代替時區之偏移取值(time2msTZ經_tz物件之zoneOffsetMs取值); off0為首段偏移, trs為[[轉換時刻, 其後偏移]]
    let H = 3600000
    let at = (hhmm) => Date.parse(`2026-06-10T${hhmm}:00Z`)
    let withZone = (off0, trs, fn) => {
        let raw = tz.zoneOffsetMs
        tz.zoneOffsetMs = (f, ms) => trs.reduce((o, [T, v]) => (ms >= T ? v : o), off0)
        try {
            return fn()
        }
        finally {
            tz.zoneOffsetMs = raw
        }
    }
    let all = (t) => DIS.map((dis) => time2msTZ(t, 'UTC', { disambiguation: dis }))

    //第874項: 四個取樣與「前後各1日之間至多一次轉換」不符者(必有兩次以上轉換), 四種disambiguation皆回null(修前回傳錯誤之時刻); 取樣看不出之兩次轉換不在此限(JSDoc限制)
    it(`should return null for all 4 modes when the sampled offsets do not fit at most one transition within one day on each side`, function() {
        let rows = [
            //A→B→A(使用端回饋之型): 01:00為空窗, 05:00實為03:00Z
            ['A→B→A', 0, [[at('00:00'), 2 * H], [at('12:00'), 0]], ['01:00', '05:00']],
            //兩候選時刻落在第三偏移之時段
            ['A→M→B', 0, [[at('00:00'), 3 * H], [at('10:00'), H]], ['05:00']],
            //一候選回讀相符(05:00Z)而另一取樣為第三偏移: 另有02:00Z亦為05:00, 'reject'修前回傳時刻
            ['相符者之外另有第三偏移', 0, [[at('02:00'), 3 * H], [at('04:30'), 0], [at('12:00'), H]], ['05:00']],
            //空窗型但只有一側推移時刻回讀相符: 'earlier'側(04:00Z)讀得第三偏移
            ['往前推移回讀不符', 0, [[at('02:00'), 3 * H], [at('04:30'), H]], ['05:00']],
            //同上, 'compatible'側(05:00Z)讀得第三偏移
            ['往後推移回讀不符', 0, [[at('04:30'), 3 * H], [at('12:00'), H]], ['05:00']],
            //重疊型但只有一側回讀相符: 較早側(03:00Z)讀得第三偏移
            ['重疊型較早側回讀不符', 2 * H, [[at('02:00'), H], [at('04:00'), 0]], ['05:00']],
            //同上, 較晚側(05:00Z)讀得第三偏移(另有03:00Z、04:00Z兩個有效時刻)
            ['重疊型較晚側回讀不符', 2 * H, [[at('04:00'), H], [at('06:00'), 0]], ['05:00']],
            //兩候選皆相符但偏移增加之順序(非單一轉換之重疊)
            ['重疊型而偏移增加', 0, [[at('02:00'), H], [at('04:30'), 0], [at('12:00'), H]], ['05:00']],
            //兩候選皆不相符而偏移減少(非單一轉換之空窗)
            ['空窗型而偏移減少', H, [[at('02:00'), 0], [at('04:30'), H], [at('12:00'), 0]], ['05:00']],
        ]
        for (let [name, off0, trs, walls] of rows) {
            for (let hhmm of walls) {
                let r = withZone(off0, trs, () => all(`2026-06-10T${hhmm}:00`))
                assert.deepStrictEqual(r, [null, null, null, null], `${name} ${hhmm}`)
            }
        }
    })

    //使用端回饋之合成時區(第874項): 於Intl層偽造時區'Fake/TwoTrans'(2026-06-10T00:00Z起12小時+02:00, 其餘+00:00), 經真正之偏移取值路徑; 01:00為空窗, 05:00實為03:00Z
    //  偽造之格式器留在_tz之名稱快取(該名稱僅本案使用; mocha平行模式各檔獨立行程)
    it(`should return null for the two-transition zone faked at the Intl level, instead of a wrong instant`, function() {
        let T0 = at('00:00')
        let T1 = at('12:00')
        let Orig = Intl.DateTimeFormat
        let utc = new Orig('en-US', { timeZone: 'UTC', hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
        Intl.DateTimeFormat = function(locale, o) {
            if (o && o.timeZone === 'Fake/TwoTrans') {
                return { formatToParts: (ms) => utc.formatToParts(ms + (ms >= T0 && ms < T1 ? 2 * H : 0)) }
            }
            return new Orig(locale, o)
        }
        try {
            for (let hhmm of ['01:00', '05:00']) {
                let r = DIS.map((dis) => time2msTZ(`2026-06-10T${hhmm}:00`, 'Fake/TwoTrans', { disambiguation: dis }))
                assert.deepStrictEqual(r, [null, null, null, null], hhmm)
            }
            //鑑別前提: 偽造之偏移確實生效(轉換遠離取樣者照常換算)
            assert.strictEqual(time2msTZ('2026-06-20T05:00:00', 'Fake/TwoTrans'), Date.parse('2026-06-20T05:00:00Z'))
            assert.strictEqual(time2msTZ('2026-06-10T06:00:00', 'Fake/TwoTrans'), null)
        }
        finally {
            Intl.DateTimeFormat = Orig
        }
    })

    it(`should keep gap, overlap and unique results for a single transition (injected offsets)`, function() {
        //偏移於01:00Z由0增為+1(空窗01:00~02:00)
        let up = [[at('01:00'), H]]
        assert.deepStrictEqual(withZone(0, up, () => all('2026-06-10T01:30:00')), [at('01:30'), at('00:30'), at('01:30'), null])
        assert.deepStrictEqual(withZone(0, up, () => all('2026-06-10T00:30:00')), Array(4).fill(at('00:30')))
        assert.deepStrictEqual(withZone(0, up, () => all('2026-06-10T12:00:00')), Array(4).fill(at('11:00')))
        //偏移於01:00Z由+1減為0(重疊01:00~02:00)
        let down = [[at('01:00'), 0]]
        assert.deepStrictEqual(withZone(H, down, () => all('2026-06-10T01:30:00')), [at('00:30'), at('00:30'), at('01:30'), null])
        assert.deepStrictEqual(withZone(H, down, () => all('2026-06-10T00:30:00')), Array(4).fill(at('00:30') - H))
        assert.deepStrictEqual(withZone(H, down, () => all('2026-06-10T12:00:00')), Array(4).fill(at('12:00')))
    })

    //JSDoc常見組合1: 空窗拒收、重疊取較早
    it(`should reject gaps and take the earlier instant of overlaps by comparing 'earlier' with the default (JSDoc combination)`, function() {
        let strict = (t, z) => {
            let e = time2msTZ(t, z, { disambiguation: 'earlier' })
            return e === time2msTZ(t, z) ? e : null
        }
        assert.strict.deepStrictEqual(strict('2026-03-08T02:30:00', 'America/New_York'), null)
        assert.strict.deepStrictEqual(strict('2026-11-01T01:30:00', 'America/New_York'), 1793511000000)
        assert.strict.deepStrictEqual(strict('2026-06-15T12:00:00', 'America/New_York'), time2msTZ('2026-06-15T12:00:00', 'America/New_York', { disambiguation: 'reject' }))
        assert.strict.deepStrictEqual(strict('2011-12-30T12:00:00', 'Pacific/Apia'), null)
        assert.strict.deepStrictEqual(strict('2026-13-01T00:00:00', 'UTC'), null)
        assert.strict.deepStrictEqual(withZone(0, [[at('00:00'), 2 * H], [at('12:00'), 0]], () => strict('2026-06-10T05:00:00', 'UTC')), null)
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
