import assert from 'assert'
import fs from 'fs'
import vm from 'vm'
import { spawnSync } from 'child_process'
import isArrOrTypedArr from '../src/isArrOrTypedArr.mjs'


//ft1209c(第1038項C1): isArrOrTypedArr(v)回傳布林; 陣列(含空陣列)與型別陣列(含Buffer)為true, DataView、ArrayBuffer、類陣列物件、字串、Set、null、undefined為false
//陣列之判定同isarr(內部標籤), 型別陣列之判定同isu8arr(內部槽)
let typedNames = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array']
if (typeof globalThis.Float16Array === 'function') {
    typedNames.push('Float16Array')
}


//check, 逐項比對(以[名稱, 結果]呈現失敗者; 值本身可能不可讀, 不置入斷言訊息)
let check = (list, want) => {
    for (let [name, v] of list) {
        assert.strict.deepStrictEqual([name, isArrOrTypedArr(v)], [name, want])
    }
}


describe(`isArrOrTypedArr`, function() {

    it(`should be exported by index from its own module`, function() {
        //index於Node內無法整份載入, 故檢查匯出行(須為整行, 被註解掉者不算)
        let c = fs.readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8')
        assert.strict.deepStrictEqual(/^export \{ default as isArrOrTypedArr \} from '\.\/isArrOrTypedArr\.mjs'\r?$/m.test(c), true)
    })

    it(`should return true for arrays, including empty, sparse and subclass instances`, function() {
        class A extends Array {}
        check([['empty', []], ['numbers', [1, 2]], ['sparse', Array(3)], ['subclass', new A()], ['Array.prototype', Array.prototype]], true)
    })

    it(`should return true for every typed array kind, empty ones, subclasses and Node Buffer`, function() {
        class U extends Uint8Array {}
        let list = typedNames.map((n) => [n, new globalThis[n](2)])
        list.push(['empty Float64Array', new Float64Array(0)], ['subclass', new U(1)], ['Buffer', Buffer.from('ab')], ['empty Buffer', Buffer.alloc(0)])
        check(list, true)
        assert.strict.deepStrictEqual(typedNames.length >= 11, true)
    })

    it(`should return false for DataView, ArrayBuffer, array-like object, string, Set, null and undefined (behaviour table)`, function() {
        check([
            ['DataView', new DataView(new ArrayBuffer(2))],
            ['ArrayBuffer', new ArrayBuffer(2)],
            ['SharedArrayBuffer', new SharedArrayBuffer(2)],
            ['array-like', { length: 2, 0: 'a', 1: 'b' }],
            ['empty array-like', { length: 0 }],
            ['empty string', ''],
            ['string', 'ab'],
            ['Set', new Set([1])],
            ['null', null],
            ['undefined', undefined],
        ], false)
    })

    it(`should return false for other values: primitives, plain objects, wrapper objects, functions, Map and arguments`, function() {
        let args = (function() {
            return arguments
        })(1, 2)
        check([
            ['0', 0], ['NaN', NaN], ['true', true], ['bigint', 10n], ['symbol', Symbol('s')],
            ['plain object', {}], ['null prototype', Object.create(null)],
            ['String object', new String('ab')], ['Number object', Object(1)], ['Boolean object', Object(false)], ['BigInt object', Object(1n)], // eslint-disable-line no-new-wrappers
            ['function', function() {}], ['Map', new Map()], ['arguments', args], ['Date', new Date()],
        ], false)
    })

    it(`should return false for objects that only inherit from array prototypes`, function() {
        check([['Object.create(Array.prototype)', Object.create(Array.prototype)], ['Object.create(Uint8Array.prototype)', Object.create(Uint8Array.prototype)], ['Object.create([])', Object.create([1])], ['Object.create(typed)', Object.create(new Uint8Array(2))]], false)
    })

    it(`should judge arrays and typed arrays from another realm (vm) the same way`, function() {
        let x = (code) => vm.runInNewContext(code)
        check([['[]', x('[]')], ['[1]', x('[1]')], ['Uint8Array', x('new Uint8Array(2)')], ['Float64Array', x('new Float64Array(0)')], ['BigInt64Array', x('new BigInt64Array(1)')]], true)
        check([['DataView', x('new DataView(new ArrayBuffer(2))')], ['ArrayBuffer', x('new ArrayBuffer(2)')], ['array-like', x('({ length: 1 })')], ['Set', x('new Set()')], ['Object.create(Array.prototype)', x('Object.create(Array.prototype)')]], false)
    })

    it(`should align the array part with isarr (internal tag) and the typed array part with isu8arr (internal slot)`, function() {
        //同isarr: 偽造標籤'Array'之一般物件為true, 自設他種標籤之真陣列為false, 陣列之Proxy為true
        let a = [1]
        a[Symbol.toStringTag] = 'X'
        check([['fake Array tag', { [Symbol.toStringTag]: 'Array' }], ['Proxy of array', new Proxy([], {})]], true)
        check([['array with own tag', a]], false)
        //同isu8arr: 偽造標籤之一般物件與型別陣列之Proxy為false, 自設他種標籤之真型別陣列為true
        let u = new Uint8Array(1)
        Object.defineProperty(u, Symbol.toStringTag, { value: 'X' })
        check([['fake Uint8Array tag', { [Symbol.toStringTag]: 'Uint8Array' }], ['fake Float64Array tag', { [Symbol.toStringTag]: 'Float64Array' }], ['Proxy of typed array', new Proxy(new Uint8Array(1), {})]], false)
        check([['typed array with own tag', u]], true)
    })

    it(`should return false without throwing for revoked proxies and values whose tag cannot be read`, function() {
        let list = [[], new Uint8Array(1), {}].map((t, i) => {
            let r = Proxy.revocable(t, {})
            r.revoke()
            return [`revoked ${i}`, r.proxy]
        })
        list.push(['tag getter throws', {
            get [Symbol.toStringTag]() {
                throw new Error('x')
            },
        }])
        for (let [name, v] of list) {
            let r
            assert.doesNotThrow(() => {
                r = isArrOrTypedArr(v)
            }, name)
            assert.ok(r === false, name)
        }
    })

    it(`should follow isarr for a real array and the internal slot for a real typed array when the tag getter throws`, function() {
        let bad = {
            get() {
                throw new Error('x')
            },
        }
        check([['array with throwing tag', Object.defineProperty([1], Symbol.toStringTag, bad)]], false)
        check([['typed array with throwing tag', Object.defineProperty(new Uint8Array(1), Symbol.toStringTag, bad)]], true)
    })

    it(`should filter the fallback tag name and follow isu8arr on engines lacking the built-in accessor`, function() {
        //缺%TypedArray%.prototype[Symbol.toStringTag]存取器之舊引擎: typedArrayName退回內部標籤; 以子行程於載入前移除存取器並仿其類別名
        //偽造標籤之一般物件於該類引擎之結果同isu8arr(與其對齊)
        let code = [
            `delete Object.getPrototypeOf(Uint8Array.prototype)[Symbol.toStringTag]`,
            `Object.defineProperty(Uint8Array.prototype, Symbol.toStringTag, { value: 'Uint8Array', configurable: true })`,
            `Object.defineProperty(BigInt64Array.prototype, Symbol.toStringTag, { value: 'BigInt64Array', configurable: true })`,
            `let f = (await import(${JSON.stringify(new URL('../src/isArrOrTypedArr.mjs', import.meta.url).href)})).default`,
            `let g = (await import(${JSON.stringify(new URL('../src/isu8arr.mjs', import.meta.url).href)})).default`,
            `let fake = { [Symbol.toStringTag]: 'Uint8Array' }`,
            `console.log(JSON.stringify([[new Uint8Array(1), new BigInt64Array(1), [], {}, 'ab', null, new DataView(new ArrayBuffer(1)), new ArrayBuffer(1), new Set()].map((v) => f(v)), [g(fake), f(fake)]]))`,
        ].join('\n')
        let p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000, windowsHide: true })
        assert.strict.deepStrictEqual([p.status, p.stdout.trim()], [0, JSON.stringify([[true, true, true, false, false, false, false, false, false], [true, true]])], p.stderr)
    })

})
