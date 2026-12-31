import assert from 'assert'
import buffer from 'buffer'
import chkValues from '../src/chkValues.mjs'
import chkValue from '../src/chkValue.mjs'


/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其一律判為無效

//排程第920項子項1: 資料陣列檢測chkValues
//規格: dspec〈輸入參數之檢測機制〉§7(回{ ok, vs, keepIdx, msg }, vs與輸入逐位對應, 第一個無效元素之訊息帶索引)、§7.2〈資料陣列〉(容器須Array.isArray, 否則must be an array; 遇第一個無效元素即失敗, 不做部分處理)、§3.6 A1、V24-3


let FAIL = (msg) => ({ ok: false, vs: undefined, keepIdx: [], msg })

let rp = Proxy.revocable([], {})
rp.revoke()


describe('chkValues', function() {

    it('N2: 逐位轉換, 回新陣列', function() {
        let a = [1, '2', ' 3 ', -0, '1e3']
        let r = chkValues(a, 'N2', 'data')
        assert.deepStrictEqual(r, { ok: true, vs: [1, 2, 3, -0, 1000], keepIdx: [], msg: '' })
        assert.ok(Object.is(r.vs[3], -0))
        assert.notStrictEqual(r.vs, a)
        assert.deepStrictEqual(a, [1, '2', ' 3 ', -0, '1e3']) //輸入不變
    })

    it('N2: 第一個無效元素之訊息帶索引(V24-3)', function() {
        assert.deepStrictEqual(chkValues([1, 2, 3, 'NP', null], 'N2', 'data'), FAIL('invalid data[3]: must be a valid number'))
        assert.deepStrictEqual(chkValues(['0x10'], 'N2', 'data'), FAIL('invalid data[0]: must be a valid number'))
        assert.deepStrictEqual(chkValues([1, Infinity], 'N2', 'data'), FAIL('invalid data[1]: must be a valid number'))
        assert.deepStrictEqual(chkValues([1, 0], 'N2', 'dt', { gt: 0 }), FAIL('invalid dt[1]: must be a positive number'))
        assert.deepStrictEqual(chkValues([1, 1.5], 'N2', 'k', { int: true }), FAIL('invalid k[1]: must be an integer'))
    })

    it('N1: 標記原樣保留於原位置, keepIdx遞增; 無效元素使整體失敗(V24-1)', function() {
        let r = chkValues([1, '-', '2.5', 'NP', '', ' x '], 'N1', 'data')
        assert.deepStrictEqual(r, { ok: true, vs: [1, '-', 2.5, 'NP', '', ' x '], keepIdx: [1, 3, 4, 5], msg: '' })
        assert.deepStrictEqual(chkValues([1, '-', null], 'N1', 'data'), FAIL('invalid data[2]: must be a number, numeric string or marker string'))
        assert.deepStrictEqual(chkValues([1, '-', true], 'N1', 'data'), FAIL('invalid data[2]: must be a number, numeric string or marker string'))
        //標記對應
        assert.deepStrictEqual(chkValues(['-', ' - ', 'NP'], 'N1', 'LL', { markers: { '-': 40 } }), { ok: true, vs: [40, 40, 'NP'], keepIdx: [2], msg: '' })
        //移除標記後之數值與全為數值時相同
        let r2 = chkValues([3, '-', '4'], 'N1', 'data')
        assert.deepStrictEqual(r2.vs.filter((_, i) => !r2.keepIdx.includes(i)), chkValues([3, '4'], 'N2', 'data').vs)
    })

    it('元素判定與chkValue一致', function() {
        let vs = [1, '2', 'x', null, true, 'true', 'y', '', '2024-01-01', {}, [], new Number(1)]
        for (let [k, opt] of [['N1'], ['N2'], ['N3'], ['B1'], ['B2'], ['B3'], ['S1'], ['S2'], ['T1'], ['O1']]) {
            vs.forEach((v, i) => {
                let a = chkValue(v, k, 'd', opt)
                let b = chkValues([v], k, 'd', opt)
                assert.strictEqual(b.ok, a.ok, `${k} ${i}`)
                if (a.ok) {
                    assert.ok(Object.is(b.vs[0], a.v), `${k} ${i}`)
                    assert.deepStrictEqual(b.keepIdx, a.keep ? [0] : [], `${k} ${i}`)
                }
                else {
                    assert.strictEqual(b.msg, a.msg.replace('invalid d:', 'invalid d[0]:'), `${k} ${i}`)
                }
            })
        }
    })

    it('容器: 非陣列、類陣列、已撤銷之Proxy、length不可信', function() {
        for (let v of [undefined, null, 1, 'abc', { 0: 1, length: 1 }, new Uint8Array(1), new Set([1]), (function() {
            return arguments
        })(1)]) {
            assert.deepStrictEqual(chkValues(v, 'N2', 'data'), FAIL('invalid data: must be an array'), String(v))
        }
        assert.deepStrictEqual(chkValues(rp.proxy, 'N2', 'data'), FAIL('invalid data: must be a readable array'))
        let lie = new Proxy([1, 2, 3], {
            get(t, k) {
                return k === 'length' ? 1 : Reflect.get(t, k)
            }
        })
        assert.deepStrictEqual(chkValues(lie, 'N2', 'data'), FAIL('invalid data: must be a readable array'))
        let nan = new Proxy([1], {
            get(t, k) {
                return k === 'length' ? NaN : Reflect.get(t, k)
            }
        })
        assert.deepStrictEqual(chkValues(nan, 'N2', 'data'), FAIL('invalid data: must be a readable array'))
        let thr = new Proxy([1], {
            get(t, k) {
                if (k === 'length') {
                    throw new Error('pw1234')
                } return Reflect.get(t, k)
            }
        })
        assert.deepStrictEqual(chkValues(thr, 'N2', 'data'), FAIL('invalid data: must be a readable array'))
    })

    it('空陣列: 預設有效; nonEmpty為true時無效', function() {
        assert.deepStrictEqual(chkValues([], 'N2', 'data'), { ok: true, vs: [], keepIdx: [], msg: '' })
        assert.deepStrictEqual(chkValues([], 'N2', 'data', { nonEmpty: false }), { ok: true, vs: [], keepIdx: [], msg: '' })
        assert.deepStrictEqual(chkValues([], 'N2', 'data', { nonEmpty: true }), FAIL('invalid data: must be a non-empty array'))
        assert.deepStrictEqual(chkValues([1], 'N2', 'data', { nonEmpty: true }), { ok: true, vs: [1], keepIdx: [], msg: '' })
        assert.deepStrictEqual(chkValues([1], 'N2', 'data', { nonEmpty: 'true' }), FAIL('chkValues: invalid opt.nonEmpty: must be a boolean'))
        assert.deepStrictEqual(chkValues([1], 'B1', 'data', { nonEmpty: true }), FAIL('invalid data[0]: must be a boolean'))
        //nonEmpty與種類之鍵並用
        assert.deepStrictEqual(chkValues([], 'S3', 'data', { list: ['a'], nonEmpty: true }), FAIL('invalid data: must be a non-empty array'))
    })

    it('元素: 存取器無效且不呼叫getter, 空洞視為undefined, 讀取拋錯無效', function() {
        let n = 0
        let a = [1, 2]
        Object.defineProperty(a, 1, {
            get() {
                n++; return 2
            },
            enumerable: true
        })
        assert.deepStrictEqual(chkValues(a, 'N2', 'data'), FAIL('invalid data[1]: must be a readable value'))
        assert.strictEqual(n, 0)
        // eslint-disable-next-line no-sparse-arrays
        assert.deepStrictEqual(chkValues([1, , 3], 'N2', 'data'), FAIL('invalid data[1]: must be a valid number'))
        // eslint-disable-next-line no-sparse-arrays
        assert.deepStrictEqual(chkValues([1, , 3], 'N1', 'data'), FAIL('invalid data[1]: must be a number, numeric string or marker string'))
        //繼承之索引(原型污染)不讀
        let proto = Object.create(Array.prototype)
        proto[1] = 5
        let sp = [1]
        sp.length = 2
        Object.setPrototypeOf(sp, proto)
        assert.deepStrictEqual(chkValues(sp, 'N2', 'data'), FAIL('invalid data[1]: must be a valid number'))
        //核對length時只讀其屬性描述(R-ARRAY-LENGTH-01規則1): 該處拋錯為不可讀之陣列; 索引之屬性描述拋錯者為該元素不可讀
        let gpLen = new Proxy([1, 2, 3], {
            getOwnPropertyDescriptor(t, k) {
                if (k === 'length') {
                    throw new Error('pw1234')
                }
                return Reflect.getOwnPropertyDescriptor(t, k)
            }
        })
        assert.deepStrictEqual(chkValues(gpLen, 'N2', 'data'), FAIL('invalid data: must be a readable array'))
        let gp0 = new Proxy([1, 2, 3], {
            getOwnPropertyDescriptor(t, k) {
                if (k === '2') {
                    throw new Error('pw1234')
                } return Reflect.getOwnPropertyDescriptor(t, k)
            }
        })
        assert.deepStrictEqual(chkValues(gp0, 'N2', 'data'), FAIL('invalid data[2]: must be a readable value'))
        //核對length不走訪索引: 各索引之屬性描述只於讀取該元素時讀一次
        let c2 = 0
        let gp = new Proxy([1, 2, 3], {
            getOwnPropertyDescriptor(t, k) {
                if (k === '2') {
                    c2++
                }
                return Reflect.getOwnPropertyDescriptor(t, k)
            }
        })
        assert.deepStrictEqual(chkValues(gp, 'N2', 'data').vs, [1, 2, 3])
        assert.strictEqual(c2, 1)
    })

    //排程第1369項①之快路徑(帳本R-CHK-VALUE-01): 原生陣列之原始數值元素免建立屬性描述物件; 透明Proxy走原路徑, 兩路徑之回傳須逐值相同
    let samples = () => {
        let protoData = [1, , 3] // eslint-disable-line no-sparse-arrays
        Object.setPrototypeOf(protoData, Object.create(Array.prototype, { 1: { value: 9, enumerable: true } }))
        let nonEnum = [1, 2, 3]
        Object.defineProperty(nonEnum, 1, { value: 7, enumerable: false })
        let extra = [1, 2]
        extra.foo = 1
        extra['1e10'] = 1
        extra['4294967295'] = 1
        let tail = [1, 2, 3]
        tail.length = 5
        return [[1, 2, 3], [-0, 0.5, -2.25, 1e308], [1, NaN, 3], [1, Infinity], [-Infinity], [1, '2', 3], ['1', 2, 3], [1, '-', 2.5, 'NP'],
            [1, null], [1, undefined], [true, false], [1, , 3], new Array(3), tail, protoData, nonEnum, extra, Object.freeze([1, 2]), Object.seal([1, 2]), // eslint-disable-line no-sparse-arrays
            [], Array.from({ length: 3000 }, (_, i) => i - 100), [1, 2, NaN, 'x', 4], [new Number(1)], [1n, 2], ['a', 'y']]
    }

    it('快路徑與原路徑(透明Proxy)之回傳逐值相同', function() {
        for (let [k, opt] of [['N1'], ['N2'], ['N3'], ['N2', { int: true }], ['N2', { min: 0, max: 2 }], ['N1', { markers: { '-': 40 } }], ['B1'], ['S1'], ['S3', { list: ['a', 'y'] }]]) {
            samples().forEach((a, i) => {
                let fast = chkValues(a, k, 'data', opt)
                let slow = chkValues(new Proxy(a, {}), k, 'data', opt)
                assert.deepStrictEqual(fast, slow, `${k} ${JSON.stringify(opt)} #${i}`)
                if (fast.ok) {
                    assert.strictEqual(fast.vs.length, a.length, `${k} #${i}`)
                }
            })
        }
    })

    it('快路徑: 繼承之資料索引不讀(空洞仍視為undefined), 中途之存取器不呼叫', function() {
        let sp = [1, , 3] // eslint-disable-line no-sparse-arrays
        Object.setPrototypeOf(sp, Object.create(Array.prototype, { 1: { value: 9, enumerable: true } }))
        assert.strictEqual(sp[1], 9)
        assert.deepStrictEqual(chkValues(sp, 'N2', 'data'), FAIL('invalid data[1]: must be a valid number'))
        let n = 0
        let get = () => {
            n++; return 1
        }
        for (let at of [0, 1, 700]) {
            let a = Array.from({ length: 1000 }, (_, i) => i)
            Object.defineProperty(a, at, { get, configurable: true })
            assert.deepStrictEqual(chkValues(a, 'N2', 'data'), FAIL(`invalid data[${at}]: must be a readable value`), `at ${at}`)
        }
        for (let d of [{ set: () => {} }, { get: undefined, set: undefined }]) {
            let a = [1, 2, 3]
            Object.defineProperty(a, 1, { ...d, configurable: true })
            assert.deepStrictEqual(chkValues(a, 'N2', 'data'), FAIL('invalid data[1]: must be a readable value'))
        }
        assert.strictEqual(n, 0)
    })

    it('陣列Proxy走原路徑: 元素取自屬性描述(不經get陷阱)', function() {
        let p = new Proxy([1, 2], {
            get(t, k, r) {
                return k === '0' || k === '1' ? 'pw1234zz' : Reflect.get(t, k, r)
            }
        })
        assert.deepStrictEqual(chkValues(p, 'N2', 'data'), { ok: true, vs: [1, 2], keepIdx: [], msg: '' })
    })

    it('快路徑確有作用: 原生數值陣列不逐元素建立屬性描述物件, 亦不以Object.keys核對length', function() {
        let a = Array.from({ length: 100 }, (_, i) => i)
        let gopd = Object.getOwnPropertyDescriptor
        let keys = Object.keys
        let seen = []
        Object.getOwnPropertyDescriptor = (o, k) => {
            if (o === a) {
                seen.push('gopd')
            }
            return gopd(o, k)
        }
        Object.keys = (o) => {
            if (o === a) {
                seen.push('keys')
            }
            return keys(o)
        }
        let r
        try {
            r = chkValues(a, 'N2', 'data')
        }
        finally {
            Object.getOwnPropertyDescriptor = gopd
            Object.keys = keys
        }
        assert.strictEqual(r.ok, true)
        assert.deepStrictEqual(seen, [])
    })

    it('不呼叫元素之方法、訊息不帶值', function() {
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
            }
        }
        for (let k of ['N1', 'N2', 'N3', 'B2', 'S1', 'T1']) {
            let r = chkValues([1, spy], k, 'data')
            assert.strictEqual(r.ok, false, k)
        }
        assert.strictEqual(n, 0)
        let r = chkValues(['1', 'pw1234zz'], 'N2', 'data')
        assert.strictEqual(r.msg, 'invalid data[1]: must be a valid number')
    })

    it('宣告錯誤以chkValues: 為前綴; name非空字串以外以?代替', function() {
        assert.deepStrictEqual(chkValues([1], 'X', 'data').msg.startsWith('chkValues: invalid kind: must be one of '), true)
        assert.deepStrictEqual(chkValues([1], 'N2', 'data', [1]), FAIL('chkValues: invalid opt: must be a plain object'))
        assert.deepStrictEqual(chkValues([1], 'N2', 'data', { min: 'a' }), FAIL('chkValues: invalid opt.min: must be a valid number'))
        assert.deepStrictEqual(chkValues(1, 'N2', null), FAIL('invalid ?: must be an array'))
        assert.deepStrictEqual(chkValues([null], 'N2', ''), FAIL('invalid ?[0]: must be a valid number'))
    })

    it('外審修正(排程第920項): nonEmpty為true時非陣列之訊息、S3允許值過長與name過長不拋錯', function() {
        //nonEmpty為true時, 非陣列之容器訊息與空陣列相同(呼叫端宣告須為非空陣列)
        for (let v of [undefined, null, 1, 'abc', {}, { length: 1, 0: 1 }]) {
            assert.deepStrictEqual(chkValues(v, 'N2', 'data', { nonEmpty: true }), FAIL('invalid data: must be a non-empty array'), String(v))
            assert.deepStrictEqual(chkValues(v, 'N2', 'data', { nonEmpty: false }), FAIL('invalid data: must be an array'), String(v))
        }
        //S3之描述超過1000字元者改為固定詞彙; 空陣列不需描述, 照常有效
        let big = 'x'.repeat(1 << 20)
        let list = new Array(600).fill(big)
        assert.deepStrictEqual(chkValues([], 'S3', 'data', { list }), { ok: true, vs: [], keepIdx: [], msg: '' })
        assert.deepStrictEqual(chkValues([big, 'y'], 'S3', 'data', { list }), FAIL('invalid data[1]: must be one of the values in opt.list'))
        //name過長(與訊息合計超過字串上限)不拋錯
        let MAX = buffer.constants.MAX_STRING_LENGTH
        let nm = ''
        while (nm.length + big.length <= MAX - 2) {
            nm += big
        }
        nm += big.slice(0, MAX - 2 - nm.length)
        assert.deepStrictEqual(chkValues([1, 'a'], 'N2', nm), FAIL('chkValues: can not build the message'))
        assert.deepStrictEqual(chkValues(1, 'N2', nm), FAIL('chkValues: can not build the message'))
        assert.strictEqual(chkValues([1], 'N2', nm).ok, true)
    })

    it('預設宣告快取不受Object.prototype上同名屬性影響(排程第1385項)', async function() {
        //新實例: 快取尚未建立時, 繼承之屬性不得被當成快取值
        let { kindDecl } = await import(`../src/_chkKind.mjs?bareExtra=${Date.now()}`)
        let d
        // eslint-disable-next-line no-extend-native
        Object.defineProperty(Object.prototype, 'N2', { value: { kind: 'poison' }, configurable: true, writable: true })
        try {
            d = kindDecl('N2', undefined, ['nonEmpty'])
        }
        finally {
            delete Object.prototype.N2
        }
        assert.strictEqual(d.kind, 'N2')
    })

})
