import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import pmKeyMutex from '../src/pmKeyMutex.mjs'
import { withGetter, revoked } from './tools/hostileValues.mjs'


//規格(pmKeyMutex之JSDoc): opt.startNow為true時, 同key前面沒有呼叫者於run呼叫內即開始fn; 前面有呼叫者照排隊


let NOW = { startNow: true }

//gate, 可由外部落定之Promise
let gate = () => {
    let o = {}
    o.pm = new Promise((resolve, reject) => {
        o.resolve = resolve
        o.reject = reject
    })
    return o
}


describe('pmKeyMutex opt.startNow', function() {

    it('前面沒有呼叫: 未給者fn於微任務開始, 為true者於run返回前開始(其同步部分已執行完)', async function() {
        for (let [opt, exp] of [[undefined, ['after run', 'fn']], [{}, ['after run', 'fn']], [NOW, ['fn', 'after run']], [{ startNow: true, waitMs: 1000 }, ['fn', 'after run']]]) {
            let mx = pmKeyMutex()
            let log = []
            let p = mx('k', () => {
                log.push('fn')
                return 'v'
            }, opt)
            log.push('after run')
            assert.equal(await p, 'v')
            assert.deepEqual(log, exp)
        }
    })

    it('前面有呼叫(執行中或排隊中)者照排隊, 不同時執行; 佇列清空後再呼叫者又於當下開始', async function() {
        let mx = pmKeyMutex()
        let log = []
        let g = gate()
        let p1 = mx('k', async () => {
            log.push('1 start')
            await g.pm
            log.push('1 end')
        }, NOW)
        let p2 = mx('k', () => log.push('2'), NOW)
        let p3 = mx('k', () => log.push('3'))
        let p4 = mx('other', () => log.push('other'), NOW)
        assert.deepEqual(log, ['1 start', 'other'])
        g.resolve()
        await Promise.all([p1, p2, p3, p4])
        assert.deepEqual(log, ['1 start', 'other', '1 end', '2', '3'])
        let p5 = mx('k', () => log.push('5'), NOW)
        assert.equal(log.at(-1), '5')
        await p5
    })

    it('fn之同步部分再以同key呼叫run者排在本次之後, 不與本次重疊', async function() {
        let mx = pmKeyMutex()
        let log = []
        let inner
        let p = mx('k', async () => {
            log.push('outer start')
            inner = mx('k', () => log.push('inner'), NOW)
            log.push('outer after inner run')
            await Promise.resolve()
            log.push('outer end')
        }, NOW)
        assert.deepEqual(log, ['outer start', 'outer after inner run'])
        await p
        await inner
        assert.deepEqual(log, ['outer start', 'outer after inner run', 'outer end', 'inner'])
    })

    it('fn同步拋錯或拒絕: run不同步拋錯而拒絕該次呼叫, 其後之呼叫照常執行', async function() {
        for (let mk of [() => {
            throw new Error('sync')
        }, async () => {
            throw new Error('sync')
        }]) {
            let mx = pmKeyMutex()
            let p = mx('k', mk, NOW)
            let p2 = mx('k', () => 2, NOW)
            await assert.rejects(p, { message: 'sync' })
            assert.equal(await p2, 2)
            assert.equal(await mx('k', () => 3, NOW), 3)
        }
        let mx = pmKeyMutex()
        await assert.rejects(mx('k', 1, NOW), (e) => e === 'invalid fn: must be a function')
    })

    it('事件之種類與先後同未給者: queue(ahead 0)、start、done, 皆先於呼叫端之續行; queue事件內再以同key呼叫者排在本次之後', async function() {
        let runWith = async (opt) => {
            let mx = pmKeyMutex()
            let es = []
            await mx('k', () => 1, { ...opt, onTrace: (e) => es.push(e) })
            es.push('settled')
            return JSON.stringify(es)
        }
        assert.equal(await runWith(NOW), await runWith({}))
        assert.equal(await runWith({ startNow: true, waitMs: 1000 }), await runWith({ waitMs: 1000 }))
        let mx = pmKeyMutex()
        let log = []
        let inner
        await mx('k', () => log.push('outer'), {
            startNow: true,
            onTrace: (e) => {
                if (e.type === 'queue') {
                    inner = mx('k', () => log.push('inner'), NOW)
                }
            }
        })
        await inner
        assert.deepEqual(log, ['outer', 'inner'])
    })

    it('恰為true才生效; 非布林、繼承、讀取拋錯者視為未給', async function() {
        for (let opt of [{ startNow: 1 }, { startNow: 'true' }, { startNow: false }, Object.create({ startNow: true }), withGetter({}, 'startNow'), revoked({}), [true]]) {
            let mx = pmKeyMutex()
            let started = false
            let p = mx('k', () => {
                started = true
            }, opt)
            assert.equal(started, false)
            await p
            assert.equal(started, true)
        }
    })

    it('opt.debug為true時, startNow無效者告知一次, 訊息指明所須之種類與所用之預設', async function() {
        let got = []
        await pmKeyMutex()('k', () => 1, { startNow: 1, debug: true, funLog: (msg) => got.push(msg) })
        assert.deepStrictEqual(got, ['[wsemi pmKeyMutex] invalid opt.startNow: must be a boolean, using default false'])
    })

    it('與waitMs並用: 已開始者不設等候計時器, 行程不因waitMs延後結束(子行程)', function() {
        this.timeout(40000)
        let url = new URL('../src/pmKeyMutex.mjs', import.meta.url).href
        let code = `import pmKeyMutex from ${JSON.stringify(url)}; let set = 0; let st = globalThis.setTimeout; globalThis.setTimeout = (...a) => { set++; return st(...a) }; let mx = pmKeyMutex(); mx('k', () => 1, { startNow: true, waitMs: 600000 }).then((v) => console.log('v' + v + ' timers ' + set))`
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.equal(r.error, undefined)
        assert.equal(String(r.stdout).trim(), 'v1 timers 0', String(r.stderr))
        assert.equal(r.status, 0)
    })

    it('與waitMs並用而前面有呼叫者仍受等候上限約束', async function() {
        let mx = pmKeyMutex()
        let g = gate()
        let p1 = mx('k', () => g.pm, NOW)
        await assert.rejects(mx('k', () => 'never', { startNow: true, waitMs: 0 }), (e) => e === 'exceeded waitMs')
        g.resolve(1)
        assert.equal(await p1, 1)
    })

})
