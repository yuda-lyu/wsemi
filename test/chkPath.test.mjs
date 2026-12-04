import assert from 'assert'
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

})
