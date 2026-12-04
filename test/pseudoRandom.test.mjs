import assert from 'assert'
import pseudoRandom from '../src/pseudoRandom.mjs'
import pseudoRandomRange from '../src/pseudoRandomRange.mjs'
import pseudoRandomsRange from '../src/pseudoRandomsRange.mjs'
import pseudoRandomIntRange from '../src/pseudoRandomIntRange.mjs'
import pseudoRandomIntsRange from '../src/pseudoRandomIntsRange.mjs'
import pseudoRandomIntsNdpRange from '../src/pseudoRandomIntsNdpRange.mjs'
import str2hint from '../src/str2hint.mjs'
import { mtRef, mtRefByArray } from './tools/mt19937Ref.mjs'
import { MT5489_FIRST10, refReals } from './tools/randOracle.mjs'
import { statsOf, chiSquare100 } from './tools/randStats.mjs'


//取產生函數之前n個值
let take = (f, n) => {
    let rs = []
    for (let i = 0; i < n; i++) {
        rs.push(f())
    }
    return rs
}


describe(`pseudoRandom`, function() {

    //因平行化測試故呼叫順序不同, 導致連續相依性測試會無法一致, 故seed=start1(1)須手動測試

    //JSDoc: MT19937(init_genrand + genrand_real2), 數字種子取seed>>>0, 字串種子取str2hint
    for (let seed of [123, 12.3, 'abc', 'def', 'BH01S123', 'BH-01:S-123']) {
        it(`should return the first MT19937 reference value for seed ${JSON.stringify(seed)}`, function() {
            assert.strict.deepStrictEqual(pseudoRandom(seed), refReals(seed, 1)[0])
        })
    }

    it(`should return the same value as the first value of its generator`, function() {
        for (let seed of [0, 1, 5489, 'abc']) {
            assert.strict.deepStrictEqual(pseudoRandom(seed), pseudoRandom(seed, true)(), `seed=${seed}`)
        }
    })

    describe(`參考實作之驗證(oracle先以公開參考值驗, 再用於對拍)`, function() {

        it(`reference init_genrand(5489) should give the published first 10 outputs and the 10000th output 4123659995 (ISO C++ required value of mt19937)`, function() {
            let g = mtRef(5489)
            let rs = []
            let v = 0
            for (let i = 1; i <= 10000; i++) {
                v = g.int32()
                if (i <= 10) {
                    rs.push(v)
                }
            }
            assert.strict.deepStrictEqual(rs, MT5489_FIRST10)
            assert.strict.deepStrictEqual(v, 4123659995)
        })

        it(`reference init_by_array({0x123,0x234,0x345,0x456}) should give the published mt19937ar.out values`, function() {
            let g = mtRefByArray([0x123, 0x234, 0x345, 0x456])
            let rs = take(g.int32, 10)
            assert.strict.deepStrictEqual(rs, [1067595299, 955945823, 477289528, 4107218783, 4228976476, 3344332714, 3355579695, 227628506, 810200273, 2591290167])
        })

    })

    describe(`MT19937之輸出(Gitea #287: 扭轉須與MATRIX_A互斥或)`, function() {

        it(`should give the published first 10 outputs of init_genrand(5489) as uint32 / 2^32`, function() {
            let f = pseudoRandom(5489, true)
            assert.strict.deepStrictEqual(take(f, 10).map((u) => u * 4294967296), MT5489_FIRST10)
        })

        it(`should give 4123659995 as the 10000th output for seed 5489`, function() {
            let f = pseudoRandom(5489, true)
            let u = 0
            for (let i = 0; i < 10000; i++) {
                u = f()
            }
            assert.strict.deepStrictEqual(u * 4294967296, 4123659995)
        })

        it(`should give the published first 10 outputs of seed 1 (std::mt19937(1))`, function() {
            let f = pseudoRandom(1, true)
            assert.strict.deepStrictEqual(take(f, 10).map((u) => u * 4294967296), [1791095845, 4282876139, 3093770124, 4005303368, 491263, 550290313, 1298508491, 4290846341, 630311759, 1013994432])
        })

        //2000個值跨4次扭轉(每次624個)
        for (let seed of [0, 1, 2, 7, 12, 123, 2024, 5489, 65535, 123456789, 19650218, 2147483647, 2147483648, 4294967295]) {
            it(`should be bitwise equal to the independent BigInt reference for 2000 outputs, seed ${seed}`, function() {
                let g = mtRef(seed)
                assert.strict.deepStrictEqual(take(pseudoRandom(seed, true), 2000), take(g.real2, 2000))
            })
        }

        for (let seed of ['abc', 'x', 'seed-9', 'start', 'BH-01:S-123']) {
            it(`should be bitwise equal to the independent reference for 1500 outputs of string seed ${JSON.stringify(seed)}`, function() {
                assert.strict.deepStrictEqual(take(pseudoRandom(seed, true), 1500), refReals(seed, 1500))
            })
        }

        //Gitea #294: 修前(扭轉缺MATRIX_A)對任何種子約自第12050個起進入週期7264, 前624或前1萬個看不出; MT19937之週期為2^19937-1
        let nLong = 100000
        for (let seed of [1, 123, 2024, 1733300000000]) {
            it(`should not fall into a short cycle: ${nLong} outputs of seed ${seed} are (almost) all distinct`, function() {
                //32位元之輸出10萬個之生日碰撞期望約1.2個, 容許100個
                let n = new Set(take(pseudoRandom(seed, true), nLong)).size
                assert.ok(n > nLong - 100, `distinct ${n}`)
            })
        }

        it(`negative control: the former twist without MATRIX_A repeats with period 7264 and has few distinct values`, function() {
            let xs = take(mtRef(123, { withoutMatrixA: true }).real2, 40000)
            assert.ok(new Set(xs).size < 20000, `distinct ${new Set(xs).size}`)
            for (let i = 20000; i < xs.length - 7264; i++) {
                assert.ok(xs[i] === xs[i + 7264], `i=${i}`)
            }
        })

        it(`should stay within [0, 1) with 32-bit resolution`, function() {
            for (let u of take(pseudoRandom(1, true), 5000)) {
                assert.ok(u >= 0 && u < 1 && Number.isInteger(u * 4294967296), String(u))
            }
        })

    })

    describe(`逐值產生器(returnFun)`, function() {

        it(`should give independent generators: interleaved calls of other generators do not change the sequence, same seed same sequence`, function() {
            let rr = take(pseudoRandom('abc', true), 1500)
            let a = pseudoRandom('abc', true)
            let b = pseudoRandom(7, true)
            let c = pseudoRandom('abc', true)
            let ra = []
            let rc = []
            for (let i = 0; i < 1500; i++) {
                ra.push(a())
                b()
                pseudoRandom() //預設種子之呼叫亦不影響已建立之產生器
                rc.push(c())
            }
            assert.strict.deepStrictEqual(ra, rr)
            assert.strict.deepStrictEqual(rc, rr)
        })

        it(`should keep the prefix when more values are taken (value by value, 0 to 4294967295 seeds)`, function() {
            for (let seed of [0, 4294967295]) {
                let short = take(pseudoRandom(seed, true), 10)
                let long = take(pseudoRandom(seed, true), 1300)
                assert.strict.deepStrictEqual(long.slice(0, 10), short)
            }
        })

        it(`should start 'start1' at seed 1 and increase by one per call (omitted, undefined and 'start1' alike; a generator keeps its seed)`, async function() {
            //JSDoc: 'start1'為使用初始值1並且隨呼叫次數自增; 以查詢字串載入新的模組實例取得未用過之計數
            let m = await import('../src/pseudoRandom.mjs?freshStart1')
            let pr = m.default
            let a = pr('start1')
            let b = pr()
            let c = pr(undefined)
            let g = pr('start1', true)
            let d = take(g, 3)
            pr()
            let e = take(g, 3)
            assert.strict.deepStrictEqual([a, b, c], [mtRef(1).real2(), mtRef(2).real2(), mtRef(3).real2()])
            assert.strict.deepStrictEqual(d.concat(e), take(mtRef(4).real2, 6))
        })

    })

    describe(`種子之處理(JSDoc所載)`, function() {

        it(`should use a finite Number seed as seed >>> 0 (truncate toward zero, mod 2^32)`, function() {
            let pairs = [[-1, 4294967295], [4294967296, 0], [4294967301, 5], [12.9, 12], [-0.5, 0], [-0, 0], [-1.5, 4294967295], [Number.MAX_SAFE_INTEGER, 4294967295]]
            for (let [seed, eff] of pairs) {
                assert.strict.deepStrictEqual(take(pseudoRandom(seed, true), 3), take(mtRef(eff).real2, 3), `seed=${seed}`)
            }
        })

        it(`should use a string seed as its str2hint value (mod 2^32), so '123' differs from 123`, function() {
            assert.strict.deepStrictEqual(take(pseudoRandom('abc', true), 3), take(mtRef(807794786).real2, 3)) //str2hint('abc')為807794786
            let long = 'a'.repeat(50000) //str2hint超過32位元
            assert.ok(str2hint(long) > 4294967295)
            assert.strict.deepStrictEqual(take(pseudoRandom(long, true), 3), take(mtRef(str2hint(long) >>> 0).real2, 3))
            assert.strict.notDeepStrictEqual(pseudoRandom('123'), pseudoRandom(123))
        })

        it(`should use the low 32 bits of the str2hint of numeric, empty and negative-hash strings`, function() {
            //str2hint('123')為408093746; str2hint('abcd')為-776331134, 低32位元為3518636162; 空字串為0
            for (let [seed, eff] of [['123', 408093746], ['abcd', 3518636162], ['', 0]]) {
                assert.strict.deepStrictEqual(take(pseudoRandom(seed, true), 3), take(mtRef(eff).real2, 3), JSON.stringify(seed))
            }
        })

    })

    //排程第885項第2輪(主控裁定乙): 種子決定可重現性, 給了而非'start1'、有限數字、字串者以固定訊息拒絕(不回顯值); undefined為未給
    describe(`種子之收嚴: 非字串亦非有限數字即拋錯`, function() {

        let MSG = { name: 'Error', message: 'invalid seed: must be a string or a valid number' }

        let revoked = () => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        }

        let INVALID = [
            ['null', null],
            ['true', true],
            ['false', false],
            ['NaN', NaN],
            ['Infinity', Infinity],
            ['-Infinity', -Infinity],
            ['BigInt', 123n],
            ['Number wrapper', new Number(123)], // eslint-disable-line no-new-wrappers
            ['String wrapper', new String('abc')], // eslint-disable-line no-new-wrappers
            ['Boolean wrapper', new Boolean(true)], // eslint-disable-line no-new-wrappers
            ['BigInt wrapper', Object(1n)],
            ['Symbol', Symbol('s')],
            ['Symbol wrapper', Object(Symbol('s'))],
            ['plain object', {}],
            ['array', [123]],
            ['empty array', []],
            ['Date', new Date(0)],
            ['function', () => 1],
            ['revoked Proxy', revoked()],
            ['object whose toString throws', {
                toString: () => {
                    throw new Error('x')
                },
            }],
        ]

        for (let [name, seed] of INVALID) {
            it(`should throw the fixed message for a ${name} seed, both for a value and for a generator`, function() {
                assert.throws(() => pseudoRandom(seed), MSG)
                assert.throws(() => pseudoRandom(seed, true), MSG)
            })
        }

        it(`should reject without calling any method or trap of the value (the value is only type-checked)`, function() {
            let calls = 0
            let count = () => {
                calls++
                throw new Error('called')
            }
            let obj = { toString: count, valueOf: count, [Symbol.toPrimitive]: count }
            let prox = new Proxy({}, { get: count, getPrototypeOf: count, has: count, getOwnPropertyDescriptor: count, ownKeys: count })
            assert.throws(() => pseudoRandom(obj), MSG)
            assert.throws(() => pseudoRandom(prox), MSG)
            assert.strict.deepStrictEqual(calls, 0)
        })

        it(`should treat undefined as not given ('start1'), and keep 'start1' increasing after a rejected call`, async function() {
            let m = await import('../src/pseudoRandom.mjs?strictSeed')
            let pr = m.default
            assert.strict.deepStrictEqual(pr(undefined), mtRef(1).real2())
            assert.throws(() => pr(null), MSG)
            assert.strict.deepStrictEqual(pr(), mtRef(2).real2())
        })

        //接線: 5個依種子之函數皆轉由pseudoRandom檢測
        let WRAPPERS = [
            ['pseudoRandomRange', (seed) => pseudoRandomRange(0, 1, seed)],
            ['pseudoRandomsRange', (seed) => pseudoRandomsRange(0, 1, 2, seed)],
            ['pseudoRandomIntRange', (seed) => pseudoRandomIntRange(0, 9, seed)],
            ['pseudoRandomIntsRange', (seed) => pseudoRandomIntsRange(0, 9, 2, seed)],
            ['pseudoRandomIntsNdpRange', (seed) => pseudoRandomIntsNdpRange(0, 9, 2, seed)],
        ]
        //JSDoc: 範圍參數先檢, 其後才檢seed
        it(`the five seeded functions should report an invalid range before an invalid seed`, function() {
            let range = { message: /^invalid vstart: / }
            assert.throws(() => pseudoRandomRange('a', 1, null), range)
            assert.throws(() => pseudoRandomsRange('a', 1, 2, null), range)
            assert.throws(() => pseudoRandomIntRange('a', 1, null), range)
            assert.throws(() => pseudoRandomIntsRange('a', 1, 2, null), range)
            assert.throws(() => pseudoRandomIntsNdpRange('a', 1, 2, null), range)
            assert.throws(() => pseudoRandomIntRange(5, 1, null), { message: 'invalid vstart: must be <= vend' })
        })

        for (let [name, call] of WRAPPERS) {
            it(`${name} should throw the same message for an invalid seed and accept an omitted, number or string seed`, function() {
                for (let seed of [null, true, NaN, 123n, {}, [123], new Number(1)]) { // eslint-disable-line no-new-wrappers
                    assert.throws(() => call(seed), MSG, String(typeof seed))
                }
                for (let seed of [undefined, 'start1', 0, -1, 12.3, 'abc', '']) {
                    assert.doesNotThrow(() => call(seed), String(seed))
                }
            })
        }

    })

    describe(`統計粗查: 單點頻率、遊程、自相關(固定種子, 各|z| < 4)`, function() {

        let N = 100000
        let maxZ = (us) => Math.max(...Object.values(statsOf(us)))

        for (let seed of [0, 1, 2, 7, 123, 2024, 5489, 4294967295, 'abc']) {
            it(`should pass for seed ${JSON.stringify(seed)}`, function() {
                let us = take(pseudoRandom(seed, true), N)
                let r = statsOf(us)
                for (let [k, z] of Object.entries(r)) {
                    assert.ok(z < 4, `${k}: |z| = ${z}`)
                }
                //100格卡方(自由度99, 0.1%臨界值148.23)
                assert.ok(chiSquare100(us) < 148.23, `chi-square ${chiSquare100(us)}`)
            })
        }

        it(`negative control: the former twist without MATRIX_A should fail the 100-bin chi-square over 100000 outputs`, function() {
            for (let seed of [1, 123, 2024]) {
                let c = chiSquare100(take(mtRef(seed, { withoutMatrixA: true }).real2, N))
                assert.ok(c > 148.23, `seed=${seed}: ${c}`)
            }
        })

        //負對照: 同一組粗查須能檢出有偏或相依之產生器
        it(`negative control: a biased generator (u^1.05) should fail the frequency check`, function() {
            let us = take(pseudoRandom(1, true), N).map((u) => u ** 1.05)
            assert.ok(statsOf(us).frequency > 4, JSON.stringify(statsOf(us)))
        })

        it(`negative control: a serially dependent generator ((u_i + u_{i-1}) / 2) should fail the runs and lag-1 autocorrelation checks`, function() {
            let vs = take(pseudoRandom(1, true), N + 1)
            let us = vs.slice(1).map((u, i) => (u + vs[i]) / 2)
            let r = statsOf(us)
            assert.ok(r.runs > 4 && r.autocorr1 > 4, JSON.stringify(r))
        })

        it(`negative control: the former twist without MATRIX_A should fail the same checks (its second output for seed 5489 is 3694752794)`, function() {
            //修前之缺陷: mag01為空陣列, 扭轉不與MATRIX_A互斥或; 以參考實作之同一扭轉移除該項重現
            let former = (seed) => mtRef(seed, { withoutMatrixA: true })
            let g = former(5489)
            assert.strict.deepStrictEqual([g.int32(), g.int32()], [3499211612, 3694752794])
            for (let seed of [0, 1, 123, 5489]) {
                let us = take(former(seed).real2, N)
                assert.ok(maxZ(us) > 4, `seed=${seed}: ${JSON.stringify(statsOf(us))}`)
            }
        })

    })

    it(`should accept returnFun and give a function whose first value is the reference value`, function() {
        let fr = pseudoRandom('abc', true)
        assert.strict.deepStrictEqual(typeof fr, 'function')
        assert.strict.deepStrictEqual(fr(), refReals('abc', 1)[0])
    })

})
