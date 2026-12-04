import assert from 'assert'
import getDayOfWeek from '../src/getDayOfWeek.mjs'
import badValues from './tools/badValues864.mjs'
import { sakamoto } from './tools/timeRef864.mjs'
import { allDays } from './tools/civilDays.mjs'


//規格: JSDoc(0為星期日~6為星期六; g須為有效日時間'YYYY-MM-DD', 年份0000~9999; 無效回null; 不經本機時間)
describe(`getDayOfWeek`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(getDayOfWeek('2026-12-04'), 5)
        assert.strict.deepStrictEqual(getDayOfWeek('2000-01-01'), 6)
        assert.strict.deepStrictEqual(getDayOfWeek('0000-01-01'), 6)
        assert.strict.deepStrictEqual(getDayOfWeek('2019-02-29'), null)
    })

    it(`should agree with the Sakamoto algorithm for every day of the years 0000~0410, 1580~1600, 1960~2110 and 9990~9999 (enumerated by month lengths, not by Date)`, function() {
        let n = 0
        for (let [y0, y1] of [[0, 410], [1580, 1600], [1960, 2110], [9990, 9999]]) {
            for (let g of allDays(y0, y1)) {
                let [y, m, d] = g.split('-').map(Number)
                assert.strict.deepStrictEqual(getDayOfWeek(g), sakamoto(y, m, d), g)
                n++
            }
        }
        assert.strict.ok(n > 200000)
    })

    it(`should return null for a nonexistent day or another format ('2019-02-29', '2026-13-01', '2026-00-10', '2026-1-1', '2026/01/01', '2026-01-01T00:00:00', ' 2026-01-01', '10000-01-01')`, function() {
        for (let g of ['2019-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1', '2026/01/01', '2026-01-01T00:00:00', ' 2026-01-01', '2026-01-01 ', '10000-01-01', '-001-01-01']) {
            assert.strict.deepStrictEqual([g, getDayOfWeek(g)], [g, null])
        }
    })

    it(`should return null without throwing for non-string inputs (wrapper objects, revoked Proxy, Symbol, BigInt)`, function() {
        badValues().forEach((v, i) => {
            assert.ok(getDayOfWeek(v) === null, `bad value #${i}`)
        })
    })

})
