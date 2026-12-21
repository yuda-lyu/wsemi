import assert from 'assert'
import cp from 'child_process'
import fs from 'fs'
import net from 'net'
import execProcessPortPids from '../src/execProcessPortPids.mjs'
import execProcessPortPidsSync from '../src/execProcessPortPidsSync.mjs'
import kit from '../src/_execPortPids.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { ok, err, THROW, NS, PS, fakeExec, fakeExecAsync, CASES, recEvents, checkEvents } from './tools/portPidsKit.mjs'
import { both, runSync, runAsync, withMode, hostileOpts, isThenable } from './tools/useSyncKit.mjs'


//規格〈同步與非同步模式之統一〉(S1、S2、S4、S5、S6、S8、S9): execProcessPortPids新增opt.useSync(預設false非同步); 同一組輸入(判定表之全部案例、各種執行失敗、逾時、returnDetail)兩種模式之值相同、失敗訊息相同;
//  兩種模式共用同一份指令組成、解析、判定與事件; 舊名execProcessPortPidsSync保留且契約不變(失敗回傳null、不拋錯、returnDetail為true時查詢結果回傳明細物件)
let MSG_PORT = 'invalid port: must be an integer from 1 to 65535'
let MSG_OPT = 'invalid opt: must be a readable object'
let MSG_PROMISE = 'exec returned a Promise, which the sync version cannot wait for'


//slowSpawn, 內建執行函數之spawn與spawnSync以不結束之行程代替(驗逾時), 回傳還原函數; 同時記錄是否被呼叫
let slowSpawn = () => {
    let o1 = cp.spawn
    let o2 = cp.spawnSync
    let n = { spawn: 0, spawnSync: 0 }
    cp.spawn = (prog, args, o) => {
        n.spawn++
        return o1(process.execPath, ['-e', 'setInterval(()=>{},1000)'], o)
    }
    cp.spawnSync = (prog, args, o) => {
        n.spawnSync++
        return o2(process.execPath, ['-e', 'setInterval(()=>{},1000)'], o)
    }
    return {
        n,
        restore: () => {
            cp.spawn = o1
            cp.spawnSync = o2
        },
    }
}

//noSpawn, 內建執行函數之spawn與spawnSync以計數替身代替(證明未起任何子指令), 回傳{ n, restore }
let noSpawn = () => {
    let o1 = cp.spawn
    let o2 = cp.spawnSync
    let n = { spawn: 0, spawnSync: 0 }
    cp.spawn = () => {
        n.spawn++
        throw new Error('spawn must not be called')
    }
    cp.spawnSync = () => {
        n.spawnSync++
        throw new Error('spawnSync must not be called')
    }
    return {
        n,
        restore: () => {
            cp.spawn = o1
            cp.spawnSync = o2
        },
    }
}


describe(`execProcessPortPids opt.useSync: 輸入讀取與警告(S2、S8)`, function() {

    //logOpt, 組一個自有getter之opt, 每次讀取記入log(證明讀取次序與次數); 各鍵值皆為undefined(視為未給)
    let logOpt = (log, extra = {}) => {
        let o = {}
        for (let k of ['timeout', 'useBoth', 'returnDetail', 'platform', 'exec', 'onTrace', 'useSync', 'debug', 'funLog']) {
            let get = () => {
                log.push(k)
                return extra[k]
            }
            Object.defineProperty(o, k, { enumerable: true, configurable: true, get })
        }
        return o
    }
    let DEFS = { async: () => 'A', sync: () => 'S' }
    let KEYS = ['timeout', 'useBoth', 'returnDetail', 'platform', 'exec', 'onTrace']

    //S2: opt.useSync排於其餘各業務鍵之後讀、debug之前, 每鍵只讀一次; 舊名之同步版(強制同步)與readInput(只收預設執行函數)不讀opt.useSync
    it('should read opt.useSync after the business keys and before debug, once per key, and not at all when forced', function() {
        let l1 = []
        let r1 = kit.readInput(80, logOpt(l1), DEFS.async)
        assert.strict.deepStrictEqual(l1, [...KEYS, 'debug'])
        assert.strict.strictEqual('useSync' in r1, false)

        let l2 = []
        let r2 = kit.readInputMode(80, logOpt(l2), DEFS, true)
        assert.strict.deepStrictEqual(l2, [...KEYS, 'debug'])
        assert.strict.strictEqual(r2.useSync, true)
        assert.strict.strictEqual(r2.cfg.exec, DEFS.sync)

        let l3 = []
        let r3 = kit.readInputMode(80, logOpt(l3), DEFS, null)
        assert.strict.deepStrictEqual(l3, [...KEYS, 'useSync', 'debug'])
        assert.strict.strictEqual(r3.useSync, false)
        assert.strict.strictEqual(r3.cfg.exec, DEFS.async)

        let l4 = []
        let r4 = kit.readInputMode(80, logOpt(l4, { useSync: true }), DEFS, null)
        assert.strict.deepStrictEqual(l4, [...KEYS, 'useSync', 'debug'])
        assert.strict.strictEqual(r4.useSync, true)
        assert.strict.strictEqual(r4.cfg.exec, DEFS.sync)
    })

    //警告之標籤與文字(S2): 非布林之useSync取預設false並警告一次, 不洩漏其值; 其餘選項之警告同標籤
    it('should warn once with the function tag for an invalid opt.useSync, without echoing the value', async function() {
        let EXP = '[wsemi execProcessPortPids] invalid opt.useSync: must be a boolean, using default false'
        getOptReader.resetWarned() //警告同一行程只出一次, 先清除
        let logs = []
        let calls = []
        let p = execProcessPortPids(8080, { useSync: 'SECRET-true', platform: 'win32', exec: fakeExec({ netstat: ok(NS.v4) }, calls), debug: true, funLog: (msg) => logs.push(msg) })
        assert.strict.strictEqual(isThenable(p), true)
        assert.strict.deepStrictEqual(await p, [1111])
        assert.strict.deepStrictEqual(logs, [EXP])
        assert.strict.strictEqual(logs.join('').includes('SECRET'), false)

        //有效之useSync不警告
        let logs2 = []
        let v = execProcessPortPids(8080, { useSync: true, platform: 'win32', exec: fakeExec({ netstat: ok(NS.v4) }, []), debug: true, funLog: (msg) => logs2.push(msg) })
        assert.strict.deepStrictEqual(v, [1111])
        assert.strict.deepStrictEqual(logs2, [])
    })

    //警告之標籤: 新函數(兩種模式)、舊名、readInput皆為[wsemi execProcessPortPids](與其他選項同標籤)
    it('should tag the warning of an invalid opt.timeout with the function name in every entry', async function() {
        let EXP = `[wsemi execProcessPortPids] invalid opt.timeout: must be a valid number (use 'timer', gt 0), using default 10000`
        let run = async (f) => {
            getOptReader.resetWarned() //警告同一行程只出一次, 每次先清除
            let logs = []
            let calls = []
            await f({ timeout: -1, platform: 'win32', exec: fakeExec({ netstat: ok(NS.v4) }, calls), debug: true, funLog: (msg) => logs.push(msg) })
            return logs
        }
        assert.strict.deepStrictEqual(await run((o) => execProcessPortPids(8080, o)), [EXP])
        assert.strict.deepStrictEqual(await run((o) => execProcessPortPids(8080, { ...o, useSync: true })), [EXP])
        assert.strict.deepStrictEqual(await run((o) => execProcessPortPidsSync(8080, o)), [EXP])

        getOptReader.resetWarned()
        let logs = []
        kit.readInput(80, { timeout: -1, debug: true, funLog: (msg) => logs.push(msg) }, DEFS.async)
        assert.strict.deepStrictEqual(logs, [EXP])
        getOptReader.resetWarned()
    })

})


describe(`execProcessPortPids opt.useSync: 同一組輸入兩種模式(S4、S5、S8)`, function() {

    //判定表之全部案例各跑兩種模式: 值相同(S4)、失敗訊息相同(S5)、事件序列相同且凍結(S8)、交給執行函數之指令與限制相同(S8)
    for (let c of CASES) {
        it(`${c.name}`, async function() {
            let calls = { sync: [], async: [] }
            let evs = { sync: recEvents(), async: recEvents() }
            let mk = (u) => {
                let k = u ? 'sync' : 'async'
                return withMode({ platform: c.platform || 'win32', useBoth: c.useBoth, exec: fakeExec(c.outs, calls[k]), onTrace: evs[k].on, timeout: 1234 }, u)
            }
            let { sync } = await both((u) => execProcessPortPids(8080, mk(u)), c.name)
            assert.strict.deepStrictEqual(sync.ok, c.pids !== null)
            if (c.pids !== null) {
                //對應判定表之預期PID(S4)
                assert.strict.deepStrictEqual(sync.value, c.pids)
            }
            else {
                assert.strict.ok(c.msg.test(sync.message), sync.message)
                assert.strict.ok(sync.message.startsWith('port[8080] listener query failed: '), sync.message)
            }
            assert.strict.deepStrictEqual(calls.sync, calls.async)
            assert.strict.deepStrictEqual(calls.sync.map((x) => x.src), c.srcs)
            for (let x of calls.sync) {
                assert.strict.deepStrictEqual([x.timeout, x.maxBuffer], [1234, kit.MAX_BUFFER])
            }
            assert.strict.deepStrictEqual(evs.sync.evs, evs.async.evs)
            checkEvents(evs.sync.evs, c.srcs)
            let st = evs.sync.evs[evs.sync.evs.length - 1]
            if (c.pids === null) {
                assert.strict.strictEqual(st.msg, sync.message)
                assert.strict.deepStrictEqual([st.ok, st.reason, st.src, st.count], [false, 'query', null, null])
            }
            else {
                assert.strict.deepStrictEqual(st, { type: 'settle', ok: true, reason: 'ok', src: c.by, count: c.pids.length, msg: '' })
            }
        })
    }

    //returnDetail: 查詢之結果(成功與查詢失敗)兩種模式皆回傳同一明細物件, 不拋錯不reject
    for (let c of CASES) {
        it(`returnDetail ${c.name}`, async function() {
            let { sync, async } = await both((u) => execProcessPortPids(8080, withMode({ platform: c.platform || 'win32', useBoth: c.useBoth, exec: fakeExec(c.outs, []), timeout: 1234, returnDetail: true }, u)), c.name)
            assert.strict.deepStrictEqual(sync.ok, true)
            assert.strict.deepStrictEqual(async.ok, true)
            let d = sync.value
            assert.strict.deepStrictEqual(Object.keys(d), ['ok', 'src', 'pids', 'msg', 'sources'])
            assert.strict.deepStrictEqual(d.ok, c.pids !== null)
            assert.strict.deepStrictEqual(d.pids, c.pids)
            assert.strict.deepStrictEqual(d.sources.map((x) => x.src), c.srcs)
            if (c.pids === null) {
                assert.strict.ok(c.msg.test(d.msg), d.msg)
                assert.strict.strictEqual(d.src, null)
            }
            else {
                assert.strict.deepStrictEqual([d.src, d.msg], [c.by, ''])
            }
        })
    }

    //各種執行失敗(執行函數之結果不合形狀、拋錯、非字串之拋錯): 兩種模式之訊息相同
    it(`should fail with the same message in both modes for every irregular exec result (S5)`, async function() {
        let bad = [
            ['exec returns null', () => null],
            ['exec returns a non-object', () => 1],
            ['stdout is not a string', () => ({ status: 0, stdout: 123, error: null })],
            ['exec throws', () => {
                throw new Error('boom')
            }],
            ['exec throws a string', () => {
                throw 'plain string' // eslint-disable-line no-throw-literal
            }],
            ['exec throws null', () => {
                throw null // eslint-disable-line no-throw-literal
            }],
            ['exit code null (killed by signal)', () => ok('', null)],
            ['timeout error', () => err('ETIMEDOUT')],
            ['spawn error', () => err('ENOENT')],
        ]
        for (let platform of ['win32', 'linux']) {
            for (let [name, exec] of bad) {
                let { sync, async } = await both((u) => execProcessPortPids(8080, withMode({ platform, exec }, u)), `${platform} ${name}`)
                assert.strict.strictEqual(sync.ok, false, `${platform} ${name}`)
                assert.strict.ok(async.message.startsWith('port[8080] listener query failed: '), `${platform} ${name}: ${async.message}`)
            }
        }
    })

    //逾時: 以內建執行函數(spawn與spawnSync各一)跑不結束之行程, 兩種模式之失敗訊息相同
    it(`should fail with the same timeout message in both modes using the built-in executors`, async function() {
        let slow = slowSpawn()
        try {
            let { sync, async } = await both((u) => execProcessPortPids(8080, withMode({ platform: 'linux', timeout: 300 }, u)), 'linux')
            assert.strict.strictEqual(sync.message, 'port[8080] listener query failed: lsof timeout[300ms]')
            assert.strict.strictEqual(async.message, sync.message)
            let w = await both((u) => execProcessPortPids(8080, withMode({ platform: 'win32', timeout: 300, returnDetail: true }, u)), 'win32 detail')
            assert.strict.deepStrictEqual(w.sync.value.ok, false)
            assert.strict.deepStrictEqual(w.sync.value.sources.map((x) => [x.src, x.ok, x.reason]), [['netstat', false, 'timeout'], ['powershell', false, 'timeout']])
            assert.strict.ok(slow.n.spawn > 0 && slow.n.spawnSync > 0, JSON.stringify(slow.n))
        }
        finally {
            slow.restore()
        }
    })

    it(`should notify run/result/settle with frozen events in the same order in both modes`, async function() {
        let cases = [
            ['netstat found', 'win32', { netstat: ok(NS.v4) }, false],
            ['netstat none then powershell found', 'win32', { netstat: ok(NS.none), powershell: ok(PS.v6) }, false],
            ['useBoth', 'win32', { netstat: ok(NS.v4), powershell: ok(PS.v6) }, true],
            ['lsof failure', 'linux', { lsof: ok('', 2) }, false],
        ]
        for (let [name, platform, outs, useBoth] of cases) {
            let s = recEvents()
            let a = recEvents()
            runSync(() => execProcessPortPids(8080, { platform, useBoth, exec: fakeExec(outs, []), useSync: true, onTrace: s.on }))
            await runAsync(() => execProcessPortPids(8080, { platform, useBoth, exec: fakeExec(outs, []), onTrace: a.on }))
            assert.strict.deepStrictEqual(s.evs, a.evs, name)
            assert.strict.ok([...s.evs, ...a.evs].every((e) => Object.isFrozen(e)), name)
            assert.strict.deepStrictEqual(s.evs[s.evs.length - 1].type, 'settle', name)
        }
    })

})


describe(`execProcessPortPids opt.useSync: 輸入不合法時兩種模式皆於呼叫任何子指令之前失敗(S5)`, function() {

    let PORTS = [0, 65536, -1, 1.5, '80.3', '0x50', '', 'abc', null, undefined, true, [80], { a: 1 }, NaN, Infinity, 1e21, () => 80, 10n]

    it(`should fail with the same message and spawn nothing for invalid ports, even with returnDetail`, async function() {
        let stub = noSpawn()
        try {
            for (let v of PORTS) {
                for (let rd of [false, true]) {
                    let calls = []
                    let s = recEvents()
                    let a = recEvents()
                    let label = `${String(typeof v === 'function' ? 'fn' : (typeof v === 'bigint' ? `${v}n` : JSON.stringify(v)))} returnDetail=${rd}`
                    let rs = runSync(() => execProcessPortPids(v, { platform: 'linux', returnDetail: rd, exec: fakeExec({ lsof: ok('1\n') }, calls), useSync: true, onTrace: s.on }))
                    let ra = await runAsync(() => execProcessPortPids(v, { platform: 'linux', returnDetail: rd, exec: fakeExec({ lsof: ok('1\n') }, calls), onTrace: a.on }))
                    assert.strict.deepStrictEqual([rs.ok, ra.ok], [false, false], label)
                    assert.strict.deepStrictEqual([rs.message, ra.message], [MSG_PORT, MSG_PORT], label)
                    assert.strict.deepStrictEqual(calls, [], label)
                    assert.strict.deepStrictEqual(s.evs, [{ type: 'settle', ok: false, reason: 'port', src: null, count: null, msg: MSG_PORT }], label)
                    assert.strict.deepStrictEqual(s.evs, a.evs, label)
                }
            }
            //內建執行函數: 不起任何子指令
            for (let v of PORTS) {
                runSync(() => execProcessPortPids(v, { useSync: true }))
                await runAsync(() => execProcessPortPids(v, {}))
            }
            assert.strict.deepStrictEqual(stub.n, { spawn: 0, spawnSync: 0 })
        }
        finally {
            stub.restore()
        }
    })

    it(`should accept numeric strings and surrounding spaces as a port in both modes`, async function() {
        for (let v of ['8080', ' 8080 ', 8080]) {
            let { sync } = await both((u) => execProcessPortPids(v, withMode({ platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []) }, u)), String(v))
            assert.strict.deepStrictEqual(sync.value, [321])
        }
    })

    it(`should fail with the same fixed message when opt is unreadable, and never call exec`, async function() {
        let calls = []
        let mk = (u, key) => {
            let o = { platform: 'linux', exec: fakeExec({ lsof: ok('1\n') }, calls) }
            if (u) {
                o.useSync = true
            }
            Object.defineProperty(o, key, {
                enumerable: true,
                get() {
                    throw new Error('getter boom secret')
                },
            })
            return o
        }
        for (let key of ['timeout', 'useBoth', 'returnDetail', 'platform', 'exec', 'onTrace']) {
            let { sync, async } = await both((u) => execProcessPortPids(8080, mk(u, key)), key)
            assert.strict.deepStrictEqual([sync.ok, sync.message], [false, MSG_OPT], key)
            assert.strict.strictEqual(async.message, MSG_OPT, key)
        }
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`should fail with the fixed unreadable-opt message for a revoked Proxy opt, in the async default mode, without any command`, async function() {
        let p = Proxy.revocable({}, {})
        p.revoke()
        let stub = noSpawn()
        try {
            //已撤銷之Proxy無法讀出useSync, 取預設非同步: 回傳被reject之Promise, 不同步拋錯
            let ra = await runAsync(() => execProcessPortPids(8080, p.proxy))
            assert.strict.deepStrictEqual([ra.ok, ra.message], [false, MSG_OPT])
            assert.strict.deepStrictEqual(stub.n, { spawn: 0, spawnSync: 0 })
        }
        finally {
            stub.restore()
        }
    })

})


describe(`execProcessPortPids opt.useSync: 同步模式不等待Promise(S6)`, function() {

    it(`should treat a Promise from exec as a failure of that command in the sync mode only, leaving no unhandled rejection`, async function() {
        let got = []
        let onRej = (e) => got.push(e)
        process.on('unhandledRejection', onRej)
        try {
            let s = recEvents()
            let r = runSync(() => execProcessPortPids(8080, { platform: 'linux', useSync: true, exec: () => Promise.reject(new Error('later boom')), onTrace: s.on }))
            assert.strict.deepStrictEqual([r.ok, r.message], [false, `port[8080] listener query failed: lsof exec failed: ${MSG_PROMISE}`])
            assert.strict.strictEqual(s.evs[s.evs.length - 1].msg, r.message)

            //returnDetail: 查詢失敗, 回傳明細物件
            let d = runSync(() => execProcessPortPids(8080, { platform: 'linux', useSync: true, returnDetail: true, exec: () => Promise.reject(new Error('later boom')) }))
            assert.strict.deepStrictEqual([d.ok, d.value.ok, d.value.pids, d.value.sources.map((x) => [x.src, x.ok, x.reason])], [true, false, null, [['lsof', false, 'exec']]])

            //thenable(非Promise實例)亦同
            let t = runSync(() => execProcessPortPids(8080, { platform: 'linux', useSync: true, exec: () => ({ then() {} }) }))
            assert.strict.deepStrictEqual([t.ok, t.message], [false, `port[8080] listener query failed: lsof exec failed: ${MSG_PROMISE}`])

            //非同步模式: 等待Promise, 正常取得結果
            let a = await runAsync(() => execProcessPortPids(8080, { platform: 'linux', exec: fakeExecAsync({ lsof: ok('321\n') }, []) }))
            assert.strict.deepStrictEqual([a.ok, a.value], [true, [321]])
            //非同步模式: exec之Promise被reject視為該指令失敗(不外拋)
            let b = await runAsync(() => execProcessPortPids(8080, { platform: 'linux', exec: () => Promise.reject(new Error('async boom')) }))
            assert.strict.deepStrictEqual([b.ok, b.message], [false, 'port[8080] listener query failed: lsof exec failed: async boom'])

            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(got, [])
        }
        finally {
            process.off('unhandledRejection', onRej)
        }
    })

})


describe(`execProcessPortPids opt.useSync: 模式選擇(S1、S2、S5)`, function() {

    it(`should default to the async mode: always a Promise, never throwing synchronously (even for invalid input)`, async function() {
        let boom = () => {
            throw new Error('boom')
        }
        let cases = [
            ['valid', 8080, { platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []) }],
            ['exec throws', 8080, { platform: 'linux', exec: boom }],
            ['invalid port', 0, { platform: 'linux' }],
            ['unreadable opt', 8080, Object.defineProperty({}, 'platform', { enumerable: true, get: boom })],
            ['no opt', 0, undefined],
        ]
        for (let [name, port, opt] of cases) {
            let p = null
            try {
                p = execProcessPortPids(port, opt)
            }
            catch (e) {
                assert.fail(`${name}: must not throw synchronously: ${e.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            await p.catch(() => {})
        }
    })

    it(`should return the array directly (not a Promise), and throw an Error (not null) in the sync mode`, function() {
        let r = execProcessPortPids(8080, { platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []), useSync: true })
        assert.strict.ok(Array.isArray(r) && !isThenable(r))
        assert.strict.deepStrictEqual(r, [321])
        assert.strict.throws(() => execProcessPortPids(8080, { platform: 'linux', exec: fakeExec({ lsof: ok('', 2) }, []), useSync: true }), (e) => e instanceof Error && e.message === 'port[8080] listener query failed: lsof code[2]')
        assert.strict.throws(() => execProcessPortPids(0, { useSync: true }), (e) => e instanceof Error && e.message === MSG_PORT)
    })

    it(`should return the detail object directly in the sync mode with returnDetail`, function() {
        let d = execProcessPortPids(8080, { platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []), useSync: true, returnDetail: true })
        assert.strict.deepStrictEqual(d, { ok: true, src: 'lsof', pids: [321], msg: '', sources: [{ src: 'lsof', ok: true, reason: 'ok', code: 0, pids: [321] }] })
    })

    it(`should take the default async mode when useSync is not the boolean true, including a throwing getter (S2)`, async function() {
        for (let [name, opt] of hostileOpts({ platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []) })) {
            let p = null
            try {
                p = execProcessPortPids(8080, opt)
            }
            catch (e) {
                assert.fail(`${name}: must not throw synchronously: ${e.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            assert.strict.deepStrictEqual(await p, [321], name)
        }
    })

    it(`should not take the sync mode from a polluted Object.prototype.useSync`, async function() {
        Object.prototype.useSync = true // eslint-disable-line no-extend-native -- 刻意汙染原型以驗不採用繼承鍵
        try {
            let p = execProcessPortPids(8080, { platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []) })
            assert.strict.ok(p instanceof Promise)
            assert.strict.deepStrictEqual(await p, [321])
        }
        finally {
            delete Object.prototype.useSync
        }
    })

})


describe(`execProcessPortPids opt.useSync: 本機實跑(內建執行函數)`, function() {

    let isWin = process.platform === 'win32'

    //listen, 監聽失敗回null(如主機無IPv6)
    let listen = (host) => new Promise((resolve) => {
        let srv = net.createServer()
        srv.on('error', () => resolve(null))
        srv.listen(0, host, () => resolve(srv))
    })

    for (let host of ['0.0.0.0', '::']) {
        it(`listen on ${host}: both modes find the own pid, then none after close`, async function() {
            this.timeout(180000)
            let srv = await listen(host)
            if (srv === null) {
                this.skip()
            }
            let port = srv.address().port
            try {
                let r = await both((u) => execProcessPortPids(port, withMode({}, u)), 'open')
                assert.strict.deepStrictEqual(r.sync.value, [process.pid])
                let b = await both((u) => execProcessPortPids(port, withMode({ useBoth: true }, u)), 'useBoth')
                assert.strict.deepStrictEqual(b.sync.value, [process.pid])
            }
            finally {
                await new Promise((resolve) => srv.close(resolve))
            }
            let c = await both((u) => execProcessPortPids(port, withMode({ returnDetail: true }, u)), 'closed')
            assert.strict.deepStrictEqual([c.sync.value.ok, c.sync.value.pids], [true, []])
            assert.strict.strictEqual(c.sync.value.src, isWin ? 'powershell' : 'lsof')
        })
    }

})


describe(`execProcessPortPidsSync 舊名之契約不變`, function() {

    it(`should return the same pids as the useSync mode of execProcessPortPids for the whole decision table`, function() {
        for (let c of CASES) {
            let o = { platform: c.platform || 'win32', useBoth: c.useBoth, timeout: 1234 }
            let a = execProcessPortPidsSync(8080, { ...o, exec: fakeExec(c.outs, []) })
            assert.strict.deepStrictEqual(a, c.pids, c.name)
            let n = runSync(() => execProcessPortPids(8080, { ...o, exec: fakeExec(c.outs, []), useSync: true }))
            assert.strict.deepStrictEqual(n.ok ? n.value : null, a, c.name)
        }
    })

    it(`should return null (never an empty array, never throw) where the useSync mode throws`, function() {
        let bad = [
            ['non-zero exit code', () => ok('', 2)],
            ['null', () => null],
            ['throws', () => {
                throw new Error('boom')
            }],
            ['rejected Promise', () => Promise.reject(new Error('later'))],
        ]
        for (let [name, exec] of bad) {
            assert.strict.strictEqual(execProcessPortPidsSync(8080, { platform: 'linux', exec }), null, name)
            assert.strict.strictEqual(runSync(() => execProcessPortPids(8080, { platform: 'linux', exec, useSync: true })).ok, false, name)
        }
        for (let v of [0, 65536, '80.3', undefined, 'abc']) {
            assert.strict.strictEqual(execProcessPortPidsSync(v, { exec: () => THROW }), null)
        }
        let o = Object.defineProperty({}, 'platform', {
            enumerable: true,
            get() {
                throw new Error('boom')
            },
        })
        assert.strict.strictEqual(execProcessPortPidsSync(8080, o), null)
    })

    it(`should return the detail object for a query failure with returnDetail, and null for an invalid port even then`, function() {
        let d = execProcessPortPidsSync(8080, { platform: 'linux', exec: fakeExec({ lsof: ok('', 2) }, []), returnDetail: true })
        assert.strict.deepStrictEqual([d.ok, d.pids, d.msg], [false, null, 'port[8080] listener query failed: lsof code[2]'])
        assert.strict.strictEqual(execProcessPortPidsSync(0, { returnDetail: true }), null)
    })

    it(`should ignore opt.useSync (always sync)`, function() {
        for (let v of [false, 'false', null, 0, 'true', 1]) {
            let r = execProcessPortPidsSync(8080, { platform: 'linux', exec: fakeExec({ lsof: ok('321\n') }, []), useSync: v })
            assert.strict.deepStrictEqual(r, [321], String(v))
        }
    })

})


describe(`execProcessPortPids JSDoc(S3、S10)`, function() {

    let read = (n) => fs.readFileSync(new URL(`../src/${n}.mjs`, import.meta.url), 'utf8')

    it(`should document opt.useSync with its default, both modes of @returns, a sync example, the blocking warning, and the deprecation of the old name`, function() {
        let s = read('execProcessPortPids')
        assert.strict.ok(/不能處理其他事/.test(s) && /一般情況用非同步/.test(s), 'S10')
        assert.strict.ok(/@param \{Boolean\} \[opt\.useSync=false\]/.test(s))
        assert.strict.ok(/@returns \{Promise\|Array\|Object\}/.test(s))
        assert.strict.ok(/@throws \{Error\}/.test(s))
        assert.strict.ok(/useSync: true/.test(s))
        let o = read('execProcessPortPidsSync')
        assert.strict.ok(/@deprecated 將於下一版移除，改用execProcessPortPids\(/.test(o))
    })

})
