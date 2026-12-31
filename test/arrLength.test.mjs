import assert from 'assert/strict'
import vm from 'vm'
import arrLength from '../src/arrLength.mjs'
import isArrayLengthOk, { readLength } from '../src/_arrayLength.mjs'


//規格(arrLength之JSDoc, R-ARRAY-LENGTH-01): 回傳可用於走訪之長度(0~2^32-1之整數), 不可用者回null, 不拋錯; 長度只讀一次


let MAX = 4294967295


//lying, 只攔截讀取length之代理物件; get記錄讀取次數
let lying = (t, f) => {
    let n = 0
    let p = new Proxy(t, {
        get: (o, k) => {
            if (k === 'length') {
                n++
                return f()
            }
            return Reflect.get(o, k)
        },
    })
    return { p, count: () => n }
}


describe(`arrLength`, function() {

    it(`真陣列與型別陣列回傳其長度`, function() {
        assert.equal(arrLength([]), 0)
        assert.equal(arrLength([1, 2, 3]), 3)
        assert.equal(arrLength([null, undefined]), 2)
        assert.equal(arrLength(new Array(5)), 5) //空位陣列
        assert.equal(arrLength(new Array(MAX)), MAX)
        assert.equal(arrLength(new Uint8Array(4)), 4)
        assert.equal(arrLength(new Float64Array(0)), 0)
        assert.equal(arrLength(new BigInt64Array(2)), 2)
        assert.equal(arrLength(Buffer.alloc(3)), 3)
        assert.equal(arrLength(vm.runInNewContext('[1, 2]')), 2) //他環境
        assert.equal(arrLength(vm.runInNewContext('new Uint16Array(6)')), 6)
        class A extends Array {}
        assert.equal(arrLength(A.from([1, 2])), 2)
    })

    it(`不是陣列者回null: 字串、{ length }物件、arguments、DataView、ArrayBuffer、null等`, function() {
        let args = (function() {
            return arguments
        })(1, 2)
        for (let v of [undefined, null, 0, 3, NaN, true, '', 'abc', {}, { length: 2 }, args, (a, b) => a, new DataView(new ArrayBuffer(4)), new ArrayBuffer(4), new Map([[1, 2]]), new Set([1]), new Date(), Symbol('a'), 5n, Object.create([1, 2])]) {
            assert.equal(arrLength(v), null)
        }
        assert.equal(arrLength(), null)
    })

    it(`型別陣列之長度取自內部資料, 不受自訂或會拋錯之length屬性影響`, function() {
        let u = new Uint8Array(3)
        Object.defineProperty(u, 'length', { value: 99 })
        assert.equal(arrLength(u), 3)
        let e = new Uint8Array(2)
        Object.defineProperty(e, 'length', {
            get: () => {
                throw new Error('length boom')
            },
        })
        assert.equal(arrLength(e), 2)
        assert.equal(arrLength(new Proxy(new Uint8Array(3), {})), null) //型別陣列之代理物件不是型別陣列
    })

    it(`代理物件: 長度可用者照回, 只讀一次`, function() {
        assert.equal(arrLength(new Proxy([1, 2], {})), 2)
        let ok = lying([1, 2], () => 2)
        assert.equal(arrLength(ok.p), 2)
        assert.equal(ok.count(), 1)
        let bad = lying([1, 2], () => 1)
        assert.equal(arrLength(bad.p), null)
        assert.equal(bad.count(), 1)
        let zero = arrLength(lying([], () => -0).p)
        assert.ok(Object.is(zero, 0) || Object.is(zero, -0))
    })

    it(`代理物件: 非整數、為負、逾上限、少報、讀取拋錯、已撤銷者回null`, function() {
        for (let len of [NaN, Infinity, 1.5, -1, '2', null, undefined, {}, 2n, true, MAX + 1, 2 ** 53, 0, 1]) {
            assert.equal(arrLength(lying([7, 8], () => len).p), null, String(len))
        }
        assert.equal(arrLength(lying([1], () => {
            throw new Error('length boom')
        }).p), null)
        assert.equal(arrLength(new Proxy([1], {
            getOwnPropertyDescriptor: () => {
                throw new Error('desc boom')
            },
        })), null)
        let rv = Proxy.revocable([1], {})
        rv.revoke()
        assert.equal(arrLength(rv.proxy), null)
    })

    it(`代理物件: 多報者與空位陣列無從分辨, 照回; 上限為2^32-1`, function() {
        assert.equal(arrLength(lying([7, 8], () => 5).p), 5)
        assert.equal(arrLength(lying([7, 8], () => MAX).p), MAX)
    })

    it(`代理物件: 少報之範圍內全為空位者亦回null`, function() {
        assert.equal(arrLength(lying(new Array(3), () => 1).p), null)
        assert.equal(arrLength(lying(new Array(3), () => 3).p), 3)
    })

    it(`與內部readLength同一份判定: 陣列之結果逐一相同`, function() {
        for (let len of [NaN, 0, 1, 2, 3, 1.5, '2', MAX, MAX + 1]) {
            assert.equal(arrLength(lying([7, 8], () => len).p), readLength(lying([7, 8], () => len).p), String(len))
        }
    })

})


describe(`isArrayLengthOk: 少報之判定`, function() {

    it(`由length之屬性描述判定, 不逐鍵列舉(ownKeys、逐鍵之描述皆不觸發)`, function() {
        let log = []
        let p = new Proxy([1, 2, 3], {
            ownKeys: (o) => {
                log.push('ownKeys')
                return Reflect.ownKeys(o)
            },
            getOwnPropertyDescriptor: (o, k) => {
                log.push(`desc ${String(k)}`)
                return Reflect.getOwnPropertyDescriptor(o, k)
            },
        })
        assert.equal(isArrayLengthOk(p, 3), true)
        assert.equal(isArrayLengthOk(p, 2), false)
        assert.deepEqual(log, ['desc length', 'desc length'])
    })

    it(`以ownKeys隱藏索引鍵、或索引鍵不可列舉者, 少報亦判得出`, function() {
        let hide = new Proxy([1, 2, 3], { ownKeys: () => ['length'] })
        assert.equal(isArrayLengthOk(hide, 1), false)
        let a = [1]
        Object.defineProperty(a, 1, { value: 2, enumerable: false, configurable: true, writable: true })
        assert.equal(isArrayLengthOk(a, 1), false)
        assert.equal(isArrayLengthOk(a, 2), true)
    })

    it(`長度不合法者不讀取屬性描述`, function() {
        let n = 0
        let p = new Proxy([1], {
            getOwnPropertyDescriptor: (o, k) => {
                n++
                return Reflect.getOwnPropertyDescriptor(o, k)
            },
        })
        for (let v of [NaN, -1, 1.5, '1', MAX + 1, null]) {
            assert.equal(isArrayLengthOk(p, v), false)
        }
        assert.equal(n, 0)
    })

})
