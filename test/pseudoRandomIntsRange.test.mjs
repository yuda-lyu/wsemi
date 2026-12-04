import assert from 'assert'
import pseudoRandomIntsRange from '../src/pseudoRandomIntsRange.mjs'
import { MT5489_FIRST10, refInts } from './tools/randOracle.mjs'


describe(`pseudoRandomIntsRange`, function() {

    //因平行化測試故呼叫順序不同, 導致連續相依性測試會無法一致, 故seed=start1(1)須手動測試

    //JSDoc: 回傳n個位於[vstart, vend]之偽隨機整數, 依序取pseudoRandom(seed, true)之值u換算floor(u * (vend - vstart + 1) + vstart); pseudoRandom為MT19937 genrand_real2
    it(`should return the first 10 MT19937 32-bit outputs for seed 5489 when the range is [0, 4294967295]`, function() {
        assert.strict.deepStrictEqual(pseudoRandomIntsRange(0, 4294967295, 10, 5489), MT5489_FIRST10)
    })

    it(`should return [ 8, 1, 9, 8, 1, 9, 9, 2, 6, 3 ] for seed 5489 when the range is [0, 9] (floor of the reference outputs / 2^32 * 10)`, function() {
        assert.strict.deepStrictEqual(pseudoRandomIntsRange(0, 9, 10, 5489), [8, 1, 9, 8, 1, 9, 9, 2, 6, 3])
    })

    for (let seed of [123, 12.3, 'abc', 'def', 'BH01S123', 'BH-01:S-123']) {
        for (let [vstart, vend] of [[null, null], [0, 100], [123, 4567]]) {

            it(`should map the MT19937 reference values for input ${vstart}, ${vend}, 2, ${JSON.stringify(seed)}`, function() {
                let rr = refInts(vstart === null ? 0 : vstart, vend === null ? 100 : vend, 2, seed)
                assert.strict.deepStrictEqual(pseudoRandomIntsRange(vstart, vend, 2, seed), rr)
            })

        }
    }

})
