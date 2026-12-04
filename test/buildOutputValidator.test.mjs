import assert from 'assert'
import buildOutputValidator from '../src/buildOutputValidator.mjs'
import execCli from '../src/execCli.mjs'


describe(`buildOutputValidator (排程第895項B14)`, function() {

    it(`should return the function itself, or null when there is no effective rule`, function() {
        let f = () => 1
        assert.strict.deepStrictEqual(buildOutputValidator(f), f)
        for (let r of [undefined, null, '', ' ', ',', ' , ', 1, {}, ['json']]) {
            assert.strict.deepStrictEqual(buildOutputValidator(r), null, JSON.stringify(r))
        }
    })

    it(`should apply nonempty, json and min, all of them`, function() {
        let v = buildOutputValidator(' nonempty , min:3 ')
        assert.strict.deepStrictEqual([v('abcd'), v('abc'), v('ab'), v('    '), v(''), v(null)], [true, true, false, false, false, false])
        let j = buildOutputValidator('json')
        assert.strict.deepStrictEqual([j('{"a":1}'), j('1'), j('{a'), j('')], [true, true, false, false])
        assert.strict.deepStrictEqual(buildOutputValidator('min:0')(''), false) //空字串非有效字串(同前版)
        assert.strict.deepStrictEqual(buildOutputValidator('min:0')('a'), true)
        assert.strict.deepStrictEqual(buildOutputValidator('min: 2')('ab'), true)
        assert.strict.deepStrictEqual(buildOutputValidator('min:1e1')('0123456789'), true)
        assert.strict.deepStrictEqual(buildOutputValidator('nonsense')('x'), true) //未知規則略過
    })

    //min之值須為有效整數0~4294967295, 否則規則本身無效 → 驗證失敗(使用者2026-11-02)
    it(`should fail every output when the min rule itself is invalid`, function() {
        for (let r of ['min:abc', 'min:', 'min:-3', 'min:-0.5', 'min:1.5', 'min:0x2', 'min:0b1', 'min:Infinity', 'min:NaN', 'min:4294967296']) {
            assert.strict.deepStrictEqual(buildOutputValidator(r)('x'.repeat(100)), false, r)
            assert.strict.deepStrictEqual(buildOutputValidator(`nonempty,${r}`)('x'.repeat(100)), false, r)
        }
    })

    //execCli之validate即本函數之規則
    it(`should be what execCli uses for opt.validate (min:-3 now fails)`, async function() {
        let run = (validate) => execCli(process.execPath, ['-e', 'process.stdout.write("abcdefghij")'], { validate })
        let a = await run('min:-3')
        assert.strict.deepStrictEqual([a.ok, a.error], [false, 'OUTPUT_VALIDATION_FAILED'])
        let b = await run('min:0x2')
        assert.strict.deepStrictEqual(b.ok, false)
        let c = await run('min:10')
        assert.strict.deepStrictEqual(c.ok, true)
    })

})
