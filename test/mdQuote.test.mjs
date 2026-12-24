import assert from 'assert'
import mdQuote from '../src/mdQuote.mjs'
import mdCodeBlock from '../src/mdCodeBlock.mjs'
import { hostileValues } from './tools/hostileValues.mjs'
import { parsers, genRnd, genDanger, readExample } from './tools/mdKit.mjs'
import { minCpuUs, scaleOk } from './tools/workScale.mjs'


//規格: sgud/rule/rulebook_md.md R-MD-QUOTE-01, 各案標明對應之規則


let LS = String.fromCodePoint(0x2028)
let PS = String.fromCodePoint(0x2029)
let HEAD = '<p>前文</p>\n<blockquote>\n'
let TAIL = '</blockquote>\n<h2>後章</h2>\n<p>後文</p>\n'

//chkBox, 以各解析器確認: 前後之章節與文字皆在引用之外, 且只有一個最外層引用; 回傳各解析器之引用內html
let chkBox = (v, ps = parsers) => {
    let md = `前文\n\n${mdQuote(v)}\n\n## 後章\n\n後文\n`
    return ps.map((p) => {
        let h = p.toHtml(md)
        assert.strict.ok(h.startsWith(HEAD) && h.endsWith(TAIL), `${p.name} ${JSON.stringify(v)} ${JSON.stringify(h)}`)
        let s = h.slice(HEAD.length, -TAIL.length)
        let d = 0
        for (let m of s.matchAll(/<(\/?)blockquote>/g)) {
            d += m[1] === '' ? 1 : -1
            assert.strict.ok(d >= 0, `${p.name} ${JSON.stringify(v)}`)
        }
        return s
    })
}


describe(`mdQuote`, function() {

    it(`規則1: 每行加引用記號, 中間之空行為單獨之記號, 仍是同一個引用`, function() {
        assert.strict.deepStrictEqual(mdQuote('甲\n\n乙'), '> 甲\n>\n> 乙')
        assert.strict.deepStrictEqual(mdQuote('甲\n \t\n乙'), '> 甲\n>\n> 乙')
        assert.strict.deepStrictEqual(chkBox('甲\n\n乙'), parsers.map(() => '<p>甲</p>\n<p>乙</p>\n'))
    })

    it(`規則2: 各種換行統一成\\n, 引用內之語法照留`, function() {
        assert.strict.deepStrictEqual(mdQuote('# x\r\n- y'), '> # x\n> - y')
        for (let nl of ['\n', '\r\n', '\r', LS, PS]) {
            assert.strict.deepStrictEqual(mdQuote(`a${nl}b`), '> a\n> b')
        }
        assert.strict.deepStrictEqual(chkBox('# x\r\n- y').map((h) => h.includes('<h1>x</h1>') && h.includes('<li>y</li>')), [true, true, true])
    })

    it(`規則3: 沒有關閉之程式碼區塊只到引用結束為止`, function() {
        assert.strict.deepStrictEqual(mdQuote('```js\nx'), '> ```js\n> x')
        assert.strict.deepStrictEqual(chkBox('```js\nx'), parsers.map(() => '<pre><code class="language-js">x\n</code></pre>\n'))
    })

    it(`規則2: 去掉前後之空行與尾端空白, 第一個有字之行之縮排照留`, function() {
        assert.strict.deepStrictEqual(mdQuote('\n  \n甲\n\n'), '> 甲')
        assert.strict.deepStrictEqual(mdQuote('\r\n    甲\n 乙  \n \n'), '>     甲\n>  乙')
        assert.strict.deepStrictEqual(mdQuote('甲  \n乙'), '> 甲  \n> 乙') //中間行之尾端空白照留(markdown之換行)
    })

    it(`規則1: 已是引用者成為兩層引用`, function() {
        assert.strict.deepStrictEqual(mdQuote('> 已引用'), '> > 已引用')
        assert.strict.deepStrictEqual(chkBox('> 已引用'), parsers.map(() => '<blockquote>\n<p>已引用</p>\n</blockquote>\n'))
    })

    it(`規則4: 沒有內容者為空字串, 不產生單獨之引用記號`, function() {
        for (let v of ['', ' ', '\n', ' \r\n\t', LS, null, undefined, NaN, {}, [], [1], new Date(0)]) {
            assert.strict.deepStrictEqual(mdQuote(v), '')
        }
        assert.strict.deepStrictEqual(mdQuote(), '')
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, mdQuote(h.value)], [h.name, ''])
        }
    })

    it(`規則4: 數字、布林轉為文字`, function() {
        assert.strict.deepStrictEqual([5, 0, true, false, 1.5, 7n].map((v) => mdQuote(v)), ['> 5', '> 0', '> true', '> false', '> 1.5', '> 7'])
    })

    it(`規則5: 輸出後未留空行而直接接文字者, 該文字被併入引用(空行由呼叫端加)`, function() {
        for (let p of parsers) {
            assert.strict.deepStrictEqual(p.toHtml(`${mdQuote('甲')}\n後文\n`), '<blockquote>\n<p>甲\n後文</p>\n</blockquote>\n')
        }
    })

    it(`已知限制: 沒有關閉之HTML註解, 閱讀端允許HTML者仍影響後文, 不允許者不影響`, function() {
        let html = parsers.filter((p) => p.html)
        assert.strict.deepStrictEqual(html.length, 2)
        for (let p of html) {
            assert.strict.ok(p.toHtml(`${mdQuote('<!--')}\n\n後文\n`).includes('<!--')) //註解未關閉, 其後之顯示被吃掉
        }
        assert.strict.deepStrictEqual(chkBox('<!--\n<script>', parsers.filter((p) => !p.html)), ['<p>&lt;!--\n&lt;script&gt;</p>\n'])
    })

    it(`已知限制: 引用內之連結定義對整份文件生效而優先於其後之同名定義, 改用mdCodeBlock者不影響`, function() {
        let v = '請看說明\n\n[規格]: http://a.b/x\n[x]: http://a.b/y'
        assert.strict.deepStrictEqual(mdQuote(v), '> 請看說明\n>\n> [規格]: http://a.b/x\n> [x]: http://a.b/y') //引用內之語法照留
        let tailOf = (p, box) => p.toHtml(`${box}\n\n依[規格]與[x]辦理\n\n[規格]: ./spec.md\n`).trim().split('\n').pop()
        for (let p of parsers) {
            assert.strict.deepStrictEqual(tailOf(p, mdQuote(v)), '<p>依<a href="http://a.b/x">規格</a>與<a href="http://a.b/y">x</a>辦理</p>', p.name)
            assert.strict.deepStrictEqual(tailOf(p, mdCodeBlock(v)), '<p>依<a href="./spec.md">規格</a>與[x]辦理</p>', p.name)
        }
    })

    it(`規則6: 固定種子之隨機危險文字, 引用以外之章節與文字皆不受影響`, function() {
        let rnd = genRnd(127)
        let n = 0
        for (let i = 0; i < 1500; i++) {
            let v = genDanger(rnd)
            if (mdQuote(v) === '') {
                continue
            }
            n++
            chkBox(v, parsers.filter((p) => !p.html))
            chkBox(v.replace(/</g, '(')) //允許HTML之解析器不含標籤者亦不受影響
        }
        assert.strict.ok(n > 1300, `n=${n}`)
    })

    it(`規則6: 耗時隨長度線性成長`, function() {
        for (let gen of [(n) => '\n'.repeat(n), (n) => 'a\r\n'.repeat(n / 3), (n) => `a${' '.repeat(n)}`, (n) => `a${' '.repeat(n)}b`]) {
            let run = (n) => {
                let s = gen(n)
                return minCpuUs(() => mdQuote(s))
            }
            let { ok, msg } = scaleOk(run(16000), run(128000), 24, 4000)
            assert.strict.ok(ok, msg)
        }
    })

    it(`JSDoc之範例可執行且結果相符`, function() {
        let rs = readExample('mdQuote', mdQuote)
        assert.strict.deepStrictEqual(rs.length, 4)
        for (let { got, expected } of rs) {
            assert.strict.deepStrictEqual(got, expected)
        }
    })

})
