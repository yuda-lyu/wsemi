import assert from 'assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import getErrorMessage from '../src/getErrorMessage.mjs'
import getDiagBriefErr from '../src/getDiagBriefErr.mjs'


//getErrorMessage之opt.useObjJson(一般物件整個序列化)與opt.useCodeMsg(帶系統錯誤碼者改回固定詞彙), 規格見其JSDoc


let withCode = (e, code) => Object.assign(e, { code })


describe(`getErrorMessage: opt.useObjJson`, function() {

    let on = { useObjJson: true }

    //spec: 一般物件不論有無message皆回傳其JSON字串(含message、cause等全部欄位)
    let rows = [
        ['message string', { message: 'bad', id: 5 }, '{"message":"bad","id":5}', 'bad'],
        ['message object', { message: { a: 1 }, b: 2 }, '{"message":{"a":1},"b":2}', '{"a":1}'],
        ['message empty', { message: '', id: 1 }, '{"message":"","id":1}', ''],
        ['with cause', { cause: 'c1', id: 1 }, '{"cause":"c1","id":1}', 'c1'],
        ['no message', { id: 1 }, '{"id":1}', '{"id":1}'],
        ['no prototype', Object.assign(Object.create(null), { message: 'm', n: 1 }), '{"message":"m","n":1}', 'm'],
        ['other realm', vm.runInNewContext('({ message: "m", n: 1 })'), '{"message":"m","n":1}', 'm'],
        ['empty', {}, '{}', '{}'],
    ]
    for (let [name, v, want, old] of rows) {
        it(`should serialize the whole plain object: ${name}`, function() {
            assert.deepStrictEqual([getErrorMessage(v, on), getErrorMessage(v)], [want, old])
        })
    }

    //spec: Error與其他類別之實例照舊取其訊息
    it(`should take the message of an Error, of an error of another realm and of a class instance as before`, function() {
        class K {
            constructor() {
                this.message = 'km'
                this.id = 1
            }
        }
        let vs = [Object.assign(new Error('em'), { id: 1 }), vm.runInNewContext('Object.assign(new TypeError("em2"), { id: 1 })'), new K(), 'str', 5, null]
        assert.deepStrictEqual(vs.map((v) => getErrorMessage(v, on)), ['em', 'em2', 'km', 'str', '5', ''])
    })

    //spec: 沿cause鏈與errors各項亦同此規則
    it(`should apply to each cause and each item of errors`, function() {
        let e = new Error('top', { cause: { message: 'c', id: 2 } })
        assert.deepStrictEqual(getErrorMessage(e, { useCause: true, ...on }), 'top <- {"message":"c","id":2}')
        assert.deepStrictEqual(getErrorMessage(e, { useCause: true }), 'top <- c')
        //鏈上之一般物件自身另帶cause者: 其cause由下一節列出, 不在本節重複
        let e2 = new Error('top', { cause: { message: 'c', cause: { message: 'd', id: 4 } } })
        assert.deepStrictEqual(getErrorMessage(e2, { useCause: true, ...on }), 'top <- {"message":"c"} <- {"message":"d","id":4}')
        let a = new AggregateError([{ message: 'i', id: 3 }], 'agg')
        assert.deepStrictEqual(getErrorMessage(a, { useAggregate: true, ...on }), 'agg [{"message":"i","id":3}]')
    })

    //spec: 序列化失敗者同未給; 循環、深度與長度之規則同既有之序列化
    it(`should fall back to the message when the object cannot be serialized, and keep the depth and length limits`, function() {
        let bad = { message: 'm' }
        Object.defineProperty(bad, 'x', {
            enumerable: true,
            get() {
                throw new Error('no')
            }
        })
        assert.deepStrictEqual(getErrorMessage(bad, on), 'm')
        let cyc = { message: 'm' }
        cyc.self = cyc
        assert.deepStrictEqual(getErrorMessage(cyc, on), '{"message":"m","self":"[Circular]"}')
        assert.deepStrictEqual(getErrorMessage({ message: { a: { b: 1 } } }, { ...on, levelJsonMax: 2 }), '{"message":{"a":"[Deep]"}}')
        assert.deepStrictEqual(getErrorMessage({ message: 'abcdef' }, { ...on, lengthMessageMax: 10 }), '{"messa...')
    })

    //spec: 非布林視為false
    it(`should count a value other than true as not given`, function() {
        for (let v of [undefined, null, false, 1, 'true', {}, []]) {
            assert.deepStrictEqual(getErrorMessage({ message: 'bad', id: 5 }, { useObjJson: v }), 'bad')
        }
    })

})


describe(`getErrorMessage: opt.useCodeMsg`, function() {

    let on = { useCodeMsg: true }

    //spec: code為系統錯誤名或Node內部代碼者以固定詞彙代替其訊息, 詞彙同getDiagBriefErr之format為'error'
    it(`should replace the message of a native file error by the fixed text with its code, without the path`, function() {
        let e = null
        try {
            fs.readFileSync('definitely_not_exists_1930.txt')
        }
        catch (err) {
            e = err
        }
        assert.ok(getErrorMessage(e).includes('definitely_not_exists_1930.txt'))
        assert.deepStrictEqual(getErrorMessage(e, on), 'operation failed (code ENOENT)')
        for (let c of ['ENOENT', 'ECONNREFUSED', 'ERR_INVALID_ARG_TYPE', 'UND_ERR_SOCKET', 'UNKNOWN']) {
            let x = withCode(new Error('at C:/a/b.txt'), c)
            assert.deepStrictEqual([c, getErrorMessage(x, on)], [c, getDiagBriefErr(x, { format: 'error' }).message])
        }
    })

    //spec: 其餘照其訊息(含本套件之TIMEOUT、E_*)
    it(`should keep the message of an error without a system code`, function() {
        let vs = [new Error('plain'), withCode(new Error('job 7 timeout'), 'TIMEOUT'), withCode(new Error('invalid file'), 'E_ARG'), withCode(new Error('m1'), 'enoent'), withCode(new Error('m2'), 5), withCode(new Error('m3'), 'E123456'), 'ENOENT: str', new DOMException('aborted', 'AbortError')]
        assert.deepStrictEqual(vs.map((v) => getErrorMessage(v, on)), ['plain', 'job 7 timeout', 'invalid file', 'm1', 'm2', 'm3', 'ENOENT: str', 'aborted'])
        let thr = Object.defineProperty(new Error('m4'), 'code', {
            get() {
                throw new Error('x')
            }
        })
        assert.deepStrictEqual(getErrorMessage(thr, on), 'm4')
    })

    //spec: 沿cause鏈與errors各項亦同此規則
    it(`should apply to each cause and each item of errors`, function() {
        let c = withCode(new Error('open /srv/a.txt'), 'EACCES')
        assert.deepStrictEqual(getErrorMessage(new Error('top', { cause: c }), { useCause: true, ...on }), 'top <- operation failed (code EACCES)')
        assert.deepStrictEqual(getErrorMessage(new Error('', { cause: c }), on), 'operation failed (code EACCES)')
        assert.deepStrictEqual(getErrorMessage(new AggregateError([c, new Error('i2')], 'agg'), { useAggregate: true, ...on }), 'agg [operation failed (code EACCES); i2]')
        //自身帶碼而訊息空白者(連線各位址皆失敗)
        let a = withCode(new AggregateError([withCode(new Error('connect 127.0.0.1:80'), 'ECONNREFUSED')], ''), 'ECONNREFUSED')
        assert.deepStrictEqual(getErrorMessage(a, on), 'operation failed (code ECONNREFUSED)')
    })

    //spec: 優先於opt.useObjJson
    it(`should come before opt.useObjJson for a plain object with a system code`, function() {
        let v = { message: 'open /srv/a.txt', code: 'ENOENT', path: '/srv/a.txt' }
        assert.deepStrictEqual(getErrorMessage(v, { useObjJson: true, ...on }), 'operation failed (code ENOENT)')
        assert.deepStrictEqual(getErrorMessage({ message: 'm', code: 'X' }, { useObjJson: true, ...on }), '{"message":"m","code":"X"}')
    })

    //spec: 非布林視為false
    it(`should count a value other than true as not given`, function() {
        for (let v of [undefined, null, false, 1, 'true', {}, []]) {
            assert.deepStrictEqual(getErrorMessage(withCode(new Error('m'), 'ENOENT'), { useCodeMsg: v }), 'm')
        }
    })

})
