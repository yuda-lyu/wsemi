import assert from 'assert/strict'
import j2o from '../src/j2o.mjs'
import j2oBase from '../src/_j2oBase.mjs'
import { avgCpuUs, scaleOk } from './tools/workScale.mjs'


//規則(R-JSON-INT-01, sgud/rule/rulebook_data.md): opt.useUnsafeIntText為true時, 字串以外、無小數點與指數、Number.isSafeInteger為否之整數回傳原文字串; 其餘與未給時相同
describe(`j2o opt.useUnsafeIntText`, function() {

    let ON = { useUnsafeIntText: true }
    let S = { returnWithStateAndMsg: true }

    let rows = [
        ['the largest safe integers stay numbers', '[9007199254740991,-9007199254740991]', [9007199254740991, -9007199254740991]],
        ['one above the largest safe integers is text, with its sign', '[9007199254740992,-9007199254740992]', ['9007199254740992', '-9007199254740992']],
        ['18 and 20 digits', '{"id":123456789012345678,"no":-12345678901234567890}', { id: '123456789012345678', no: '-12345678901234567890' }],
        ['a number alone in the text, with white space around it', ' \n 12345678901234567890\t', '12345678901234567890'],
        ['an integer with 400 digits (the number would be Infinity)', `[${'9'.repeat(400)}]`, ['9'.repeat(400)]],
        ['a decimal point or an exponent keeps the number', '[12345678901234567890.0,12345678901234567890e0,1E+400,-1.5e-7,0.12345678901234567890]', [12345678901234567890, 12345678901234567890, Infinity, -1.5e-7, 0.12345678901234568]], // eslint-disable-line no-loss-of-precision
        ['a long exponent, with a sign or a capital letter, belongs to the number', '[1e-12345678901234567,1E+12345678901234567,2E12345678901234567,0e+12345678901234567]', [0, Infinity, Infinity, 0]],
        ['zero, negative zero and 15 digits', '[0,-0,123456789012345,-12345678901234]', [0, -0, 123456789012345, -12345678901234]],
        ['digits inside strings and in keys are not changed', '{"12345678901234567890":"12345678901234567890","a\\"":"\\\\\\",12345678901234567890","b":12345678901234567890}', { '12345678901234567890': '12345678901234567890', 'a"': '\\",12345678901234567890', 'b': '12345678901234567890' }],
        ['a string longer than 32 characters before the number', `["${'x'.repeat(40)}\\"${'y'.repeat(40)}\\\\",12345678901234567890]`, [`${'x'.repeat(40)}"${'y'.repeat(40)}\\`, '12345678901234567890']],
        ['nested, and the last one of two equal keys', '{"a":[{"b":[12345678901234567890]}],"a":[[11111111111111111111],{}]}', { a: [['11111111111111111111'], {}] }],
        ['other values', '[true,false,null,"",{},[]]', [true, false, null, '', {}, []]],
    ]
    for (let [lab, text, exp] of rows) {
        it(`${lab}`, function() {
            assert.deepEqual(j2o(text, ON), exp)
            assert.deepEqual(j2o(text, { ...S, ...ON }), { state: 'success', msg: exp })
            assert.deepEqual(j2o(text), JSON.parse(text)) //未給者不變
        })
    }

    it(`only the value true turns it on, as an own property of opt; an opt that can not be read counts as not given`, function() {
        let text = '[12345678901234567890]'
        let p = Proxy.revocable({}, {})
        p.revoke()
        for (let opt of [undefined, null, {}, 'x', { useUnsafeIntText: false }, { useUnsafeIntText: 'true' }, { useUnsafeIntText: 1 }, Object.create(ON), p.proxy, {
            get useUnsafeIntText() {
                throw new Error('x')
            }
        }]) {
            assert.deepEqual(j2o(text, opt), [12345678901234567890]) // eslint-disable-line no-loss-of-precision
        }
        assert.deepEqual(j2oBase(text, ON), [12345678901234567890]) // eslint-disable-line no-loss-of-precision
    })

    it(`a text that is not valid JSON fails with the same message and diagnosis as before, also when quoting the number would make it valid`, function() {
        for (let text of ['{12345678901234567890:1}', '[012345678901234567890]', '[-]', '[12345678901234567890', '12345678901234567890 1', '[+12345678901234567890]', '["12345678901234567890]', '[1234567890123456-7890]', '[--12345678901234567890]', 'x']) {
            let rs = [{}, ON].map((opt) => {
                let ms = []
                let r = j2o(text, { ...S, ...opt, funLog: (label, safe) => ms.push([label, safe]) })
                return [r, ms, j2o(text, opt)]
            })
            assert.deepEqual(rs[1], rs[0], text)
            assert.deepEqual([rs[1][0], rs[1][2]], [{ state: 'error', msg: 'invalid v: must be a valid JSON text' }, {}], text)
        }
    })

    it(`with opt.maxNodes: the count is that of the original text; over the limit fails before parsing`, function() {
        let text = '[12345678901234567890,2,{"a":3}]'
        assert.deepEqual(j2o(text, { ...S, ...ON, maxNodes: 4 }), { state: 'success', msg: ['12345678901234567890', 2, { a: 3 }] })
        assert.deepEqual(j2o(text, { ...S, ...ON, maxNodes: 3 }), { state: 'error', msg: 'invalid v: must not have more than opt.maxNodes elements' })
        assert.deepEqual(j2o(text, { ...S, ...ON, maxNodes: 0 }), { state: 'error', msg: 'invalid opt.maxNodes: must be a positive integer' })
        assert.deepEqual(j2o(text, { ...ON, maxNodes: 3 }), {})
    })

    it(`random data: the same as reading the source text of each number with a reviver (where the engine gives it), and as JSON.parse once the texts are turned back into numbers`, function() {
        let seed = 1973
        let rnd = (n) => {
            seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
            return (seed >>> 8) % n
        }
        let digits = (n) => String(1 + rnd(9)) + Array.from({ length: n - 1 }, () => rnd(10)).join('')
        let num = () => (rnd(3) === 0 ? '-' : '') + digits(1 + rnd(22)) + ['', '', '', '.5', 'e2', '.25E-3'][rnd(6)]
        let str = () => JSON.stringify(Array.from({ length: rnd(5) }, () => ['"', '\\', digits(18), 'a', '\u4e2d', ',', '[', '\n', 'x'.repeat(40)][rnd(9)]).join(''))
        let val = (d) => {
            let k = rnd(d > 3 ? 4 : 7)
            if (k < 3) {
                return num()
            }
            if (k === 3) {
                return [str(), 'true', 'null'][rnd(3)]
            }
            let ws = [' ', '', '\n'][rnd(3)]
            return k === 4 ? `{${Array.from({ length: rnd(4) }, () => `${str()}${ws}:${ws}${val(d + 1)}`).join(`${ws},`)}}` : `[${ws}${Array.from({ length: rnd(5) }, () => val(d + 1)).join(`,${ws}`)}]`
        }
        let hasSource = false
        JSON.parse('1', (k, v, ctx) => {
            hasSource = ctx !== undefined && ctx.source === '1'
            return v
        })
        let nText = 0
        for (let i = 0; i < 20000; i++) {
            let text = val(0)
            let r = j2o(text, ON)
            let seen = JSON.stringify(r)
            nText += /"-?\d{16,}"/.test(seen) ? 1 : 0
            if (hasSource) {
                let want = JSON.parse(text, (k, v, ctx) => (typeof v === 'number' && /^-?\d+$/.test(ctx.source) && !Number.isSafeInteger(v) ? ctx.source : v))
                assert.deepEqual(r, want, text)
            }
            let org = JSON.parse(text)
            let same = (a, b) => (typeof b === 'number' && typeof a === 'string' ? Object.is(Number(a), b) && !Number.isSafeInteger(b) && /^-?\d{16,}$/.test(a) : b !== null && typeof b === 'object' ? Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((k) => same(a[k], b[k])) : Object.is(a, b))
            assert.ok(same(r, org), text)
        }
        assert.ok(nText > 2000, String(nText)) //前提: 有不安全整數者確有出現
    })

    it(`takes linear time: a text 8 times as long, of many such integers, of one long integer, and of long strings`, function() {
        for (let [lab, mk] of [
            ['many', (n) => `[${Array.from({ length: n / 20 }, () => '1234567890123456789').join(',')}]`],
            ['one string with escaped quotes', (n) => `["${'\\"1'.repeat(n / 3)}",12345678901234567890]`],
            ['minus signs in strings', (n) => `[${Array.from({ length: n / 20 }, () => '"-234567890123456"').join(',')}]`],
        ]) {
            let s = mk(24000)
            let b = mk(192000)
            let r = scaleOk(avgCpuUs(() => j2o(s, ON)), avgCpuUs(() => j2o(b, ON)), 24, 50)
            assert.ok(r.ok, `${lab}: ${r.msg}`)
        }
    })

})
