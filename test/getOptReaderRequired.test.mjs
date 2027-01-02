import assert from 'assert/strict'
import getOptReader from '../src/getOptReader.mjs'


//rd.REQUIRED(規則35): 作為嚴格讀取之def時, 未給即拋錯, 訊息與給了無效值者同一句; 寬鬆讀取以之作def為程式誤用


let MISUSE = 'invalid def: must not be rd.REQUIRED except with rd.strict, rd.strictInt and the other strict readers'
let OPT_BAD = 'invalid opt: must be a readable object'

let boom = () => {
    throw new Error('read failed: secret-7')
}

let isestr = (v) => typeof v === 'string' && v !== ''

//msgOf, 取得拋錯訊息, 未拋錯者回{ value }
let msgOf = (f) => {
    let r
    try {
        r = f()
    }
    catch (err) {
        assert.ok(err instanceof Error)
        return err.message
    }
    return { value: r }
}

//各嚴格讀取: 名稱、以def讀鍵k之函數、有效值、有效值所得、無效值、種類描述
let STRICTS = [
    ['strict', (rd, def) => rd.strict('k', def, isestr, 'a non-empty string'), 'a', 'a', '', 'a non-empty string'],
    ['strictInt', (rd, def) => rd.strictInt('k', def, { min: 1 }, 'a positive integer'), '5', 5, 0, 'a positive integer'],
    ['strictNum', (rd, def) => rd.strictNum('k', def, { min: 0 }, 'a number not less than 0'), '0.5', 0.5, -1, 'a number not less than 0'],
    ['strictEnum', (rd, def) => rd.strictEnum('k', def, ['a', 'b']), 'b', 'b', 'c', `one of 'a', 'b'`],
    ['strictPath', (rd, def) => rd.strictPath('k', def), './d', './d', '', 'a non-empty string'],
    ['strictArr', (rd, def) => rd.strictArr('k', def, { min: 1 }, 'a non-empty array'), [1], [1], [], 'a non-empty array'],
    ['strictBol', (rd, def) => rd.strictBol('k', def), false, false, 'true', 'a boolean'],
    ['strictFun', (rd, def) => rd.strictFun('k', def), boom, boom, 1, 'a function'],
    ['strictObj', (rd, def) => rd.strictObj('k', def), { a: 1 }, { a: 1 }, [], 'a readable object'],
]

//各寬鬆讀取
let LOOSES = [
    ['rd', (rd, def) => rd('k', def, isestr, 'a non-empty string', 'x')],
    ['rd.bol', (rd, def) => rd.bol('k', def)],
    ['rd.int', (rd, def) => rd.int('k', def, { min: 1 }, 'a positive integer')],
    ['rd.num', (rd, def) => rd.num('k', def, { min: 0 }, 'a number')],
    ['rd.enum', (rd, def) => rd.enum('k', def, ['a', 'b'])],
    ['rd.arr', (rd, def) => rd.arr('k', def, { min: 1 }, 'a non-empty array')],
]

//未給之五種情形
let ABSENTS = [
    ['the key does not exist', () => ({})],
    ['the value is undefined', () => ({ k: undefined })],
    ['the value is null', () => ({ k: null })],
    ['opt is undefined', () => undefined],
    ['opt is null', () => null],
]


describe(`getOptReader rd.REQUIRED (必須之鍵, 規則35)`, function() {

    for (let [name, read, valid, got, invalid, desc] of STRICTS) {

        it(`rd.${name}: a key that is not given throws the same message as an invalid value`, function() {
            //spec: 未給(鍵不存在、值為undefined或null、opt未給)即拋錯, 訊息與給了無效值者同一句
            let msg = `invalid opt.k: must be ${desc}`
            let rdBad = getOptReader('t', { k: invalid })
            assert.deepStrictEqual(msgOf(() => read(rdBad, rdBad.REQUIRED)), msg)
            assert.deepStrictEqual(msgOf(() => read(rdBad, 'def')), msg) //對照: 給了無效值者之訊息不因def而異
            for (let [title, mk] of ABSENTS) {
                let rd = getOptReader('t', mk())
                assert.deepStrictEqual(msgOf(() => read(rd, rd.REQUIRED)), msg, title)
            }
        })

        it(`rd.${name}: a valid value is given back, and other defaults keep the same result`, function() {
            //spec: 給了有效值者同其他def; 其他def於未給時原樣回傳
            let rd = getOptReader('t', { k: valid })
            assert.deepStrictEqual(msgOf(() => read(rd, rd.REQUIRED)), { value: got })
            for (let def of [undefined, null, 'def', 0, false, Symbol('required')]) {
                for (let [title, mk] of ABSENTS) {
                    assert.deepStrictEqual(msgOf(() => read(getOptReader('t', mk()), def)), { value: def }, title)
                }
            }
        })

        it(`rd.${name}: a key whose reading throws and an opt that is not a plain object give the usual messages`, function() {
            //spec: 讀取拋錯、opt非一般物件者同其他def; 訊息不含原錯誤之文字
            let o = Object.defineProperty({}, 'k', { get: boom, enumerable: true })
            let rd = getOptReader('t', o)
            assert.deepStrictEqual(msgOf(() => read(rd, rd.REQUIRED)), `invalid opt.k: must be ${desc}`)
            for (let bad of [[], 5, 'x', new Map(), () => {}]) {
                let rdb = getOptReader('t', bad)
                assert.deepStrictEqual(msgOf(() => read(rdb, rdb.REQUIRED)), OPT_BAD)
            }
        })

        it(`rd.${name}: the message uses ropt.name, ropt.names and ropt.prefix`, function() {
            //spec: 含ropt.name、ropt.names與ropt.prefix
            let a = getOptReader('t', {}, { name: 'opt.retry', prefix: 'run' })
            assert.deepStrictEqual(msgOf(() => read(a, a.REQUIRED)), `run: invalid opt.retry.k: must be ${desc}`)
            let b = getOptReader('t', {}, { names: { k: '--key' } })
            assert.deepStrictEqual(msgOf(() => read(b, b.REQUIRED)), `invalid --key: must be ${desc}`)
        })

        it(`rd.${name}: nothing is written to the warning outlet`, function() {
            //spec: 嚴格讀取不警告
            let out = []
            let rd = getOptReader('t', { debug: true, funLog: (...a) => out.push(a) })
            msgOf(() => read(rd, rd.REQUIRED))
            assert.deepStrictEqual(out, [])
        })

    }

    for (let [name, read] of LOOSES) {

        it(`${name}: rd.REQUIRED as the default throws at the call, whatever opt is and whether the key is given or not`, function() {
            //spec: 寬鬆讀取以之作def為程式誤用, 於呼叫當下拋錯, 不論opt為何種狀態、不論該鍵是否給了
            getOptReader.resetWarned()
            let out = []
            for (let opt of [undefined, {}, { k: 'a' }, { k: 5 }, { k: [1] }, { k: true }, [], { debug: true, funLog: (...a) => out.push(a), k: {} }]) {
                let rd = getOptReader('t', opt)
                assert.deepStrictEqual(msgOf(() => read(rd, rd.REQUIRED)), MISUSE)
            }
            assert.deepStrictEqual(out, [])
        })

    }

    it(`the misuse of check, list and spec is reported before the misuse of rd.REQUIRED`, function() {
        let rd = getOptReader('t', {})
        assert.deepStrictEqual(msgOf(() => rd('k', rd.REQUIRED)), 'invalid check: must be a function')
        assert.deepStrictEqual(msgOf(() => rd.enum('k', rd.REQUIRED, [])).startsWith('invalid list'), true)
        assert.deepStrictEqual(msgOf(() => rd.arr('k', rd.REQUIRED, 5)), 'invalid spec: must be a readable object')
    })

    it(`rd.REQUIRED is one symbol for every reader, and a symbol of the same text is not taken as it`, function() {
        //spec: 為Symbol, 各讀取器為同一個值
        let a = getOptReader('t', {})
        let b = getOptReader('u', undefined)
        assert.deepStrictEqual(typeof a.REQUIRED, 'symbol')
        assert.deepStrictEqual(a.REQUIRED.description, 'required') //印出時看得出用途
        assert.deepStrictEqual(a.REQUIRED === b.REQUIRED, true)
        let s = Symbol(a.REQUIRED.description)
        assert.deepStrictEqual(msgOf(() => a('k', s, isestr, 'a text')), { value: s })
    })

    it(`rd.strictPath with spec.abs, and rd.strictArr with a check, also throw when the key is not given`, function() {
        //spec: 陣列類不帶序號; spec.abs為true者同
        let rd = getOptReader('t', {})
        assert.deepStrictEqual(msgOf(() => rd.strictPath('k', rd.REQUIRED, { abs: true })), 'invalid opt.k: must be a non-empty string')
        assert.deepStrictEqual(msgOf(() => rd.strictArr('k', rd.REQUIRED, { check: isestr, desc: 'a non-empty string' }, 'an array of non-empty strings')), 'invalid opt.k: must be an array of non-empty strings')
    })

})


describe(`getOptReader rd.arr min與空元素(規則25)`, function() {

    it(`min counts the elements only: [''], [null] and [{}] pass, and check has to refuse empty elements`, function() {
        //spec: min只看個數而不看元素內容, 由isearr改用者另以check排除空元素
        let ne = { min: 1, check: isestr, desc: 'a non-empty string' }
        for (let v of [[''], [null], [{}]]) {
            let rd = getOptReader('t', { k: v })
            assert.deepStrictEqual(rd.arr('k', 'def', { min: 1 }), v)
            assert.deepStrictEqual(rd.arr('k', 'def', ne), 'def')
            assert.deepStrictEqual(msgOf(() => rd.strictArr('k', 'def', ne)), 'invalid opt.k[0]: must be a non-empty string')
        }
        assert.deepStrictEqual(getOptReader('t', { k: [] }).arr('k', 'def', { min: 1 }), 'def')
    })

})
