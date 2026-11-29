import assert from 'assert'
import path from 'path'
import isPathInside from '../src/isPathInside.mjs'


//規格: isPathInside之JSDoc(以path.relative分段判定, 基準夾本身為false, 只有名稱以'..'起首者仍在其內); 規則帳本R-FS-INSIDE-01
describe(`isPathInside`, function() {

    let win = [
        ['C:\\base', 'C:\\base\\a.txt', true],
        ['C:\\base', 'C:\\base\\sub\\a.txt', true],
        ['C:\\base', 'C:\\base\\..a', true],
        ['C:\\base', 'C:\\base\\...', true],
        ['C:\\base', 'C:\\base\\a\\..\\b', true],
        ['C:\\base\\', 'C:\\base\\a', true],
        ['C:\\base', 'c:\\BASE\\a', true], //win32不分大小寫
        ['C:\\base', 'C:/base/a', true],
        ['C:\\base', 'C:\\base', false], //基準夾本身
        ['C:\\base', 'C:\\base\\', false],
        ['C:\\base', 'C:\\base\\.', false],
        ['C:\\base', 'C:\\base\\a\\..', false],
        ['C:\\base', 'C:\\base\\..', false],
        ['C:\\base', 'C:\\base\\..\\x', false],
        ['C:\\base', 'C:\\base2\\a', false], //字串前綴相同之他夾
        ['C:\\base', 'C:\\', false],
        ['C:\\base', 'D:\\base\\a', false], //另一磁碟機
        ['C:\\base', '\\\\srv\\share\\a', false], //UNC
        ['\\\\srv\\share\\base', '\\\\srv\\share\\base\\a', true],
        ['\\\\srv\\share\\base', '\\\\srv\\other\\base\\a', false],
    ]
    for (let [b, p, exp] of win) {
        it(`win32: ${JSON.stringify([b, p])} should be ${exp}`, function() {
            assert.strict.strictEqual(isPathInside(b, p, { path: path.win32 }), exp)
        })
    }

    let posix = [
        ['/base', '/base/a', true],
        ['/base', '/base/..a', true],
        ['/base', '/base/a/../b', true],
        ['/base/', '/base/a', true],
        ['/base', '/base/a\\..\\..\\x', true], //posix之反斜線為一般字元
        ['/base', '/base', false],
        ['/base', '/base/', false],
        ['/base', '/base/..', false],
        ['/base', '/base/../x', false],
        ['/base', '/base2/a', false],
        ['/base', '/BASE/a', false], //posix分大小寫
        ['/base', '/', false],
        ['/', '/a', true],
        ['/', '/', false],
    ]
    for (let [b, p, exp] of posix) {
        it(`posix: ${JSON.stringify([b, p])} should be ${exp}`, function() {
            assert.strict.strictEqual(isPathInside(b, p, { path: path.posix }), exp)
        })
    }

    it(`relative paths are resolved against the working directory`, function() {
        assert.strict.strictEqual(isPathInside('.', 'a'), true)
        assert.strict.strictEqual(isPathInside('.', '.'), false)
        assert.strict.strictEqual(isPathInside('.', '..'), false)
        assert.strict.strictEqual(isPathInside('a', 'a/b'), true)
        assert.strict.strictEqual(isPathInside('a', 'b'), false)
    })

    it(`invalid paths (non-string, empty, NUL) are false`, function() {
        for (let [b, p] of [[null, '/a'], ['/a', undefined], ['', '/a/b'], ['/a', ''], ['/a\u{0}', '/a/b'], ['/a', '/a/b\u{0}'], [1, 2], [new String('/a'), '/a/b']]) { // eslint-disable-line no-new-wrappers
            assert.strict.strictEqual(isPathInside(b, p, { path: path.posix }), false)
        }
    })

    it(`an invalid opt.path falls back to the platform path, and a throwing path gives false (does not throw)`, function() {
        let exp = isPathInside('/base', '/base/a', { path })
        for (let o of [{}, { path: null }, { path: {} }, { path: { relative: () => 'a', isAbsolute: () => false } }, null]) {
            assert.strict.strictEqual(isPathInside('/base', '/base/a', o), exp)
        }
        let bad = {
            relative: () => {
                throw new Error('boom')
            },
            isAbsolute: () => false,
            sep: '/',
        }
        assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: bad }), false)
        let nonStr = { relative: () => 1, isAbsolute: () => false, sep: '/' }
        assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: nonStr }), false)
        let absMaybe = { relative: () => 'a', isAbsolute: () => 'no', sep: '/' }
        assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: absMaybe }), false)
    })

})
