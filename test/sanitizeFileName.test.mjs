import assert from 'assert'
import sanitizeFileName from '../src/sanitizeFileName.mjs'
import isFileName from '../src/isFileName.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第1005項 sanitizeFileName(name, opt) (R-NAME-SANITIZE-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  不變式: 回傳非空字串且isFileName(r, { platform: 'win32', win32Strict: true })為true, 不含DEL; 惟def給''而無可用名稱時回''
//  列1 name非原始字串 → def
//  列2 取最末有效段('/'與'\'皆為分隔; 自後往前略過空段、'.'、'..')
//  列3 < > : " | ? *、U+0000~U+001F、U+007F與孤立之代理碼元各換'_'
//  列4 去尾端之點與半形空格
//  列5 結果'' → def
//  列6 保留裝置名前加'_'
//  列7 maxLength: 碼位截斷、保留副檔名、截後仍守不變式
//  opt: def須為''或符合不變式否則'unknown'; maxLength正整數(數字字串亦可)否則不截; 永不拋錯


let STRICT = { platform: 'win32', win32Strict: true }

let eq = (name, opt, exp) => {
    assert.strict.deepStrictEqual([name, opt, sanitizeFileName(name, opt)], [name, opt, exp])
}

let DEVICES = ['CON', 'PRN', 'AUX', 'NUL', 'CONIN$', 'CONOUT$']
for (let i = 0; i <= 9; i++) {
    DEVICES.push(`COM${i}`, `LPT${i}`)
}
DEVICES.push('COM\u{b9}', 'COM\u{b2}', 'COM\u{b3}', 'LPT\u{b9}', 'LPT\u{b2}', 'LPT\u{b3}')


describe(`sanitizeFileName`, function() {

    it(`列1: name非原始字串回傳def, 不拋錯`, function() {
        let vs = [undefined, null, 0, 123, NaN, true, {}, [], ['a'], new String('a'), () => 'a', 1n, Symbol('a'), new Error('a')]
        for (let v of vs) {
            assert.strict.deepStrictEqual(sanitizeFileName(v), 'unknown')
            assert.strict.deepStrictEqual(sanitizeFileName(v, { def: 'x' }), 'x')
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = sanitizeFileName(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, 'unknown'])
        }
    })

    it(`列2: 取最末有效段(不分平台), 自後往前略過空段、'.'、'..', 無有效段者回def`, function() {
        eq('../a/b.docx', {}, 'b.docx')
        eq('a\\b', {}, 'b')
        eq('a/b\\c', {}, 'c')
        eq('a\\b/c', {}, 'c')
        eq('..\\..\\x', {}, 'x')
        eq('C:\\dir\\f.txt', {}, 'f.txt')
        eq('/etc/passwd', {}, 'passwd')
        eq('a/b/', {}, 'b')
        eq('x/y/b.txt', {}, 'b.txt')
        for (let s of ['a/', 'a\\', 'a//', 'a\\/', 'a/.', 'a/..', 'a/../', 'a\\..\\.\\', '../a/./..//']) {
            eq(s, {}, 'a')
            eq(s, { def: 'd' }, 'a')
        }
        for (let s of ['/', '\\', '//', '.', '..', './..', '..\\../', '']) {
            eq(s, {}, 'unknown')
            eq(s, { def: 'd' }, 'd')
            eq(s, { def: '' }, '')
        }
        //最末有效段清洗後為空者不再往前取
        eq('a/...', {}, 'unknown')
        eq('a/ ', { def: '' }, '')
        //略過之後照其餘規則: 保留裝置名、長度、保留字元
        eq('a/CON/', {}, '_CON')
        eq('a/abcdef/..', { maxLength: 3 }, 'abc')
        eq('C:\\', {}, 'C_')
    })

    it(`列3: 保留字元與控制字元一字換一字`, function() {
        eq('a:b*c?.txt', {}, 'a_b_c_.txt')
        for (let c of ['<', '>', ':', '"', '|', '?', '*']) {
            eq(`x${c}y`, {}, 'x_y')
            eq(`x${c}${c}y`, {}, 'x__y')
            eq(c, {}, '_')
        }
        for (let i = 0; i < 32; i++) {
            let c = String.fromCharCode(i)
            assert.strict.deepStrictEqual([i, sanitizeFileName(`x${c}y`)], [i, 'x_y'])
            assert.strict.deepStrictEqual([i, sanitizeFileName(`x${c}`)], [i, 'x_']) //先換後去尾端, 故尾端之Tab為'_'
        }
        //DEL(U+007F)同其他控制字元
        eq('a\u{7f}b', {}, 'a_b')
        eq('\u{7f}\u{7f}', {}, '__')
        eq('x\u{7f}', { def: '' }, 'x_')
        //不在替換之列: C1控制字元、雙向控制字元、全形空格、其他符號照原樣
        for (let c of ['\u{80}', '\u{85}', '\u{9f}', '\u{202e}', '\u{200b}', '\u{3000}', '\u{a0}', '%', '#', '&', ';', '=', '\'', '`', '~', '!', '(', ')', '[', ']', '{', '}', '^', '+', ',', '@', '$']) {
            eq(`x${c}y`, {}, `x${c}y`)
        }
    })

    it(`列3: 孤立之代理碼元一個換一個'_', 成對者原樣; def含孤立者不採用`, function() {
        let H = String.fromCharCode(0xd800)
        let L = String.fromCharCode(0xdc00)
        eq(`a${H}b.txt`, {}, 'a_b.txt')
        eq(`a${L}b.txt`, {}, 'a_b.txt')
        eq(H, {}, '_')
        eq(`${L}${H}`, {}, '__')
        eq(`${H}${H}${L}`, {}, `_${H}${L}`)
        eq(`${H}${L}${L}`, {}, `${H}${L}_`)
        eq(`x${String.fromCharCode(0xdbff)}`, {}, 'x_')
        eq(`${String.fromCharCode(0xdfff)}x`, {}, '_x')
        eq(`CON${H}`, {}, 'CON_') //先換後判裝置名
        eq(`ab${H}cd`, { maxLength: 3 }, 'ab_')
        eq('', { def: `d${H}` }, 'unknown')
        eq('', { def: 'd\u{1F600}' }, 'd\u{1F600}')
    })

    it(`列4: 去尾端之點與半形空格; 點名稱為def`, function() {
        eq('end. ', {}, 'end')
        eq('end...', {}, 'end')
        eq('x . . ', {}, 'x')
        eq('a.b.', {}, 'a.b')
        eq(' lead', {}, ' lead') //頭端不動
        eq('.hidden', {}, '.hidden')
        eq('..a', {}, '..a')
        for (let s of ['.', '..', '...', ' ', '  .  ', '. . .']) {
            eq(s, {}, 'unknown')
        }
        //全形空格與不換行空格不屬尾端之去除對象
        eq('x\u{3000}', {}, 'x\u{3000}')
        eq('x\u{a0}', {}, 'x\u{a0}')
    })

    it(`列5: 空字串回def`, function() {
        eq('', {}, 'unknown')
        eq('', { def: 'noname' }, 'noname')
        eq('', undefined, 'unknown')
        assert.strict.deepStrictEqual(sanitizeFileName(''), 'unknown')
    })

    it(`列6: 保留裝置名前加'_'(大小寫不分、加副檔名、主檔名尾端帶空格)`, function() {
        eq('CON', {}, '_CON')
        eq('NUL .txt', {}, '_NUL .txt')
        eq('con.txt', {}, '_con.txt')
        eq('a/CON', {}, '_CON')
        eq('CON.', {}, '_CON')
        eq('CON ', {}, '_CON')
        for (let d of DEVICES) {
            for (let s of [d, d.toLowerCase(), `${d}.txt`, `${d} .x`, `${d}  `, `${d}.a.b`]) {
                let exp = '_' + s.replace(/[. ]+$/, '')
                assert.strict.deepStrictEqual([s, sanitizeFileName(s)], [s, exp])
            }
        }
        //非裝置名不加
        for (let s of ['CONX', 'COM10', 'LPT', 'console', 'nul_', '_CON', 'x.CON', ' CON', 'CON-1', 'CONIN', 'CONOUT', 'COM\u{2074}']) {
            eq(s, {}, s)
        }
    })

    it(`列7: 未給maxLength不截斷`, function() {
        let s = 'a'.repeat(300)
        eq(s, {}, s)
        eq(s, { maxLength: null }, s)
        eq(s + '.txt', {}, s + '.txt')
    })

    it(`列7: 截斷之界線與副檔名之保留`, function() {
        eq('abcdefghij.docx', { maxLength: 8 }, 'abc.docx')
        eq('abcdef', { maxLength: 6 }, 'abcdef')
        eq('abcdef', { maxLength: 5 }, 'abcde')
        eq('abcdef', { maxLength: 1 }, 'a')
        eq('abc.txt', { maxLength: 7 }, 'abc.txt')
        eq('abc.txt', { maxLength: 6 }, 'ab.txt')
        eq('abc.txt', { maxLength: 5 }, 'a.txt')
        eq('abc.txt', { maxLength: 4 }, 'abc') //副檔名('.txt', 4)≥maxLength → 直接截為'abc.'再去尾端點
        eq('a.docx', { maxLength: 6 }, 'a.docx')
        eq('a.docx', { maxLength: 5 }, 'a.doc')
        eq('ab.docx', { maxLength: 6 }, 'a.docx')
        eq('a.b.c.txt', { maxLength: 6 }, 'a..txt') //最後一個點起為副檔名
        eq('.gitignore', { maxLength: 4 }, '.git')
        eq('ab cdef', { maxLength: 3 }, 'ab')
        eq('ab.cdefgh', { maxLength: 3 }, 'ab')
        eq('abcdef', { maxLength: 4294967295 }, 'abcdef')
    })

    it(`列7: 截後為空字串者回def(def不經截斷)`, function() {
        eq(' . .a', { maxLength: 2 }, 'unknown')
        eq(' . .a', { maxLength: 2, def: 'fallback' }, 'fallback')
        eq('', { maxLength: 2 }, 'unknown')
        eq(null, { maxLength: 1, def: 'longdef' }, 'longdef')
    })

    it(`列6、列7: 截後成為裝置名者再加'_'並再截, 碼位數不超過maxLength`, function() {
        eq('CONSOLE.txt', { maxLength: 7 }, '_CO.txt')
        eq('CONsole', { maxLength: 3 }, '_CO')
        eq('console', { maxLength: 3 }, '_co')
        eq('CON. xyz', { maxLength: 4 }, '_CON')
        eq('CON  abc', { maxLength: 5 }, '_CON')
        eq('CON', { maxLength: 3 }, '_CO') //列6先加'_'(4字)再截
        eq('CON', { maxLength: 4 }, '_CON')
        eq('CON', { maxLength: 1 }, '_')
        eq('COM1.log', { maxLength: 6 }, '_C.log')
        eq('auxiliary', { maxLength: 3 }, '_au')
    })

    it(`列7: 以碼位計, 不拆代理對; 組合字元可能被拆開`, function() {
        eq('\u{1F600}\u{1F600}\u{1F600}.txt', { maxLength: 6 }, '\u{1F600}\u{1F600}.txt')
        eq('a\u{1F600}\u{1F600}', { maxLength: 2 }, 'a\u{1F600}')
        eq('\u{1F600}\u{1F600}', { maxLength: 1 }, '\u{1F600}')
        eq('\u{1F600}\u{1F600}', { maxLength: 2 }, '\u{1F600}\u{1F600}') //碼位2(UTF-16為4)不超過
        eq('a.\u{1F600}\u{1F600}', { maxLength: 3 }, 'a.\u{1F600}') //副檔名3碼位≥3 → 直接截
        eq('e\u{301}x', { maxLength: 1 }, 'e')
    })

    it(`opt.maxLength: 正整數與數字字串才截, 其餘視為未給`, function() {
        eq('abcdef', { maxLength: 3 }, 'abc')
        eq('abcdef', { maxLength: '3' }, 'abc')
        eq('abcdef', { maxLength: ' 3 ' }, 'abc')
        for (let n of [0, -1, -0, 1.5, '1.5', '0', NaN, Infinity, '0x3', 'abc', '', ' ', null, undefined, new Number(3), new String('3'), [3], {}, true, 4294967296, 2 ** 53, 3n, Symbol('3'), () => 3]) {
            let r
            assert.strict.doesNotThrow(() => {
                r = sanitizeFileName('abcdef', { maxLength: n })
            }, String(typeof n))
            assert.strict.deepStrictEqual([String(typeof n), r], [String(typeof n), 'abcdef'])
        }
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, sanitizeFileName('abcdef', { maxLength: h.value })], [h.name, 'abcdef'])
        }
    })

    it(`opt.def: 符合不變式之原始字串才採用, 否則'unknown'`, function() {
        for (let d of ['noname', '_', '..a', '.x', ' x', '中文', 'a'.repeat(300)]) {
            assert.strict.deepStrictEqual(sanitizeFileName('', { def: d }), d)
        }
        //空字串採用: 沒有可用之名稱時回空字串(各種無可用名稱之情形), 有可用之名稱時不影響
        for (let v of ['', '/', '..', './..', '...', ' ', null, 123, undefined]) {
            assert.strict.deepStrictEqual([String(v), sanitizeFileName(v, { def: '' })], [String(v), ''])
        }
        eq(' . .a', { maxLength: 2, def: '' }, '')
        eq('CON', { def: '' }, '_CON')
        for (let d of ['a/b', 'a\\b', 'CON', 'nul.txt', 'x.', 'x ', '.', '..', 'a:b', 'a*', 'a\u{0}', 'a\tb', 'a\u{7f}b', '\u{7f}', 1, 0, true, null, undefined, {}, [], ['x'], new String('x'), () => 'x', Symbol('x'), 1n]) {
            assert.strict.deepStrictEqual([String(typeof d), sanitizeFileName('', { def: d })], [String(typeof d), 'unknown'])
        }
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, sanitizeFileName('', { def: h.value })], [h.name, 'unknown'])
        }
        //name有效時def不影響
        eq('a', { def: 'zzz' }, 'a')
    })

    it(`opt本身非一般物件、不可讀或鍵為拋錯之存取器: 視為未給, 不拋錯`, function() {
        let opts = [undefined, null, 1, 'abc', true, [], () => 1, new Map([['def', 'm']]), new (class A {
            constructor() {
                this.def = 'c'
                this.maxLength = 1
            }
        })(), revoked({}), withGetter({}, 'def'), withGetter({}, 'maxLength'), withGetter(withGetter({}, 'def'), 'maxLength')]
        for (let [i, opt] of opts.entries()) {
            let r = []
            assert.strict.doesNotThrow(() => {
                r = [sanitizeFileName('abc.txt', opt), sanitizeFileName('', opt)]
            }, String(i))
            assert.strict.deepStrictEqual([i, r], [i, ['abc.txt', 'unknown']])
        }
        for (let h of hostileValues()) {
            assert.strict.doesNotThrow(() => sanitizeFileName('abc', h.value), h.name)
        }
        //一鍵拋錯不影響另一鍵
        eq('abcdef', withGetter({ maxLength: 2 }, 'def'), 'ab')
        assert.strict.deepStrictEqual(sanitizeFileName('', withGetter({ def: 'd' }, 'maxLength')), 'd')
        //只讀自有屬性
        assert.strict.deepStrictEqual(sanitizeFileName('', Object.create({ def: 'inherited' })), 'unknown')
    })

    it(`opt.debug: 無效之值警告而不回顯值`, function() {
        getOptReader.resetWarned()
        let msgs = []
        sanitizeFileName('abc', { def: 'se/cret', maxLength: 'zzz-secret', debug: true, funLog: (m) => msgs.push(m) })
        assert.strict.deepStrictEqual(msgs, [
            '[wsemi sanitizeFileName] invalid opt.def: must be a file name, using default \'unknown\'',
            '[wsemi sanitizeFileName] invalid opt.maxLength: must be a positive integer, using default null',
        ])
        getOptReader.resetWarned()
    })

    it(`opt.maxLength超過計數類上限4294967295者視為未給並警告`, function() {
        getOptReader.resetWarned()
        let msgs = []
        let r = sanitizeFileName('abc', { maxLength: 4294967296, debug: true, funLog: (m) => msgs.push(m) })
        assert.strict.deepStrictEqual([r, msgs], ['abc', ['[wsemi sanitizeFileName] invalid opt.maxLength: must be a positive integer, using default null']])
        getOptReader.resetWarned()
    })

    it(`opt之鍵於入口依序各讀一次(def、maxLength), 先於debug`, function() {
        let reads = []
        let opt = {
            get def() {
                reads.push('def')
                return 'd'
            },
            get maxLength() {
                reads.push('maxLength')
                return 3
            },
            get debug() {
                reads.push('debug')
                return false
            },
        }
        assert.strict.deepStrictEqual(sanitizeFileName('abcdef', opt), 'abc')
        assert.strict.deepStrictEqual(reads, ['def', 'maxLength', 'debug'])
    })

    it(`opt.def之驗證固定套Windows之嚴格規則, 不依執行平台`, function() {
        let d = Object.getOwnPropertyDescriptor(process, 'platform')
        Object.defineProperty(process, 'platform', { ...d, value: 'linux' })
        try {
            assert.strict.deepStrictEqual(isFileName('a:b'), true) //前提: 未指定platform時依執行平台
            assert.strict.deepStrictEqual(sanitizeFileName('', { def: 'a:b' }), 'unknown')
        }
        finally {
            Object.defineProperty(process, 'platform', d)
        }
    })

    it(`不變式: 固定種子之4000個字串(含分隔字元、保留字元、控制字元、尾端點與空格、裝置名、代理對)`, function() {
        let seed = 20261208
        let rnd = (n) => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return Math.floor(seed / 65536) % n
        }
        let atoms = ['a', 'b', 'x1', ' ', ' ', '.', '.', '..', '/', '\\', '<', '>', ':', '"', '|', '?', '*', '\u{0}', '\u{1}', '\t', '\n', '\u{1f}', '\u{7f}', '\u{1F600}', '\u{20BB7}', '\u{d800}', '\u{dc00}', '中', '-', '_', '$', '.txt', '.docx', '\u{3000}', 'e\u{301}']
        let devs = [...DEVICES, 'con', 'Nul', 'cOnIn$']
        let stat = { total: 0, empty: 0, def: 0, dev: 0, cut: 0, surrogate: 0, lone: 0 }
        let loneSurrogate = (s) => Array.from(s).some((c) => c.length === 1 && c >= '\u{d800}' && c <= '\u{dfff}')
        for (let t = 0; t < 4000; t++) {
            let s = ''
            if (rnd(4) === 0) {
                s += devs[rnd(devs.length)]
            }
            let n = rnd(9)
            for (let i = 0; i < n; i++) {
                s += atoms[rnd(atoms.length)]
            }
            if (rnd(5) === 0) {
                s += devs[rnd(devs.length)]
            }
            if (rnd(4) === 0) {
                s += ['.', ' ', '. ', ' .'][rnd(4)]
            }
            let opt = {}
            if (rnd(2) === 0) {
                opt.maxLength = 1 + rnd(12)
            }
            if (rnd(4) === 0) {
                opt.def = ['d', 'fb.txt', 'CON', 'a/b', ''][rnd(5)]
            }
            let def = opt.def === 'd' || opt.def === 'fb.txt' || opt.def === '' ? opt.def : 'unknown'
            let r = sanitizeFileName(s, opt)
            let ctx = `${t} ${JSON.stringify(s)} ${JSON.stringify(opt)} → ${JSON.stringify(r)}`
            if (opt.def === '' && r === '') {
                //沒有可用之名稱: 換一個def即得該def
                assert.strict.deepStrictEqual([ctx, sanitizeFileName(s, { ...opt, def: 'zz-def' })], [ctx, 'zz-def'])
                stat.empty++
                continue
            }
            assert.strict.ok(typeof r === 'string' && r !== '', ctx)
            assert.strict.ok(isFileName(r, STRICT) && !r.includes('\u{7f}'), ctx)
            if (opt.maxLength !== undefined && r !== def) {
                assert.strict.ok(Array.from(r).length <= opt.maxLength, ctx)
            }
            assert.strict.ok(!loneSurrogate(r), ctx)
            stat.lone += loneSurrogate(s) ? 1 : 0
            //再清洗一次不改變(已是可用之檔名)
            assert.strict.deepStrictEqual([ctx, sanitizeFileName(r)], [ctx, r])
            //統計: 語料確有走到各分支
            stat.total++
            stat.def += r === def ? 1 : 0
            stat.dev += r.startsWith('_') && !s.includes('_') ? 1 : 0
            stat.cut += opt.maxLength !== undefined && Array.from(r).length === opt.maxLength ? 1 : 0
            stat.surrogate += r.includes('\u{1F600}') || r.includes('\u{20BB7}') ? 1 : 0
        }
        assert.strict.deepStrictEqual(stat.total + stat.empty, 4000)
        assert.strict.ok(stat.empty >= 5 && stat.def >= 100 && stat.dev >= 100 && stat.cut >= 300 && stat.surrogate >= 300 && stat.lone >= 300, JSON.stringify(stat))
    })

    it(`長輸入(大量空格後接其他字元)為線性時間`, function() {
        this.timeout(20000) //平方時間之寫法需數分鐘, 線性者數十毫秒
        let s = ' '.repeat(600000) + 'a'
        assert.strict.deepStrictEqual(sanitizeFileName(s).length, 600001)
        assert.strict.deepStrictEqual(sanitizeFileName(s, { maxLength: 5 }), 'unknown')
        assert.strict.deepStrictEqual(sanitizeFileName('a' + ' .'.repeat(300000)), 'a')
        assert.strict.deepStrictEqual(sanitizeFileName('a' + '/'.repeat(600000)), 'a') //略過大量空段
        assert.strict.deepStrictEqual(sanitizeFileName('a' + '\\..'.repeat(200000)), 'a')
    })

})
