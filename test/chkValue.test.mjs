import assert from 'assert'
import vm from 'vm'
import buffer from 'buffer'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import chkValue from '../src/chkValue.mjs'
import { isBoxed } from '../src/_chkKind.mjs'


/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其一律判為無效(含改過原型者、跨realm者)

//排程第920項子項1: 單值檢測chkValue
//規格: dspec〈輸入參數之檢測機制〉§3(種類)、§7(單值檢測: 回{ ok, v, keep, msg }, 不拋錯, 不呼叫被檢測值之方法, 包裝物件無效)、§7.2(N1、N2之歸屬表)、§6 V19(訊息格式)、V20(不帶值)、V24(測試矩陣)


let FAIL = (msg) => ({ ok: false, v: undefined, keep: false, msg })
let OK = (v, keep = false) => ({ ok: true, v, keep, msg: '' })

//eqR, 結果逐鍵相同(v以Object.is比, 以分辨-0)
let eqR = (r, e, tag) => {
    assert.deepStrictEqual(Object.keys(r).sort(), ['keep', 'msg', 'ok', 'v'], tag)
    assert.strictEqual(r.ok, e.ok, `${tag} ok`)
    assert.ok(Object.is(r.v, e.v), `${tag} v`)
    assert.strictEqual(r.keep, e.keep, `${tag} keep`)
    assert.strictEqual(r.msg, e.msg, `${tag} msg`)
}

let M_N1 = 'invalid x: must be a number, numeric string or marker string'
let M_N2 = 'invalid x: must be a valid number'
let M_N3 = 'invalid x: must be a finite number'
let M_INT = 'invalid x: must be an integer'

let rp = Proxy.revocable({}, {})
rp.revoke()


describe('chkValue', function() {

    //§7.2歸屬表與V24數字類矩陣: [輸入, N1期望, N2期望, N3期望, N2整數期望]
    let K = 'K' //標記: N1保留原值
    let rows = [
        [12, 12, 12, 12, 12],
        [1.5, 1.5, 1.5, 1.5, M_INT],
        [-0, -0, -0, -0, -0],
        [0, 0, 0, 0, 0],
        ['12', 12, 12, M_N3, 12],
        [' 12 ', 12, 12, M_N3, 12],
        ['\t5\n', 5, 5, M_N3, 5],
        ['1.2e-5', 1.2e-5, 1.2e-5, M_N3, M_INT],
        ['1E+3', 1000, 1000, M_N3, 1000],
        ['-0', -0, -0, M_N3, -0],
        ['+5', 5, 5, M_N3, 5],
        ['.5', 0.5, 0.5, M_N3, M_INT],
        ['00012', 12, 12, M_N3, 12],
        ['-', K, M_N2, M_N3, M_INT],
        ['NP', K, M_N2, M_N3, M_INT],
        ['', K, M_N2, M_N3, M_INT],
        [' ', K, M_N2, M_N3, M_INT],
        ['N/A', K, M_N2, M_N3, M_INT],
        ['Infinity', K, M_N2, M_N3, M_INT],
        ['0x10', K, M_N2, M_N3, M_INT],
        ['1,234', K, M_N2, M_N3, M_INT],
        ['1e400', K, M_N2, M_N3, M_INT],
        ['1e-400', K, M_N2, M_N3, M_INT],
        ['true', K, M_N2, M_N3, M_INT],
        ['9007199254740993', 9007199254740992, 9007199254740992, M_N3, M_INT],
        [2 ** 53, 2 ** 53, 2 ** 53, 2 ** 53, M_INT],
        [NaN, M_N1, M_N2, M_N3, M_INT],
        [Infinity, M_N1, M_N2, M_N3, M_INT],
        [-Infinity, M_N1, M_N2, M_N3, M_INT],
        [null, M_N1, M_N2, M_N3, M_INT],
        [undefined, M_N1, M_N2, M_N3, M_INT],
        [true, M_N1, M_N2, M_N3, M_INT],
        [false, M_N1, M_N2, M_N3, M_INT],
        [10n, M_N1, M_N2, M_N3, M_INT],
        [Symbol('s'), M_N1, M_N2, M_N3, M_INT],
        [new Number(1), M_N1, M_N2, M_N3, M_INT],
        [new String('1'), M_N1, M_N2, M_N3, M_INT],
        [{}, M_N1, M_N2, M_N3, M_INT],
        [[1], M_N1, M_N2, M_N3, M_INT],
        [new Date(0), M_N1, M_N2, M_N3, M_INT],
        [() => 1, M_N1, M_N2, M_N3, M_INT],
        [rp.proxy, M_N1, M_N2, M_N3, M_INT],
    ]
    let exp = (e, v) => {
        if (e === K) {
            return OK(v, true)
        }
        if (typeof e === 'string' && e.startsWith('invalid ')) {
            return FAIL(e)
        }
        return OK(e)
    }
    rows.forEach(([v, e1, e2, e3, e4], i) => {
        let tag = `#${i}`
        it(`數字類矩陣 ${tag}`, function() {
            eqR(chkValue(v, 'N1', 'x'), exp(e1, v), 'N1')
            eqR(chkValue(v, 'N2', 'x'), exp(e2, v), 'N2')
            eqR(chkValue(v, 'N3', 'x'), exp(e3, v), 'N3')
            eqR(chkValue(v, 'N2', 'x', { int: true }), exp(e4, v), 'N2 int')
        })
    })

    it('K4: 數字字串之結果與數值相同', function() {
        for (let [s, n] of [['5', 5], [' 2.5 ', 2.5], ['1e3', 1000], ['-7', -7]]) {
            assert.deepStrictEqual(chkValue(s, 'N2', 'x'), chkValue(n, 'N2', 'x'))
            assert.deepStrictEqual(chkValue(s, 'N1', 'x'), chkValue(n, 'N1', 'x'))
        }
    })

    it('N3整數: 只收安全整數之原始number', function() {
        eqR(chkValue(3, 'N3', 'x', { int: true }), OK(3), 'a')
        eqR(chkValue('3', 'N3', 'x', { int: true }), FAIL(M_INT), 'b')
        eqR(chkValue(1.5, 'N3', 'x', { int: true }), FAIL(M_INT), 'c')
        eqR(chkValue(2 ** 53, 'N3', 'x', { int: true }), FAIL(M_INT), 'd')
    })

    it('範圍: 種類描述與端點', function() {
        let t = (v, opt, e) => eqR(chkValue(v, 'N2', 'x', opt), e, `${String(v)} ${JSON.stringify(opt)}`)
        t(0, { gt: 0 }, FAIL('invalid x: must be a positive number'))
        t('1e-9', { gt: 0 }, OK(1e-9))
        t(-0, { min: 0 }, OK(-0))
        t(-1, { min: 0 }, FAIL('invalid x: must be a non-negative number'))
        t(0, { use: 'positive' }, FAIL('invalid x: must be a positive number'))
        t(0, { use: 'nonnegative' }, OK(0))
        t(1, { use: 'ratio' }, OK(1))
        t(1.0000001, { use: 'ratio' }, FAIL('invalid x: must be a number from 0 to 1'))
        t(100, { use: 'percent' }, OK(100))
        t(2147483647.5, { use: 'timer' }, FAIL('invalid x: must be a number from 0 to 2147483647'))
        t(0.5, { gt: 0, max: 1 }, OK(0.5))
        t(0, { gt: 0, max: 1 }, FAIL('invalid x: must be a number > 0 and <= 1'))
        t(1, { min: 0, lt: 1 }, FAIL('invalid x: must be a number >= 0 and < 1'))
        t(5, { max: 1e300 }, OK(5))
        t(2e300, { max: 1e300 }, FAIL('invalid x: must be a number <= 1e+300'))
        t(-6, { min: '-5' }, FAIL('invalid x: must be a number >= -5'))
        t(3, { min: 0, max: 10, use: 'ratio' }, FAIL('invalid x: must be a number from 0 to 1'))
        t(0.5, { gt: 0.5, min: 0.5 }, FAIL('invalid x: must be a number > 0.5'))
        t(1, { lt: 1, max: 1 }, FAIL('invalid x: must be a number < 1'))
        //較緊之界值: 先給之不含端點不被後給之同值含端點放寬、後給之較鬆界值不取代較緊者、單點範圍有效
        t(0, { use: 'positive', min: 0 }, FAIL('invalid x: must be a positive number'))
        t(1e-9, { use: 'positive', min: 0 }, OK(1e-9))
        t(7, { max: 5, lt: 10 }, FAIL('invalid x: must be a number <= 5'))
        t(1.5, { use: 'ratio', lt: 2 }, FAIL('invalid x: must be a number from 0 to 1'))
        t(5, { min: 5, max: 5 }, OK(5))
        t(6, { min: 5, max: 5 }, FAIL('invalid x: must be a number from 5 to 5'))
        //整數
        let ti = (v, opt, e) => t(v, { int: true, ...opt }, e)
        ti(0, { min: 1 }, FAIL('invalid x: must be a positive integer'))
        ti('1', { min: 1 }, OK(1))
        ti(-1, { min: 0 }, FAIL('invalid x: must be a non-negative integer'))
        ti(0, { use: 'port' }, FAIL('invalid x: must be an integer from 1 to 65535'))
        ti('8080', { use: 'port' }, OK(8080))
        ti(65536, { use: 'port' }, FAIL('invalid x: must be an integer from 1 to 65535'))
        ti(2147483648, { use: 'timer' }, FAIL('invalid x: must be an integer from 0 to 2147483647'))
        ti(4294967295, { use: 'index' }, FAIL('invalid x: must be an integer from 0 to 4294967294'))
        ti(11, { max: 10 }, FAIL('invalid x: must be an integer <= 10'))
        ti(9, { min: 10 }, FAIL('invalid x: must be an integer >= 10'))
        ti(2 ** 53 - 1, { use: 'safe' }, OK(2 ** 53 - 1))
        ti(1.5, { use: 'safe' }, FAIL(M_INT))
        //N3與N1之範圍
        eqR(chkValue(0, 'N3', 'x', { gt: 0 }), FAIL('invalid x: must be a positive number'), 'N3 gt')
        eqR(chkValue('0', 'N3', 'x', { gt: -1 }), FAIL('invalid x: must be a number > -1'), 'N3 str')
        eqR(chkValue(0, 'N1', 'x', { gt: 0 }), FAIL('invalid x: must be a positive number'), 'N1 num out')
        eqR(chkValue('NP', 'N1', 'x', { gt: 0 }), OK('NP', true), 'N1 marker 不檢範圍')
        eqR(chkValue('1.5', 'N1', 'x', { int: true }), FAIL(M_INT), 'N1 int')
    })

    it('N1標記對應: 去頭尾空白、區分大小寫, 對中轉數字且keep為false', function() {
        let opt = { markers: { '-': 40, 'NP': '0' } }
        eqR(chkValue('-', 'N1', 'LL', opt), OK(40), 'a')
        eqR(chkValue(' - ', 'N1', 'LL', opt), OK(40), 'b')
        eqR(chkValue('NP', 'N1', 'LL', opt), OK(0), 'c')
        eqR(chkValue('np', 'N1', 'LL', opt), OK('np', true), 'd 區分大小寫')
        eqR(chkValue(' x ', 'N1', 'LL', opt), OK(' x ', true), 'e 未對應原樣保留不去空白')
        eqR(chkValue('constructor', 'N1', 'LL', opt), OK('constructor', true), 'f 不中原型鍵')
        eqR(chkValue('__proto__', 'N1', 'LL', opt), OK('__proto__', true), 'g')
        eqR(chkValue(5, 'N1', 'LL', opt), OK(5), 'h 數值不經對應')
    })

    it('布林類(V24-2)', function() {
        let ins = [true, false, 'true', 'false', ' true ', 'TRUE', 'True', 1, 0, '1', '0', 'y', 'n', 'Y', 'yes', '', null, undefined, new Boolean(true), 'true' + String.fromCharCode(0)]
        let e1 = [true, false]
        for (let v of ins) {
            let tag = JSON.stringify(v)
            eqR(chkValue(v, 'B1', 'f'), e1.includes(v) ? OK(v) : FAIL('invalid f: must be a boolean'), `B1 ${tag}`)
            let b2 = v === true || v === 'true' || v === ' true ' ? true : (v === false || v === 'false' ? false : null)
            eqR(chkValue(v, 'B2', 'f'), b2 === null ? FAIL(`invalid f: must be a boolean or 'true'/'false'`) : OK(b2), `B2 ${tag}`)
            eqR(chkValue(v, 'B3', 'f'), v === 'y' || v === 'n' ? OK(v) : FAIL(`invalid f: must be 'y' or 'n'`), `B3 ${tag}`)
        }
    })

    it('字串類', function() {
        eqR(chkValue('a', 'S1', 's'), OK('a'), 'S1 a')
        eqR(chkValue(' ', 'S1', 's'), OK(' '), 'S1 空白')
        eqR(chkValue('', 'S1', 's'), FAIL('invalid s: must be a non-empty string'), 'S1 空')
        eqR(chkValue(new String('a'), 'S1', 's'), FAIL('invalid s: must be a non-empty string'), 'S1 包裝')
        eqR(chkValue(1, 'S1', 's'), FAIL('invalid s: must be a non-empty string'), 'S1 數字')
        eqR(chkValue('', 'S2', 's'), OK(''), 'S2 空')
        eqR(chkValue(null, 'S2', 's'), FAIL('invalid s: must be a string'), 'S2 null')
        let o = { list: ['linear', 'stairs'] }
        eqR(chkValue('linear', 'S3', 'mode', o), OK('linear'), 'S3 中')
        eqR(chkValue(' linear', 'S3', 'mode', o), FAIL(`invalid mode: must be one of 'linear', 'stairs'`), 'S3 不去空白')
        eqR(chkValue('LINEAR', 'S3', 'mode', o), FAIL(`invalid mode: must be one of 'linear', 'stairs'`), 'S3 大小寫')
        eqR(chkValue(new String('linear'), 'S3', 'mode', o), FAIL(`invalid mode: must be one of 'linear', 'stairs'`), 'S3 包裝')
    })

    it('日期時間類', function() {
        let d = (v, e) => eqR(chkValue(v, 'T1', 'd'), e ? OK(v) : FAIL('invalid d: must be a date string YYYY-MM-DD'), `T1 ${String(v)}`)
        d('2024-02-29', true)
        d('2000-02-29', true)
        d('0000-01-01', true)
        d('9999-12-31', true)
        d('2023-02-29', false)
        d('1900-02-29', false)
        d('2024-04-31', false)
        d('2024-13-01', false)
        d('2024-00-10', false)
        d('2024-01-00', false)
        d('2024-1-01', false)
        d('2024-01-01 ', false)
        d(' 2024-01-01', false)
        d('2024/01/01', false)
        d('２０２４-01-01', false)
        d(new Date(0), false)
        d(20240101, false)
        //各月末日有效、次日無效(平年與閏年)
        let dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        for (let y of [2023, 2024]) {
            for (let m = 1; m <= 12; m++) {
                let last = dim[m - 1] + (m === 2 && y === 2024 ? 1 : 0)
                let mm = String(m).padStart(2, '0')
                d(`${y}-${mm}-${last}`, true)
                d(`${y}-${mm}-${last + 1}`, false)
            }
        }
        let T = 'invalid t: must be a time string YYYY-MM-DDTHH:mm:ss'
        let t = (v, opt, e, m) => eqR(chkValue(v, 'T2', 't', opt), e ? OK(v) : FAIL(T + m), `T2 ${v} ${JSON.stringify(opt)}`)
        let OTZ = ' with an optional time zone (Z, +HH:mm or -HH:mm)'
        let RTZ = ' with a time zone (Z, +HH:mm or -HH:mm)'
        let DEF = '[.SSS]' + OTZ
        t('2024-01-01T00:00:00', undefined, true)
        t('2024-01-01T23:59:59.999Z', undefined, true)
        t('2024-01-01T12:00:00+08:00', undefined, true)
        t('2024-01-01T12:00:00-23:59', undefined, true)
        t('2024-01-01T24:00:00', undefined, false, DEF)
        t('2024-01-01T12:60:00', undefined, false, DEF)
        t('2024-01-01T12:00:60', undefined, false, DEF)
        t('2024-01-01T12:00:00+24:00', undefined, false, DEF)
        t('2024-01-01T12:00:00+08:60', undefined, false, DEF)
        t('2024-01-01 12:00:00', undefined, false, DEF)
        t('2024-02-30T12:00:00', undefined, false, DEF)
        t('2024-02-29T00:00:00', undefined, true)
        t('2023-02-29T00:00:00', undefined, false, DEF)
        t('2024-01-01T12:00:00.12', undefined, false, DEF)
        t('2024-01-01T12:00:00', { ms: 'req' }, false, '.SSS' + OTZ)
        t('2024-01-01T12:00:00.000', { ms: 'req' }, true)
        t('2024-01-01T12:00:00.000', { ms: 'none' }, false, OTZ)
        t('2024-01-01T12:00:00', { tz: 'req' }, false, '[.SSS]' + RTZ)
        t('2024-01-01T12:00:00Z', { tz: 'none' }, false, '[.SSS]')
        t('2024-01-01T12:00:00', { ms: 'none', tz: 'none' }, true)
        t('2024-01-01T12:00:00.1', { ms: 'none', tz: 'none' }, false, '')
        t('2024-01-01T12:00:00', { ms: 'req', tz: 'req' }, false, '.SSS' + RTZ)
    })

    it('F1、O1、U1', function() {
        let f = function() {}
        eqR(chkValue(f, 'F1', 'cb'), OK(f), 'F1 fn')
        eqR(chkValue({}, 'F1', 'cb'), FAIL('invalid cb: must be a function'), 'F1 obj')
        let o = { a: 1 }
        eqR(chkValue(o, 'O1', 'o'), OK(o), 'O1')
        let n = Object.create(null)
        eqR(chkValue(n, 'O1', 'o'), OK(n), 'O1 null原型')
        let x = vm.runInNewContext('({ a: 1 })')
        eqR(chkValue(x, 'O1', 'o'), OK(x), 'O1 他realm')
        for (let v of [[], new Date(0), new Map(), null, new (class C {})(), new Number(1), 'a']) {
            eqR(chkValue(v, 'O1', 'o'), FAIL('invalid o: must be a plain object'), `O1 ${String(v)}`)
        }
        let u8 = new Uint8Array(2)
        let buf = Buffer.from('a')
        let ab = new ArrayBuffer(2)
        let bb = new Blob(['a'])
        eqR(chkValue(u8, 'U1', 'b', { type: 'Uint8Array' }), OK(u8), 'u8')
        eqR(chkValue(buf, 'U1', 'b', { type: 'Uint8Array' }), OK(buf), 'Buffer')
        eqR(chkValue(new Uint16Array(1), 'U1', 'b', { type: 'Uint8Array' }), FAIL('invalid b: must be a Uint8Array'), 'u16')
        eqR(chkValue(ab, 'U1', 'b', { type: 'ArrayBuffer' }), OK(ab), 'ab')
        eqR(chkValue(u8, 'U1', 'b', { type: 'ArrayBuffer' }), FAIL('invalid b: must be an ArrayBuffer'), 'ab u8')
        eqR(chkValue(bb, 'U1', 'b', { type: 'Blob' }), OK(bb), 'blob')
        eqR(chkValue(bb, 'U1', 'b', { type: ['Blob', 'Uint8Array'] }), OK(bb), 'blob|u8')
        eqR(chkValue(ab, 'U1', 'b', { type: ['Blob', 'Uint8Array'] }), FAIL('invalid b: must be a Uint8Array or Blob'), 'ab not in')
        eqR(chkValue({ [Symbol.toStringTag]: 'Uint8Array' }, 'U1', 'b', { type: ['Uint8Array', 'ArrayBuffer', 'Blob'] }), FAIL('invalid b: must be a Uint8Array, ArrayBuffer or Blob'), '偽標籤')
        let vu8 = vm.runInNewContext('new Uint8Array(1)')
        eqR(chkValue(vu8, 'U1', 'b', { type: 'Uint8Array' }), OK(vu8), '他realm u8')
    })

    it('不呼叫被檢測值之方法、不觸發Proxy陷阱(O1之原型讀取除外)', function() {
        let n = 0
        let spy = {
            valueOf() {
                n++; return 1
            },
            toString() {
                n++; return '1'
            },
            [Symbol.toPrimitive]() {
                n++; return 1
            },
            toJSON() {
                n++; return 1
            },
            get then() {
                n++; return undefined
            },
        }
        let traps = 0
        let handler = {}
        for (let k of ['get', 'set', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'defineProperty', 'deleteProperty', 'apply', 'construct', 'isExtensible', 'preventExtensions', 'setPrototypeOf']) {
            handler[k] = () => {
                traps++; throw new Error('trap pw1234')
            }
        }
        let px = new Proxy({}, handler)
        let pf = new Proxy(function() {}, handler)
        let kinds = [['N1'], ['N2'], ['N3'], ['N2', { int: true, min: 0 }], ['N1', { markers: { a: 1 } }], ['B1'], ['B2'], ['B3'], ['S1'], ['S2'], ['S3', { list: ['a'] }], ['T1'], ['T2'], ['F1'], ['O1'], ['U1', { type: ['Uint8Array', 'ArrayBuffer'] }]]
        for (let [k, opt] of kinds) {
            for (let v of [spy, px, pf, rp.proxy]) {
                let r = chkValue(v, k, 'x', opt)
                assert.strictEqual(typeof r.ok, 'boolean', k)
                assert.ok(!r.msg.includes('pw1234'), k)
            }
        }
        assert.strictEqual(n, 0)
        assert.strictEqual(traps, 0)
        //U1之Blob: Node之Blob品牌檢查讀值之內部Symbol鍵(已知限制, 見JSDoc), Proxy之get陷阱可能被觸發一次; 仍不拋錯、判為無效、不呼叫spy之方法
        for (let v of [spy, px, pf, rp.proxy]) {
            eqR(chkValue(v, 'U1', 'x', { type: 'Blob' }), FAIL('invalid x: must be a Blob'), 'U1 Blob')
        }
        assert.strictEqual(n, 0)
        assert.ok(traps <= 2, String(traps))
        //F1: 函數之Proxy為函數(typeof不經陷阱)
        assert.strictEqual(chkValue(pf, 'F1', 'x').ok, true)
        //O1: getPrototypeOf陷阱拋錯者無效且不拋錯
        let pp = new Proxy({}, {
            getPrototypeOf() {
                throw new Error('pw1234')
            }
        })
        eqR(chkValue(pp, 'O1', 'o'), FAIL('invalid o: must be a plain object'), 'O1 trap拋錯')
    })

    it('訊息不帶輸入值(V20)', function() {
        let secret = 'pw1234zz'
        let kinds = [['N2'], ['N3'], ['N2', { int: true }], ['N2', { gt: 0 }], ['B1'], ['B2'], ['B3'], ['S3', { list: ['a'] }], ['T1'], ['T2'], ['F1'], ['O1'], ['U1', { type: 'Blob' }]]
        for (let [k, opt] of kinds) {
            let nFail = 0
            for (let v of [secret, ` ${secret} `, [secret], { secret }, new String(secret)]) {
                let r = chkValue(v, k, 'x', opt)
                if (!r.ok) {
                    nFail++
                    assert.ok(r.msg.startsWith('invalid x: must be '), `${k} ${r.msg}`)
                    assert.ok(!r.msg.includes('pw1234'), `${k} ${r.msg}`)
                }
            }
            assert.ok(nFail >= 4, k)
        }
        assert.ok(!chkValue({ secret }, 'N1', 'x').msg.includes('pw1234'))
    })

    it('name: 非空原始字串以外以?代替', function() {
        for (let nm of [undefined, null, '', 1, new String('x'), {}]) {
            assert.strictEqual(chkValue(null, 'N2', nm).msg, 'invalid ?: must be a valid number')
        }
        assert.strictEqual(chkValue(null, 'N2', 'opt.width').msg, 'invalid opt.width: must be a valid number')
    })

    it('宣告錯誤: 不拋錯, 以chkValue: 為前綴, 不改用預設', function() {
        let ne = 0
        let e = (kind, opt, m) => eqR(chkValue(1, kind, 'x', opt), FAIL(`chkValue: ${m}`), `decl#${ne++}`)
        let KS = `'N1', 'N2', 'N3', 'B1', 'B2', 'B3', 'S1', 'S2', 'S3', 'T1', 'T2', 'F1', 'O1', 'U1'`
        for (let k of ['X', 'S4', 'T3', 'A1', 'n2', '', null, undefined, 1, new String('N2')]) {
            e(k, undefined, `invalid kind: must be one of ${KS}`)
        }
        for (let o of [[], 1, 'a', new Date(0), new Map(), rp.proxy, () => 1]) {
            e('N2', o, 'invalid opt: must be a plain object')
        }
        e('N2', { int: 1 }, 'invalid opt.int: must be a boolean')
        e('N2', { int: 'true' }, 'invalid opt.int: must be a boolean')
        e('N2', { min: 'a' }, 'invalid opt.min: must be a valid number')
        e('N2', { max: Infinity }, 'invalid opt.max: must be a valid number')
        e('N2', { gt: '0x1' }, 'invalid opt.gt: must be a valid number')
        e('N2', { lt: new Number(1) }, 'invalid opt.lt: must be a valid number')
        e('N2', { int: true, min: 1.5 }, 'invalid opt.min: must be an integer')
        e('N2', { int: true, gt: 0 }, 'invalid opt.gt: must not be given with opt.int')
        e('N2', { int: true, lt: 0 }, 'invalid opt.lt: must not be given with opt.int')
        e('N2', { use: 'port' }, `invalid opt.use: must be one of 'positive', 'nonnegative', 'timer', 'ratio', 'percent'`)
        e('N2', { use: 'constructor' }, `invalid opt.use: must be one of 'positive', 'nonnegative', 'timer', 'ratio', 'percent'`)
        e('N2', { int: true, use: 'ratio' }, `invalid opt.use: must be one of 'safe', 'count', 'index', 'timer', 'port', 'listenPort', 'byte', 'int32', 'uint32', 'digits', 'radix', 'year', 'timestamp'`)
        e('N2', { min: 2, max: 1 }, 'invalid opt: must declare a non-empty range')
        e('N2', { gt: 1, max: 1 }, 'invalid opt: must declare a non-empty range')
        e('N2', { use: 'ratio', min: 2 }, 'invalid opt: must declare a non-empty range')
        e('N1', { markers: [] }, 'invalid opt.markers: must be a plain object of valid numbers')
        e('N1', { markers: { '-': 'x' } }, 'invalid opt.markers: must be a plain object of valid numbers')
        e('S3', undefined, 'invalid opt.list: must be a non-empty array of strings')
        e('S3', { list: [] }, 'invalid opt.list: must be a non-empty array of strings')
        e('S3', { list: ['a', 1] }, 'invalid opt.list: must be a non-empty array of strings')
        e('S3', { list: 'a' }, 'invalid opt.list: must be a non-empty array of strings')
        e('T2', { ms: 'x' }, `invalid opt.ms: must be one of 'none', 'opt', 'req'`)
        e('T2', { tz: true }, `invalid opt.tz: must be one of 'none', 'opt', 'req'`)
        let U = `invalid opt.type: must be one of 'Uint8Array', 'ArrayBuffer', 'Blob' or a non-empty array of them`
        e('U1', undefined, U)
        e('U1', { type: 'Buffer' }, U)
        e('U1', { type: [] }, U)
        //存取器之鍵
        let acc = {}
        Object.defineProperty(acc, 'min', {
            get() {
                throw new Error('pw1234')
            },
            enumerable: true
        })
        e('N2', acc, 'invalid opt.min: must be a readable value')
        //讀鍵時陷阱拋錯: 以首個所讀之鍵報錯
        let gopdThrow = new Proxy({}, {
            getOwnPropertyDescriptor() {
                throw new Error('pw1234')
            }
        })
        e('N2', gopdThrow, 'invalid opt.int: must be a readable value')
        e('T2', gopdThrow, 'invalid opt.ms: must be a readable value')
        //markers列鍵時陷阱拋錯
        e('N1', {
            markers: new Proxy({}, {
                ownKeys() {
                    throw new Error('pw1234')
                }
            })
        }, 'invalid opt.markers: must be a plain object of valid numbers')
        //不讀繼承鍵、他種類之鍵忽略
        let inh = Object.create({ min: 100 })
        assert.strictEqual(chkValue(1, 'N2', 'x', Object.assign(Object.create(null), { list: 5, type: 1 })).ok, true)
        assert.strictEqual(chkValue(1, 'N2', 'x', inh).ok, false) //原型非一般物件之原型, opt本身無效
        assert.strictEqual(chkValue(1, 'B1', 'x', { min: 'a', int: 3 }).msg, 'invalid x: must be a boolean')
        //null、{}取預設
        eqR(chkValue('5', 'N2', 'x', null), OK(5), 'opt null')
        eqR(chkValue('5', 'N2', 'x', {}), OK(5), 'opt {}')
        eqR(chkValue('5', 'N2', 'x', { min: null, max: undefined, int: null, use: null }), OK(5), '鍵為null視為未給')
    })

    it('opt為Proxy: 只經getOwnPropertyDescriptor讀所用之鍵', function() {
        let seen = []
        let p = new Proxy({ min: 1 }, {
            getOwnPropertyDescriptor(t, k) {
                seen.push(String(k)); return Reflect.getOwnPropertyDescriptor(t, k)
            },
            get() {
                throw new Error('get')
            },
            ownKeys() {
                throw new Error('ownKeys')
            },
        })
        eqR(chkValue(0, 'N2', 'x', p), FAIL('invalid x: must be a number >= 1'), 'proxy opt')
        assert.deepStrictEqual(seen.sort(), ['gt', 'int', 'lt', 'max', 'min', 'use'])
    })

    it('外審修正(排程第920項): O1排除改原型之陣列與包裝物件、U1之Blob拒Proxy、標記之鍵無頭尾空白、無有限數可滿足之範圍、訊息過長不拋錯', function() {
        //O1: 陣列與包裝物件改原型(null或Object.prototype)後仍無效(規格§3.6排除陣列、§7包裝物件無效); 不讀被檢測值之屬性(Symbol.toStringTag之getter不被呼叫)
        let mk = () => [new Number(1), new String('x'), new Boolean(false), Object(Symbol('s')), Object(1n), [], [1, 2]]
        for (let p of [null, Object.prototype]) {
            for (let v of mk()) {
                Object.setPrototypeOf(v, p)
                eqR(chkValue(v, 'O1', 'o'), FAIL('invalid o: must be a plain object'), `O1 ${p === null ? 'null' : 'Object'}原型`)
            }
        }
        let nTag = 0
        let tagged = {
            get [Symbol.toStringTag]() {
                nTag++; return 'Number'
            }
        }
        eqR(chkValue(tagged, 'O1', 'o'), OK(tagged), 'O1 偽標籤之一般物件')
        assert.strictEqual(nTag, 0)
        let vbox = vm.runInNewContext('Object.setPrototypeOf(new Number(1), null)')
        eqR(chkValue(vbox, 'O1', 'o'), FAIL('invalid o: must be a plain object'), 'O1 他realm包裝物件')
        //U1之Blob: 包住真Blob之Proxy無效(Node可偵測Proxy), 不觸發其陷阱
        let calls = []
        let pb = new Proxy(new Blob([]), {
            get(t, k, r) {
                calls.push(String(k)); return Reflect.get(t, k, r)
            },
            getPrototypeOf(t) {
                calls.push('getPrototypeOf'); return Reflect.getPrototypeOf(t)
            },
        })
        eqR(chkValue(pb, 'U1', 'b', { type: 'Blob' }), FAIL('invalid b: must be a Blob'), 'U1 Proxy of Blob')
        eqR(chkValue(pb, 'U1', 'b', { type: ['Uint8Array', 'Blob'] }), FAIL('invalid b: must be a Uint8Array or Blob'), 'U1 Proxy of Blob 多型別')
        assert.deepStrictEqual(calls, [])
        //N1之標記: 宣告之鍵有頭尾空白者為宣告錯誤(輸入去頭尾空白後比對, 帶空白之鍵永遠比不中); 空字串之鍵合法
        let MK = 'chkValue: invalid opt.markers: must be a plain object of valid numbers whose keys have no leading or trailing whitespace'
        for (let k of [' NP ', 'NP ', '\tNP', ' ', '　NP']) {
            eqR(chkValue('NP', 'N1', 'x', { markers: { [k]: 9 } }), FAIL(MK), `markers鍵${JSON.stringify(k)}`)
        }
        eqR(chkValue('', 'N1', 'x', { markers: { '': 0 } }), OK(0), 'markers空字串之鍵')
        eqR(chkValue(' NP ', 'N1', 'x', { markers: { NP: 9 } }), OK(9), 'markers輸入去空白')
        //無任何有限數可滿足之範圍為宣告錯誤
        for (let opt of [{ gt: Number.MAX_VALUE }, { lt: -Number.MAX_VALUE }, { use: 'positive', gt: Number.MAX_VALUE }]) {
            for (let k of ['N1', 'N2', 'N3']) {
                eqR(chkValue(1, k, 'x', opt), FAIL('chkValue: invalid opt: must declare a non-empty range'), `空範圍 ${k} ${JSON.stringify(opt)}`)
            }
        }
        eqR(chkValue(Number.MAX_VALUE, 'N2', 'x', { min: Number.MAX_VALUE }), OK(Number.MAX_VALUE), 'min MAX_VALUE非空')
        eqR(chkValue(-Number.MAX_VALUE, 'N3', 'x', { max: -Number.MAX_VALUE }), OK(-Number.MAX_VALUE), 'max -MAX_VALUE非空')
        eqR(chkValue(1e308, 'N2', 'x', { gt: 1e308 }), FAIL('invalid x: must be a number > 1e+308'), 'gt 1e308非空')
        //S3之描述超過1000字元者改為固定詞彙(允許值合計超過字串上限者亦不拋錯)
        let big = 'x'.repeat(1 << 20)
        let list = new Array(600).fill(big)
        assert.strictEqual(chkValue(big, 'S3', 'x', { list }).ok, true)
        eqR(chkValue('y', 'S3', 'x', { list }), FAIL('invalid x: must be one of the values in opt.list'), 'S3 描述過長')
        let s991 = 'a'.repeat(991)
        eqR(chkValue('y', 'S3', 'x', { list: [s991] }), FAIL(`invalid x: must be one of '${s991}'`), 'S3 描述恰1000字元')
        eqR(chkValue('y', 'S3', 'x', { list: [s991 + 'a'] }), FAIL('invalid x: must be one of the values in opt.list'), 'S3 描述1001字元')
        //name過長(與訊息合計超過字串上限)不拋錯
        let MAX = buffer.constants.MAX_STRING_LENGTH
        let nm = ''
        while (nm.length + big.length <= MAX - 2) {
            nm += big
        }
        nm += big.slice(0, MAX - 2 - nm.length)
        assert.strictEqual(nm.length, MAX - 2)
        eqR(chkValue('a', 'N2', nm), FAIL('chkValue: can not build the message'), 'name過長')
        assert.strictEqual(chkValue(1, 'N2', nm).ok, true)
    })

    it('外審修正(排程第920項): 包裝物件之判定於取不到util.types時(瀏覽器)以內建valueOf之品牌檢查, 結果與util.types相同', function() {
        let vs = [new Number(1), new String('x'), new Boolean(false), Object(Symbol('s')), Object(1n), vm.runInNewContext('new Number(2)'),
            Object.setPrototypeOf(new String('y'), null), {}, [], Object.create(null), 1, 'x', null, undefined, new Date(0), new Proxy(new Number(1), {}),
            {
                valueOf() {
                    return 1
                }
            }, Object.create(Number.prototype)]
        let exp = [true, true, true, true, true, true, true, false, false, false, false, false, false, false, false, false, false, false]
        assert.deepStrictEqual(vs.map((v) => isBoxed(v)), exp)
        assert.deepStrictEqual(vs.map((v) => isBoxed(v, null)), exp)
    })

    it('外審修正(排程第920項): 載入時取得util.types之探測: 取不到、拋錯、形狀不合、不以process為this者皆不採用(改用品牌檢查)', function() {
        //於子行程以不同之globalThis.process重新載入_chkKind(新模組實例), 被採用之假types對任何值皆回true, 品牌檢查則只包裝物件為true
        let url = new URL('../src/_chkKind.mjs', import.meta.url).href
        let fp = fileURLToPath(new URL('./tools/chkKindProbeRunner.mjs', import.meta.url))
        let r = JSON.parse(execFileSync(process.execPath, [fp, url], { encoding: 'utf8', windowsHide: true, timeout: 60000 }))
        let FB = [false, false, false, true, true] //{}、[]、1、new Number(1)、原型為null之new String
        for (let k of ['noGb', 'gbThrows', 'utilIsFunction', 'typesIsFunction', 'typesNoIsProxy', 'typesNoIsBoxed', 'thisNotProcess', 'processIsFunction', 'real']) {
            assert.deepStrictEqual(r[k], FB, k)
        }
        assert.deepStrictEqual(r.adopted, [true, true, true, true, true], 'adopted')
    })

    it('外審修正(排程第920項): S3多個允許值之描述長度含分隔字元(", "), 恰1000字元者完整組字, 1001字元者改為固定詞彙', function() {
        let a986 = 'a'.repeat(986)
        eqR(chkValue('y', 'S3', 'x', { list: [a986, 'b'] }), FAIL(`invalid x: must be one of '${a986}', 'b'`), 'S3 兩值恰1000字元')
        eqR(chkValue('y', 'S3', 'x', { list: [a986 + 'a', 'b'] }), FAIL('invalid x: must be one of the values in opt.list'), 'S3 兩值1001字元')
    })

    it('回傳物件每次新建', function() {
        let a = chkValue(1, 'N2', 'x')
        let b = chkValue(1, 'N2', 'x')
        assert.notStrictEqual(a, b)
        a.v = 2
        assert.strictEqual(chkValue(1, 'N2', 'x').v, 1)
    })

})
