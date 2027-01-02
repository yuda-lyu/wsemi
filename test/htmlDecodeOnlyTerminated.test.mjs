import assert from 'assert/strict'
import htmlDecode from '../src/htmlDecode.mjs'
import { withGetter, revoked } from './tools/hostileValues.mjs'


//htmlDecode之opt.onlyTerminated(rulebook_deps.md之he一項): 恰為true時只解以分號結尾之完整參照, 其餘原樣保留; 未給與其他值同he之預設


describe('htmlDecode opt.onlyTerminated', function() {

    let T = { onlyTerminated: true }

    it('keeps the query parameters of an address, which the default rewrites', function() {
        for (let [s, def] of [
            ['https://h.example/?a=1&copy=2', 'https://h.example/?a=1©=2'],
            ['https://h.example/?b=1&region=tw', 'https://h.example/?b=1®ion=tw'],
            ['?x=1&lt=2&para=3&times=4&not=5', '?x=1<=2¶=3×=4¬=5'],
            ['a&#38b', 'a&b'],
            ['a&#x26 b', 'a& b'],
        ]) {
            assert.equal(htmlDecode(s, T), s)
            assert.equal(htmlDecode(s), def) //預設不變
        }
    })

    it('decodes terminated references: named, decimal and hexadecimal in either letter case', function() {
        for (let [s, r] of [
            ['A &amp; B', 'A & B'],
            ['&lt;b&gt;&quot;x&quot;&apos;y&apos;&lt;/b&gt;', '<b>"x"\'y\'</b>'],
            ['&copy;&frac12;&there4;', '©½∴'],
            ['&#20013;&#x6587;&#X6587;&#x1F600;', '中文文😀'],
            ['&#038;&#x00026;', '&&'],
            ['&NotEqualTilde;', '\u2242\u0338'], //兩個字元之實體
            ['&nbsp;', '\u00a0'], //不換成一般空白
        ]) {
            assert.equal(htmlDecode(s, T), r, s)
        }
    })

    it('mixes both in one text, and decodes only once', function() {
        assert.equal(htmlDecode('A &amp; B ?a=1&copy=2&amp;c=3&reg;', T), 'A & B ?a=1&copy=2&c=3®')
        assert.equal(htmlDecode('&amp;lt;&amp;amp;', T), '&lt;&amp;')
        assert.equal(htmlDecode('&&amp;&copy&amp', T), '&&&copy&amp')
    })

    it('keeps unknown names whole and keeps incomplete references', function() {
        for (let s of ['&zzz;', '&notit;', '&copyx;', '&ampx;', '&COPYx;', '&;', '&#;', '&#x;', '&#xZZ;', '&#12a;', '& amp;', '&amp ;', '&a-b;', '&', '&&&', '&1a;', '&中;']) {
            assert.equal(htmlDecode(s, T), s)
        }
        assert.equal(htmlDecode('&notit;'), '¬it;') //預設拆開開頭恰為舊式名稱者
    })

    it('follows he for out-of-range, surrogate, NUL and windows-1252 numbers', function() {
        for (let [s, r] of [
            ['&#x110000;', '\ufffd'],
            ['&#99999999999;', '\ufffd'],
            ['&#xD800;', '\ufffd'],
            ['&#xDFFF;', '\ufffd'],
            ['&#0;', '\ufffd'],
            ['&#x80;', '\u20ac'],
            ['&#x9F;', '\u0178'],
            ['&#129;', '\u0081'],
            ['&#xA0;', '\u00a0'],
            ['&#x10FFFF;', '\u{10ffff}'],
        ]) {
            assert.equal(htmlDecode(s, T), r, s)
            assert.equal(htmlDecode(s), r, s) //完整參照與預設相同
        }
    })

    it('names that may also be written without a semicolon: decoded with one, kept without one', function() {
        let C = { copy: 0xa9, reg: 0xae, amp: 0x26, lt: 0x3c, gt: 0x3e, quot: 0x22, para: 0xb6, times: 0xd7, not: 0xac, deg: 0xb0, sect: 0xa7, micro: 0xb5, cent: 0xa2, pound: 0xa3, yen: 0xa5, eth: 0xf0, shy: 0xad, uml: 0xa8, ordf: 0xaa, divide: 0xf7, AMP: 0x26, LT: 0x3c, GT: 0x3e, QUOT: 0x22, COPY: 0xa9, REG: 0xae, Aacute: 0xc1, yuml: 0xff, szlig: 0xdf }
        for (let n of Object.keys(C)) {
            let c = String.fromCodePoint(C[n])
            assert.equal(htmlDecode(`x=1&${n};=2`, T), `x=1${c}=2`, n)
            assert.equal(htmlDecode(`x=1&${n}=2`, T), `x=1&${n}=2`, n)
            assert.equal(htmlDecode(`x=1&${n}=2`), `x=1${c}=2`, n) //預設兩者皆解
        }
    })

    it('only exactly true turns it on', function() {
        let s = 'a&copy=1 &amp;'
        let def = 'a©=1 &'
        let acc = withGetter({}, 'onlyTerminated')
        for (let opt of [undefined, null, {}, { onlyTerminated: false }, { onlyTerminated: undefined }, { onlyTerminated: null }, { onlyTerminated: 1 }, { onlyTerminated: 'true' }, { onlyTerminated: {} }, Object.create({ onlyTerminated: true }), acc, revoked({ onlyTerminated: true }), 1, 'x', []]) {
            assert.equal(htmlDecode(s, opt), def)
        }
        assert.equal(htmlDecode(s, T), 'a&copy=1 &')
        //另一鍵讀取拋錯者不影響
        assert.equal(htmlDecode(s, withGetter({ onlyTerminated: true }, 'strict')), 'a&copy=1 &')
    })

    it('with strict: terminated but unknown or invalid references throw, unterminated ones do not', function() {
        let S = { onlyTerminated: true, strict: true }
        assert.equal(htmlDecode('a&copy=1 &amp; &', S), 'a&copy=1 & &')
        for (let s of ['&zzz;', '&notit;', '&#x80;', '&#0;', '&#xD800;', '&#x110000;']) {
            assert.throws(() => htmlDecode(s, S), /^Error: Parse error/, s)
        }
        assert.throws(() => htmlDecode('a&copy=1', { strict: true }), /^Error: Parse error/) //未給onlyTerminated者照舊
    })

    it('isAttributeValue has no effect together with it', function() {
        for (let s of ['a&copy=1', '&notit;', '&copy;=1', '&amp;x', '?a&copy;b']) {
            assert.equal(htmlDecode(s, { onlyTerminated: true, isAttributeValue: true }), htmlDecode(s, T), s)
            assert.equal(htmlDecode(s, { onlyTerminated: true, isAttributeValue: false }), htmlDecode(s, T), s)
        }
    })

    it('an invalid input gives an empty string with the option too', function() {
        for (let v of [undefined, null, '', 1, {}, [], () => 1]) {
            assert.equal(htmlDecode(v, T), '')
        }
    })

    it('known limit: a query parameter whose name is an entity name followed by a semicolon can not be told apart', function() {
        assert.equal(htmlDecode('?a=1&copy;b=2', T), '?a=1©b=2')
    })

})
