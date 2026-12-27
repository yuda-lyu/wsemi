//diagItemShapes.mjs: maskDiagErr之陣列元素(規則R-DIAG-01第6項)之各種形狀: [名稱, (憑證字串S) => 該元素], 每個形狀皆帶S(自有屬性、私有欄位、閉包、內部欄位或內容之一)
//  VIEWS為呼叫端取元素之文字之五種方式; 供 test/maskDiagErr.test.mjs 逐形狀×逐方式檢查不拋錯且不含S
import crypto from 'crypto'
import fs from 'fs'
import util from 'util'
import { EventEmitter } from 'events'
import { Readable } from 'stream'


let INS = Symbol.for('nodejs.util.inspect.custom')


//own, 於x定義可列舉之自有屬性url為S
let own = (x, S) => Object.assign(x, { url: S })


//withProto, 類別: 自有屬性url為S, 原型另有鍵k(值由mk(S)給出, 可含getter之描述子)
let withProto = (S, k, desc) => {
    class Item {
        constructor() {
            this.url = S
        }
    }
    Object.defineProperty(Item.prototype, k, { configurable: true, ...desc })
    return new Item()
}
let method = (f) => ({ value: f, writable: true })


//priv, 類別: 方法k讀私有欄位(副本沒有該欄位, 沿用者呼叫即拋錯)
let priv = (S, k) => {
    class Priv {
        #p = S
        constructor() {
            this.url = S
        }

        [k]() {
            return `${this.#p}`
        }
    }
    return new Priv()
}


//legacy, 舊式錯誤類別(util.inherits, 繼承Error.prototype而沒有[[ErrorData]]): 自有屬性url為S, 原型另有鍵k(描述子desc); util.inspect與console印出時讀取原型鏈上之name、message、stack
let legacy = (S, k, desc) => {
    function ReqError() {
        this.url = S
    }
    util.inherits(ReqError, Error)
    Object.defineProperty(ReqError.prototype, k, { configurable: true, ...desc })
    return new ReqError()
}
let fail = () => {
    throw new Error('accessor')
}


//levels, n層類別(不含Object.prototype)之實例, 最底層之類別名稱與toString之文字皆為S
let levels = (S, n) => {
    let C = {
        [S]: class {
            toString() {
                return S
            }
        },
    }[S]
    for (let i = 1; i < n; i++) {
        C = class Upper extends C {}
    }
    return own(new C(), S)
}


//SHAPES, 各形狀
let SHAPES = [
    //一般物件與類別
    ['plain object', (S) => ({ url: S })],
    ['null prototype', (S) => own(Object.create(null), S)],
    ['class, own property', (S) => {
        class Item {}
        return own(new Item(), S)
    }],
    ['subclass of a class with a constructor that reads its argument', (S) => {
        class A {
            constructor(o) {
                this.url = o.url
            }
        }
        class B extends A {}
        return new B({ url: S })
    }],
    ['class extending null', (S) => {
        class N extends null {}
        return own(Object.create(N.prototype), S)
    }],
    ['class whose name is the secret', (S) => own(new ({ [S]: class {} })[S](), S)],
    ['accessors on the prototype that read own data', (S) => {
        class W {
            constructor() {
                this.err = { index: 1, op: S }
            }

            get index() {
                return this.err.index
            }
        }
        return new W()
    }],

    //取文字之方法: 取自閉包或私有欄位, 自訂於原型、兩層原型或自有
    ...['toJSON', 'toString', 'valueOf', 'toLocaleString', Symbol.toPrimitive, INS].flatMap((k) => [
        [`${String(k)} from a closure`, (S) => withProto(S, k, method(() => S))],
        [`${String(k)} reading a private field`, (S) => priv(S, k)],
        [`${String(k)} as an accessor on the prototype`, (S) => withProto(S, k, { get: () => () => S })],
        [`own ${String(k)}`, (S) => ({ url: S, [k]: () => S })],
        [`own ${String(k)} of a class instance as an accessor`, (S) => {
            class Item {}
            return own(Object.defineProperty(new Item(), k, { get: () => () => S, enumerable: true, configurable: true }), S)
        }],
        [`own ${String(k)} of a class instance`, (S) => {
            class Item {}
            return own(Object.assign(new Item(), { [k]: () => S }), S)
        }],
    ]),
    ['Symbol.toStringTag as an accessor', (S) => withProto(S, Symbol.toStringTag, { get: () => S })],
    ['Symbol.toStringTag as data', (S) => withProto(S, Symbol.toStringTag, { value: S })],
    ['Symbol.toStringTag reading a private field', (S) => {
        class Tag {
            #p = S
            constructor() {
                this.url = S
            }

            get [Symbol.toStringTag]() {
                return this.#p
            }
        }
        return new Tag()
    }],
    ['own Symbol.toStringTag', (S) => {
        class Item {}
        return own(Object.assign(new Item(), { [Symbol.toStringTag]: S }), S)
    }],
    ['every method, two levels up', (S) => {
        class A {
            toJSON() {
                return S
            }

            toString() {
                return S
            }

            [Symbol.toPrimitive]() {
                return S
            }

            [INS]() {
                return S
            }
        }
        class B extends A {}
        class C extends B {}
        return own(new C(), S)
    }],

    //類別名稱不是字串資料屬性者, 與超過可確認之層數(32)者
    ['class whose static name is an accessor', (S) => own(new (class {
        static get name() {
            return S
        }
    })(), S)],
    ['class whose static name is an accessor that throws', (S) => own(new (class {
        static get name() {
            return fail()
        }
    })(), S)],
    ['class whose static name is an object', (S) => own(new (class {
        static name = { toString: () => S }
    })(), S)],
    ['anonymous class extending a class whose static name is an accessor', (S) => {
        let A = class {
            static get name() {
                return S
            }
        }
        return own(new (class extends A {})(), S)
    }],
    ['33 levels of classes', (S) => levels(S, 33)],
    ['40 levels of classes', (S) => levels(S, 40)],

    //舊式錯誤類別
    ...['name', 'message', 'stack'].flatMap((k) => [
        [`legacy error class whose ${k} is an accessor on the prototype`, (S) => legacy(S, k, { get: () => `x ${S}` })],
        [`legacy error class whose ${k} is an accessor that throws`, (S) => legacy(S, k, { get: fail })],
        [`legacy error class whose ${k} on the prototype is a text with the secret`, (S) => legacy(S, k, { value: `x ${S}` })],
        [`legacy error class whose ${k} on the prototype is an object that gives the secret as its text`, (S) => legacy(S, k, { value: { toString: () => S } })],
    ]),

    //取文字之方法為資料(字串)而由另一方法取文字者
    ['own toString is a text, own valueOf gives the text', (S) => ({ url: S, toString: S, valueOf: () => S })],
    ['own toString is a text, own Symbol.toPrimitive gives the text', (S) => ({ url: S, toString: S, [Symbol.toPrimitive]: () => S })],
    ['null prototype with an own valueOf', (S) => Object.assign(Object.create(null), { url: S, valueOf: () => S })],

    //帶內部欄位之內建類別與其子類別
    ['Date with an own property', (S) => own(new Date(0), S)],
    ['subclass of Date', (S) => {
        class D extends Date {
            [INS]() {
                return `${this.getTime()} ${S}`
            }
        }
        return own(new D(0), S)
    }],
    ['RegExp', (S) => new RegExp(S)],
    ['subclass of RegExp', (S) => {
        class R extends RegExp {}
        return own(new R('a'), S)
    }],
    ['Map', (S) => new Map([['a', S], [S, 1]])],
    ['subclass of Map', (S) => {
        class M extends Map {
            [INS]() {
                return `${this.size} ${S}`
            }
        }
        return new M([['a', S]])
    }],
    ['Set', (S) => new Set([S])],
    ['subclass of Set', (S) => {
        class X extends Set {}
        return own(new X([1]), S)
    }],
    ['Buffer', (S) => Buffer.from(S)],
    ['subclass of Uint8Array', (S) => {
        class U extends Uint8Array {}
        return own(new U(2), S)
    }],
    ['ArrayBuffer', (S) => new Uint8Array(Buffer.from(S)).buffer],
    ['DataView', (S) => own(new DataView(new ArrayBuffer(2)), S)],
    ['URL', (S) => new URL(`http://u:${S}@h.example/`)],
    ['subclass of URL', (S) => {
        class L extends URL {}
        return own(new L('http://h.example/'), S)
    }],
    ['URLSearchParams', (S) => new URLSearchParams({ a: S })],
    ['Promise', (S) => Promise.resolve(S)],
    ['subclass of Promise', (S) => {
        class P extends Promise {}
        return own(P.resolve(1), S)
    }],
    ['boxed string', (S) => Object(S)],
    ['subclass of String', (S) => {
        class T extends String {}
        return new T(S)
    }],
    ['boxed number', (S) => own(Object(1), S)],
    ['boxed bigint', (S) => own(Object(BigInt(1)), S)],
    ['boxed symbol', (S) => Object(Symbol(S))],
    ['WeakMap, WeakSet and WeakRef', (S) => [own(new WeakMap(), S), own(new WeakSet(), S), own(new WeakRef({}), S)]],
    ['generator and iterators', (S) => [own((function* () {
        yield S
    })(), S), [S][Symbol.iterator](), new Map([[S, S]]).entries()]],
    ['Error', (S) => new Error(S)],
    ['subclass of Error', (S) => {
        class E extends Error {}
        return own(new E('x'), S)
    }],
    ['AggregateError', (S) => new AggregateError([own({}, S)], 'x')],
    ['array in an array', (S) => [[own({}, S)], S]],
    ['function with an own property', (S) => own(() => 1, S)],
    ['class with a static property', (S) => {
        class K {}
        return own(K, S)
    }],
    ['Proxy', (S) => new Proxy({ url: S }, {})],

    //取自內建類別之原型而沒有內部欄位者, 與平台物件
    ...[Date, Map, Set, RegExp, URL, Promise, Uint8Array, String, Number].map((C) => [`Object.create(${C.name}.prototype)`, (S) => own(Object.create(C.prototype), S)]),
    ['Headers, Request and Response', (S) => [new Headers({ authorization: S }), new Request('http://h.example/', { headers: { a: S } }), new Response(S, { headers: { a: S } })]],
    ['Blob, Event and AbortController', (S) => [own(new Blob(['a']), S), own(new Event('a'), S), own(new AbortController(), S)]],
    ['Intl.DateTimeFormat and TextEncoder', (S) => [own(new Intl.DateTimeFormat('en'), S), own(new TextEncoder(), S)]],
    ['Hash and KeyObject', (S) => [own(crypto.createHash('sha256'), S), crypto.createSecretKey(Buffer.from(S))]],
    ['Stats', (S) => own(fs.statSync('.'), S)],
    ['Timeout', (S) => {
        let t = setTimeout(() => S, 1)
        clearTimeout(t)
        return own(t, S)
    }],
    ['EventEmitter and Readable', (S) => [own(new EventEmitter(), S), own(new Readable(), S)]],
]


//VIEWS, 取元素之文字之五種方式: [名稱, (元素) => 文字]; console.error之輸出由呼叫端以替身取得(與util.inspect同一格式化)
let VIEWS = [
    ['util.inspect', (x) => util.inspect(x, { depth: 9 })],
    ['console.error', (x) => {
        let out = []
        let f = console.error
        console.error = (...a) => out.push(util.format(...a))
        try {
            console.error(x)
        }
        finally {
            console.error = f
        }
        return out.join('\n')
    }],
    ['template string', (x) => `${x}`],
    ['JSON.stringify', (x) => `${JSON.stringify(x)}`],
    ['String()', (x) => String(x)],
]


export { SHAPES, VIEWS }
