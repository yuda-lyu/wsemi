import assert from 'assert'
import getClearPathName from '../src/getClearPathName.mjs'


describe(`getClearPathName`, function() {
    let cin = []
    let cout = []
    let i = -1
    let j

    i++
    cin[i] = 'C:\\temp\\myfile.html'
    cout[i] = { path: 'C:\\temp\\myfile.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 0
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\myfile.txt.html'
    cout[i] = { path: 'C:\\temp\\myfile.txt.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 1
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\myfile'
    cout[i] = { path: 'C:\\temp\\myfile', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 2
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\\\temp\\\\myfile.txt.html'
    cout[i] = { path: 'C:\\temp\\temp\\myfile.txt.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 3
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\'
    cout[i] = { path: 'C:\\temp', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 4
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp'
    cout[i] = { path: 'C:\\temp', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 5
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\'
    cout[i] = { path: 'C:\\', isRoot: true }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 6
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:'
    cout[i] = { path: 'C:\\', isRoot: true }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 7
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/myfile.html'
    cout[i] = { path: '/tmp/myfile.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 8
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/myfile.txt.html'
    cout[i] = { path: '/tmp/myfile.txt.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 9
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/myfile'
    cout[i] = { path: '/tmp/myfile', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 10
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '//tmp////tmp//myfile.txt.html'
    cout[i] = { path: '/tmp/tmp/myfile.txt.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 11
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/'
    cout[i] = { path: '/tmp', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 12
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp'
    cout[i] = { path: '/tmp', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 13
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/'
    cout[i] = { path: '/', isRoot: true }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 14
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/foo/bar/baz/asdf/quux.html'
    cout[i] = { path: '/foo/bar/baz/asdf/quux.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 15
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/foo/bar/baz/asdf/quux.txt.html'
    cout[i] = { path: '/foo/bar/baz/asdf/quux.txt.html', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 16
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/foo/bar/baz/asdf/quux'
    cout[i] = { path: '/foo/bar/baz/asdf/quux', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 17
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'abc'
    cout[i] = { path: 'abc', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 18
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '12'
    cout[i] = { path: '12', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 19
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 12
    cout[i] = { path: '', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 20
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = ''
    cout[i] = { path: '', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 21
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '[]'
    cout[i] = { path: '[]', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 22
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '{}'
    cout[i] = { path: '{}', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 23
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = null
    cout[i] = { path: '', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 24
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = undefined
    cout[i] = { path: '', isRoot: false }
    it(`should return ${JSON.stringify(cout[i])} when '${cin[i]}'`, function() {
        j = 25
        let r = getClearPathName(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    //排程第428項同批小項(dspec 輸入參數之檢測機制 S1: 路徑之包裝物件為無效; P1: 輸出型別恆定, 失敗同為{ path: '', isRoot: false }): 現況即符合, 以本案鎖定
    it(`should return { path: '', isRoot: false } for String wrapper objects (S1, P1), while the same primitive string is cleaned`, function() {
        assert.strict.deepStrictEqual(getClearPathName(new String('C:\\temp\\')), { path: '', isRoot: false }) // eslint-disable-line no-new-wrappers
        assert.strict.deepStrictEqual(getClearPathName(Object('/tmp/')), { path: '', isRoot: false })
        assert.strict.deepStrictEqual(getClearPathName('C:\\temp\\'), { path: 'C:\\temp', isRoot: false }) //對照
    })

    //R-FS-PARENT-01(sgud/rule/rulebook_fssync.md)規則4: UNC保留前置之兩個反斜線, 只有server或server與share者為根目錄並以反斜線結尾
    it(`should keep the leading double backslash of a UNC path`, function() {
        let cases = [
            ['\\\\srv\\share\\dir\\f.txt', '\\\\srv\\share\\dir\\f.txt', false],
            ['\\\\srv\\share\\\\dir//', '\\\\srv\\share\\dir', false],
            ['\\\\\\\\srv\\share\\a', '\\\\srv\\share\\a', false],
            ['\\\\srv\\share', '\\\\srv\\share\\', true],
            ['\\\\srv\\share\\', '\\\\srv\\share\\', true],
            ['\\\\srv/share/', '\\\\srv/share\\', true],
            ['\\\\srv', '\\\\srv\\', true],
            ['\\\\', '\\\\', true],
            ['\\\\?\\C:', '\\\\?\\C:\\', true],
            ['\\\\?\\C:\\a', '\\\\?\\C:\\a', false],
            ['\\\\?\\UNC\\srv\\share', '\\\\?\\UNC\\srv\\share\\', true],
            ['\\\\?\\UNC\\srv\\share\\a', '\\\\?\\UNC\\srv\\share\\a', false],
            ['\\\\.\\pipe\\x', '\\\\.\\pipe\\x', false],
            ['\\\\srv\\share\\a:', '\\\\srv\\share\\a:', false],
        ]
        for (let [fp, p, isRoot] of cases) {
            assert.strict.deepStrictEqual(getClearPathName(fp), { path: p, isRoot }, JSON.stringify(fp))
        }
    })

    //R-FS-PARENT-01規則4: 尾端分隔字元(含混用)一併去除, 根目錄保留; '//'起首者沿原結果(收合)
    it(`should strip all trailing separators and keep root separators`, function() {
        let cases = [
            ['\\', '\\', true],
            ['/\\', '/', true],
            ['\\/', '\\', true],
            ['C:/', 'C:/', true],
            ['C://', 'C:/', true],
            ['C:\\/', 'C:\\', true],
            ['C:/\\', 'C:/', true],
            ['a\\/', 'a', false],
            ['/a/b/\\', '/a/b', false],
            ['dir/x:/', 'dir/x:', false],
            ['dir/x:\\', 'dir/x:\\', true],
            ['//srv/share/a', '/srv/share/a', false],
        ]
        for (let [fp, p, isRoot] of cases) {
            assert.strict.deepStrictEqual(getClearPathName(fp), { path: p, isRoot }, JSON.stringify(fp))
        }
    })

})


describe(`getClearPathName opt.sep (排程第895項B17)`, function() {

    //inputs, 含根、磁碟根、UNC、混用分隔字元
    let inputs = ['C:\\temp\\myfile.html', 'C:\\temp\\\\temp\\\\a', 'C:\\temp\\', 'C:\\', 'C:', 'C:/', '/tmp/', '/', '\\', '\\\\srv\\share', '\\\\srv\\share\\t\\', 'a\\b/c\\', '', '.\\a\\..\\b']

    it(`should keep the previous output without sep or with an invalid sep`, function() {
        for (let s of inputs) {
            let d = getClearPathName(s)
            for (let o of [undefined, null, {}, { sep: '\\' }, { sep: '/ ' }, { sep: true }, Object.create({ sep: '/' }), 0, 1, 'x', []]) {
                assert.strict.deepStrictEqual(getClearPathName(s, o), d, `${s} ${String(JSON.stringify(o))}`)
            }
        }
        assert.strict.deepStrictEqual(inputs.map(getClearPathName), inputs.map((s) => getClearPathName(s))) //Array.map傳入索引
    })

    it(`should output '/' separators only, keeping the same path and isRoot`, function() {
        for (let s of inputs) {
            let d = getClearPathName(s)
            let r = getClearPathName(s, { sep: '/' })
            assert.strict.deepStrictEqual(r, { path: d.path.split('\\').join('/'), isRoot: d.isRoot }, s)
            assert.strict.ok(!r.path.includes('\\'))
        }
        assert.strict.deepStrictEqual(getClearPathName('C:', { sep: '/' }), { path: 'C:/', isRoot: true })
        assert.strict.deepStrictEqual(getClearPathName('\\\\srv\\share', { sep: '/' }), { path: '//srv/share/', isRoot: true })
        assert.strict.deepStrictEqual(getClearPathName(null, { sep: '/' }), { path: '', isRoot: false })
    })

})
