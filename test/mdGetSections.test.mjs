import assert from 'assert'
import markdownit from 'markdown-it'
import mdGetSections from '../src/mdGetSections.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'
import { genRnd, readExample } from './tools/mdKit.mjs'
import { minCpuUs, scaleOk } from './tools/workScale.mjs'


//規格: sgud/rule/rulebook_md.md R-MD-SECTION-01, 各案標明對應之規則


let BOM = String.fromCodePoint(0xfeff)
let LS = String.fromCodePoint(0x2028)
let MD = '前言\n\n## 甲\n文\n### 乙\nx\n## 丙\n'

//titles, 各標題之「級數 標題」(不含level 0之節)
let titles = (md, level = 6) => mdGetSections(md, { level }).filter((s) => s.level > 0).map((s) => `${s.level} ${s.title}`)

//chkCut, 各節依序相接即為原文, 起訖位置與內文皆與原文相符
let chkCut = (md, opt) => {
    let rs = mdGetSections(md, opt)
    let p = 0
    for (let [i, s] of rs.entries()) {
        assert.strict.deepStrictEqual(Object.keys(s), ['level', 'title', 'text', 'body', 'start', 'end'])
        assert.strict.deepStrictEqual([s.start, s.text], [p, md.slice(s.start, s.end)], JSON.stringify(md))
        assert.strict.ok(s.end > s.start, JSON.stringify(md))
        assert.strict.deepStrictEqual(s.body, s.level === 0 ? s.text : s.text.replace(/^[^\r\n]*(\r\n|\r|\n|$)/, ''), JSON.stringify(md))
        assert.strict.deepStrictEqual(s.level === 0 ? [i, s.title] : [], s.level === 0 ? [0, ''] : [])
        p = s.end
    }
    assert.strict.deepStrictEqual(p, md.length, JSON.stringify(md))
    return rs
}

//headsOf, markdown-it所見之標題(以#起首者)
//  markdown-it 14.4.0起標題前後之全形空格等保留, 先前之版本去掉; 與其比對者兩邊都先經trims, 不依賴所裝之版本, 該等空白之處置由規則6之案驗
let mi = markdownit()
let headsOf = (md) => {
    let ts = mi.parse(md, {})
    return ts.map((t, i) => (t.type === 'heading_open' && t.markup[0] === '#' ? `${t.tag[1]} ${ts[i + 1].content}` : '')).filter(Boolean)
}
let trims = (ts) => ts.map((s) => `${s.slice(0, 2)}${s.slice(2).trim()}`)


describe(`mdGetSections`, function() {

    it(`規則1: 依標題切成依序相接之各節, 第一個標題之前之內容為level 0之節`, function() {
        assert.strict.deepStrictEqual(mdGetSections(MD), [
            { level: 0, title: '', text: '前言\n\n', body: '前言\n\n', start: 0, end: 4 },
            { level: 2, title: '甲', text: '## 甲\n文\n### 乙\nx\n', body: '文\n### 乙\nx\n', start: 4, end: 19 },
            { level: 2, title: '丙', text: '## 丙\n', body: '', start: 19, end: 24 },
        ])
        assert.strict.deepStrictEqual(chkCut('## 甲').map((s) => [s.level, s.title, s.body]), [[2, '甲', '']]) //開頭即標題者沒有level 0之節
        assert.strict.deepStrictEqual(chkCut('只有內文').map((s) => [s.level, s.text]), [[0, '只有內文']])
        assert.strict.deepStrictEqual(chkCut('\n').map((s) => [s.level, s.text]), [[0, '\n']])
    })

    it(`規則2: 只在第opt.level級以內之標題切開, 依序分割而不重複`, function() {
        assert.strict.deepStrictEqual(chkCut(MD, { level: 3 }).map((s) => [s.level, s.title, s.body]), [[0, '', '前言\n\n'], [2, '甲', '文\n'], [3, '乙', 'x\n'], [2, '丙', '']])
        let md = '# 1\n## 2\n### 3\n#### 4\n##### 5\n###### 6\n'
        for (let level of [1, 2, 3, 4, 5, 6]) {
            assert.strict.deepStrictEqual(chkCut(md, { level }).map((s) => s.title), ['1', '2', '3', '4', '5', '6'].slice(0, level))
        }
    })

    it(`規則2: opt.level收數字字串; 非預期者與opt非一般物件者用預設2`, function() {
        let ts = (opt) => mdGetSections(MD, opt).map((s) => s.title)
        for (let v of [3, '3', 3.0]) {
            assert.strict.deepStrictEqual(ts({ level: v }), ['', '甲', '乙', '丙'])
        }
        for (let opt of [undefined, null, 'x', 3, [], {}, { level: 0 }, { level: 7 }, { level: 2.5 }, { level: 'x' }, { level: '' }, { level: null }, { level: NaN }, { level: Infinity }, { level: [3] }, { level: true }, withGetter({}, 'level'), revoked({}), Object.create({ level: 3 })]) {
            assert.strict.deepStrictEqual(ts(opt), ['', '甲', '丙'])
        }
    })

    it(`規則2: opt.debug時提示非預期之level, 訊息不含所給之值`, function() {
        getOptReader.resetWarned()
        let msgs = []
        mdGetSections(MD, { level: 7, debug: true, funLog: (m, o) => msgs.push([m, o]) })
        getOptReader.resetWarned()
        assert.strict.deepStrictEqual(msgs, [[`[wsemi mdGetSections] invalid opt.level: must be an integer from 1 to 6, using default 2`, { fn: 'wsemi mdGetSections', reason: 'invalid', key: 'level' }]])
    })

    it(`規則3: 篩選或改寫後可再接回, 其餘內容不變`, function() {
        assert.strict.deepStrictEqual(mdGetSections(MD).filter((s) => s.title !== '甲').map((s) => s.text).join(''), '前言\n\n## 丙\n')
    })

    it(`規則4: 程式碼區塊內之#不算標題`, function() {
        assert.strict.deepStrictEqual(titles('```\n## 關聯\n```\n## 真\n'), ['2 真'])
        assert.strict.deepStrictEqual(titles('~~~ js`x\n## 關聯\n~~~\n## 真\n'), ['2 真'])
        assert.strict.deepStrictEqual(titles('````\n```\n## 關聯\n````  \n## 真\n'), ['2 真']) //結尾圍欄之個數須不少於起始
        assert.strict.deepStrictEqual(titles('```\n~~~\n## 關聯\n`````\n## 真\n'), ['2 真']) //記號須相同
        assert.strict.deepStrictEqual(titles('```\n## 關聯\n``` x\n## 仍在內\n   ```\t\n## 真\n'), ['2 真']) //結尾圍欄之後不可有其他文字
        assert.strict.deepStrictEqual(titles('``` a`b\n## 真\n```\n## 也真\n'), ['2 真', '2 也真']) //起始圍欄之說明文字含反引號者不是圍欄, 其後之```沒有關閉
        assert.strict.deepStrictEqual(titles('    ```\n## 真\n    ```\n'), ['2 真']) //縮排4格者不是圍欄
        assert.strict.deepStrictEqual(titles('``\n## 真\n``\n'), ['2 真'])
    })

    it(`規則4: 程式碼區塊起始於清單記號同一行者, 其內之#不算標題, 其後之標題照樣切開`, function() {
        let md = '## 步驟\n\n- ```bash\n  npm i\n  ```\n\n## 甲\n\n說明\n\n```\nx\n```\n\n## 乙\n'
        assert.strict.deepStrictEqual(chkCut(md).map((s) => s.title), ['步驟', '甲', '乙'])
        let cases = [ //各案其後皆接一對圍欄與標題: 結尾圍欄誤當成起始者, 會與其配對而漏掉「2 甲」
            ['- ```js\n  ## x\n  ```'],
            ['* ```js\n  ## x\n  ```'],
            ['+ ~~~\n  ## x\n  ~~~'],
            ['1. ```js\n   ## x\n   ```'],
            ['2) ```js\n   ## x\n   ```'],
            ['10. ```js\n\n    ## x\n    ```'],
            ['123456789. ```js\n           ## x\n           ```'],
            ['-    ```js\n     ## x\n     ```'], //記號後至多4格
            ['-\t```js\n\t## x\n\t```'], //Tab至下一個4之倍數
            [' - ```js\n   ## x\n   ```'],
            ['- a\n  - ```js\n    ## x\n    ```'], //記號前可有至多3格縮排
            ['   - ```js\n     ## x\n        ```'], //結尾之縮排上限為內容之起始加3格
            ['- ```js\n  x\n      ```\n  ## x\n  ```'], //加4格者不是結尾
            ['- ````js\n  ```\n  ## x\n  ~~~~\n  ````'], //記號須相同, 個數不少於起始
            ['- ```js\n  x\n  ```\n  後文\n  ```\n  ## x\n  ```'], //同一項之第二個區塊
            ['- ```js\n  x\n  ```\n- ```js\n  ## x\n  ```'],
        ]
        for (let [c] of cases) {
            let md = `${c}\n\n## 甲\n\n\`\`\`\ny\n\`\`\`\n\n## 乙\n`
            assert.strict.deepStrictEqual([c, titles(md)], [c, ['2 甲', '2 乙']])
            assert.strict.deepStrictEqual([c, headsOf(md)], [c, ['2 甲', '2 乙']])
        }
        for (let c of ['- ```js\n  ## x\n     ```', '-    ```js\n     x\n        ```']) { //結尾之縮排為上限者亦認得, 其後同一項內之標題照算
            assert.strict.deepStrictEqual([c, titles(`${c}\n  ## 甲\n`)], [c, ['2 甲']])
            assert.strict.deepStrictEqual([c, headsOf(`${c}\n  ## 甲\n`)], [c, ['2 甲']])
        }
    })

    it(`規則11(已知限制): 一般清單項內沒有結尾之圍欄不以該項為界, 逐行往後配對`, function() {
        for (let c of ['- a', '- ``` a`b', '-      ```js']) { //後二者記號同一行者不是起始圍欄
            let md = `${c}\n  \`\`\`js\n  x\n\n## 甲\n\`\`\`\ny\n\`\`\`\n## 乙\n`
            assert.strict.deepStrictEqual([c, titles(md)], [c, ['2 乙']])
            assert.strict.deepStrictEqual([c, headsOf(md)], [c, ['2 甲', '2 乙']])
        }
    })

    it(`規則4: 清單記號同一行之程式碼區塊沒有結尾者至該項結束為止, 不影響其後`, function() {
        for (let c of ['- ```js\n  x\n', '- ```js\n  # x\n\n', '- ```js\nx\n\n', '- ```js\n', '- a\n  - ```js\n    x\n', '- ```js\n  x\n  ```\n  ```js\n  # x\n', '- ```js\n  x\n  ```\n  - ~~~\n    x\n  ```js\n  # x\n']) {
            let md = `${c}## 甲\n\`\`\`\ny\n\`\`\`\n## 乙\n`
            assert.strict.deepStrictEqual([c, titles(md)], [c, ['2 甲', '2 乙']])
            assert.strict.deepStrictEqual([c, headsOf(md)], [c, ['2 甲', '2 乙']])
        }
        assert.strict.deepStrictEqual(titles('- ```js\n  x\n```\n## 甲\n```\n## 乙\n'), ['2 乙']) //頂格者不是該項內之結尾, 為另一個區塊之起始(與markdown-it相同)
        assert.strict.deepStrictEqual(titles('- ```js\n  x\n```\n## 甲\n'), ['2 甲']) //其為沒有關閉者, 依規則5
    })

    it(`規則4: 不是清單記號、記號後之內容不是起始圍欄、不能另起清單者, 其後之圍欄照常判定`, function() {
        let pair = '   ```\n   ## x\n   ```\n## 甲\n'
        for (let c of ['-```js', '1.```js', '1234567890. ```js', 'a. ```js', '-      ```js', '- ``` a`b', '- ``', '-', '1.', '1', '- a', '    - ```js', 'x\n2. ```js', 'x\n0. ```js', 'x\n    - a\n2. ```js', '1234567890. a\n2. ```js']) {
            assert.strict.deepStrictEqual([c, titles(`${c}\n${pair}`)], [c, ['2 甲']])
            assert.strict.deepStrictEqual([c, headsOf(`${c}\n${pair}`)], [c, ['2 甲']])
        }
    })

    it(`規則4: 號碼不是1之清單項緊接於文字之下者為該段文字, 其前為空行、區塊、標題或同一清單之前一項者才是清單項`, function() {
        for (let c of ['x\n2. ```js\n   y', '1. a\n   2. ```js\n      y']) { //其後之圍欄為區塊之起始
            let md = `${c}\n   \`\`\`\n   ## x\n   \`\`\`\n## 甲\n`
            assert.strict.deepStrictEqual([c, titles(md)], [c, ['2 甲']])
            assert.strict.deepStrictEqual([c, headsOf(md)], [c, ['2 甲']])
        }
        for (let c of ['x\n\n2. ', 'x\n1. ', 'x\n01. ', 'x\n- ', '## x\n2. ', '```\nx\n```\n2. ', '1. a\n2. ', '1. a\n   b\n2. ', '1. a\n\n   b\n2. ', 'x\n01. a\n2. ', '-      a\n\n  b\n2. ', '-\ta\n\n\tb\n2. ', '1. ```\n   x\n   ```\n2. ']) {
            let w = ' '.repeat(c.length - c.lastIndexOf('\n') - 1)
            let md = `${c}\`\`\`js\n${w}y\n${w}\`\`\`\n## 甲\n\`\`\`\ny\n\`\`\`\n## 乙\n`
            assert.strict.deepStrictEqual([c, titles(md).slice(-2)], [c, ['2 甲', '2 乙']])
            assert.strict.deepStrictEqual([c, headsOf(md).slice(-2)], [c, ['2 甲', '2 乙']])
        }
    })

    //chkNext, 各案之後緊接以圍欄起首之「2.」: bItem為其是否為清單項(緊接於段落之下者不是), 與markdown-it一致
    let chkNext = (cs, bItem) => {
        for (let c of cs) {
            let md = bItem ? `${c}\n2. \`\`\`js\n   ## x\n   \`\`\`\n\n## 甲\n\n\`\`\`\ny\n\`\`\`\n\n## 乙\n` : `${c}\n2. \`\`\`js\n   \`\`\`\n   ## x\n   \`\`\`\n## 甲\n`
            for (let f of [titles, headsOf]) {
                assert.strict.deepStrictEqual([c, f.name, f(md).filter((t) => /^2 [x甲乙]$/.test(t))], [c, f.name, bItem ? ['2 甲', '2 乙'] : ['2 甲']])
            }
        }
    }

    it(`規則4: 清單項之文字於下一行頂格續寫者, 仍屬該項之段落, 其後號碼不是1之項為清單項`, function() {
        chkNext(['1. a\nb', '1. a\nb\nc', '1. a\n   b\nc', '- a\nb', '- a\n===', '- a\n--', '- a\n===\nb', '- a\nb\n   2. c'], true)
        assert.strict.deepStrictEqual(titles('1. a\nb\n2. ```js\n   ```\n   ## x\n   ```\n## 甲\n'), ['2 x', '2 甲'])
        for (let md of [
            '1. ```bash\n   npm i\n   ```\n2. 改設定\n存檔後執行\n3. ```bash\n   # 重啟\n   npm start\n   ```\n\n## 甲\n',
            '1. ```bash\n   npm i\n   ```\n2. 改設定\n存檔後執行\n3. ```bash\n   # 重啟\n   ```\n\n## 甲\n\n```\nx\n```\n\n## 乙\n',
            '- ```bash\n  npm i\n  ```\n\n---\n2. ```bash\n   # 重啟\n   ```\n\n## 甲\n\n```\nx\n```\n\n## 乙\n',
        ]) {
            assert.strict.deepStrictEqual([md, titles(md)], [md, md.includes('乙') ? ['2 甲', '2 乙'] : ['2 甲']])
            assert.strict.deepStrictEqual([md, headsOf(md)], [md, titles(md)])
        }
    })

    it(`規則4: 段落止於分隔線與底線式標題之底線, 其後號碼不是1之項為清單項`, function() {
        chkNext(['---', '***', '___', '- - -', '* * *', '_ _ _', '   ***', '***  ', '* *\t*', 'x\n---', 'x\n***', 'x\n* * *', 'x\n   ---', '- a\n***', '1. a\n      ***'], true) //分隔線
        chkNext(['x\n===', 'x\n=', 'x\n-', 'x\n- ', 'x\n  ===  ', '- a\n  ===', '- a\nb\n  ---', '- a\nb\n     --', '10. a\n       --'], true) //底線; 縮排自該項之內容起算
        chkNext(['- a\n     ***\nb', '- a\n     ---\nb', '- a\nb\n     ---\nc', '- a\n\n     ***\nb'], false) //同一項內者亦止, 其下一行頂格之文字為另一段落
        chkNext(['* * *\n  b', '- - -\n  b', 'x\n**', 'x\n__', 'x\n***a', 'x\n---a', 'x\n=== a', 'x\n*-*', 'x\n--=', 'x\n+++', 'x\n    ---', 'x\n    ===', 'x\n    ***', 'x\n\t---', '===', 'x\n\n===', '\u{3000}---'], false) //不是分隔線與底線; 其前沒有段落之底線為段落之文字
    })

    it(`規則4: 清單項之內容不是段落(標題、分隔線、縮排之程式碼、沒有內容)者, 其下一行頂格之文字為另一段落`, function() {
        chkNext(['- # h', '- ***', '-', '-      c', '- a\n***', '1. a\n---', '1. a\n\nb', '- a\n# h', '- ```\n  y\n  ```'].map((c) => `${c}\nb`), false)
        chkNext(['- # h', '- ***', '-', '-      c', '- # h\n  b', '-\n  b\nc'], true)
    })

    it(`規則4: 前一行不是段落時, 縮排多於所在清單項之內容3格之行為縮排之程式碼, 不是段落之起始, 其後號碼不是1之項為清單項`, function() {
        chkNext(['    c', '     c', '\tc', '    c\n    d', '# h\n    c', '***\n    c', '```\ny\n```\n    c', '- a\n\n      c', '-\n      c', '1. a\n\n       c', '- a\n\n     c\nb'], true)
        chkNext(['   c', 'x\n    c', '    c\nb', '- a\n\n      c\nb'], false) //縮排3格以內者為段落; 緊接於段落之下者為該段落之文字; 其後另有頂格之文字者為另一段落
    })

    it(`規則11(已知限制): 號碼不是1之清單項緊接於表格、引用、二層以上之清單之後者可能判錯, 其前留一個空行即相同`, function() {
        for (let c of ['> a', '| a |\n| --- |\n| b |', '- - # h\nb']) {
            let md = `\n2. \`\`\`js\n   ## x\n   \`\`\`\n\n## 甲\n\n\`\`\`\ny\n\`\`\`\n\n## 乙\n\n\`\`\`\nz\n\`\`\`\n`
            assert.strict.deepStrictEqual([c, titles(`${c}${md}`).join() === headsOf(`${c}${md}`).join()], [c, false])
            assert.strict.deepStrictEqual([c, titles(`${c}\n${md}`)], [c, ['2 甲', '2 乙']])
            assert.strict.deepStrictEqual([c, headsOf(`${c}\n${md}`).filter((t) => t !== '1 h')], [c, ['2 甲', '2 乙']])
        }
    })

    it(`規則5: 沒有關閉之圍欄不當成區塊(與CommonMark不同), 其後之標題照樣切開`, function() {
        let md = '## 甲\n```js\nx\n## 來源\ny\n## 關聯\nz\n'
        assert.strict.deepStrictEqual(chkCut(md).map((s) => [s.title, s.body]), [['甲', '```js\nx\n'], ['來源', 'y\n'], ['關聯', 'z\n']])
        assert.strict.deepStrictEqual(headsOf(md), ['2 甲']) //CommonMark延伸至文件結尾
        assert.strict.deepStrictEqual(titles('````\n## 甲\n```\n## 乙\n```\n## 丙\n'), ['2 甲', '2 丙']) //沒有關閉者之後之圍欄照常配對
        assert.strict.deepStrictEqual(titles('```\n## 甲\n~~~\n## 乙\n'), ['2 甲', '2 乙'])
    })

    it(`規則6: 標題結尾之#(其前有空白)不計入, 其餘原文保留`, function() {
        let cases = [['## 甲 ##', '甲'], ['## 甲 #  ', '甲'], ['## 甲##', '甲##'], ['## 甲 ## 乙', '甲 ## 乙'], ['##\t甲\t', '甲'], ['## **甲** `x`', '**甲** `x`'], ['## 甲 \\#', '甲 \\#'], ['## # #', '#'], ['## ###', '']]
        for (let [md, t] of cases) {
            assert.strict.deepStrictEqual([md, titles(md)], [md, [`2 ${t}`]])
            assert.strict.deepStrictEqual([md, headsOf(md)], [md, [`2 ${t}`]])
        }
    })

    it(`規則6: 標題文字只去掉前後之半形空格與Tab, 其他空白保留`, function() {
        assert.strict.deepStrictEqual(titles('# \t a \t \n'), ['1 a'])
        assert.strict.deepStrictEqual(titles('# \u{3000}z\u{3000}\n## \u{a0}y \n## \u{2003}x #\n'), ['1 \u{3000}z\u{3000}', '2 \u{a0}y', '2 \u{2003}x'])
        assert.strict.deepStrictEqual(titles('# \u{3000}\n'), ['1 \u{3000}'])
        assert.strict.deepStrictEqual(titles('# a\u{3000}#\n'), ['1 a\u{3000}#']) //#之前不是半形空格或Tab, 為標題之文字
    })

    it(`規則6: 沒有文字之標題為空字串, 仍算一節`, function() {
        assert.strict.deepStrictEqual(chkCut('##\nx\n## \ny').map((s) => [s.level, s.title, s.body]), [[2, '', 'x\n'], [2, '', 'y']])
    })

    it(`規則7: 沒有空白、七個以上之#、底線式標題、引用與清單記號同行者都不算標題`, function() {
        for (let md of ['#無空格', '####### x', '甲\n===\n', '甲\n---\n', '> ## x', '- ## x', '\\## x', 'x ## y', '\u{3000}## x', '##\u{a0}x']) {
            assert.strict.deepStrictEqual([md, titles(md)], [md, []])
        }
    })

    it(`規則7: 標題前可有至多三格空格, 四格以上或Tab者不算`, function() {
        assert.strict.deepStrictEqual(titles(' ## a\n  ## b\n   ## c\n'), ['2 a', '2 b', '2 c'])
        assert.strict.deepStrictEqual(titles('    ## a'), [])
        assert.strict.deepStrictEqual(titles('\t## a'), [])
        assert.strict.deepStrictEqual(chkCut('x\n   ## c\n').map((s) => s.text), ['x\n', '   ## c\n']) //縮排屬該節
    })

    it(`規則8: 開頭之檔頭落在level 0之節, 不解析`, function() {
        assert.strict.deepStrictEqual(chkCut('---\nid: 5\n---\n\n## 甲\n').map((s) => [s.level, s.text]), [[0, '---\nid: 5\n---\n\n'], [2, '## 甲\n']])
        assert.strict.deepStrictEqual(titles('---\n# 註\n---\n'), ['1 註']) //檔頭內以#加空白起首之行視同一般內容
    })

    it(`規則9: 換行為\\n、\\r\\n、單獨之\\r; U+2028不是換行; BOM不影響第一行`, function() {
        for (let nl of ['\n', '\r\n', '\r']) {
            let md = ['前言', '```', '## 內', '```', '## 甲', '文', '## 乙'].join(nl)
            assert.strict.deepStrictEqual(chkCut(md).map((s) => [s.title, s.body]), [['', `前言${nl}\`\`\`${nl}## 內${nl}\`\`\`${nl}`], ['甲', `文${nl}`], ['乙', '']])
        }
        assert.strict.deepStrictEqual(chkCut(`## a${LS}b\nx`).map((s) => [s.title, s.body]), [[`a${LS}b`, 'x']])
        assert.strict.deepStrictEqual(chkCut(`${BOM}## 甲\nx`).map((s) => [s.title, s.start, s.text]), [['甲', 0, `${BOM}## 甲\nx`]])
        assert.strict.deepStrictEqual(chkCut(`${BOM}\`\`\`\n## 內\n\`\`\`\n`).length, 1)
        assert.strict.deepStrictEqual(chkCut(BOM).map((s) => [s.level, s.text]), [[0, BOM]])
    })

    it(`規則10: 非字串或空字串者為空陣列`, function() {
        for (let v of ['', null, undefined, 5, true, {}, [], ['## x'], NaN]) {
            assert.strict.deepStrictEqual(mdGetSections(v), [])
        }
        assert.strict.deepStrictEqual(mdGetSections(), [])
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, mdGetSections(h.value)], [h.name, []])
        }
    })

    it(`規則11: 固定種子之隨機文件, 各節相接等於原文, 標題與markdown-it相同(沒有關閉之圍欄先換成一般文字)`, function() {
        let rnd = genRnd(5)
        let ls = ['# a', '## b ##', '## # #', '#', '##', '### ###', '#x', '####### x', '   ## c', '    ## d', '\t# t', '# e \\#', '#\tq', `## a${LS}b`, '# \u{3000}z', 'txt', '', '```', '```', '````', '~~~', '```js', '``` a`b', '~~~ `x', '   ```', '    ```', '```  ', '```\u{a0}', '## y #z', '## w#', '#\u{a0}x', '\u{3000}# x', ' # ##  ']
        let nls = ['\n', '\r\n', '\r']
        let stat = { open: 0, fence: 0, head: 0 }

        //toText, 由上而下找圍欄, 沒有關閉者換成一般文字
        let toText = (arr) => {
            arr = [...arr]
            for (let i = 0; i < arr.length; i++) {
                let m = arr[i].match(/^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/)
                if (m === null) {
                    continue
                }
                let reEnd = new RegExp(`^ {0,3}${m[1]}${m[1][0]}*[ \\t]*$`)
                let k = arr.findIndex((l, j) => j > i && reEnd.test(l))
                if (k < 0) {
                    arr[i] = 'txt'
                    stat.open++
                }
                else {
                    i = k
                    stat.fence++
                }
            }
            return arr
        }

        for (let i = 0; i < 8000; i++) {
            let arr = Array.from({ length: 1 + rnd(9) }, () => ls[rnd(ls.length)])
            let nl = nls[rnd(3)]
            let end = rnd(2) ? nl : ''
            let md = arr.join(nl) + end
            if (md === '') {
                continue
            }
            chkCut(md, { level: 1 + rnd(6) })
            let ts = titles(md)
            stat.head += ts.length
            assert.strict.deepStrictEqual(trims(ts), trims(headsOf(toText(arr).join(nl) + end)), JSON.stringify(md))
        }
        assert.strict.ok(stat.open > 2000 && stat.fence > 1000 && stat.head > 5000, JSON.stringify(stat)) //語料確有走到各分支
    })

    it(`規則11: 固定種子之隨機文件(偏重清單), 標題與markdown-it相同`, function() {
        let rnd = genRnd(9)
        let pick = (arr) => arr[rnd(arr.length)]
        let stat = { list: 0, open: 0, head: 0 }

        //unit, 一段: 標題、文字、區塊、清單項、內含區塊之清單項; 記號同一行之區塊可沒有結尾, 其餘區塊皆有結尾
        let unit = () => {
            let m = pick(['- ', '* ', '1. ', '2. ', '10) ', '-   ', '  - ', ' + '])
            let w = ' '.repeat(m.length)
            let f = pick(['```', '````', '~~~'])
            let end = pick(['', ' ', '   ']) + f + pick(['', '`'.repeat(f[0] === '`' ? 2 : 0), ' '])
            let body = Array.from({ length: rnd(4) }, () => pick(['x', '# c', '## c', '', '    # z', '- y', f[0] === '~' ? '```' : '~~~', '  - ~~~']))
            let inner = body.map((l) => (l === '' ? '' : w + l))
            return pick([
                () => ['# h'],
                () => ['## i'],
                () => ['', 'x', ''],
                () => [f, ...body, f],
                () => ['', `${m}a`],
                () => ['', `${m}a`, '', w + f, ...inner, w + end.trimStart()],
                () => {
                    stat.list++
                    return ['', `${m}${f}js`, ...inner, w + end]
                },
                () => {
                    stat.list++
                    return [`- ${f}`, ...body.map((l) => (l === '' ? '' : `  ${l}`)), `  ${end}`, '  y']
                },
                () => {
                    stat.open++
                    return ['', `${m}${f}`, `${w}x`, '', '## h']
                },
            ])()
        }

        for (let i = 0; i < 4000; i++) {
            let ls = Array.from({ length: 1 + rnd(5) }, unit).flat()
            let md = ls.join(pick(['\n', '\r\n', '\r']))
            chkCut(md, { level: 6 })
            let ts = titles(md)
            stat.head += ts.length
            let ms = mi.parse(md, {}).filter((t) => t.type === 'heading_open' && /^ {0,3}#/.test(ls[t.map[0]])).map((t) => `${t.tag[1]} ${ls[t.map[0]].replace(/^ *#+ */, '')}`) //只取本函數所認者: 行首至多3格縮排
            assert.strict.deepStrictEqual(ts, ms, JSON.stringify(md))
        }
        assert.strict.ok(stat.list > 2500 && stat.open > 1000 && stat.head > 3000, JSON.stringify(stat)) //語料確有走到各分支
    })

    it(`規則11: 固定種子之隨機文件(段落、清單項、分隔線、底線交錯而不留空行), 標題與markdown-it相同`, function() {
        let rnd = genRnd(3)
        let pick = (arr) => arr[rnd(arr.length)]
        let stat = { lazy: 0, rule: 0, num: 0, head: 0 }

        //unit, 一段: 文字、頂格續寫之清單項、分隔線或底線(含似是而非者)、標題、區塊、以圍欄起首之清單項
        let unit = () => {
            let m = pick(['- ', '* ', '1. ', '2. ', '3. ', '10. ', '-   ', '  - ', '   2. '])
            let w = ' '.repeat(m.length)
            return pick([
                () => ['x'],
                () => ['x', ' y'],
                () => [''],
                () => ['# h'],
                () => ['```', '# c', '```'],
                () => [`${m}a`],
                () => {
                    stat.lazy++
                    return [`${m}a`, 'b']
                },
                () => [m + pick(['# h', '***', '---', ''])],
                () => {
                    stat.rule++
                    return [' '.repeat(rnd(4)) + pick(['---', '***', '___', '- - -', '* * *', '===', '=', '--', '-', '--- ', '**', '---x', '= ='])]
                },
                () => {
                    stat.num++
                    return [`${m}\`\`\``, `${w}# c`, `${w}\`\`\``]
                },
            ])()
        }

        //closed, 頂層沒有關閉之圍欄(規則5)補上結尾
        let closed = (ls) => {
            let t = mi.parse(ls.join('\n'), {}).filter((t) => t.type === 'fence' && t.level === 0).pop()
            return t !== undefined && t.map[1] === ls.length && !/^ {0,3}```$/.test(ls.slice(t.map[0] + 1).pop() || '') ? closed([...ls, '```', '# k']) : ls
        }

        for (let i = 0; i < 6000; i++) {
            let ls = closed([...Array.from({ length: 2 + rnd(6) }, unit).flat(), '', '# e', '```', 'x', '```', '# f'])
            let md = ls.join('\n')
            chkCut(md, { level: 6 })
            let ts = titles(md)
            stat.head += ts.length
            let ms = mi.parse(md, {}).filter((t) => t.type === 'heading_open' && /^ {0,3}#/.test(ls[t.map[0]])).map((t) => `1 ${ls[t.map[0]].replace(/^ *# /, '')}`) //只取本函數所認者: 行首至多3格縮排
            assert.strict.deepStrictEqual(ts, ms, JSON.stringify(md))
        }
        assert.strict.ok(stat.lazy > 2000 && stat.rule > 2000 && stat.num > 2000 && stat.head > 10000, JSON.stringify(stat)) //語料確有走到各分支
    })

    it(`規則12: 耗時隨長度線性成長(大量沒有關閉之圍欄、長段空白與#、大量清單項、分隔線)`, function() {
        let gens = {
            open: (n) => '```js\n'.repeat(n / 6),
            openLong: (n) => '````js\n```\n'.repeat(n / 11),
            mixed: (n) => '```js\n~~~x\n'.repeat(n / 11),
            tick: (n) => '`'.repeat(n),
            space: (n) => `# a${' '.repeat(n)}b`,
            hash: (n) => `# ${'# '.repeat(n / 2)}b`,
            blank: (n) => '\n'.repeat(n),
            head: (n) => '# a\n'.repeat(n / 4),
            item: (n) => '- a\n'.repeat(n / 4),
            itemLazy: (n) => '1. a\nb\n'.repeat(n / 7),
            rule: (n) => '- '.repeat(n),
            ruleNot: (n) => `${'- '.repeat(n)}x`,
            under: (n) => `x\n${'='.repeat(n)}x`,
            itemOpen: (n) => '- ```js\n'.repeat(n / 8),
            itemNest: (n) => `- \`\`\`\n  \`\`\`\n${'  - ```\n'.repeat(n / 8)}`,
            itemRest: (n) => `- \`\`\`\n  \`\`\`\n${'  ```js\n\n'.repeat(n / 9)}x\n\`\`\`\n`,
        }
        for (let [k, gen] of Object.entries(gens)) {
            let run = (n) => {
                let s = gen(n)
                return minCpuUs(() => mdGetSections(s))
            }
            let { ok, msg } = scaleOk(run(16000), run(128000), 24, 4000)
            assert.strict.ok(ok, `${k}: ${msg}`)
        }
    })

    it(`JSDoc之範例可執行且結果相符`, function() {
        let rs = readExample('mdGetSections', mdGetSections)
        assert.strict.deepStrictEqual(rs.length, 4)
        for (let { got, expected } of rs) {
            assert.strict.deepStrictEqual(got, expected)
        }
    })

})
