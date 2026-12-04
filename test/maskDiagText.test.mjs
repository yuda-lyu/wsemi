import assert from 'assert'
import maskDiagText from '../src/maskDiagText.mjs'
import { maskUrlCred } from '../src/_diagKit.mjs'
import diagSuite from './tools/diagSuite.mjs'
import genDiagStreamMasker from '../src/genDiagStreamMasker.mjs'
import maskDiagCopy from '../src/maskDiagCopy.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'


//maskDiagText為文字遮罩, 規則見sgud/rule/rulebook_diag.md之R-DIAG-01; 網址帳密步驟(_diagKit之maskUrlCred)亦供fsDownloadFileVerifyCore、fsEnsureBinsCore使用(設計§6.10 X65)


//oldMaskUrl, X65改用共用步驟前之實作(fsDownloadFileVerifyCore、fsEnsureBinsCore原maskUrl), 供輸出差異之對照
let oldMaskUrl = (s) => String(s).replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/?#\s]*@/g, '$1***@')


describe(`maskDiagText`, function() {

    it(`should return non-strings as is and unwrap boxed strings`, function() {
        //設計§6.3: 非字串原樣回傳; 包裝字串以原始值處理(R-WRAPPER-01)
        let o = { a: 1 }
        assert.strict.deepStrictEqual(maskDiagText(o, ['a']), o)
        assert.strict.deepStrictEqual(maskDiagText(12345, ['12345']), 12345)
        assert.strict.deepStrictEqual(maskDiagText(new String('x pw1234'), ['pw1234']), 'x ***') // eslint-disable-line no-new-wrappers
    })

    it(`should accept the getDiagSecrets result and use its detail list`, function() {
        //設計§6.2: maskDiagText用detail清單(診斷輸出)
        assert.strict.deepStrictEqual(maskDiagText('u dbuser', { detail: ['dbuser'], reject: [] }), 'u ***')
    })

    it(`should keep the shared URL step output equal to the former maskUrl (X65)`, function() {
        //X65: fsDownloadFileVerifyCore、fsEnsureBinsCore之maskUrl改用共用步驟, 輸出與原maskUrl逐字相同(含引號之帳密亦遮: 外審terra #17)
        let same = [
            'https://u:p@h/x', 'see https://u:p@h/x and ftp://a@b', 'http://h/x@y', 'http://h?x=a@b', 'mongodb://al@ce:p@ss@h1:27017/x', '1://u:p@h',
            'x-y+z.w://u@h', 'http://u:p@', 'http://@h', 'ahttps://u:p@h', 'no url here', '', 'http://u:p\'s@h', 'url=https://u:p@h&x=1', 'a://b://c@d',
            'http://u:p\n@h', 'HTTP://U:P@H', undefined, null, 123, '{"url":"https://x","mail":"a@b"}', 'https://alice:p",x@host/a', 'a "https://u:p\'x@h" b',
        ]
        for (let s of same) {
            assert.strict.deepStrictEqual(maskUrlCred(s), oldMaskUrl(s), String(s))
        }
    })

    it(`should mask credential values in double-encoded JSON and in arrays (capi #23)`, function() {
        //設計§3.6第4條: 憑證鍵值對盡力遮
        assert.strict.deepStrictEqual(maskDiagText('body={\\"password\\":\\"hunter22\\",\\"x\\":1}', []), 'body={\\"password\\":\\"***\\",\\"x\\":1}')
        assert.strict.deepStrictEqual(maskDiagText('"password": ["hunter22"]', []), '"password": [***]')
    })

    it(`should match long secrets with percent escapes case-insensitively (terra #22)`, function() {
        //設計§6.2第6條: 百分比編碼之十六進位不分大小寫(過長之秘密亦同)
        let sec = `${'x'.repeat(4100)}%2Fend`
        assert.strict.deepStrictEqual(maskDiagText(`a ${'x'.repeat(4100)}%2fend b`, [sec]), 'a *** b')
    })

    it(`should not run getters of the secrets list (terra #28, list part)`, function() {
        //設計§3.4.1: 不執行使用端getter; R-DIAG-01: 清單含無法檢查之項(存取器)時視為取不到(fail-closed), 文字為***
        //與樣式之flags getter分成兩次呼叫(diag-run04 F28b): 同一呼叫時清單先fail-closed, 樣式路徑不會被走到
        let n = 0
        let list = ['zz']
        Object.defineProperty(list, '0', {
            get() {
                n++
                return 'secret9'
            }
        })
        let r = maskDiagText('secret9 id=ab1', list, { patterns: [{ re: /id=(?<v>\w+)/, group: 'v' }] })
        assert.strict.deepStrictEqual({ n, r }, { n: 0, r: '***' })
    })

    it(`should not run the getter of a pattern's RegExp flags and read the flags from the built-in slots (terra #28, pattern part)`, function() {
        //設計§3.4.1: 不執行使用端getter(樣式之when為明定例外); 旗標以內建之各旗標getter取內部槽位(_diagKit之reFlags), 不經可被覆寫之flags屬性
        //清單為可用之一般陣列, 使樣式路徑確實被走到; 被覆寫之flags回傳'i'(不分大小寫), 若被讀用則'ID=AB1'亦會被遮
        let n = 0
        let re = /id=(?<v>\w+)/
        Object.defineProperty(re, 'flags', {
            get() {
                n++
                return 'i'
            }
        })
        let r = maskDiagText('secret9 id=ab1 ID=AB2', ['secret9'], { patterns: [{ re, group: 'v' }] })
        assert.strict.deepStrictEqual({ n, r }, { n: 0, r: '*** id=*** ID=AB2' })
    })

    it(`should mask the interval matched before when() runs (terra #35)`, function() {
        //設計§6.3第2條: when只決定是否遮, 不改變所遮之區間
        let r = maskDiagText('prefixsecret9', [], {
            patterns: [{
                re: /prefix(?<v>secret9)/,
                group: 'v',
                when: (m) => {
                    m.indices.groups.v = [0, 0]
                    return true
                }
            }]
        })
        assert.strict.deepStrictEqual(r, 'prefix***')
    })

    it(`should scan URL credentials in linear time for long runs of scheme characters (process CPU time)`, function() {
        //X65附帶: 原比對式於長串字母(無://)為平方回溯; 共用步驟以掃描實作, 10倍長度之CPU時間比應遠小於平方之100倍
        let cpu = (n) => {
            let s = 'a'.repeat(n)
            let t = process.cpuUsage()
            for (let i = 0; i < 5; i++) {
                maskUrlCred(s)
            }
            let d = process.cpuUsage(t)
            return d.user + d.system
        }
        cpu(20000)
        let a = cpu(20000)
        let b = cpu(200000)
        assert.strict.deepStrictEqual(b <= Math.max(a, 2000) * 40, true, `${a} ${b}`)
    })

    it(`should read a sparse secrets list in time independent of its length (diag-run03 terra #27, process CPU time)`, function() {
        //dspec D4: 成本與實有之項數成正比(不依length逐格走訪空洞); 同次數(各10次)之length 1e5對1e6: 依length約10倍、與length無關約1倍(各取3次之最小值)
        let run = (n) => {
            let list = new Array(n)
            list[n - 1] = 'zzSparse99'
            let best = Infinity
            for (let r = 0; r < 3; r++) {
                let t = process.cpuUsage()
                for (let j = 0; j < 10; j++) {
                    assert.strict.deepStrictEqual(maskDiagText('x zzSparse99', list), 'x ***')
                }
                let d = process.cpuUsage(t)
                best = Math.min(best, d.user + d.system)
            }
            return best
        }
        let a = run(1e5)
        let b = run(1e6)
        assert.strict.deepStrictEqual(b <= Math.max(a, 32000) * 2.5, true, `${a} ${b}`)
    })

    diagSuite('maskDiagText')

})


//排程第486項(twsm1): opt.credPatterns恰為false時不用內建之憑證樣式(網址帳密、鍵值對與Bearer), 只遮已知秘密與opt.patterns; 只作用於maskDiagText(與串流遮罩器), 不影響maskDiagCopy、maskDiagErr
describe(`maskDiagText credPatterns`, function() {

    let s = 'use password=demo and Bearer abc.def at http://u1:pw1@h/x with sk-123456 and ID-42'
    let pats = [{ re: /ID-\d+/ }]

    it(`should mask only registered secrets and opt.patterns when credPatterns is false`, function() {
        assert.strict.deepStrictEqual(maskDiagText(s, ['sk-123456'], { credPatterns: false, patterns: pats }), 'use password=demo and Bearer abc.def at http://u1:pw1@h/x with *** and ***')
    })

    it(`should keep the default (built-in patterns on) for every value other than exactly false, and not run an accessor`, function() {
        let want = 'use password=*** and Bearer *** at http://***@h/x with *** and ***'
        let n = 0
        let acc = {}
        Object.defineProperty(acc, 'credPatterns', {
            get: () => {
                n++; return false
            },
            enumerable: true
        })
        Object.defineProperty(acc, 'patterns', { value: pats, enumerable: true })
        let inherited = Object.assign(Object.create({ credPatterns: false }), { patterns: pats })
        let os = [{ patterns: pats }, { credPatterns: true, patterns: pats }, { credPatterns: 'false', patterns: pats }, { credPatterns: 0, patterns: pats }, { credPatterns: null, patterns: pats }, acc, inherited]
        os.forEach((o, i) => {
            assert.strict.deepStrictEqual(maskDiagText(s, ['sk-123456'], o), want, `case ${i}`) //訊息不序列化o(會執行其存取器)
        })
        assert.strict.deepStrictEqual(n, 0)
    })

    it(`should still fail closed with credPatterns false when the secrets list is unusable`, function() {
        assert.strict.deepStrictEqual(maskDiagText(s, new Proxy([], {}), { credPatterns: false }), '***')
    })

    it(`should not affect maskDiagCopy and maskDiagErr (they never read credPatterns)`, async function() {
        let maskDiagCopy = (await import('../src/maskDiagCopy.mjs')).default
        let maskDiagErr = (await import('../src/maskDiagErr.mjs')).default
        let e = new Error('password=demo')
        assert.strict.deepStrictEqual(maskDiagErr(e, [], { credPatterns: false }).message, 'password=***')
        assert.strict.deepStrictEqual(maskDiagCopy({ m: 'Bearer abc' }, [], { credPatterns: false }), { m: 'Bearer ***' })
    })

})


describe(`maskDiagText帶標籤之秘密項{ value, label } (排程第895項B11)`, function() {

    let S = 'abcdef123456'
    let lab = [{ value: S, label: '<session>' }]

    it(`should replace a labelled secret with its label, keeping every matching rule`, function() {
        assert.strict.deepStrictEqual(maskDiagText(`a=${S} Bearer ${S} password=${S}`, lab), 'a=<session> Bearer <session> password=<session>')
        let q = 'p"w\\x\n1234'
        let t = `${q} ${JSON.stringify(q)} ${JSON.stringify(JSON.stringify(q))}`
        let r = maskDiagText(t, [{ value: q, label: '<q>' }], { credPatterns: false })
        assert.strict.ok(!r.includes('1234') && r.startsWith('<q> "<q>"'), r)
        assert.strict.deepStrictEqual(maskDiagText('x a%2fbcd1 y', [{ value: 'a%2Fbcd1', label: '<u>' }]), 'x <u> y')
        assert.strict.deepStrictEqual(maskDiagText(S, [new String(S)].concat(lab)), '<session>') //eslint-disable-line no-new-wrappers
    })

    //部分重疊、不同秘密相交、較大之樣式範圍: 仍以***, 不少遮
    it(`should fall back to *** when the masked span is not exactly one labelled secret`, function() {
        assert.strict.deepStrictEqual(maskDiagText(`password=xx${S}`, lab), 'password=***')
        assert.strict.deepStrictEqual(maskDiagText('aaaaBBBBcccc', [{ value: 'aaaaBBBB', label: '<a>' }, { value: 'BBBBcccc', label: '<b>' }]), '***')
        assert.strict.deepStrictEqual(maskDiagText('xx-abcdef', ['xx-abc', { value: 'abcdef', label: '<d>' }]), '***')
        assert.strict.deepStrictEqual(maskDiagText('abcdefgh', [{ value: 'abcdefgh', label: '<w>' }, { value: 'cdef', label: '<in>' }]), '<w>')
        assert.strict.deepStrictEqual(maskDiagText(S, [{ value: S, label: '<a>' }, { value: S, label: '<b>' }]), '***')
        assert.strict.deepStrictEqual(maskDiagText(S, [S, { value: S, label: '<a>' }]), '<a>')
        assert.strict.deepStrictEqual(maskDiagText(`${S}`, [{ value: S, label: '<a>' }], { patterns: [{ re: /abc/ }] }), '<a>')
    })

    //標籤不可用(含秘密、過長、控制字元、非字串)者以***代之, 值照遮
    it(`should still mask with *** when the label is unusable`, function() {
        let bad = ['', 1, null, `<${S}>`, `X${S.toUpperCase()}`, 'a\nb', 'x'.repeat(65), 'pre abc123 post']
        for (let label of bad) {
            let secrets = [{ value: S, label }, 'abc123']
            assert.strict.deepStrictEqual(maskDiagText(`v ${S}`, secrets), 'v ***', String(label))
        }
        assert.strict.deepStrictEqual(maskDiagText(`v ${S}`, [{ value: S, label: 'x'.repeat(64) }]), `v ${'x'.repeat(64)}`)
    })

    //其他物件形仍略過(同前版); 存取器之value或label使清單無法使用
    it(`should skip other objects as before and fail closed on accessors`, function() {
        for (let item of [{ value: S }, { label: '<a>' }, { value: 123456, label: '<n>' }, { a: S }, new Map(), Object.create({ value: S, label: '<a>' })]) {
            assert.strict.deepStrictEqual(maskDiagText(`v ${S}`, [item]), `v ${S}`)
        }
        let acc = { label: '<a>' }
        Object.defineProperty(acc, 'value', { get: () => S, enumerable: true })
        assert.strict.deepStrictEqual(maskDiagText('v', [acc]), '***')
    })

    //凍結之清單含可變之物件項: 不以清單識別快取舊值
    it(`should not reuse a cached matcher for a frozen list whose labelled item changed`, function() {
        let item = { value: 'first-secret-1', label: '<f>' }
        let list = Object.freeze([item])
        assert.strict.deepStrictEqual(maskDiagText('first-secret-1 second-secret-2', list), '<f> second-secret-2')
        item.value = 'second-secret-2'
        assert.strict.deepStrictEqual(maskDiagText('first-secret-1 second-secret-2', list), 'first-secret-1 <f>')
    })

    it(`should apply labels in the stream masker (any chunking) and in maskDiagCopy and maskDiagErr`, function() {
        let text = `line1 ${S}\nBearer ${S} end`
        let want = 'line1 <session>\nBearer <session> end'
        for (let k = 1; k <= text.length; k++) {
            let sm = genDiagStreamMasker(lab)
            let out = ''
            for (let i = 0; i < text.length; i += k) {
                out += sm.push(text.slice(i, i + k))
            }
            out += sm.flush()
            assert.strict.deepStrictEqual(out, want, `chunk ${k}`)
        }
        assert.strict.deepStrictEqual(maskDiagCopy({ a: `x ${S}` }, lab), { a: 'x <session>' })
        let e = new Error(`fail ${S}`)
        e.path = '/p/abcd/q'
        let c = maskDiagErr(e, lab)
        assert.strict.ok(!c.message.includes(S) && c.message.includes('<session>'), c.message)
    })

})


describe(`maskDiagText帶標籤之秘密項: 標籤不得與相鄰原文拼回秘密 (排程第895項外審)`, function() {

    it(`should mask what the label and the neighbouring text would spell again`, function() {
        let secrets = [{ value: 'TOKEN-123', label: '123' }]
        assert.strict.deepStrictEqual(maskDiagText('TOKEN-TOKEN-123', secrets), '***')
        let sm = genDiagStreamMasker(secrets)
        assert.strict.deepStrictEqual(sm.push('TOKEN-TOKEN-') + sm.push('123\n') + sm.flush(), '***\n')
        assert.strict.deepStrictEqual(maskDiagCopy({ k: 'TOKEN-TOKEN-123' }, secrets), { k: '***' })
        //不拼出秘密者照用標籤
        assert.strict.deepStrictEqual(maskDiagText('a TOKEN-123 b', secrets), 'a 123 b')
    })

    it(`should mask it across the forced pieces of a long line in the stream masker`, function() {
        let secrets = [{ value: 'ABCDEF', label: 'ABC' }]
        let line = `${'x'.repeat(16000 - 6)}ABCDEFDEF${'y'.repeat(5000)}\n`
        let sm = genDiagStreamMasker(secrets)
        let o = sm.push(line) + sm.flush()
        assert.strict.deepStrictEqual(o.includes('ABCDEF'), false)
        assert.strict.ok(o.includes('ABC***y'), o.slice(15980, 16020))
        //flush後為新串流, 不沿用前一串流之尾段
        let sm2 = genDiagStreamMasker(secrets)
        sm2.push('ABCDEF')
        sm2.flush()
        assert.strict.deepStrictEqual(sm2.push('DEF\n') + sm2.flush(), 'DEF\n')
    })

})
