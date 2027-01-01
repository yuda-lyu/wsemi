import assert from 'assert/strict'
import getOptReader from '../src/getOptReader.mjs'
import isbol from '../src/isbol.mjs'


//rd.bol(key, def): 寬鬆讀取布林, 為rd.strictBol之寬鬆版(規則30): 判定、描述與預設值描述固定, 無效取def而debug時警告


let boom = () => {
    throw new Error('read failed')
}

let revoked = (t) => {
    let r = Proxy.revocable(t, {})
    r.revoke()
    return r.proxy
}

class K {}


//值: 名稱與製造函數(每次讀取各造一份, getter型另行處理)
let VALUES = [
    ['undefined', () => undefined],
    ['null', () => null],
    ['true', () => true],
    ['false', () => false],
    ['字串true', () => 'true'],
    ['字串false', () => 'false'],
    ['空字串', () => ''],
    ['0', () => 0],
    ['1', () => 1],
    ['NaN', () => NaN],
    ['bigint', () => 1n],
    ['symbol', () => Symbol('s')],
    ['物件', () => ({})],
    ['陣列', () => [true]],
    ['函數', () => () => true],
    ['包裝布林', () => new Boolean(true)], // eslint-disable-line no-new-wrappers
    ['類別實例', () => new K()],
    ['已撤銷之Proxy', () => revoked({})],
]

//opt之形狀: 由值造出整份opt(含funLog)
let SHAPES = [
    ['資料屬性', (v, extra) => ({ v, ...extra })],
    ['存取器', (v, extra) => Object.defineProperty({ ...extra }, 'v', { get: () => v, enumerable: true })],
    ['讀取拋錯', (v, extra) => Object.defineProperty({ ...extra }, 'v', { get: boom, enumerable: true })],
    ['不可列舉', (v, extra) => Object.defineProperty({ ...extra }, 'v', { value: v })],
    ['繼承鍵', (v, extra) => Object.assign(Object.create(Object.assign({ v })), extra)],
    ['無此鍵', (v, extra) => ({ ...extra })],
]

let BROKEN = [
    ['opt未給', () => undefined],
    ['opt為null', () => null],
    ['opt為數字', () => 5],
    ['opt為陣列', () => []],
    ['opt為類別實例', () => new K()],
    ['opt已撤銷', () => revoked({})],
]


//run, 以read讀取一次, 回傳結果與警告
let run = (makeOpt, debug, ropt, read) => {
    let msgs = []
    let funLog = (msg, info) => {
        msgs.push([msg, info])
    }
    let opt = makeOpt({ debug, funLog })
    let rd = getOptReader('t', opt, { warned: new Set(), ...ropt })
    let r = read(rd)
    return { r, msgs }
}

let ROPTS = [
    ['預設', {}],
    ['names', { names: { v: '--flag' } }],
    ['name與prefix', { name: 'cfg', prefix: 'fn' }],
    ['nested', { nested: true }],
    ['nested與names', { nested: true, names: { v: '--flag' } }],
]

let DEFS = [true, false, undefined, null]


describe(`getOptReader rd.bol`, function() {

    it(`給布林值原樣回傳, 不警告; 未給(undefined、null)取def不警告`, function() {
        for (let v of [true, false]) {
            let { r, msgs } = run((e) => ({ v, ...e }), true, {}, (rd) => rd.bol('v', !v))
            assert.equal(r, v)
            assert.deepEqual(msgs, [])
        }
        for (let v of [undefined, null]) {
            let { r, msgs } = run((e) => ({ v, ...e }), true, {}, (rd) => rd.bol('v', true))
            assert.equal(r, true)
            assert.deepEqual(msgs, [])
        }
    })

    it(`無效者取def, debug時警告訊息指出實際採用之值`, function() {
        for (let [def, word] of [[true, 'true'], [false, 'false'], [null, 'null'], [undefined, 'undefined']]) {
            let { r, msgs } = run((e) => ({ v: 'yes', ...e }), true, {}, (rd) => rd.bol('v', def))
            assert.equal(r, def)
            assert.equal(msgs.length, 1)
            assert.equal(msgs[0][0], `[t] invalid opt.v: must be a boolean, using default ${word}`)
            assert.deepEqual(msgs[0][1], { fn: 't', reason: 'invalid', key: 'v' })
        }
    })

    it(`debug未開時不警告`, function() {
        let { r, msgs } = run((e) => ({ v: 1, ...e }), false, {}, (rd) => rd.bol('v', false))
        assert.equal(r, false)
        assert.deepEqual(msgs, [])
    })

    it(`與rd(key, def, isbol, 'a boolean', String(def))之結果與警告逐格相同(值 × 形狀 × debug × ropt × def)`, function() {
        let n = 0
        for (let [, ropt] of ROPTS) {
            for (let debug of [true, false]) {
                for (let def of DEFS) {
                    for (let [sn, shape] of SHAPES) {
                        for (let [vn, value] of VALUES) {
                            let v = value()
                            let make = (e) => shape(v, e)
                            let a = run(make, debug, ropt, (rd) => rd.bol('v', def))
                            let b = run(make, debug, ropt, (rd) => rd('v', def, isbol, 'a boolean', String(def)))
                            assert.ok(Object.is(a.r, b.r), `${sn} ${vn} def=${String(def)} debug=${debug}: 結果不同`)
                            assert.deepEqual(a.msgs, b.msgs, `${sn} ${vn} def=${String(def)} debug=${debug}: 警告不同`)
                            n += 1
                        }
                    }
                    for (let [bn, value] of BROKEN) {
                        let make = () => value()
                        let a = run(make, debug, ropt, (rd) => rd.bol('v', def))
                        let b = run(make, debug, ropt, (rd) => rd('v', def, isbol, 'a boolean', String(def)))
                        assert.ok(Object.is(a.r, b.r), `${bn}: 結果不同`)
                        assert.deepEqual(a.msgs, b.msgs, `${bn}: 警告不同`)
                        n += 1
                    }
                }
            }
        }
        assert.equal(n, ROPTS.length * 2 * DEFS.length * (SHAPES.length * VALUES.length + BROKEN.length))
    })

    it(`非字串之鍵視為未給而取def; opt本身無效者取def而不拋錯`, function() {
        let { r } = run((e) => ({ v: true, ...e }), true, {}, (rd) => rd.bol(Symbol('k'), false))
        assert.equal(r, false)
        assert.equal(getOptReader('t', 5).bol('v', true), true)
    })

})
