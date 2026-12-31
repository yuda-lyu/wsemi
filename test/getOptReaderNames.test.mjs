import assert from 'assert/strict'
import getOptReader from '../src/getOptReader.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { revoked, boom } from './tools/hostileValues.mjs'


//getOptReader之陣列個數上限(規則25之max)、長名稱(規則19)、嚴格讀取布林與函數與一般物件(規則30)、說明文字之組成時點(規則31)、單一值之完整名稱(規則32)、依鍵表取快照(規則33); 規則見sgud/rule/rulebook_optreader_ext.md
//  標【對照】者為改前改後皆成立之案, 其餘於改前之src皆紅


let SECRET = 'SECRET-value-in-opt'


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


//withGetter, 於target加上以get讀取之自有可列舉鍵
let withGetter = (target, key, get) => Object.defineProperty(target, key, { get, enumerable: true, configurable: true })


//counting, 記錄元素讀取次數之陣列(Proxy)
let counting = (arr) => {
    let st = { reads: 0 }
    st.v = new Proxy(arr, {
        get: (t, k) => {
            if (typeof k === 'string' && /^\d+$/.test(k)) {
                st.reads++
            }
            return t[k]
        },
    })
    return st
}


describe(`getOptReader之個數上限、完整名稱、嚴格讀取之種類與依鍵表取快照`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    describe(`規則25 spec.max`, function() {

        it(`個數恰為max者通過, 多一個即不合且不讀取任何元素`, function() {
            for (let name of ['arr', 'strictArr']) {
                let ok = counting([1, 2])
                let over = counting([1, 2, 3])
                assert.deepEqual(getOptReader('t', { a: ok.v })[name]('a', null, { max: 2 }), [1, 2])
                assert.equal(ok.reads, 2)
                if (name === 'arr') {
                    assert.equal(getOptReader('t', { a: over.v }).arr('a', 'def', { max: 2 }), 'def')
                }
                else {
                    assert.equal(msgOf(() => getOptReader('t', { a: over.v }).strictArr('a', null, { max: 2 })), 'invalid opt.a: must be an array with at most 2 elements')
                }
                assert.equal(over.reads, 0)
            }
        })

        it(`max為0只收空陣列; 稀疏陣列以length計`, function() {
            assert.deepEqual(getOptReader('t', { a: [] }).strictArr('a', null, { max: 0 }), [])
            assert.equal(msgOf(() => getOptReader('t', { a: [1] }).strictArr('a', null, { max: 0 })), 'invalid opt.a: must be an array with at most 0 elements')
            let sparse = []
            sparse.length = 5
            assert.equal(msgOf(() => getOptReader('t', { a: sparse }).strictArr('a', null, { max: 4 })), 'invalid opt.a: must be an array with at most 4 elements')
        })

        it(`自動組成之描述: 只列有限制者, 個數為1用單數`, function() {
            let m = (spec, v) => msgOf(() => getOptReader('t', { a: v }).strictArr('a', null, spec))
            assert.equal(m({ max: 1 }, [1, 2]), 'invalid opt.a: must be an array with at most 1 element')
            assert.equal(m({ min: 1, max: 5 }, []), 'invalid opt.a: must be an array with at least 1 element and at most 5 elements')
            assert.equal(m({ min: 2, max: 1 }, [1]), 'invalid opt.a: must be an array with at least 2 elements and at most 1 element')
            assert.equal(m({ max: 2 }, 'x'), 'invalid opt.a: must be an array with at most 2 elements')
        })

        it(`給了desc者用之; take只減少讀取, max仍以整個陣列之長度計`, function() {
            assert.equal(msgOf(() => getOptReader('t', { a: [1, 2, 3] }).strictArr('a', null, { max: 2 }, 'at most 2 ids')), 'invalid opt.a: must be at most 2 ids')
            assert.equal(msgOf(() => getOptReader('t', { a: [1, 2, 3] }).strictArr('a', null, { max: 2, take: 1 })), 'invalid opt.a: must be an array with at most 2 elements')
            assert.deepEqual(getOptReader('t', { a: [1, 2] }).strictArr('a', null, { max: 2, take: 1 }), [1])
        })

        it(`數字字串與未給: '2'視為2, undefined與null為不限`, function() {
            assert.equal(msgOf(() => getOptReader('t', { a: [1, 2, 3] }).strictArr('a', null, { max: '2' })), 'invalid opt.a: must be an array with at most 2 elements')
            for (let max of [undefined, null]) {
                assert.deepEqual(getOptReader('t', { a: [1, 2, 3] }).strictArr('a', null, { max }), [1, 2, 3])
            }
        })

        it(`程式誤用: 非非負整數者於呼叫當下拋錯, 不論該鍵有無給、opt為何`, function() {
            for (let max of [-1, 1.5, 'x', NaN, Infinity, {}, true]) {
                for (let opt of [undefined, {}, { a: [1] }, ['x']]) {
                    for (let name of ['arr', 'strictArr']) {
                        assert.equal(msgOf(() => getOptReader('t', opt)[name]('a', null, { max })), 'invalid max: must be a non-negative integer')
                    }
                }
            }
        })

        it(`【對照】min與元素檢測之訊息不變`, function() {
            assert.equal(msgOf(() => getOptReader('t', { a: [] }).strictArr('a', null, { min: 1 })), 'invalid opt.a: must be an array with at least 1 element')
            assert.equal(msgOf(() => getOptReader('t', { a: 1 }).strictArr('a', null)), 'invalid opt.a: must be an array')
        })

    })

    describe(`規則30 rd.strictBol、rd.strictFun、rd.strictObj`, function() {

        class K {}
        let f = () => 1
        let o = { id: 1 }
        let bare = Object.assign(Object.create(null), { id: 2 })
        let kinds = [
            ['strictBol', 'a boolean', [true, false], ['true', 0, 1, {}, f, new Boolean(true)]], // eslint-disable-line no-new-wrappers
            ['strictFun', 'a function', [f, K, async () => {}, function* () {}], [true, 'f', {}, [], { call: f }]],
            ['strictObj', 'a readable object', [o, {}, bare], [[], f, new K(), new Map(), new Date(0), 'x', 1, true, revoked({})]],
        ]
        for (let [name, desc, oks, ngs] of kinds) {

            it(`rd.${name}: 有效者原樣回傳, 其餘拋'invalid opt.a: must be ${desc}'`, function() {
                for (let v of oks) {
                    assert.ok(getOptReader('t', { a: v })[name]('a', 'def') === v)
                }
                for (let v of ngs) {
                    assert.equal(msgOf(() => getOptReader('t', { a: v })[name]('a', null)), `invalid opt.a: must be ${desc}`)
                }
            })

            it(`rd.${name}: 未給原樣回傳def(不檢測); 讀取拋錯、opt給錯、key非字串者同rd.strict`, function() {
                for (let opt of [undefined, null, {}, { a: undefined }, { a: null }]) {
                    assert.equal(getOptReader('t', opt)[name]('a', 'def'), 'def')
                }
                assert.equal(msgOf(() => getOptReader('t', withGetter({}, 'a', boom))[name]('a', null)), `invalid opt.a: must be ${desc}`)
                assert.equal(msgOf(() => getOptReader('t', ['x'])[name]('a', null)), 'invalid opt: must be a readable object')
                assert.equal(msgOf(() => getOptReader('t', {})[name](Symbol('a'), null)), `invalid opt.?: must be ${desc}`)
                assert.equal(msgOf(() => getOptReader('t', { a: 'x' }, { prefix: 'fn', name: 'cfg' })[name]('a', null)), `fn: invalid cfg.a: must be ${desc}`)
            })

        }

    })

    describe(`規則31 說明文字只於須輸出時才組成`, function() {

        //items, 被轉為文字之次數可計之清單: 以字串以外之元素無法計次, 改以desc之淨化次數不可觀察, 故以清單長度與耗時無關之方式驗: 有效值於未開debug時不得呼叫String.prototype.slice
        let spySlice = (fn) => {
            let org = String.prototype.slice
            let n = 0
            String.prototype.slice = function(...a) { // eslint-disable-line no-extend-native
                n++
                return org.apply(this, a)
            }
            try {
                fn()
            }
            finally {
                String.prototype.slice = org // eslint-disable-line no-extend-native
            }
            return n
        }

        it(`rd.enum: 值有效, 或無效而未開debug者, 皆不組說明文字; 開debug而無效者才組`, function() {
            let list = ['day', 'hr', 'min']
            let rd = getOptReader('t', { a: 'hr', b: 'zz' })
            assert.equal(spySlice(() => assert.equal(rd.enum('a', 'day', list), 'hr')), 0)
            assert.equal(spySlice(() => assert.equal(rd.enum('b', 'day', list), 'day')), 0)
            assert.equal(spySlice(() => assert.equal(rd.enum('none', 'day', list), 'day')), 0)
            let logs = []
            let rdd = getOptReader('t', { b: 'zz', debug: true, funLog: (msg) => logs.push(msg) })
            assert.ok(spySlice(() => rdd.enum('b', 'day', list)) > 0) //對照: 計數器確能看見組字
            assert.deepEqual(logs, [`[t] invalid opt.b: must be one of 'day', 'hr', 'min', using default 'day'`])
        })

        it(`rd.strictEnum: 值有效與未給者不組說明文字`, function() {
            let rd = getOptReader('t', { a: 'hr', b: 'zz' })
            assert.equal(spySlice(() => assert.equal(rd.strictEnum('a', 'day', ['day', 'hr']), 'hr')), 0)
            assert.equal(spySlice(() => assert.equal(rd.strictEnum('none', 'day', ['day', 'hr']), 'day')), 0)
            assert.equal(msgOf(() => rd.strictEnum('b', 'day', ['day', 'hr'])), `invalid opt.b: must be one of 'day', 'hr'`)
        })

        it(`【對照】讀取拋錯者之警告與reason不變`, function() {
            let got = []
            let opt = withGetter({ debug: true, funLog: (msg, info) => got.push([msg, info]) }, 'a', boom)
            assert.equal(getOptReader('t', opt).enum('a', 'x', ['x', 'y']), 'x')
            assert.deepEqual(got, [[`[t] invalid opt.a: must be one of 'x', 'y', using default 'x'`, { fn: 't', reason: 'unreadable', key: 'a' }]])
        })

    })

    describe(`規則19 名稱至多200字元`, function() {

        it(`200字元者全部呈現, 201字元者截為200; 各種訊息皆同`, function() {
            let n200 = `strategy '${'s'.repeat(188)}'!`
            assert.equal(n200.length, 200)
            for (let name of [n200, `${n200}X`]) {
                let ropt = { name }
                assert.equal(msgOf(() => getOptReader('t', { a: 1 }, ropt).strictBol('a', null)), `invalid ${n200}.a: must be a boolean`)
                assert.equal(msgOf(() => getOptReader('t', [], ropt).assertOpt()), `invalid ${n200}: must be a readable object`)
                assert.equal(msgOf(() => getOptReader('t', { a: '' }, ropt).strictPath('a', null)), `invalid ${n200}.a: must be a non-empty string`)
                assert.equal(msgOf(() => getOptReader('t', { a: 1 }, { ...ropt, removed: { a: 'opt.b' } })), `invalid ${n200}.a: removed, use opt.b`)
            }
        })

        it(`鍵名仍至多64字元(rd.strictPath為60), 前綴仍至多64字元`, function() {
            let k = 'k'.repeat(70)
            let rd = getOptReader('t', { [k]: 1 }, { name: 'n'.repeat(100), prefix: 'p'.repeat(70) })
            let head = `${'p'.repeat(64)}: invalid ${'n'.repeat(100)}`
            assert.equal(msgOf(() => rd.strictBol(k, null)), `${head}.${'k'.repeat(64)}: must be a boolean`)
            assert.equal(msgOf(() => rd.strictPath(k, null)), `${head}.${'k'.repeat(60)}: must be a non-empty string`)
        })

        it(`【對照】未給name而鍵名較長者, rd.strictPath之訊息不變(整串至多64字元)`, function() {
            let k = 'k'.repeat(70)
            assert.equal(msgOf(() => getOptReader('t', { [k]: 1 }).strictPath(k, null)), `invalid opt.${'k'.repeat(60)}: must be a non-empty string`)
        })

    })

    describe(`規則32 ropt.names`, function() {

        let one = (v, name, ropt = {}) => getOptReader('t', { v }, { names: { v: name }, ...ropt })

        it(`各種嚴格讀取之訊息皆用完整名稱, 不加鍵名`, function() {
            let nm = '--phases[0]'
            let rows = [
                [(rd) => rd.strict('v', null, (x) => x === 1, 'one'), 'must be one'],
                [(rd) => rd.strictInt('v', null, {}, 'an integer'), 'must be an integer'],
                [(rd) => rd.strictNum('v', null, {}, 'a valid number'), 'must be a valid number'],
                [(rd) => rd.strictEnum('v', null, ['a']), `must be one of 'a'`],
                [(rd) => rd.strictBol('v', null), 'must be a boolean'],
                [(rd) => rd.strictFun('v', null), 'must be a function'],
                [(rd) => rd.strictObj('v', null), 'must be a readable object'],
                [(rd) => rd.strictArr('v', null), 'must be an array'],
            ]
            for (let [f, tail] of rows) {
                assert.equal(msgOf(() => f(one(SECRET, nm))), `invalid ${nm}: ${tail}`)
            }
            assert.equal(msgOf(() => one('', nm).strictPath('v', null)), `invalid ${nm}: must be a non-empty string`)
            assert.equal(msgOf(() => one(['a', ''], nm).strictArr('v', null, { check: (x) => x !== '', desc: 'a non-empty string' })), `invalid ${nm}[1]: must be a non-empty string`)
            assert.equal(msgOf(() => getOptReader('t', withGetter({}, 'v', boom), { names: { v: nm } }).strictRaw('v')), `invalid ${nm}: must be a readable value`)
        })

        it(`完整名稱至多200字元, 逾64字元者不截短(rd.strictPath亦同, 其未給names者整串至多64字元)`, function() {
            let nm = `--${'n'.repeat(198)}`
            assert.equal(msgOf(() => one('', nm).strictPath('v', null)), `invalid ${nm}: must be a non-empty string`)
            assert.equal(msgOf(() => one('a\u0000b', nm).strictPath('v', null)), `invalid ${nm}: must not contain a NUL character`)
            assert.equal(msgOf(() => one(SECRET, nm).strictBol('v', null)), `invalid ${nm}: must be a boolean`)
        })

        it(`有效者照常轉值, 未給(undefined、null)取def而可由rd.status分辨`, function() {
            assert.equal(one('32', '--n').strictInt('v', 64, { min: 0 }, 'a non-negative integer'), 32)
            for (let v of [undefined, null]) {
                assert.equal(one(v, '--n').strictInt('v', 64, { min: 0 }, 'a non-negative integer'), 64)
                assert.equal(one(v, '--n').status('v'), 'absent')
            }
        })

        it(`只影響所列之鍵; opt本身之訊息仍用name; 前綴照加`, function() {
            let rd = getOptReader('t', { v: 1, w: 1 }, { name: 'cfg', prefix: 'fn', names: { v: 'argv[2]' } })
            assert.equal(msgOf(() => rd.strictBol('v', null)), 'fn: invalid argv[2]: must be a boolean')
            assert.equal(msgOf(() => rd.strictBol('w', null)), 'fn: invalid cfg.w: must be a boolean')
            assert.equal(msgOf(() => getOptReader('t', 5, { names: { v: 'argv[2]' } }).strictBol('v', null)), 'invalid opt: must be a readable object')
        })

        it(`removed、rest與pick所帶存取器之訊息亦用完整名稱`, function() {
            assert.equal(msgOf(() => getOptReader('t', { v: 1 }, { names: { v: '--old' }, removed: { v: '--new' } })), 'invalid --old: removed, use --new')
            let rd = getOptReader('t', withGetter({}, 'v', boom), { names: { v: '--x' } })
            assert.equal(msgOf(() => rd.rest().v), 'invalid --x: must be a readable value')
            assert.equal(msgOf(() => rd.pick(['v']).v), 'invalid --x: must be a readable value')
        })

        it(`警告用完整名稱; 不同名稱各告知一次, 同名稱只一次; funLog之key仍為鍵名`, function() {
            let got = []
            let warnOne = (name) => {
                let rd = getOptReader('t', { v: 'x', debug: true, funLog: (msg, info) => got.push([msg, info.key]) }, { names: { v: name } })
                rd.int('v', 1, {}, 'an integer')
                rd.warn('v', 'sorted')
            }
            for (let name of ['a[0]', 'a[1]', 'a[0]']) {
                warnOne(name)
            }
            assert.deepEqual(got, [
                ['[t] invalid a[0]: must be an integer, using default 1', 'v'],
                ['[t] invalid a[0]: must be sorted, ignored', 'v'],
                ['[t] invalid a[1]: must be an integer, using default 1', 'v'],
                ['[t] invalid a[1]: must be sorted, ignored', 'v'],
            ])
        })

        it(`rd.warn給了lead者之去重亦依完整名稱; names為空字串者之去重同未給names`, function() {
            let got = []
            let warnOne = (names) => getOptReader('t', { debug: true, funLog: (msg) => got.push(msg) }, { names }).warn('v', 'given', undefined, 'missing')
            warnOne({ v: 'a[0]' })
            warnOne({ v: 'a[1]' })
            warnOne({ v: 'a[1]' })
            assert.deepEqual(got, ['[t] missing a[0]: must be given, ignored', '[t] missing a[1]: must be given, ignored'])
            got = []
            warnOne({ v: '' })
            warnOne({ v: 5 })
            warnOne(undefined)
            assert.deepEqual(got, ['[t] missing opt.v: must be given, ignored'])
        })

        it(`【對照】funLog之key至多64字元, 鍵非字串者為'?'; 說明至多200字元`, function() {
            let got = []
            let long = 'k'.repeat(300)
            let rd = getOptReader('t', { [long]: 'x', debug: true, funLog: (msg, info) => got.push(info.key) })
            rd.int(long, 1, {}, 'an integer')
            rd.warn(long, 'sorted')
            rd.warn(5, 'sorted')
            assert.deepEqual(got, ['k'.repeat(64), 'k'.repeat(64), '?'])
            let desc = 'd'.repeat(300)
            assert.equal(msgOf(() => getOptReader('t', { v: 1 }).strict('v', null, () => false, desc)), `invalid opt.v: must be ${'d'.repeat(200)}`)
            assert.equal(msgOf(() => getOptReader('t', { v: 1 }).strict(5, null, () => true, desc)), `invalid opt.?: must be ${'d'.repeat(200)}`)
        })

        it(`名稱淨化且至多200字元; 非字串、空字串、存取器、非一般物件之names視為未給, 不拋錯`, function() {
            assert.equal(msgOf(() => one(1, `a\nb${'x'.repeat(300)}`).strictBol('v', null)), `invalid a?b${'x'.repeat(197)}: must be a boolean`)
            for (let names of [undefined, null, 5, 'v', ['v'], { v: 5 }, { v: '' }, { v: null }, withGetter({}, 'v', () => 'bad'), revoked({}), new Map([['v', 'x']])]) {
                assert.equal(msgOf(() => getOptReader('t', { v: 1 }, { names }).strictBol('v', null)), 'invalid opt.v: must be a boolean')
            }
            assert.equal(msgOf(() => getOptReader('t', { v: 1 }, withGetter({}, 'names', boom)).strictBol('v', null)), 'invalid opt.v: must be a boolean')
        })

    })

    describe(`規則33 rd.pick`, function() {

        it(`不可列舉之鍵亦取得, 次序同keys, 沒有之鍵不帶, 值為undefined與null者照帶; 於新物件皆可列舉`, function() {
            let o = { n: null, u: undefined, a: 1 }
            let ref = { x: 1 }
            Object.defineProperty(o, 'hid', { value: ref })
            let rd = getOptReader('t', o)
            let r = rd.pick(['hid', 'none', 'a', 'u', 'n', 'a'])
            assert.deepEqual(Object.entries(r), [['hid', ref], ['a', 1], ['u', undefined], ['n', null]])
            assert.ok(r.hid === ref)
            assert.equal(Object.getPrototypeOf(r), Object.prototype)
            assert.deepEqual(Object.keys(rd.rest()), ['n', 'u', 'a']) //對照: rest以列舉取鍵
        })

        it(`繼承鍵不帶; debug與funLog須列入keys才帶; '__proto__'為自有屬性`, function() {
            Object.prototype.wb1930Inherited = 1 // eslint-disable-line no-extend-native
            try {
                assert.deepEqual(getOptReader('t', { a: 1 }).pick(['wb1930Inherited', 'a', 'toString']), { a: 1 })
            }
            finally {
                delete Object.prototype.wb1930Inherited
            }
            assert.deepEqual(Object.keys(getOptReader('t', { a: 1, debug: true }).pick(['a'])), ['a'])
            assert.deepEqual(getOptReader('t', { a: 1, debug: true }).pick(['a', 'debug']), { a: 1, debug: true })
            let r = getOptReader('t', JSON.parse('{"__proto__":{"x":1}}')).pick(['__proto__'])
            assert.deepEqual(Object.keys(r), ['__proto__'])
            assert.equal(Object.getPrototypeOf(r), Object.prototype)
        })

        it(`每鍵只讀原opt一次, 其後改寫原opt不影響; 列舉即拋錯之Proxy亦取得`, function() {
            let n = 0
            let o = withGetter({}, 'a', () => {
                n++
                return n
            })
            let rd = getOptReader('t', o)
            assert.deepEqual([rd.pick(['a']).a, rd.pick(['a']).a, rd.read('a'), n], [1, 1, 1, 1])
            let p = new Proxy({ a: 1 }, { ownKeys: boom })
            assert.deepEqual(getOptReader('t', p).pick(['a']), { a: 1 })
            assert.deepEqual(getOptReader('t', p).rest(), {}) //對照
        })

        it(`讀取拋錯之鍵帶為會拋錯之存取器, 轉交下層後嚴格者照拒、寬鬆者取預設`, function() {
            let r = getOptReader('t', withGetter({ b: 2 }, 'a', boom)).pick(['a', 'b'])
            assert.deepEqual(Object.keys(r), ['a', 'b'])
            assert.equal(msgOf(() => r.a), 'invalid opt.a: must be a readable value')
            let rd = getOptReader('t', r)
            assert.equal(rd.int('a', 7, {}, 'an integer'), 7)
            assert.equal(msgOf(() => rd.strictInt('a', 7, {}, 'an integer')), 'invalid opt.a: must be an integer')
        })

        it(`opt未給、非一般物件、不可讀者回{}; 非字串之元素略過; 個數不設上限`, function() {
            for (let opt of [undefined, null, 5, ['a'], new Map([['a', 1]]), revoked({ a: 1 })]) {
                assert.deepEqual(getOptReader('t', opt).pick(['a']), {})
            }
            assert.deepEqual(getOptReader('t', { a: 1, 5: 2 }).pick(['a', 5, null, Symbol('x')]), { a: 1 })
            let o = {}
            for (let i = 0; i < 3000; i++) {
                o[`k${i}`] = i
            }
            assert.equal(Object.keys(getOptReader('t', o).pick(Object.keys(o))).length, 3000)
        })

        it(`keys非陣列(含未給)為程式誤用, 於呼叫當下拋錯, 不論opt為何`, function() {
            for (let keys of [undefined, null, 'a', 5, { 0: 'a', length: 1 }, new Set(['a']), revoked(['a'])]) {
                for (let opt of [undefined, { a: 1 }, 5]) {
                    assert.equal(msgOf(() => getOptReader('t', opt).pick(keys)), 'invalid keys: must be an array')
                }
            }
        })

    })

})
