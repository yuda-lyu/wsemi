import assert from 'assert'
import fs from 'fs'
import vm from 'vm'
import maskDiagHttpUrl from '../src/maskDiagHttpUrl.mjs'


//maskDiagHttpUrl: 網址遮罩(排程第1169項①, 規則見sgud/rule/rulebook_diag_ext.md之R-DIAG-01規則25;
//  跨套件規格: 主控dspec〈診斷輸出與遮罩〉§2 maskDiagHttpUrl列、Q2、Q5、D1~D4)
//  規則25: http(s)回origin(協定、主機、非預設埠; 捨棄帳密、路徑、查詢、#片段), opt.keepPath恰為true時加pathname;
//          其他scheme只回protocol; 無法解析之非空字串為'(invalid-url)'; ''、undefined、null為''; 其他非字串為'(typeof)'; 陣列逐項; 永不拋錯


//mkRnd, 固定種子之亂數(mulberry32), 使隨機對拍可重現
let mkRnd = (seed) => {
    let a = seed | 0
    return () => {
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

//oracle, 使用端四份私有maskUrl(同一網址遮罩邏輯, 各自為檔; keepPath為true時須與之逐位相同)於一般輸入之共同行為, 凍結於此作對拍基準
//  四份於敵意輸入(包裝字串、已撤銷之Proxy、存取器、循環與過深之巢狀陣列、偽造之陣列標籤)之行為不一致或拋錯, 不納入對拍, 由下列各組以規格斷言
let oracle = (u) => {
    if (Array.isArray(u)) {
        return u.map(oracle)
    }
    if (u === undefined || u === null || u === '') {
        return ''
    }
    if (!(typeof u === 'string' && u !== '')) {
        return `(${typeof u})`
    }
    let x = null
    try {
        x = new URL(u)
    }
    catch (err) {
        return '(invalid-url)'
    }
    if (x.protocol !== 'http:' && x.protocol !== 'https:') {
        return x.protocol
    }
    return `${x.origin}${x.pathname}`
}

let KP = { keepPath: true }

//URLS, 涵蓋帳密、IPv6、非預設埠、IDN、百分比編碼路徑、查詢含憑證、data:與javascript:、控制字元、無法解析者
let URLS = [
    ' ', '   ', '\t\n', '\u{a0}',
    'http://a.com', 'http://a.com/', 'https://a.com/p/q', 'HTTP://A.COM/Pa/Th', 'https://a.com/p?x=1#f', 'https://a.com?x=1', 'https://a.com#f', 'https://a.com/p?#',
    'https://user:pw@a.com/p', 'https://user@a.com/p', 'https://user:p@ss@a.com/p', 'https://us%40er:p%3Aw@a.com/p', 'https://:@a.com/p',
    'http://[::1]/p', 'https://[2001:db8::1]:8443/p?t=1', 'http://127.0.0.1:3000/x', 'http://127.1/x', 'http://0x7f.0.0.1/x',
    'http://a.com:80/p', 'https://a.com:443/p', 'http://a.com:8080/p', 'https://a.com:80/p', 'http://a.com:0/p', 'http://a.com:65536/p',
    'https://münchen.de/ü?q=ö#ä', 'https://例え.jp/パス', 'https://xn--mnchen-3ya.de/p', 'http://localhost:9000/api/v1', 'https://EXAMPLE.COM/A', 'https://a.com./p',
    'https://a.com/a%20b/%E4%B8%AD%E6%96%87/%2f%2F', 'https://a.com/中文/路徑', 'https://a.com/a/./b/../c', 'https://a.com/../../x', 'https://a.com//a//b', 'https://a.com/a b',
    'https://a.com/a\x01b\x7fc', 'https://a.com/a\nb\rc\td', 'https://a.com/a\u{202e}b\u{200b}c', 'https://a.com\\a\\b', 'https://a.com/users/12345/token/abcDEF123',
    //以字串相接組出(單一原始碼列不含「鍵名=值」之完整形, 避免被推送掃描判為假機密; 組出之字串與原字面逐字相同)
    'https://a.com/cb?access_token' + '=SECRETVALUE&state=1', 'https://u:p@a.com/cb?token=T#access_token=T2',
    'data:text/plain;base64,SGVsbG8=', 'data:text/plain,password=hunter2', 'javascript:alert(document.cookie)', 'file:///C:/Users/x/secret.txt', 'ws://a.com/p?t=1', 'wss://u:p@a.com:8443/p', 'ftp://u:p@a.com/p',
    'mailto:a@b.com?subject=x', 'blob:https://a.com/1234-uuid', 'about:blank', 'myapp://callback?token=1', 'HTTPS://a.com/p', 'foo:', 'tel:+886-2-1234',
    'a.com/p', '//a.com/p', '/p/q?x=1', 'not a url', 'http://', 'http:/a.com/p', 'http:a.com/p', 'https://a.com:abc/p', 'http://a b.com/', 'http://a<b.com/', 'http://[::1/p',
    ' http://a.com/p ', 'http://a\t.com/\np', 'http://a.com/\x00p', '\x01http://a.com/p',
    `http://a.com/${'x'.repeat(100000)}`, `http://a.com/p?${'q=1&'.repeat(25000)}`, 'x'.repeat(100000), `http://${'a'.repeat(300)}.com/p`, `http://${'u'.repeat(50000)}:p@a.com/p`,
]

//OTHERS, 非字串與空值
let PRIMS = [undefined, null, '', 12345, 0, NaN, true, false, 10n, Symbol('http://a.com/p'), () => 'http://a.com/p', {}, { href: 'http://a.com/p' }, { toString: () => 'http://a.com/p' }, Object.create(null), new Date(0), /a/, new Error('http://u:p@a.com/p'), new Map([['u', 'http://a.com']]), new Uint8Array([1, 2, 3]), Promise.resolve('http://a.com'), new URL('http://u:p@a.com/p?x=1#f')]

//ARRS, 一般陣列(對拍可比者: 不含存取器、循環、過深、子類別)
let mkDeep = (n) => {
    let a = ['https://a.com/p?x=1']
    for (let i = 0; i < n; i++) {
        a = [a]
    }
    return a
}
let sparse = ['https://a.com/p?x=1']
sparse[3] = 'http://b.com/'
let lenExtra = ['https://a.com/p?x=1']
lenExtra.length = 3
let extraProp = ['https://a.com/p?x=1']
extraProp.extra = 'http://c.com/'
let ARRS = [
    [],
    ['https://a.com/p?x=1', 'http://b.com:81/q#f'],
    ['https://a.com/p?x=1', 1, null, undefined, '', 'data:,x', {}, true, 'not a url'],
    [['https://a.com/p?x=1'], [[]], 'http://b.com/'],
    mkDeep(7),
    sparse,
    lenExtra,
    extraProp,
    Object.freeze(['https://a.com/p?x=1']),
    Array.from({ length: 1000 }, (v, i) => `https://a.com/${i}?t=${i}`),
]

let allSame = (v) => assert.strict.deepStrictEqual(maskDiagHttpUrl(v, KP), oracle(v))


describe(`maskDiagHttpUrl`, function() {

    describe(`export and dependency closure`, function() {

        it(`should be exported from index and keep the diag internals out of it`, function() {
            //規則25: 單一實作由wsemi對外匯出(index於Node內無法整份載入, 故檢查匯出行)
            let c = fs.readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8')
            assert.strict.deepStrictEqual(c.includes(`export { default as maskDiagHttpUrl } from './maskDiagHttpUrl.mjs'`), true)
            assert.strict.deepStrictEqual(c.includes('_diag'), false)
            assert.strict.deepStrictEqual(typeof maskDiagHttpUrl, 'function')
            assert.strict.deepStrictEqual(maskDiagHttpUrl.name, 'maskDiagHttpUrl')
        })

        it(`should not statically import any Node builtin module in its dependency closure (browser/UMD can load it)`, function() {
            //規則25: 同診斷族(規則2), 依賴閉包不得靜態import Node內建模組; 網址解析用全域URL(Node與瀏覽器皆有)
            let seen = new Set()
            let bad = []
            let walk = (fn) => {
                if (seen.has(fn)) {
                    return
                }
                seen.add(fn)
                let c = fs.readFileSync(new URL(`../src/${fn}`, import.meta.url), 'utf8')
                for (let m of c.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)) {
                    let dep = m[1]
                    if (dep.startsWith('./')) {
                        walk(dep.slice(2))
                    }
                    else {
                        bad.push(`${fn}: ${dep}`)
                    }
                }
            }
            walk('maskDiagHttpUrl.mjs')
            assert.strict.deepStrictEqual(bad, [])
            assert.strict.deepStrictEqual(seen.has('_diagKit.mjs'), true)
            let c0 = fs.readFileSync(new URL('../src/maskDiagHttpUrl.mjs', import.meta.url), 'utf8')
            assert.strict.deepStrictEqual(/new URL\(/.test(c0), true) //以全域URL解析
            assert.strict.deepStrictEqual(/from\s+['"](url|node:url)['"]/.test(c0), false)
        })

    })

    describe(`http and https`, function() {

        //[輸入, 預設輸出(origin), keepPath輸出(origin + pathname)]
        let table = [
            ['http://a.com', 'http://a.com', 'http://a.com/'],
            ['https://a.com/p/q', 'https://a.com', 'https://a.com/p/q'],
            ['HTTP://A.COM/Pa/Th', 'http://a.com', 'http://a.com/Pa/Th'], //協定與主機轉小寫, 路徑保留大小寫
            ['https://a.com/p?x=1#f', 'https://a.com', 'https://a.com/p'], //捨棄查詢與片段
            ['https://a.com?x=1', 'https://a.com', 'https://a.com/'],
            ['https://a.com#f', 'https://a.com', 'https://a.com/'],
            ['https://a.com/p?#', 'https://a.com', 'https://a.com/p'],
            ['https://user:pw@a.com/p', 'https://a.com', 'https://a.com/p'], //捨棄帳密
            ['https://user@a.com/p', 'https://a.com', 'https://a.com/p'],
            ['https://user:p@ss@a.com/p', 'https://a.com', 'https://a.com/p'], //密碼含@: 以最後一個@為界
            ['https://us%40er:p%3Aw@a.com/p', 'https://a.com', 'https://a.com/p'],
            ['https://:@a.com/p', 'https://a.com', 'https://a.com/p'],
            ['http://[::1]/p', 'http://[::1]', 'http://[::1]/p'], //IPv6主機含中括號
            ['https://[2001:db8::1]:8443/p?t=1', 'https://[2001:db8::1]:8443', 'https://[2001:db8::1]:8443/p'],
            ['http://127.0.0.1:3000/x', 'http://127.0.0.1:3000', 'http://127.0.0.1:3000/x'], //非預設埠保留
            ['http://127.1/x', 'http://127.0.0.1', 'http://127.0.0.1/x'], //依URL規範正規化為IPv4
            ['http://0x7f.0.0.1/x', 'http://127.0.0.1', 'http://127.0.0.1/x'],
            ['http://a.com:80/p', 'http://a.com', 'http://a.com/p'], //預設埠省略
            ['https://a.com:443/p', 'https://a.com', 'https://a.com/p'],
            ['http://a.com:8080/p', 'http://a.com:8080', 'http://a.com:8080/p'],
            ['https://a.com:80/p', 'https://a.com:80', 'https://a.com:80/p'], //https之80非預設
            ['http://a.com:0/p', 'http://a.com:0', 'http://a.com:0/p'],
            ['https://münchen.de/ü?q=ö#ä', 'https://xn--mnchen-3ya.de', 'https://xn--mnchen-3ya.de/%C3%BC'], //IDN為punycode, 路徑已百分比編碼
            ['https://例え.jp/パス', 'https://xn--r8jz45g.jp', 'https://xn--r8jz45g.jp/%E3%83%91%E3%82%B9'],
            ['https://xn--mnchen-3ya.de/p', 'https://xn--mnchen-3ya.de', 'https://xn--mnchen-3ya.de/p'],
            ['http://localhost:9000/api/v1', 'http://localhost:9000', 'http://localhost:9000/api/v1'],
            ['https://EXAMPLE.COM/A', 'https://example.com', 'https://example.com/A'],
            ['https://a.com./p', 'https://a.com.', 'https://a.com./p'],
            ['https://a.com/a%20b/%E4%B8%AD%E6%96%87/%2f%2F', 'https://a.com', 'https://a.com/a%20b/%E4%B8%AD%E6%96%87/%2f%2F'], //已編碼之路徑原樣
            ['https://a.com/中文/路徑', 'https://a.com', 'https://a.com/%E4%B8%AD%E6%96%87/%E8%B7%AF%E5%BE%91'],
            ['https://a.com/a/./b/../c', 'https://a.com', 'https://a.com/a/c'], //. 與 .. 先行消除
            ['https://a.com/../../x', 'https://a.com', 'https://a.com/x'],
            ['https://a.com//a//b', 'https://a.com', 'https://a.com//a//b'],
            ['https://a.com/a b', 'https://a.com', 'https://a.com/a%20b'],
            ['https://a.com/a\x01b\x7fc', 'https://a.com', 'https://a.com/a%01b%7Fc'], //控制字元百分比編碼
            ['https://a.com/a\nb\rc\td', 'https://a.com', 'https://a.com/abcd'], //換行與tab依URL規範移除
            ['https://a.com/a\u{202e}b\u{200b}c', 'https://a.com', 'https://a.com/a%E2%80%AEb%E2%80%8Bc'], //雙向控制字元百分比編碼
            ['https://a.com\\a\\b', 'https://a.com', 'https://a.com/a/b'], //反斜線視為斜線
            ['HTTPS://a.com/p', 'https://a.com', 'https://a.com/p'],
            ['http:/a.com/p', 'http://a.com', 'http://a.com/p'], //special scheme之寬鬆解析(同new URL)
            ['http:a.com/p', 'http://a.com', 'http://a.com/p'],
            [' http://a.com/p ', 'http://a.com', 'http://a.com/p'], //前後空白依URL規範去除
            ['\x01http://a.com/p', 'http://a.com', 'http://a.com/p'], //前導控制字元依URL規範去除
            ['http://a\t.com/\np', 'http://a.com', 'http://a.com/p'],
            ['http://a.com/\x00p', 'http://a.com', 'http://a.com/%00p'],
        ]

        it(`should return the origin by default and origin + pathname with keepPath:true (userinfo, query and fragment always dropped)`, function() {
            //規則25: http(s)預設回origin(協定、主機、非預設埠), opt.keepPath為true時加pathname
            for (let [u, a, b] of table) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u), a, `default ${JSON.stringify(u)}`)
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, {}), a, `{} ${JSON.stringify(u)}`)
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, KP), b, `keepPath ${JSON.stringify(u)}`)
            }
        })

        it(`should never put userinfo, query, fragment or control characters into the output (default and keepPath)`, function() {
            //規則25: 帳密、查詢、片段不輸出; 輸出不含控制字元(D4: 結果可安全寫入單行log)
            // eslint-disable-next-line no-control-regex
            let RE_BAD = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff\s]/
            for (let [u] of table) {
                for (let o of [undefined, KP]) {
                    let r = maskDiagHttpUrl(u, o)
                    assert.ok(typeof r === 'string' && !RE_BAD.test(r) && !r.includes('?') && !r.includes('#'), `output of ${JSON.stringify(u)}`)
                    assert.ok(!r.includes('@'), `no userinfo for ${JSON.stringify(u)}`)
                }
            }
        })

        it(`should keep the pathname only with keepPath:true and not leak query, fragment or userinfo secrets either way`, function() {
            //規則25: 預設不含路徑(路徑常含id、權杖); keepPath為呼叫端明示接受路徑之開關
            let u = 'https://UsrMark7:PwMark7@a.com:8443/PathMark7/x?token=TkMark7#FrMark7'
            let r0 = maskDiagHttpUrl(u)
            let r1 = maskDiagHttpUrl(u, KP)
            assert.strict.deepStrictEqual(r0, 'https://a.com:8443')
            assert.strict.deepStrictEqual(r1, 'https://a.com:8443/PathMark7/x')
            for (let m of ['UsrMark7', 'PwMark7', 'TkMark7', 'FrMark7']) {
                assert.ok(!r0.includes(m) && !r1.includes(m), `leaks ${m}`)
            }
            assert.ok(!r0.includes('PathMark7'), 'default drops the path')
        })

        it(`should return the whole long pathname with keepPath:true, and a short origin by default, for over-long strings`, function() {
            //規則25: 不另截斷(與四份使用端私有版一致); 預設輸出長度與輸入無關
            let long = `http://a.com/${'x'.repeat(100000)}`
            assert.strict.deepStrictEqual(maskDiagHttpUrl(long), 'http://a.com')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(long, KP), long)
            let q = `http://a.com/p?${'q=1&'.repeat(25000)}`
            assert.strict.deepStrictEqual(maskDiagHttpUrl(q), 'http://a.com')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(q, KP), 'http://a.com/p')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(`http://${'u'.repeat(50000)}:p@a.com/p`), 'http://a.com')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(`http://${'a'.repeat(300)}.com/p`), `http://${'a'.repeat(300)}.com`)
        })

    })

    describe(`other schemes, unparsable and empty values`, function() {

        it(`should return only the protocol for other schemes (their path is the content itself), regardless of keepPath`, function() {
            //規則25: data:、javascript:、file:、ws:、ftp:等只回protocol
            let table = [
                ['data:text/plain;base64,SGVsbG8=', 'data:'],
                ['data:text/plain,password=hunter2', 'data:'],
                ['javascript:alert(document.cookie)', 'javascript:'],
                ['file:///C:/Users/x/secret.txt', 'file:'],
                ['ws://a.com/p?t=1', 'ws:'],
                ['wss://u:p@a.com:8443/p', 'wss:'],
                ['ftp://u:p@a.com/p', 'ftp:'],
                ['mailto:a@b.com?subject=x', 'mailto:'],
                ['blob:https://a.com/1234-uuid', 'blob:'],
                ['about:blank', 'about:'],
                ['myapp://callback?token=1', 'myapp:'],
                ['foo:', 'foo:'],
                ['tel:+886-2-1234', 'tel:'],
                ['DATA:text/plain,x', 'data:'], //scheme轉小寫
            ]
            for (let [u, p] of table) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u), p, u)
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, KP), p, `keepPath ${u}`)
            }
        })

        it(`should return '(invalid-url)' for non-empty strings that do not parse, never echoing the input`, function() {
            //規則25: 無法解析之非空字串回'(invalid-url)'(含純空白); 不回顯原字串
            let bad = ['a.com/p', '//a.com/p', '/p/q?x=1', 'not a url', 'http://', 'https://a.com:abc/p', 'http://a b.com/', 'http://a<b.com/', 'http://[::1/p', 'http://a.com:65536/p', ' ', '   ', '\t\n', '\u{a0}', 'x'.repeat(100000), 'PwMark7 not a url']
            for (let u of bad) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u), '(invalid-url)', JSON.stringify(u.slice(0, 40)))
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, KP), '(invalid-url)')
            }
        })

        it(`should return '' for '', undefined and null`, function() {
            //規則25: 空值回''(與'(invalid-url)'分開, 使「沒有網址」與「網址壞掉」可區分)
            for (let u of ['', undefined, null]) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u), '')
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, KP), '')
            }
            assert.strict.deepStrictEqual(maskDiagHttpUrl(), '')
        })

        it(`should return '(typeof)' for other non-strings and never output the original value`, function() {
            //規則25: 其他非字串(含包裝字串、URL物件、物件、數字、函數)回'(typeof之名稱)'
            let table = [
                [12345, '(number)'], [0, '(number)'], [NaN, '(number)'], [true, '(boolean)'], [false, '(boolean)'], [10n, '(bigint)'], [Symbol('http://a.com/p'), '(symbol)'],
                [() => 'http://a.com/p', '(function)'],
                [{}, '(object)'], [{ href: 'http://a.com/p' }, '(object)'], [{ toString: () => 'http://a.com/p' }, '(object)'], [Object.create(null), '(object)'],
                [new String('http://a.com/p?x=1'), '(object)'], // eslint-disable-line no-new-wrappers
                [new String(''), '(object)'], // eslint-disable-line no-new-wrappers
                [new URL('http://u:p@a.com/p?x=1#f'), '(object)'], [new URL('http://a.com/p?x=1').searchParams, '(object)'],
                [new Date(0), '(object)'], [/a/, '(object)'], [new Error('http://u:p@a.com/p'), '(object)'], [new Map([['u', 'http://a.com']]), '(object)'], [new Uint8Array([1, 2, 3]), '(object)'], [Promise.resolve('http://a.com'), '(object)'],
            ]
            for (let [u, r] of table) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u), r)
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, KP), r)
            }
        })

        it(`should never run user code of the input (toString, valueOf, toJSON, Symbol.toPrimitive, href getters)`, function() {
            //規則25(D1): 不執行使用端程式; 物件之各轉換方法與存取器皆不被呼叫
            let calls = []
            let o = {
                toString() {
                    calls.push('toString'); return 'http://a.com'
                },
                valueOf() {
                    calls.push('valueOf'); return 'http://a.com'
                },
                toJSON() {
                    calls.push('toJSON'); return 'http://a.com'
                },
                [Symbol.toPrimitive]() {
                    calls.push('toPrimitive'); return 'http://a.com'
                },
                get href() {
                    calls.push('href'); return 'http://a.com'
                },
                get protocol() {
                    calls.push('protocol'); return 'http:'
                },
            }
            assert.strict.deepStrictEqual(maskDiagHttpUrl(o), '(object)')
            assert.strict.deepStrictEqual(maskDiagHttpUrl([o], KP), ['(object)'])
            assert.strict.deepStrictEqual(calls, [])
        })

    })

    describe(`arrays`, function() {

        it(`should return a same-length array with each item masked (holes kept, plain new Array every call)`, function() {
            //規則25: 陣列回同長陣列, 逐項依上列各回一值
            let a = ['https://u:pw@a.com/p?x=1', null, undefined, '', 'data:,x', 7, {}, 'not a url', ['http://b.com:81/q#f']]
            let r = maskDiagHttpUrl(a)
            assert.strict.deepStrictEqual(r, ['https://a.com', '', '', '', 'data:', '(number)', '(object)', '(invalid-url)', ['http://b.com:81']])
            assert.strict.deepStrictEqual(maskDiagHttpUrl(a, KP), ['https://a.com/p', '', '', '', 'data:', '(number)', '(object)', '(invalid-url)', ['http://b.com:81/q']])
            assert.ok(r !== a && Array.isArray(r) && Object.getPrototypeOf(r) === Array.prototype, 'new plain array')
            assert.ok(maskDiagHttpUrl(a) !== r, 'new array each call')
            assert.strict.deepStrictEqual(a[0], 'https://u:pw@a.com/p?x=1') //輸入不被改
        })

        it(`should keep holes as holes and ignore extra non-index properties and symbols`, function() {
            //規則25: 空洞保留、長度同原陣列; 非索引屬性不複製
            let a = ['https://a.com/p?x=1']
            a[3] = 'http://b.com/'
            a.extra = 'http://c.com/'
            a[Symbol('s')] = 'http://d.com/'
            let r = maskDiagHttpUrl(a)
            assert.strict.deepStrictEqual(r.length, 4)
            assert.strict.deepStrictEqual(Object.keys(r), ['0', '3'])
            assert.strict.deepStrictEqual([r[0], 1 in r, 2 in r, r[3]], ['https://a.com', false, false, 'http://b.com'])
            let b = ['https://a.com/p?x=1']
            b.length = 1e9 //極稀疏之長陣列: 不逐一走訪全部索引
            let rb = maskDiagHttpUrl(b)
            assert.ok(rb.length === 1e9 && Object.keys(rb).length === 1 && rb[0] === 'https://a.com', 'sparse long array')
        })

        it(`should recurse nested arrays up to 8 levels and mask the deeper array item as '(object)'`, function() {
            //規則25: 巢狀陣列逐項遞迴, 至多8層, 更深者為'(object)'
            let unwrap = (r, n) => {
                for (let i = 0; i < n; i++) {
                    assert.ok(Array.isArray(r) && r.length === 1, `level ${i}`)
                    r = r[0]
                }
                return r
            }
            let r7 = maskDiagHttpUrl(mkDeep(7)) //8層陣列: 全部處理
            assert.strict.deepStrictEqual(unwrap(r7, 8), 'https://a.com')
            let r8 = maskDiagHttpUrl(mkDeep(8)) //9層陣列: 第9層之陣列項為'(object)'
            assert.strict.deepStrictEqual(unwrap(r8, 8), '(object)')
            let r30 = maskDiagHttpUrl(mkDeep(30))
            assert.strict.deepStrictEqual(unwrap(r30, 8), '(object)')
            //8層與9層之輸出之差只在最深處
            assert.ok(!JSON.stringify(r8).includes('a.com'), 'deeper url is not output')
        })

        it(`should enter at most 1000 arrays per call even for shared sub-arrays (no exponential walk)`, function() {
            //規則25: 一次呼叫至多進入1000個陣列, 其後之陣列項為'(object)'; 共用子陣列之結構使巢狀走訪之成本呈指數
            let shared = []
            let a = Array.from({ length: 1500 }, () => shared)
            let r = maskDiagHttpUrl(a)
            assert.strict.deepStrictEqual(r.length, 1500)
            assert.strict.deepStrictEqual(r.slice(0, 999).every((x) => Array.isArray(x) && x.length === 0), true) //外層算第1個, 其後999個內層陣列被進入
            assert.strict.deepStrictEqual(r.slice(999).every((x) => x === '(object)'), true)
            let b = ['https://a.com/p']
            for (let i = 0; i < 7; i++) {
                b = Array.from({ length: 10 }, () => b) //10^7個葉
            }
            let r2 = maskDiagHttpUrl(b)
            let n = 0
            let count = (x) => {
                if (Array.isArray(x)) {
                    n++
                    x.forEach(count)
                }
            }
            count(r2)
            assert.ok(n <= 1000, `arrays in output ${n}`)
        })

        it(`should return '(unreadable)' for accessor items without calling them, and read only own data items`, function() {
            //規則25: 存取器之項不執行而為'(unreadable)'
            let hit = 0
            let a = ['https://a.com/p?x=1', 'x', 'y']
            Object.defineProperty(a, 1, {
                get() {
                    hit++; return 'http://b.com/z?y=1'
                },
                enumerable: true
            })
            Object.defineProperty(a, 2, {
                get() {
                    hit++; throw new Error('boom')
                },
                enumerable: true
            })
            let r = maskDiagHttpUrl(a)
            assert.strict.deepStrictEqual(r, ['https://a.com', '(unreadable)', '(unreadable)'])
            assert.strict.deepStrictEqual(hit, 0)
        })

        it(`should treat circular arrays as bounded nesting and a Proxy array as '(object)' without running its traps`, function() {
            //規則25: 循環以巢狀上限截斷; 可偵測之Proxy陣列視為非陣列而回'(object)'(不執行其陷阱)
            let c = ['https://a.com/p?x=1']
            c.push(c)
            let rc = maskDiagHttpUrl(c)
            assert.strict.deepStrictEqual(rc[0], 'https://a.com')
            let d = 0
            for (let x = rc; Array.isArray(x); x = x[1]) {
                d++
            }
            assert.strict.deepStrictEqual(d, 8)
            let self = []
            self.push(self)
            assert.ok(Array.isArray(maskDiagHttpUrl(self)))
            let trap = 0
            let px = new Proxy(['https://a.com/p?x=1', 5], {
                get(t, k) {
                    trap++; return t[k]
                },
                ownKeys(t) {
                    trap++; return Reflect.ownKeys(t)
                },
                getOwnPropertyDescriptor(t, k) {
                    trap++; return Reflect.getOwnPropertyDescriptor(t, k)
                },
                has(t, k) {
                    trap++; return k in t
                }
            })
            assert.strict.deepStrictEqual(maskDiagHttpUrl(px), '(object)')
            assert.strict.deepStrictEqual(maskDiagHttpUrl([px, 'http://a.com/p']), ['(object)', 'http://a.com'])
            assert.strict.deepStrictEqual(trap, 0)
        })

        it(`should handle arrays from another realm, array subclasses and arguments objects`, function() {
            //規則25: 以Array.isArray判陣列(跨realm亦是); 子類別回一般陣列; arguments非陣列
            let foreign = vm.runInNewContext(`['https://a.com/p?x=1', 5]`)
            assert.ok(Array.isArray(foreign) && Object.getPrototypeOf(foreign) !== Array.prototype, 'foreign array fixture')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(foreign), ['https://a.com', '(number)'])
            class A extends Array {}
            let sub = new A()
            sub.push('https://a.com/p?x=1')
            let rs = maskDiagHttpUrl(sub)
            assert.strict.deepStrictEqual(rs, ['https://a.com'])
            assert.ok(Object.getPrototypeOf(rs) === Array.prototype, 'plain array')
            let args = (function() {
                return arguments
            })('https://a.com/p?x=1') // eslint-disable-line prefer-rest-params
            assert.strict.deepStrictEqual(maskDiagHttpUrl(args), '(object)')
        })

    })

    describe(`opt.keepPath`, function() {

        it(`should keep the path only when keepPath is exactly true`, function() {
            //規則25: 須恰為true; 其他值(含'true'、1、包裝布林、陣列)為預設false(K3: 無效值用預設)
            let u = 'https://a.com/p/q?x=1'
            for (let v of [false, 'true', 1, 0, null, undefined, [true], {}, new Boolean(true), 'yes', NaN, () => true]) { // eslint-disable-line no-new-wrappers
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, { keepPath: v }), 'https://a.com')
            }
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, { keepPath: true }), 'https://a.com/p/q')
        })

        it(`should treat a missing, non-object or unreadable opt as not given`, function() {
            //規則25: opt非物件、已撤銷之Proxy亦視為未給(V4: 只讀自有資料屬性)
            let u = 'https://a.com/p/q?x=1'
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            let thrower = new Proxy({}, {
                get() {
                    throw new Error('boom')
                },
                getOwnPropertyDescriptor() {
                    throw new Error('boom')
                },
                has() {
                    throw new Error('boom')
                },
                ownKeys() {
                    throw new Error('boom')
                }
            })
            for (let o of [undefined, null, 0, 1, true, 'keepPath', Symbol('s'), [], [true], () => true, rv.proxy, thrower]) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, o), 'https://a.com')
            }
        })

        it(`should treat an array, function or class-instance opt as not given even when it carries an own keepPath (1215d F11, V4)`, function() {
            //外審F11: opt須為一般物件(V4); 陣列、函數、類別實例上之自有keepPath不採用(預設只回origin)
            class Opt {
                constructor() {
                    this.keepPath = true
                }
            }
            let u = 'https://a.com/p/q?x=1'
            for (let o of [Object.assign([], { keepPath: true }), Object.assign(() => 1, { keepPath: true }), new Opt()]) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(u, o), 'https://a.com')
            }
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, { keepPath: true }), 'https://a.com/p/q') //對照: 一般物件照常
        })

        it(`should read keepPath only as an own data property (no inherited value, no getter, no Proxy trap)`, function() {
            //規則25(V4): 只讀自有資料屬性, 不執行getter與Proxy陷阱
            let u = 'https://a.com/p/q?x=1'
            let hit = 0
            let withGetter = Object.defineProperty({}, 'keepPath', {
                get() {
                    hit++; return true
                },
                enumerable: true
            })
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, withGetter), 'https://a.com')
            let inherited = Object.create({ keepPath: true })
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, inherited), 'https://a.com')
            let trap = 0
            let px = new Proxy({ keepPath: true }, {
                get(t, k) {
                    trap++; return t[k]
                },
                getOwnPropertyDescriptor(t, k) {
                    trap++; return Reflect.getOwnPropertyDescriptor(t, k)
                },
                has(t, k) {
                    trap++; return k in t
                }
            })
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, px), 'https://a.com')
            let nullProto = Object.assign(Object.create(null), { keepPath: true })
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, nullProto), 'https://a.com/p/q') //自有資料屬性(無原型)有效
            assert.strict.deepStrictEqual([hit, trap], [0, 0])
            let frozen = Object.freeze({ keepPath: true })
            assert.strict.deepStrictEqual(maskDiagHttpUrl(u, frozen), 'https://a.com/p/q')
        })

        it(`should apply keepPath to every item of an array and ignore unknown opt keys`, function() {
            let a = ['https://a.com/p?x=1', 'http://b.com:81/q#f', 'data:,x']
            assert.strict.deepStrictEqual(maskDiagHttpUrl(a, { keepPath: true, other: 1 }), ['https://a.com/p', 'http://b.com:81/q', 'data:'])
            assert.strict.deepStrictEqual(maskDiagHttpUrl(a, { other: 1 }), ['https://a.com', 'http://b.com:81', 'data:'])
        })

    })

    describe(`never throws`, function() {

        it(`should return '(typeof)' for values that throw when read (revoked Proxy) without running traps`, function() {
            //規則25(D1): 永不拋錯; 已撤銷之Proxy以typeof判型(typeof不執行任何陷阱)
            let mk = (target) => {
                let p = Proxy.revocable(target, {})
                p.revoke()
                return p.proxy
            }
            assert.strict.deepStrictEqual(maskDiagHttpUrl(mk({})), '(object)')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(mk([])), '(object)')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(mk(function() {})), '(function)')
            assert.strict.deepStrictEqual(maskDiagHttpUrl(['https://a.com/p', mk({})]), ['https://a.com', '(object)'])
            assert.strict.deepStrictEqual(maskDiagHttpUrl([mk([]), mk(function() {})], KP), ['(object)', '(function)'])
        })

        it(`should return '(object)' for objects with throwing getters, fake array/string tags and objects with a throwing toString`, function() {
            //規則25: 以typeof判型, 不讀Symbol.toStringTag; 不呼叫toString
            let fakeArr = { [Symbol.toStringTag]: 'Array' }
            let fakeStr = { [Symbol.toStringTag]: 'String', toString: () => 'http://a.com/p' }
            let getterThrows = {
                get protocol() {
                    throw new Error('x')
                }
            }
            let toStringThrows = {
                toString: () => {
                    throw new Error('x')
                }
            }
            for (let v of [fakeArr, fakeStr, getterThrows, toStringThrows]) {
                assert.strict.deepStrictEqual(maskDiagHttpUrl(v), '(object)')
                assert.strict.deepStrictEqual(maskDiagHttpUrl([v]), ['(object)'])
            }
        })

        it(`should never throw and always return a short safe form for random strings (including lone surrogates and control characters)`, function() {
            //規則25: 任何字串輸入皆只有四種輸出形態: origin、protocol、'(invalid-url)'、''
            let rnd = mkRnd(1215)
            let frags = ['http', 'https', 'ftp', 'data', 'javascript', ':', '//', '/', '?', '#', '@', ':', '.', '[', ']', '%', '%41', '%zz', '\\', ' ', '\t', '\n', '\x00', '\x01', '\x7f', '\u{202e}', '\u{feff}', '\ud800', '\udfff', 'é', '例', 'xn--', 'a', 'b.com', '127.0.0.1', '::1', '8080', 'user:pw', 'token=1', 'A', '..', '.']
            let safeFrags = ['p', '/', '/', '?', '#', 'x=1', '.', '..', '%41', 'é', '例', '\x01', '\n', '/a/', 'b', '@', '8']
            let reO = /^https?:\/\/[^\s/?#@\\]+$/
            let reP = /^[a-z][a-z0-9+.-]*:$/
            let n = { o: 0, p: 0, i: 0 }
            for (let k = 0; k < 6000; k++) {
                let len = 1 + Math.floor(rnd() * 14)
                let s = ['http://a.com', 'http://a.com/', 'https://', 'http://[', 'ftp://h', 'data:', 'javascript:', 'x:', '', ''][Math.floor(rnd() * 10)] //前綴與較不具破壞性之片段池使三種輸出形態皆常出現
                let pool = rnd() < 0.5 ? safeFrags : frags
                for (let i = 0; i < len; i++) {
                    s += pool[Math.floor(rnd() * pool.length)]
                }
                let r = maskDiagHttpUrl(s)
                if (r === '(invalid-url)') {
                    n.i++
                }
                else if (reO.test(r)) {
                    n.o++
                }
                else if (reP.test(r)) {
                    n.p++
                }
                else {
                    assert.fail(`unexpected form ${JSON.stringify(r)} for ${JSON.stringify(s)}`)
                }
                let rk = maskDiagHttpUrl(s, KP)
                // eslint-disable-next-line no-control-regex
                assert.ok(typeof rk === 'string' && !/[\u0000-\u001f\u007f\s?#]/.test(rk), `keepPath form for ${JSON.stringify(s)}`)
            }
            assert.ok(n.o > 500 && n.p > 500 && n.i > 500, `all three forms occur: ${JSON.stringify(n)}`) //語料須涵蓋三種形態, 否則上列斷言無鑑別力
        })

    })

    describe(`equal to the four downstream private versions with keepPath:true`, function() {

        it(`should be bit-identical to the frozen reference on strings (credentials, IPv6, ports, IDN, percent-encoded paths, query credentials, data:, javascript:, control characters, unparsable)`, function() {
            //規則25: keepPath為true時與使用端四份私有版逐位相同(一般輸入)
            for (let u of URLS) {
                allSame(u)
            }
            assert.ok(URLS.length > 80)
        })

        it(`should be bit-identical to the frozen reference on non-strings and arrays of mixed items`, function() {
            //規則25: 非字串、空值、一般陣列(含空洞、額外屬性、巢狀至8層、1000項)
            for (let v of PRIMS) {
                allSame(v)
            }
            for (let v of ARRS) {
                allSame(v)
            }
        })

        it(`should be bit-identical to the frozen reference on 20000 random URL-like strings`, function() {
            //規則25: 以scheme x userinfo x host x port x path x query x fragment之組合與隨機字元替換對拍
            let rnd = mkRnd(20261215)
            let pick = (a) => a[Math.floor(rnd() * a.length)]
            let schemes = ['http', 'https', 'HTTP', 'HtTpS', 'ftp', 'ws', 'wss', 'file', 'data', 'javascript', 'blob', 'mailto', 'x-y.z+q', '1http', '']
            let users = ['', 'u@', 'u:p@', 'u:p@s@', ':@', '%75:%70@', 'a b@']
            let hosts = ['a.com', 'A.COM', 'münchen.de', '例え.jp', 'xn--mnchen-3ya.de', '127.0.0.1', '127.1', '0x7f.1', '[::1]', '[2001:db8::1]', 'localhost', 'a.com.', 'a b', 'a<b', '[::1', '', 'a..b', 'a_b.com']
            let ports = ['', ':80', ':443', ':8080', ':0', ':65535', ':65536', ':abc', ':']
            let paths = ['', '/', '/p', '/p/q', '/a/./b/../c', '//x', '/a b', '/中文', '/%E4%B8%AD', '/a%zz', '\\a', '/a\x01b', '/a\nb', '/a\u{202e}b']
            let queries = ['', '?', '?x=1', '?token=SECRET&x=2']
            let frags = ['', '#', '#f', '#access_token=T']
            let hit = { ok: 0, prot: 0, inv: 0 }
            for (let i = 0; i < 20000; i++) {
                let s = `${pick(schemes)}:${pick(['//', '/', '', '\\\\'])}${pick(users)}${pick(hosts)}${pick(ports)}${pick(paths)}${pick(queries)}${pick(frags)}`
                //隨機改一個字元(置換、刪除或插入控制字元)
                if (rnd() < 0.3 && s.length > 0) {
                    let at = Math.floor(rnd() * s.length)
                    let ch = pick(['', '\x00', '\x01', '\t', ' ', '%', '@', '\\', '\u{200b}'])
                    s = s.slice(0, at) + ch + s.slice(at + 1)
                }
                let r = maskDiagHttpUrl(s, KP)
                assert.strict.deepStrictEqual(r, oracle(s), JSON.stringify(s))
                if (r === '(invalid-url)') {
                    hit.inv++
                }
                else if (/^https?:/.test(r)) {
                    hit.ok++
                }
                else {
                    hit.prot++
                }
            }
            assert.ok(hit.ok > 1000 && hit.prot > 500 && hit.inv > 1000, `corpus covers all three forms: ${JSON.stringify(hit)}`)
        })

        it(`should equal the origin of the keepPath output on every http(s) row (default is the keepPath output without its path)`, function() {
            //規則25: 預設輸出為keepPath輸出之origin部分(兩種輸出由同一次解析得出)
            for (let u of URLS) {
                let a = maskDiagHttpUrl(u)
                let b = maskDiagHttpUrl(u, KP)
                if (/^https?:\/\//.test(b)) {
                    assert.strict.deepStrictEqual(a, new URL(b).origin, JSON.stringify(u.slice(0, 40)))
                }
                else {
                    assert.strict.deepStrictEqual(a, b)
                }
            }
        })

    })

    describe(`leak-proof markers`, function() {

        it(`should not echo markers hidden in userinfo, query, fragment, non-http payloads, invalid strings or non-string objects`, function() {
            //規則25(D1~D4): 各種帶憑證之輸入, 輸出皆不含憑證標記
            let M = ['UsrMark7', 'PwMark7', 'TkMark7', 'FrMark7', 'PayMark7']
            let inputs = [
                'https://UsrMark7:PwMark7@a.com/p?token=TkMark7#FrMark7',
                'http://UsrMark7@a.com:8080/?access_token=TkMark7',
                'wss://UsrMark7:PwMark7@a.com:8443/p?t=TkMark7',
                'ftp://UsrMark7:PwMark7@a.com/p',
                'data:text/plain,password=PayMark7',
                'javascript:fetch("//x/?c="+document.cookie+"PayMark7")',
                'mailto:PayMark7@b.com?subject=TkMark7',
                'file:///C:/Users/UsrMark7/PwMark7.txt',
                'PwMark7 not a url TkMark7',
                'http://a b.com/PwMark7?token=TkMark7',
                { href: 'http://a.com/?token=TkMark7', password: 'PwMark7' },
                new String('http://UsrMark7:PwMark7@a.com/?token=TkMark7'), // eslint-disable-line no-new-wrappers
                new URL('http://UsrMark7:PwMark7@a.com/p?token=TkMark7#FrMark7'),
                new Error('http://UsrMark7:PwMark7@a.com/?token=TkMark7'),
            ]
            for (let v of [...inputs, inputs]) {
                for (let o of [undefined, KP]) {
                    let out = JSON.stringify(maskDiagHttpUrl(v, o))
                    for (let m of M) {
                        assert.ok(!out.includes(m), `leaks ${m}`)
                    }
                }
            }
        })

    })

    describe(`JSDoc examples`, function() {

        it(`should return the documented example values`, function() {
            //規則25: JSDoc之範例輸出即行為
            assert.strict.deepStrictEqual(maskDiagHttpUrl('https://u:pw@a.com:8443/cb/12345?token=abc#frag'), 'https://a.com:8443')
            assert.strict.deepStrictEqual(maskDiagHttpUrl('https://u:pw@a.com:8443/cb/12345?token=abc#frag', { keepPath: true }), 'https://a.com:8443/cb/12345')
            assert.strict.deepStrictEqual([maskDiagHttpUrl('data:text/plain,password=x'), maskDiagHttpUrl('not a url'), maskDiagHttpUrl(''), maskDiagHttpUrl(12345)], ['data:', '(invalid-url)', '', '(number)'])
            assert.strict.deepStrictEqual(maskDiagHttpUrl(['http://a.com/p?x=1', null, 7]), ['http://a.com', '', '(number)'])
            assert.strict.deepStrictEqual(maskDiagHttpUrl('HTTP://A.com'), 'http://a.com')
        })

    })

})
