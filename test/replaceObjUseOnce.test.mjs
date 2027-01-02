import assert from 'assert/strict'
import replaceObj from '../src/replaceObj.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { scaleOk, avgCpuUs } from './tools/workScale.mjs'


//replaceObj(c, o, opt)之opt.useOnce: 由左而右只掃描原文一次, 每個位置只取代一次, 同一位置取最長之鍵(R-REPLACE-LITERAL-01規則4)
describe(`replaceObj opt.useOnce`, function() {

    let U = { useOnce: true }

    //oracle, 獨立之參考解: 逐位置試全部鍵取最長者
    let oracle = (c, kv) => {
        let ks = Object.keys(kv).filter((k) => k !== '').sort((a, b) => b.length - a.length)
        let r = ''
        let i = 0
        while (i < c.length) {
            let k = ks.find((x) => c.startsWith(x, i))
            r += k === undefined ? c[i] : kv[k]
            i += k === undefined ? 1 : k.length
        }
        return r
    }

    it(`should not replace the values already put in by later keys, while the default does`, function() {
        let o = { '{a}': '{b}', '{b}': 'x' }
        assert.equal(replaceObj('{a}-{b}', o, U), '{b}-x')
        assert.equal(replaceObj('{a}-{b}', o), 'x-x')
        assert.equal(replaceObj('ab', { a: 'b', b: 'a' }, U), 'ba')
    })

    it(`should behave as the default when opt or opt.useOnce is not given, false or invalid`, function() {
        let o = { '{a}': '{b}', '{b}': 'x' }
        let bad = Object.defineProperty({}, 'useOnce', {
            enumerable: true,
            get: () => {
                throw new Error('can not read')
            },
        })
        class Opt {
            constructor() {
                this.useOnce = true
            }
        }
        for (let opt of [undefined, null, {}, { useOnce: undefined }, { useOnce: null }, { useOnce: false }, { useOnce: 'true' }, { useOnce: 1 }, { useOnce: {} }, bad, true, 'x', [true], new Opt(), Object.create(U)]) {
            assert.equal(replaceObj('{a}-{b}', o, opt), 'x-x')
        }
    })

    it(`should warn once only for an invalid useOnce when opt.debug is true`, function() {
        let logs = []
        let funLog = (...args) => logs.push(args)
        getOptReader.resetWarned()
        replaceObj('a', { a: 1 }, { useOnce: 1, funLog })
        replaceObj('a', { a: 1 }, { useOnce: true, debug: true, funLog })
        replaceObj('a', { a: 1 }, { debug: true, funLog })
        assert.deepEqual(logs, [])
        replaceObj('a', { a: 1 }, { useOnce: 1, debug: true, funLog })
        replaceObj('a', { a: 1 }, { useOnce: 'x', debug: true, funLog })
        getOptReader.resetWarned()
        assert.deepEqual(logs, [[
            '[wsemi replaceObj] invalid opt.useOnce: must be a boolean, using default false',
            { fn: 'wsemi replaceObj', reason: 'invalid', key: 'useOnce' },
        ]])
    })

    it(`should take the longest key at the same position regardless of the key order`, function() {
        assert.equal(replaceObj('abc', { a: '1', ab: '2' }, U), '2c')
        assert.equal(replaceObj('abc', { ab: '2', a: '1' }, U), '2c')
        assert.equal(replaceObj('12 1 2', { 12: 'x', 1: 'y', 2: 'z' }, U), 'x y z') //整數鍵恆由小而大排列
        assert.equal(replaceObj('aab', { a: '1', ab: '2', aab: '3' }, U), '3')
        assert.equal(replaceObj('aac', { a: '1', ab: '2', aab: '3' }, U), '11c')
    })

    it(`should take the leftmost key first and not look for keys inside the replaced range`, function() {
        assert.equal(replaceObj('abcd', { abc: '1', bcd: '2', d: '3' }, U), '13')
        assert.equal(replaceObj('abcd', { ab: '1', bcdx: '2', cd: '3' }, U), '13')
        assert.equal(replaceObj('aaa', { aa: 'b' }, U), 'ba')
        assert.equal(replaceObj('abab', { aba: '1', ab: '2', b: '3' }, U), '13')
    })

    it(`should put the values in as plain text, and take the keys as plain text`, function() {
        for (let v of ['$&', '$\'', '$`', '$$', '$<x>', '$1']) {
            assert.equal(replaceObj('a{x}b', { '{x}': v }, U), `a${v}b`)
        }
        assert.equal(replaceObj('a.b*c(d[e\\f^g$', { '.': '1', '*': '2', '(': '3', '[': '4', '\\': '5', '^': '6', '$': '7' }, U), 'a1b2c3d4e5f6g7')
        assert.equal(replaceObj('axb', { 'a.b': '1' }, U), 'axb')
    })

    it(`should skip the empty key, and treat __proto__ and names on Object.prototype as ordinary keys`, function() {
        assert.equal(replaceObj('abc', { '': 'Z', 'b': '-' }, U), 'a-c')
        assert.equal(replaceObj('abc', { '': 'Z' }, U), 'abc')
        assert.equal(replaceObj('__proto__ constructor length', JSON.parse('{"__proto__":"p","constructor":"c","length":5}'), U), 'p c 5')
        assert.equal(replaceObj('__proto__ constructor', { a: '1' }, U), '__proto__ constructor')
    })

    it(`should convert the values as the default does`, function() {
        let o = { a: 1, b: true, c: null, d: { k: 1 }, e: [1, 2], f: undefined, g: NaN, h: 10n, i: '' }
        assert.equal(replaceObj('a|b|c|d|e|f|g|h|i|z', o, U), '1|true||{"k":1}|[1,2]|||10||z')
    })

    it(`should keep the checks of c and o`, function() {
        assert.throws(() => replaceObj(null, {}, U), { message: 'invalid c: must be a string' })
        assert.throws(() => replaceObj('a', null, U), { message: 'invalid o: must be a plain object' })
        assert.equal(replaceObj('', { a: '1' }, U), '')
        assert.equal(replaceObj('abc', {}, U), 'abc')
    })

    it(`should equal the independent solution on 3000 random inputs, and the default mode should equal key by key replacement`, function() {
        let seed = 7
        let rnd = (n) => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return Math.floor(seed / 65536) % n
        }
        let str = (al, n) => Array.from({ length: n }, () => al[rnd(al.length)]).join('')
        let nDiff = 0
        for (let al of ['ab', 'ab{}$', '\uD834\uDF06a']) {
            for (let t = 0; t < 1000; t++) {
                let c = str(al, rnd(20))
                let kv = {}
                for (let j = rnd(6); j > 0; j--) {
                    kv[str(al, rnd(5))] = str(al, rnd(5))
                }
                let r = replaceObj(c, kv, U)
                assert.equal(r, oracle(c, kv))
                let d = Object.keys(kv).reduce((x, k) => (k === '' ? x : x.split(k).join(kv[k])), c)
                assert.equal(replaceObj(c, kv), d)
                nDiff += r === d ? 0 : 1
            }
        }
        assert.ok(nDiff > 100, 'the two modes should differ on many of the inputs')
    })

    it(`should take time in proportion to the total length when both the text and the keys grow`, function() {
        let gen = (n) => {
            let kv = {}
            for (let i = 0; i < n; i++) {
                kv[`{k${i}}`] = `{v${i}}`
            }
            let c = Object.keys(kv).join(' ')
            return () => replaceObj(c, kv, U)
        }
        let s = scaleOk(avgCpuUs(gen(1000)), avgCpuUs(gen(8000)), 24, 2000)
        assert.ok(s.ok, s.msg)
    })

    it(`should take time in proportion to the text length when a long key nearly matches at every position`, function() {
        let gen = (n) => {
            let c = 'a'.repeat(n)
            let kv = { [`${'a'.repeat(n / 2)}b`]: '1', [`b${'a'.repeat(n / 2)}`]: '2' }
            return () => assert.ok(replaceObj(c, kv, U) === c, 'the text should not change')
        }
        let s = scaleOk(avgCpuUs(gen(4000)), avgCpuUs(gen(32000)), 24, 2000)
        assert.ok(s.ok, s.msg)
    })

})
