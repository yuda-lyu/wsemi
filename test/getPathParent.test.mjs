import assert from 'assert'
import getPathParent from '../src/getPathParent.mjs'


describe(`getPathParent`, function() {
    let cin = []
    let cout = []
    let i = -1
    let j

    i++
    cin[i] = 'C:\\temp\\myfile.html'
    cout[i] = 'C:\\temp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 0
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\myfile.txt.html'
    cout[i] = 'C:\\temp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 1
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\myfile'
    cout[i] = 'C:\\temp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 2
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\\\temp\\\\myfile.txt.html'
    cout[i] = 'C:\\temp\\temp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 3
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp\\'
    cout[i] = 'C:\\'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 4
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\temp'
    cout[i] = 'C:\\'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 5
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:\\'
    cout[i] = 'C:\\'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 6
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'C:'
    cout[i] = 'C:\\'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 7
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/myfile.html'
    cout[i] = '/tmp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 8
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/myfile.txt.html'
    cout[i] = '/tmp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 9
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/myfile'
    cout[i] = '/tmp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 10
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '//tmp////tmp//myfile.txt.html'
    cout[i] = '/tmp/tmp'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 11
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp/'
    cout[i] = '/'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 12
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/tmp'
    cout[i] = '/'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 13
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/'
    cout[i] = '/'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 14
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/foo/bar/baz/asdf/quux.html'
    cout[i] = '/foo/bar/baz/asdf'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 15
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/foo/bar/baz/asdf/quux.txt.html'
    cout[i] = '/foo/bar/baz/asdf'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 16
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '/foo/bar/baz/asdf/quux'
    cout[i] = '/foo/bar/baz/asdf'
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 17
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 'abc'
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 18
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '12'
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 19
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = 12
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 20
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = ''
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 21
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '[]'
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 22
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = '{}'
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 23
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = null
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 24
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    i++
    cin[i] = undefined
    cout[i] = ''
    it(`should return ${cout[i]} when '${cin[i]}'`, function() {
        j = 25
        let r = getPathParent(cin[j])
        assert.strict.deepStrictEqual(r, cout[j])
    })

    //R-FS-PARENT-01(sgud/rule/rulebook_fssync.md)規則4: UNC保留前置之兩個反斜線, 推至共用根目錄('\\server\share\')為止
    it(`should keep the leading double backslash of a UNC path and stop at the share root`, function() {
        let cases = [
            ['\\\\srv\\share\\dir\\f.txt', '\\\\srv\\share\\dir'],
            ['\\\\srv\\share\\dir', '\\\\srv\\share\\'],
            ['\\\\srv\\share\\dir\\', '\\\\srv\\share\\'],
            ['\\\\srv\\share\\f.txt', '\\\\srv\\share\\'],
            ['\\\\srv\\share', '\\\\srv\\share\\'],
            ['\\\\srv\\share\\', '\\\\srv\\share\\'],
            ['\\\\srv', '\\\\srv\\'],
            ['\\\\\\\\srv\\\\share\\\\a\\\\b', '\\\\srv\\share\\a'],
            ['\\\\?\\C:\\dir\\f', '\\\\?\\C:\\dir'],
            ['\\\\?\\C:\\f', '\\\\?\\C:\\'],
            ['\\\\?\\UNC\\srv\\share\\d\\f', '\\\\?\\UNC\\srv\\share\\d'],
            ['\\\\?\\UNC\\srv\\share\\f', '\\\\?\\UNC\\srv\\share\\'],
            ['\\\\?\\UNC\\srv\\share', '\\\\?\\UNC\\srv\\share\\'],
        ]
        for (let [fp, want] of cases) {
            assert.strict.deepStrictEqual(getPathParent(fp), want, JSON.stringify(fp))
        }
    })

    //R-FS-PARENT-01規則4: 尾端分隔字元(含混用)一併去除, 根目錄保留
    it(`should treat trailing separators consistently and keep root separators`, function() {
        let cases = [
            ['C:/temp', 'C:/'],
            ['C:/', 'C:/'],
            ['C:/\\', 'C:/'],
            ['\\temp', '\\'],
            ['\\', '\\'],
            ['/a/b/\\', '/a'],
            ['a/b\\/', 'a'],
            ['C:\\a\\\\/', 'C:\\'],
        ]
        for (let [fp, want] of cases) {
            assert.strict.deepStrictEqual(getPathParent(fp), want, JSON.stringify(fp))
        }
    })

})
