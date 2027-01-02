import assert from 'assert/strict'
import interp1 from '../src/interp1.mjs'
import getOptReader from '../src/getOptReader.mjs'


//規格: sgud/rule/rulebook_helper.md R-INTERP-JUMP-01 與 interp1 之 JSDoc opt.dupX (1)～(7); 各案標明對應之規則
//  期望值由規則手算(x、y皆取二進位可精確表示之值, 各點之y相異, 看值即知取自哪一點), 不取自現行輸出


//T, [名稱, ps(由小到大), mode, 其他opt, px, 期望值]; 'out'為超出範圍
let mid2 = [[0, 0], [2, 8], [2, 20], [4, 28], [8, 44]]
let mid4 = [[0, 0], [2, 8], [2, 100], [2, -100], [2, 20], [4, 28], [8, 44]]
let start2 = [[2, 8], [2, 20], [4, 28]]
let start4 = [[2, 8], [2, 100], [2, -100], [2, 20], [4, 28]]
let end2 = [[0, 0], [2, 8], [2, 20]]
let end3 = [[0, 0], [2, 8], [2, 100], [2, 20]]
let all2 = [[2, 8], [2, 20]]
let all3 = [[2, 8], [2, 100], [2, 20]]
let two = [[0, 0], [2, 8], [2, 20], [4, 28], [4, 60], [6, 64]]
let T = [

    //規則(3)
    ['linear, 2 points in the middle', mid2, 'linear', {}, [-1, 0, 1, 2, 3, 4, 6, 8, 9], ['out', 0, 4, 8, 24, 28, 36, 44, 'out']],
    ['linear, 4 points in the middle', mid4, 'linear', {}, [1, 2, 3, 4], [4, 8, 24, 28]],
    ['linear, 2 points at the start', start2, 'linear', {}, [1, 2, 3, 4], ['out', 8, 24, 28]],
    ['linear, 4 points at the start', start4, 'linear', {}, [1, 2, 3, 4], ['out', 8, 24, 28]],
    ['linear, 2 points at the end', end2, 'linear', {}, [1, 2, 3], [4, 8, 'out']],
    ['linear, 3 points at the end', end3, 'linear', {}, [1, 2, 3], [4, 8, 'out']],
    ['linear, every x the same (2)', all2, 'linear', {}, [1, 2, 3], ['out', 8, 'out']],
    ['linear, every x the same (3)', all3, 'linear', {}, [1, 2, 3], ['out', 8, 'out']],
    ['linear, two jumps', two, 'linear', {}, [1, 2, 3, 4, 5, 6], [4, 8, 24, 28, 62, 64]],

    //規則(4)
    ['stairs, 2 points in the middle', mid2, 'stairs', {}, [-1, 0, 1, 1.5, 2, 2.5, 3, 3.5, 4, 6, 7, 8, 9], ['out', 0, 0, 8, 8, 20, 20, 28, 28, 28, 44, 44, 'out']],
    ['stairs, 4 points in the middle', mid4, 'stairs', {}, [1, 1.5, 2, 2.5, 3, 3.5], [0, 8, 8, 20, 20, 28]],
    ['stairs, 2 points at the start', start2, 'stairs', {}, [1, 2, 2.5, 3.5], ['out', 8, 20, 28]],
    ['stairs, 4 points at the start', start4, 'stairs', {}, [1, 2, 2.5, 3.5], ['out', 8, 20, 28]],
    ['stairs, 2 points at the end', end2, 'stairs', {}, [0.5, 1.5, 2, 3], [0, 8, 8, 'out']],
    ['stairs, every x the same (3)', all3, 'stairs', {}, [1, 2, 3], ['out', 8, 'out']],
    ['stairs, two jumps', two, 'stairs', {}, [1.5, 2, 2.5, 3.5, 4, 4.5, 5.5], [8, 8, 20, 28, 28, 60, 64]],
    ['stairs, xMin and xMax, jump at the start', start4, 'stairs', { xMin: 0, xMax: 6 }, [-1, 0, 1.5, 2, 2.5, 3.5, 6, 7], ['out', 8, 8, 8, 20, 28, 28, 'out']],
    ['stairs, xMin and xMax, jump at the end', end3, 'stairs', { xMin: '-2', xMax: '4' }, [-3, -2, 0.5, 1.5, 2, 2.5, 4, 5], ['out', 0, 0, 8, 8, 20, 20, 'out']],
    ['stairs, xMin and xMax, every x the same', all3, 'stairs', { xMin: 0, xMax: 4 }, [0, 1.5, 2, 2.5, 4], [8, 8, 8, 20, 20]],
    ['stairs, xMin and xMax equal to the jump', all2, 'stairs', { xMin: 2, xMax: 2 }, [1, 2, 3], ['out', 8, 'out']],

    //規則(5)
    ['blocks, 2 points in the middle', mid2, 'blocks', {}, [-1, 0, 1, 2, 3, 4, 5, 8, 9], ['out', 8, 8, 8, 28, 28, 44, 44, 'out']],
    ['blocks, 4 points in the middle', mid4, 'blocks', {}, [1, 2, 3, 4], [8, 8, 28, 28]],
    ['blocks, 2 points at the start', start2, 'blocks', {}, [1, 2, 3, 4], ['out', 20, 28, 28]],
    ['blocks, 4 points at the start', start4, 'blocks', {}, [1, 2, 3, 4], ['out', 20, 28, 28]],
    ['blocks, 3 points at the end', end3, 'blocks', {}, [0, 1, 2, 3], [8, 8, 8, 'out']],
    ['blocks, every x the same (2)', all2, 'blocks', {}, [1, 2, 3], ['out', 20, 'out']],
    ['blocks, every x the same (3)', all3, 'blocks', {}, [1, 2, 3], ['out', 20, 'out']],
    ['blocks, two jumps', two, 'blocks', {}, [1, 2, 3, 4, 5, 6], [8, 8, 28, 28, 64, 64]],

]

let modes = ['linear', 'stairs', 'blocks']
let dup = (i) => ({ err: `invalid ps[${i}]: must have a distinct x` })
let mono = { err: 'invalid ps: must be monotonic in x' }
let brief = (rs) => rs.map((v) => (typeof v === 'number' ? v : (v.err === 'out of x-range' ? 'out' : v.err)))


describe(`interp1 opt.dupX`, function() {

    describe(`behaviour table of 'jump'`, function() {

        for (let [name, ps, mode, more, px, want] of T) {
            let opt = { mode, dupX: 'jump', ...more }

            it(`${name} [rules 2 to 5]`, function() {
                assert.deepEqual(brief(interp1(ps, px, opt)), want)
            })

            it(`${name}: a single px gives the same values as an array px`, function() {
                assert.deepEqual(brief(px.map((x) => interp1(ps, x, opt))), want)
            })
        }

        it(`points given from large to small x give the same results [rule 1]`, function() {
            let n = 0
            for (let [name, ps, mode, more, px, want] of T) {
                if (ps === all2 || ps === all3) {
                    continue //全部之x皆相同者依給定順序, 另見下一案
                }
                assert.deepEqual(brief(interp1([...ps].reverse(), px, { mode, dupX: 'jump', ...more })), want, name)
                n++
            }
            assert.equal(n, 21) //前提: 迴圈確有執行(全部28列, 其中7列之x全部相同)
        })

        it(`uses the given order when every x is the same [rule 1]`, function() {
            let rev = [...all3].reverse() //組首為20, 組末為8
            assert.equal(interp1(rev, 2, { dupX: 'jump' }), 20)
            assert.equal(interp1(rev, 2, { dupX: 'jump', mode: 'stairs' }), 20)
            assert.equal(interp1(rev, 2, { dupX: 'jump', mode: 'blocks' }), 8)
        })

        it(`approaches the first point from the left and the last point from the right [rules 3 to 5]`, function() {
            let e = 2 ** -30
            for (let ps of [mid2, mid4, [...mid4].reverse()]) {
                let near = (mode) => interp1(ps, [2 - e, 2, 2 + e], { mode, dupX: 'jump' })
                let [a, b, c] = near('linear')
                assert.ok(a < 8 && 8 - a < 1e-7, 'left limit')
                assert.equal(b, 8)
                assert.ok(c > 20 && c - 20 < 1e-7, 'right limit')
                assert.deepEqual(near('stairs'), [8, 8, 20])
                assert.deepEqual(near('blocks'), [8, 8, 28])
            }
        })

        it(`exactly on the jump the value is the y of the first point itself, without rounding [rule 3]`, function() {
            for (let i = 1; i <= 200; i++) {
                let y = Math.sqrt(i) * 7.3 //不能以二進位精確表示之值, 經內插算式者多有末位之差
                let ps = [[i * 0.1, 0.3], [i * 0.1 + 0.7, y], [i * 0.1 + 0.7, -y], [i * 0.1 + 1.3, 6]]
                assert.equal(interp1(ps, i * 0.1 + 0.7, { dupX: 'jump' }), y)
            }
        })

        it(`points between the first and the last of the same x change nothing [rule 2]`, function() {
            for (let mode of modes) {
                for (let [few, many] of [[mid2, mid4], [start2, start4], [end2, end3], [all2, all3]]) {
                    let px = [0, 1, 1.5, 2, 2.5, 3, 4]
                    let want = interp1(few, px, { mode, dupX: 'jump' })
                    assert.equal(typeof want[3], 'number') //前提: 有算出值
                    assert.deepEqual(interp1(many, px, { mode, dupX: 'jump' }), want)
                }
            }
        })

        it(`gives the y of the first point without rounding at a jump, and keeps the formula at the other points [rule 3]`, function() {
            //(3*0.1)/3之捨入誤差使算式所得不等於0.1
            let byFormula = (3 * 0.1) / 3
            assert.notEqual(byFormula, 0.1)
            for (let ps of [[[0, 0], [3, 0.1], [3, 5]], [[0, 0], [3, 0.1], [3, 5], [4, 6]]]) { //跳躍點於尾端、中間
                assert.equal(interp1(ps, 3, { dupX: 'jump' }), 0.1)
            }
            assert.equal(interp1([[0, 0], [3, 0.1], [4, 5], [4, 6]], 3, { dupX: 'jump' }), byFormula)
            assert.equal(interp1([[0, 0], [3, 0.1], [4, 5]], 3), byFormula) //未給者維持現行
        })

        it(`gives the points that were used in data.ps when px is out of range [rule 2]`, function() {
            let want = [{ x: 0, y: 0 }, { x: 2, y: 8 }, { x: 2, y: 20 }, { x: 4, y: 28 }, { x: 8, y: 44 }]
            for (let ps of [mid4, [...mid4].reverse()]) {
                assert.deepEqual(interp1(ps, 9, { dupX: 'jump' }), {
                    err: 'out of x-range',
                    msg: 'invalid px: must be within the x range of ps',
                    data: { ps: want, x: 9, xmin: 0, xmax: 8 },
                })
            }
        })

    })

    describe(`forms of ps and px`, function() {

        it(`accepts number strings, objects, other keys and points to be dropped between equal x [rule 6]`, function() {
            let px = [1, 1.5, 2, 2.5, 3, 4]
            for (let mode of modes) {
                let opt = { mode, dupX: 'jump' }
                let want = interp1(mid2, px, opt)
                assert.ok(want.every((v) => typeof v === 'number'), 'numbers only')
                let strs = [['0', '0'], [2, 8], [' 2 ', '20'], ['4.0', 28], [8, 44]]
                assert.deepEqual(interp1(strs, px, opt), want, 'strings')
                assert.deepEqual(interp1(mid2.map(([x, y]) => ({ x, y })), px, opt), want, 'objects')
                assert.deepEqual(interp1(mid2.map(([a, b]) => ({ a, b })), px, { ...opt, keyX: 'a', keyY: 'b' }), want, 'other keys')
                let dirty = [[0, 0], [2, 8], [2, 'abc'], [NaN, 5], null, [2, 20], [4, 28], [8, 44]]
                assert.deepEqual(interp1(dirty, px, opt), want, 'dropped points')
            }
        })

        it(`treats 0 and -0 as the same x, and neighbouring numbers as different x [rule 6]`, function() {
            assert.deepEqual(interp1([[-2, 1], [-0, 3], [0, 9], [2, 11]], [-1, 0, -0, 1], { dupX: 'jump' }), [2, 3, 3, 10])
            let b = 2 + 2 ** -51 //2之下一個雙精度數
            assert.ok(b > 2)
            assert.deepEqual(interp1([[0, 0], [2, 8], [b, 20]], [2, b], { dupX: 'jump' }), [8, 20])
        })

        it(`accepts every form of px, and keeps invalid elements in place`, function() {
            let r = interp1(mid2, ['2', [3], { x: 1 }, 'abc', 9], { dupX: 'jump' })
            assert.deepEqual(r.slice(0, 4), [8, 24, 4, { err: 'invalid px[3]: must be a valid number' }])
            assert.equal(r[4].msg, 'invalid px[4]: must be within the x range of ps')
            assert.deepEqual(interp1(mid2, [], { dupX: 'jump' }), [])
            assert.deepEqual(interp1(mid2, 'abc', { dupX: 'jump' }), { err: 'invalid px: must be a valid number or an array' })
        })

        it(`does not change the given points`, function() {
            let ps = Object.freeze([...mid4].reverse().map((p) => Object.freeze([...p])))
            let was = JSON.stringify(ps)
            assert.equal(interp1(ps, 3, { dupX: 'jump' }), 24)
            assert.equal(JSON.stringify(ps), was)
        })

    })

    describe(`ps that is still rejected`, function() {

        it(`rejects x that is not monotonic, with the duplicates before or after the turn [rule 1]`, function() {
            for (let mode of modes) {
                let opt = { mode, dupX: 'jump' }
                assert.deepEqual(interp1([[1, 1], [1, 2], [3, 3], [2, 4]], 2, opt), mono)
                assert.deepEqual(interp1([[1, 1], [3, 3], [2, 4], [2, 5]], [2], opt), mono)
                assert.deepEqual(interp1([[1, 1], [2, 2], [2, 3], [1, 4]], 1, opt), mono)
                assert.deepEqual(interp1([[3, 1], [1, 2], [1, 3], [2, 4]], 1, opt), mono)
            }
        })

        it(`keeps the other checks of ps and of xMin, xMax`, function() {
            let opt = { mode: 'stairs', dupX: 'jump' }
            assert.equal(interp1([[2, 1], [2, 'a']], 2, opt).err, 'invalid ps: must have at least 2 points')
            assert.deepEqual(interp1(start2, 3, { ...opt, xMin: 3 }), { err: 'invalid opt.xMin: must be <= the smallest x of ps' })
            assert.deepEqual(interp1(end2, 1, { ...opt, xMax: 1 }), { err: 'invalid opt.xMax: must be >= the largest x of ps' })
        })

    })

    describe(`not given, invalid or unreadable`, function() {

        it(`rejects duplicate x as before when it is not given`, function() {
            for (let mode of modes) {
                for (let opt of [{ mode }, { mode, dupX: undefined }, { mode, dupX: null }]) {
                    assert.deepEqual(interp1(mid2, 2, opt), dup(2))
                    assert.deepEqual(interp1(mid2, [1, 2], opt), dup(2))
                    assert.deepEqual(interp1(start2, 2, opt), dup(1))
                }
            }
            assert.deepEqual(interp1(mid2, 2), dup(2))
            assert.deepEqual(interp1(mid2, 2, null), dup(2))
        })

        it(`treats every other value as not given`, function() {
            for (let dupX of ['', 'JUMP', 'jump ', 'first', 'linear', true, false, 1, 0, NaN, {}, ['jump'], () => 'jump', Symbol('jump')]) {
                assert.deepEqual(interp1(mid2, 2, { dupX }), dup(2))
            }
        })

        it(`treats a getter that throws as not given, and reads own fields only [rule 7]`, function() {
            let n = 0
            let opt = {
                get dupX() {
                    n++
                    throw new Error('secret')
                },
            }
            assert.deepEqual(interp1(mid2, 2, opt), dup(2))
            assert.equal(n, 1)
            assert.deepEqual(interp1(mid2, 2, Object.create({ dupX: 'jump' })), dup(2))
        })

        it(`reads the option once per call, and only when x has duplicates [rule 7]`, function() {
            let n = 0
            let opt = {
                get dupX() {
                    n++
                    return 'jump'
                },
            }
            assert.deepEqual(interp1([[0, 0], [2, 8]], [0, 1, 2], opt), [0, 4, 8])
            assert.equal(n, 0)
            assert.deepEqual(interp1(mid2, [1, 2, 3], opt), [4, 8, 24])
            assert.equal(n, 1)
        })

        it(`reads the other options as before when it is not given`, function() {
            let log = []
            let track = (o) => new Proxy(o, {
                get(t, k) {
                    log.push(k)
                    return t[k]
                },
            })
            interp1(mid2, 2, track({ mode: 'stairs', xMin: 0 }))
            assert.deepEqual(log, ['keyX', 'keyY'])
            log = []
            interp1([[0, 0], [2, 8]], [1, 2], track({ mode: 'stairs', xMin: 0 }))
            assert.deepEqual(log, ['keyX', 'keyY', 'keyX', 'mode', 'xMin', 'xMax', 'xMin', 'xMax'])
        })

        it(`changes nothing when no x is repeated [rule 7]`, function() {
            let px = [-1, 0, 0.5, 1, 1.5, 2, 3, 4, 5]
            for (let mode of modes) {
                for (let ps of [[[0, 0], [2, 8], [4, 28]], [[4, 28], [2, 8], [0, 0]]]) {
                    for (let more of [{}, { xMin: -2, xMax: 6 }]) {
                        let want = interp1(ps, px, { mode, ...more })
                        for (let dupX of ['jump', 'bad']) {
                            assert.deepEqual(interp1(ps, px, { mode, dupX, ...more }), want)
                        }
                    }
                }
            }
        })

    })

    describe(`opt.debug`, function() {

        let run = (ps, opt) => {
            getOptReader.resetWarned()
            let logs = []
            let funLog = (msg, info) => {
                logs.push([msg, info])
            }
            let rs = [1, 2].map(() => interp1(ps, 2, { ...opt, funLog }))
            return { rs, logs }
        }
        let warn = [[`[wsemi interp1] invalid opt.dupX: must be 'jump', using default null`, { fn: 'wsemi interp1', reason: 'invalid', key: 'dupX' }]]

        after(function() {
            getOptReader.resetWarned()
        })

        it(`warns once about an invalid value, without showing it`, function() {
            let { rs, logs } = run(mid2, { dupX: 'my-secret', debug: true })
            assert.deepEqual(rs, [dup(2), dup(2)])
            assert.deepEqual(logs, warn)
        })

        it(`does not warn without debug, for a valid or missing value, or when no x is repeated`, function() {
            assert.deepEqual(run(mid2, { dupX: 'bad' }).logs, [])
            assert.deepEqual(run(mid2, { dupX: 'bad', debug: 'true' }).logs, [])
            assert.deepEqual(run(mid2, { debug: true }).logs, [])
            assert.deepEqual(run(mid2, { dupX: 'jump', debug: true }), { rs: [8, 8], logs: [] })
            assert.deepEqual(run([[0, 0], [2, 8]], { dupX: 'bad', debug: true }), { rs: [8, 8], logs: [] })
        })

    })

})
