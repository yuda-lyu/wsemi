import fs from 'fs'
import assert from 'assert/strict'
import { inspect } from 'util'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import alive from '../src/alive.mjs'
import cache from '../src/cache.mjs'
import cacheSt from '../src/cacheSt.mjs'
import queue from '../src/queue.mjs'
import fsTask from '../src/fsTask.mjs'
import domDrag from '../src/domDrag.mjs'
import getDiag from '../src/getDiag.mjs'
import { mkFakeDom, clearFakeDom } from './tools/fakeDom.mjs'


//使用端之監聽器拋錯而沒有error監聽器時, 經建構選項之funLog通報(R-DIAG-01規則14); 未給者寫console.error
//  畫面類(domDetect、domDragPointer、domDropFiles、domIsStable、domIsVisible)之同種案例在各自之測試檔


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdTmp = join(__dirname, '_tmp', 'optFunLog') //測試夾具, after刪除

//until, 等到cond成立(以觀察對象為準), 逾時視為失敗
let until = async (cond, msg) => {
    let t0 = performance.now()
    while (!cond()) {
        if (performance.now() - t0 > 10000) {
            throw new Error(`timeout: ${msg}`)
        }
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
}

let boom = () => {
    throw new TypeError('token=SECRET-9f3a')
}

//SITES, [函數名, 以opt建立並使監聽器拋錯一次以上之函數(回傳清除函數)]
let nTask = 0
let SITES = [
    ['alive', (opt) => {
        let o = alive({ timeAlive: 60000, timeDetect: 60000, ...opt })
        o.on('message', boom)
        o.trigger('a', 1)
        return () => o.clear()
    }],
    ['cache', (opt) => {
        let o = cache(opt)
        o.on('message', boom)
        o.set('k', { fun: async () => 1, inputs: [], timeExpired: 60000 })
        o.get('k')
        return () => o.clear('k')
    }],
    ['cacheSt', (opt) => {
        let o = cacheSt({ timeExpire: 60000, timeDetect: 60000, ...opt })
        o.on('set', boom)
        o.set('k', 1)
        return () => o.clear && o.clear()
    }],
    ['queue', (opt) => {
        let o = queue(5, opt)
        o.on('message', boom)
        o.push(1)
        return () => o.clear()
    }],
    ['fsTask', (opt) => {
        nTask++
        let fd = join(fdTmp, `t${nTask}`)
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(join(fd, 'a.txt'), 'A')
        let o = fsTask(fd, { timeInterval: 20, fdStorage: join(fdTmp, `s${nTask}`), ...opt })
        o.on('change', boom)
        return () => o.clear()
    }],
    ['domDrag', (opt) => {
        //microtask路徑: 拖曳中起手元素離開頁面, 對經過中之項目送leave
        let env = mkFakeDom()
        let els = [0, 1].map((i) => {
            let el = env.body.appendChild(new env.Ele('div', { rect: { left: 0, top: 50 * i, width: 100, height: 40 } }))
            el.setAttribute('dragindex', String(i))
            env.setStack(10, 10 + 50 * i, [el, env.body])
            return { el, d: domDrag(el, { group: 'optFunLog', timeDragStartDelay: 0, ...opt }) }
        })
        els[1].d.on('leave', boom)
        let mp = (i) => ({ clientX: 10, clientY: 10 + 50 * i, pageX: 10, pageY: 10 + 50 * i, isTrusted: true, sourceCapabilities: { firesTouchEvents: false }, button: 0, buttons: 1 })
        els[0].el.dispatch('mousedown', mp(0))
        env.winDispatch('mousemove', mp(1))
        els[0].d.unbind()
        els[0].el.remove()
        return () => {
            els.forEach((v) => v.d.clear())
            clearFakeDom()
        }
    }],
]


describe(`opt.funLog of the functions that emit events`, function() {

    this.timeout(60000)

    let ce = null
    let printed = []

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    beforeEach(function() {
        ce = console.error
        printed = []
        console.error = (...a) => printed.push(a)
    })

    afterEach(function() {
        console.error = ce
    })

    for (let [fn, run] of SITES) {
        let exp = [`[wsemi ${fn}] listener threw`, { errType: 'TypeError' }]
        let own = () => printed.filter((v) => v[0] === exp[0]) //本函數之輸出: 前一案清除時仍在途之事件可能於本案才輸出
        let isDetail = (v) => inspect(v[1]).includes('TypeError: token=***')

        it(`${fn}: should give a listener throw to opt.funLog and write nothing to the console`, async function() {
            let logs = []
            let stop = run({ funLog: (...a) => logs.push(a) })
            try {
                await until(() => logs.length > 0 || own().length > 0, fn)
            }
            finally {
                stop()
            }
            assert.deepEqual(logs[0].slice(0, 2), exp)
            assert.deepEqual(own(), [])
        })

        it(`${fn}: should write only the fixed text and the safe summary to the console when opt.funLog is not given`, async function() {
            let stop = run({})
            try {
                await until(() => own().length > 0, fn)
            }
            finally {
                stop()
            }
            assert.deepEqual(own()[0], exp)
        })

        it(`${fn}: should add the masked detail to the console when opt.logDetail is true`, async function() {
            let stop = run({ logDetail: true })
            try {
                await until(() => own().some(isDetail), fn)
            }
            finally {
                stop()
            }
            let v = own().find(isDetail)
            assert.deepEqual([v.length, inspect(v).includes('SECRET')], [2, false])
        })
    }

    it(`getDiag should read only an own logDetail`, function() {
        let f = (opt) => {
            let n = printed.length
            let diag = getDiag(opt)
            diag('L', diag.brief(new Error('x')), () => 'DETAIL', 'error')
            return inspect(printed[n]).includes('DETAIL')
        }
        assert.deepEqual([f({ logDetail: true }), f(Object.create({ logDetail: true })), f({})], [true, false, false])
    })

    it(`getDiag should read only an own funLog`, function() {
        let logs = []
        let diag = getDiag(Object.create({ funLog: (...a) => logs.push(a) }))
        diag('L', { errType: 'Error' }, () => null, 'error')
        assert.deepEqual([logs.length, printed.length], [0, 1])
    })

})
