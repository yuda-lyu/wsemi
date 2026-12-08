import assert from 'assert'
import arrLookupByMaxmin from '../src/arrLookupByMaxmin.mjs'


describe(`arrLookupByMaxmin`, function() {

    let arr1 = [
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
    // console.log(arrLookupByMaxmin(arr1, mm1))
    let r1 = [
        {
            'name': 'a',
            'value': 1.1,
            'items': [
                {
                    'min': 0,
                    'max': 2
                }
            ]
        },
        {
            'name': 'b',
            'value': 2.2,
            'items': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'c',
            'value': 3.3,
            'items': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'd',
            'value': 4.4,
            'items': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'e',
            'value': 5.5
        },
        {
            'name': 'f',
            'value': 6.6
        }
    ]
    it(`should return ${JSON.stringify(r1)} when input ${JSON.stringify(arr1)}, ${JSON.stringify(mm1)}`, function() {
        let r = arrLookupByMaxmin(arr1, mm1)
        let rr = r1
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr2 = [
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
    let mm2 = [
        {
            rmin: 0,
            rmax: 2,
        },
        {
            rmin: 2,
            rmax: 5,
        },
    ]
    // console.log(arrLookupByMaxmin(arr2, mm2, { keyMin: 'rmin', keyMax: 'rmax' }))
    let r2 = [
        {
            'name': 'a',
            'value': 1.1,
            'items': [
                {
                    'rmin': 0,
                    'rmax': 2
                }
            ]
        },
        {
            'name': 'b',
            'value': 2.2,
            'items': [
                {
                    'rmin': 2,
                    'rmax': 5
                }
            ]
        },
        {
            'name': 'c',
            'value': 3.3,
            'items': [
                {
                    'rmin': 2,
                    'rmax': 5
                }
            ]
        },
        {
            'name': 'd',
            'value': 4.4,
            'items': [
                {
                    'rmin': 2,
                    'rmax': 5
                }
            ]
        },
        {
            'name': 'e',
            'value': 5.5
        },
        {
            'name': 'f',
            'value': 6.6
        }
    ]
    it(`should return ${JSON.stringify(r2)} when input ${JSON.stringify(arr2)}, ${JSON.stringify(mm2)}, { keyMin: 'rmin', keyMax: 'rmax' }`, function() {
        let r = arrLookupByMaxmin(arr2, mm2, { keyMin: 'rmin', keyMax: 'rmax' })
        let rr = r2
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr3 = [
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
    let mm3 = [
        {
            min: 0,
            max: 2,
        },
        {
            min: 2,
            max: 5,
        },
    ]
    // console.log(arrLookupByMaxmin(arr3, mm3, { keyValue: 'data' }))
    let r3 = [
        {
            'name': 'a',
            'data': 1.1,
            'items': [
                {
                    'min': 0,
                    'max': 2
                }
            ]
        },
        {
            'name': 'b',
            'data': 2.2,
            'items': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'c',
            'data': 3.3,
            'items': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'd',
            'data': 4.4,
            'items': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'e',
            'data': 5.5
        },
        {
            'name': 'f',
            'data': 6.6
        }
    ]
    it(`should return ${JSON.stringify(r3)} when input ${JSON.stringify(arr3)}, ${JSON.stringify(mm3)}, { keyValue: 'data' }`, function() {
        let r = arrLookupByMaxmin(arr3, mm3, { keyValue: 'data' })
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
    // console.log(arrLookupByMaxmin(arr4, mm4, { keyItems: 'res' }))
    let r4 = [
        {
            'name': 'a',
            'value': 1.1,
            'res': [
                {
                    'min': 0,
                    'max': 2
                }
            ]
        },
        {
            'name': 'b',
            'value': 2.2,
            'res': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'c',
            'value': 3.3,
            'res': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'd',
            'value': 4.4,
            'res': [
                {
                    'min': 2,
                    'max': 5
                }
            ]
        },
        {
            'name': 'e',
            'value': 5.5
        },
        {
            'name': 'f',
            'value': 6.6
        }
    ]
    it(`should return ${JSON.stringify(r4)} when input ${JSON.stringify(arr4)}, ${JSON.stringify(mm4)}, { keyItems: 'res' }`, function() {
        let r = arrLookupByMaxmin(arr4, mm4, { keyItems: 'res' })
        let rr = r4
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr5 = [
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
    let mm5 = [
        {
            name: 'x1',
            min: 0,
            max: 2,
        },
        {
            name: 'x2',
            min: 2,
            max: 5,
        },
    ]
    console.log(arrLookupByMaxmin(arr5, mm5, {
        keyItems: 'res',
        beforeAddResult: (m) => {
            return m.name
        }
    }))
    let r5 = [
        {
            'name': 'a',
            'value': 1.1,
            'res': [
                'x1'
            ]
        },
        {
            'name': 'b',
            'value': 2.2,
            'res': [
                'x2'
            ]
        },
        {
            'name': 'c',
            'value': 3.3,
            'res': [
                'x2'
            ]
        },
        {
            'name': 'd',
            'value': 4.4,
            'res': [
                'x2'
            ]
        },
        {
            'name': 'e',
            'value': 5.5
        },
        {
            'name': 'f',
            'value': 6.6
        }
    ]
    it(`should return ${JSON.stringify(r5)} when input ${JSON.stringify(arr5)}, ${JSON.stringify(mm5)}, { keyItems: 'res', beforeAddResult: (m) => { return m.name } }`, function() {
        let r = arrLookupByMaxmin(arr5, mm5, {
            keyItems: 'res',
            beforeAddResult: (m) => {
                return m.name
            }
        })
        let rr = r5
        assert.strict.deepStrictEqual(r, rr)
    })

    let arr6 = [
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
    let mm6 = [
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
    // console.log(arrLookupByMaxmin(arr6, mm6))
    let r6 = [
        {
            'name': 'a',
            'value': 1.1
        },
        {
            'name': 'b',
            'value': 2.2,
            'items': [
                {
                    'min': 1.1,
                    'minType': '>',
                    'max': 2.2,
                    'maxType': '<='
                },
                {
                    'min': 2.2,
                    'minType': '>=',
                    'max': 5.5,
                    'maxType': '<'
                }
            ]
        },
        {
            'name': 'c',
            'value': 3.3,
            'items': [
                {
                    'min': 2.2,
                    'minType': '>=',
                    'max': 5.5,
                    'maxType': '<'
                }
            ]
        },
        {
            'name': 'd',
            'value': 4.4,
            'items': [
                {
                    'min': 2.2,
                    'minType': '>=',
                    'max': 5.5,
                    'maxType': '<'
                }
            ]
        },
        {
            'name': 'e',
            'value': 5.5
        },
        {
            'name': 'f',
            'value': 6.6
        }
    ]
    it(`should return ${JSON.stringify(r6)} when input ${JSON.stringify(arr6)}, ${JSON.stringify(mm6)}`, function() {
        let r = arrLookupByMaxmin(arr6, mm6)
        let rr = r6
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, ''`, function() {
        let r = arrLookupByMaxmin(arr1, '')
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, []`, function() {
        let r = arrLookupByMaxmin(arr1, [])
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, {}`, function() {
        let r = arrLookupByMaxmin(arr1, {})
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, null`, function() {
        let r = arrLookupByMaxmin(arr1, null)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ${JSON.stringify(arr1)}, undefined`, function() {
        let r = arrLookupByMaxmin(arr1, undefined)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input ''`, function() {
        let r = arrLookupByMaxmin('')
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input []`, function() {
        let r = arrLookupByMaxmin([])
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input {}`, function() {
        let r = arrLookupByMaxmin({})
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input null`, function() {
        let r = arrLookupByMaxmin(null)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input undefined`, function() {
        let r = arrLookupByMaxmin(undefined)
        assert.strict.deepStrictEqual(r, [])
    })

    it(`should return [] when input NaN`, function() {
        let r = arrLookupByMaxmin(NaN)
        assert.strict.deepStrictEqual(r, [])
    })

})


describe(`arrLookupByMaxmin 先檢maxmins(第923項③)`, function() {

    //spec(JSDoc maxmins): 上下限無效即throw(訊息不帶值), 且不論arr內容, 先於arr之檢查(arr為[]、非陣列亦拋)
    let arrs = [
        ['[]', []],
        ['null', null],
        ['undefined', undefined],
        ['string', 'abc'],
        ['number', 123],
        ['object', { value: 1 }],
        ['[null]', [null]],
        ['valid', [{ value: 1.1 }, { value: 2.2 }]],
    ]

    for (let [label, arr] of arrs) {
        it(`should throw for invalid limits of maxmins when arr is ${label}`, function() {
            assert.throws(() => arrLookupByMaxmin(arr, [{ min: 0 }]), { message: 'invalid maxmins[0].max: must be a valid number' })
            assert.throws(() => arrLookupByMaxmin(arr, [{ min: 0, max: 2 }, { min: 'x', max: 5 }]), { message: 'invalid maxmins[1].min: must be a valid number' })
            assert.throws(() => arrLookupByMaxmin(arr, [{ rmin: 0, rmax: Infinity }], { keyMin: 'rmin', keyMax: 'rmax' }), { message: 'invalid maxmins[0].rmax: must be a valid number' })
        })
    }

    //spec(JSDoc arr、maxmins): 對照, maxmins有效時arr為[]或非陣列回傳[](不拋); maxmins非陣列或[]時不論arr回傳[]
    it(`should return [] (not throw) for an empty or non-array arr when maxmins is valid, and for any arr when maxmins is not an array or empty`, function() {
        for (let [label, arr] of arrs.slice(0, 5)) {
            assert.strict.deepStrictEqual(arrLookupByMaxmin(arr, [{ min: 0, max: 2 }]), [], label)
        }
        for (let [label, arr] of arrs) {
            assert.strict.deepStrictEqual(arrLookupByMaxmin(arr, []), [], label)
            assert.strict.deepStrictEqual(arrLookupByMaxmin(arr, null), [], label)
        }
    })

    //dspec V20(訊息不回顯值; 排程第920項c輪, ws920b需裁示6): 讀上下限時存取器拋錯同無效, 改拋固定訊息, 不外拋原錯誤
    it(`should throw the fixed message (not the original error) when reading a limit of maxmins throws`, function() {
        let secret = () => {
            throw new Error('SECRET-limit-7c1e')
        }
        let boxMax = Object.defineProperty({ min: 0 }, 'max', { get: secret, enumerable: true })
        let boxRmin = Object.defineProperty({ rmax: 2 }, 'rmin', { get: secret, enumerable: true })
        let revoked = Proxy.revocable({ min: 0, max: 2 }, {})
        revoked.revoke()
        let cases = [
            [[boxMax], {}, 'invalid maxmins[0].max: must be a valid number'],
            [[{ rmin: 0, rmax: 1 }, boxRmin], { keyMin: 'rmin', keyMax: 'rmax' }, 'invalid maxmins[1].rmin: must be a valid number'],
            [[revoked.proxy], {}, 'invalid maxmins[0].max: must be a valid number'],
        ]
        for (let [mms, opt, message] of cases) {
            for (let arr of [[1.1], []]) {
                assert.throws(() => arrLookupByMaxmin(arr, mms, opt), (err) => err.constructor === Error && err.message === message)
            }
        }
    })

})
