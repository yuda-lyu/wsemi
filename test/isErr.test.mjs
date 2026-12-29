import assert from 'assert'
import vm from 'vm'
import isErr from '../src/isErr.mjs'
import { hostileValues, revoked, withGetter } from './tools/hostileValues.mjs'


//規格(isErr之JSDoc): opt.useStrict恰為true時只認真正之錯誤(內部槽), 含子類別、DOMException與他執行環境者
describe('isErr opt.useStrict', function() {

    class Msg {

        constructor() {
            this.name = 'n'
            this.message = 'm'
        }

    }
    class MyErr extends TypeError {}
    let real = {
        Error: () => new Error('x'),
        subclass: () => new MyErr('x'),
        aggregate: () => new AggregateError([], 'x'),
        dom: () => new DOMException('x', 'AbortError'),
        crossRealm: () => vm.runInNewContext('new RangeError("x")'),
        nullProto: () => Object.setPrototypeOf(new Error('x'), null),
    }
    let duck = {
        classWithNameAndMessage: () => new Msg(),
        fakeTag: () => Object.defineProperty({}, Symbol.toStringTag, { value: 'Error' }),
    }
    let other = {
        plainWithNameAndMessage: () => ({ name: 'n', message: 'm' }),
        errorPrototype: () => Object.create(Error.prototype),
        proxyOfError: () => new Proxy(new Error('x'), {}),
        string: () => 'Error: x',
        undef: () => undefined,
        nul: () => null,
        fn: () => () => 1,
        revoked: () => revoked({}),
    }

    it('為true者: 真正之錯誤為true, 其餘(含未給時為true之兩種)為false', function() {
        for (let k of Object.keys(real)) {
            assert.strict.deepStrictEqual(isErr(real[k](), { useStrict: true }), true, k)
        }
        for (let k of Object.keys({ ...duck, ...other })) {
            assert.strict.deepStrictEqual(isErr((duck[k] || other[k])(), { useStrict: true }), false, k)
        }
    })

    it('未給者之判定照舊: 恰有字串message與name之類別實例、偽標籤之物件為true', function() {
        for (let k of Object.keys(duck)) {
            assert.strict.deepStrictEqual(isErr(duck[k]()), true, k)
        }
        assert.strict.deepStrictEqual(isErr(other.plainWithNameAndMessage()), false)
        assert.strict.deepStrictEqual(isErr(real.crossRealm()), true)
    })

    it('恰為true才生效; opt非物件(如陣列之filter所給之索引)、讀取拋錯者視為未給', function() {
        for (let opt of [undefined, null, 0, 1, 'useStrict', [], () => true, { useStrict: 1 }, { useStrict: 'true' }, { useStrict: false }, Object.create({ useStrict: true }), withGetter({}, 'useStrict'), revoked({})]) {
            assert.strict.deepStrictEqual(isErr(new Msg(), opt), true)
        }
        assert.strict.deepStrictEqual([new Msg(), 1, new Error('x')].filter(isErr).length, 2)
    })

    it('opt.debug為true時, useStrict無效者告知一次, 訊息指明所須之種類與所用之預設', function() {
        let got = []
        assert.strict.deepStrictEqual(isErr(new Msg(), { useStrict: 'yes', debug: true, funLog: (msg) => got.push(msg) }), true)
        assert.strict.deepStrictEqual(got, ['[wsemi isErr] invalid opt.useStrict: must be a boolean, using default false'])
    })

    it('任何輸入皆不拋錯', function() {
        for (let h of hostileValues()) {
            assert.strict.doesNotThrow(() => isErr(h.value, { useStrict: true }), h.name)
        }
    })

    it('執行環境沒有Error.isError者改以原型與標籤判定: 恰有name與message之物件仍為false', async function() {
        let saved = Error.isError
        let f
        try {
            Error.isError = undefined
            f = (await import(`../src/isErr.mjs?noIsError=${Date.now()}`)).default
            for (let k of ['Error', 'subclass', 'dom', 'crossRealm']) {
                assert.strict.deepStrictEqual(f(real[k](), { useStrict: true }), true, k)
            }
            assert.strict.deepStrictEqual(f(duck.classWithNameAndMessage(), { useStrict: true }), false)
            assert.strict.deepStrictEqual(f(other.plainWithNameAndMessage(), { useStrict: true }), false)
        }
        finally {
            Error.isError = saved
        }
    })

})


describe(`isErr`, function() {

    it(`should return false when input new Error('')`, function() {
        let r = isErr(new Error(''))
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false when input new TypeError('')`, function() {
        let r = isErr(new TypeError(''))
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false when input '2019-01-01'`, function() {
        let r = isErr('2019-01-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '2019-21-01'`, function() {
        let r = isErr('2019-21-01')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '1.25'`, function() {
        let r = isErr('1.25')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125'`, function() {
        let r = isErr('125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 125`, function() {
        let r = isErr(125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -125`, function() {
        let r = isErr(-125)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 1.25`, function() {
        let r = isErr(1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input -1.25`, function() {
        let r = isErr(-1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125abc'`, function() {
        let r = isErr('125abc')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 'abc125'`, function() {
        let r = isErr('abc125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '12a5'`, function() {
        let r = isErr('12a5')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ''`, function() {
        let r = isErr('')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return true when input false`, function() {
        let r = isErr(false)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input []`, function() {
        let r = isErr([])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{}]`, function() {
        let r = isErr([{}])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input [{ a: 123 }]`, function() {
        let r = isErr([{ a: 123 }])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['']`, function() {
        let r = isErr([''])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ['abc']`, function() {
        let r = isErr(['abc'])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input {}`, function() {
        let r = isErr({})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123 }`, function() {
        let r = isErr({ a: 123 })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input { a: 123, b: null, c: [45.67] }`, function() {
        let r = isErr({ a: 123, b: null, c: [45.67] })
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input null`, function() {
        let r = isErr(null)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input undefined`, function() {
        let r = isErr(undefined)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input NaN`, function() {
        let r = isErr(NaN)
        assert.strict.deepStrictEqual(r, false)
    })

})
