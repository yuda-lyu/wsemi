import assert from 'assert'
import strOneline from '../src/strOneline.mjs'
import strTruncate from '../src/strTruncate.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第920項b輪 strOneline(s, maxLen) 之行為表(R-STR-ONELINE-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 連續空白字元(JavaScript之\s: 含換行、Tab、不換行空格、全形空格等)壓成單一半形空格, 再去頭尾空白
//  列2 maxLen為有效整數(iseint count: 0~4294967295, 數字字串亦可) → 壓行後委派strTruncate截斷(UTF-16碼元, 超長補'...')
//  列3 maxLen未給或非預期之輸入 → 只壓行不截斷(K3), 不拋錯
//  列4 s非原始字串(含String包裝物件、惡意值) → '', 不拋錯


describe(`strOneline`, function() {

    it(`列1: JSDoc範例與各種空白`, function() {
        assert.strict.deepStrictEqual(strOneline('line1\nline2\r\n  line3\t end '), 'line1 line2 line3 end')
        assert.strict.deepStrictEqual(strOneline('line1\nline2\nline3', 8), 'line1 li...')
        assert.strict.deepStrictEqual(strOneline('  short  ', 8), 'short')
        assert.strict.deepStrictEqual(strOneline('a\nb', -1), 'a b')
        assert.strict.deepStrictEqual(strOneline(null), '')
        //\s所含之Unicode空白: 不換行空格、全形空格、行分隔字元、BOM、垂直Tab、換頁
        assert.strict.deepStrictEqual(strOneline('a\u{a0}b\u{3000}c\u{2028}d\u{feff}e\vf\fg'), 'a b c d e f g')
        //非空白之格式字元(零寬空格)不屬\s, 保留
        assert.strict.deepStrictEqual(strOneline('a​b'), 'a​b')
        //全為空白 → ''
        assert.strict.deepStrictEqual(strOneline(' \n\t\r\n '), '')
        assert.strict.deepStrictEqual(strOneline(''), '')
        assert.strict.deepStrictEqual(strOneline('', 0), '')
    })

    it(`列2: 截斷之界線(壓行後之長度)`, function() {
        let s = ' ab \n cd ' //壓行後'ab cd'(長5)
        assert.strict.deepStrictEqual(strOneline(s, 5), 'ab cd')
        assert.strict.deepStrictEqual(strOneline(s, 6), 'ab cd')
        assert.strict.deepStrictEqual(strOneline(s, 4), 'ab c...')
        assert.strict.deepStrictEqual(strOneline(s, 3), 'ab ...')
        assert.strict.deepStrictEqual(strOneline(s, 1), 'a...')
        assert.strict.deepStrictEqual(strOneline(s, 0), '...')
        //數字字串、頭尾空白
        assert.strict.deepStrictEqual(strOneline(s, '3'), 'ab ...')
        assert.strict.deepStrictEqual(strOneline(s, ' 3 '), 'ab ...')
        assert.strict.deepStrictEqual(strOneline(s, '1e0'), 'a...') //iseint之數字字串(Number取值)
        assert.strict.deepStrictEqual(strOneline(s, 4294967295), 'ab cd')
        //UTF-16碼元計長: 切點落在代理對中間時該對整個不取, 不留半個字元(同strTruncate之預設, R-STR-CUT-01)
        assert.strict.deepStrictEqual(strOneline('a😀b', 1), 'a...')
        assert.strict.deepStrictEqual(strOneline('a😀b', 2), 'a...')
        assert.strict.deepStrictEqual(strOneline('a😀b', 3), 'a😀...')
        assert.strict.deepStrictEqual(strOneline('a\n\n😀b', 3), 'a ...') //以壓行後之位置計
        assert.strict.deepStrictEqual(strOneline('a\ud83dbc', 2), 'a\ud83d...') //輸入本來就有之孤立代理碼元照留
        assert.strict.deepStrictEqual(strOneline('中文\n字串', 3), '中文 ...')
    })

    it(`列2: 與「壓行後交strTruncate」同值(各長度)`, function() {
        let ss = ['', 'x', 'line1\nline2', '  a  b  c  ', '中\t文\r\n😀 end', 'z'.repeat(50) + '\n' + 'y'.repeat(50)]
        for (let s of ss) {
            let t = s.replace(/\s+/g, ' ').trim()
            for (let n = 0; n <= 110; n++) {
                assert.strict.deepStrictEqual([s, n, strOneline(s, n)], [s, n, strTruncate(t, n)])
            }
        }
    })

    it(`列3: maxLen未給或非預期之輸入不截斷, 不拋錯`, function() {
        let s = 'abc\ndef'
        for (let n of [undefined, null, -1, 1.5, '1.5', Infinity, NaN, '0x3', 'abc', '', new Number(3), new String('3'), [3], {}, true, 4294967296, 2 ** 53, 3n, Symbol('3'), () => 3]) {
            let r
            assert.strict.doesNotThrow(() => {
                r = strOneline(s, n)
            }, String(typeof n))
            assert.strict.deepStrictEqual(r, 'abc def')
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = strOneline(s, h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, 'abc def'])
        }
    })

    it(`列4: s非原始字串回傳'', 不拋錯`, function() {
        for (let v of [undefined, null, 0, 123, true, {}, [], ['a\nb'], new String('a\nb'), () => 'a', 1n, Symbol('a'), new Error('a\nb')]) {
            assert.strict.deepStrictEqual(strOneline(v), '')
            assert.strict.deepStrictEqual(strOneline(v, 3), '')
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = strOneline(h.value, 3)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, ''])
        }
    })

    it(`useCleanCtl為true: 控制字元與雙向控制字元換為空白再壓行, 其他格式字元不動`, function() {
        let on = { useCleanCtl: true }
        let rows = [
            ['a\u0000b\u0007\u001b[31mc\u007f\u0085d', 'a b [31mc d'],
            ['x\u202Eabc\u202Cy \u2066z\u2069', 'x abc y z'],
            ['\u061C\u200Ea\u200F', 'a'],
            ['line1\r\n\tline2', 'line1 line2'],
            ['\u{1F468}\u200D\u{1F469}\u200D\u{1F467} ok', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467} ok'], //U+200D組成之表情符號不被拆開
            ['a\u00ADb\uFEFFc', 'a\u00ADb c'], //U+FEFF屬\s, 本即壓為空白
        ]
        assert.strict.deepStrictEqual(rows.map((r) => strOneline(r[0], undefined, on)), rows.map((r) => r[1]))
        //先換後壓再截斷
        assert.strict.deepStrictEqual(strOneline('ab\u0007\u0007cdef', 4, on), 'ab c...')
        assert.strict.deepStrictEqual(strOneline(5, undefined, on), '')
    })

    it(`useCleanCtl未給、非true或opt不是一般物件者: 結果同未給opt`, function() {
        let s = 'a\u0007b \u202Ec\n d'
        let want = 'a\u0007b \u202Ec d'
        class K {}
        let thr = Object.defineProperty({}, 'useCleanCtl', {
            get() {
                throw new Error('x')
            }
        })
        for (let o of [undefined, null, {}, { useCleanCtl: false }, { useCleanCtl: 'true' }, { useCleanCtl: 1 }, Object.create({ useCleanCtl: true }), Object.assign(new K(), { useCleanCtl: true }), Object.assign([], { useCleanCtl: true }), true, thr]) {
            assert.strict.deepStrictEqual(strOneline(s, undefined, o), want)
        }
    })

    it(`opt.debug為true時, useCleanCtl無效者告知一次, 訊息指明所須之種類與所用之預設`, function() {
        let got = []
        assert.strict.deepStrictEqual(strOneline('a\nb', undefined, { useCleanCtl: 'yes', debug: true, funLog: (msg) => got.push(msg) }), 'a b')
        assert.strict.deepStrictEqual(got, ['[wsemi strOneline] invalid opt.useCleanCtl: must be a boolean, using default false'])
    })

    it(`長輸入: 1MB之多行文字壓行與截斷`, function() {
        let s = 'ab\r\n'.repeat(262144)
        let r = strOneline(s)
        assert.strict.deepStrictEqual(r.length, 262144 * 3 - 1)
        assert.strict.deepStrictEqual(strOneline(s, 10), 'ab ab ab a...')
    })

})
