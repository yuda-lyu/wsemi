import assert from 'assert/strict'
import cp from 'child_process'
import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'
import { fileURLToPath } from 'url'
import execProcessKillPid from '../src/execProcessKillPid.mjs'
import execProcessList from '../src/execProcessList.mjs'
import procKit from '../src/_execProcList.mjs'
import { verifyStatePs } from '../src/_execKillVerify.mjs'
import { both, runSync, runAsync, withMode, recorder } from './tools/useSyncKit.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//execProcessKillPid之opt.startMs(終止前核對起始時刻): 由查得PID至終止之間PID可能已由他行程使用, 只憑PID終止會誤殺
//  欄位表(規則帳本rulebook_proc.md之R-PROC-KILLSTART-01)為 相符、不符、查不到、已不存在 × Windows、其他平台 × 兩種模式, 逐格各一案
//  除最後一組之真實案例(只對自己起之子行程)外, spawn、spawnSync與process.kill一律換為只記錄之替身, 不起任何真實子指令、不發任何signal
let PID = 4321
let SM = 1766556000000
let V = 'WSEMI-KILLPID-VERIFY'
let E = 'WSEMI-KILLPID-EXIT'
let P = `pid[${PID}] kill failed: `
let MSG_MISMATCH = 'start time does not match opt.startMs'
let MSG_UNVERIFIED = 'can not verify the start time'
let MSG_BAD = 'invalid opt.startMs: must be a non-negative integer'
let MSG_BADOPT = 'invalid opt: must be a readable object'
let MSG_PID = 'invalid pid: must be an integer from 1 to 2147483647'


//psLine, 其他平台之ps輸出之一列(各欄同buildCmd('linux')之順序: pid、ppid、rss、time、lstart、comm)
let psLine = (pid, ppid, ms) => {
    let d = new Date(ms)
    let wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]
    let mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]
    let p2 = (v) => String(v).padStart(2, '0')
    return `${pid} ${ppid} 1024 00:00:01 ${wd} ${mo} ${String(d.getUTCDate()).padStart(2, ' ')} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())} ${d.getUTCFullYear()} node\n`
}

//PS_TREE, 對象4321, 其子4322, 其孫4323, 另有無關之100
let PS_TREE = psLine(1, 0, 0) + psLine(100, 1, SM) + psLine(PID, 1, SM) + psLine(4322, PID, SM + 1000) + psLine(4323, 4322, SM + 2000)


//mkChild, 替身子行程(事件由res決定): { out, err, code }為結束者, hang為輸出out後不結束, error為發error事件; onChild收到該替身(供測試自行發出其後之事件), onKill於其被結束時呼叫
let mkChild = (res, kills) => {
    let c = new EventEmitter()
    c.stdout = new EventEmitter()
    c.stderr = new EventEmitter()
    c.kill = (sig) => {
        kills.push(sig)
        if (res.onKill) {
            res.onKill(c)
        }
        return true
    }
    if (res.onChild) {
        res.onChild(c)
    }
    setImmediate(() => {
        if (res.error) {
            c.emit('error', res.error)
            return
        }
        if (res.out) {
            c.stdout.emit('data', Buffer.from(res.out, 'latin1'))
        }
        if (res.err) {
            c.stderr.emit('data', Buffer.from(res.err, 'latin1'))
        }
        if (!res.hang) {
            c.emit('close', res.code, null)
        }
    })
    return c
}

//withStub, 於替身下執行fun(替身皆不呼叫真實函數): platform為假平台, res為子指令之結果, sigErr為process.kill對各pid拋出之錯誤碼; 回傳fun之回傳值, 記錄於rec
let withStub = async ({ platform, res, sigErr = {} }, fun) => {
    let o = { spawn: cp.spawn, spawnSync: cp.spawnSync, kill: process.kill, platform: Object.getOwnPropertyDescriptor(process, 'platform') }
    let rec = { cmds: [], sigs: [], childKills: [] }
    cp.spawn = (prog, args, opt) => {
        rec.cmds.push({ prog, args, opt })
        if (res.throw) {
            throw res.throw
        }
        return mkChild(res, rec.childKills)
    }
    cp.spawnSync = (prog, args, opt) => {
        rec.cmds.push({ prog, args, opt })
        if (res.throw) {
            throw res.throw
        }
        if (res.error) {
            return { status: null, stdout: null, stderr: null, error: res.error }
        }
        let r = { status: res.hang ? null : res.code, stdout: Buffer.from(res.out || '', 'latin1'), stderr: Buffer.from(res.err || '', 'latin1') }
        if (res.hang) {
            r.error = Object.assign(new Error(`spawnSync ${prog} ETIMEDOUT`), { code: 'ETIMEDOUT' })
        }
        return r
    }
    process.kill = (pid, sig) => {
        rec.sigs.push([pid, sig])
        if (sigErr[pid]) {
            throw Object.assign(new Error(`kill ${sigErr[pid]}`), { code: sigErr[pid] })
        }
        return true
    }
    Object.defineProperty(process, 'platform', { ...o.platform, value: platform })
    try {
        return { rec, r: await fun() }
    }
    finally {
        cp.spawn = o.spawn
        cp.spawnSync = o.spawnSync
        process.kill = o.kill
        Object.defineProperty(process, 'platform', o.platform)
    }
}

let enoent = () => Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' })

//D, 明細物件(預設為失敗而各旗標皆否)
let D = (o) => ({ ok: false, pid: PID, code: null, notFound: false, mismatch: false, timedOut: false, msg: '', ...o })


describe(`execProcessKillPid opt.startMs: 欄位表(核對結果 × 平台 × 模式)`, function() {

    //[說明, 子指令結果, 明細, 'verify'事件之state]
    let WIN = [
        [`match and killed`, { out: `${V} match\r\n${E} 0\r\n`, code: 0 }, D({ ok: true, code: 0 }), 'match'],
        [`match and taskkill denied`, { out: `${V} match\r\n${E} 1\r\n`, err: 'ERROR: denied\r\n', code: 0 }, D({ code: 1, msg: `${P}Command failed: taskkill /pid ${PID} /T /F\nERROR: denied\r\n` }), 'match'],
        [`match and taskkill reports not found`, { out: `${V} match\r\n${E} 128\r\n`, err: 'ERROR: not found\r\n', code: 0 }, D({ code: 128, notFound: true, msg: `${P}Command failed: taskkill /pid ${PID} /T /F\nERROR: not found\r\n` }), 'match'],
        [`match and no exit code reported`, { out: `${V} match\r\n`, code: 1 }, D({ msg: `${P}Command failed: taskkill /pid ${PID} /T /F\nno exit code` }), 'match'],
        [`match and then timeout`, { out: `${V} match\r\n`, hang: true }, D({ timedOut: true, msg: `${P}Command failed: taskkill /pid ${PID} /T /F\nkiller command timed out` }), 'match'],
        [`mismatch`, { out: `${V} mismatch\r\n`, code: 0 }, D({ mismatch: true, msg: `${P}${MSG_MISMATCH}` }), 'mismatch'],
        [`mismatch known before a timeout`, { out: `${V} mismatch\r\n`, hang: true }, D({ mismatch: true, msg: `${P}${MSG_MISMATCH}` }), 'mismatch'],
        [`gone`, { out: `${V} gone\r\n`, code: 0 }, D({ code: 128, notFound: true, msg: `${P}process not found` }), 'gone'],
        [`gone known before a timeout`, { out: `${V} gone\r\n`, hang: true }, D({ code: 128, notFound: true, msg: `${P}process not found` }), 'gone'],
        [`unknown: no permission to query`, { out: `${V} unknown\r\n`, code: 0 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
        [`unknown: the command can not start (error)`, { error: enoent() }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
        [`unknown: the command can not start (throw)`, { throw: enoent() }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
        [`unknown: no output`, { out: '', code: 1 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
        [`unknown: unparseable output`, { out: 'something else\r\n', code: 0 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
        [`unknown: a truncated result line`, { out: `${V} match`, code: 0 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
        [`unknown: timeout`, { out: '', hang: true }, D({ timedOut: true, msg: `${P}${MSG_UNVERIFIED}` }), 'unknown'],
    ]
    let sig = [[4323, 'SIGKILL'], [4322, 'SIGKILL'], [PID, 'SIGKILL']] //由深至淺
    let OTHER = [
        [`match and killed`, { out: PS_TREE, code: 0 }, D({ ok: true }), 'match', sig],
        [`match and gone when signalled`, { out: PS_TREE, code: 0 }, D({ ok: true, notFound: true }), 'match', sig, { [PID]: 'ESRCH' }],
        [`match and signal denied`, { out: PS_TREE, code: 0 }, D({ msg: `${P}kill EPERM` }), 'match', sig, { [PID]: 'EPERM' }],
        [`mismatch`, { out: PS_TREE.replace(psLine(PID, 1, SM), psLine(PID, 1, SM + 1000)), code: 0 }, D({ mismatch: true, msg: `${P}${MSG_MISMATCH}` }), 'mismatch', []],
        [`gone`, { out: PS_TREE.replace(psLine(PID, 1, SM), ''), code: 0 }, D({ ok: true, notFound: true }), 'gone', []],
        [`unknown: the command can not start (error)`, { error: enoent() }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown', []],
        [`unknown: the command can not start (throw)`, { throw: enoent() }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown', []],
        [`unknown: non-zero exit code`, { out: PS_TREE, err: 'denied', code: 1 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown', []],
        [`unknown: no output`, { out: '', code: 0 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown', []],
        [`unknown: unparseable output`, { out: PS_TREE.replace('00:00:01', 'x'), code: 0 }, D({ msg: `${P}${MSG_UNVERIFIED}` }), 'unknown', []],
        [`unknown: timeout`, { out: '', hang: true }, D({ timedOut: true, msg: `${P}${MSG_UNVERIFIED}` }), 'unknown', []],
    ]
    let KEYS = ['ok', 'pid', 'code', 'notFound', 'mismatch', 'timedOut', 'msg']

    for (let [platform, table] of [['win32', WIN], ['linux', OTHER], ['darwin', OTHER]]) {
        for (let [name, res, detail, state, sigs = [], sigErr = {}] of table) {
            it(`${platform}: ${name}`, async function() {
                needProgs(this, ['ps'])
                for (let useSync of [false, true]) {
                    for (let returnDetail of [true, false]) {
                        let label = `useSync=${useSync} returnDetail=${returnDetail}`
                        let ev = recorder()
                        let opt = withMode({ startMs: SM, returnDetail, timeout: res.hang ? 300 : 100000, onTrace: ev.on }, useSync) //逾時案用短時限, 其餘給足以免高負載時誤判為逾時
                        let run = useSync ? runSync : runAsync
                        let { rec, r } = await withStub({ platform, res, sigErr }, () => run(() => execProcessKillPid(PID, opt)))

                        //結果: 明細物件恆為成功值; 未給returnDetail者ok為false以msg失敗
                        if (returnDetail) {
                            assert.deepStrictEqual(r, { ok: true, value: detail }, label)
                            assert.deepStrictEqual(Object.keys(r.value), KEYS, label)
                        }
                        else if (detail.ok) {
                            assert.deepStrictEqual(r, { ok: true, value: `pid[${PID}] killed` }, label)
                        }
                        else {
                            assert.deepStrictEqual([r.ok, r.message], [false, detail.msg], label)
                        }

                        //只起一次子指令(Windows之taskkill由該子指令於相符時才起), 未相符者不發任何signal
                        assert.strictEqual(rec.cmds.length, 1, label)
                        assert.deepStrictEqual(rec.sigs, sigs, label)

                        //事件: start、verify(至多一次)、done或fail
                        let end = detail.ok ? { type: 'done', pid: PID } : { type: 'fail', pid: PID, msg: detail.msg.slice(P.length) }
                        assert.deepStrictEqual(ev.events, [{ type: 'start', pid: PID }, { type: 'verify', pid: PID, state }, end], label)
                        assert.ok(ev.frozen.every(Boolean), label)
                    }
                }
            })
        }
    }

    it(`should treat a row without a start time as unknown, not as a match`, function() {
        assert.strictEqual(verifyStatePs([{ pid: PID, ppid: 1, startMs: null }], PID, SM), 'unknown')
        assert.strictEqual(verifyStatePs([{ pid: PID, ppid: 1, startMs: SM }], PID, SM), 'match')
        assert.strictEqual(verifyStatePs([{ pid: PID, ppid: 1, startMs: SM + 1 }], PID, SM), 'mismatch')
        assert.strictEqual(verifyStatePs([{ pid: PID + 1, ppid: 1, startMs: SM }], PID, SM), 'gone')
    })

})


describe(`execProcessKillPid opt.startMs: 未給與無效值`, function() {

    it(`should not verify when startMs is not given or undefined (the same command, result and events as before)`, async function() {
        let PLAIN = {
            win32: { res: { out: '', code: 0 }, cmd: /\\System32\\taskkill\.exe$/i, args: ['/pid', String(PID), '/T', '/F'], detail: D({ ok: true, code: 0 }) },
            linux: { res: { out: `1 0\n${PID} 1\n`, code: 0 }, cmd: /^ps$/, args: ['-A', '-o', 'pid=,ppid='], detail: D({ ok: true }) },
        }
        for (let platform of ['win32', 'linux']) {
            let c = PLAIN[platform]
            for (let useSync of [false, true]) {
                for (let base of [{}, { startMs: undefined }]) {
                    let label = `${platform} useSync=${useSync} ${Object.keys(base)}`
                    let ev = recorder()
                    let { rec, r } = await withStub({ platform, res: c.res }, () => (useSync ? runSync : runAsync)(() => execProcessKillPid(PID, withMode({ ...base, returnDetail: true, onTrace: ev.on }, useSync))))
                    assert.deepStrictEqual(r, { ok: true, value: c.detail }, label)
                    assert.strictEqual(rec.cmds.length, 1, label)
                    assert.match(rec.cmds[0].prog, c.cmd, label)
                    assert.deepStrictEqual(rec.cmds[0].args, c.args, label)
                    assert.deepStrictEqual(ev.events.map((e) => e.type), ['start', 'done'], label)
                }
            }
        }
    })

    it(`should reject an invalid startMs before any command, in both modes, even with returnDetail`, async function() {
        class Opt {}
        let getter = (o = {}) => Object.defineProperty(o, 'startMs', {
            enumerable: true,
            get() {
                throw new Error('getter boom')
            },
        })
        let bad = [
            ['null', { startMs: null }, MSG_BAD],
            ['NaN', { startMs: NaN }, MSG_BAD],
            ['negative', { startMs: -1 }, MSG_BAD],
            ['fraction', { startMs: 1.5 }, MSG_BAD],
            ['Infinity', { startMs: Infinity }, MSG_BAD],
            ['beyond the safe integers', { startMs: Number.MAX_SAFE_INTEGER + 1 }, MSG_BAD],
            ['numeric string', { startMs: String(SM) }, MSG_BAD],
            ['empty string', { startMs: '' }, MSG_BAD],
            ['false', { startMs: false }, MSG_BAD],
            ['bigint', { startMs: BigInt(SM) }, MSG_BAD],
            ['Number wrapper', { startMs: new Number(SM) }, MSG_BAD], // eslint-disable-line no-new-wrappers
            ['Date', { startMs: new Date(SM) }, MSG_BAD],
            ['object', { startMs: {} }, MSG_BAD],
            ['getter throws', getter(), MSG_BAD],
            ['class instance carrying the key', Object.assign(new Opt(), { startMs: SM }), MSG_BADOPT],
        ]
        for (let platform of ['win32', 'linux']) {
            for (let [name, base, msg] of bad) {
                for (let returnDetail of [false, true]) {
                    for (let useSync of [false, true]) {
                        let label = `${platform} ${name} returnDetail=${returnDetail} useSync=${useSync}`
                        let ev = recorder()
                        let inst = msg === MSG_BADOPT
                        let opt = inst ? base : Object.defineProperties({}, Object.getOwnPropertyDescriptors(base)) //保留拋錯之getter
                        Object.assign(opt, { returnDetail, onTrace: ev.on, ...(useSync ? { useSync: true } : {}) })
                        //類別實例之opt其餘鍵(useSync等)視為未給, 恆為非同步模式
                        let { rec, r } = await withStub({ platform, res: { out: PS_TREE, code: 0 } }, () => (useSync && !inst ? runSync : runAsync)(() => execProcessKillPid(PID, opt)))
                        assert.deepStrictEqual([r.ok, r.message], [false, msg], label)
                        assert.deepStrictEqual([rec.cmds, rec.sigs], [[], []], label)
                        if (!inst) {
                            assert.deepStrictEqual(ev.events, [{ type: 'fail', pid: PID, msg }], label)
                        }
                    }
                }
            }
        }
    })

    it(`should accept 0 and the largest safe integer as startMs`, async function() {
        for (let startMs of [0, Number.MAX_SAFE_INTEGER]) {
            let { rec, r } = await withStub({ platform: 'win32', res: { out: `${V} mismatch\r\n`, code: 0 } }, () => both((u) => execProcessKillPid(PID, withMode({ startMs, returnDetail: true }, u)), String(startMs)))
            assert.strictEqual(r.sync.value.mismatch, true)
            assert.strictEqual(rec.cmds.length, 2)
        }
    })

    it(`should report an invalid pid before an invalid startMs`, async function() {
        let { rec, r } = await withStub({ platform: 'win32', res: { out: '', code: 0 } }, () => both((u) => execProcessKillPid(0, withMode({ startMs: null }, u))))
        assert.strictEqual(r.sync.message, MSG_PID)
        assert.deepStrictEqual(rec.cmds, [])
    })

    it(`should ignore an inherited startMs and read an own one only once`, async function() {
        let n = 0
        let opt = Object.defineProperty({ returnDetail: true }, 'startMs', {
            enumerable: true,
            get() {
                n++
                return SM
            },
        })
        let { r } = await withStub({ platform: 'win32', res: { out: `${V} mismatch\r\n`, code: 0 } }, () => runAsync(() => execProcessKillPid(PID, opt)))
        assert.deepStrictEqual([r.value.mismatch, n], [true, 1])

        Object.prototype.startMs = SM // eslint-disable-line no-extend-native
        try {
            let { rec } = await withStub({ platform: 'win32', res: { out: '', code: 0 } }, () => runAsync(() => execProcessKillPid(PID, {})))
            assert.match(rec.cmds[0].prog, /taskkill\.exe$/i)
        }
        finally {
            delete Object.prototype.startMs
        }
    })

})


describe(`execProcessKillPid opt.startMs: 時限`, function() {

    it(`should limit the verification to 30000 ms when opt.timeout is not given and to opt.timeout when it is given (sync mode)`, function() {
        return (async () => {
            let list = [[{}, 30000], [{ timeout: 1234 }, 1234], [{ timeout: '1234' }, 1234], [{ timeout: 60000 }, 60000], [{ timeout: 0 }, 30000], [{ timeout: null }, 30000], [{ timeout: 'abc' }, 30000]]
            for (let [platform, out] of [['win32', `${V} mismatch\r\n`], ['linux', PS_TREE]]) {
                for (let [o, ms] of list) {
                    let { rec } = await withStub({ platform, res: { out, code: 0 } }, () => runSync(() => execProcessKillPid(PID, { ...o, startMs: SM + 1, useSync: true, returnDetail: true })))
                    assert.deepStrictEqual([rec.cmds[0].opt.timeout, rec.cmds[0].opt.killSignal], [ms, 'SIGKILL'], `${platform} ${JSON.stringify(o)}`)
                }
            }
        })()
    })

    //fakeTimers, 只記錄之計時器(不真的等待): list為各計時器{ ms, active, fire }
    let fakeTimers = async (fun) => {
        let o = { set: globalThis.setTimeout, clear: globalThis.clearTimeout }
        let list = []
        globalThis.setTimeout = (cb, ms) => {
            let t = { ms, active: true, fire: null }
            t.fire = () => {
                t.active = false
                cb()
            }
            list.push(t)
            return t
        }
        globalThis.clearTimeout = (t) => {
            if (t) {
                t.active = false
            }
        }
        try {
            return await fun(list)
        }
        finally {
            globalThis.setTimeout = o.set
            globalThis.clearTimeout = o.clear
        }
    }
    let tick = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)))

    //[說明, 假平台, opt, 子指令已輸出者, 計時器毫秒, 核對之後計時器是否仍有效]
    let ASYNC = [
        [`win32: not given, before the result`, 'win32', {}, '', 30000, true],
        [`win32: not given, after a match (killing is not limited)`, 'win32', {}, `${V} match\r\n`, 30000, false],
        [`win32: given, after a match (shared by the killing)`, 'win32', { timeout: 1234 }, `${V} match\r\n`, 1234, true],
        [`win32: given but invalid is not given`, 'win32', { timeout: -1 }, `${V} match\r\n`, 30000, false],
        [`linux: not given`, 'linux', {}, '', 30000, true],
        [`linux: given`, 'linux', { timeout: 1234 }, '', 1234, true],
    ]
    for (let [name, platform, o, out, ms, active] of ASYNC) {
        it(`async mode ${name}`, async function() {
            await withStub({ platform, res: { out, hang: true } }, () => fakeTimers(async (list) => {
                execProcessKillPid(PID, { ...o, startMs: SM, returnDetail: true }).catch(() => {})
                await tick()
                assert.deepStrictEqual(list.map((t) => [t.ms, t.active]), [[ms, active]])
            }))
        })
    }

    it(`should report the timeout of the killing step as a timeout and stop the command (async mode)`, async function() {
        let { rec, r } = await withStub({ platform: 'win32', res: { out: `${V} match\r\n`, hang: true } }, () => fakeTimers(async (list) => {
            let p = execProcessKillPid(PID, { startMs: SM, timeout: 1234, returnDetail: true })
            await tick()
            list[0].fire()
            return p
        }))
        assert.deepStrictEqual([r.timedOut, r.mismatch, r.msg.endsWith('killer command timed out')], [true, false, true])
        assert.strictEqual(rec.childKills.length, 1)
    })

    //時限到期而當下尚未讀到核對結果(非同步模式之Windows): 事件迴圈正被占用者計時器先於已緩衝之stdout被處理, 子指令可能已核對相符並已終止該行程
    //  不可即回「查不到起始時刻」(呼叫端據以認定未終止任何行程): 先結束子指令, 等其close(上限1000毫秒)讀完已輸出之內容再定案
    let CAP = 1000
    let KILLING = D({ timedOut: true, msg: `${P}Command failed: taskkill /pid ${PID} /T /F\nkiller command timed out` })
    let UNVERIFIED = D({ timedOut: true, msg: `${P}${MSG_UNVERIFIED}` })
    //[說明, 到期後才讀到之輸出(逐段), 明細, 'verify'事件之state]
    let LATE = [
        ['match', [`${V} match\r\n`], KILLING, 'match'],
        ['match in two chunks', [`${V} mat`, `ch\r\n`], KILLING, 'match'],
        ['match and exit code 0 (still a timeout, as in sync mode)', [`${V} match\r\n${E} 0\r\n`], KILLING, 'match'],
        ['mismatch', [`${V} mismatch\r\n`], D({ mismatch: true, msg: `${P}${MSG_MISMATCH}` }), 'mismatch'],
        ['gone', [`${V} gone\r\n`], D({ code: 128, notFound: true, msg: `${P}process not found` }), 'gone'],
        ['unknown', [`${V} unknown\r\n`], UNVERIFIED, 'unknown'],
        ['a truncated result line', [`${V} match`], UNVERIFIED, 'unknown'],
        ['nothing', [], UNVERIFIED, 'unknown'],
    ]

    //runLate, 以替身計時器執行一次: 計時器到期(此時子指令尚無任何輸出)後由step操作替身子行程與計時器, 再取結果; 回傳{ r, events, kills, list }
    let runLate = async (o, step, res = {}) => {
        let ev = recorder()
        let c = null
        let list = null
        let onChild = (v) => {
            c = v
        }
        let { rec, r } = await withStub({ platform: 'win32', res: { out: '', hang: true, ...res, onChild } }, () => fakeTimers(async (ts) => {
            list = ts
            let p = execProcessKillPid(PID, { ...o, startMs: SM, returnDetail: true, onTrace: ev.on })
            await tick()
            assert.deepStrictEqual(ts.map((t) => [t.ms, t.active]), [[o.timeout || 30000, true]])
            ts[0].fire()
            await tick()
            //到期後: 已結束子指令, 尚未定案(只有start事件), 另起上限計時器
            assert.deepStrictEqual([rec0(ev), ts.map((t) => [t.ms, t.active])], [['start'], [[o.timeout || 30000, false], [CAP, true]]])
            await step(c, ts, ev)
            return p
        }))
        return { r, events: ev.events, kills: rec.childKills.length, list }
    }
    let rec0 = (ev) => ev.events.map((e) => e.type)
    let wantEvents = (detail, state) => [{ type: 'start', pid: PID }, { type: 'verify', pid: PID, state }, { type: 'fail', pid: PID, msg: detail.msg.slice(P.length) }]

    for (let [name, chunks, detail, state] of LATE) {
        for (let o of [{ timeout: 1234 }, {}]) {
            let given = o.timeout ? 'given' : 'not given'
            let feed = (c) => chunks.forEach((s) => c.stdout.emit('data', Buffer.from(s, 'latin1')))

            it(`async mode: the timer fires first and then ${name} is read, settled by close (timeout ${given})`, async function() {
                let { r, events, kills, list } = await runLate(o, async (c, ts, ev) => {
                    feed(c)
                    await tick()
                    //讀到結果後仍等close(不提前定案), 且上限計時器不因相符而被清除
                    assert.deepStrictEqual([rec0(ev).includes('fail'), ts[1].active], [false, true])
                    c.emit('close', null, 'SIGTERM')
                })
                assert.deepStrictEqual({ r, events, kills, active: list.map((t) => t.active) }, { r: detail, events: wantEvents(detail, state), kills: 1, active: [false, false] })
            })

            it(`async mode: the timer fires first and then ${name} is read, settled by the 1000 ms cap when close never comes (timeout ${given})`, async function() {
                let { r, events, kills } = await runLate(o, (c, ts) => {
                    //上限到期當下仍未讀到、而於同一輪迴圈其後之輪詢階段才讀到者, 亦須計入
                    ts[1].fire()
                    feed(c)
                })
                assert.deepStrictEqual({ r, events, kills }, { r: detail, events: wantEvents(detail, state), kills: 1 })
            })
        }
    }

    it(`async mode: an error event raised by stopping the command does not replace the timeout`, async function() {
        let onKill = (c) => c.emit('error', Object.assign(new Error('kill EPERM'), { code: 'EPERM' }))
        for (let [chunk, detail, state] of [[`${V} match\r\n`, KILLING, 'match'], ['', UNVERIFIED, 'unknown']]) {
            let { r, events, kills } = await runLate({ timeout: 1234 }, (c) => {
                c.stdout.emit('data', Buffer.from(chunk, 'latin1'))
                c.emit('close', null, null)
            }, { onKill })
            assert.deepStrictEqual({ r, events, kills }, { r: detail, events: wantEvents(detail, state), kills: 1 })
        }
    })

    it(`async mode: a match already printed by a real command while the event loop is busy beyond the time limit is reported as the timeout of the killing step`, async function() {
        //以真實子行程(自己所起, 只印出相符字樣後等待)重現計時器先於stdout: 占用事件迴圈至時限已過且該子行程已寫完輸出(以旗標檔為準, 不以時間猜)
        let fd = path.resolve('./test/_tmp/killPidLate')
        let flag = path.join(fd, 'printed')
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
        let o = { spawn: cp.spawn, platform: Object.getOwnPropertyDescriptor(process, 'platform') }
        let code = `let fs=require('fs');fs.writeSync(1,${JSON.stringify(`${V} match\r\n`)});fs.writeFileSync(${JSON.stringify(flag)},'');setTimeout(()=>{},60000)`
        let c = null
        cp.spawn = (prog, args, opt) => {
            c = o.spawn(process.execPath, ['-e', code], { ...opt, windowsHide: true })
            return c
        }
        try {
            let ev = recorder()
            let exited = null
            Object.defineProperty(process, 'platform', { ...o.platform, value: 'win32' })
            let p = execProcessKillPid(PID, { startMs: SM, timeout: 50, returnDetail: true, onTrace: ev.on })
            Object.defineProperty(process, 'platform', o.platform)
            exited = new Promise((resolve) => c.once('exit', resolve))
            let t = Date.now()
            while (!fs.existsSync(flag) || Date.now() - t < 100) {
                assert.ok(Date.now() - t < 60000, 'the command did not print')
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
            }
            let r = await p
            await exited
            assert.deepStrictEqual({ r, events: ev.events }, { r: KILLING, events: wantEvents(KILLING, 'match') })
        }
        finally {
            cp.spawn = o.spawn
            Object.defineProperty(process, 'platform', o.platform)
            if (c) {
                c.kill()
            }
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        }
    })

})


describe(`execProcessKillPid opt.startMs: 子指令`, function() {

    it(`Windows: should verify while holding the process handle, then kill by the absolute taskkill, in one PowerShell command`, async function() {
        let o = process.env.SystemRoot
        process.env.SystemRoot = 'C:\\Win\'dir'
        try {
            for (let useSync of [false, true]) {
                let { rec } = await withStub({ platform: 'win32', res: { out: `${V} mismatch\r\n`, code: 0 } }, () => (useSync ? runSync : runAsync)(() => execProcessKillPid(PID, withMode({ startMs: SM, returnDetail: true }, useSync))))
                let { prog, args, opt } = rec.cmds[0]
                assert.strictEqual(prog, 'C:\\Win\'dir\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
                assert.deepStrictEqual(args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand'])
                assert.deepStrictEqual([args.length, opt.windowsHide, opt.shell, opt.stdio], [4, true, false, ['ignore', 'pipe', 'pipe']])
                let ps = Buffer.from(args[3], 'base64').toString('utf16le')
                //次序: 取得對象 → 開啟控制代碼 → 比對起始時刻 → 未相符即結束 → taskkill → 控制代碼仍被引用(持有至taskkill結束)
                let at = [`Get-Process -Id ${PID}`, '$p.Handle', '$p.StartTime', `-eq ${SM}`, 'if ($s -ne \'match\') { exit 0 }', `& 'C:\\Win''dir\\System32\\taskkill.exe' /pid ${PID} /T /F`].map((s) => ps.indexOf(s))
                assert.ok(at.every((v) => v >= 0), JSON.stringify(at))
                assert.deepStrictEqual([...at].sort((a, b) => a - b), at)
                assert.ok(ps.lastIndexOf('$p.Handle') > at[5])
            }
        }
        finally {
            if (o === undefined) {
                delete process.env.SystemRoot
            }
            else {
                process.env.SystemRoot = o
            }
        }
    })

    it(`other platforms: should list the processes by the same command as execProcessList (the same start time)`, async function() {
        let want = procKit.buildCmd('linux')
        for (let useSync of [false, true]) {
            let { rec } = await withStub({ platform: 'linux', res: { out: PS_TREE, code: 0 } }, () => (useSync ? runSync : runAsync)(() => execProcessKillPid(PID, withMode({ startMs: SM, returnDetail: true }, useSync))))
            assert.deepStrictEqual([rec.cmds[0].prog, rec.cmds[0].args], [want.prog, want.args])
            assert.deepStrictEqual([rec.cmds[0].opt.windowsHide, rec.cmds[0].opt.shell], [true, false])
        }
        //同一列之起始時刻, 與execProcessList所給者相同
        let rows = await execProcessList({ platform: 'linux', exec: () => ({ status: 0, stdout: PS_TREE }) })
        assert.strictEqual(rows.find((r) => r.pid === PID).startMs, SM)
    })

})


describe(`execProcessKillPid opt.startMs: 真實行程(只對自己起之子行程)`, function() {

    for (let useSync of [false, true]) {
        it(`should keep a process whose start time differs by 1 ms, kill it by the start time of execProcessList, then report it as gone (useSync=${useSync})`, async function() {
            needProgs(this, ['ps'])
            let c = cp.spawn(process.execPath, ['-e', 'setTimeout(()=>{},300000)'], { windowsHide: true, stdio: 'ignore' }) //測試中途被中止者亦會自行結束
            let exited = new Promise((resolve) => c.once('exit', resolve))
            try {
                await new Promise((resolve, reject) => {
                    c.once('spawn', resolve)
                    c.once('error', reject)
                })
                let row = (await execProcessList({ timeout: 120000 })).find((r) => r.pid === c.pid)
                let opt = withMode({ returnDetail: true, timeout: 120000 }, useSync)

                //不符: 未終止(仍無exit事件, 且其後仍能以正確之起始時刻找到並終止它)
                let r1 = await execProcessKillPid(c.pid, { ...opt, startMs: row.startMs + 1 })
                assert.deepStrictEqual([r1.ok, r1.mismatch, r1.notFound, r1.timedOut], [false, true, false, false], r1.msg)
                assert.deepStrictEqual([c.exitCode, c.signalCode], [null, null])

                //相符: 終止
                let r2 = await execProcessKillPid(c.pid, { ...opt, startMs: row.startMs })
                assert.deepStrictEqual([r2.ok, r2.mismatch, r2.notFound, r2.msg], [true, false, false, ''])
                await exited

                //已結束: 不當成成功之終止; PID於此極短時間內被他行程取得者為不符, 兩者皆不終止任何行程
                let r3 = await execProcessKillPid(c.pid, { ...opt, startMs: row.startMs })
                assert.ok(r3.notFound === true || r3.mismatch === true, JSON.stringify(r3))
            }
            finally {
                c.kill()
                await exited
            }
        })
    }

})


describe(`execProcessKillPid opt.startMs: 說明文件`, function() {

    it(`should state every row of the field table, the key and the event in the JSDoc`, function() {
        let t = fs.readFileSync(fileURLToPath(new URL('../src/execProcessKillPid.mjs', import.meta.url)), 'utf8')
        let list = t.split(/\r?\n/)
        let row = (s) => list.find((x) => x.startsWith(` * - ${s}`)) || ''
        assert.match(row('相符'), /mismatch為false/)
        assert.match(row('不符(兩平台相同)'), /ok為false、code為null、notFound為false、mismatch為true、timedOut為false/)
        assert.ok(row('不符(兩平台相同)').includes(MSG_MISMATCH))
        assert.match(row('查不到起始時刻(兩平台相同'), /ok為false、code為null、notFound為false、mismatch為false、timedOut為是否因逾時/)
        assert.ok(row('查不到起始時刻(兩平台相同').includes(MSG_UNVERIFIED))
        assert.match(row('查不到起始時刻(兩平台相同'), /Windows於時限到期當下尚未讀到核對結果者.*至多再等1秒.*已核對相符者不屬本列.*timedOut為true、msg含'killer command timed out'.*其他平台於到期即以本列回報，未發任何signal/)
        assert.match(row('行程已不存在'), /Windows為ok為false、code為128、notFound為true、mismatch為false、timedOut為false.*其他平台為ok為true、code為null、notFound為true、mismatch為false、timedOut為false/)
        assert.ok(list.some((x) => x.startsWith(' * @param {Number} [opt.startMs=undefined]') && x.includes(MSG_BAD) && x.includes('null亦拒絕')))
        assert.ok(list.some((x) => x.startsWith(' * @param {Function} [opt.onTrace=null]') && x.includes('\'verify\'')))
    })

})
