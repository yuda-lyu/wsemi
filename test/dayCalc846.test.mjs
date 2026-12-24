import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import addDay from '../src/addDay.mjs'
import addYear from '../src/addYear.mjs'
import getMonthLastDay from '../src/getMonthLastDay.mjs'
import getTimeBetween from '../src/getTimeBetween.mjs'
import { loadStubbed } from './tools/domStubKit.mjs'
import { daysFromCivil, civilFromDays, fmt, allDays, isLeap } from './tools/civilDays.mjs'


//排程第846項(使用者2026-12-03裁示): addDay、addYear、getMonthLastDay不經本機時間; getTimeBetween起訖相同回[tstart]
//  規格來源: 三函數JSDoc(不含時區之日曆日, 以日曆欄位運算, 不經本機時間, 各時區之結果皆相同; 不需dayjs)、getTimeBetween之JSDoc(頭尾皆含)
//  驗法: 子行程(test/tools/timeBetweenRunner.mjs)於有夏令之時區、整日跳過之時區(Pacific/Apia 2011-12-30、Pacific/Kiritimati 1994-12-31)、
//    午夜起跳之時區(America/Sao_Paulo 2018-11-04)與Asia/Taipei、UTC執行; 各時區之結果須相同且等於下列手寫之期望值(依格里曆)
//  修前紅: 環境變數WSEMI_TIME675_SRC指向修前之src資料夾時, 子行程改載該處之模組(修前無三函數, 其呼叫得'THROW:'字串; getTimeBetween起訖相同得[])


let runner = fileURLToPath(new URL('./tools/timeBetweenRunner.mjs', import.meta.url))
let run = (tz, calls, walls = []) => {
    let r = spawnSync(process.execPath, [runner, JSON.stringify(calls), JSON.stringify(walls)], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true, timeout: 60000 })
    assert.strict.deepStrictEqual(r.status, 0, r.stderr)
    let o = JSON.parse(r.stdout)
    assert.strict.deepStrictEqual(o.tz, tz) //確認子行程之系統時區即所設者(TZ未生效時不得當作已驗)
    return o
}

let TZS = ['America/New_York', 'Europe/London', 'Australia/Sydney', 'America/Sao_Paulo', 'Pacific/Apia', 'Pacific/Kiritimati', 'Asia/Taipei', 'UTC']

//鑑別前提: 各日之時刻於其時區不存在(整日跳過、午夜起跳、夏令空窗), 於UTC則否
let GAPS = [
    ['Pacific/Apia', '2011-12-30T12:00:00'], //整日跳過
    ['Pacific/Kiritimati', '1994-12-31T12:00:00'], //整日跳過
    ['America/Sao_Paulo', '2018-11-04T00:00:00'], //午夜起跳, 該日之00:00不存在
    ['America/New_York', '2026-03-08T02:30:00'], //夏令空窗
    ['Europe/London', '2026-03-29T01:30:00'],
    ['Australia/Sydney', '2026-10-04T02:30:00'],
]

//期望值(手寫, 依格里曆, 各時區皆同): 逐項為[說明, 呼叫, 期望]
let CASES = [
    //addDay: 跨整日跳過之日、午夜起跳之日、夏令切換之日
    ['addDay Apia整日跳過之前一日+1', ['addDay', '2011-12-29', 1], '2011-12-30'],
    ['addDay Apia整日跳過之前一日+2', ['addDay', '2011-12-29', 2], '2011-12-31'],
    ['addDay Apia整日跳過之次日-1', ['addDay', '2011-12-31', -1], '2011-12-30'],
    ['addDay 自Apia跳過之日起', ['addDay', '2011-12-30', 1], '2011-12-31'],
    ['addDay Kiritimati整日跳過', ['addDay', '1994-12-30', 1], '1994-12-31'],
    ['addDay Kiritimati跨年', ['addDay', '1994-12-30', 2], '1995-01-01'],
    ['addDay Sao_Paulo午夜起跳', ['addDay', '2018-11-03', 1], '2018-11-04'],
    ['addDay Sao_Paulo午夜起跳之次日-1', ['addDay', '2018-11-05', -1], '2018-11-04'],
    ['addDay New_York夏令起', ['addDay', '2026-03-07', 1], '2026-03-08'],
    ['addDay New_York夏令止', ['addDay', '2026-10-31', 2], '2026-11-02'],
    ['addDay London夏令起至一年後', ['addDay', '2026-03-29', 365], '2027-03-29'],
    ['addDay 閏日', ['addDay', '2020-02-28', 1], '2020-02-29'],
    ['addDay 年份0050', ['addDay', '0050-03-04', 1], '0050-03-05'],
    ['addDay 年份0000閏日', ['addDay', '0000-03-01', -1], '0000-02-29'],
    ['addDay 越過9999', ['addDay', '9999-12-31', 1], ''],
    ['addDay 越過0000', ['addDay', '0000-01-01', -1], ''],
    ['addDay n無效', ['addDay', '2020-01-01', 1.5], ''],
    //addYear
    ['addYear 至Apia跳過之日', ['addYear', '2010-12-30', 1], '2011-12-30'],
    ['addYear 至Kiritimati跳過之日', ['addYear', '1993-12-31', 1], '1994-12-31'],
    ['addYear 至Sao_Paulo午夜起跳之日', ['addYear', '2017-11-04', 1], '2018-11-04'],
    ['addYear 閏日至平年', ['addYear', '2012-02-29', -1], '2011-02-28'],
    ['addYear 閏日至閏年', ['addYear', '2012-02-29', 4], '2016-02-29'],
    ['addYear 年份0004閏日至0000', ['addYear', '0004-02-29', -4], '0000-02-29'],
    //外審(sol)第2條: 來源日即整日跳過之日(只把來源之驗證改為本機時間者會誤判無效)
    ['addYear 自Apia跳過之日起', ['addYear', '2011-12-30', 1], '2012-12-30'],
    ['addYear 自Kiritimati跳過之日起', ['addYear', '1994-12-31', -1], '1993-12-31'],
    ['addDay 自Kiritimati跳過之日起', ['addDay', '1994-12-31', 1], '1995-01-01'],
    ['addYear 越過9999', ['addYear', '9999-06-15', 1], ''],
    //getMonthLastDay
    ['getMonthLastDay Apia跳過之月', ['getMonthLastDay', '2011-12'], '2011-12-31'],
    ['getMonthLastDay Kiritimati之日', ['getMonthLastDay', '1994-12-31'], '1994-12-31'],
    //外審(sol)第3條: 月末日即整日跳過之日, 以月字串與該月首日各驗一次(只把月字串分支改為本機時間者得1995-01-01)
    ['getMonthLastDay Kiritimati跳過之月(月字串)', ['getMonthLastDay', '1994-12'], '1994-12-31'],
    ['getMonthLastDay Kiritimati跳過之月(該月首日)', ['getMonthLastDay', '1994-12-01'], '1994-12-31'],
    ['getMonthLastDay Apia跳過之日', ['getMonthLastDay', '2011-12-30'], '2011-12-31'],
    ['getMonthLastDay Sao_Paulo之月', ['getMonthLastDay', '2018-11-04'], '2018-11-30'],
    ['getMonthLastDay 閏年2月', ['getMonthLastDay', '2020-02'], '2020-02-29'],
    ['getMonthLastDay 0000年2月', ['getMonthLastDay', '0000-02'], '0000-02-29'],
    ['getMonthLastDay 1900年2月', ['getMonthLastDay', '1900-02'], '1900-02-28'],
    ['getMonthLastDay 9999年12月', ['getMonthLastDay', '9999-12'], '9999-12-31'],
    ['getMonthLastDay 不存在之日', ['getMonthLastDay', '2019-02-29'], ''],
    //getTimeBetween起訖相同(各unit)與起大於訖
    ['getTimeBetween 起訖相同years', ['getTimeBetween', '2019', '2019', 'years'], ['2019']],
    ['getTimeBetween 起訖相同months', ['getTimeBetween', '2011-12', '2011-12', 'months'], ['2011-12']],
    ['getTimeBetween 起訖相同days(Apia跳過之日)', ['getTimeBetween', '2011-12-30', '2011-12-30', 'days'], ['2011-12-30']],
    ['getTimeBetween 起訖相同days(Sao_Paulo午夜起跳)', ['getTimeBetween', '2018-11-04', '2018-11-04'], ['2018-11-04']],
    ['getTimeBetween 起訖相同hours(空窗)', ['getTimeBetween', '2026-03-08T02', '2026-03-08T02', 'hours'], ['2026-03-08T02']],
    ['getTimeBetween 起訖相同minutes', ['getTimeBetween', '2026-03-29T01:30', '2026-03-29T01:30', 'minutes'], ['2026-03-29T01:30']],
    ['getTimeBetween 起訖相同seconds', ['getTimeBetween', '2026-10-04T02:30:00', '2026-10-04T02:30:00', 'seconds'], ['2026-10-04T02:30:00']],
    ['getTimeBetween 起大於訖', ['getTimeBetween', '2011-12-31', '2011-12-30', 'days'], []],
    ['getTimeBetween 起訖相同而無效', ['getTimeBetween', '2019-02-30', '2019-02-30', 'days'], []],
]


describe(`排程第846項: addDay、addYear、getMonthLastDay不經本機時間, getTimeBetween起訖相同(多時區矩陣)`, function() {

    //參考解(test/tools/civilDays.mjs)之自驗: 兩種獨立算法(Hinnant整數算法與逐日列舉)互證, 並以已知值與不變量核對
    it(`參考解自驗: the integer reference and the day-by-day enumeration agree for every day of the years 0000 to 9999, with known values and invariants`, function() {
        let list = allDays(0, 9999)
        assert.strict.deepStrictEqual(list.length, 3652425) //10000 × 365.2425
        assert.strict.deepStrictEqual(daysFromCivil(1970, 1, 1), 0)
        assert.strict.deepStrictEqual(daysFromCivil(2000, 3, 1), 11017)
        assert.strict.deepStrictEqual(daysFromCivil(0, 1, 1), -719528)
        let z0 = daysFromCivil(0, 1, 1)
        for (let i = 0; i < list.length; i++) {
            let g = list[i]
            let y = Number(g.slice(0, 4))
            let m = Number(g.slice(5, 7))
            let d = Number(g.slice(8, 10))
            let z = daysFromCivil(y, m, d)
            if (z !== z0 + i) {
                assert.fail(`daysFromCivil of ${g} is ${z}, expected ${z0 + i} (consecutive days)`)
            }
            let c = civilFromDays(z)
            if (fmt(c.y, c.m, c.d) !== g) {
                assert.fail(`civilFromDays(${z}) is not ${g} (round trip)`)
            }
        }
        //每年天數依閏年
        for (let y of [0, 1, 4, 100, 400, 1900, 2000, 2019, 2020, 9999]) {
            assert.strict.deepStrictEqual(daysFromCivil(y + 1, 1, 1) - daysFromCivil(y, 1, 1), isLeap(y) ? 366 : 365, `year ${y}`)
        }
    })

    let cache = {}
    let runAll = (tz) => {
        if (!cache[tz]) {
            cache[tz] = run(tz, CASES.map((x) => x[1]), GAPS.map((g) => g[1]))
        }
        return cache[tz]
    }

    //preZones, 前提案所用之時區(不重複): runAll依時區快取, 而前提案先於其餘用到runAll之各案執行, 故各時區各起1個子行程
    let preZones = [...new Set(GAPS.map((g) => g[0])), 'UTC']

    it(`前提: each gap input does not exist as a local time in its own time zone, and none is a gap in UTC (otherwise the matrix proves nothing)`, function() {
        this.timeout(preZones.length * 60000 + 20000) //依序所起各子行程時限之和加20000(R-TEST-PERF-01規則6)
        for (let i = 0; i < GAPS.length; i++) {
            let [tz] = GAPS[i]
            assert.strict.deepStrictEqual(runAll(tz).isGap[i], true, `${GAPS[i][1]} should be a gap in ${tz}`)
        }
        assert.strict.deepStrictEqual(runAll('UTC').isGap, GAPS.map(() => false))
    })

    for (let tz of TZS) {
        it(`[${tz}] addDay, addYear, getMonthLastDay and getTimeBetween (start equal to end) should give the expected calendar results, the same as in every other time zone`, function() {
            let r = runAll(tz).results
            for (let i = 0; i < CASES.length; i++) {
                assert.strict.deepStrictEqual(r[i], CASES[i][2], `${tz} ${CASES[i][0]} ${JSON.stringify(CASES[i][1])}`)
            }
        })
    }

    it(`the three functions should work when dayjs is not available (UMD without the dayjs global): they do not use dayjs`, async function() {
        let f1 = await loadStubbed('addDay', { noDayjs: true })
        assert.strict.deepStrictEqual(f1('2011-12-29', 1), '2011-12-30')
        assert.strict.deepStrictEqual(f1('2019-02-29', 1), '')
        let f2 = await loadStubbed('addYear', { noDayjs: true })
        assert.strict.deepStrictEqual(f2('2020-02-29', 1), '2021-02-28')
        let f3 = await loadStubbed('getMonthLastDay', { noDayjs: true })
        assert.strict.deepStrictEqual(f3('0000-02'), '0000-02-29')
        let f4 = await loadStubbed('getTimeBetween', { noDayjs: true })
        assert.strict.deepStrictEqual(f4('2019-01-03', '2019-01-03', 'days'), ['2019-01-03'])
    })

    it(`(in-process) the current environment should give the same results`, function() {
        let fns = { addDay, addYear, getMonthLastDay, getTimeBetween }
        for (let [label, [fn, ...args], exp] of CASES) {
            assert.strict.deepStrictEqual(fns[fn](...args), exp, label)
        }
    })

})
