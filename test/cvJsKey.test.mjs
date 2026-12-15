import assert from 'assert'
import vm from 'vm'
import cvJsKey from '../src/cvJsKey.mjs'
import cvJsStr from '../src/cvJsStr.mjs'
import { hostileValues } from './tools/hostileValues.mjs'


//規格: sgud/rule/rulebook_helper.md R-CVJS-01之K1~K3
//  K1 一律為字串字面值(寫法與opt.quote同cvJsStr), 不因恰為識別字而省略引號
//  K2 恰為'__proto__'者寫成計算鍵, 使其為自有屬性而非設定原型; 其餘含該字樣者不是
//  K3 v非原始字串之拋錯同cvJsStr


//evalKeys, 以物件字面值求值, 回傳[自有鍵, 原型是否未被改]; 於vm內轉為JSON回傳, 避免跨領域之原型不同
let evalKeys = (items) => JSON.parse(vm.runInNewContext(`(function() { var o = { ${items.join(', ')} }; return JSON.stringify([Object.getOwnPropertyNames(o), Object.getPrototypeOf(o) === Object.prototype]) })()`))


describe(`cvJsKey`, function() {

    it(`K1: 一般名稱之寫法恰同cvJsStr(兩種引號), 識別字亦帶引號`, function() {
        assert.strict.deepStrictEqual(cvJsKey('a'), `'a'`)
        assert.strict.deepStrictEqual(cvJsKey('a', { quote: '"' }), `"a"`)
        for (let s of ['', 'user id', `it's`, 'a"b', 'a\nb', '使用者', '1', 'constructor', 'toString', '\u{202e}x', '__proto__x', 'x__proto__', '__PROTO__', ' __proto__']) {
            for (let o of [undefined, { quote: '"' }, { quote: '`' }]) {
                assert.strict.deepStrictEqual([s, cvJsKey(s, o)], [s, cvJsStr(s, o)])
            }
        }
    })

    it(`K2: '__proto__'為計算鍵, 引號依opt.quote`, function() {
        assert.strict.deepStrictEqual(cvJsKey('__proto__'), `['__proto__']`)
        assert.strict.deepStrictEqual(cvJsKey('__proto__', { quote: '"' }), `["__proto__"]`)
    })

    it(`K2: 求值後__proto__為自有鍵、原型未改; 對照組以cvJsStr寫鍵者會改原型`, function() {
        assert.strict.deepStrictEqual(evalKeys([`${cvJsKey('__proto__')}: {}`, `${cvJsKey('a')}: 2`]), [['__proto__', 'a'], true])
        assert.strict.deepStrictEqual(evalKeys([`${cvJsStr('__proto__')}: {}`, `${cvJsStr('a')}: 2`]), [['a'], false])
    })

    it(`K1: 求值後之自有鍵與輸入逐字相同`, function() {
        let ks = ['user id', `it's`, 'a"b', 'a\\b', 'a\nb', 'a\u{2028}b', '使用者', '', 'constructor', `x']: 1, y: ['z`]
        for (let quote of ['\'', '"']) {
            assert.strict.deepStrictEqual(evalKeys(ks.map((k) => `${cvJsKey(k, { quote })}: 1`)), [ks, true])
        }
    })

    it(`K3: v非原始字串拋錯, 訊息恰為固定文字`, function() {
        for (let v of [undefined, null, 5, true, {}, ['__proto__'], new String('__proto__'), Symbol('x')]) { // eslint-disable-line no-new-wrappers
            assert.throws(() => cvJsKey(v), (err) => err.message === 'invalid v: must be a string')
        }
        for (let h of hostileValues()) {
            assert.throws(() => cvJsKey(h.value), (err) => err.message === 'invalid v: must be a string', h.name)
        }
    })

})
