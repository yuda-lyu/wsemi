import assert from 'assert'
import getTimeBetween from '../src/getTimeBetween.mjs'


describe(`getTimeBetween`, function() {

    it(`sould return ['2017', '2018', '2019'] when input '2017', '2019', 'years'`, function() {
        let r = getTimeBetween('2017', '2019', 'years')
        let rr = ['2017', '2018', '2019']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return ['2019-01', '2019-02', '2019-03'] when input '2019-01', '2019-03', 'months'`, function() {
        let r = getTimeBetween('2019-01', '2019-03', 'months')
        let rr = ['2019-01', '2019-02', '2019-03']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return ['2019-01-01', '2019-01-02', '2019-01-03'] when input '2019-01-01', '2019-01-03', 'days'`, function() {
        let r = getTimeBetween('2019-01-01', '2019-01-03', 'days')
        let rr = ['2019-01-01', '2019-01-02', '2019-01-03']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return ['2019-01-01', '2019-01-02', '2019-01-03'] when input '2019-01-01', '2019-01-03'`, function() {
        let r = getTimeBetween('2019-01-01', '2019-01-03')
        let rr = ['2019-01-01', '2019-01-02', '2019-01-03']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return ['2019-01-01T01', '2019-01-01T02', '2019-01-01T03'] when input '2019-01-01T01', '2019-01-01T03', 'hours'`, function() {
        let r = getTimeBetween('2019-01-01T01', '2019-01-01T03', 'hours')
        let rr = ['2019-01-01T01', '2019-01-01T02', '2019-01-01T03']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return ['2019-01-01T01:01', '2019-01-01T01:02', '2019-01-01T01:03'] when input '2019-01-01T01:01', '2019-01-01T01:03', 'minutes'`, function() {
        let r = getTimeBetween('2019-01-01T01:01', '2019-01-01T01:03', 'minutes')
        let rr = ['2019-01-01T01:01', '2019-01-01T01:02', '2019-01-01T01:03']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return ['2019-01-01T01:01:01', '2019-01-01T01:01:02', '2019-01-01T01:01:03'] when input '2019-01-01T01:01:01', '2019-01-01T01:01:03', 'seconds'`, function() {
        let r = getTimeBetween('2019-01-01T01:01:01', '2019-01-01T01:01:03', 'seconds')
        let rr = ['2019-01-01T01:01:01', '2019-01-01T01:01:02', '2019-01-01T01:01:03']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', '2019', ''`, function() {
        let r = getTimeBetween('2017', '2019', '')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', '2019', []`, function() {
        let r = getTimeBetween('2017', '2019', [])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', '2019', {}`, function() {
        let r = getTimeBetween('2017', '2019', {})
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', '2019', null`, function() {
        let r = getTimeBetween('2017', '2019', null)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', '2019', undefined`, function() {
        let r = getTimeBetween('2017', '2019', undefined)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', '', 'years'`, function() {
        let r = getTimeBetween('2017', '', 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', [], 'years'`, function() {
        let r = getTimeBetween('2017', [], 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', {}, 'years'`, function() {
        let r = getTimeBetween('2017', {}, 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', null, 'years'`, function() {
        let r = getTimeBetween('2017', null, 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', undefined, 'years'`, function() {
        let r = getTimeBetween('2017', undefined, 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '', '2019', 'years'`, function() {
        let r = getTimeBetween('', '2019', 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input [], '2019', 'years'`, function() {
        let r = getTimeBetween([], '2019', 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input {}, '2019', 'years'`, function() {
        let r = getTimeBetween({}, '2019', 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input null, '2019', 'years'`, function() {
        let r = getTimeBetween(null, '2019', 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input undefined, '2019', 'years'`, function() {
        let r = getTimeBetween(undefined, '2019', 'years')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', ''`, function() {
        let r = getTimeBetween('2017', '')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', []`, function() {
        let r = getTimeBetween('2017', [])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', {}`, function() {
        let r = getTimeBetween('2017', {})
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', null`, function() {
        let r = getTimeBetween('2017', null)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return [] when input '2017', undefined`, function() {
        let r = getTimeBetween('2017', undefined)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ''`, function() {
        let r = getTimeBetween('')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input []`, function() {
        let r = getTimeBetween([])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input {}`, function() {
        let r = getTimeBetween({})
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input null`, function() {
        let r = getTimeBetween(null)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input undefined`, function() {
        let r = getTimeBetween(undefined)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input NaN`, function() {
        let r = getTimeBetween(NaN)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    //排程第846項(使用者2026-12-03裁示): 起訖相同(且皆有效、格式與unit相符)回[tstart], 頭尾皆含之語意(JSDoc: '2017'~'2019'回3項); 起大於訖仍回[]
    describe(`start equal to end gives [tstart] (both ends included, item 846)`, function() {

        for (let [label, t, unit] of [
            ['years', '2019', 'years'],
            ['months', '2019-02', 'months'],
            ['days', '2019-01-03', 'days'],
            ['default unit days', '2019-01-03', undefined],
            ['hours', '2019-01-01T01', 'hours'],
            ['minutes', '2019-01-01T01:02', 'minutes'],
            ['seconds', '2019-01-01T01:02:03', 'seconds'],
            ['years 0000', '0000', 'years'],
            ['days 9999-12-31', '9999-12-31', 'days'],
            ['days leap day 2020-02-29', '2020-02-29', 'days'],
            ['an unexpected unit falls back to days', '2019-01-03', 'weeks'],
            //外審(sol)第4條: 非字串之unit亦視為未給而改用days(與直接拒收可區分)
            ['unit null falls back to days', '2019-01-03', null],
            ['unit 5 falls back to days', '2019-01-03', 5],
            [`unit new String('years') falls back to days`, '2019-01-03', new String('years')], // eslint-disable-line no-new-wrappers
        ]) {
            it(`should return ['${t}'] when input '${t}', '${t}' (${label})`, function() {
                assert.strict.deepStrictEqual(getTimeBetween(t, t, unit), [t])
            })
        }

        for (let [label, a, b, unit, rr] of [
            ['years', '2019', '2020', 'years', ['2019', '2020']],
            ['months', '2019-12', '2020-01', 'months', ['2019-12', '2020-01']],
            ['days', '2019-01-03', '2019-01-04', 'days', ['2019-01-03', '2019-01-04']],
            ['seconds', '2019-01-01T23:59:59', '2019-01-02T00:00:00', 'seconds', ['2019-01-01T23:59:59', '2019-01-02T00:00:00']],
        ]) {
            it(`should return 2 items when the ends differ by one ${label} (unchanged)`, function() {
                assert.strict.deepStrictEqual(getTimeBetween(a, b, unit), rr)
            })
        }

        for (let [label, a, b, unit] of [
            ['years', '2020', '2019', 'years'],
            ['months', '2019-03', '2019-02', 'months'],
            ['days', '2019-01-04', '2019-01-03', 'days'],
            ['hours', '2019-01-01T02', '2019-01-01T01', 'hours'],
            ['minutes', '2019-01-01T01:03', '2019-01-01T01:02', 'minutes'],
            ['seconds', '2019-01-01T01:02:04', '2019-01-01T01:02:03', 'seconds'],
            ['days across years', '2020-01-01', '2019-12-31', 'days'],
        ]) {
            it(`should still return [] when the start is later than the end (${label})`, function() {
                assert.strict.deepStrictEqual(getTimeBetween(a, b, unit), [])
            })
        }

        for (let [label, a, b, unit] of [
            [`both '2019-02-30' (not a valid day)`, '2019-02-30', '2019-02-30', 'days'],
            [`both '2019' with unit days (format does not match the unit)`, '2019', '2019', 'days'],
            [`both '2019-01-03' with unit years`, '2019-01-03', '2019-01-03', 'years'],
            [`both ''`, '', '', 'days'],
            [`both null`, null, null, 'days'],
            [`both undefined`, undefined, undefined, 'days'],
            [`both '2019-01-01T24' (hour out of range)`, '2019-01-01T24', '2019-01-01T24', 'hours'],
            [`both '2019-01-01T01:60' (minute out of range)`, '2019-01-01T01:60', '2019-01-01T01:60', 'minutes'],
            [`both new String('2019-01-03') (wrapper objects)`, new String('2019-01-03'), new String('2019-01-03'), 'days'], // eslint-disable-line no-new-wrappers
        ]) {
            it(`should still return [] when the ends are equal but invalid: ${label}`, function() {
                assert.strict.deepStrictEqual(getTimeBetween(a, b, unit), [])
            })
        }

        it(`should still return [] when both ends are the same array instance ['2019-01-03'] (not a string)`, function() {
            let a = ['2019-01-03']
            assert.strict.deepStrictEqual(getTimeBetween(a, a, 'days'), [])
        })

    })

})
