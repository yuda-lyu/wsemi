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
        ['C:\\x', '\\\\?\\C:\\x\\y', false],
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
