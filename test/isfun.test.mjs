import assert from 'assert'
import isFunction from 'lodash-es/isFunction.js'
import isfun from '../src/isfun.mjs'
import { nonFunValues, revokedFn } from './tools/caseKit.mjs'
import { hostileValues } from './tools/hostileValues.mjs'


describe(`isfun`, function() {

    it(`should return false when input '2019-01-01'`, function() {
        let r = isfun('2019-01-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21-01'`, function() {
        let r = isfun('2019-21-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return true when input function() {}`, function() {
        let r = isfun(function() {})
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input () => {}`, function() {
        let r = isfun(() => {})
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input async function() {}`, function() {
        let r = isfun(async function() {})
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input function* () {}`, function() {
        //改委派lodash之isFunction後generator函數亦為函數; 原以toString標籤判定之實作漏掉此類
        let r = isfun(function* () {})
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input class {}`, function() {
        let r = isfun(class {})
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input a bound function`, function() {
        let f = function() {}
        let r = isfun(f.bind(null))
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false when input '1.25'`, function() {
        let r = isfun('1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125'`, function() {
        let r = isfun('125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 125`, function() {
        let r = isfun(125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -125`, function() {
        let r = isfun(-125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 1.25`, function() {
        let r = isfun(1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -1.25`, function() {
        let r = isfun(-1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125abc'`, function() {
        let r = isfun('125abc')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc125'`, function() {
        let r = isfun('abc125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '12a5'`, function() {
        let r = isfun('12a5')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ''`, function() {
        let r = isfun('')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input false`, function() {
        let r = isfun(false)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input []`, function() {
        let r = isfun([])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{}]`, function() {
        let r = isfun([{}])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{ a: 123 }]`, function() {
        let r = isfun([{ a: 123 }])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['']`, function() {
        let r = isfun([''])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['abc']`, function() {
        let r = isfun(['abc'])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input {}`, function() {
        let r = isfun({})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123 }`, function() {
        let r = isfun({ a: 123 })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123, b: null, c: [45.67] }`, function() {
        let r = isfun({ a: 123, b: null, c: [45.67] })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input null`, function() {
        let r = isfun(null)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input undefined`, function() {
        let r = isfun(undefined)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input NaN`, function() {
        let r = isfun(NaN)
        assert.strict.deepStrictEqual(r, false)
    })

})


//判斷函數不應拋錯(使用者2026-11-16 批6裁定③; dspec〈輸入參數之檢測機制〉§5.3 C2): isfun對任何輸入皆不拋錯(第836項起以typeof判定, 已撤銷之函數Proxy為true)
//  原內部模組_isFunSafe(test/_isFunSafe.test.mjs)之案移至此, _isFunSafe已移除, 其使用站點改回isfun
describe(`isfun 不拋錯(原_isFunSafe之案, dspec §11 W-15、批6裁定③)`, function() {

    it(`函數(一般、箭頭、async、generator、async generator、class、內建)為true`, function() {
        class C {}
        for (let f of [function() {}, () => {}, async () => {}, function* () {}, async function* () {}, C, Math.max, Object, class extends C {}]) {
            assert.strict.deepStrictEqual(isfun(f), true)
        }
    })

    it(`非函數(10值)為false, 已撤銷之物件Proxy亦為false, 不外拋`, function() {
        for (let [k, v] of nonFunValues()) {
            assert.strict.deepStrictEqual([k, isfun(v)], [k, false])
        }
    })

    it(`回傳值恆為布林值(不回傳truthy之其他值)`, function() {
        for (let v of [function() {}, undefined, null, 0, 'a', {}, [], revokedFn()]) {
            assert.strict.deepStrictEqual(typeof isfun(v), 'boolean')
        }
    })

    it(`惡意值(已撤銷之Proxy、陷阱全拋錯之Proxy、讀取標籤即拋錯之物件)皆不拋錯, 結果同typeof(函數之Proxy為true, 其餘為false)`, function() {
        //第836項: isfun以typeof判定, typeof不觸發Proxy之陷阱, 已撤銷或陷阱全拋錯之函數Proxy仍為'function'
        let nFun = 0
        for (let h of hostileValues()) {
            let r = null
            assert.doesNotThrow(() => {
                r = isfun(h.value)
            }, h.name)
            let isF = typeof h.value === 'function'
            nFun += isF ? 1 : 0
            assert.strict.deepStrictEqual([h.name, r], [h.name, isF])
        }
        //前提: 惡意值集含函數之Proxy(否則上方之true分支未被檢驗)
        assert.ok(nFun >= 2, 'hostileValues must contain function proxies')
    })

    it(`有效之函數Proxy(未撤銷)為true, 撤銷後typeof仍為function故仍為true`, function() {
        assert.strict.deepStrictEqual(isfun(new Proxy(function() {}, {})), true)
        let r = Proxy.revocable(function() {}, {})
        assert.strict.deepStrictEqual(isfun(r.proxy), true)
        r.revoke()
        assert.strict.deepStrictEqual(isfun(r.proxy), true)
    })

})


//第836項(主控裁甲): isfun由lodash isFunction(內部標籤)改為typeof; 以下各案修前(lodash版)皆紅
describe(`isfun 以typeof判定(第836項)`, function() {

    it(`async generator函數為true(lodash isFunction為false)`, function() {
        let ag = async function* () {}
        assert.strict.deepStrictEqual(isFunction(ag), false) //前提: 舊判定為false, 使本案有鑑別力
        assert.strict.deepStrictEqual(isfun(ag), true)
        let o = {
            async * m() {},
        }
        assert.strict.deepStrictEqual(isfun(o.m), true)
    })

    it(`已撤銷之函數Proxy為true且不拋錯(lodash isFunction拋TypeError)`, function() {
        let p = revokedFn()
        assert.strict.throws(() => isFunction(p), TypeError) //前提
        assert.strict.deepStrictEqual(isfun(p), true)
        assert.strict.throws(() => p(), TypeError) //呼叫時才拋, 由使用端承接
    })

    it(`偽造標籤之非函數物件為false: 不可寫之Symbol.toStringTag為Function、AsyncFunction、GeneratorFunction、Proxy者(lodash isFunction為true)`, function() {
        for (let t of ['Function', 'AsyncFunction', 'GeneratorFunction', 'Proxy']) {
            let o = {}
            Object.defineProperty(o, Symbol.toStringTag, { value: t, writable: false })
            assert.strict.deepStrictEqual([t, isFunction(o)], [t, true]) //前提
            assert.strict.deepStrictEqual([t, isfun(o)], [t, false])
        }
        //原型上之存取器型偽標籤(類別實例)
        class C {
            get [Symbol.toStringTag]() {
                return 'Function'
            }
        }
        assert.strict.deepStrictEqual([isFunction(new C()), isfun(new C())], [true, false])
    })

    it(`設有不可寫之偽標籤之真函數為true(lodash isFunction為false)`, function() {
        let f = function() {}
        Object.defineProperty(f, Symbol.toStringTag, { value: 'Object', writable: false })
        assert.strict.deepStrictEqual(isFunction(f), false) //前提
        assert.strict.deepStrictEqual(isfun(f), true)
    })

    it(`不讀被檢測值之任何屬性與陷阱(Proxy之全部陷阱皆不被觸發)`, function() {
        let n = 0
        let h = new Proxy({}, {
            get() {
                n++
                return () => {
                    throw new Error('trap')
                }
            },
        })
        let pf = new Proxy(function() {}, h)
        let po = new Proxy({}, h)
        assert.strict.deepStrictEqual([isfun(pf), isfun(po), n], [true, false, 0])
    })

})
