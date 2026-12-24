import assert from 'assert'
import mdCode from '../src/mdCode.mjs'
import { hostileValues } from './tools/hostileValues.mjs'
import { parsers, genRnd, genDanger, decode, readExample } from './tools/mdKit.mjs'
import { minCpuUs, scaleOk } from './tools/workScale.mjs'


//規格: sgud/rule/rulebook_md.md R-MD-CODE-01, 各案標明對應之規則


let LS = String.fromCodePoint(0x2028)
let PS = String.fromCodePoint(0x2029)

//chkShow, 以各解析器確認: 整段恰為一個行內程式碼, 顯示之文字為exp, 前後文字不受影響
let chkShow = (v, exp) => {
    for (let p of parsers) {
        let h = p.toHtml(`前${mdCode(v)}後\n\n後文\n`)
        let m = h.match(/^<p>前<code>([^<]*)<\/code>後<\/p>\n<p>後文<\/p>\n$/)
        assert.strict.ok(m !== null, `${p.name} ${JSON.stringify(v)} ${JSON.stringify(h)}`)
        assert.strict.deepStrictEqual(decode(m[1]), exp, p.name)
    }
}


describe(`mdCode`, function() {

    it(`規則1: 沒有反引號者以一個反引號包住, 底線等語法原樣顯示`, function() {
        assert.strict.deepStrictEqual(mdCode('src/a.mjs'), '`src/a.mjs`')
        assert.strict.deepStrictEqual(mdCode('__tests__'), '`__tests__`')
        for (let v of ['src/a.mjs', '__tests__', '**/*.mjs', '<script>', '&lt;', 'a\\', '[a](b)', 'https://a.b/']) {
            chkShow(v, v)
        }
    })

    it(`規則2: 反引號之個數為內容中沒有出現過之最短長度`, function() {
        assert.strict.deepStrictEqual(mdCode('a``b`c'), '```a``b`c```')
        assert.strict.deepStrictEqual(mdCode('a``b'), '`a``b`')
        assert.strict.deepStrictEqual(mdCode('a`b```c'), '``a`b```c``')
        for (let v of ['a``b`c', 'a``b', 'a`b```c']) {
            chkShow(v, v)
        }
    })

    it(`規則3: 頭或尾為反引號、頭尾皆為空格者前後各補一格, 顯示時不多不少`, function() {
        assert.strict.deepStrictEqual(mdCode('`a`'), '`` `a` ``')
        assert.strict.deepStrictEqual(mdCode('`a'), '`` `a ``')
        assert.strict.deepStrictEqual(mdCode('a`'), '`` a` ``')
        assert.strict.deepStrictEqual(mdCode(' a '), '`  a  `')
        assert.strict.deepStrictEqual(mdCode(' a'), '` a`')
        for (let v of ['`a`', '`a', 'a`', ' a ', ' a', 'a ', '  a  ', '`', '``']) {
            chkShow(v, v)
        }
    })

    it(`規則4: 每一個換行換成一個空格`, function() {
        assert.strict.deepStrictEqual(mdCode('a\r\nb'), '`a b`')
        for (let nl of ['\n', '\r\n', '\r', LS, PS]) {
            assert.strict.deepStrictEqual(mdCode(`a${nl}b`), '`a b`')
            assert.strict.deepStrictEqual(mdCode(`a${nl}${nl}b`), '`a  b`')
        }
        chkShow('a\n\n# b', 'a  # b')
    })

    it(`規則5: 直線字元不處理(放進mdTable時由mdTable補反斜線)`, function() {
        assert.strict.deepStrictEqual(mdCode('a|b'), '`a|b`')
        assert.strict.deepStrictEqual(mdCode('/a\\|b/'), '`/a\\|b/`')
        chkShow('/a\\|b/', '/a\\|b/')
    })

    it(`規則6: 沒有內容或只有空白者為空字串`, function() {
        for (let v of ['', ' ', '\n', '\r\n \t', null, undefined, NaN, {}, [], [1]]) {
            assert.strict.deepStrictEqual(mdCode(v), '')
        }
        assert.strict.deepStrictEqual(mdCode(), '')
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, mdCode(h.value)], [h.name, ''])
        }
    })

    it(`規則6: 數字、布林轉為文字`, function() {
        assert.strict.deepStrictEqual([0, true, false, 1.5, 7n].map((v) => mdCode(v)), ['`0`', '`true`', '`false`', '`1.5`', '`7`'])
    })

    it(`已知限制: NUL字元由解析器顯示為替代字元, 其餘文字不受影響`, function() {
        assert.strict.deepStrictEqual(mdCode('a\0b'), '`a\0b`')
        for (let p of parsers.filter((p) => p.name !== 'marked')) {
            assert.strict.deepStrictEqual(p.toHtml(mdCode('a\0b')), `<p><code>a${String.fromCodePoint(0xfffd)}b</code></p>\n`)
        }
    })

    it(`規則7: 固定種子之隨機危險文字, 各解析器皆逐字顯示且前後文字不受影響`, function() {
        let rnd = genRnd(41)
        let n = 0
        for (let i = 0; i < 2000; i++) {
            let v = genDanger(rnd)
            if (mdCode(v) !== '') {
                n++
                chkShow(v, v.replace(/\r\n|\r|\n/g, ' ').split(LS).join(' '))
            }
        }
        assert.strict.ok(n > 1800, `n=${n}`)
    })

    it(`規則7: 大量反引號不溢位, 耗時隨長度線性成長`, function() {
        for (let gen of [(n) => '`x'.repeat(n / 2), (n) => '`'.repeat(n), (n) => Array.from({ length: Math.floor(Math.sqrt(2 * n)) }, (_, k) => '`'.repeat(k + 1)).join('x'), (n) => `${'\n'.repeat(n)}x`]) {
            let run = (n) => {
                let s = gen(n)
                return minCpuUs(() => mdCode(s))
            }
            let { ok, msg } = scaleOk(run(16000), run(128000), 24, 4000)
            assert.strict.ok(ok, msg)
        }
        assert.strict.deepStrictEqual(mdCode('`x'.repeat(300000)).slice(0, 4), '`` `')
    })

    it(`JSDoc之範例可執行且結果相符`, function() {
        let rs = readExample('mdCode', mdCode)
        assert.strict.deepStrictEqual(rs.length, 5)
        for (let { got, expected } of rs) {
            assert.strict.deepStrictEqual(got, expected)
        }
    })

})
