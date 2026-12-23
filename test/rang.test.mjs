import assert from 'assert'
import rang from '../src/rang.mjs'


describe(`rang`, function() {

    it(`should return [ 0, 5, 10 ] when input 0, 10`, function() {
        let r = rang(0, 10)
        let rr = [0, 5, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ] when input 0, 10, 10`, function() {
        let r = rang(0, 10, 10)
        let rr = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [ 0, 3.3333333333333335, 6.666666666666667, 10 ] when input 0, 10, 3`, function() {
        let r = rang(0, 10, 3)
        let rr = [0, 3.3333333333333335, 6.666666666666667, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [ 0, 2.5, 5, 7.5, 10 ] when 0, 10, 4`, function() {
        let r = rang(0, 10, 4)
        let rr = [0, 2.5, 5, 7.5, 10]
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input '', 1`, function() {
        let r = rang('', 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input [], 1`, function() {
        let r = rang([], 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input {}, 1`, function() {
        let r = rang({}, 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input null, 1`, function() {
        let r = rang(null, 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input undefined, 1`, function() {
        let r = rang(undefined, 1)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input 123.456`, function() {
        let r = rang(123.456)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input '123.456'`, function() {
        let r = rang('123.456')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input ''`, function() {
        let r = rang('')
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input []`, function() {
        let r = rang([])
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input {}`, function() {
        let r = rang({})
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input null`, function() {
        let r = rang(null)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return [] when input undefined`, function() {
        let r = rang(undefined)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`首末兩點與輸入之起訖完全相同(逐點累加時末點會有捨入誤差)`, function() {
        let cases = [[0, 1, 10], [0, 1, 30], [0.1, 0.7, 3], [0.1, 0.1, 3], [-2, 2, 40], [1.1, 3.3, 7], [5, -3.3, 9], [1e-300, 2e-300, 7], [0.0005478458481597928, 9.231680, 30]]
        cases.forEach(([a, b, n]) => {
            let r = rang(a, b, n)
            assert.strict.deepStrictEqual([r.length, r[0], r[n]], [n + 1, a, b])
        })
    })

    it(`起訖為整數之十分格點, 各點即為該十進位數之最近浮點數(不帶累加之尾數)`, function() {
        assert.strict.deepStrictEqual(rang(0, 1, 10), [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1])
        assert.strict.deepStrictEqual(rang(-2, 2, 40), Array.from({ length: 41 }, (v, i) => (i - 20) / 10))
        assert.strict.deepStrictEqual(rang(5, 10, 50), Array.from({ length: 51 }, (v, i) => (i + 50) / 10)) //先乘再除, 先除再乘者會得7.300000000000001
    })

    it(`起訖為整數而間隔為小數者(兩端同號且相差不逾一倍者亦同), 各點為最近之浮點數`, function() {
        //期望值以整數分子除以整數分母一次取得, IEEE 754之除法即為最近值; 差值算法會得1.1400000000000001
        for (let [a, b, n] of [[1, 2, 100], [1, 2, 1000], [25, 35, 1000], [5, 10, 12], [100, 101, 1000], [3, 4, 7], [1999, 2027, 10000], [7, 14, 700]]) {
            for (let sg of [1, -1]) {
                let exp = Array.from({ length: n + 1 }, (v, i) => sg * (a * n + (b - a) * i) / n)
                assert.strict.deepStrictEqual(rang(sg * a, sg * b, n), exp)
                assert.strict.deepStrictEqual(rang(sg * b, sg * a, n), [...exp].reverse())
            }
        }
        assert.strict.deepStrictEqual(rang(1, 2, 100)[14], 1.14)
        //乘積之界線: 恰為2^53-1者以加權, 逾者改用差值, 兩者皆不逾1個最小單位
        for (let a of [(Number.MAX_SAFE_INTEGER - 1) / 2 - 3, (Number.MAX_SAFE_INTEGER - 1) / 2 + 3]) {
            assert.strict.deepStrictEqual(rang(a - 1, a, 2), [a - 1, a - 0.5, a])
        }
    })

    it(`對稱之起訖得對稱之各點`, function() {
        let r = rang(-2.7, 2.7, 41)
        assert.strict.deepStrictEqual(r.map((v) => -v).reverse(), r)
    })

    it(`起訖相同時各點皆為該值`, function() {
        [0.1, 0.7, -1.3, 1e-310].forEach((v) => {
            assert.strict.deepStrictEqual(rang(v, v, 7), Array(8).fill(v))
        })
    })

    it(`遞增或遞減之起訖, 各點依序且不超出兩端(含間隔小於浮點解析度)`, function() {
        let cases = [[0.1, 0.9, 1000], [0.9, 0.1, 1000], [1, 1 + Number.EPSILON * 2, 7], [-1e15, 1e15, 333], [1e-320, 3e-320, 50]]
        cases.forEach(([a, b, n]) => {
            let r = rang(a, b, n)
            let sg = Math.sign(b - a)
            assert.strict.ok(r.every((v, i) => i === 0 || (v - r[i - 1]) * sg >= 0), `${a},${b},${n}`)
            assert.strict.ok(r.every((v) => v >= Math.min(a, b) && v <= Math.max(a, b)))
        })
    })

    it(`起訖乘以份數會溢位而間隔不溢位者仍得有效結果`, function() {
        assert.strict.deepStrictEqual(rang(0, 1.5e308, 3), [0, 5e307, 1e308, 1.5e308])
        let r = rang(-8e307, 8e307, 4)
        assert.strict.deepStrictEqual([r[0], r[2], r[4], r.length], [-8e307, 0, 8e307, 5])
        assert.strict.ok(Math.abs(r[3] / 4e307 - 1) < 1e-15 && r[1] === -r[3])
    })

    //genRand, 固定種子之亂數[0, 1)(mulberry32)
    let genRand = (seed) => () => {
        seed = (seed + 0x6D2B79F5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }

    //bitsOf, fromBits, 正浮點數與其位元樣式(整數)互換: 相鄰兩浮點數之位元樣式差1
    let dv = new DataView(new ArrayBuffer(8))
    let bitsOf = (v) => {
        dv.setFloat64(0, v)
        return dv.getBigUint64(0)
    }
    let fromBits = (b) => {
        dv.setBigUint64(0, b)
        return dv.getFloat64(0)
    }

    it(`極窄之起訖(寬1至60個浮點最小單位), 各點依序不倒退, 且為最接近精確值之浮點數`, function() {
        let rand = genRand(1536)
        let nSame = 0
        for (let k = 0; k < 6000; k++) {
            //起點取各種大小(1e-300至1e300), 有效位數避開2的次方附近使起訖之最小單位相同
            let a = (1.05 + rand() * 0.9) * 2 ** Math.floor(rand() * 1990 - 995)
            let w = 1 + Math.floor(rand() * 60)
            let n = 1 + Math.floor(rand() * 60)
            let b0 = bitsOf(a)
            let up = [a, fromBits(b0 + BigInt(w))]
            for (let [s, e] of [up, [up[1], up[0]], [-up[0], -up[1]], [-up[1], -up[0]]]) {
                let r = rang(s, e, n)
                let lab = `${s}, ${e}, ${n}`
                assert.strict.deepStrictEqual([r.length, r[0], r[n]], [n + 1, s, e], lab)
                let sg = Math.sign(e - s)
                let isBack = r.some((v, i) => i > 0 && (v - r[i - 1]) * sg < 0)
                assert.strict.deepStrictEqual(isBack, false, lab)
                //pos, 各點距起點之最小單位數(整數), 精確值為i*w/n, 相差不逾半個
                let pos = r.map((v) => Math.abs(Number(bitsOf(Math.abs(v)) - bitsOf(Math.abs(s)))))
                assert.strict.deepStrictEqual(pos.every((p, i) => Math.abs(p * n - i * w) * 2 <= n), true, lab)
                nSame += pos.some((p, i) => i > 0 && p === pos[i - 1]) ? 1 : 0
            }
        }
        assert.strict.ok(nSame > 1000) //前提: 有足夠之起訖容不下各點(相鄰點為相同之值)
        //使用端所報之起訖
        let r = rang(0.00010183504526503384, 0.00010183504526503387, 22)
        assert.strict.deepStrictEqual(r, [...r].sort((x, y) => x - y))
    })

    it(`大整數之起訖而間隔為整數者, 各點皆為精確之整數`, function() {
        let rand = genRand(1537)
        //nMin, nMax為份數之範圍, count為組數: 起訖乘以份數逾2^53才會失去精度, 1.79e12者須有數千份
        for (let [base, nMin, nMax, count] of [[1.79e12, 1, 60, 200], [1.79e12, 5100, 7000, 10], [1.79e15, 1, 60, 1000], [4e15, 1, 60, 1000]]) {
            for (let k = 0; k < count; k++) {
                let a = base + Math.floor(rand() * 1e6)
                let step = 1 + Math.floor(rand() * (k % 2 === 0 ? 3 : 1000))
                let n = nMin + Math.floor(rand() * (nMax - nMin + 1))
                for (let sg of [1, -1]) {
                    let exp = Array.from({ length: n + 1 }, (v, i) => sg * (a + step * i))
                    assert.strict.deepStrictEqual(rang(exp[0], exp[n], n), exp)
                    assert.strict.deepStrictEqual(rang(exp[n], exp[0], n), [...exp].reverse())
                }
            }
        }
    })

    it(`大整數之起訖跨零、自0起或相差逾一倍而間隔為整數者, 各點亦為精確之整數`, function() {
        let rand = genRand(1540)
        for (let k = 0; k < 3000; k++) {
            let a = [0, -Math.floor(rand() * 1.7e15), Math.floor(rand() * 1e15)][k % 3]
            let step = 1 + Math.floor(rand() * 1e14)
            let n = 1 + Math.floor(rand() * 60)
            let exp = Array.from({ length: n + 1 }, (v, i) => a + step * i)
            assert.strict.deepStrictEqual(Number.isSafeInteger(exp[n]) && Number.isSafeInteger(exp[n] - a), true) //前提
            assert.strict.deepStrictEqual(rang(a, exp[n], n), exp)
            assert.strict.deepStrictEqual(rang(exp[n], a, n), [...exp].reverse())
        }
        //差值逾2^53者(差值或各點之乘積可能有捨入)不走整數算法: 中間各點可為非整數, 首末仍為起訖且依序
        let [s, e] = [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]
        let r = rang(s, e, 7)
        assert.strict.deepStrictEqual([r[0], r[7], r.length], [s, e, 8])
        assert.strict.deepStrictEqual(rang(s, e, 2), [s, 0, e])
        assert.strict.deepStrictEqual(rang(e, s, 7).reverse(), r)
    })

    it(`起訖對調者得同一組點而次序相反, 同時變號者得變號之各點`, function() {
        let rand = genRand(1538)
        for (let k = 0; k < 3000; k++) {
            let a = (rand() - 0.5) * 20
            let b = k % 2 === 0 ? a * (1 + rand() * 3) : (rand() - 0.5) * 20
            let n = 1 + Math.floor(rand() * 40)
            assert.strict.deepStrictEqual(rang(b, a, n).reverse(), rang(a, b, n), `${a}, ${b}, ${n}`)
            assert.strict.deepStrictEqual(rang(-a, -b, n).map((v) => -v), rang(a, b, n), `${a}, ${b}, ${n}`)
        }
        //與兩端等距之中點自絕對值較小之一端起算: 自另一端起算者為0.7999999999999999
        assert.strict.deepStrictEqual([rang(0.6, 1, 6)[3], rang(1, 0.6, 6)[3], rang(-0.6, -1, 6)[3], rang(-1, -0.6, 6)[3]], [0.8, 0.8, -0.8, -0.8])
    })

    it(`起訖同號且相近而數值極大, 差乘以份數會溢位者, 各點仍為有效而依序`, function() {
        for (let [a, b, n] of [[1e308, 1.6e308, 4], [1.6e308, 1e308, 4], [-1e308, -1.6e308, 4], [9e307, 1.7e308, 60]]) {
            let r = rang(a, b, n)
            assert.strict.deepStrictEqual([r.length, r[0], r[n]], [n + 1, a, b])
            assert.strict.ok(r.every((v, i) => Math.abs(v / (a + (b - a) * (i / n)) - 1) < 1e-15), `${a}, ${b}, ${n}`)
            assert.strict.ok(r.every((v, i) => i === 0 || (v - r[i - 1]) * Math.sign(b - a) > 0))
        }
    })

    it(`各點之誤差: 兩端同號且相差不逾一倍者不逾較大端之1個最小單位, 其餘不逾3個`, function() {
        //以BigInt計精確值: 各值乘以2^80皆為整數
        let big = (v) => BigInt(v * 2 ** 80)
        let ulp = (v) => 2 ** (Math.floor(Math.log2(v)) - 52)
        let rand = genRand(1539)
        let ns = [0, 0]
        for (let k = 0; k < 4000; k++) {
            let a = (0.01 + rand() * 10) * (rand() < 0.5 ? -1 : 1)
            let b = k % 2 === 0 ? a * (k % 8 === 0 ? 2 : 1 + rand()) : (0.01 + rand() * 10) * (rand() < 0.5 ? -1 : 1) //含恰為兩倍者
            let n = 1 + Math.floor(rand() * 60)
            let [lo, hi] = [a, b].map(Math.abs).sort((x, y) => x - y)
            let isNear = a * b > 0 && hi <= lo * 2
            let lim = big(ulp(hi)) * BigInt(n) * (isNear ? 1n : 3n)
            let isOk = rang(a, b, n).every((v, i) => {
                let e = big(v) * BigInt(n) - (big(a) * BigInt(n - i) + big(b) * BigInt(i))
                return e <= lim && -e <= lim
            })
            assert.strict.deepStrictEqual(isOk, true, `${a}, ${b}, ${n}`)
            ns[isNear ? 0 : 1]++
        }
        assert.strict.ok(ns[0] > 1500 && ns[1] > 1000, String(ns)) //兩類皆有足夠樣本
        //0附近不因相消而失準: 以十分格點驗之
        assert.strict.deepStrictEqual(rang(-1, 3, 40), Array.from({ length: 41 }, (v, i) => (i - 10) / 10))
    })

    it(`間隔溢位者回[]`, function() {
        assert.strict.deepStrictEqual(rang(-Number.MAX_VALUE, Number.MAX_VALUE), [])
    })

    it(`份數為1時只有兩端`, function() {
        assert.strict.deepStrictEqual(rang(0.1, 0.7, 1), [0.1, 0.7])
    })

    it(`should return [] when input NaN`, function() {
        let r = rang(NaN)
        let rr = []
        assert.strict.deepStrictEqual(r, rr)
    })

})
