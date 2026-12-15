import assert from 'assert'
import isFileName from '../src/isFileName.mjs'


//規格: isFileName之JSDoc(基本規則、Windows規則、win32Strict); 規則帳本R-FS-NAME-01
describe(`isFileName`, function() {

    it(`長名稱(大量空格後接其他字元)之裝置名判定為線性時間`, function() {
        this.timeout(20000) //平方時間之寫法(/ +$/)於此長度需數分鐘
        let opt = { platform: 'win32', win32Strict: true }
        assert.strict.strictEqual(isFileName(' '.repeat(600000) + 'a', opt), true)
        assert.strict.strictEqual(isFileName('con' + ' '.repeat(600000) + '.x', opt), false)
        assert.strict.strictEqual(isFileName('con' + ' '.repeat(600000) + 'a', opt), true)
    })

    //基本規則(各平台皆同): 字串化後非空、非'.'與'..'、不含'/'、反斜線、NUL
    let basic = [
        ['abc.txt', true],
        ['a', true],
        ['..a', true], //以'..'起首之一般名稱可用
        ['...', true],
        ['a..', true],
        ['.hidden', true],
        [' ', true], //只有空白者非空(Windows之尾端空白另由win32Strict判)
        ['中文名稱.json', true],
        ['', false],
        ['.', false],
        ['..', false],
        ['../x', false],
        ['..\\x', false],
        ['a/b', false],
        ['/a', false],
        ['a/', false],
        ['a\\b', false],
        ['\\', false],
        ['a\u{0}b', false],
        ['\u{0}', false],
    ]
    for (let platform of ['linux', 'darwin', 'win32']) {
        for (let [v, exp] of basic) {
            it(`basic rule: ${JSON.stringify(v)} on ${platform} should be ${exp}`, function() {
                assert.strict.strictEqual(isFileName(v, { platform }), exp)
            })
        }
    }

    //基本規則: 含孤立之代理碼元者拒(寫成檔名時會被改寫為U+FFFD, 實際建立另一名稱); 成對者與U+FFFD本身可用
    it(`basic rule: names containing a lone surrogate are rejected on every platform; paired ones and U+FFFD are accepted`, function() {
        let H = String.fromCharCode(0xd800)
        let L = String.fromCharCode(0xdc00)
        for (let platform of ['linux', 'darwin', 'win32']) {
            for (let v of [H, L, `a${H}`, `${L}a`, `a${H}b.txt`, `a${L}b.txt`, `${L}${H}`, `${H}${H}${L}`, `${String.fromCharCode(0xdbff)}x`, `x${String.fromCharCode(0xdfff)}`]) {
                assert.strict.deepStrictEqual([platform, JSON.stringify(v), isFileName(v, { platform })], [platform, JSON.stringify(v), false])
            }
            for (let v of [`${H}${L}`, 'a\u{1F600}.txt', '\u{10FFFF}', 'a\u{fffd}b', '\u{d7ff}\u{e000}']) {
                assert.strict.deepStrictEqual([platform, v, isFileName(v, { platform })], [platform, v, true])
            }
        }
    })

    //字串化: 字串原樣, 有限數字與bigint字串化, 其餘型別false
    let types = [
        [123, true],
        [0, true],
        [-1.5, true],
        [10n, true],
        [NaN, false],
        [Infinity, false],
        [null, false],
        [undefined, false],
        [true, false],
        [{}, false],
        [[], false],
        [['a'], false],
        [new String('a'), false], // eslint-disable-line no-new-wrappers
        [Symbol('a'), false],
        [() => 'a', false],
    ]
    for (let [i, [v, exp]] of types.entries()) {
        it(`stringify rule: case ${i} (${typeof v}) should be ${exp}`, function() {
            assert.strict.strictEqual(isFileName(v, { platform: 'linux' }), exp)
            assert.strict.strictEqual(isFileName(v, { platform: 'win32' }), exp)
        })
    }

    //Windows規則: 另拒冒號與 < > " | ? * 、控制字元0x01~0x1F; posix不拒
    let winChars = [':', '<', '>', '"', '|', '?', '*', '\u{1}', '\u{9}', '\u{A}', '\u{D}', '\u{1F}']
    for (let c of winChars) {
        let name = `a${c}b`
        it(`win32 rule: name containing code ${c.codePointAt(0)} should be false on win32 and true on linux`, function() {
            assert.strict.strictEqual(isFileName(name, { platform: 'win32' }), false)
            assert.strict.strictEqual(isFileName(name, { platform: 'linux' }), true)
            assert.strict.strictEqual(isFileName(c, { platform: 'win32' }), false) //單一字元亦拒
        })
    }
    it(`win32 rule: DEL(0x7F) and code 0x20 are allowed (not Windows forbidden characters)`, function() {
        assert.strict.strictEqual(isFileName('a\u{7F}b', { platform: 'win32' }), true)
        assert.strict.strictEqual(isFileName('a b', { platform: 'win32' }), true)
    })
    it(`win32 rule: NTFS stream forms are rejected on win32 (colon)`, function() {
        for (let v of ['a:b', 'x.json:s', 'keep::$INDEX_ALLOCATION', 'C:', ':']) {
            assert.strict.strictEqual(isFileName(v, { platform: 'win32' }), false, v)
        }
    })

    //win32Strict: Windows規則下另拒尾端點或空白與保留裝置名; 預設不拒; posix不受影響
    let strictCases = [
        ['a.', false],
        ['a ', false],
        ['a. ', false],
        ['CON', false],
        ['con', false],
        ['Con.txt', false],
        ['nul.txt', false],
        ['NUL.tar.gz', false],
        ['CON .x', false],
        ['PRN', false],
        ['AUX', false],
        ['CONIN$', false],
        ['conout$', false],
        ['COM0', false],
        ['COM1', false],
        ['com9.log', false],
        ['LPT1', false],
        ['lpt0', false],
        ['COM\u{B9}', false],
        ['LPT\u{B2}', false],
        ['COM\u{B3}.txt', false],
        ['COM10', true],
        ['LPT', true],
        ['CONX', true],
        ['xCON', true],
        ['NULL', true],
        ['nul_', true],
        ['a.b', true],
        ['.a', true],
    ]
    for (let [v, exp] of strictCases) {
        it(`win32Strict: ${JSON.stringify(v)} should be ${exp} with win32Strict, and true by default and on linux`, function() {
            assert.strict.strictEqual(isFileName(v, { platform: 'win32', win32Strict: true }), exp)
            assert.strict.strictEqual(isFileName(v, { platform: 'win32' }), true)
            assert.strict.strictEqual(isFileName(v, { platform: 'linux', win32Strict: true }), true)
        })
    }
    it(`win32Strict: only true enables it (1, 'true', {} are not)`, function() {
        for (let s of [1, 'true', {}, 'yes']) {
            assert.strict.strictEqual(isFileName('CON', { platform: 'win32', win32Strict: s }), true)
        }
    })

    //平台注入: 恰為'win32'套用Windows規則; 其他字串只基本規則; 未給或非字串依process.platform
    it(`platform: non-win32 strings apply only the basic rule`, function() {
        for (let p of ['linux', 'darwin', 'freebsd', 'WIN32', 'win']) {
            assert.strict.strictEqual(isFileName('a:b', { platform: p }), true, p)
        }
    })
    it(`platform: missing or non-string platform follows process.platform`, function() {
        let exp = process.platform !== 'win32'
        assert.strict.strictEqual(isFileName('a:b'), exp)
        assert.strict.strictEqual(isFileName('a:b', {}), exp)
        assert.strict.strictEqual(isFileName('a:b', { platform: 1 }), exp)
        assert.strict.strictEqual(isFileName('a:b', null), exp)
    })
    it(`platform: an unreadable opt is treated as not given (does not throw)`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let exp = process.platform !== 'win32'
        assert.strict.strictEqual(isFileName('a:b', proxy), exp)
        let bad = {
            get platform() {
                throw new Error('boom')
            },
        }
        assert.strict.strictEqual(isFileName('a:b', bad), exp)
    })

})
