import assert from 'assert'
import vm from 'vm'
import cvJsStr from '../src/cvJsStr.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'


//規格: sgud/rule/rulebook_helper.md R-CVJS-01, 各案標明對應之條
//  T1 須跳脫之碼元(C0、DEL、C1、U+061C、U+200E、U+200F、U+2028、U+2029、U+202A~U+202E、U+2066~U+2069、孤立之代理碼元、反斜線)一律寫為跳脫: 有簡寫者用簡寫, 其餘<=0xff為\xHH, 以上為4碼之u跳脫
//  T2 不須跳脫之碼元(含緊鄰上列範圍之邊界、成對之代理碼元、空白、中文)原樣置於引號內
//  T3 引號只跳脫所用者; opt.quote未給或非預期之值用預設單引號
//  T4 v非原始字串拋錯, 訊息固定且不含值
//  T5 求值後與輸入逐字相同
//往返測試分不出「跳脫」與「原樣」(引號內原樣之U+2028、C1、雙向控制字元求值後仍相同), 故T1、T2另釘寫法本身


let hex = (n, len) => n.toString(16).padStart(len, '0')
let range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
let ch = (n) => String.fromCharCode(n)
let BS = String.fromCharCode(92)
let u4 = (n) => `${BS}u${hex(n, 4)}` //以組字取得4碼之u跳脫寫法(編輯工具於寫入時會將字面之寫法解碼為字元本身)
let NAMED = { 8: 'b', 9: 't', 10: 'n', 11: 'v', 12: 'f', 13: 'r', 92: BS }
let expectEsc = (n) => NAMED[n] !== undefined ? `${BS}${NAMED[n]}` : (n <= 0xff ? `${BS}x${hex(n, 2)}` : u4(n))
let evalLit = (lit) => vm.runInNewContext(lit) //輸入為本檔固定之夾具, 非外部資料

let MUST = [
    ['C0(含NUL、換行、tab)', range(0x00, 0x1f)],
    ['DEL與C1', range(0x7f, 0x9f)],
    ['U+061C、U+200E、U+200F(方向標記)', [0x61c, 0x200e, 0x200f]],
    ['U+2028、U+2029(行分隔與段分隔)', [0x2028, 0x2029]],
    ['U+202A~U+202E(雙向嵌入與覆寫)', range(0x202a, 0x202e)],
    ['U+2066~U+2069(雙向隔離)', range(0x2066, 0x2069)],
    ['反斜線', [0x5c]],
]

let PLAIN = [0x7e, 0xa0, 0xff, 0x61b, 0x61d, 0x200d, 0x2010, 0x2027, 0x202f, 0x2030, 0x2065, 0x206a, 0x20, 0xfffd, 0x4e2d, 0xd7ff, 0xe000, 0x30, 0x60, 0x2f]


describe(`cvJsStr`, function() {

    for (let [label, ns] of MUST) {
        it(`T1、T5: ${label}寫為跳脫, 求值後相同`, function() {
            for (let n of ns) {
                let s = `a${ch(n)}b`
                assert.strict.deepStrictEqual([n, cvJsStr(s)], [n, `'a${expectEsc(n)}b'`])
                assert.strict.deepStrictEqual([n, cvJsStr(s, { quote: '"' })], [n, `"a${expectEsc(n)}b"`])
                assert.strict.deepStrictEqual([n, evalLit(cvJsStr(s))], [n, s])
                assert.strict.deepStrictEqual([n, evalLit(cvJsStr(s, { quote: '"' }))], [n, s])
            }
        })
    }

    it(`T1: Unicode之Bidi_Control(雙向控制字元)全部寫為跳脫, 輸出皆不含原字元`, function() {
        let ns = []
        for (let n = 0; n <= 0x10ffff; n++) {
            if ((n < 0xd800 || n > 0xdfff) && /\p{Bidi_Control}/u.test(String.fromCodePoint(n))) {
                ns.push(n)
            }
        }
        assert.strict.deepStrictEqual(ns, [0x61c, 0x200e, 0x200f, ...range(0x202a, 0x202e), ...range(0x2066, 0x2069)]) //執行中之Node之Unicode資料日後增列時轉紅, 須同步RE_ESC
        for (let n of ns) {
            for (let quote of ['\'', '"']) {
                let r = cvJsStr(`a${ch(n)}b`, { quote })
                assert.strict.deepStrictEqual([n, r.includes(ch(n)), r], [n, false, `${quote}a${u4(n)}b${quote}`])
            }
        }
    })

    it(`T1、T5: 孤立之代理碼元(高、低、顛倒、結尾之高代理、連續兩個)寫為跳脫`, function() {
        let H = 0xd800
        let L = 0xdc00
        let cases = [
            [[0x61, H, 0x62], `'a${u4(H)}b'`],
            [[0x61, L, 0x62], `'a${u4(L)}b'`],
            [[0x61, L, H, 0x62], `'a${u4(L)}${u4(H)}b'`],
            [[0x61, H], `'a${u4(H)}'`],
            [[0xd83d], `'${u4(0xd83d)}'`],
            [[0xdbff, 0xdbff], `'${u4(0xdbff)}${u4(0xdbff)}'`],
            [[0xdfff], `'${u4(0xdfff)}'`],
            [[H, H, L], `'${u4(H)}${ch(H)}${ch(L)}'`], //孤立者其後為成對者: 只跳脫孤立者
            [[H, L, L], `'${ch(H)}${ch(L)}${u4(L)}'`],
        ]
        for (let [ns, exp] of cases) {
            let s = ns.map(ch).join('')
            assert.strict.deepStrictEqual(cvJsStr(s), exp)
            assert.strict.deepStrictEqual(evalLit(cvJsStr(s)), s)
        }
    })

    it(`T1: NUL其後接數字寫為xHH之跳脫, 不寫0之簡寫(會成為八進位跳脫)`, function() {
        let s = `a${ch(0)}1b`
        assert.strict.deepStrictEqual(cvJsStr(s), `'a${BS}x001b'`)
        assert.strict.deepStrictEqual(evalLit(cvJsStr(s)), s)
    })

    it(`T2: 緊鄰須跳脫範圍之邊界、空白、中文、反引號、斜線原樣`, function() {
        for (let n of PLAIN) {
            let s = `a${ch(n)}b`
            assert.strict.deepStrictEqual([n, cvJsStr(s)], [n, `'${s}'`])
            assert.strict.deepStrictEqual([n, cvJsStr(s, { quote: '"' })], [n, `"${s}"`])
        }
    })

    it(`T2: 成對之代理碼元與平常名稱原樣, 空字串為一對引號`, function() {
        for (let s of ['a\u{1F600}b', '\u{1F600}\u{1F600}', '\u{10000}', '\u{10FFFF}', 'abc_1', 'a b', '使用者表', '']) {
            assert.strict.deepStrictEqual(cvJsStr(s), `'${s}'`)
        }
    })

    it(`T3、T5: 只跳脫所用之引號; 反斜線接引號時兩者各自跳脫`, function() {
        assert.strict.deepStrictEqual(cvJsStr(`a'b"c`), `'a${BS}'b"c'`)
        assert.strict.deepStrictEqual(cvJsStr(`a'b"c`, { quote: '"' }), `"a'b${BS}"c"`)
        assert.strict.deepStrictEqual(cvJsStr(`a${BS}'b`), `'a${BS}${BS}${BS}'b'`)
        assert.strict.deepStrictEqual(evalLit(cvJsStr(`a${BS}'b`)), `a${BS}'b`)
        assert.strict.deepStrictEqual(evalLit(cvJsStr(`');process.exit(1);//`)), `');process.exit(1);//`)
    })

    it(`T3: opt.quote未給或非預期之值用預設單引號; opt不可讀或鍵拋錯亦同, 不拋錯`, function() {
        let exp = `'a${BS}'b"c'`
        for (let o of [undefined, null, {}, { quote: undefined }, { quote: null }, { quote: '' }, { quote: '`' }, { quote: 'double' }, { quote: `''` }, { quote: 5 }, { quote: ['"'] }, { quote: new String('"') }, '"', 1, [], revoked({}), withGetter({}, 'quote')]) { // eslint-disable-line no-new-wrappers
            assert.strict.deepStrictEqual(cvJsStr(`a'b"c`, o), exp)
        }
        for (let h of hostileValues()) {
            assert.strict.ok(cvJsStr(`a'b"c`, { quote: h.value }) === exp, h.name)
            assert.strict.ok(cvJsStr(`a'b"c`, h.value) === exp, h.name)
        }
        assert.strict.deepStrictEqual(cvJsStr(`a'b"c`, Object.create({ quote: '"' })), exp) //只讀自有屬性
    })

    it(`T3: opt.debug時quote非預期者警告一次, 訊息不含所給之值`, function() {
        getOptReader.resetWarned()
        let msgs = []
        cvJsStr('a', { quote: 'zzz-secret', debug: true, funLog: (m) => msgs.push(m) })
        getOptReader.resetWarned()
        assert.strict.deepStrictEqual(msgs.length, 1)
        assert.strict.ok(msgs[0].startsWith('[wsemi cvJsStr] invalid opt.quote: ') && !msgs[0].includes('zzz-secret'), msgs[0])
    })

    it(`T4: v非原始字串拋錯, 訊息恰為固定文字`, function() {
        let msg = 'invalid v: must be a string'
        for (let v of [undefined, null, 0, 5, NaN, true, {}, [], ['a'], new String('a'), () => 'a', 1n, Symbol('x'), new Date(0)]) { // eslint-disable-line no-new-wrappers
            assert.throws(() => cvJsStr(v), (err) => err instanceof Error && err.message === msg)
        }
        assert.throws(() => cvJsStr(), (err) => err.message === msg)
        for (let h of hostileValues()) {
            assert.throws(() => cvJsStr(h.value), (err) => err.message === msg, h.name)
        }
    })

    it(`T5: 固定種子之5000個隨機碼元字串, 求值後逐字相同, 且字面值內無須跳脫之原樣碼元`, function() {
        let seed = 20261215
        let rnd = (n) => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return Math.floor(seed / 65536) % n
        }
        let must = MUST.filter(([label]) => label !== '反斜線').flatMap(([, ns]) => ns)
        let pool = [...must, 0x5c, 0x27, 0x22, 0xd800, 0xdbff, 0xdc00, 0xdfff, ...PLAIN, 0x61, 0x31]
        let stat = { esc: 0, pair: 0 }
        for (let t = 0; t < 5000; t++) {
            let ns = Array.from({ length: rnd(12) }, () => [[rnd(65536)], [0xd800 + rnd(1024), 0xdc00 + rnd(1024)]][rnd(8)] || [pool[rnd(pool.length)]]).flat()
            let s = ns.map(ch).join('')
            let quote = rnd(2) === 0 ? '\'' : '"'
            let lit = cvJsStr(s, { quote })
            assert.strict.deepStrictEqual([t, evalLit(lit)], [t, s])
            for (let c of lit) { //以碼位走訪: 長度1而落於代理區者即孤立
                let n = c.codePointAt(0)
                assert.strict.ok(!must.includes(n) && !(n >= 0xd800 && n <= 0xdfff), `${t} U+${hex(n, 4)}`)
                stat.pair += c.length === 2 ? 1 : 0
            }
            stat.esc += lit.length > s.length + 2 ? 1 : 0
        }
        assert.strict.ok(stat.esc > 3000 && stat.pair > 100, JSON.stringify(stat)) //語料確有走到跳脫與成對兩分支
    })

})
