import assert from 'assert'
import addDay from '../src/addDay.mjs'
import { refAddDay, allDays } from './tools/civilDays.mjs'


//排程第846項(使用者2026-12-03裁示): 新增addDay, 'YYYY-MM-DD'加減整數日
//  規格來源: src/addDay.mjs之JSDoc——g須為有效日時間('YYYY-MM-DD', 年0000~9999, 同isday), n須為安全整數(數字字串亦可), 無效回'';
//  計算後年份超出0000~9999回''; 以日曆欄位運算, 不經本機時間(多時區見test/dayCalc846.test.mjs)
//  期望值: 手寫(依格里曆), 掃描段以test/tools/civilDays.mjs之整數參考解(不經Date)為準


//hookObj, 轉型即拋錯之物件(判定時不得觸發其轉型)
let hookObj = {
    [Symbol.toPrimitive]: () => {
        throw new Error('should not be called')
    },
}


describe(`addDay`, function() {

    describe(`valid g and n (JSDoc: 'YYYY-MM-DD' plus n days)`, function() {

        for (let [label, g, n, rr] of [
            //JSDoc範例
            [`'2019-01-31', 1 (into next month)`, '2019-01-31', 1, '2019-02-01'],
            [`'2020-03-01', -1 (back into leap February)`, '2020-03-01', -1, '2020-02-29'],
            [`'2019-12-31', '1' (into next year, numeric string)`, '2019-12-31', '1', '2020-01-01'],
            //閏年(格里曆: 4年一閏、百年不閏、四百年再閏)
            [`'2020-02-28', 1 (leap year)`, '2020-02-28', 1, '2020-02-29'],
            [`'2019-02-28', 1 (common year)`, '2019-02-28', 1, '2019-03-01'],
            [`'1900-02-28', 1 (century, not leap)`, '1900-02-28', 1, '1900-03-01'],
            [`'2000-02-28', 1 (400 years, leap)`, '2000-02-28', 1, '2000-02-29'],
            [`'2100-03-01', -1 (century, not leap)`, '2100-03-01', -1, '2100-02-28'],
            [`'0000-02-28', 1 (year 0000 is leap)`, '0000-02-28', 1, '0000-02-29'],
            [`'0100-02-28', 1 (year 0100 is not leap)`, '0100-02-28', 1, '0100-03-01'],
            //跨年、多日
            [`'2019-12-31', 366`, '2019-12-31', 366, '2020-12-31'],
            [`'2020-01-01', 366 (leap year has 366 days)`, '2020-01-01', 366, '2021-01-01'],
            [`'2019-01-01', 365`, '2019-01-01', 365, '2020-01-01'],
            [`'2019-03-01', -365`, '2019-03-01', -365, '2018-03-01'],
            [`'2019-01-15', 0`, '2019-01-15', 0, '2019-01-15'],
            //n之數字字串(dspec §3.1, iseint)
            [`'2019-01-15', ' 3 '`, '2019-01-15', ' 3 ', '2019-01-18'],
            [`'2019-01-15', '3.0'`, '2019-01-15', '3.0', '2019-01-18'],
            [`'2019-01-15', '1e1'`, '2019-01-15', '1e1', '2019-01-25'],
            [`'2019-01-15', '+2'`, '2019-01-15', '+2', '2019-01-17'],
            [`'2019-01-15', '-2'`, '2019-01-15', '-2', '2019-01-13'],
            [`'2019-01-15', -0`, '2019-01-15', -0, '2019-01-15'],
            [`'2019-01-15', '-0'`, '2019-01-15', '-0', '2019-01-15'],
            [`'2019-01-15', '3\\n' (trailing whitespace is trimmed)`, '2019-01-15', '3\n', '2019-01-18'],
            //年份0000~0099(不對映為1900~1999)
            [`'0050-03-04', 1`, '0050-03-04', 1, '0050-03-05'],
            [`'0000-12-31', 1`, '0000-12-31', 1, '0001-01-01'],
            [`'0099-12-31', 1`, '0099-12-31', 1, '0100-01-01'],
            [`'0100-01-01', -1`, '0100-01-01', -1, '0099-12-31'],
        ]) {
            it(`should return '${rr}' when input ${label}`, function() {
                assert.strict.deepStrictEqual(addDay(g, n), rr)
            })
        }

    })

    describe(`result year beyond 0000 to 9999 should return '' (JSDoc)`, function() {

        it(`should keep '9999-12-31' and '0000-01-01' with 0, and return '' one day beyond`, function() {
            assert.strict.deepStrictEqual(addDay('9999-12-31', 0), '9999-12-31')
            assert.strict.deepStrictEqual(addDay('9999-12-31', 1), '')
            assert.strict.deepStrictEqual(addDay('9999-12-30', 1), '9999-12-31')
            assert.strict.deepStrictEqual(addDay('0000-01-01', 0), '0000-01-01')
            assert.strict.deepStrictEqual(addDay('0000-01-01', -1), '')
            assert.strict.deepStrictEqual(addDay('0000-01-02', -1), '0000-01-01')
        })

        //0000-01-01至9999-12-31共10000 × 365.2425 = 3652425日
        it(`should map '0000-01-01' plus 3652424 days to '9999-12-31' and back, and return '' one day beyond (3652425 days in years 0000 to 9999)`, function() {
            assert.strict.deepStrictEqual(addDay('0000-01-01', 3652424), '9999-12-31')
            assert.strict.deepStrictEqual(addDay('0000-01-01', 3652425), '')
            assert.strict.deepStrictEqual(addDay('9999-12-31', -3652424), '0000-01-01')
            assert.strict.deepStrictEqual(addDay('9999-12-31', -3652425), '')
        })

        for (let [label, n] of [
            ['Number.MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER],
            ['Number.MIN_SAFE_INTEGER', Number.MIN_SAFE_INTEGER],
            ['1e15', 1e15],
            ['-1e15', -1e15],
            ['1e8 (beyond the range of Date)', 1e8],
            ['-1e8', -1e8],
            [`'1000000000000000'`, '1000000000000000'],
        ]) {
            it(`should return '' when input '2020-01-01', ${label}`, function() {
                assert.strict.deepStrictEqual(addDay('2020-01-01', n), '')
            })
        }

        //外審(sol)第8條: 1970-01-01加減1e8日恰在Date可表示範圍之界上, 結果年份超出0000~9999
        it(`should return '' when input '1970-01-01', 1e8 and -1e8 (exactly at the bounds of Date)`, function() {
            assert.strict.deepStrictEqual(addDay('1970-01-01', 1e8), '')
            assert.strict.deepStrictEqual(addDay('1970-01-01', -1e8), '')
        })

    })

    describe(`invalid n (iseint false, the same as addMonth) should return ''`, function() {

        for (let [label, n] of [
            ['Infinity', Infinity],
            ['-Infinity', -Infinity],
            [`'Infinity'`, 'Infinity'],
            ['1.5', 1.5],
            [`'1.5'`, '1.5'],
            [`'0x2'`, '0x2'],
            ['2 ** 53 (not safe)', 2 ** 53],
            ['1e21', 1e21],
            [`'1e21'`, '1e21'],
            ['new Number(2)', new Number(2)], // eslint-disable-line no-new-wrappers
            ['2n', 2n],
            ['NaN', NaN],
            [`'abc'`, 'abc'],
            [`''`, ''],
            [`'   '`, '   '],
            ['undefined (n not given)', undefined],
            ['null', null],
            ['true', true],
            ['false', false],
            [`'true'`, 'true'],
            ['[]', []],
            ['[2]', [2]],
            ['{}', {}],
            //外審(sol)第1條: 字串經浮點轉換後恰為安全整數者(捨入、下溢)仍非整數之寫法, 須回''
            [`'1.0000000000000001' (a decimal that rounds to 1 as a double)`, '1.0000000000000001'],
            [`'1e-324' (underflows to 0 as a double)`, '1e-324'],
            //外審(sol)第8條
            [`Symbol('n')`, Symbol('n')],
            ['a function', () => 1],
            ['an object whose Symbol.toPrimitive throws', hookObj],
        ]) {
            it(`should return '' when input '2020-01-01', ${label}`, function() {
                assert.strict.deepStrictEqual(addDay('2020-01-01', n), '')
            })
        }

        it(`should return '' when n is a revoked Proxy (not a number)`, function() {
            let p = Proxy.revocable({}, {})
            p.revoke()
            assert.ok(addDay('2020-01-01', p.proxy) === '', 'revoked Proxy as n should give empty string')
        })

    })

    describe(`invalid g (not a valid 'YYYY-MM-DD', the same as isday) should return ''`, function() {

        for (let [label, g] of [
            [`'2019-02-29' (not a leap year)`, '2019-02-29'],
            [`'1900-02-29' (century, not leap)`, '1900-02-29'],
            [`'2019-13-01'`, '2019-13-01'],
            [`'2019-00-10'`, '2019-00-10'],
            [`'2019-01-00'`, '2019-01-00'],
            [`'2019-01-32'`, '2019-01-32'],
            [`'2019-04-31'`, '2019-04-31'],
            [`'2019-1-1'`, '2019-1-1'],
            [`'20190101'`, '20190101'],
            [`'2019/01/01'`, '2019/01/01'],
            [`' 2019-01-01'`, ' 2019-01-01'],
            [`'2019-01-01 '`, '2019-01-01 '],
            [`'2019-01-01T00:00:00'`, '2019-01-01T00:00:00'],
            [`'2019-01'`, '2019-01'],
            [`'10000-01-01'`, '10000-01-01'],
            [`'-0001-01-01'`, '-0001-01-01'],
            [`'Invalid Date'`, 'Invalid Date'],
            [`''`, ''],
            ['123.456', 123.456],
            ['20190101', 20190101],
            ['NaN', NaN],
            ['null', null],
            ['undefined', undefined],
            ['true', true],
            ['[]', []],
            [`['2019-01-01'] (an array whose String() is a valid day)`, ['2019-01-01']],
            ['{}', {}],
            [`{ toString: () => '2019-01-01' }`, { toString: () => '2019-01-01' }],
            [`new String('2019-01-01')`, new String('2019-01-01')], // eslint-disable-line no-new-wrappers
            [`new Date(2019, 0, 1)`, new Date(2019, 0, 1)],
            //外審(sol)第8條
            [`'2019-01-01\\n' (trailing newline)`, '2019-01-01\n'],
            [`Symbol('g')`, Symbol('g')],
            ['a function', () => '2019-01-01'],
            ['an object whose Symbol.toPrimitive throws', hookObj],
        ]) {
            it(`should return '' when input ${label}, 1`, function() {
                assert.strict.deepStrictEqual(addDay(g, 1), '')
            })
        }

        it(`should return '' when g is not given`, function() {
            assert.strict.deepStrictEqual(addDay(), '')
        })

        it(`should return '' when g is a revoked Proxy`, function() {
            let p = Proxy.revocable({}, {})
            p.revoke()
            assert.ok(addDay(p.proxy, 1) === '', 'revoked Proxy as g should give empty string')
        })

    })

    //掃描: 各邊界年段之每一日 × 多種n, 與整數參考解(不經Date)逐一相同
    it(`should equal the integer reference (civilDays) for every day of the boundary years and centuries, for n around month, year, 4-year and 400-year lengths`, function() {
        let ranges = [[0, 4], [96, 104], [1896, 1904], [1996, 2004], [2096, 2104], [9995, 9999]]
        let ns = [-1, 1, -28, 29, -31, 59, 365, -366, 1461, -146097, 146097]
        let calls = 0
        let nonEmpty = 0
        for (let [y0, y1] of ranges) {
            for (let g of allDays(y0, y1)) {
                for (let n of ns) {
                    let r = addDay(g, n)
                    let e = refAddDay(g, n)
                    if (r !== e) {
                        assert.fail(`addDay('${g}', ${n}) gave '${r}', expected '${e}'`)
                    }
                    calls++
                    if (r !== '') {
                        nonEmpty++
                    }
                }
            }
        }
        //鑑別前提: 掃描含有效結果與越界結果兩類
        assert.ok(calls > 100000 && nonEmpty > 0 && nonEmpty < calls, `calls ${calls}, nonEmpty ${nonEmpty}`)
    })

})
