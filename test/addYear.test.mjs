import assert from 'assert'
import addYear from '../src/addYear.mjs'
import { refAddYear, allDays } from './tools/civilDays.mjs'


//排程第846項(使用者2026-12-03裁示): 新增addYear, 'YYYY-MM-DD'加減整數年, 2月29日落在非閏年夾至2月28日
//  規格來源: src/addYear.mjs之JSDoc——月、日不變只改年份, 2月29日落在非閏年取2月28日; g須為有效日時間, n須為安全整數(數字字串亦可), 無效回'';
//  計算後年份超出0000~9999回''; 年份0000~0099依格里曆判斷閏年(0000年為閏年); 不經本機時間(多時區見test/dayCalc846.test.mjs)
//  期望值: 手寫(依格里曆), 掃描段以test/tools/civilDays.mjs之整數參考解為準


//hookObj, 轉型即拋錯之物件(判定時不得觸發其轉型)
let hookObj = {
    [Symbol.toPrimitive]: () => {
        throw new Error('should not be called')
    },
}


describe(`addYear`, function() {

    describe(`valid g and n (JSDoc: month and day kept, year plus n)`, function() {

        for (let [label, g, n, rr] of [
            //JSDoc範例
            [`'2019-03-15', 2`, '2019-03-15', 2, '2021-03-15'],
            [`'2020-02-29', 1 (to a common year: clamped to 02-28)`, '2020-02-29', 1, '2021-02-28'],
            [`'2020-02-29', 4 (to a leap year)`, '2020-02-29', 4, '2024-02-29'],
            [`'2020-02-29', '-1'`, '2020-02-29', '-1', '2019-02-28'],
            //2月29日之夾取(格里曆: 百年不閏、四百年再閏)
            [`'2000-02-29', 100 (2100 is not leap)`, '2000-02-29', 100, '2100-02-28'],
            [`'2000-02-29', 400 (2400 is leap)`, '2000-02-29', 400, '2400-02-29'],
            [`'1896-02-29', 4 (1900 is not leap)`, '1896-02-29', 4, '1900-02-28'],
            [`'2004-02-29', -4 (2000 is leap)`, '2004-02-29', -4, '2000-02-29'],
            [`'0000-02-29', 4 (year 0000 is leap)`, '0000-02-29', 4, '0004-02-29'],
            [`'0004-02-29', -4 (back to the leap year 0000)`, '0004-02-29', -4, '0000-02-29'],
            [`'0000-02-29', 1`, '0000-02-29', 1, '0001-02-28'],
            [`'0000-02-29', 100 (0100 is not leap)`, '0000-02-29', 100, '0100-02-28'],
            [`'0000-02-29', 400 (0400 is leap)`, '0000-02-29', 400, '0400-02-29'],
            [`'2020-02-29', 0`, '2020-02-29', 0, '2020-02-29'],
            //非2月29日不夾取: 日不變
            [`'2019-02-28', 1 (stays 02-28, not 02-29)`, '2019-02-28', 1, '2020-02-28'],
            [`'2020-02-28', 1`, '2020-02-28', 1, '2021-02-28'],
            [`'2019-01-31', 1`, '2019-01-31', 1, '2020-01-31'],
            [`'2019-03-01', -1`, '2019-03-01', -1, '2018-03-01'],
            [`'2019-12-31', 1`, '2019-12-31', 1, '2020-12-31'],
            [`'2019-04-30', -10`, '2019-04-30', -10, '2009-04-30'],
            //n之數字字串
            [`'2019-06-15', ' 2 '`, '2019-06-15', ' 2 ', '2021-06-15'],
            [`'2019-06-15', '1e1'`, '2019-06-15', '1e1', '2029-06-15'],
            [`'2019-06-15', '-0'`, '2019-06-15', '-0', '2019-06-15'],
            //年份0000~0099
            [`'0050-03-04', 1`, '0050-03-04', 1, '0051-03-04'],
            [`'0099-12-31', 1`, '0099-12-31', 1, '0100-12-31'],
        ]) {
            it(`should return '${rr}' when input ${label}`, function() {
                assert.strict.deepStrictEqual(addYear(g, n), rr)
            })
        }

    })

    describe(`result year beyond 0000 to 9999 should return '' (JSDoc)`, function() {

        it(`should return '' one year beyond 9999 and before 0000`, function() {
            assert.strict.deepStrictEqual(addYear('9999-01-01', 1), '')
            assert.strict.deepStrictEqual(addYear('9999-12-31', 0), '9999-12-31')
            assert.strict.deepStrictEqual(addYear('9998-12-31', 1), '9999-12-31')
            assert.strict.deepStrictEqual(addYear('0000-06-15', -1), '')
            assert.strict.deepStrictEqual(addYear('0001-06-15', -1), '0000-06-15')
            assert.strict.deepStrictEqual(addYear('0000-06-15', 9999), '9999-06-15')
            assert.strict.deepStrictEqual(addYear('0000-06-15', 10000), '')
            assert.strict.deepStrictEqual(addYear('9999-06-15', -9999), '0000-06-15')
            assert.strict.deepStrictEqual(addYear('9999-06-15', -10000), '')
        })

        for (let [label, n] of [
            ['Number.MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER],
            ['Number.MIN_SAFE_INTEGER', Number.MIN_SAFE_INTEGER],
            ['1e15', 1e15],
            ['-1e15', -1e15],
            [`'1000000000000000'`, '1000000000000000'],
        ]) {
            it(`should return '' when input '2020-01-01', ${label}`, function() {
                assert.strict.deepStrictEqual(addYear('2020-01-01', n), '')
            })
        }

    })

    describe(`invalid n (iseint false, the same as addMonth) should return ''`, function() {

        for (let [label, n] of [
            ['Infinity', Infinity],
            ['-Infinity', -Infinity],
            ['1.5', 1.5],
            [`'1.5'`, '1.5'],
            [`'0x2'`, '0x2'],
            ['2 ** 53 (not safe)', 2 ** 53],
            ['new Number(2)', new Number(2)], // eslint-disable-line no-new-wrappers
            ['2n', 2n],
            ['NaN', NaN],
            [`'abc'`, 'abc'],
            [`''`, ''],
            ['undefined (n not given)', undefined],
            ['null', null],
            ['true', true],
            ['false', false],
            ['[]', []],
            ['[2]', [2]],
            ['{}', {}],
            //外審(sol)第1條: 字串經浮點轉換後恰為安全整數者(捨入、下溢)仍非整數之寫法, 須回''
            [`'1.0000000000000001' (a decimal that rounds to 1 as a double)`, '1.0000000000000001'],
            [`'1e-324' (underflows to 0 as a double)`, '1e-324'],
            [`Symbol('n')`, Symbol('n')],
            ['an object whose Symbol.toPrimitive throws', hookObj],
        ]) {
            it(`should return '' when input '2020-02-29', ${label}`, function() {
                assert.strict.deepStrictEqual(addYear('2020-02-29', n), '')
            })
        }

    })

    describe(`invalid g (not a valid 'YYYY-MM-DD', the same as isday) should return ''`, function() {

        for (let [label, g] of [
            [`'2019-02-29'`, '2019-02-29'],
            [`'2019-13-01'`, '2019-13-01'],
            [`'2019-01-32'`, '2019-01-32'],
            [`'2019-1-1'`, '2019-1-1'],
            [`'2019-01'`, '2019-01'],
            [`'2019'`, '2019'],
            [`'2019-01-01T00:00:00'`, '2019-01-01T00:00:00'],
            [`' 2019-01-01'`, ' 2019-01-01'],
            [`''`, ''],
            ['20190101', 20190101],
            ['null', null],
            ['undefined', undefined],
            [`['2019-01-01']`, ['2019-01-01']],
            [`new String('2019-01-01')`, new String('2019-01-01')], // eslint-disable-line no-new-wrappers
            [`new Date(2019, 0, 1)`, new Date(2019, 0, 1)],
        ]) {
            it(`should return '' when input ${label}, 1`, function() {
                assert.strict.deepStrictEqual(addYear(g, 1), '')
            })
        }

    })

    //掃描: 各邊界年段之每一日 × 多種n, 與整數參考解逐一相同
    it(`should equal the integer reference (civilDays) for every day of the boundary years and centuries`, function() {
        let ranges = [[0, 8], [96, 104], [396, 404], [1896, 1904], [1996, 2004], [9992, 9999]]
        let ns = [-400, -100, -4, -1, 0, 1, 3, 4, 100, 400]
        let calls = 0
        let clamped = 0
        let nonEmpty = 0
        for (let [y0, y1] of ranges) {
            for (let g of allDays(y0, y1)) {
                for (let n of ns) {
                    let r = addYear(g, n)
                    let e = refAddYear(g, n)
                    if (r !== e) {
                        assert.fail(`addYear('${g}', ${n}) gave '${r}', expected '${e}'`)
                    }
                    calls++
                    if (r !== '') {
                        nonEmpty++
                    }
                    if (g.slice(5) === '02-29' && r.slice(5) === '02-28') {
                        clamped++
                    }
                }
            }
        }
        //鑑別前提: 掃描含夾取、未夾取之2月29日、越界三類
        assert.ok(calls > 30000 && clamped > 0 && nonEmpty < calls, `calls ${calls}, clamped ${clamped}, nonEmpty ${nonEmpty}`)
    })

})
