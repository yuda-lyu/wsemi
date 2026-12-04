import assert from 'assert'
import pseudoRandomIntRange from '../src/pseudoRandomIntRange.mjs'
import { MT5489_FIRST10, refInts } from './tools/randOracle.mjs'


describe(`pseudoRandomIntRange`, function() {

    //因平行化測試故呼叫順序不同, 導致連續相依性測試會無法一致, 故seed=start1(1)須手動測試

    //JSDoc: 回傳位於[vstart, vend]之偽隨機整數, 以pseudoRandom(seed)之值u換算floor(u * (vend - vstart + 1) + vstart); pseudoRandom為MT19937 genrand_real2
    it(`should return the first MT19937 32-bit output for seed 5489 when the range is [0, 4294967295]`, function() {
        assert.strict.deepStrictEqual(pseudoRandomIntRange(0, 4294967295, 5489), MT5489_FIRST10[0])
    })

    it(`should return 8 for seed 5489 when the range is [0, 9] (floor of the first reference output / 2^32 * 10)`, function() {
        assert.strict.deepStrictEqual(pseudoRandomIntRange(0, 9, 5489), 8)
    })

    for (let seed of [123, 12.3, 'abc', 'def', 'BH01S123', 'BH-01:S-123']) {
        for (let [vstart, vend] of [[null, null], [0, 100], [123, 4567]]) {

            it(`should map the MT19937 reference value for input ${vstart}, ${vend}, ${JSON.stringify(seed)}`, function() {
                let [rr] = refInts(vstart === null ? 0 : vstart, vend === null ? 100 : vend, 1, seed)
                assert.strict.deepStrictEqual(pseudoRandomIntRange(vstart, vend, seed), rr)
            })

        }
    }

})
