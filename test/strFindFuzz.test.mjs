import assert from 'assert'
import strFindFuzz from '../src/strFindFuzz.mjs'
import { revoked } from './tools/hostileValues.mjs'


describe(`strFindFuzz`, function() {

    it(`should return 100 when input 'Wodooman(樵夫)', 'Wodooman(樵夫)', true`, function() {
        let r = strFindFuzz('Wodooman(樵夫)', 'Wodooman(樵夫)', true)
        assert.strict.deepStrictEqual(r, 100)
    })

    it(`should return 31.831649831649834 when input 'Wodooman(樵夫)', 'The Woodman(樵夫) set to work at once, and so...', true`, function() {
        let r = strFindFuzz('Wodooman(樵夫)', 'The Woodman(樵夫) set to work at once, and so...', true)
        assert.strict.deepStrictEqual(r, 31.831649831649834)
    })

    it(`should return 40.845872267054474 when input 'The Woodman(樵夫) set to work at once, and so...', 'Wodooman(樵夫)', true`, function() {
        let r = strFindFuzz('The Woodman(樵夫) set to work at once, and so...', 'Wodooman(樵夫)', true)
        assert.strict.deepStrictEqual(r, 40.845872267054474)
    })

    it(`should return true when input 'abcdef123中文測試', 'ef'`, function() {
        let r = strFindFuzz('abcdef123中文測試', 'ef')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input ['abc', 'def123', '中文測試'], 'ef'`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'ef')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input ['abc', 'def123', '中文測試'], '文'`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], '文')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false when input ['abc', 'def123', '中文測試'], 'xyz'`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'xyz')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['abc', 'def123', '中文測試'], '英'`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], '英')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return 100 when input 'abcdef123中文測試', 'ef', true`, function() {
        let r = strFindFuzz('abcdef123中文測試', 'ef', true)
        assert.strict.deepStrictEqual(r, 100)
    })

    it(`should return 100 when input ['abc', 'def123', '中文測試'], 'ef', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'ef', true)
        assert.strict.deepStrictEqual(r, 100)
    })

    it(`should return 46 when input ['abc', 'def123', '中文測試'], 'efgg', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'efgg', true)
        assert.strict.deepStrictEqual(r, 46)
    })

    it(`should return 0 when input ['abc', 'def123', '中文測試'], 'efgg英', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'efgg英', true)
        assert.strict.deepStrictEqual(r, 0)
    })

    it(`should return 23 when input ['abc', 'def123', '中文測試'], 'efgg 英', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'efgg 英', true)
        assert.strict.deepStrictEqual(r, 23)
    })

    it(`should return 58.5 when input ['abc', 'def123', '中文測試'], 'efgg中文測試', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'efgg中文測試', true)
        assert.strict.deepStrictEqual(r, 58.5)
    })

    it(`should return 68.5 when input ['abc', 'def123', '中文測試'], 'efgg 中文測試', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'efgg 中文測試', true)
        assert.strict.deepStrictEqual(r, 68.5)
    })

    it(`should return 0 when input ['abc', 'def123', '中文測試'], 'xyz', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], 'xyz', true)
        assert.strict.deepStrictEqual(r, 0)
    })

    it(`should return 0 when input ['abc', 'def123', '中文測試'], '英', true`, function() {
        let r = strFindFuzz(['abc', 'def123', '中文測試'], '英', true)
        assert.strict.deepStrictEqual(r, 0)
    })

    it(`should return false when input '1.25'`, function() {
        let r = strFindFuzz('1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 2.25`, function() {
        let r = strFindFuzz(2.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ''`, function() {
        let r = strFindFuzz('')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input []`, function() {
        let r = strFindFuzz([])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input {}`, function() {
        let r = strFindFuzz({})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input null`, function() {
        let r = strFindFuzz(null)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input undefined`, function() {
        let r = strFindFuzz(undefined)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input NaN`, function() {
        let r = strFindFuzz(NaN)
        assert.strict.deepStrictEqual(r, false)
    })

    //strkey之型別與bscore: 字串與有限數字為關鍵字, 空字串與純空白為不限關鍵字, 其餘型別為無有效關鍵字; bscore須恰為true才回傳分數
    describe(`strkey and bscore`, function() {

        let arr = ['abc', 'def123', '中文測試']

        //both, 回傳[未給bscore, bscore為true]之結果
        let both = (a, strkey) => [strFindFuzz(a, strkey), strFindFuzz(a, strkey, true)]

        it(`should treat a finite number as its string form`, function() {
            assert.strict.deepStrictEqual(both(arr, 'ef'), [true, 100])
            assert.strict.deepStrictEqual(both(arr, 3), [true, 100])
            assert.strict.deepStrictEqual(both(arr, '3'), [true, 100])
            assert.strict.deepStrictEqual(both(arr, 9), both(arr, '9'))
            assert.strict.deepStrictEqual(both(arr, 9)[0], false)
        })

        for (let [lab, v] of [[`''`, ''], ['blanks', '  '], ['a tab and a line break', '\t\r\n'], ['full-width blanks', '\u3000\u3000']]) {
            it(`should not limit the keyword and return true or 100 when strkey is ${lab}`, function() {
                assert.strict.deepStrictEqual(both(arr, v), [true, 100])
                assert.strict.deepStrictEqual(both('x', v), [true, 100])
                assert.strict.deepStrictEqual(both([], v), [false, 0]) //無資料之判定在前
            })
        }

        let cnt = 0
        let toString = () => {
            cnt++
            throw new Error('toString boom')
        }
        let others = [
            ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['true', true], ['false', false], ['null', null], ['undefined', undefined],
            ['{}', {}], ['an object whose toString gives a matched text', { toString: () => 'ef' }], ['an object whose toString throws', { toString, valueOf: toString, [Symbol.toPrimitive]: toString }],
            ['[]', []], [`['ef']`, ['ef']], ['a function', () => 'ef'], ['a Date', new Date(0)], ['a String object', new String('ef')], ['a Number object', new Number(3)], // eslint-disable-line no-new-wrappers
            ['a bigint', 3n], ['a Symbol', Symbol('ef')], ['an object without prototype', Object.create(null)], ['a revoked Proxy', revoked({})],
        ]
        for (let [lab, v] of others) {
            it(`should return false or 0 without throwing when strkey is ${lab}`, function() {
                //資料含'object Object'等轉換後之文字, 若仍轉字串比對即會符合
                for (let a of [arr, ['ef 3 true false null undefined NaN Infinity [object Object]', String(new Date(0))]]) {
                    assert.strict.deepStrictEqual(both(a, v), [false, 0])
                }
                assert.strict.deepStrictEqual(cnt, 0) //未呼叫toString
            })
        }

        it(`should return a score only when bscore is exactly true`, function() {
            for (let v of [undefined, null, false, 'true', 1, {}, [], () => true, 'score']) {
                assert.strict.deepStrictEqual(strFindFuzz(arr, 'ef', v), true, String(v))
                assert.strict.deepStrictEqual(strFindFuzz(arr, 'xyz', v), false, String(v))
                assert.strict.deepStrictEqual(strFindFuzz(arr, '', v), true, String(v))
                assert.strict.deepStrictEqual(strFindFuzz(arr, {}, v), false, String(v))
                assert.strict.deepStrictEqual(strFindFuzz([], 'ef', v), false, String(v))
            }
            assert.strict.deepStrictEqual(strFindFuzz(arr, 'efgg', true), 46)
        })

        it(`should always give a finite score`, function() {
            for (let v of ['ef', 'efgg', 'xyz', '  xyz  ', ' ef 英 ', 'a\tb', '', ' ', '\u3000', 0, -1.5, 1e21, ...others.map((o) => o[1])]) {
                for (let a of [arr, 'ef', '', [], [null], 5, {}, null]) {
                    let r = strFindFuzz(a, v, true)
                    assert.strict.deepStrictEqual([Number.isFinite(r), r >= 0, r <= 100], [true, true, true], `${typeof v} ${r}`)
                }
            }
        })

    })

})
