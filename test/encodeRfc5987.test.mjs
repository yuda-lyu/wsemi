import assert from 'assert'
import encodeRfc5987 from '../src/encodeRfc5987.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第1005項 encodeRfc5987(s) (R-ENC-RFC5987-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 s非原始字串 → ''
//  列2 孤立代理碼元先換U+FFFD
//  列3 attr-char原樣, 其餘以UTF-8位元組寫%XX(大寫)
//  列4 回傳只含attr-char與%XX


//ATTR, RFC 8187之attr-char逐字列舉(不用正則, 與實作分開寫)
let ATTR = new Set(Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$&+-.^_`|~'))


//reOut, 回傳值之形式
let reOut = /^(?:[A-Za-z0-9!#$&+\-.^_`|~]|%[0-9A-F]{2})*$/


let eq = (s, exp) => {
    assert.strict.deepStrictEqual([s, encodeRfc5987(s)], [s, exp])
}


describe(`encodeRfc5987`, function() {

    it(`規格之範例`, function() {
        eq(`a(1)'*.txt`, 'a%281%29%27%2A.txt')
        eq('', '')
        eq('中', '%E4%B8%AD')
        eq(' ', '%20')
        eq('a\u{d800}b', 'a%EF%BF%BDb')
        eq('中 文.pdf', '%E4%B8%AD%20%E6%96%87.pdf')
    })

    it(`列1: 非原始字串為'', 不拋錯`, function() {
        for (let v of [undefined, null, 0, 123, true, {}, [], ['a'], new String('a'), () => 'a', 1n, Symbol('a'), new Error('a')]) {
            assert.strict.deepStrictEqual(encodeRfc5987(v), '')
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = encodeRfc5987(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, ''])
        }
        assert.strict.deepStrictEqual(encodeRfc5987(), '')
    })

    it(`列2: 孤立代理碼元換U+FFFD, 成對者照編`, function() {
        eq('\u{d800}', '%EF%BF%BD')
        eq('\u{dbff}', '%EF%BF%BD')
        eq('\u{dc00}', '%EF%BF%BD')
        eq('\u{dfff}', '%EF%BF%BD')
        eq('\u{dc00}\u{d800}', '%EF%BF%BD%EF%BF%BD') //順序顛倒者各自孤立
        eq('\u{d800}\u{d800}\u{dc00}', '%EF%BF%BD%F0%90%80%80')
        eq('\u{1F600}', '%F0%9F%98%80')
        eq('x\u{d83d}', 'x%EF%BF%BD')
        eq('\u{fffd}', '%EF%BF%BD')
    })

    it(`列3: ASCII逐字: attr-char原樣, 其餘%XX大寫`, function() {
        let n = 0
        for (let i = 0; i < 128; i++) {
            let c = String.fromCharCode(i)
            let hex = i.toString(16).toUpperCase()
            let exp = ATTR.has(c) ? c : `%${hex.length === 1 ? '0' + hex : hex}`
            assert.strict.deepStrictEqual([i, encodeRfc5987(c)], [i, exp])
            n += ATTR.has(c) ? 1 : 0
        }
        assert.strict.deepStrictEqual(n, ATTR.size)
        assert.strict.deepStrictEqual(ATTR.size, 62 + 12) //RFC 8187: ALPHA、DIGIT與12個符號
        eq('a%20b', 'a%2520b') //'%'本身亦編
        eq('"\\/?:@;=,<>[]{}', '%22%5C%2F%3F%3A%40%3B%3D%2C%3C%3E%5B%5D%7B%7D')
        eq('\r\n', '%0D%0A')
    })

    it(`列3: 多位元組之邊界`, function() {
        eq('\u{7f}', '%7F')
        eq('\u{80}', '%C2%80')
        eq('é', '%C3%A9')
        eq('\u{7ff}', '%DF%BF')
        eq('\u{800}', '%E0%A0%80')
        eq('\u{ffff}', '%EF%BF%BF')
        eq('\u{10000}', '%F0%90%80%80')
        eq('\u{10ffff}', '%F4%8F%BF%BF')
        eq('\u{feff}a', '%EF%BB%BFa') //前置之BOM不去除
    })

    it(`列4: 固定種子之2000個字串: 只含attr-char與%XX, 且decodeURIComponent可還原(孤立代理碼元為U+FFFD)`, function() {
        let seed = 5987
        let rnd = (n) => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return Math.floor(seed / 65536) % n
        }
        let wellFormed = (s) => Array.from(s).map((c) => (c.length === 1 && c >= '\u{d800}' && c <= '\u{dfff}' ? '\u{fffd}' : c)).join('')
        let nSur = 0
        for (let t = 0; t < 2000; t++) {
            let s = ''
            let n = rnd(10)
            for (let i = 0; i < n; i++) {
                let k = rnd(5)
                if (k === 0) {
                    s += String.fromCharCode(rnd(128))
                }
                else if (k === 1) {
                    s += String.fromCharCode(rnd(65536))
                }
                else if (k === 2) {
                    s += String.fromCodePoint(65536 + rnd(30000))
                }
                else if (k === 3) {
                    s += String.fromCharCode(0xd800 + rnd(2048))
                }
                else {
                    s += ['(', ')', '\'', '*', '%', ' ', '!', '~', '#', '`'][rnd(10)]
                }
            }
            let r = encodeRfc5987(s)
            let ctx = `${t} ${JSON.stringify(s)} → ${r}`
            assert.strict.ok(reOut.test(r), ctx)
            assert.strict.deepStrictEqual([ctx, decodeURIComponent(r)], [ctx, wellFormed(s)])
            nSur += wellFormed(s) !== s ? 1 : 0
        }
        assert.strict.ok(nSur >= 200, String(nSur))
    })

    it(`長輸入`, function() {
        assert.strict.deepStrictEqual(encodeRfc5987('中'.repeat(100000)).length, 900000)
        assert.strict.deepStrictEqual(encodeRfc5987('a'.repeat(100000)).length, 100000)
    })

})
