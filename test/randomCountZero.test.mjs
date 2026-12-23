import assert from 'assert'
import { spawnSync } from 'child_process'
import randomIntsNdpRange from '../src/randomIntsNdpRange.mjs'
import randomIntsRange from '../src/randomIntsRange.mjs'
import randomsRange from '../src/randomsRange.mjs'
import pseudoRandomIntsNdpRange from '../src/pseudoRandomIntsNdpRange.mjs'
import pseudoRandomIntsRange from '../src/pseudoRandomIntsRange.mjs'
import pseudoRandomsRange from '../src/pseudoRandomsRange.mjs'


//亂數族之n為「個數」: n=0回[](排程第1369項, 主控裁示; 原視為非預期而取1個), 且不取任何亂數; 其他非預期之n(負數、小數、非數字、未給)仍取1
const FNS = [
    { name: 'randomIntsNdpRange', fn: randomIntsNdpRange, pseudo: false },
    { name: 'randomIntsRange', fn: randomIntsRange, pseudo: false },
    { name: 'randomsRange', fn: randomsRange, pseudo: false },
    { name: 'pseudoRandomIntsNdpRange', fn: pseudoRandomIntsNdpRange, pseudo: true },
    { name: 'pseudoRandomIntsRange', fn: pseudoRandomIntsRange, pseudo: true },
    { name: 'pseudoRandomsRange', fn: pseudoRandomsRange, pseudo: true },
]


//run, 於新行程執行code(ESM), 回傳stdout(去空白); 模組狀態(start1之自增種子、載入時取得之Math.random)每次皆為初始
function run(code) {
    let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000, windowsHide: true })
    assert.strict.strictEqual(r.status, 0, String(r.stderr).slice(0, 800))
    return String(r.stdout).trim()
}


let url = (name) => new URL(`../src/${name}.mjs`, import.meta.url).href


describe('randomCountZero', function() {

    this.timeout(100000) //一案至多依序起4個子行程, 各自之時限20000ms(見run), 案之時限須大於其和

    for (let { name, fn, pseudo } of FNS) {

        it(`${name} should return [] for n=0 (number, numeric string, trimmed, -0)`, function() {
            for (let n of [0, '0', ' 0 ', -0]) {
                assert.strict.deepStrictEqual(fn(0, 100, n), [], String(n))
            }
        })

        it(`${name} should still use 1 for other unexpected n`, function() {
            for (let n of [-1, 1.5, '0.5', 'abc', '', null, NaN, Infinity, false]) {
                assert.strict.deepStrictEqual(fn(0, 100, n).length, 1, String(n))
            }
        })

        it(`${name} should still check the range (and seed) when n=0`, function() {
            assert.throws(() => fn('a', 100, 0), { message: /^invalid vstart: / })
            assert.throws(() => fn(0, 'a', 0), { message: /^invalid vend: / })
            assert.throws(() => fn(5, 3, 0), { message: 'invalid vstart: must be <= vend' })
            if (pseudo) {
                assert.throws(() => fn(0, 100, 0, {}), { message: 'invalid seed: must be a string or a valid number' })
                assert.strict.deepStrictEqual(fn(0, 100, 0, 'abc'), [])
                assert.strict.deepStrictEqual(fn(0, 100, 0, 12.3), [])
            }
        })

        if (pseudo) {

            it(`${name} should not advance the 'start1' seed when n=0`, function() {
                let code = (pre) => `import f from ${JSON.stringify(url(name))}; ${pre} console.log(JSON.stringify([f(0, 1000000, 3), f(0, 1000000, 3)]))`
                assert.strict.strictEqual(run(code(`f(0, 100, 0); f(0, 100, '0', 'start1');`)), run(code('')))
                assert.strict.notStrictEqual(run(code(`f(0, 100, 1);`)), run(code(''))) //有取亂數者會推進種子(本比對之鑑別力, 且n>0時'start1'照常自增)
            })

        }
        else if (name === 'randomIntsNdpRange') {

            //本函數以lodash之sampleSize取樣, 其於載入時取得Math.random
            it(`${name} should not call Math.random when n=0`, function() {
                let code = `let c = 0; Math.random = () => { c++; return 0.5 }; let { default: f } = await import(${JSON.stringify(url(name))}); f(0, 100, 0); f(0, 100, '0'); let n0 = c; f(0, 100, 1); console.log(JSON.stringify([n0, c > n0]))`
                assert.strict.strictEqual(run(code), '[0,true]')
            })

        }
        else {

            //本函數以random()取值, 其序列以載入時之時間為種子: 固定種子後, 先呼叫n=0者其後之值須與未呼叫者相同
            it(`${name} should not consume the random() sequence when n=0`, function() {
                let code = (pre) => `Date.prototype.getTime = () => 42; let { default: f } = await import(${JSON.stringify(url(name))}); ${pre} console.log(JSON.stringify([f(0, 1000000, 3), f(0, 1000000, 3)]))`
                assert.strict.strictEqual(run(code(`f(0, 100, 0); f(0, 100, '0');`)), run(code('')))
                assert.strict.notStrictEqual(run(code(`f(0, 100, 1);`)), run(code(''))) //取樣有耗用序列者可辨(本比對之鑑別力)
            })

        }

    }

    it('randomIntsNdpRange with opt.random should not call it when n=0, and still check opt and the count', function() {
        let calls = 0
        let random = () => {
            calls++
            return 0.5
        }
        assert.strict.deepStrictEqual(randomIntsNdpRange(0, 100, 0, { random }), [])
        assert.strict.strictEqual(calls, 0)
        assert.throws(() => randomIntsNdpRange(0, 100, 0, 'x'), { message: 'invalid opt: must be a readable object' })
        assert.throws(() => randomIntsNdpRange(0, 100, 0, { random: 1 }), { message: 'invalid opt.random: must be a function' })
        assert.throws(() => randomIntsNdpRange(0, 9007199254740991, 0, { random }), { message: 'invalid vend: must make vend - vstart + 1 a safe integer' })
    })

    it('randomIntsNdpRange with n=0 should not build the whole range (large range)', function() {
        let code = `import f from ${JSON.stringify(url('randomIntsNdpRange'))}; console.log(JSON.stringify(f(0, 1e15, 0)))`
        assert.strict.strictEqual(run(code), '[]')
    })

    it('pseudoRandomIntsNdpRange with n=0 should not draw for every value of a large range', function() {
        let code = `import f from ${JSON.stringify(url('pseudoRandomIntsNdpRange'))}; console.log(JSON.stringify(f(0, 1e15, 0, 'abc')))`
        assert.strict.strictEqual(run(code), '[]')
    })

})
