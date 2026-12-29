import assert from 'assert/strict'
import vm from 'vm'
import obj2u8arr from '../src/obj2u8arr.mjs'
import u8arr2obj from '../src/u8arr2obj.mjs'
import obj2stru8arr from '../src/obj2stru8arr.mjs'
import bufWriteDbl from '../src/bufWriteDbl.mjs'


//規格(obj2u8arr、u8arr2obj之JSDoc): 全部型別陣列、DataView與Buffer原種類原數值往返; 既有三種之封包位元組不變; 失敗結果之code


let S = { returnWithStateAndMsg: true }
let enc = (v) => {
    let r = obj2u8arr(v, S)
    assert.equal(r.state, 'success')
    return r.msg
}
let dec = (u) => {
    let r = u8arr2obj(u, S)
    assert.equal(r.state, 'success', r.msg)
    return r.msg
}
let hex = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('hex')

//chunkInfo, 封包之分塊資訊文字
let chunkInfo = (u) => {
    let n = new DataView(u.buffer, u.byteOffset, 8).getFloat64(0)
    return Buffer.from(u.subarray(8, 8 + n)).toString('utf8')
}

//pack, 以指定之分塊資訊文字與主區塊組封包
let pack = (info, main, ...bins) => {
    let bi = Buffer.from(info)
    let head = new Uint8Array(8)
    bufWriteDbl(bi.length, head)
    return new Uint8Array(Buffer.concat([head, bi, Buffer.from(main), ...bins]))
}

let samples = {
    Int8Array: new Int8Array([-128, 0, 127]),
    Uint8ClampedArray: new Uint8ClampedArray([0, 7, 255]),
    Int16Array: new Int16Array([-32768, 5, 32767]),
    Int32Array: new Int32Array([-2147483648, 5]),
    Uint32Array: new Uint32Array([4294967295, 1]),
    Float16Array: new globalThis.Float16Array([1.5, -0, Infinity]),
    Float32Array: new Float32Array([1.5, NaN, -Infinity]),
    Float64Array: new Float64Array([Math.PI, -0, NaN, Number.MIN_VALUE]),
    BigInt64Array: new BigInt64Array([-(2n ** 63n), 2n ** 63n - 1n]),
    BigUint64Array: new BigUint64Array([2n ** 64n - 1n]),
    DataView: new DataView(new Uint8Array([1, 2, 3, 4, 5]).buffer, 1, 3),
    Buffer: Buffer.from('測試'),
}


describe('obj2u8arr、u8arr2obj 其餘二進位種類之往返', function() {

    for (let kind of Object.keys(samples)) {
        it(`${kind}: 於物件、陣列與巢狀內皆以原種類原位元組還原`, function() {
            let v = samples[kind]
            let r = dec(enc({ v, list: [1, v, { deep: v }], s: 'a' }))
            for (let x of [r.v, r.list[1], r.list[2].deep]) {
                assert.equal(Object.getPrototypeOf(x), kind === 'Buffer' ? Buffer.prototype : globalThis[kind].prototype)
                assert.equal(x.byteLength, v.byteLength)
                assert.equal(hex(x), hex(v))
            }
            assert.equal(r.list[0], 1)
            assert.equal(r.s, 'a')
        })
    }

    it('指向緩衝區一部分者只收所指之區段; 長度0與未對齊之起點皆可', function() {
        let ab = new Float64Array([1, 2, 3, 4]).buffer
        let part = new Float64Array(ab, 8, 2)
        let r = dec(enc({ a: 'xyz', part, empty: new Int32Array(0), dv: new DataView(ab, 3, 5) }))
        assert.deepEqual([...r.part], [2, 3])
        assert.equal(r.empty.length, 0)
        assert.ok(r.empty instanceof Int32Array)
        assert.equal(hex(r.dv), hex(new Uint8Array(ab, 3, 5)))
    })

    it('他執行環境之型別陣列、Buffer所給之封包(共用記憶體)亦正確還原', function() {
        let v = vm.runInNewContext('new Float64Array([1.25, 2.5])')
        let u = enc({ v })
        assert.deepEqual([...dec(u).v], [1.25, 2.5])
        let big = Buffer.concat([Buffer.from([9]), Buffer.from(u)])
        let r = dec(big.subarray(1)).v
        assert.ok(r instanceof Float64Array)
        assert.deepEqual([...r], [1.25, 2.5])
    })

    it('與既有種類混用時各依原種類還原, 同格式之應用字串不誤判', function() {
        let o = { u8: new Uint8Array([1]), f: new Float32Array([1.5]), u16: new Uint16Array([300]), ab: new Uint8Array([7, 8]).buffer, i: new Int8Array([-1]), t: '[BlazeForUint8Array]::0', t2: 'Float32Array:4' }
        let r = dec(enc(o))
        assert.deepEqual([r.u8.constructor, r.f.constructor, r.u16.constructor, r.ab.constructor, r.i.constructor], [Uint8Array, Float32Array, Uint16Array, ArrayBuffer, Int8Array])
        assert.deepEqual([r.u8[0], r.f[0], r.u16[0], new Uint8Array(r.ab)[1], r.i[0], r.t, r.t2], [1, 1.5, 300, 8, -1, '[BlazeForUint8Array]::0', 'Float32Array:4'])
    })

    it('分塊計為1個元素: opt.maxNodes之計數與Uint8Array者相同', function() {
        let a = enc({ v: new Uint8Array(4), w: 1 })
        let b = enc({ v: new Float32Array(1), w: 1 })
        for (let n of [1, 2, 3, 4]) {
            assert.equal(u8arr2obj(a, { ...S, maxNodes: n }).state, u8arr2obj(b, { ...S, maxNodes: n }).state, String(n))
        }
        assert.equal(u8arr2obj(b, { ...S, maxNodes: 2 }).state, 'success')
        assert.equal(u8arr2obj(b, { ...S, maxNodes: 1 }).state, 'error')
    })

    it('內容恰為Buffer之JSON形式之一般物件、自帶toJSON之Uint8Array子類別不受影響; 以存取器給之值不重複讀取', function() {
        assert.deepEqual(dec(enc({ v: { type: 'Buffer', data: [1, 2] } })), { v: { type: 'Buffer', data: [1, 2] } })
        class J extends Uint8Array {

            toJSON() {
                return 'mine'
            }

        }
        assert.deepEqual(dec(enc({ v: new J(2) })), { v: 'mine' })
        //自帶之toJSON給null, 或給形似而不全之{ type: 'Buffer' }者, 照其所給(同JSON.stringify)
        for (let given of [null, 5, { type: 'Buffer' }, { type: 'Buffer', data: 'x' }, { type: 'Other', data: [1] }]) {
            let u = Object.defineProperty(new Uint8Array([1, 2]), 'toJSON', { value: () => given })
            assert.deepEqual(dec(enc({ v: u })), { v: given }, JSON.stringify(given))
        }
        let n = 0
        let o = {
            get v() {
                n++
                return Buffer.from([1, 2])
            }
        }
        assert.deepEqual(dec(enc(o)), { v: { type: 'Buffer', data: [1, 2] } })
        assert.equal(n, 1)
    })

    it('obj2stru8arr單獨使用者之結果不變: 只分離既有三種, 結果無其他鍵', function() {
        let r = obj2stru8arr({ f: new Float32Array([1.5]), u: new Uint8Array([1]) })
        assert.deepEqual(Object.keys(r), ['results', 'binarys'])
        assert.equal(r.results, '{"f":{"0":1.5},"u":"[BlazeForUint8Array]::0"}')
        assert.equal(r.binarys.length, 1)
    })

})


describe('obj2u8arr 線上格式', function() {

    it('只含既有三種(或不含二進位)者, 封包之位元組同1.9.129', function() {
        //以1.9.129之obj2u8arr實跑所得
        let cases = [
            [{ a: 1, b: '中' }, '40100000000000005b31375d7b2261223a312c2262223a22e4b8ad227d'],
            [{ u: new Uint8Array([1, 2]), w: new Uint16Array([300]), ab: new Uint8Array([9]).buffer }, '40240000000000005b39342c322c322c315d7b2275223a225b426c617a65466f7255696e743841727261795d3a3a30222c2277223a225b426c617a65466f7255696e74313641727261795d3a3a31222c226162223a225b426c617a65466f7241727261794275666665725d3a3a32227d01022c0109'],
            [[new Uint8Array(0), '[BlazeForUint8Array]::0'], '40180000000000005b37362c305d5b225b426c617a65466f7255696e743841727261795d3a3a30222c225b426c617a65466f7250726576656e744573636170655d5b426c617a65466f7255696e743841727261795d3a3a30225d'],
        ]
        for (let [v, h] of cases) {
            assert.equal(hex(enc(v)), h)
        }
    })

    it('其餘種類於分塊資訊記為「種類:長度」之字串(1.9.129只收非負整數, 故拒收整個封包)', function() {
        let main = '{"f":"[BlazeForUint8Array]::0","u":"[BlazeForUint8Array]::1"}'
        let u = enc({ f: new Float64Array(2), u: new Uint8Array(3) })
        assert.equal(chunkInfo(u), JSON.stringify([main.length, 'Float64Array:16', 3]))
        assert.equal(chunkInfo(enc({ b: Buffer.from([1]) })), '[31,"Buffer:1"]')
    })

})


describe('u8arr2obj 失敗結果之code', function() {

    let codeOf = (u, opt) => {
        let r = u8arr2obj(u, { ...S, ...opt })
        return [r.state, r.code]
    }
    let main = '{"f":"[BlazeForUint8Array]::0"}'
    let info = (x) => JSON.stringify([main.length, x])

    it('E_ARG: u8a不是Uint8Array, opt.maxNodes無效', function() {
        assert.deepEqual(codeOf('x'), ['error', 'E_ARG'])
        assert.deepEqual(codeOf(enc({ a: 1 }), { maxNodes: 0 }), ['error', 'E_ARG'])
    })

    it('E_MAX_NODES: 主區塊與分塊資訊之元素數超過opt.maxNodes', function() {
        assert.deepEqual(codeOf(enc({ a: [1, 2, 3] }), { maxNodes: 2 }), ['error', 'E_MAX_NODES'])
        assert.deepEqual(codeOf(pack('[2,0,0,0,0,0]', '{}'), { maxNodes: 2 }), ['error', 'E_MAX_NODES'])
    })

    it('E_KIND: 種類不識得, 或執行環境沒有該種類', function() {
        assert.deepEqual(codeOf(pack(info('Decimal128Array:8'), main, Buffer.alloc(8))), ['error', 'E_KIND'])
        assert.deepEqual(codeOf(pack(info('toString:8'), main, Buffer.alloc(8))), ['error', 'E_KIND'])
        assert.equal(u8arr2obj(pack(info('Decimal128Array:8'), main, Buffer.alloc(8)), S).msg, 'invalid u8a: must not have binary chunks of a kind not supported here')
        assert.equal(u8arr2obj(pack(info('Float64Array:7'), main, Buffer.alloc(7)), S).msg, 'invalid u8a: must have binary chunks whose length fits their kind')
        let u = enc({ f: new globalThis.Float16Array([1]) })
        let saved = globalThis.Float16Array
        try {
            globalThis.Float16Array = undefined
            assert.deepEqual(codeOf(u), ['error', 'E_KIND'])
        }
        finally {
            globalThis.Float16Array = saved
        }
        assert.deepEqual(codeOf(u), ['success', undefined])
    })

    it('執行環境沒有Buffer者, 種類為Buffer之分塊還原為Uint8Array', function() {
        let u = new Uint8Array(enc({ b: Buffer.from([1, 2]) }))
        let saved = globalThis.Buffer
        let r
        try {
            globalThis.Buffer = undefined
            r = u8arr2obj(u, S)
        }
        finally {
            globalThis.Buffer = saved
        }
        assert.equal(r.state, 'success')
        assert.equal(Object.getPrototypeOf(r.msg.b), Uint8Array.prototype)
        assert.deepEqual([...r.msg.b], [1, 2])
    })

    it('E_PACKET: 封包損毀(標頭、分塊資訊、種類之長度與格式、標記)', function() {
        let bad = [
            new Uint8Array([1, 2, 3]),
            pack('x', main),
            pack('{}', main),
            pack('[-1]', main),
            pack('["Buffer:2"]', main),
            pack(info('Float64Array:7'), main, Buffer.alloc(7)),
            pack(info('Float64Array:08'), main, Buffer.alloc(8)),
            pack(info('Float64Array:-8'), main, Buffer.alloc(8)),
            pack(info('Float64Array:1e1'), main, Buffer.alloc(8)),
            pack(info('Float64Array:8.0'), main, Buffer.alloc(8)),
            pack(info('Float64Array:9999999999999999'), main, Buffer.alloc(8)),
            pack(info('Float64Array:800'), main, Buffer.alloc(8)),
            pack(info('Float64Array'), main, Buffer.alloc(8)),
            pack(info(':8'), main, Buffer.alloc(8)),
            pack(JSON.stringify([3]), '{a}'),
            pack(JSON.stringify([32, 'Float64Array:8']), '{"f":"[BlazeForUint16Array]::0"}', Buffer.alloc(8)),
        ]
        bad.forEach((u, i) => assert.deepEqual(codeOf(u), ['error', 'E_PACKET'], String(i)))
        //分塊資訊、主區塊不是合法之UTF-8者, 訊息寫明出自哪一步
        for (let u of [pack(Buffer.from([255, 254]), main), pack('[2]', Buffer.from([255, 254]))]) {
            assert.deepEqual(codeOf(u), ['error', 'E_PACKET'])
            assert.equal(u8arr2obj(u, S).msg, 'u8arr2str: can not convert u8a to str')
        }
        //各種類之長度須為其元素大小之倍數
        for (let kind of Object.keys(samples)) {
            let size = samples[kind].BYTES_PER_ELEMENT
            if (size > 1) {
                let n = size + size / 2
                assert.deepEqual(codeOf(pack(info(`${kind}:${n}`), main, Buffer.alloc(n))), ['error', 'E_PACKET'], `${kind}:${n}`)
                assert.deepEqual(codeOf(pack(info(`${kind}:${size}`), main, Buffer.alloc(size))), ['success', undefined], `${kind}:${size}`)
            }
        }
    })

    it('E_READ: 讀取u8a拋錯(緩衝區已分離)', function() {
        let u = new Uint8Array(16)
        structuredClone(u.buffer, { transfer: [u.buffer] })
        assert.deepEqual(codeOf(u), ['error', 'E_READ'])
    })

    it('code不可列舉: 結果之鍵與序列化照舊; 未給returnWithStateAndMsg者仍回{}', function() {
        let r = u8arr2obj('x', S)
        assert.deepEqual(Object.keys(r), ['state', 'msg'])
        assert.deepEqual(Object.getOwnPropertyDescriptor(r, 'code'), { value: 'E_ARG', writable: true, enumerable: false, configurable: true })
        assert.equal(JSON.stringify(r), '{"state":"error","msg":"invalid u8a: must be a Uint8Array"}')
        assert.equal(JSON.stringify(u8arr2obj('x')), '{}')
        assert.equal(u8arr2obj('x').code, undefined)
    })

})
