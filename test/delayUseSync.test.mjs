import assert from 'assert'
import cp from 'child_process'
import fs from 'fs'
import { fileURLToPath, pathToFileURL } from 'url'
import delay from '../src/delay.mjs'
import sleepSync, { MSG_SLEEP_SYNC } from '../src/_sleepSync.mjs'
import { hostileOpts, recorder, isThenable } from './tools/useSyncKit.mjs'


//規格〈同步與非同步模式之統一〉(S1、S2、S5、S6、S8、S9): delay新增opt.useSync, 預設false維持非同步; 同步模式無回傳值(同resolve), 環境不可Atomics.wait時拋Error(不默默改非同步); 兩種模式事件之種類與次序相同
//  同步等待之時間以事件與不等式驗證, 不斷言精確毫秒(負載下不穩)


let srcDir = fileURLToPath(new URL('../src/', import.meta.url))


//置於檔案最前: 等待毫秒之正規化若被破壞(傳NaN或undefined給Atomics.wait即永不返回), 此組須先紅, 其後之案(以真實Atomics.wait等待)才不會掛起
describe(`_sleepSync 傳給Atomics.wait之引數(S6: 等待毫秒正規化為有限且不逾計時器上限之非負數, NaN與undefined會使Atomics.wait永不返回)`, function() {

    //capture, 以替身取代Atomics.wait並記錄每次呼叫之引數(回傳'timed-out', 不真的等待)
    let capture = (fun) => {
        let orig = Atomics.wait
        let calls = []
        Atomics.wait = (ia, idx, val, t) => {
            calls.push({ isI32: ia instanceof Int32Array, len: ia.length, idx, val, t })
            return 'timed-out'
        }
        try {
            fun()
        }
        finally {
            Atomics.wait = orig
        }
        return calls
    }

    let cases = [
        { name: 'an ordinary number', ms: 10, t: 10 },
        { name: 'a fraction between 0 and 1', ms: 0.5, t: 0.5 },
        { name: 'one', ms: 1, t: 1 },
        { name: 'zero', ms: 0, t: 0 },
        { name: 'negative zero', ms: -0, t: 0 },
        { name: 'a negative number', ms: -5, t: 0 },
        { name: 'a negative fraction', ms: -0.5, t: 0 },
        { name: 'NaN', ms: NaN, t: 0 },
        { name: '-Infinity', ms: -Infinity, t: 0 },
        { name: 'Infinity', ms: Infinity, t: 2147483647 },
        { name: 'one above the timer limit', ms: 2147483648, t: 2147483647 },
        { name: 'the timer limit', ms: 2147483647, t: 2147483647 },
        { name: 'one below the timer limit', ms: 2147483646, t: 2147483646 },
        { name: 'a numeric string', ms: '5', t: 0 },
        { name: 'undefined', ms: undefined, t: 0 },
        { name: 'null', ms: null, t: 0 },
        { name: 'a BigInt', ms: 5n, t: 0 },
    ]

    for (let c of cases) {
        it(`should wait ${c.t} ms for ${c.name}`, function() {
            let calls = capture(() => sleepSync(c.ms))
            assert.strict.strictEqual(calls.length, 1)
            assert.strict.ok(Object.is(calls[0].t, c.t), `t=${String(calls[0].t)}, expected ${c.t}`) //Object.is: 負零不當作零
        })
    }

    it(`should wait on a one-element Int32Array at index 0 expecting the value 0 (so that it can only time out)`, function() {
        let calls = capture(() => sleepSync(7))
        assert.strict.strictEqual(calls.length, 1)
        assert.strict.strictEqual(calls[0].isI32, true)
        assert.strict.strictEqual(calls[0].len, 1)
        assert.strict.strictEqual(calls[0].idx, 0)
        assert.strict.strictEqual(calls[0].val, 0)
    })

})


describe(`delay opt.useSync: 模式選擇(S1、S2)`, function() {

    it(`should return a Promise resolving undefined when useSync is not given or false (the default is async)`, async function() {
        for (let opt of [undefined, null, {}, { useSync: false }]) {
            let p = delay(3, opt)
            assert.strict.ok(p instanceof Promise)
            assert.strict.strictEqual(await p, undefined)
        }
    })

    it(`should take the default (async, not blocking) when useSync is not the boolean true, even when read throws or inherited (S2)`, async function() {
        for (let [name, opt] of hostileOpts({})) {
            let p
            try {
                p = delay(1, opt)
            }
            catch (err) {
                assert.fail(`${name}: must not throw: ${err.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            await p
        }
    })

    it(`should treat an opt that is not a plain object, or cannot be read, as not given (V4)`, async function() {
        class K {
            constructor() {
                this.useSync = true
            }
        }
        let { proxy, revoke } = Proxy.revocable({ useSync: true }, {})
        revoke()
        for (let [name, opt] of [['class instance', new K()], ['array', Object.assign([], { useSync: true })], ['function', Object.assign(() => {}, { useSync: true })], ['revoked Proxy', proxy]]) {
            let p = null
            assert.strict.doesNotThrow(() => {
                p = delay(1, opt)
            }, name)
            assert.strict.ok(p instanceof Promise, name)
            await p
        }
    })

    it(`should not be blocked by a polluted Object.prototype.useSync`, async function() {
        Object.prototype.useSync = true // eslint-disable-line no-extend-native -- 刻意汙染原型以驗不採用繼承鍵
        try {
            let p = delay(1, {})
            assert.strict.ok(p instanceof Promise)
            await p
            let q = delay(1, { onTrace: () => {} })
            assert.strict.ok(q instanceof Promise)
            await q
        }
        finally {
            delete Object.prototype.useSync
        }
    })

})


describe(`delay opt.useSync: 同步模式`, function() {

    it(`should return undefined (not a Promise) and block the thread: a timer scheduled before cannot fire during the wait`, async function() {
        let fired = false
        setTimeout(() => {
            fired = true
        }, 1)
        let r = delay(30, { useSync: true })
        assert.strict.strictEqual(r, undefined)
        assert.strict.ok(!isThenable(r))
        assert.strict.strictEqual(fired, false) //同步等待期間事件迴圈被阻塞, 計時器不會執行
        await new Promise((resolve) => setTimeout(resolve, 20))
        assert.strict.strictEqual(fired, true)
    })

    it(`should wait at least the given ms (inequality, not the exact ms)`, function() {
        let ms = 40
        let t0 = process.hrtime.bigint()
        delay(ms, { useSync: true })
        let dt = Number(process.hrtime.bigint() - t0) / 1e6
        assert.strict.ok(dt >= ms - 3, `elapsed ${dt}ms`)
    })

    it(`should return at once for ms 0 and use the default 10ms for unexpected ms (never wait forever)`, function() {
        for (let [ms, expected] of [[0, 0], [NaN, 10], [-5, 10], [Infinity, 10], [2147483648, 10], ['abc', 10], [undefined, 10], ['15', 15]]) {
            let tr = recorder()
            let r = delay(ms, { useSync: true, onTrace: tr.on })
            assert.strict.strictEqual(r, undefined)
            assert.strict.deepStrictEqual(tr.events, [{ type: 'start', ms: expected }, { type: 'done', ms: expected }], String(ms))
        }
    })

    it(`should accept ms as a numeric string like the async mode`, function() {
        let tr = recorder()
        delay(' 12 ', { useSync: true, onTrace: tr.on })
        assert.strict.deepStrictEqual(tr.events.map((e) => e.ms), [12, 12])
    })

})


describe(`delay opt.useSync: 觀察回調兩種模式事件之種類與次序相同(S8)`, function() {

    it(`should notify start then done with the same fields in both modes, frozen`, async function() {
        let a = recorder()
        let p = delay(15, { onTrace: a.on })
        assert.strict.deepStrictEqual(a.events, [{ type: 'start', ms: 15 }]) //非同步: 開始即通知, 完畢時才done
        await p
        let s = recorder()
        delay(15, { useSync: true, onTrace: s.on })
        assert.strict.deepStrictEqual(s.events, a.events)
        assert.strict.deepStrictEqual([...a.frozen, ...s.frozen].every(Boolean), true)
    })

    it(`should have the done event before the return in the sync mode`, function() {
        let order = []
        delay(5, { useSync: true, onTrace: (e) => order.push(e.type) })
        order.push('returned')
        assert.strict.deepStrictEqual(order, ['start', 'done', 'returned'])
    })

    it(`should ignore a throwing onTrace in the sync mode`, function() {
        let n = 0
        let r = delay(2, {
            useSync: true,
            onTrace: () => {
                n++
                throw new Error('trace boom')
            },
        })
        assert.strict.strictEqual(r, undefined)
        assert.strict.strictEqual(n, 2)
    })

})


describe(`delay opt.useSync: 環境不可Atomics.wait時拋Error, 不默默改非同步(S5、S6)`, function() {

    it(`should throw the fixed Error when Atomics.wait throws, and keep the async mode working`, async function() {
        let orig = Atomics.wait
        Atomics.wait = () => {
            throw new TypeError('Atomics.wait cannot be called in this context')
        }
        try {
            let tr = recorder()
            let err = null
            try {
                delay(1, { useSync: true, onTrace: tr.on })
            }
            catch (e) {
                err = e
            }
            assert.strict.ok(err instanceof Error)
            assert.strict.strictEqual(err.message, MSG_SLEEP_SYNC)
            assert.strict.deepStrictEqual(tr.events.map((e) => e.type), ['start']) //已開始而未完畢, 不通知done
            //非同步模式不受影響
            let p = delay(1)
            assert.strict.ok(p instanceof Promise)
            await p
        }
        finally {
            Atomics.wait = orig
        }
    })

    it(`should throw the same fixed Error when SharedArrayBuffer is unavailable`, function() {
        let orig = globalThis.SharedArrayBuffer
        globalThis.SharedArrayBuffer = undefined
        try {
            assert.strict.throws(() => delay(1, { useSync: true }), (e) => e instanceof Error && e.message === MSG_SLEEP_SYNC)
        }
        finally {
            globalThis.SharedArrayBuffer = orig
        }
    })

    //前後端共用: 載入delay不得於模組頂層取用SharedArrayBuffer或Atomics(瀏覽器端載入須無副作用), 非同步模式於無此二者之環境照常運作, 同步模式拋固定Error
    it(`should load and run async in an environment without SharedArrayBuffer and Atomics, and throw the fixed Error in sync mode`, function() {
        let href = pathToFileURL(srcDir + 'delay.mjs').href
        let code = [
            `delete globalThis.SharedArrayBuffer`,
            `delete globalThis.Atomics`,
            `let { default: delay } = await import(${JSON.stringify(href)})`,
            `await delay(1)`,
            `let msg = ''`,
            `try { delay(1, { useSync: true }) } catch (err) { msg = err.message }`,
            `process.stdout.write(JSON.stringify({ msg }))`,
        ].join('\n')
        let r = cp.spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
        assert.strict.strictEqual(r.status, 0, r.stderr)
        assert.strict.deepStrictEqual(JSON.parse(r.stdout), { msg: MSG_SLEEP_SYNC })
    })

})


describe(`delay 同步等待只有一份實作(S8)`, function() {

    //Atomics.wait之程式碼(排除註解)只出現在_sleepSync.mjs; delay與_fsSafe皆經它
    it(`should call Atomics.wait only in _sleepSync.mjs, and let delay and _fsSafe share it`, function() {
        let isCode = (line) => {
            let t = line.trim()
            return !(t.startsWith('//') || t.startsWith('*') || t.startsWith('/*'))
        }
        let owners = fs.readdirSync(srcDir)
            .filter((f) => f.endsWith('.mjs'))
            .filter((f) => fs.readFileSync(srcDir + f, 'utf8').split(/\r?\n/).some((line) => isCode(line) && line.includes('Atomics.wait')))
        assert.strict.deepStrictEqual(owners, ['_sleepSync.mjs'])
        for (let f of ['delay.mjs', '_fsSafe.mjs']) {
            let s = fs.readFileSync(srcDir + f, 'utf8')
            assert.strict.ok(/import sleepSync from '\.\/_sleepSync\.mjs'/.test(s), f)
        }
    })

    it(`should not touch SharedArrayBuffer or Atomics at the top level of the shared module (only inside the function)`, function() {
        let s = fs.readFileSync(srcDir + '_sleepSync.mjs', 'utf8').split(/\r?\n/)
        let hit = s.map((line, i) => [i, line]).filter(([, line]) => /SharedArrayBuffer\(|Atomics\.wait\(/.test(line) && !line.trim().startsWith('//') && !line.trim().startsWith('*'))
        assert.strict.strictEqual(hit.length, 1)
        assert.strict.ok(/^\s+/.test(hit[0][1]), 'the call is indented, i.e. inside a function body')
    })

})


describe(`delay JSDoc(S3、S10)`, function() {

    it(`should document opt.useSync with its default and both modes of @returns, and warn that the sync mode blocks the whole thread`, function() {
        let src = fs.readFileSync(srcDir + 'delay.mjs', 'utf8')
        assert.strict.ok(/不能處理其他事/.test(src) && /一般情況用非同步/.test(src), 'S10')
        assert.strict.ok(/@param \{Boolean\} \[opt\.useSync=false\]/.test(src))
        assert.strict.ok(/@returns \{Promise\|undefined\}/.test(src))
        assert.strict.ok(/@throws \{Error\}/.test(src))
        assert.strict.ok(/useSync: true/.test(src), 'a sync example')
    })

})
