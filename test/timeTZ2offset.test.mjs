import assert from 'assert'
import timeTZ2offset from '../src/timeTZ2offset.mjs'
import badValues from './tools/badValues864.mjs'
import { parseRef, wallStrRef, isOffsetRef, pad } from './tools/timeRef864.mjs'


//規格: JSDoc(帶有效偏移之時間字串換成另一有效偏移之寫法, 同一時刻; 同精度; 偏移照所給寫法; 年份0000~9999; 無效回'')
describe(`timeTZ2offset`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(timeTZ2offset('2019-01-01T20:00:00Z', '+08:00'), '2019-01-02T04:00:00+08:00')
        assert.strict.deepStrictEqual(timeTZ2offset('2019-01-01T08:00:00.123+08:00', 'Z'), '2019-01-01T00:00:00.123Z')
        assert.strict.deepStrictEqual(timeTZ2offset('2019-01-01T08:00:00+08:00', '-05:30'), '2018-12-31T18:30:00-05:30')
        assert.strict.deepStrictEqual(timeTZ2offset('2019-01-01T08:00:00', '+08:00'), '')
        assert.strict.deepStrictEqual(timeTZ2offset('2019-01-01T08:00:00Z', '+0800'), '')
    })

    it(`should equal the reference (fields by Hinnant day numbers) for times near year, month and leap-day boundaries and every offset in steps of 15 minutes`, function() {
        let ts = ['0000-01-01T00:00:00Z', '0000-02-29T23:30:00.001+05:45', '0099-12-31T20:00:00-03:30', '2019-12-31T23:59:59+14:00', '2020-02-29T00:00:00.999-12:00', '9999-12-31T23:59:59Z']
        let n = 0
        for (let t of ts) {
            let p = parseRef(t)
            for (let m = -23 * 60 - 45; m <= 23 * 60 + 45; m += 15) {
                let off = `${m < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`
                let w = wallStrRef(p.wall - p.off * 60000 + m * 60000, p.withMs)
                let want = w === '' ? '' : w + off
                assert.strict.deepStrictEqual(timeTZ2offset(t, off), want, `${t} ${off}`)
                n++
            }
            assert.strict.deepStrictEqual(timeTZ2offset(t, 'Z').slice(-1), timeTZ2offset(t, 'Z') === '' ? '' : 'Z')
        }
        assert.strict.ok(n > 1000)
    })

    it(`should return '' for an invalid offset (same rule as istimeTZ) and for a time without or with an invalid offset`, function() {
        for (let off of ['+24:00', '+08:60', '|08:00', '+0800', '+08', 'z', ' +08:00', '+08:00 ', 'UTC']) {
            assert.strict.deepStrictEqual(isOffsetRef(off), false)
            assert.strict.deepStrictEqual([off, timeTZ2offset('2019-01-01T00:00:00Z', off)], [off, ''])
        }
        for (let t of ['2019-01-01T00:00:00', '2019-01-01T00:00:00+24:00', '2019-01-01', '2019-02-29T00:00:00Z']) {
            assert.strict.deepStrictEqual([t, timeTZ2offset(t, '+08:00')], [t, ''])
        }
    })

    it(`should return '' without throwing for non-string inputs`, function() {
        badValues().forEach((v, i) => {
            assert.ok(timeTZ2offset(v, '+08:00') === '', `t #${i}`)
            assert.ok(timeTZ2offset('2019-01-01T00:00:00Z', v) === '', `offset #${i}`)
        })
    })

})
