import assert from 'assert/strict'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import { mock } from 'node:test'
import pmQueue from '../src/pmQueue.mjs'
import queue from '../src/queue.mjs'
import fifo from '../src/_fifo.mjs'
import yieldTask from '../src/_yieldTask.mjs'
import { launchBrowser, openPage } from './tools/browserKit.mjs'


//pmQueue之作業間讓出(不經計時器)、queue之opt.useSnapshot、內部_fifo與_yieldTask(R-QUEUE-YIELD-01)


let fdTools = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools')


//withGlobals, 暫換全域函數(setImmediate、MessageChannel等)執行fun, 結束必還原
async function withGlobals(kv, fun) {
    let old = {}
    for (let k of Object.keys(kv)) {
        old[k] = Object.getOwnPropertyDescriptor(globalThis, k)
        Object.defineProperty(globalThis, k, { value: kv[k], writable: true, configurable: true, enumerable: false })
    }
    try {
        return await fun()
    }
    finally {
        for (let k of Object.keys(kv)) {
            Object.defineProperty(globalThis, k, old[k])
        }
    }
}


//orderOf, 三種寫法之後續處理(單段then、async函數包裝、鏈接兩段then以上)與其後作業之開始之先後
async function orderOf(pmQueue) {
    let ms = []
    let q = pmQueue(1)
    let task = (name) => async () => {
        ms.push(`start ${name}`)
        return name
    }
    let wrap = async (name) => {
        let v = await q(task(name))
        return await v
    }
    await Promise.all([
        q(task('a')).then((v) => ms.push(`then ${v}`)),
        wrap('b').then((v) => v).then((v) => ms.push(`then ${v}`)),
        q(task('c')).then((v) => v).then((v) => v).then((v) => v).then((v) => ms.push(`then ${v}`)),
        q(task('d')).then((v) => ms.push(`then ${v}`)),
    ])
    return ms
}
let ORDER = ['start a', 'then a', 'start b', 'then b', 'start c', 'then c', 'start d', 'then d']


describe(`pmQueue 作業間之讓出(R-QUEUE-YIELD-01)`, function() {

    it(`前一作業之後續處理(單段then、async包裝、鏈接多段then)先於下一作業之開始; 作業不於呼叫當下同步開始`, async function() {
        assert.deepEqual(await orderOf(pmQueue), ORDER)
        let n = 0
        let p = pmQueue(0)(() => {
            n += 1
        })
        await null
        assert.equal(n, 0)
        await p
        assert.equal(n, 1)
    })

    it(`不經計時器: setTimeout不前進時全部作業照常完成`, async function() {
        mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
        try {
            let q = pmQueue(2)
            let rs = await Promise.all(Array.from({ length: 50 }, (_, i) => q(async () => i)))
            assert.deepEqual(rs, Array.from({ length: 50 }, (_, i) => i))
        }
        finally {
            mock.timers.reset()
        }
    })

    it(`沒有setImmediate者用MessageChannel, 兩者皆無或其建構式拋錯者用setTimeout; 各者次序相同`, async function() {
        let n = 0
        let RealChannel = globalThis.MessageChannel
        class Channel extends RealChannel {
            constructor() {
                super()
                n += 1
            }
        }
        assert.deepEqual(await withGlobals({ setImmediate: undefined, MessageChannel: Channel }, () => orderOf(pmQueue)), ORDER)
        assert.equal(n, 1) //各次讓出共用同一個

        let nTimer = 0
        let realTimeout = globalThis.setTimeout
        let setTimeoutCount = (...a) => {
            nTimer += 1
            return realTimeout(...a)
        }
        assert.deepEqual(await withGlobals({ setImmediate: undefined, MessageChannel: undefined, setTimeout: setTimeoutCount }, () => orderOf(pmQueue)), ORDER)
        assert.equal(nTimer, 4)
    })

    it(`MessageChannel不能使用而拋錯者退回setTimeout`, function() {
        let r = spawnSync(process.execPath, [path.join(fdTools, 'pmQueueYieldRunner.mjs'), 'channelThrow'], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.deepEqual([r.status, r.stdout.trim()], [0, JSON.stringify({ ORDER, nTimer: 4 })])
    })

    it(`以MessageChannel讓出者, 等候中之作業使行程不提早結束, 全部完成後行程自行結束`, function() {
        let r = spawnSync(process.execPath, [path.join(fdTools, 'pmQueueYieldRunner.mjs'), 'channelExit'], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.deepEqual([r.status, r.signal, r.stdout.trim()], [0, null, 'done 300'])
    })

    it(`yieldTask依呼叫次序各於一個巨任務繼續, 其間之微任務先行`, async function() {
        for (let kv of [{}, { setImmediate: undefined }]) {
            let ms = await withGlobals(kv, async () => {
                let ms = []
                await Promise.all([1, 2, 3].map(async (i) => {
                    let r = await yieldTask()
                    ms.push(`${i}${r}`)
                    await null
                    await null
                    ms.push(`${i}m`)
                }))
                return ms
            })
            assert.deepEqual(ms, ['1undefined', '1m', '2undefined', '2m', '3undefined', '3m'])
        }
    })

    it(`派發不複製等候中之作業: 複製之元素總數不隨積壓平方成長`, async function() {
        let n = 0
        let slice = Array.prototype.slice
        let q = pmQueue(1)
        let ps = []
        Array.prototype.slice = function(...a) { // eslint-disable-line no-extend-native
            let r = slice.apply(this, a)
            n += r.length
            return r
        }
        try {
            for (let i = 0; i < 1000; i++) {
                ps.push(q(async () => i))
            }
            await Promise.all(ps)
        }
        finally {
            Array.prototype.slice = slice // eslint-disable-line no-extend-native
        }
        assert.ok(n < 20000, `copied ${n}`) //複製快照者約50萬
    })

})


describe(`queue 之opt.useSnapshot(R-QUEUE-YIELD-01)`, function() {

    //argsOf, 各次message事件之參數; push路徑一次, cb路徑一次
    let argsOf = (opt) => {
        let rs = []
        let q = queue(1, opt)
        q.on('message', (...a) => rs.push(a))
        q.push('a')
        q.get()
        q.push('b')
        q.cb()
        return rs
    }

    it(`恰為false者message事件不帶參數; 未給、true、非布林(預設)者傳入快照`, function() {
        assert.deepEqual(argsOf({ useSnapshot: false }), [[], []])
        for (let opt of [undefined, {}, { useSnapshot: true }, { useSnapshot: 0 }, { useSnapshot: null }, { useSnapshot: 'false' }]) {
            assert.deepEqual(argsOf(opt), [[['a']], [['b']]])
        }
    })

    it(`非布林者於opt.debug為true時警告一次`, function() {
        let ms = []
        argsOf({ useSnapshot: 0, debug: true, funLog: (msg) => ms.push(msg) })
        assert.deepEqual(ms, ['[wsemi queue] invalid opt.useSnapshot: must be a boolean, using default true'])
    })

    it(`不傳快照時, 取用次序與觀察回調之事件皆同預設`, function() {
        let run = (useSnapshot) => {
            let es = []
            let vs = []
            let q = queue(2, { useSnapshot, onTrace: (e) => es.push(e) })
            q.on('message', () => vs.push(q.get()))
            for (let i = 0; i < 5; i++) {
                q.push(i)
            }
            q.cb()
            q.cb()
            q.clear()
            q.push('z')
            return { es, vs }
        }
        assert.deepEqual(run(false), run(true))
        assert.deepEqual(run(false).vs, [0, 1, 2, 3, 'z'])
    })

})


describe(`_fifo 先進先出之清單`, function() {

    it(`交錯之加入與取出(跨過截去之門檻)與陣列之push、shift結果相同`, function() {
        let q = fifo()
        let m = []
        let seed = 7
        let rnd = () => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return seed / 2147483648
        }
        for (let k = 0; k < 20000; k++) {
            //前半多加入, 後半多取出
            if (rnd() < (k < 10000 ? 0.7 : 0.3)) {
                q.push(k)
                m.push(k)
            }
            else {
                assert.equal(q.shift(), m.shift())
            }
            assert.equal(q.size(), m.length)
            if (k % 997 === 0) {
                assert.deepEqual(q.toArray(), m)
            }
        }
        while (m.length > 0) {
            assert.equal(q.shift(), m.shift())
        }
        assert.deepEqual([q.size(), q.shift(), q.size(), q.toArray()], [0, undefined, 0, []])
    })

    it(`clear後為空且可再用; toArray為新陣列`, function() {
        let q = fifo()
        q.push(1)
        q.push(2)
        q.push(3)
        q.shift()
        let vs = q.toArray()
        vs.push('x')
        assert.deepEqual(q.toArray(), [2, 3])
        q.clear()
        assert.deepEqual([q.size(), q.toArray()], [0, []])
        q.push(4)
        assert.deepEqual([q.size(), q.shift()], [1, 4])
    })

    it(`逐一取出時搬移之元素總數與個數成正比`, function() {
        let q = fifo()
        let n = 0
        let slice = Array.prototype.slice
        for (let i = 0; i < 50000; i++) {
            q.push(i)
        }
        Array.prototype.slice = function(...a) { // eslint-disable-line no-extend-native
            let r = slice.apply(this, a)
            n += r.length
            return r
        }
        try {
            for (let i = 0; i < 50000; i++) {
                q.shift()
            }
        }
        finally {
            Array.prototype.slice = slice // eslint-disable-line no-extend-native
        }
        assert.ok(n > 0 && n <= 50000, `moved ${n}`)
    })

})


describe(`pmQueue 作業間之讓出(真瀏覽器)`, function() {

    this.timeout(11 * 60 * 1000)

    let browser = null
    let h = null

    before(async function() {
        browser = await launchBrowser()
        h = await openPage(browser, { mods: { pmQueue: '/src/pmQueue.mjs' } })
    })

    after(async function() {
        if (h) {
            await h.close()
        }
        if (browser) {
            await browser.close()
        }
    })

    it(`沒有setImmediate之瀏覽器: 次序相同, 且作業間不使用計時器`, async function() {
        let r = await h.page.evaluate(async (src) => {
            let orderOf = new Function(`return ${src}`)() // eslint-disable-line no-new-func
            let pmQueue = window.mods.pmQueue.default
            let nTimer = 0
            let real = window.setTimeout
            window.setTimeout = (...a) => {
                nTimer += 1
                return real.apply(window, a)
            }
            try {
                let order = await orderOf(pmQueue)
                let q = pmQueue(1)
                let vs = await Promise.all(Array.from({ length: 500 }, (_, i) => q(async () => i)))
                return { hasImmediate: typeof window.setImmediate, order, ok: vs.every((v, i) => v === i), n: vs.length, nTimer }
            }
            finally {
                window.setTimeout = real
            }
        }, orderOf.toString())
        assert.deepEqual(r, { hasImmediate: 'undefined', order: ORDER, ok: true, n: 500, nTimer: 0 })
    })

})
