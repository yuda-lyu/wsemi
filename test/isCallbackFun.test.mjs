import assert from 'assert'
import vm from 'vm'
import isCallbackFun from '../src/isCallbackFun.mjs'
import { revoked, allTrapsThrow, hostileValues } from './tools/hostileValues.mjs'


//isCallbackFun: 可呼叫之函數且非generator函數(含async generator函數); 不呼叫受檢值、永不拋錯; 讀取內部標籤即拋錯之函數(不可讀者)為false


let fnUnreadable = function() {}
Object.defineProperty(fnUnreadable, Symbol.toStringTag, {
    get() {
        throw new Error('boom')
    },
    configurable: true,
})

let fnGetTrapThrows = new Proxy(function() {}, {
    get() {
        throw new Error('boom')
    },
})

let fnHasTrapThrows = new Proxy(function() {}, {
    has() {
        throw new Error('boom')
    },
})

let withTag = (f, tag) => {
    Object.defineProperty(f, Symbol.toStringTag, { value: tag, configurable: true })
    return f
}

let ctx = vm.createContext({})
let vmGet = (code) => vm.runInContext(code, ctx)


//table, [名稱, 值, 期望]
let table = [
    ['一般函數', function() {}, true],
    ['箭頭函數', () => {}, true],
    ['async函數', async() => {}, true],
    ['generator函數', function*() {}, false],
    ['物件之*方法', ({ *m() {} }).m, false],
    ['類別之*方法', (new (class A {
        *m() {}
    })()).m, false],
    ['async generator函數', async function*() {}, false],
    ['bound之generator函數', function*() {
        yield this
    }.bind(null), false],
    ['Proxy包generator函數', new Proxy(function*() {}, {}), false],
    ['已撤銷之generator函數Proxy', revoked(function*() {}), false],
    ['偽造GeneratorFunction標籤之函數(以標籤判定, 已知)', withTag(function() {}, 'GeneratorFunction'), false],
    ['偽造標籤[object Function]之generator函數(以標籤判定, 已知)', withTag(function*() {}, 'Function'), true],
    ['他realm(vm)之generator函數', vmGet('(function*() {})'), false],
    ['class', class A {}, true],
    ['bound函數', function() {
        return this
    }.bind(null), true],
    ['bound之async generator函數', async function*() {
        yield this
    }.bind(null), false],
    ['內建函數', Math.max, true],
    ['Proxy包函數', new Proxy(function() {}, {}), true],
    ['Proxy包async generator函數', new Proxy(async function*() {}, {}), false],
    ['已撤銷之函數Proxy', revoked(function() {}), false],
    ['已撤銷之async generator函數Proxy', revoked(async function*() {}), false],
    ['已撤銷之物件Proxy', revoked({}), false],
    ['陷阱全拋錯之函數Proxy', new Proxy(function() {}, allTrapsThrow()), false],
    ['只有get陷阱拋錯之函數Proxy', fnGetTrapThrows, false],
    ['只有has陷阱拋錯之函數Proxy(可讀)', fnHasTrapThrows, true],
    ['讀Symbol.toStringTag即拋錯之函數', fnUnreadable, false],
    ['偽造標籤[object Object]之函數', withTag(function() {}, 'Object'), true],
    ['偽造AsyncGeneratorFunction標籤之函數(以標籤判定, 已知)', withTag(function() {}, 'AsyncGeneratorFunction'), false],
    ['偽造Function標籤之非函數', { [Symbol.toStringTag]: 'Function' }, false],
    ['getter拋錯之物件', Object.defineProperty({}, 'x', {
        get() {
            throw new Error('boom')
        },
        enumerable: true,
    }), false],
    ['他realm(vm)之函數', vmGet('(function() {})'), true],
    ['他realm(vm)之async函數', vmGet('(async function() {})'), true],
    ['他realm(vm)之async generator函數', vmGet('(async function*() {})'), false],
    ['undefined', undefined, false],
    ['null', null, false],
    ['數字', 1, false],
    ['字串', 'function', false],
    ['布林', true, false],
    ['Symbol', Symbol('f'), false],
    ['BigInt', 10n, false],
    ['物件', {}, false],
    ['陣列', [], false],
]


describe(`isCallbackFun`, function() {

    for (let [name, v, exp] of table) {
        it(`${name}: ${exp}`, function() {
            let r = null
            assert.doesNotThrow(() => {
                r = isCallbackFun(v)
            })
            assert.ok(r === exp, `expected ${exp}`) //受檢值可能不可讀, 訊息不內插值
        })
    }

    it(`全部惡意值集合皆不拋錯且回傳布林`, function() {
        for (let h of hostileValues()) {
            let r = null
            assert.doesNotThrow(() => {
                r = isCallbackFun(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, typeof r], [h.name, 'boolean'])
        }
    })

    it(`不呼叫受檢值(apply與construct陷阱零次)`, function() {
        let calls = 0
        let p = new Proxy(function() {}, {
            apply() {
                calls += 1
            },
            construct() {
                calls += 1
                return {}
            },
        })
        let r = isCallbackFun(p)
        assert.strict.deepStrictEqual([r, calls], [true, 0])
    })

})
