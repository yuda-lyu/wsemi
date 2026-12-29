import assert from 'assert/strict'
import util from 'node:util'
import maskDiagText from '../src/maskDiagText.mjs'
import genDiagStreamMasker from '../src/genDiagStreamMasker.mjs'


//maskDiagText之憑證鍵值對: 文字含終端機色碼者以去掉色碼後之文字比對; 無引號之值後未隔空白即接另一欄者, 其內之憑證鍵亦遮
//  規格: maskDiagText之JSDoc〈憑證鍵值對之值之範圍〉, sgud/rule/rulebook_diag.md之R-DIAG-01


let E = '\u001b'


describe(`maskDiagText: terminal color codes around keys and values`, function() {

    //spec: 鍵名夾有色碼、值之引號在色碼之內者皆遮, 值前後之色碼照留
    let rows = [
        ['value and its quotes in a color', `password: ${E}[32m'zzz'${E}[39m`, `password: ${E}[32m'***'${E}[39m`],
        ['value with spaces', `password=${E}[32m"zzz yyy"${E}[39m tail`, `password=${E}[32m"***"${E}[39m tail`],
        ['value without quotes', `token=${E}[1;31mabc${E}[0m more`, `token=${E}[1;31m***${E}[0m more`],
        ['color inside the value', `token=ab${E}[1mcd${E}[0m more`, `token=***${E}[0m more`],
        ['color inside the key', `pass${E}[1mword${E}[0m: zzz ok`, `pass${E}[1mword${E}[0m: *** ok`],
        ['whole key in a color', `${E}[1mpassword${E}[22m=zzz ok`, `${E}[1mpassword${E}[22m=*** ok`],
        ['quoted key in a color', `${E}[32m'x-api-key'${E}[39m: ${E}[32m'kkk'${E}[39m`, `${E}[32m'x-api-key'${E}[39m: ${E}[32m'***'${E}[39m`],
        ['array', `tokens: [ ${E}[32m'aa'${E}[39m, ${E}[32m'bb'${E}[39m ] tail`, `tokens: [***] tail`],
        ['256 and true color', `secret: ${E}[38;5;12m'a'${E}[0m secret: ${E}[38:2::1:2:3m'b'${E}[0m`, `secret: ${E}[38;5;12m'***'${E}[0m secret: ${E}[38:2::1:2:3m'***'${E}[0m`],
        ['Bearer', `Authorization: ${E}[32mBearer${E}[0m abc.def`, `Authorization: ${E}[32m***`],
        ['color codes as text (JSON)', JSON.stringify(`password: ${E}[32m'zzz'${E}[39m`), `"password: \\u001b[32m'***'\\u001b[39m"`],
        ['color codes as text (inspect)', `pass\\x1B[1mword\\x1B[0m: zzz ok`, `pass\\x1B[1mword\\x1B[0m: *** ok`],
        ['color codes as text (shell)', `password: \\033[32m'zzz'\\033[0m \\e[1mtoken\\e[0m=abc`, `password: \\033[32m'***'\\033[0m \\e[1mtoken\\e[0m=***`],
        ['Set-Cookie header', `${E}[36mSet-Cookie${E}[39m: ${E}[32msid=1; Path=/${E}[39m\nHost: h`, `${E}[36mSet-Cookie${E}[39m: ${E}[32m***${E}[39m\nHost: h`],
    ]
    for (let [name, s, want] of rows) {
        it(`should mask only the value: ${name}`, function() {
            assert.deepStrictEqual(maskDiagText(s), want)
        })
    }

    //spec: 單行化後之色碼(控制字元成?)同樣比對
    it(`should mask the same values with opt.oneline`, function() {
        assert.deepStrictEqual(maskDiagText(`pass${E}[1mword${E}[0m:\n ${E}[32m'zzz'${E}[39m`, [], { oneline: true }), `pass?[1mword?[0m: ?[32m'***'?[39m`)
    })

    //spec: util.inspect開啟colors之輸出
    it(`should mask the output of util.inspect with colors`, function() {
        let s = util.inspect({ password: 'zzz1', user: 'bob', secretKey: 'zzz2', n: 5, token: ['zzz3', 'zzz4'], maxTokens: 1200 }, { colors: true })
        let r = maskDiagText(s)
        assert.deepStrictEqual([r.includes('zzz'), r.includes(`${E}[32m'bob'${E}[39m`), r.includes(`maxTokens: ${E}[33m1200${E}[39m`)], [false, true, true])
    })

    //spec: 不得多遮: 一般欄名、數量與無憑證鍵之有色文字原樣
    it(`should leave colored text without a credential unchanged`, function() {
        for (let s of [`${E}[32mok${E}[0m user: ${E}[32m'bob'${E}[39m`, `tokens: ${E}[33m1200${E}[39m, n: ${E}[33m1${E}[39m`, `token${E}[1mCount${E}[0m: 5`, `what?[1m] is ${E}[1mthis${E}[0m`, `${E}[31mtoken expired${E}[0m`]) {
            assert.deepStrictEqual(maskDiagText(s), s)
        }
    })

    //spec: 成本為線性(反斜線、色碼與鍵之長串)
    it(`should stay fast on long runs of color codes, backslashes and keys`, function() {
        let t0 = performance.now()
        for (let u of [`${E}[0m`, '\\', `token${E}[0m:`, 'token:', 'cookie:', 'token:a,cookie:', 'cookie:[token:x,', '\\u001b[0']) {
            maskDiagText(u.repeat(Math.ceil(400000 / u.length)), [], { maxInput: 400000 })
        }
        assert.ok(performance.now() - t0 < 5000)
    })

})


describe(`maskDiagText: the next key right after an unquoted value`, function() {

    //spec: 無引號之值後未隔空白即接另一欄者, 其內之憑證鍵之值亦遮
    let rows = [
        ['cookie then cookie', `{useCookie:true,cookie:"sid=1"}`, `{useCookie:***"***"}`],
        ['cookie then cookie with a space', `{useCookie:true,cookie: "sid=1"}`, `{useCookie:*** "***"}`],
        ['cookie then cookie, both spaced', `{useCookie:true,cookie : 'sid=1'}`, `{useCookie:*** : '***'}`],
        ['cookie then cookie array', `{useCookie:true,cookie:["sid=1"]}`, `{useCookie:***]}`],
        ['cookie then escaped quote', `Set-Cookie:a1; cookie:\\"b2\\"; path:p`, `Set-Cookie:***"***\\"; path:p`],
        ['cookie then cookie array with escaped quote', `cookie=a1;useCookie=[\\"b2\\"];n=1`, `cookie=***];n=1`],
        ['a key follows and is kept', `{useCookie:true,cookie:"sid=1",user:"bob"}`, `{useCookie:***"***",user:"bob"}`],
        ['token then password', `{token:abc,password:"x1"}`, `{token:***"***"}`],
        ['token then tokens array', `{token:abc,tokens:["x1","x2"],n:1}`, `{token:***],n:1}`],
        ['token then Basic', `{token:abc,authorization:Basic dXNlcg==}`, `{token:***}`],
        ['token then cookie list', `token:abc,cookie:sid=1; b=2`, `token:***`],
        ['token then spaced key', `token:abc,password : x1 end`, `token:*** : *** end`],
        ['cookie value cut at the line end', `Set-Cookie: token \npassword:a=1; x`, `Set-Cookie: ***\npassword:***; x`],
        ['three keys', `{token:a,secret:b,password:"x1"}`, `{token:***"***"}`],
    ]
    for (let [name, s, want] of rows) {
        it(`should mask both values: ${name}`, function() {
            assert.deepStrictEqual(maskDiagText(s), want)
        })
    }

    //spec: 不得多遮
    it(`should not mask the value of a general key that follows`, function() {
        for (let [s, want] of [
            [`{token:abc,user:"bob"}`, `{token:***"bob"}`],
            [`{token:abc} user:"bob"`, `{token:***} user:"bob"`],
            [`{useCookie:true,name:"bob"}`, `{useCookie:***"bob"}`],
        ]) {
            assert.deepStrictEqual(maskDiagText(s), want)
        }
    })

})


describe(`genDiagStreamMasker: the same rules across pieces`, function() {

    //spec(genDiagStreamMasker): 長列之切點不落在鍵與其值之間, 各段接起後不含秘密
    it(`should not print a colored value on a long line whatever the piece boundary is`, function() {
        let pad = 'x'.repeat(37)
        for (let k = 0; k < 40; k++) {
            let s = ''
            let i = 0
            while (s.length < 70000) {
                s += `${pad.slice(0, (i + k) % 37)} pass${E}[1mword${E}[0m: ${E}[32m'zq${i}'${E}[39m {useCookie:true,cookie:"zq${i}c"}`
                i++
            }
            let m = genDiagStreamMasker([])
            let out = ''
            for (let p = 0; p < s.length; p += 5003) {
                out += m.push(s.slice(p, p + 5003))
            }
            out += m.flush()
            assert.deepStrictEqual([out.includes('zq'), out.includes(E)], [false, true])
        }
    })

})
