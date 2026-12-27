import assert from 'assert'
import util from 'util'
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

    it(`should keep a lone surrogate of the input at the default cut (20000) and drop only a pair split by it (R-STR-CUT-01)`, function() {
        //R-STR-CUT-01規則2: 輸入本來就有之孤立代理碼元照留(預設上限, 不給opt)
        let x = 'x'.repeat(19999)
        assert.strict.deepStrictEqual(maskDiagText(`${x}\ud83dyz`, []), `${x}\ud83d…(len=20002)`)
        assert.strict.deepStrictEqual(maskDiagText(`${x}\ud83d\ude00z`, []), `${x}…(len=20002)`) //對照: 成對者整對不取
        assert.strict.deepStrictEqual(maskDiagText(`${x}\ud83dpw1234`, ['\ud83dpw1234']), `${x}***…(len=20006)`) //以孤立高位起首之秘密跨截點: 仍遮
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


//FLOOR_US, CPU時間倍數之基數下限(微秒): Windows之計時單位約為15.6毫秒
const FLOOR_US = 16000


//cpuOf, 遮罩一段文字之CPU時間(微秒; 本行程, 取3次之最小值)
let cpuOf = (s) => {
    let best = Infinity
    for (let r = 0; r < 3; r++) {
        let t = process.cpuUsage()
        let out = maskDiagText(s, [], { maxInput: 2000000 })
        let d = process.cpuUsage(t)
        assert.ok(!out.includes('…(len=')) //前提: 全文皆在處理範圍(預設只處理前20000字元)
        best = Math.min(best, d.user + d.system)
    }
    return best
}


//cpuRatio, 文字長度為10倍時之CPU時間倍數(基數小於FLOOR_US者以其計); 原長度已逾1秒者即視為失敗(線性者為數十毫秒), 免得成本為平方時10倍長度跑上數十分鐘而看似無回應
let cpuRatio = (mk, n) => {
    let w = cpuOf(mk(n)) //暖機
    assert.ok(w < 1000000, `原長度之CPU時間${w}微秒`)
    let a = cpuOf(mk(n))
    let b = cpuOf(mk(n * 10))
    return b / Math.max(a, FLOOR_US)
}


//規格: sgud/rule/rulebook_diag.md R-DIAG-01 規則4: 憑證鍵值對之值經任意層字串化(JSON內之JSON…)皆遮罩至對應之結束引號或結束中括號
describe(`maskDiagText憑證鍵值對: 任意層跳脫之JSON`, function() {

    //jsonIn, 字串化n次之文字(1為一般JSON)
    let jsonIn = (v, n) => {
        let r = v
        for (let i = 0; i < n; i++) {
            r = JSON.stringify(r)
        }
        return r
    }

    let PWS = ['abc123', 'p"w1', '"', '"""', `it's`, 'a\\b', 'tail\\', 'x\\"y', '\\\\"', 'a\nb\tc', 'a]b[c', '["x"]', '","n":2,"z":"', '密碼 "空白" 值']
    let SHAPES = [
        ['雙引號鍵', (p) => ({ password: p })],
        ['前後有其他鍵', (p) => ({ user: 'svc-a', password: p, n: 1, note: '保留 "引號" 文字' })],
        ['陣列', (p) => ({ user: 'svc-a', password: [p, 'zz9'], n: 1 })],
    ]
    for (let [label, shape] of SHAPES) {
        for (let lv = 1; lv <= 8; lv++) {
            it(`${label}, ${lv}層: 14種密碼之結果皆等於以***為值之同層JSON`, function() {
                assert.strict.deepStrictEqual(PWS.length, 14)
                let isArr = Array.isArray(shape('x').password)
                let want = isArr
                    ? jsonIn({ ...shape('x'), password: ['@'] }, lv).replace(/\\*"@\\*"/, '***') //陣列: 整個內容為一個***
                    : jsonIn(shape('***'), lv)
                for (let p of PWS) {
                    let s = jsonIn(shape(p), lv)
                    assert.strict.deepStrictEqual([p, maskDiagText(s, [])], [p, want])
                }
            })
        }
    }

    it(`空密碼之結果為***(各層同)`, function() {
        for (let lv = 1; lv <= 5; lv++) {
            assert.strict.deepStrictEqual(maskDiagText(jsonIn({ password: '', n: 1 }, lv), []), jsonIn({ password: '***', n: 1 }, lv))
        }
        assert.strict.deepStrictEqual(maskDiagText('{"password":""}', []), '{"password":"***"}')
    })

    it(`開引號前之反斜線保留在輸出`, function() {
        assert.strict.deepStrictEqual(maskDiagText('password=\\"abc\\" next', []), 'password=\\"***\\" next')
        assert.strict.deepStrictEqual(maskDiagText('password=\\\\\\"abc\\\\\\" next', []), 'password=\\\\\\"***\\\\\\" next')
    })

    it(`值未閉合者遮至文字結尾; 只有反斜線之值遮罩; 鍵後即文字結尾者不變`, function() {
        let cases = [
            ['{"password":"abc, "', '{"password":"***"'], //其後之引號即結束引號
            ['{"password":"abc def', '{"password":"***'],
            ['"{\\"password\\":\\"abc def", "n":1', '"{\\"password\\":\\"***'], //該層之結束引號不存在: 較淺一層之引號不算
            ['"\\"{\\\\\\"password\\\\\\":\\\\\\"abc\\"" x', '"\\"{\\\\\\"password\\\\\\":\\\\\\"***'],
            ['password=\\\\\\ next', 'password=*** next'],
            ['password="', 'password="'],
            ['password=\\"', 'password=\\"'],
            ['password=', 'password='],
            ['{"password":', '{"password":'],
        ]
        for (let [s, r] of cases) {
            assert.strict.deepStrictEqual([s, maskDiagText(s, [])], [s, r])
        }
    })

    it(`一般文字與鍵名以外者不受影響`, function() {
        for (let s of ['{\\"user\\":\\"svc-a\\"}', 'C:\\data\\"x"', jsonIn({ user: 'svc-a', note: 'a "b" c' }, 4)]) {
            assert.strict.deepStrictEqual(maskDiagText(s, []), s)
        }
    })

    it(`耗時與長度成正比(鍵未閉合、鍵閉合、值內大量引號、大量反斜線、陣列未閉合)`, function() {
        let rep = (u) => (n) => u.repeat(Math.ceil(n / u.length)).slice(0, n)
        let shapes = [
            ['鍵未閉合', rep('password=\\"')],
            ['鍵閉合', rep('{\\"password\\":\\"a\\"},')],
            ['值內大量引號', (n) => `password="${rep('\\"')(n)}`],
            ['大量反斜線', (n) => `password="${rep('\\')(n)}`],
            ['引號前反斜線數交替', (n) => `password=\\"${rep('\\\\\\"\\\\"')(n)}`],
            ['陣列未閉合', rep('password=["a')],
        ]
        for (let [label, mk] of shapes) {
            let x = cpuRatio(mk, 190000)
            assert.ok(x < 30, `${label}: ${x.toFixed(1)}倍`)
        }
    })

})


//規格: sgud/rule/rulebook_diag.md R-DIAG-01 規則3、4: 鍵名含cookie者之值遮罩; 文字之無引號值以;相連者為同一值, 標頭形者遮至所在引號或列尾
describe(`maskDiagText憑證鍵值對: cookie`, function() {

    let CR = '\r\n'
    let cases = [
        ['標頭形: 以;相連之各項為一個值, 下一列保留', `Cookie: sid=abc123; theme=dark${CR}Host: x`, `Cookie: ***${CR}Host: x`],
        ['JSON之值, 其後之鍵保留', '{"cookie":"sid=abc123; t=1","n":1}', '{"cookie":"***","n":1}'],
        ['單引號內之標頭, 遮至該引號', `curl -H 'Cookie: a=1; b=2' http://x`, `curl -H 'Cookie: ***' http://x`],
        ['雙引號內之標頭, 遮至該引號', `curl -H "Cookie: a=1; b=2" -H "X: y"`, `curl -H "Cookie: ***" -H "X: y"`],
        ['Set-Cookie之屬性(含空白)一併遮罩', 'Set-Cookie: sid=abc; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/', 'Set-Cookie: ***'],
        ['多個Set-Cookie以逗號合併', 'Set-Cookie: a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, sid=SECRET2\nHost: x', 'Set-Cookie: ***\nHost: x'],
        ['值以雙引號包住, 其後另有一項', 'Cookie: sid="SECRET1"; tk=SECRET2\nHost: x', 'Cookie: ***\nHost: x'],
        ['值以雙引號包住, 其後為屬性', 'Set-Cookie: JSESSIONID="ajax:SECRET1"; Path=/', 'Set-Cookie: ***'],
        ['值含空白', 'Cookie: a=x y; sid=SECRET2\nHost: x', 'Cookie: ***\nHost: x'],
        ['值內之引號含空白, 該列另有引號', '"Cookie: a="x y"; sid=SECRET"', '"Cookie: ***'],
        ['值含撇號', `Cookie: a=it's; sid=SECRET2\nHost: x`, 'Cookie: ***\nHost: x'],
        ['列前文字之縮寫撇號不視為開引號(否則止於值內之撇號而漏其後)', `can't parse Cookie: a=it's x; sid=SECRET2\nHost: x`, `can't parse Cookie: ***\nHost: x`],
        ['值含大括號', 'Cookie: a={b:1}; sid=SECRET2\nHost: x', 'Cookie: ***\nHost: x'],
        ['連續分號', 'Cookie: a=1;; sid=SECRET2\nHost: x', 'Cookie: ***\nHost: x'],
        ['第一段無名稱而其後為名=值', 'Cookie: SECRET1; a=SECRET2', 'Cookie: ***'],
        ['JSON字串內之標頭(列以\\r\\n跳脫), 遮至該字串之結尾', JSON.stringify({ raw: `GET / HTTP/1.1${CR}Cookie: a=1; b=2${CR}Host: x`, n: 1 }), `{"raw":"GET / HTTP/1.1\\r\\nCookie: ***","n":1}`],
        ['兩層JSON字串內之標頭', JSON.stringify(JSON.stringify({ raw: `x${CR}Cookie: a=1; b=2`, n: 1 })), JSON.stringify(JSON.stringify({ raw: `x${CR}Cookie: ***`, n: 1 }))],
        ['set-cookie之陣列值', '"set-cookie":["a=1; Path=/","b=2"],"n":1', '"set-cookie":[***],"n":1'],
        ['鍵與值之間為單一等號', 'cookie=abc123', 'cookie=***'],
        ['非標頭形: 以;相連之後段一併遮罩(多遮一個字)', 'cookie=abc; retry later', 'cookie=*** later'],
        ['網址查詢之cookie參數不視為標頭(空白後保留)', 'GET /?cookie=abc&n=1 HTTP/1.1', 'GET /?cookie=*** HTTP/1.1'],
        ['鍵名結尾為cookie', 'mycookie=1 a=2', 'mycookie=*** a=2'],
        ['鍵名結尾為cookie, 在引號內', '"mycookie=abc","n":1', '"mycookie=***","n":1'],
        ['非標頭形, 項之值以雙引號包住(內含空白與分號), 其後另有一項', 'mycookie=a="x y; z"; tk=SECRET2 end', 'mycookie=*** end'],
        ['非標頭形, 項之值之雙引號未閉合, 遮至列尾', 'x-cookie: a=1; b="SECRET1 y\nHost: x', 'x-cookie: ***\nHost: x'],
        ['JSON之值為null, 其後字串內之引號不屬該值(同password)', '{"cookie":null,"user":"svc a; b","n":1}', '{"cookie":"***","user":"svc a; b","n":1}'],
        ['對照: password之同形', '{"password":null,"user":"svc a; b","n":1}', '{"password":"***","user":"svc a; b","n":1}'],
        ['套件自身之驗證訊息(與opt.token同)', 'invalid opt.cookie: must be a non-empty string', 'invalid opt.cookie: *** be a non-empty string'],
        ['說明文字不視為標頭(只遮一個字)', 'Set the cookie: use name=value pairs', 'Set the cookie: *** name=value pairs'],
        ['鍵後為空而下一列另有內容(同password)', 'Cookie:\nHost: x', 'Cookie:\n*** x'],
        ['對照: password之同形', 'password:\nHost: x', 'password:\n*** x'],
        ['鍵後即文字結尾', 'Cookie: ', 'Cookie: '],
        ['cookieName(鍵後非引號、冒號或等號)', 'cookieName=sid', 'cookieName=sid'],
        ['cookies', 'cookies: 3', 'cookies: 3'],
        ['已知限制: 名稱與值分列之陣列(rawHeaders)不遮', '["Cookie","sid=abc123"]', '["Cookie","sid=abc123"]'],
        //值段之結尾: 不超出所在引號; 引號之找不到次數每列重計
        ['非標頭形位於單引號內, 值含="而其後另有雙引號, 遮至該單引號', `log 'mycookie=x="b' c="d"`, `log 'mycookie=***' c="d"`],
        ['前五列各有一個未閉合之引號, 其後一列之標頭仍只遮至所在引號', `${'x "\n'.repeat(5)}curl -H 'Cookie: a=1' http://x`, `${'x "\n'.repeat(5)}curl -H 'Cookie: ***' http://x`],
        //值段內另有其他憑證鍵(其值在段外者見語料T29、T30)
        ['標頭形, 另一個憑證鍵與其值皆在段內', 'Cookie: a=1; token=SECRET1; b=2\nHost: x', 'Cookie: ***\nHost: x'],
        ['單引號內之標頭形, 第一段之名即另一個憑證鍵', `curl -H 'Cookie: token=SECRET1; b=2' http://x`, `curl -H 'Cookie: ***' http://x`],
        ['陣列值內另有憑證鍵, 其引號值超出該陣列', 'cookie=[token="a]SECRET1" n=1', 'cookie=[***" n=1'],
        ['段內之另一個cookie鍵, 其引號值在段外', `cookie=a;cookie='SECRET1' n=1`, `cookie=***'***' n=1`],
    ]
    for (let [label, s, r] of cases) {
        it(`${label}: ${JSON.stringify(s).slice(0, 90)}`, function() {
            assert.strict.deepStrictEqual(maskDiagText(s, []), r)
        })
    }

    it(`同列另有其他憑證鍵、Bearer與網址帳密者仍各自遮罩`, function() {
        assert.strict.deepStrictEqual(maskDiagText('token=abc cookie=k1; x=2 y mongodb://u:p@h/d', []), 'token=*** cookie=*** y mongodb://***@h/d')
        assert.strict.deepStrictEqual(maskDiagText('Authorization: Bearer abc.def\nCookie: a=1; b=2', []), 'Authorization: ***\nCookie: ***')
    })

    it(`opt.oneline為true時換行先改為空白, 標頭形之cookie遮至全文結尾(寧可多遮)`, function() {
        assert.strict.deepStrictEqual(maskDiagText('Cookie: a=1; b=2\nHost: x', [], { oneline: true }), 'Cookie: ***')
    })

    it(`opt.credPatterns恰為false時不遮`, function() {
        assert.strict.deepStrictEqual(maskDiagText('Cookie: a=1; b=2', [], { credPatterns: false }), 'Cookie: a=1; b=2')
    })

    it(`cookie鍵不使其後之憑證漏出: 隨機組合之文字(固定種子), 凡把cookie字樣換成非憑證之同長字樣時有遮之片段, 原文亦有遮`, function() {
        //R-DIAG-01規則4: cookie之值段另取, 其餘憑證鍵與無此cookie鍵時一樣被找到. 對照文字只差鍵名, 其遮罩結果即「無cookie鍵」時應遮之全部片段
        let seed = 20261224
        let rnd = () => { //固定種子之亂數(mulberry32)
            seed = seed + 0x6D2B79F5 | 0
            let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
            return ((t ^ t >>> 14) >>> 0) / 4294967296
        }
        let pick = (a) => a[Math.floor(rnd() * a.length)]
        let keys = [['cookie', 'Cookie', 'Set-Cookie', 'useCookie', 'invalid cookie'], ['password', 'token', 'Pwd', 'api-key', 'authorization', 'mytoken'], ['user', 'Host', 'msg']]
        let seps = [':', '=', ': ', ' = ', ' : ']
        let dels = [';', '; ', ',', ', ', '&', ' ', '\n', '\t']
        let opens = ['', '', '', '"', '\'', '[', '["', '{', '{"']
        let closes = { '"': '"', '\'': '\'', '[': ']', '["': '"]', '{': '}', '{"': '"}' }
        let words = ['none', 'null', 'a=1', 'x y', '', 'Basic ', 'token ']
        let bad = []
        let masked = 0
        for (let t = 0; t < 6000; t++) {
            let s = ''
            let c = 0
            let z = () => `Zq${c++}xW`
            for (let i = 2 + Math.floor(rnd() * 7); i > 0; i--) {
                let q = pick(opens)
                let kq = pick(['', '', '"', '\''])
                let v = rnd() < 0.6 ? pick(['', '', '', ...words]) + z() : pick(words)
                s += `${rnd() < 0.1 ? '' : kq}${pick(pick(keys))}${kq}${pick(seps)}${q}${v}${rnd() < 0.85 ? (closes[q] || '') : ''}${rnd() < 0.8 ? pick(dels) : ''}${rnd() < 0.2 ? z() : ''}`
            }
            let r = maskDiagText(s, [])
            let r0 = maskDiagText(s.replace(/cookie/gi, 'cooooo'), [])
            for (let i = 0; i < c; i++) {
                if (!r0.includes(`Zq${i}xW`)) {
                    masked++
                    if (r.includes(`Zq${i}xW`)) {
                        bad.push([s, r])
                    }
                }
            }
        }
        assert.ok(masked > 5000, `對照文字遮罩之片段數${masked}`) //前提: 對照有鑑別力
        assert.strict.deepStrictEqual(bad.slice(0, 3), [])
    })

    it(`已知限制: 值為物件之文字只遮其開頭之{(改用maskDiagCopy者整體遮罩); util.inspect之單引號字串內再含JSON且密碼含雙引號者漏出後半`, function() {
        //maskDiagText之JSDoc〈已知限制〉; 行為改變時本案提醒更新文件
        assert.strict.deepStrictEqual(maskDiagText('{"password":{"value":"abc123"},"cookie":{"sid":"abc123"},"n":1}', []), '{"password":***"value":"abc123"},"cookie":***"sid":"abc123"},"n":1}')
        assert.strict.deepStrictEqual(maskDiagCopy({ password: { value: 'abc123' }, cookie: { sid: 'abc123' }, n: 1 }, []), { password: '***', cookie: '***', n: 1 })
        let s = util.inspect({ a: JSON.stringify({ password: 'zz"abc123', n: 1 }) })
        assert.strict.deepStrictEqual(s, `{ a: '{"password":"zz\\\\"abc123","n":1}' }`) //前提: 內層跳脫之反斜線再被跳脫, 而引號不跳脫
        assert.strict.deepStrictEqual(maskDiagText(s, []), `{ a: '{"password":"***"abc123","n":1}' }`)
    })

    it(`耗時與長度成正比(長cookie、連續之cookie鍵、大量引號)`, function() {
        let rep = (u) => (n) => u.repeat(Math.ceil(n / u.length)).slice(0, n)
        let shapes = [
            ['一個長cookie', (n) => `Cookie: a=1; ${rep('k=v; ')(n)}`],
            ['連續之cookie鍵', rep('cookie=a ')],
            ['連續之標頭形', rep('cookie: a=1\n')],
            ['引號與cookie鍵交替', rep('"cookie=a=1')],
            ['單雙引號交替', rep(`'"cookie: a=1 `)],
            ['值內未閉合之引號', rep('cookie=a="x; ')],
            ['一個值段內之大量cookie鍵', rep('cookie=a;')],
            ['值段內之其他憑證鍵', rep('cookie=token cookie=token:')],
            ['引號值內之大量cookie鍵與其他憑證鍵', (n) => `cookie="${rep(`token=a cookie='`)(n)}`],
        ]
        for (let [label, mk] of shapes) {
            let x = cpuRatio(mk, 190000)
            assert.ok(x < 30, `${label}: ${x.toFixed(1)}倍`)
        }
    })

    it(`列內有大量找不到結束引號之引號、或引號巢狀極深時, 判定外層引號之成本仍為線性(與無cookie鍵之同文字相比)`, function() {
        //引號前之反斜線逐一遞減, 故每個引號皆找不到同層之結束引號(其後另接逐一遞增者則為逐層巢狀); 不設次數與層數上限時每個引號各掃描至列尾或其結束引號
        let head = ''
        let tail = ''
        for (let k = 1300; k > 0; k--) {
            head += `${'\\'.repeat(k)}"`
            tail = `${'\\'.repeat(k)}"${tail}`
        }
        assert.strict.deepStrictEqual(maskDiagText(`${head} cookie: a=1; b=2`, [], { maxInput: 2000000 }), `${head} cookie: ***`)
        for (let [label, mk] of [['找不到結束引號', (key) => `${head} ${key}: a=1`], ['逐層巢狀', (key) => `${head} ${key}: a=1 ${tail}`]]) {
            cpuOf(mk('cooky')) //暖機
            let x = cpuOf(mk('cookie')) / Math.max(cpuOf(mk('cooky')), FLOOR_US)
            assert.ok(x < 30, `${label}: ${x.toFixed(1)}倍`)
        }
    })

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
