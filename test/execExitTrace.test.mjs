import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import execProcess from '../src/execProcess.mjs'
import execCli from '../src/execCli.mjs'
import execCliSession from '../src/execCliSession.mjs'
import execCliJsonRpc from '../src/execCliJsonRpc.mjs'
import { recTrace, withGuard, isAlive, reapTree } from './tools/execTraceKit.mjs'
import { scHolder, gpidOf, killPid, waitGone } from './tools/execCliTraceKit.mjs'
import { noKill, gateCode } from './tools/execForcedKit.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//規則帳本R-EXEC-EXIT-01: 逾時或中止後仍收不到close而強制落定者, 其後close發生時以opt.onTrace通知一次exit{ pid, code, signal }; 未強制落定者不通知
//  settle仍恰一次且先於exit; 通知當下該pid已不存在; execProcess三種模式與execCli同詞彙
describe(`execExitTrace`, function() {
    this.timeout(60000)

    let node = process.execPath
    let dir = path.resolve(`./test/_tmp/execExitTrace-${process.pid}`)
    let left = [] //收尾用之pid
    let restore = null
    let seq = 0

    before(function() {
        fs.mkdirSync(dir, { recursive: true })
    })
    afterEach(async function() {
        if (restore !== null) {
            restore()
            restore = null
        }
        for (let pid of left.splice(0)) {
            if (isAlive(pid)) {
                await reapTree(pid)
            }
        }
    })
    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //mkChild, 寫出子程序腳本, 回傳{ fp, gate }
    let mkChild = (code) => {
        seq++
        let gate = path.join(dir, `gate${seq}`)
        let fp = path.join(dir, `child${seq}.mjs`)
        fs.writeFileSync(fp, gateCode(gate, code))
        return { fp, open: () => fs.writeFileSync(gate, '') }
    }

    //rec, 記事件, 並記exit通知當下該pid是否仍在、子程序自己之pid(exec模式之pid為shell)
    let rec = () => {
        let tr = recTrace({ guard: 20000 })
        let r = { tr, aliveAtExit: [], self: null }
        r.onTrace = (e) => {
            if (e.type === 'spawn' && typeof e.pid === 'number') {
                left.push(e.pid)
            }
            if (e.type === 'exit') {
                r.aliveAtExit.push([e.pid, r.self].filter((p) => p !== null).map(isAlive))
            }
            tr.on(e)
        }
        r.onOut = (s) => {
            let m = /up:(\d+);/.exec(s)
            if (m) {
                r.self = Number(m[1])
                left.push(r.self)
            }
        }
        r.types = () => tr.events.filter((e) => e.type !== 'data').map((e) => e.type === 'settle' || e.type === 'done' ? `${e.type}:${e.reason}` : e.type)
        return r
    }

    let kinds = {
        'execProcess:spawn': (fp, opt, r) => execProcess(node, [fp], { timeout: opt.ms, signal: opt.signal, cbStdout: r.onOut, onTrace: r.onTrace }),
        'execProcess:exec': (fp, opt, r) => execProcess(node, [fp], { mode: 'exec', timeout: opt.ms, signal: opt.signal, cbStdout: r.onOut, onTrace: r.onTrace }),
        'execProcess:execFile': (fp, opt, r) => execProcess(node, [fp], { mode: 'execFile', timeout: opt.ms, signal: opt.signal, cbStdout: r.onOut, onTrace: r.onTrace }),
        'execCli': (fp, opt, r) => execCli(node, [fp], { timeoutMs: opt.ms === undefined ? 60000 : opt.ms, signal: opt.signal, onStdout: r.onOut, onTrace: r.onTrace }),
    }
    let settle = (pm, what) => withGuard(pm.then((val) => ({ val }), (rej) => ({ rej })), 40000, what)
    let last = (r) => r.tr.events[r.tr.events.length - 1]

    for (let k in kinds) {
        let run = kinds[k]
        let cli = k === 'execCli'

        it(`${k}: 逾時而強制落定時子程序仍在, 其結束後才通知一次exit(離開碼), 通知當下該pid已不存在`, async function() {
            let c = mkChild(7)
            let r = rec()
            restore = noKill()
            let res = await settle(run(c.fp, { ms: 1500 }, r), 'forced settle')
            let pid = r.tr.events.find((e) => e.type === 'spawn').pid
            assert.equal(r.self !== null, true, 'the child must have started')
            assert.deepEqual([isAlive(pid), isAlive(r.self)], [true, true]) //前提: 落定時子程序仍在執行
            if (cli) {
                assert.deepEqual([res.val.ok, res.val.failReason], [false, 'stuck'])
                assert.deepEqual(r.types(), ['attempt', 'spawn', 'timeout', 'kill', 'settle:stuck', 'done:exhausted'])
            }
            else {
                assert.equal(res.rej, `timeout[1500ms]:\nup:${r.self};`)
                assert.deepEqual(r.types(), ['spawn', 'timeout', 'kill', 'settle:timeout'])
            }
            restore()
            restore = null
            let n = r.tr.events.length
            c.open()
            await r.tr.wait((e) => e.type === 'exit')
            assert.deepEqual(last(r), { type: 'exit', pid, code: 7, signal: null })
            assert.equal(r.tr.events.length, n + 1)
            assert.deepEqual(r.aliveAtExit, [[false, false]])
        })

        it(`${k}: 中止而強制落定者亦同, 拒絕值為signal.reason之原值`, async function() {
            let c = mkChild(0)
            let r = rec()
            let ac = new AbortController()
            let reason = { my: 'reason' }
            restore = noKill()
            let pm = settle(run(c.fp, { signal: ac.signal }, r), 'forced abort')
            await r.tr.wait((e) => e.type === 'data')
            ac.abort(reason)
            let res = await pm
            assert.ok(res.rej === reason, 'must reject with the original reason')
            let pid = r.tr.events.find((e) => e.type === 'spawn').pid
            assert.deepEqual([isAlive(pid), isAlive(r.self)], [true, true])
            assert.deepEqual(r.types(), cli ? ['attempt', 'spawn', 'kill', 'settle:abort', 'done:abort'] : ['spawn', 'kill', 'settle:abort'])
            restore()
            restore = null
            let n = r.tr.events.length
            c.open()
            await r.tr.wait((e) => e.type === 'exit')
            assert.deepEqual(last(r), { type: 'exit', pid, code: 0, signal: null })
            assert.equal(r.tr.events.length, n + 1)
            assert.deepEqual(r.aliveAtExit, [[false, false]])
        })

        it(`${k}: 未強制落定者(正常結束、離開碼非0、逾時而收到close、中止而收到close)不通知exit`, async function() {
            if (k === 'execProcess:exec') {
                needProgs(this, ['ps']) //非Windows由shell起子程序, 沒有ps即查不到子孫而只結束shell, 成為強制落定
            }
            let ok = mkChild(0)
            let bad = mkChild(3)
            let hang = mkChild(0)
            ok.open()
            bad.open()
            let rs = [rec(), rec(), rec(), rec()]
            await settle(run(ok.fp, {}, rs[0]), 'ok')
            await settle(run(bad.fp, {}, rs[1]), 'code')
            await settle(run(hang.fp, { ms: 1500 }, rs[2]), 'timeout')
            let ac = new AbortController()
            let pm = settle(run(hang.fp, { signal: ac.signal }, rs[3]), 'abort')
            await rs[3].tr.wait((e) => e.type === 'data')
            ac.abort()
            await pm
            let ends = cli ? [['settle:ok', 'done:ok'], ['settle:exit', 'done:exhausted'], ['timeout', 'kill', 'settle:timeout', 'done:exhausted'], ['kill', 'settle:abort', 'done:abort']] : [['settle:ok'], ['settle:code'], ['timeout', 'kill', 'settle:timeout'], ['kill', 'settle:abort']]
            assert.deepEqual(rs.map((r) => r.types()), ends.map((e) => (cli ? ['attempt', 'spawn'] : ['spawn']).concat(e)))
        })
    }

    //execCliSession: 逾killWaitMs而強制定案(exited: false)後, 同一詞彙; execCliJsonRpc之onTrace原樣轉交, 事件相同
    let sessions = {
        '逾時': (fp, r) => new Promise((resolve) => {
            execCliSession(node, [fp], { timeoutMs: 1500, killWaitMs: 200, onStdout: r.onOut, onTrace: r.onTrace, onExit: resolve })
        }),
        'stop()': async (fp, r) => {
            let s = execCliSession(node, [fp], { exitGraceMs: 0, killWaitMs: 200, onStdout: r.onOut, onTrace: r.onTrace })
            await r.tr.wait((e) => e.type === 'data')
            return s.stop()
        },
    }

    for (let k in sessions) {
        it(`execCliSession(${k}): 強制定案時子進程仍在, 其結束後才通知一次exit(離開碼), 通知當下該pid已不存在`, async function() {
            let c = mkChild(7)
            let r = rec()
            restore = noKill()
            let { val } = await settle(sessions[k](c.fp, r), 'forced settle')
            let pid = r.tr.events.find((e) => e.type === 'spawn').pid
            assert.deepEqual([val.exited, val.pid, isAlive(pid), r.self], [false, pid, true, pid])
            assert.deepEqual(r.types(), k === '逾時' ? ['spawn', 'timeout', 'kill', 'settle:undefined'] : ['spawn', 'stop', 'grace', 'kill', 'settle:undefined'])
            restore()
            restore = null
            let n = r.tr.events.length
            c.open()
            await r.tr.wait((e) => e.type === 'exit')
            assert.deepEqual(last(r), { type: 'exit', pid, code: 7, signal: null })
            assert.equal(r.tr.events.length, n + 1)
            assert.deepEqual(r.aliveAtExit, [[false, false]])
        })
    }

    it(`execCliSession: 未強制定案者(自行結束、逾時而終止成功)不通知exit; execCliJsonRpc強制定案者同樣通知`, async function() {
        let c = mkChild(3)
        c.open()
        let hang = mkChild(0)
        let rs = [rec(), rec(), rec()]
        for (let [i, fp, ms] of [[0, c.fp, 20000], [1, hang.fp, 1500]]) {
            let r = rs[i]
            let { val } = await settle(new Promise((resolve) => {
                execCliSession(node, [fp], { timeoutMs: ms, killWaitMs: 20000, onStdout: r.onOut, onTrace: r.onTrace, onExit: resolve })
            }), 'normal')
            assert.equal(val.exited, true)
        }
        //rpc, 子進程不回應而逾時, 收尾之stop()亦終止不了它
        restore = noKill()
        await settle(execCliJsonRpc(node, [hang.fp], [{ method: 'm' }], { timeoutMs: 1500, exitGraceMs: 0, onTrace: rs[2].onTrace }), 'rpc')
        await rs[2].tr.wait((e) => e.type === 'settle')
        restore()
        restore = null
        hang.open()
        await rs[2].tr.wait((e) => e.type === 'exit')
        let pid = rs[2].tr.events.find((e) => e.type === 'spawn').pid
        assert.deepEqual(last(rs[2]), { type: 'exit', pid, code: 0, signal: null })
        assert.deepEqual(rs.map((r) => r.types().filter((t) => t === 'exit').length), [0, 0, 1]) //前兩者之close早於rpc之結束
    })

    for (let k of ['execProcess:spawn', 'execCli', 'execCliSession']) {

        it(`${k}: 因訊號結束者, 有訊號之平台code為null而signal為訊號名, Windows(以process.kill結束)為離開碼1`, async function() {
            let c = mkChild(0)
            let r = rec()
            restore = noKill()
            let pm = k === 'execCliSession'
                ? new Promise((resolve) => {
                    execCliSession(node, [c.fp], { timeoutMs: 1500, killWaitMs: 200, onTrace: r.onTrace, onExit: resolve })
                })
                : kinds[k](c.fp, { ms: 1500 }, r)
            await settle(pm, 'forced settle')
            restore()
            restore = null
            let pid = r.tr.events.find((e) => e.type === 'spawn').pid
            process.kill(pid, 'SIGKILL')
            await r.tr.wait((e) => e.type === 'exit')
            assert.deepEqual(last(r), process.platform === 'win32' ? { type: 'exit', pid, code: 1, signal: null } : { type: 'exit', pid, code: null, signal: 'SIGKILL' })
        })

    }

    it(`子程序已結束而其衍生之行程仍握著管線: execProcess於強制落定後隨即通知exit(只表示子程序本身結束), execCli不銷毀管線者於衍生之行程結束後才通知`, async function() {
        let fp = path.join(dir, 'holder.cjs')
        fs.writeFileSync(fp, scHolder)
        for (let k of ['execProcess:spawn', 'execCli']) {
            let r = rec()
            let gpid = null
            r.onOut = (s) => {
                gpid = gpidOf(s) || gpid
                left.push(gpid)
            }
            let pm = settle(kinds[k](fp, { ms: 2000 }, r), 'orphan')
            await r.tr.wait((e) => e.type === 'data')
            let pid = r.tr.events.find((e) => e.type === 'spawn').pid
            assert.equal(await waitGone(pid), true)
            await pm
            if (k === 'execCli') {
                assert.deepEqual(r.types(), ['attempt', 'spawn', 'timeout', 'kill', 'settle:stuck', 'done:exhausted'])
                assert.equal(isAlive(gpid), true)
                assert.equal(await killPid(gpid), true)
                await r.tr.wait((e) => e.type === 'exit')
            }
            else {
                await r.tr.wait((e) => e.type === 'exit')
                assert.deepEqual(r.types(), ['spawn', 'timeout', 'kill', 'settle:timeout', 'exit'])
                assert.equal(isAlive(gpid), true) //衍生之行程仍在執行
                assert.equal(await killPid(gpid), true)
            }
            assert.deepEqual(last(r), { type: 'exit', pid, code: 0, signal: null })
        }
    })

})
