import assert from 'assert'
import { fileURLToPath } from 'url'
import isblob from '../src/isblob.mjs'
import { hostileValues } from './tools/hostileValues.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


let slotRunner = fileURLToPath(new URL('./tools/slotEnvRunner.mjs', import.meta.url))


//第836項(主控裁甲): isblob由內部標籤(+instanceof)改為內建Blob.prototype.size存取器(內部槽); 以下「偽造標籤」「他實作」各案修前皆紅
describe(`isblob 以內部槽判定(第836項)`, function() {

    it(`偽造標籤([object Blob]、[object File])之一般物件為false`, function() {
        for (let t of ['Blob', 'File']) {
            let o = { [Symbol.toStringTag]: t }
            assert.strict.deepStrictEqual(Object.prototype.toString.call(o), `[object ${t}]`) //前提: 標籤確為偽造之值
            assert.strict.deepStrictEqual([t, isblob(o)], [t, false])
        }
        //偽造標籤並帶Blob之成員(size、type、slice、arrayBuffer)者亦為false
        let o2 = { [Symbol.toStringTag]: 'Blob', size: 3, type: '', slice: () => {}, arrayBuffer: async () => new ArrayBuffer(3) }
        assert.strict.deepStrictEqual(isblob(o2), false)
    })

    it(`非原生實作(具size存取器與Blob標籤之類別實例, 如polyfill)為false`, function() {
        class PolyBlob {
            get size() {
                return 0
            }

            get [Symbol.toStringTag]() {
                return 'Blob'
            }
        }
        assert.strict.deepStrictEqual(isblob(new PolyBlob()), false)
    })

    it(`真Blob自設他種標籤者仍為true(不讀Symbol.toStringTag)`, function() {
        let bb = Object.defineProperty(new Blob(['x']), Symbol.toStringTag, { value: 'Object' })
        assert.strict.deepStrictEqual(Object.prototype.toString.call(bb), '[object Object]')
        assert.strict.deepStrictEqual(isblob(bb), true)
    })

    it(`Node之已知限制: Proxy包裝之真Blob、以真Blob為原型之物件為true(Node之Blob以自有Symbol屬性判定; 瀏覽器為false)`, function() {
        let bb = new Blob(['ab'])
        assert.strict.deepStrictEqual([isblob(new Proxy(bb, {})), isblob(Object.create(bb))], [true, true])
    })

    it(`真Blob之自有屬性複製到一般物件(Object.assign、逐一複製Symbol鍵, 原型為Object.prototype或null)者為false(ws836外審sol #3)`, function() {
        let bb = new Blob(['ab'])
        let c1 = Object.assign({}, bb)
        let c2 = Object.create(null)
        for (let s of Object.getOwnPropertySymbols(bb)) {
            c2[s] = bb[s]
        }
        //前提: Node之存取器本身對複製品回數字(否則此案無鑑別力)
        let g = Object.getOwnPropertyDescriptor(Blob.prototype, 'size').get
        assert.strict.deepStrictEqual(typeof g.call(c1), 'number')
        assert.strict.deepStrictEqual([isblob(c1), isblob(c2)], [false, false])
    })

    it(`惡意值(已撤銷之Proxy、陷阱全拋錯之Proxy、讀取標籤即拋錯之物件等)皆為false且不拋錯`, function() {
        for (let h of hostileValues()) {
            let r = null
            assert.doesNotThrow(() => {
                r = isblob(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, false])
        }
    })

    it(`執行環境無全域Blob者一律為false; 載入後才提供Blob者於呼叫時取得存取器; 載入後全域被換成他實作仍依載入時之內建判定(子行程替身)`, function() {
        let a = runChildCase(slotRunner, 'noGlobalBlob').r
        assert.strict.deepStrictEqual(a, { ok: true, r: { blob: false, fileAsBlob: false, fakeTagBlob: false, file: false, fakeTagFile: false } })
        let b = runChildCase(slotRunner, 'lateGlobal').r
        assert.strict.deepStrictEqual(b, { ok: true, r: { before: false, blob: true, file: true, fileOfBlob: false, fakeTagBlob: false, fileTaggedBlob: true, blobTaggedFile: false } })
        let c = runChildCase(slotRunner, 'replacedAfterLoad').r
        assert.strict.deepStrictEqual(c, { ok: true, r: { nativeBlob: true, nativeFile: true, polyBlob: false, polyFile: false, polyFileAsBlob: false } })
    })

    it(`載入前全域即為不做品牌檢查之polyfill者, 其存取器自檢不合而不採用(一般物件不得通過), 其後換回原生即可判定; 全域為讀取即拋錯之存取器者載入與判定皆不拋錯(子行程替身)`, function() {
        let a = runChildCase(slotRunner, 'polyBeforeLoad').r
        assert.strict.deepStrictEqual(a, { ok: true, r: { plainAsBlob: false, plainAsFile: false, polyBlob: false, polyFile: false, nativeBlobAfter: true, nativeFileAfter: true, plainAfter: false } })
        let b = runChildCase(slotRunner, 'throwingGlobal').r
        assert.strict.deepStrictEqual(b, { ok: true, r: { blob: false, file: false, plain: false } })
    })

})


describe(`isblob`, function() {

    //nodejs 18以上有Blob, 20以上有File

    it(`should return true when input new Blob`, function() {
        let r = isblob(new Blob([new Uint8Array([1, 2, 3])]))
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input new File, as File is a subtype of Blob`, function() {
        //input type=file取得者皆為File, 其標籤為[object File]而非[object Blob]
        let f = new File([new Uint8Array([1, 2, 3])], 'a.txt')
        assert.strict.deepStrictEqual(Object.prototype.toString.call(f), '[object File]')
        assert.strict.deepStrictEqual(isblob(f), true)
    })

    it(`should return true for other Blob subclasses (internal slot)`, function() {
        class MyBlob extends Blob {
            get [Symbol.toStringTag]() {
                return 'MyBlob'
            }
        }
        let r = isblob(new MyBlob([new Uint8Array([1])]))
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false for a plain object faking blob members`, function() {
        let r = isblob({ size: 3, type: '', slice: () => {}, arrayBuffer: () => {} })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input new ArrayBuffer(1)`, function() {
        let ab = new ArrayBuffer(1)
        let r = isblob(ab)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input new Uint8Array(1)`, function() {
        let u8a = new Uint8Array(1)
        let r = isblob(u8a)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:56:789+08:00'`, function() {
        let r = isblob('2019-01-01T12:34:56:789+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:66:789+08:00'`, function() {
        let r = isblob('2019-01-01T12:34:66:789+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:56+08:00'`, function() {
        let r = isblob('2019-01-01T12:34:56+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:66+08:00'`, function() {
        let r = isblob('2019-01-01T12:34:66+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21-01T12:34:56+08:00'`, function() {
        let r = isblob('2019-21-01T12:34:56+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01'`, function() {
        let r = isblob('2019-01-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21-01'`, function() {
        let r = isblob('2019-21-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01'`, function() {
        let r = isblob('2019-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21'`, function() {
        let r = isblob('2019-21')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input function() {}`, function() {
        let r = isblob(function() {})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 0`, function() {
        let r = isblob(0)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 125`, function() {
        let r = isblob(125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -125`, function() {
        let r = isblob(-125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 1.25`, function() {
        let r = isblob(1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -1.25`, function() {
        let r = isblob(-1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '0'`, function() {
        let r = isblob('0')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125'`, function() {
        let r = isblob('125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '-125'`, function() {
        let r = isblob('-125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '1.25'`, function() {
        let r = isblob('1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '-1.25'`, function() {
        let r = isblob('-1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125abc'`, function() {
        let r = isblob('125abc')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc125'`, function() {
        let r = isblob('abc125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abC125'`, function() {
        let r = isblob('abC125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'ABC125'`, function() {
        let r = isblob('ABC125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc'`, function() {
        let r = isblob('abc')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'ABC'`, function() {
        let r = isblob('ABC')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '中文'`, function() {
        let r = isblob('中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc中文'`, function() {
        let r = isblob('abc中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'ABC中文'`, function() {
        let r = isblob('ABC中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '1234中文'`, function() {
        let r = isblob('1234中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '12.34中文'`, function() {
        let r = isblob('12.34中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '12a5'`, function() {
        let r = isblob('12a5')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ''`, function() {
        let r = isblob('')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input false`, function() {
        let r = isblob(false)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input []`, function() {
        let r = isblob([])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{}]`, function() {
        let r = isblob([{}])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{ a: 123 }]`, function() {
        let r = isblob([{ a: 123 }])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['']`, function() {
        let r = isblob([''])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['abc']`, function() {
        let r = isblob(['abc'])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input {}`, function() {
        let r = isblob({})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123 }`, function() {
        let r = isblob({ a: 123 })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123, b: null, c: [45.67] }`, function() {
        let r = isblob({ a: 123, b: null, c: [45.67] })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input null`, function() {
        let r = isblob(null)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input undefined`, function() {
        let r = isblob(undefined)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input NaN`, function() {
        let r = isblob(NaN)
        assert.strict.deepStrictEqual(r, false)
    })

})
