import assert from 'assert'
import path from 'path'
import { spawnSync } from 'child_process'
import randomIntRange from '../src/randomIntRange.mjs'
import randomIntsNdpRange from '../src/randomIntsNdpRange.mjs'
import pseudoRandom from '../src/pseudoRandom.mjs'
import { SPARSE_MAX, intsNdpOf } from '../src/_randomFun.mjs'


//規格(排程第917項b輪, 第956項§5; dspec〈輸入參數之檢測機制〉K3例外: 決定可重現性之opt): randomIntRange之第3引數、randomIntsNdpRange之第4引數為opt
//  S1 opt.random為產生[0,1)之函數: undefined、null(含opt未給、opt為{})為未給; 給了而非函數throw Error('invalid opt.random: must be a function'), 不改用預設、訊息不帶值; 範圍參數之錯誤先於opt之錯誤
//  S2 opt給了而非一般物件(陣列、字串、數字、類別實例、Map)或不可讀(已撤銷之Proxy)throw Error('invalid opt: must be a readable object'); 只讀自有屬性(繼承者視為未給)
//  S3 未給時現行輸出與亂數耗用逐位不變: randomIntsNdpRange同lodash之sampleSize(range(vstart, vend + 1), n)(Math.random之次數亦同), randomIntRange同本模組亂數之換算; 給了時不耗用二者
//  S4 randomIntRange給了: 恰呼叫1次(vstart等於vend亦呼叫), 結果floor(r * (vend - vstart + 1) + vstart), 大於vend取vend
//  S5 randomIntsNdpRange給了: 部分Fisher-Yates(候選vstart..vend依序, 第i步j = i + floor(r * (個數 - i))(大於個數-1-i者取之), 交換第i與第j位, 取前n個), 恰呼叫min(n, 個數)次; 記憶體與n成正比; 個數非安全整數throw Error('invalid vend: must make vend - vstart + 1 a safe integer')
//  S6 opt.random呼叫拋錯則原樣拋出; 回傳值不檢測


//seq, 依序回傳給定值之產生函數(記呼叫次數)
let seq = (vs) => {
    let i = 0
    let f = () => {
        f.calls++
        let v = vs[i % vs.length]
        i++
        return v
    }
    f.calls = 0
    return f
}

//counted, 包一個產生函數並記呼叫次數
let counted = (g) => {
    let f = () => {
        f.calls++
        return g()
    }
    f.calls = 0
    return f
}

//refNdp, 部分Fisher-Yates之參考實作(依S5之文字, 以陣列存放全部候選; 獨立於src)
let refNdp = (fr, lo, hi, n) => {
    let m = hi - lo + 1
    let k = Math.min(n, m)
    let a = []
    for (let i = 0; i < m; i++) {
        a.push(lo + i)
    }
    for (let i = 0; i < k; i++) {
        let h = m - 1 - i
        let r = Math.floor(fr() * (h + 1))
        if (r > h) {
            r = h
        }
        let j = i + r
        let t = a[i]
        a[i] = a[j]
        a[j] = t
    }
    return a.slice(0, k)
}

//msgOf, 取拋出之錯誤訊息(未拋為null)
let msgOf = (fn) => {
    try {
        fn()
        return null
    }
    catch (err) {
        return err instanceof Error ? err.message : `non-error:${typeof err}`
    }
}

let MSG_RANDOM = 'invalid opt.random: must be a function'
let MSG_OPT = 'invalid opt: must be a readable object'


describe(`randomIntRange、randomIntsNdpRange之opt.random(排程第917項b輪)`, function() {

    it(`S3: 未給opt.random(未給opt、undefined、null、{}、random為undefined或null)時, randomIntsNdpRange同lodash之sampleSize且Math.random之耗用次數相同, randomIntRange同本模組亂數之換算; 給了時二者皆不耗用(子行程, 載入前換掉Math.random與時鐘)`, function() {
        this.timeout(60000)
        let r = spawnSync(process.execPath, [path.resolve('./test/tools/randomDefaultRunner.mjs'), path.resolve('./src')], { encoding: 'utf8', timeout: 50000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        let line = String(r.stdout).trim().split('\n').pop()
        let o = JSON.parse(line)
        assert.ok(o.counts.ndp >= 60 && o.counts.int >= 280, 'cases ran')
        assert.strict.deepStrictEqual(o.fails, [])
        assert.strict.strictEqual(o.ok, true)
    })

    it(`S4: randomIntRange給了opt.random: 恰呼叫1次, 結果為floor(r * (vend - vstart + 1) + vstart)`, function() {
        let cases = [[0, 100, 0], [0, 100, 0.5], [0, 100, 0.999999], [-5, 5, 0.25], [123, 4567, 0.3333], [7, 7, 0.9], [7, 7, 0], [-9007199254740991, -9007199254740990, 0.5]]
        for (let [a, b, r] of cases) {
            let f = seq([r])
            let v = randomIntRange(a, b, { random: f })
            assert.strict.strictEqual(f.calls, 1, `calls ${a} ${b}`)
            assert.strict.strictEqual(v, Math.floor(r * (b - a + 1) + a), `value ${a} ${b} ${r}`)
            assert.ok(v >= a && v <= b, 'in range')
        }
        //數字字串之範圍同轉換值
        assert.strict.strictEqual(randomIntRange(' 10 ', '20', { random: () => 0.5 }), 15)
        //範例
        assert.strict.strictEqual(randomIntRange(0, 100, { random: () => 0.5 }), 50)
    })

    it(`S4: randomIntRange給了: 安全整數邊界之換算捨入大於vend者取vend(同未給時之鉗制)`, function() {
        let a = 9007199254740000
        let b = 9007199254740991
        let r = 1 - 2 ** -53
        let raw = Math.floor(r * (b - a + 1) + a)
        assert.ok(raw > b, '前提: 未鉗制之換算大於vend')
        assert.strict.strictEqual(randomIntRange(a, b, { random: () => r }), b)
        //回傳值不檢測: 回傳1者換算為vend+1, 鉗制為vend
        assert.strict.strictEqual(randomIntRange(0, 10, { random: () => 1 }), 10)
    })

    it(`S4: 同一序列即得同一結果(pseudoRandom之同種子), 換種子則序列不同`, function() {
        let f1 = pseudoRandom(123, true)
        let f2 = pseudoRandom(123, true)
        let f3 = pseudoRandom(124, true)
        let a1 = []
        let a2 = []
        let a3 = []
        for (let i = 0; i < 50; i++) {
            a1.push(randomIntRange(0, 1000000, { random: f1 }))
            a2.push(randomIntRange(0, 1000000, { random: f2 }))
            a3.push(randomIntRange(0, 1000000, { random: f3 }))
        }
        assert.strict.deepStrictEqual(a1, a2)
        assert.notDeepStrictEqual(a1, a3)
    })

    it(`S5: randomIntsNdpRange給了: 與部分Fisher-Yates之參考實作逐位相同、恰呼叫min(n, 個數)次、各值不重複且在範圍內(個數不超過2n與超過2n者皆驗)`, function() {
        let rng = pseudoRandom('ndp-cases', true)
        let ri = (k) => Math.floor(rng() * k)
        let nDense = 0
        let nSparse = 0
        for (let t = 0; t < 400; t++) {
            let lo = ri(2000) - 1000
            let m = 1 + ri([3, 30, 300, 3000][t % 4])
            let hi = lo + m - 1
            let n = 1 + ri(Math.max(1, Math.floor(m * [0.1, 0.4, 0.6, 1.5][ri(4)])))
            if (m <= Math.min(n, m) * 2) {
                nDense++
            }
            else {
                nSparse++
            }
            let seed = `c${t}`
            let f = counted(pseudoRandom(seed, true))
            let got = randomIntsNdpRange(lo, hi, n, { random: f })
            let exp = refNdp(pseudoRandom(seed, true), lo, hi, n)
            assert.strict.deepStrictEqual(got, exp, `case ${t}`)
            assert.strict.strictEqual(f.calls, Math.min(n, m), `calls ${t}`)
            assert.strict.strictEqual(new Set(got).size, got.length, 'distinct')
            assert.ok(got.every((v) => Number.isSafeInteger(v) && v >= lo && v <= hi), 'in range')
        }
        //前提: 兩種存放方式皆有案
        assert.ok(nDense >= 50 && nSparse >= 50, `dense ${nDense} sparse ${nSparse}`)
    })

    it(`S5: 每步之換算大於「個數-1-i」者取之(回傳值不檢測, 以回傳1驗之), 只剩一個候選之步亦呼叫; n大於個數時取全部(為一排列)`, function() {
        for (let [lo, hi, n] of [[0, 4, 5], [0, 4, 3], [10, 40, 2], [0, 99, 200], [0, 999, 10]]) {
            let f = seq([1, 0.3, 0.999, 0, 0.5])
            let got = randomIntsNdpRange(lo, hi, n, { random: f })
            let exp = refNdp(seq([1, 0.3, 0.999, 0, 0.5]), lo, hi, n)
            assert.strict.deepStrictEqual(got, exp)
            assert.strict.strictEqual(f.calls, Math.min(n, hi - lo + 1))
        }
        let all = randomIntsNdpRange(-3, 3, 100, { random: pseudoRandom(5, true) })
        assert.strict.deepStrictEqual([...all].sort((x, y) => x - y), [-3, -2, -1, 0, 1, 2, 3])
        //範例
        assert.strict.deepStrictEqual(randomIntsNdpRange(0, 4, 5, { random: () => 0 }), [0, 1, 2, 3, 4])
        //單一候選亦呼叫1次
        let f1 = seq([0.7])
        assert.strict.deepStrictEqual(randomIntsNdpRange(9, 9, 3, { random: f1 }), [9])
        assert.strict.strictEqual(f1.calls, 1)
    })

    it(`S5: n非預期之輸入改用預設1(同前版之n規則), 給了opt.random時亦同`, function() {
        for (let n of [undefined, null, 'abc', -2, 1.5, Infinity]) {
            let f = seq([0.5])
            let got = randomIntsNdpRange(0, 10, n, { random: f })
            assert.strict.deepStrictEqual(got, [5], String(n))
            assert.strict.strictEqual(f.calls, 1)
        }
        //n為0回[]且不呼叫opt.random(排程第1369項)
        let f0 = seq([0.5])
        assert.strict.deepStrictEqual(randomIntsNdpRange(0, 10, 0, { random: f0 }), [])
        assert.strict.strictEqual(f0.calls, 0)
        assert.strict.strictEqual(randomIntsNdpRange(0, 10, '3', { random: seq([0.5]) }).length, 3)
    })

    it(`S5: 大範圍只用與n成正比之記憶體(子行程限堆積32MB, 範圍0~1e15取1000個; 前版之演算法須建全部候選而不可能完成)`, function() {
        this.timeout(60000)
        let url = new URL('../src/randomIntsNdpRange.mjs', import.meta.url).href
        let urlP = new URL('../src/pseudoRandom.mjs', import.meta.url).href
        let code = `import f from ${JSON.stringify(url)}; import p from ${JSON.stringify(urlP)}; let r = f(0, 1e15, 1000, { random: p(7, true) }); let ok = r.length === 1000 && new Set(r).size === 1000 && r.every((v) => Number.isSafeInteger(v) && v >= 0 && v <= 1e15); let r2 = f(-4503599627370495, 4503599627370495, 50, { random: p(8, true) }); ok = ok && r2.length === 50 && new Set(r2).size === 50; console.log(ok ? 'OK' : 'BAD')`
        let r = spawnSync(process.execPath, ['--max-old-space-size=32', '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 50000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        assert.strict.strictEqual(String(r.stdout).trim(), 'OK', String(r.stderr).slice(0, 500))
    })

    it(`S5: 取出數超過稀疏存放之上限(8388608)且個數超過2倍取出數者改以陣列存放, 結果仍為不重複且在範圍內(子行程)`, function() {
        this.timeout(170000)
        let url = new URL('../src/randomIntsNdpRange.mjs', import.meta.url).href
        let code = `import f from ${JSON.stringify(url)}; let s = 12345; let fr = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }; let n = 8388609; let m = 2 * n + 1; let r = f(0, m - 1, n, { random: fr }); let seen = new Uint8Array(m); let ok = r.length === n; for (let v of r) { if (!(v >= 0 && v < m) || seen[v]) { ok = false; break } seen[v] = 1 } console.log(ok ? 'OK' : 'BAD')`
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 160000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        assert.strict.strictEqual(String(r.stdout).trim(), 'OK', String(r.stderr).slice(0, 500))
    })

    it(`S5: 給了opt.random而個數(vend - vstart + 1)非安全整數throw固定訊息(先於呼叫opt.random)`, function() {
        let f = seq([0.5])
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(-9007199254740991, 9007199254740991, 3, { random: f })), 'invalid vend: must make vend - vstart + 1 a safe integer')
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(-1, 9007199254740991, 3, { random: f })), 'invalid vend: must make vend - vstart + 1 a safe integer')
        assert.strict.strictEqual(f.calls, 0)
        //恰為安全整數者可取
        let got = randomIntsNdpRange(0, 9007199254740989, 2, { random: seq([0.5, 0.25]) })
        assert.strict.strictEqual(got.length, 2)
    })

    it(`S1: opt.random給了而非函數throw固定訊息(不改用預設、不帶值), 兩函數皆同`, function() {
        let bads = [false, true, 0, 1, '', 'x', NaN, {}, [], Symbol('s'), 10n, new Number(1), new String('f'), /re/, new Date(0)] // eslint-disable-line no-new-wrappers
        for (let v of bads) {
            assert.strict.strictEqual(msgOf(() => randomIntRange(0, 10, { random: v })), MSG_RANDOM, `int ${typeof v}`)
            assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(0, 10, 2, { random: v })), MSG_RANDOM, `ndp ${typeof v}`)
        }
        //讀取拋錯(存取器拋錯)亦為無效而拋固定訊息
        let o = {}
        Object.defineProperty(o, 'random', {
            get: () => {
                throw new Error('secret-in-getter')
            },
        })
        assert.strict.strictEqual(msgOf(() => randomIntRange(0, 10, o)), MSG_RANDOM)
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(0, 10, 2, o)), MSG_RANDOM)
    })

    it(`S1: 範圍參數之錯誤先於opt之錯誤`, function() {
        assert.strict.strictEqual(msgOf(() => randomIntRange('a', 10, { random: 1 })), 'invalid vstart: must be an integer')
        assert.strict.strictEqual(msgOf(() => randomIntRange(0, 'b', 'bad-opt')), 'invalid vend: must be an integer')
        assert.strict.strictEqual(msgOf(() => randomIntRange(5, 1, { random: 1 })), 'invalid vstart: must be <= vend')
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(5, 1, 2, { random: 1 })), 'invalid vstart: must be <= vend')
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange('a', 1, 2, [])), 'invalid vstart: must be an integer')
    })

    it(`S2: opt給了而非一般物件或不可讀throw固定訊息; 繼承之random視為未給、不可列舉之自有random照讀`, function() {
        let pr = Proxy.revocable({}, {})
        pr.revoke()
        class C {
            constructor() {
                this.random = () => 0.5
            }
        }
        for (let opt of [[], 'x', 5, true, () => {}, new C(), new Map(), pr.proxy]) {
            assert.strict.strictEqual(msgOf(() => randomIntRange(0, 10, opt)), MSG_OPT)
            assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(0, 10, 2, opt)), MSG_OPT)
        }
        //原型為自訂物件者非一般物件(同類別實例)
        assert.strict.strictEqual(msgOf(() => randomIntRange(0, 10, Object.create({ random: () => 0.5 }))), MSG_OPT)
        //繼承自Object.prototype之random: 只讀自有屬性, 視為未給(走未給之路徑, 不呼叫)
        let f = seq([0.5])
        Object.prototype.random = f // eslint-disable-line no-extend-native
        try {
            let v = randomIntRange(0, 10, {})
            assert.ok(Number.isInteger(v) && v >= 0 && v <= 10)
            randomIntsNdpRange(0, 10, 2, {})
        }
        finally {
            delete Object.prototype.random
        }
        assert.strict.strictEqual(f.calls, 0)
        //不可列舉之自有屬性: 照讀
        let o = {}
        Object.defineProperty(o, 'random', { value: seq([0.5]), enumerable: false })
        assert.strict.strictEqual(randomIntRange(0, 10, o), 5)
        //原型為null之一般物件
        let n0 = Object.create(null)
        n0.random = () => 0
        assert.strict.strictEqual(randomIntRange(3, 10, n0), 3)
    })

    it(`S6: opt.random呼叫拋錯則原樣拋出(同一錯誤物件); 回傳值不檢測(回傳非數仍不拋錯)`, function() {
        let e = new Error('from-random')
        let thrower = () => {
            throw e
        }
        let got1 = null
        try {
            randomIntRange(0, 10, { random: thrower })
        }
        catch (err) {
            got1 = err
        }
        assert.strict.strictEqual(got1, e)
        let got2 = null
        try {
            randomIntsNdpRange(0, 10, 3, { random: thrower })
        }
        catch (err) {
            got2 = err
        }
        assert.strict.strictEqual(got2, e)
        assert.strict.strictEqual(msgOf(() => randomIntRange(0, 10, { random: () => 'x' })), null)
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(0, 10, 3, { random: () => NaN })), null)
    })

    it(`S4、S5: 範圍參數未給(undefined、null)時用預設0與100, 給了opt.random時亦同(以回傳0與最大值之產生函數釘住兩端)`, function() {
        let top = 1 - 2 ** -53
        for (let a of [undefined, null]) {
            assert.strict.strictEqual(randomIntRange(a, a, { random: () => 0 }), 0)
            assert.strict.strictEqual(randomIntRange(a, a, { random: () => top }), 100)
            //r恆為0: 每步j = i, 不交換, 結果為候選之原序
            assert.strict.deepStrictEqual(randomIntsNdpRange(a, a, 101, { random: () => 0 }), Array.from({ length: 101 }, (_, i) => i))
        }
    })

    it(`S5: 個數恰為2^53(0~9007199254740991)者非安全整數而拋固定訊息, 恰為2^53 - 1(1~9007199254740991)者可取`, function() {
        let f = seq([0.5])
        assert.strict.strictEqual(msgOf(() => randomIntsNdpRange(0, 9007199254740991, 3, { random: f })), 'invalid vend: must make vend - vstart + 1 a safe integer')
        assert.strict.strictEqual(f.calls, 0)
        let got = randomIntsNdpRange(1, 9007199254740991, 3, { random: seq([0.5, 0.25, 0.75]) })
        assert.strict.strictEqual(got.length, 3)
        assert.strict.strictEqual(new Set(got).size, 3)
        assert.ok(got.every((v) => Number.isSafeInteger(v) && v >= 1))
    })

    it(`S4: randomIntRange給了opt.random而個數(vend - vstart + 1)非安全整數throw同一固定訊息(先於呼叫opt.random; 同randomIntsNdpRange, 外審ws917b-sol#5); 恰為安全整數者可取; 未給時不檢(同前版)`, function() {
        let msg = 'invalid vend: must make vend - vstart + 1 a safe integer'
        let f = seq([0.5])
        assert.strict.strictEqual(msgOf(() => randomIntRange(-1, 9007199254740991, { random: f })), msg)
        assert.strict.strictEqual(msgOf(() => randomIntRange(0, 9007199254740991, { random: f })), msg)
        assert.strict.strictEqual(msgOf(() => randomIntRange(-9007199254740991, 9007199254740991, { random: f })), msg)
        assert.strict.strictEqual(f.calls, 0)
        assert.strict.strictEqual(randomIntRange(1, 9007199254740991, { random: () => 0 }), 1)
        assert.strict.strictEqual(randomIntRange(-9007199254740991, -1, { random: () => 0 }), -9007199254740991)
        //未給: 同前版不檢(取得範圍內之整數)
        let v = randomIntRange(-1, 9007199254740991)
        assert.ok(Number.isInteger(v) && v >= -1 && v <= 9007199254740991)
    })

    it(`S5: 以陣列存放與只記被換入之位置兩路之結果相同(對同一回傳序列; 以門檻0強制陣列存放對照預設之選路)`, function() {
        let gs = 4242
        let g = () => {
            gs = (Math.imul(gs, 1103515245) + 12345) >>> 0
            return gs / 4294967296
        }
        for (let t = 0; t < 300; t++) {
            let lo = Math.floor(g() * 2000) - 1000
            let hi = lo + Math.floor(g() * 3000)
            let n = 1 + Math.floor(g() * 40)
            let rs = Array.from({ length: n }, () => g())
            let a = intsNdpOf(seq(rs), lo, hi, n)
            let b = intsNdpOf(seq(rs), lo, hi, n, 0)
            assert.strict.deepStrictEqual(a, b, `${lo} ${hi} ${n}`)
            assert.strict.deepStrictEqual(a, refNdp(seq(rs), lo, hi, n))
        }
    })

    it(`S5: 稀疏存放之上限為8388608(JSDoc: n超過8388608時改為存放全部候選); 取出數恰為上限者只記被換入之位置, 超過者存放全部候選(以小上限於子行程驗: 範圍0~1e15時前者可取、後者因陣列長度上限拋RangeError)`, function() {
        this.timeout(60000)
        assert.strict.strictEqual(SPARSE_MAX, 8388608)
        let url = new URL('../src/_randomFun.mjs', import.meta.url).href
        let code = `import { intsNdpOf } from ${JSON.stringify(url)}; let s = 7; let fr = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }; let a = intsNdpOf(fr, 0, 1e15, 2, 2); let okA = a.length === 2 && new Set(a).size === 2; let b = 'none'; try { intsNdpOf(fr, 0, 1e15, 3, 2) } catch (err) { b = err.name } let c = intsNdpOf(fr, 0, 5, 3, 2); let okC = c.length === 3 && new Set(c).size === 3; console.log(JSON.stringify({ okA, b, okC }))`
        let r = spawnSync(process.execPath, ['--max-old-space-size=64', '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        assert.strict.deepStrictEqual(JSON.parse(String(r.stdout).trim() || 'null'), { okA: true, b: 'RangeError', okC: true }, String(r.stderr).slice(0, 500))
    })

})
