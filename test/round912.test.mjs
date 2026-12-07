import assert from 'assert'
import round from '../src/round.mjs'


describe(`round之半位處理與Math.round(x * 10 ** idig) / 10 ** idig之差異(排程第917項b輪, 第912項; 只寫明、不改預設輸出)`, function() {

    //規格(round之JSDoc): 「v為數字時以其十進位文字(即JS印出之最短表示, String(v))逐位取捨(Decimal), 不以其二進位值或二進位乘積計算, 故與Math.round(v * 10 ** idig) / 10 ** idig在半位附近互有不同」

    it(`印出為半位者依文字進位: round(1.005, 2)為1.01, 而Math.round(1.005 * 100) / 100為1`, function() {
        assert.strict.strictEqual(String(1.005), '1.005')
        assert.strict.strictEqual(round(1.005, 2), 1.01)
        assert.strict.strictEqual(Math.round(1.005 * 100) / 100, 1)
    })

    it(`運算所得之浮點依印出之文字取捨: 6.0649999999999995為6.06, 而Math.round(_ * 100) / 100因乘積捨入為606.5而得6.07`, function() {
        let v = 6.0649999999999995
        assert.strict.strictEqual(v * 100, 606.5)
        assert.strict.strictEqual(round(v, 2), 6.06)
        assert.strict.strictEqual(Math.round(v * 100) / 100, 6.07)
    })

    it(`數字字串依其文字本身取捨(不經Number先捨入)`, function() {
        assert.strict.strictEqual(round('1.005', 2), 1.01)
        assert.strict.strictEqual(round('6.0649999999999995', 2), 6.06)
        assert.strict.strictEqual(round('6.06499999999999999999', 2), 6.06)
    })

})
