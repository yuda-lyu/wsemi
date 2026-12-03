import assert from 'assert'
import judge from '../src/judge.mjs'
import preciseNum from '../src/preciseNum.mjs'


//排程第218項(ws835 補案): preciseNum以12位有效數字取代固定eps = 1e-9(R-PRECISE-01; 位數由使用者2026-10-31定為12)後, judge預設(withPreciseNum: true)之小數值、大數值與浮點誤差
//規格(judge JSDoc): 兩數先經preciseNum取12位有效數字再精確比較: 差異落在第12位有效數字之內者可區分(如1e-11與0、1 + 1e-10與1), 第13位起才不同者視為相等(如1 + 1e-12與1);
//  preciseNum(JSDoc): 小數值依有效數字保留不歸零(1e-11得'0.00000000001'、3.2e-10得'0.00000000032'), 0.1 + 0.2得'0.3', 106.19000000000001得'106.19'
//修前(eps = 1e-9): preciseNum(1e-11)得'0.0', 故judge(1e-11, '>', 0)為false
describe(`judge with preciseNum at small and large magnitudes(排程第218項)`, function() {

    it(`should keep small values instead of rounding them to zero`, function() {
        //小數值: 小於1e-9者不歸零
        assert.strict.deepStrictEqual([judge(1e-11, '>', 0), judge(-1e-11, '<', 0), judge(1e-11, '===', 0)], [true, true, false])
        assert.strict.deepStrictEqual([judge(3.2e-10, '>', 3.1e-10), judge(2.5e-7, '>=', 2.5e-7), judge(2.5e-7, '<', 2.6e-7)], [true, true, true])
        assert.strict.deepStrictEqual([preciseNum(1e-11), preciseNum(3.2e-10), preciseNum(2.5e-7)], ['0.00000000001', '0.00000000032', '0.00000025'])
    })

    it(`should absorb floating point noise such as 0.1 + 0.2`, function() {
        //浮點誤差: 落在第13位有效數字起者視為相等
        assert.strict.deepStrictEqual([judge(0.1 + 0.2, '===', 0.3), judge(0.1 + 0.2, '>', 0.3), judge(4.67 + 7.12 + 94.4, '===', 106.19)], [true, false, true])
        let acc = 0
        for (let i = 0; i < 1000; i++) {
            acc += 0.1
        }
        //前提: 未經preciseNum時兩者不相等(否則本案無鑑別力)
        assert.strict.deepStrictEqual(acc === 100, false)
        assert.strict.deepStrictEqual(judge(acc, '===', 100), true)
        assert.strict.deepStrictEqual([preciseNum(0.1 + 0.2), preciseNum(106.19000000000001)], ['0.3', '106.19'])
    })

    it(`should compare large values by 12 significant digits and integers by all digits`, function() {
        //大數值: 非整數之第12位有效數字之內可區分, 第13位起視為相等; 整數路徑保留全部位數
        assert.strict.deepStrictEqual(judge(123456789012.5, '>', 123456789012.4), true) //第12位有效數字為2, 小數第1位為第13位 -> 捨入後123456789013 > 123456789012
        assert.strict.deepStrictEqual(judge(123456789012345.6, '===', 123456789012345.7), true) //第13位起不同者視為相等
        assert.strict.deepStrictEqual(judge(1e20, '>', 1e20 - 65536), true) //整數保留全部位數(1e20與其減65536皆為可表示之整數)
        assert.strict.deepStrictEqual(judge(1 + 1e-10, '>', 1), true)
        assert.strict.deepStrictEqual(judge(1 + 1e-12, '===', 1), true)
    })

})
