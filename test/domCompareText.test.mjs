import assert from 'assert'
import domCompareText from '../src/domCompareText.mjs'
import { NOT_ELE, mkQueryEnv } from './tools/domArgKit.mjs'


//ws492e: N-B(主控定): domCompareText依會改畫面者拋錯之通則: ele、strOld、strNew無效即同步拋固定訊息之Error(V19), 先於任何DOM變動; 不再回傳被reject之Promise(原成功回同步物件、ele無效卻回被reject之Promise, 輸出型別不恆定P1; strOld、strNew無檢測交給Diff洩漏原生錯誤)
//  規格: dspec〈輸入參數之檢測機制〉§11 W-17通則、P1、V17、V19、V20、K3(title非預期用'Text')
//  測試作法: 以最小假DOM(mkQueryEnv)驅動, 差異比對與html轉換用真實之diff、diff2html(純函數, Node可用); 真實顯示屬瀏覽器語義, 另以真瀏覽器實測
describe(`domCompareText`, function() {

    let env = null
    let ele = null

    beforeEach(function() {
        env = mkQueryEnv()
        ele = env.mk('div')
        ele.innerHTML = '<p>keep</p>'
    })

    afterEach(function() {
        env.restore()
    })

    //spec: ele非元素同步拋Error('invalid ele: must be an element'), 不回傳Promise
    for (let [label, v] of NOT_ELE) {
        it(`should throw synchronously invalid ele when ele is ${label}`, function() {
            assert.throws(() => domCompareText(v, 't', 'a', 'b'), (err) => {
                assert.strict.deepStrictEqual(err instanceof Error, true)
                assert.strict.deepStrictEqual(err.message, 'invalid ele: must be an element')
                return true
            })
        })
    }

    //spec: strOld、strNew非字串同步拋固定訊息, ele.innerHTML不被改寫; 空字串合法
    let BAD = [['undefined', undefined], ['null', null], ['5', 5], ['true', true], ['{}', {}], ['[]', []], ['function', () => {}], ['Symbol', Symbol('x')], ['new String', new String('a')]] // eslint-disable-line no-new-wrappers
    for (let [label, v] of BAD) {
        it(`should throw invalid strOld when strOld is ${label}, leaving ele untouched`, function() {
            assert.throws(() => domCompareText(ele, 't', v, 'b'), { message: 'invalid strOld: must be a string' })
            assert.strict.deepStrictEqual(ele.innerHTML, '<p>keep</p>')
        })
        it(`should throw invalid strNew when strNew is ${label}, leaving ele untouched`, function() {
            assert.throws(() => domCompareText(ele, 't', 'a', v), { message: 'invalid strNew: must be a string' })
            assert.strict.deepStrictEqual(ele.innerHTML, '<p>keep</p>')
        })
    }

    //spec: 檢測順序ele、strOld、strNew
    it(`should report ele first, then strOld, then strNew`, function() {
        assert.throws(() => domCompareText(null, 't', null, null), { message: 'invalid ele: must be an element' })
        assert.throws(() => domCompareText(ele, 't', null, null), { message: 'invalid strOld: must be a string' })
        assert.throws(() => domCompareText(ele, 't', 'a', null), { message: 'invalid strNew: must be a string' })
    })

    //spec(JSDoc opt.funLog、opt.logDetail): 無法寫入ele者經診斷出口, 只出固定詞彙與安全摘要, 不印錯誤本身
    it(`should report a write failure of ele to opt.funLog, or a safe summary to the console without it`, function() {
        let logs = []
        let fl = (...a) => logs.push(a)
        let saved = [console.error, console.log]
        console.error = (...a) => logs.push(['error', ...a])
        console.log = (...a) => logs.push(['log', ...a])
        Object.defineProperty(ele, 'innerHTML', {
            get: () => '',
            set: () => {
                throw new TypeError('SECRET-9f3a')
            }
        })
        try {
            assert.strict.deepStrictEqual(typeof domCompareText(ele, 't', 'a', 'b', { funLog: fl }).diff, 'string')
            domCompareText(ele, 't', 'a', 'b')
        }
        finally {
            console.error = saved[0]
            console.log = saved[1]
        }
        let one = ['[wsemi domCompareText] can not write to ele', { errType: 'TypeError' }]
        assert.strict.deepStrictEqual([logs[0].slice(0, 2), logs[1], logs.length], [one, ['error', ...one], 2])
        assert.strict.deepStrictEqual(logs[0][2].message, 'SECRET-9f3a') //原錯誤只交funLog(第3引數)
    })

    //spec(V20): 訊息不回顯輸入值
    it(`should not echo the input values in the error message`, function() {
        assert.throws(() => domCompareText('SECRET-ele-9f3a', 't', 'a', 'b'), (err) => !err.message.includes('SECRET'))
        assert.throws(() => domCompareText(ele, 't', { s: 'SECRET-old-9f3a' }, 'b'), (err) => !err.message.includes('SECRET'))
    })

    //spec: 有效輸入同步回傳{ diff, html }並寫入ele.innerHTML
    it(`should return { diff, html } synchronously (not a Promise) and write the html into ele`, function() {
        let r = domCompareText(ele, 'title', 'line1\nold\n', 'line1\nnew\n')
        assert.strict.deepStrictEqual(r instanceof Promise, false)
        assert.strict.deepStrictEqual(typeof r.diff, 'string')
        assert.strict.deepStrictEqual(typeof r.html, 'string')
        assert.strict.deepStrictEqual(r.html.includes('old'), true)
        assert.strict.deepStrictEqual(r.html.includes('new'), true)
        assert.strict.deepStrictEqual(ele.innerHTML, r.html)
    })

    it(`should accept empty strings for strOld and strNew`, function() {
        let r = domCompareText(ele, 't', '', 'added\n')
        assert.strict.deepStrictEqual(r.html.includes('added'), true)
        let r2 = domCompareText(ele, 't', '', '')
        assert.strict.deepStrictEqual(typeof r2.html, 'string')
    })

    //spec(K3): format非'side'與'line'用'side'
    //ws492h(第492項第7批, W-06; dspec §11 第221項第5項「由此之判定原則」): title簽名無預設且JSDoc未標可選, 為必須參數, 程式碼之回退(原非非空字串用'Text')不作為opt之依據 → 無效即同步拋固定訊息(V19), 先於任何DOM變動(原用'Text')
    it(`should throw invalid title (before any DOM change) when title is not a non-empty string`, function() {
        for (let v of [undefined, null, '', 5, true, {}, [], NaN, () => 'x', Symbol('x')]) { //包裝物件之收否依W-20(判斷函數只收原始值)另批裁定, 不在此
            ele.innerHTML = 'KEEP'
            assert.throws(() => domCompareText(ele, v, 'a\n', 'b\n'), (err) => err instanceof Error && err.message === 'invalid title: must be a non-empty string')
            assert.strict.deepStrictEqual(ele.innerHTML, 'KEEP')
        }
        let r2 = domCompareText(ele, 'MyTitle', 'a\n', 'b\n')
        assert.strict.deepStrictEqual(r2.diff.includes('--- MyTitle'), true)
    })

    it(`should check in the order ele, title, strOld, strNew`, function() {
        assert.throws(() => domCompareText(null, null, 5, 5), { message: 'invalid ele: must be an element' })
        assert.throws(() => domCompareText(ele, null, 5, 5), { message: 'invalid title: must be a non-empty string' })
        assert.throws(() => domCompareText(ele, 't', 5, 5), { message: 'invalid strOld: must be a string' })
        assert.throws(() => domCompareText(ele, 't', 'a', 5), { message: 'invalid strNew: must be a string' })
    })

    it(`should render side-by-side by default and line-by-line for format line`, function() {
        let side = domCompareText(ele, 't', 'a\n', 'b\n').html
        let sideBad = domCompareText(ele, 't', 'a\n', 'b\n', { format: 'bogus' }).html
        let line = domCompareText(ele, 't', 'a\n', 'b\n', { format: 'line' }).html
        assert.strict.deepStrictEqual(side.includes('d2h-file-side-diff'), true)
        assert.strict.deepStrictEqual(sideBad, side)
        assert.strict.deepStrictEqual(line.includes('d2h-file-side-diff'), false)
    })

    //第790項(使用端Gitea #263): JSDoc: html於繪製前移除「\ No newline at end of file」標記列(diff2html 3.4.66起會將其繪為一列), 回傳之diff維持完整之unified diff(含標記列)
    it(`should not draw the 'No newline at end of file' line in either format, while the returned diff keeps the marker`, function() {
        for (let format of ['side', 'line']) {
            for (let [a, b] of [['OTH_R00.01.pdf', 'OTH_R00.02.pdf'], ['a', 'b'], ['a\n', 'a'], ['a', ''], ['', 'a']]) {
                let r = domCompareText(ele, 't', a, b, { format })
                assert.strict.deepStrictEqual({ format, a, b, drawn: r.html.includes('No newline at end of file'), inEle: ele.innerHTML === r.html }, { format, a, b, drawn: false, inEle: true })
            }
            let r2 = domCompareText(ele, 't', 'OTH_R00.01.pdf', 'OTH_R00.02.pdf', { format })
            assert.strict.deepStrictEqual(r2.diff.split('\n').filter((s) => s === '\\ No newline at end of file').length, 2) //回傳之diff未被改動
            assert.strict.deepStrictEqual(r2.html.includes('OTH_R00'), true)
        }
    })

    //diff2html 3.8.16起整份差異另有行內標示之總預算(至少1e7), 用盡後其後之列不標del、ins; 本函數設為不限, opt有給同名鍵者以opt為準(第1369項依賴升版)
    it(`should still mark every changed line when the highlighting work exceeds the default budget of diff2html, and let opt.highlightBudget override it`, function() {
        let mk = (p) => Array.from({ length: 1200 }, (_, i) => `${p}${i}`).join(' ')
        let a = `${mk('a')}\n${mk('c')}`
        let b = `${mk('b')}\n${mk('d')}`
        let count = (h) => (h.match(/<(del|ins)\b/g) || []).length
        for (let format of ['side', 'line']) {
            assert.strict.strictEqual(count(domCompareText(ele, 't', a, b, { format }).html), 4800, format)
            assert.strict.strictEqual(count(domCompareText(ele, 't', a, b, { format, highlightBudget: 1e7 }).html), 2400, format)
        }
    })

    //diff2html 3.8.16起行內標示預設有上限(編輯距離逾1000整列不標del、ins); 本函數設為不限, 輸出維持前版; opt有給同名鍵者以opt為準(第1369項依賴升版)
    it(`should still mark long lines whose edit distance exceeds 1000, and let opt.maxEditLengthHighlight override it`, function() {
        let a = Array.from({ length: 600 }, (_, i) => `a${i}`).join(' ')
        let b = Array.from({ length: 600 }, (_, i) => `b${i}`).join(' ')
        let count = (h) => (h.match(/<(del|ins)\b/g) || []).length
        for (let format of ['side', 'line']) {
            assert.ok(count(domCompareText(ele, 't', a, b, { format }).html) > 0, format)
            assert.strict.strictEqual(count(domCompareText(ele, 't', a, b, { format, maxEditLengthHighlight: 1000 }).html), 0, format)
        }
    })

    //opt之兩個上限鍵給undefined、null視為未給(K3): 整份展開傳入會覆蓋掉本函數之Infinity, 使diff2html之預設上限生效(highlightBudget為null時整份不標del、ins)
    it(`should treat undefined or null opt.highlightBudget and opt.maxEditLengthHighlight as not given`, function() {
        let mk = (p) => Array.from({ length: 1200 }, (_, i) => `${p}${i}`).join(' ')
        let a = `${mk('a')}\n${mk('c')}`
        let b = `${mk('b')}\n${mk('d')}`
        let count = (h) => (h.match(/<(del|ins)\b/g) || []).length
        for (let format of ['side', 'line']) {
            for (let k of ['highlightBudget', 'maxEditLengthHighlight']) {
                for (let v of [undefined, null]) {
                    assert.strict.strictEqual(count(domCompareText(ele, 't', a, b, { format, [k]: v }).html), 4800, `${format} ${k} ${v}`)
                }
            }
        }
    })

})
