import assert from 'assert/strict'
import domDetect from '../src/domDetect.mjs'
import { play } from './tools/domDetectBackKit.mjs'


//domDetect之延後發出: 自量得至送達之間元素尺寸又改變, 其後改回所報者時再發出一次(R-DOM-DETECT-BACK-01)
//  步驟之寫法見tools/domDetectBackKit.mjs: 'frame'(或輪詢之取樣)之後、1毫秒之前改變尺寸即為待送期間改變; 紀錄之'@'後為監聽器讀到之尺寸


//OPEN, 首次顯示為10x5並已送達
let OPEN = [[10, 5], 'frame', 1]
let FIRST = 'resize 0x0>10x5 larger,larger @10x5'

//RACE, 量得30x5, 送達時為20x5, 其後於下一幀前改回30x5, 再過兩幀
let RACE = [...OPEN, [30, 5], 'frame', [20, 5], 1, [30, 5], 'frame', 1, 'frame', 1]
let TOLD = 'resize 10x5>30x5 larger,- @20x5'
let AGAIN = 'resize 20x5>30x5 larger,- @30x5'

let moved = (r) => r.trace.filter((t) => t.startsWith('moved'))


describe(`domDetect 待送期間尺寸改變又改回(R-DOM-DETECT-BACK-01)`, function() {

    describe(`再發出一次`, function() {

        //規則1、2: 改回者相對比較基準未變, 仍再發出一次, sold為送達時之尺寸, 方向相對於它; resizeWithWindow隨之
        it(`ResizeObserver模式: 改回所報之尺寸後再發出一次, 其sold為送達時之尺寸`, async function() {
            let r = await play(domDetect, {}, RACE)
            assert.deepEqual([r.log, r.used, r.size, r.nWith], [[FIRST, TOLD, AGAIN], '30x5', '30x5', 3])
        })

        //規則3: 改回者ResizeObserver不回報, 故只重新觀察content-box一次; border-box之觀察不動
        it(`ResizeObserver模式: 只重新觀察content-box一次`, async function() {
            let r = await play(domDetect, {}, RACE)
            assert.deepEqual(r.calls, ['unobserve content-box', 'observe content-box'])
        })

        //規則1: 輪詢模式於下一次取樣時比較, 不需重新觀察
        it(`輪詢模式: 於下一次取樣時再發出一次`, async function() {
            let r = await play(domDetect, { mode: 'polling' }, [[10, 5], 20, 1, [30, 5], 19, [20, 5], 1, [30, 5], 20, 20])
            assert.deepEqual([r.log, r.calls], [[FIRST, TOLD, AGAIN], []])
        })

        //規則1: 行內元素由定期量測
        it(`行內元素: 於下一次定期量測時再發出一次`, async function() {
            let r = await play(domDetect, {}, [(api) => {
                api.inline()
                api.size(10, 5)
            }, 20, 1, [30, 5], 19, [20, 5], 1, [30, 5], 20, 20])
            assert.deepEqual(r.log, [FIRST, TOLD, AGAIN])
        })

        //規則2: 兩軸各自判定, 方向只給有差之軸
        it(`各軸各自判定方向`, async function() {
            let f = async (mid) => (await play(domDetect, {}, [...OPEN, [30, 50], 'frame', mid, 1, [30, 50], 'frame', 1])).log[2]
            assert.equal(await f([30, 20]), 'resize 30x20>30x50 -,larger @30x50')
            assert.equal(await f([30, 80]), 'resize 30x80>30x50 -,smaller @30x50')
            assert.equal(await f([40, 20]), 'resize 40x20>30x50 smaller,larger @30x50')
            assert.equal(await f([40, 50]), 'resize 40x50>30x50 smaller,- @30x50')
        })

        //規則2: sold為送達時之完整量測
        it(`sold為送達時之完整量測, snew為改回後者`, async function() {
            let ms = []
            await play(domDetect, {}, [...OPEN, [30, 5, 28, 4], 'frame', [20, 5, 18, 3], 1, [30, 5, 28, 4], 'frame', 1], { onResize: (m) => ms.push(m) })
            let s = (w, h, cw, ch) => ({ offsetWidth: w, offsetHeight: h, clientWidth: cw, clientHeight: ch, windowWidth: 1200, windowHeight: 800, width: w, height: h })
            assert.deepEqual([ms.length, ms[2].sold, ms[2].snew], [3, s(20, 5, 18, 3), s(30, 5, 28, 4)])
        })

        //規則1: 送達時縮為0(仍被繪製)者, 改回時亦同; 未曾量得未顯示, 故不發出hide
        it(`送達時尺寸為0而改回者再發出一次, opt.emitHide為true時不因此發出hide`, async function() {
            for (let opt of [{}, { emitHide: true }]) {
                let r = await play(domDetect, opt, [...OPEN, [30, 5], 'frame', [0, 0], 1, [30, 5], 'frame', 1, 'frame', 1])
                assert.deepEqual(r.log, [FIRST, 'resize 10x5>30x5 larger,- @0x0', 'resize 0x0>30x5 larger,larger @30x5'])
            }
        })

        //規則1: 由refresh量得者亦為延後發出; 其後由refresh量得改回者亦同
        it(`refresh所量得者亦同`, async function() {
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'refresh', [20, 5], 1, [30, 5], 'refresh', 1, 'frame', 1])
            assert.deepEqual(r.log, [FIRST, TOLD, AGAIN])
        })

        //規則7: 觀察事件moved於該次emit之前, 帶同一序號與送達時之尺寸
        it(`opt.onTrace: 送達時尺寸與所報者不同者於emit之前另有moved事件`, async function() {
            let r = await play(domDetect, {}, RACE)
            let i = r.trace.findIndex((t) => t.startsWith('moved'))
            assert.deepEqual([moved(r), r.trace[i + 1]], [['moved seq=2 width=20 height=5'], 'emit seq=2 width=30 height=5 deferred=true'])
            assert.equal(r.trace.includes('emit seq=3 width=30 height=5 deferred=true'), true)
        })

    })

    describe(`不多發`, function() {

        //規則4: 停在送達時之尺寸、或改為第三種尺寸者, 依原規則發出一次, sold仍為上次判定變化時之量測
        it(`未改回者依原規則發出, 不重複`, async function() {
            let f = async (last) => (await play(domDetect, {}, [...OPEN, [30, 5], 'frame', [20, 5], 1, last, 'frame', 1, 'frame', 1])).log
            assert.deepEqual(await f([20, 5]), [FIRST, TOLD, 'resize 30x5>20x5 smaller,- @20x5'])
            assert.deepEqual(await f([50, 5]), [FIRST, TOLD, 'resize 30x5>50x5 larger,- @50x5'])
        })

        //規則4: 依原規則發出後, 送達時之尺寸不再用於比較
        it(`再判定為變化後, 先前送達時之尺寸不再用於比較`, async function() {
            let r = await play(domDetect, { toleranceBounce: 0 }, [...OPEN, [30, 5], 'frame', [20, 5], 1, [50, 5], 'frame', 1, [51, 5], 'frame', 1])
            assert.deepEqual(r.log, [FIRST, TOLD, 'resize 30x5>50x5 larger,- @50x5'])
        })

        //規則5: 送達前改變又已改回者, 監聽器讀到者即所報者
        it(`送達前已改回者沒有moved, 不重新觀察, 不多發`, async function() {
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'frame', [20, 5], [30, 5], 1, 'frame', 1])
            assert.deepEqual([r.log, moved(r), r.calls], [[FIRST, 'resize 10x5>30x5 larger,- @30x5'], [], []])
        })

        //規則5: 之後已再判定變化者由該次發出處理
        it(`待送期間已再判定為變化者, 較早之發出不處理`, async function() {
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'frame', [40, 5], 'frame', 1, 'frame', 1])
            assert.deepEqual([r.log, moved(r), r.calls], [[FIRST, 'resize 10x5>30x5 larger,- @40x5', 'resize 30x5>40x5 larger,- @40x5'], [], []])
        })

        //規則6: 監聽器改變自身尺寸於送達時之量測之後, 不屬此情形
        it(`監聽器內改變自身尺寸者不多發`, async function() {
            let n = 0
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'frame', 1, 'frame', 1, 'frame', 1, 'frame', 1], {
                onResize: (m, api) => {
                    n++
                    if (n === 2) {
                        api.size(20, 5)
                    }
                },
            })
            assert.deepEqual([r.log, moved(r), r.calls], [[FIRST, 'resize 10x5>30x5 larger,- @30x5', 'resize 30x5>20x5 smaller,- @20x5'], [], []])
        })

        //規則8: clear後不發出亦不重新觀察
        it(`clear後不再發出; 於監聽器內clear亦同`, async function() {
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'frame', [20, 5], 1, [30, 5], 'clear', 'frame', 1])
            assert.deepEqual(r.log, [FIRST, TOLD])
            r = await play(domDetect, {}, RACE, { onResize: (m, api) => m.snew.width === 30 && api.d.clear() })
            assert.deepEqual(r.log, [FIRST, TOLD])
        })

        //規則8: 送達時另行量測之期間(觀察事件moved、opt.getSize)呼叫clear者亦同; 對照: 不呼叫者得TOLD與AGAIN
        it(`於moved事件或opt.getSize之內clear者, 該次亦不發出emit、resize與resizeWithWindow, 不重新觀察`, async function() {
            let r = await play(domDetect, {}, RACE, { onTrace: (e, api) => e.type === 'moved' && api.d.clear() })
            assert.deepEqual([r.log, r.nWith, r.calls, r.trace[r.trace.length - 1]], [[FIRST], 1, [], 'moved seq=2 width=20 height=5'])
            let n = 0
            let d = null
            let getSize = (e) => {
                n++
                if (d !== null && e.offsetWidth === 20) {
                    d.clear()
                }
                return { width: e.offsetWidth, height: e.offsetHeight }
            }
            r = await play(domDetect, { getSize }, [...OPEN, (api) => {
                d = api.d
            }, ...RACE.slice(OPEN.length)])
            assert.deepEqual([r.log, r.nWith, r.calls, n > 0], [[FIRST], 1, [], true])
            assert.equal(r.trace.some((t) => t.startsWith('emit seq=2')), false)
        })

        //規則3: 已改為觀察另一元素者, 其首次回報即會比較, 不重新觀察
        it(`送達前已改為觀察另一元素者不重新觀察`, async function() {
            let r = await play(domDetect, { watchIdentity: true }, [...OPEN, [30, 5], 'frame', [20, 5], 'swap', 'dom', 1, 'frame', 1])
            assert.deepEqual(r.calls, ['unobserve border-box', 'unobserve content-box', 'observe border-box', 'observe content-box'])
            assert.deepEqual([moved(r).length, r.log], [1, [FIRST, TOLD, 'resize 30x5>20x5 smaller,- @20x5']])
        })

    })

    describe(`連續次數之上限`, function() {

        //k次[量得30、送達時20、改回30]; 每次皆由前一次之再發出所接續, 其間量得之尺寸未變
        let again = (k) => Array.from({ length: k }, () => [[20, 5], 1, [30, 5], 'frame']).flat()

        //規則6: 首次之後最多再發出10次
        it(`每次送達時皆與所報者不同而其後皆改回者, 最多連續再發出10次`, async function() {
            let f = async (opt, k) => {
                let r = await play(domDetect, opt, [...OPEN, [30, 5], 'frame', ...again(k), 1, 'frame', 1])
                return [r.log.length - 2, r.calls.length / 2]
            }
            assert.deepEqual([await f({}, 9), await f({}, 10), await f({}, 15)], [[9, 9], [10, 10], [10, 10]])
            assert.deepEqual([await f({ getBase: 'used' }, 10), await f({ getBase: 'used' }, 15)], [[10, 10], [10, 10]])
        })

        //規則6: 量得之尺寸確有改變者重新計次
        it(`量得其他尺寸者重新計次`, async function() {
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'frame', ...again(8), [20, 5], 1, [50, 5], 'frame', [20, 5], 1, [30, 5], 'frame', ...again(8), 1])
            assert.equal(r.log.filter((t) => t.startsWith('resize 20x5>30x5')).length, 16)
        })

        //規則6: 某次送達時與所報者相同者重新計次(getBase恆與元素不同者, 尺寸未變亦判定為變化)
        it(`送達時與所報者相同者重新計次`, async function() {
            let opt = { getBase: () => ({ width: 1, height: 1 }) }
            let f = async (k) => (await play(domDetect, opt, [...OPEN, [30, 5], 'frame', ...again(8), 1, 'refresh', ...again(k), 1])).calls.length / 2
            assert.deepEqual([await f(8), await f(10), await f(15)], [16, 18, 18]) //其後仍以10次為限
        })

    })

    describe(`與其他選項並用`, function() {

        //規則9: sync為true者維持原行為, 含其節流之後續與refresh之延後發出; 亦不多量測
        it(`opt.sync為true者維持原行為`, async function() {
            let size = (p) => ({ width: p.offsetWidth, height: p.offsetHeight })
            let r = await play(domDetect, { sync: true, getSize: size }, RACE)
            assert.deepEqual([r.log, moved(r), r.calls, r.nSize], [[FIRST, 'resize 10x5>30x5 larger,- @30x5'], [], [], 4])
            r = await play(domDetect, { sync: true }, [...OPEN, [30, 5], 'refresh', [20, 5], 1, [30, 5], 'refresh', 1])
            assert.deepEqual([r.log, moved(r)], [[FIRST, TOLD], []])
            r = await play(domDetect, { sync: true, throttle: 5 }, [[10, 5], 'frame', [30, 5], 'frame', [20, 5], 6, [30, 5], 'frame', 6])
            assert.deepEqual([r.log, moved(r)], [[FIRST, TOLD], []])
        })

        //規則9: 節流之後續發出亦為延後發出; 改回之再發出同受節流
        it(`opt.throttle: 節流之後續發出亦同, 再發出者亦受節流`, async function() {
            let r = await play(domDetect, { throttle: 50 }, [[10, 5], 'frame', 1, [30, 5], 'frame', 48, [20, 5], 2, [30, 5], 'frame', 60])
            assert.deepEqual(r.log, [FIRST, TOLD, AGAIN])
            let steps = [[30, 5], 'frame', [20, 5], 1, [30, 5], 'frame', 48]
            r = await play(domDetect, { throttle: 50 }, steps)
            assert.deepEqual(r.log, ['resize 0x0>30x5 larger,larger @20x5'])
            r = await play(domDetect, { throttle: 50 }, [...steps, 3])
            assert.deepEqual(r.log, ['resize 0x0>30x5 larger,larger @20x5', AGAIN])
        })

        //規則9: 有給getBase者以使用端之尺寸比較, 只使其再比較
        it(`opt.getBase: 依送達時讀到之尺寸套用者再發出一次; 依事件所報者套用者已一致, 不發出`, async function() {
            let r = await play(domDetect, { getBase: 'used' }, RACE)
            assert.deepEqual([r.log, r.calls.length], [[FIRST, TOLD, 'resize 30x5>30x5 larger,- @30x5'], 2])
            r = await play(domDetect, { getBase: 'told' }, RACE)
            assert.deepEqual([r.log, r.calls.length], [[FIRST, TOLD], 2])
            assert.deepEqual(r.trace.filter((t) => t.startsWith('skip')), []) //不判定為變化, 而非判定後才略過
        })

        //規則9: 以getSize之尺寸判定; 呼叫次數為量測4次(兩種盒各回報2次)與延後發出2次
        it(`opt.getSize: 依其回傳判定, 每次延後發出多量測一次`, async function() {
            let size = (p) => ({ width: p.clientWidth, height: p.clientHeight })
            let r = await play(domDetect, { getSize: size }, [[10, 5], 'frame', 1, [10, 5, 30, 5], 'frame', [10, 5, 20, 5], 1, [10, 5, 30, 5], 'frame', 1])
            assert.deepEqual(r.log, [FIRST, TOLD, AGAIN])
            r = await play(domDetect, { getSize: size }, [[10, 5], 'frame', 1, [30, 5], 'frame', [40, 5, 30, 5], 1, [30, 5], 'frame', 1])
            assert.deepEqual([r.log, moved(r), r.nSize], [[FIRST, 'resize 10x5>30x5 larger,- @30x5'], [], 6])
        })

        //規則9: 容許誤差內之差依toleranceBounce; 為0時一律不發出, 界線為恰等於容許誤差
        it(`opt.tolerancePixel與opt.toleranceBounce: 容許誤差內之差於toleranceBounce為0時不發出, 否則照發`, async function() {
            let f = async (opt, mid) => (await play(domDetect, opt, [...OPEN, [30, 5], 'frame', [mid, 5], 1, [30, 5], 'frame', 1])).log.slice(2)
            assert.deepEqual(await f({ toleranceBounce: 0 }, 29), [])
            assert.deepEqual(await f({ toleranceBounce: 0 }, 28), ['resize 28x5>30x5 larger,- @30x5'])
            assert.deepEqual(await f({ toleranceBounce: 0, tolerancePixel: 3 }, 33), [])
            assert.deepEqual(await f({ toleranceBounce: 0, tolerancePixel: 3 }, 34), ['resize 34x5>30x5 smaller,- @30x5'])
            assert.deepEqual(await f({}, 29), ['resize 29x5>30x5 larger,- @30x5'])
        })

        //規則9: 已因來回跳動(連續反向2次)而不判定之軸, 容許誤差內之差亦不發出, 超過者仍發出; 事件由另一軸之改變觸發
        it(`已視為來回回授之軸, 容許誤差內之差不發出`, async function() {
            let f = async (toleranceBounce, mid) => (await play(domDetect, { toleranceBounce }, [...OPEN, [30, 5], 'frame', 1, [31, 5], 'frame', 1, [30, 5], 'frame', 1, [31, 20], 'frame', [mid, 20], 1, [31, 20], 'frame', 1])).log.filter((t) => t.startsWith(`resize ${mid}x20`))
            assert.deepEqual([await f(2, 30), await f(2, 32)], [[], []])
            assert.deepEqual(await f(2, 29), ['resize 29x20>31x20 larger,- @31x20'])
            assert.deepEqual(await f(3, 30), ['resize 30x20>31x20 larger,- @31x20'])
        })

        //規則9: 已因單向回授(容許誤差內同向連續發出10次)而不判定之軸亦同
        it(`已視為單向回授之軸, 容許誤差內之差不發出`, async function() {
            let f = async (k, mid) => {
                let steps = Array.from({ length: k }, (v, i) => [[31 + i, 5], 'frame', 1]).flat()
                return (await play(domDetect, {}, [...OPEN, [30, 5], 'frame', 1, ...steps, [30 + k, 20], 'frame', [30 + k + mid, 20], 1, [30 + k, 20], 'frame', 1])).log.slice(2 + k + 1)
            }
            assert.deepEqual(await f(10, 1), [])
            assert.deepEqual(await f(10, 2), ['resize 42x20>40x20 smaller,- @40x20'])
            assert.deepEqual(await f(9, 1), ['resize 40x20>39x20 smaller,- @39x20'])
        })

        //規則4: 改回後之差在容許誤差內而不判定者, 送達時之尺寸續留供其後之量測比較: 監聽器之版面仍依其讀到者
        it(`尚未再判定為變化前, 其後之量測皆與送達時之尺寸比較`, async function() {
            let r = await play(domDetect, { toleranceBounce: 0 }, [...OPEN, [31, 5], 'frame', [30, 5], 1, [31, 5], 'frame', 1, [32, 5], 'frame', 1])
            assert.deepEqual(r.log.slice(2), ['resize 30x5>32x5 larger,- @32x5'])
        })

        //規則1: 送達時已不被繪製者維持原規則(略過並重新觀察), 再顯示時發出
        it(`送達時已隱藏者維持原規則`, async function() {
            let r = await play(domDetect, {}, [...OPEN, [30, 5], 'frame', 'hide', 1, 'show', 'frame', 1, 'frame', 1])
            assert.deepEqual([r.log, moved(r)], [[FIRST, 'resize 0x0>30x5 larger,larger @30x5'], []])
        })

        //規則1: 有送達時之尺寸而其後隱藏者, 依原規則於再顯示時發出一次
        it(`送達後隱藏者只於再顯示時發出一次; opt.emitHide為true時照發hide`, async function() {
            let steps = [...OPEN, [30, 5], 'frame', [20, 5], 1, [30, 5], 'hide', 'frame', 1, 'show', 'frame', 1, 'frame', 1]
            let r = await play(domDetect, {}, steps)
            assert.deepEqual(r.log, [FIRST, TOLD, 'resize 0x0>30x5 larger,larger @30x5'])
            r = await play(domDetect, { emitHide: true }, steps)
            assert.deepEqual(r.log, [FIRST, TOLD, 'hide 30x5>0x0', 'resize 0x0>30x5 larger,larger @30x5'])
        })

        //規則1: 量得未顯示者不與送達時之尺寸比較(取不到元素而發出hide後, 再出現而尺寸為0)
        it(`其後量得未顯示者不判定為變化`, async function() {
            let r = await play(domDetect, { emitHide: true }, [...OPEN, [30, 5], 'frame', [20, 5], 1, 'remove', 'refresh', 1, 'insert', [0, 0], 'refresh', 1])
            assert.deepEqual(r.log, [FIRST, TOLD, 'hide 30x5>0x0'])
            assert.deepEqual(r.trace.slice(-1), ['check source=refresh found=true width=0 height=0 changed=false seq=null'])
        })

    })

})
