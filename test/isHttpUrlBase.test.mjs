import assert from 'assert/strict'
import isHttpUrl from '../src/isHttpUrl.mjs'
import { withGetter, revoked } from './tools/hostileValues.mjs'


//規格(isHttpUrl之JSDoc): opt.base給予時另收可由它補成之相對網址; 未給者只收完整網址; opt.noAuth以v本身所帶者判定


let base = 'https://a.com/x/y?q#h'
let rel = ['/', '/api', 'api', './api', '../api', '?q=1', '#a', '//b.com', '//b.com:81/x', 'x:y'.replace(':', '/'), '中文', '/a:b', '1:2'.replace(':', '-')]


describe('isHttpUrl opt.base', function() {

    it('未給者相對網址皆為false', function() {
        for (let v of rel) {
            assert.equal(isHttpUrl(v), false, v)
            assert.equal(isHttpUrl(v, { noAuth: true }), false, v)
        }
    })

    it('給予者相對網址為true, 完整網址之判定不變', function() {
        for (let v of rel) {
            assert.equal(isHttpUrl(v, { base }), true, v)
        }
        for (let v of ['http://b.com', 'HTTPS://b.com/x', 'http://[::1]/']) {
            assert.equal(isHttpUrl(v, { base }), true, v)
        }
        //字面帶協定者一律依完整網址之條件: new URL('http:b.com', 'http://a.com')會解為相對路徑
        for (let v of ['http:b.com', 'http:/b.com', 'https:b.com', 'http://', 'http:///b.com', 'http:\\\\b.com', 'ftp://b.com', 'javascript:alert(1)', 'mailto:a@a.com', 'data:,x', 'c:/x', 'localhost:80']) {
            assert.equal(isHttpUrl(v, { base }), false, v)
            assert.equal(isHttpUrl(v, { base: 'http://a.com/' }), false, v)
        }
    })

    it('空字串、含空白或控制字元、兩個斜線起首而主機為空或以反斜線表示者為false', function() {
        for (let v of ['', ' /a', '/a ', '/a b', '/a\tb', '\n/a', '/a\u3000', '///b.com', '////b.com', '\\\\b.com', '/\\b.com', '\\/b.com', '//', '//\\b.com', '//b.com:99999/', '//[::1/']) {
            assert.equal(isHttpUrl(v, { base }), false, JSON.stringify(v))
        }
        for (let v of [null, undefined, 1, {}, ['/a'], Object('/a')]) {
            assert.equal(isHttpUrl(v, { base }), false)
        }
    })

    it('noAuth以v本身所帶者判定, 基底所帶之帳號與密碼不計', function() {
        let b2 = 'https://u:p@a.com/x/'
        for (let b of [base, b2]) {
            assert.equal(isHttpUrl('/api', { base: b, noAuth: true }), true)
            assert.equal(isHttpUrl('?q', { base: b, noAuth: true }), true)
            assert.equal(isHttpUrl('//b.com/', { base: b, noAuth: true }), true)
            assert.equal(isHttpUrl('//u:p@b.com/', { base: b }), true)
            assert.equal(isHttpUrl('//u:p@b.com/', { base: b, noAuth: true }), false)
            assert.equal(isHttpUrl('//u@b.com/', { base: b, noAuth: true }), false)
            assert.equal(isHttpUrl('//:p@b.com/', { base: b, noAuth: true }), false)
            assert.equal(isHttpUrl('http://u:p@b.com/', { base: b, noAuth: true }), false)
            assert.equal(isHttpUrl('/u:p@b.com/', { base: b, noAuth: true }), true) //為路徑
        }
    })

    it('opt.base無效、讀取拋錯者視為未給', function() {
        for (let b of [undefined, null, '', 'a.com', '/x', '//a.com', 'ftp://a.com', 'http:a.com', ' http://a.com', 'http://a.com/x y', 'http://a.com/x\ty', 'http://', 'http://a.com:99999', 1, {}, new URL('http://a.com'), Object('http://a.com')]) {
            assert.equal(isHttpUrl('/api', { base: b }), false, String(b))
            assert.equal(isHttpUrl('http://b.com', { base: b }), true, String(b))
        }
        for (let o of [withGetter({}, 'base'), Object.create({ base }), revoked({ base }), base]) {
            assert.equal(isHttpUrl('/api', o), false)
        }
    })

    it('opt.debug為true時無效之base警告一次, 訊息不含所給之值', function() {
        //埠號無效者: 字面合於協定與主機, 解析後才得知無效
        let msgs = []
        isHttpUrl('/api', { base: 'http://secret:99999', debug: true, funLog: (m) => msgs.push(m) })
        assert.deepStrictEqual(msgs, ['[wsemi isHttpUrl] invalid opt.base: must be an absolute http or https url, using default null'])
    })

})
