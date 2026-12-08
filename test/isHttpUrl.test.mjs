import assert from 'assert'
import isHttpUrl from '../src/isHttpUrl.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第1005項 isHttpUrl(v, opt) (R-URL-HTTP-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 原始字串
//  列2 new URL可解析且協定http:、https:
//  列3 字面以http://、https://起首(大小寫不分)且主機非空
//  列4 任何位置不含空白(\s)與控制字元(U+0000~U+001F、U+007F)
//  列5 opt.noAuth恰為true時不得帶帳號或密碼
//  未定(照new URL): IPv6、埠號範圍、國際化網域
//  永不拋錯


let eq = (v, exp, opt) => {
    assert.strict.deepStrictEqual([v, opt, isHttpUrl(v, opt)], [v, opt, exp])
}


describe(`isHttpUrl`, function() {

    it(`規格之範例表`, function() {
        eq('http://', false)
        eq('http:a.com', false)
        eq('http://a b', false)
        eq(' http://a.com', false)
        eq('http://u:p@a.com', true)
        eq('http://u:p@a.com', false, { noAuth: true })
        eq('http://a.com?q=1', true)
        eq('https://a.com/x#y', true)
        eq('ftp://a.com', false)
    })

    it(`列1: 非原始字串為false, 不拋錯`, function() {
        let vs = [undefined, null, 0, 1, true, {}, [], ['http://a.com'], new String('http://a.com'), new URL('http://a.com'), () => 'http://a.com', 1n, Symbol('http://a.com'), { toString: () => 'http://a.com' }]
        for (let v of vs) {
            assert.strict.deepStrictEqual(isHttpUrl(v), false)
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = isHttpUrl(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, false])
        }
    })

    it(`列2、列3: 協定與字面起首`, function() {
        eq('HTTP://A.COM', true)
        eq('hTTps://a.com', true)
        eq('http://a', true)
        eq('http://localhost:8080/x', true)
        eq('http://127.0.0.1', true)
        eq('https://a.com:443/p/q.json?x=1&y=2#z', true)
        for (let v of ['', 'a.com', '//a.com', '/a', 'http', 'http:', 'http:/', 'https://', 'ws://a.com', 'wss://a.com', 'file:///c:/x', 'data:text/plain,x', 'mailto:a@a.com', 'javascript:alert(1)', 'httpx://a.com', 'xhttp://a.com', 'blob:http://a.com/x', 'view-source:http://a.com', 'https:a.com', 'http:/a.com', 'http:\\\\a.com', 'http:\\/a.com', 'http:/\\a.com']) {
            eq(v, false)
        }
    })

    it(`列3: 主機非空('//'之後接'/'或'\\'者new URL會取其後段為主機, 一律false)`, function() {
        for (let v of ['http:///a.com', 'http:////a.com', 'http://\\a.com', 'http:///', 'http://?q=1', 'http://#x', 'http://:80', 'http://@/a.com', 'http://u@:80', 'https:///path']) {
            eq(v, false)
        }
    })

    it(`列4: 任何位置之空白與控制字元為false`, function() {
        let bad = [' ', '\t', '\n', '\r', '\v', '\f', '\u{a0}', '\u{1680}', '\u{2000}', '\u{2028}', '\u{2029}', '\u{202f}', '\u{3000}', '\u{feff}', '\u{7f}']
        for (let i = 0; i < 32; i++) {
            bad.push(String.fromCharCode(i))
        }
        for (let c of bad) {
            let code = c.charCodeAt(0)
            for (let v of [`${c}http://a.com`, `http://a.com${c}`, `http://a${c}b.com`, `ht${c}tp://a.com`, `http://a.com/p${c}q`, `http://a.com/?q=${c}1`]) {
                assert.strict.deepStrictEqual([code, v, isHttpUrl(v)], [code, v, false])
            }
        }
        //百分比編碼之空白照收(字面不含空白)
        eq('http://a.com/a%20b', true)
        eq('http://a.com/%00', true)
    })

    it(`列2: new URL拒收者為false`, function() {
        for (let v of ['http://a.com:65536', 'http://a.com:-1', 'http://a.com:x', 'http://[::1', 'http://[]', 'http://[zz]/', 'http://1.2.3.4.5', 'http://999.999.999.999', 'http://a%20b', 'http://a<b.com', 'http://a>b.com', 'http://a^b.com', 'http://a|b.com']) {
            eq(v, false)
        }
    })

    it(`未定之項照new URL: IPv6、埠號邊界、國際化網域、查詢與片段`, function() {
        eq('http://[::1]/', true)
        eq('https://[2001:db8::1]:8443/x', true)
        eq('http://a.com:0', true)
        eq('http://a.com:65535', true)
        eq('http://中文.tw', true)
        eq('http://xn--fiq228c.tw/路徑?查=詢#片段', true)
        eq('http://a.com./', true)
        eq('http://a.com/?#', true)
    })

    it(`未定之項照new URL: 孤立代理碼元於主機為false, 於路徑照收`, function() {
        eq('http://\u{D800}.com', false)
        eq('http://a.com/\u{D800}', true)
    })

    it(`列5: noAuth恰為true時帳號或密碼任一非空即false`, function() {
        for (let v of ['http://u@a.com', 'http://u:p@a.com', 'http://:p@a.com', 'https://user%40x:pw@a.com/x', 'http://u:@a.com', 'http://a@b@a.com']) {
            eq(v, true)
            eq(v, false, { noAuth: true })
        }
        //帳密皆空者不算帶帳密
        for (let v of ['http://a.com', 'http://@a.com', 'http://:@a.com', 'http://a.com/@x', 'http://a.com?u=x@y', 'http://a.com#a:b@c']) {
            eq(v, true)
            eq(v, true, { noAuth: true })
        }
        //反斜線視同'/': 其後之'@'屬路徑
        eq('http://a.com\\@b.com', true, { noAuth: true })
        assert.strict.deepStrictEqual(new URL('http://a.com\\@b.com').hostname, 'a.com')
        //noAuth不放寬其他條件
        eq('ftp://a.com', false, { noAuth: false })
        eq('http:a.com', false, { noAuth: true })
    })

    it(`opt.noAuth: 恰為true才生效`, function() {
        for (let n of [false, 'true', 1, 0, '', null, undefined, {}, [], [true], new Boolean(true), () => true, Symbol('t'), 1n]) {
            assert.strict.deepStrictEqual([String(typeof n), isHttpUrl('http://u:p@a.com', { noAuth: n })], [String(typeof n), true])
        }
        for (let h of hostileValues()) {
            assert.strict.deepStrictEqual([h.name, isHttpUrl('http://u:p@a.com', { noAuth: h.value })], [h.name, true])
        }
    })

    it(`opt本身非一般物件、不可讀或鍵為拋錯之存取器: 視為未給, 不拋錯`, function() {
        let opts = [undefined, null, 1, 'abc', true, [], () => 1, new Map([['noAuth', true]]), new (class A {
            constructor() {
                this.noAuth = true
            }
        })(), revoked({}), withGetter({}, 'noAuth'), Object.create({ noAuth: true })]
        for (let [i, opt] of opts.entries()) {
            let r = []
            assert.strict.doesNotThrow(() => {
                r = [isHttpUrl('http://u:p@a.com', opt), isHttpUrl('ftp://a.com', opt)]
            }, String(i))
            assert.strict.deepStrictEqual([i, r], [i, [true, false]])
        }
        for (let h of hostileValues()) {
            assert.strict.doesNotThrow(() => isHttpUrl('http://a.com', h.value), h.name)
        }
    })

    it(`opt.debug: 無效之值警告而不回顯值`, function() {
        getOptReader.resetWarned()
        let msgs = []
        isHttpUrl('http://a.com', { noAuth: 'zzz-secret', debug: true, funLog: (m) => msgs.push(m) })
        assert.strict.deepStrictEqual(msgs, ['[wsemi isHttpUrl] invalid opt.noAuth: must be a boolean, using default false'])
        getOptReader.resetWarned()
    })

    it(`opt.noAuth於入口讀一次, 先於debug`, function() {
        let reads = []
        let opt = {
            get noAuth() {
                reads.push('noAuth')
                return true
            },
            get debug() {
                reads.push('debug')
                return false
            },
        }
        assert.strict.deepStrictEqual(isHttpUrl('http://u:p@a.com', opt), false)
        assert.strict.deepStrictEqual(reads, ['noAuth', 'debug'])
    })

    it(`長輸入`, function() {
        eq('http://a.com/' + 'x'.repeat(200000), true)
        eq('http://a.com/' + 'x'.repeat(200000) + ' ', false)
    })

})
