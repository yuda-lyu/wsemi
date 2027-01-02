import assert from 'assert/strict'
import oc from '../src/color.mjs'


//R-COLOR-ARG-01規則7: isColor(c)回傳c是否為可解析之顏色, 有效範圍與toRgba相同(toRgba不拋錯即true), 不拋錯亦不輸出console
describe(`color isColor`, function() {

    //capCon, 執行同步函數並收集console各輸出方法之呼叫, 回傳[函數之回傳值, 呼叫紀錄]
    let capCon = (f) => {
        let ks = ['log', 'info', 'warn', 'error', 'debug']
        let raws = ks.map((k) => console[k])
        let calls = []
        ks.forEach((k) => {
            console[k] = (...args) => calls.push([k, ...args])
        })
        let r
        try {
            r = f()
        }
        finally {
            ks.forEach((k, i) => {
                console[k] = raws[i]
            })
        }
        return [r, calls]
    }

    //throws, toRgba是否拋錯
    let canRgba = (c) => {
        try {
            oc.toRgba(c)
            return true
        }
        catch (err) {
            return false
        }
    }

    let revoked = Proxy.revocable({}, {})
    revoked.revoke()

    let CASES = [
        //規則7: 可解析之字串為true
        [`'red'`, 'red', true],
        [`'RED'`, 'RED', true],
        [`'burntsienna'`, 'burntsienna', true],
        [`'#cd'`, '#cd', true],
        [`'#fff'`, '#fff', true],
        [`'#11223344'`, '#11223344', true],
        [`'rgb(1,2,3)'`, 'rgb(1,2,3)', true],
        [`'hsl(320, 50%, 40%)'`, 'hsl(320, 50%, 40%)', true],
        [`'hsva(320, 100%, 50%, 0.1)'`, 'hsva(320, 100%, 50%, 0.1)', true],
        //規則7: 3種物件且各值有效為true, 可含a
        ['{ r, g, b }', { r: 1, g: 2, b: 3 }, true],
        ['{ r, g, b, a }', { r: 1, g: 2, b: 3, a: 0.5 }, true],
        ['{ h, s, l }', { h: 1, s: 0.2, l: 0.3 }, true],
        ['{ h, s, v }', { h: 1, s: 0.2, v: 0.3 }, true],
        //規則7: 無法解析之字串為false
        [`'zzz'`, 'zzz', false],
        [`'#ggg'`, '#ggg', false],
        [`'#ffff'`, '#ffff', false],
        [`'rgb(1,2)'`, 'rgb(1,2)', false],
        [`''`, '', false],
        [`'   '`, '   ', false],
        [`'currentColor'`, 'currentColor', false],
        [`'var(--a)'`, 'var(--a)', false],
        [`'constructor'`, 'constructor', false],
        //規則7: 分量無效或不足之物件為false
        ['{ r: NaN, g, b }', { r: NaN, g: 1, b: 2 }, false],
        ['{ r, g }', { r: 1, g: 2 }, false],
        ['{ r, g, b, a: "x" }', { r: 1, g: 2, b: 3, a: 'x' }, false],
        ['{}', {}, false],
        //規則7: 非字串亦非物件者為false
        ['null', null, false],
        ['undefined', undefined, false],
        ['0', 0, false],
        ['16711680', 16711680, false],
        ['true', true, false],
        ['[1, 2, 3]', [1, 2, 3], false],
        [`new String('red')`, Object('red'), false],
        [`() => 'red'`, () => 'red', false],
        [`Symbol('red')`, Symbol('red'), false],
        //規則7: 讀取即拋錯者為false, 不拋錯
        ['an object whose getter throws', {
            get r() {
                throw new Error('SENSITIVE')
            },
            g: 1,
            b: 2,
        }, false],
        ['a revoked Proxy', revoked.proxy, false],
    ]

    for (let [label, c, expected] of CASES) {
        it(`should return ${expected} for ${label}, as toRgba does, and print nothing`, function() {
            let [r, logs] = capCon(() => oc.isColor(c))
            assert.deepEqual([r, canRgba(c), logs], [expected, expected, []])
        })
    }

    //規則7: 未給引數同undefined
    it(`should return false when called without an argument`, function() {
        assert.equal(oc.isColor(), false)
    })

    //規則7: 可單獨取出使用, 並可直接作為陣列filter之判定函數(其餘引數不看)
    it(`should work when detached and used as a filter callback`, function() {
        let { isColor } = oc
        assert.deepEqual(['red', 'zzz', '#fff', null].filter(isColor), ['red', '#fff'])
    })

    //規則7: 不更動所給之物件
    it(`should not change the given object`, function() {
        let c = Object.freeze({ h: '50%', s: '12%', v: '8%', a: 0.1 })
        assert.equal(oc.isColor(c), true)
        assert.deepEqual(c, { h: '50%', s: '12%', v: '8%', a: 0.1 })
    })

    //規則7: 有效範圍與toRgba為同一出處, 各分量與寫法之組合逐一相同(前提: 組合內兩種結果皆有)
    it(`should agree with toRgba for every combination of notation and component`, function() {
        let vs = [0, 1, 0.5, 300, -1, '12', '50%', 'x', null, NaN]
        let diffs = []
        let n = { true: 0, false: 0 }
        for (let [k1, k2, k3] of [['r', 'g', 'b'], ['h', 's', 'l'], ['h', 's', 'v']]) {
            for (let v1 of vs) {
                for (let v3 of vs) {
                    for (let c of [{ [k1]: v1, [k2]: 0.2, [k3]: v3 }, { [k1]: 1, [k2]: v1, [k3]: 1, a: v3 }, `${k1}${k2}${k3}(${v1}, 20%, ${v3})`]) {
                        let r = oc.isColor(c)
                        n[r]++
                        if (r !== canRgba(c)) {
                            diffs.push(c)
                        }
                    }
                }
            }
        }
        assert.deepEqual([diffs, n.true > 100, n.false > 100], [[], true, true])
    })

})
