import assert from 'assert'
import fs from 'fs'
import { fileURLToPath } from 'url'
import pseudoRandomIntsNdpRange from '../src/pseudoRandomIntsNdpRange.mjs'
import { refIntsNdp, refReals } from './tools/randOracle.mjs'


describe(`pseudoRandomIntsNdpRange`, function() {

    //因平行化測試故呼叫順序不同, 導致連續相依性測試會無法一致, 故seed=start1(1)須手動測試

    //以pseudoRandom(seed, true)之值u_i(MT19937 genrand_real2)作排序鍵floor(u_i * size)(size = vend - vstart + 1), 由小到大排列索引0~size-1(同鍵依索引), 取前n個後加vstart
    it(`should return [ 1, 4, 7, 9, 8, 0, 3, 2, 5, 6 ] for seed 5489 when the range is [0, 9] (keys floor(reference output / 2^32 * 10) = 8,1,9,8,1,9,9,2,6,3)`, function() {
        assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(0, 9, 10, 5489), [1, 4, 7, 9, 8, 0, 3, 2, 5, 6])
    })

    for (let seed of [123, 12.3, 'abc', 'def', 'BH01S123', 'BH-01:S-123']) {
        for (let [vstart, vend] of [[null, null], [0, 100], [123, 4567]]) {

            it(`should return the permutation of the MT19937 reference values for input ${vstart}, ${vend}, 2, ${JSON.stringify(seed)}`, function() {
                let rr = refIntsNdp(vstart === null ? 0 : vstart, vend === null ? 100 : vend, 2, seed)
                assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(vstart, vend, 2, seed), rr)
            })

        }
    }

    it(`should return the whole permutation of the reference for a range with many tied keys (all 101 values of [0, 100])`, function() {
        let seeds = [5489, 123, 'abc']
        for (let seed of seeds) {
            assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(0, 100, 101, seed), refIntsNdp(0, 100, 101, seed), `seed=${seed}`)
        }
        //鑑別力前提: 排序鍵若取floor(u * (size - 1)), 至少一個種子之排列不同
        let other = (seed) => refReals(seed, 101).map((u, i) => ({ key: Math.floor(u * 100), i })).sort((a, b) => (a.key - b.key) || (a.i - b.i)).map((v) => v.i)
        assert.ok(seeds.some((seed) => JSON.stringify(other(seed)) !== JSON.stringify(refIntsNdp(0, 100, 101, seed))))
    })

    describe(`回傳值落於[vstart, vend](盤點N-D: 修前回0~(vend-vstart)之索引而未加vstart偏移)`, function() {

        //JSDoc首句: 「各元素值域為[vstart,vend]，代表值會大於等於vstart且小於等於vend」; 不重複; 最長為vend-vstart+1個
        let ranges = [
            [100, 105],
            [100, 100],
            [-5, 5],
            [-10, -3],
            [1, 9],
            [123, 4567],
            [-3, 3],
            [1000000, 1000009],
            [0, 9],
            [Number.MAX_SAFE_INTEGER - 9, Number.MAX_SAFE_INTEGER],
            [-Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER + 9],
        ]
        for (let [a, b] of ranges) {
            it(`should return distinct integers within [${a}, ${b}] and cover the whole range when n is large`, function() {
                let size = b - a + 1
                let all = pseudoRandomIntsNdpRange(a, b, size + 5, 'seed')
                assert.strict.deepStrictEqual(all.length, size)
                assert.strict.deepStrictEqual(new Set(all).size, size)
                for (let r of all) {
                    assert.ok(Number.isInteger(r) && r >= a && r <= b, `[${a}, ${b}] -> ${r}`)
                }
                //全取時恰為[a, b]之排列
                assert.strict.deepStrictEqual([...all].sort((x, y) => x - y), Array.from({ length: size }, (v, i) => a + i))
            })
        }

        it(`should return values in [vstart, vend] for the issue example pseudoRandomIntsNdpRange(100, 105, 3) (formerly [1, 3, 4])`, function() {
            let rs = pseudoRandomIntsNdpRange(100, 105, 3)
            assert.strict.deepStrictEqual(rs.length, 3)
            for (let r of rs) {
                assert.ok(r >= 100 && r <= 105, String(r))
            }
        })

        it(`should equal the vstart=0 result of the same seed shifted by vstart (deterministic: same seed, same permutation)`, function() {
            for (let [a, b] of [[100, 105], [-5, 5], [123, 4567], [-10, -3], [7, 7]]) {
                for (let seed of [123, 12.3, 'abc', 'BH01S123', 'BH-01:S-123']) {
                    for (let n of [1, 2, 3, 100]) {
                        let base = pseudoRandomIntsNdpRange(0, b - a, n, seed)
                        let shifted = pseudoRandomIntsNdpRange(a, b, n, seed)
                        assert.strict.deepStrictEqual(shifted, base.map((v) => v + a), `[${a}, ${b}] n=${n} seed=${seed}`)
                    }
                }
            }
        })

        it(`should keep the shift identity at the safe-integer boundary too, order included (the sort key does not contain vstart; terra #11)`, function() {
            //外審terra #11: 排序用之值含大vstart時浮點捨入會改變並列關係; 修後排序用之值不含vstart, 與起點無關
            let m = Number.MAX_SAFE_INTEGER - 9
            for (let seed of ['abc', 'def', 123, 'BH01S123']) {
                for (let n of [1, 3, 10]) {
                    let base = pseudoRandomIntsNdpRange(0, 9, n, seed)
                    assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(m, m + 9, n, seed).map((x) => x - m), base, `seed=${seed} n=${n}`)
                    let neg = -Number.MAX_SAFE_INTEGER
                    assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(neg, neg + 9, n, seed).map((x) => x - neg), base, `neg seed=${seed} n=${n}`)
                }
            }
            //外審所舉之例(修前之修正版曾得[5, 2, 8])
            assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(m, m + 9, 3, 'abc').map((x) => x - m), pseudoRandomIntsNdpRange(0, 9, 3, 'abc'))
        })

        it(`should state in the JSDoc that the default seed 'start1' is not covered by the shift identity`, function() {
            let c = fs.readFileSync(fileURLToPath(new URL('../src/pseudoRandomIntsNdpRange.mjs', import.meta.url)), 'utf8')
            let d = c.slice(c.indexOf('/**'), c.indexOf('*/', c.indexOf('/**')))
            assert.ok(d.indexOf(`seed為'start1'時每次呼叫自增，不在此限`) >= 0)
        })

        it(`should return the reference permutation for vstart=0 (values already within [0, vend], no offset effect)`, function() {
            //vstart=0時無偏移, 結果即參考值推得之索引
            assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(0, 100, 2, 123), refIntsNdp(0, 100, 2, 123))
            assert.strict.deepStrictEqual(pseudoRandomIntsNdpRange(0, 100, 1, 'abc'), refIntsNdp(0, 100, 1, 'abc'))
        })

        it(`should return values in [vstart, vend] for numeric string bounds (the converted value is used)`, function() {
            let rs = pseudoRandomIntsNdpRange(' 100 ', '105', 6, 'seed')
            assert.strict.deepStrictEqual([...rs].sort((x, y) => x - y), [100, 101, 102, 103, 104, 105])
        })

        it(`should state in the JSDoc that the values are within [vstart, vend] and no longer describe an index result`, function() {
            let c = fs.readFileSync(fileURLToPath(new URL('../src/pseudoRandomIntsNdpRange.mjs', import.meta.url)), 'utf8')
            let d = c.slice(c.indexOf('/**'), c.indexOf('*/', c.indexOf('/**')))
            assert.ok(d.indexOf('未加vstart偏移') < 0)
            assert.ok(d.indexOf('回傳0~(vend-vstart)之索引') < 0)
            assert.ok(d.indexOf('@returns {Array}') >= 0)
        })

    })

})
