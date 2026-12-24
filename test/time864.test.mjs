import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import istimeTZ from '../src/istimeTZ.mjs'
import istimemsTZ from '../src/istimemsTZ.mjs'
import isDate from '../src/isDate.mjs'
import timeTZ2day from '../src/timeTZ2day.mjs'
import timemsTZ2time from '../src/timemsTZ2time.mjs'
import { loadStubbed } from './tools/domStubKit.mjs'
import { daysFromCivil, civilFromDays } from './tools/civilDays.mjs'
import { sakamoto, wallMsRef, wallStrRef, offsetMsRef, isOffsetRef, zoneIsoRef, time2msRef, pad } from './tools/timeRef864.mjs'


//排程第864項(第849、852項): 時間函數之缺陷修正與新增
//  規格來源: 各函數之JSDoc(istimeTZ、istimemsTZ之有效偏移'Z'或'±HH:mm'且HH為00~23、mm為00~59; genClockTZ年份0000~0099; now2str系不經dayjs之format;
//    isday系不需dayjs; 新增函數不經本機時間、年份0000~9999)
//  驗法: 期望值取自test/tools/timeRef864.mjs之獨立參考解(不經Date之日曆運算、Intl之longOffset取偏移、逐字元判定偏移); 多時區以子行程(test/tools/time864Runner.mjs)之TZ環境變數執行,
//    並斷言子行程之系統時區名稱與getTimezoneOffset確已生效
//  修前紅: 環境變數WSEMI_TIME864_SRC指向修前之src資料夾時, 子行程改載該處之模組(修前無新函數, 其呼叫得'THROW:'字串)


let runner = fileURLToPath(new URL('./tools/time864Runner.mjs', import.meta.url))
let run = (tz, cfg) => {
    let r = spawnSync(process.execPath, [runner, JSON.stringify(cfg)], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true, timeout: 60000 })
    assert.strict.deepStrictEqual(r.status, 0, r.stderr)
    let o = JSON.parse(r.stdout)
    assert.strict.deepStrictEqual(o.tz, new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone) //子行程之系統時區即所設者(TZ未生效時不得當作已驗; ICU之正規名如Asia/Kathmandu為Asia/Katmandu)
    //probe之getTimezoneOffset須等於參考解之偏移(整分之時刻), 證TZ確已生效
    let want = (cfg.probe || []).map((ms) => {
        let v = -offsetMsRef(tz, ms) / 60000
        return v === 0 ? 0 : v
    })
    assert.strict.deepStrictEqual(o.tzo, want, `getTimezoneOffset in ${tz}`)
    return o.results
}

//ms, 以UTC欄位取時刻(不經Date之參考)
let msOf = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => wallMsRef(y, mo, d, h, mi, s, ms)

//PROBE, 各時區皆為整分偏移之時刻(2026年冬、夏), 供斷言getTimezoneOffset
let PROBE = [msOf(2026, 1, 15, 12), msOf(2026, 7, 15, 12)]

let ZONES = ['Pacific/Apia', 'Pacific/Kiritimati', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'America/Asuncion', 'America/New_York', 'Europe/London', 'America/Sao_Paulo', 'Asia/Taipei', 'UTC']


describe(`time864 (排程第864項)`, function() {

    describe(`參考解自驗`, function() {

        it(`sakamoto should give known weekdays and advance by one per day from 0000-01-01 through 0401-12-31 (agreeing with day numbers of the Hinnant algorithm)`, function() {
            assert.strict.deepStrictEqual([sakamoto(1970, 1, 1), sakamoto(2000, 1, 1), sakamoto(1, 1, 1), sakamoto(2026, 12, 4), sakamoto(0, 1, 1), sakamoto(0, 2, 29)], [4, 6, 1, 5, 6, 2])
            let z0 = daysFromCivil(0, 1, 1)
            let z1 = daysFromCivil(401, 12, 31)
            for (let z = z0; z <= z1; z++) {
                let c = civilFromDays(z)
                assert.strict.deepStrictEqual(sakamoto(c.y, c.m, c.d), (((z + 4) % 7) + 7) % 7) //1970-01-01(z=0)為星期四
            }
        })

        it(`wallStrRef should invert wallMsRef, and offsetMsRef should read known offsets (Kathmandu 1900 +05:41:16, Monrovia 1900 -00:43:08, New York summer -04:00, UTC)`, function() {
            for (let [y, mo, d, h, mi, s, ms] of [[0, 1, 1, 0, 0, 0, 0], [99, 12, 31, 23, 59, 59, 999], [1969, 12, 31, 23, 59, 59, 1], [9999, 12, 31, 23, 59, 59, 999]]) {
                assert.strict.deepStrictEqual(wallStrRef(wallMsRef(y, mo, d, h, mi, s, ms), true), `${pad(y, 4)}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}.${pad(ms, 3)}`)
            }
            assert.strict.deepStrictEqual(offsetMsRef('Asia/Kathmandu', msOf(1900, 1, 1)), (5 * 3600 + 41 * 60 + 16) * 1000)
            assert.strict.deepStrictEqual(offsetMsRef('Africa/Monrovia', msOf(1900, 1, 1)), -(43 * 60 + 8) * 1000)
            assert.strict.deepStrictEqual(offsetMsRef('America/New_York', msOf(2026, 7, 1)), -4 * 3600000)
            assert.strict.deepStrictEqual(offsetMsRef('UTC', msOf(2026, 7, 1)), 0)
        })

    })

    describe(`缺陷1: istimeTZ、istimemsTZ之時區偏移`, function() {

        let SIGNS = ['+', '-', '|', ' ', 'x', '/']

        it(`should accept exactly 'Z' and '±HH:mm' with HH 00~23 and mm 00~59 over all 60000 suffixes (6 signs × 100 × 100), for istimeTZ and istimemsTZ`, function() {
            let nDiffLoose = 0
            for (let sg of SIGNS) {
                for (let h = 0; h < 100; h++) {
                    for (let m = 0; m < 100; m++) {
                        let suf = `${sg}${pad(h)}:${pad(m)}`
                        let want = isOffsetRef(suf)
                        if (/[+|-]\d\d:\d\d/.test(suf) !== want) {
                            nDiffLoose++
                        }
                        assert.strict.deepStrictEqual([suf, istimeTZ(`2019-01-01T12:34:56${suf}`)], [suf, want])
                        assert.strict.deepStrictEqual([suf, istimemsTZ(`2019-01-01T12:34:56.789${suf}`)], [suf, want])
                    }
                }
            }
            //鑑別前提: 修前之寬鬆判定(/[+|-]\d\d:\d\d/)於此軸上與規格不同者不為0
            assert.strict.ok(nDiffLoose > 1000)
        })

        it(`should reject the other offset forms ('±HHmm', '±HH', lowercase 'z', seconds, single-digit hour, non-ASCII digits) and accept 'Z' and '-00:00'`, function() {
            let rows = [
                ['Z', true], ['-00:00', true], ['+23:59', true], ['-23:59', true], ['+00:00', true],
                ['z', false], ['+0800', false], ['+08', false], ['+08:00:00', false], ['08:00', false], ['+8:00', false], ['+08:0', false], ['+٠٨:٠٠', false], ['+24:00', false], ['+08:60', false], ['+99:99', false], ['|08:00', false], ['', false],
            ]
            for (let [suf, want] of rows) {
                assert.strict.deepStrictEqual([suf, istimeTZ(`2019-01-01T12:34:56${suf}`)], [suf, want])
                assert.strict.deepStrictEqual([suf, istimemsTZ(`2019-01-01T12:34:56.789${suf}`)], [suf, want])
            }
        })

        it(`should make the functions validated by istimeTZ/istimemsTZ reject an invalid offset (timeTZ2day, timemsTZ2time give '', isDate gives false)`, function() {
            assert.strict.deepStrictEqual(timeTZ2day('2019-01-01T12:34:56|08:00'), '')
            assert.strict.deepStrictEqual(timeTZ2day('2019-01-01T12:34:56+08:00'), '2019-01-01')
            assert.strict.deepStrictEqual(timemsTZ2time('2019-01-01T12:34:56.789+99:99'), '')
            assert.strict.deepStrictEqual(isDate('2019-01-01T12:34:56+24:00'), false)
            assert.strict.deepStrictEqual(isDate('2019-01-01T12:34:56+23:00'), true)
        })

    })

    describe(`缺陷2: genClockTZ之年份0000~0099`, function() {

        let NOWS = [msOf(99, 6, 15, 3, 4, 5), msOf(0, 3, 1, 12), msOf(50, 12, 31, 20), msOf(100, 1, 1), msOf(2026, 8, 18, 4)]
        let CZ = ['Asia/Taipei', 'America/New_York', 'Asia/Kathmandu', 'UTC']

        it(`iso8, stamp8, date8 should equal the reference (Intl longOffset, offset to the nearest minute, fields of the instant plus that offset) for the years 0000, 0050, 0099, 0100 and 2026`, function() {
            this.timeout(NOWS.length * 60000 + 20000) //依序所起各子行程時限之和加20000(R-TEST-PERF-01規則6, 下同)
            for (let now of NOWS) {
                let calls = []
                for (let z of CZ) {
                    calls.push(['genClockTZ', z, 'iso8'], ['genClockTZ', z, 'stamp8'], ['genClockTZ', z, 'date8'])
                }
                let r = run('UTC', { now, calls, probe: PROBE })
                let want = []
                for (let z of CZ) {
                    //iso8依整分偏移換算; stamp8、date8為真實牆鐘(0099年Asia/Kathmandu之地方平時+05:41:16, 兩者之欄位不同)
                    let wall = zoneIsoRef(z, now, 'wall')
                    want.push(zoneIsoRef(z, now, 'sec'), wall.slice(0, 19).replace(/[-T:]/g, ''), wall.slice(0, 10))
                }
                assert.strict.deepStrictEqual(r, want, `now=${now}`)
            }
        })

        it(`getDate should add calendar days across 0099/0100 without mapping the year to 1999/2000`, function() {
            let r = run('UTC', { now: msOf(99, 12, 31, 12), calls: [['genClockTZ', 'UTC', 'getDate', 1], ['genClockTZ', 'UTC', 'getDate', -365], ['genClockTZ', 'UTC', 'getDate', 0]], probe: PROBE })
            assert.strict.deepStrictEqual(r, ['0100-01-01', '0098-12-31', '0099-12-31'])
        })

    })

    describe(`缺陷3: now2str系不受使用端dayjs全域語系與外掛影響`, function() {

        let CALLS = [['now2str'], ['nowms2str'], ['nowDay2str'], ['now2strp'], ['nowms2strp']]
        let NOW = msOf(2026, 12, 4, 1, 2, 3, 456)

        it(`should give ASCII strings equal to the reference while the global dayjs has preParsePostFormat and the Arabic locale (Asia/Taipei, America/New_York, Asia/Kathmandu)`, function() {
            let tzs = ['Asia/Taipei', 'America/New_York', 'Asia/Kathmandu']
            this.timeout(tzs.length * 60000 + 20000)
            for (let tz of tzs) {
                let r = run(tz, { now: NOW, dayjsLocale: true, calls: [['__dayjsFormat', NOW, 'YYYY'], ...CALLS], probe: PROBE })
                //鑑別前提: 子行程內之全域dayjs確已輸出在地字形
                assert.strict.ok(r[0] !== '2026', `plugin not active: ${r[0]}`)
                let iso = zoneIsoRef(tz, NOW, 'ms')
                let wall = zoneIsoRef(tz, NOW, 'wall')
                let want = [`${iso.slice(0, 19)}${iso.slice(23)}`, iso, wall.slice(0, 10), wall.slice(0, 19).replace(/[-T:]/g, ''), wall.replace(/[-T:.]/g, '')]
                assert.strict.deepStrictEqual(r.slice(1), want, tz)
            }
        })

        it(`should write the exact local offset to the nearest minute (not rounded to 15 minutes) and keep the instant (Asia/Kathmandu 1900 +05:41, Africa/Monrovia 1900 -00:43, Australia/Lord_Howe +10:30)`, function() {
            let tzNows = [['Asia/Kathmandu', msOf(1900, 1, 1, 6)], ['Africa/Monrovia', msOf(1900, 1, 1, 6)], ['Australia/Lord_Howe', msOf(2026, 7, 1)]]
            this.timeout(tzNows.length * 60000 + 20000)
            for (let [tz, now] of tzNows) {
                let r = run(tz, { now, calls: CALLS, probe: PROBE })
                let iso = zoneIsoRef(tz, now, 'ms')
                assert.strict.deepStrictEqual(r[1], iso, tz)
                assert.strict.deepStrictEqual(Date.parse(r[1]), now, tz) //字串解析回之時刻即輸入之時刻
            }
        })

        it(`should take the date and the stamps from the real local wall clock near midnight under an offset with seconds (外審sol第1條: Asia/Kathmandu 1900-01-01T18:18:50Z is 1900-01-02 00:00:06 local, while the ISO string with the rounded offset +05:41 reads 23:59:50)`, function() {
            let now = Date.parse('1900-01-01T18:18:50Z')
            let r = run('Asia/Kathmandu', { now, calls: CALLS, probe: PROBE })
            assert.strict.deepStrictEqual(r, ['1900-01-01T23:59:50+05:41', '1900-01-01T23:59:50.000+05:41', '1900-01-02', '19000102000006', '19000102000006000'])
            //參考解相同
            assert.strict.deepStrictEqual([zoneIsoRef('Asia/Kathmandu', now, 'day'), zoneIsoRef('Asia/Kathmandu', now, 'wall')], ['1900-01-02', '1900-01-02T00:00:06.000'])
        })

    })

    describe(`評估4: 判斷函數與now2str系不需dayjs`, function() {

        it(`should give results without throwing when dayjs is not available (UMD without the dayjs global)`, async function() {
            let rows = [
                ['isday', ['2019-01-01'], true], ['istime', ['2019-01-01T12:34:56'], true], ['istimems', ['2019-01-01T12:34:56.789'], true], ['ismonth', ['2019-02'], true],
                ['istimeTZ', ['2019-01-01T12:34:56+08:00'], true], ['istimemsTZ', ['2019-01-01T12:34:56.789Z'], true], ['isDate', ['2019-02-30'], false], ['isday', ['2019-02-30'], false],
            ]
            for (let [name, args, want] of rows) {
                let f = await loadStubbed(name, { noDayjs: true })
                assert.strict.deepStrictEqual([name, f(...args)], [name, want])
            }
            for (let name of ['now2str', 'nowms2str', 'nowDay2str', 'now2strp', 'nowms2strp']) {
                let f = await loadStubbed(name, { noDayjs: true })
                let r = f()
                assert.strict.ok(typeof r === 'string' && /^\d{4}/.test(r), name)
            }
        })

        it(`timemsTZ2past/expire (still using dayjs) should return the invalid-t result for an invalid t and throw 'invalid dayjs' only for a valid t when dayjs is not available, as before (外審sol第3條)`, async function() {
            let msgT = 'invalid t: must be a time string YYYY-MM-DDTHH:mm:ss.SSS with a time zone (Z, +HH:mm or -HH:mm)'
            for (let name of ['timemsTZ2past', 'timemsTZ2expire']) {
                let f = await loadStubbed(name, { noDayjs: true })
                assert.strict.deepStrictEqual(f('bad'), { today: null, msg: '', err: msgT }, name)
                assert.strict.deepStrictEqual(f('2019-01-01T00:00:00.000+24:00'), { today: null, msg: '', err: msgT }, name)
                assert.throws(() => f('2019-01-01T00:00:00.000+08:00', '2019-01-02T00:00:00.000+08:00'), (err) => err instanceof Error && err.message === 'invalid dayjs', name)
            }
        })

    })

    describe(`新增函數: 各時區結果相同且等於參考解`, function() {

        //calls與期望值(期望值取自參考解或手寫)
        let cases = () => {
            let rows = []
            //星期與第n個星期幾
            for (let g of ['0000-01-01', '0000-02-29', '0099-12-31', '0100-01-01', '1582-10-15', '2011-12-30', '1994-12-31', '2026-12-04', '9999-12-31']) {
                let [y, mo, d] = g.split('-').map(Number)
                rows.push([['getDayOfWeek', g], sakamoto(y, mo, d)])
            }
            rows.push([['getMonthNthDayOfWeek', '2011-12', -1, 5], '2011-12-30'], [['getMonthNthDayOfWeek', '0000-02', 5, 2], '0000-02-29'], [['getMonthNthDayOfWeek', '9999-12', -1, 5], '9999-12-31'])
            //曆日差與時間差
            rows.push([['getDayDiff', '2011-12-29', '2011-12-31'], 2], [['getDayDiff', '0099-12-31', '0100-01-01'], 1], [['getDayDiff', '9999-12-31', '0000-01-01'], -(daysFromCivil(9999, 12, 31) - daysFromCivil(0, 1, 1))])
            rows.push([['getTimeDiff', '2026-03-08T00:00:00', '2026-03-09T00:00:00', 'hours'], 24], [['getTimeDiff', '2026-03-08T01:00:00-05:00', '2026-03-08T03:00:00-04:00', 'hours'], 1], [['getTimeDiff', '0099-12-31T23:59:59.999Z', '0100-01-01T00:00:00+00:00', 'milliseconds'], 1])
            //時分秒加減與固定偏移
            rows.push([['addHour', '2011-12-29T23:00:00', 1], '2011-12-30T00:00:00'], [['addMinute', '0099-12-31T23:59:00.500+05:45', 1], '0100-01-01T00:00:00.500+05:45'], [['addSecond', '2026-03-08T01:59:59-05:00', 1], '2026-03-08T02:00:00-05:00'])
            rows.push([['timeTZ2offset', '2026-03-08T07:00:00Z', '-05:00'], '2026-03-08T02:00:00-05:00'], [['timeTZ2offset', '0100-01-01T00:00:00+08:00', 'Z'], '0099-12-31T16:00:00Z'])
            //指定時區之字串與反向
            let insts = [msOf(2011, 12, 30, 10), msOf(1994, 12, 31, 10), msOf(2026, 10, 3, 15, 30), msOf(2026, 4, 4, 15, 15), msOf(1985, 12, 31, 18, 30), msOf(2024, 3, 24, 2, 59, 59, 999), msOf(2026, 3, 8, 7), msOf(2026, 11, 1, 5, 30), msOf(1900, 1, 1, 6), msOf(50, 6, 1), msOf(0, 1, 1, 12)]
            for (let z of ZONES) {
                for (let ms of insts) {
                    rows.push([['date2strTZ', ms, z], zoneIsoRef(z, ms, 'sec')], [['datems2strTZ', { $date: ms }, z], zoneIsoRef(z, ms, 'ms')], [['date2dayTZ', ms, z], zoneIsoRef(z, ms, 'day')])
                }
            }
            let walls = [['2011-12-30T12:00:00', 'Pacific/Apia'], ['2011-12-29T23:59:59.999', 'Pacific/Apia'], ['1994-12-31T00:00:00', 'Pacific/Kiritimati'], ['2026-10-04T02:15:00', 'Australia/Lord_Howe'], ['2026-04-05T01:45:00', 'Australia/Lord_Howe'], ['1986-01-01T00:10:00', 'Asia/Kathmandu'], ['2024-03-23T23:30:00', 'America/Asuncion'], ['2026-03-08T02:30:00', 'America/New_York'], ['2026-11-01T01:30:00', 'America/New_York'], ['2018-11-04', 'America/Sao_Paulo'], ['0050-06-01T12:00:00', 'Asia/Taipei'], ['1900-01-01T00:00:00', 'Asia/Kathmandu']]
            for (let [t, z] of walls) {
                for (let dis of ['compatible', 'earlier', 'later', 'reject']) {
                    rows.push([['time2msTZ', t, z, { disambiguation: dis }], time2msRef(t, z, dis)])
                }
            }
            return rows
        }

        it(`should give the reference values in every system time zone (calls are the same; the system zone must not matter)`, function() {
            this.timeout(ZONES.length * 60000 + 20000)
            let rows = cases()
            let calls = rows.map((x) => x[0])
            let want = rows.map((x) => x[1])
            //鑑別前提: 反向之案涵蓋唯一、空窗、重疊(reject時有null, 且earlier與later有不同者)
            let t2 = rows.filter((x) => x[0][0] === 'time2msTZ')
            assert.strict.ok(t2.some((x) => x[1] === null) && t2.some((x) => x[1] !== null))
            for (let tz of ZONES) {
                assert.strict.deepStrictEqual(run(tz, { calls, probe: PROBE }), want, tz)
            }
        })

        it(`date2str and datems2str should follow the system time zone and equal the reference of that zone (instants at DST changes, LMT, years 0000~0099 and 9999)`, function() {
            this.timeout(ZONES.length * 60000 + 20000)
            let insts = [msOf(2026, 3, 8, 7), msOf(2026, 11, 1, 5, 30), msOf(2011, 12, 30, 10), msOf(2026, 10, 3, 15, 30), msOf(1900, 1, 1, 6), msOf(50, 6, 1, 12, 0, 0, 7), msOf(0, 1, 1, 12), msOf(9999, 12, 31, 12), msOf(10000, 1, 1, 12)]
            for (let tz of ZONES) {
                let calls = []
                let want = []
                for (let ms of insts) {
                    calls.push(['date2str', ms], ['datems2str', { $date: ms }])
                    want.push(zoneIsoRef(tz, ms, 'sec'), zoneIsoRef(tz, ms, 'ms'))
                }
                assert.strict.deepStrictEqual(run(tz, { calls, probe: PROBE }), want, tz)
            }
        })

    })

})
