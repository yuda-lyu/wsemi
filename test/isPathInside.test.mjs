import fs from 'fs'
import assert from 'assert'
import path from 'path'
import { builtinModules } from 'module'
import { fileURLToPath } from 'url'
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

    //規格: R-FS-INSIDE-01(第745項): 兩路徑之根(依注入之path之平台語意, 同path.parse之root)不同者一律false; Windows之'/'與反斜線、大小寫、UNC根之尾端分隔字元不影響根之比對; 其餘既有結果不變
    let winRoot = [
        ['C:\\x', '\\\\C:\\x\\y', false], //UNC(伺服器名為'C:')對磁碟根: 原經path.win32.relative去除前導反斜線而判為內
        ['\\\\C:\\x', 'C:\\x\\y', false],
        ['C:\\x', '//C:/x/y', false],
        ['C:\\x', '\\\\?\\C:\\x\\y', false],
        ['C:\\x', '\\x\\y', false], //目前磁碟之根('\')對磁碟根
        ['\\x', 'C:\\x\\y', false],
        ['C:\\x', 'C:x\\y', false], //磁碟代號無分隔字元(該磁碟之目前資料夾)
        ['C:\\x', 'x\\y', false], //相對路徑對絕對路徑
        ['x', 'C:\\x\\y', false],
        ['\\\\srv\\share\\base', '\\\\srv\\share2\\base\\a', false],
        ['\\\\srv\\share\\base', '\\\\srv2\\share\\base\\a', false],
        ['\\\\C:\\x', '\\\\C:\\x\\y', true], //同一UNC根
        ['\\\\srv\\share', '\\\\srv\\share\\a', true], //UNC根之尾端分隔字元不影響
        ['//SRV/Share/base', '\\\\srv\\share\\base\\a', true], //分隔字元與大小寫不影響
        ['c:/x', 'C:\\x\\y', true],
        ['C:x', 'C:x\\y', true], //同為磁碟代號無分隔字元
        ['\\x', '/x/y', true], //同為目前磁碟之根
    ]
    for (let [b, p, exp] of winRoot) {
        it(`win32 root: ${JSON.stringify([b, p])} should be ${exp}`, function() {
            assert.strict.strictEqual(isPathInside(b, p, { path: path.win32 }), exp)
        })
    }

    let posixRoot = [
        ['/x', 'x/y', false], //相對路徑對絕對路徑
        ['x', '/x/y', false],
        ['/x', '//x/y', true], //posix之根皆為'/'
        ['x', 'x/y', true],
        ['C:\\x', '\\\\C:\\x\\y', false], //posix之反斜線為一般字元: 兩者皆為相對路徑, 依relative判定
    ]
    for (let [b, p, exp] of posixRoot) {
        it(`posix root: ${JSON.stringify([b, p])} should be ${exp}`, function() {
            assert.strict.strictEqual(isPathInside(b, p, { path: path.posix }), exp)
        })
    }

    it(`the root follows the semantics of the injected path (its sep), not the running platform`, function() {
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\C:\\x\\y', { path: path.win32 }), false)
        let posixLike = { relative: path.win32.relative, isAbsolute: path.win32.isAbsolute, sep: '/' } //sep非反斜線: 依posix之根(兩者皆非'/'起首而同根), 交relative判定
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\C:\\x\\y', { path: posixLike }), true)
    })

    //規格: isPathInside之JSDoc(第747項③): 不於模組頂層匯入Node內建模組; 未給opt.path時於呼叫時取執行平台之path, 取不到者須給opt.path, 否則回傳false
    it(`neither the module nor anything it imports statically imports a Node built-in module`, function() {
        let builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)])
        let seen = new Set()
        let stack = [fileURLToPath(new URL('../src/isPathInside.mjs', import.meta.url))] //以本測試檔之位置定位(不依工作目錄)
        let bare = []
        while (stack.length > 0) {
            let fp = stack.pop()
            if (seen.has(fp)) {
                continue
            }
            seen.add(fp)
            let code = fs.readFileSync(fp, 'utf8')
            for (let m of code.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)) {
                let s = m[1]
                if (s.startsWith('.')) {
                    stack.push(path.resolve(path.dirname(fp), s))
                }
                else {
                    bare.push(s)
                }
            }
        }
        assert.ok(seen.size >= 3, 'precondition: the import graph is walked (isPathInside, _isPathInside, _fsParentDir, ...)')
        assert.ok(bare.length > 0, 'precondition: bare imports are found (lodash-es)')
        assert.strict.deepStrictEqual(bare.filter((s) => builtins.has(s)), [])
    })

    it(`without process.getBuiltinModule (browser, older Node) it needs opt.path, otherwise it is false; with Node the default equals the platform path`, function() {
        assert.strict.strictEqual(isPathInside('/base', '/base/a'), isPathInside('/base', '/base/a', { path }))
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\C:\\x\\y'), isPathInside('C:\\x', '\\\\C:\\x\\y', { path }))
        let desc = Object.getOwnPropertyDescriptor(process, 'getBuiltinModule')
        assert.ok(desc && typeof process.getBuiltinModule === 'function', 'precondition: this Node provides process.getBuiltinModule')
        Object.defineProperty(process, 'getBuiltinModule', { value: undefined, configurable: true, writable: true })
        try {
            assert.strict.strictEqual(isPathInside('/base', '/base/a'), false)
            assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: path.posix }), true)
            assert.strict.strictEqual(isPathInside('C:\\base', 'C:\\base\\a', { path: path.win32 }), true)
        }
        finally {
            Object.defineProperty(process, 'getBuiltinModule', desc)
        }
        assert.strict.strictEqual(typeof process.getBuiltinModule, 'function')
        assert.strict.strictEqual(isPathInside('/base', '/base/a'), isPathInside('/base', '/base/a', { path }))
    })

})
