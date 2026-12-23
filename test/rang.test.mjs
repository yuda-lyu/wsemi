import assert from 'assert'
import rang from '../src/rang.mjs'


describe(`rang`, function() {

    it(`should return [ 0, 5, 10 ] when input 0, 10`, function() {
        let r = rang(0, 10)
        let rr = [0, 5, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ] when input 0, 10, 10`, function() {
        let r = rang(0, 10, 10)
        let rr = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [ 0, 3.3333333333333335, 6.666666666666667, 10 ] when input 0, 10, 3`, function() {
        let r = rang(0, 10, 3)
        let rr = [0, 3.3333333333333335, 6.666666666666667, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [ 0, 2.5, 5, 7.5, 10 ] when 0, 10, 4`, function() {
        let r = rang(0, 10, 4)
        let rr = [0, 2.5, 5, 7.5, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input '', 1`, function() {
        let r = rang('', 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input [], 1`, function() {
        let r = rang([], 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input {}, 1`, function() {
        let r = rang({}, 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input null, 1`, function() {
        let r = rang(null, 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input undefined, 1`, function() {
        let r = rang(undefined, 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input 123.456`, function() {
        let r = rang(123.456)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input '123.456'`, function() {
        let r = rang('123.456')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ''`, function() {
        let r = rang('')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input []`, function() {
        let r = rang([])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input {}`, function() {
        let r = rang({})
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input null`, function() {
        let r = rang(null)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input undefined`, function() {
        let r = rang(undefined)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`首末兩點與輸入之起訖完全相同(逐點累加時末點會有捨入誤差)`, function() {
        let cases = [[0, 1, 10], [0, 1, 30], [0.1, 0.7, 3], [0.1, 0.1, 3], [-2, 2, 40], [1.1, 3.3, 7], [5, -3.3, 9], [1e-300, 2e-300, 7], [0.0005478458481597928, 9.231680, 30]]
        cases.forEach(([a, b, n]) => {
            let r = rang(a, b, n)
            assert.strict.deepStrictEqual([r.length, r[0], r[n]], [n + 1, a, b])
        })
    })

    it(`起訖為整數之十分格點, 各點即為該十進位數之最近浮點數(不帶累加之尾數)`, function() {
        assert.strict.deepStrictEqual(rang(0, 1, 10), [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1])
        assert.strict.deepStrictEqual(rang(-2, 2, 40), Array.from({ length: 41 }, (v, i) => (i - 20) / 10))
    })

    it(`對稱之起訖得對稱之各點`, function() {
        let r = rang(-2.7, 2.7, 41)
        assert.strict.deepStrictEqual(r.map((v) => -v).reverse(), r)
    })

    it(`起訖相同時各點皆為該值`, function() {
        [0.1, 0.7, -1.3, 1e-310].forEach((v) => {
            assert.strict.deepStrictEqual(rang(v, v, 7), Array(8).fill(v))
        })
    })

    it(`遞增或遞減之起訖, 各點依序且不超出兩端(含間隔小於浮點解析度)`, function() {
        let cases = [[0.1, 0.9, 1000], [0.9, 0.1, 1000], [1, 1 + Number.EPSILON * 2, 7], [-1e15, 1e15, 333], [1e-320, 3e-320, 50]]
        cases.forEach(([a, b, n]) => {
            let r = rang(a, b, n)
            let sg = Math.sign(b - a)
            assert.strict.ok(r.every((v, i) => i === 0 || (v - r[i - 1]) * sg >= 0), `${a},${b},${n}`)
            assert.strict.ok(r.every((v) => v >= Math.min(a, b) && v <= Math.max(a, b)))
        })
    })

    it(`起訖乘以份數會溢位而間隔不溢位者仍得有效結果`, function() {
        assert.strict.deepStrictEqual(rang(0, 1.5e308, 3), [0, 5e307, 1e308, 1.5e308])
        let r = rang(-8e307, 8e307, 4)
        assert.strict.deepStrictEqual([r[0], r[2], r[4], r.length], [-8e307, 0, 8e307, 5])
        assert.strict.ok(Math.abs(r[3] / 4e307 - 1) < 1e-15 && r[1] === -r[3])
    })

    it(`間隔溢位者回[]`, function() {
        assert.strict.deepStrictEqual(rang(-Number.MAX_VALUE, Number.MAX_VALUE), [])
    })

    it(`份數為1時只有兩端`, function() {
        assert.strict.deepStrictEqual(rang(0.1, 0.7, 1), [0.1, 0.7])
    })

    it(`should return [] when input NaN`, function() {
        let r = rang(NaN)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

})
