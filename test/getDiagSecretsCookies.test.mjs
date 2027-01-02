import assert from 'assert/strict'
import getDiag from '../src/getDiag.mjs'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import maskDiagText from '../src/maskDiagText.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'
import { withGetter, revoked } from './tools/hostileValues.mjs'


//getDiagSecrets之來源cookies(R-DIAG-01規則38): Cookie或Set-Cookie標頭字串(或其陣列)之各值為憑證, 兩份清單皆列


//get, 一組cookies所列者; has, 各字串是否同時在兩份清單
let get = (cookies, opt) => getDiagSecrets({ cookies }, opt)
let has = (ss, ...xs) => xs.map((x) => {
    assert.equal(ss.detail.includes(x), ss.reject.includes(x), x)
    return ss.reject.includes(x)
})


describe('getDiagSecrets src.cookies', function() {

    it('lists the whole header and the value of each pair in both lists; names stay readable', function() {
        let s = 'sid=Zx81qLmPq; theme=dark; tok=Qw99Er55'
        let ss = get(s)
        assert.deepEqual(has(ss, s, 'Zx81qLmPq', 'dark', 'Qw99Er55', 'sid', 'theme', 'sid=Zx81qLmPq'), [true, true, true, true, false, false, false])
        assert.equal(maskDiagText(`Cookie header: ${s}`, ss), 'Cookie header: ***')
        assert.equal(maskDiagText('cookie sid has Zx81qLmPq, tok has Qw99Er55', ss), 'cookie sid has ***, tok has ***')
        assert.equal(maskDiagErr('rejected value Zx81qLmPq', ss), 'rejected value ***')
        assert.equal(maskDiagText('cookie sid has Zx81qLmPq', getDiagSecrets({})), 'cookie sid has Zx81qLmPq') //未給者不遮
        assert.deepEqual(has(get(' sid=Zx81qLmPq '), ' sid=Zx81qLmPq ', 'sid=Zx81qLmPq'), [true, true]) //前後有空白者, 原樣與去空白皆列
    })

    it('an array gives one header each, and numbers are read as text as in the other sources', function() {
        let ss = get(['a=First123', new String('b=Second45; c=Third678'), 77001234]) // eslint-disable-line no-new-wrappers
        assert.deepEqual(has(ss, 'First123', 'Second45', 'Third678', '77001234'), [true, true, true, true])
        assert.equal(maskDiagText('open b.txt', ss), 'open b.txt') //包裝之字串不是物件形狀, 不使輸出整段遮蔽
        assert.deepEqual(get('a=First123'), get(['a=First123']))
    })

    it('a value: everything after the first "=", without surrounding blanks and quotes', function() {
        let ss = get('a = b64val=x== ; q="quoted-1"; bare1234; e=; j=it\'s-1')
        assert.deepEqual(has(ss, 'b64val=x==', 'quoted-1', 'bare1234', '"quoted-1"', 'it\'s-1'), [true, true, true, false, true])
        assert.equal(maskDiagText('q is "quoted-1"', ss), 'q is "***"')
    })

    it('a percent-encoded value is also found decoded, and a value of scheme and credential also by the credential alone', function() {
        let ss = get('p=j%3A%7B%22u%22%3A1%7D; auth=Bearer%20sk-12345; x=Bearer')
        assert.deepEqual(has(ss, 'j%3A%7B%22u%22%3A1%7D', 'j:{"u":1}', 'sk-12345', 'Bearer sk-12345', ''), [true, true, true, true, false])
        assert.equal(maskDiagText('used sk-12345', ss), 'used ***')
        assert.deepEqual(has(get('x=Bearer%20Basic'), 'Bearer Basic', 'Basic'), [true, false]) //其後仍只是方案名稱者不另列
    })

    it('short values are not listed: 3 characters or more for diagnostics, 4 or more for outgoing errors; true, false and null never', function() {
        let ss = get('a=1; b=zh; c=abc; d=abcd; e=true; f=FALSE; g=null')
        let inList = (k) => ['1', 'zh', 'abc', 'abcd', 'true', 'FALSE', 'null'].filter((x) => ss[k].includes(x))
        assert.deepEqual([inList('detail'), inList('reject')], [['abc', 'abcd'], ['abcd']])
        assert.equal(maskDiagText('1 zh true null: page 1', ss), '1 zh true null: page 1')
        for (let s of ['', ' ', 'a=', '=', ';', ';;', 'ab']) {
            assert.deepEqual(get(s), { detail: [], reject: [] }, JSON.stringify(s))
        }
        //長度以百分比解碼後計: 單一字元之編碼形(%2F、%20)不列
        let enc = get('a=/; b=%2F; c= ; d=%20; e=%2Fab; f=%2Fabc')
        assert.equal(maskDiagText('GET /x%2Fy%20z', enc), 'GET /x%2Fy%20z')
        assert.deepEqual(['%2Fab', '%2Fabc'].map((x) => [enc.detail.includes(x), enc.reject.includes(x)]), [[true, false], [true, true]])
    })

    it('attributes of Set-Cookie are not secrets, in any letter case', function() {
        let attrs = ['Path=/app', 'Domain=.example.com', 'domain=localhost', 'Expires=Wed, 21 Oct 2026 07:28:00 GMT', 'expires=Wed, 21-Oct-26 07:28:00 GMT', 'Max-Age=3600', 'max-age=-1', 'Secure', 'HttpOnly', 'SameSite=Lax', 'samesite=none', 'Priority=High', 'Partitioned', 'Path = "/app"', 'Path=', 'Domain=']
        let ss = get(`sid=Zx81qLmPq; ${attrs.join('; ')}`)
        let text = 'GET https://api.example.com/app on localhost, Wed, 21 Oct 2026 07:28:00 GMT, 3600 Secure HttpOnly Lax none High Partitioned'
        assert.equal(maskDiagText(text, ss), text)
        assert.equal(maskDiagText('sid Zx81qLmPq', ss), 'sid ***')
        assert.deepEqual(has(get('sid=Zx81qLmPq;Path=/app;Domain=.example.com'), '/app', '.example.com'), [false, false]) //分號後沒有空白
    })

    it('a cookie that only shares the name of an attribute is still a secret: first pair, or a value of another shape', function() {
        assert.deepEqual(has(get('Path=/first-one; a=1'), '/first-one'), [true]) //首段不是屬性
        for (let [s, v] of [['path=tokenA1', 'tokenA1'], ['domain=tokenB2', 'tokenB2'], ['expires=tokenC3', 'tokenC3'], ['max-age=12x45', '12x45'], ['samesite=laxer', 'laxer'], ['priority=highest', 'highest'], ['secure=tokenD4', 'tokenD4'], ['httponly=tokenE5', 'tokenE5'], ['path=a/b/c9', 'a/b/c9']]) {
            assert.deepEqual(has(get(`a=1; ${s}`), v), [true], s)
        }
    })

    it('several Set-Cookie headers joined by commas are taken apart; a comma inside a value or a date is not', function() {
        let ss = get('a1=First123; Path=/, tok3=Yy77Uu66; Expires=Wed, 21 Oct 2026 07:28:00 GMT, tok4=Kk55Jj44; HttpOnly,tok5=Mm22Nn33')
        assert.deepEqual(has(ss, 'First123', 'Yy77Uu66', 'Kk55Jj44', 'Mm22Nn33'), [true, true, true, true])
        assert.equal(maskDiagText('Wed, 21 Oct 2026 07:28:00 GMT', ss), 'Wed, 21 Oct 2026 07:28:00 GMT')
        assert.deepEqual(has(get('v=part-a,part-b'), 'part-a,part-b', 'part-a', 'part-b'), [true, false, false])
        assert.deepEqual(has(get('v=part-a,k=part-b'), 'part-a,k=part-b', 'part-a', 'part-b'), [true, true, true])
    })

    it('given but unusable: every output is hidden', function() {
        for (let v of [{ sid: 'Zx81qLmPq' }, new Map([['sid', 'Zx81qLmPq']]), true, () => 'x', revoked({}), revoked([]), withGetter(['a=First123'], 0), [{ name: 'sid', value: 'Zx81qLmPq' }], ['a=First123', { a: 1 }]]) {
            let ss = get(v)
            assert.deepEqual([maskDiagText('any text', ss), maskDiagErr('any text', ss)], ['***', '***'])
        }
        assert.equal(maskDiagText('any text', getDiagSecrets(withGetter({ values: ['zz9999'] }, 'cookies'))), '***')
        for (let v of [undefined, null, [], [null], [undefined]]) { //未給, 與陣列內之空值(同其他鍵)
            assert.equal(maskDiagText('any text', get(v)), 'any text')
        }
    })

    it('diag.with accepts it, and it does not change what the other sources list', function() {
        let got = []
        let diag = getDiag({ funLog: (label, safe, detail) => got.push(detail) }).with({ cookies: 'sid=Zx81qLmPq' })
        diag('x', {}, () => 'value Zx81qLmPq here')
        assert.deepEqual(got, ['value *** here'])
        let src = { urls: ['postgres://u1:pw1234@h/db'], username: 'u2', password: 'pw5678', paths: ['C:\\data\\db'], values: ['tok-9999'] }
        for (let k of ['detail', 'reject']) {
            let a = getDiagSecrets(src)[k]
            let b = getDiagSecrets({ ...src, cookies: 'sid=Zx81qLmPq' })[k]
            assert.deepEqual(a.filter((x) => !b.includes(x)), [])
            assert.deepEqual(b.filter((x) => !a.includes(x) && !x.includes('Zx81qLmPq')), [])
        }
        assert.deepEqual(getDiagSecrets({ ...src, cookies: undefined }), getDiagSecrets(src))
    })

})
