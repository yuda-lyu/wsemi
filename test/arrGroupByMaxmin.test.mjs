import assert from 'assert'
import arrGroupByMaxmin from '../src/arrGroupByMaxmin.mjs'


describe(`arrGroupByMaxmin`, function() {

    let arr1 = [1.1, 2.2, 3.3, 4.4, 5.5, 6.6]
    let mm1 = [
        {
            min: 0,
            max: 2,
        },
        {
            min: 2,
            max: 5,
        },
    ]
    // console.log(arrGroupByMaxmin(arr1, mm1))
    let r1 = [
        { min: 0, max: 2, items: [1.1] },
        { min: 2, max: 5, items: [2.2, 3.3, 4.4] }
    ]
    it(`should return ${JSON.stringify(r1)} when input ${JSON.stringify(arr1)}, ${JSON.stringify(mm1)}`, function() {
        let r = arrGroupByMaxmin(arr1, mm1)
        let rr = r1
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr2 = [1.1, 2.2, 3.3, 4.4, 5.5, 6.6]
    let mm2 = [
        {
            min: 0,
            max: 2,
        },
        {
            min: 2.5,
            max: 5,
        },
    ]
    // console.log(arrGroupByMaxmin(arr2, mm2))
    let r2 = [
        { min: 0, max: 2, items: [1.1] },
        { min: 2.5, max: 5, items: [3.3, 4.4] }
    ]
    it(`should return ${JSON.stringify(r2)} when input ${JSON.stringify(arr2)}, ${JSON.stringify(mm2)}`, function() {
        let r = arrGroupByMaxmin(arr2, mm2)
        let rr = r2
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr3 = [1.1, 2.2, 3.3, 4.4, 5.5, 6.6]
    let mm3 = [
        {
            min: -1e20,
            max: 2,
        },
        {
            min: 2.5,
            max: 5,
        },
        {
            min: 6,
            max: 1e20,
        },
    ]
    // console.log(arrGroupByMaxmin(arr3, mm3))
    let r3 = [
        { min: -100000000000000000000, max: 2, items: [1.1] },
        { min: 2.5, max: 5, items: [3.3, 4.4] },
        { min: 6, max: 100000000000000000000, items: [6.6] }
    ]
    it(`should return ${JSON.stringify(r3)} when input ${JSON.stringify(arr3)}, ${JSON.stringify(mm3)}`, function() {
        let r = arrGroupByMaxmin(arr3, mm3)
        let rr = r3
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr4 = [
        {
            name: 'a',
            value: 1.1,
        },
        {
            name: 'b',
            value: 2.2,
        },
        {
            name: 'c',
            value: 3.3,
        },
        {
            name: 'd',
            value: 4.4,
        },
        {
            name: 'e',
            value: 5.5,
        },
        {
            name: 'f',
            value: 6.6,
        },
    ]
    let mm4 = [
        {
            min: 0,
            max: 2,
        },
        {
            min: 2,
            max: 5,
        },
    ]
    // console.log(JSON.stringify(arrGroupByMaxmin(arr4, mm4), null, 2))
    let r4 = [
        {
            'min': 0,
            'max': 2,
            'items': [
                {
                    'name': 'a',
                    'value': 1.1
                }
            ]
        },
        {
            'min': 2,
            'max': 5,
            'items': [
                {
                    'name': 'b',
                    'value': 2.2
                },
                {
                    'name': 'c',
                    'value': 3.3
                },
                {
                    'name': 'd',
                    'value': 4.4
                }
            ]
        }
    ]
    it(`should return ${JSON.stringify(r4)} when input ${JSON.stringify(arr4)}, ${JSON.stringify(mm4)}`, function() {
        let r = arrGroupByMaxmin(arr4, mm4)
        let rr = r4
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr5 = [1.1, 2.2, 3.3, 4.4, 5.5, 6.6]
    let mm5 = [
        {
            rmin: 0,
            rmax: 2,
        },
        {
            rmin: 2,
            rmax: 5,
        },
    ]
    // console.log(arrGroupByMaxmin(arr5, mm5, { keyMin: 'rmin', keyMax: 'rmax' }))
    let r5 = [
        { rmin: 0, rmax: 2, items: [1.1] },
        { rmin: 2, rmax: 5, items: [2.2, 3.3, 4.4] }
    ]
    it(`should return ${JSON.stringify(r5)} when input ${JSON.stringify(arr5)}, ${JSON.stringify(mm5)}, { keyMin: 'rmin', keyMax: 'rmax' }`, function() {
        let r = arrGroupByMaxmin(arr5, mm5, { keyMin: 'rmin', keyMax: 'rmax' })
        let rr = r5
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr6 = [
        {
            name: 'a',
            data: 1.1,
        },
        {
            name: 'b',
            data: 2.2,
        },
        {
            name: 'c',
            data: 3.3,
        },
        {
            name: 'd',
            data: 4.4,
        },
        {
            name: 'e',
            data: 5.5,
        },
        {
            name: 'f',
            data: 6.6,
        },
    ]
    let mm6 = [
        {
            min: 0,
            max: 2,
        },
        {
            min: 2,
            max: 5,
        },
    ]
    // console.log(JSON.stringify(arrGroupByMaxmin(arr6, mm6, { keyValue: 'data' }), null, 2))
    let r6 = [
        {
            'min': 0,
            'max': 2,
            'items': [
                {
                    'name': 'a',
                    'data': 1.1
                }
            ]
        },
        {
            'min': 2,
            'max': 5,
            'items': [
                {
                    'name': 'b',
                    'data': 2.2
                },
                {
                    'name': 'c',
                    'data': 3.3
                },
                {
                    'name': 'd',
                    'data': 4.4
                }
            ]
        }
    ]
    it(`should return ${JSON.stringify(r6)} when input ${JSON.stringify(arr6)}, ${JSON.stringify(mm6)}, { keyValue: 'data' }`, function() {
        let r = arrGroupByMaxmin(arr6, mm6, { keyValue: 'data' })
        let rr = r6
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr7 = [1.1, 2.2, 3.3, 4.4, 5.5, 6.6]
    let mm7 = [
        {
            min: 0,
            max: 2,
        },
        {
            min: 2,
            max: 5,
        },
    ]
    // console.log(arrGroupByMaxmin(arr7, mm7, { keyItems: 'result' }))
    let r7 = [
        { min: 0, max: 2, result: [1.1] },
        { min: 2, max: 5, result: [2.2, 3.3, 4.4] }
    ]
    it(`should return ${JSON.stringify(r7)} when input ${JSON.stringify(arr7)}, ${JSON.stringify(mm7)}, { keyItems: 'result' }`, function() {
        let r = arrGroupByMaxmin(arr7, mm7, { keyItems: 'result' })
        let rr = r7
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr8 = [1.1, 2.2, 3.3, 4.4, 5.5, 6.6]
    let mm8 = [
        {
            min: 1.1,
            minType: '>',
            max: 2.2,
            maxType: '<=',
        },
        {
            min: 2.2,
            minType: '>=',
            max: 5.5,
            maxType: '<',
        },
    ]
    // console.log(arrGroupByMaxmin(arr8, mm8))
    let r8 = [
        {
            min: 1.1,
            minType: '>',
            max: 2.2,
            maxType: '<=',
            items: [2.2]
        },
        {
            min: 2.2,
            minType: '>=',
            max: 5.5,
            maxType: '<',
            items: [2.2, 3.3, 4.4]
        }
    ]
    it(`should return ${JSON.stringify(r8)} when input ${JSON.stringify(arr8)}, ${JSON.stringify(mm8)}`, function() {
        let r = arrGroupByMaxmin(arr8, mm8)
        let rr = r8
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr9 = [
        {
            name: 'a',
            value: 1.1,
        },
        {
            name: 'b',
            value: 2.2,
        },
        {
            name: 'c',
            value: 3.3,
        },
        {
            name: 'd',
            value: 4.4,
        },
        {
            name: 'e',
            value: 5.5,
        },
        {
            name: 'f',
            value: 6.6,
        },
    ]
    let mm9 = [
        {
            min: 0,
            minType: '>=',
            max: 5,
            maxType: '<',
        },
        {
            min: 5,
            minType: '>=',
            max: 10,
            maxType: '<',
        },
    ]
    // console.log(arrGroupByMaxmin(arr9, mm9))
    let r9 = [
        {
            'min': 0,
            'minType': '>=',
            'max': 5,
            'maxType': '<',
            'items': [
                {
                    'name': 'a',
                    'value': 1.1
                },
                {
                    'name': 'b',
                    'value': 2.2
                },
                {
                    'name': 'c',
                    'value': 3.3
                },
                {
                    'name': 'd',
                    'value': 4.4
                }
            ]
        },
        {
            'min': 5,
            'minType': '>=',
            'max': 10,
            'maxType': '<',
            'items': [
                {
                    'name': 'e',
                    'value': 5.5
                },
                {
                    'name': 'f',
                    'value': 6.6
                }
            ]
        }
    ]
    it(`should return ${JSON.stringify(r9)} when input ${JSON.stringify(arr9)}, ${JSON.stringify(mm9)}`, function() {
        let r = arrGroupByMaxmin(arr9, mm9)
        let rr = r9
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr10 = [
        {
            name: 'a',
            data: 1.1,
        },
        {
            name: 'b',
            data: 2.2,
        },
        {
            name: 'c',
            data: 3.3,
        },
        {
            name: 'd',
            data: 4.4,
        },
        {
            name: 'e',
            data: 5.5,
        },
        {
            name: 'f',
            data: 6.6,
        },
    ]
    let mm10 = [
        {
            min: 0,
            minType: '>=',
            max: 5,
            maxType: '<',
        },
        {
            min: 5,
            minType: '>=',
            max: 10,
            maxType: '<',
        },
    ]
    // console.log(arrGroupByMaxmin(arr10, mm10, { keyValue: 'data' }))
    let r10 = [
        {
            'min': 0,
            'minType': '>=',
            'max': 5,
            'maxType': '<',
            'items': [
                {
                    'name': 'a',
                    'data': 1.1
                },
                {
                    'name': 'b',
                    'data': 2.2
                },
                {
                    'name': 'c',
                    'data': 3.3
                },
                {
                    'name': 'd',
                    'data': 4.4
                }
            ]
        },
        {
            'min': 5,
            'minType': '>=',
            'max': 10,
            'maxType': '<',
            'items': [
                {
                    'name': 'e',
                    'data': 5.5
                },
                {
                    'name': 'f',
                    'data': 6.6
                }
            ]
        }
    ]
    it(`should return ${JSON.stringify(r10)} when input ${JSON.stringify(arr10)}, ${JSON.stringify(mm10)}`, function() {
        let r = arrGroupByMaxmin(arr10, mm10, { keyValue: 'data' })
        let rr = r10
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, ''`, function() {
        let r = arrGroupByMaxmin(arr1, '')
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, []`, function() {
        let r = arrGroupByMaxmin(arr1, [])
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, {}`, function() {
        let r = arrGroupByMaxmin(arr1, {})
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, null`, function() {
        let r = arrGroupByMaxmin(arr1, null)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, undefined`, function() {
        let r = arrGroupByMaxmin(arr1, undefined)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ''`, function() {
        let r = arrGroupByMaxmin('')
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input []`, function() {
        let r = arrGroupByMaxmin([])
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input {}`, function() {
        let r = arrGroupByMaxmin({})
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input null`, function() {
        let r = arrGroupByMaxmin(null)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input undefined`, function() {
        let r = arrGroupByMaxmin(undefined)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input NaN`, function() {
        let r = arrGroupByMaxmin(NaN)
        assert.strict.deepStrictEqual(r, [])
    })

})


describe(`arrGroupByMaxmin 先檢maxmins(第923項③)`, function() {

    //spec(JSDoc maxmins): 上下限無效即throw(訊息不帶值), 且不論arr內容, 先於arr之檢查(arr為[]、非陣列亦拋)
    let arrs = [
        ['[]', []],
        ['null', null],
        ['undefined', undefined],
        ['string', 'abc'],
        ['number', 123],
        ['object', { value: 1 }],
        ['[null]', [null]],
        ['valid', [1.1, 2.2]],
    ]

    for (let [label, arr] of arrs) {
        it(`should throw for invalid limits of maxmins when arr is ${label}`, function() {
            assert.throws(() => arrGroupByMaxmin(arr, [{ min: 0 }]), { message: 'invalid maxmins[0].max: must be a valid number' })
            assert.throws(() => arrGroupByMaxmin(arr, [{ min: 0, max: 2 }, { min: 'x', max: 5 }]), { message: 'invalid maxmins[1].min: must be a valid number' })
            assert.throws(() => arrGroupByMaxmin(arr, [{ rmin: 0, rmax: Infinity }], { keyMin: 'rmin', keyMax: 'rmax' }), { message: 'invalid maxmins[0].rmax: must be a valid number' })
        })
    }

    //spec(JSDoc arr、maxmins): 對照, maxmins有效時arr為[]或非陣列回傳[](不拋); maxmins非陣列或[]時不論arr回傳[]
    it(`should return [] (not throw) for an empty or non-array arr when maxmins is valid, and for any arr when maxmins is not an array or empty`, function() {
        for (let [label, arr] of arrs.slice(0, 5)) {
            assert.strict.deepStrictEqual(arrGroupByMaxmin(arr, [{ min: 0, max: 2 }]), [], label)
        }
        for (let [label, arr] of arrs) {
            assert.strict.deepStrictEqual(arrGroupByMaxmin(arr, []), [], label)
            assert.strict.deepStrictEqual(arrGroupByMaxmin(arr, null), [], label)
        }
    })

    //dspec V20(訊息不回顯值; 排程第920項c輪, ws920b需裁示6): 讀上下限時存取器拋錯同無效, 改拋固定訊息, 不外拋原錯誤
    it(`should throw the fixed message (not the original error) when reading a limit of maxmins throws`, function() {
        let secret = () => {
            throw new Error('SECRET-limit-7c1e')
        }
        let boxMax = Object.defineProperty({ min: 0 }, 'max', { get: secret, enumerable: true })
        let boxMin = Object.defineProperty({ max: 2 }, 'min', { get: secret, enumerable: true })
        let revoked = Proxy.revocable({ min: 0, max: 2 }, {})
        revoked.revoke()
        let cases = [
            [[boxMax], 'invalid maxmins[0].max: must be a valid number'],
            [[{ min: 0, max: 1 }, boxMin], 'invalid maxmins[1].min: must be a valid number'],
            [[revoked.proxy], 'invalid maxmins[0].max: must be a valid number'],
        ]
        for (let [mms, message] of cases) {
            for (let arr of [[1.1], []]) {
                assert.throws(() => arrGroupByMaxmin(arr, mms), (err) => err.constructor === Error && err.message === message)
            }
        }
    })

})
