import assert from 'assert/strict'
import getOptReader from '../src/getOptReader.mjs'
import chkValues from '../src/chkValues.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { revoked, boom } from './tools/hostileValues.mjs'


//getOptReader之ropt.prefix(規則21)、ropt.rejectUnknown(規則22)、rd.assertOpt(規則23)、rd.rest(規則24)
//  規則見sgud/rule/rulebook_optreader_ext.md R-OPT-READER-01; 行為表之每列至少一案(以【表】標示)
//  未給新選項時之既有行為由test/getOptReader.test.mjs、getOptReaderEnumPath.test.mjs、getOptReaderRemoved.test.mjs之既有案(全數未改)證明


let SECRET = 'SECRET-value-in-opt'
let isStr = (v) => typeof v === 'string'


//msgOf, 執行f並回傳其拋出之訊息(未拋錯回'(未拋錯)'); 拋出者須為Error
let msgOf = (f) => {
    try {
        f()
    }
    catch (err) {
        assert.equal(err instanceof Error, true)
        return err.message
    }
    return '(未拋錯)'
}


//Cls, 類別實例(非一般物件)
class Cls {
    constructor(o) {
        Object.assign(this, o)
    }
}


//badOpts, opt給了而非一般物件或不可讀者, 第二欄為rd.opt
let badOpts = [
    ['陣列', [], 'invalid'],
    ['函數', () => 1, 'invalid'],
    ['字串', 'abc', 'invalid'],
    ['數字', 5, 'invalid'],
    ['布林', true, 'invalid'],
    ['類別實例', new Cls({ a: 1 }), 'invalid'],
    ['Map', new Map([['a', 1]]), 'invalid'],
    ['已撤銷之Proxy', revoked({}), 'unreadable'],
    ['getPrototypeOf陷阱拋錯之Proxy', new Proxy({}, { getPrototypeOf: boom }), 'unreadable'],
]


//withGet, 於o定義自有可列舉存取器, 計數存於回傳之cnt.n
let withGet = (o, key, f) => {
    let cnt = { n: 0 }
    Object.defineProperty(o, key, {
        get() {
            cnt.n++
            return f()
        },
        enumerable: true,
        configurable: true
    })
    return cnt
}


describe(`getOptReader ropt.prefix`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    let P = { prefix: 'killPort' }

    it(`【表】因輸入而拋之訊息皆加前綴: strict與其衍生者、opt非一般物件、removed、鍵非字串`, function() {
        let rd = getOptReader('t', { a: 5, p: '', q: 'a/b', n: 'x' }, P)
        assert.deepEqual([
            msgOf(() => rd.strict('a', '', isStr, 'a string')),
            msgOf(() => rd.strictPath('p', './d')),
            msgOf(() => rd.strictPath('q', 'x', { segment: true })).slice(0, 62),
            msgOf(() => rd.strictInt('n', 0, { min: 0 }, 'a non-negative integer')),
            msgOf(() => rd.strictNum('n', 0, { min: 0 }, 'a non-negative number')),
            msgOf(() => rd.strictEnum('n', 'a', ['a', 'b'])),
            msgOf(() => rd.strict(Symbol('s'), '', isStr, 'a string')),
        ], [
            'killPort: invalid opt.a: must be a string',
            'killPort: invalid opt.p: must be a non-empty string',
            'killPort: invalid opt.q: must be a single file or folder name ',
            'killPort: invalid opt.n: must be a non-negative integer',
            'killPort: invalid opt.n: must be a non-negative number',
            `killPort: invalid opt.n: must be one of 'a', 'b'`,
            'killPort: invalid opt.?: must be a string',
        ])
        assert.equal(msgOf(() => getOptReader('t', [], P).strict('a', '', isStr, 'a string')), 'killPort: invalid opt: must be a readable object')
        assert.equal(msgOf(() => getOptReader('t', [], P).strictPath('a', './d')), 'killPort: invalid opt: must be a readable object')
        assert.equal(msgOf(() => getOptReader('t', { o: 1 }, { ...P, removed: { o: 'opt.n' } })), 'killPort: invalid opt.o: removed, use opt.n')
        assert.equal(msgOf(() => getOptReader('t', { o: 1 }, { ...P, name: 'cfg', removed: { o: '' } })), 'killPort: invalid cfg.o: removed')
    })

    it(`【表】程式誤用之訊息不加前綴`, function() {
        let rd = getOptReader('t', { a: 5 }, P)
        assert.deepEqual([
            msgOf(() => rd('a', '')),
            msgOf(() => rd.strict('a', '')),
            msgOf(() => rd.enum('a', '', [])),
            msgOf(() => rd.strictEnum('a', '', 'x')),
            msgOf(() => rd.rest('a')),
            msgOf(() => getOptReader('t', {}, { ...P, rejectUnknown: 1 })),
            msgOf(() => getOptReader('t', {}, { ...P, rejectUnknown: true })),
        ], [
            'invalid check: must be a function',
            'invalid check: must be a function',
            'invalid list: must be a non-empty array',
            'invalid list: must be a non-empty array',
            'invalid omit: must be an array',
            'invalid rejectUnknown: must be a boolean',
            'invalid known: must be an array with at least one non-empty string when rejectUnknown is true',
        ])
    })

    it(`警告不加前綴(已有[tag])`, function() {
        let out = []
        let rd = getOptReader('tg', { a: 5, zz: 1, debug: true, funLog: (m) => out.push(m) }, { ...P, known: ['a'] })
        assert.equal(rd('a', 'd', isStr, 'a string', `'d'`), 'd')
        rd.warn('a', 'a thing')
        assert.deepEqual(out, [
            '[tg] invalid opt.zz: unknown option, ignored',
            `[tg] invalid opt.a: must be a string, using default 'd'`,
            '[tg] invalid opt.a: must be a thing, ignored',
        ])
    })

    it(`【表】prefix非非空字串、以存取器給出、為繼承鍵, 或ropt非一般物件者視為未給, 不加前綴且不拋錯`, function() {
        let acc = {}
        let cnt = withGet(acc, 'prefix', () => 'x')
        let ropts = [undefined, null, {}, { prefix: undefined }, { prefix: null }, { prefix: '' }, { prefix: 5 }, { prefix: {} }, { prefix: ['x'] }, acc, Object.create({ prefix: 'x' }), new Cls({ prefix: 'x' }), revoked({}), 'x']
        for (let ropt of ropts) {
            assert.equal(msgOf(() => getOptReader('t', { a: 5 }, ropt).strict('a', '', isStr, 'a string')), 'invalid opt.a: must be a string')
        }
        assert.equal(cnt.n, 0)
    })

    it(`【表】prefix之換行等控制字元換成?, 至多64字元`, function() {
        assert.equal(msgOf(() => getOptReader('t', { a: 5 }, { prefix: 'kill\nPort\u200b' }).strict('a', '', isStr, 'a string')), 'kill?Port?: invalid opt.a: must be a string')
        assert.equal(msgOf(() => getOptReader('t', { a: 5 }, { prefix: 'p'.repeat(100) }).strict('a', '', isStr, 'a string')), `${'p'.repeat(64)}: invalid opt.a: must be a string`)
    })

    it(`訊息不含傳入之值`, function() {
        let msg = msgOf(() => getOptReader('t', { a: { v: SECRET } }, P).strict('a', '', isStr, 'a string'))
        assert.equal(msg.includes(SECRET), false)
    })

})


describe(`getOptReader ropt.rejectUnknown`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    let R = { known: ['a', 'b'], rejectUnknown: true }
    let MSG = 'invalid opt: must only have keys a, b'
    let MSG_ZZ = `${MSG} (unknown key: zz)` //第一個未宣告之鍵為短識別字者, 於末尾指出
    let mk = (opt, ropt = R) => getOptReader('t', opt, ropt)

    it(`【表】未給、空物件與只含宣告過之鍵(含debug、funLog與removed之鍵)者通過`, function() {
        for (let opt of [undefined, null, {}, { a: 1 }, { a: 1, b: undefined }, { a: 1, debug: false, funLog: null }, Object.assign(Object.create(null), { b: 2 })]) {
            assert.equal(typeof mk(opt), 'function')
        }
        assert.equal(mk({ a: 1 }).read('a'), 1)
        assert.equal(typeof mk({ a: 1, old: undefined, old2: null }, { ...R, removed: { old: 'a', old2: 'b' } }), 'function')
    })

    it(`【表】含未宣告之鍵即拋錯: 只列鍵名不讀值, 值為undefined或getter拋錯者亦拒, 不是識別字之鍵名不指出`, function() {
        assert.equal(msgOf(() => mk({ a: 1, zz: 1 })), MSG_ZZ)
        assert.equal(msgOf(() => mk({ zz: undefined })), MSG_ZZ)
        let o = { a: 1 }
        let cnt = withGet(o, 'zz', boom)
        let cntA = withGet(o, 'b', () => 1)
        assert.equal(msgOf(() => mk(o)), MSG_ZZ)
        assert.deepEqual([cnt.n, cntA.n], [0, 0]) //存取器未被呼叫
        assert.equal(msgOf(() => mk({ [SECRET]: SECRET })), MSG)
    })

    it(`指出第一個未宣告之鍵(依鍵之列舉次序), 限32字元以內之識別字(判定同未宣告鍵之警告); 第一個不合者不指出, 亦不改指其後者`, function() {
        assert.equal(msgOf(() => mk({ a: 1, yy: 1, zz: 1 })), `${MSG} (unknown key: yy)`)
        assert.equal(msgOf(() => mk({ zz: 1, yy: 1 })), MSG_ZZ)
        for (let k of ['$', '_x9', 'A', 'k'.repeat(32), 'constructor', 'toString']) {
            assert.equal(msgOf(() => mk({ [k]: 1 })), `${MSG} (unknown key: ${k})`)
        }
        for (let k of ['', ' ', 'a b', 'a.b', 'a-b', '9x', 'k'.repeat(33), '鍵', 'zz\n', 'a\u0000']) {
            assert.equal(msgOf(() => mk({ [k]: 1, zz: 1 })), MSG, JSON.stringify(k))
        }
        assert.equal(msgOf(() => mk({ zz: 1, 5: 1 })), MSG) //整數鍵先列舉
        assert.equal(msgOf(() => mk(JSON.parse('{"__proto__":1}'))), `${MSG} (unknown key: __proto__)`)
    })

    it(`【表】不可列舉鍵、Symbol鍵與繼承鍵不檢查`, function() {
        let o = Object.defineProperty({ a: 1, [Symbol('zz')]: 1 }, 'zz', { value: 1, enumerable: false })
        assert.equal(typeof mk(o), 'function')
        //一般物件之原型為Object.prototype或null, 故繼承鍵以於Object.prototype暫增一可列舉鍵構造
        Object.defineProperty(Object.prototype, 'zzInherited', { value: 1, enumerable: true, configurable: true }) // eslint-disable-line no-extend-native
        try {
            assert.equal(typeof mk({ a: 1 }), 'function')
        }
        finally {
            delete Object.prototype.zzInherited
        }
    })

    it(`【表】自有鍵之列舉拋錯者同樣拒絕`, function() {
        assert.equal(msgOf(() => mk(new Proxy({ a: 1 }, { ownKeys: boom }))), MSG)
    })

    for (let [lab, opt] of badOpts) {
        it(`【表】opt為${lab}: 拋must be a readable object`, function() {
            assert.equal(msgOf(() => mk(opt)), 'invalid opt: must be a readable object')
        })
    }

    it(`【表】name與prefix皆反映於訊息`, function() {
        let ropt = { ...R, name: 'cfg', prefix: 'fun' }
        assert.equal(msgOf(() => mk({ zz: 1 }, ropt)), 'fun: invalid cfg: must only have keys a, b (unknown key: zz)')
        assert.equal(msgOf(() => mk([], ropt)), 'fun: invalid cfg: must be a readable object')
    })

    it(`先後: removed之鍵與未宣告之鍵並存時先拋removed`, function() {
        let ropt = { ...R, removed: { old: 'opt.a' } }
        assert.equal(msgOf(() => mk({ zz: 1, old: 1 }, ropt)), 'invalid opt.old: removed, use opt.a')
        assert.equal(msgOf(() => mk({ zz: 1, old: null }, ropt)), MSG_ZZ)
        assert.equal(msgOf(() => mk({ old: null, zz: 1 }, ropt)), MSG_ZZ) //removed之鍵不算未宣告
    })

    it(`拋錯時opt.debug為true亦無任何警告; 通過者不提示未宣告之鍵`, function() {
        let out = []
        let funLog = (m) => out.push(m)
        assert.equal(msgOf(() => mk({ a: 1, zz: 1, debug: true, funLog })), MSG_ZZ)
        assert.deepEqual(out, [])
        mk({ a: 1, debug: true, funLog })
        assert.deepEqual(out, [])
        mk({ a: 1, zz: 1, debug: true, funLog }, { known: ['a', 'b'] }) //對照: 未啟用者只提示
        assert.deepEqual(out, ['[t] invalid opt.zz: unknown option, ignored'])
    })

    it(`rejectUnknown為false、undefined、null或未給者不拒絕`, function() {
        for (let v of [false, undefined, null]) {
            assert.equal(typeof mk({ zz: 1 }, { known: ['a'], rejectUnknown: v }), 'function')
            assert.equal(typeof mk({ zz: 1 }, { rejectUnknown: v }), 'function') //未啟用者不要求known
        }
        assert.equal(typeof mk({ zz: 1 }, { known: ['a'] }), 'function')
    })

    it(`自有鍵rejectUnknown存在而讀不出布林者拋錯, 不靜默當成未啟用: 非布林、存取器(不呼叫)、ropt非一般物件; 不論opt為何`, function() {
        let acc = { known: ['a'] }
        let cnt = withGet(acc, 'rejectUnknown', () => true)
        let fn = Object.assign(() => 1, { known: ['a'], rejectUnknown: true })
        let ropts = [
            ...[1, 0, '', 'true', {}, [], () => true, NaN, Symbol('s')].map((v) => ({ known: ['a'], rejectUnknown: v })),
            acc,
            new Cls({ known: ['a'], rejectUnknown: true }),
            new Cls({ known: ['a'], rejectUnknown: false }),
            Object.assign([], { known: ['a'], rejectUnknown: true }),
            fn,
        ]
        for (let ropt of ropts) {
            for (let opt of [undefined, {}, { a: 1 }, []]) {
                assert.equal(msgOf(() => mk(opt, ropt)), 'invalid rejectUnknown: must be a boolean')
            }
        }
        assert.equal(cnt.n, 0)
    })

    it(`無自有鍵rejectUnknown(繼承鍵、原始值)或連自有鍵都無法查詢(已撤銷之Proxy)之ropt同其他選項視為未給`, function() {
        for (let ropt of [Object.create({ rejectUnknown: true }), new Cls({ known: ['a'] }), 'abc', 5, revoked({})]) {
            assert.equal(typeof mk({ zz: 1 }, ropt), 'function')
        }
    })

    it(`為true時known須為至少一個非空字串之陣列, 否則拋錯; 先於removed與opt之判定`, function() {
        let msg = 'invalid known: must be an array with at least one non-empty string when rejectUnknown is true'
        let acc = { rejectUnknown: true }
        let cnt = withGet(acc, 'known', () => ['a'])
        let knowns = [undefined, null, 'a', { 0: 'a', length: 1 }, [], [1, 2], [''], [null], revoked([]), new Proxy(['a'], { get: boom }), Object.defineProperty(['a'], '1', { get: boom, enumerable: true })]
        for (let ropt of [{ rejectUnknown: true }, acc, ...knowns.map((known) => ({ rejectUnknown: true, known }))]) {
            for (let opt of [undefined, { a: 1 }, [], { old: 1 }]) {
                assert.equal(msgOf(() => mk(opt, ropt)), msg)
            }
        }
        assert.equal(msgOf(() => mk({ old: 1 }, { rejectUnknown: true, removed: { old: 'x' } })), msg)
        assert.equal(cnt.n, 0) //known以存取器給出者不呼叫
    })

    it(`known之非字串與空字串元素不列入訊息; 不套用警告用之1024個上限; 清單過長者只列放得下之完整鍵名並註明尚餘幾個`, function() {
        assert.equal(msgOf(() => mk({ zz: 1 }, { rejectUnknown: true, known: [1, 'a', '', null, 'b'] })), MSG_ZZ)
        let known = Array.from({ length: 3000 }, (_, i) => `k${i}`)
        assert.equal(typeof mk({ k0: 1, k1500: 1, k2999: 1 }, { rejectUnknown: true, known }), 'function')
        let msg = msgOf(() => mk({ k2999: 1, k3000: 1 }, { rejectUnknown: true, known }))
        let nk = 0
        while (known.slice(0, nk + 1).join(', ').length <= 1000) {
            nk++
        }
        assert.ok(nk > 100 && nk < 3000)
        assert.equal(msg, `invalid opt: must only have keys ${known.slice(0, nk).join(', ')} and ${3000 - nk} more (unknown key: k3000)`)
        //恰為1000字元者全列, 多1字元即截去最後一個; 空字串不計入尚餘之個數
        let listOf = (known) => msgOf(() => mk({ 'a b': 1 }, { rejectUnknown: true, known })).slice('invalid opt: must only have keys '.length)
        let ka = 'a'.repeat(498)
        assert.equal(listOf([ka, 'b'.repeat(500)]), `${ka}, ${'b'.repeat(500)}`)
        assert.equal(listOf([ka, 'b'.repeat(501), '', 'c']), `${ka} and 2 more`)
        assert.equal(listOf(['a'.repeat(1001), 'b']), `${'a'.repeat(1000)} and 1 more`) //至少呈現第1個
        //debug為true時亦不把超出上限之宣告鍵提示為未宣告
        let out = []
        mk({ k2999: 1, debug: true, funLog: (m) => out.push(m) }, { rejectUnknown: true, known })
        assert.deepEqual(out, [])
        //宣告清單之鍵名經淨化
        assert.equal(msgOf(() => mk({ zz: 1 }, { rejectUnknown: true, known: ['a\nb'] })), 'invalid opt: must only have keys a?b (unknown key: zz)')
    })

})


describe(`getOptReader rd.assertOpt`, function() {

    it(`【表】opt未給或為一般物件(含原型為null者)回傳rd(同一參照), 不讀任何鍵`, function() {
        for (let opt of [undefined, null, {}, { a: 1 }, Object.create(null)]) {
            let rd = getOptReader('t', opt)
            assert.equal(rd.assertOpt(), rd)
        }
        let o = {}
        let cnt = withGet(o, 'a', boom)
        let rd = getOptReader('t', o)
        assert.equal(rd.assertOpt(), rd)
        assert.equal(cnt.n, 0)
    })

    for (let [lab, opt, st] of badOpts) {
        it(`【表】opt為${lab}: 拋must be a readable object(與rd.strict同一訊息), 受name與prefix影響`, function() {
            let rd = getOptReader('t', opt)
            assert.equal(rd.opt, st)
            assert.equal(msgOf(() => rd.assertOpt()), 'invalid opt: must be a readable object')
            assert.equal(msgOf(() => rd.assertOpt()), msgOf(() => rd.strict('a', 1, () => true, 'x')))
            assert.equal(msgOf(() => getOptReader('t', opt, { name: 'cfg' }).assertOpt()), 'invalid cfg: must be a readable object')
            assert.equal(msgOf(() => getOptReader('t', opt, { name: 'cfg', prefix: 'fun' }).assertOpt()), 'fun: invalid cfg: must be a readable object')
        })
    }

    it(`陣列之元素為存取器者, 拋錯前不呼叫`, function() {
        let arr = [1]
        let cnt = withGet(arr, '0', boom)
        assert.equal(msgOf(() => getOptReader('t', arr).assertOpt()), 'invalid opt: must be a readable object')
        assert.equal(cnt.n, 0)
    })

    it(`JSDoc範例: 陣列型之鍵以assertOpt與chkValues判定, 給錯即拒(含opt本身給錯與getter拋錯), 取得者為副本`, function() {
        let readNames = (opt) => {
            let rda = getOptReader('w-demo run', opt).assertOpt()
            if (rda.status('names') === 'absent') {
                return []
            }
            let r = chkValues(rda.read('names'), 'S1', 'opt.names', { nonEmpty: true })
            if (!r.ok) {
                throw new Error(r.msg)
            }
            return r.vs
        }
        let src = ['a', 'b']
        let vs = readNames({ names: src })
        src.push('')
        assert.deepEqual(vs, ['a', 'b'])
        assert.deepEqual([readNames({}), readNames(undefined), readNames({ names: null })], [[], [], []])
        assert.equal(msgOf(() => readNames({ names: ['a', ''] })), 'invalid opt.names[1]: must be a non-empty string')
        assert.equal(msgOf(() => readNames({ names: [] })), 'invalid opt.names: must be a non-empty array')
        let bad = {}
        withGet(bad, 'names', boom)
        assert.equal(msgOf(() => readNames(bad)), 'invalid opt.names: must be a non-empty array')
        assert.equal(msgOf(() => readNames(['a'])), 'invalid opt: must be a readable object')
    })

})


describe(`getOptReader rd.rest`, function() {

    let MSGK = (k) => `invalid opt.${k}: must be a readable value`

    it(`【表】一般之鍵帶入(淺層參照), 值為undefined、null者照帶, debug與funLog照帶, 去掉omit所列`, function() {
        let h = { x: 1 }
        let funLog = () => {}
        let opt = { fd: 'a', h, un: undefined, nul: null, debug: false, funLog }
        let rd = getOptReader('t', opt)
        let r = rd.rest()
        assert.deepEqual(r, { fd: 'a', h, un: undefined, nul: null, debug: false, funLog })
        assert.deepEqual([r.h === h, r.funLog === funLog, Object.getPrototypeOf(r) === Object.prototype], [true, true, true])
        assert.deepEqual(Object.keys(r), Object.keys(opt))
        assert.deepEqual(Object.getOwnPropertyDescriptor(r, 'fd'), { value: 'a', writable: true, enumerable: true, configurable: true })
        assert.deepEqual(rd.rest(['fd', 'debug', 'funLog']), { h, un: undefined, nul: null })
        assert.deepEqual(rd.rest(undefined), r)
        assert.deepEqual(rd.rest(null), r)
        assert.deepEqual(rd.rest([]), r)
    })

    for (let [lab, opt] of [['undefined', undefined], ['null', null], ...badOpts]) {
        it(`【表】opt為${lab}: 回{}`, function() {
            assert.deepEqual(getOptReader('t', opt).rest(), {})
        })
    }

    it(`【表】每鍵只讀原opt一次: 已讀過者不再呼叫getter, 未讀過者只讀一次, 多次rest共用`, function() {
        let o = {}
        let ca = withGet(o, 'a', () => 1)
        let cb = withGet(o, 'b', () => 2)
        let cz = withGet(o, 'z', () => 3)
        let rd = getOptReader('t', o)
        assert.equal(rd.read('a'), 1)
        assert.deepEqual(rd.rest(['z']), { a: 1, b: 2 })
        assert.deepEqual(rd.rest(['z']), { a: 1, b: 2 })
        assert.deepEqual([ca.n, cb.n, cz.n], [1, 1, 0]) //omit所列者不讀
    })

    it(`【表】鍵名'__proto__'以自有屬性帶入, 不改原型`, function() {
        let opt = JSON.parse('{"__proto__":{"x":1},"a":1}')
        let r = getOptReader('t', opt).rest()
        assert.equal(Object.getPrototypeOf(r), Object.prototype)
        assert.deepEqual(Object.keys(r), ['__proto__', 'a'])
        assert.deepEqual(Object.getOwnPropertyDescriptor(r, '__proto__').value, { x: 1 })
        assert.deepEqual(getOptReader('t', opt).rest(['__proto__']), { a: 1 })
    })

    it(`【表】不可列舉鍵、Symbol鍵與繼承鍵不帶; 鍵之列舉拋錯回{}`, function() {
        let o = Object.defineProperty({ a: 1, [Symbol('s')]: 1 }, 'zz', { value: 1, enumerable: false })
        let r = getOptReader('t', o).rest()
        assert.deepEqual(Reflect.ownKeys(r), ['a'])
        assert.deepEqual(getOptReader('t', new Proxy({ a: 1 }, { ownKeys: boom })).rest(), {})
    })

    it(`【表】omit之非字串元素略過; 給了而非陣列(含讀取拋錯)拋錯, 不論opt為何`, function() {
        assert.deepEqual(getOptReader('t', { 1: 'x', a: 1, b: 2 }).rest([1, null, 'a', Symbol('b')]), { 1: 'x', b: 2 })
        for (let omit of ['a', 0, false, {}, () => 1, new Set(['a']), revoked([]), new Proxy(['a'], { get: boom })]) {
            for (let opt of [{ a: 1 }, undefined, []]) {
                assert.equal(msgOf(() => getOptReader('t', opt).rest(omit)), 'invalid omit: must be an array')
            }
        }
    })

    it(`【表】讀取拋錯之鍵帶為會拋錯之自有可列舉存取器: 固定訊息, 不含原錯誤之文字, 受name與prefix影響, 其餘鍵照帶`, function() {
        let mkOpt = () => {
            let o = { a: 1 }
            let cnt = withGet(o, 'bad', () => {
                throw new Error(SECRET)
            })
            return { o: Object.assign(o, { b: 2 }), cnt }
        }
        let { o, cnt } = mkOpt()
        let r = getOptReader('t', o).rest()
        assert.deepEqual(Object.keys(r), ['a', 'bad', 'b'])
        assert.deepEqual([r.a, r.b], [1, 2])
        let d = Object.getOwnPropertyDescriptor(r, 'bad')
        assert.deepEqual([typeof d.get, d.set, d.enumerable, d.configurable], ['function', undefined, true, true])
        assert.equal(msgOf(() => r.bad), MSGK('bad'))
        assert.equal(msgOf(() => ({ ...r })), MSGK('bad')) //直接展開會拋(JSDoc規則24)
        assert.equal(msgOf(() => Object.assign({}, r)), MSGK('bad'))
        assert.equal(cnt.n, 1) //原opt之getter只呼叫一次
        assert.deepEqual({ ...getOptReader('t', o).rest(['bad']) }, { a: 1, b: 2 })
        let r2 = getOptReader('t', mkOpt().o, { name: 'cfg', prefix: 'fun' }).rest()
        assert.equal(msgOf(() => r2.bad), 'fun: invalid cfg.bad: must be a readable value')
        //描述子之讀取拋錯(Proxy陷阱)者, 鍵之列舉亦經同一陷阱而拋錯, 回{}
        assert.deepEqual(getOptReader('t', new Proxy({ a: 1 }, { getOwnPropertyDescriptor: boom })).rest(), {})
    })

    it(`轉交下層之結果與直接傳入opt相同: 一般之鍵取預設, 嚴格之鍵(寫入目標)照拒`, function() {
        let lower = (opt) => {
            let rd = getOptReader('lower', opt)
            let useIt = rd('flag', 'dflt', (v) => typeof v === 'boolean', 'a boolean')
            return [useIt, rd.strictPath('fdOut', './default-out')]
        }
        let mkOpt = (key) => {
            let o = { own: 1 }
            withGet(o, key, boom)
            return o
        }
        for (let conv of [(o) => o, (o) => getOptReader('upper', o).rest(['own'])]) {
            assert.deepEqual(lower(conv(mkOpt('flag'))), ['dflt', './default-out'])
            assert.equal(msgOf(() => lower(conv(mkOpt('fdOut')))), 'invalid opt.fdOut: must be a non-empty string')
            assert.deepEqual(lower(conv({ own: 1, fdOut: './x', flag: true })), [true, './x'])
        }
    })

    it(`【表】每次呼叫回傳新物件: 改動其內容不影響opt、讀取器與下一次rest`, function() {
        let opt = { a: 1, b: 2 }
        let rd = getOptReader('t', opt)
        let r1 = rd.rest()
        r1.a = 9
        r1.c = 3
        delete r1.b
        assert.deepEqual([opt, rd.read('a'), rd.rest()], [{ a: 1, b: 2 }, 1, { a: 1, b: 2 }])
    })

    it(`【表】鍵數不設上限: 逾1024個鍵全部帶入`, function() {
        let opt = {}
        for (let i = 0; i < 2000; i++) {
            opt[`k${i}`] = i
        }
        assert.deepEqual(getOptReader('t', opt).rest(), opt)
        assert.equal(Object.keys(getOptReader('t', opt).rest(['k0', 'k1999'])).length, 1998)
    })

})
