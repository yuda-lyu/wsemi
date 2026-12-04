//addTimeCases864.mjs: addHour、addMinute、addSecond之共用案例(排程第864項), 期望值取自參考解(parseRef、wallStrRef: Hinnant整數算法, 不經Date)
import assert from 'assert'
import badValues from './badValues864.mjs'
import { parseRef, wallStrRef } from './timeRef864.mjs'


function addTimeCases(fn, unitMs) {

    it(`should equal the reference for times near day, month, year and leap-day boundaries, with and without milliseconds and offsets, for n in a range of values`, function() {
        let ts = ['0000-01-01T00:00:00', '0000-02-28T23:59:59.999', '0099-12-31T23:59:59Z', '1974-03-31T23:30:00+08:00', '2011-12-29T23:00:00', '2026-03-08T01:59:59-05:00', '2020-02-29T12:00:00.500+05:45', '9999-12-31T23:59:59.999-00:00']
        let ns = [0, 1, -1, 2, -2, 59, 60, 61, -61, 1439, 1440, -1440, 86400, -86400, 527040, -527040, 3652425 * 24, -3652425 * 24]
        let nEmpty = 0
        for (let t of ts) {
            let p = parseRef(t)
            for (let n of ns) {
                let w = wallStrRef(p.wall + n * unitMs, p.withMs)
                let want = w === '' ? '' : w + p.offStr
                nEmpty += want === '' ? 1 : 0
                assert.strict.deepStrictEqual(fn(t, n), want, `${t} ${n}`)
                assert.strict.deepStrictEqual(fn(t, String(n)), want, `${t} '${n}'`)
            }
        }
        //鑑別前提: 軸上有超出0000~9999之案
        assert.strict.ok(nEmpty > 0)
    })

    it(`should return '' for invalid t (invalid offset, nonexistent, day string, other formats) and invalid n (fraction, out of safe range, empty)`, function() {
        for (let t of ['2019-01-01T12:34:56+24:00', '2019-01-01T12:34:56|08:00', '2019-02-29T00:00:00', '2019-01-01', '2019-01-01T00:00', '2019-01-01 00:00:00', '10000-01-01T00:00:00']) {
            assert.strict.deepStrictEqual([t, fn(t, 1)], [t, ''])
        }
        for (let n of [1.5, '1.5', '', ' ', 'abc', 9007199254740992, '1e400', NaN, Infinity]) {
            assert.ok(fn('2019-01-01T00:00:00', n) === '', String(n))
        }
    })

    it(`should return '' without throwing for non-string t and invalid n`, function() {
        badValues().forEach((v, i) => {
            assert.ok(fn(v, 1) === '', `t #${i}`)
            if (v !== 0 && v !== 1 && v !== -1) {
                assert.ok(fn('2019-01-01T00:00:00', v) === '', `n #${i}`)
            }
        })
    })

    it(`should not depend on the local time zone (a local DST gap time stays a plain wall-clock addition)`, function() {
        assert.strict.deepStrictEqual(fn('2026-03-08T02:30:00', 0), '2026-03-08T02:30:00')
        assert.strict.deepStrictEqual(fn('1979-07-01T00:30:00', 0), '1979-07-01T00:30:00')
    })

}


export default addTimeCases
