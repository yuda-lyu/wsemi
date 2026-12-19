import assert from 'assert'
import strleft from '../src/strleft.mjs'


//n為類opt參數(預設即整串, 使用者2026-10-31裁定): 非預期之輸入(未給、null、負數、小數、Infinity、'0x2'、包裝物件、超出個數範圍)視為未給而取整串, 不報錯
describe(`strleft`, function() {

    it(`sould return 'te' when input 'test中文', 2`, function() {
        let r = strleft('test中文', 2)
        let rr = 'te'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return 'test中文' when input 'test中文', 10`, function() {
        let r = strleft('test中文', 10)
        let rr = 'test中文'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input 'test中文', 0`, function() {
        let r = strleft('test中文', 0)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return 'te' when input 'test中文', '2' and ' 2 ' (valid numeric strings, value used is the converted one)`, function() {
        assert.strict.deepStrictEqual(strleft('test中文', '2'), 'te')
        assert.strict.deepStrictEqual(strleft('test中文', ' 2 '), 'te')
    })

    it(`sould return '' when input 'test中文', '0'`, function() {
        assert.strict.deepStrictEqual(strleft('test中文', '0'), '')
    })

    //n非預期 -> 取整串(預設即整串)
    for (let [label, n] of [
        ['-1', -1],
        ['-0.5', -0.5],
        ['1.5', 1.5],
        [`'1.5'`, '1.5'],
        ['Infinity', Infinity],
        ['-Infinity', -Infinity],
        ['NaN', NaN],
        [`'Infinity'`, 'Infinity'],
        [`'0x2'`, '0x2'],
        [`'0b11'`, '0b11'],
        [`'1e400'`, '1e400'],
        [`''`, ''],
        [`' '`, ' '],
        [`'abc'`, 'abc'],
        ['[]', []],
        ['[2]', [2]],
        ['{}', {}],
        ['null', null],
        ['undefined', undefined],
        ['true', true],
        ['false', false],
        ['new Number(2)', new Number(2)], // eslint-disable-line no-new-wrappers
        ['4294967296 (over count max)', 4294967296],
        ['2 ** 53', 2 ** 53],
        ['1n', 1n],
        ['Symbol()', Symbol('x')],
        ['() => 2', () => 2],
    ]) {
        it(`sould return the whole string when n is unexpected: ${label}`, function() {
            let r
            assert.doesNotThrow(() => {
                r = strleft('test中文', n)
            })
            assert.strict.deepStrictEqual(r, 'test中文')
        })
    }

    it(`sould return the whole string when n is not given`, function() {
        assert.strict.deepStrictEqual(strleft('test中文'), 'test中文')
    })

    it(`sould return the whole string when n is 4294967295 (count max, valid)`, function() {
        assert.strict.deepStrictEqual(strleft('test中文', 4294967295), 'test中文')
    })

    it(`sould return '' when input ''`, function() {
        let r = strleft('')
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input '', 2`, function() {
        assert.strict.deepStrictEqual(strleft('', 2), '')
    })

    it(`sould return '' when input []`, function() {
        let r = strleft([])
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input {}`, function() {
        let r = strleft({})
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input null`, function() {
        let r = strleft(null)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input undefined`, function() {
        let r = strleft(undefined)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input NaN`, function() {
        let r = strleft(NaN)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when c is not a string even if n is valid`, function() {
        assert.strict.deepStrictEqual(strleft(123, 2), '')
        assert.strict.deepStrictEqual(strleft(['abc'], 2), '')
    })

    //第1370項: opt.byUtf8Bytes, n改指UTF-8位元組數, 依碼位自頭保留(不拆代理對, 孤立代理碼元計3位元組)
    describe(`opt.byUtf8Bytes`, function() {
        let B = { byUtf8Bytes: true }

        it(`should return the longest head whose UTF-8 bytes do not exceed n (ASCII 1, 中文 3)`, function() {
            assert.strictEqual(strleft('test中文', 4, B), 'test')
            assert.strictEqual(strleft('test中文', 6, B), 'test')
            assert.strictEqual(strleft('test中文', 7, B), 'test中')
            assert.strictEqual(strleft('test中文', 10, B), 'test中文')
            assert.strictEqual(strleft('test中文', 100, B), 'test中文')
            assert.strictEqual(strleft('中文', 2, B), '')
        })

        it(`should not split a surrogate pair (4 bytes) and count a lone surrogate as 3 bytes`, function() {
            assert.strictEqual(strleft('a😀b', 4, B), 'a')
            assert.strictEqual(strleft('a😀b', 5, B), 'a😀')
            assert.strictEqual(strleft('a😀b', 6, B), 'a😀b')
            assert.strictEqual(strleft('\uD800ab', 2, B), '')
            assert.strictEqual(strleft('\uD800ab', 3, B), '\uD800')
            assert.strictEqual(strleft('\uD800ab', 4, B), '\uD800a')
        })

        it(`should return '' for n 0 and the whole string when n is invalid or not given`, function() {
            assert.strictEqual(strleft('test中文', 0, B), '')
            assert.strictEqual(strleft('test中文', '7', B), 'test中')
            //n非預期(含超出範圍)視為未給而取整串: 整串之位元組數大於其length, 不得以length當位元組上限
            for (let n of [undefined, null, -1, 1.5, NaN, Infinity, 'x', 4294967296, {}]) {
                assert.strictEqual(strleft('test中文', n, B), 'test中文', String(n))
            }
            assert.strictEqual(strleft(123, 4, B), '')
            assert.strictEqual(strleft('', 4, B), '')
        })

        it(`should take effect only for the primitive true; other values keep counting UTF-16 units`, function() {
            // eslint-disable-next-line no-new-wrappers
            for (let v of [false, 'true', 1, {}, null, undefined, new Boolean(true)]) {
                assert.strictEqual(strleft('中文字', 2, { byUtf8Bytes: v }), '中文', String(v))
            }
            for (let opt of [undefined, null, 'x', 1, [], {}]) {
                assert.strictEqual(strleft('中文字', 2, opt), '中文', String(opt))
            }
            assert.strictEqual(strleft.length, 2)
        })

        it(`should warn for an invalid byUtf8Bytes only when opt.debug is true`, function() {
            let ms = []
            let funLog = (msg) => ms.push(msg)
            assert.strictEqual(strleft('abc', 2, { byUtf8Bytes: 'y', funLog }), 'ab')
            assert.deepStrictEqual(ms, [])
            assert.strictEqual(strleft('abc', 2, { byUtf8Bytes: 'y', debug: true, funLog }), 'ab')
            assert.deepStrictEqual(ms, ['[wsemi strleft] invalid opt.byUtf8Bytes: must be a boolean, using default false'])
        })

    })

})
