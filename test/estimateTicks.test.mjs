import assert from 'assert'
import estimateTicks from '../src/estimateTicks.mjs'
import getOptReader from '../src/getOptReader.mjs'
import ticksRef from './tools/ticksRef.mjs'
import { cases, digest, SKIP, DIGESTS } from './tools/ticksSame.mjs'
import { revoked, boom } from './tools/hostileValues.mjs'


describe(`estimateTicks`, function() {

    //第1627項: opt.inRange(R-TICKS-01) 間距只取1、2、5×10^k, 全部刻度在[rmin, rmax], 個數不超過testTickNums最大值之間距中取個數最多者(同數取間距小者)
    describe(`opt.inRange(R-TICKS-01)`, function() {

        //rnd, 固定種子之亂數(mulberry32)
        let mkRnd = (seed) => () => {
            seed = (seed + 0x6D2B79F5) | 0
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }

        it(`gives ticks inside [rmin, rmax] with a spacing of 1, 2 or 5 times a power of ten; without inRange the first and the last tick fall outside`, function() {
            let run = (a, b, o) => {
                let r = estimateTicks(a, b, { inRange: true, ...o })
                assert.strict.deepStrictEqual(Object.keys(r), ['tickNum', 'tickInterval', 'tickPositions', 'tickDig'])
                return [r.tickNum, r.tickInterval, r.tickPositions, r.tickDig]
            }
            assert.strict.deepStrictEqual(run(-4.66, -3.11), [3, 0.5, [-4.5, -4, -3.5], 1])
            assert.strict.deepStrictEqual(estimateTicks(-4.66, -3.11).tickPositions, [-4.7, -3.9, -3.1]) //對照
            assert.strict.deepStrictEqual(run(0, 99), [5, 20, [0, 20, 40, 60, 80], 0])
            assert.strict.deepStrictEqual(run(0.89, 0.9), [3, 0.005, [0.89, 0.895, 0.9], 3])
            assert.strict.deepStrictEqual(run(-1, 1), [5, 0.5, [-1, -0.5, 0, 0.5, 1], 1])
            assert.strict.deepStrictEqual(run('0', ' 1 '), [3, 0.5, [0, 0.5, 1], 1]) //數字字串; 間距0.2者6個, 超過預設上限5
            assert.strict.deepStrictEqual(run(1e-9, 3e-9), [5, 5e-10, [1e-9, 1.5e-9, 2e-9, 2.5e-9, 3e-9], 10])
        })

        it(`only the maximum of testTickNums matters: the count never exceeds it and may be less than the minimum`, function() {
            let nums = (ts) => estimateTicks(0, 99, { inRange: true, testTickNums: ts }).tickPositions
            assert.strict.deepStrictEqual(nums([3]), [0, 50])
            assert.strict.deepStrictEqual(nums([10, 2]), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90])
            assert.strict.deepStrictEqual(nums(['10']), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]) //字串型數字
            assert.strict.deepStrictEqual(nums([1]), [0])
            assert.strict.deepStrictEqual(estimateTicks(3.1, 3.9, { inRange: true, testTickNums: [3] }), { tickNum: 1, tickInterval: 0.5, tickPositions: [3.5], tickDig: 1 })
            //最大值為1者可能沒有刻度: 間距2有2個、5與更大者皆無
            assert.strict.deepStrictEqual(estimateTicks(2, 4, { inRange: true, testTickNums: [1] }), { tickNum: 0, tickInterval: 5, tickPositions: [], tickDig: 0 })
        })

        it(`rmin equal to rmax gives one tick at that value, exactly`, function() {
            for (let [v, itv, dig] of [[7, 1, 0], [0.25, 0.01, 2], [-1.5, 0.1, 1], [0, 1, 0], [-0, 1, 0], [123456, 1, 0], [1e-7, 1e-7, 7], [1.5e21, 1, 0], [2.5e-10, 1e-11, 11], [5e-324, 5e-324, 324], [-1.5e-323, 5e-324, 324]]) { //末二者之末位單位小於可表示之最小正數, 取該數
                assert.strict.deepStrictEqual(estimateTicks(v, v, { inRange: true }), { tickNum: 1, tickInterval: itv, tickPositions: [v === 0 ? 0 : v], tickDig: dig }, String(v))
            }
        })

        it(`equals an independent reference (exact decimal integers, exhaustive over the spacings) for random ranges: 1e-9 to 1e9, across 0, negative, narrow, and short decimals`, function() {
            let rnd = mkRnd(1627)
            let mag = (a, b) => 10 ** (a + rnd() * (b - a))
            let sgn = () => (rnd() < 0.5 ? -1 : 1)
            let gens = {
                wide: () => [sgn() * mag(-9, 9), sgn() * mag(-9, 9)],
                cross0: () => [-mag(-9, 9), mag(-9, 9)],
                negative: () => [-mag(-9, 9), -mag(-9, 9)],
                narrow: () => {
                    let c = sgn() * mag(-9, 9)
                    return [c, c + Math.abs(c) * mag(-11, -1)]
                },
                short: () => { //端點常恰為刻度
                    let d = Math.floor(rnd() * 4)
                    let a = Number((sgn() * rnd() * 100).toFixed(d))
                    return [a, Number((a + 0.001 + rnd() * 20).toFixed(3))]
                },
            }
            let nums = [[3, 4, 5], [2], [1], [10], [3], [7, 2]]
            let n = 0
            for (let [name, gen] of Object.entries(gens)) {
                for (let i = 0; i < 1000; i++) {
                    let [a, b] = gen().sort((x, y) => x - y)
                    let ts = nums[i % nums.length]
                    let r = estimateTicks(a, b, { inRange: true, testTickNums: ts })
                    assert.strict.deepStrictEqual(r, ticksRef(a, b, Math.max(...ts)), `${name} ${a} ${b} ${ts}`)
                    //取位後之值即刻度本身, 不超出、嚴格遞增
                    r.tickPositions.forEach((v, j, vs) => {
                        assert.ok(v >= a && v <= b && (j === 0 || v > vs[j - 1]), `${name} ${a} ${b}`)
                        assert.ok(r.tickDig <= 100 && Number(v.toFixed(r.tickDig)) === v, `${name} ${a} ${b} ${v}`)
                    })
                    n++
                }
            }
            assert.strict.strictEqual(n, 5000)
        })

        it(`stays inside and increasing at the limits of double precision: the largest and the smallest numbers and ranges only a few representable values wide; ends in bounded steps`, function() {
            let buf = new DataView(new ArrayBuffer(8))
            let next = (x, k) => { //其後第k個可表示之值(只用於非0)
                buf.setFloat64(0, x)
                buf.setBigInt64(0, buf.getBigInt64(0) + BigInt(x < 0 ? -k : k))
                return buf.getFloat64(0)
            }
            let M = Number.MAX_VALUE
            let rs = [[-M, M], [0, M], [0, 5e-324], [-5e-324, 5e-324], [0, 1e-310], [1e300, 1.1e300], [1e-300, 2e-300], [0.1, next(0.1, 1)], [1e22, next(1e22, 3)], [-1e15, next(-1e15, 5)]]
            let rnd = mkRnd(5)
            for (let i = 0; i < 500; i++) {
                let a = (rnd() < 0.5 ? -1 : 1) * 10 ** (rnd() * 600 - 300)
                rs.push([a, next(a, 1 + Math.floor(rnd() * 20))].sort((x, y) => x - y))
            }
            for (let [a, b] of rs) {
                for (let nMax of [1, 2, 5]) {
                    let r = estimateTicks(a, b, { inRange: true, testTickNums: [nMax] })
                    let vs = r.tickPositions
                    assert.ok(vs.length === r.tickNum && vs.length <= nMax && vs.every((v, j) => v >= a && v <= b && (j === 0 || v > vs[j - 1])), `${a} ${b} ${JSON.stringify(r)}`)
                    assert.ok(r.tickInterval > 0 && Number.isFinite(r.tickInterval) && Number.isInteger(r.tickDig) && r.tickDig >= 0, `${a} ${b} ${JSON.stringify(r)}`)
                    assert.ok(nMax < 5 || vs.length > 0, `${a} ${b}`)
                }
            }
            assert.strict.deepStrictEqual(estimateTicks(-M, M, { inRange: true }).tickPositions, [-1e308, 0, 1e308])
            //所需之間距超出可表示之範圍: 沒有刻度, 不拋錯
            assert.strict.deepStrictEqual(estimateTicks(-M, M, { inRange: true, testTickNums: [2] }), { tickNum: 0, tickInterval: 1e308, tickPositions: [], tickDig: 0 })
        })

        it(`rmin above rmax and invalid numbers are refused with the same messages as without inRange`, function() {
            let msg = (...a) => {
                try {
                    estimateTicks(...a)
                }
                catch (err) {
                    return err.message
                }
                return ''
            }
            for (let o of [{ inRange: true }, {}]) {
                assert.strict.deepStrictEqual([msg(2, 1, o), msg('x', 1, o), msg(1, Infinity, o)], ['invalid rmin: must be <= rmax', 'invalid rmin: must be a valid number', 'invalid rmax: must be a valid number'])
            }
        })

        it(`an inRange that is not exactly true changes nothing; an unusable testTickNums falls back to [3, 4, 5]; both are told once when debug is true, without the given values`, function() {
            getOptReader.resetWarned()
            let base = estimateTicks(-4.66, -3.11)
            for (let opt of [{ inRange: false }, { inRange: undefined }, { inRange: null }, { inRange: 'true' }, { inRange: 1 }, null, undefined, ['x'], Object.create({ inRange: true })]) {
                assert.strict.deepStrictEqual(estimateTicks(-4.66, -3.11, opt), base)
            }
            let exp = estimateTicks(0, 99, { inRange: true })
            let bads = [[], [0], [3, 'SECRET-1627'], [2.5], 'abc', 5, { 0: 3, length: 1 }, [Infinity], revoked([])]
            for (let ts of bads) {
                assert.strict.deepStrictEqual(estimateTicks(0, 99, { inRange: true, testTickNums: ts }), exp)
            }
            let o = {
                inRange: true,
                get testTickNums() {
                    return boom()
                },
            }
            assert.strict.deepStrictEqual(estimateTicks(0, 99, o), exp)
            let logs = []
            let funLog = (msg) => logs.push(msg)
            estimateTicks(0, 1, { inRange: 'SECRET-1627', debug: true, funLog })
            estimateTicks(0, 1, { inRange: true, testTickNums: [3, 'SECRET-1627'], debug: true, funLog })
            estimateTicks(0, 1, { inRange: true, testTickNums: [], debug: true, funLog })
            assert.strict.deepStrictEqual(logs, [
                '[wsemi estimateTicks] invalid opt.inRange: must be a boolean, using default false',
                '[wsemi estimateTicks] invalid opt.testTickNums[1]: must be a positive integer, using default [3, 4, 5]',
            ])
            getOptReader.resetWarned()
            logs = []
            estimateTicks(0, 1, { inRange: true, testTickNums: [], debug: true, funLog }) //整個陣列不合者以整個陣列之描述告知
            assert.strict.deepStrictEqual(logs, [
                '[wsemi estimateTicks] invalid opt.testTickNums: must be a non-empty array of positive integers, using default [3, 4, 5]',
            ])
            getOptReader.resetWarned()
        })
    })

    //第1627項併查: tickDig為刻度間距與刻度位置所需之小數位數上限, 依其取位不失真亦不重複(說明原例之tickDig: 1為誤植)
    //  規則7: 刻度數量為偶數時, 首個刻度為中點減半個間距而可多需一位小數; 改前依原位數取位, 使相鄰刻度相同或間距不一
    describe(`ticks are evenly spaced(R-TICKS-01 rule 7)`, function() {

        //evenly, 以tickDig位之整數比較: 相鄰刻度之差皆為tickInterval, 且涵蓋[rmin, rmax]
        let evenly = (a, b, opt) => {
            let r = estimateTicks(a, b, opt)
            let u = (v) => Math.round(v * 10 ** r.tickDig)
            let ps = r.tickPositions
            let ok = ps.every((v, i) => Number(v.toFixed(r.tickDig)) === v && (i === 0 || u(v) - u(ps[i - 1]) === u(r.tickInterval)))
            return ok && ps.length === r.tickNum && r.tickInterval > 0 && ps[0] <= a && ps[ps.length - 1] >= b
        }

        it(`ranges that gave two equal ticks or unequal spacings before 1.9.129`, function() {
            assert.strict.deepStrictEqual(estimateTicks(4, 7), { tickNum: 3, tickInterval: 1.5, tickPositions: [4, 5.5, 7], tickDig: 1 }) //原[4, 4, 6, 7]
            assert.strict.deepStrictEqual(estimateTicks(18, 21), { tickNum: 3, tickInterval: 2, tickPositions: [17, 19, 21], tickDig: 0 }) //原[18, 19, 19, 21]
            assert.strict.deepStrictEqual(estimateTicks(-1.78, -1.5), { tickNum: 3, tickInterval: 0.2, tickPositions: [-1.8, -1.6, -1.4], tickDig: 1 }) //原[-1.8, -1.6, -1.6, -1.5]
            assert.strict.deepStrictEqual(estimateTicks(766, 966), { tickNum: 4, tickInterval: 70, tickPositions: [765, 835, 905, 975], tickDig: 0 }) //原[760, 840, 900, 980]
        })

        it(`ranges that were already evenly spaced in 1.9.128 give the same output: 1483 of 1600 ranges with a fixed seed`, function() {
            let cs = cases()
            assert.strict.deepStrictEqual([cs.length, SKIP.length, DIGESTS.length], [1600, 117, 16])
            assert.strict.deepStrictEqual(digest(estimateTicks, cs, SKIP), DIGESTS)
        })

        it(`every pair of integers from 0 to 60 and of one-decimal numbers from 0 to 6`, function() {
            let bad = []
            for (let i = 0; i <= 60; i++) {
                for (let j = i + 1; j <= 60; j++) {
                    for (let k of [1, 10]) {
                        if (!evenly(i / k, j / k)) {
                            bad.push([i / k, j / k])
                        }
                    }
                }
            }
            assert.strict.deepStrictEqual(bad, [])
        })

        it(`a testTickNums that is not a non-empty array of integers of at least 2 falls back to [3, 4, 5], and is told once when debug is true`, function() {
            //原: [0]得0個刻度, [2.5]得3個刻度而tickNum為2.5, [1]與[3, 'x']拋原生錯誤, [Infinity]不返回
            let exp = estimateTicks(0.3, 9.7)
            for (let ts of [[0], [1], [-1], [2.5], [NaN], [Infinity], [3, 'x'], [4, 0], [null, 4], [4, , 5], [], 'abc', 4, new Set([4]), {}]) { // eslint-disable-line no-sparse-arrays
                assert.strict.deepStrictEqual(estimateTicks(0.3, 9.7, { testTickNums: ts }), exp)
            }
            assert.strict.deepStrictEqual(estimateTicks(0.3, 9.7, Object.create({ testTickNums: [4] })), exp) //只讀自有鍵
            let msgs = []
            let funLog = (msg) => msgs.push(msg)
            getOptReader.resetWarned()
            estimateTicks(0, 1, { testTickNums: [3, 1], debug: true, funLog })
            estimateTicks(0, 1, { testTickNums: [], debug: true, funLog })
            assert.strict.deepStrictEqual(msgs, ['[wsemi estimateTicks] invalid opt.testTickNums[1]: must be an integer of at least 2, using default [3, 4, 5]'])
            getOptReader.resetWarned()
        })

        it(`a usable testTickNums gives the same output as 1.9.128, number strings included`, function() {
            assert.strict.deepStrictEqual(estimateTicks(0.3, 9.7, { testTickNums: [4] }), { tickNum: 4, tickInterval: 3.3, tickPositions: [0.1, 3.4, 6.7, 10], tickDig: 1 })
            assert.strict.deepStrictEqual(estimateTicks(0.3, 9.7, { testTickNums: [2] }), { tickNum: 2, tickInterval: 10, tickPositions: [0, 10], tickDig: 0 })
            assert.strict.deepStrictEqual(estimateTicks(0.3, 9.7, { testTickNums: ['4', 5] }), { tickNum: 5, tickInterval: 2.5, tickPositions: [0, 2.5, 5, 7.5, 10], tickDig: 1 })
            assert.strict.deepStrictEqual(estimateTicks(0.3, 9.7, { testTickNums: ['3'] }), { tickNum: '3', tickInterval: 5, tickPositions: [0, 5, 10], tickDig: 0 })
        })

        it(`numbers too large to get ticks throw the fixed message naming the argument, and opt.inRange handles them`, function() {
            let M = Number.MAX_VALUE
            let bad = (a, b, name) => assert.strict.throws(() => estimateTicks(a, b), { message: `invalid ${name}: must be a normalizable number` })
            //改前: 選不出刻度時拋原生錯誤Cannot read properties of undefined
            bad(2.7e24, 2.7e24 * 1.37, 'rmax')
            bad(-2.7e24 * 1.37, -2.7e24, 'rmin')
            //改前: 外側刻度為Infinity或-Infinity
            bad(M, M, 'rmax')
            bad(-M, -M, 'rmin')
            //絕對值超出約1e120, 無法正規化: 指出是哪一個引數
            bad(1e200, 2e200, 'rmin')
            bad(0, 2e200, 'rmax')
            bad(-2e200, 0, 'rmin')
            assert.strict.deepStrictEqual(estimateTicks(1e308, 1e308).tickPositions, [9e307, 1e308, 1.1e308]) //對照: 未溢位者不變
            for (let [a, b] of [[2.7e24, 2.7e24 * 1.37], [M, M], [-M, -M], [1e200, 2e200], [-M, M]]) {
                let r = estimateTicks(a, b, { inRange: true })
                assert.strict.deepStrictEqual([r.tickNum > 0, r.tickPositions.every((v) => v >= a && v <= b)], [true, true])
            }
        })

        it(`testTickNums with only even counts: the count is kept, with one more digit when it is needed`, function() {
            assert.strict.deepStrictEqual(estimateTicks(3, 17, { testTickNums: [4] }), { tickNum: 4, tickInterval: 5, tickPositions: [2.5, 7.5, 12.5, 17.5], tickDig: 1 }) //原[1, 6, 11, 17]
            assert.strict.deepStrictEqual(estimateTicks(0, 1, { testTickNums: [4] }), { tickNum: 4, tickInterval: 0.4, tickPositions: [0, 0.4, 0.8, 1.2], tickDig: 1 }) //對照: 原已等距者不變
            let bad = []
            for (let n of [2, 4, 6]) {
                for (let i = 0; i <= 20; i++) {
                    for (let j = i + 1; j <= 20; j++) {
                        if (!evenly(i, j, { testTickNums: [n] }) || estimateTicks(i, j, { testTickNums: [n] }).tickNum !== n) {
                            bad.push([n, i, j])
                        }
                    }
                }
            }
            assert.strict.deepStrictEqual(bad, [])
        })
    })

    it(`tickDig is enough digits for the spacing and every tick: writing them with that many digits neither changes a value nor makes two ticks equal`, function() {
        assert.strict.deepStrictEqual(estimateTicks(0.89, 0.9), { tickNum: 3, tickInterval: 0.01, tickPositions: [0.88, 0.89, 0.9], tickDig: 2 })
        let vs = [0.89, 0.9, 1, 1.37, 7.77, 42.5, 99, 100, 1234.5, 98765]
        for (let a of vs) {
            for (let b of vs.filter((v) => v > a)) {
                for (let r of [estimateTicks(a, b), estimateTicks(a, b, { inRange: true })]) {
                    let txt = r.tickPositions.map((v) => v.toFixed(r.tickDig))
                    assert.strict.deepStrictEqual([new Set(txt).size, Number(r.tickInterval.toFixed(r.tickDig)), txt.map(Number)], [r.tickNum, r.tickInterval, r.tickPositions], `${a} ${b}`)
                }
            }
        }
    })

    it(`should return { tickNum: 3, tickInterval: 0.8, tickPositions: [ -4.7, -3.9, -3.1 ], tickDig: 1 } when input -4.66, -3.11`, function() {
        let r = estimateTicks(-4.66, -3.11)
        let rr = { tickNum: 3, tickInterval: 0.8, tickPositions: [-4.7, -3.9, -3.1], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.5, tickPositions: [ 0, 0.5, 1 ], tickDig: 1 } when input 0, 0.9`, function() {
        let r = estimateTicks(0, 0.9)
        let rr = { tickNum: 3, tickInterval: 0.5, tickPositions: [0, 0.5, 1], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.5, tickPositions: [ 0, 0.5, 1 ], tickDig: 1 } when input 0, 1`, function() {
        let r = estimateTicks(0, 1)
        let rr = { tickNum: 3, tickInterval: 0.5, tickPositions: [0, 0.5, 1], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 } when input 0, 99`, function() {
        let r = estimateTicks(0, 99)
        let rr = { tickNum: 3, tickInterval: 50, tickPositions: [0, 50, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 } when input 0, 100`, function() {
        let r = estimateTicks(0, 100)
        let rr = { tickNum: 3, tickInterval: 50, tickPositions: [0, 50, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.4, tickPositions: [ 0.1, 0.5, 0.9 ], tickDig: 1 } when input 0.1, 0.9`, function() {
        let r = estimateTicks(0.1, 0.9)
        let rr = { tickNum: 3, tickInterval: 0.4, tickPositions: [0.1, 0.5, 0.9], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.5, tickPositions: [ 0, 0.5, 1 ], tickDig: 1 } when input 0.1, 1`, function() {
        let r = estimateTicks(0.1, 1)
        let rr = { tickNum: 3, tickInterval: 0.5, tickPositions: [0, 0.5, 1], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 } when input 0.1, 99`, function() {
        let r = estimateTicks(0.1, 99)
        let rr = { tickNum: 3, tickInterval: 50, tickPositions: [0, 50, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 } when input 0.1, 100`, function() {
        let r = estimateTicks(0.1, 100)
        let rr = { tickNum: 3, tickInterval: 50, tickPositions: [0, 50, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 4, tickInterval: 34, tickPositions: [ 0, 34, 68, 102 ], tickDig: 0 } when input 0.1, 100.1`, function() {
        let r = estimateTicks(0.1, 100.1)
        let rr = { tickNum: 4, tickInterval: 34, tickPositions: [0, 34, 68, 102], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.01, tickPositions: [ 0.88, 0.89, 0.9 ], tickDig: 2 } when input 0.89, 0.9`, function() {
        let r = estimateTicks(0.89, 0.9)
        let rr = { tickNum: 3, tickInterval: 0.01, tickPositions: [0.88, 0.89, 0.9], tickDig: 2 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.1, tickPositions: [ 0.8, 0.9, 1 ], tickDig: 1 } when input 0.89, 1`, function() {
        let r = estimateTicks(0.89, 1)
        let rr = { tickNum: 3, tickInterval: 0.1, tickPositions: [0.8, 0.9, 1], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 } when input 0.89, 99`, function() {
        let r = estimateTicks(0.89, 99)
        let rr = { tickNum: 3, tickInterval: 50, tickPositions: [0, 50, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 } when input 0.89, 100`, function() {
        let r = estimateTicks(0.89, 100)
        let rr = { tickNum: 3, tickInterval: 50, tickPositions: [0, 50, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 4, tickInterval: 34, tickPositions: [ 0, 34, 68, 102 ], tickDig: 0 } when input 0.89, 100.89`, function() {
        let r = estimateTicks(0.89, 100.89)
        let rr = { tickNum: 4, tickInterval: 34, tickPositions: [0, 34, 68, 102], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 25, tickPositions: [ 50, 75, 100 ], tickDig: 0 } when input 50.89, 99`, function() {
        let r = estimateTicks(50.89, 99)
        let rr = { tickNum: 3, tickInterval: 25, tickPositions: [50, 75, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 25, tickPositions: [ 50, 75, 100 ], tickDig: 0 } when input 50.89, 100`, function() {
        let r = estimateTicks(50.89, 100)
        let rr = { tickNum: 3, tickInterval: 25, tickPositions: [50, 75, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 4, tickInterval: 3, tickPositions: [ 90, 93, 96, 99 ], tickDig: 0 } when input 90.89, 99`, function() {
        let r = estimateTicks(90.89, 99)
        let rr = { tickNum: 4, tickInterval: 3, tickPositions: [90, 93, 96, 99], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 5, tickPositions: [ 90, 95, 100 ], tickDig: 0 } when input 90.89, 100`, function() {
        let r = estimateTicks(90.89, 100)
        let rr = { tickNum: 3, tickInterval: 5, tickPositions: [90, 95, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 1, tickPositions: [ 98, 99, 100 ], tickDig: 0 } when input 98.9, 99`, function() {
        let r = estimateTicks(98.9, 99)
        let rr = { tickNum: 3, tickInterval: 1, tickPositions: [98, 99, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 1, tickPositions: [ 98, 99, 100 ], tickDig: 0 } when input 98.9, 100`, function() {
        let r = estimateTicks(98.9, 100)
        let rr = { tickNum: 3, tickInterval: 1, tickPositions: [98, 99, 100], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 1, tickPositions: [ -1, 0, 1 ], tickDig: 0 } when input 0, 0`, function() {
        let r = estimateTicks(0, 0)
        let rr = { tickNum: 3, tickInterval: 1, tickPositions: [-1, 0, 1], tickDig: 0 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.1, tickPositions: [ 0.9, 1, 1.1 ], tickDig: 1 } when input 1, 1`, function() {
        let r = estimateTicks(1, 1)
        let rr = { tickNum: 3, tickInterval: 0.1, tickPositions: [0.9, 1, 1.1], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { tickNum: 3, tickInterval: 0.1, tickPositions: [ -1.1, -1, -0.9 ], tickDig: 1 } when input -1, -1`, function() {
        let r = estimateTicks(-1, -1)
        let rr = { tickNum: 3, tickInterval: 0.1, tickPositions: [-1.1, -1, -0.9], tickDig: 1 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be <= rmax' when input 1, -1`, function() {
        let r = ''
        try {
            r = estimateTicks(1, -1)
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be <= rmax'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input ''`, function() {
        let r = ''
        try {
            r = estimateTicks('')
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input false`, function() {
        let r = ''
        try {
            r = estimateTicks(false)
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input []`, function() {
        let r = ''
        try {
            r = estimateTicks([])
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input {}`, function() {
        let r = ''
        try {
            r = estimateTicks({})
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input null`, function() {
        let r = ''
        try {
            r = estimateTicks(null)
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input undefined`, function() {
        let r = ''
        try {
            r = estimateTicks(undefined)
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'invalid rmin: must be a valid number' when input NaN`, function() {
        let r = ''
        try {
            r = estimateTicks(NaN)
        }
        catch (err) {
            r = err.message
        }
        let rr = 'invalid rmin: must be a valid number'
        assert.strict.deepStrictEqual(r, rr)
    })

})
