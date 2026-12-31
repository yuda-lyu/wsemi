import assert from 'assert'
import markdownit from 'markdown-it'
import mdTable from '../src/mdTable.mjs'
import mdCode from '../src/mdCode.mjs'
import getCsvStrFromData from '../src/getCsvStrFromData.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues, revoked, withGetter, partialProxy } from './tools/hostileValues.mjs'
import { parsers, genRnd, genDanger, decode, readTable, readExample } from './tools/mdKit.mjs'
import { minCpuUs, scaleOk } from './tools/workScale.mjs'


//規格: sgud/rule/rulebook_md.md R-MD-TABLE-01, 各案標明對應之規則


let BS = String.fromCharCode(92)
let LS = String.fromCodePoint(0x2028)
let PS = String.fromCodePoint(0x2029)
let TAIL = '\n\n後文\n'

//parsersUrl, 另含會自動連結網址之markdown-it(marked本即自動連結)
let miLink = markdownit({ html: true, linkify: true })
let parsersUrl = [...parsers, { name: 'markdown-it(自動連結網址)', html: true, toHtml: (s) => miLink.render(s) }]

//cellOf, 一個值放進表格後之儲存格原文
let cellOf = (v) => {
    let s = mdTable(['h'], [[v]]).split('\n')
    assert.strict.deepStrictEqual(s.length, 3) //任何值都只佔一列
    return s[2].slice(2, -2)
}

//chkSafe, 以各解析器確認: 3欄3列(欄名列與2列資料), 鄰格與表後文字不受影響; 回傳各解析器之受測格內層html
let chkSafe = (v, ps = parsers) => {
    let md = `前文\n\n${mdTable(['左', v, '右'], [['左格', v, '右格'], ['次左', '次中', v]])}${TAIL}`
    return ps.map((p) => {
        let { rows, tail } = readTable(p.toHtml(md))
        assert.strict.deepStrictEqual(rows.map((r) => r.length), [3, 3, 3], `${p.name} ${JSON.stringify(v)}`)
        assert.strict.deepStrictEqual([rows[0][0], rows[0][2], rows[1][0], rows[1][2], rows[2][0], rows[2][1]], ['左', '右', '左格', '右格', '次左', '次中'], `${p.name} ${JSON.stringify(v)}`)
        assert.strict.deepStrictEqual(tail, '<p>後文</p>', `${p.name} ${JSON.stringify(v)}`)
        assert.strict.deepStrictEqual([rows[0][1], rows[2][2]], [rows[1][1], rows[1][1]], `${p.name} ${JSON.stringify(v)}`) //欄名、中間格、末格之處理相同
        return rows[1][1]
    })
}

//chkText, 以各解析器確認顯示之文字
let chkText = (v, exp) => {
    assert.strict.deepStrictEqual(chkSafe(v).map(decode), parsers.map(() => exp))
}


describe(`mdTable`, function() {

    it(`規則1: 欄名列、分隔列、各列, 對齊方式, 結尾沒有換行`, function() {
        assert.strict.deepStrictEqual(mdTable(['名稱', '數量'], [['甲', 3], ['乙', 0]], { aligns: ['left', 'right'] }), '| 名稱 | 數量 |\n| :--- | ---: |\n| 甲 | 3 |\n| 乙 | 0 |')
        assert.strict.deepStrictEqual(mdTable(['a', 'b', 'c', 'd'], [], { aligns: ['left', 'center', 'right'] }), '| a | b | c | d |\n| :--- | :---: | ---: | --- |')
    })

    it(`規則1: rows為空陣列時只有欄名列與分隔列, 解析器仍視為表格`, function() {
        let r = mdTable(['a', 'b'], [])
        assert.strict.deepStrictEqual(r, '| a | b |\n| --- | --- |')
        for (let p of parsers) {
            assert.strict.deepStrictEqual(readTable(p.toHtml(r + TAIL)), { rows: [['a', 'b']], tail: '<p>後文</p>' })
        }
    })

    it(`規則2: 換行含其前後空白壓成一格空白, 直線補反斜線, 去頭尾空白`, function() {
        for (let nl of ['\n', '\r\n', '\r', LS, PS, ' \n', '\n\t ', '\n\n\r\n']) {
            assert.strict.deepStrictEqual(cellOf(`x | y${nl}z`), `x ${BS}| y z`)
            chkText(`x | y${nl}z`, 'x | y z')
        }
        assert.strict.deepStrictEqual(cellOf('\n x \t'), 'x')
        assert.strict.deepStrictEqual(cellOf('a  b\t c'), 'a  b\t c') //不含換行之空白原樣
        assert.strict.deepStrictEqual(cellOf('a  b\n\nc  d'), 'a  b c  d')
    })

    it(`規則3: 已跳脫之直線不重複補, 整格輸出再放一次結果不變`, function() {
        assert.strict.deepStrictEqual(cellOf(`x${BS}|y`), `x${BS}|y`)
        chkText(`x${BS}|y`, 'x|y')
        for (let v of ['x | y\nz', `a${BS}${BS}|b`, '`p|q`', 'Array<T> x < y', `${BS}<b>`, '`a` `b', '[a](b|c) `<T>`', `[a](b "c|d") \`<T>\``, '[a](b`c) `<T>`', 'https://a.b/`<T>`', '``` ` `` ` ``<T>``', '[`a``](x)<T>`', '<!--', BS]) {
            let c = cellOf(v)
            assert.strict.deepStrictEqual(cellOf(c), c)
        }
    })

    it(`規則3: 直線之前有偶數個反斜線者補成奇數個, 仍是一格`, function() {
        assert.strict.deepStrictEqual(cellOf(`a${BS}${BS}|b`), `a${BS}${BS}${BS}|b`)
        chkText(`a${BS}${BS}|b`, `a${BS}|b`)
        assert.strict.deepStrictEqual(cellOf(`a${BS}${BS}${BS}|b`), `a${BS}${BS}${BS}|b`)
        chkSafe(`a${BS}${BS}${BS}${BS}|b`)
        chkSafe(`a${BS}`) //結尾之反斜線不吃掉格線
    })

    it(`規則3: 行內程式碼內之直線亦補, 顯示時還原`, function() {
        assert.strict.deepStrictEqual(cellOf('`p|q`'), `\`p${BS}|q\``)
        assert.strict.deepStrictEqual(chkSafe('`p|q`'), parsers.map(() => '<code>p|q</code>'))
        assert.strict.deepStrictEqual(cellOf(`\`p${BS}${BS}|q\``), `\`p${BS}${BS}${BS}|q\``)
        assert.strict.deepStrictEqual(chkSafe(`\`p${BS}${BS}|q\``), parsers.map(() => `<code>p${BS}${BS}|q</code>`))
        assert.strict.deepStrictEqual(chkSafe('``a`|`b``'), parsers.map(() => '<code>a`|`b</code>'))
    })

    it(`規則3(已知限制): mdCode之輸出放進表格, 其內之反斜線加直線少一個反斜線, 欄數不壞`, function() {
        assert.strict.deepStrictEqual(chkSafe(mdCode(`/a${BS}|b/`)), parsers.map(() => '<code>/a|b/</code>'))
        assert.strict.deepStrictEqual(chkSafe(mdCode('a|b')), parsers.map(() => '<code>a|b</code>'))
    })

    it(`規則4: 標籤起首之小於符號寫成實體, 顯示為原文; 其他小於符號原樣`, function() {
        assert.strict.deepStrictEqual(cellOf('Array<T> x < y'), 'Array&lt;T> x < y')
        chkText('Array<T> x < y', 'Array<T> x < y')
        for (let [v, c] of [['<b', '&lt;b'], ['<Z', '&lt;Z'], ['</', '&lt;/'], ['<!', '&lt;!'], ['<?', '&lt;?'], ['<1', '<1'], ['<=', '<='], ['<-', '<-'], ['<甲', '<甲'], ['< b', '< b'], ['<<b', '<&lt;b'], ['<', '<']]) {
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, c])
            chkText(v, v)
        }
    })

    it(`規則4: 標籤、結尾標籤、註解、緊接網址之標籤不影響鄰格與表後文字, 顯示為原文`, function() {
        for (let v of ['<script>', '</table>', '</td></tr>', '<!--', '<b>x', '<div>x</div>', '<https://a.b>', 'https://a.b/<script>', 'https://a.b/users/<id>', 'vue:<script>', '<![CDATA[', '<?php']) {
            chkText(v, v)
        }
    })

    it(`規則4: 已寫成反斜線加小於符號者亦為實體, 緊接網址時標籤不生效`, function() {
        assert.strict.deepStrictEqual(cellOf(`${BS}<b>`), '&lt;b>')
        chkText(`${BS}<b>`, '<b>')
        chkText(`https://a.b/${BS}<script>`, 'https://a.b/<script>')
        assert.strict.deepStrictEqual(cellOf(`${BS}< 1`), `${BS}< 1`)
        assert.strict.deepStrictEqual(cellOf(`${BS}${BS}<b>`), `${BS}${BS}&lt;b>`)
        chkText(`${BS}${BS}<b>`, `${BS}<b>`)
    })

    it(`規則4: 以標籤表示之換行顯示為文字, 不會換行`, function() {
        assert.strict.deepStrictEqual(cellOf('x<br>y'), 'x&lt;br>y')
        chkText('x<br>y', 'x<br>y')
    })

    it(`規則5: 行內程式碼內之小於符號不動; 跳脫之反引號、長度不符之反引號不是程式碼`, function() {
        assert.strict.deepStrictEqual(cellOf('`Array<T>` <b>'), '`Array<T>` &lt;b>')
        assert.strict.deepStrictEqual(chkSafe('`Array<T>`'), parsers.map(() => '<code>Array&lt;T&gt;</code>'))
        assert.strict.deepStrictEqual(cellOf('``a`<b>`` <i>'), '``a`<b>`` &lt;i>')
        assert.strict.deepStrictEqual(cellOf(`${BS}\`<b>\``), `${BS}\`&lt;b>\``)
        assert.strict.deepStrictEqual(cellOf('``<b>`'), '``&lt;b>`')
        assert.strict.deepStrictEqual(cellOf('`<b>``<i>`'), '`<b>``<i>`') //中間兩個反引號不是結尾
        assert.strict.deepStrictEqual(cellOf(`\`<b>${BS}\` <i>\``), `\`<b>${BS}\` &lt;i>\``) //程式碼內之反斜線不跳脫結尾
        for (let v of [`${BS}\`<script>\``, '``<script>`', '`<script>``</table>`', `\`<b>${BS}\` <script>\``, `${BS}\`\`<script>\`\``]) {
            chkSafe(v)
        }
    })

    it(`規則5: 粗體、連結、行內程式碼照留; 單純連結之後之行內程式碼不動`, function() {
        assert.strict.deepStrictEqual(chkSafe('**粗** [文](a.md) `x`'), parsers.map(() => '<strong>粗</strong> <a href="a.md">文</a> <code>x</code>'))
        for (let t of ['[a](b)', '[a]( b )', '[a](b/(c)/d)', '[a](b "c d")', `[a](b${BS}|c)`, '[a](b|c)', '[a](b "c|d")', '![a](b)', '[a] [b]', `${BS}](\``.slice(0, 3)]) {
            assert.strict.deepStrictEqual([t, cellOf(`${t} \`<T>\``).endsWith(' `<T>`')], [t, true])
        }
    })

    it(`規則6: 反引號可能落在連結之目標或標題內者, 行內程式碼內之標籤亦寫成實體`, function() {
        assert.strict.deepStrictEqual(cellOf('[a](b`)<script>`'), '[a](b`)&lt;script>`')
        for (let v of ['[a](b`)<script>`', '[a](b "x)`")<script>`', '[a](b \'`\')<script>`', '[a](b (`))<script>`', '![a](b`)</table>`', '[a](<1`>)<script>`', '[a](b(`))<script>`', `[a](b${BS})\`)<script>\``, '[z [a](b](c "x`")<script>`', '[a](b "[`")<script>`', '[a](\t`)<script>`', '[a](b(c)`)<script>`']) {
            assert.strict.deepStrictEqual([v, /<script|<\/table/.test(cellOf(v))], [v, false])
            chkSafe(v)
        }
    })

    it(`規則6: 「](」之後不是單純之目標者, 其後之行內程式碼亦改寫`, function() {
        for (let t of ['[a](b\'c)', '[a](b[c)', '[a](b]c)', '[a](<b>)', `[a](b${BS}c)`, '[a](b(c )', '[a](b', '[a](b c)', '[a](b "c[d")', '[a](b "c]d")', `[a](b "c${BS}d")`, '[a](b "c)', '[a](b \'c\')', '[a](b (c))']) {
            assert.strict.deepStrictEqual([t, cellOf(`${t} \`<T>\``).endsWith(' `&lt;T>`')], [t, true])
        }
    })

    it(`規則6: 有未成對之反引號而另有一段行內程式碼之內容含反引號者, 沒有左方括號亦寫成實體(markdown-it會誤判其後之程式碼)`, function() {
        let note = `圍欄 \`\`\` 與 ${mdCode('``')} 之例:${mdCode('a`<script>')}` //照說明先以mdCode包住者
        for (let v of ['``` ` `` ` ``</table>``', note, '``a`b`` `<script>` ```']) {
            assert.strict.deepStrictEqual([v, /<script|<\/table/.test(cellOf(v))], [v, false])
            chkSafe(v)
        }
        assert.strict.deepStrictEqual(cellOf('``a`b`` `<T>`'), '``a`b`` `<T>`') //反引號皆成對
        assert.strict.deepStrictEqual(cellOf('``` `x` `<T>`'), '``` `x` `<T>`') //程式碼之內容沒有反引號
        assert.strict.deepStrictEqual(chkSafe('``a`b`` `<T>`'), parsers.map(() => '<code>a`b</code> <code>&lt;T&gt;</code>'))
        assert.strict.deepStrictEqual(chkSafe('``` `x` `<T>`'), parsers.map(() => '``` <code>x</code> <code>&lt;T&gt;</code>'))
    })

    it(`規則6: 左方括號之後之行內程式碼內有「](」者, 其內之標籤亦寫成實體(marked會使連結先成立)`, function() {
        for (let v of ['[`a``](x)<script>`', '[甲``x](x()<script>``', '![`a``](x)</table>`', '[a `b` `c``](x)<script>`']) {
            assert.strict.deepStrictEqual([v, /<script|<\/table/.test(cellOf(v))], [v, false])
            chkSafe(v)
        }
        for (let v of ['`a](b` `<T>`', '`a](b` [ `<T>`', `${BS}[\`a](b\` \`<T>\``, '[ `a]b` `<T>`']) { //沒有左方括號、左方括號在後、已跳脫、沒有「](」
            assert.strict.deepStrictEqual(cellOf(v), v)
            chkSafe(v)
        }
    })

    it(`規則6: 網址後緊接反引號者, 行內程式碼內之標籤亦寫成實體(會自動連結網址之解析器把反引號算進網址)`, function() {
        assert.strict.deepStrictEqual(cellOf('https://a.b/`</table>`'), 'https://a.b/`&lt;/table>`')
        for (let v of [
            'https://a.b/`</table>`', 'http://a.b`<script>`', 'ftp://a.b/x`<script>`', 'www.a.b/`<script>`', 'WWW.A.B/`<script>`', '見https://a.b/甲`<script>`', '`z`https://a.b/`<script>`',
            'https://a.b/`x y` `<script>`', 'https://a.b/` `<script>`', 'https://a.b/``x`<script>`', `https://a.b/${BS}\`x\`<script>\``, //反引號之配對因網址吃掉一個而錯開
            'https://a.b/<T>`<script>`', 'https://a.b/(`<script>`)', 'https://a.b/\u{feff}`<script>`', 'https://`a@b.cc` `<script>`', 'a](https://a.b)`<script>`', '見https://a.b/甲，回傳`<script>`', //中間隔著文字而沒有空白者亦算
        ]) {
            assert.strict.deepStrictEqual([v, /<script|<\/table/.test(cellOf(v))], [v, false])
            chkSafe(v, parsersUrl)
        }
        for (let v of ['https://a.b/ `<T>`', 'https://a.b/\u{3000}`<T>`', 'https://a.b/ x`<T>`', '`https://a.b/<T>` `<T>`', '`https://a.b/`x`<T>`', 'a:/b`<T>`', 'a@b.cc`<T>`']) { //中間有空白、網址在程式碼內、不是網址
            assert.strict.deepStrictEqual(cellOf(v), v)
            chkSafe(v, parsersUrl)
        }
        assert.strict.deepStrictEqual(cellOf('https://a.b/`x`'), 'https://a.b/`x`') //沒有標籤者不受影響
    })

    //chkDefs, 文件另有同名之連結定義時, 標籤亦不生效
    let chkDefs = (v) => {
        for (let p of parsersUrl) {
            let { rows } = readTable(p.toHtml(`${mdTable(['h', 'i'], [[v, '鄰']])}\n\n[a]: /x\n`))
            assert.strict.deepStrictEqual([p.name, v, rows.map((r) => r.length), rows[1][1]], [p.name, v, [2, 2], '鄰'])
        }
    }

    it(`規則6: 已寫成連結之網址, 其後接行內程式碼者照原樣(中間有無文字皆同)`, function() {
        for (let v of [
            '[文件](https://a.b/x)`<T>`', '[文件](https://a.b/x)之`Array<T>`', '[文件](https://a.b/x)：回傳`Promise<T>`，不拋錯', '見[說明](http://a.b/x)、`<div>`', '![圖](https://a.b/x.png)`<img>`',
            '`<T>`，見[文件](https://a.b/x)之`x`', '[a](https://a.b/x)之`x`與`<T>`', '[a](https://a.b)、[b](https://c.d)之`<T>`', '[a](HTTPS://A.B)`<T>`', '[a]( https://a.b )`<T>`', '[a]( https://a.b)`<T>`', '[](https://a.b)`<T>`',
            '[a](https://a.b "說明")`<T>`', '[a](https://a.b/w_(c)/d)之`<T>`', `[a](https://a.b/c${BS}|d)\`<T>\``, '[`x`](https://a.b)`<T>`', '[見https://c.d/](https://a.b)`<T>`', '[a](https://a.b/https://c.d)`<T>`', '*[a*](https://a.b/(c))`<T>`', 'https://c.d/ [a](https://a.b)`<T>`', '(x)[a](https://a.b)`<T>`',
        ]) {
            assert.strict.deepStrictEqual(cellOf(v), v)
            chkSafe(v, parsersUrl)
            chkDefs(v)
        }
        assert.strict.deepStrictEqual(chkSafe('[文](https://a.b)`<T>`', parsersUrl), parsersUrl.map(() => '<a href="https://a.b">文</a><code>&lt;T&gt;</code>'))
    })

    it(`規則6: 連結之後另有網址, 或連結之寫法不單純而未必成立者, 行內程式碼內之標籤仍寫成實體`, function() {
        for (let v of [
            '[a]( https://a.b )https://c.d`<script>`', '[a](https://a.b)https://c.d`<script>`', '[a](https://a.b)www.c.d`<script>`', '[a](https://a.b)](https://c.d)`<script>`', //連結之後另有網址
            '(http://a)[x](http://a)`<script>`', 'http://a[x](http://a)`<script>`', 'http://a/[x `y`](http://a)`<script>`', 'www.a[x](http://a)之`<script>`', //其前緊接網址
            '[b][a](http://a)`<script>`', '[b][a](http://a)之`<script>`', //前一個方括號與之合為一個連結
            '[x [y] z](http://a)`<script>`', `*[a*${BS}]](http://a)\`<script>\``, '*[a* `]`](http://a)`<script>`', //方括號內另有方括號
            '[``y`z``](https://www.)a`<script>`', //方括號內之程式碼含反引號
            '~[a~](http://a)之`<script>`', '~~[a](http://a~~http://c)`<script>`', '[a](http://a/~b)`<script>`', //波浪號
            '*[a*](http://a/(b(c)))之`<script>`', //圓括號二層
            '[a](ftp://a)`<script>`', '[a](www.a.b)`<script>`', '[a](http://a "http://b")`<script>`', //不是http、https, 或標題內另有網址
        ]) {
            assert.strict.deepStrictEqual([v, /<script/.test(cellOf(v))], [v, false])
            chkSafe(v, parsersUrl)
            chkDefs(v)
        }
    })

    it(`規則4: 連結與圖片之網址以小於與大於符號包住者改寫為不包住, 各解析器所得之網址與直接放入者相同`, function() {
        let cs = {
            '[文件](<https://a.b/c>)': '[文件](https://a.b/c)',
            '[規格](<docs/a b.md>)': '[規格](docs/a%20b.md)',
            '![圖](<img/a b.png>)': '![圖](img/a%20b.png)',
            '[a](</x y/z>)': '[a](/x%20y/z)',
            '[a](<?q=1 2>)': '[a](?q=1%202)',
            '[a](<!z>)': '[a](!z)',
            '[a](<docs/a b.md> "說明(一)")': '[a](docs/a%20b.md "說明(一)")',
            '[a]( <docs/a b.md>  )': '[a](docs/a%20b.md  )',
            '[a](<docs/a (1).md>)': '[a](docs/a%20(1).md)',
            '[a](<docs/a\u3000b.md>)': '[a](docs/a%E3%80%80b.md)',
            '[a](<x|y z>)': `[a](x${BS}|y%20z)`,
            [`[a](<x${BS}|y z>)`]: `[a](x${BS}|y%20z)`,
            '[a](<https://a.b/c?d=1&e=2 3#f>)': '[a](https://a.b/c?d=1&e=2%203#f)',
            '[`fs`](<docs/a b.md>)': '[`fs`](docs/a%20b.md)',
            '甲 [a](<x y>)、[b](<z w>)': '甲 [a](x%20y)、[b](z%20w)',
            '[a](<https://a.b/c d>)[b](<z w>)': '[a](https://a.b/c%20d)[b](z%20w)', //緊接在已寫成連結之網址之後, 不算緊接網址
            '[a](<https://a.b/c>)[b](<z w>)': '[a](https://a.b/c)[b](z%20w)', //同上, 網址內沒有空白
            '[![圖](<i j.png>)](<k l>)': '[![圖](i%20j.png)](&lt;k l>)',
        }
        for (let [v, exp] of Object.entries(cs)) {
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, exp])
            assert.strict.deepStrictEqual(cellOf(exp), exp)
            let urls = (h) => [...h.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1].replace(/%E3%80%80$/, ''))
            let raw = `| h |\n| --- |\n| ${v.split(`${BS}|`).join('|').split('|').join(`${BS}|`)} |`
            for (let [k, h] of chkSafe(v).entries()) {
                assert.strict.ok(urls(h).length > 0)
                if (!v.startsWith('[!')) {
                    assert.strict.deepStrictEqual([v, parsers[k].name, urls(h)], [v, parsers[k].name, urls(parsers[k].toHtml(raw))])
                }
            }
        }
    })

    it(`規則4: 包住之網址不是連結, 或寫法不單純者不改寫, 其小於符號寫成實體`, function() {
        let vs = [
            '](<x y>)', `${BS}[a](<x y>)`, `[a${BS}](<x y>)`, '`[a`](<x y>)', '[a] ](<x y>)', '[a](<x y> z)', '[a](<x y>"t")', '[a](<x y>', '[a](<x y', '[a](<x y> "t"', //不是連結
            '[a](<x [1]>)', '[a](<x"y>)', '[a](<x\'y>)', '[a](<x`y>)', `[a](<x${BS}y>)`, '[a](<x(y>)', '[a](<x)y>)', '[a](<x)y(z>)', '[a](<x((y))>)', '[a](<x\ty>)', '[a](<x\x7fy>)', '[a](<x< y>)', //網址不單純
            '[a](<x y> \'t\')', '[a](<x y> (t))', '[a](<x y> "t[")', '[z][a](<x y>)', 'http://q[a](<x y>)', 'http://q`c`[a](<x y>)', //標題不單純, 或其前緊接方括號或網址
            '[[1] a](<x y>)', '[![a](x.png)](<x y>)', //連結之文字內另有方括號
        ]
        for (let v of ['javascript:x y', 'JavaScript:x', 'vbscript:x y', 'file:///c/x y', 'data:text/html,x y']) { //解析器不視為連結之網址, 改寫後亦不得成為連結
            assert.strict.deepStrictEqual([v, cellOf(`[a](<${v}>)`)], [v, `[a](&lt;${v}>)`])
            chkSafe(`[a](<${v}>)`)
        }
        assert.strict.deepStrictEqual(cellOf('[a](<files/data: x>)'), '[a](files/data:%20x)') //只看起首
        for (let v of vs) {
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, v.replace('(<x', '(&lt;x')])
            chkSafe(v)
        }
        for (let v of ['[a](<./x y>)', '[a](<#x>)', '[a](<1 2>)', '[a](<甲 乙>)', '[a](x%20y)']) { //起首不會被當成標籤者原樣
            assert.strict.deepStrictEqual(cellOf(v), v)
        }
        assert.strict.deepStrictEqual([cellOf('[a](<x y  >)'), cellOf('[a](<x y\u3000>)')], ['[a](x%20y)', '[a](x%20y)']) //尾端空白去掉(同markdown-it; marked直接放入者則留)
        assert.strict.deepStrictEqual(cellOf('[a](<x y>) `<T>`'), '[a](x%20y) `&lt;T>`') //該格之行內程式碼仍依規則6①
    })

    it(`規則6: 行內程式碼之內容含其前已出現之強調記號, 而其一部分會被marked第18版當成連結者, 其內之標籤寫成實體`, function() {
        let ent = [
            '[a](/x "(t")*`)</table>*`', '[a](/x "(t")_`)</table>_`', '[a](/x "(t")~`)</table>~`', '[a](/x "t)(")*`)</table>*`', '*[a](/x "((t)")`)</table>*`', //標題內有未成對之左圓括號
            '*``*</table>[``][a]', '_``_</table>[``][a]', '~``~</table>[``][a]', '*``[``][a] `*</table>`', //兩個以上之反引號, 內容含左方括號, 其後緊接「][」
        ]
        for (let v of ent) {
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, v.replace('</table>', '&lt;/table>')])
            chkSafe(v)
        }
        let keep = [
            '[a](/x "說明(一)")*`)<T>*`', '[a](/x "(t")`)<T>*`', '[a](/x "(t")*`)<T>`', '[a](/x "(t")*`<T>*`', '[a](/x "(t")*`)<T>_`', '(t *`)<T>*`',
            '``*<T>[``][a]', '*``<T>[``][a]', '*``*<T>``][a]', '*``*<T>[`` ][a]', '*`*<T>[`][a]',
        ]
        for (let v of keep) {
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, v])
        }
    })

    it(`規則6: 左方括號之後之行內程式碼內有「][」, 而有兩個以上之反引號者, 其內之標籤亦寫成實體(文件另有該連結定義時marked以較短者配對)`, function() {
        for (let v of ['[``][a]]</table>``*]', '[`][a]``</table>`', '[x ``][a]</table>``', `${BS}[` + '``][a]</table>``']) {
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, v.replace('</table>', '&lt;/table>')])
            chkSafe(v)
            chkDefs(v)
        }
        for (let v of ['[x] `a[0][1] <T>`', '``a[0][1] <T>``', '``][a]<T>``', '[x] ``a[0] <T>``']) { //單個反引號且內容沒有反引號, 或其前沒有左方括號, 或沒有「][」
            assert.strict.deepStrictEqual([v, cellOf(v)], [v, v])
        }
    })

    it(`規則6: 有左方括號而另有未成對之反引號者, 行內程式碼內之標籤亦寫成實體(markdown-it會誤判該程式碼)`, function() {
        for (let v of ['[`<script>` `', '[`</table>` ``', '`` [`<script>`', '[a `<script>` b ` c']) {
            assert.strict.deepStrictEqual([v, /<script|<\/table/.test(cellOf(v))], [v, false])
            chkSafe(v)
        }
        assert.strict.deepStrictEqual(cellOf('`<T>` `'), '`<T>` `') //沒有左方括號
        assert.strict.deepStrictEqual(cellOf('[`<T>`'), '[`<T>`') //反引號皆成對
        assert.strict.deepStrictEqual(chkSafe('`<T>` `'), parsers.map(() => '<code>&lt;T&gt;</code> `'))
        assert.strict.deepStrictEqual(chkSafe('[`<T>`'), parsers.map(() => '[<code>&lt;T&gt;</code>'))
    })

    it(`規則7: 值轉文字同getCsvStrFromData之儲存格(空值、物件、陣列為空格)`, function() {
        for (let v of [null, undefined, NaN, {}, [1], [], new Date(0), '']) {
            assert.strict.deepStrictEqual(mdTable(['h'], [[v]]), '| h |\n| --- |\n|  |')
        }
        assert.strict.deepStrictEqual([true, false, Infinity, 1.23456789, 0, 5n].map(cellOf), ['true', 'false', 'Infinity', '1.23456789', '0', '5'])
        for (let v of [null, undefined, NaN, {}, [1], true, false, Infinity, -Infinity, 1.23456789, 0, -0, 5n, Symbol('s')]) {
            assert.strict.deepStrictEqual(`${cellOf(v)}\r\n`, getCsvStrFromData([[v, 1]], false).replace(',1', ''))
        }
        for (let h of hostileValues()) {
            assert.strict.ok(cellOf(h.value) === '', h.name)
        }
    })

    it(`規則8: 格數少於欄名者右側補空格, 陣列之空位為空格`, function() {
        assert.strict.deepStrictEqual(mdTable(['a', 'b', 'c'], [['x'], [], ['x', 'y', 'z']]), '| a | b | c |\n| --- | --- | --- |\n| x |  |  |\n|  |  |  |\n| x | y | z |')
        let sparse = ['x', 'b']
        delete sparse[0]
        let r = mdTable(sparse, [sparse])
        assert.strict.deepStrictEqual(r, '|  | b |\n| --- | --- |\n|  | b |')
        assert.strict.deepStrictEqual(readTable(parsers[0].toHtml(r)).rows, [['', 'b'], ['', 'b']])
    })

    it(`規則8: 格數多於欄名者拋錯, 不丟資料`, function() {
        assert.throws(() => mdTable(['a'], [[1, 2]]), { message: 'invalid rows[0]: must not have more cells than heads' })
        assert.throws(() => mdTable(['a', 'b'], [[1, 2], [1, 2, undefined]]), { message: 'invalid rows[1]: must not have more cells than heads' })
    })

    it(`規則9: heads、rows、某列無效者拋固定訊息, 依此先後檢查`, function() {
        for (let v of [[], 'a', null, undefined, 5, {}, { 0: 'a', length: 1 }, revoked([])]) {
            assert.throws(() => mdTable(v, null), (err) => err instanceof Error && err.message === 'invalid heads: must be a non-empty array')
        }
        for (let v of [null, undefined, 'a', {}, 5, revoked([])]) {
            assert.throws(() => mdTable(['a'], v), (err) => err instanceof Error && err.message === 'invalid rows: must be an array')
        }
        assert.throws(() => mdTable(['a']), { message: 'invalid rows: must be an array' })
        assert.throws(() => mdTable(['a'], ['x']), { message: 'invalid rows[0]: must be an array' })
        assert.throws(() => mdTable(['a'], [['x'], null]), { message: 'invalid rows[1]: must be an array' })
        assert.throws(() => mdTable(['a'], [['x'], revoked([])]), { message: 'invalid rows[1]: must be an array' })
        assert.throws(() => mdTable(['a'], new Array(2)), { message: 'invalid rows[0]: must be an array' }) //空位不略過
    })

    it(`規則9: 讀取拋錯或長度不可信之陣列拋固定訊息, 不洩漏原錯誤`, function() {
        let badLen = (n) => new Proxy([1, 2], { get: (t, k, r) => (k === 'length' ? n : Reflect.get(t, k, r)) })
        let msgOf = (name) => (err) => err instanceof Error && err.message === `invalid ${name}: must be a readable array`
        for (let mk of [() => withGetter([0, 1], '1'), () => partialProxy([1, 2], [], ['length']), () => badLen(NaN), () => badLen(1), () => badLen(1e10)]) {
            assert.throws(() => mdTable(mk(), []), msgOf('heads'))
            assert.throws(() => mdTable(['a', 'b'], mk()), (err) => err.message === 'invalid rows: must be a readable array' || err.message === 'invalid rows[0]: must be an array')
            assert.throws(() => mdTable(['a', 'b'], [['x'], mk()]), msgOf('rows[1]'))
        }
        assert.throws(() => mdTable(['a'], withGetter([0], '0')), msgOf('rows'))
    })

    it(`規則10: opt非一般物件、aligns非陣列或讀取拋錯者視為未給, 其餘值之欄不指定`, function() {
        let exp = '| a | b |\n| --- | --- |'
        for (let o of [undefined, null, {}, 'right', [], { aligns: 'right' }, { aligns: null }, { aligns: 5 }, { aligns: {} }, { aligns: [] }, { aligns: ['中', 'LEFT'] }, { aligns: [['left'], 'constructor'] }, { aligns: revoked([]) }, { aligns: withGetter(['left', 'x'], '1') }, withGetter({}, 'aligns'), revoked({}), Object.create({ aligns: ['left'] })]) {
            assert.strict.deepStrictEqual(mdTable(['a', 'b'], [], o), exp)
        }
        assert.strict.deepStrictEqual(mdTable(['a', 'b', 'c'], [], { aligns: ['中', 'right', null, 'left'] }), '| a | b | c |\n| --- | ---: | --- |')
    })

    it(`規則10: aligns只讀欄數內之元素: 其後之元素為存取器者不呼叫, 讀取即拋錯或長度極大(稀疏)者不影響`, function() {
        let n = 0
        let far = ['left', 'right']
        Object.defineProperty(far, 2, {
            get() {
                n++
                throw new Error('x')
            },
            enumerable: true,
        })
        let long = ['left', 'right']
        long.length = 2 ** 32 - 1
        for (let aligns of [far, long]) {
            assert.strict.deepStrictEqual(mdTable(['a', 'b'], [], { aligns }), '| a | b |\n| :--- | ---: |')
        }
        assert.strict.strictEqual(n, 0)
    })

    it(`規則10: opt.debug時提示非預期之aligns與其內之值, 訊息不含所給之值`, function() {
        let run = (aligns) => {
            getOptReader.resetWarned()
            let msgs = []
            mdTable(['a', 'b'], [], { aligns, debug: true, funLog: (m, o) => msgs.push([m, o]) })
            getOptReader.resetWarned()
            return msgs
        }
        assert.strict.deepStrictEqual(run('right'), [[`[wsemi mdTable] invalid opt.aligns: must be an array of 'left', 'center', 'right', using default no alignment`, { fn: 'wsemi mdTable', reason: 'invalid', key: 'aligns' }]])
        assert.strict.deepStrictEqual(run(['left', '中']), [[`[wsemi mdTable] invalid opt.aligns[1]: must be one of 'left', 'center', 'right', ignored`, { fn: 'wsemi mdTable', reason: 'invalid', key: 'aligns[1]' }]])
        assert.strict.deepStrictEqual(run(['', null]), [])
        assert.strict.deepStrictEqual(run([undefined, 'center']), [])
        assert.strict.deepStrictEqual(run(['left', 'right', '中']), []) //超出欄數者不看
    })

    it(`規則11: 固定種子之隨機危險文字, 各解析器之欄數、列數、鄰格、表後文字皆不受影響, 再放一次結果不變`, function() {
        let rnd = genRnd(20261224)
        let stat = { bar: 0, code: 0, tag: 0 }
        for (let i = 0; i < 1500; i++) {
            let v = genDanger(rnd)
            chkSafe(v, v.includes('~') ? parsers.filter((p) => p.name !== 'marked') : parsers) //第4版marked對緊鄰行內程式碼之波浪號另有誤判, 見規則帳本之已知限制
            let c = cellOf(v)
            assert.strict.deepStrictEqual(cellOf(c), c)
            stat.bar += v.includes('|') ? 1 : 0
            stat.code += /(^|[^`])(`+)[^`]+\2(?!`)/.test(v) ? 1 : 0
            stat.tag += /<[a-z/!?]/.test(v) ? 1 : 0
        }
        assert.strict.ok(stat.bar > 300 && stat.code > 100 && stat.tag > 300, JSON.stringify(stat)) //語料確有走到各分支
    })

    it(`規則11: 固定種子之隨機文字(偏重反引號、方括號、圓括號、引號與標籤之交錯)`, function() {
        let rnd = genRnd(3)
        let frags = ['`', '`', '``', '<script>', '</table>', '](', '](', '[a', '[', ']', ')', ')', '(', '"', '"', '\'', ' ', 'b', BS, '|', '!']
        for (let i = 0; i < 1500; i++) {
            chkSafe(genDanger(rnd, 12, frags))
        }
        for (let i = 0; i < 1500; i++) {
            chkSafe(`[a](${genDanger(rnd, 5, frags)}\`${genDanger(rnd, 3, frags)})<script>${genDanger(rnd, 3, frags)}\``) //反引號落在連結之目標或標題內
        }
    })

    it(`規則11: 固定種子之隨機文字(偏重網址、各長度之反引號與標籤之交錯, 有無方括號各半)`, function() {
        let rnd = genRnd(127)
        let frags = ['`', '`', '``', '``', '```', '<script>', '</table>', '<b>', 'x', ' ', '甲', BS, '|']
        let brs = ['[', ']', '](', '()', ')', '(']
        let urls = ['https://a.b/', 'http://a.b', 'www.a.b', 'https://', 'a@b.cc', '/', '.']
        for (let i = 0; i < 3000; i++) {
            chkSafe(genDanger(rnd, 12, i % 2 ? frags : [...frags, ...brs]))
            chkSafe(genDanger(rnd, 12, [...frags, ...urls, ...(i % 2 ? brs : [])]), parsersUrl)
        }
    })

    it(`規則11: 固定種子之隨機文字(偏重連結之後接行內程式碼), 文件另有同名之連結定義者亦不受影響`, function() {
        let rnd = genRnd(27)
        let pick = (arr) => arr[rnd(arr.length)]
        let stat = { keep: 0, ent: 0 }
        let frags = ['a', 'x ', '甲', '*', '**', '_', '[', ']', '(', ')', '!', BS, '`y`', '``y`z``', 'http://z', 'www.z.w', '[a]', '[b][a]', '：', '|', '"', '>']
        let parts = ['b', 'b.c', '/', '(', ')', '(c)', '(c(d))', '*', '_', 'http://q', '甲', '|', '&#41;', ' ', '~']
        let link = () => `[${genDanger(rnd, 2, frags)}](${pick(['http://', 'https://', 'https://www.', 'www.', 'x'])}${genDanger(rnd, 3, parts)}${pick(['', '', ' "t"', ' "*"'])})`
        for (let i = 0; i < 3000; i++) {
            let v = `${rnd(2) ? genDanger(rnd, 2, frags) : ''}${link()}${rnd(2) ? genDanger(rnd, 2, frags) : ''}\`<script>\`${rnd(3) ? '' : genDanger(rnd, 2, frags)}`
            let c = cellOf(v)
            chkSafe(v, v.includes('~') ? parsersUrl.filter((p) => p.name !== 'marked') : parsersUrl)
            chkDefs(v)
            assert.strict.deepStrictEqual(cellOf(c), c)
            if (/\]\(https?:[^`]*`/.test(c)) {
                stat[c.includes('<script') ? 'keep' : 'ent']++
            }
        }
        assert.strict.ok(stat.keep > 300 && stat.ent > 300, JSON.stringify(stat)) //兩種處置皆有走到
    })

    it(`規則12: 耗時隨長度線性成長(長段空白、反斜線、各長度之反引號、大量連結、連續之非空白文字)`, function() {
        let gens = {
            space: (n) => `a${' '.repeat(n)}b`,
            backslash: (n) => `\`${BS.repeat(n)}x\``,
            ticks: (n) => Array.from({ length: Math.floor(Math.sqrt(2 * n)) }, (_, k) => '`'.repeat(k + 1)).reverse().join('x'),
            pair: (n) => '`x` '.repeat(n / 4),
            link: (n) => '[a]('.repeat(n / 4),
            restart: (n) => '[`<b>`'.repeat(n / 6) + '``',
            run: (n) => 'a`x`'.repeat(n / 4),
            urlLink: (n) => `http://a${'[a](http://b)'.repeat(n / 13)}`,
            wrap: (n) => '[a](<x y>)'.repeat(n / 10),
            wrapOpen: (n) => '[a](<x '.repeat(n / 7),
            cut: (n) => `*${'``*[``][ '.repeat(n / 10)}`,
            linkRun: (n) => `${'[a](http://b)'.repeat(n / 13)}\`<b>\``,
        }
        for (let [k, gen] of Object.entries(gens)) {
            let run = (n) => {
                let rows = [[gen(n)]]
                return minCpuUs(() => mdTable(['h'], rows))
            }
            let { ok, msg } = scaleOk(run(16000), run(128000), 24, 4000)
            assert.strict.ok(ok, `${k}: ${msg}`)
        }
    })

    it(`JSDoc之範例可執行且結果相符`, function() {
        let rs = readExample('mdTable', mdTable)
        assert.strict.deepStrictEqual(rs.length, 4)
        for (let { got, expected } of rs) {
            assert.strict.deepStrictEqual(got, expected)
        }
    })

})
