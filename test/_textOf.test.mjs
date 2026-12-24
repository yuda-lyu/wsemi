import assert from 'assert'
import textOf from '../src/_textOf.mjs'
import getCsvStrFromData from '../src/getCsvStrFromData.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置


//規格: sgud/rule/rulebook_md.md R-MD-TEXT-01(值轉文字之單一擁有者, getCsvStrFromData之儲存格與md系列共用)


describe(`_textOf`, function() {

    let cases = [
        ['a', 'a'],
        ['', ''],
        [' x ', ' x '],
        ['1.50', '1.50'],
        [true, 'true'],
        [false, 'false'],
        [0, '0'],
        [-0, '0'],
        [1.23456789, '1.23456789'],
        [Infinity, 'Infinity'],
        [-Infinity, '-Infinity'],
        [10n, '10'],
        [Symbol('p'), 'Symbol(p)'],
        [new String('w'), 'w'],
        [new Number(2), '2'],
        [null, ''],
        [undefined, ''],
        [NaN, ''],
        [{}, ''],
        [{ toString: () => 'z' }, ''],
        [[], ''],
        [[1], ''],
        [new Date(0), ''],
        [() => 1, ''],
        [new Boolean(true), ''],
    ]

    it(`規則1: 各型別轉出之文字`, function() {
        for (let [v, exp] of cases) {
            assert.strict.deepStrictEqual([typeof v, textOf(v)], [typeof v, exp])
        }
    })

    it(`規則1: 與getCsvStrFromData之儲存格相同(字串格另加引號)`, function() {
        for (let [v, exp] of cases) {
            let c = getCsvStrFromData([[v, 'r']], false)
            assert.strict.deepStrictEqual(c, typeof v === 'string' ? `"${exp}","r"\r\n` : `${exp},"r"\r\n`)
        }
    })

    it(`規則1: 對惡意值不拋錯且回傳字串`, function() {
        for (let h of hostileValues()) {
            assert.strict.ok(typeof textOf(h.value) === 'string', h.name)
        }
    })

})
