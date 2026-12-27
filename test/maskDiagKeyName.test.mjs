import assert from 'assert/strict'
import maskDiagText from '../src/maskDiagText.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'
import maskDiagCopy from '../src/maskDiagCopy.mjs'
import genDiagStreamMasker from '../src/genDiagStreamMasker.mjs'


//規格: R-DIAG-01規則30(憑證鍵名之單一判定, 文字與物件共用)、規則31(JSON之null、布林、數字只取代該值且結果仍為合法JSON)


//期望: 2為憑證(值一律遮), 1為由值判定(數量以外之值才遮: 複數之tokens與其前後另有字者, 及憑證字之後為used者), 0為一般欄名(不遮)
let table = [
    //憑證字之後無其他字
    ['password', 2], ['Password', 2], ['PASSWORD', 2], ['dbPassword', 2], ['db_passwd', 2], ['userpwd', 2], ['clientSecret', 2], ['accessToken', 2],
    ['Authorization', 2], ['apiKey', 2], ['api-key', 2], ['X-Api-Key', 2], ['maxToken', 2],
    //憑證字之後另有字: 除一般欄名外皆為憑證
    ['secretKey', 2], ['secretAccessKey', 2], ['tokenValue', 2], ['passwordHash', 2], ['SECRET_KEY', 2], ['secret_access_key', 2], ['AWS_SECRET_ACCESS_KEY', 2],
    ['x-token-value', 2], ['secretkey', 2], ['secretaccesskey', 2], ['tokenvalue', 2], ['passwordhash', 2], ['password2', 2], ['token_1', 2], ['passwordSalt', 2],
    ['apiKeyId', 2], ['authorizationHeader', 2], ['tokenTypePassword', 2], ['tokenCountSecret', 2], ['passwords', 2], ['secrets', 2], ['apiKeys', 2],
    //複數之tokens
    ['tokens', 1], ['accessTokens', 1], ['adminTokens', 1], ['user_tokens', 1], ['TOKENS', 1], ['tokensHash', 1],
    //可為用量亦可為憑證本身者, 由值判定
    ['tokensUsed', 1], ['tokens_in', 1], ['tokens_out', 1], ['tokensRemaining', 1], ['readTokens', 1], ['writeTokens', 1], ['usedTokens', 1], ['cached_tokens', 1],
    ['remainingTokens', 1], ['tokenUsed', 1], ['passwordUsed', 1], ['apiKeyUsed', 1], ['api_key_used', 1],
    //一般欄名
    ['maxTokens', 0], ['max_tokens', 0], ['MAX_TOKENS', 0], ['maxtokens', 0], ['totalTokens', 0], ['cache_read_input_tokens', 0], ['completionTokens', 0], ['inputTokens', 0], ['tokens_limit', 0],
    ['tokens_per_minute', 0], ['tokensLimit', 0], ['tokensPerMinute', 0], ['passwordsCount', 0], ['tokenCount', 0], ['token_count', 0], ['TOKEN_LIMIT', 0], ['tokenLimit', 0], ['tokenType', 0], ['token_type', 0], ['tokenUsage', 0],
    ['tokenExpiry', 0], ['tokenExpiresIn', 0], ['tokenize', 0], ['tokenizer', 0], ['tokenization', 0], ['TOKENIZE', 0], ['tokenise', 0], ['secretary', 0], ['Secretary', 0],
    ['secretariat', 0], ['passwordless', 0], ['passwordPolicy', 0], ['passwordLength', 0], ['secretName', 0], ['tokenUrl', 0],
    //錯誤之類別名與錯誤欄: 其值為錯誤訊息
    ['AuthorizationError', 0], ['TokenError', 0], ['PasswordMismatchError', 0], ['SecretNotFoundException', 0], ['tokensParseError', 0], ['tokenError', 0], ['token_error', 0],
    ['authorizationErrors', 0], ['tokenException', 0],
    //不含憑證字
    ['keyword', 0], ['keywords', 0], ['key', 0], ['monkey', 0], ['passed', 0], ['passage', 0], ['author', 0], ['tok', 0], ['value', 0], ['hash', 0],
]


describe(`maskDiagKeyName`, function() {

    describe(`one rule decides which key names carry a credential`, function() {
        for (let [n, kind] of table) {
            it(`${n}: ${['shown', 'masked unless it is a quantity', 'masked'][kind]}`, function() {
                let hidden = kind !== 0
                let num = kind === 2
                //字串值: 文字(JSON、名=值、名: 值)、對外錯誤值、細節拷貝、Map之鍵、Symbol鍵皆同一結果
                assert.equal(maskDiagText(`{"${n}":"AAA","b":1}`), hidden ? `{"${n}":"***","b":1}` : `{"${n}":"AAA","b":1}`)
                assert.equal(maskDiagText(`x ${n}=AAA y`), hidden ? `x ${n}=*** y` : `x ${n}=AAA y`)
                assert.equal(maskDiagText(`x ${n}: AAA y`), hidden ? `x ${n}: *** y` : `x ${n}: AAA y`)
                assert.equal(maskDiagErr({ [n]: 'AAA' })[n], hidden ? '***' : 'AAA')
                assert.equal(maskDiagCopy({ [n]: 'AAA' }, [])[n], hidden ? '***' : 'AAA')
                assert.equal(maskDiagCopy(new Map([[n, 'AAA']]), []).get(n), hidden ? '***' : 'AAA')
                let sym = Symbol(n)
                assert.equal(maskDiagCopy({ [sym]: 'AAA' }, [])[sym], hidden ? '***' : 'AAA')
                //數字值: 複數之tokens為用量而不遮
                assert.equal(maskDiagText(`{"${n}":123,"b":1}`), num ? `{"${n}":"***","b":1}` : `{"${n}":123,"b":1}`)
                assert.equal(maskDiagText(`x ${n}: 123 y`), num ? `x ${n}: *** y` : `x ${n}: 123 y`)
                assert.equal(maskDiagErr({ [n]: 123 })[n], num ? '***' : 123)
                assert.equal(maskDiagCopy({ [n]: 123 }, [])[n], num ? '***' : 123)
            })
        }
    })

    it(`cookie keeps its own rule: any object key containing it, but in text only a key ending with it`, function() {
        for (let n of ['cookie', 'set-cookie', 'cookieCount', 'cookies']) {
            assert.equal(maskDiagErr({ [n]: 3 })[n], '***')
        }
        assert.equal(maskDiagText('cookieCount: 3, cookies=a'), 'cookieCount: 3, cookies=a')
        assert.equal(maskDiagText('x-cookie: a=1; b=2 end'), 'x-cookie: *** end')
        //憑證字之後以cookie結尾者, 值之範圍依cookie(以;相連之各段皆遮)
        assert.equal(maskDiagText('tokenCookie: a=1; b=2 end'), 'tokenCookie: *** end')
    })

    it(`a credential key inside the value of a cookie key is still found when other letters follow its credential word`, function() {
        assert.equal(maskDiagText('{useCookie:true,passwordHash:"AAA"}'), '{useCookie:***"***"}')
        assert.equal(maskDiagText('{useCookie:true,tokenCount:"AAA"}'), '{useCookie:***"AAA"}') //對照: 一般欄名
        assert.equal(maskDiagText(`{useCookie:true,token${'x'.repeat(40)}:"AAA"}`), '{useCookie:***"***"}')
        //只有憑證字而其後沒有分隔字元者不是鍵: 結果同其他字
        let t = (w) => maskDiagText(`cookie=a,${w},cookie:"A B" end`)
        assert.equal(t('password'), t('harmless'))
    })

    it(`a Map key that is a boxed string or a boxed symbol is judged by its text`, function() {
        let ks = [Object('user'), Object('password'), Object(Symbol('user')), Object(Symbol('token')), 5]
        let r = maskDiagCopy(new Map(ks.map((k) => [k, 'AAA'])), [])
        assert.deepEqual([...r.values()], ['AAA', '***', 'AAA', '***', 'AAA'])
    })

    it(`a key name in text may have up to 200 characters after its credential word, and is masked like the same key of an object`, function() {
        for (let n of [`token_${'x'.repeat(39)}`, `token_${'x'.repeat(40)}`, 'MY_APP_TOKEN_FOR_BILLING_SERVICE_AUTHENTICATION_ENDPOINT', `token_${'x'.repeat(199)}`]) {
            assert.equal(maskDiagText(`${n}=AAA end`), `${n}=*** end`)
            assert.equal(maskDiagText(JSON.stringify({ [n]: 'AAA' })), JSON.stringify(maskDiagCopy({ [n]: 'AAA' }, [])))
        }
        let n = `token_${'x'.repeat(200)}`
        assert.equal(maskDiagText(`${n}=AAA end`), `${n}=AAA end`) //已知限制: 更長者不視為鍵名
        //對照: 一般欄名不因其後之字多而被遮
        assert.equal(maskDiagText(`tokenCount${'X'.repeat(3)}_${'y'.repeat(60)}=5 end`), `tokenCount${'X'.repeat(3)}_${'y'.repeat(60)}=5 end`)
    })

    it(`quantities under plural tokens stay readable in their usual spellings, other values are masked`, function() {
        for (let v of ['0', '12345', '1,234', '12.5k', '1.2M', '100/200', '~500', '87%', 'null', 'true']) {
            assert.equal(maskDiagText(`tokens: ${v} z`), `tokens: ${v} z`)
            assert.equal(maskDiagText(`(tokens=${v}), z`), `(tokens=${v}), z`)
        }
        for (let v of ['12k/200k', '12k/200000', '1.5M/2M', '87/100%']) {
            assert.equal(maskDiagText(`tokens: ${v} z`), `tokens: ${v} z`)
        }
        for (let v of ['abc', '12ab34', '1e5f', 'k', '12k/abc', '12k/', '12k/20kz', '1,abc', '1200,,x', 'null,abc', '12\\q', '12\\nabc']) {
            assert.equal(maskDiagText(`tokens: ${v} z`), 'tokens: *** z')
        }
        assert.equal(maskDiagText('tokens_in=500 tokens_out=20 tokensRemaining: 39999 usedTokens=7'), 'tokens_in=500 tokens_out=20 tokensRemaining: 39999 usedTokens=7')
        assert.equal(maskDiagText('tokens_in=abc tokensRemaining: xyz usedTokens=q1'), 'tokens_in=*** tokensRemaining: *** usedTokens=***')
        assert.equal(maskDiagText('{"tokens":["a","b"],"n":1}'), '{"tokens":[***],"n":1}')
        assert.deepEqual(maskDiagErr({ tokens: ['a', 'b'], n: 1 }), { tokens: '***', n: 1 })
    })

    it(`a quantity followed by a terminal color code or by an escaped line break stays readable`, function() {
        assert.equal(maskDiagText('tokens: \u001b[33m1200\u001b[39m z'), 'tokens: \u001b[33m1200\u001b[39m z')
        assert.equal(maskDiagText('tokens: 1200\u001b[39m z'), 'tokens: 1200\u001b[39m z')
        assert.equal(maskDiagText('{ tokens: \u001b[33m1200\u001b[39m, n: 1 }'), '{ tokens: \u001b[33m1200\u001b[39m, n: 1 }')
        assert.equal(maskDiagText('tokens: 1200\u001b[39mabc z').includes('abc'), false) //色碼之後另有字元者照遮
        assert.equal(maskDiagText('tokens: \u001b[33mabc\u001b[39m z').includes('abc'), false)
        let s = JSON.stringify({ t: '{\n  "tokens": 1200\n}' }) //內嵌之JSON: 值之後為跳脫之換行
        assert.equal(s.includes('\\"tokens\\": 1200\\n'), true)
        assert.equal(maskDiagText(s), s)
        let p = JSON.stringify({ t: '{\n  "tokens": "abc"\n}' })
        assert.equal(maskDiagText(p), JSON.stringify({ t: '{\n  "tokens": "***"\n}' }))
    })

    it(`a hyphenated name followed directly by a port or line number is a host or file, not a key`, function() {
        for (let s of ['http://token-service:3000/health', 'connect secrets-manager:8080', 'at src/token-utils:12', '(password-reset:443)', 'token-service:3000']) {
            assert.equal(maskDiagText(s), s)
        }
        //名稱與數字之間有空白、=、引號, 不含連字號, 或其後不是埠號者, 照鍵處理
        assert.equal(maskDiagText('secret-key: 12345'), 'secret-key: ***')
        assert.equal(maskDiagText('secret-key=12345'), 'secret-key=***')
        assert.equal(maskDiagText('secretKey:12345'), 'secretKey:***')
        assert.equal(maskDiagText('secret-key:123456'), 'secret-key:***')
        assert.equal(maskDiagText('secret-key:123ab'), 'secret-key:***')
        assert.equal(maskDiagText('secret-key:123.456'), 'secret-key:***')
        assert.equal(maskDiagText('secret-key:abc'), 'secret-key:***')
        assert.equal(maskDiagText('{"secret-key":12345}'), '{"secret-key":"***"}')
        assert.equal(maskDiagText('api-key:12345'), 'api-key:***') //恰以憑證字結尾者一律為憑證
        assert.equal(maskDiagErr({ 'secret-key': 3000 })['secret-key'], '***')
    })

    it(`an object under a longer credential name is judged by its own keys, so its braces stay`, function() {
        assert.equal(maskDiagText('{"tokens":{"input":5,"output":6},"n":1}'), '{"tokens":{"input":5,"output":6},"n":1}')
        assert.equal(maskDiagText('{"tokenInfo":{"id":5,"secret":"AAA"},"n":1}'), '{"tokenInfo":{"id":5,"secret":"***"},"n":1}')
        assert.equal(maskDiagText('{"password":{"a":1}}'), '{"password":***"a":1}}') //既有之已知限制: 恰以憑證字結尾者照舊只遮大括號
    })

    describe(`JSON literals`, function() {
        let keys = ['password', 'secretKey', 'cookie']
        let vals = ['null', 'true', 'false', '0', '123456', '-1', '1.5', '-1.5e3', '2E+8']
        it(`only the value is replaced and the result is still JSON`, function() {
            for (let k of keys) {
                for (let v of vals) {
                    for (let [pre, post] of [['', ',"b":1'], ['', ''], ['"a":[1],', ',"c":{"d":null}'], ['"a":1,', ' ,\n "b":[true]']]) {
                        let r = maskDiagText(`{${pre}"${k}":${v}${post}}`)
                        assert.equal(r, `{${pre}"${k}":"***"${post}}`)
                        assert.equal(JSON.parse(r)[k], '***')
                    }
                    assert.equal(maskDiagText(`{\n  "${k}": ${v},\n  "b": 1\n}`), `{\n  "${k}": "***",\n  "b": 1\n}`)
                    assert.equal(maskDiagText(`[{"${k}":${v}},{"${k}":${v}}]`), `[{"${k}":"***"},{"${k}":"***"}]`)
                }
            }
        })
        it(`a JSON text inside a JSON string keeps the quotes of its own layer`, function() {
            let o = { password: null, token: 12, b: 1 }
            let m = { password: '***', token: '***', b: 1 }
            let [s, r] = [JSON.stringify(o), JSON.stringify(m)]
            for (let k = 0; k < 4; k++) {
                assert.equal(maskDiagText(s), r)
                ;[s, r] = [JSON.stringify({ t: s }), JSON.stringify({ t: r })]
            }
        })
        it(`a single-quoted key gets single quotes`, function() {
            assert.equal(maskDiagText(`{'password': null, 'b': 1}`), `{'password': '***', 'b': 1}`)
        })
        it(`anything else without quotes is masked up to its end as before`, function() {
            assert.equal(maskDiagText('password=123,456 z'), 'password=*** z')
            assert.equal(maskDiagText('{"password":12ab,"b":1}'), '{"password":***"b":1}') //不是JSON之值: 無從分辨逗號是否屬於值
            assert.equal(maskDiagText('{password:null,b:1}'), '{password:***}')
        })
        it(`a known secret equal to the number, and one overlapping it, are both masked`, function() {
            assert.equal(maskDiagText('{"password":123456,"b":1}', ['123456']), '{"password":"***","b":1}')
            assert.equal(maskDiagText('{"password":123456,"b":1}', ['345']), '{"password":"***","b":1}')
            assert.equal(maskDiagText('{"password":123456,"b":1}', [{ value: '123456', label: '<pw>' }]), '{"password":"<pw>","b":1}')
            assert.equal(maskDiagText('{"password":123456,"b":1}', ['6,"b']), '{"password":***":1}') //已知秘密跨出該值者以整段為準
        })
        it(`masking the result again changes nothing`, function() {
            let r = maskDiagText('{"password":null,"tokenValue":5,"b":1}')
            assert.equal(maskDiagText(r), r)
        })
    })

    it(`the stream masker gives the same text at every split`, function() {
        let s = '{"secretKey":"AAA","password":null,"tokens":12,"maxTokens":5}\nsecret_access_key=BBB tokenCount=7\n'
        let want = '{"secretKey":"***","password":"***","tokens":12,"maxTokens":5}\nsecret_access_key=*** tokenCount=7\n'
        for (let k = 0; k <= s.length; k++) {
            let sm = genDiagStreamMasker([])
            assert.equal(sm.push(s.slice(0, k)) + sm.push(s.slice(k)) + sm.flush(), want)
        }
    })

    it(`the cost stays linear for text made of repeated key names`, function() {
        let ms = (s) => {
            let t0 = process.hrtime.bigint()
            maskDiagErr(s) //對外錯誤值不截長度
            return Number(process.hrtime.bigint() - t0) / 1e6
        }
        for (let u of ['token', 'tokenA={', 'tokenCount=', 'tokens=1', 'tokens=1,,,,,', 'tokens=1\u001b[39m', 'tokens=1\\n', 'token-a:3000/', 'cookie=a;tokenType=']) {
            ms(u.repeat(2000))
            let [a, b] = [20000, 160000].map((n) => Math.min(ms(u.repeat(n)), ms(u.repeat(n))))
            assert.ok(b < Math.max(a, 5) * 40, `${u}: ${a.toFixed(1)} ms -> ${b.toFixed(1)} ms`) //8倍長度: 線性約8倍, 平方為64倍
        }
        //一個鍵或一個值之內同一字元很長者
        for (let mk of [(n) => 'password' + '\\'.repeat(n) + 'x', (n) => 'tokens=1' + ','.repeat(n) + 'x', (n) => 'tokens=1k/2' + ','.repeat(n) + 'x', (n) => 'tokens=1' + '\\n'.repeat(n) + 'x', (n) => 'tokens=1' + '\\'.repeat(n) + 'x']) {
            ms(mk(2000))
            let [a, b] = [20000, 160000].map((n) => Math.min(ms(mk(n)), ms(mk(n))))
            assert.ok(b < Math.max(a, 5) * 40, `${mk(3)}: ${a.toFixed(1)} ms -> ${b.toFixed(1)} ms`)
        }
    })

})
