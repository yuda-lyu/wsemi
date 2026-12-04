import assert from 'assert'
import pseudoRandomsRange from '../src/pseudoRandomsRange.mjs'
import { MT5489_FIRST10, refReals } from './tools/randOracle.mjs'


describe(`pseudoRandomsRange`, function() {

    //因平行化測試故呼叫順序不同, 導致連續相依性測試會無法一致, 故seed=start1(1)須手動測試

    //JSDoc: 回傳n個位於[vstart, vend)之偽隨機數, 依序取pseudoRandom(seed, true)之值u換算u * (vend - vstart) + vstart; pseudoRandom為MT19937 genrand_real2
    it(`should return the first 10 MT19937 32-bit outputs for seed 5489 when the range is [0, 2^32)`, function() {
        assert.strict.deepStrictEqual(pseudoRandomsRange(0, 4294967296, 10, 5489), MT5489_FIRST10)
    })

    for (let seed of [123, 12.3, 'abc', 'def', 'BH01S123', 'BH-01:S-123']) {

        it(`should return the MT19937 reference values for seed ${JSON.stringify(seed)} when input null, null (defaults 0, 1)`, function() {
            assert.strict.deepStrictEqual(pseudoRandomsRange(null, null, 2, seed), refReals(seed, 2))
        })

        it(`should map the MT19937 reference values to [12.3, 456.7) for seed ${JSON.stringify(seed)}`, function() {
            let rr = refReals(seed, 2).map((u) => u * (456.7 - 12.3) + 12.3)
            assert.strict.deepStrictEqual(pseudoRandomsRange(12.3, 456.7, 2, seed), rr)
        })

    }

    it(`should keep the first values when n is larger (same seed, same prefix)`, function() {
        let a = pseudoRandomsRange(0, 1, 5, 'abc')
        let b = pseudoRandomsRange(0, 1, 700, 'abc')
        assert.strict.deepStrictEqual(b.slice(0, 5), a)
        assert.strict.deepStrictEqual(b, refReals('abc', 700)) //超過一次扭轉(624個)
    })

})
