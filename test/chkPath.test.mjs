import assert from 'assert'
import path from 'path'
import chkPath from '../src/chkPath.mjs'
import chkFsPath from '../src/_chkFsPath.mjs'
import isFileName from '../src/isFileName.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'


//第774項(排程第770項②; ws774審計報告§3.2): 路徑參數與路徑之一段之單一判定 chkPath(v, name, opt)
//  需求(斷言註解以此編號對應):
//  C1 基本: 非空字串且不含NUL(同fs系之_chkFsPath, R-FS-INVALID-PATH-01); 有效回'', 無效回V19說明字串, 不含輸入值
//  C2 opt.segment === true: 另須isFileName(v, { platform: 'win32', win32Strict: true }), 固定Windows嚴格規則, 各平台同結果; 否則回單段之訊息
//  C3 永不拋錯: v、name、opt為任意值(含已撤銷之Proxy); name經淨化, 非字串或空字串用'value'
//  C4 opt依V4: 須為一般物件, 只讀自有之segment, 須恰為true; 非一般物件或不可讀視為未給; opt.debug為true時segment非布林另警告


let MSG_SEG = (nm) => `invalid ${nm}: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)`
let MSG_STR = (nm) => `invalid ${nm}: must be a non-empty string`
let MSG_NUL = (nm) => `invalid ${nm}: must not contain a NUL character`
let SECRET = 'SECRET-path-774'


describe(`chkPath`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    describe(`C1 基本`, function() {

        //有效之路徑回''(相對、絕對、UNC、'.'、'..'、含分隔字元、中文、含空白、磁碟機相對)
        for (let v of ['./data', 'data', 'C:\\x\\y', '/abs/x', '\\\\srv\\share\\x', '.', '..', 'a/b', '資料/檔案.json', ' a ', 'C:']) {
            it(`有效之路徑 ${JSON.stringify(v)} → ''`, function() {
                assert.ok(chkPath(v, 'fp') === '', JSON.stringify(v))
            })
        }

        //非字串(含數字、bigint、包裝字串、陣列、物件、函數、Symbol、布林)、undefined、null、空字串
        let nonStr = [['undefined', undefined], ['null', null], [`''`, ''], ['0', 0], ['5', 5], ['5n', 5n], ['true', true], ['new String', new String('a')], ['array', ['a']], ['object', { a: 1 }], ['function', () => 'a'], ['Symbol', Symbol('s')]] // eslint-disable-line no-new-wrappers
        for (let [lb, v] of nonStr) {
            it(`${lb} → 'invalid <name>: must be a non-empty string'`, function() {
                assert.ok(chkPath(v, 'fp') === MSG_STR('fp'), lb)
            })
        }

        it(`含NUL: 'invalid <name>: must not contain a NUL character'(開頭、中間、結尾)`, function() {
            for (let v of ['\0', 'a\0b', '\0a', 'a\0']) {
                assert.ok(chkPath(v, 'fp') === MSG_NUL('fp'), 'NUL')
            }
        })

        it(`與fs系之路徑檢查(_chkFsPath)同一判定: 未給segment時各值之結果恰為chkFsPath之結果(null轉為'')`, function() {
            let vs = [undefined, null, '', 'a', 'a\0', 5, {}, [], '..', 'C:\\', ...hostileValues().map((h) => h.value)]
            for (let i = 0; i < vs.length; i++) {
                let want = chkFsPath(vs[i], 'fp')
                assert.ok(chkPath(vs[i], 'fp') === (want === null ? '' : want), `index ${i}`)
            }
        })

        it(`訊息不含輸入值`, function() {
            assert.ok(!chkPath(`${SECRET}\0`, 'fp').includes(SECRET) && !chkPath(`${SECRET}/x`, 'fp', { segment: true }).includes(SECRET), 'no value echoed')
        })

        it(`回傳恆為字串`, function() {
            for (let v of ['a', '', 'a/b']) {
                assert.ok(typeof chkPath(v, 'fp', { segment: true }) === 'string', 'string')
            }
        })

    })

    describe(`C2 opt.segment === true`, function() {

        //單一段之名稱回''(一般名、含點、以'..'起首之一般名、含中文、含空白於中間、數字字串、近似保留名者)
        for (let v of ['BTCUSDT', 'a.b', 'a.tar.gz', '..a', '資料', 'a b', '123', '_CON', 'CONx', 'nul_a', 'COM10', 'LPT']) {
            it(`單一段 ${JSON.stringify(v)} → ''`, function() {
                assert.ok(chkPath(v, 'name', { segment: true }) === '', JSON.stringify(v))
            })
        }

        //含分隔字元、'.'、'..'、冒號(含磁碟機代號)、<>"|?*、控制字元、尾端點或空白、保留裝置名(大小寫不分、含副檔名、上標數字)
        let bad = [
            'a/b', 'a\\b', '/a', 'a/', '\\a', '.', '..', 'a:b', 'C:', 'D:x',
            'a<b', 'a>b', 'a"b', 'a|b', 'a?b', 'a*b', 'a\u0001b', 'a\u001fb', '\tA',
            'a.', 'a ', '...', 'a. ',
            'CON', 'con', 'PRN', 'aux', 'NUL', 'nul.txt', 'CON .x', 'COM1', 'com9', 'LPT1', 'lpt\u00b9', 'COM\u00b2.log', 'CONIN$', 'conout$', 'aux.tar.gz',
        ]
        for (let v of bad) {
            it(`非單一段 ${JSON.stringify(v)} → 單段之訊息`, function() {
                assert.ok(chkPath(v, 'name', { segment: true }) === MSG_SEG('name'), JSON.stringify(v))
            })
        }

        it(`含孤立之代理碼元 → 單段之訊息(寫成檔名時會被改寫為U+FFFD); 成對者通過; 未給segment者不查`, function() {
            let lone = `a${String.fromCharCode(0xd800)}b`
            assert.ok(chkPath(lone, 'name', { segment: true }) === MSG_SEG('name'), 'lone')
            assert.ok(chkPath('a\u{1F600}b', 'name', { segment: true }) === '', 'paired')
            assert.ok(chkPath(lone, 'name') === '', 'no segment')
        })

        it(`基本檢查在前: 非字串、空字串、含NUL者回基本之訊息(數字雖為isFileName所收, 仍回非空字串之訊息)`, function() {
            assert.strict.deepStrictEqual([
                chkPath('', 'name', { segment: true }),
                chkPath(5, 'name', { segment: true }),
                chkPath(5n, 'name', { segment: true }),
                chkPath('a\0', 'name', { segment: true }),
            ], [MSG_STR('name'), MSG_STR('name'), MSG_STR('name'), MSG_NUL('name')])
        })

        it(`與isFileName(v, { platform: 'win32', win32Strict: true })同一判定(字串且不含NUL者)`, function() {
            let vs = ['a', 'a/b', 'a:b', 'nul', 'a.', '..', '.a', 'a\u007fb', 'a\u0085b', 'COM0', 'x'.repeat(300)]
            for (let v of vs) {
                assert.ok((chkPath(v, 'n', { segment: true }) === '') === isFileName(v, { platform: 'win32', win32Strict: true }), JSON.stringify(v).slice(0, 20))
            }
        })

        it(`控制字元指0x00~0x1F(同Windows檔名規則): 0x1F拒, DEL(0x7F)與C1(0x85)通過`, function() {
            let c1f = 'a' + String.fromCharCode(0x1f)
            let del = 'a' + String.fromCharCode(0x7f)
            let c85 = 'a' + String.fromCharCode(0x85)
            assert.strict.deepStrictEqual([chkPath(c1f, 'n', { segment: true }), chkPath(del, 'n', { segment: true }), chkPath(c85, 'n', { segment: true })], [MSG_SEG('n'), '', ''])
        })

        it(`固定Windows嚴格規則, 不依執行環境: process.platform改為'linux'時結果相同`, function() {
            let d = Object.getOwnPropertyDescriptor(process, 'platform')
            let r = null
            Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
            try {
                r = ['a:b', 'nul', 'a.', 'a\\b', 'ok'].map((v) => chkPath(v, 'n', { segment: true }))
            }
            finally {
                Object.defineProperty(process, 'platform', d)
            }
            assert.strict.deepStrictEqual(r, [MSG_SEG('n'), MSG_SEG('n'), MSG_SEG('n'), MSG_SEG('n'), ''])
        })

        it(`未給segment或非true時不檢查單段(含分隔字元之路徑有效)`, function() {
            for (let o of [undefined, null, {}, { segment: false }, { segment: 'true' }, { segment: 1 }, { segment: new Boolean(true) }]) { // eslint-disable-line no-new-wrappers
                assert.ok(chkPath('a/b', 'fp', o) === '', 'segment not true')
            }
        })

    })

    describe(`C3 永不拋錯與名稱`, function() {

        it(`name非字串或空字串用'value'; 控制字元、零寬與方向控制字元換成?; 至多64字元`, function() {
            assert.strict.deepStrictEqual([
                chkPath('', undefined),
                chkPath('', ''),
                chkPath('', 5),
                chkPath('', revoked({})),
                chkPath('', 'a\u{0}b\u{202e}c\u{200b}d'),
                chkPath('', 'x'.repeat(100)),
            ], [MSG_STR('value'), MSG_STR('value'), MSG_STR('value'), MSG_STR('value'), MSG_STR('a?b?c?d'), MSG_STR('x'.repeat(64))])
        })

        it(`v、name、opt為惡意值時不拋錯且回字串`, function() {
            for (let h of hostileValues()) {
                for (let args of [[h.value, 'fp'], ['a', h.value], ['a/b', 'fp', h.value], [h.value, h.value, h.value]]) {
                    let r = null
                    assert.doesNotThrow(() => {
                        r = chkPath(...args)
                    }, h.name)
                    assert.ok(typeof r === 'string', h.name)
                }
            }
        })

    })

    describe(`C4 opt依V4`, function() {

        it(`opt非一般物件(函數、陣列、類別實例)或不可讀: segment視為未給(含分隔字元之路徑有效)`, function() {
            class C {
                constructor() {
                    this.segment = true
                }
            }
            for (let o of [Object.assign(() => {}, { segment: true }), Object.assign([], { segment: true }), new C(), revoked({}), withGetter({}, 'segment')]) {
                assert.ok(chkPath('a/b', 'fp', o) === '', 'segment not read')
            }
        })

        it(`繼承之segment不讀(只讀自有屬性)`, function() {
            Object.prototype.segment = true // eslint-disable-line no-extend-native
            let r
            try {
                r = chkPath('a/b', 'fp', {})
            }
            finally {
                delete Object.prototype.segment
            }
            assert.strict.deepStrictEqual(r, '')
        })

        it(`opt.debug為true且segment非布林: 警告'[wsemi chkPath] invalid opt.segment: must be a boolean, using default false'(不含值)`, function() {
            let got = []
            chkPath('a/b', 'fp', { debug: true, funLog: (m) => got.push(m), segment: SECRET })
            assert.strict.deepStrictEqual(got, ['[wsemi chkPath] invalid opt.segment: must be a boolean, using default false'])
        })

        it(`opt.debug為true且nonBlank、file非布林: 同樣警告'must be a boolean, using default false'(mutcheck補案: 三個旗標之預設值描述一致)`, function() {
            for (let k of ['segment', 'nonBlank', 'file']) {
                let got = []
                chkPath('a/b', 'fp', { debug: true, funLog: (m) => got.push(m), [k]: SECRET })
                assert.strict.deepStrictEqual(got, [`[wsemi chkPath] invalid opt.${k}: must be a boolean, using default false`], k)
            }
        })

    })

})


describe(`chkPath opt.nonBlank (排程第895項B6、第876項)`, function() {

    let MSG = 'invalid p: must be a non-blank string'
    let blanks = [' ', '   ', '\t', '\n', ' \r\n ', ' ', '　　', '﻿']

    //預設收純空白(行為不變)
    it(`should accept blank strings by default`, function() {
        for (let v of blanks) {
            assert.strict.deepStrictEqual(chkPath(v, 'p'), '')
            assert.strict.deepStrictEqual(chkPath(v, 'p', { nonBlank: false }), '')
        }
        for (let o of [{ nonBlank: 'true' }, { nonBlank: 1 }, Object.create({ nonBlank: true }), 'x']) {
            assert.strict.deepStrictEqual(chkPath('   ', 'p', o), '')
        }
    })

    it(`should reject blank strings when nonBlank is true`, function() {
        for (let v of blanks) {
            assert.strict.deepStrictEqual(chkPath(v, 'p', { nonBlank: true }), MSG, JSON.stringify(v))
        }
        assert.strict.deepStrictEqual(chkPath(' a ', 'p', { nonBlank: true }), '')
        assert.strict.deepStrictEqual(chkPath('.', 'p', { nonBlank: true }), '')
        assert.strict.deepStrictEqual(chkPath('', 'p', { nonBlank: true }), 'invalid p: must be a non-empty string')
        assert.strict.deepStrictEqual(chkPath('  \0', 'p', { nonBlank: true }), 'invalid p: must not contain a NUL character')
        assert.strict.deepStrictEqual(chkPath('   ', 'p', { nonBlank: true, segment: true }), MSG)
        assert.strict.deepStrictEqual(chkPath(null, 'p', { nonBlank: true }), 'invalid p: must be a non-empty string')
    })

    //逐段判定: 任一段(長度大於0)為純空白即拒
    let MSG_SEG = 'invalid p: must not contain a blank path segment'
    let blankSegs = [
        './  ', '.\\\t', 'a/ /b', 'a\\ \\b', 'a/ ', ' /a', '/ /a', 'a/\u{3000}/b', 'C:/\u{3000}/x', 'C:\\x\\\u{a0}',
        'C:  ', 'C: /a', 'c:\t\\a', '\\\\srv\\share\\ ', '\\\\srv\\ \\a', '\\\\?\\C:\\ \\a', 'a\\b/ \\c', '../ /a', 'a//  //b',
    ]
    let okSegs = [
        'a//b', '/a', '\\a', 'a/', 'a\\', '\\\\srv\\share', '\\\\srv\\share\\a.txt', '//srv/share', 'C:\\', 'C:/', 'C:', 'C:a', 'C:\\a', '/', './', '../a',
        ' a', 'a ', 'a /b', ' a/b', 'a/ b', 'C: a', 'C:\\a b\\c', '\u{3000}a/b', '.', '..',
    ]

    it(`should reject a path with a blank segment when nonBlank is true, and accept it otherwise`, function() {
        for (let v of blankSegs) {
            assert.strict.deepStrictEqual([v, chkPath(v, 'p', { nonBlank: true })], [v, MSG_SEG])
            for (let o of [undefined, {}, { nonBlank: false }, { nonBlank: 'true' }, { nonBlank: 1 }, { nonBlank: null }]) {
                assert.strict.deepStrictEqual([v, chkPath(v, 'p', o)], [v, ''])
            }
        }
    })

    it(`should accept empty segments and segments with leading or trailing spaces when nonBlank is true`, function() {
        for (let v of okSegs) {
            assert.strict.deepStrictEqual([v, chkPath(v, 'p', { nonBlank: true })], [v, ''])
        }
    })

    it(`order: the whole blank string first, then the blank segment, then segment and file`, function() {
        assert.strict.deepStrictEqual(chkPath('  ', 'p', { nonBlank: true, segment: true, file: true }), MSG)
        assert.strict.deepStrictEqual(chkPath('a/ /b/', 'p', { nonBlank: true, segment: true, file: true }), MSG_SEG)
        assert.strict.deepStrictEqual(chkPath('a/ /b/', 'p', { nonBlank: true, file: true }), MSG_SEG)
        assert.strict.deepStrictEqual(chkPath('a/ /b\0', 'p', { nonBlank: true }), 'invalid p: must not contain a NUL character')
        assert.strict.deepStrictEqual(chkPath('a/b/', 'p', { nonBlank: true, file: true }), 'invalid p: must be a file path')
    })

})


describe(`chkPath opt.file (排程第917項第6項, dp916回饋#11)`, function() {

    //規則(R-CHKPATH-01, sgud/rule/rulebook_judge_kind.md): opt.file為true時須為可寫入之檔案路徑, 與寫入類fs函數之入口拒收同一判定(R-FS-PROTECTED-01之isProtectedFilePath)加最末段為單一檔名(isFileName之Windows嚴格規則); 只依字面
    let MSG = 'invalid fp: must be a file path'
    let accept = [
        'C:\\x\\a.txt', 'a.txt', './a.txt', '..\\a.txt', 'x/y/a.txt', '/abs/a.txt', 'C:a.txt', '.hidden', 'a.b.c',
        '\\\\?\\C:\\x\\a.txt', '\\\\.\\C:\\x\\a.txt', '\\\\srv\\share\\a.txt', '\\\\?\\UNC\\srv\\share\\a.txt', 'C:/x/a.txt', '\\x\\a.txt', //\\.\<磁碟>:比照\\?\依內層判定(第1342項③)
    ]
    let reject = [
        //尾端分隔字元
        'C:\\x\\', 'x/', 'x\\', '/abs/dir/',
        //最末段為'.'、'..'
        '.', '..', 'x/.', 'x\\..', 'C:\\x\\.',
        //根
        '\\', '/', 'C:', 'C:\\', 'C:/', 'C:.', 'C:..', '\\\\srv\\share', '\\\\srv\\share\\', '//srv/share', '\\\\srv',
        //\\?\UNC\之伺服器與分享根(去除前綴後同UNC根判定)
        '\\\\?\\UNC\\srv\\share', '\\\\?\\UNC\\srv', '//?/UNC/srv/share',
        //裝置命名空間、具名管道、\\?\其他形式
        '\\\\.\\C:\\', '\\\\.\\C:\\..\\NUL', '\\\\?\\C:\\..\\C:\\x\\a.txt', '\\\\.\\pipe\\x', '//./pipe/x', '\\\\?\\GLOBALROOT\\Device\\x\\a.txt', '\\\\?\\Volume{01234567-89ab-cdef-0123-456789abcdef}\\a.txt', '\\\\srv\\pipe\\x',
        //最末段非單一檔名: 保留裝置名、尾端點或空白、<>:"|?*、控制字元
        'x\\nul', 'x\\con.txt', 'NUL', 'com1', 'x\\a.txt.', 'x\\a.txt ', 'x\\a<b', 'x\\a:b', 'C:\\x\\a:stream', 'x\\a|b', 'x\\a?b', 'x\\a*b', 'x\\a"b', 'x\\a\x01b',
        //磁碟相對而其後為保留裝置名(去除'X:'後判定)
        'C:con', 'c:NUL.txt',
    ]
    //孤立之代理碼元: 任一段, 各平台(R-FS-WINNAME-01規則8, 與寫檔函數之入口同一判定與訊息)
    let MSG_HALF = 'invalid fp: must not contain a lone surrogate'
    let halves = [0xd800, 0xdc00].flatMap((c) => [`x\\a${String.fromCharCode(c)}.txt`, `x${String.fromCharCode(c)}/a.txt`, `x${String.fromCharCode(c)}?/a:b`])

    it(`should accept writable file paths`, function() {
        for (let v of accept) {
            assert.strict.deepStrictEqual(chkPath(v, 'fp', { file: true }), '', v)
        }
    })

    it(`should reject paths that are not writable file paths with a fixed message (no value)`, function() {
        for (let v of reject) {
            assert.strict.deepStrictEqual(chkPath(v, 'fp', { file: true }), MSG, JSON.stringify(v))
        }
        for (let v of halves) {
            for (let platform of ['win32', 'linux', undefined]) {
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { file: true, platform }), MSG_HALF, JSON.stringify(v))
            }
            assert.strict.deepStrictEqual(chkPath(`${v}/`, 'fp', { file: true }), MSG, JSON.stringify(v)) //受保護路徑先行拒收
        }
        assert.strict.deepStrictEqual(chkPath(`x/a${String.fromCodePoint(0x1f600)}.txt`, 'fp', { file: true }), '') //成對者可
    })

    it(`default (no opt.file, false, non-boolean) keeps the current behaviour: all of the above are accepted`, function() {
        for (let v of [...accept, ...reject, ...halves]) {
            assert.strict.deepStrictEqual(chkPath(v, 'fp'), '', v)
            assert.strict.deepStrictEqual(chkPath(v, 'fp', { file: false }), '', v)
            for (let o of [{ file: 'true' }, { file: 1 }, { file: new Boolean(true) }, Object.create({ file: true }), 'x']) { // eslint-disable-line no-new-wrappers
                assert.strict.deepStrictEqual(chkPath(v, 'fp', o), '', v)
            }
        }
    })

    it(`order: basic checks, nonBlank and segment come first`, function() {
        assert.strict.deepStrictEqual(chkPath('', 'fp', { file: true }), 'invalid fp: must be a non-empty string')
        assert.strict.deepStrictEqual(chkPath('a\0b', 'fp', { file: true }), 'invalid fp: must not contain a NUL character')
        assert.strict.deepStrictEqual(chkPath('   ', 'fp', { file: true, nonBlank: true }), 'invalid fp: must be a non-blank string')
        assert.ok(chkPath('x\\', 'fp', { file: true, segment: true }).startsWith('invalid fp: must be a single file or folder name'))
        assert.strict.deepStrictEqual(chkPath('nul', 'fp', { file: true, segment: false }), MSG)
        assert.strict.deepStrictEqual(chkPath('a.txt', 'fp', { file: true, segment: true }), '')
    })

    it(`overlapping namespace prefixes (\\\\?\\UNC\\?\\… repeated) are rejected with the fixed message without recursing into a stack overflow (排程第917項外審)`, function() {
        this.timeout(60000)
        let v = '\\\\?\\' + 'UNC\\?\\'.repeat(30000) + 'x\\a.txt'
        assert.strict.deepStrictEqual(chkPath(v, 'fp', { file: true }), MSG)
        assert.strict.deepStrictEqual(chkPath('\\\\?\\UNC\\?\\x\\a.txt', 'fp', { file: true }), MSG)
        assert.strict.deepStrictEqual(chkPath('\\\\?\\UNC\\.\\x\\a.txt', 'fp', { file: true }), MSG)
        assert.strict.deepStrictEqual(chkPath('//?/unc/?/x/a.txt', 'fp', { file: true }), MSG)
        //一般之\\?\UNC\路徑照常
        assert.strict.deepStrictEqual(chkPath('\\\\?\\UNC\\srv\\share\\a.txt', 'fp', { file: true }), '')
    })

    //第1627項: opt.winName, 判定恰同寫檔函數之拒收(R-FS-WINNAME-01); 與寫檔函數之對拍見test/fsWinName.test.mjs
    describe(`opt.winName, opt.platform`, function() {

        let MSGW = 'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'

        it(`refuses a name that ends with a dot or a space and a reserved name without an extension, in any segment; 'nul.txt' is accepted; without winName nothing changes`, function() {
            for (let v of ['a./b.txt', 'a /b.txt', 'nul/b.txt', 'CON', 'd\\aux', 'x/a.', ' ', 'C:\\w\\com1\\x', '\\\\srv\\share\\nul\\x', 'a.:s']) {
                assert.strict.deepStrictEqual([chkPath(v, 'fp', { winName: true, platform: 'win32' }), chkPath(v, 'fp', { platform: 'win32' })], [MSGW, ''], v)
            }
            for (let v of ['nul.txt', 'a/b.txt', 'con.d/x', '.', '..', 'a./../b', 'C:', '\\\\.\\pipe\\a.']) {
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'win32' }), '', v)
            }
        })

        it(`platform: only 'win32' has such names; not given or not a string means the running platform; without a process it is not Windows`, function() {
            for (let p of ['linux', 'darwin', '', 'WIN32', 'windows']) {
                assert.strict.deepStrictEqual(chkPath('nul/b', 'fp', { winName: true, platform: p }), '', p)
            }
            let exp = process.platform === 'win32' ? MSGW : ''
            for (let p of [undefined, null, 5, {}, true]) {
                assert.strict.deepStrictEqual(chkPath('nul/b', 'fp', { winName: true, platform: p }), exp, String(p))
            }
            let d = Object.getOwnPropertyDescriptor(globalThis, 'process')
            let r = []
            let real = process.platform
            try {
                for (let v of [undefined, { platform: 'win32' }, { platform: 'linux' }]) {
                    Object.defineProperty(globalThis, 'process', { value: v, configurable: true, writable: true })
                    r.push(chkPath('nul/b', 'fp', { winName: true }))
                }
            }
            finally {
                Object.defineProperty(globalThis, 'process', d)
            }
            assert.strict.deepStrictEqual([r, process.platform], [['', MSGW, ''], real])
        })

        it(`winName takes effect only when it is exactly true; a non-boolean warns with fixed words when debug is true`, function() {
            for (let v of [false, undefined, null, 'true', 1, {}]) {
                assert.strict.deepStrictEqual(chkPath('nul/b', 'fp', { winName: v, platform: 'win32' }), '')
            }
            let logs = []
            let funLog = (msg) => logs.push(msg)
            chkPath('nul/b', 'fp', { winName: 'SECRET-VALUE', platform: 5, debug: true, funLog })
            assert.strict.deepStrictEqual(logs, ['[wsemi chkPath] invalid opt.winName: must be a boolean, using default false', '[wsemi chkPath] invalid opt.platform: must be a string, using default the current platform'])
        })

        it(`is judged after the other options, and an invalid path keeps its own message`, function() {
            let o = { winName: true, platform: 'win32' }
            assert.strict.deepStrictEqual(chkPath('', 'fp', o), 'invalid fp: must be a non-empty string')
            assert.strict.deepStrictEqual(chkPath('a\0', 'fp', o), 'invalid fp: must not contain a NUL character')
            assert.strict.deepStrictEqual(chkPath('nul/x/', 'fp', { ...o, file: true }), MSG)
            assert.strict.deepStrictEqual(chkPath('nul/x', 'fp', { ...o, file: true }), MSGW)
            assert.strict.deepStrictEqual(chkPath('nul/x', 'fp', { ...o, nonBlank: true }), MSGW)
            assert.strict.deepStrictEqual(chkPath('x/ /y', 'fp', { ...o, nonBlank: true }), 'invalid fp: must not contain a blank path segment')
            assert.ok(chkPath('a.', 'fp', { ...o, segment: true }).startsWith('invalid fp: must be a single file or folder name'))
            assert.strict.deepStrictEqual(chkPath('nul', 'a\nb', o), MSGW.replace('fp', 'a?b'))
        })
    })

    //規格(使用端回報; R-FS-PROTECTED-01之對外判定): opt.file或opt.winName為true而為Windows語意時, 上層各段含<>:"|?*或控制字元者亦拒收(寫入時必得ENOENT); 其他平台不因此拒收
    describe(`parent folder names on Windows`, function() {

        let MSGP = 'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'
        let MSGL = 'invalid fp: must not contain a name with control characters or <>:"|?*'
        let bads = ['a?b/c.txt', 'x/a*b/c.txt', 'a|b\\c.txt', 'a<b/c.txt', 'a>b/c.txt', 'a"b/c.txt', 'x/a:b/c.txt', 'C:\\a?b\\c.txt', 'C:/x/C:/c.txt', '\\\\srv\\share\\a?b\\c.txt', '\\\\?\\C:\\a?b\\c.txt', '\\\\.\\C:\\a?b\\c.txt', 'a\u0001b/c.txt', 'a\u001fb/c.txt', 'a?b/x/c.txt', './a?b/c.txt', '../a?b/c.txt', 'a?b//c.txt']
        let goods = ['a/b/c.txt', 'a?b/../c.txt', 'x/a?b/../../c.txt', 'C:\\x\\c.txt', 'C:x\\c.txt', 'C:c.txt', '\\\\srv\\share\\c.txt', '\\\\?\\C:\\x\\c.txt', '\\\\.\\C:\\x\\c.txt', '\\\\?\\UNC\\srv\\share\\x\\c.txt', 'a\u007fb/c.txt', 'a\uff1fb/c.txt', 'con.txt/c.txt']

        it(`refuses them with opt.file or opt.winName on Windows, and only there`, function() {
            for (let v of bads) {
                for (let o of [{ file: true }, { winName: true }, { file: true, winName: true, nonBlank: true }]) {
                    assert.strict.deepStrictEqual(chkPath(v, 'fp', { ...o, platform: 'win32' }), MSGP, JSON.stringify([v, o]))
                    assert.strict.deepStrictEqual(chkPath(v, 'fp', { ...o, platform: 'linux' }), '', JSON.stringify([v, o]))
                    assert.strict.deepStrictEqual(chkPath(v, 'fp', { ...o, platform: 'darwin' }), '', JSON.stringify([v, o]))
                    //未給platform者依執行平台
                    assert.strict.deepStrictEqual(chkPath(v, 'fp', o), process.platform === 'win32' ? MSGP : '', JSON.stringify([v, o]))
                }
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { platform: 'win32' }), '', v) //未給兩選項者不變
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { platform: 'win32', nonBlank: true }), '', v)
            }
        })

        it(`accepts the drive, the UNC server and share, the prefixes and a segment removed by '..'`, function() {
            for (let v of goods) {
                for (let o of [{ file: true }, { winName: true }, { file: true, winName: true }]) {
                    assert.strict.deepStrictEqual(chkPath(v, 'fp', { ...o, platform: 'win32' }), '', JSON.stringify([v, o]))
                }
            }
            //最末段不屬上層: opt.file以自己之訊息拒收, opt.winName亦拒收而用不分檔案或資料夾之訊息(見下)
            assert.strict.deepStrictEqual(chkPath('x/a?b', 'fp', { file: true, platform: 'win32' }), 'invalid fp: must be a file path')
            assert.strict.deepStrictEqual(chkPath('x/a?b', 'fp', { winName: true, platform: 'win32' }), MSGL)
            //本機具名管道整條不判定
            assert.strict.deepStrictEqual(chkPath('\\\\.\\pipe\\a?b\\c', 'fp', { winName: true, platform: 'win32' }), '')
        })

        it(`opt.winName also refuses such a character in the last part, with a message that fits a file and a folder; a reserved name is reported first`, function() {
            let lasts = ['C:/x/a:b.txt', 'a?b', 'x/a*b', 'x\\a|b', 'x/<b', 'x/a>', 'x/a"b', 'x/a\u0001b', 'a\u001fb', 'a/:b.', ':nul', 'C:a:b', 'x/a?b/', 'x/n/../a?b', 'x/a?b/.', '\\\\srv\\share\\a?b', '\\\\?\\C:\\a?b', '\\\\.\\C:\\a?b', '//?/UNC/srv/share/a?b', 'a?b/c:d']
            for (let v of lasts) {
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'win32' }), MSGL, JSON.stringify(v))
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'linux' }), '', JSON.stringify(v))
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { platform: 'win32' }), '', JSON.stringify(v)) //未給winName者不變
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { file: true, winName: true, platform: 'win32' }), 'invalid fp: must be a file path', JSON.stringify(v)) //併給file者之訊息不變
            }
            for (let v of ['nul.txt', 'C:/x/con.txt', 'x/a?b/..', 'x/a\u007fb', 'C:', 'C:/', '//s?v/sh*re', '\\\\.\\pipe\\a:b']) { //可寫入, 或不在判定之列
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'win32' }), '', JSON.stringify(v))
            }
            for (let v of ['a?b/nul', 'nul/a?b', 'a.:s', 'nul:s']) {
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'win32' }), 'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space', v)
            }
        })

        it(`is judged last, so a path that was refused before keeps its message`, function() {
            let o = { file: true, winName: true, nonBlank: true, platform: 'win32' }
            assert.strict.deepStrictEqual(chkPath('a?b/', 'fp', o), 'invalid fp: must be a file path')
            assert.strict.deepStrictEqual(chkPath('a?b/ /c', 'fp', o), 'invalid fp: must not contain a blank path segment')
            assert.strict.deepStrictEqual(chkPath('a?b/nul/c', 'fp', o), 'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space')
            assert.strict.deepStrictEqual(chkPath('a?b/nul/c', 'fp', { file: true, platform: 'win32' }), MSGP)
            assert.strict.deepStrictEqual(chkPath('nul/c', 'fp', o), 'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space')
        })

        //獨立判準: 以Node之path.win32正規化後取各段(不經src之切段), 固定種子之隨機路徑
        it(`agrees with a separate judgement for 5,000 paths from a fixed seed, and never refuses more on other platforms`, function() {
            let seed = 1966
            let rnd = () => {
                seed = (seed + 0x6D2B79F5) | 0
                let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296
            }
            let pick = (a) => a[Math.floor(rnd() * a.length)]
            let heads = ['', '', '/', './', '../', 'C:\\', 'c:/', 'C:', '\\\\srv\\share\\', '//srv/share/']
            let segs = ['a', 'b.txt', '..', '.', 'a?b', 'a*', 'a|b', 'a<b', 'a"b', 'a:b', 'a\u0001', 'a\u007f', '\u4e2d']
            let n = { last: 0, bad: 0, good: 0 }
            for (let i = 0; i < 5000; i++) {
                let v = pick(heads) + Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => pick(segs)).join(pick(['/', '\\']))
                let norm = path.win32.normalize(v)
                let isBad = (s) => /[<>:"|?*\u0000-\u001f]/.test(s) // eslint-disable-line no-control-regex
                let all = norm.slice(path.win32.parse(norm).root.length).split('\\')
                let kind = isBad(all[all.length - 1]) ? 'last' : (all.slice(0, -1).some(isBad) ? 'bad' : 'good') //先報最末段
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'win32' }), { last: MSGL, bad: MSGP, good: '' }[kind], JSON.stringify(v))
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { winName: true, platform: 'linux' }), '', JSON.stringify(v))
                n[kind]++
            }
            assert.ok(n.last > 1000 && n.bad > 500 && n.good > 1000, JSON.stringify(n))
        })

    })

    //規格(使用端回報): opt.wellFormed為true時拒收含孤立代理碼元之路徑; 預設不檢查
    describe(`opt.wellFormed`, function() {

        let MSGS = 'invalid fp: must not contain a lone surrogate'
        let H = String.fromCharCode(0xd83d)
        let L = String.fromCharCode(0xde00)

        it(`refuses a half of a surrogate pair only when it is exactly true`, function() {
            for (let v of [H, L, `a/${H}.txt`, `${L}/a.txt`, `${L}${H}`, `${H}${H}${L}`, `${H}${L}${L}`]) {
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { wellFormed: true }), MSGS)
                for (let w of [undefined, null, false, 1, 'true']) {
                    assert.strict.deepStrictEqual(chkPath(v, 'fp', { wellFormed: w }), '')
                }
            }
            for (let v of ['a', `${H}${L}`, `a/${H}${L}${H}${L}.txt`, '\u4e2d\uffff\ue000']) {
                assert.strict.deepStrictEqual(chkPath(v, 'fp', { wellFormed: true }), '')
            }
        })

        it(`is judged after NUL and before the other options`, function() {
            let o = { wellFormed: true, nonBlank: true, segment: true, file: true, winName: true, platform: 'win32' }
            assert.strict.deepStrictEqual(chkPath(`${H}\0`, 'fp', o), 'invalid fp: must not contain a NUL character')
            assert.strict.deepStrictEqual(chkPath(` / ${H}/a?b/nul`, 'fp', o), MSGS)
        })

        it(`warns with fixed words for a non-boolean when debug is true`, function() {
            parseNumOpt.resetWarned()
            let logs = []
            chkPath(H, 'fp', { wellFormed: 'SECRET-VALUE', debug: true, funLog: (msg) => logs.push(msg) })
            assert.strict.deepStrictEqual(logs, ['[wsemi chkPath] invalid opt.wellFormed: must be a boolean, using default false'])
            parseNumOpt.resetWarned()
        })

    })

    it(`debug: a non-boolean file warns with fixed words (no value)`, function() {
        parseNumOpt.resetWarned()
        let logs = []
        chkPath('x\\', 'fp', { file: true, debug: true, funLog: (msg, info) => logs.push([msg, info]) })
        assert.strict.deepStrictEqual(logs, [])
        chkPath('x\\', 'fp', { file: 'SECRET-VALUE', debug: true, funLog: (msg, info) => logs.push([msg, info]) })
        assert.strict.deepStrictEqual(logs.map((x) => x[1].key), ['file'])
        assert.ok(!String(logs[0][0]).includes('SECRET-VALUE'))
        assert.strict.deepStrictEqual(logs.map((x) => [x[0], x[1].fn]), [['[wsemi chkPath] invalid opt.file: must be a boolean, using default false', 'wsemi chkPath']])
        parseNumOpt.resetWarned()
    })

})
