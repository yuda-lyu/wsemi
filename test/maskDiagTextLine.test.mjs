import assert from 'assert'
import maskDiagText from '../src/maskDiagText.mjs'
import maskDiagCtrl from '../src/maskDiagCtrl.mjs'
import strTruncate from '../src/strTruncate.mjs'
import cstr from '../src/cstr.mjs'
import * as kit from '../src/_diagKit.mjs'


//maskDiagText之opt.maxInput、opt.oneline、opt.maxLen(排程第1161項③、第1184項①, 規則見sgud/rule/rulebook_diag_ext.md之R-DIAG-01規則26)
//次序固定: maxInput → 壓空白 → 控制字元 → 遮罩 → trim → maxLen; 三鍵皆未生效時輸出與未加此三鍵前逐位相同(走原maskStr)


//rnd, 決定性亂數(mulberry32)
let mkRnd = (seed) => {
    let a = seed | 0
    return () => {
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

//ref, 不經opt之既有路徑(maskStr)之輸出, 供「三鍵皆未生效」之逐位比對
let ref = (s, secrets, opt) => {
    let ctx = kit.getCtx(kit.pickList(secrets, 'detail'), opt, kit.optMode(opt), kit.ownData(opt, 'credPatterns') !== false)
    return kit.maskStr(s, ctx)
}

//fmtOld, 使用端既有之整理外來字串寫法(先壓空白、遮控制字元、遮憑證、trim、截長; 凍結之對照用副本)
let fmtOld = (state) => {
    let s = ''
    try {
        s = cstr(state).slice(0, 2000)
        s = s.replace(/\s+/g, ' ')
        s = maskDiagCtrl(s)
        s = maskDiagText(s, [])
        s = s.trim()
        s = strTruncate(s, 200, { byCodePoint: true })
    }
    catch (err) {
        s = ''
    }
    return s
}
let fmtNew = (v) => maskDiagText(cstr(v), [], { oneline: true, maxLen: 200, maxInput: 2000 })

//normOld, oneline之正規化之獨立寫法(壓連續\s為一個空白, 再以maskDiagCtrl換控制字元)
let normOld = (s) => maskDiagCtrl(s.replace(/\s+/g, ' '))

//corpus, 含各種空白、控制字元、代理對、憑證樣式之片段
let FRAGS = ['a', 'b', 'xyz', ' ', '  ', '\n', '\t', '\r\n', '\u000b', '\f', '\u{a0}', '\u{2028}', '\u{2029}', '\u{3000}', '\u{feff}', '😀', '\u{202e}', '\u{2066}', '\u{200b}', '\u0001', '\u007f', '\u0085', 'password=', 'token=', 'Bearer ', 'https://u:pw@h/', 'abc123', '中', '\ud83d', '\ude00', ': ', '"', '\'', '[', ']', 'secret: ', '{"password":"x9"}', 'api-key=k1 ']
let gen = (rnd, n) => {
    let s = ''
    while (s.length < n) {
        s += FRAGS[Math.floor(rnd() * FRAGS.length)]
    }
    return s
}


describe(`maskDiagText opt.maxInput/oneline/maxLen`, function() {

    describe(`three keys absent or invalid: output equals the unchanged maskStr path`, function() {

        let optsAbsent = [
            undefined, null, {}, { patterns: [] }, { credPatterns: false },
            { maxInput: undefined }, { maxInput: null }, { maxInput: 0 }, { maxInput: -1 }, { maxInput: 1.5 }, { maxInput: '1.5' }, { maxInput: 'abc' }, { maxInput: '' }, { maxInput: NaN }, { maxInput: Infinity }, { maxInput: [] }, { maxInput: {} }, { maxInput: true },
            { oneline: false }, { oneline: 'true' }, { oneline: 1 }, { oneline: null }, { oneline: {} },
            { maxLen: 0 }, { maxLen: -3 }, { maxLen: 2.5 }, { maxLen: 'x' }, { maxLen: NaN }, { maxLen: Infinity }, { maxLen: false }, { maxLen: [] },
            { maxInput: 20000 }, { maxInput: '20000' }, { maxInput: ' 20000 ' }, //預設值明給而未搭配另二鍵: 同未給
            Object.create({ oneline: true, maxLen: 3, maxInput: 5 }), //繼承之鍵不讀
        ]

        let corpus = () => {
            let rnd = mkRnd(2026)
            let rows = []
            for (let n of [0, 1, 10, 80, 500, 3000, 19990, 20000, 20001, 20050, 21500, 40000]) {
                rows.push(gen(rnd, n).slice(0, n))
            }
            rows.push(`${'x'.repeat(19999)}😀tail`, `${'x'.repeat(19998)}😀tail`, `${'x'.repeat(19990)} password=abcdefghijkl tail${'y'.repeat(100)}`, `${' '.repeat(19990)}\n\n\n https://u:pw@h/x ${'z'.repeat(50)}`)
            return rows
        }

        it(`should be bit-identical to maskStr for absent, invalid and default-valued keys`, function() {
            //規則26: 三鍵皆未生效(未給、無效、maxInput恰為預設值而未搭配另二鍵)時輸出與原路徑逐位相同
            let secrets = [['abcdefghijkl', 'pw 1\n2'], []]
            let n = 0
            for (let s of corpus()) {
                for (let sec of secrets) {
                    for (let opt of optsAbsent) {
                        assert.strict.deepStrictEqual(maskDiagText(s, sec, opt), ref(s, sec, opt), `len=${s.length} opt=${JSON.stringify(opt)}`)
                        n++
                    }
                }
            }
            assert.ok(n > 1000, `cases: ${n}`)
        })

        it(`should not read inherited, accessor or Proxy-trapped keys (own data properties only)`, function() {
            let hits = 0
            let o = {}
            Object.defineProperty(o, 'oneline', {
                get() {
                    hits++; return true
                },
                enumerable: true
            })
            Object.defineProperty(o, 'maxLen', {
                get() {
                    hits++; return 2
                },
                enumerable: true
            })
            Object.defineProperty(o, 'maxInput', {
                get() {
                    hits++; return 3
                },
                enumerable: true
            })
            assert.strict.deepStrictEqual(maskDiagText('a  b\nc', [], o), 'a  b\nc')
            let p = new Proxy({ oneline: true }, {
                get() {
                    hits++; return true
                },
                getOwnPropertyDescriptor() {
                    hits++; return undefined
                }
            })
            assert.strict.deepStrictEqual(typeof maskDiagText('a  b\nc', [], p), 'string')
            let r = Proxy.revocable({}, {})
            r.revoke()
            assert.strict.deepStrictEqual(typeof maskDiagText('a  b\nc', [], r.proxy), 'string')
            assert.strict.deepStrictEqual(hits, 0, 'getter and trap must not run')
        })

        it(`should keep the maskLine route equal to maskStr when no key changes anything`, function() {
            //maskLine以cap=20000、無oneline、無maxLen呼叫時與maskStr逐位相同(新路徑之預設與舊路徑一致)
            let ctx = kit.getCtx(kit.pickList(['abcdefghijkl', 'k\nz'], 'detail'), undefined, 'detail', true)
            for (let s of corpus()) {
                assert.strict.deepStrictEqual(kit.maskLine(s, ctx, { cap: 20000, oneline: false, maxLen: 0 }), kit.maskStr(s, ctx), `len=${s.length}`)
            }
        })

    })

    describe(`opt.maxInput`, function() {

        it(`should cap the unmasked input at maxInput UTF-16 units (default 20000) and mark the cut with …(len=n)`, function() {
            //規則26: maxInput為遮罩前之輸入長度上限(碼元), 截去原文者接…(len=原長)
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: 4 }), 'abcd…(len=10)')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: 10 }), 'abcdefghij')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: 11 }), 'abcdefghij')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: '4' }), 'abcd…(len=10)')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: ' 4 ' }), 'abcd…(len=10)')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: 4, maxLen: 3 }), 'abc...') //給maxLen者不接(len=): 提示為maxLen之...
            assert.strict.deepStrictEqual(maskDiagText('x'.repeat(30000), [], { oneline: true }), `${'x'.repeat(20000)}…(len=30000)`) //預設20000
        })

        it(`should allow a cap larger than 20000 for long single-line logs (JSONL, 25000 chars)`, function() {
            //使用端需求: 單行JSONL長於20000字元者, 憑證位於20000之後仍須被遮並輸出
            let line = `{"ts":1,"msg":"${'m'.repeat(21000)}","password":"hunter22","tail":"${'t'.repeat(3000)}"}`
            let r0 = maskDiagText(line, [])
            assert.strict.deepStrictEqual(r0.endsWith(`…(len=${line.length})`) && !r0.includes('hunter22') && !r0.includes('"password"'), true) //預設只輸出前20000, 憑證位置在其後
            let r1 = maskDiagText(line, [], { maxInput: 30000 })
            assert.strict.deepStrictEqual(r1, `{"ts":1,"msg":"${'m'.repeat(21000)}","password":"***","tail":"${'t'.repeat(3000)}"}`)
        })

        it(`should treat a value above the upper limit as unspecified (default 20000, not clamped) and fall back to 20000 for invalid values`, function() {
            //規則26(ws1215c第8項a改): 上限INPUT_MAX(2000000)以內(含)照用, 超過者視為未給(用預設20000), 不夾至上限(夾至上限會使使用端寫錯數量級時悄悄輸出兩百萬字元); 無效值(0、負、小數、非數字字串、非數字)用預設20000
            assert.strict.deepStrictEqual(kit.INPUT_MAX, 2000000)
            let big = 'x'.repeat(2000100)
            let dflt = `${'x'.repeat(20000)}…(len=2000100)`
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: 99999999999 }), dflt)
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: '99999999999' }), dflt)
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: 2000001 }), dflt) //恰超過上限1
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: Number.MAX_SAFE_INTEGER }), dflt)
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: 2000001, oneline: true }), dflt) //oneline路徑同
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: 2000001, maxLen: 30000 }), 'x'.repeat(20000)) //maxLen有效者不接…(len=), 輸入仍只取預設之20000(不足30000故不截)
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: 2000000 }), `${'x'.repeat(2000000)}…(len=2000100)`) //恰等於上限者照用
            assert.strict.deepStrictEqual(maskDiagText(big, [], { maxInput: '2000000' }), `${'x'.repeat(2000000)}…(len=2000100)`)
            let mid = 'x'.repeat(25000)
            //'1e4'、'+5'於1215d(外審F12)起為十進位寫法之精確整數而有效(與其他計數同, K7), 不再列於無效值; 其有效之案見F12案
            for (let bad of [0, -5, 1.5, '1.5', 'abc', '', NaN, Infinity, true, [], {}, null, undefined, '0x10', '1e400', '4 4']) {
                assert.strict.deepStrictEqual(maskDiagText(mid, [], { maxInput: bad, maxLen: 100000 }), 'x'.repeat(20000), String(bad)) //maxLen有效者不接…(len=)
                assert.strict.deepStrictEqual(maskDiagText(mid, [], { maxInput: bad, oneline: true }), `${'x'.repeat(20000)}…(len=25000)`, String(bad))
            }
        })

        it(`should not split a surrogate pair at the cut and should mask a secret crossing the cut`, function() {
            //規則26(同maskStr): 截點不切開代理對; 跨截點之秘密與網址帳密於截點前之部分亦遮
            assert.strict.deepStrictEqual(maskDiagText('ab😀cd', [], { maxInput: 3 }), 'ab…(len=6)')
            assert.strict.deepStrictEqual(maskDiagText('ab😀cd', [], { maxInput: 4 }), 'ab😀…(len=6)')
            assert.strict.deepStrictEqual(maskDiagText('xxabcdefghij yy', ['abcdefghij'], { maxInput: 6 }), 'xx***…(len=15)')
            assert.strict.deepStrictEqual(maskDiagText('x https://u:pw@h/p y', [], { maxInput: 12 }), 'x https://***…(len=20)')
            assert.strict.deepStrictEqual(maskDiagText('x https://u:pw@h/p y', [], { maxInput: 12, oneline: true }), 'x https://***…(len=20)')
            assert.strict.deepStrictEqual(maskDiagText('x https://u:pw@h/p y', [], { maxInput: 9 }), 'x https:/…(len=20)') //帳密段整個在截點之後: 截點前之原文照輸出
        })

        it(`should keep a lone surrogate of the input at the cut: only a pair split by the cut is dropped (R-STR-CUT-01)`, function() {
            //R-STR-CUT-01規則2: 輸入本來就有之孤立代理碼元照留; 切點落在一對中間者該對整個不取(少1碼元)
            let cases = [
                ['a\ud83dbc', 2, 'a\ud83d…(len=4)'], //截點前為孤立高位, 其後為一般字元
                ['a\ud83d\ud83d\ude00', 2, 'a\ud83d…(len=4)'], //截點前為孤立高位, 其後為另一對之高位: 切點不在一對中間
                ['a\ud83d\ud83d\ude00', 3, 'a\ud83d…(len=4)'], //切點在其後那一對中間: 只少取那一對, 其前之孤立高位照留
                ['a\ude00bc', 2, 'a\ude00…(len=4)'], //截點前為孤立低位
                ['ab\ude00c', 2, 'ab…(len=4)'], //截點後為孤立低位而其前為一般字元
                ['\ud83dbc', 1, '\ud83d…(len=3)'], //只取1碼元
                ['a\ud83d\ude00b', 2, 'a…(len=4)'], //對照: 成對者整對不取
                ['a\ud83d\ude00b', 3, 'a\ud83d\ude00…(len=4)'], //對照: 切點恰在一對之後
            ]
            for (let [s, n, want] of cases) {
                for (let oneline of [false, true]) { //不單行化與單行化為兩條程式路徑(maskStr、maskLine)
                    assert.strict.deepStrictEqual(maskDiagText(s, [], { maxInput: n, oneline }), want, `${JSON.stringify(s)} n=${n} oneline=${oneline}`)
                }
            }
        })

        it(`should still mask a secret crossing the cut when the code unit before the cut is a lone surrogate of the secret (nothing of the secret is shown)`, function() {
            //規則26: 跨截點之秘密於截點前之部分亦遮; 照留孤立代理碼元不得使秘密之一段露出
            let cases = [
                ['xx\ud83dsecret9 y', '\ud83dsecret9', 3, 'xx***…(len=12)'], //秘密以孤立高位起首, 截點恰在其後
                ['xx\ud83dsecret9 y', '\ud83dsecret9', 5, 'xx***…(len=12)'],
                ['xxsec\ud83dret9 y', 'sec\ud83dret9', 6, 'xx***…(len=12)'], //孤立高位在秘密中間, 截點恰在其後
                ['xxsecret9\ud83d y', 'secret9\ud83d', 10, 'xx***…(len=12)'], //孤立高位為秘密之末碼元
            ]
            for (let [s, sec, n, want] of cases) {
                for (let oneline of [false, true]) {
                    assert.strict.deepStrictEqual(maskDiagText(s, [sec], { maxInput: n, oneline }), want, `${JSON.stringify(s)} n=${n} oneline=${oneline}`)
                }
            }
        })

    })

    describe(`opt.oneline`, function() {

        it(`should collapse whitespace runs, replace control and format characters, and trim`, function() {
            //規則26: 連續\s壓成一個空白, 再以maskDiagCtrl之同一實作換Cc/Cf/Zl/Zp為?, 最後trim
            assert.strict.deepStrictEqual(maskDiagText('  a \n\n b\t\tc\r\nd  ', [], { oneline: true }), 'a b c d')
            assert.strict.deepStrictEqual(maskDiagText('a\u000b\f\u{a0}\u{2028}\u{2029}\u{3000}\u{feff}b', [], { oneline: true }), 'a b') //皆屬\s: 成空白而非?
            assert.strict.deepStrictEqual(maskDiagText('a\u0001b\u007fc\u0085d\u{202e}e\u{200b}f\u{2066}g', [], { oneline: true }), 'a?b?c?d?e?f?g') //非\s之Cc、Cf: 成?
            assert.strict.deepStrictEqual(maskDiagText('\n\n', [], { oneline: true }), '')
            assert.strict.deepStrictEqual(maskDiagText('', [], { oneline: true }), '')
            assert.strict.deepStrictEqual(maskDiagText('a  b\nc', [], { oneline: false }), 'a  b\nc') //未開不變
            assert.strict.deepStrictEqual(maskDiagText('line1\nline2', [], { maxLen: 50 }), 'line1\nline2') //只給maxLen不壓空白、不trim
        })

        it(`should equal normalize-then-mask for random text without secrets (order: collapse → control → mask → trim)`, function() {
            //規則26次序: 先正規化再遮罩; 對照獨立寫法
            let rnd = mkRnd(77)
            for (let k = 0; k < 600; k++) {
                let s = gen(rnd, [5, 40, 300, 1500][k % 4])
                let exp = maskDiagText(normOld(s), []).trim()
                assert.strict.deepStrictEqual(maskDiagText(s, [], { oneline: true }), exp, JSON.stringify(s))
            }
        })

        it(`should never emit whitespace runs, non-space whitespace, control characters, or edge spaces (invariant)`, function() {
            //規則26: 輸出不含連續空白、\n等其他空白字元、Cc/Cf/Zl/Zp、首尾空白; 含已知秘密、標籤、樣式、截長之各組合
            let rnd = mkRnd(9)
            let sec = ['pw  with\nspace', { value: 'tokenvalue1', label: '<s>' }, { value: 'v2', label: '<a  b>' }, 'q\u0001r']
            let bad = /[^\S ]| {2}|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|^ | $/u
            for (let k = 0; k < 800; k++) {
                let s = gen(rnd, [20, 200, 1000, 3000][k % 4]) + (k % 5 === 0 ? ' pw  with\nspace tokenvalue1 v2 q\u0001r' : '')
                for (let o of [{ oneline: true }, { oneline: true, maxLen: 50 }, { oneline: true, maxInput: 100 }, { oneline: true, maxInput: 300, maxLen: 120 }]) {
                    let r = maskDiagText(s, sec, o)
                    assert.ok(!bad.test(r), `${JSON.stringify(o)} ${JSON.stringify(r)}`)
                }
            }
        })

    })

    describe(`opt.maxLen`, function() {

        it(`should truncate after masking and trimming by code point and append ... (same as strTruncate byCodePoint)`, function() {
            //規則26: 遮罩、trim之後以code point截斷並接...(同strTruncate之byCodePoint, 重用同一實作之code point切分)
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxLen: 4 }), 'abcd...')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxLen: 10 }), 'abcdefghij')
            assert.strict.deepStrictEqual(maskDiagText('a𝌆b𝌆c', [], { maxLen: 2 }), 'a𝌆...') //不切開代理對
            assert.strict.deepStrictEqual(maskDiagText('a𝌆b𝌆c', [], { maxLen: 5 }), 'a𝌆b𝌆c') //code point數未超過者原樣(碼元數8超過5)
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxLen: '4' }), 'abcd...')
            assert.strict.deepStrictEqual(maskDiagText('pw=abcdefghij token=abcdefghij', ['abcdefghij'], { maxLen: 8 }), 'pw=*** t...')
            let rnd = mkRnd(5)
            for (let k = 0; k < 500; k++) {
                let s = gen(rnd, [3, 30, 200][k % 3])
                for (let n of [1, 2, 7, 40, 100]) {
                    let base = maskDiagText(s, [])
                    assert.strict.deepStrictEqual(maskDiagText(s, [], { maxLen: n }), strTruncate(base, n, { byCodePoint: true }), `${n} ${JSON.stringify(s)}`)
                    let one = maskDiagText(s, [], { oneline: true })
                    assert.strict.deepStrictEqual(maskDiagText(s, [], { oneline: true, maxLen: n }), strTruncate(one, n, { byCodePoint: true }), `${n} ${JSON.stringify(s)}`)
                }
            }
        })

        it(`should count the masked output (***) toward maxLen, never the original secret`, function() {
            //規則26: 先遮罩後截斷: 截斷不會把秘密之一部分帶出, 遮罩字樣計入長度
            assert.strict.deepStrictEqual(maskDiagText('abcdefghijklmnop XYZ', ['abcdefghijklmnop'], { maxLen: 5 }), '*** X...')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghijklmnop', ['abcdefghijklmnop'], { maxLen: 2 }), '**...')
        })

        it(`should treat invalid values as absent (no truncation)`, function() {
            let s = 'abcdefghij'
            //'1e1'、'+3'於1215d(外審F12)起為十進位寫法之精確整數而有效(不再列於無效值; 其有效之案見F12案)
            for (let bad of [0, -1, 2.5, '2.5', 'x', '', NaN, Infinity, true, false, null, undefined, [], {}, '0x2', '1e400', '3 3']) {
                assert.strict.deepStrictEqual(maskDiagText(s, [], { maxLen: bad }), s, String(bad))
            }
        })

    })

    describe(`secrets containing whitespace, newlines or control characters must not leak under oneline`, function() {

        it(`should mask a secret that has a newline, CRLF, tabs, runs of spaces or other whitespace wherever it appears`, function() {
            //規則26: 已知秘密與標籤以同一函數正規化: 含空白連續、換行、控制字元之秘密於壓空白、換控制字元後之文字內仍被遮(不先壓後比、不漏)
            let cases = [
                ['x line1\nline2 y', 'line1\nline2'], //文字與秘密同一寫法
                ['x line1\r\n   line2 y', 'line1\nline2'], //文字之空白寫法與秘密不同
                ['x line1 line2 y', 'line1\nline2'], //文字已是單一空白
                ['x line1\t\tline2 y', 'line1  line2'],
                ['x line1\u{a0}line2 y', 'line1\nline2'],
                ['x line1\u{2028}line2 y', 'line1\r\nline2'],
                ['x pa\u0001ss y', 'pa\u0001ss'], //控制字元: 文字內成?, 秘密同
                ['x pa\u{200b}ss y', 'pa\u{200b}ss'], //格式字元
                ['x pa?ss y', 'pa\u0001ss'], //文字之?與秘密之控制字元正規化後相同(多遮不少遮)
                ['x  \n line1 \n line2 \n  y', 'line1 \n line2'], //秘密含首尾外之空白連續
            ]
            for (let [text, sec] of cases) {
                let r = maskDiagText(text, [sec], { oneline: true })
                assert.ok(r.includes('***'), `${JSON.stringify(text)} → ${JSON.stringify(r)}`)
                // eslint-disable-next-line no-control-regex
                assert.ok(!/line1|line2|pa\u0001ss|pa\?ss|pass/.test(r.replace(/\*\*\*/g, '')), `${JSON.stringify(text)} → ${JSON.stringify(r)}`)
            }
            assert.strict.deepStrictEqual(maskDiagText('x line1\n\n  line2 y', ['line1\nline2'], { oneline: true }), 'x *** y')
        })

        it(`should mask JSON-escaped forms (1 and 2 layers) of a whitespace secret under oneline`, function() {
            //規則26: JSON跳脫形(含兩層)由原秘密產生後再正規化: 其反斜線字樣不含空白, 文字內之跳脫形照遮
            let sec = 'line1\nline2\ttab'
            let j1 = JSON.stringify(sec).slice(1, -1)
            let j2 = JSON.stringify(j1).slice(1, -1)
            for (let t of [j1, j2]) {
                let r = maskDiagText(`{"k":"${t}"}\n`, [sec], { oneline: true })
                assert.strict.deepStrictEqual(r, '{"k":"***"}', t)
            }
            //不開oneline之既有行為不變
            assert.strict.deepStrictEqual(maskDiagText(`{"k":"${j1}"}`, [sec]), '{"k":"***"}')
            assert.strict.deepStrictEqual(maskDiagText('a line1\nline2\ttab b', [sec]), 'a *** b')
        })

        it(`should mask a whitespace secret with a label and use the label only when the label survives normalization`, function() {
            //規則26: 帶標籤之秘密亦正規化; 標籤須經正規化而不變(含連續空白、其他空白或格式字元者以***代, 使輸出不帶回連續空白)
            let sec = [{ value: 'tok\nen 123', label: '<session>' }]
            assert.strict.deepStrictEqual(maskDiagText('GET /a?s=tok\nen 123 end', sec, { oneline: true }), 'GET /a?s=<session> end')
            assert.strict.deepStrictEqual(maskDiagText('GET /a?s=tok\nen 123 end', sec), 'GET /a?s=<session> end')
            for (let label of ['<a  b>', '<a\u{a0}b>', '<a\u{200b}b>']) {
                let s2 = [{ value: 'tok\nen 123', label }]
                assert.strict.deepStrictEqual(maskDiagText('GET /a?s=tok\nen 123 end', s2, { oneline: true }), 'GET /a?s=*** end', label)
            }
            assert.strict.deepStrictEqual(maskDiagText('s=abcdef123456', [{ value: 'abcdef123456', label: '<a  b>' }]), 's=<a  b>') //未開oneline: 標籤照原樣
        })

        it(`should skip a known secret that normalizes to whitespace only under oneline (ws1215c item 8b), and leave the other secrets and the non-oneline path unchanged`, function() {
            //規則26(ws1215c第8項b): oneline時, 已知秘密經正規化(連續\s壓成一個空白)後為純空白者略過(否則文字內每個空白皆被遮, 'hello a b'變'hello***a***b'); 不開oneline者不變
            for (let sec of ['\n\n\n', ' ', '  ', '\t', '\r\n', '\u{a0}', '\u{3000}', '\u{2028}', '\u{feff}', ' \n\t ']) {
                assert.strict.deepStrictEqual(maskDiagText('hello a b', [sec], { oneline: true }), 'hello a b', JSON.stringify(sec))
                assert.strict.deepStrictEqual(maskDiagText('hello a\n\n b', [sec], { oneline: true }), 'hello a b', JSON.stringify(sec)) //文字之空白亦壓成單一空白, 但不被當秘密遮
            }
            //同清單之其他秘密照遮(只略過純空白者, 不連帶略過其他項)
            assert.strict.deepStrictEqual(maskDiagText('hello a b tok123', ['\n\n\n', 'tok123'], { oneline: true }), 'hello a b ***')
            assert.strict.deepStrictEqual(maskDiagText('hello a b tok123', ['tok123', '\n\n\n'], { oneline: true }), 'hello a b ***')
            assert.strict.deepStrictEqual(maskDiagText('x line1\nline2 y a b', ['  ', 'line1\nline2'], { oneline: true }), 'x *** y a b')
            //帶標籤之純空白秘密亦略過, 同清單之標籤項照用
            assert.strict.deepStrictEqual(maskDiagText('hello a b tok123', [{ value: '\n\n', label: '<ws>' }, { value: 'tok123', label: '<t>' }], { oneline: true }), 'hello a b <t>')
            //不開oneline: 行為不變(文字內真有該空白者照遮; 文字內無之者無影響)
            assert.strict.deepStrictEqual(maskDiagText('x\n\n\ny', ['\n\n\n']), 'x***y')
            assert.strict.deepStrictEqual(maskDiagText('hello a b', ['\n\n\n']), 'hello a b')
            assert.strict.deepStrictEqual(maskDiagText('x  y', ['  ']), 'x***y')
            //oneline: 同一文字, 純空白秘密不遮(對照上列不開oneline者)
            assert.strict.deepStrictEqual(maskDiagText('x\n\n\ny', ['\n\n\n'], { oneline: true }), 'x y')
            assert.strict.deepStrictEqual(maskDiagText('x  y', ['  '], { oneline: true }), 'x y')
            //純空白秘密之JSON跳脫形(反斜線字樣, 正規化後非純空白)與不開oneline時同, 照遮(只略過「正規化後為純空白」者)
            assert.strict.deepStrictEqual(maskDiagText('x \\n\\n\\n y', ['\n\n\n'], { oneline: true }), maskDiagText('x \\n\\n\\n y', ['\n\n\n']))
            //含空白之非純空白秘密不受影響: 前後之空白與記號, 及控制字元(正規化為?, 非空白)
            assert.strict.deepStrictEqual(maskDiagText('x  tok  y', [' tok '], { oneline: true }), 'x***y') //文字壓成'x tok y', 秘密' tok '含前後空白, 整段(含空白)被遮
            assert.strict.deepStrictEqual(maskDiagText('x a?b y', ['a\u0001b'], { oneline: true }), 'x *** y')
        })

        it(`should treat a list whose secrets all normalize to whitespace like an empty list under oneline (random corpus, with premise check)`, function() {
            //規則26(ws1215c第8項b): 清單全為純空白秘密時, 輸出與空清單逐位相同(各種選項組合); 前提: 語料多數含空白(舊版會逐個空白遮, 與空清單不同)
            let rnd = mkRnd(20261215)
            let opts = [{ oneline: true }, { oneline: true, maxLen: 40 }, { oneline: true, maxInput: 60 }, { oneline: true, maxInput: 80, maxLen: 30 }]
            let list = ['\n\n\n', ' ', '\u{a0}\t', '\r\n  ']
            let withSpace = 0
            for (let i = 0; i < 300; i++) {
                let s = gen(rnd, 20 + Math.floor(rnd() * 120))
                if (/\s/.test(s)) {
                    withSpace++
                }
                for (let o of opts) {
                    assert.strict.deepStrictEqual(maskDiagText(s, list, o), maskDiagText(s, [], o), `${JSON.stringify(s)} ${JSON.stringify(o)}`)
                }
            }
            assert.ok(withSpace >= 250, `premise: most corpus strings should contain whitespace (got ${withSpace})`)
        })

        it(`should keep matcher caches separate for the same frozen list with and without oneline`, function() {
            //規則26: 以清單識別為鍵之比對器快取, 單行化與一般各一份(同一凍結清單先後以兩種呼叫, 結果互不污染)
            let list = Object.freeze(['a\nb'])
            assert.strict.deepStrictEqual(maskDiagText('x a b y', list, { oneline: true }), 'x *** y')
            assert.strict.deepStrictEqual(maskDiagText('x a b y', list), 'x a b y')
            assert.strict.deepStrictEqual(maskDiagText('x a\nb y', list), 'x *** y')
            assert.strict.deepStrictEqual(maskDiagText('x a b y', list, { oneline: true }), 'x *** y')
            let list2 = Object.freeze(['c\nd'])
            assert.strict.deepStrictEqual(maskDiagText('x c d y', list2), 'x c d y')
            assert.strict.deepStrictEqual(maskDiagText('x c d y', list2, { oneline: true }), 'x *** y')
        })

        it(`should not leak any token of a whitespace secret wherever the cut falls (random cuts, joiners and JSON forms)`, function() {
            //規則26(性質測試): 秘密由3個互異記號以隨機空白連接, 文字以另一組隨機空白寫出(含JSON跳脫形), 截點隨機落在秘密之前、之中、之後
            let rnd = mkRnd(31415)
            let joiners = ['\n', '\r\n', '\t', '  ', '\u{a0}', ' \n ', '\u{2028}', ' ']
            let pick = (a) => a[Math.floor(rnd() * a.length)]
            let tokId = 0
            let mkTok = () => `Q${(tokId++).toString(36)}x${Math.floor(rnd() * 1e6).toString(36)}Z`
            let leaks = []
            let n = 0
            for (let k = 0; k < 600; k++) {
                let t1 = mkTok()
                let t2 = mkTok()
                let t3 = mkTok()
                let sec = `${t1}${pick(joiners)}${t2}${pick(joiners)}${t3}`
                let inText = `${t1}${pick(joiners)}${t2}${pick(joiners)}${t3}`
                let esc = k % 3 === 0 ? JSON.stringify(sec).slice(1, -1) : inText
                let pre = ' '.repeat(Math.floor(rnd() * 3) * 40) + 'f'.repeat(Math.floor(rnd() * 120))
                let text = `${pre} ${esc} ${'g'.repeat(Math.floor(rnd() * 80))}`
                let at = pre.length + 1
                for (let cap of [at - 2, at, at + 1, at + Math.floor(esc.length / 2), at + esc.length - 1, at + esc.length, at + esc.length + 40, 100000]) {
                    if (cap < 1) {
                        continue
                    }
                    let r = maskDiagText(text, [sec], { oneline: true, maxInput: cap })
                    n++
                    if ([t1, t2, t3].some((t) => r.includes(t))) {
                        leaks.push({ cap, text: JSON.stringify(text), r })
                    }
                }
            }
            assert.ok(n > 4000, `cases: ${n}`)
            assert.strict.deepStrictEqual(leaks.slice(0, 3), [])
        })

    })

    describe(`window after the cut (whitespace collapse shrinks the text)`, function() {

        it(`should extend the look-ahead window when collapsing whitespace leaves too little text after the cut`, function() {
            //規則26: 截點之後供比對之視窗以正規化後之字數計; 壓空白使之不足時依比例延伸, 使跨越大段空白之秘密於截點前之部分仍被遮
            let text = `${'z'.repeat(46)}AAAA${' '.repeat(3000)}BBBB tail`
            assert.strict.deepStrictEqual(maskDiagText(text, ['AAAA BBBB'], { oneline: true, maxInput: 50 }), `${'z'.repeat(46)}***…(len=${text.length})`)
            //不給oneline: 跨大段空白者非同一秘密(不壓空白), 不遮
            assert.strict.deepStrictEqual(maskDiagText(text, ['AAAA BBBB'], { maxInput: 50 }), `${'z'.repeat(46)}AAAA…(len=${text.length})`)
        })

        it(`should shorten the output (fail-closed) when the look-ahead window cannot be completed within the extension limit`, function() {
            //規則26: 延伸上限(1048576碼元)內仍不足者縮短輸出, 使輸出部分皆有足夠之後文, 不使秘密之前段露出
            let text = `${'z'.repeat(46)}AAAA${' '.repeat(1100000)}BBBB`
            let r = maskDiagText(text, ['AAAA BBBB'], { oneline: true, maxInput: 50 })
            assert.ok(!r.includes('AAAA'), r)
            assert.ok(r.endsWith(`…(len=${text.length})`), r)
            assert.ok(r.length < 50 + 20, r)
        })

        it(`should keep a normal case (cap far from the text end) at the plain look-ahead without extending`, function() {
            //一般輸入(壓空白後仍足夠): 輸出同「先正規化截點前之原文再遮罩」
            let text = `${'a b '.repeat(300)}password=hunter22 ${'c d '.repeat(100)}`
            let r = maskDiagText(text, [], { oneline: true, maxInput: 1210 })
            assert.strict.deepStrictEqual(r, `${'a b '.repeat(300)}password=***…(len=${text.length})`)
        })

        it(`should size the extension window exactly (cap + 1048576 code units): one unit more or less changes how much output is kept`, function() {
            //規則26: 截點之後之視窗(正規化後)不足「最長秘密加1024」而輸入尚有餘者, 改以自輸入開頭起至「截點加1048576碼元」之視窗重算; 仍不足者輸出縮至(視窗正規化後之長度減1024)
            //夾具: 前50碼元(截點)為z; 其後之視窗(1048576碼元)內有512個y, 相鄰之y以空白隔開(壓成一個空白), 最後一個y在視窗之最末碼元
            //  => 視窗正規化後, 截點之後之字數為511*2+1=1023(< 1024): 輸出縮至50+1023-1024=49個z; 視窗多一碼元(空白)則為1024而不縮(50個z), 少一碼元(最末之y被切掉)則為1022而縮至48個z
            let WIN = 1048576
            let mk = (lastAt) => {
                let body = `${'y'}${' '.repeat(2047)}`.repeat(511) //511個y, 間隔2048碼元(第0, 2048, …, 510*2048碼元)
                body += ' '.repeat(lastAt - body.length) + 'y' //最後一個y在視窗內之第lastAt碼元
                return `${'z'.repeat(50)}${body} tail`
            }
            let text = mk(WIN - 1) //最後一個y恰為視窗之最末碼元
            assert.strict.deepStrictEqual(text.length, 50 + WIN + ' tail'.length) //自檢: 視窗之後尚有餘(w.length < n)
            assert.strict.deepStrictEqual(maskDiagText(text, [], { oneline: true, maxInput: 50 }), `${'z'.repeat(49)}…(len=${text.length})`)
            let text2 = mk(WIN) //最後一個y在視窗之外一碼元: 視窗內截點之後僅1022字
            assert.strict.deepStrictEqual(maskDiagText(text2, [], { oneline: true, maxInput: 50 }), `${'z'.repeat(48)}…(len=${text2.length})`)
            //不給oneline者不重算視窗、不縮短(視窗只供比對, 不壓空白)
            assert.strict.deepStrictEqual(maskDiagText(text, [], { maxInput: 50 }), `${'z'.repeat(50)}…(len=${text.length})`)
        })

        it(`should not shorten the output when the input ends inside the window, however sparse the text after the cut is`, function() {
            //規則26: 輸入已全部在視窗內(w.length == n)者無後文可補, 不縮短; 先於延伸與延伸之後各一案
            let t1 = `${'z'.repeat(50)} ab` //總長53, 小於截點加1024: 初始視窗即含全文
            assert.strict.deepStrictEqual(maskDiagText(t1, [], { oneline: true, maxInput: 50 }), `${'z'.repeat(50)}…(len=${t1.length})`)
            let t2 = `${'z'.repeat(50)}y${' '.repeat(5000)}end` //總長5054, 大於初始視窗(1074)、小於延伸視窗: 延伸後含全文
            assert.strict.deepStrictEqual(maskDiagText(t2, [], { oneline: true, maxInput: 50 }), `${'z'.repeat(50)}…(len=${t2.length})`)
            let t3 = `${'z'.repeat(50)}y${' '.repeat(1100)}end` //總長1154, 大於初始視窗1074(尾端3字落在視窗外): 延伸後含全文
            assert.strict.deepStrictEqual(maskDiagText(t3, [], { oneline: true, maxInput: 50 }), `${'z'.repeat(50)}…(len=${t3.length})`)
        })

        it(`should shorten the output to nothing (not to one unit) when the whole normalized window is shorter than the look-ahead need`, function() {
            //規則26: 視窗正規化後之長度(含截點前)不及「最長秘密加1024」而輸入尚有餘者, 輸出縮至max(0, 視窗正規化後之長度減1024)=0, 只留長度標記
            //夾具: 開頭10個z(截點), 其後1個y與超過延伸上限(1048576碼元)之空白, 最後end; 視窗內正規化後僅約12字, 遠小於1024
            let text = `${'z'.repeat(10)}y${' '.repeat(1048576 + 100)}end`
            assert.ok(text.length > 10 + 1048576, `fixture must exceed the window: ${text.length}`)
            assert.strict.deepStrictEqual(maskDiagText(text, [], { oneline: true, maxInput: 10 }), `…(len=${text.length})`)
            //不給oneline者不重算視窗、不縮短
            assert.strict.deepStrictEqual(maskDiagText(text, [], { maxInput: 10 }), `${'z'.repeat(10)}…(len=${text.length})`)
        })

        it(`should not leave half a surrogate pair when the output is shortened for the look-ahead need (R-STR-CUT-01)`, function() {
            //規則26: 輸出縮短至「視窗正規化後之長度減1024」, 該位置在代理對中間者再少1個碼元
            //夾具: 開頭1200個表情符號(2400碼元, 截點2400), 其後1或2個y與超過延伸上限之空白, 最後end; 視窗正規化後之長度差1, 故縮短後之截點一個在代理對中間、一個不在
            let E = '\u{1F600}'
            let nW = 0
            for (let mid of ['y', 'yy']) {
                let body = E.repeat(1200)
                let text = `${body}${mid}${' '.repeat(1048576 + 100)}end`
                let w = kit.normLine(text.slice(0, body.length + 1048576)).length - 1024 //縮短後之輸出上限(未避開代理對)
                let half = body.charCodeAt(w) >= 0xdc00 && body.charCodeAt(w) <= 0xdfff
                nW += half ? 1 : 0
                let want = body.slice(0, half ? w - 1 : w)
                assert.strict.deepStrictEqual(want.isWellFormed(), true)
                assert.strict.deepStrictEqual(maskDiagText(text, [], { oneline: true, maxInput: body.length }), `${want}…(len=${text.length})`, `mid=${mid}`)
            }
            assert.strict.deepStrictEqual(nW, 1) //自檢: 兩個夾具恰一個之截點在代理對中間
        })

        it(`should not enter the whitespace extension without oneline when a surrogate pair at the window end shortens the window by one unit`, function() {
            //規則26: 未單行化者不壓空白, 不經視窗延伸; 視窗末端遇代理對之前半時cutAt少取一碼元, 使「截點後字數」差1而不得因而進入延伸路徑(該路徑僅單行化時有正規化函數)
            //夾具: 50碼元截點, 其後1023個y, 第1074碼元(視窗之末)為代理對之前半 => 視窗1073碼元, 截點後1023字(< 1024)
            let text = `${'x'.repeat(50)}${'y'.repeat(1023)}😀tail`
            assert.ok(text.charCodeAt(50 + 1023) >= 0xd800 && text.charCodeAt(50 + 1023) <= 0xdbff, 'fixture: a high surrogate at the window end')
            assert.strict.deepStrictEqual(maskDiagText(text, [], { maxInput: 50 }), `${'x'.repeat(50)}…(len=${text.length})`)
            //單行化者: 延伸後輸入全在視窗內(不縮短), 輸出同
            assert.strict.deepStrictEqual(maskDiagText(text, [], { maxInput: 50, oneline: true }), `${'x'.repeat(50)}…(len=${text.length})`)
        })

        it(`should reuse the per-list matcher of a frozen secrets list after the content cache has evicted it (list cache keeps lists apart for oneline)`, function() {
            //規則26: 以清單識別為鍵之比對器快取(凍結清單, 單行化與一般各一份); 內容快取至多32份, 逐出後仍由清單快取取得同一比對器
            let norm = kit.normLine
            let listA = Object.freeze(['cache-evict-secret-A1'])
            let listB = Object.freeze(['cache-evict-secret-A1']) //同內容而另一物件
            let mA = kit.getMatcher(listA, norm)
            let mB = kit.getMatcher(listB, norm) //內容快取命中: 同一比對器, 並登記B之清單快取
            assert.ok(mA === mB, 'same content, same matcher')
            for (let i = 0; i < 40; i++) {
                kit.getMatcher(Object.freeze([`cache-flood-${i}-secret`]), norm) //沖掉內容快取(FIFO, 至多32份)
            }
            assert.ok(kit.getMatcher(listA, norm) === mA, 'list A served by the list cache')
            assert.ok(kit.getMatcher(listB, norm) === mB, 'list B served by the list cache')
            //一般(不單行化)之清單快取另一份, 與單行化者不混
            let g = kit.getMatcher(listA)
            for (let i = 0; i < 40; i++) {
                kit.getMatcher(Object.freeze([`cache-flood2-${i}-secret`]))
            }
            assert.ok(kit.getMatcher(listA) === g, 'plain list cache hit')
            assert.ok(kit.getMatcher(listA, norm) === mA, 'oneline list cache untouched')
        })

    })

    describe(`parity with the existing normalization pipeline (collapse, control, mask, trim, truncate)`, function() {

        it(`should equal the existing pipeline for inputs not longer than maxInput (random corpus, 0 differences)`, function() {
            //使用端既有寫法與maskDiagText(cstr(v), [], { oneline:true, maxLen:200, maxInput:2000 })於未超過maxInput之輸入逐位相同
            let rnd = mkRnd(1215)
            let n = 0
            for (let k = 0; k < 3000; k++) {
                let len = [1, 30, 150, 400, 1200, 1990, 2000][k % 7]
                let s = gen(rnd, len).slice(0, len)
                assert.strict.deepStrictEqual(fmtNew(s), fmtOld(s), JSON.stringify(s))
                n++
            }
            assert.strict.deepStrictEqual(n, 3000)
        })

        it(`should equal the existing pipeline on hand-made cases: multi-line, credentials, bidi, surrogate pairs, over-long`, function() {
            let cases = [
                'line1\nline2\r\nline3\ttab', 'password=abc123\nnext line', 'Bearer abc.def.ghi', 'see https://u:pw@h/x end', '{"token":"t1","n":1}', 'user\u{202e}exe.txt',
                '😀'.repeat(150), '😀'.repeat(250), 'a'.repeat(500), 'x'.repeat(199), 'x'.repeat(200), 'x'.repeat(201), '  \n\t  ', '', 'ok',
                `${'y'.repeat(190)} password=abcdefghijklmnop tail`, `${'y'.repeat(195)}😀😀😀😀😀`, `${' '.repeat(1985)}password=abcdefghijklmnopqrstuvwxyz tail`,
                `${' '.repeat(1995)}token=xyz tail`, `${' '.repeat(1994)}token=xyz tail`, `${' '.repeat(1993)}token=abcdefgh tail`, `${' '.repeat(1990)}\n\nBearer abcdefghijklmnop tail`,
            ]
            for (let s of cases) {
                assert.strict.deepStrictEqual(fmtNew(s), fmtOld(s), JSON.stringify(s).slice(0, 80))
            }
        })

        it(`should differ from the existing pipeline only at the cut: a credential crossing maxInput is masked whole and a surrogate pair is not split`, function() {
            //已知差異(列於報告): ①既有寫法於2000碼元截點先截再遮, 跨截點之網址帳密只剩前段而不被遮(如https://u殘留); 新寫法之視窗含截點後之文字, 整段遮
            //②既有寫法之slice(0, 2000)可能切開代理對而留下孤立高位碼元; 新寫法不切開
            let a = `${' '.repeat(1985)}https://u:pw@h/x tail` //網址帳密完整落在前2000碼元內: 兩者相同
            assert.strict.deepStrictEqual([fmtNew(a), fmtOld(a)], ['https://***@h/', 'https://***@h/'])
            let b = `${' '.repeat(1990)}https://u:pw@h/${'p'.repeat(20)}` //帳密段之@在截點之後
            assert.strict.deepStrictEqual(fmtOld(b), 'https://u:') //既有寫法先截再遮: 截點前無@, 帳號與冒號殘留
            assert.strict.deepStrictEqual(fmtNew(b), 'https://***') //新寫法之視窗含截點後之文字: 整段帳密遮
            let c = `${' '.repeat(1989)}https://u:pw${'q'.repeat(30)}@h/x`
            assert.strict.deepStrictEqual(fmtOld(c), 'https://u:p') //殘留帳號與密碼前段
            assert.strict.deepStrictEqual(fmtNew(c), 'https://***')
            let d = `${' '.repeat(1997)}ab😀cd` //代理對恰跨截點(高位碼元為第2000個)
            assert.strict.deepStrictEqual(fmtOld(d), 'ab\ud83d') //slice切開代理對: 留孤立高位碼元
            assert.strict.deepStrictEqual(fmtNew(d), 'ab')
        })

    })

    describe(`external review 1215d (F1 open URL authority at the window end, F11 plain-object opt, F12 numeric-string counts, F13 message scope under oneline)`, function() {

        it(`F1: should mask the credential part of a URL authority still open at the end of the look-ahead window when the cut falls inside it (the closing @ lies beyond the window)`, function() {
            //外審F1: 截點落在網址帳密中而其@在視窗之外(無空白、/、?、#可定界): 不得輸出帳密前段; 視窗尾仍未定界且起點在輸出範圍者, 自://之後遮至視窗尾(fail-closed)
            let s = `https://fixture:${'x'.repeat(1100)}@example.test/path`
            assert.strict.deepStrictEqual(s.length, 1134)
            assert.strict.deepStrictEqual(maskDiagText(s, [], { maxInput: 20 }), 'https://***…(len=1134)')
            assert.strict.deepStrictEqual(maskDiagText(s, [], { maxInput: 20, oneline: true }), 'https://***…(len=1134)')
            assert.strict.deepStrictEqual(maskDiagText(s, [], { maxInput: 20, maxLen: 50 }), 'https://***')
            for (let o of [{ maxInput: 20 }, { maxInput: 20, oneline: true }, { maxInput: 20, maxLen: 50 }]) {
                let r = maskDiagText(s, [], o)
                assert.strict.deepStrictEqual(r.includes('fixture') || r.includes('xxxx'), false, JSON.stringify(o))
            }
        })

        it(`F1 controls: should not mask when the authority ends inside the window (/ ? # or whitespace) or when the window already holds the whole input`, function() {
            let a = `https://example.test/${'a'.repeat(3000)}`
            assert.strict.deepStrictEqual(maskDiagText(a, [], { maxInput: 10 }), `https://ex…(len=${a.length})`) //authority於/定界, 非開放
            let b = 'https://example.test' //視窗含全文: 掃至輸入結尾即真實結尾, 其後無@
            assert.strict.deepStrictEqual(maskDiagText(b, [], { maxInput: 10 }), 'https://ex…(len=20)')
            let c = `https://example.test${'z'.repeat(2000)}`
            assert.strict.deepStrictEqual(maskDiagText(c, [], { maxInput: 5 }), `https…(len=${c.length})`) //起點(://之後)不在輸出範圍: 輸出本無authority字元
        })

        it(`F11: should treat an array, function or class-instance opt as not given even when it carries own keys of the three options`, function() {
            //外審F11(V4): opt非一般物件整份視為未給; 陣列、函數、類別實例上之自有maxInput、oneline、maxLen不採用
            class Opt {
                constructor() {
                    this.maxLen = 4
                    this.oneline = true
                    this.maxInput = 3
                }
            }
            let carriers = [Object.assign([], { maxLen: 4 }), Object.assign([], { oneline: true }), Object.assign([], { maxInput: 3 }), Object.assign(() => 1, { maxLen: 4 }), new Opt()]
            for (let o of carriers) {
                assert.strict.deepStrictEqual(maskDiagText('abcdefghij  k', [], o), 'abcdefghij  k')
            }
            //對照: 一般物件、null原型物件、凍結物件照常採用
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxLen: 4 }), 'abcd...')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], Object.assign(Object.create(null), { maxLen: 4 })), 'abcd...')
            assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], Object.freeze({ maxLen: 4 })), 'abcd...')
        })

        it(`F12: should accept decimal-written exact integers (4.0, 4e0, +4, 004) for maxInput and maxLen like other counts (K7), and still reject lossy, fractional and non-decimal strings`, function() {
            for (let v of ['4.0', '4e0', '40e-1', '+4', '004', ' 4.0 ', '0.4e1']) {
                assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: v }), 'abcd…(len=10)', `maxInput ${v}`)
                assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxLen: v }), 'abcd...', `maxLen ${v}`)
            }
            //無效者視為未給: 小數、精度遺失、非十進位、超過安全整數、非數字、空白
            for (let v of ['4.5', '4.0000000000000001e0', '9007199254740993', '0x4', '1e400', '１２', '4 4', ' ', '', '-4', '0', '0.0', 'e4', '.', '4e']) {
                assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxInput: v }), 'abcdefghij', `maxInput ${v}`)
                assert.strict.deepStrictEqual(maskDiagText('abcdefghij', [], { maxLen: v }), 'abcdefghij', `maxLen ${v}`)
            }
        })

        it(`F13: should keep scope message patterns off the stack frames under oneline (the frame boundary is found before whitespace collapse)`, function() {
            //外審F13: oneline壓掉換行與四格縮排後, addPatterns之訊息邊界搜尋(\n {4}at )落回整字串, scope為message之樣式吞掉框架; 邊界於正規化前求得再換算
            let msg = 'ENOENT, open \'/fixture\'\n    at test (/stack.js:1)'
            let o = { patterns: ['fsPathTail'] }
            let a = maskDiagText(msg, [], o)
            assert.strict.deepStrictEqual(a, 'ENOENT, open \'***\'\n    at test (/stack.js:1)')
            let b = maskDiagText(msg, [], { ...o, oneline: true })
            assert.strict.deepStrictEqual(b, 'ENOENT, open \'***\' at test (/stack.js:1)')
            assert.strict.deepStrictEqual(b, normOld(a)) //oneline之輸出即非oneline輸出之正規化
            //多行框架、Tab縮排之框架(非\n加四格者不視為框架, 同非oneline)、無框架: oneline之輸出即非oneline輸出之正規化
            for (let m of ['ENOENT, open \'/fixture\'\n    at a (/s.js:1)\n    at b (/t.js:2)', 'ENOENT, open \'/fixture\'\n    at a (/s.js:1)', 'ENOENT, open \'/fixture\'\n\tat a (/s.js:1)', 'no frame ENOENT, open \'/fixture\'']) {
                assert.strict.deepStrictEqual(maskDiagText(m, [], { ...o, oneline: true }), normOld(maskDiagText(m, [], o)), JSON.stringify(m))
            }
            //訊息尾端有空白(或CRLF之\r)緊鄰框架: 該空白與框架之換行、縮排於壓空白後併為同一個空白, 屬框架之分隔而不屬訊息(非oneline者以$定錨而把尾端空白算入訊息, 故多吞收尾之引號; oneline者不能把併成之一個空白一分為二); 路徑仍遮、框架不被吞、空白不被吞(不成'***at)
            for (let m of ['ENOENT, open \'/fixture\' \n    at a (/s.js:1)\n    at b (/t.js:2)', 'ENOENT, open \'/fixture\'   \n    at a (/s.js:1)\n    at b (/t.js:2)', 'ENOENT, open \'/fixture\'\r\n    at a (/s.js:1)\n    at b (/t.js:2)']) {
                assert.strict.deepStrictEqual(maskDiagText(m, [], { ...o, oneline: true }), 'ENOENT, open \'***\' at a (/s.js:1) at b (/t.js:2)', JSON.stringify(m))
            }
            //maxInput截點之路徑(截點在框架之後、視窗含框架): 與未截斷者之遮罩相同
            let long = `${msg}${' '.repeat(5000)}x`
            assert.strict.deepStrictEqual(maskDiagText(long, [], { ...o, oneline: true, maxInput: 2000 }), `ENOENT, open '***' at test (/stack.js:1)…(len=${long.length})`)
        })

        it(`F13 boundaries (1215d mutcheck): should convert the frame start for the message scope without oneline, at index 0, before leading whitespace and next to the last message character`, function() {
            //mutcheck M051: 未開oneline(只有maxLen或maxInput)而有樣式與框架者, 邊界由addPatterns自行搜尋; fAt不可走進單行化之換算(norm為null)
            let msg = 'ENOENT, open \'/fixture\'\n    at test (/stack.js:1)'
            let want = 'ENOENT, open \'***\'\n    at test (/stack.js:1)'
            assert.strict.deepStrictEqual(maskDiagText(msg, [], { patterns: ['fsPathTail'], maxLen: 200 }), want)
            assert.strict.deepStrictEqual(maskDiagText(msg, [], { patterns: ['fsPathTail'], maxInput: 200 }), want)
            let msgP = (re) => ({ patterns: [{ re, scope: 'message' }] })
            //mutcheck M058、M059: 框架起點在原文開頭(index 0): 訊息部分為空, scope為message之樣式不見框架內之文字(同非oneline)
            let f0 = '\n    at ENOENT (/s.js:1)'
            assert.strict.deepStrictEqual(maskDiagText(f0, [], msgP(/ENOENT/)), f0)
            assert.strict.deepStrictEqual(maskDiagText(f0, [], { ...msgP(/ENOENT/), oneline: true }), 'at ENOENT (/s.js:1)')
            //mutcheck M067: 框架前只有一個空白(index 1): 併成之空白歸框架側, 訊息部分為空(不是一個空白)
            assert.strict.deepStrictEqual(maskDiagText(' \n    at a', [], { ...msgP(/\s+/), oneline: true }), 'at a')
            assert.strict.deepStrictEqual(maskDiagText('  \n    at a', [], { ...msgP(/\s+/), oneline: true }), 'at a')
            //mutcheck M073、M077: 訊息之末字緊鄰框架(或其間隔空白、CRLF之前): 邊界不吞末字、也不多留前字, 以只比對末字之樣式驗
            for (let m of ['aZ\n    at q', 'aZ  \n    at q', 'aZ\r\n    at q', 'aZ \t\r\n    at q']) {
                assert.strict.deepStrictEqual(maskDiagText(m, [], { ...msgP(/Z$/), oneline: true }), 'a*** at q', JSON.stringify(m))
            }
            //對照: 同一樣式於非oneline之邊界相同(末字被樣式命中、框架保留)
            assert.strict.deepStrictEqual(maskDiagText('aZ\n    at q', [], msgP(/Z$/)), 'a***\n    at q')
        })

        it(`F1 boundary (1215d mutcheck): should not widen a known secret's group when the open URL authority starts exactly at the output limit (the known-secret label stays)`, function() {
            //mutcheck M096: 開放網址之起點恰等於輸出上限時不在輸出範圍(輸出到此為止), 不得加入區間: 加入會與跨過截點之已知秘密合併而使其標籤退為***
            let sec = [{ value: 'ab://cd', label: '<s>' }]
            let s = `ab://cd${'z'.repeat(3000)}`
            assert.strict.deepStrictEqual(maskDiagText(s, sec, { maxInput: 5 }), `<s>…(len=${s.length})`) //://之後恰在位置5 = 輸出上限
            assert.strict.deepStrictEqual(maskDiagText(s, sec, { maxInput: 5, oneline: true }), `<s>…(len=${s.length})`)
            //對照: 起點在輸出範圍內(上限6)者照F1遮至視窗尾
            assert.strict.deepStrictEqual(maskDiagText(s, [], { maxInput: 6 }), `ab://***…(len=${s.length})`)
        })

    })

    describe(`never throws and fails closed`, function() {

        it(`should return *** for unusable secrets lists in every combination of the three keys`, function() {
            let bad = [new Proxy([], {}), (() => {
                let r = Proxy.revocable([], {}); r.revoke(); return r.proxy
            })(), { notDetail: 1 }, 5, [() => 1].concat([{
                get value() {
                    return 'x'
                },
                label: 'l'
            }])]
            for (let sec of bad) {
                for (let o of [{ oneline: true }, { maxLen: 3 }, { maxInput: 4 }, { oneline: true, maxLen: 3, maxInput: 4 }]) {
                    assert.strict.deepStrictEqual(maskDiagText('abc  def', sec, o), '***', JSON.stringify(o))
                }
            }
        })

        it(`should return non-strings as is and unwrap boxed strings under the new keys`, function() {
            let o = { a: 1 }
            assert.strict.deepStrictEqual(maskDiagText(o, ['a'], { oneline: true, maxLen: 3 }), o)
            assert.strict.deepStrictEqual(maskDiagText(12, [], { oneline: true }), 12)
            assert.strict.deepStrictEqual(maskDiagText(new String('x\n\npw1234'), ['pw1234'], { oneline: true }), 'x ***') // eslint-disable-line no-new-wrappers
        })

    })

})
