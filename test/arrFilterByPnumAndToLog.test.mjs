import assert from 'assert'
import arrFilterByPnumAndToLog from '../src/arrFilterByPnumAndToLog.mjs'
import arrFilterByENum from '../src/arrFilterByENum.mjs'


describe(`arrFilterByPnumAndToLog`, function() {

    it(`should return [-0.6931471805599453, 0, 0.09531017980432493, 0.09531017980432493, 0.7884573603642703] when input ['abc', '-2.2', '-1.1', -1.1, -1, -0.5, 0, '0', 0.5, 1, 1.1, '1.1', '2.2', 'xyz']`, function() {
        let r = arrFilterByPnumAndToLog(['abc', '-2.2', '-1.1', -1.1, -1, -0.5, 0, '0', 0.5, 1, 1.1, '1.1', '2.2', 'xyz'])
        let rr = [-0.6931471805599453, 0, 0.09531017980432493, 0.09531017980432493, 0.7884573603642703]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ['-2.2', '-1.1', -1.1, -1, -0.5, 0, '0']`, function() {
        let r = arrFilterByPnumAndToLog(['-2.2', '-1.1', -1.1, -1, -0.5, 0, '0'])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ''`, function() {
        let r = arrFilterByPnumAndToLog('')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input []`, function() {
        let r = arrFilterByPnumAndToLog([])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input {}`, function() {
        let r = arrFilterByPnumAndToLog({})
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input null`, function() {
        let r = arrFilterByPnumAndToLog(null)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input undefined`, function() {
        let r = arrFilterByPnumAndToLog(undefined)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input NaN`, function() {
        let r = arrFilterByPnumAndToLog(NaN)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should keep Infinity and an overflowing string as Number.MAX_VALUE and a hexadecimal string as its value, unlike arrFilterByENum (JSDoc example)`, function() {
        let arr = [1, Infinity, '1e400', '0x10', -Infinity]
        assert.strict.deepStrictEqual(arrFilterByPnumAndToLog(arr), [0, 709.782712893384, 709.782712893384, 2.772588722239781])
        assert.strict.deepStrictEqual(arrFilterByPnumAndToLog(['Infinity', '-Infinity']), [709.782712893384])
        assert.strict.deepStrictEqual(arrFilterByENum(arr).filter((v) => v > 0), [1]) //供計算者之寫法
    })

})
