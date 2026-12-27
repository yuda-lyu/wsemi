import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import vm from 'vm'
import { createRequire } from 'module'
import cloneDeep from 'lodash-es/cloneDeep.js'
import cloneData from '../src/cloneData.mjs'
import cache from '../src/cache.mjs'


//資料之深複製(cloneData, R-CLONE-DATA-01)與cache交出之值
//  1 位元組值(Buffer、型別陣列、DataView、ArrayBuffer、SharedArrayBuffer)整塊複製而不共用記憶體, 只複製所指之區段, 種類與原型不變
//  2 無法複製者(Error、URL、Blob、函數等)不論在最外層或內層皆交回原物件
//  3 其餘同lodash之cloneDeep(循環、共用參照、Map、Set、Date、類別實例等)
//  lodash只於偵測到Buffer之環境(打包後之CommonJS)以共用記憶體之方式複製Buffer, src下看不出, 故另以打包後之形式執行同一組案例


//limit0、prep0, 載入本檔當下之Error設定: w-package-tools之rollupFile打包時會改動且不還原(同evEmitUmd.test.mjs)
let limit0 = Error.stackTraceLimit
let prep0 = Error.prepareStackTrace


//byteKinds, 各種位元組值: [名稱, 產生(取一段之view, 首個位元組為7), 取首個位元組, 改首個位元組]
let TYPED = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Float16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array'].filter((n) => typeof globalThis[n] === 'function')
let bufOf = (n, C = ArrayBuffer) => {
    let b = new C(n)
    new Uint8Array(b).forEach((_, i, a) => {
        a[i] = i === 8 ? 7 : i + 1
    })
    return b
}
let u8Of = (v) => (ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v))
let byteKinds = [
    ['Buffer', () => Buffer.from(bufOf(40), 8, 16)],
    ['DataView', () => new DataView(bufOf(40), 8, 16)],
    ...TYPED.map((n) => [n, () => new globalThis[n](bufOf(40), 8, 16 / globalThis[n].BYTES_PER_ELEMENT)]),
    ['指向SharedArrayBuffer之Uint8Array', () => new Uint8Array(bufOf(40, SharedArrayBuffer), 8, 16)],
    ['ArrayBuffer', () => bufOf(16)],
    ['SharedArrayBuffer', () => bufOf(16, SharedArrayBuffer)],
]


//places, 位元組值所在之位置: [名稱, 放入, 取出]
let places = [
    ['最外層', (v) => v, (r) => r],
    ['物件內', (v) => ({ a: { b: v } }), (r) => r.a.b],
    ['陣列內', (v) => [0, [v]], (r) => r[1][0]],
    ['Map之值', (v) => new Map([['k', v]]), (r) => r.get('k')],
    ['Set之元素', (v) => new Set([v]), (r) => [...r][0]],
]


//runBytes, 規則1之全部案例(clone為受測函數), 回傳不合者之名稱與檢查數; 供src與打包後之形式共用
let runBytes = (clone) => {
    let bad = []
    let n = 0
    let chk = (name, b) => {
        n++
        if (b !== true) {
            bad.push(name)
        }
    }
    for (let [kind, mk] of byteKinds) {
        for (let [place, put, take] of places) {
            let v = mk()
            let r = take(clone(put(v)))
            let id = `${kind}, ${place}`
            let a = Array.from(u8Of(v))
            chk(`${id}: 不是同一物件`, r !== v)
            chk(`${id}: 原型相同`, Object.getPrototypeOf(r) === Object.getPrototypeOf(v))
            chk(`${id}: 標籤相同`, Object.prototype.toString.call(r) === Object.prototype.toString.call(v))
            chk(`${id}: 內容相同`, JSON.stringify(Array.from(u8Of(r))) === JSON.stringify(a))
            if (ArrayBuffer.isView(v)) {
                chk(`${id}: 只複製所指之區段`, r.byteLength === 16 && r.byteOffset === 0 && r.buffer.byteLength === 16)
                chk(`${id}: 緩衝區之種類相同`, Object.getPrototypeOf(Object(r.buffer)) === Object.getPrototypeOf(v.buffer)) //對照用之lodash cloneDeep於最外層可能回空物件而無buffer
            }
            u8Of(r)[0] = 99
            chk(`${id}: 改複本不影響原物件`, u8Of(v)[0] === a[0])
            u8Of(v)[1] = 88
            chk(`${id}: 改原物件不影響複本`, u8Of(r)[1] === a[1])
        }
    }
    return { bad, n }
}


//opaques, 無法複製者(規則2)
let opaques = () => [
    ['Error', new Error('x')],
    ['TypeError', new TypeError('x')],
    ['URL', new URL('https://example.invalid/a')],
    ['Blob', new Blob(['x'])],
    ['函數', () => 1],
    ['類別', class A {}],
    ['Promise', Promise.resolve(1)],
    ['WeakMap', new WeakMap()],
    ['WeakSet', new WeakSet()],
]


describe(`cloneData(R-CLONE-DATA-01)`, function() {

    describe(`src`, function() {

        it(`由index具名匯出該檔之預設匯出(index含樣式檔而不能於Node直接載入, 讀其原文)`, function() {
            let lines = fs.readFileSync('./src/index.mjs', 'utf8').split(/\r?\n/).filter((l) => /cloneData\b/.test(l))
            assert.deepEqual(lines, [`export { default as cloneData } from './cloneData.mjs'`])
        })

        it(`規則1: 物件自己之slice、byteLength、byteOffset、buffer、constructor與Symbol.species皆不影響結果`, function() {
            //緩衝區自己之slice被改寫
            for (let C of [ArrayBuffer, SharedArrayBuffer]) {
                let b = new C(2)
                b.slice = () => b
                Object.defineProperty(b, 'byteLength', { value: 0 })
                let u = new Uint8Array(b)
                u[0] = 7
                for (let r of [cloneData(b), cloneData(u).buffer]) {
                    let ru = new Uint8Array(r)
                    assert.deepEqual([r !== b, ru.length, ru[0]], [true, 2, 7])
                    ru[0] = 9
                    assert.equal(u[0], 7)
                }
            }
            //檢視自己之屬性被改寫
            for (let mk of [(b) => new Uint8Array(b, 1, 2), (b) => new DataView(b, 1, 2), (b) => Buffer.from(b, 1, 2)]) {
                let b = Uint8Array.from([1, 2, 3, 4]).buffer
                let v = mk(b)
                Object.defineProperties(v, { byteLength: { value: 0 }, byteOffset: { value: 0 }, buffer: { value: new ArrayBuffer(9) }, constructor: { value: null } })
                let r = cloneData(v)
                assert.deepEqual([r.byteLength, [...new Uint8Array(r.buffer, r.byteOffset, r.byteLength)]], [2, [2, 3]])
            }
            //子類別之Symbol.species
            class Packet extends ArrayBuffer {
                static get [Symbol.species]() {
                    return ArrayBuffer
                }
            }
            assert.equal(cloneData(new Packet(1)) instanceof Packet, true)
        })

        it(`說明所載: 可改變長度之緩衝區其複本為固定長度; 指向同一緩衝區之不同檢視各自複製`, function() {
            let b = new ArrayBuffer(4, { maxByteLength: 8 })
            let g = new SharedArrayBuffer(4, { maxByteLength: 8 })
            let u = new Uint8Array(b)
            let r = cloneData({ b, g, u })
            assert.deepEqual([b.resizable, r.b.resizable, r.b.byteLength, g.growable, r.g.growable, r.g.byteLength, r.u.length], [true, false, 4, true, false, 4, 4])
            assert.equal(r.u.buffer === r.b, false)
        })

        it(`說明所載: lodash之cloneDeep於最外層之函數得只帶其自有可列舉屬性之物件, Error得空物件; 本函數皆交回原物件`, function() {
            let f = Object.assign(() => 1, { meta: { n: 1 } })
            let e = Object.assign(new Error('x'), { meta: { n: 1 } })
            assert.deepEqual([cloneDeep(f), cloneDeep(f).meta === f.meta, cloneDeep(e)], [{ meta: { n: 1 } }, false, {}])
            assert.deepEqual([cloneData(f) === f, cloneData(e) === e], [true, true])
        })

        it(`規則1: 各種位元組值於各位置皆整塊複製, 不與原物件共用記憶體, 只複製所指之區段, 原型不變`, function() {
            let { bad, n } = runBytes(cloneData)
            assert.deepEqual(bad, [])
            assert.equal(n, (TYPED.length + 3) * places.length * 8 + 2 * places.length * 6) //view每處8項, 緩衝區每處6項
        })

        it(`規則1: 長度0者可用; 緩衝區已轉移(分離)之型別陣列得長度0之複本`, function() {
            for (let v of [Buffer.alloc(0), new Uint8Array(0), new Float64Array(0), new DataView(new ArrayBuffer(0)), new ArrayBuffer(0), new SharedArrayBuffer(0), new Uint8Array(new SharedArrayBuffer(4), 4, 0), ...['new ArrayBuffer(0)', 'new Uint8Array(0)'].map((c) => vm.runInNewContext(c))]) {
                let r = cloneData({ v }).v
                assert.deepEqual([r !== v, r.byteLength, Object.getPrototypeOf(r) === Object.getPrototypeOf(v)], [true, 0, true])
                assert.equal(Object.getPrototypeOf(Object(r.buffer)) === Object.getPrototypeOf(Object(v.buffer)), true)
            }
            let b = new ArrayBuffer(8)
            let u = new Uint8Array(b)
            structuredClone(b, { transfer: [b] })
            assert.deepEqual([cloneData(u).length, cloneData(b).byteLength], [0, 0])
        })

        it(`規則1: 長度0之ArrayBuffer子類不呼叫其建構子(引數可能不是長度), 原型不變`, function() {
            class Sub extends ArrayBuffer {
                constructor(o) {
                    super(o.size.n)
                }
            }
            let v = new Sub({ size: { n: 0 } })
            let r = cloneData(v)
            assert.deepEqual([r !== v, r.byteLength, Object.getPrototypeOf(r) === Sub.prototype], [true, 0, true])
        })

        it(`規則3: 判定是否為位元組值時拋錯之Proxy視為一般物件而複製, 不拋錯`, function() {
            let v = new Proxy({ a: [1] }, {
                has: (t, k) => {
                    if (k === 'byteLength') {
                        throw new Error('has')
                    }
                    return k in t
                },
            })
            let r = cloneData(v)
            assert.deepEqual([r !== v, r, r.a !== v.a], [true, { a: [1] }, true])
        })

        it(`規則2: 緩衝區已轉移(分離)或縮小至不足之DataView無從複製, 交回原物件; 同層之其他值照常複製`, function() {
            let b = new ArrayBuffer(8)
            let gone = new DataView(b)
            structuredClone(b, { transfer: [b] })
            let b2 = new ArrayBuffer(8, { maxByteLength: 8 })
            let out = new DataView(b2, 4, 4)
            b2.resize(2)
            for (let d of [gone, out]) {
                let o = { d, a: [1] }
                let r = cloneData(o)
                assert.deepEqual([cloneData(d) === d, r.d === d, r.a !== o.a, r.a], [true, true, true, [1]])
            }
        })

        it(`規則1: 型別陣列之子類保留原型; 他領域之位元組值亦複製`, function() {
            class My extends Uint8Array {
                sum() {
                    return this.reduce((s, v) => s + v, 0)
                }
            }
            let v = new My([1, 2, 3])
            let r = cloneData([v])[0]
            r[0] = 9
            assert.deepEqual([r instanceof My, r.sum(), v.sum()], [true, 14, 6])
            //另掛於位元組值上之屬性不複製(得知有無須列舉全部索引鍵)
            let u = Object.assign(new Uint8Array([1, 2]), { meta: 1 })
            assert.deepEqual([cloneData(u).meta, [...cloneData(u)]], [undefined, [1, 2]])
            for (let code of ['new Uint8Array([1, 2]).subarray(1)', 'new Uint8Array([2]).buffer', 'new DataView(new Uint8Array([2]).buffer)']) {
                let w = vm.runInNewContext(code)
                let s = cloneData(w)
                assert.deepEqual([s !== w, Object.getPrototypeOf(s) === Object.getPrototypeOf(w), [...u8Of(s)]], [true, true, [2]], code)
                u8Of(s)[0] = 5
                assert.deepEqual([...u8Of(w)], [2], code)
            }
        })

        it(`規則1: 同一位元組值出現多次者共用同一份複本(同cloneDeep對一般物件之處置)`, function() {
            let u = new Uint8Array([1])
            let b = new ArrayBuffer(2)
            let r = cloneData({ a: u, b: [u, b], c: new Map([['k', b]]) })
            assert.deepEqual([r.a === r.b[0], r.b[1] === r.c.get('k'), r.a !== u, r.b[1] !== b], [true, true, true, true])
        })

        it(`規則2: 無法複製者不論在最外層或內層皆交回原物件; 同層之其他值照常複製`, function() {
            for (let [name, v] of opaques()) {
                let o = { v, d: new Date(5), u: new Uint8Array([1]) }
                let r = cloneData(o)
                assert.deepEqual([cloneData(v) === v, r.v === v, cloneData([v])[0] === v, cloneData(new Map([[1, v]])).get(1) === v], [true, true, true, true], name)
                assert.deepEqual([r !== o, r.d !== o.d, r.d.getTime(), r.u !== o.u], [true, true, 5, true], name)
            }
        })

        it(`規則3: 循環與共用參照同cloneDeep; 經位元組值與無法複製者混雜之結構亦同`, function() {
            let mk = () => {
                let s = { n: 1 }
                let o = { s, t: [s, s], m: new Map([['s', s]]), f: null, u: new Uint8Array([1]) }
                o.self = o
                o.m.set('o', o)
                return o
            }
            for (let clone of [cloneData, cloneDeep]) {
                let o = mk()
                let r = clone(o)
                assert.deepEqual([r !== o, r.self === r, r.m.get('o') === r, r.t[0] === r.s, r.t[1] === r.s, r.m.get('s') === r.s, r.s !== o.s, r.s.n], [true, true, true, true, true, true, true, 1])
            }
        })

        it(`規則3: 其餘各種值之結果與cloneDeep逐值相同(對照)`, function() {
            class P {
                constructor() {
                    this.a = 1
                }
            }
            let sym = Symbol('s')
            let sparse = [1]
            sparse[3] = 4
            let re = /a/g
            re.lastIndex = 2
            let match = /b/.exec('abc')
            let nul = Object.assign(Object.create(null), { a: [1] })
            let vals = [
                undefined, null, 0, -0, NaN, 5n, 'x', true, sym,
                { a: 1, b: { c: [1, { d: 2 }] }, [sym]: { e: 1 }, u: undefined }, [1, [2, [3]]], sparse, match, new Date(8), new Date(NaN), re,
                new Map([[{ k: 1 }, new Set([1, { z: 1 }])]]), new Set([[1]]), new P(), nul,
                Object(5), Object('x'), Object(true), Object(sym), (function() {
                    return arguments
                }(1, 2)),
                { byteLength: 5 }, { byteLength: 'x', buffer: {} }, Object.create({ byteLength: 1 }), Object.defineProperty({}, 'byteLength', { get: () => 3, enumerable: true }),
            ]
            for (let [i, v] of vals.entries()) {
                let r = cloneData(v)
                let e = cloneDeep(v)
                assert.deepEqual(r, e, `#${i}`)
                assert.equal(Object.is(r, v), Object.is(e, v), `#${i}`)
            }
            //Map之鍵不複製, 同cloneDeep
            let m = new Map([[{ k: 1 }, 1]])
            assert.equal([...cloneData(m).keys()][0] === [...m.keys()][0], [...cloneDeep(m).keys()][0] === [...m.keys()][0])
            assert.equal([...cloneData(m).keys()][0] === [...m.keys()][0], true)
        })

        it(`不改動傳入之值: 深層凍結之物件可複製, 複本可改`, function() {
            let o = Object.freeze({ a: Object.freeze([1]), u: new Uint8Array([3]) })
            let r = cloneData(o)
            r.a.push(2)
            r.b = 1
            assert.deepEqual([o.a, Object.keys(o), r.a], [[1], ['a', 'u'], [1, 2]])
        })
    })

    describe(`cache交出之值(src)`, function() {

        //take, 以各種取值途徑取得: get、getProxy、執行中共用
        let take = async (value, opt = {}) => {
            let oc = cache()
            oc.on('message', () => {})
            oc.on('error', () => {})
            oc.set('k', { fun: async () => value, inputs: [], timeExpired: 60000, ...opt })
            let [a, b] = await Promise.all([oc.get('k'), oc.get('k')]) //執行中共用
            let c = await oc.get('k')
            let d = await oc.getProxy('k', { fun: async () => value, inputs: [], timeExpired: 60000, ...opt })
            return [a, b, c, d]
        }

        it(`位元組值: 改取回之值不影響快取與其他取得者, 各次取得皆為原值`, async function() {
            for (let mk of [() => Buffer.from('abc'), () => new Uint8Array([97, 98, 99]), () => new SharedArrayBuffer(3), () => new BigInt64Array([1n])]) {
                let v = mk()
                let old = [...u8Of(v)]
                let rs = await take(new Map([['b', v]]))
                rs.forEach((r) => u8Of(r.get('b')).fill(1))
                assert.deepEqual([...u8Of(v)], old)
                let rs2 = await take(v)
                for (let r of rs2) {
                    assert.deepEqual([r !== v, Object.getPrototypeOf(r) === Object.getPrototypeOf(v), [...u8Of(r)]], [true, true, old])
                    u8Of(r).fill(1)
                }
            }
        })

        it(`無法複製者為快取值本身時取回原物件(改前為{}); useCloneDeep為false者交回快取內之值(對照)`, async function() {
            for (let [name, v] of opaques()) {
                if (name === 'Promise') {
                    continue //fun回傳之Promise由await取其值
                }
                assert.deepEqual((await take(v)).map((r) => r === v), [true, true, true, true], name)
            }
            //以update寫入Promise者: get為非同步函數, 等其完成而取得其結果, 其失敗者get亦失敗
            let oc = cache()
            oc.on('message', () => {})
            oc.on('error', () => {})
            oc.set('p', {})
            oc.update('p', Promise.resolve(42))
            assert.equal(await oc.get('p'), 42)
            oc.update('p', Promise.reject(new Error('stored rejection')))
            await assert.rejects(oc.get('p'), { message: 'stored rejection' })
            let o = { a: 1 }
            assert.deepEqual((await take(o, { useCloneDeep: false })).map((r) => r === o), [true, true, true, true])
            assert.deepEqual((await take(o)).map((r) => [r === o, r.a]), [[false, 1], [false, 1], [false, 1], [false, 1]])
        })
    })

    describe(`打包後之形式(同dist之UMD)`, function() {

        let code = ''
        let fd = path.resolve('./test/_tmp/cloneData')

        before(async function() {
            this.timeout(180000)
            fs.rmSync(fd, { recursive: true, force: true })
            fs.mkdirSync(fd, { recursive: true })
            let src = (f) => JSON.stringify(path.relative(fd, path.resolve('./src', f)).split(path.sep).join('/'))
            fs.writeFileSync(path.join(fd, 'entry.mjs'), [
                `import cache from ${src('cache.mjs')}`,
                `import cloneData from ${src('cloneData.mjs')}`,
                `import cloneDeep from 'lodash-es/cloneDeep.js'`,
                `import cloneDeepWith from 'lodash-es/cloneDeepWith.js'`,
                `let shareDeep = (v) => cloneDeepWith(v, (x) => (typeof Buffer !== 'undefined' && Buffer.isBuffer(x) ? x.slice() : undefined))`, //對照用: 以buffer.slice()「複製」而共用記憶體(未經w-package-tools處置之lodash於打包後之行為)
                `export default { cache, cloneData, cloneDeep, shareDeep }`,
                '',
            ].join('\n'))
            try {
                let { default: rollupFile } = await import('w-package-tools/src/rollupFile.mjs')
                code = await rollupFile({
                    fn: 'entry.mjs',
                    fdSrc: fd,
                    hookNameDist: () => 'wcd',
                    bBanner: false,
                    bLog: false,
                    bMinify: true,
                    bSourcemap: false,
                    globals: {},
                    external: [],
                })
            }
            finally {
                Error.stackTraceLimit = limit0
                Error.prepareStackTrace = prep0
            }
        })

        after(function() {
            fs.rmSync(fd, { recursive: true, force: true })
        })

        //loadCjs, 以CommonJS載入(同Node之require該檔)
        let loadCjs = () => {
            let m = { exports: {} }
            // eslint-disable-next-line no-new-func
            new Function('module', 'exports', 'require', code)(m, m.exports, createRequire(import.meta.url))
            return m.exports
        }

        it(`規則1之全部案例於打包後亦成立; 對照: 以buffer.slice()複製者共用記憶體(證明此形式測得出), 同一份打包內之lodash cloneDeep則不共用(w-package-tools處置後)`, function() {
            let w = loadCjs()
            assert.deepEqual(runBytes(w.cloneData).bad, [])
            let has = (f) => runBytes(f).bad.includes('Buffer, Map之值: 改複本不影響原物件')
            assert.deepEqual([has(w.shareDeep), has(w.cloneDeep)], [true, false])
            for (let [name, v] of opaques()) {
                assert.deepEqual([w.cloneData(v) === v, w.cloneData([v])[0] === v], [true, true], name)
            }
        })

        it(`打包後之cache: 改取回之Buffer不改到快取`, async function() {
            let w = loadCjs()
            for (let [put, get] of [[(b) => b, (r) => r], [(b) => new Map([['b', b]]), (r) => r.get('b')]]) {
                let oc = w.cache()
                oc.on('message', () => {})
                oc.set('k', { fun: async () => put(Buffer.from('abc')), inputs: [], timeExpired: 60000 })
                get(await oc.get('k'))[0] = 90
                assert.equal(get(await oc.get('k')).toString(), 'abc')
            }
        })

        it(`沒有Buffer與SharedArrayBuffer之環境(未隔離之網頁)照常運作`, function() {
            let env = vm.createContext({ setTimeout, clearTimeout })
            vm.runInContext('delete globalThis.SharedArrayBuffer; var self = globalThis; var window = globalThis', env)
            vm.runInContext(code, env)
            let r = vm.runInContext(`(function() {
                let u = new Uint8Array([1, 2, 3, 4]).subarray(1, 3)
                let v = { u, b: u.buffer, d: new DataView(u.buffer, 1, 2), o: { a: [1] }, e: new Error('x'), f: () => 1 }
                let r = wcd.cloneData(v)
                r.u[0] = 9
                new Uint8Array(r.b)[0] = 9
                r.d.setUint8(0, 9)
                r.o.a.push(2)
                return JSON.stringify([typeof Buffer, typeof SharedArrayBuffer, [...new Uint8Array(v.b)], [...r.u], r.b.byteLength, r.d.byteLength, v.o.a, r.e === v.e, r.f === v.f, wcd.cloneData(v.e) === v.e])
            })()`, env)
            assert.deepEqual(JSON.parse(r), ['undefined', 'undefined', [1, 2, 3, 4], [9, 3], 4, 2, [1], true, true, true])
            //WebAssembly之共用記憶體於此環境仍可得: 指向其上之型別陣列(含長度0)照常複製, 緩衝區本身無從認出而交回原物件
            let r2 = vm.runInContext(`(function() {
                let mem = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true })
                let s0 = wcd.cloneData(new Uint8Array(mem.buffer, 0, 0))
                let s2 = wcd.cloneData(new Uint8Array(mem.buffer, 1, 2))
                s2[0] = 9
                return JSON.stringify([s0.length, s2.length, new Uint8Array(mem.buffer)[1], wcd.cloneData(mem.buffer) === mem.buffer])
            })()`, env)
            assert.deepEqual(JSON.parse(r2), [0, 2, 0, true])
        })
    })
})
