import assert from 'assert'
import { fileURLToPath } from 'url'
import isfile from '../src/isfile.mjs'
import { hostileValues } from './tools/hostileValues.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


let slotRunner = fileURLToPath(new URL('./tools/slotEnvRunner.mjs', import.meta.url))


//第836項(主控裁甲): isfile由內部標籤改為內建File.prototype.name存取器(內部槽), 無全域File者(Node 18)有退路; 以下「偽造標籤」「他實作」各案修前皆紅
describe(`isfile 以內部槽判定(第836項)`, function() {

    it(`偽造標籤([object File])之一般物件為false`, function() {
        let o = { [Symbol.toStringTag]: 'File' }
        assert.strict.deepStrictEqual(Object.prototype.toString.call(o), '[object File]') //前提
        assert.strict.deepStrictEqual(isfile(o), false)
        let o2 = { [Symbol.toStringTag]: 'File', name: 'a.txt', size: 1, lastModified: 0 }
        assert.strict.deepStrictEqual(isfile(o2), false)
    })

    it(`真Blob自設File標籤者為false(全域有File時)`, function() {
        let bb = Object.defineProperty(new Blob(['x']), Symbol.toStringTag, { value: 'File' })
        assert.strict.deepStrictEqual(Object.prototype.toString.call(bb), '[object File]') //前提
        assert.strict.deepStrictEqual(isfile(bb), false)
    })

    it(`非原生實作(具name存取器與File標籤之類別實例, 如polyfill)為false`, function() {
        class PolyFile {
            get name() {
                return 'a.txt'
            }

            get [Symbol.toStringTag]() {
                return 'File'
            }
        }
        assert.strict.deepStrictEqual(isfile(new PolyFile()), false)
    })

    it(`真File之子類為true, 真File自設他種標籤者仍為true(不讀Symbol.toStringTag)`, function() {
        class MyFile extends File {}
        assert.strict.deepStrictEqual(isfile(new MyFile(['x'], 'b.txt')), true)
        let fl = Object.defineProperty(new File(['x'], 'c.txt'), Symbol.toStringTag, { value: 'Blob' })
        assert.strict.deepStrictEqual(isfile(fl), true)
    })

    it(`真File之自有屬性複製到一般物件(Object.assign)者為false(ws836外審sol #3)`, function() {
        let fl = new File(['ab'], 'a.txt')
        let c1 = Object.assign({}, fl)
        let g = Object.getOwnPropertyDescriptor(File.prototype, 'name').get
        let gAccepts = (() => {
            try {
                return typeof g.call(c1) === 'string'
            }
            catch (err) {
                return false
            }
        })()
        //Node 24之存取器對複製品回字串(以私有欄位判定之版本則拋錯); 不論何者isfile皆須為false
        assert.strict.deepStrictEqual(isfile(c1), false, `getter accepts the copy: ${gAccepts}`)
    })

    it(`惡意值(已撤銷之Proxy、陷阱全拋錯之Proxy、讀取標籤即拋錯之物件等)皆為false且不拋錯`, function() {
        for (let h of hostileValues()) {
            let r = null
            assert.doesNotThrow(() => {
                r = isfile(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, false])
        }
    })

    it(`全域無File者(NodeJS 18之情形, 子行程刪除全域File之替身): 退為真Blob且標籤為File, 偽造標籤之一般物件仍為false, 真Blob自設File標籤者通過(已知限制)`, function() {
        let a = runChildCase(slotRunner, 'noGlobalFile').r
        assert.strict.deepStrictEqual(a, { ok: true, r: { hasGlobalFile: 'undefined', file: true, blob: false, fakeTagFile: false, blobTaggedFile: true, plain: false, nul: false, isblobOfFile: true } })
    })

})


describe(`isfile`, function() {

    //nodejs 20以上有File

    it(`should return true when input new File`, function() {
        let r = isfile(new File([new Uint8Array([1, 2, 3])], 'a.txt'))
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false when input new Blob, as isfile stays strict`, function() {
        let r = isfile(new Blob([new Uint8Array([1, 2, 3])]))
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input new ArrayBuffer(1)`, function() {
        let ab = new ArrayBuffer(1)
        let r = isfile(ab)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input new Uint8Array(1)`, function() {
        let u8a = new Uint8Array(1)
        let r = isfile(u8a)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:56:789+08:00'`, function() {
        let r = isfile('2019-01-01T12:34:56:789+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:66:789+08:00'`, function() {
        let r = isfile('2019-01-01T12:34:66:789+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:56+08:00'`, function() {
        let r = isfile('2019-01-01T12:34:56+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01T12:34:66+08:00'`, function() {
        let r = isfile('2019-01-01T12:34:66+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21-01T12:34:56+08:00'`, function() {
        let r = isfile('2019-21-01T12:34:56+08:00')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01-01'`, function() {
        let r = isfile('2019-01-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21-01'`, function() {
        let r = isfile('2019-21-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-01'`, function() {
        let r = isfile('2019-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21'`, function() {
        let r = isfile('2019-21')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input function() {}`, function() {
        let r = isfile(function() {})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 0`, function() {
        let r = isfile(0)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 125`, function() {
        let r = isfile(125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -125`, function() {
        let r = isfile(-125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 1.25`, function() {
        let r = isfile(1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -1.25`, function() {
        let r = isfile(-1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '0'`, function() {
        let r = isfile('0')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125'`, function() {
        let r = isfile('125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '-125'`, function() {
        let r = isfile('-125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '1.25'`, function() {
        let r = isfile('1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '-1.25'`, function() {
        let r = isfile('-1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125abc'`, function() {
        let r = isfile('125abc')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc125'`, function() {
        let r = isfile('abc125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abC125'`, function() {
        let r = isfile('abC125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'ABC125'`, function() {
        let r = isfile('ABC125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc'`, function() {
        let r = isfile('abc')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'ABC'`, function() {
        let r = isfile('ABC')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '中文'`, function() {
        let r = isfile('中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc中文'`, function() {
        let r = isfile('abc中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'ABC中文'`, function() {
        let r = isfile('ABC中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '1234中文'`, function() {
        let r = isfile('1234中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '12.34中文'`, function() {
        let r = isfile('12.34中文')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '12a5'`, function() {
        let r = isfile('12a5')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ''`, function() {
        let r = isfile('')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input false`, function() {
        let r = isfile(false)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input []`, function() {
        let r = isfile([])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{}]`, function() {
        let r = isfile([{}])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{ a: 123 }]`, function() {
        let r = isfile([{ a: 123 }])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['']`, function() {
        let r = isfile([''])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['abc']`, function() {
        let r = isfile(['abc'])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input {}`, function() {
        let r = isfile({})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123 }`, function() {
        let r = isfile({ a: 123 })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123, b: null, c: [45.67] }`, function() {
        let r = isfile({ a: 123, b: null, c: [45.67] })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input null`, function() {
        let r = isfile(null)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input undefined`, function() {
        let r = isfile(undefined)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input NaN`, function() {
        let r = isfile(NaN)
        assert.strict.deepStrictEqual(r, false)
    })

})
