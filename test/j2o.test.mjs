import assert from 'assert'
import j2o from '../src/j2o.mjs'


describe(`j2o`, function() {

    it(`should return [1, '3', 'abc'] when input [1,"3","abc"]`, function() {
        let r = j2o('[1,"3","abc"]')
        let rr = [1, '3', 'abc']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [1, '', null, null, [], {}, '3', 'abc'] when input '[1,"",null,null,[],{},"3","abc"]'`, function() {
        let r = j2o('[1,"",null,null,[],{},"3","abc"]')
        let rr = [1, '', null, null, [], {}, '3', 'abc']
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { a: 12.34, b: 'abc' } when input '{"a":12.34,"b":"abc"}'`, function() {
        let r = j2o('{"a":12.34,"b":"abc"}')
        let rr = { a: 12.34, b: 'abc' }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { a: 12.34, b: 'abc', c: '', d: null, f: [], g: {} } when input '{"a":12.34,"b":"abc","c":"","d":null,"f":[],"g":{}}'`, function() {
        let r = j2o('{"a":12.34,"b":"abc","c":"","d":null,"f":[],"g":{}}')
        let rr = { a: 12.34, b: 'abc', c: '', d: null, f: [], g: {} }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 123 when input '123'`, function() {
        let r = j2o('123')
        let rr = 123
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 123.456 when input '123.456'`, function() {
        let r = j2o('123.456')
        let rr = 123.456
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '123' when input '"123"'`, function() {
        let r = j2o('"123"')
        let rr = '123'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '123.456' when input '"123.456"'`, function() {
        let r = j2o('"123.456"')
        let rr = '123.456'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return true when input 'true'`, async function() {
        let r = j2o('true')
        let rr = true
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`sould return '' when input '""'`, function() {
        let r = j2o('""')
        let rr = ''
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input '[]'`, function() {
        let r = j2o('[]')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return {} when input '{}'`, function() {
        let r = j2o('{}')
        let rr = {}
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return null when input 'null'`, function() {
        let r = j2o('null')
        let rr = null
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return {} when input ''`, function() {
        let r = j2o('')
        let rr = {}
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'success', msg } when input '{"a":1}' with returnWithStateAndMsg`, function() {
        let r = j2o('{"a":1}', { returnWithStateAndMsg: true })
        let rr = { state: 'success', msg: { a: 1 } }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'error', msg: 'invalid v: must be a non-empty string' } when input NaN with returnWithStateAndMsg`, function() {
        let r = j2o(NaN, { returnWithStateAndMsg: true })
        let rr = { state: 'error', msg: 'invalid v: must be a non-empty string' }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { state: 'error', msg: <SyntaxError> } when input is not a valid json with returnWithStateAndMsg`, function() {
        //原碼catch吞掉解析錯誤而回{}, 與「輸入本就是{}」無從分辨
        let r = j2o('not-json', { returnWithStateAndMsg: true })
        assert.strict.deepStrictEqual(r.state, 'error')
        assert.strict.deepStrictEqual(r.msg, 'invalid v: must be a valid JSON text') //V20: 固定訊息, 不帶輸入片段
    })

    it(`should fallback to the plain return value when returnWithStateAndMsg is not a boolean`, function() {
        let r = j2o('{"a":1}', { returnWithStateAndMsg: 'yes' })
        let rr = { a: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    //排程第920項子項3: 拆為不含診斷之本體與診斷包裝後, 診斷出口仍收(label, safe, detail), safe為{ errType }
    it(`should hand the label and { errType: 'SyntaxError' } to opt.funLog when the text is not a valid json`, function() {
        let calls = []
        let r = j2o('{"a":pw1234', { returnWithStateAndMsg: true, funLog: (label, safe, detail) => calls.push([label, safe]) })
        assert.strict.deepStrictEqual(r, { state: 'error', msg: 'invalid v: must be a valid JSON text' })
        assert.strict.deepStrictEqual(calls, [['[wsemi j2o] can not parse', { errType: 'SyntaxError' }]])
    })

    //JSDoc「detail為遮罩後之副本，非原錯誤物件」: 原生錯誤之訊息帶輸入片段(前提), 交出之detail其訊息與stack皆不含
    it(`should hand a masked copy of the native error to opt.funLog as detail`, function() {
        let text = '{"token":zz1234ab}'
        let native = null
        try {
            JSON.parse(text)
        }
        catch (err) {
            native = err
        }
        assert.strict.deepStrictEqual([native.message.includes('zz1234ab'), native.stack.includes('zz1234ab')], [true, true])
        let ds = []
        j2o(text, { funLog: (label, safe, detail) => ds.push(detail) })
        assert.strict.deepStrictEqual(ds.map((d) => [d.name, d.message.includes('"token":***'), d.message.includes('zz1234ab'), d.stack.includes('zz1234ab')]), [['SyntaxError', true, false, false]])
    })

})
