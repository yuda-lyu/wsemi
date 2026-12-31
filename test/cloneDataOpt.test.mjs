import assert from 'assert/strict'
import vm from 'vm'
import cloneData from '../src/cloneData.mjs'
import { withGetter, revoked } from './tools/hostileValues.mjs'


//規格(cloneData之JSDoc): opt.keepInstance; 以存取器自訂標籤者; 已分離之緩衝區; 他執行環境之值


class Res {

    #open = true

    constructor() {
        this.name = 'r'
        this.sub = { n: 1 }
    }

    isOpen() {
        return this.#open
    }

}


describe('cloneData opt.keepInstance', function() {

    it('未給者: 類別實例之複本同原型與自有屬性, 但沒有私有欄位(呼叫其方法拋錯)', function() {
        let v = new Res()
        let r = cloneData({ v }).v
        assert.ok(r !== v)
        assert.equal(Object.getPrototypeOf(r), Res.prototype)
        assert.deepEqual({ ...r }, { name: 'r', sub: { n: 1 } })
        assert.throws(() => r.isOpen(), TypeError)
    })

    it('為true者: 類別實例不論在最外層、物件、陣列、Map或Set內皆交回原物件, 其餘照複製', function() {
        let v = new Res()
        assert.ok(cloneData(v, { keepInstance: true }) === v)
        let o = { v, list: [v, { v }], m: new Map([['k', v], ['p', { a: 1 }]]), s: new Set([v]), p: { b: { c: 1 } } }
        let r = cloneData(o, { keepInstance: true })
        assert.ok(r !== o && r.list !== o.list && r.list[1] !== o.list[1] && r.m !== o.m && r.s !== o.s && r.p.b !== o.p.b)
        assert.ok(r.v === v && r.list[0] === v && r.list[1].v === v && r.m.get('k') === v && [...r.s][0] === v)
        assert.ok(r.m.get('p') !== o.m.get('p'))
        assert.deepEqual(r.m.get('p'), { a: 1 })
        assert.deepEqual(r.p, { b: { c: 1 } })
        assert.equal(r.v.isOpen(), true)
        assert.ok(r.v.sub === v.sub) //其內容不再走訪
    })

    it('為true者: 內建之陣列、Map、Set、Date、RegExp、包裝物件、位元組值與無原型物件照常複製, 其子類別交回原物件', function() {
        class SubMap extends Map {}
        class SubArr extends Array {}
        class SubDate extends Date {}
        let copied = {
            arr: [1],
            map: new Map([[1, 2]]),
            set: new Set([1]),
            date: new Date(5),
            re: /a/g,
            num: Object(1),
            str: Object('s'),
            bool: Object(true),
            u8: new Uint8Array([1]),
            buf: Buffer.from([1, 2]),
            f64: new Float64Array([1.5]),
            ab: new ArrayBuffer(2),
            nul: Object.assign(Object.create(null), { a: 1 }),
        }
        let kept = { subMap: new SubMap([[1, 2]]), subArr: SubArr.from([1, 2]), subDate: new SubDate(5), derived: Object.create({ a: 1 }), err: new Error('x'), fn: () => 1, url: new URL('http://a.com/') }
        let r = cloneData({ copied, kept }, { keepInstance: true })
        for (let k of Object.keys(copied)) {
            assert.ok(r.copied[k] !== copied[k], k)
        }
        for (let k of Object.keys(kept)) {
            assert.ok(r.kept[k] === kept[k], k)
        }
        assert.equal(r.copied.date.getTime(), 5)
        assert.deepEqual([...r.copied.map], [[1, 2]])
        assert.deepEqual([...r.copied.f64], [1.5])
        assert.equal(Buffer.isBuffer(r.copied.buf), true)
    })

    it('為true者: 他執行環境之一般物件、陣列、Map照複製而保留其原型, 其類別實例交回原物件', function() {
        let R = vm.runInNewContext('({ o: { a: { b: 1 } }, a: [{ c: 1 }], m: new Map([[1, { x: 1 }]]), cls: new (class Foo { constructor () { this.a = 1 } })() })')
        let r = cloneData({ R }, { keepInstance: true }).R
        assert.ok(r.o !== R.o && r.o.a !== R.o.a && r.a !== R.a && r.a[0] !== R.a[0] && r.m !== R.m && r.m.get(1) !== R.m.get(1))
        assert.ok(Object.getPrototypeOf(r.m) === Object.getPrototypeOf(R.m) && Object.getPrototypeOf(r.o) === Object.getPrototypeOf(R.o))
        assert.ok(r.cls === R.cls)
    })

    it('為true者: 自訂標籤與實際種類不符者, 依實際種類決定', function() {
        for (let tag of ['Map', 'Date', 'Number', 'Array', 'X']) {
            //類別實例自稱為內建種類者, 仍為類別實例
            let v = new Res()
            v[Symbol.toStringTag] = tag
            assert.ok(cloneData({ v }, { keepInstance: true }).v === v, tag)
            //內建種類自稱為他種者, 仍照常複製
            let date = new Date(5)
            let num = Object(7)
            date[Symbol.toStringTag] = tag
            num[Symbol.toStringTag] = tag
            let r = cloneData({ date, num }, { keepInstance: true })
            assert.ok(r.date !== date && r.num !== num, tag)
            assert.equal(Date.prototype.getTime.call(r.date), 5)
            assert.equal(Number.prototype.valueOf.call(r.num), 7)
        }
    })

    it('循環與共用之參照照舊', function() {
        let v = new Res()
        let o = { v, list: [] }
        o.self = o
        o.list.push(o, v)
        let r = cloneData(o, { keepInstance: true })
        assert.ok(r !== o && r.self === r && r.list[0] === r && r.list[1] === v)
    })

    it('opt.debug為true時, keepInstance無效者告知一次, 訊息指明本函數與所用之預設', function() {
        let got = []
        cloneData({ a: 1 }, { keepInstance: 'yes', debug: true, funLog: (msg) => got.push(msg) })
        assert.deepEqual(got, ['[wsemi cloneData] invalid opt.keepInstance: must be a boolean, using default false'])
    })

    it('恰為true才生效; opt非物件(如陣列之map所給之索引)、讀取拋錯與非布林者視為未給', function() {
        let v = new Res()
        for (let opt of [undefined, null, 0, 1, 'keepInstance', [], { keepInstance: 1 }, { keepInstance: 'true' }, { keepInstance: false }, Object.create({ keepInstance: true }), withGetter({}, 'keepInstance'), revoked({}), () => true]) {
            assert.ok(cloneData(v, opt) !== v)
        }
        let list = [{ a: 1 }, { a: 2 }]
        let r = list.map(cloneData)
        assert.deepEqual(r, list)
        assert.ok(r[0] !== list[0] && r[1] !== list[1])
    })

})


describe('cloneData 以存取器自訂標籤之物件', function() {

    let builtin = ['Map', 'Set', 'Array', 'Date', 'RegExp', 'Boolean', 'Number', 'String', 'Symbol', 'ArrayBuffer', 'DataView', 'Uint8Array', 'Float64Array']

    for (let tag of [...builtin, 'Foo', 'WeakMap', 'Error']) {
        it(`標籤為'${tag}'者於最外層與內層皆交回原物件而不拋錯, 同層之其他值照複製`, function() {
            class K {

                constructor() {
                    this.a = { b: 1 }
                }

                get [Symbol.toStringTag]() {
                    return tag
                }

            }
            let own = {
                a: { b: 1 },
                get [Symbol.toStringTag]() {
                    return tag
                }
            }
            for (let v of [new K(), own]) {
                assert.ok(cloneData(v) === v)
                let o = { v, list: [v], m: new Map([[1, v]]), p: { x: 1 } }
                let r = cloneData(o)
                assert.ok(r.v === v && r.list[0] === v && r.m.get(1) === v)
                assert.ok(r.p !== o.p && r.p.x === 1)
                assert.deepEqual(v.a, { b: 1 })
            }
        })
    }

    for (let tag of ['Object', 'Arguments']) {
        it(`標籤為'${tag}'者照常複製`, function() {
            let v = {
                a: { b: 1 },
                get [Symbol.toStringTag]() {
                    return tag
                }
            }
            let r = cloneData({ v }).v
            assert.ok(r !== v && r.a !== v.a)
            assert.deepEqual(r.a, { b: 1 })
        })
    }

    it('以可寫之資料屬性自訂標籤者照常複製(標籤可暫時移除而得知實際種類)', function() {
        for (let tag of builtin) {
            let v = { a: { b: 1 }, [Symbol.toStringTag]: tag }
            let r = cloneData({ v }).v
            assert.ok(r !== v && r.a !== v.a, tag)
            assert.deepEqual(r.a, { b: 1 }, tag)
            assert.equal(r[Symbol.toStringTag], tag)
            assert.equal(v[Symbol.toStringTag], tag)
        }
    })

    it('真正之Map、Set、陣列等另自訂標籤者仍依實際種類複製', function() {
        let m = Object.defineProperty(new Map([[1, { a: 1 }]]), Symbol.toStringTag, { get: () => 'Map' })
        let r = cloneData({ m }).m
        assert.ok(r !== m && r.get(1) !== m.get(1))
        assert.deepEqual(r.get(1), { a: 1 })
    })

})


describe('cloneData 已分離之緩衝區與他執行環境之值', function() {

    let detach = (ab) => {
        structuredClone(ab, { transfer: [ab] })
        return ab
    }

    it('緩衝區已分離之型別陣列與ArrayBuffer之複本為長度0之同類值, 不拋錯; DataView交回原物件', function() {
        for (let C of [Uint8Array, Uint16Array, Float64Array, BigInt64Array]) {
            let v = new C(new ArrayBuffer(16))
            detach(v.buffer)
            let r = cloneData({ v }).v
            assert.ok(r !== v && r instanceof C, C.name)
            assert.equal(r.length, 0)
        }
        let ab = detach(new ArrayBuffer(4))
        let rb = cloneData({ ab }).ab
        assert.ok(rb !== ab && rb instanceof ArrayBuffer && rb.byteLength === 0)
        let dv = new DataView(new ArrayBuffer(4))
        detach(dv.buffer)
        assert.ok(cloneData({ dv }).dv === dv)
    })

    it('他執行環境之值之複本保留其原型; 無原型之物件之複本為一般物件', function() {
        let R = vm.runInNewContext('({ d: new Date(5), m: new Map([[1, { x: 1 }]]), s: new Set([1]), r: /a/gi, a: [{ c: 1 }], u: new Uint8Array([1, 2]), e: new RangeError("x") })')
        let r = cloneData({ R }).R
        for (let k of ['d', 'm', 's', 'r', 'a', 'u']) {
            assert.ok(r[k] !== R[k], k)
            assert.ok(Object.getPrototypeOf(r[k]) === Object.getPrototypeOf(R[k]), k)
        }
        assert.ok(r.e === R.e)
        assert.ok(r.m.get(1) !== R.m.get(1))
        let n = Object.assign(Object.create(null), { a: { b: 1 } })
        let rn = cloneData({ n }).n
        assert.ok(rn !== n && rn.a !== n.a && Object.getPrototypeOf(rn) === Object.prototype)
        assert.deepEqual(rn, { a: { b: 1 } })
    })

})
