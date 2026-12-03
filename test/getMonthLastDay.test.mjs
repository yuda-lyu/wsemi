import assert from 'assert'
import getMonthLastDay from '../src/getMonthLastDay.mjs'
import { refMonthLastDay, allDays } from './tools/civilDays.mjs'


//排程第846項(使用者2026-12-03裁示): 新增月末日函數getMonthLastDay
//  規格來源: src/getMonthLastDay.mjs之JSDoc——g為有效月時間'YYYY-MM'(同ismonth)或有效日時間'YYYY-MM-DD'(同isday, 以其所在之月), 回傳該月末日'YYYY-MM-DD';
//  無效(含不存在之日)回''; 2月依格里曆之閏年(含0000~0099, 0000年為閏年、1900年非閏年); 不經本機時間(多時區見test/dayCalc846.test.mjs)
//  期望值: 手寫(各月天數), 掃描段以test/tools/civilDays.mjs之參考解為準


describe(`getMonthLastDay`, function() {

    describe(`each month of a common year and a leap year (JSDoc)`, function() {

        let common = ['2019-01-31', '2019-02-28', '2019-03-31', '2019-04-30', '2019-05-31', '2019-06-30', '2019-07-31', '2019-08-31', '2019-09-30', '2019-10-31', '2019-11-30', '2019-12-31']
        let leap = ['2020-01-31', '2020-02-29', '2020-03-31', '2020-04-30', '2020-05-31', '2020-06-30', '2020-07-31', '2020-08-31', '2020-09-30', '2020-10-31', '2020-11-30', '2020-12-31']
        for (let rr of [...common, ...leap]) {
            let ym = rr.slice(0, 7)
            it(`should return '${rr}' when input '${ym}'`, function() {
                assert.strict.deepStrictEqual(getMonthLastDay(ym), rr)
            })
        }

    })

    describe(`February by the Gregorian leap rule, years 0000 to 9999`, function() {

        for (let [ym, rr] of [
            ['1900-02', '1900-02-28'], //百年不閏
            ['2000-02', '2000-02-29'], //四百年再閏
            ['2100-02', '2100-02-28'],
            ['0000-02', '0000-02-29'], //0000年為閏年(不對映為1900)
            ['0001-02', '0001-02-28'],
            ['0004-02', '0004-02-29'],
            ['0100-02', '0100-02-28'],
            ['0400-02', '0400-02-29'],
            ['9996-02', '9996-02-29'],
            ['9999-02', '9999-02-28'],
            ['9999-12', '9999-12-31'],
            ['0000-01', '0000-01-31'],
        ]) {
            it(`should return '${rr}' when input '${ym}'`, function() {
                assert.strict.deepStrictEqual(getMonthLastDay(ym), rr)
            })
        }

    })

    describe(`a valid day 'YYYY-MM-DD' gives the last day of its month (JSDoc)`, function() {

        for (let [g, rr] of [
            ['2019-04-10', '2019-04-30'],
            ['2019-02-01', '2019-02-28'],
            ['2020-02-29', '2020-02-29'],
            ['2019-12-31', '2019-12-31'],
            ['0000-02-15', '0000-02-29'],
            ['9999-12-01', '9999-12-31'],
        ]) {
            it(`should return '${rr}' when input '${g}'`, function() {
                assert.strict.deepStrictEqual(getMonthLastDay(g), rr)
            })
        }

    })

    describe(`invalid g should return '' (JSDoc)`, function() {

        for (let [label, g] of [
            [`'2019-02-29' (a day that does not exist, although the month is valid)`, '2019-02-29'],
            [`'2019-04-31'`, '2019-04-31'],
            [`'2019-13'`, '2019-13'],
            [`'2019-00'`, '2019-00'],
            [`'2019-1'`, '2019-1'],
            [`'201902'`, '201902'],
            [`'2019'`, '2019'],
            [`'2019-02-'`, '2019-02-'],
            [`'2019-02-01T00:00:00'`, '2019-02-01T00:00:00'],
            [`' 2019-02'`, ' 2019-02'],
            [`'2019-02 '`, '2019-02 '],
            [`'10000-01'`, '10000-01'],
            [`''`, ''],
            ['201902', 201902],
            ['NaN', NaN],
            ['null', null],
            ['undefined', undefined],
            ['true', true],
            ['[]', []],
            [`['2019-02']`, ['2019-02']],
            ['{}', {}],
            [`new String('2019-02')`, new String('2019-02')], // eslint-disable-line no-new-wrappers
            [`new Date(2019, 1, 1)`, new Date(2019, 1, 1)],
        ]) {
            it(`should return '' when input ${label}`, function() {
                assert.strict.deepStrictEqual(getMonthLastDay(g), '')
            })
        }

        it(`should return '' when g is not given or a revoked Proxy`, function() {
            assert.strict.deepStrictEqual(getMonthLastDay(), '')
            let p = Proxy.revocable({}, {})
            p.revoke()
            assert.ok(getMonthLastDay(p.proxy) === '', 'revoked Proxy should give empty string')
        })

    })

    //掃描: 0000~9999年之每一月, 及數個年段之每一日, 與參考解逐一相同
    it(`should equal the reference for every month of the years 0000 to 9999 and every day of several years`, function() {
        let leapFebs = 0
        for (let y = 0; y <= 9999; y++) {
            for (let m = 1; m <= 12; m++) {
                let ym = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`
                let r = getMonthLastDay(ym)
                let e = refMonthLastDay(y, m)
                if (r !== e) {
                    assert.fail(`getMonthLastDay('${ym}') gave '${r}', expected '${e}'`)
                }
                if (m === 2 && r.endsWith('-29')) {
                    leapFebs++
                }
            }
        }
        //格里曆0000~9999年之閏年數: 2500 - 100 + 25 = 2425
        assert.strict.deepStrictEqual(leapFebs, 2425)
        for (let [y0, y1] of [[0, 1], [1899, 1901], [2019, 2020], [9999, 9999]]) {
            for (let g of allDays(y0, y1)) {
                let [y, m] = g.split('-').map(Number)
                assert.strict.deepStrictEqual(getMonthLastDay(g), refMonthLastDay(y, m), g)
            }
        }
    })

})
