import fs from 'fs'
import path from 'path'
import vm from 'vm'
import assert from 'assert/strict'
import encutf8 from 'crypto-js/enc-utf8.js'
import encbase64 from 'crypto-js/enc-base64.js'
import libwa from 'crypto-js/lib-typedarrays.js'
import u8arr2b64 from '../src/u8arr2b64.mjs'
import b642u8arr from '../src/b642u8arr.mjs'
import str2b64 from '../src/str2b64.mjs'
import b642str from '../src/b642str.mjs'
import { encodeB64, decodeB64, strToB64, b64ToStr } from '../src/_b64.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import importClosure from './tools/importClosure.mjs'


//規則(R-B64-CALC-01, sgud/rule/rulebook_data.md): base64與位元組、base64與UTF-8字串之互轉直接以Uint8Array計算, 結果、失敗與錯誤之種類皆與原以crypto-js之字組陣列轉換者相同, 記憶體與內容成固定倍數


//ref, 原實作(crypto-js), 作為對拍之參照
let ref = {
    encodeB64: (u8a) => libwa.create(u8a).toString(encbase64),
    decodeB64: (b64) => {
        let wa = encbase64.parse(b64)
        return Uint8Array.from({ length: wa.sigBytes }, (v, i) => (wa.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff)
    },
    strToB64: (str) => encbase64.stringify(encutf8.parse(str)),
    b64ToStr: (b64) => encbase64.parse(b64).toString(encutf8),
}

//now, 被測之實作
let now = { encodeB64, decodeB64, strToB64, b64ToStr }

//run, 執行並轉為可比較之文字(含錯誤之種類與訊息)
let run = (f, v) => {
    try {
        let r = f(v)
        return typeof r === 'string' ? `str ${r}` : `u8a ${r.length} ${Buffer.from(r).toString('hex')}`
    }
    catch (err) {
        return `${err.name}: ${err.message}`
    }
}

//rnd, 固定種子之亂數
let seed = 1973
let rnd = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return (seed >>> 8) % n
}
let pick = (vs) => vs[rnd(vs.length)]
let gen = (n, f) => Array.from({ length: n }, f).join('')

let ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
let char = (...cs) => String.fromCharCode(...cs)

//KINDS_B64, base64字串(含不合格式者): b642str不驗證格式, 字母表外之字元、空白、補齊之位置與數目皆影響結果
let KINDS_B64 = {
    'valid': () => gen(rnd(40), () => pick(ALPHA)) + pick(['', '=', '==', '===']),
    'ascii text': () => Buffer.from(gen(rnd(30), () => char(rnd(128)))).toString('base64'),
    'utf-8 text': () => Buffer.from(gen(rnd(12), () => String.fromCodePoint(pick([rnd(128), 0x80 + rnd(0x780), 0x4e00 + rnd(0x5000), 0xe000 + rnd(0x2000), 0x10000 + rnd(0x100000)])))).toString('base64'),
    'utf-8 text with one byte changed': () => {
        let b = Buffer.from(gen(1 + rnd(8), () => String.fromCodePoint(pick([rnd(128), 0x4e00 + rnd(0x5000), 0x10000 + rnd(0x100000)]))))
        b[rnd(b.length)] = rnd(256)
        return b.toString('base64')
    },
    'characters outside the alphabet': () => gen(rnd(30), () => pick([...ALPHA, ' ', '\n', '\t', '-', '_', '=', char(rnd(32)), char(127 + rnd(4)), char(0xd800), '\u4e2d', '\uffff'])),
    'padding in the middle': () => gen(rnd(12), () => pick(ALPHA)) + '=' + gen(rnd(12), () => pick(ALPHA)),
    'spare bits in the last chunk': () => Buffer.from(gen(rnd(9), () => char(rnd(128)))).toString('base64').replace(/=+$/, '') + pick(['', 'B', '/', '9', '//']),
}

//KINDS_STR, 字串(含孤立之代理碼元)
let KINDS_STR = {
    'ascii': () => gen(rnd(40), () => char(rnd(128))),
    'every range': () => gen(rnd(20), () => String.fromCodePoint(pick([rnd(128), 0x80 + rnd(0x780), 0x800 + rnd(0xd000), 0xe000 + rnd(0x2000), 0x10000 + rnd(0x100000)]))),
    'halves of surrogate pairs': () => gen(1 + rnd(6), () => pick(['a', char(0xd800 + rnd(0x400)), char(0xdc00 + rnd(0x400))])),
    'byte order mark': () => '\ufeff' + gen(rnd(5), () => pick(['a', '\ufeff', '\u4e2d', '\0'])),
}


describe(`b64Core`, function() {

    it(`bytes to base64 agree with crypto-js: every length from 0 to 300, and 6000 random contents (also as a part of a larger buffer and as a Buffer)`, function() {
        let bytes = (n) => Uint8Array.from({ length: n }, () => rnd(256))
        for (let n = 0; n <= 300; n++) {
            let u8a = bytes(n)
            assert.equal(run(encodeB64, u8a), run(ref.encodeB64, u8a), `length ${n}`)
        }
        for (let i = 0; i < 6000; i++) {
            let u8a = bytes(rnd(60))
            u8a = pick([u8a, u8a.subarray(rnd(u8a.length + 1)), Buffer.from(u8a)])
            assert.equal(run(encodeB64, u8a), run(ref.encodeB64, u8a), Buffer.from(u8a).toString('hex'))
        }
    })

    for (let [kind, mk] of Object.entries(KINDS_B64)) {
        it(`base64 to bytes and to a string agree with crypto-js, including the error: 2000 random inputs (${kind})`, function() {
            for (let i = 0; i < 2000; i++) {
                let b64 = mk()
                for (let k of ['decodeB64', 'b64ToStr']) {
                    assert.equal(run(now[k], b64), run(ref[k], b64), `${k} ${JSON.stringify(b64)}`)
                }
            }
        })
    }

    for (let [kind, mk] of Object.entries(KINDS_STR)) {
        it(`a string to base64 agrees with crypto-js, including the error; the result converts back: 2000 random strings (${kind})`, function() {
            for (let i = 0; i < 2000; i++) {
                let str = mk()
                let r = run(strToB64, str)
                assert.equal(r, run(ref.strToB64, str), JSON.stringify(str))
                if (r.startsWith('str ')) {
                    assert.equal(b64ToStr(r.slice(4)), str)
                }
            }
        })
    }

    it(`every single byte value and every pair of a lead byte and a continuation byte: valid UTF-8 or not is decided as before`, function() {
        for (let a = 0; a < 256; a++) {
            for (let tail of [[], [0x80], [0xbf, 0x80], [0x9f, 0xbf, 0xbf], [0x8f, 0xbf, 0xbf], [0x90, 0x80, 0x80], [0xa0, 0x80]]) {
                let b64 = Buffer.from([a, ...tail]).toString('base64')
                assert.equal(run(b64ToStr, b64), run(ref.b64ToStr, b64), b64)
            }
        }
    })

    //ENVS, 執行環境之編解碼器: 沒有者(部分模擬瀏覽器之測試環境)不得因此回空字串; 編碼器建於另一領域者(測試環境以Node之TextEncoder補上時), 其輸出不是本領域之Uint8Array(規則3、5)
    let TE = globalThis.TextEncoder
    let TD = globalThis.TextDecoder
    class FarEncoder {
        encode(str) {
            let u8a = new TE().encode(str)
            let far = vm.runInNewContext('new Uint8Array(n)', { n: u8a.length })
            far.set(u8a)
            return far
        }
    }
    let ENVS = {
        'neither TextEncoder nor TextDecoder': [undefined, undefined],
        'no TextEncoder': [undefined, TD],
        'no TextDecoder': [TE, undefined],
        'a TextEncoder of another realm': [FarEncoder, TD],
    }
    for (let [env, [e, d]] of Object.entries(ENVS)) {
        it(`an environment with ${env}: the results and the errors are the same as those of crypto-js`, function() {
            assert.equal(new FarEncoder().encode('a') instanceof Uint8Array, false) //前提
            let vs = [['encodeB64', Uint8Array.from({ length: 256 }, (v, i) => i)], ['encodeB64', new Uint8Array(0)]]
            for (let i = 0; i < 300; i++) {
                vs.push(['strToB64', KINDS_STR[pick(Object.keys(KINDS_STR))]()], ['b64ToStr', KINDS_B64[pick(Object.keys(KINDS_B64))]()])
            }
            vs.push(['strToB64', '%41%\u4e2d'], ['b64ToStr', 'AAECDxB/JQ=='], ['b64ToStr', '77u/YQ=='])
            let want = vs.map(([k, v]) => run(ref[k], v)) //crypto-js不用編解碼器
            let got = []
            globalThis.TextEncoder = e
            globalThis.TextDecoder = d
            try {
                got = vs.map(([k, v]) => run(now[k], v))
            }
            finally {
                globalThis.TextEncoder = TE
                globalThis.TextDecoder = TD
            }
            assert.equal(got.length, vs.length)
            got.forEach((r, i) => assert.equal(r, want[i], `${vs[i][0]} ${JSON.stringify(vs[i][1])}`))
        })
    }

    it(`the four functions return the same values and states as the calculation; the diagnosis of a failure keeps its error type`, function() {
        let o = { returnWithStateAndMsg: true }
        let u8a = Uint8Array.from([0, 255, 16, 200])
        assert.deepEqual(u8arr2b64(u8a, o), { state: 'success', msg: 'AP8QyA==' })
        assert.deepEqual(b642u8arr('AP8Q yA==', o), { state: 'success', msg: u8a })
        assert.deepEqual(str2b64('a\u4e2d', o), { state: 'success', msg: 'YeS4rQ==' })
        assert.deepEqual(b642str('YeS4rQ', o), { state: 'success', msg: 'a\u4e2d' })
        assert.deepEqual(b642str('YWJj=Zm9v', o), { state: 'success', msg: 'abc' }) //不驗證格式
        let ms = []
        let od = { returnWithStateAndMsg: true, funLog: (label, safe) => ms.push([label, safe]) }
        assert.deepEqual(str2b64(char(0xd800), od), { state: 'error', msg: 'can not convert str to b64' })
        assert.deepEqual(b642str('/w==', od), { state: 'error', msg: 'can not convert b64 to str' })
        assert.deepEqual(ms.map(([label, safe]) => [label, safe.errType]), [['[wsemi str2b64] can not convert str to b64', 'URIError'], ['[wsemi b642str] can not convert b64 to str', 'Error']])
        assert.deepEqual([str2b64(char(0xd800)), b642str('/w==')], ['', ''])
    })

    it(`a Uint8Array from another realm gives the base64 of its content, like one of this realm (crypto-js wrote each element as 4 bytes)`, function() {
        let far = (code) => {
            let u8a = vm.runInNewContext(code)
            assert.equal(u8a instanceof Uint8Array, false, code) //前提
            return u8a
        }
        assert.equal(u8arr2b64(far('Uint8Array.from([1, 2, 255])')), 'AQL/')
        assert.equal(ref.encodeB64(far('Uint8Array.from([1, 2, 255])')), 'AAAAAQAAAAIAAAD/') //原輸出
        assert.equal(u8arr2b64(far('new Uint8Array(0)')), '')
        assert.equal(u8arr2b64(far('Uint8Array.from([9, 1, 2, 3, 4, 9]).subarray(1, 5)')), 'AQIDBA==')
        for (let n of [1, 2, 3, 256]) {
            let u8a = far(`Uint8Array.from({ length: ${n} }, (v, i) => 255 - i)`)
            assert.equal(u8arr2b64(u8a), Buffer.from(Array.from(u8a)).toString('base64'), `length ${n}`)
            assert.deepEqual(Array.from(b642u8arr(u8arr2b64(u8a))), Array.from(u8a), `length ${n}`)
        }
    })

    for (let name of ['u8arr2b64', 'b642u8arr', 'str2b64', 'b642str']) {
        it(`${name}: converts 16 MB in a process whose heap is limited to 64 MB, and the content is right`, function() {
            let r = runChildCase(path.resolve('./test/tools/b64MemRunner.mjs'), name, { execArgv: ['--max-old-space-size=64'], timeout: 60000 })
            assert.deepEqual(r.r, { same: true })
        })
    }

    it(`uses no crypto-js and no Buffer, so that a browser bundle gets no polyfill`, function() {
        let names = [...importClosure(['u8arr2b64', 'b642u8arr', 'str2b64', 'b642str'].map((n) => `./src/${n}.mjs`))]
        assert.ok(names.includes('_b64.mjs'))
        for (let n of names) {
            let t = fs.readFileSync(path.resolve('./src', n), 'utf8')
            assert.equal(/from 'crypto-js/.test(t), false, n)
        }
        let code = fs.readFileSync('./src/_b64.mjs', 'utf8').split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n').replace(/\/\/.*$/gm, '')
        assert.ok(code.includes('TextDecoder')) //前提: 去除註解後仍有程式
        assert.equal(/\bBuffer\b|fromBase64|toBase64/.test(code), false)
    })

})
