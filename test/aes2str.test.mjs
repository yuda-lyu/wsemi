import assert from 'assert'
import aes2str from '../src/aes2str.mjs'
import str2aes from '../src/str2aes.mjs'


describe(`aes2str`, function() {
    let k
    let o = {}

    let str = 'test中文abcdefghijklmn'
    let key = '1234567890abcdefghijk'

    k = 1
    o[k] = '53616c7465645f5f47214797ac01bc03cceb69ebced4948501ab94ca9644a6dfd277456aead4432cb9c9d74c38c42c79'
    it(`sould return '${str}' when input '${o[k]}', '${key}'`, function() {
        k = 1
        let r = aes2str(o[k], key)
        let rr = str
        assert.strict.deepStrictEqual(r, rr)
    })

    k = 2
    o[k] = 'U2FsdGVkX1+5XAjQqzPU2AEJP8064+DXmzZsyWbJVW2r9vDhDIn5kL074yCK/uPp'
    it(`sould return '${str}' when input '${o[k]}', '${key}', true`, function() {
        k = 2
        let r = aes2str(o[k], key, true)
        let rr = str
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould fallback base64 to false when base64 is an invalid type`, function() {
        //base64非布林值時回退為false, 即視來源為hex, 結果須等同明確傳false
        for (let v of ['', [], {}, null, 1]) {
            let r = aes2str(o[1], key, v)
            assert.strict.deepStrictEqual(r, str)
        }
    })

    it(`should return '' when key is an invalid type`, function() {
        assert.strict.deepStrictEqual(aes2str(o[1], ''), '')
        assert.strict.deepStrictEqual(aes2str(o[1], []), '')
        assert.strict.deepStrictEqual(aes2str(o[1], {}), '')
        assert.strict.deepStrictEqual(aes2str(o[1], null), '')
        assert.strict.deepStrictEqual(aes2str(o[1], undefined), '')
    })

    it(`should return '' when input 12.34`, function() {
        let r = aes2str(12.34)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input [1, '3', 'abc']`, function() {
        let r = aes2str([1, '3', 'abc'])
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input { a: 12.34, b: 'abc' }`, function() {
        let r = aes2str({ a: 12.34, b: 'abc' })
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input { a: 12.34, b: 'abc', c: '', d: null, e: undefined, f: [], g: {} }`, function() {
        let r = aes2str({ a: 12.34, b: 'abc', c: '', d: null, e: undefined, f: [], g: {} })
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input ''`, function() {
        let r = aes2str('')
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input []`, function() {
        let r = aes2str([])
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input {}`, function() {
        let r = aes2str({})
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input null`, function() {
        let r = aes2str(null)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input undefined`, function() {
        let r = aes2str(undefined)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '' when input NaN`, function() {
        let r = aes2str(NaN)
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'success', msg: 'abc' } when decrypted with the right key with returnWithStateAndMsg`, function() {
        let enc = str2aes('abc', 'k')
        let r = aes2str(enc, 'k', false, { returnWithStateAndMsg: true })
        let rr = { state: 'success', msg: 'abc' }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'error', msg: 'invalid str: must be a non-empty string' } when str is not a string with returnWithStateAndMsg`, function() {
        let r = aes2str(NaN, 'k', false, { returnWithStateAndMsg: true })
        let rr = { state: 'error', msg: 'invalid str: must be a non-empty string' }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'error', msg: 'invalid key: must be a non-empty string' } when key is not a string with returnWithStateAndMsg`, function() {
        let r = aes2str('abc', NaN, false, { returnWithStateAndMsg: true })
        let rr = { state: 'error', msg: 'invalid key: must be a non-empty string' }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'error' } when decrypted with a wrong key with returnWithStateAndMsg`, function() {
        //原碼於key錯誤時回空字串, 與「明文本就是空字串」無從分辨; 因str2aes已擋下空字串輸入, 故成功路徑之明文必非空
        //用固定鹽之密文(o[1]): str2aes每次為新的隨機鹽, 錯誤密鑰約0.5%機率解出可轉utf-8之內容而使本案偶發轉紅
        let r = aes2str(o[1], 'wrong-key', false, { returnWithStateAndMsg: true })
        assert.strict.deepStrictEqual(r.state, 'error')
        assert.strict.deepStrictEqual(r.msg.length > 0, true, `msg 應說明解密失敗, got ${r.msg}`)
    })

    it(`should return { state: 'error' } when str is not a valid cipher text with returnWithStateAndMsg`, function() {
        //密文帶固定之鹽('Salted__'加8位元組)而內容截斷: 無此表頭之字串(如'not-hex-at-all')由crypto-js補隨機鹽, 約0.5%機率解出可轉utf-8之內容而使本案偶發轉紅
        let r = aes2str(o[1].slice(0, 48), key, false, { returnWithStateAndMsg: true })
        assert.strict.deepStrictEqual(r, { state: 'error', msg: 'can not decrypt str with key, or str is not a valid cipher text' })
    })

    it(`should fallback to the plain return value when returnWithStateAndMsg is not a boolean`, function() {
        let enc = str2aes('abc', 'k')
        let r = aes2str(enc, 'k', false, { returnWithStateAndMsg: 'yes' })
        let rr = 'abc'
        assert.strict.deepStrictEqual(r, rr)
    })

})
