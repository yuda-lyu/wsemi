import assert from 'assert'
import cp from 'child_process'
import fs from 'fs'
import { fileURLToPath } from 'url'
import execProcessKillPid from '../src/execProcessKillPid.mjs'
import killFlow from '../src/_execKillFlow.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { gpidOf, isAlive, waitGone, killPid } from './tools/execCliTraceKit.mjs'
import { both, runSync, runAsync, withMode, recorder, hostileOpts, isThenable } from './tools/useSyncKit.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//規格〈同步與非同步模式之統一〉(S1、S2、S4、S5、S8、S9): execProcessKillPid新增opt.useSync(預設false非同步); 同一組輸入(成功、行程不存在、逾時、無效pid、returnDetail)兩種模式之值相同、失敗訊息相同;
//  兩種模式共用同一份流程(_execKillFlow: 讀opt、檢查pid、事件、訊息、明細), 只差殺程序之執行(等待)方式; 預設逾時同步10000毫秒、非同步依平台
//  本檔只殺自己起的行程(spawnTree之子與孫), 無效pid之案以替身證明未起任何子指令
let win32 = process.platform === 'win32'
let MSG_PID = 'invalid pid: must be an integer from 1 to 2147483647'
let GONE_PID = 2147483646 //不存在之pid(上限減1)


//spawnTree, 父行程起一個孫行程(非detached)並印出其pid, 兩者皆持續存活
let spawnTree = () => new Promise((resolve, reject) => {
    let code = 'let g=require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore",windowsHide:true});process.stdout.write("gpid:"+g.pid+"\\n");setInterval(()=>{},1000)'
    let c = cp.spawn(process.execPath, ['-e', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    c.on('error', reject)
    let s = ''
    c.stdout.on('data', (d) => {
        s += d
        if (gpidOf(s)) {
            resolve({ c, gpid: gpidOf(s) })
        }
    })
})

//countSpawn, spawn與spawnSync以計數替身代替(證明未起任何子指令), 回傳{ n, restore }
let countSpawn = () => {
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

//slowSpawn, spawn與spawnSync以不結束之行程代替(驗逾時), 回傳{ n, restore }; 起過之行程皆於還原時結束
let slowSpawn = () => {
    let o1 = cp.spawn
    let o2 = cp.spawnSync
    let n = { spawn: 0, spawnSync: 0 }
    let kids = []
    cp.spawn = (prog, args, o) => {
        n.spawn++
        let c = o1(process.execPath, ['-e', 'setInterval(()=>{},1000)'], o)
        kids.push(c)
        return c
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
            for (let c of kids) {
                try {
                    c.kill()
                }
                catch (err) {}
            }
        },
    }
}


describe(`execProcessKillPid opt.useSync: 無效pid於殺任何程序之前失敗(S5)`, function() {

    let PIDS = [0, -1, 1.5, '0x10', '', null, undefined, true, [1], {}, NaN, Infinity, 2147483648, 10n, () => 1, '1e3x', '  ']

    it(`should fail with the same message in both modes and spawn nothing, even with returnDetail`, async function() {
        let stub = countSpawn()
        try {
            for (let pid of PIDS) {
                for (let rd of [false, true]) {
                    let label = `${typeof pid === 'bigint' ? `${pid}n` : (typeof pid === 'function' ? 'fn' : JSON.stringify(pid))} returnDetail=${rd}`
                    let s = recorder()
                    let a = recorder()
                    let rs = runSync(() => execProcessKillPid(pid, { useSync: true, returnDetail: rd, onTrace: s.on }))
                    let ra = await runAsync(() => execProcessKillPid(pid, { returnDetail: rd, onTrace: a.on }))
                    assert.strict.deepStrictEqual([rs.ok, ra.ok], [false, false], label)
                    assert.strict.deepStrictEqual([rs.message, ra.message], [MSG_PID, MSG_PID], label)
                    //事件: 只有fail(pid為null, 訊息為整句固定訊息), 沒有start
                    assert.strict.deepStrictEqual(s.events, [{ type: 'fail', pid: null, msg: MSG_PID }], label)
                    assert.strict.deepStrictEqual(s.events, a.events, label)
                    assert.strict.ok([...s.frozen, ...a.frozen].every(Boolean), label)
                }
            }
            assert.strict.deepStrictEqual(stub.n, { spawn: 0, spawnSync: 0 })
        }
        finally {
            stub.restore()
        }
    })

    it(`should accept decimal numeric strings and surrounding spaces as pid in both modes (the same value used)`, async function() {
        let calls = []
        let prims = {
            kill: (npid, timeout, cb) => {
                calls.push(['kill', npid])
                cb(null, { code: 0, notFound: false, timedOut: false })
            },
            killSync: (npid) => {
                calls.push(['killSync', npid])
                return { err: null, code: 0, notFound: false, timedOut: false }
            },
        }
        for (let v of ['123', ' 123 ', 123, '+123', '123.0']) {
            let { sync } = await both((u) => killFlow('execProcessKillPid', v, withMode({}, u), prims), String(v))
            assert.strict.strictEqual(sync.value, 'pid[123] killed', String(v))
        }
        assert.strict.deepStrictEqual(calls.map((x) => x[1]), calls.map(() => 123))
    })

})


describe(`execProcessKillPid opt.useSync: 流程層之同一組輸入兩種模式(S4、S5、S8, 以替身原語)`, function() {

    //mkPrims, 替身原語: 同一組結果交給非同步(kill, callback)與同步(killSync, 回傳)原語, seen記錄收到之逾時
    let mkPrims = (res, seen) => ({
        kill: (npid, timeout, cb) => {
            seen.push(timeout)
            if (res.throws) {
                throw res.throws
            }
            cb(res.err, res.info)
        },
        killSync: (npid, timeout) => {
            seen.push(timeout)
            if (res.throws) {
                throw res.throws
            }
            return { err: res.err, ...res.info }
        },
    })

    let INFO_OK = { code: 0, notFound: false, timedOut: false }

    it(`should give the same string, detail object, message and events for success and for every failure kind`, async function() {
        let cases = [
            ['success', { err: null, info: INFO_OK }],
            ['failure not found', { err: new Error('Command failed: taskkill /pid 5 /T /F\nnot found'), info: { code: 128, notFound: true, timedOut: false } }],
            ['failure timeout', { err: new Error('killer command timed out'), info: { code: null, notFound: false, timedOut: true } }],
            ['failure with a string error', { err: 'plain text', info: { code: null, notFound: false, timedOut: false } }],
            ['failure access denied', { err: new Error('denied'), info: { code: 1, notFound: false, timedOut: false } }],
        ]
        for (let [name, res] of cases) {
            for (let rd of [false, true]) {
                let s = recorder()
                let a = recorder()
                let label = `${name} returnDetail=${rd}`
                let call = (u) => killFlow('execProcessKillPid', 5, withMode({ returnDetail: rd, onTrace: (u ? s : a).on }, u), mkPrims(res, []))
                let { sync } = await both(call, label)
                assert.strict.deepStrictEqual(s.events, a.events, label)
                assert.strict.ok([...s.frozen, ...a.frozen].every(Boolean), label)
                let failed = res.err !== null
                assert.strict.deepStrictEqual(s.events.map((e) => e.type), ['start', failed ? 'fail' : 'done'], label)
                if (rd) {
                    //returnDetail: 殺程序之結果(成功或失敗)皆為明細物件, 不拋不reject
                    assert.strict.deepStrictEqual(sync.ok, true, label)
                    assert.strict.deepStrictEqual(Object.keys(sync.value), ['ok', 'pid', 'code', 'notFound', 'mismatch', 'timedOut', 'msg'], label)
                    assert.strict.deepStrictEqual([sync.value.ok, sync.value.pid, sync.value.code, sync.value.notFound, sync.value.mismatch, sync.value.timedOut], [!failed, 5, res.info.code, res.info.notFound, false, res.info.timedOut], label)
                }
                else if (failed) {
                    assert.strict.ok(sync.message.startsWith('pid[5] kill failed: '), label)
                    assert.strict.strictEqual(sync.message, `pid[5] kill failed: ${typeof res.err === 'string' ? res.err : res.err.message}`, label)
                    assert.strict.strictEqual(s.events[1].msg, sync.message.slice('pid[5] kill failed: '.length), label)
                }
                else {
                    assert.strict.strictEqual(sync.value, 'pid[5] killed', label)
                }
            }
        }
    })

    it(`should treat a throw of the primitive as a failure of the kill (same message in both modes)`, async function() {
        for (let thrown of [new Error('prim boom'), 'prim string']) {
            let { sync } = await both((u) => killFlow('execProcessKillPid', 5, withMode({}, u), mkPrims({ throws: thrown }, [])), String(thrown))
            assert.strict.strictEqual(sync.ok, false)
            assert.strict.strictEqual(sync.message, `pid[5] kill failed: ${typeof thrown === 'string' ? thrown : thrown.message}`)
        }
    })

    //非同步原語於回呼之後才拋錯: 只通知一次(done), 結果為已回呼之成功
    it(`should settle only once when the async primitive throws after calling back`, async function() {
        let ev = recorder()
        let prims = {
            kill: (npid, timeout, cb) => {
                cb(null, INFO_OK)
                throw new Error('late boom')
            },
        }
        let p = killFlow('execProcessKillPid', 5, { onTrace: ev.on }, prims)
        assert.strict.ok(p instanceof Promise)
        assert.strict.strictEqual(await p, 'pid[5] killed')
        assert.strict.deepStrictEqual(ev.events.map((e) => e.type), ['start', 'done'])
    })

    //S9: 預設逾時依模式而異(同步10000、非同步null), 明給之有效值兩種模式相同, 非預期視為未給(取各模式之預設)
    it(`should default the timeout to 10000 in the sync mode and null in the async mode, and take a given valid timeout equally`, async function() {
        let seen = { sync: [], async: [] }
        let list = [undefined, 1234, '1234', 1, 2147483647, -1, 0, 1.5, 'abc', Infinity, 2147483648, null, true, {}, NaN, '', ' 5 ']
        for (let v of list) {
            let opt = v === undefined ? {} : { timeout: v }
            runSync(() => killFlow('execProcessKillPid', 5, { ...opt, useSync: true }, mkPrims({ err: null, info: INFO_OK }, seen.sync)))
            await runAsync(() => killFlow('execProcessKillPid', 5, { ...opt }, mkPrims({ err: null, info: INFO_OK }, seen.async)))
        }
        assert.strict.strictEqual(seen.sync[0], 10000)
        assert.strict.strictEqual(seen.async[0], null)
        assert.strict.deepStrictEqual(seen.sync.slice(1, 5), [1234, 1234, 1, 2147483647])
        assert.strict.deepStrictEqual(seen.async.slice(1, 5), [1234, 1234, 1, 2147483647])
        //每個值於兩種模式之處置相同: 皆取明給之值, 或各取該模式之預設
        for (let i = 0; i < list.length; i++) {
            let isDefS = seen.sync[i] === 10000 && list[i] !== 10000
            let isDefA = seen.async[i] === null
            assert.strict.strictEqual(isDefS, isDefA, `${String(list[i])}: ${seen.sync[i]} / ${seen.async[i]}`)
            if (!isDefA) {
                assert.strict.strictEqual(seen.sync[i], seen.async[i], String(list[i]))
            }
        }
    })

})


describe(`execProcessKillPid opt.useSync: 讀取opt之警告、逾時之判定與原語拋錯之明細(S2、S5、S9, 以替身原語)`, function() {

    let INFO_OK = { code: 0, notFound: false, timedOut: false }

    //mkSeen, 替身原語: 記錄收到之逾時, 一律成功
    let mkSeen = (seen) => ({
        kill: (npid, timeout, cb) => {
            seen.push(timeout)
            cb(null, INFO_OK)
        },
        killSync: (npid, timeout) => {
            seen.push(timeout)
            return { err: null, ...INFO_OK }
        },
    })

    //S9: 有效之逾時(1~2147483647之整數, 十進位數字字串, 前後空白)照取, 其餘(含0、負數、小數、超過上限、非數字、null、布林、物件)取各模式之預設
    it(`should take exactly a timeout from 1 to 2147483647 and the default of the mode otherwise (10000 sync, null async)`, async function() {
        let VALID = [[1234, 1234], ['1234', 1234], [1, 1], [2147483647, 2147483647], [' 5 ', 5]]
        let INVALID = [-1, 0, 1.5, 'abc', Infinity, 2147483648, null, true, {}, NaN, '', undefined]
        for (let [v, exp] of VALID) {
            let s = []
            let a = []
            assert.strict.strictEqual(killFlow('execProcessKillPid', 5, { timeout: v, useSync: true }, mkSeen(s)), 'pid[5] killed')
            assert.strict.strictEqual(await killFlow('execProcessKillPid', 5, { timeout: v }, mkSeen(a)), 'pid[5] killed')
            assert.strict.deepStrictEqual([s, a], [[exp], [exp]], `valid ${String(v)}`)
        }
        for (let v of INVALID) {
            let s = []
            let a = []
            killFlow('execProcessKillPid', 5, { timeout: v, useSync: true }, mkSeen(s))
            await killFlow('execProcessKillPid', 5, { timeout: v }, mkSeen(a))
            assert.strict.deepStrictEqual([s, a], [[10000], [null]], `invalid ${String(v)}`)
        }
    })

    //警告為固定詞彙(不含輸入值), 標籤為函數名, 依讀取次序(returnDetail、useSync、timeout), 預設值依模式
    it(`should warn with the fixed sentences, the function name as tag, in the read order, naming the default of the mode`, async function() {
        let collect = async (fn, opt) => {
            getOptReader.resetWarned() //警告同一行程只出一次, 先清除
            let logs = []
            let r = killFlow(fn, 5, { ...opt, debug: true, funLog: (msg, info) => logs.push([msg, { fn: info.fn, reason: info.reason, key: info.key }]) }, mkSeen([]))
            if (r instanceof Promise) {
                await r
            }
            return logs
        }
        let info = (fn, key) => ({ fn: `wsemi ${fn}`, reason: 'invalid', key })
        let a = await collect('execProcessKillPid', { returnDetail: 'SECRET-x', useSync: 'SECRET-y', timeout: -1 })
        assert.strict.deepStrictEqual(a, [
            ['[wsemi execProcessKillPid] invalid opt.returnDetail: must be a boolean, using default false', info('execProcessKillPid', 'returnDetail')],
            ['[wsemi execProcessKillPid] invalid opt.useSync: must be a boolean, using default false', info('execProcessKillPid', 'useSync')],
            ['[wsemi execProcessKillPid] invalid opt.timeout: must be an integer from 1 to 2147483647, using default null', info('execProcessKillPid', 'timeout')],
        ])
        let s = await collect('execProcessKillPid', { useSync: true, returnDetail: 'SECRET-x', timeout: -1 })
        assert.strict.deepStrictEqual(s, [
            ['[wsemi execProcessKillPid] invalid opt.returnDetail: must be a boolean, using default false', info('execProcessKillPid', 'returnDetail')],
            ['[wsemi execProcessKillPid] invalid opt.timeout: must be an integer from 1 to 2147483647, using default 10000', info('execProcessKillPid', 'timeout')],
        ])
        assert.strict.strictEqual(JSON.stringify([a, s]).includes('SECRET'), false)
        getOptReader.resetWarned()
    })

    //原語同步拋錯(或killSync拋錯)視為該次殺程序失敗: returnDetail之明細物件之code為null、notFound與timedOut為false(兩種模式相同)
    it(`should give code null, notFound false and timedOut false in the detail object when the primitive throws, in both modes`, async function() {
        let boom = new Error('prim boom')
        let prims = {
            kill: () => {
                throw boom
            },
            killSync: () => {
                throw boom
            },
        }
        let { sync } = await both((u) => killFlow('execProcessKillPid', 5, withMode({ returnDetail: true }, u), prims), 'throw')
        assert.strict.deepStrictEqual(sync.value, { ok: false, pid: 5, code: null, notFound: false, mismatch: false, timedOut: false, msg: 'pid[5] kill failed: prim boom' })
    })

})


describe(`execProcessKillPid opt.useSync: 同步模式之POSIX路徑(假平台linux, 以替身取代ps與process.kill, 不真的殺程序; S4、S9)`, function() {

    //withPosix, 於假平台linux下同步執行fn: spawnSync以ps輸出替身代替, process.kill以記錄替身代替, 回傳{ spawned, kills }
    let withPosix = (psOut, fn) => {
        let origSpawn = cp.spawnSync
        let origKill = process.kill
        let plat = Object.getOwnPropertyDescriptor(process, 'platform')
        let spawned = []
        let kills = []
        cp.spawnSync = (prog, args, o) => {
            spawned.push([prog, args, o.timeout])
            return { status: 0, stdout: Buffer.from(psOut), stderr: Buffer.from('') }
        }
        process.kill = (pid, sig) => {
            kills.push([pid, sig])
            return true
        }
        Object.defineProperty(process, 'platform', { ...plat, value: 'linux' })
        try {
            fn()
        }
        finally {
            Object.defineProperty(process, 'platform', plat)
            process.kill = origKill
            cp.spawnSync = origSpawn
        }
        return { spawned, kills }
    }

    //同步原語之POSIX分支: 把pid與逾時交給ps與signal之流程(ps以明給之逾時執行, 先殺最深之子孫、最後殺pid本身, 不殺無關之行程)
    it(`should hand the pid and the timeout to the POSIX sync primitive: ps with that timeout, then SIGKILL to the descendants deepest first and the pid last`, function() {
        let PS_OUT = '    1     0\n 4242     1\n 4243  4242\n 4244  4243\n 9999     1\n'
        let got = {}
        let r1 = withPosix(PS_OUT, () => {
            got.useSync = execProcessKillPid(4242, { useSync: true, timeout: 777 })
        })
        assert.strict.deepStrictEqual(r1.spawned, [['ps', ['-A', '-o', 'pid=,ppid='], 777]])
        assert.strict.deepStrictEqual(r1.kills, [[4244, 'SIGKILL'], [4243, 'SIGKILL'], [4242, 'SIGKILL']])
        assert.strict.deepStrictEqual(got, { useSync: 'pid[4242] killed' })
    })

})


describe(`execProcessKillPid opt.useSync: 真實殺程序(只殺自己起的行程)`, function() {

    it(`should kill a self-spawned tree and give the same value in both modes (S4)`, async function() {
        needProgs(this, ['ps'])
        for (let mode of ['sync', 'async']) {
            let { c, gpid } = await spawnTree()
            try {
                let s = recorder()
                let r = mode === 'sync'
                    ? execProcessKillPid(c.pid, { useSync: true, onTrace: s.on })
                    : execProcessKillPid(c.pid, { onTrace: s.on })
                if (mode === 'sync') {
                    assert.strict.ok(!isThenable(r), 'sync mode must return the value directly')
                }
                else {
                    assert.strict.ok(r instanceof Promise, 'async mode must return a Promise')
                    r = await r
                }
                assert.strict.strictEqual(r, `pid[${c.pid}] killed`, mode)
                assert.strict.deepStrictEqual(s.events, [{ type: 'start', pid: c.pid }, { type: 'done', pid: c.pid }], mode)
                assert.strict.deepStrictEqual([await waitGone(c.pid), await waitGone(gpid)], [true, true], mode)
            }
            finally {
                await killPid(gpid)
                if (isAlive(c.pid)) {
                    await killPid(c.pid)
                }
            }
        }
    })

    it(`should give the same detail object for a kill in both modes with returnDetail`, async function() {
        needProgs(this, ['ps'])
        let got = {}
        for (let mode of ['sync', 'async']) {
            let { c, gpid } = await spawnTree()
            try {
                let r = mode === 'sync'
                    ? execProcessKillPid(c.pid, { useSync: true, returnDetail: true })
                    : await execProcessKillPid(c.pid, { returnDetail: true })
                got[mode] = { ...r, pid: r.pid === c.pid ? 'PID' : r.pid }
                assert.strict.deepStrictEqual(await waitGone(c.pid), true, mode)
            }
            finally {
                await killPid(gpid)
                if (isAlive(c.pid)) {
                    await killPid(c.pid)
                }
            }
        }
        assert.strict.deepStrictEqual(got.sync, got.async)
        assert.strict.deepStrictEqual([got.sync.ok, got.sync.pid, got.sync.notFound, got.sync.timedOut, got.sync.msg], [true, 'PID', false, false, ''])
        assert.strict.strictEqual(got.sync.code, win32 ? 0 : null)
    })

    it(`should give the same result for a pid that does not exist in both modes (S4, S5)`, async function() {
        needProgs(this, ['ps'])
        let s = recorder()
        let a = recorder()
        let { sync } = await both((u) => execProcessKillPid(GONE_PID, { ...(u ? { useSync: true } : {}), onTrace: (u ? s : a).on }), 'gone')
        assert.strict.deepStrictEqual(s.events, a.events)
        if (win32) {
            assert.strict.strictEqual(sync.ok, false)
            assert.strict.ok(sync.message.startsWith(`pid[${GONE_PID}] kill failed: Command failed: taskkill /pid ${GONE_PID} /T /F`), sync.message)
            assert.strict.deepStrictEqual(s.events.map((e) => e.type), ['start', 'fail'])
        }
        else {
            //其他平台: ESRCH視為成功
            assert.strict.deepStrictEqual([sync.ok, sync.value], [true, `pid[${GONE_PID}] killed`])
        }
        let d = await both((u) => execProcessKillPid(GONE_PID, { ...(u ? { useSync: true } : {}), returnDetail: true }), 'gone detail')
        let v = d.sync.value
        assert.strict.deepStrictEqual([d.sync.ok, v.ok, v.pid, v.notFound, v.timedOut], [true, !win32, GONE_PID, true, false])
        if (win32) {
            assert.strict.strictEqual(v.code, 128)
        }
        //明細不重複通知: 同步之失敗訊息即明細之msg
        if (win32) {
            let f = await both((u) => execProcessKillPid(GONE_PID, withMode({}, u)), 'gone message')
            assert.strict.strictEqual(f.sync.message, v.msg)
        }
    })

    it(`should fail with the same timeout message and detail in both modes when the killer command hangs`, async function() {
        let slow = slowSpawn()
        try {
            let { sync, async } = await both((u) => execProcessKillPid(GONE_PID, withMode({ timeout: 300 }, u)), 'timeout')
            assert.strict.strictEqual(sync.ok, false)
            assert.strict.ok(sync.message.includes('killer command timed out'), sync.message)
            assert.strict.strictEqual(async.message, sync.message)
            let d = await both((u) => execProcessKillPid(GONE_PID, withMode({ timeout: 300, returnDetail: true }, u)), 'timeout detail')
            assert.strict.deepStrictEqual([d.sync.value.ok, d.sync.value.timedOut, d.sync.value.code], [false, true, null])
            assert.strict.ok(slow.n.spawn > 0 && slow.n.spawnSync > 0, JSON.stringify(slow.n))
        }
        finally {
            slow.restore()
        }
    })

    it(`should hand the default timeout 10000 (or the given one) to the sync killer command in the sync mode`, function() {
        let orig = cp.spawnSync
        let seen = []
        cp.spawnSync = (prog, args, o) => {
            seen.push([o.timeout, o.windowsHide, o.shell])
            return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('x'), error: null }
        }
        try {
            //替身回傳失敗(同步模式拋出), 此案只量交給子指令之逾時等選項
            runSync(() => execProcessKillPid(GONE_PID, { useSync: true }))
            runSync(() => execProcessKillPid(GONE_PID, { useSync: true, timeout: '1234' }))
            runSync(() => execProcessKillPid(GONE_PID, { useSync: true, timeout: -1 }))
            runSync(() => execProcessKillPid(GONE_PID, { useSync: true, timeout: 'abc' }))
            assert.strict.deepStrictEqual(seen.map((x) => x[0]), [10000, 1234, 10000, 10000])
            assert.strict.deepStrictEqual(seen.map((x) => [x[1], x[2]]), seen.map(() => [true, false]))
        }
        finally {
            cp.spawnSync = orig
        }
    })

})


describe(`execProcessKillPid opt.useSync: 模式選擇(S1、S2、S5)`, function() {

    it(`should default to the async mode: always a Promise and never throwing synchronously`, async function() {
        let cases = [
            ['invalid pid', 0, {}],
            ['invalid pid with a revoked Proxy opt', 0, (() => {
                let p = Proxy.revocable({}, {})
                p.revoke()
                return p.proxy
            })()],
            ['invalid pid with no opt', undefined, undefined],
            ['gone pid', GONE_PID, {}],
        ]
        for (let [name, pid, opt] of cases) {
            let p = null
            try {
                p = execProcessKillPid(pid, opt)
            }
            catch (e) {
                assert.fail(`${name}: must not throw synchronously: ${e.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            await p.catch(() => {})
        }
    })

    it(`should throw an Error (not return false) in the sync mode for an invalid pid and for a failed kill`, function() {
        assert.strict.throws(() => execProcessKillPid(0, { useSync: true }), (e) => e instanceof Error && e.message === MSG_PID)
        assert.strict.throws(() => execProcessKillPid('abc', { useSync: true, returnDetail: true }), (e) => e instanceof Error && e.message === MSG_PID)
        if (win32) {
            assert.strict.throws(() => execProcessKillPid(GONE_PID, { useSync: true }), (e) => e instanceof Error && e.message.startsWith(`pid[${GONE_PID}] kill failed: `))
        }
    })

    it(`should take the default async mode when useSync is not the boolean true, including a throwing getter (S2)`, async function() {
        for (let [name, opt] of hostileOpts({})) {
            let p = null
            try {
                p = execProcessKillPid(0, opt)
            }
            catch (e) {
                assert.fail(`${name}: must not throw synchronously: ${e.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            await assert.strict.rejects(p, (e) => e === MSG_PID, name)
        }
    })

    it(`should not take the sync mode from a polluted Object.prototype.useSync`, async function() {
        Object.prototype.useSync = true // eslint-disable-line no-extend-native -- 刻意汙染原型以驗不採用繼承鍵
        try {
            let p = execProcessKillPid(0, {})
            assert.strict.ok(p instanceof Promise)
            await assert.strict.rejects(p, (e) => e === MSG_PID)
        }
        finally {
            delete Object.prototype.useSync
        }
    })

    //有效pid之模式選擇(非布林true者仍為非同步): 以替身原語確認呼叫之是非同步原語
    it(`should call the async primitive (not the sync one) unless useSync is exactly true`, async function() {
        let hit = []
        let prims = {
            kill: (npid, timeout, cb) => {
                hit.push('kill')
                cb(null, { code: 0, notFound: false, timedOut: false })
            },
            killSync: () => {
                hit.push('killSync')
                return { err: null, code: 0, notFound: false, timedOut: false }
            },
        }
        for (let [name, opt] of hostileOpts({})) {
            hit.length = 0
            let p = killFlow('execProcessKillPid', 5, opt, prims)
            assert.strict.ok(p instanceof Promise, name)
            assert.strict.strictEqual(await p, 'pid[5] killed', name)
            assert.strict.deepStrictEqual(hit, ['kill'], name)
        }
        hit.length = 0
        assert.strict.strictEqual(killFlow('execProcessKillPid', 5, { useSync: true }, prims), 'pid[5] killed')
        assert.strict.deepStrictEqual(hit, ['killSync'])
    })

})


describe(`execProcessKillPid opt.useSync: 行程結束處理器內可用、逾時之事件與終止訊號`, function() {

    //同步模式之用途: 行程之exit處理器內不能等待Promise, 須於返回前已終止
    it(`should kill inside a process exit handler`, async function() {
        needProgs(this, ['ps'])
        let fp = fileURLToPath(new URL('../src/execProcessKillPid.mjs', import.meta.url))
        let code = [
            `import cp from 'child_process'`,
            `import { pathToFileURL } from 'url'`,
            `let { default: kill } = await import(pathToFileURL(${JSON.stringify(fp)}).href)`,
            `let g = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore', windowsHide: true })`,
            `g.unref()`,
            `process.stdout.write('gpid:' + g.pid + '\\n')`,
            `process.on('exit', () => { process.stdout.write('ok:' + (kill(g.pid, { useSync: true }) === 'pid[' + g.pid + '] killed') + '\\n') })`,
        ].join('\n')
        let r = cp.spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
        let gpid = gpidOf(r.stdout)
        try {
            assert.strict.ok(r.stdout.includes('ok:true'), r.stdout + r.stderr)
            assert.strict.deepStrictEqual(await waitGone(gpid), true)
        }
        finally {
            if (gpid && isAlive(gpid)) {
                await killPid(gpid)
            }
        }
    })

    //逾時之觀察事件(R-TRACE-01): start後fail, 訊息為逾時, 兩種模式相同
    it(`should notify start then fail through onTrace when opt.timeout elapses, in both modes`, async function() {
        let slow = slowSpawn()
        let s = recorder()
        let a = recorder()
        try {
            await both((u) => execProcessKillPid(GONE_PID, withMode({ timeout: 200, onTrace: (u ? s : a).on }, u)), 'timeout events')
        }
        finally {
            slow.restore()
        }
        assert.strict.deepStrictEqual(s.events.map((e) => e.type), ['start', 'fail'])
        assert.strict.ok(s.events[1].msg.includes('killer command timed out'), s.events[1].msg)
        assert.strict.deepStrictEqual(s.events, a.events)
    })

    //spawnSync逾時後仍等子指令退出: 忽略SIGTERM之子指令須以SIGKILL終止, 否則同步模式不返回
    it(`should end the killer command with SIGKILL on timeout in the sync mode (win32 and posix paths)`, function() {
        let orig = cp.spawnSync
        let plat = Object.getOwnPropertyDescriptor(process, 'platform')
        let seen = []
        cp.spawnSync = (prog, args, o) => {
            seen.push([prog, o.killSignal])
            return { status: 1, stderr: Buffer.from('x'), stdout: Buffer.from('') }
        }
        let origKill = process.kill
        process.kill = () => true //假平台下不真的發signal
        try {
            for (let p of ['win32', 'linux']) {
                Object.defineProperty(process, 'platform', { ...plat, value: p })
                runSync(() => execProcessKillPid(GONE_PID, { useSync: true }))
            }
        }
        finally {
            Object.defineProperty(process, 'platform', plat)
            process.kill = origKill
            cp.spawnSync = orig
        }
        //Windows為<SystemRoot>\System32\taskkill.exe之絕對路徑(R-EXEC-ABSPATH-01, 不依PATH與工作目錄), POSIX為ps(依PATH, 見規則帳本之裸名清單)
        assert.strict.deepStrictEqual(seen, [[`${process.env.SystemRoot || 'C:\\Windows'}\\System32\\taskkill.exe`, 'SIGKILL'], ['ps', 'SIGKILL']])
    })

})


describe(`execProcessKillPid 單一流程與JSDoc(S3、S8、S9、S10)`, function() {

    let read = (n) => fs.readFileSync(new URL(`../src/${n}.mjs`, import.meta.url), 'utf8')

    it(`should keep the shared flow free of child_process (primitives stay in the two pinned files)`, function() {
        let s = read('_execKillFlow')
        assert.strict.ok(!/from\s+['"](node:)?child_process['"]/.test(s))
        assert.strict.ok(!/require\(['"](node:)?child_process['"]\)/.test(s))
        assert.strict.ok(!/\bspawn(Sync)?\(/.test(s))
        //流程之單一擁有者: 失敗訊息(含pid之樣板字串)只在流程檔
        let rx = /\$\{[^}]*\}\] kill failed/
        assert.strict.ok(rx.test(s))
        assert.strict.ok(!rx.test(read('execProcessKillPid')))
        assert.strict.ok(!rx.test(read('_execKillSync')))
    })

    it(`should document opt.useSync with its default, both modes of @returns, the timeout default per mode, and the blocking warning`, function() {
        let s = read('execProcessKillPid')
        assert.strict.ok(/不能處理其他事/.test(s) && /一般情況用非同步/.test(s), 'S10')
        assert.strict.ok(/@param \{Boolean\} \[opt\.useSync=false\]/.test(s))
        assert.strict.ok(/@returns \{Promise\|String\|Object\}/.test(s))
        assert.strict.ok(/同步模式為10000/.test(s))
        assert.strict.ok(/非同步模式為null/.test(s))
    })

})
