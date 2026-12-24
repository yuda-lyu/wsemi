import assert from 'assert'
import mdCodeBlock from '../src/mdCodeBlock.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'
import { parsers, genRnd, genDanger, decode, readExample } from './tools/mdKit.mjs'
import { minCpuUs, scaleOk } from './tools/workScale.mjs'


//規格: sgud/rule/rulebook_md.md R-MD-CODE-01, 各案標明對應之規則


//chkShow, 以各解析器確認: 恰為一個程式碼區塊, 顯示之文字為exp, 其後之章節不受影響; 第4版marked把內容結尾之一個空行去掉、空區塊顯示一個換行, 為其自身行為
let chkShow = (v, exp, opt = {}, ps = parsers) => {
    let cls = opt.lang ? ` class="language-${opt.lang}"` : ''
    for (let p of ps) {
        let h = p.toHtml(`前文\n\n${mdCodeBlock(v, opt)}\n## 後章\n`)
        let m = h.match(/^<p>前文<\/p>\n<pre><code([^>]*)>([^<]*)<\/code><\/pre>\n<h2>後章<\/h2>\n$/)
        assert.strict.ok(m !== null, `${p.name} ${JSON.stringify(v)} ${JSON.stringify(h)}`)
        assert.strict.deepStrictEqual([m[1], decode(m[2])], [cls, p.name === 'marked' ? `${exp.replace(/\n{1,2}$/, '')}\n` : exp], p.name)
    }
}


describe(`mdCodeBlock`, function() {

    it(`規則8: 以三個反引號包住, 結尾沒有換行`, function() {
        assert.strict.deepStrictEqual(mdCodeBlock('a\nb'), '```\na\nb\n```')
        chkShow('a\nb', 'a\nb\n')
    })

    it(`規則8: 結尾已有換行者不多出一個空行`, function() {
        assert.strict.deepStrictEqual(mdCodeBlock('a\n'), mdCodeBlock('a'))
        assert.strict.deepStrictEqual(mdCodeBlock('a\n\n'), '```\na\n\n```')
        assert.strict.deepStrictEqual(mdCodeBlock('\n  a'), '```\n\n  a\n```') //前面之空行與縮排照留
    })

    it(`規則8: 內容含圍欄者用更多反引號, 不提前結束`, function() {
        let v = '```json\n{}\n```'
        assert.strict.deepStrictEqual(mdCodeBlock(v, { lang: 'json' }), '````json\n```json\n{}\n```\n````')
        chkShow(v, `${v}\n`, { lang: 'json' })
        assert.strict.deepStrictEqual(mdCodeBlock('a`````b').split('\n')[0], '``````')
        assert.strict.deepStrictEqual(mdCodeBlock('a``b').split('\n')[0], '```')
        chkShow('   `````', '   `````\n')
    })

    it(`規則8: 內容之波浪號圍欄原樣`, function() {
        assert.strict.deepStrictEqual(mdCodeBlock('~~~\nx'), '```\n~~~\nx\n```')
        chkShow('~~~\nx', '~~~\nx\n')
    })

    it(`規則9: 沒有內容者為空的程式碼區塊, 不是空字串`, function() {
        for (let v of ['', null, undefined, NaN, {}, [], [1]]) {
            assert.strict.deepStrictEqual(mdCodeBlock(v), '```\n```')
        }
        assert.strict.deepStrictEqual(mdCodeBlock(), '```\n```')
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, mdCodeBlock(h.value)], [h.name, '```\n```'])
        }
        chkShow('', '')
    })

    it(`規則9: 數字、布林轉為文字`, function() {
        assert.strict.deepStrictEqual([5, true, 7n].map((v) => mdCodeBlock(v)), ['```\n5\n```', '```\ntrue\n```', '```\n7\n```'])
    })

    it(`規則10: \\r\\n與單獨之\\r統一成\\n`, function() {
        assert.strict.deepStrictEqual(mdCodeBlock('a\r\nb\rc\r'), '```\na\nb\nc\n```')
        assert.strict.deepStrictEqual(mdCodeBlock('a\r\n\r\nb'), '```\na\n\nb\n```')
    })

    it(`規則11: 語言標記, 非預期者視為未給`, function() {
        for (let lang of ['json', 'c++', 'c#', '中文', 'shell-session', '~']) {
            assert.strict.deepStrictEqual(mdCodeBlock('a', { lang }), `\`\`\`${lang}\na\n\`\`\``)
        }
        for (let opt of [undefined, null, 'json', [], {}, { lang: 'a b' }, { lang: 5 }, { lang: 'a`b' }, { lang: 'a\nb' }, { lang: ' json' }, { lang: null }, { lang: '' }, { lang: ['js'] }, withGetter({}, 'lang'), revoked({}), Object.create({ lang: 'js' })]) {
            assert.strict.deepStrictEqual(mdCodeBlock('a', opt), '```\na\n```')
        }
    })

    it(`規則11: opt.debug時提示非預期之語言標記, 訊息不含所給之值`, function() {
        getOptReader.resetWarned()
        let msgs = []
        mdCodeBlock('a', { lang: 'a b', debug: true, funLog: (m, o) => msgs.push([m, o]) })
        getOptReader.resetWarned()
        assert.strict.deepStrictEqual(msgs, [[`[wsemi mdCodeBlock] invalid opt.lang: must be a string without whitespace or backticks, using default ''`, { fn: 'wsemi mdCodeBlock', reason: 'invalid', key: 'lang' }]])
    })

    it(`規則12: 固定種子之隨機危險文字, 各解析器皆逐字顯示且其後之章節不受影響`, function() {
        let rnd = genRnd(77)
        for (let i = 0; i < 2000; i++) {
            let v = genDanger(rnd)
            let exp = v.replace(/\r\n|\r/g, '\n')
            exp += exp === '' || exp.endsWith('\n') ? '' : '\n'
            chkShow(v, exp, {}, v.includes('\t') ? parsers.filter((p) => p.name !== 'marked') : parsers) //第4版marked把Tab換成四格空格
        }
    })

    it(`規則12: 大量反引號不溢位, 耗時隨長度線性成長`, function() {
        for (let gen of [(n) => '`x'.repeat(n / 2), (n) => '`'.repeat(n), (n) => 'a\r\n'.repeat(n / 3)]) {
            let run = (n) => {
                let s = gen(n)
                return minCpuUs(() => mdCodeBlock(s))
            }
            let { ok, msg } = scaleOk(run(16000), run(128000), 24, 4000)
            assert.strict.ok(ok, msg)
        }
        assert.strict.deepStrictEqual(mdCodeBlock('`x'.repeat(300000)).slice(0, 5), '```\n`')
    })

    it(`JSDoc之範例可執行且結果相符`, function() {
        let rs = readExample('mdCodeBlock', mdCodeBlock)
        assert.strict.deepStrictEqual(rs.length, 3)
        for (let { got, expected } of rs) {
            assert.strict.deepStrictEqual(got, expected)
        }
    })

})
