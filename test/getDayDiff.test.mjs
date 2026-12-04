import assert from 'assert'
import getDayDiff from '../src/getDayDiff.mjs'
import badValues from './tools/badValues864.mjs'
import { daysFromCivil } from './tools/civilDays.mjs'
import { pad } from './tools/timeRef864.mjs'


//規格: JSDoc(gEnd減gStart之曆日數, 整數; g須為有效日時間'YYYY-MM-DD'; 無效回null; 不經本機時間)
describe(`getDayDiff`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(getDayDiff('2019-01-01', '2019-03-01'), 59)
        assert.strict.deepStrictEqual(getDayDiff('2020-03-01', '2020-02-28'), -2)
        assert.strict.deepStrictEqual(getDayDiff('1974-04-01', '1974-04-02'), 1)
        assert.strict.deepStrictEqual(getDayDiff('2019-01-01', '2019-02-30'), null)
    })

    it(`should equal the difference of Hinnant day numbers for pseudo-random pairs over 0000~9999 (fixed seed) and for the extremes`, function() {
        let seed = 864
        let rnd = () => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return seed / 2147483648
        }
        let dim = (y, m) => new Array(12).fill(0).map((x, i) => [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][i])[m - 1]
        let pick = () => {
            let y = Math.floor(rnd() * 10000)
            let m = 1 + Math.floor(rnd() * 12)
            let d = 1 + Math.floor(rnd() * dim(y, m))
            return [y, m, d]
        }
        for (let i = 0; i < 20000; i++) {
            let a = pick()
            let b = pick()
            let ga = `${pad(a[0], 4)}-${pad(a[1])}-${pad(a[2])}`
            let gb = `${pad(b[0], 4)}-${pad(b[1])}-${pad(b[2])}`
            assert.strict.deepStrictEqual(getDayDiff(ga, gb), daysFromCivil(...b) - daysFromCivil(...a), `${ga} ${gb}`)
        }
        assert.strict.deepStrictEqual(getDayDiff('0000-01-01', '9999-12-31'), 3652424)
        assert.strict.deepStrictEqual(getDayDiff('0099-12-31', '0100-01-01'), 1)
        assert.strict.deepStrictEqual(getDayDiff('0000-02-28', '0000-03-01'), 2) //0000為閏年
        assert.strict.deepStrictEqual(Object.is(getDayDiff('2019-01-01', '2019-01-01'), 0), true) //不為-0
    })

    it(`should return null for nonexistent days, other formats and time strings`, function() {
        for (let [a, b] of [['2019-02-29', '2019-03-01'], ['2019-01-01', '2019-13-01'], ['2019-01-01T00:00:00', '2019-01-02'], ['2019-1-1', '2019-01-02'], ['2019-01-01', '10000-01-01'], ['', '2019-01-01']]) {
            assert.strict.deepStrictEqual([a, b, getDayDiff(a, b)], [a, b, null])
        }
    })

    it(`should return null without throwing for non-string inputs`, function() {
        badValues().forEach((v, i) => {
            assert.ok(getDayDiff(v, '2019-01-01') === null, `gStart #${i}`)
            assert.ok(getDayDiff('2019-01-01', v) === null, `gEnd #${i}`)
        })
    })

})
