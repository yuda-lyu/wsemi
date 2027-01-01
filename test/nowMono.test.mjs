import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import nowMono, { nowMonoMs } from '../src/_nowMono.mjs'
import alive from '../src/alive.mjs'
import cache from '../src/cache.mjs'
import cacheSt from '../src/cacheSt.mjs'
import debounce from '../src/debounce.mjs'
import pmDebounce from '../src/pmDebounce.mjs'
import { removeTmpFolder } from '../src/_execTmpFolder.mjs'
import { useFakeClock } from './tools/timeKit.mjs'


//規格: R-TIME-MONO-01, 函數內[經過多久]之判斷一律以單調時鐘相減, 系統時鐘被調整(校時、手動改時間)時離線、過期、防抖、逾時之判定不提早亦不延後
//  測試以假時鐘推進, 並以clock.shiftWall只移動Date.now(計時器與performance.now不動); 修前以Date.now相減者, 往回撥即延後至時鐘追上才判定
let HOUR = 3600 * 1000


//withClock, 於假時鐘下執行f(clock), 結束必還原
async function withClock(f) {
    let clock = useFakeClock(HOUR * 24 * 365)
    try {
        return await f(clock)
    }
    finally {
        clock.restore()
    }
}


describe(`nowMono`, function() {

    //測試工具本身: 先明確還原而於finally再還原一次者, 第二次不得把假時鐘留在真正之Date(其後各檔之等待迴圈即以停住之時刻判逾時)
    it(`useFakeClock should give the real clock back even when restore is called twice`, function() {
        let o0 = { Date, now: Date.now, perfNow: performance.now, setTimeout }
        let clock = useFakeClock(HOUR)
        clock.shiftWall(-HOUR)
        clock.restore()
        clock.restore()
        let o1 = { Date, now: Date.now, perfNow: performance.now, setTimeout }
        assert.deepEqual(Object.keys(o0).filter((k) => o0[k] !== o1[k]), [])
    })

    it(`should return milliseconds that do not follow Date.now, and nowMonoMs should return whole milliseconds`, async function() {
        await withClock(async (clock) => {
            let a = [nowMono(), nowMonoMs()]
            clock.shiftWall(-HOUR)
            let b = [nowMono(), nowMonoMs()]
            await clock.advance(7)
            let c = [nowMono(), nowMonoMs()]
            assert.deepStrictEqual([b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]], [0, 0, 7, 7])
        })
        assert.deepStrictEqual([Number.isInteger(nowMonoMs()), nowMonoMs() <= nowMono()], [true, true])
    })

    //shift: 系統時鐘之移動量, 0為對照(未移動時之結果即應有之結果)
    for (let shift of [0, -HOUR, HOUR]) {
        let lab = shift === 0 ? 'the system clock is not changed' : `the system clock is moved ${shift < 0 ? 'back' : 'forward'} by an hour`

        it(`alive should send leave after opt.timeAlive when ${lab}`, async function() {
            await withClock(async (clock) => {
                let ms = []
                let o = alive({ timeAlive: 200, timeDetect: 10 })
                o.on('message', (m) => ms.push(m.eventName))
                o.trigger('a', {})
                await clock.advance(50)
                clock.shiftWall(shift)
                await clock.advance(100)
                let before = ms.slice()
                await clock.advance(150)
                o.clear()
                assert.deepStrictEqual([before, ms], [['enter'], ['enter', 'leave']])
            })
        })

        it(`cache should run fun again only after timeExpired when ${lab}`, async function() {
            await withClock(async (clock) => {
                let n = 0
                let oc = cache()
                let o = { fun: async () => ++n, inputs: [], timeExpired: 200 }
                let vs = [await oc.getProxy('k', o)]
                clock.shiftWall(shift)
                await clock.advance(100)
                vs.push(await oc.getProxy('k', o))
                await clock.advance(150)
                vs.push(await oc.getProxy('k', o))
                oc.clear()
                assert.deepStrictEqual(vs, [1, 1, 2])
            })
        })

        it(`cache should remove an expired key at the next sweep when ${lab}`, async function() {
            await withClock(async (clock) => {
                let es = []
                let oc = cache({ timeSweep: 100, onTrace: (e) => es.push(e) })
                let o = { fun: async () => 'v', inputs: [], timeExpired: 100, removeWhenExpired: true }
                await oc.getProxy('a', o)
                clock.shiftWall(shift)
                await clock.advance(50)
                await oc.getProxy('b', { ...o, timeExpired: 10000 })
                let n0 = es.filter((e) => e.type === 'expire').length
                await clock.advance(200)
                await oc.getProxy('b', { ...o, timeExpired: 10000 })
                let n1 = es.filter((e) => e.type === 'expire').length
                oc.clear()
                assert.deepStrictEqual([n0, n1 > 0], [0, true])
            })
        })

        it(`cacheSt should drop a key only after opt.timeExpire when ${lab}`, async function() {
            await withClock(async (clock) => {
                let cs = cacheSt({ timeExpire: 200, timeDetect: 10 })
                await cs.set('k', 1)
                clock.shiftWall(shift)
                await clock.advance(100)
                let a = await cs.check('k')
                await clock.advance(150)
                let b = await cs.check('k')
                cs.clear()
                assert.deepStrictEqual([a, b], [true, false])
            })
        })

        for (let [name, fn] of [['debounce', debounce], ['pmDebounce', pmDebounce]]) {
            it(`${name} should run the task once after the wait when ${lab}`, async function() {
                await withClock(async (clock) => {
                    let n = 0
                    let db = fn(200)
                    db(() => {
                        n++
                    })
                    clock.shiftWall(shift)
                    await clock.advance(100)
                    let a = n
                    await clock.advance(200)
                    assert.deepStrictEqual([a, n], [0, 1])
                })
            })
        }

        it(`removing the temporary folder of a child process should retry the same number of times when ${lab}`, async function() {
            let raw = fs.lstatSync
            await withClock(async (clock) => {
                try {
                    fs.lstatSync = () => {
                        throw Object.assign(new Error('busy'), { code: 'EBUSY' })
                    }
                    let r = null
                    removeTmpFolder({ fd: 'not-used', id: 'x' }).then((v) => {
                        r = v
                    })
                    await clock.advance(20)
                    clock.shiftWall(shift)
                    await clock.advance(2500)
                    assert.deepStrictEqual(r, { ok: false, code: 'EBUSY', n: 9 })
                }
                finally {
                    fs.lstatSync = raw
                }
            })
        })

    }

    it(`should have Date.now() in src only for a time of day, a temporary name, a reported duration, or a comparison with a file time or a time recorded by another process`, function() {
        //允許之站點以各檔次數釘住: 新增Date.now()者須先判定是否用於判斷經過多久(是者改用_nowMono.mjs)
        let allow = {
            '_fsSafe.mjs': 1, //暫存檔名
            '_nowLocal.mjs': 1, //時刻
            '_nowMono.mjs': 1, //無performance.now時之退路
            '_watchHold.mjs': 1, //與檔案修改時間比對
            'domDrag.mjs': 1, //無performance.now時之退路
            'execCli.mjs': 7, //回報之耗時durationMs
            'execCliJsonRpc.mjs': 5, //同上
            'execCliSession.mjs': 2, //同上
            'fsEnsureBinsCore.mjs': 4, //與檔案修改時間、他程序寫入鎖內之時刻比對
            'genClockTZ.mjs': 1, //時刻
        }
        let fdSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
        let got = {}
        for (let fn of fs.readdirSync(fdSrc).filter((v) => v.endsWith('.mjs'))) {
            let t = fs.readFileSync(path.join(fdSrc, fn), 'utf8')
            let n = t.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n').replace(/\/\/.*$/gm, '').split('Date.now()').length - 1
            if (n > 0) {
                got[fn] = n
            }
        }
        assert.deepStrictEqual(got, allow)
    })

})
