import assert from 'assert'
import pseudoRandomRange from '../src/pseudoRandomRange.mjs'
import { MT5489_FIRST10, refReals } from './tools/randOracle.mjs'


describe(`pseudoRandomRange`, function() {

    //因平行化測試故呼叫順序不同, 導致連續相依性測試會無法一致, 故seed=start1(1)須手動測試

    //JSDoc: 回傳位於[vstart, vend)之偽隨機數, 以pseudoRandom(seed)之[0,1)值u換算u * (vend - vstart) + vstart; pseudoRandom為MT19937 genrand_real2
    it(`should return the first MT19937 32-bit output for seed 5489 when the range is [0, 2^32)`, function() {
        assert.strict.deepStrictEqual(pseudoRandomRange(0, 4294967296, 5489), MT5489_FIRST10[0])
    })

    for (let seed of [123, 12.3, 'abc', 'def', 'BH01S123', 'BH-01:S-123']) {

        it(`should return u of the MT19937 reference for seed ${JSON.stringify(seed)} when input null, null (defaults 0, 1)`, function() {
            let [u] = refReals(seed, 1)
            assert.strict.deepStrictEqual(pseudoRandomRange(null, null, seed), u)
        })

        it(`should map the MT19937 reference value to [12.3, 456.7) for seed ${JSON.stringify(seed)}`, function() {
            let [u] = refReals(seed, 1)
            assert.strict.deepStrictEqual(pseudoRandomRange(12.3, 456.7, seed), u * (456.7 - 12.3) + 12.3)
        })

    }

})
