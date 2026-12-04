import assert from 'assert'
import getMonthNthDayOfWeek from '../src/getMonthNthDayOfWeek.mjs'
import badValues from './tools/badValues864.mjs'
import { nthDayOfWeekRef, pad } from './tools/timeRef864.mjs'


//規格: JSDoc(g為'YYYY-MM'或'YYYY-MM-DD'只取年月; n為1~5或-1~-5, -1為最後一個; w為0~6; 該月無第n個或無效回''; 不經本機時間)
describe(`getMonthNthDayOfWeek`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-11', 4, 4), '2026-11-26')
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-05', -1, 1), '2026-05-25')
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-12-15', 1, 5), '2026-12-04')
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-02', 5, 1), '')
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-02', 0, 1), '')
    })

    it(`should agree with the reference (enumerating the days of the month by Sakamoto weekdays) for every n in ±1~±5 and w in 0~6, for every month of 0000~0120, 1990~2030 and 9980~9999`, function() {
        let n0 = 0
        let nEmpty = 0
        for (let [y0, y1] of [[0, 120], [1990, 2030], [9980, 9999]]) {
            for (let y = y0; y <= y1; y++) {
                for (let m = 1; m <= 12; m++) {
                    let g = `${pad(y, 4)}-${pad(m)}`
                    for (let n of [1, 2, 3, 4, 5, -1, -2, -3, -4, -5]) {
                        for (let w = 0; w <= 6; w++) {
                            let want = nthDayOfWeekRef(y, m, n, w)
                            nEmpty += want === '' ? 1 : 0
                            n0++
                            assert.strict.deepStrictEqual(getMonthNthDayOfWeek(g, n, w), want, `${g} ${n} ${w}`)
                        }
                    }
                }
            }
        }
        //鑑別前提: 軸上有「該月無第5個」之案
        assert.strict.ok(n0 > 100000 && nEmpty > 1000)
    })

    it(`should accept numeric strings for n and w, and a day string (taking only its year and month)`, function() {
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-11-30', '4', ' 4 '), '2026-11-26')
        assert.strict.deepStrictEqual(getMonthNthDayOfWeek('2026-11-01', '-1', '0'), '2026-11-29')
    })

    it(`should return '' for invalid g, n or w (n 0, ±6, 1.5; w -1, 7; nonexistent days; other formats)`, function() {
        let rows = [
            ['2026-13', 1, 1], ['2026-02-30', 1, 1], ['2026-1', 1, 1], ['2026', 1, 1], ['10000-01', 1, 1],
            ['2026-01', 0, 1], ['2026-01', 6, 1], ['2026-01', -6, 1], ['2026-01', 1.5, 1], ['2026-01', '1.5', 1], ['2026-01', '', 1],
            ['2026-01', 1, -1], ['2026-01', 1, 7], ['2026-01', 1, 0.5], ['2026-01', 1, ''],
        ]
        for (let [g, n, w] of rows) {
            assert.strict.deepStrictEqual([g, n, w, getMonthNthDayOfWeek(g, n, w)], [g, n, w, ''])
        }
    })

    it(`should return '' without throwing for non-string g and invalid values of n and w`, function() {
        badValues().forEach((v, i) => {
            assert.ok(getMonthNthDayOfWeek(v, 1, 1) === '', `g #${i}`)
            if (v !== 1 && v !== -1) { //1、-1為有效之n
                assert.ok(getMonthNthDayOfWeek('2026-01', v, 1) === '', `n #${i}`)
            }
            if (v !== 1 && v !== 0) { //0、1為有效之w
                assert.ok(getMonthNthDayOfWeek('2026-01', 1, v) === '', `w #${i}`)
            }
        })
    })

})
