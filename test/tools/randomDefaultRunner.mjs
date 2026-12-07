//randomOptRandom.test.mjs之子行程: 於載入被測模組之前換掉Math.random(可重設、計次之決定性序列)與Date.prototype.getTime(使random.mjs以固定時刻為種子), 再驗未給opt.random時之輸出與亂數耗用
//用法: node test/tools/randomDefaultRunner.mjs <srcRoot>
//輸出: 一行JSON { ok, fails, counts }
import path from 'path'
import { pathToFileURL } from 'url'

let srcRoot = path.resolve(process.argv[2] || './src')
let T0 = 1700000000000

//決定性之Math.random: 32位元LCG, 可重設種子, 計呼叫次數
let st = 1
let cnt = 0
let seedRandom = (s) => {
    st = s >>> 0
}
Math.random = () => {
    cnt++
    st = (Math.imul(st, 1664525) + 1013904223) >>> 0
    return st / 4294967296
}
let getTime0 = Date.prototype.getTime
Date.prototype.getTime = function() { // eslint-disable-line no-extend-native
    return T0
}

let imp = async (f) => (await import(pathToFileURL(path.join(srcRoot, f)).href)).default
let randomIntsNdpRange = await imp('randomIntsNdpRange.mjs')
let randomIntRange = await imp('randomIntRange.mjs')
let pseudoRandom = await imp('pseudoRandom.mjs')
let sampleSize = (await import('lodash-es/sampleSize.js')).default
let range = (await import('lodash-es/range.js')).default
Date.prototype.getTime = getTime0 // eslint-disable-line no-extend-native

let fails = []
let counts = { ndp: 0, int: 0 }
let same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

//未給opt.random之各寫法(第4引數或第3引數不給、undefined、null、空物件、random為undefined或null)
let absents = [[], [undefined], [null], [{}], [{ random: undefined }], [{ random: null }]]

//A: randomIntsNdpRange未給 → 與lodash之sampleSize(range(vstart, vend + 1), n)逐位相同, Math.random之耗用次數相同
let casesNdp = [[0, 100, 1], [0, 100, 5], [0, 9, 10], [0, 9, 20], [-50, 50, 7], [123, 4567, 3], [5, 5, 1], [5, 5, 3], [0, 1, 2], [-3, 3, 100], [1000, 100000, 13]]
let s = 7
for (let [a, b, n] of casesNdp) {
    for (let ab of absents) {
        s++
        seedRandom(s)
        cnt = 0
        let r1 = randomIntsNdpRange(a, b, n, ...ab)
        let c1 = cnt
        seedRandom(s)
        cnt = 0
        let r2 = sampleSize(range(a, b + 1), n)
        let c2 = cnt
        counts.ndp++
        if (!same(r1, r2) || c1 !== c2) {
            fails.push({ k: 'ndp', a, b, n, ab: ab.length, r1, r2, c1, c2 })
        }
    }
}

//B: randomIntRange未給 → 依序等於floor(pr * (vend - vstart + 1) + vstart)(大於vend取vend), pr為pseudoRandom(載入時刻, true)之逐值; 不耗用Math.random
let g = pseudoRandom(T0, true)
let casesInt = [[0, 100], [0, 0], [-5, 5], [123, 4567], [-9007199254740991, 9007199254740991], [9007199254740990, 9007199254740991], [7, 8]]
cnt = 0
for (let i = 0; i < 40; i++) {
    for (let [a, b] of casesInt) {
        let ab = absents[i % absents.length]
        let v1 = randomIntRange(a, b, ...ab)
        let pr = g()
        let v2 = Math.floor(pr * (b - a + 1) + a)
        if (v2 > b) {
            v2 = b
        }
        counts.int++
        if (v1 !== v2) {
            fails.push({ k: 'int', a, b, ab: ab.length, v1, v2 })
        }
    }
}
if (cnt !== 0) {
    fails.push({ k: 'int-math-random', cnt })
}

//C: 給了opt.random時不耗用Math.random(lodash之路徑)亦不耗用本模組之亂數(其後未給之呼叫仍接續上列之序列)
let f = pseudoRandom(99, true)
cnt = 0
randomIntsNdpRange(0, 1000, 20, { random: f })
randomIntsNdpRange(0, 5, 9, { random: f })
randomIntRange(0, 1000, { random: f })
randomIntRange(3, 3, { random: f })
if (cnt !== 0) {
    fails.push({ k: 'given-math-random', cnt })
}
let v1 = randomIntRange(0, 1000)
let v2 = Math.floor(g() * 1001)
if (v1 !== v2) {
    fails.push({ k: 'given-module-random', v1, v2 })
}

console.log(JSON.stringify({ ok: fails.length === 0, fails: fails.slice(0, 5), counts }))
