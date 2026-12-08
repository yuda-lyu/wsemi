import fs from 'fs'
import assert from 'assert'
import path from 'path'
import { builtinModules } from 'module'
import { fileURLToPath, pathToFileURL } from 'url'
import { spawnSync } from 'child_process'
import isPathInside from '../src/isPathInside.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'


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

    it(`an invalid opt.path falls back to the platform path; a path returning unexpected values gives false`, function() {
        let exp = isPathInside('/base', '/base/a', { path })
        for (let o of [{}, { path: null }, { path: {} }, { path: { relative: () => 'a', isAbsolute: () => false } }, null]) {
            assert.strict.strictEqual(isPathInside('/base', '/base/a', o), exp)
        }
        let nonStr = { relative: () => 1, isAbsolute: () => false, sep: '/' }
        assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: nonStr }), false)
        let absMaybe = { relative: () => 'a', isAbsolute: () => 'no', sep: '/' }
        assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: absMaybe }), false)
    })

    //規格: R-FS-INSIDE-01(第745項; ws745c更正): 先以注入之path.resolve解析兩路徑(與relative同一基準: 相對路徑依工作目錄), 兩者之根皆完整而不同者一律false; Windows之'/'與反斜線、大小寫、UNC根之尾端分隔字元不影響根之比對; 混用相對與絕對者依解析之結果(同1.9.87)
    let winRoot = [
        ['C:\\x', '\\\\C:\\x\\y', false], //UNC(伺服器名為'C:')對磁碟根: 原經path.win32.relative去除前導反斜線而判為內
        ['\\\\C:\\x', 'C:\\x\\y', false],
        ['C:\\x', '//C:/x/y', false],
        ['C:\\x', '\\\\?\\C:\\x\\y', true], //排程第917項第5項(dp916回饋#10): 長路徑前綴'\\?\C:\…'視同'C:\…'(修前為不同之根而false); 其他\\?\形式見下方第917項之案
        ['C:\\x', '\\\\?\\D:\\x\\y', false],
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

    //規格(ws745c): 目前磁碟之根('\')依工作目錄之磁碟解析: 與同磁碟之路徑同根, 與UNC不同根
    it(`win32 root: '\\x' resolves to the drive of the working directory (same root as that drive, different root from a UNC path)`, function() {
        let drive = path.win32.parse(path.win32.resolve('.')).root
        if (!/^[A-Za-z]:\\$/.test(drive)) {
            this.skip() //執行平台非Windows: path.win32.resolve無磁碟可依
        }
        assert.strict.strictEqual(isPathInside(`${drive}x`, '\\x\\y', { path: path.win32 }), true)
        assert.strict.strictEqual(isPathInside('\\x', `${drive}x\\y`, { path: path.win32 }), true)
        let unc = `\\\\${drive.slice(0, 2)}\\x` //UNC, 伺服器名寫成工作目錄之磁碟代號形
        assert.strict.strictEqual(isPathInside('\\x', `${unc}\\y`, { path: path.win32 }), false) //修前(1.9.87): true
        assert.strict.strictEqual(isPathInside(unc, '\\x\\y', { path: path.win32 }), false) //修前(1.9.87): true; 兩側皆須先解析
    })

    let pcwd = path.posix.resolve('.')
    let posixRoot = [
        ['./a', path.posix.join(pcwd, 'a', 'b'), true], //相對路徑對絕對路徑: 依工作目錄解析(ws745c更正; 1.9.88為false)
        [path.posix.join(pcwd, 'a'), './a/b', true],
        ['./a', path.posix.join(pcwd, 'b'), false],
        ['/x', '//x/y', true], //posix之根皆為'/'
        ['x', 'x/y', true],
        ['C:\\x', '\\\\C:\\x\\y', false], //posix之反斜線為一般字元: 兩者皆為相對路徑, 依relative判定
    ]
    for (let [b, p, exp] of posixRoot) {
        it(`posix root: ${JSON.stringify([b, p]).split(pcwd).join('<cwd>')} should be ${exp}`, function() {
            assert.strict.strictEqual(isPathInside(b, p, { path: path.posix }), exp)
        })
    }

    //規格: 第745項之續輪(ws745c)主控之預期結果表14案(<cwd>為執行行程之工作目錄; win32以path.win32注入, posix以path.posix注入); 1.9.88於第1、2、4、7案與此表不同(1、2、4為缺陷, 7為1.9.88之修正)
    describe(`expected results of the root comparison after resolving (ws745c)`, function() {
        let w = path.win32
        let cwd = process.cwd()
        let table = [
            [1, w, './a', () => w.join(cwd, 'a', 'b'), true],
            [2, w, () => w.join(cwd, 'a'), './a/b', true],
            [3, w, './a', './a/..foo', true],
            [4, w, './test/_tmp/rt/src', () => w.join(cwd, 'test', '_tmp', 'rt', 'src', '..foo'), true], //使用端之相對路徑寫法(同一資料夾或其內)
            [5, w, './a', './b', false],
            [6, w, './a', () => w.join(cwd, 'a'), false], //同一路徑
            [7, w, 'C:\\x', '\\\\C:\\x\\y', false], //UNC, 伺服器名為'C:': 真正不同根
            [8, w, 'C:\\x', 'D:\\x\\y', false],
            [9, w, 'C:\\x', 'c:\\X\\y', true],
            [10, w, '\\\\srv\\sh\\x', '\\\\srv\\sh\\x\\y', true],
            [11, w, '\\\\srv\\sh\\x', '\\\\srv\\SH2\\x\\y', false],
            [12, path.posix, '/a', '/a/b', true],
            [13, path.posix, '/a', '/a/..foo', true],
            [14, path.posix, '/a', '/a', false],
        ]
        let val = (v) => (typeof v === 'function' ? v() : v)
        for (let [no, p, b, f, exp] of table) {
            it(`#${no} ${p === w ? 'win32' : 'posix'}: should be ${exp}`, function() {
                assert.strict.strictEqual(isPathInside(val(b), val(f), { path: p }), exp)
            })
        }
    })

    //規格(ws745c): 注入之path未提供resolve者以原字串取根, 只在兩者之根皆完整時比對; 其餘交relative判定
    it(`an injected path without resolve compares only complete roots of the given strings`, function() {
        let noResolve = { relative: path.win32.relative, isAbsolute: path.win32.isAbsolute, sep: '\\' }
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\C:\\x\\y', { path: noResolve }), false) //兩者之根皆完整而不同
        assert.strict.strictEqual(isPathInside('C:\\x', 'D:\\x\\y', { path: noResolve }), false)
        assert.strict.strictEqual(isPathInside('./a', path.win32.join(process.cwd(), 'a', 'b'), { path: noResolve }), true) //相對路徑: 不比對根, 交relative
        assert.strict.strictEqual(isPathInside('C:\\x', 'C:\\x\\y', { path: noResolve }), true)
        assert.strict.strictEqual(isPathInside('C:/x', '\\\\C:\\x\\y', { path: noResolve }), false) //未解析之原字串: '/'與反斜線視為相同, 'C:/'為完整之根
        assert.strict.strictEqual(isPathInside('\\\\srv\\share', '\\\\srv\\share\\a', { path: noResolve }), true) //未解析之原字串: UNC根之尾端分隔字元不影響
    })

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

    //規格: isPathInside之JSDoc(第754項, 主控裁定): 取不到執行平台之path且未給可用之opt.path時無從判定, 同步拋出固定訊息之Error(fail-closed; 原回false, 對「在內則拒絕」之用法為放行); 有給opt.path者照常判定
    it(`without process.getBuiltinModule (browser, older Node) it needs opt.path, otherwise it throws a fixed message (fail-closed, 第754項); with Node the default equals the platform path`, function() {
        let MSG = /^Error: invalid opt\.path: must be an object providing relative, isAbsolute, sep$/
        assert.strict.strictEqual(isPathInside('/base', '/base/a'), isPathInside('/base', '/base/a', { path }))
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\C:\\x\\y'), isPathInside('C:\\x', '\\\\C:\\x\\y', { path }))
        let desc = Object.getOwnPropertyDescriptor(process, 'getBuiltinModule')
        assert.ok(desc && typeof process.getBuiltinModule === 'function', 'precondition: this Node provides process.getBuiltinModule')
        let thrower = () => {
            throw new Error('no')
        }
        let stubs = [
            ['undefined', { value: undefined, configurable: true, writable: true }],
            ['not a function', { value: 1, configurable: true, writable: true }],
            ['throws', { value: thrower, configurable: true, writable: true }],
            ['returns a non-path', { value: () => ({ relative: () => 'a' }), configurable: true, writable: true }],
        ]
        try {
            for (let [title, d] of stubs) {
                Object.defineProperty(process, 'getBuiltinModule', d)
                for (let o of [undefined, {}, null, { path: null }, { path: {} }, { path: { relative: () => 'a', isAbsolute: () => false } }]) { //未給或給了不可用之opt.path
                    assert.throws(() => isPathInside('/base', '/base/a', o), MSG, `${title}: ${JSON.stringify(o)}`)
                    assert.throws(() => isPathInside('/base', '/elsewhere', o), MSG, `${title} (outside): ${JSON.stringify(o)}`) //不論在內與否皆拋, 不回false
                }
                assert.strict.strictEqual(isPathInside('/base', '/base/a', { path: path.posix }), true, title)
                assert.strict.strictEqual(isPathInside('/base', '/elsewhere', { path: path.posix }), false, title)
                assert.strict.strictEqual(isPathInside('C:\\base', 'C:\\base\\a', { path: path.win32 }), true, title)
                assert.strict.strictEqual(isPathInside(1, '/base/a'), false, `${title}: invalid paths are still false (checked first)`)
            }
        }
        finally {
            Object.defineProperty(process, 'getBuiltinModule', desc)
        }
        assert.strict.strictEqual(typeof process.getBuiltinModule, 'function')
        assert.strict.strictEqual(isPathInside('/base', '/base/a'), isPathInside('/base', '/base/a', { path }))
    })

    //規格: isPathInside之JSDoc(第802項⑤, 主控裁定): 所用之path之方法(relative、isAbsolute、resolve)於判定中拋錯者無從判定, 同步拋出固定訊息之Error('invalid opt.path: must be an object whose methods do not throw'; 不帶原錯誤之訊息); 原回false, 對「在內則拒絕」之用法為放行
    it(`a path whose relative, isAbsolute or resolve throws makes it throw a fixed message for paths inside and outside alike (fail-closed, 第802項⑤)`, function() {
        let MSG = /^Error: invalid opt\.path: must be an object whose methods do not throw$/
        let boom = () => {
            throw new Error('boom-secret-token')
        }
        let mk = (over) => ({ ...path.posix, ...over }) //posix之path, 只把指定之方法換成拋錯者
        let all = ['/base/a', '/elsewhere', '/base'] //在內、在外、基準夾本身皆拋(不回false亦不回true)
        let cases = [
            ['relative throws', mk({ relative: boom }), all],
            ['resolve throws', mk({ resolve: boom }), all],
            ['isAbsolute throws', mk({ isAbsolute: boom }), ['/base/a']], //isAbsolute只在relative之結果非''、非'..'起首時才呼叫
            ['relative throws a non-Error', mk({
                relative: () => {
                    throw 'str' // eslint-disable-line no-throw-literal
                },
            }), all],
        ]
        for (let [title, pm, fps] of cases) {
            for (let fp of fps) {
                assert.throws(() => isPathInside('/base', fp, { path: pm }), (err) => MSG.test(String(err)) && !String(err).includes('boom-secret-token'), `${title}: ${fp}`)
            }
        }
        //前提: 未換方法之posix路徑照常判定(拋錯只因被換掉之方法)
        assert.strict.deepStrictEqual([isPathInside('/base', '/base/a', { path: mk({}) }), isPathInside('/base', '/elsewhere', { path: mk({}) })], [true, false])
        //無效之路徑仍先判為false(不呼叫path之方法)
        assert.strict.strictEqual(isPathInside('', '/base/a', { path: mk({ relative: boom }) }), false)
    })

})


describe(`isPathInside opt.includeSelf (排程第895項B2)`, function() {

    let w = path.win32
    let p = path.posix

    //預設(未給、undefined、null、false)同一路徑仍為false
    it(`should keep false for the same path by default`, function() {
        for (let opt of [{ path: p }, { path: p, includeSelf: undefined }, { path: p, includeSelf: null }, { path: p, includeSelf: false }]) {
            assert.strict.deepStrictEqual(isPathInside('/base', '/base', opt), false)
            assert.strict.deepStrictEqual(isPathInside('/base', '/base/a', opt), true)
        }
    })

    //includeSelf: 同一路徑(relative為空字串)為true, 其他判定不變
    it(`should be true for the same path when includeSelf is true`, function() {
        assert.strict.deepStrictEqual(isPathInside('/base', '/base', { path: p, includeSelf: true }), true)
        assert.strict.deepStrictEqual(isPathInside('/base/', '/base', { path: p, includeSelf: true }), true)
        assert.strict.deepStrictEqual(isPathInside('/base', '/base/x/..', { path: p, includeSelf: true }), true)
        assert.strict.deepStrictEqual(isPathInside('C:\\base', 'c:\\Base\\', { path: w, includeSelf: true }), true)
        assert.strict.deepStrictEqual(isPathInside('./base', path.resolve('base'), { path, includeSelf: true }), true)
        assert.strict.deepStrictEqual(isPathInside('/base', '/Base', { path: p, includeSelf: true }), false)
        assert.strict.deepStrictEqual(isPathInside('/base', '/base2', { path: p, includeSelf: true }), false)
        assert.strict.deepStrictEqual(isPathInside('/base', '/', { path: p, includeSelf: true }), false)
        assert.strict.deepStrictEqual(isPathInside('C:\\base', 'D:\\base', { path: w, includeSelf: true }), false)
        assert.strict.deepStrictEqual(isPathInside('C:\\', '\\\\C:\\x', { path: w, includeSelf: true }), false)
        assert.strict.deepStrictEqual(isPathInside('', '', { path: p, includeSelf: true }), false) //無效路徑仍為false
    })

    //includeSelf決定判定結果: 給了而非布林即拋錯, 不視為未給
    it(`should throw when includeSelf is given but not a boolean`, function() {
        for (let v of ['true', 'false', 1, 0, '', {}, [], new Boolean(true)]) { //eslint-disable-line no-new-wrappers
            assert.throws(() => isPathInside('/base', '/base', { path: p, includeSelf: v }), { message: 'invalid opt.includeSelf: must be a boolean' }, String(typeof v))
        }
        let o = { path: p }
        Object.defineProperty(o, 'includeSelf', {
            get: () => {
                throw new Error('x')
            },
            enumerable: true
        })
        assert.throws(() => isPathInside('/base', '/base', o), { message: 'invalid opt.includeSelf: must be a boolean' })
        class Opt {
            constructor() {
                this.path = p
                this.includeSelf = true
            }
        }
        assert.throws(() => isPathInside('/base', '/base', new Opt()), { message: 'invalid opt: must be a readable object' })
    })

    //未給includeSelf者: opt為類別實例等既有行為不變
    it(`should not change behaviour for opt without includeSelf`, function() {
        class Opt {
            constructor() {
                this.path = p
            }
        }
        assert.strict.deepStrictEqual(isPathInside('/base', '/base/a', new Opt()), true)
        assert.strict.deepStrictEqual(isPathInside('/base', '/base', Object.assign(Object.create({ includeSelf: true }), { path: p })), false) //繼承之鍵不讀
    })

})


describe(`isPathInside 長路徑前綴\\\\?\\(排程第917項第5項, dp916回饋#10)`, function() {

    //規則(R-FS-INSIDE-01, sgud/rule/rulebook_fsentry.md): Windows語意(path之sep為反斜線)者先去除長路徑前綴: '\\?\C:\…'視同'C:\…'、'\\?\UNC\srv\share\…'視同'\\srv\share\…'(前綴之分隔字元'/'與反斜線皆認、UNC不分大小寫);
    //  其他\\?\形式(Volume{…}、GLOBALROOT)與\\.\裝置命名空間原樣(與磁碟路徑為不同之根); posix語意不去除
    let w = { path: path.win32 }

    it(`\\\\?\\C:\\…與C:\\…同根, 兩側皆可帶前綴; includeSelf之同一路徑亦成立`, function() {
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\?\\C:\\x\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('\\\\?\\C:\\x', 'C:\\x\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('\\\\?\\C:\\x', '\\\\?\\c:\\X\\sub\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('//?/C:/x', 'C:\\x\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('\\\\?\\C:\\x', 'c:\\X\\', { ...w, includeSelf: true }), true)
        assert.strict.strictEqual(isPathInside('\\\\?\\C:\\x', 'C:\\x', w), false)
        assert.strict.strictEqual(isPathInside('\\\\?\\C:\\x', 'C:\\y\\a', w), false)
        assert.strict.strictEqual(isPathInside('\\\\?\\C:\\x', '\\\\?\\D:\\x\\a', w), false)
    })

    it(`\\\\?\\UNC\\srv\\share\\…與\\\\srv\\share\\…同根(UNC不分大小寫)`, function() {
        assert.strict.strictEqual(isPathInside('\\\\srv\\share\\d', '\\\\?\\UNC\\srv\\share\\d\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('\\\\?\\unc\\srv\\share\\d', '\\\\srv\\share\\d\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('\\\\srv\\share\\d', '\\\\?\\UNC\\srv\\other\\d\\a.txt', w), false)
    })

    it(`其他\\\\?\\形式與\\\\.\\裝置命名空間不去除(與磁碟路徑為不同之根); posix語意不去除`, function() {
        assert.strict.strictEqual(isPathInside('C:\\', '\\\\?\\Volume{01234567-89ab-cdef-0123-456789abcdef}\\a.txt', w), false)
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\?\\GLOBALROOT\\Device\\HarddiskVolume1\\x\\a.txt', w), false)
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\.\\C:\\x\\a.txt', w), false)
        assert.strict.strictEqual(isPathInside('C:\\x', '\\\\?\\C:\\x\\a.txt', { path: path.posix }), false)
    })

    //排程第1012項: '\\?\UNC\'之後缺分享名者(只有伺服器、尾端分隔字元、伺服器為空或'.'、'?')原樣(與本機路徑為不同之根), 判準同fsRealPath(_winNsUnc之reNsUnc)
    //  原缺分享名者去前綴後成'\\srv', path.win32.resolve之為'C:\srv'(目前磁碟), 故isPathInside('\\?\UNC\srv', 'C:\srv\x')回true
    it(`\\\\?\\UNC\\伺服器(缺分享名)不視為本機路徑(排程第1012項)`, function() {
        assert.strict.strictEqual(isPathInside('\\\\?\\UNC\\srv', 'C:\\srv\\x', w), false)
        assert.strict.strictEqual(isPathInside('\\\\?\\unc\\srv\\', 'C:\\srv\\x', w), false)
        assert.strict.strictEqual(isPathInside('//?/UNC/srv', 'C:\\srv\\x', w), false)
        assert.strict.strictEqual(isPathInside('C:\\', '\\\\?\\UNC\\srv\\', w), false)
        assert.strict.strictEqual(isPathInside('C:\\srv', '\\\\?\\UNC\\srv', { ...w, includeSelf: true }), false)
        assert.strict.strictEqual(isPathInside('C:\\', '\\\\?\\UNC\\\\share\\a', w), false)
        assert.strict.strictEqual(isPathInside('C:\\', '\\\\?\\UNC\\.\\x', w), false)
        assert.strict.strictEqual(isPathInside('C:\\', '\\\\?\\UNC\\?\\x', w), false)
        //同一缺分享名之字串於includeSelf仍成立(原樣比對)
        assert.strict.strictEqual(isPathInside('\\\\?\\UNC\\srv', '\\\\?\\UNC\\srv', { ...w, includeSelf: true }), true)
        //有分享名者照舊(對照)
        assert.strict.strictEqual(isPathInside('\\\\srv\\share', '\\\\?\\UNC\\srv\\share\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('\\\\?\\UNC\\srv\\share', '\\\\srv\\share\\a.txt', w), true)
        assert.strict.strictEqual(isPathInside('//srv/share', '//?/UNC/srv/share/a.txt', w), true)
    })

})


describe(`isPathInside opt.real(排程第917項第5項): 依實體位置判定`, function() {

    //規則(R-FS-INSIDE-01): opt.real為true時兩路徑各取最長既存上層之實際路徑(realpathSync.native)接上不存在之各段, 以字串規則判定; 不在內者自路徑(includeSelf)或其上層逐層往上以dev、ino比對基準資料夾
    //  opt.real給了而非布林即拋錯(同includeSelf); 需fs之statSync、realpathSync與path之resolve、dirname、basename, 缺者拋錯; realpath、stat拋出不存在以外之錯誤者拋'invalid opt.real: …'(fail-closed)
    let win = process.platform === 'win32'
    let root = path.resolve('./test/_tmp/isPathInside917')
    let R = (...a) => path.join(root, ...a)
    let mount = false

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(R('longfoldername_abcdef', 'sub'), { recursive: true })
        fs.mkdirSync(R('other'), { recursive: true })
        fs.writeFileSync(R('longfoldername_abcdef', 'sub', 'a.txt'), 'A')
        fs.linkSync(R('longfoldername_abcdef', 'sub', 'a.txt'), R('other', 'h.txt'))
        makeLink(R('longfoldername_abcdef'), R('j'))
        mount = makeMountLink(R('longfoldername_abcdef'), R('m'))
        fs.mkdirSync(R('gone'))
        makeLink(R('gone'), R('dl'))
        fs.rmdirSync(R('gone'))
    })

    after(function() {
        removeSandbox(root)
    })

    let base = () => R('longfoldername_abcdef')

    //本案置於本組之首: 往上層走訪若成同步之無窮迴圈, 本行程內之後續案會懸置, 先於子行程現形(搭配mocha之--bail即止於此)
    it(`real: true之往上層走訪於有限時間內完成(於子行程判定走到根之情形; 同步之無窮迴圈以逾時現形而不使本測試行程懸置)`, function() {
        this.timeout(60000)
        let url = pathToFileURL(path.resolve('./src/isPathInside.mjs')).href
        let code = [
            `import isPathInside from ${JSON.stringify(url)}`,
            `import path from 'path'`,
            `let real = { '/m1': '/m1', '/': '/' }`,
            `let ids = { '/m1': { dev: 1n, ino: 9n }, '/': { dev: 1n, ino: 2n } }`,
            `let enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })`,
            `let fs = { lstatSync: (p) => { if (real[p] !== undefined) { return {} } throw enoent() }, realpathSync: (p) => { if (real[p] !== undefined) { return real[p] } throw enoent() }, statSync: (p) => { if (ids[p] !== undefined) { return ids[p] } throw enoent() } }`,
            `let o = { path: path.posix, fs, real: true }`,
            `console.log(JSON.stringify([isPathInside('/m1', '/', o), isPathInside('/m1', '/nope/x', o), isPathInside('/nope', '/m1/x', o)]))`,
        ].join('\n')
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 15000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        assert.strict.strictEqual(String(r.stdout).trim(), '[false,false,false]', String(r.stderr))
    })

    it(`經連結(junction或目錄符號連結)之路徑: 預設依字串為false, real: true為true(含不存在之尾段); 基準本身經連結亦同`, function() {
        assert.strict.strictEqual(isPathInside(base(), R('j', 'sub', 'a.txt')), false)
        assert.strict.strictEqual(isPathInside(base(), R('j', 'sub', 'a.txt'), { real: true }), true)
        assert.strict.strictEqual(isPathInside(base(), R('j', 'new', 'deep', 'x.txt'), { real: true }), true)
        assert.strict.strictEqual(isPathInside(R('j'), R('longfoldername_abcdef', 'sub'), { real: true }), true)
        assert.strict.strictEqual(isPathInside(base(), R('j'), { real: true }), false) //同一資料夾(不含本身)
        assert.strict.strictEqual(isPathInside(base(), R('j'), { real: true, includeSelf: true }), true)
        assert.strict.strictEqual(isPathInside(base(), R('other', 'x.txt'), { real: true }), false)
        assert.strict.strictEqual(isPathInside(base(), R('j', '..', 'other', 'x.txt'), { real: true }), false) //'..'先經path.resolve(字面)
    })

    it(`硬連結: 位於基準外之硬連結檔不在內(依其所在路徑); real與預設同`, function() {
        assert.strict.strictEqual(isPathInside(base(), R('other', 'h.txt'), { real: true }), false)
        assert.strict.strictEqual(isPathInside(base(), R('other', 'h.txt')), false)
    })

    //Windows之各種寫法各為一案(各自之略過條件只影響該案, 排程第917項外審: 原合為一案時前段已驗之項目隨後段之略過而被標為pending)
    it(`Windows: \\\\?\\前綴於real: true為true(非Windows略過)`, function() {
        if (!win) {
            this.skip()
        }
        assert.strict.strictEqual(isPathInside(base(), '\\\\?\\' + R('j', 'sub', 'a.txt'), { real: true }), true)
    })

    it(`Windows: 掛載點型junction(指向磁碟區GUID路徑)於real: true為true(非Windows、無法建立者略過)`, function() {
        if (!win || !mount) {
            this.skip()
        }
        assert.strict.strictEqual(isPathInside(base(), R('m', 'sub', 'a.txt')), false)
        assert.strict.strictEqual(isPathInside(base(), R('m', 'sub', 'a.txt'), { real: true }), true)
    })

    it(`Windows: UNC管理分享(\\\\localhost\\C$\\…)於real: true依身分判定(非Windows、管理分享不可用者略過)`, function() {
        let unc = `\\\\localhost\\${root[0]}$` + base().slice(2)
        if (!win || !fs.existsSync(unc)) {
            this.skip()
        }
        assert.strict.strictEqual(isPathInside(base(), unc + '\\sub\\a.txt'), false)
        assert.strict.strictEqual(isPathInside(base(), unc + '\\sub\\a.txt', { real: true }), true)
        assert.strict.strictEqual(isPathInside(unc, base() + '\\sub\\new.txt', { real: true }), true)
        assert.strict.strictEqual(isPathInside(base(), unc, { real: true }), false)
        assert.strict.strictEqual(isPathInside(base(), unc, { real: true, includeSelf: true }), true)
    })

    it(`Windows: 8.3短名於real: true為true(非Windows、此磁碟區停用8.3者略過)`, function() {
        if (!win) {
            this.skip()
        }
        let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
        let short = String(r.stdout || '').trim()
        if (short === '' || short.toLowerCase() === 'longfoldername_abcdef') {
            this.skip() //此磁碟區停用8.3短名
        }
        assert.strict.strictEqual(isPathInside(base(), R(short, 'new', 'x.txt')), false)
        assert.strict.strictEqual(isPathInside(base(), R(short, 'new', 'x.txt'), { real: true }), true)
    })

    //注入之fs替身(posix語意): realpath依對照表轉換, 不在表者逐層往上; stat依身分表; lstat只對links所列(懸空連結: 項目存在而realpath為不存在)與realpath可取得者成功
    let fakeFs = ({ real = {}, ids = {}, bad = {}, links = {} }) => ({
        lstatSync: (p) => {
            if (bad['lstat:' + p] !== undefined) {
                throw bad['lstat:' + p]
            }
            if (links[p] !== undefined || real[p] !== undefined) {
                return {}
            }
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        },
        realpathSync: (p) => {
            if (bad[p] !== undefined) {
                throw bad[p]
            }
            if (real[p] !== undefined) {
                return real[p]
            }
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        },
        statSync: (p) => {
            if (bad['stat:' + p] !== undefined) {
                throw bad['stat:' + p]
            }
            if (ids[p] !== undefined) {
                return ids[p]
            }
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        },
    })
    let px = { path: path.posix }

    it(`注入之fs: 實際路徑對照(連結)與身分判定(實際路徑字串不同而dev、ino相同者在內; ino為0者不同)`, function() {
        let f = fakeFs({ real: { '/t': '/t', '/a': '/a', '/a/link': '/t', '/m1': '/m1', '/m2': '/m2', '/z1': '/z1', '/z2': '/z2' }, ids: { '/t': { dev: 1n, ino: 7n }, '/m1': { dev: 1n, ino: 9n }, '/m2': { dev: 1n, ino: 9n }, '/z1': { dev: 1n, ino: 0n }, '/z2': { dev: 1n, ino: 0n } } })
        assert.strict.strictEqual(isPathInside('/t', '/a/link/x', { ...px, fs: f }), false)
        assert.strict.strictEqual(isPathInside('/t', '/a/link/x', { ...px, fs: f, real: true }), true)
        assert.strict.strictEqual(isPathInside('/m1', '/m2/x/y', { ...px, fs: f, real: true }), true)
        assert.strict.strictEqual(isPathInside('/m1', '/m2', { ...px, fs: f, real: true }), false)
        assert.strict.strictEqual(isPathInside('/m1', '/m2', { ...px, fs: f, real: true, includeSelf: true }), true)
        assert.strict.strictEqual(isPathInside('/z1', '/z2/x', { ...px, fs: f, real: true }), false)
        assert.strict.strictEqual(isPathInside('/nope', '/m2/x', { ...px, fs: f, real: true }), false) //基準不存在: 只依字串
    })

    it(`fail-closed: realpathSync、statSync拋出不存在以外之錯誤者拋固定訊息(不帶路徑); 缺fs方法、path方法者拋錯`, function() {
        let eperm = Object.assign(new Error(`EPERM: operation not permitted, realpath '/secret'`), { code: 'EPERM' })
        let f1 = fakeFs({ real: { '/b': '/b' }, bad: { '/secret/x': eperm } })
        assert.throws(() => isPathInside('/b', '/secret/x', { ...px, fs: f1, real: true }), { message: 'invalid opt.real: must be used with paths whose real location can be read' })
        let f2 = fakeFs({ real: { '/b': '/b', '/c': '/c' }, ids: { '/c': { dev: 1n, ino: 2n } }, bad: { 'stat:/b': eperm } })
        assert.throws(() => isPathInside('/b', '/c/x', { ...px, fs: f2, real: true }), { message: 'invalid opt.real: must be used with paths whose real location can be read' })
        for (let fsBad of [{}, { statSync: () => ({}) }, { realpathSync: () => '/' }, { statSync: () => ({}), realpathSync: () => '/' }]) {
            assert.throws(() => isPathInside('/b', '/c/x', { ...px, fs: fsBad, real: true }), { message: 'invalid opt.fs: must be an object providing statSync, realpathSync, lstatSync' })
        }
        //lstatSync拋出不存在以外之錯誤者同為fail-closed
        let f3 = fakeFs({ real: { '/b': '/b' }, bad: { 'lstat:/b/x': eperm } })
        assert.throws(() => isPathInside('/b', '/b/x', { ...px, fs: f3, real: true }), { message: 'invalid opt.real: must be used with paths whose real location can be read' })
        let pNoDir = { relative: path.posix.relative, isAbsolute: path.posix.isAbsolute, sep: '/', resolve: path.posix.resolve }
        assert.throws(() => isPathInside('/b', '/c/x', { path: pNoDir, fs: f1, real: true }), { message: 'invalid opt.path: must be an object providing relative, isAbsolute, sep, resolve, dirname, basename' })
        //real為false(預設)者不需fs: 缺fs照常依字串
        assert.strict.strictEqual(isPathInside('/b', '/b/x', { ...px, fs: {} }), true)
    })

    it(`fail-closed: real: true而path缺resolve、dirname、basename任一者即拋固定訊息(逐一缺一)`, function() {
        let f1 = fakeFs({ real: { '/b': '/b' } })
        for (let k of ['resolve', 'dirname', 'basename']) {
            let pm = { ...path.posix }
            delete pm[k]
            assert.throws(() => isPathInside('/b', '/c/x', { path: pm, fs: f1, real: true }), { message: 'invalid opt.path: must be an object providing relative, isAbsolute, sep, resolve, dirname, basename' }, k)
        }
    })

    it(`real: true之身分判定: 不含本身而路徑為根者無上層, 不在內(即使根與基準皆存在)`, function() {
        let f = fakeFs({ real: { '/m1': '/m1', '/': '/' }, ids: { '/m1': { dev: 1n, ino: 9n }, '/': { dev: 1n, ino: 2n } } })
        assert.strict.strictEqual(isPathInside('/m1', '/', { ...px, fs: f, real: true }), false)
    })

    it(`real: true而兩者皆不存在: 依實際路徑字串判定, includeSelf為true者同一路徑在內, 未給者不在內`, function() {
        let f = fakeFs({})
        assert.strict.strictEqual(isPathInside('/nope', '/nope', { ...px, fs: f, real: true, includeSelf: true }), true)
        assert.strict.strictEqual(isPathInside('/nope', '/nope', { ...px, fs: f, real: true }), false)
        assert.strict.strictEqual(isPathInside('/nope', '/nope/x', { ...px, fs: f, real: true }), true)
    })

    it(`real未給(預設)者只依字串判定而不存取fs; path之方法拋錯者拋固定訊息(不改走實體位置判定)`, function() {
        let calls = []
        let rec = {
            realpathSync: (p) => {
                calls.push(`realpath ${p}`)
                return p
            },
            statSync: (p) => {
                calls.push(`stat ${p}`)
                return { dev: 1n, ino: 3n }
            },
        }
        let pThrow = {
            ...path.posix,
            relative: () => {
                throw new Error('boom')
            }
        }
        assert.throws(() => isPathInside('/b', '/b/x', { path: pThrow, fs: rec }), { message: 'invalid opt.path: must be an object whose methods do not throw' })
        assert.strict.strictEqual(isPathInside('/b', '/b/x', { ...px, fs: rec }), true)
        assert.strict.strictEqual(isPathInside('/b', '/c/x', { ...px, fs: rec, real: false }), false)
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`opt.real給了而非布林('true'、1、包裝物件)即拋錯; undefined、null視為未給(false)`, function() {
        for (let v of ['true', 1, 0, new Boolean(true), {}]) { // eslint-disable-line no-new-wrappers
            assert.throws(() => isPathInside(base(), R('j', 'sub', 'a.txt'), { real: v }), { message: 'invalid opt.real: must be a boolean' })
        }
        for (let v of [undefined, null, false]) {
            assert.strict.strictEqual(isPathInside(base(), R('j', 'sub', 'a.txt'), { real: v }), false)
        }
    })

    //以下排程第917項外審(sol、go-deepseek)之修正
    let MSG_FAIL = 'invalid opt.real: must be used with paths whose real location can be read'

    it(`real: true之posix語意: '..'由實際位置解析(連結之後之'..'為所指處之上層), 不先以字面消去; 預設(依字串)照舊字面消去`, function() {
        let f = fakeFs({
            real: { '/t': '/t', '/t/sub': '/t/sub', '/a': '/a', '/a/link': '/t/sub', '/': '/' },
            ids: { '/t': { dev: 1n, ino: 7n }, '/t/sub': { dev: 1n, ino: 9n }, '/a': { dev: 1n, ino: 8n }, '/': { dev: 1n, ino: 2n } },
        })
        //'/a/link'指向'/t/sub', '/a/link/../y'之實際位置為'/t/y': 在'/t'之內, 不在'/a'之內(字面消去所得之'/a/y'為錯誤之落點)
        assert.strict.strictEqual(isPathInside('/t', '/a/link/../y', { ...px, fs: f, real: true }), true)
        assert.strict.strictEqual(isPathInside('/a', '/a/link/../y', { ...px, fs: f, real: true }), false)
        assert.strict.strictEqual(isPathInside('/t', '/a/link/../y', { ...px }), false)
        assert.strict.strictEqual(isPathInside('/a', '/a/link/../y', { ...px }), true)
        //基準含'..'亦同
        assert.strict.strictEqual(isPathInside('/a/link/..', '/t/y', { ...px, fs: f, real: true }), true)
    })

    it(`real: true而路徑經懸空連結(項目存在而實際位置不存在)者拋固定訊息(fail-closed: 寫入會經連結落於他處, 無從判定), 不存在之一般名稱照常接回`, function() {
        let f = fakeFs({ real: { '/b': '/b' }, links: { '/b/dl': true }, ids: { '/b': { dev: 1n, ino: 3n } } })
        assert.throws(() => isPathInside('/b', '/b/dl/x.txt', { ...px, fs: f, real: true }), { message: MSG_FAIL })
        assert.throws(() => isPathInside('/b', '/b/dl', { ...px, fs: f, real: true, includeSelf: true }), { message: MSG_FAIL })
        assert.throws(() => isPathInside('/b/dl', '/b/x', { ...px, fs: f, real: true }), { message: MSG_FAIL })
        assert.strict.strictEqual(isPathInside('/b', '/b/nope/x.txt', { ...px, fs: f, real: true }), true)
        //預設(依字串)不取狀態, 不受影響
        assert.strict.strictEqual(isPathInside('/b', '/b/dl/x.txt', { ...px, fs: f }), true)
    })

    it(`real: true而路徑經懸空之連結(實體檔案系統: junction或目錄符號連結)者拋固定訊息`, function() {
        assert.throws(() => isPathInside(root, R('dl', 'x.txt'), { real: true }), { message: MSG_FAIL })
        assert.throws(() => isPathInside(root, R('dl'), { real: true }), { message: MSG_FAIL })
        assert.strict.strictEqual(isPathInside(root, R('dl', 'x.txt')), true) //預設依字串
        assert.strict.strictEqual(isPathInside(root, R('nope', 'x.txt'), { real: true }), true) //不存在之一般名稱
    })

    it(`注入之path之sep讀取拋錯(存取器)者拋固定訊息(不帶原錯誤之訊息), real與否皆同`, function() {
        //前2次讀取(入口判定isPathModule之typeof與非空)正常, 其後拋錯: 判定所用之sep之讀取須在try內
        let mkP = () => {
            let n = 0
            return {
                ...path.posix,
                get sep() {
                    n++
                    if (n > 2) {
                        throw new Error('sep boom SECRET')
                    }
                    return '/'
                },
            }
        }
        for (let real of [false, true]) {
            assert.throws(() => isPathInside('/b', '/b/x', { path: mkP(), fs: fakeFs({ real: { '/b': '/b' } }), real }), { message: 'invalid opt.path: must be an object whose methods do not throw' }, String(real))
        }
        //real: true時path之resolve、dirname、basename之讀取拋錯(存取器)者同
        let pGet = {
            ...path.posix,
            get dirname() {
                throw new Error('dirname boom SECRET')
            }
        }
        assert.throws(() => isPathInside('/b', '/b/x', { path: pGet, fs: fakeFs({ real: { '/b': '/b' } }), real: true }), { message: 'invalid opt.path: must be an object whose methods do not throw' })
    })

    it(`real: true而路徑為Windows具名管道(\\\\.\\pipe\\、\\\\?\\pipe\\)者不取其實際位置與狀態(不連上管道), 判定為不在內`, function() {
        let calls = []
        let enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        let rec = {
            realpathSync: (p) => {
                calls.push(`realpath ${p}`)
                if (p === 'C:\\b') {
                    return p
                }
                throw enoent()
            },
            statSync: (p) => {
                calls.push(`stat ${p}`)
                if (p === 'C:\\b') {
                    return { dev: 1n, ino: 3n }
                }
                throw enoent()
            },
            lstatSync: (p) => {
                calls.push(`lstat ${p}`)
                throw enoent()
            },
        }
        for (let fp of ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./pipe/x']) {
            assert.strict.strictEqual(isPathInside('C:\\b', fp, { path: path.win32, fs: rec, real: true }), false, fp)
        }
        //遠端具名管道(排程第1012項): \\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…
        for (let fp of ['\\\\srv\\pipe\\x', '\\\\?\\UNC\\srv\\pipe\\x']) {
            assert.strict.strictEqual(isPathInside('C:\\b', fp, { path: path.win32, fs: rec, real: true }), false, fp)
        }
        assert.strict.deepStrictEqual(calls.filter((c) => /pipe/i.test(c)), [])
        //'\\.\UNC\'形式: path.win32之上層'\\.\UNC\伺服器\pipe'不以分隔字元結尾(管道名稱空間之資料夾, 非管道), 只斷言不查管道本身
        assert.strict.strictEqual(isPathInside('C:\\b', '\\\\.\\UNC\\srv\\pipe\\x', { path: path.win32, fs: rec, real: true }), false)
        assert.strict.deepStrictEqual(calls.filter((c) => /pipe[\\/]+x/i.test(c)), [])
    })

    it(`real: true之posix語意: 相對路徑接於工作目錄(path.resolve('.'))之後再由實際位置解析; 工作目錄為根者不重複分隔字元`, function() {
        //recFs, 記錄realpathSync所收之路徑之fakeFs
        let recFs = (real) => {
            let calls = []
            let f = fakeFs({ real })
            return {
                calls,
                fs: {
                    lstatSync: f.lstatSync,
                    statSync: f.statSync,
                    realpathSync: (p) => {
                        calls.push(p); return f.realpathSync(p)
                    }
                }
            }
        }
        //工作目錄為'/w'(注入之path以'/w'為工作目錄)
        let pW = { ...path.posix, resolve: (...a) => path.posix.resolve('/w', ...a) }
        let r1 = recFs({ '/w': '/w' })
        assert.strict.strictEqual(isPathInside('/w', 'a/b', { path: pW, fs: r1.fs, real: true }), true)
        assert.strict.strictEqual(r1.calls.includes('/w/a/b'), true, JSON.stringify(r1.calls))
        assert.strict.strictEqual(isPathInside('/x', 'a/b', { path: pW, fs: recFs({ '/w': '/w', '/x': '/x' }).fs, real: true }), false)
        //工作目錄為根'/'
        let pR = { ...path.posix, resolve: (...a) => path.posix.resolve('/', ...a) }
        let r2 = recFs({ '/a': '/a' })
        assert.strict.strictEqual(isPathInside('/a', 'a/b', { path: pR, fs: r2.fs, real: true }), true)
        assert.strict.strictEqual(r2.calls.includes('/a/b'), true, JSON.stringify(r2.calls))
        assert.strict.strictEqual(r2.calls.some((p) => p.startsWith('//')), false, JSON.stringify(r2.calls))
    })

    it(`注入之path之sep只在第3次讀取拋錯(其前後皆為合法值)者亦拋固定訊息: 判定所用之sep不得退回初值而改依posix語意`, function() {
        //前2次讀取(入口判定isPathModule)與第4次以後皆為'\\', 只有判定所用之第3次拋錯
        let mkW = () => {
            let n = 0
            return {
                ...path.win32,
                get sep() {
                    n++
                    if (n === 3) {
                        throw new Error('sep boom SECRET')
                    }
                    return '\\'
                },
            }
        }
        for (let real of [false, true]) {
            assert.throws(() => isPathInside('\\\\?\\C:\\b', 'C:\\b\\x', { path: mkW(), fs: fakeFs({}), real }), { message: 'invalid opt.path: must be an object whose methods do not throw' }, String(real))
        }
    })

})
