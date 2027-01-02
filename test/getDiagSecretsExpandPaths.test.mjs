import path from 'path'
import assert from 'assert/strict'
import { pathToFileURL } from 'url'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import maskDiagText from '../src/maskDiagText.mjs'
import { withGetter, revoked } from './tools/hostileValues.mjs'


//getDiagSecrets之opt.expandPaths(R-DIAG-01規則37): 恰為true時路徑類之秘密另推導正規化、絕對路徑、去除尾端分隔字元與file:網址之寫法, 只列detail


let E = { expandPaths: true }
let cwd = process.cwd()
let isWin = process.platform === 'win32'


//root, 本平台之絕對路徑開頭(各案之路徑皆不存在於磁碟, 本函數不查磁碟)
let root = isWin ? 'C:\\zdata' : '/zdata'


//m, 以一路徑所得之清單遮蔽一段文字
let m = (p, text, opt = E) => maskDiagText(text, getDiagSecrets({ paths: [p] }, opt))


describe('getDiagSecrets opt.expandPaths', function() {

    it('an absolute path that is not normalized is also found normalized', function() {
        for (let p of [`${root}/a1/../s9`, `${root}//s9/`, `${root}/./s9`, `${root}/s9/x/..`, `${root}/s9//`]) {
            let text = `LockFile ${path.join(root, 's9')}: busy`
            assert.equal(m(p, text), 'LockFile ***: busy', p)
            assert.equal(m(p, text, {}), text, p) //未給者維持現行: 只有所給之原樣
        }
    })

    it('a relative path is also found as an absolute path of the current folder', function() {
        for (let p of ['zstore9/x1', './zstore9/x1', 'zstore9\\x1'.replace(/\\/g, path.sep), './zstore9/../zstore9/x1/']) {
            assert.equal(m(p, `open ${path.join(cwd, 'zstore9', 'x1')}!`), 'open ***!', p)
        }
        assert.equal(m('../zsibling9', `open ${path.join(path.dirname(cwd), 'zsibling9')}!`), 'open ***!')
        assert.equal(m('ab', `open ${path.join(cwd, 'ab')}!`), 'open ***!') //原樣過短而不列, 絕對路徑仍列
    })

    it('each form is found with either slash, escaped as JSON, and with either case of the drive letter', function() {
        let p = 'C:/zdata/a1/../s9'
        for (let text of ['C:\\zdata\\s9', 'C:/zdata/s9', 'c:\\zdata\\s9', 'c:/zdata/s9', 'C:\\\\zdata\\\\s9', 'C%3A%5Czdata%5Cs9']) {
            assert.equal(m(p, `at ${text}!`), 'at ***!', text)
        }
        if (isWin) { //網路分享之寫法限Windows
            assert.equal(m('//srv/share/a1/../s9', 'at \\\\srv\\share\\s9!'), 'at ***!')
        }
    })

    it('the spelling inside a file: address is found too', function() {
        for (let n of ['m 1', 'm#1', 'm?1', 'm~1', 'm%1', 'm [1]', 'm|1', 'm^1', '中 文']) {
            let p = path.join(root, n)
            let u = pathToFileURL(path.join(p, 'x.mjs')).href
            let r = m(p, `import ${u}`)
            assert.ok(/^import file:\/{2,3}\*{3}\/x\.mjs$/.test(r), `${u} => ${r}`)
        }
        //URL解析器不編碼[、]、|
        assert.equal(m('C:/zdata/m [1]|a', 'see file:///C:/zdata/m%20[1]|a/b'), 'see file:///***/b')
        assert.equal(m('C:/zdata/m#1', 'see file:///C:/zdata/m%231/b', {}), 'see file:///C:/zdata/m%231/b') //未給者維持現行
    })

    it('the file: address of a network path is found with its host in lower case too, as URL writes it', function() {
        let ps = ['\\\\BuildHost\\PrivateShare\\db [1]#~.x', '//BuildHost/PrivateShare/db [1]#~.x', '\\\\?\\UNC\\BuildHost\\PrivateShare\\db [1]#~.x']
        let href = new URL('file://BuildHost/PrivateShare/db%20%5B1%5D%23~.x').href
        assert.equal(href, 'file://buildhost/PrivateShare/db%20%5B1%5D%23~.x')
        for (let p of ps) {
            for (let u of [href, href.replace('~', '%7E'), href.replace('%5B', '[').replace('%5D', ']'), href.replace('buildhost', 'BuildHost')]) {
                assert.equal(m(p, `open ${u}!`), 'open file:***!', `${p} ${u}`)
            }
            assert.equal(m(p, href, {}), href) //未給者維持現行
            let other = href.replace('PrivateShare', 'privateshare') //只有主機名不分大小寫
            assert.equal(m(p, other), other)
        }
        for (let p of ['\\\\BuildHost\\Share', '\\\\BuildHost\\Share\\']) {
            let r = m(p, 'see file://buildhost/Share/x') //分享之根: Windows之正規化帶尾端分隔字元, 故其後之'/'是否一併遮蔽依平台, 與原樣主機名者一致
            assert.ok(r === 'see file:***/x' || r === 'see file:***x', r)
            assert.equal(r, m(p, 'see file://BuildHost/Share/x'), p)
            assert.equal(m(p, 'see file://buildhost/Share, x'), 'see file:***, x', p)
        }
        assert.equal(m('/BuildHost/Share', 'see file:///buildhost/Share/x'), 'see file:///buildhost/Share/x') //不是網路路徑
    })

    it('a trailing separator does not stay in the way', function() {
        assert.equal(m(`${root}/s9/`, `a ${path.join(root, 's9')}, b`), 'a ***, b')
        let ss = getDiagSecrets({ paths: ['C:/zdata/s9\\/'] }, E)
        assert.ok(ss.detail.includes('C:/zdata/s9') && ss.detail.includes('C:\\zdata\\s9'))
        for (let p of ['zstore9/./x1/', 'zstore9/./x1\\', 'zstore9/./x1/\\/']) { //未正規化之原樣亦去除尾端
            assert.equal(m(p, 'open zstore9/./x1 now'), 'open *** now', p)
        }
    })

    it('a path that can not be encoded as an address is still found as it is', function() {
        assert.equal(m('zstore9/\ud800x', 'open zstore9/\ud800x now'), 'open *** now') //不成對之代理碼元使encodeURI拋錯
    })

    it('disk roots, blanks, separators and the current folder or its parents are not listed', function() {
        let plain = `C:\\zother\\x ${cwd} ${path.dirname(cwd)}${path.sep}y D:\\z /usr/lib a.b/c ../../q: the data`
        for (let p of ['', ' ', '\t', '.', './', '..', '../', '../..', './.', 'zx1/..', '/', '\\', '//', '\\\\', 'C:', 'C:\\', 'C:/', 'c:/', 'C:\\\\', 'D:', '\\\\?\\C:\\', '\\\\.\\C:', 'C:\\zx1\\..'].filter((x) => isWin || !/^C:\\zx1/.test(x))) {
            assert.equal(m(p, plain), plain, JSON.stringify(p))
        }
        //對照: 明給之絕對路徑恰為工作目錄者照列; 未給選項時磁碟根照舊列入
        assert.equal(m(cwd, `at ${cwd}!`), cwd.length < 3 ? `at ${cwd}!` : 'at ***!') //不足3字元者(如容器之/w)不列
        assert.equal(m('C:\\', 'at C:\\zother', {}), 'at ***zother')
    })

    it('a piece that is shorter than 3 characters before it is encoded is not listed, nor is the current folder of a drive', function() {
        let plain = 'a%7E1 b%23 c%3F C:.x D:.y: the data'
        for (let p of ['~', './~', './#', './?', 'a~', 'b#', 'c?', 'C:', 'D:']) {
            assert.equal(m(p, plain), plain, JSON.stringify(p))
        }
        assert.equal(m('./~ab', 'see %7Eab'), 'see ***') //對照: 夠長者仍以編碼後之寫法列入
    })

    it('only diagnostics hide paths; outgoing errors do not', function() {
        let ss = getDiagSecrets({ paths: [`${root}/a1/../s9`], conns: ['zstore9/./db1'] }, E)
        assert.deepEqual(ss.reject, [])
        assert.ok(ss.detail.includes(path.join(cwd, 'zstore9', 'db1')), 'conns without :// or @ are paths')
    })

    it('connection strings are not taken as paths', function() {
        let src = { urls: ['postgres://u1:pw1234@h/a/../b'], conns: ['mongodb://u:pw5678@h/a/../b', 'u2@h/./c'] }
        assert.deepEqual(getDiagSecrets(src, E), getDiagSecrets(src))
        let other = { username: './zu1', password: './zp1', values: ['./zv1/..'], cookies: 'a=./zc1' }
        assert.deepEqual(getDiagSecrets(other, E), getDiagSecrets(other))
    })

    it('everything listed without the option stays listed, except disk roots', function() {
        let paths = ['C:\\zdata\\db', './zstore9', 'zstore9', '/var/zlib', '\\\\srv\\share\\db', ':memory:', 'C:\\z a\\中文', 'zx#1']
        let a = getDiagSecrets({ paths }).detail
        let b = getDiagSecrets({ paths }, E).detail
        assert.ok(a.length > 30)
        assert.deepEqual(a.filter((x) => !b.includes(x)), [])
        assert.ok(b.every((x, i) => x.length >= 3 && (i === 0 || b[i - 1].length >= x.length)) && Object.isFrozen(b), 'sorted, frozen, none shorter than 3')
    })

    it('only exactly true turns it on, and it works with the other options', function() {
        let src = { paths: [`${root}/a1/../s9`], urls: ['https://h.example/a?sig=Zx81qLm'] }
        let def = getDiagSecrets(src)
        for (let opt of [undefined, null, {}, 1, 'x', [], { expandPaths: false }, { expandPaths: 1 }, { expandPaths: 'true' }, { expandPaths: null }, { expandPaths: {} }, Object.create({ expandPaths: true }), withGetter({}, 'expandPaths'), revoked({ expandPaths: true }), new Proxy({ expandPaths: true }, {})]) {
            assert.deepEqual(getDiagSecrets(src, opt), def)
        }
        let s9 = path.join(root, 's9')
        let all = getDiagSecrets(src, { expandPaths: true, queryValues: 'all', keepHttpHost: true })
        assert.deepEqual([all.detail.includes(s9), all.reject.includes('Zx81qLm'), all.detail.includes('h.example')], [true, true, false])
        assert.ok(getDiagSecrets(src, withGetter({ expandPaths: true }, 'queryValues')).detail.includes(s9), 'another key that throws has no effect')
    })

    it('an unusable list of paths still hides everything', function() {
        for (let paths of [{ a: 1 }, true, revoked([]), withGetter(['C:\\zdata'], 0)]) {
            assert.equal(maskDiagText('any text', getDiagSecrets({ paths }, E)), '***')
        }
    })

    it('where the path module can not be obtained (a browser), the given spelling without trailing separators is still listed', function() {
        let org = process.getBuiltinModule
        let ss = null
        try {
            process.getBuiltinModule = undefined
            ss = getDiagSecrets({ paths: ['C:/zdata/a1/../s9/', './zstore9/', '.', 'C:\\', 'zx#1y'] }, E)
        }
        finally {
            process.getBuiltinModule = org
        }
        assert.deepEqual(['C:/zdata/a1/../s9', 'C:\\zdata\\a1\\..\\s9', './zstore9', 'zx%231y', 'C:\\zdata\\s9', path.join(cwd, 'zstore9'), 'C:\\', cwd].map((x) => ss.detail.includes(x)), [true, true, true, true, false, false, false, false])
    })

})
