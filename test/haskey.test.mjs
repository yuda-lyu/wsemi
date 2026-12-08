import assert from 'assert'
import haskey from '../src/haskey.mjs'


describe(`haskey`, function() {

    it(`should return true when input { 1: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, 1`, function() {
        let r = haskey({ 1: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, 1)
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input { 1: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, '1'`, function() {
        let r = haskey({ 1: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, '1')
        assert.strict.deepStrictEqual(r, true) //字串型數字key會自動轉成數字
    })

    it(`should return true when input { 1.2: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, 1.2`, function() {
        let r = haskey({ 1.2: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, 1.2)
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input { 1.2: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, '1.2'`, function() {
        let r = haskey({ 1.2: 'abc', a: 123, b: 'xyz', c: '45op', d: null }, '1.2')
        assert.strict.deepStrictEqual(r, true) //字串型數字key會自動轉成數字
    })


    it(`should return true when input { '1': 'abc', a: 123, b: 'xyz', c: '45op', d: null }, 1`, function() {
        let r = haskey({ '1': 'abc', 'a': 123, 'b': 'xyz', 'c': '45op', 'd': null }, 1)
        assert.strict.deepStrictEqual(r, true) //數字key會自動轉成字串才判斷
    })

    it(`should return true when input { '1': 'abc', a: 123, b: 'xyz', c: '45op', d: null }, '1'`, function() {
        let r = haskey({ '1': 'abc', 'a': 123, 'b': 'xyz', 'c': '45op', 'd': null }, '1')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input { '1.2': 'abc', a: 123, b: 'xyz', c: '45op', d: null }, 1.2`, function() {
        let r = haskey({ '1.2': 'abc', 'a': 123, 'b': 'xyz', 'c': '45op', 'd': null }, 1.2)
        assert.strict.deepStrictEqual(r, true) //數字key會自動轉成字串才判斷
    })

    it(`should return true when input { '1.2': 'abc', a: 123, b: 'xyz', c: '45op', d: null }, '1.2'`, function() {
        let r = haskey({ '1.2': 'abc', 'a': 123, 'b': 'xyz', 'c': '45op', 'd': null }, '1.2')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input { a: 123, b: 'xyz', c: '45op', d: null }, 'a'`, function() {
        let r = haskey({ a: 123, b: 'xyz', c: '45op', d: null }, 'a')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input { a: 123, b: 'xyz', c: '45op', d: null }, 'd'`, function() {
        let r = haskey({ a: 123, b: 'xyz', c: '45op', d: null }, 'd')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return true when input { a: 123, b: 'xyz', c: '45op', d: null, e: undefined }, 'e'`, function() {
        let r = haskey({ a: 123, b: 'xyz', c: '45op', d: null, e: undefined }, 'e')
        assert.strict.deepStrictEqual(r, true)
    })

    it(`should return false when input { a: 123, b: 'xyz', c: '45op', d: null, e: undefined }, 'f'`, function() {
        let r = haskey({ a: 123, b: 'xyz', c: '45op', d: null, e: undefined }, 'f')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input '125'`, function() {
        let r = haskey('125')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input 1.25`, function() {
        let r = haskey(1.25)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input ''`, function() {
        let r = haskey('')
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input []`, function() {
        let r = haskey([])
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input {}`, function() {
        let r = haskey({})
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input null`, function() {
        let r = haskey(null)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input undefined`, function() {
        let r = haskey(undefined)
        assert.strict.deepStrictEqual(r, false)
    })

    it(`should return false when input NaN`, function() {
        let r = haskey(NaN)
        assert.strict.deepStrictEqual(r, false)
    })

    //JSDoc: 以in運算子判斷, 含原型鏈上之成員(排程第920項c輪, 行為不變只釘住)
    it(`should return true for members on the prototype chain such as 'toString', 'constructor', '__proto__'`, function() {
        for (let k of ['toString', 'constructor', 'hasOwnProperty', '__proto__', 'valueOf']) {
            assert.strict.deepStrictEqual([k, haskey({}, k)], [k, true])
            assert.strict.deepStrictEqual([k, Object.hasOwn({}, k)], [k, false])
        }
    })

    it(`should return true for a method of a class instance and an inherited key from Object.create`, function() {
        class A {
            run() {}
        }
        assert.strict.deepStrictEqual(haskey(new A(), 'run'), true)
        assert.strict.deepStrictEqual(haskey(Object.create({ p: 1 }), 'p'), true)
    })

    it(`should return false for prototype names when the object has no prototype`, function() {
        assert.strict.deepStrictEqual(haskey(Object.create(null), 'toString'), false)
        assert.strict.deepStrictEqual(haskey(Object.create(null), '__proto__'), false)
    })

})
