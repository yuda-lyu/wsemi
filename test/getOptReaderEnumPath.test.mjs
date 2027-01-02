import assert from 'assert'
import fs from 'fs'
import getOptReader from '../src/getOptReader.mjs'
import chkPath from '../src/chkPath.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { hostileValues, withGetter, revoked } from './tools/hostileValues.mjs'


//第1081項⑦⑫: getOptReader新增 rd.enum、rd.strictEnum、rd.strictPath (規格: src/getOptReader.mjs之JSDoc規則15~18, sgud/rule/rulebook_optreader.md、rulebook_optreader_ext.md R-OPT-READER-01規則15~18)
//  ⑦ rd.enum(key, def, list, desc): list為非空陣列(元素以===比對), 否則於呼叫當下拋'invalid list: must be a non-empty array'(不論opt狀態與鍵是否給了, 先於其餘); 未給(undefined、null)取def(def不要求在list內); 給了且在list內回原值; 給了而不在list或讀取拋錯取def並照rd之警告機制(debug時, 同一出口與去重表; desc省略時自動組"one of 'a', 'b'", 預設值描述由def自動組)
//     rd.strictEnum(key, def, list, desc): 同上之list檢查; 其餘經rd.strict: opt非一般物件拋'invalid opt: must be a readable object'、key非字串拋'invalid opt.?: must be <desc>'、未給取def、給了而不在list或讀取拋錯拋'invalid opt.<key>: must be <desc>'(不含傳入之值, 不警告)
//  ⑫ rd.strictPath(key, def, spec): spec為chkPath之opt(非一般物件視為{}); opt非一般物件拋'invalid opt: must be a readable object'; key非字串拋'invalid opt.?: must be a non-empty string'; 未給取def(不檢查def); 給了則msg = chkPath(v, 'opt.<淨化後之key>', spec): ''回原值(不轉換), 否則拋Error(msg)(V19, 不含傳入之值); 讀取拋錯拋chkPath(undefined, 'opt.<key>')之訊息; 不警告; 與其他成員共用快取(每鍵只讀一次)


let SECRET = 'SECRET-opt-value-1081'
let MSG_LIST = 'invalid list: must be a non-empty array'
let MSG_OPT = 'invalid opt: must be a readable object'

let msgOf = (f) => {
    try {
        f()
    }
    catch (err) {
        return err instanceof Error ? err.message : 'not an Error'
    }
    return 'no throw'
}

//capture, 暫時攔截console.warn
let capture = (f) => {
    let saved = console.warn
    let out = []
    console.warn = (...a) => out.push(a)
    try {
        f()
    }
    finally {
        console.warn = saved
    }
    return out
}

//opt之四種狀態與鍵之狀態(absent/object, 鍵未給/給了/讀取拋錯, invalid, unreadable)
let OPT_STATES = [
    ['absent(undefined)', () => undefined],
    ['absent(null)', () => null],
    ['object, key absent', () => ({})],
    ['object, key given valid', () => ({ k: 'a' })],
    ['object, key given invalid', () => ({ k: SECRET })],
    ['object, key unreadable', () => withGetter({}, 'k')],
    ['invalid(array)', () => Object.assign([], { k: 'a' })],
    ['invalid(function)', () => Object.assign(() => {}, { k: 'a' })],
    ['invalid(string)', () => 'k'],
    ['unreadable(revoked Proxy)', () => revoked({ k: 'a' })],
]


describe(`getOptReader 第1081項⑦ rd.enum、rd.strictEnum`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    let mkLog = () => {
        let out = []
        return { out, funLog: (m, info) => out.push([m, info]) }
    }

    describe(`成員存在`, function() {
        it(`rd.enum、rd.strictEnum、rd.strictPath為函數(與既有成員並存)`, function() {
            let rd = getOptReader('t', {})
            for (let n of ['enum', 'strictEnum', 'strictPath', 'strict', 'int', 'strictInt', 'num', 'strictNum', 'warn', 'status', 'read']) {
                assert.strictEqual(typeof rd[n], 'function', n)
            }
        })
    })

    describe(`list檢查: 呼叫當下拋'${MSG_LIST}'(不論opt狀態與鍵是否給了, 先於其餘)`, function() {
        let BAD = [
            ['omitted', undefined], ['null', null], ['empty array', []], ['string', 'abc'], ['number', 1], ['object', { 0: 'a', length: 1 }], ['Set', new Set(['a'])],
            ['function', () => ['a']], ['Symbol', Symbol('l')], ['boolean', true], ['bigint', 1n],
        ]
        for (let [on, mk] of OPT_STATES) {
            it(`opt=${on}: 11種非非空陣列之list, rd.enum與rd.strictEnum皆拋(key給了/未給/非字串皆然)`, function() {
                let rd = getOptReader('t', mk())
                for (let [ln, l] of BAD) {
                    for (let key of ['k', 'zz', Symbol('s'), undefined]) {
                        assert.strictEqual(msgOf(() => rd.enum(key, 'd', l, 'x')), MSG_LIST, `enum list=${ln} key=${String(key)}`)
                        assert.strictEqual(msgOf(() => rd.strictEnum(key, 'd', l, 'x')), MSG_LIST, `strictEnum list=${ln} key=${String(key)}`)
                    }
                }
            })
        }

        it(`惡意值作list(已撤銷之Proxy、全陷阱拋錯、length或元素讀取拋錯之陣列Proxy、物件)皆拋同一訊息, 不外洩內部錯誤`, function() {
            let rd = getOptReader('t', { k: 'a' })
            for (let h of hostileValues()) {
                assert.strictEqual(msgOf(() => rd.enum('k', 'd', h.value, 'x')), MSG_LIST, h.name)
                assert.strictEqual(msgOf(() => rd.strictEnum('k', 'd', h.value, 'x')), MSG_LIST, h.name)
            }
        })

        it(`拋錯為Error實例且為同步拋出; 訊息不含任何傳入之值(含opt之值與list之內容)`, function() {
            let rd = getOptReader('t', { k: SECRET })
            assert.throws(() => rd.enum('k', 'd', [], 'x'), (err) => err instanceof Error && err.message === MSG_LIST)
            assert.throws(() => rd.strictEnum('k', 'd', SECRET, 'x'), (err) => err instanceof Error && err.message === MSG_LIST)
        })

        it(`list檢查先於opt非一般物件之判定(rd.strictEnum): opt為invalid時list誤用拋list之訊息, list正常才拋'${MSG_OPT}'`, function() {
            let rd = getOptReader('t', [1])
            assert.strictEqual(rd.opt, 'invalid')
            assert.strictEqual(msgOf(() => rd.strictEnum('k', 'd', [], 'x')), MSG_LIST)
            assert.strictEqual(msgOf(() => rd.strictEnum('k', 'd', ['a'], 'x')), MSG_OPT)
        })

        it(`元素為原始值以外之種類(物件、函數、Symbol)不拋list之錯(僅同一參照才相等; list誤用只指非陣列或空陣列)`, function() {
            let o = { a: 1 }
            let rd = getOptReader('t', { k: o, j: 'a' })
            assert.strictEqual(rd.enum('k', 'd', [o, () => 1, Symbol('s')], 'x'), o)
            assert.strictEqual(rd.strictEnum('k', 'd', [o], 'x'), o)
            assert.strictEqual(rd.enum('k', 'd', [{ a: 1 }], 'x'), 'd') //相同內容之另一物件不等
        })
    })

    describe(`rd.enum 取值`, function() {

        it(`給了且在list內: 原樣回傳(字串、數字、布林、bigint; 以===比對, '1'不等於1, 1n不等於1)`, function() {
            let rd = getOptReader('t', { s: 'hr', n: 2, b: false, g: 10n, z: -0, t: true })
            assert.strictEqual(rd.enum('s', 'day', ['day', 'hr']), 'hr')
            assert.strictEqual(rd.enum('n', 0, [1, 2, 3]), 2)
            assert.strictEqual(rd.enum('b', true, [true, false]), false)
            assert.strictEqual(rd.enum('g', 0n, [5n, 10n]), 10n)
            assert.ok(Object.is(rd.enum('z', 5, [0]), -0), '-0 === 0 成立, 原樣回傳-0') //檢測之值即使用之值, 不轉換
            let rd2 = getOptReader('t', { n: '1', m: 1n, f: 1 })
            assert.strictEqual(rd2.enum('n', 'd', [1]), 'd') //'1' !== 1
            assert.strictEqual(rd2.enum('m', 'd', [1]), 'd') //1n !== 1
            assert.strictEqual(rd2.enum('f', 'd', [1]), 1)
            assert.strictEqual(getOptReader('t', { t: true }).enum('t', 'd', ['true']), 'd')
        })

        it(`NaN於list內不等於任何輸入(===): 輸入NaN取def`, function() {
            let rd = getOptReader('t', { n: NaN })
            assert.strictEqual(rd.enum('n', 'd', [NaN, 1]), 'd')
            assert.strictEqual(msgOf(() => rd.strictEnum('n', 'd', [NaN, 1], 'x')), 'invalid opt.n: must be x')
        })

        it(`未給(省略鍵、undefined、null、opt為undefined或null)取def; def不要求在list內(可為null、物件, 原樣回傳同一參照)`, function() {
            let def = { z: 1 }
            for (let o of [undefined, null, {}, { k: undefined }, { k: null }]) {
                let rd = getOptReader('t', o)
                assert.strictEqual(rd.enum('k', def, ['a', 'b']), def)
                assert.strictEqual(rd.enum('k', null, ['a', 'b']), null)
                assert.strictEqual(rd.enum('k', 'zzz', ['a', 'b']), 'zzz')
                assert.strictEqual(rd.enum('k', undefined, ['a', 'b']), undefined)
            }
        })

        it(`給了而不在list(含大小寫不同、前後空白、空字串、其他種類)取def, 不拋錯`, function() {
            for (let v of ['A', ' a', 'a ', '', 0, 1, true, {}, [], ['a'], SECRET, () => 'a']) {
                let rd = getOptReader('t', { k: v })
                assert.strictEqual(msgOf(() => rd.enum('k', 'd', ['a', 'b'])), 'no throw')
                assert.strictEqual(getOptReader('t', { k: v }).enum('k', 'd', ['a', 'b']), 'd')
            }
        })

        it(`讀取拋錯(存取器拋錯)取def; opt為invalid/unreadable時一般之鍵視為未給取def(不拋錯、不警告)`, function() {
            assert.strictEqual(getOptReader('t', withGetter({}, 'k')).enum('k', 'd', ['a']), 'd')
            let { out, funLog } = mkLog()
            for (let o of [Object.assign([], { k: 'a' }), Object.assign(() => {}, { k: 'a' }), 'k', 5, revoked({ k: 'a' })]) {
                assert.strictEqual(getOptReader('t', o).enum('k', 'd', ['a']), 'd')
            }
            assert.strictEqual(getOptReader('t', Object.assign([], { debug: true, funLog })).enum('k', 'd', ['a']), 'd')
            assert.deepStrictEqual(out, [])
        })

        it(`list於呼叫時複製一份快照: 元素存取器只讀一次, 判定與說明所用之元素同一份`, function() {
            let n = 0
            let list = ['b', 'c']
            Object.defineProperty(list, 0, {
                get() {
                    n++
                    return n === 1 ? 'a' : 'zzz'
                },
                enumerable: true,
                configurable: true,
            })
            let rd = getOptReader('t', { k: 'a', j: 'x' })
            assert.strictEqual(rd.enum('k', 'd', list), 'a') //判定用快照之'a'
            assert.strictEqual(n, 1)
            assert.strictEqual(msgOf(() => rd.strictEnum('j', 'd', list)), `invalid opt.j: must be one of 'zzz', 'c'`) //第2次呼叫另取一份快照(存取器此時回'zzz'), 說明所用之元素與該次判定同一份
            assert.strictEqual(n, 2)
        })

        it(`list之取用只讀length與索引0至n-1各一次(以索引複製, 不讀其他鍵如-1; mutcheck補案: 複製迴圈之起點)`, function() {
            let seen = []
            let list = new Proxy(['a', 'b'], {
                get(t, p, r) {
                    seen.push(String(p))
                    return Reflect.get(t, p, r)
                },
            })
            assert.strictEqual(getOptReader('t', { k: 'b' }).enum('k', 'd', list), 'b')
            assert.deepStrictEqual(seen, ['length', '0', '1'])
        })

        it(`陣列子類之Symbol.species不影響快照(外審B 1): species之建構器回傳不可寫之物件者, 合法之清單仍可用, 結果與一般陣列相同`, function() {
            class Frozen extends Array {
                static get [Symbol.species]() {
                    return function() {
                        return Object.freeze({})
                    }
                }
            }
            let list = Frozen.of('a', 'b')
            assert.strictEqual(Array.isArray(list) && list.length === 2, true)
            let rd = getOptReader('t', { k: 'b', j: 'x' })
            assert.strictEqual(rd.enum('k', 'd', list), 'b')
            assert.strictEqual(rd.strictEnum('k', 'd', list), 'b')
            assert.strictEqual(msgOf(() => rd.strictEnum('j', 'd', list)), `invalid opt.j: must be one of 'a', 'b'`)
            //一般之陣列子類(species為預設或Array)亦同
            class Plain extends Array {}
            assert.strictEqual(rd.enum('k', 'd', Plain.of('a', 'b')), 'b')
        })

        it(`其後改寫list不影響已回傳之結果, 且不改寫呼叫端之list`, function() {
            let list = ['a', 'b']
            let rd = getOptReader('t', { k: 'a' })
            assert.strictEqual(rd.enum('k', 'd', list), 'a')
            assert.deepStrictEqual(list, ['a', 'b'])
            list.length = 0
            assert.strictEqual(rd.enum('k', 'd', ['a']), 'a')
        })
    })

    describe(`rd.enum 警告(debug為true時, 同一出口與去重表; 同rd)`, function() {

        it(`給了而不在list: 警告'[tag] invalid opt.<key>: must be one of 'a', 'b', using default <def>'(def為字串時加單引號), 不含傳入之值`, function() {
            let { out, funLog } = mkLog()
            let rd = getOptReader('w-demo run', { mode: SECRET, debug: true, funLog })
            assert.strictEqual(rd.enum('mode', 'day', ['day', 'hr']), 'day')
            assert.deepStrictEqual(out, [[`[w-demo run] invalid opt.mode: must be one of 'day', 'hr', using default 'day'`, { fn: 'w-demo run', reason: 'invalid', key: 'mode' }]])
            assert.ok(!out[0][0].includes(SECRET))
        })

        it(`預設值描述: 數字、布林、bigint、null、undefined以String轉, 字串加單引號, 其餘種類(物件、函數、Symbol、陣列)結尾為', using the default'`, function() {
            let cases = [
                [5, 'using default 5'], [-0, 'using default 0'], [false, 'using default false'], [3n, 'using default 3'], [null, 'using default null'], [undefined, 'using default undefined'],
                ['', `using default ''`], ['x y', `using default 'x y'`], [{}, 'using the default'], [() => 1, 'using the default'], [Symbol('d'), 'using the default'], [[1], 'using the default'],
            ]
            for (let [def, tail] of cases) {
                parseNumOpt.resetWarned()
                let { out, funLog } = mkLog()
                getOptReader('t', { k: SECRET, debug: true, funLog }).enum('k', def, ['a', 'b'])
                assert.deepStrictEqual(out.map((x) => x[0]), [`[t] invalid opt.k: must be one of 'a', 'b', ${tail}`], String(typeof def === 'symbol' ? 'symbol' : def))
            }
        })

        it(`desc給了(非空字串)則用之; desc為空字串、非字串時自動組`, function() {
            for (let [desc, d] of [['a run mode', 'a run mode'], ['', `one of 'a', 'b'`], [undefined, `one of 'a', 'b'`], [123, `one of 'a', 'b'`], [null, `one of 'a', 'b'`], [{}, `one of 'a', 'b'`]]) {
                parseNumOpt.resetWarned()
                let { out, funLog } = mkLog()
                getOptReader('t', { k: SECRET, debug: true, funLog }).enum('k', 'a', ['a', 'b'], desc)
                assert.deepStrictEqual(out.map((x) => x[0]), [`[t] invalid opt.k: must be ${d}, using default 'a'`], `desc=${String(desc)}`)
            }
        })

        it(`讀取拋錯之警告reason為unreadable; 每行程同tag同key只警告一次(與rd共用去重表); debug不為true不警告`, function() {
            let { out, funLog } = mkLog()
            let rd = getOptReader('t', withGetter({ debug: true, funLog }, 'k'))
            rd.enum('k', 'a', ['a'])
            rd.enum('k', 'a', ['a'])
            assert.deepStrictEqual(out.map((x) => x[1]), [{ fn: 't', reason: 'unreadable', key: 'k' }])
            let { out: o2, funLog: f2 } = mkLog()
            getOptReader('t2', { k: 'zz', debug: 'true', funLog: f2 }).enum('k', 'a', ['a'])
            getOptReader('t3', { k: 'zz', funLog: f2 }).enum('k', 'a', ['a'])
            assert.deepStrictEqual(o2, [])
            let warned = capture(() => {
                getOptReader('t4', { k: 'zz', debug: true }).enum('k', 'a', ['a'])
            })
            assert.deepStrictEqual(warned, [[`[t4] invalid opt.k: must be one of 'a', using default 'a'`]])
        })

        it(`有效或未給不警告`, function() {
            let { out, funLog } = mkLog()
            let rd = getOptReader('t', { k: 'a', debug: true, funLog })
            rd.enum('k', 'b', ['a'])
            rd.enum('none', 'b', ['a'])
            assert.deepStrictEqual(out, [])
        })
    })

    describe(`自動組成之說明: one of 'a', 'b'(元素之呈現與長度上限)`, function() {

        let autoDesc = (list) => {
            let m = msgOf(() => getOptReader('t', { k: SECRET }).strictEnum('k', 0, list))
            assert.ok(m.startsWith('invalid opt.k: must be '), m)
            return m.slice('invalid opt.k: must be '.length)
        }

        it(`元素種類: 字串加單引號, number、bigint、boolean、null、undefined以String轉(-0為0), Symbol、物件、函數為?`, function() {
            assert.strictEqual(autoDesc(['a', 'b']), `one of 'a', 'b'`)
            assert.strictEqual(autoDesc(['a']), `one of 'a'`)
            assert.strictEqual(autoDesc([1, -0, 2.5, NaN, Infinity]), 'one of 1, 0, 2.5, NaN, Infinity')
            assert.strictEqual(autoDesc([true, false, null, undefined, 7n]), 'one of true, false, null, undefined, 7')
            assert.strictEqual(autoDesc([Symbol('s'), {}, () => 1, [1]]), 'one of ?, ?, ?, ?')
            assert.strictEqual(autoDesc(['', ' ']), `one of '', ' '`)
        })

        it(`字串元素之控制字元與零寬字元換成?(淨化同警告字樣); 含單引號者不跳脫`, function() {
            assert.strictEqual(autoDesc(['a\nb', 'c\u{200b}d', 'e\u{0}f']), `one of 'a?b', 'c?d', 'e?f'`)
            assert.strictEqual(autoDesc([`it's`]), `one of 'it's'`)
        })

        it(`單一字串元素至多32字元: 32字元者原樣, 33字元以上截為前32字元並加...`, function() {
            let s32 = 'a'.repeat(32)
            let s33 = 'a'.repeat(33)
            assert.strictEqual(autoDesc([s32]), `one of '${s32}'`)
            assert.strictEqual(autoDesc([s33]), `one of '${s32}...'`)
            assert.strictEqual(autoDesc(['b'.repeat(500)]), `one of '${'b'.repeat(32)}...'`)
        })

        it(`整串至多200字元: 恰200字元(39個單字元元素)不截斷; 40個元素截斷為前38個加', ...'(共200字元); 元素更多時亦同`, function() {
            let mk = (n) => Array.from({ length: n }, () => 'x')
            let one = `'x'`
            let full = (n) => `one of ${Array.from({ length: n }, () => one).join(', ')}`
            assert.strictEqual(full(39).length, 200)
            assert.strictEqual(autoDesc(mk(39)), full(39))
            let t40 = autoDesc(mk(40))
            assert.strictEqual(t40, `${full(38)}, ...`)
            assert.strictEqual(t40.length, 200)
            assert.strictEqual(autoDesc(mk(1000)), `${full(38)}, ...`)
            assert.strictEqual(autoDesc(mk(38)), full(38)) //未滿200字元
        })

        it(`長元素: 以放得下為止, 至少呈現第1個元素, 不超過200字元`, function() {
            let lst = Array.from({ length: 10 }, (_, i) => String(i).repeat(32)) //各'xxxxxxxx...32字元', 加引號與分隔每個約36字元
            let d = autoDesc(lst)
            assert.ok(d.length <= 200, `length ${d.length}`)
            assert.ok(d.endsWith(', ...'), d)
            assert.ok(d.startsWith(`one of '${'0'.repeat(32)}', '${'1'.repeat(32)}'`), d)
            //最後一個元素放得下(不需保留', ...')時照放: 以一個長元素結尾之list
            let d2 = autoDesc([...Array.from({ length: 4 }, (_, i) => String(i).repeat(32)), 'e'])
            assert.ok(!d2.includes('...'), d2)
            assert.ok(d2.endsWith(`, 'e'`), d2)
        })

        it(`最後一個元素之邊界(mutcheck補案): 加上它恰為201字元者放不下(截為最後放得下之元素後加', ...'), 恰為200字元者照放`, function() {
            let mk = (n) => Array.from({ length: n }, () => 'x')
            let full = (n) => `one of ${Array.from({ length: n }, () => `'x'`).join(', ')}`
            assert.strictEqual(full(38).length, 195)
            let t = autoDesc([...mk(38), 'xx']) //195 + ', ' + 4 = 201
            assert.strictEqual(t, `${full(38)}, ...`)
            assert.strictEqual(t.length, 200)
            assert.strictEqual(autoDesc([...mk(38), 'x']), `${full(38)}, 'x'`) //195 + 2 + 3 = 200
            assert.strictEqual(autoDesc([...mk(38), 'x']).length, 200)
        })

        it(`非最後一個元素之邊界(mutcheck補案): 加上它再留', ...'共201字元者放不下(整串不得超過200字元), 共200字元者照放`, function() {
            let five = Array.from({ length: 5 }, (_, i) => String(i).repeat(32)) //各34字元(含引號), 加分隔共185字元
            let head = `one of ${five.map((x) => `'${x}'`).join(', ')}`
            assert.strictEqual(head.length, 185)
            //第6個元素'abcdefg'(加分隔共11字元)加上後為196字元, 其後須再留', ...'(5字元)共201字元: 放不下, 於其前截斷
            let t = autoDesc([...five, 'abcdefg', 'z'])
            assert.strictEqual(t, `${head}, ...`)
            assert.ok(t.length <= 200, `length ${t.length}`)
            //'abcdef'(加分隔共10字元)加上後為195字元, 再留', ...'共200字元: 放得下; 其後之最後一個元素'z'(5字元)恰使整串為200字元, 照放
            let t2 = autoDesc([...five, 'abcdef', 'z'])
            assert.strictEqual(t2, `${head}, 'abcdef', 'z'`)
            assert.strictEqual(t2.length, 200)
            //其後之最後一個元素'zz'(6字元)放不下, 於其前截斷, 整串恰200字元
            let t3 = autoDesc([...five, 'abcdef', 'zz'])
            assert.strictEqual(t3, `${head}, 'abcdef', ...`)
            assert.strictEqual(t3.length, 200)
        })

        it(`過長之數字類元素(bigint可為任意長)同字串元素截為前32字元並加..., 第1個元素恆能呈現(外審B 2)`, function() {
            let big = 10n ** 200n
            let s32 = String(big).slice(0, 32)
            assert.strictEqual(autoDesc([big]), `one of ${s32}...`)
            assert.strictEqual(autoDesc([big, 'a']), `one of ${s32}..., 'a'`)
            assert.strictEqual(autoDesc([-big]), `one of ${String(-big).slice(0, 32)}...`)
            assert.strictEqual(autoDesc([10n ** 31n]), `one of ${10n ** 31n}`) //32字元者原樣
            assert.strictEqual(autoDesc([10n ** 32n]), `one of ${String(10n ** 32n).slice(0, 32)}...`) //33字元者截斷
            assert.ok(autoDesc(Array.from({ length: 30 }, () => big)).length <= 200)
        })

        it(`desc給了(非空字串)者至多取200字元(同警告字樣之淨化)`, function() {
            let m = msgOf(() => getOptReader('t', { k: SECRET }).strictEnum('k', 0, ['a'], 'z'.repeat(300)))
            assert.strictEqual(m, `invalid opt.k: must be ${'z'.repeat(200)}`)
        })
    })

    describe(`rd.strictEnum`, function() {

        it(`給了且在list內原樣回傳; 未給(含null)取def(def不要求在list內, 不檢測)`, function() {
            let rd = getOptReader('t', { a: 'hr', n: null })
            assert.strictEqual(rd.strictEnum('a', 'day', ['day', 'hr']), 'hr')
            assert.strictEqual(rd.strictEnum('n', 'zzz', ['day', 'hr']), 'zzz')
            assert.strictEqual(rd.strictEnum('none', null, ['day', 'hr']), null)
            assert.strictEqual(getOptReader('t').strictEnum('a', 'zzz', ['day']), 'zzz')
            assert.strictEqual(getOptReader('t', null).strictEnum('a', 7, ['day']), 7)
        })

        it(`給了而不在list: 拋'invalid opt.<key>: must be one of 'a', 'b'', 不含傳入之值; desc給了則用之`, function() {
            for (let v of ['x', '', 'A', 0, true, {}, [], SECRET, NaN]) {
                let m = msgOf(() => getOptReader('t', { mode: v }).strictEnum('mode', 'a', ['a', 'b']))
                assert.strictEqual(m, `invalid opt.mode: must be one of 'a', 'b'`, String(v))
                assert.ok(!m.includes(SECRET))
            }
            assert.strictEqual(msgOf(() => getOptReader('t', { mode: SECRET }).strictEnum('mode', 'a', ['a', 'b'], 'a run mode')), 'invalid opt.mode: must be a run mode')
        })

        it(`讀取拋錯(存取器拋錯)拋'invalid opt.<key>: must be ...'`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', withGetter({}, 'mode')).strictEnum('mode', 'a', ['a', 'b'])), `invalid opt.mode: must be one of 'a', 'b'`)
        })

        it(`opt為invalid(陣列、函數、類別實例、Map、數字、字串)或unreadable(已撤銷之Proxy)拋'${MSG_OPT}', 未給之鍵亦然`, function() {
            class C {
                constructor() {
                    this.mode = 'a'
                }
            }
            for (let o of [Object.assign([], { mode: 'a' }), Object.assign(() => {}, { mode: 'a' }), new C(), new Map([['mode', 'a']]), 5, 'mode', revoked({ mode: 'a' })]) {
                assert.strictEqual(msgOf(() => getOptReader('t', o).strictEnum('mode', 'a', ['a', 'b'])), MSG_OPT)
                assert.strictEqual(msgOf(() => getOptReader('t', o).strictEnum('none', 'a', ['a', 'b'])), MSG_OPT)
            }
        })

        it(`key非字串拋'invalid opt.?: must be <desc>'(desc自動組或給了)`, function() {
            let rd = getOptReader('t', { mode: 'a' })
            assert.strictEqual(msgOf(() => rd.strictEnum(Symbol('m'), 'a', ['a', 'b'])), `invalid opt.?: must be one of 'a', 'b'`)
            assert.strictEqual(msgOf(() => rd.strictEnum(undefined, 'a', ['a', 'b'], 'a mode')), 'invalid opt.?: must be a mode')
            assert.strictEqual(msgOf(() => rd.strictEnum(5, 'a', ['a', 'b'])), `invalid opt.?: must be one of 'a', 'b'`)
        })

        it(`key為空字串(合法之字串鍵)而其值無效: 訊息之鍵為?(mutcheck補案)`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', { '': 1 }).strictEnum('', 0, ['a'])), `invalid opt.?: must be one of 'a'`)
            assert.strictEqual(msgOf(() => getOptReader('t', { '': 1 }).strict('', 0, (x) => x === 2, 'two')), 'invalid opt.?: must be two')
        })

        it(`key之淨化: 控制字元換成?、至多64字元`, function() {
            let k = `a\u{1}b${'c'.repeat(100)}`
            let o = { [k]: 'x' }
            let m = msgOf(() => getOptReader('t', o).strictEnum(k, 'a', ['a']))
            assert.strictEqual(m, `invalid opt.a?b${'c'.repeat(61)}: must be one of 'a'`)
        })

        it(`不警告(debug為true、有funLog亦然)`, function() {
            let { out, funLog } = mkLog()
            let warned = capture(() => {
                assert.strictEqual(msgOf(() => getOptReader('t', { debug: true, funLog, mode: 'zz' }).strictEnum('mode', 'a', ['a', 'b'])), `invalid opt.mode: must be one of 'a', 'b'`)
            })
            assert.deepStrictEqual([out, warned], [[], []])
        })

        it(`與rd.enum、rd.status、rd.strict共用同一份快照(同鍵只取一次描述子)`, function() {
            let n = 0
            let o = {
                get mode() {
                    n++
                    return 'zz'
                },
            }
            let rd = getOptReader('t', o)
            assert.strictEqual(msgOf(() => rd.strictEnum('mode', 'a', ['a', 'b'])), `invalid opt.mode: must be one of 'a', 'b'`)
            assert.strictEqual(rd.enum('mode', 'a', ['a', 'b']), 'a')
            assert.strictEqual(rd.status('mode'), 'given')
            assert.strictEqual(msgOf(() => rd.strict('mode', 'a', (v) => v === 'a', 'x')), 'invalid opt.mode: must be x')
            assert.strictEqual(n, 1)
        })

        it(`與rd.enum之判定一致: 同一list、同一值, enum取def者strictEnum拋, enum回原值者strictEnum回原值`, function() {
            let vals = ['a', 'b', 'c', '', 'A', 1, '1', true, null, undefined, NaN, 0, -0, 1n]
            for (let v of vals) {
                let o = v === undefined ? {} : { k: v }
                let list = ['a', 'b', 1, 0]
                let e = getOptReader('t', o).enum('k', 'DEF', list)
                let m = msgOf(() => getOptReader('t', o).strictEnum('k', 'DEF', list))
                if (e === 'DEF') {
                    assert.ok(m === 'no throw' ? v === undefined || v === null : m === `invalid opt.k: must be one of 'a', 'b', 1, 0`, `${String(v)} -> ${m}`)
                }
                else {
                    assert.strictEqual(m, 'no throw', String(v))
                }
            }
        })
    })
})


//⑫ rd.strictPath
describe(`getOptReader 第1081項⑫ rd.strictPath`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    //safeKey, 規格之「淨化後之key」(控制字元換成?、至多64字元; 測試所用之key不含零寬字元)
    let safeKey = (k) => k.slice(0, 64).replace(/[\u{0}-\u{1f}\u{7f}-\u{9f}]/gu, '?') // eslint-disable-line no-control-regex

    describe(`opt與key之狀態`, function() {

        it(`opt為undefined、null、{}: 鍵未給原樣回傳def(不檢查def: ''、數字、物件、null皆可, 回傳同一參照)`, function() {
            let def = { z: 1 }
            for (let o of [undefined, null, {}, { fd: undefined }, { fd: null }]) {
                let rd = getOptReader('t', o)
                assert.strictEqual(rd.strictPath('fd', def), def)
                assert.strictEqual(rd.strictPath('fd', ''), '')
                assert.strictEqual(rd.strictPath('fd', 123, { segment: true }), 123)
                assert.strictEqual(rd.strictPath('fd', null), null)
                assert.strictEqual(rd.strictPath('fd', undefined), undefined)
            }
        })

        it(`opt為invalid(陣列、函數、類別實例、Map、數字、字串)或unreadable(已撤銷之Proxy): 拋'${MSG_OPT}', 鍵未給亦然(先於key之判定)`, function() {
            class C {
                constructor() {
                    this.fd = './a'
                }
            }
            for (let o of [Object.assign([], { fd: './a' }), Object.assign(() => {}, { fd: './a' }), new C(), new Map([['fd', './a']]), 5, 'fd', revoked({ fd: './a' })]) {
                let rd = getOptReader('t', o)
                assert.strictEqual(msgOf(() => rd.strictPath('fd', './d')), MSG_OPT)
                assert.strictEqual(msgOf(() => rd.strictPath('none', './d')), MSG_OPT)
                assert.strictEqual(msgOf(() => rd.strictPath(Symbol('s'), './d')), MSG_OPT) //opt之判定先於key
            }
        })

        it(`key非字串(Symbol、數字、undefined、物件)拋'invalid opt.?: must be a non-empty string'`, function() {
            let rd = getOptReader('t', { fd: './a' })
            for (let k of [Symbol('fd'), 5, undefined, null, {}, ['fd']]) {
                assert.strictEqual(msgOf(() => rd.strictPath(k, './d')), 'invalid opt.?: must be a non-empty string', typeof k)
            }
        })

        it(`鍵讀取拋錯(存取器拋錯)拋'invalid opt.<key>: must be a non-empty string'(同chkPath(undefined, 'opt.<key>'))`, function() {
            let rd = getOptReader('t', withGetter({}, 'fd'))
            assert.strictEqual(msgOf(() => rd.strictPath('fd', './d')), 'invalid opt.fd: must be a non-empty string')
            assert.strictEqual(msgOf(() => rd.strictPath('fd', './d', { segment: true })), chkPath(undefined, 'opt.fd', { segment: true }))
            assert.strictEqual(msgOf(() => rd.strictPath('fd', './d', { file: true })), chkPath(undefined, 'opt.fd', { file: true }))
        })
    })

    describe(`給了之值: 以chkPath(v, 'opt.<key>', spec)判定; ''原樣回傳(不轉換、不trim), 否則拋其V19訊息`, function() {

        it(`有效之路徑原樣回傳(含前後空白、相對與絕對、UNC、多段; 不轉換)`, function() {
            for (let v of ['./data', 'a', ' ./a ', 'C:\\x\\y', '/var/log', '\\\\srv\\share\\f', '../up', 'a b/c d', '中文/路徑', '.', '..']) {
                assert.strictEqual(getOptReader('t', { fd: v }).strictPath('fd', './d'), v, v)
            }
        })

        it(`無效: 空字串、NUL、非字串(數字、布林、物件、陣列、函數、bigint、Symbol)拋chkPath之V19訊息`, function() {
            let exp = {
                '': 'invalid opt.fd: must be a non-empty string',
                'a\0b': 'invalid opt.fd: must not contain a NUL character',
            }
            for (let [v, m] of Object.entries(exp)) {
                assert.strictEqual(msgOf(() => getOptReader('t', { fd: v }).strictPath('fd', './d')), m, JSON.stringify(v))
            }
            for (let v of [0, 5, true, false, {}, [], ['a'], () => 'a', 5n, Symbol('p'), NaN]) {
                assert.strictEqual(msgOf(() => getOptReader('t', { fd: v }).strictPath('fd', './d')), 'invalid opt.fd: must be a non-empty string', String(typeof v))
            }
        })

        it(`spec: segment、nonBlank、file各自之訊息(與chkPath之JSDoc一致)`, function() {
            let seg = `invalid opt.n: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)`
            assert.strictEqual(msgOf(() => getOptReader('t', { n: 'a/b' }).strictPath('n', 'x', { segment: true })), seg)
            assert.strictEqual(msgOf(() => getOptReader('t', { n: 'nul.txt' }).strictPath('n', 'x', { segment: true })), seg)
            assert.strictEqual(getOptReader('t', { n: 'abc.json' }).strictPath('n', 'x', { segment: true }), 'abc.json')
            assert.strictEqual(msgOf(() => getOptReader('t', { n: '  ' }).strictPath('n', 'x', { nonBlank: true })), 'invalid opt.n: must be a non-blank string')
            assert.strictEqual(msgOf(() => getOptReader('t', { n: 'a/ /b' }).strictPath('n', 'x', { nonBlank: true })), 'invalid opt.n: must not contain a blank path segment')
            assert.strictEqual(getOptReader('t', { n: 'a/ /b' }).strictPath('n', 'x', {}), 'a/ /b')
            assert.strictEqual(getOptReader('t', { n: '  ' }).strictPath('n', 'x'), '  ') //預設收純空白
            assert.strictEqual(msgOf(() => getOptReader('t', { n: 'C:\\' }).strictPath('n', 'x', { file: true })), 'invalid opt.n: must be a file path')
            assert.strictEqual(getOptReader('t', { n: './out/a.json' }).strictPath('n', 'x', { file: true }), './out/a.json')
        })

        it(`spec非一般物件(undefined、null、字串、數字、陣列、函數、類別實例、已撤銷之Proxy、惡意值)視為{}(同chkPath, 不拋錯)`, function() {
            let specs = [undefined, null, 'segment', 5, [], () => {}, new (class Q {})(), revoked({}), ...hostileValues().map((h) => h.value)]
            for (let sp of specs) {
                assert.strictEqual(getOptReader('t', { n: 'a/b' }).strictPath('n', 'x', sp), 'a/b') //{segment:false}: 多段亦收
                assert.strictEqual(msgOf(() => getOptReader('t', { n: '' }).strictPath('n', 'x', sp)), 'invalid opt.n: must be a non-empty string')
            }
        })

        it(`spec之旗標非布林視為false(同chkPath): segment:'yes'、nonBlank:1不生效`, function() {
            assert.strictEqual(getOptReader('t', { n: 'a/b' }).strictPath('n', 'x', { segment: 'yes' }), 'a/b')
            assert.strictEqual(getOptReader('t', { n: ' ' }).strictPath('n', 'x', { nonBlank: 1 }), ' ')
        })

        it(`訊息不含傳入之值(含機密字串、含NUL之值)`, function() {
            let cases = [[`${SECRET}\0x`, {}], [SECRET, { segment: true }], [`${SECRET}/a`, { segment: true }], [SECRET + '   ', { file: true }]]
            for (let [v, sp] of cases) {
                let m = msgOf(() => getOptReader('t', { fd: v }).strictPath('fd', './d', sp))
                assert.ok(m !== 'no throw' ? !m.includes(SECRET) : true, m)
            }
            let m1 = msgOf(() => getOptReader('t', { fd: `${SECRET}\0x` }).strictPath('fd', './d'))
            assert.strictEqual(m1, 'invalid opt.fd: must not contain a NUL character')
        })

        it(`key之淨化: 控制字元換成?、至多64字元; 訊息之name同chkPath(v, 'opt.<淨化後之key>')(chkPath對name再取至多64字元)`, function() {
            for (let k of [`a\u{1}b`, 'c'.repeat(100), `x\u{7f}${'y'.repeat(70)}`, 'fd']) {
                let o = { [k]: '' }
                let m = msgOf(() => getOptReader('t', o).strictPath(k, './d'))
                assert.strictEqual(m, chkPath('', `opt.${safeKey(k)}`), k.slice(0, 10))
            }
        })
    })

    describe(`差異測試: rd.strictPath對任意(值, spec, key)之結果 = chkPath之判定(''回原值, 否則拋其訊息)`, function() {

        let VALUES = [
            './data', 'a', ' ./a ', '', ' ', '   ', '\u3000', '\u00a0', '\ufeff', 'a\0b', '\0', 'a/b', 'a\\b', 'C:\\', 'C:', 'C:a.txt', 'C:\\x\\y.txt', '\\\\srv\\share', '\\\\srv\\share\\f.txt', '\\\\.\\pipe\\x', '\\\\?\\GLOBALROOT\\x',
            '/', '\\', '.', '..', 'a.', 'a ', 'nul', 'con.txt', 'a<b', 'a:b', 'a"b', 'a|b', 'a?b', 'a*b', 'a\u0001b', 'a\u007fb', '中文.txt', 'x/', 'x\\', 'dir/.', 'dir/..', 'f.json',
            0, 5, true, false, {}, [], ['a'], () => 'a', 5n, Symbol('p'), NaN, new String('a'), // eslint-disable-line no-new-wrappers
        ]
        let SPECS = [
            undefined, null, {}, { segment: true }, { nonBlank: true }, { file: true }, { segment: true, nonBlank: true }, { segment: true, file: true }, { nonBlank: true, file: true }, { segment: true, nonBlank: true, file: true },
            { segment: 'yes', nonBlank: 1, file: 0 }, { segment: false }, 'x', [], withGetter({}, 'segment'), withGetter({ nonBlank: true }, 'file'), revoked({ segment: true }),
        ]
        let KEYS = ['fd', 'a\u{1}b', 'k'.repeat(100)]

        let strictPathResult = (key, v, spec) => {
            let o = { [key]: v }
            try {
                return { r: getOptReader('t', o).strictPath(key, 'DEF', spec) }
            }
            catch (err) {
                return { e: err instanceof Error ? err.message : 'not an Error' }
            }
        }

        it(`${VALUES.length}個值 × ${SPECS.length}種spec × ${KEYS.length}種key: 回原值者chkPath為''、拋錯者訊息逐字等於chkPath`, function() {
            let checked = 0
            let threw = 0
            let passed = 0
            for (let key of KEYS) {
                for (let sp of SPECS) {
                    for (let v of VALUES) {
                        let got = strictPathResult(key, v, sp)
                        let msg = chkPath(v, `opt.${safeKey(key)}`, sp)
                        if (msg === '') {
                            assert.ok('r' in got && got.r === v, `pass ${String(typeof v === 'symbol' ? 'sym' : v)} spec#${SPECS.indexOf(sp)} key=${key.slice(0, 5)}`)
                            passed++
                        }
                        else {
                            assert.ok('e' in got && got.e === msg, `throw ${String(typeof v === 'symbol' ? 'sym' : v)} spec#${SPECS.indexOf(sp)} key=${key.slice(0, 5)}: got ${JSON.stringify(got)} want ${JSON.stringify(msg)}`)
                            threw++
                        }
                        checked++
                    }
                }
            }
            assert.strictEqual(checked, VALUES.length * SPECS.length * KEYS.length)
            assert.ok(passed > 50 && threw > 50, `mix passed=${passed} threw=${threw}`) //兩種結果皆有取到
        })
    })

    describe(`不警告、快取與spec之讀法`, function() {

        it(`不警告: debug為true、有funLog、值無效時outer無任何輸出`, function() {
            let out = []
            let warned = capture(() => {
                let rd = getOptReader('t', { debug: true, funLog: (m) => out.push(m), fd: '' })
                assert.strictEqual(msgOf(() => rd.strictPath('fd', './d')), 'invalid opt.fd: must be a non-empty string')
                assert.strictEqual(rd.strictPath('none', './d'), './d')
            })
            assert.deepStrictEqual([out, warned], [[], []])
        })

        it(`spec之debug與funLog為chkPath之設定: 旗標非布林時於spec.funLog警告(tag為'wsemi chkPath', 同chkPath), 鍵未給時不讀spec故無警告`, function() {
            let out = []
            let spec = { debug: true, funLog: (m) => out.push(m), segment: 'yes' }
            let rd = getOptReader('t', { fd: './a' })
            assert.strictEqual(rd.strictPath('none', './d', spec), './d')
            assert.deepStrictEqual(out, [])
            assert.strictEqual(rd.strictPath('fd', './d', spec), './a')
            assert.deepStrictEqual(out, ['[wsemi chkPath] invalid opt.segment: must be a boolean, using default false'])
        })

        it(`與其他成員共用同一份快照(同鍵只取一次描述子): strictPath、rd、status、read`, function() {
            let n = 0
            let o = {
                get fd() {
                    n++
                    return ''
                },
            }
            let rd = getOptReader('t', o)
            assert.strictEqual(msgOf(() => rd.strictPath('fd', './d')), 'invalid opt.fd: must be a non-empty string')
            assert.strictEqual(msgOf(() => rd.strictPath('fd', './d', { segment: true })), `invalid opt.fd: must be a non-empty string`)
            assert.strictEqual(rd.status('fd'), 'given')
            assert.strictEqual(rd.read('fd'), '')
            assert.strictEqual(rd('fd', 'x', (v) => typeof v === 'string', 'a string'), '')
            assert.strictEqual(n, 1)
        })

        it(`spec之旗標只讀一次(每次呼叫): 存取器計數 segment、nonBlank、file各1次, 即使值為有效或無效`, function() {
            let cnt = { segment: 0, nonBlank: 0, file: 0 }
            let spec = {}
            for (let k of Object.keys(cnt)) {
                Object.defineProperty(spec, k, {
                    get() {
                        cnt[k]++
                        return true
                    },
                    enumerable: true,
                    configurable: true,
                })
            }
            let rd = getOptReader('t', { fd: 'a/b' })
            assert.strictEqual(msgOf(() => rd.strictPath('fd', './d', spec)).startsWith('invalid opt.fd: must be a single file or folder name'), true)
            assert.deepStrictEqual(cnt, { segment: 1, nonBlank: 1, file: 1 })
        })

        it(`def不經check: 即使def不合chkPath(空字串、含NUL、非字串)未給時照回`, function() {
            let rd = getOptReader('t', {})
            for (let def of ['', 'a\0b', 5, null, undefined, {}]) {
                assert.strictEqual(rd.strictPath('fd', def, { segment: true, nonBlank: true, file: true }), def)
            }
        })
    })

    //depsOfSource, 原始碼之靜態匯入(import與export...from, 單引號或雙引號, 含只有副作用之import 'x', 含多行之具名清單)所指之同層模組檔名
    let depsOfSource = (s) => {
        let out = []
        let re = /^\s*(?:import|export)\s[^'"]*?from\s+(['"])(\.\/[^'"]+\.mjs)\1|^\s*import\s+(['"])(\.\/[^'"]+\.mjs)\3/gm
        let m
        while ((m = re.exec(s)) !== null) {
            out.push((m[2] || m[4]).slice(2))
        }
        return out
    }

    describe(`單一實作之守門(原始碼)`, function() {

        it(`匯入解析之盲點自測(外審B 12): 雙引號、export from、多行具名清單、只有副作用之import皆取得; 非同層與非.mjs不取`, function() {
            assert.deepStrictEqual(depsOfSource(`import a from './a.mjs'\nimport b from "./b.mjs"\nexport { c } from './c.mjs'\nexport * from "./d.mjs"\nimport {\n    e,\n    f\n} from "./e.mjs"\nimport './g.mjs'\nimport "./h.mjs"\nimport x from 'lodash-es/x.js'\nimport y from './y.js'\nimport z from '../z.mjs'`), ['a.mjs', 'b.mjs', 'c.mjs', 'd.mjs', 'e.mjs', 'g.mjs', 'h.mjs'])
        })

        it(`chkPath.mjs與getOptReader.mjs皆經_chkPathMsg(判定只有一份); chkPath.mjs不再自寫判定; getOptReader.mjs不匯入chkPath.mjs(避免循環匯入)`, function() {
            let chk = fs.readFileSync('./src/chkPath.mjs', 'utf8')
            let rdr = fs.readFileSync('./src/getOptReader.mjs', 'utf8')
            let msg = fs.readFileSync('./src/_chkPathMsg.mjs', 'utf8')
            assert.ok(/from '\.\/_chkPathMsg\.mjs'/.test(chk) && /chkPathMsg\(/.test(chk))
            assert.ok(/from '\.\/_chkPathMsg\.mjs'/.test(rdr) && /chkPathMsg\(/.test(rdr))
            assert.ok(!/isProtectedFilePath|isFileName|chkFsPath/.test(chk.replace(/\/\*\*[\s\S]*?\*\//, '')), 'chkPath.mjs不自寫判定')
            assert.ok(!/from '\.\/chkPath\.mjs'/.test(rdr))
            assert.ok(/from '\.\/_getOptReaderBase\.mjs'/.test(rdr) && !/_chkPathMsg|strictPath/.test(fs.readFileSync('./src/_getOptReaderBase.mjs', 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '')), '本體不含rd.strictPath(R-OPT-READER-BASE-01)')
            assert.ok(!/from '\.\/getOptReader\.mjs'/.test(msg))
        })

        it(`getOptReader.mjs之靜態匯入閉包: 不含循環(閉包內任一模組皆不經匯入回到getOptReader.mjs)、不含fs系重模組(_fsLink、_chkFsDeps、getClearPathName、getPathParent), 閉包為下列25檔(增減即紅, 供低層級打包套件之體積把關)`, function() {
            let deps = (f) => depsOfSource(fs.readFileSync('./src/' + f, 'utf8'))
            let closure = (f, seen = new Set()) => {
                if (seen.has(f)) {
                    return seen
                }
                seen.add(f)
                for (let d of deps(f)) {
                    closure(d, seen)
                }
                return seen
            }
            let all = [...closure('getOptReader.mjs')].sort()
            assert.deepStrictEqual(all, [
                '_arrayLength.mjs', //陣列長度之檢核(R-ARRAY-LENGTH-01, rd.arr所用), 本檔不匯入任何模組
                '_chkFsPath.mjs',
                '_chkPathMsg.mjs',
                '_const.mjs',
                '_fsPathAbs.mjs', //執行平台之path模組(rd.strictPath之spec.abs所用, R-FS-CWD-01), 本檔不匯入任何模組
                '_fsProtected.mjs', //R-FS-PROTECTED-01之單一實作(自_fsLink移出, 本檔不匯入任何模組)
                '_getOptReaderBase.mjs', //不含rd.strictPath之本體(R-OPT-READER-BASE-01)
                '_numOpt.mjs',
                '_numRange.mjs',
                '_plainKind.mjs',
                '_pmMarkHandled.mjs',
                '_safeText.mjs',
                '_winDevName.mjs',
                '_winNameRule.mjs', //R-FS-WINNAME-01之字面判定(自_chkFsWinName、_fsParentDir、_fsLink移出, 只匯入_winDevName)
                'chkOrmStr.mjs', //孤立之代理碼元之判定(isFileName所用), 本檔不匯入任何模組
                'getOptReader.mjs',
                'isFileName.mjs',
                'isPlainObj.mjs',
                'genPm.mjs', //以下五檔: _numOpt.mjs之警告出口以pm2resolve承接opt.funLog之結果(R-CALLBACK-01)
                'isfun.mjs',
                'ispm.mjs',
                'pm2resolve.mjs',
                'pmConvertResolve.mjs',
                'iseint.mjs',
                'isenum.mjs',
            ].sort())
            let cyc = all.filter((m) => m !== 'getOptReader.mjs' && closure(m).has('getOptReader.mjs'))
            assert.deepStrictEqual(cyc, [], '經匯入回到getOptReader.mjs之模組(循環匯入)')
            for (let heavy of ['_fsLink.mjs', '_chkFsDeps.mjs', 'getClearPathName.mjs', 'getPathParent.mjs']) {
                assert.ok(!all.includes(heavy), `${heavy}不得在getOptReader.mjs之匯入閉包內`)
            }
            //R-OPT-READER-BASE-01: 本體之閉包不含路徑之判定鏈(即上列去掉_chkPathMsg與只由其帶入者)與轉絕對路徑者(_fsPathAbs)
            let base = [...closure('_getOptReaderBase.mjs')].sort()
            let chain = ['_chkFsPath.mjs', '_chkPathMsg.mjs', '_fsPathAbs.mjs', '_fsProtected.mjs', '_winDevName.mjs', '_winNameRule.mjs', 'chkOrmStr.mjs', 'isFileName.mjs']
            assert.deepStrictEqual(base, all.filter((m) => m !== 'getOptReader.mjs' && !chain.includes(m)))
        })

        it(`R-OPT-READER-BASE-01: wsemi內部各檔一律匯入_getOptReaderBase.mjs, 只有index.mjs匯入getOptReader.mjs(內部使用rd.strictPath者始可匯入, 現為0檔); 盲點自測: 改寫匯入即被列出`, function() {
            let importersOf = (texts, name) => Object.keys(texts).filter((f) => depsOfSource(texts[f]).includes(name)).sort()
            let texts = {}
            for (let f of fs.readdirSync('./src').filter((v) => v.endsWith('.mjs'))) {
                texts[f] = fs.readFileSync('./src/' + f, 'utf8')
            }
            assert.deepStrictEqual(importersOf(texts, 'getOptReader.mjs'), ['index.mjs'])
            assert.ok(importersOf(texts, '_getOptReaderBase.mjs').length >= 47)
            assert.deepStrictEqual(Object.keys(texts).filter((f) => f !== 'getOptReader.mjs' && /\.strictPath\(/.test(texts[f].replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, ''))), [])
            assert.deepStrictEqual(importersOf({ ...texts, 'debounce.mjs': `import x from "./getOptReader.mjs"` }, 'getOptReader.mjs'), ['debounce.mjs', 'index.mjs'])
        })
    })
})
