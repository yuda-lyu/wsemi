import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import random from '../src/random.mjs'
import { mtRef } from './tools/mt19937Ref.mjs'


describe(`random`, function() {

    let ck = (r, rs, re) => {
        let t = r >= rs
            ? r < re
            : false
        return t
    }

    it(`should return [0,1) when no input`, function() {
        let r = random()
        let rr = ck(r, 0, 1)
        assert.strict.deepStrictEqual(true, rr)
    })

    //random以載入模組時之時間毫秒作pseudoRandom之種子(取低32位元), 依序取MT19937 genrand_real2之值
    it(`should follow the MT19937 stream of the load-time timestamp seed (low 32 bits)`, async function() {
        let t = 1700000000123
        let RealDate = globalThis.Date
        let m
        try {
            globalThis.Date = class extends RealDate {
                constructor(...args) {
                    super(...(args.length > 0 ? args : [t]))
                }

                static now() {
                    return t
                }
            }
            m = await import('../src/random.mjs?fixedClock')
        }
        finally {
            globalThis.Date = RealDate
        }
        let g = mtRef(t % 4294967296)
        let rs = []
        let rr = []
        for (let i = 0; i < 700; i++) {
            rs.push(m.default())
            rr.push(g.real2())
        }
        assert.strict.deepStrictEqual(rs, rr)
    })

    //randomRange、randomsRange、randomIntRange、randomIntsRange與random()共用同一條串流, 依JSDoc之範圍換算依序取值
    //Gitea #294: 修前此串流累計約1.2萬次取值後只重複同一組7264個值(任何種子皆然); 本案於子行程固定時鐘, 取3萬餘個值逐值比對參考串流
    it(`should share one MT19937 stream with randomRange, randomsRange, randomIntRange and randomIntsRange beyond 30000 draws (no short cycle)`, function() {
        let t = 1700000000123
        let p = spawnSync(process.execPath, [fileURLToPath(new URL('./tools/randomFamilyRunner.mjs', import.meta.url)), String(t)], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 })
        assert.strict.deepStrictEqual(p.status, 0, p.stderr)
        let got = JSON.parse(p.stdout)
        let g = mtRef(t % 4294967296)
        let u = g.real2
        let clamp = (r, vend) => Math.min(Math.floor(r), vend)
        assert.strict.deepStrictEqual(got.random, [u(), u(), u()])
        assert.strict.deepStrictEqual(got.randomRange, u() * (456.7 - 12.3) + 12.3)
        //3萬個元素不用deepStrictEqual: 不相符時其差異訊息之產生會耗盡記憶體而使mocha中止; 只回報第一個不同之索引(-1為全同)
        let want = Array.from({ length: 30000 }, () => u())
        assert.strict.deepStrictEqual(got.randomsRange.length, want.length)
        assert.strict.deepStrictEqual(want.findIndex((v, i) => v !== got.randomsRange[i]), -1)
        assert.strict.deepStrictEqual(got.randomIntRange, clamp(u() * 10 + 0, 9))
        assert.strict.deepStrictEqual(got.randomIntsRange, Array.from({ length: 5 }, () => clamp(u() * 11 + 10, 20)))
        assert.strict.deepStrictEqual(got.randomsRangeAfter, Array.from({ length: 4 }, () => u() * (456.7 - 12.3) + 12.3))
        assert.ok(new Set(got.randomsRange).size > 29900, `distinct ${new Set(got.randomsRange).size}`)
    })

})
