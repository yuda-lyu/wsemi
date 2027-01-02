import assert from 'assert/strict'
import vm from 'vm'
import getDiag from '../src/getDiag.mjs'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import maskDiagText from '../src/maskDiagText.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'


//diag.with(src)與getDiagSecrets(src)之src形狀(R-DIAG-01): 給了而不是來源物件者, 使用者以為已遮罩而原文照出, 故結果標記為無法使用, 各函數與診斷出口取用時fail-closed(整段改為***)
//  undefined、null為未給; 物件(含類別實例、無原型物件)照列其已知鍵


const S = 'SECRET-1'
const T = `x ${S} y`


//WRONG, 不是來源物件之形狀: 每次取新值
let WRONG = {
    'array of secrets': () => [S],
    'empty array': () => [],
    'array of numbers': () => [12345],
    'array with a values key': () => Object.assign([S], { values: ['other'] }),
    'string': () => S,
    'empty string': () => '',
    'number': () => 5,
    'NaN': () => NaN,
    'true': () => true,
    'false': () => false,
    'symbol': () => Symbol('s'),
    'bigint': () => BigInt(5),
    'function': () => () => S,
    'function with a values key': () => Object.assign(() => {}, { values: [S] }),
    'String object': () => new String(S), // eslint-disable-line no-new-wrappers
    'Set': () => new Set([S]),
    'Map': () => new Map([['values', [S]]]),
    'Date': () => new Date(0),
    'RegExp': () => /S/,
    'Error': () => new Error(S),
    'Uint8Array': () => new Uint8Array([1]),
    'Promise': () => Promise.resolve(S),
    'URLSearchParams': () => new URLSearchParams({ token: S }), //原型上有名為values之方法
    'Headers': () => new Headers({ authorization: S }),
    'FormData': () => {
        let fd = new FormData()
        fd.append('password', S)
        return fd
    },
    'array of another realm': () => vm.runInNewContext(`['${S}']`),
}


//outs, 各出口對同一段文字之輸出: 對外文字、對外錯誤、細節文字
let outs = (diag) => {
    let got = null
    let d = diag((lab, safe, detail) => {
        got = detail
    })
    d('lb', {}, () => T)
    return [d.mask(T), d.err(new Error(T)).message, d.copy(T), got]
}


describe('diag.with(src) and getDiagSecrets(src) refuse a value that is not an object of sources', function() {

    for (let name of Object.keys(WRONG)) {
        it(`${name}: every output is hidden`, function() {
            let viaWith = outs((funLog) => getDiag({ funLog }, {}).with(WRONG[name]()))
            let viaCfg = outs((funLog) => getDiag({ funLog }, { secrets: getDiagSecrets(WRONG[name]()) }))
            for (let r of [viaWith, viaCfg]) {
                for (let v of r) {
                    assert.ok(!String(v).includes(S), String(v))
                }
                assert.equal(r[0], '***')
            }
            assert.equal(maskDiagText(T, getDiagSecrets(WRONG[name]())), '***')
        })
    }

    it('undefined and null count as not given', function() {
        for (let v of [undefined, null]) {
            let r = outs((funLog) => getDiag({ funLog }, {}).with(v))
            assert.deepEqual(r, [T, T, T, T])
            assert.equal(maskDiagText(T, getDiagSecrets(v)), T)
        }
        assert.equal(maskDiagText(T, getDiagSecrets()), T)
    })

    it('an object keeps working whatever its prototype', function() {
        class Src {
            constructor() {
                this.values = [S]
            }
        }
        class Tagged extends Src {
            get [Symbol.toStringTag]() {
                return 'Tagged'
            }
        }
        let rows = [
            { values: [S] },
            { values: S },
            Object.assign(Object.create(null), { values: [S] }),
            new Src(),
            new Tagged(),
            Object.assign(new URLSearchParams('a=1'), { values: [S] }), //自有之已知鍵蓋過原型上之同名方法
            vm.runInNewContext(`({ values: ['${S}'] })`),
        ]
        for (let src of rows) {
            let r = outs((funLog) => getDiag({ funLog }, {}).with(src))
            assert.deepEqual(r, ['x *** y', 'x *** y', 'x *** y', 'x *** y'])
        }
        assert.deepEqual(outs((funLog) => getDiag({ funLog }, {}).with({})), [T, T, T, T])
    })

    //KEYS, 來源物件之已知鍵
    let KEYS = ['urls', 'conns', 'username', 'password', 'paths', 'values', 'cookies']

    it('a known key with a value of a wrong type hides every output', function() {
        let vals = [{ a: S }, {}, () => S, true, false, Symbol('s'), new Set([S]), new Map([[S, 1]]), new Date(0), new Uint8Array([1]), Promise.resolve(S), new Boolean(true)] // eslint-disable-line no-new-wrappers
        for (let k of KEYS) {
            for (let v of vals) {
                let src = { password: 'okPw1234', [k]: v } //其他鍵可用者亦同
                assert.deepEqual([maskDiagText(T, getDiagSecrets(src)), maskDiagErr(T, getDiagSecrets(src)), getDiag({}, {}).with(src).mask(T)], ['***', '***', '***'], `${k} ${typeof v}`)
            }
        }
    })

    it('a known key that is not given, or is a string or number of any kind, does not hide the output', function() {
        for (let k of KEYS) {
            for (let v of [undefined, null, '', 'zzz9999', 98765, 0, NaN, Infinity, BigInt(98765), new String('zzz9999'), new Number(98765), [], ['zzz9999', null, { a: S }]]) { // eslint-disable-line no-new-wrappers
                let src = { [k]: v }
                let hide = k === 'cookies' && Array.isArray(v) && v.length > 0 //cookies之陣列內有物件者整段遮蔽(規則38)
                let t = hide ? '***' : T
                assert.deepEqual([maskDiagText(T, getDiagSecrets(src)), getDiag({}, {}).with(src).mask(T)], [t, t], k)
            }
        }
        //陣列內之元素轉不成字串者略過(已知限制), 其餘照列
        assert.equal(maskDiagText(T, getDiagSecrets({ values: [{ a: 1 }, S] })), 'x *** y')
    })

    it('getDiagSecrets reads only its own keys of a whole settings object, with or without an account', function() {
        let conn = { hostname: 'h.example', port: 21, transportation: 'FTP', keepAlive: true, fun: () => {}, nested: { a: 1 } }
        assert.equal(maskDiagText(T, getDiagSecrets(conn)), T)
        assert.equal(maskDiagText(T, getDiagSecrets({ ...conn, username: undefined, password: null })), T)
        assert.equal(maskDiagText(T, getDiagSecrets({ ...conn, username: 'u1', password: S })), 'x *** y')
        assert.deepEqual(outs((funLog) => getDiag({ funLog }, { secrets: getDiagSecrets(conn) })), [T, T, T, T])
    })

    it('diag.with hides every output when the source has another own key with a value', function() {
        let ran = 0 //存取器執行之次數: 於其內拋錯者會被接住而看不出
        let getToken = () => {
            ran++
            return S
        }
        let bads = [
            { token: S },
            { value: [S] },
            { values: [S], token: 'other' },
            { hostname: 'h.example', port: 21 },
            { Values: [S] },
            { [Symbol('k')]: S },
            { other: false },
            { other: '' },
            Object.defineProperty({}, 'token', { enumerable: true, get: getToken }),
        ]
        for (let src of bads) {
            for (let v of outs((funLog) => getDiag({ funLog }, {}).with(src))) {
                assert.ok(!String(v).includes(S), String(v))
            }
            assert.equal(getDiag({}, {}).with(src).mask(T), '***')
            assert.equal(getDiag({}, {}).with(src).with({ values: [S] }).mask(T), '***', 'a later source does not undo it')
        }
        assert.equal(ran, 0, 'must not run a getter')
    })

    it('diag.with ignores another key that has no value, is not enumerable or is inherited', function() {
        let oks = [
            { values: [S], token: undefined, other: null },
            Object.defineProperty({ values: [S] }, '__ob__', { enumerable: false, value: {} }),
            Object.assign(Object.create({ token: 'inherited' }), { values: [S] }),
        ]
        for (let src of oks) {
            assert.deepEqual(outs((funLog) => getDiag({ funLog }, {}).with(src)), ['x *** y', 'x *** y', 'x *** y', 'x *** y'])
        }
    })

    it('diag.with does not touch the traps of a proxy source', function() {
        //陷阱內拋錯會被diag.with接住而同樣輸出***, 故另計次
        let n = 0
        let trap = () => {
            n++
            throw new Error('must not run a trap')
        }
        let src = new Proxy({ values: [S] }, { ownKeys: trap, get: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap })
        assert.deepEqual([getDiag({}, {}).with(src).mask(T), n], ['***', 0])
    })

    it('diag.with does not list the keys of a source that is not an object of sources', function() {
        //大型Buffer之自有鍵數即位元組數, 逐一列舉會長時間占住執行緒; 不以耗時判定, 改查有無列舉其鍵
        let ownKeys = Reflect.ownKeys
        let bufs = [Buffer.alloc(16, 's'), new Uint8Array(16), [S]]
        let listed = 0
        Reflect.ownKeys = (o) => {
            listed += bufs.includes(o) ? 1 : 0
            return ownKeys(o)
        }
        let rs
        try {
            rs = bufs.map((src) => getDiag({}, {}).with(src).mask(T))
        }
        finally {
            Reflect.ownKeys = ownKeys
        }
        assert.deepEqual([rs, listed], [['***', '***', '***'], 0])
    })

    it('a wrong extra source hides the output even when the base has secrets', function() {
        let diag = getDiag({}, { secrets: getDiagSecrets({ password: 'basePw99' }) })
        assert.equal(diag.with([S]).mask(`basePw99 ${S}`), '***')
        assert.equal(diag.with({ values: [S] }).mask(`basePw99 ${S}`), '*** ***')
        assert.equal(diag.mask('a basePw99'), 'a ***', 'the base is unchanged')
    })

})
