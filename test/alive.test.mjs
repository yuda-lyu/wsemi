import assert from 'assert'
import { spawnSync } from 'child_process'
import alive from '../src/alive.mjs'
import { traceRec, useFakeClock } from './tools/timeKit.mjs'
import { minCpuUsAsync, scaleOk } from './tools/workScale.mjs'


describe(`alive`, function() {

    //test1之結果取決於各trigger與逾時(timeAlive)之先後, 時間本身即規格, 以假時鐘推進(R-TRACE-01 P5); 原以真實計時器, 負載下觸發延後即改變先後
    function test1(onTrace) {
        return new Promise((resolve, reject) => {
            let ms = []

            let oAL = alive({ timeAlive: 1500, onTrace })
            // let t = Date.now()

            let a = { data: 123 }
            let b = { data: '34.56' }

            setTimeout(() => {
                // console.log(parseInt((Date.now() - t)) + 'ms', 'trigger a1')
                oAL.trigger('a', a)
            }, 500)

            setTimeout(() => {
                // console.log(parseInt((Date.now() - t)) + 'ms', 'trigger a2')
                oAL.trigger('a', a)
            }, 1900)

            setTimeout(() => {
                // console.log(parseInt((Date.now() - t)) + 'ms', 'trigger b1')
                oAL.trigger('b', b)
            }, 1000)

            setTimeout(() => {
                // console.log(parseInt((Date.now() - t)) + 'ms', 'trigger b2')
                oAL.trigger('b', b)
            }, 3000)

            oAL.on('message', function({ eventName, key, data, now }) {
                // console.log(parseInt((Date.now() - t)) + 'ms', { eventName, key, data, now })
                ms.push(eventName + '|' + key)
            })

            setTimeout(() => {
                resolve(ms)
            }, 5000)

        })
    }
    // console.log('test1')
    // test1
    // 503ms trigger a1
    // 508ms { eventName: 'enter', key: 'a', data: { data: 123 }, now: 1 }
    // 1001ms trigger b1
    // 1003ms { eventName: 'enter', key: 'b', data: { data: '34.56' }, now: 2 }
    // 1901ms trigger a2
    // 2523ms { eventName: 'leave', key: 'b', data: { data: '34.56' }, now: 1 }
    // 3002ms trigger b2
    // 3004ms { eventName: 'enter', key: 'b', data: { data: '34.56' }, now: 2 }
    // 3430ms { eventName: 'leave', key: 'a', data: { data: 123 }, now: 1 }
    // 4544ms { eventName: 'leave', key: 'b', data: { data: '34.56' }, now: 0 }
    // ["enter|a","enter|b","leave|b","enter|b","leave|a","leave|b"]
    let r1 = '["enter|a","enter|b","leave|b","enter|b","leave|a","leave|b"]'
    it(`should return '${r1}' when run test1'`, async function() {
        let clock = useFakeClock()
        try {
            let tr = traceRec()
            let p = test1(tr.on)
            await clock.advance(5000)
            let ms = await p
            // console.log(JSON.stringify(ms))
            assert.strict.deepStrictEqual(JSON.stringify(ms), r1)
            //觀察回調: enter、leave與message事件同序同now, 最後佇列已空而停止偵測
            let msg = tr.events.filter((e) => e.type === 'enter' || e.type === 'leave').map((e) => `${e.type}|${e.key}|${e.now}`)
            assert.strict.deepStrictEqual(msg, ['enter|a|1', 'enter|b|2', 'leave|b|1', 'enter|b|2', 'leave|a|1', 'leave|b|0'])
            assert.strict.deepStrictEqual(tr.types().filter((t) => t !== 'tick').pop(), 'stop')
        }
        finally {
            clock.restore()
        }
    })

    it(`should behave the same without onTrace, with a recording onTrace, and with a throwing, rejecting or invalid onTrace`, async function() {
        //R-TRACE-01 P3: 未傳觀察回調時之對外行為不變; P4: 回調之拋錯與回傳值不影響偵測、不產生未處理之rejection; 以假時鐘使各次之時序相同
        let un = []
        let onUn = (v) => un.push(String(v))
        process.on('unhandledRejection', onUn)
        let rs = []
        try {
            let rec = traceRec()
            for (let onTrace of [undefined, rec.on, () => {
                throw new Error('trace boom')
            }, () => Promise.reject(new Error('trace reject')), 'abc']) {
                let clock = useFakeClock()
                try {
                    let p = test1(onTrace)
                    await clock.advance(5000)
                    rs.push(JSON.stringify(await p))
                }
                finally {
                    clock.restore()
                }
            }
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(rec.events.length > 0, true)
        }
        finally {
            process.removeListener('unhandledRejection', onUn)
        }
        assert.strict.deepStrictEqual([rs, un], [[r1, r1, r1, r1, r1], []])
    })

    function test2() {
        return new Promise((resolve, reject) => {
            let ms = []

            let oAL = alive({ timeAlive: 1500 })

            oAL.on('message', function({ eventName, key }) {
                ms.push(eventName + '|' + key)
            })

            oAL.trigger('a', { data: 123 })

            setTimeout(() => {
                oAL.trigger('b', { data: '34.56' })
                let r = oAL.clear() //b剛trigger尚未發出enter, 故只回傳a, 且b之enter不再發出
                ms.push('clear|' + r.map((v) => v.key).join(','))
            }, 500)

            setTimeout(() => {
                resolve(ms)
            }, 2500)

        })
    }
    let r2 = '["enter|a","clear|a"]'
    it(`should return '${r2}' when run test2'`, async function() {
        let ms = await test2()
        assert.strict.deepStrictEqual(JSON.stringify(ms), r2)
    })

    describe(`key`, function() {

        let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

        //trigger之key為任意非空字串, 每個key皆須於首次trigger時enter、逾時leave、存活期間列於get
        //__proto__與Object原型之屬性名(constructor、toString等)亦同, 不得被誤判為已存在或改掉佇列之原型
        let keys = ['__proto__', 'data', 'time', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', '__defineGetter__']

        it(`should treat __proto__ and names on Object.prototype as ordinary keys`, async function() {
            //以觀察回調同步(R-TRACE-01): 第9個enter之回呼結束時尚未偵測佇列(偵測於其後之計時器), 故此時全數存活; 原以固定等待30ms, 負載下停滯超過timeAlive即已leave
            let ms = []
            let tr = traceRec()
            let o = alive({ timeAlive: 100, timeDetect: 20, onTrace: tr.on })
            o.on('message', (m) => ms.push(m.eventName + '|' + m.key))
            for (let k of keys) {
                o.trigger(k, { k })
            }
            await tr.wait((e) => e.type === 'enter', 0, keys.length)
            assert.strict.deepStrictEqual(o.get(), keys.map((k) => ({ key: k, data: { k } })))
            await tr.wait((e) => e.type === 'leave', 0, keys.length)
            assert.strict.deepStrictEqual(ms, [...keys.map((k) => 'enter|' + k), ...keys.map((k) => 'leave|' + k)])
            assert.strict.deepStrictEqual(o.get(), [])
        })

        it(`should return __proto__ and names on Object.prototype from clear`, async function() {
            let o = alive({ timeAlive: 300 })
            o.trigger('__proto__', 1)
            o.trigger('constructor', 2)
            await sleep(30)
            assert.strict.deepStrictEqual(o.clear(), [{ key: '__proto__', data: 1 }, { key: 'constructor', data: 2 }])
        })

    })

    describe(`clear`, function() {

        let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

        let create = (opt) => {
            let ms = []
            let errs = []
            let o = alive(opt)
            o.on('error', (e) => errs.push(e))
            o.on('message', (m) => ms.push(m.eventName + '|' + m.key))
            return { o, ms, errs }
        }

        it(`should return entered units, emit nothing afterwards and get [] (two units entered then clear)`, async function() {
            let { o, ms } = create({ timeAlive: 300 })
            o.trigger('a', { x: 1 })
            o.trigger('b', { x: 2 })
            await sleep(30)
            let r = o.clear()
            assert.strict.deepStrictEqual(r, [{ key: 'a', data: { x: 1 } }, { key: 'b', data: { x: 2 } }])
            await sleep(500) //逾timeAlive仍不得發leave
            assert.strict.deepStrictEqual(ms, ['enter|a', 'enter|b'])
            assert.strict.deepStrictEqual(o.get(), [])
        })

        it(`should return [] and cancel the enter when cleared right after trigger`, async function() {
            let { o, ms } = create({ timeAlive: 300 })
            o.trigger('a', 1)
            let r = o.clear()
            await sleep(400)
            assert.strict.deepStrictEqual(r, [])
            assert.strict.deepStrictEqual(ms, [])
        })

        it(`should return only units whose enter was emitted`, async function() {
            let { o, ms } = create({ timeAlive: 300 })
            o.trigger('a', 1)
            await sleep(30)
            o.trigger('b', 2)
            let r = o.clear()
            await sleep(400)
            assert.strict.deepStrictEqual(r, [{ key: 'a', data: 1 }])
            assert.strict.deepStrictEqual(ms, ['enter|a'])
        })

        it(`should not return a unit that left and was triggered again but not yet re-entered`, async function() {
            let { o, ms } = create({ timeAlive: 100, timeDetect: 20 })
            o.trigger('a', 1)
            await sleep(300) //a已enter且已leave
            o.trigger('a', 2)
            let r = o.clear()
            await sleep(100)
            assert.strict.deepStrictEqual(r, [])
            assert.strict.deepStrictEqual(ms, ['enter|a', 'leave|a'])
        })

        it(`should not throw and return [] when called repeatedly or before any trigger`, function() {
            let o = alive()
            assert.strict.deepStrictEqual(o.clear(), [])
            assert.strict.deepStrictEqual(o.clear(), [])
        })

        it(`should ignore trigger after clear`, async function() {
            let { o, ms } = create({ timeAlive: 300 })
            o.trigger('a', 1)
            await sleep(30)
            o.clear()
            o.trigger('b', 2)
            o.trigger('a', 3)
            await sleep(400)
            assert.strict.deepStrictEqual(ms, ['enter|a'])
            assert.strict.deepStrictEqual(o.get(), [])
            assert.strict.deepStrictEqual(o.clear(), [])
        })

        it(`should return the unit being dispatched and stop pending enters when cleared in an enter listener`, async function() {
            let { o, ms, errs } = create({ timeAlive: 300 })
            let rc = null
            o.on('message', (m) => {
                if (m.key === 'a' && rc === null) {
                    rc = o.clear()
                }
            })
            o.trigger('a', 1)
            o.trigger('b', 2)
            await sleep(400)
            assert.strict.deepStrictEqual(rc, [{ key: 'a', data: 1 }])
            assert.strict.deepStrictEqual(ms, ['enter|a'])
            assert.strict.deepStrictEqual(errs, [])
        })

        it(`should stop the eviction round without throwing when cleared in a leave listener`, async function() {
            //三單元同一輪逾時, 第一則leave中clear: 其餘二單元不再發leave且由clear回傳; 未防護時同輪下一單元會讀到已清空之佇列而拋錯
            let { o, ms, errs } = create({ timeAlive: 100, timeDetect: 20 })
            let rc = null
            o.on('message', (m) => {
                if (m.eventName === 'leave' && rc === null) {
                    rc = o.clear()
                }
            })
            o.trigger('a', 1)
            o.trigger('b', 2)
            o.trigger('c', 3)
            await sleep(400)
            assert.strict.deepStrictEqual(ms, ['enter|a', 'enter|b', 'enter|c', 'leave|a'])
            assert.strict.deepStrictEqual(rc, [{ key: 'b', data: 2 }, { key: 'c', data: 3 }])
            assert.strict.deepStrictEqual(errs, [])
        })

        it(`should leave no active timer so the process exits at once (child process)`, function() {
            //於呼叫clear之計時器回呼結束後(setImmediate)才查資源, 回呼內該計時器自身仍會列出
            let url = new URL('../src/alive.mjs', import.meta.url).href
            let code = `
                import alive from '${url}'
                let t0 = Date.now()
                let o = alive()
                o.trigger('a', 1)
                o.trigger('b', 2)
                setTimeout(() => {
                    let r = o.clear()
                    setImmediate(() => {
                        let res = process.getActiveResourcesInfo().filter((x) => x !== 'TTYWrap' && x !== 'Immediate')
                        process.on('exit', () => {
                            console.log(JSON.stringify({ r, res, ms: Date.now() - t0 }))
                        })
                    })
                }, 100)
            `
            let p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000 })
            assert.strict.deepStrictEqual(p.status, 0, p.stderr)
            let o = JSON.parse(p.stdout.trim())
            assert.strict.deepStrictEqual(o.r, [{ key: 'a', data: 1 }, { key: 'b', data: 2 }])
            assert.strict.deepStrictEqual(o.res, [])
            assert.strict.deepStrictEqual(o.ms < 2000, true, `exit after ${o.ms}ms`) //未clear時須逾timeAlive(預設10000)才結束
        })

    })

    //now(事件內容)與tick之size為派發當下佇列內之單元數: 以增刪同步更新之計數取得, 須與逐次計算者相同
    describe(`now`, function() {

        //run, 於假時鐘下執行fun({ clock, o, ms, tr }), ms記錄各message之全部內容
        let run = async (opt, fun) => {
            let clock = useFakeClock()
            try {
                let tr = traceRec()
                let ms = []
                let ref = { onTrace: null }
                let o = alive({
                    ...opt,
                    onTrace: (e) => {
                        tr.on(e)
                        if (ref.onTrace) {
                            ref.onTrace(e)
                        }
                    }
                })
                o.on('message', (m) => ms.push(m))
                return await fun({ clock, o, ms, tr, ref })
            }
            finally {
                clock.restore()
            }
        }

        //brief, message之摘要
        let brief = (ms) => ms.map((m) => `${m.eventName}|${m.key}|${m.now}`)

        it(`should give the number of units in every enter, leave and tick when 100 units enter together, leave in groups and enter again`, async function() {
            //對照模型: 測試自行以Set記錄已trigger而未leave之key
            await run({ timeAlive: 50, timeDetect: 10 }, async ({ clock, o, tr }) => {
                let model = new Set()
                let bads = []
                let nMsg = { enter: 0, leave: 0 }
                o.on('message', (m) => {
                    if (m.eventName === 'leave') {
                        model.delete(m.key)
                    }
                    nMsg[m.eventName]++
                    if (m.now !== model.size) {
                        bads.push([m.eventName, m.key, m.now, model.size])
                    }
                })
                let trig = (k) => {
                    model.add(k)
                    o.trigger(k, { k })
                }
                for (let i = 0; i < 100; i++) {
                    trig(`k${i}`)
                }
                //每10ms續命一次, 每次少10個單元, 使其分10組離線; 中途另有30個新單元進入, 前10個單元離線後重新進入
                for (let j = 1; j <= 10; j++) {
                    await clock.advance(10)
                    for (let i = j * 10; i < 100; i++) {
                        trig(`k${i}`)
                    }
                    if (j % 3 === 0) {
                        for (let i = 0; i < 10; i++) {
                            trig(`new${j}-${i}`)
                        }
                    }
                    if (j === 8) {
                        for (let i = 0; i < 10; i++) {
                            trig(`k${i}`)
                        }
                    }
                }
                await clock.advance(200)
                assert.strict.deepStrictEqual(bads, [])
                assert.strict.deepStrictEqual(nMsg, { enter: 140, leave: 140 })
                //觀察回調之now與message相同, tick之size為偵測前之單元數: 最後一次tick之size為該次離線之單元數
                let last = tr.events.filter((e) => e.type === 'leave').pop()
                assert.strict.deepStrictEqual([last.now, o.get()], [0, []])
                let sizes = tr.events.filter((e) => e.type === 'tick').map((e) => e.size)
                assert.strict.deepStrictEqual([sizes[0], Math.max(...sizes)], [100, 110])
                assert.strict.deepStrictEqual(tr.types().pop(), 'stop')
            })
        })

        it(`should count __proto__, constructor and integer-like keys as one unit each`, async function() {
            await run({ timeAlive: 50, timeDetect: 10 }, async ({ clock, o, ms, tr }) => {
                let keys = ['__proto__', 'constructor', '1', '0', 'length']
                for (let k of keys) {
                    o.trigger(k, k)
                    o.trigger(k, k) //同鍵再trigger不計數、不另發事件
                    await clock.advance(2)
                }
                await clock.advance(200)
                //離線於同一輪偵測, 依佇列列舉序(整數樣鍵在前); 每則已扣除本鍵
                assert.strict.deepStrictEqual(brief(ms), [
                    'enter|__proto__|1', 'enter|constructor|2', 'enter|1|3', 'enter|0|4', 'enter|length|5',
                    'leave|0|4', 'leave|1|3', 'leave|__proto__|2', 'leave|constructor|1', 'leave|length|0'
                ])
                assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'enter' || e.type === 'leave').map((e) => `${e.type}|${e.key}|${e.now}`), brief(ms))
            })
        })

        it(`should start from 1 again after the detection stopped`, async function() {
            await run({ timeAlive: 50, timeDetect: 10 }, async ({ clock, o, ms, tr }) => {
                o.trigger('a', 1)
                o.trigger('b', 2)
                await clock.advance(200)
                assert.strict.deepStrictEqual(tr.types().filter((t) => t === 'stop').length, 1)
                o.trigger('c', 3)
                await clock.advance(200)
                assert.strict.deepStrictEqual(brief(ms), ['enter|a|2', 'enter|b|2', 'leave|a|1', 'leave|b|0', 'enter|c|1', 'leave|c|0'])
                assert.strict.deepStrictEqual(tr.types().filter((t) => t === 'stop').length, 2)
            })
        })

        it(`should not emit the enter when clear is called in the enter callback of onTrace, because clear already returned that unit`, async function() {
            await run({ timeAlive: 50, timeDetect: 10 }, async ({ clock, o, ms, ref }) => {
                let rc = null
                ref.onTrace = (e) => {
                    if (e.type === 'enter' && e.key === 'a') {
                        rc = o.clear()
                    }
                }
                o.trigger('a', { x: 1 })
                o.trigger('b', { x: 2 })
                await clock.advance(200)
                assert.strict.deepStrictEqual(rc, [{ key: 'a', data: { x: 1 } }])
                assert.strict.deepStrictEqual(ms, [])
            })
        })

        it(`should still emit that leave with now 0 and stop the round when clear is called in the leave callback of onTrace, because clear does not return that unit`, async function() {
            await run({ timeAlive: 50, timeDetect: 10 }, async ({ clock, o, ms, ref, tr }) => {
                let rc = null
                ref.onTrace = (e) => {
                    if (e.type === 'leave' && e.key === 'a') {
                        rc = o.clear()
                    }
                }
                o.trigger('a', { x: 1 })
                o.trigger('b', { x: 2 })
                o.trigger('c', { x: 3 })
                await clock.advance(200)
                assert.strict.deepStrictEqual(rc, [{ key: 'b', data: { x: 2 } }, { key: 'c', data: { x: 3 } }])
                //onTrace收到者為clear之前之數, message為clear之後
                assert.strict.deepStrictEqual(ms.slice(3), [{ eventName: 'leave', key: 'a', data: { x: 1 }, now: 0 }])
                assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'leave').map((e) => [e.key, e.now]), [['a', 2]])
                assert.strict.deepStrictEqual(tr.types().includes('stop'), false)
            })
        })

        it(`should not emit the leave when a getter of data calls clear while the data is being copied, because clear already returned that unit`, async function() {
            await run({ timeAlive: 50, timeDetect: 10 }, async ({ clock, o, ms, tr }) => {
                let armed = false
                let rc = null
                let data = {
                    get x() {
                        if (armed) {
                            armed = false
                            rc = o.clear()
                        }
                        return 1
                    }
                }
                o.trigger('a', data)
                o.trigger('b', 2)
                await clock.advance(20)
                armed = true
                await clock.advance(200)
                assert.strict.deepStrictEqual(rc, [{ key: 'a', data: { x: 1 } }, { key: 'b', data: 2 }])
                assert.strict.deepStrictEqual(brief(ms), ['enter|a|2', 'enter|b|2'])
                assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'leave'), [])
                //clear後為終態
                o.trigger('c', 3)
                await clock.advance(200)
                assert.strict.deepStrictEqual([ms.length, o.get(), o.clear()], [2, [], []])
            })
        })

        it(`should take linear time when many units enter and leave together`, async function() {
            //以行程CPU時間之兩規模比值判定(不以牆鐘門檻, 見workScale.mjs), 每輪等全部leave到齊; 逐次計算單元數者為平方, 本規模之讀值為上限之數倍
            let round = (n) => () => new Promise((resolve) => {
                let o = alive({ timeAlive: 1, timeDetect: 100 })
                let k = 0
                o.on('message', (m) => {
                    if (m.eventName === 'leave') {
                        k++
                        if (k === n) {
                            resolve()
                        }
                    }
                })
                for (let i = 0; i < n; i++) {
                    o.trigger(`k${i}`, { i })
                }
            })
            let small = await minCpuUsAsync(round(600), 2)
            let big = await minCpuUsAsync(round(6000), 2)
            let r = scaleOk(small, big, 30, 25000)
            assert.strict.deepStrictEqual(r.ok, true, r.msg)
        })

    })

    //data之複製: leave、get、clear皆逐單元複製, 無法複製者data為null, 其他單元不受影響
    describe(`data`, function() {

        //bad, 可於trigger後才開始拋錯之data
        let bad = () => {
            let st = { on: false }
            let data = {
                get x() {
                    if (st.on) {
                        throw new Error('getter boom')
                    }
                    return 1
                }
            }
            return { st, data }
        }

        it(`should emit exactly one leave with data null when the data can not be copied, and stop detecting afterwards`, async function() {
            let clock = useFakeClock()
            try {
                let tr = traceRec()
                let ms = []
                let errs = []
                let o = alive({ timeAlive: 50, timeDetect: 10, onTrace: tr.on })
                o.on('error', (e) => errs.push(e))
                o.on('message', (m) => ms.push(m))
                let { st, data } = bad()
                let p = Proxy.revocable({ y: 1 }, {})
                o.trigger('ok1', { v: 1 })
                o.trigger('bad', data)
                o.trigger('revoked', p.proxy)
                o.trigger('ok2', { v: 2 })
                await clock.advance(15)
                st.on = true
                p.revoke()
                await clock.advance(200)
                assert.strict.deepStrictEqual(ms.filter((m) => m.eventName === 'leave'), [
                    { eventName: 'leave', key: 'ok1', data: { v: 1 }, now: 3 },
                    { eventName: 'leave', key: 'bad', data: null, now: 2 },
                    { eventName: 'leave', key: 'revoked', data: null, now: 1 },
                    { eventName: 'leave', key: 'ok2', data: { v: 2 }, now: 0 },
                ])
                assert.strict.deepStrictEqual(errs, [])
                assert.strict.deepStrictEqual(tr.types().pop(), 'stop') //其後無tick
            }
            finally {
                clock.restore()
            }
        })

        it(`should cause no uncaughtException when the data can not be copied (child process)`, function() {
            //計時器回呼內之拋錯不經任何呼叫端, 直接使行程崩潰, 故於子行程計數
            let url = new URL('../src/alive.mjs', import.meta.url).href
            let code = `
                import alive from '${url}'
                let un = 0
                let rs = []
                process.on('uncaughtException', () => {
                    un++
                    if (un > 5) {
                        process.exit(3)
                    }
                })
                let on = false
                let o = alive({ timeAlive: 60, timeDetect: 10 })
                o.on('message', (m) => rs.push([m.eventName, m.key, m.data === null, m.now]))
                o.trigger('bad', { get x() { if (on) { throw new Error('getter boom') } return 1 } })
                o.trigger('ok', { v: 1 })
                setTimeout(() => { on = true }, 5)
                process.on('exit', () => console.log(JSON.stringify({ un, rs })))
            `
            let p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000, windowsHide: true })
            assert.strict.deepStrictEqual(p.status, 0, p.stderr)
            assert.strict.deepStrictEqual(JSON.parse(p.stdout.trim()), {
                un: 0,
                rs: [['enter', 'bad', false, 2], ['enter', 'ok', false, 2], ['leave', 'bad', true, 1], ['leave', 'ok', false, 0]]
            })
        })

        it(`should give null only for the unit that can not be copied in get and clear, without throwing`, async function() {
            let clock = useFakeClock()
            try {
                let o = alive({ timeAlive: 50, timeDetect: 10 })
                let { st, data } = bad()
                o.trigger('ok1', { v: 1 })
                o.trigger('bad', data)
                o.trigger('ok2', { v: 2 })
                await clock.advance(5)
                assert.strict.deepStrictEqual(o.get(), [{ key: 'ok1', data: { v: 1 } }, { key: 'bad', data: { x: 1 } }, { key: 'ok2', data: { v: 2 } }])
                st.on = true
                let r = [{ key: 'ok1', data: { v: 1 } }, { key: 'bad', data: null }, { key: 'ok2', data: { v: 2 } }]
                assert.strict.deepStrictEqual(o.get(), r)
                assert.strict.deepStrictEqual(o.clear(), r)
                assert.strict.deepStrictEqual(o.clear(), [])
            }
            finally {
                clock.restore()
            }
        })

        it(`should give a copy of an object, undefined and null as they are, and the same reference for a function, an Error and a Promise`, async function() {
            let clock = useFakeClock()
            try {
                let f = () => 1
                let err = new Error('e')
                let pm = Promise.resolve(1)
                let src = { a: [1, { b: 2 }] }
                let datas = { obj: src, un: undefined, nul: null, fn: f, err, pm }
                let make = () => {
                    let ms = []
                    let o = alive({ timeAlive: 50, timeDetect: 10 })
                    o.on('message', (m) => {
                        if (m.eventName === 'leave') {
                            ms.push(m)
                        }
                    })
                    for (let [k, v] of Object.entries(datas)) {
                        o.trigger(k, v)
                    }
                    return { o, ms }
                }
                let check = (list, lab) => {
                    assert.strict.deepStrictEqual(list.map((v) => v.key), Object.keys(datas), lab)
                    let r = Object.fromEntries(list.map((v) => [v.key, v.data]))
                    assert.strict.deepStrictEqual(r.obj, src, lab)
                    assert.strict.notStrictEqual(r.obj, src, lab)
                    assert.strict.notStrictEqual(r.obj.a[1], src.a[1], lab)
                    assert.strict.deepStrictEqual([r.un, r.nul], [undefined, null], lab)
                    assert.strict.deepStrictEqual([r.fn === f, r.err === err, r.pm === pm], [true, true, true], lab)
                }
                let a = make()
                let b = make()
                await clock.advance(5)
                check(a.o.get(), 'get')
                check(b.o.clear(), 'clear')
                await clock.advance(200)
                check(a.ms, 'leave')
                assert.strict.deepStrictEqual(b.ms, [])
            }
            finally {
                clock.restore()
            }
        })

    })

})
