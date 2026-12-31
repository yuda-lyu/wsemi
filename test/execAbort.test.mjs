import cp from 'child_process'
import path from 'path'
import { getEventListeners } from 'events'
import assert from 'assert/strict'
import { isAlive, reapTree, withGuard } from './tools/execTraceKit.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//規則帳本R-EXEC-ABORT-01: execProcess與execCli之opt.signal
//  中止: 以execProcessKillPid終止整棵程序樹, 待終止程序回報且子程序close後以signal.reason之原值reject; 收到reject時子程序與孫程序皆已不存在
//  中止、逾時、自然結束以先發生者定案, 先後一律以觀察回調之事件(非等待時間)安排
//  WSEMI_EXECABORT_SRC可指定被測src資料夾(修前紅用)
let src = process.env.WSEMI_EXECABORT_SRC ? path.resolve(process.env.WSEMI_EXECABORT_SRC) : path.resolve('./src')
let imp = async (n) => (await import(`file:///${path.join(src, `${n}.mjs`).replace(/\\/g, '/')}`)).default
let node = process.execPath

//treeCode, 子程序起一個孫程序(detached且不繼承管線, 只殺子程序者孫程序會留下), 兩者皆永不自行結束; 孫程序已起動後子程序才輸出兩者之pid
let treeCode = `
let c = require('child_process').spawn(process.execPath, ['-e', 'process.stdout.write("r");setInterval(()=>{},1000)'], { detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
c.stdout.once('data', () => { process.stdout.write('pids:' + process.pid + ',' + c.pid + ';') })
setInterval(()=>{},1000)
`
let hang = 'process.stdout.write("up");setInterval(()=>{},1000)'

//nAbort, signal上之中止監聽數
let nAbort = (signal) => getEventListeners(signal, 'abort').length


describe('execAbort', function() {
    this.timeout(60000)

    let execProcess = null
    let execCli = null
    let left = [] //失敗時須收尾之pid
    before(async function() {
        execProcess = await imp('execProcess')
        execCli = await imp('execCli')
    })
    afterEach(async function() {
        for (let pid of left.splice(0)) {
            if (isAlive(pid)) {
                await reapTree(pid)
            }
        }
    })

    //rec, 記事件並於指定之事件呼叫fun; 子程序輸出pids者登記收尾
    let rec = (fun) => {
        let evs = []
        let text = ''
        let r = {
            evs,
            pids: [],
            types: (ts) => evs.filter((e) => ts.includes(e.type)).map((e) => (e.type === 'settle' || e.type === 'done') ? `${e.type}:${e.reason}` : e.type),
            onOut: (s) => {
                text += s
                let m = /pids:(\d+),(\d+);/.exec(text)
                if (m && r.pids.length === 0) {
                    r.pids = [Number(m[1]), Number(m[2])]
                    left.push(...r.pids)
                    fun({ type: 'pids' }, r)
                }
            },
            onTrace: (e) => {
                evs.push(e)
                if (e.type === 'spawn' && typeof e.pid === 'number') {
                    left.push(e.pid)
                }
                fun(e, r)
            },
        }
        return r
    }

    //兩函數之共同情形: run回傳Promise, 結果統一為{ rej }(reject值)或{ val }
    let kinds = {
        'execProcess:spawn': {
            run: (code, opt, r) => execProcess(node, ['-e', code], { ...opt, cbStdout: r.onOut, onTrace: r.onTrace }),
            timeoutKey: 'timeout',
            okOf: (v) => v,
        },
        'execProcess:execFile': {
            run: (code, opt, r) => execProcess(node, ['-e', code], { ...opt, mode: 'execFile', cbStdout: r.onOut, onTrace: r.onTrace }),
            timeoutKey: 'timeout',
            okOf: (v) => v,
        },
        'execCli': {
            run: (code, opt, r) => execCli(node, ['-e', code], { ...opt, onStdout: r.onOut, onTrace: r.onTrace }),
            timeoutKey: 'timeoutMs',
            okOf: (v) => v.stdout,
        },
    }
    let settle = (pm, what) => withGuard(pm.then((val) => ({ val }), (rej) => ({ rej })), 40000, what)

    for (let k in kinds) {
        let kd = kinds[k]
        let cli = k === 'execCli'

        describe(k, function() {

            it('執行中中止: 子程序與孫程序皆已不存在時才以signal.reason之原值reject, 事件為kill後settle(abort), 監聽已移除', async function() {
                needProgs(this, ['ps'])
                let ac = new AbortController()
                let reason = { my: 'reason' }
                let r = rec((e) => {
                    if (e.type === 'pids') {
                        ac.abort(reason)
                    }
                })
                let alive = null
                let res = await settle(kd.run(treeCode, { signal: ac.signal }, r).catch((err) => {
                    alive = r.pids.map(isAlive) //reject當下
                    throw err
                }), 'abort')
                assert.ok(res.rej === reason, 'must reject with the original reason')
                assert.equal(r.pids.length, 2)
                assert.deepEqual(alive, [false, false])
                assert.deepEqual(r.types(['timeout', 'kill', 'settle', 'done']), cli ? ['kill', 'settle:abort', 'done:abort'] : ['kill', 'settle:abort'])
                assert.equal(nAbort(ac.signal), 0)
            })

            it('未給onTrace者同樣終止整棵程序樹並以signal.reason reject', async function() {
                needProgs(this, ['ps'])
                let ac = new AbortController()
                let r = rec((e) => {
                    if (e.type === 'pids') {
                        ac.abort('no trace')
                    }
                })
                let res = await settle(kd.run(treeCode, { signal: ac.signal }, { onOut: r.onOut }), 'abort without onTrace')
                assert.equal(res.rej, 'no trace')
                assert.deepEqual(r.pids.map(isAlive), [false, false])
                assert.equal(nAbort(ac.signal), 0)
            })

            it('呼叫時已中止: 不起子程序, 以signal.reason reject', async function() {
                let reason = new Error('before')
                let r = rec(() => {})
                let res = await settle(kd.run(hang, { signal: AbortSignal.abort(reason) }, r), 'aborted before the call')
                assert.ok(res.rej === reason)
                assert.deepEqual(r.types(['attempt', 'spawn', 'settle', 'done']), cli ? ['done:abort'] : ['settle:abort'])
            })

            it('於spawn事件內同步中止: 亦終止子程序並reject, abort()未給原因者為AbortError', async function() {
                let ac = new AbortController()
                let r = rec((e) => {
                    if (e.type === 'spawn') {
                        ac.abort()
                    }
                })
                let res = await settle(kd.run(hang, { signal: ac.signal }, r), 'abort in the spawn event')
                assert.ok(res.rej === ac.signal.reason)
                assert.equal(res.rej.name, 'AbortError')
                assert.equal(isAlive(r.evs.find((e) => e.type === 'spawn').pid), false)
            })

            it('自然結束先發生: 於settle事件內中止者不影響結果, 監聽已移除', async function() {
                let ac = new AbortController()
                let n = null
                let r = rec((e) => {
                    if (e.type === 'settle') {
                        n = nAbort(ac.signal)
                        ac.abort('late')
                    }
                })
                let res = await settle(kd.run('process.stdout.write("ok1")', { signal: ac.signal }, r), 'natural end first')
                assert.deepEqual([kd.okOf(res.val), n], ['ok1', 0])
                assert.deepEqual(r.types(['kill', 'settle']), ['settle:ok'])
            })

            it('逾時先發生: 於timeout事件內中止者仍以逾時定案', async function() {
                let ac = new AbortController()
                let r = rec((e) => {
                    if (e.type === 'timeout') {
                        ac.abort('late')
                    }
                })
                let res = await settle(kd.run(hang, { signal: ac.signal, [kd.timeoutKey]: 1500 }, r), 'timeout first')
                if (cli) {
                    assert.deepEqual([res.val.ok, res.val.failReason, res.val.error], [false, 'timeout', 'TIMEOUT after 1.5s'])
                }
                else {
                    assert.match(res.rej, /^timeout\[1500ms\]:\n/)
                }
                assert.deepEqual(r.types(['timeout', 'kill', 'settle']), ['timeout', 'kill', 'settle:timeout'])
                assert.equal(nAbort(ac.signal), 0)
            })

            it('中止先發生: 逾時計時器已清除, 不再有timeout事件', async function() {
                let ac = new AbortController()
                let r = rec((e) => {
                    if (e.type === 'pids') {
                        ac.abort('first')
                    }
                })
                let res = await settle(kd.run(treeCode, { signal: ac.signal, [kd.timeoutKey]: 30000 }, r), 'abort first')
                assert.equal(res.rej, 'first')
                assert.deepEqual(r.types(['timeout', 'settle']), ['settle:abort'])
            })

            it('無法啟動: 以啟動失敗定案並移除監聽; 啟動失敗之事件到達前中止者以中止定案', async function() {
                let ac = new AbortController()
                let missing = 'no_such_program_wsemi_abort'
                let go = (signal) => cli ? execCli(missing, [], { signal }) : execProcess(missing, [], { signal, mode: k.split(':')[1] })
                let res = await settle(go(ac.signal), 'spawn error')
                assert.match(cli ? res.val.error : res.rej, /ENOENT/)
                assert.equal(nAbort(ac.signal), 0)
                let pm = go(ac.signal)
                ac.abort('now') //error事件於其後之nextTick才發出
                assert.equal((await settle(pm, 'abort before the error event')).rej, 'now')
            })

            it('給了而非AbortSignal者不起子程序而回報固定訊息, undefined與null視為未給', async function() {
                let msg = 'invalid opt.signal: must be an AbortSignal'
                let bads = [new AbortController(), {}, 'x', 1, true, false, 0, '', { aborted: false, addEventListener() {}, removeEventListener() {} }]
                for (let bad of bads) {
                    let r = rec(() => {})
                    let res = await settle(kd.run('process.stdout.write("ran")', { signal: bad }, r), 'invalid signal')
                    if (cli) {
                        assert.deepEqual(res.val, { ok: false, stdout: '', stderr: '', code: null, error: msg, failReason: 'params', durationMs: 0, attempts: 0 })
                        assert.deepEqual(r.evs, [])
                    }
                    else {
                        assert.equal(res.rej, msg)
                        assert.deepEqual(r.types(['spawn', 'settle']), ['settle:signal'])
                    }
                }
                let opt = {}
                Object.defineProperty(opt, 'signal', {
                    enumerable: true,
                    get: () => {
                        throw new Error('secret')
                    },
                })
                let res = await settle(cli ? execCli(node, ['-e', '0'], opt) : execProcess(node, ['-e', '0'], opt), 'throwing getter')
                assert.equal(cli ? res.val.error : res.rej, msg)
                for (let v of [undefined, null]) {
                    let r = rec(() => {})
                    let res = await settle(kd.run('process.stdout.write("ran")', { signal: v }, r), 'signal not given')
                    assert.equal(kd.okOf(res.val), 'ran')
                }
            })

        })
    }

    describe('execProcess: 查詢字碼頁期間', function() {

        it('查詢期間中止者不起子程序, codeCmd為auto、system、ansi皆同', async function() {
            for (let codeCmd of ['auto', 'system', 'ansi']) {
                let ac = new AbortController()
                let r = rec(() => {})
                let pm = execProcess(node, ['-e', hang], { signal: ac.signal, codeCmd, onTrace: r.onTrace })
                ac.abort(codeCmd) //查詢至少跨一個微任務才完成
                assert.equal((await settle(pm, codeCmd)).rej, codeCmd)
                await new Promise((resolve) => setImmediate(resolve))
                assert.deepEqual(r.types(['spawn', 'settle']), ['settle:abort'])
                assert.equal(nAbort(ac.signal), 0)
            }
        })

    })

    describe('execCli: 重試與驗證期間', function() {

        it('等待重試間隔期間中止: 立即reject而不再啟動, done之reason為abort', async function() {
            let ac = new AbortController()
            let r = rec((e) => {
                if (e.type === 'retry') {
                    queueMicrotask(() => {
                        ac.abort('wait')
                    })
                }
            })
            let res = await settle(execCli(node, ['-e', 'process.exit(3)'], { maxRetries: 2, retryDelayMs: 15000, signal: ac.signal, onTrace: r.onTrace }), 'abort while waiting')
            assert.equal(res.rej, 'wait')
            assert.deepEqual(r.types(['attempt', 'settle', 'done']), ['attempt', 'settle:exit', 'done:abort'])
            assert.deepEqual(r.evs.at(-1), { type: 'done', n: 1, ok: false, reason: 'abort' })
            assert.equal(nAbort(ac.signal), 0)
        })

        it('stopRetryIf、beforeRetry、validate之Promise未落定期間中止: 立即reject', async function() {
            for (let key of ['stopRetryIf', 'beforeRetry', 'validate']) {
                let ac = new AbortController()
                let r = rec(() => {})
                let never = () => {
                    queueMicrotask(() => {
                        ac.abort(key)
                    })
                    return new Promise(() => {})
                }
                let code = key === 'validate' ? 'process.stdout.write("a")' : 'process.exit(3)'
                let res = await settle(execCli(node, ['-e', code], { maxRetries: 1, retryDelayMs: 1, [key]: never, signal: ac.signal, onTrace: r.onTrace }), key)
                assert.equal(res.rej, key)
                assert.deepEqual(r.types(['attempt', 'settle', 'done']), ['attempt', key === 'validate' ? 'settle:abort' : 'settle:exit', 'done:abort'], key)
                assert.equal(nAbort(ac.signal), 0, key)
            }
        })

        it('某次嘗試已定案後才中止: 無重試者回傳該次結果, 尚有重試者不再重試而reject', async function() {
            for (let maxRetries of [0, 1]) {
                let ac = new AbortController()
                let r = rec((e) => {
                    if (e.type === 'settle') {
                        ac.abort('after')
                    }
                })
                let res = await settle(execCli(node, ['-e', 'process.exit(3)'], { maxRetries, retryDelayMs: 1, signal: ac.signal, onTrace: r.onTrace }), `maxRetries ${maxRetries}`)
                if (maxRetries === 0) {
                    assert.deepEqual([res.val.ok, res.val.code, res.val.attempts], [false, 3, 1])
                    assert.deepEqual(r.types(['settle', 'done']), ['settle:exit', 'done:exhausted'])
                }
                else {
                    assert.equal(res.rej, 'after')
                    assert.deepEqual(r.types(['attempt', 'settle', 'done']), ['attempt', 'settle:exit', 'done:abort'])
                }
            }
        })

        it('給了signal而未中止者, 重試、間隔與結果同未給', async function() {
            let ac = new AbortController()
            let r = rec(() => {})
            let res = await settle(execCli(node, ['-e', 'process.exit(3)'], { maxRetries: 1, retryDelayMs: 1, signal: ac.signal, onTrace: r.onTrace }), 'not aborted')
            assert.deepEqual([res.val.ok, res.val.code, res.val.attempts], [false, 3, 2])
            assert.deepEqual(r.types(['attempt', 'settle', 'retry', 'done']), ['attempt', 'settle:exit', 'retry', 'attempt', 'settle:exit', 'done:exhausted'])
            assert.equal(nAbort(ac.signal), 0)
        })

    })

    //keepPipe, 子程序起一個握著其stdout之孫程序後即結束: 中止時pid已不存在而找不到孫程序, close不會來
    let keepPipe = `let c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'ignore'] });process.stdout.write('pids:' + process.pid + ',' + c.pid + ';', () => process.exit(0))`

    describe('內部之等待', function() {

        it('untilAbort: 所等待者reject時原樣傳出並移除監聽; 中止先發生者不等待', async function() {
            let { untilAbort } = await import(`file:///${path.join(src, '_execAbort.mjs').replace(/\\/g, '/')}`)
            let ac = new AbortController()
            for (let signal of [null, ac.signal]) {
                let res = await settle(untilAbort(signal, Promise.reject('bad')), 'reject') // eslint-disable-line prefer-promise-reject-errors
                assert.deepEqual(res, { rej: 'bad' })
            }
            assert.equal(nAbort(ac.signal), 0)
            let pm = untilAbort(ac.signal, new Promise(() => {}))
            ac.abort('x')
            assert.deepEqual(await settle(pm, 'aborted'), { val: { aborted: true, v: undefined } })
        })

    })

    describe('終止失敗之強制定案', function() {

        for (let k of ['execProcess:spawn', 'execCli']) {
            it(`${k}: 子程序已結束而孫程序仍握著管線時, 終止程序回報後3秒仍無close即reject並銷毀管線`, async function() {
                let ac = new AbortController()
                let gone = null
                let r = rec((e, r) => {
                    if (e.type === 'pids') {
                        //待子程序本身已結束(由輸出所得之pid判定)才中止
                        gone = (async () => {
                            while (isAlive(r.pids[0])) {
                                await new Promise((resolve) => setImmediate(resolve))
                            }
                            ac.abort('stuck')
                        })()
                    }
                })
                let res = await settle(kinds[k].run(keepPipe, { signal: ac.signal }, r), 'stuck')
                await gone
                assert.equal(res.rej, 'stuck')
                assert.deepEqual(r.types(['settle']), ['settle:abort'])
                assert.equal(isAlive(r.pids[1]), true) //已知界線: 子程序先結束者無從找到其衍生行程
            })
        }

    })

    describe('行程結束', function() {

        for (let [n, key] of [['execProcess', 'cbStdout'], ['execCli', 'onStdout']]) {
            it(`${n}: 強制定案後即使孫程序仍握著管線, 呼叫端之行程仍自然結束(管線已銷毀)`, function() {
                let code = `
                    import f from './src/${n}.mjs'
                    let alive = (pid) => {
                        try {
                            process.kill(pid, 0)
                            return true
                        }
                        catch (e) {
                            return false
                        }
                    }
                    let ac = new AbortController()
                    let t = ''
                    let on = async (s) => {
                        t += s
                        let m = /pids:(\\d+),(\\d+);/.exec(t)
                        if (m) {
                            t = ''
                            while (alive(Number(m[1]))) {
                                await new Promise((resolve) => setImmediate(resolve))
                            }
                            console.log(m[2])
                            ac.abort('stuck')
                        }
                    }
                    await f(process.execPath, ['-e', ${JSON.stringify(keepPipe)}], { signal: ac.signal, ${key}: on }).catch((e) => console.log(e))
                `
                let r = cp.spawnSync(node, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
                let [pid, rej] = r.stdout.trim().split(/\s+/)
                left.push(Number(pid))
                assert.deepEqual([r.status, rej], [0, 'stuck'], r.stderr)
                assert.equal(isAlive(Number(pid)), true) //前提: 孫程序確實仍在(管線仍被握著)
            })
        }

        it('中止定案後不留計時器與監聽, 行程自然結束', function() {
            let code = `
                import execCli from './src/execCli.mjs'
                import execProcess from './src/execProcess.mjs'
                for (let f of [execCli, execProcess]) {
                    let ac = new AbortController()
                    let t0 = 0
                    await f(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { signal: ac.signal, onTrace: (e) => { if (e.type === 'spawn') { ac.abort('x') } } }).catch((e) => console.log(e))
                }
                console.log(process.getActiveResourcesInfo().filter((s) => s === 'Timeout').length)
            `
            let r = cp.spawnSync(node, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
            assert.deepEqual([r.status, r.stdout.trim().split(/\s+/)], [0, ['x', 'x', '0']], r.stderr)
        })

    })

})
