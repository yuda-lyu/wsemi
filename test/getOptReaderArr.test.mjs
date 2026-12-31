import assert from 'assert/strict'
import vm from 'vm'
import getOptReader from '../src/getOptReader.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { revoked, boom } from './tools/hostileValues.mjs'


//getOptReader之rd.arr與rd.strictArr(規則25)、rd.warn之lead(規則26)、ropt.nested(規則27)、ropt.warned(規則28); 規則見sgud/rule/rulebook_optreader_ext.md
//  未給新選項時之既有行為由test/getOptReader*.test.mjs之既有案證明; 本檔標【對照】者為改前改後皆成立之案, 其餘於改前之src皆紅


let SECRET = 'SECRET-value-in-opt'
let isStr = (v) => typeof v === 'string' && v !== ''
let spStr = { check: isStr, desc: 'a non-empty string' }
let DESC = 'an array of non-empty strings'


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


//mkLog, 收警告之出口
let mkLog = () => {
    let logs = []
    return { logs, funLog: (msg, info) => logs.push([msg, info]) }
}


//badArrs, 不得視為陣列者(規則25: 真陣列且長度可信、元素皆可讀)
let badArrs = [
    ['類陣列物件', { 0: 'a', length: 1 }],
    ['Set', new Set(['a'])],
    ['字串', 'abc'],
    ['數字', 5],
    ['型別陣列', new Uint8Array(2)],
    ['偽造標籤者', { [Symbol.toStringTag]: 'Array', length: 0 }],
    ['繼承Array.prototype之一般物件', Object.create(Array.prototype)],
    ['已撤銷之Proxy', revoked([])],
    ['元素讀取拋錯者', withGetter(['a', 'b'], 1, boom)],
    ['少報長度之Proxy(R-ARRAY-LENGTH-01)', new Proxy(['a', 'b'], { get: (t, k) => (k === 'length' ? 1 : t[k]) })],
    ['length讀取拋錯之Proxy', new Proxy(['a'], {
        get: (t, k) => {
            if (k === 'length') {
                throw new Error(SECRET)
            }
            return t[k]
        },
    })],
]


describe(`getOptReader之陣列讀取、告知之開頭與去重範圍、巢狀設定`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    describe(`規則25 rd.arr、rd.strictArr`, function() {

        it(`有效者回傳新陣列(檢測當下之副本), 其後改寫原陣列不影響; 元素本身不複製`, function() {
            let o = { a: 1 }
            let src = ['x', o]
            for (let name of ['arr', 'strictArr']) {
                let r = getOptReader('t', { ks: src })[name]('ks', [], undefined, DESC)
                assert.deepEqual(r, ['x', o])
                assert.equal(r === src, false)
                assert.equal(r[1] === o, true)
                src.push('y')
                assert.equal(r.length, 2)
                src.pop()
            }
        })

        it(`每個元素只讀一次, 檢測之值即回傳之值: 每次讀取回不同值之存取器, 檢測函數改寫已檢測之元素`, function() {
            let n = 0
            let src = withGetter(['a', 'b'], 0, () => {
                n++
                return n === 1 ? 'first' : SECRET
            })
            assert.deepEqual(getOptReader('t', { ks: src }).strictArr('ks', [], spStr, DESC), ['first', 'b'])
            assert.equal(n, 1)
            let s2 = ['a', 'b', 'c']
            let i = -1
            let check = (v) => {
                i++
                s2[i] = 5
                return isStr(v)
            }
            assert.deepEqual(getOptReader('t', { ks: s2 }).arr('ks', [], { check }, DESC), ['a', 'b', 'c'])
            assert.deepEqual(s2, [5, 5, 5])
        })

        it(`遇第一個不合者即停, 不讀其後之元素; 長度極大之稀疏陣列於首個空格即不合, 不隨長度耗用記憶體`, function() {
            let n = 0
            let src = withGetter(['a', 5, 'c'], 2, () => {
                n++
                return 'c'
            })
            assert.equal(msgOf(() => getOptReader('t', { ks: src }).strictArr('ks', [], spStr, DESC)), 'invalid opt.ks[1]: must be a non-empty string')
            assert.equal(n, 0)
            let long = ['a']
            long.length = 2 ** 32 - 1
            assert.equal(msgOf(() => getOptReader('t', { ks: long }).strictArr('ks', [], spStr, DESC)), 'invalid opt.ks[1]: must be a non-empty string')
            assert.deepEqual(getOptReader('t', { ks: long }).arr('ks', ['d'], spStr, DESC), ['d'])
        })

        it(`take: 只讀取並回傳前幾個元素, 其後者不讀取亦不檢測; min仍以整個陣列之長度計; 長度不足take者全部回傳; 可為數字字串; 未給者全部`, function() {
            let n = 0
            let src = withGetter(['a', 'b', 'c'], 2, () => {
                n++
                return boom()
            })
            let get = (ks, spec) => getOptReader('t', { ks }).strictArr('ks', [], { ...spStr, ...spec }, DESC)
            assert.deepEqual([get(src, { take: 2 }), get(src, { take: '1', min: 3 }), get(src, { take: 0 })], [['a', 'b'], ['a'], []])
            assert.equal(n, 0)
            assert.deepEqual([get(['a', 'b'], { take: 5 }), get(['a', 'b'], { take: null }), get(['a', 'b', 5], { take: 2 })], [['a', 'b'], ['a', 'b'], ['a', 'b']])
            assert.equal(msgOf(() => get(['a', 5], { take: 2 })), 'invalid opt.ks[1]: must be a non-empty string')
            assert.equal(msgOf(() => get(['a'], { take: 1, min: 2 })), `invalid opt.ks: must be ${DESC}`)
            let long = ['a', 'b']
            long.length = 2 ** 32 - 1
            assert.deepEqual(get(long, { take: 2 }), ['a', 'b'])
        })

        it(`他領域之陣列、經Proxy而可讀之陣列、陣列之子類皆收; 回傳者為本領域之一般陣列`, function() {
            class Arr extends Array {}
            for (let v of [vm.runInNewContext(`['a', 'b']`), new Proxy(['a', 'b'], {}), Arr.from(['a', 'b'])]) {
                let r = getOptReader('t', { ks: v }).strictArr('ks', [], spStr, DESC)
                assert.deepEqual(r, ['a', 'b'])
                assert.equal(Object.getPrototypeOf(r) === Array.prototype, true)
            }
        })

        it(`稀疏之格不取原型上之同名索引`, function() {
            let a = ['a']
            a.length = 2
            Object.setPrototypeOf(a, Object.assign(Object.create(Array.prototype), { 1: 'inherited' }))
            let rd = getOptReader('t', { ks: a })
            assert.deepEqual(rd.arr('ks', ['def'], spStr), ['def'])
            assert.equal(msgOf(() => rd.strictArr('ks', [], spStr, DESC)), 'invalid opt.ks[1]: must be a non-empty string')
            assert.deepEqual(rd.arr('ks', []), ['a', undefined])
        })

        it(`稀疏之格為undefined且為自有元素; 未給check者照收, 給了check者以undefined檢測`, function() {
            let v = ['a']
            v[2] = 'c'
            let r = getOptReader('t', { ks: v }).strictArr('ks', [], {}, DESC)
            assert.deepEqual([r, 1 in r], [['a', undefined, 'c'], true])
            assert.equal(msgOf(() => getOptReader('t', { ks: v }).strictArr('ks', [], spStr, DESC)), 'invalid opt.ks[1]: must be a non-empty string')
        })

        for (let [title, v] of badArrs) {
            it(`${title}不是陣列: 寬鬆取預設並警告整個陣列之種類, 嚴格拋錯; 皆不含傳入之值`, function() {
                let { logs, funLog } = mkLog()
                let def = ['d']
                assert.equal(getOptReader('t', { ks: v, debug: true, funLog }).arr('ks', def, spStr, DESC, `['d']`) === def, true)
                assert.deepEqual(logs, [[`[t] invalid opt.ks: must be ${DESC}, using default ['d']`, { fn: 't', reason: 'invalid', key: 'ks' }]])
                assert.equal(msgOf(() => getOptReader('t', { ks: v }).strictArr('ks', def, spStr, DESC)), `invalid opt.ks: must be ${DESC}`)
            })
        }

        it(`任一元素不合: 寬鬆整個取預設(不是去掉該元素), 警告與嚴格之訊息指到第一個不合者之序號而不含值; funLog之key為鍵名`, function() {
            let v = ['a', SECRET, 5, '']
            let sp = { check: (x) => x === 'a', desc: 'the letter a' }
            let { logs, funLog } = mkLog()
            assert.deepEqual(getOptReader('t', { ks: v, debug: true, funLog }).arr('ks', ['d'], sp, 'an array of a', `['d']`), ['d'])
            assert.deepEqual(logs, [[`[t] invalid opt.ks[1]: must be the letter a, using default ['d']`, { fn: 't', reason: 'invalid', key: 'ks' }]])
            assert.equal(msgOf(() => getOptReader('t', { ks: v }).strictArr('ks', [], sp, 'an array of a')), 'invalid opt.ks[1]: must be the letter a')
            assert.equal(msgOf(() => getOptReader('f', { ks: v }, { name: 'cfg.a', prefix: 'fn' }).strictArr('ks', [], sp, 'an array of a')), 'fn: invalid cfg.a.ks[1]: must be the letter a')
        })

        it(`同一鍵之警告不因序號不同而重複(每行程一次)`, function() {
            let { logs, funLog } = mkLog()
            for (let v of [['', 'a'], ['a', '']]) {
                getOptReader('t', { ks: v, debug: true, funLog }).arr('ks', [], spStr, DESC, '[]')
            }
            assert.deepEqual(logs.map((x) => x[0]), ['[t] invalid opt.ks[0]: must be a non-empty string, using default []'])
        })

        it(`未給spec.desc而元素不合: 有給desc者以整個陣列之種類描述, 不帶序號; 兩者皆未給者指到序號`, function() {
            let m = (...a) => msgOf(() => getOptReader('t', { ks: ['a', 5] }).strictArr('ks', [], ...a))
            assert.equal(m({ check: isStr }, DESC), `invalid opt.ks: must be ${DESC}`)
            for (let min of [undefined, 1]) { //自動組成之描述只說明個數與種類, 不足以說明元素不合
                assert.equal(m({ check: isStr, min }), 'invalid opt.ks[1]: must be a valid value')
            }
            assert.equal(m({ check: isStr, desc: 'a string' }), 'invalid opt.ks[1]: must be a string')
            let { logs, funLog } = mkLog()
            assert.deepEqual(getOptReader('t', { ks: ['a', 5], debug: true, funLog }).arr('ks', [], { check: isStr }), [])
            assert.deepEqual(logs.map((x) => x[0]), ['[t] invalid opt.ks[1]: must be a valid value, using the default'])
        })

        it(`min: 個數不足不合(訊息為整個陣列之描述), 恰為min者收; min可為數字字串; 未給者空陣列亦收`, function() {
            let rd = getOptReader('t', { e: [], a: ['a'], b: ['a', 'b'] })
            assert.deepEqual(rd.strictArr('e', ['d'], spStr, DESC), [])
            assert.deepEqual(rd.strictArr('a', [], { min: 1 }, 'x'), ['a'])
            assert.deepEqual(rd.strictArr('b', [], { min: '2' }, 'x'), ['a', 'b'])
            assert.equal(msgOf(() => rd.strictArr('e', [], { min: 1 }, 'a non-empty array')), 'invalid opt.e: must be a non-empty array')
            assert.deepEqual(rd.arr('a', ['d'], { min: 2 }, 'x'), ['d'])
        })

        it(`desc未給: 自動組為'an array'或'an array with at least <min> elements'(1個時為單數)`, function() {
            let m = (spec) => msgOf(() => getOptReader('t', { ks: 5 }).strictArr('ks', [], spec))
            assert.deepEqual([m(undefined), m({ min: 0 }), m({ min: 1 }), m({ min: 2 }), m({ min: 3 })], [
                'invalid opt.ks: must be an array',
                'invalid opt.ks: must be an array',
                'invalid opt.ks: must be an array with at least 1 element',
                'invalid opt.ks: must be an array with at least 2 elements',
                'invalid opt.ks: must be an array with at least 3 elements',
            ])
        })

        it(`整個陣列與元素之描述各至多取前200字元(同其他讀取之種類描述), 控制字元換成?`, function() {
            let s = `a\n${'x'.repeat(198)}`
            let m = (ks, spec, desc) => msgOf(() => getOptReader('t', { ks }).strictArr('ks', [], spec, desc))
            for (let more of ['', 'y', 'y'.repeat(100)]) {
                assert.equal(m(5, undefined, s + more), `invalid opt.ks: must be a?${'x'.repeat(198)}`)
                assert.equal(m([5], { check: isStr, desc: s + more }, DESC), `invalid opt.ks[0]: must be a?${'x'.repeat(198)}`)
            }
        })

        it(`未給(undefined、null)原樣回傳def, 不檢測def, 不警告; opt未給者亦同`, function() {
            let { logs, funLog } = mkLog()
            let def = { any: 1 }
            for (let opt of [{ debug: true, funLog }, { ks: undefined, debug: true, funLog }, { ks: null, debug: true, funLog }, undefined, null]) {
                for (let name of ['arr', 'strictArr']) {
                    assert.equal(getOptReader('t', opt)[name]('ks', def, { ...spStr, min: 1 }, DESC) === def, true)
                }
            }
            assert.deepEqual(logs, [])
        })

        it(`鍵讀取拋錯: 寬鬆取預設(reason為unreadable), 嚴格拋整個陣列之訊息; opt非一般物件: 寬鬆視為未給, 嚴格拋錯`, function() {
            let { logs, funLog } = mkLog()
            let o = withGetter({ debug: true, funLog }, 'ks', boom)
            assert.deepEqual(getOptReader('t', o).arr('ks', ['d'], spStr, DESC, '[]'), ['d'])
            assert.deepEqual(logs.map((x) => x[1].reason), ['unreadable'])
            assert.equal(msgOf(() => getOptReader('t', o).strictArr('ks', [], spStr, DESC)), `invalid opt.ks: must be ${DESC}`)
            for (let bad of [['a'], () => 1, new Map(), revoked({})]) {
                assert.deepEqual(getOptReader('t', bad).arr('ks', ['d'], spStr, DESC), ['d'])
                assert.equal(msgOf(() => getOptReader('t', bad).strictArr('ks', [], spStr, DESC)), 'invalid opt: must be a readable object')
            }
            assert.equal(msgOf(() => getOptReader('t', {}).strictArr(Symbol('x'), [], spStr, DESC)), `invalid opt.?: must be ${DESC}`)
            assert.deepEqual(getOptReader('t', {}).arr(Symbol('x'), ['d'], spStr, DESC), ['d'])
        })

        it(`check拋錯、回傳非true(含Promise, 其rejection不成為未處理者)皆為不合`, async function() {
            let nUn = 0
            let on = () => {
                nUn++
            }
            process.on('unhandledRejection', on)
            try {
                for (let check of [boom, () => 1, () => 'true', async () => true, async () => {
                    throw new Error(SECRET)
                }]) {
                    assert.equal(msgOf(() => getOptReader('t', { ks: ['a'] }).strictArr('ks', [], { check, desc: 'x' }, DESC)), 'invalid opt.ks[0]: must be x')
                }
                await new Promise((resolve) => setTimeout(resolve, 20))
            }
            finally {
                process.removeListener('unhandledRejection', on)
            }
            assert.equal(nUn, 0)
        })

        it(`spec為程式誤用者於呼叫當下拋錯, 不論opt為何種狀態、不論鍵是否給了`, function() {
            let P = 'invalid spec: must be a readable object'
            let C = 'invalid check: must be a function'
            let M = 'invalid min: must be a non-negative integer'
            let T = 'invalid take: must be a non-negative integer'
            for (let opt of [{ ks: ['a'] }, {}, undefined, ['x'], revoked({})]) {
                for (let name of ['arr', 'strictArr']) {
                    let m = (spec) => msgOf(() => getOptReader('t', opt)[name]('ks', [], spec, DESC))
                    assert.deepEqual([isStr, 'x', [isStr], new Map(), revoked({})].map(m), [P, P, P, P, P])
                    assert.deepEqual([{ check: 'x' }, { check: true }, withGetter({}, 'check', boom)].map(m), [C, C, C])
                    assert.deepEqual([{ min: -1 }, { min: 1.5 }, { min: 'x' }, { min: NaN }, withGetter({}, 'min', boom)].map(m), [M, M, M, M, M])
                    assert.deepEqual([{ take: -1 }, { take: 1.5 }, { take: 'x' }, { take: Infinity }, withGetter({}, 'take', boom)].map(m), [T, T, T, T, T])
                }
            }
            //undefined、null視為未給
            for (let spec of [undefined, null, {}, { check: undefined, min: null, desc: null, take: undefined }]) {
                assert.deepEqual(getOptReader('t', { ks: [1] }).strictArr('ks', [], spec, DESC), [1])
            }
        })

        it(`未給defDesc之警告結尾: def為原始值者以String轉, 其餘為'the default'(同rd.int)`, function() {
            let { logs, funLog } = mkLog()
            let rd = getOptReader('t', { a: 1, b: 1, debug: true, funLog })
            rd.arr('a', null, undefined, 'an array')
            rd.arr('b', [], undefined, 'an array')
            assert.deepEqual(logs.map((x) => x[0]), ['[t] invalid opt.a: must be an array, using default null', '[t] invalid opt.b: must be an array, using the default'])
        })

        it(`鍵與其他讀取共用快照: 每鍵只讀原opt一次, 其後改寫opt之鍵不影響; 警告之種類描述不同鍵各一次`, function() {
            let n = 0
            let o = withGetter({}, 'ks', () => {
                n++
                return ['a']
            })
            let rd = getOptReader('t', o)
            assert.deepEqual([rd.status('ks'), rd.arr('ks', []), rd.strictArr('ks', []), rd.arr('ks', [])], ['given', ['a'], ['a'], ['a']])
            assert.equal(n, 1)
        })
    })

    describe(`規則26 rd.warn之lead`, function() {

        it(`給了lead: 訊息開頭為該字, funLog之reason為該字; 與未給者各自去重, 同lead只一次`, function() {
            let { logs, funLog } = mkLog()
            let rd = getOptReader('t', { debug: true, funLog })
            for (let i = 0; i < 2; i++) {
                rd.warn('keyItem', 'a key', undefined, 'missing')
                rd.warn('keyItem', 'a key')
                rd.warn('keyItem', 'a key', 'the index', 'missing')
                rd.warn('keyItem', 'a key', undefined, 'deprecated')
            }
            assert.deepEqual(logs, [
                ['[t] missing opt.keyItem: must be a key, ignored', { fn: 't', reason: 'missing', key: 'keyItem' }],
                ['[t] invalid opt.keyItem: must be a key, ignored', { fn: 't', reason: 'invalid', key: 'keyItem' }],
                ['[t] missing opt.keyItem: must be a key, using default the index', { fn: 't', reason: 'missing', key: 'keyItem' }],
                ['[t] deprecated opt.keyItem: must be a key, ignored', { fn: 't', reason: 'deprecated', key: 'keyItem' }],
            ])
        })

        it(`lead非非空字串者同未給; 控制字元換成?, 至多32字元; 給'invalid'者與未給共用去重`, function() {
            let { logs, funLog } = mkLog()
            let rd = getOptReader('t', { debug: true, funLog })
            for (let [i, lead] of [undefined, null, '', 5, {}, 'invalid'].entries()) {
                rd.warn('k', 'x', undefined, lead)
                assert.deepEqual(logs.map((x) => x[0]), ['[t] invalid opt.k: must be x, ignored'], String(i))
            }
            rd.warn('k', 'x', undefined, 'a\nb')
            rd.warn('k', 'x', undefined, 'L'.repeat(40))
            assert.deepEqual(logs.slice(1).map((x) => x[0]), ['[t] a?b opt.k: must be x, ignored', `[t] ${'L'.repeat(32)} opt.k: must be x, ignored`])
        })

        it(`【對照】未啟用debug者不輸出; 未給lead者之訊息、reason不變`, function() {
            let { logs, funLog } = mkLog()
            getOptReader('t', { funLog }).warn('k', 'x', undefined, 'missing')
            assert.deepEqual(logs, [])
            getOptReader('t', { debug: true, funLog }).warn('k', 'x', 'y')
            assert.deepEqual(logs, [['[t] invalid opt.k: must be x, using default y', { fn: 't', reason: 'invalid', key: 'k' }]])
        })
    })

    describe(`規則27 ropt.nested`, function() {

        it(`為true: 不讀debug、funLog(存取器不被呼叫), rd.debug為false、rd.funLog為null, 不警告`, function() {
            let n = 0
            let o = { k: 5 }
            for (let key of ['debug', 'funLog']) {
                o = withGetter(o, key, () => {
                    n++
                    return true
                })
            }
            let rd = getOptReader('t', o, { nested: true })
            assert.deepEqual([rd('k', 'd', isStr, 'x'), rd.debug, rd.funLog, n], ['d', false, null, 0])
            assert.equal(rd.status('debug'), 'given') //仍可當一般之鍵讀
        })

        it(`為true而keys列有debug、funLog: 預讀時略過此二鍵, 其餘照預讀; 呼叫端自行讀取者才讀一次`, function() {
            let n = { debug: 0, funLog: 0, k: 0 }
            let o = {}
            for (let k of Object.keys(n)) {
                withGetter(o, k, () => {
                    n[k]++
                    return 5
                })
            }
            let rd = getOptReader('t', o, { keys: ['debug', 'k', 'funLog'], nested: true })
            assert.deepEqual([n, rd.debug, rd.funLog], [{ debug: 0, funLog: 0, k: 1 }, false, null])
            assert.deepEqual([rd.read('debug'), rd.read('debug'), n.debug], [5, 5, 1])
            //對照: 非巢狀者照預讀
            getOptReader('t', o, { keys: ['debug', 'funLog'] })
            assert.deepEqual([n.debug, n.funLog], [2, 1])
        })

        it(`rejectUnknown為true時二鍵同未宣告之鍵一併拒收(值為undefined者亦拒); 列於known者收`, function() {
            let M = (o) => `invalid opt.retry: must only have keys max (unknown key: ${Object.keys(o).find((k) => k !== 'max')})`
            let mk = (o, nested, known = ['max']) => getOptReader('t', o, { name: 'opt.retry', known, rejectUnknown: true, nested })
            for (let o of [{ max: 1, debug: true }, { max: 1, funLog: () => 1 }, { debug: false }, { funLog: undefined }]) {
                assert.equal(msgOf(() => mk(o, true)), M(o))
                for (let nested of [false, undefined, null]) { //對照: 未給者照舊視為宣告過
                    assert.equal(msgOf(() => mk(o, nested)), '(未拋錯)')
                }
            }
            assert.equal(msgOf(() => mk({ max: 1 }, true)), '(未拋錯)')
            assert.equal(mk({ debug: 'x' }, true, ['max', 'debug']).read('debug'), 'x')
        })

        it(`給了而讀不出布林者為程式誤用, 建立當下拋錯, 不論opt為何`, function() {
            let M = 'invalid nested: must be a boolean'
            for (let opt of [{}, undefined, ['x'], revoked({})]) {
                for (let ropt of [{ nested: 'true' }, { nested: 1 }, { nested: {} }, withGetter({}, 'nested', () => true), Object.assign(new Map(), { nested: true })]) {
                    assert.equal(msgOf(() => getOptReader('t', opt, ropt)), M)
                }
            }
            for (let ropt of [undefined, null, {}, { nested: undefined }, { nested: null }, { nested: false }, revoked({})]) {
                assert.equal(getOptReader('t', { debug: true }, ropt).debug, true)
            }
        })
    })

    describe(`規則29 rd.strictRaw`, function() {

        it(`原樣回傳快照之值, 任何種類皆不檢測; 未給者同rd.read(自有之null照回null); 不警告`, function() {
            let { logs, funLog } = mkLog()
            let vals = [0, -0, '', false, NaN, [], {}, () => 1, Symbol('s'), new Date(NaN), null, undefined]
            for (let v of vals) {
                let rd = getOptReader('t', { k: v, debug: true, funLog })
                assert.equal(Object.is(rd.strictRaw('k'), v), true)
                assert.equal(Object.is(rd.read('k'), v), true)
            }
            assert.deepEqual([getOptReader('t', {}).strictRaw('k'), getOptReader('t').strictRaw('k'), getOptReader('t', null).strictRaw('k')], [undefined, undefined, undefined])
            assert.deepEqual(logs, [])
        })

        it(`讀取拋錯者拋固定訊息(不含原錯誤之文字); rd.read回undefined而與未給分不出來(差異所在)`, function() {
            for (let o of [withGetter({}, 'k', boom), new Proxy({}, { getOwnPropertyDescriptor: boom })]) {
                let rd = getOptReader('t', o)
                assert.equal(msgOf(() => rd.strictRaw('k')), 'invalid opt.k: must be a readable value')
                assert.equal(rd.read('k'), undefined)
            }
            let rd = getOptReader('t', withGetter({}, 'k', boom), { name: 'cfg.q', prefix: 'run' })
            assert.equal(msgOf(() => rd.strictRaw('k')), 'run: invalid cfg.q.k: must be a readable value')
        })

        it(`opt給了而非一般物件或不可讀、鍵非字串: 同rd.strict`, function() {
            for (let o of [[], 5, 'x', new Map(), revoked({})]) {
                assert.equal(msgOf(() => getOptReader('t', o).strictRaw('k')), 'invalid opt: must be a readable object')
            }
            assert.equal(msgOf(() => getOptReader('t', {}).strictRaw(Symbol('k'))), 'invalid opt.?: must be a readable value')
        })

        it(`與其他讀取共用快照: 存取器只呼叫一次, 其後改寫不影響`, function() {
            let n = 0
            let rd = getOptReader('t', withGetter({}, 'k', () => ++n))
            assert.deepEqual([rd.strictRaw('k'), rd.strictRaw('k'), rd.read('k'), n], [1, 1, 1, 1])
        })
    })

    describe(`規則28 ropt.warned`, function() {

        let all = (o, ropt) => { //各種警告各一則: rd、rd.arr、rd.warn、未宣告之鍵
            let rd = getOptReader('t', { a: 5, b: 5, zz: 1, ...o }, { known: ['a', 'b'], ...ropt })
            rd('a', '', isStr, 'x')
            rd.arr('b', [], undefined, 'y')
            rd.warn('c', 'z')
        }

        it(`同一Set內各告知一次, 不同Set各自計; 不與整個行程之去重互通(兩個方向)`, function() {
            let { logs, funLog } = mkLog()
            let o = { debug: true, funLog }
            let s1 = new Set()
            let s2 = new Set()
            let count = (ropt) => {
                let n = logs.length
                all(o, ropt)
                return logs.length - n
            }
            assert.deepEqual([count({ warned: s1 }), count({ warned: s1 }), count({ warned: s2 }), count({}), count({}), count({ warned: new Set() })], [4, 0, 4, 4, 0, 4])
            assert.deepEqual([s1.size, s2.size], [4, 4])
            getOptReader.resetWarned() //不清除呼叫端之Set
            assert.deepEqual([count({ warned: s1 }), count({})], [0, 4])
        })

        it(`Set已有256個元素者不再警告, 亦不再加入`, function() {
            let { logs, funLog } = mkLog()
            let s = new Set(Array.from({ length: 255 }, (_, i) => i))
            let rd = getOptReader('t', { debug: true, funLog }, { warned: s })
            rd.warn('a', 'x')
            rd.warn('b', 'x')
            assert.deepEqual([logs.length, s.size], [1, 256])
        })

        it(`非真Set、以存取器給出、ropt非一般物件者視為未給(以整個行程計), 不拋錯; 不寫入給錯之物件`, function() {
            let fake = { has: () => false, add: () => boom(), size: 0 }
            for (let ropt of [{ warned: [] }, { warned: new Map() }, { warned: new WeakSet() }, { warned: fake }, { warned: 5 }, { warned: Object.create(Set.prototype) }, withGetter({}, 'warned', () => new Set())]) {
                parseNumOpt.resetWarned()
                let { logs, funLog } = mkLog()
                getOptReader('t', { debug: true, funLog }, ropt).warn('k', 'x')
                getOptReader('t', { debug: true, funLog }).warn('k', 'x')
                assert.equal(logs.length, 1)
            }
        })

        it(`Set之子類覆寫方法者以內建之行為判定與寫入`, function() {
            class S extends Set {
                has() {
                    return false
                }

                add() {
                    throw new Error('x')
                }

                get size() {
                    return 0
                }
            }
            let { logs, funLog } = mkLog()
            let s = new S()
            for (let i = 0; i < 2; i++) {
                getOptReader('t', { debug: true, funLog }, { warned: s }).warn('k', 'x')
            }
            assert.deepEqual([logs.length, [...s].length], [1, 1])
        })
    })
})
