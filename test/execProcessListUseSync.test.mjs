import assert from 'assert'
import cp from 'child_process'
import fs from 'fs'
import path from 'path'
import execProcessList from '../src/execProcessList.mjs'
import portKit from '../src/_execPortPids.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { FT, winRow, winOut, ok, PS_REAL } from './tools/procListKit.mjs'
import { both, runSync, runAsync, withMode, recorder, hostileOpts } from './tools/useSyncKit.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//規格〈同步與非同步模式之統一〉(S1、S2、S4、S5、S8、S9): execProcessList新增opt.useSync(預設false非同步); 同一組輸入(有效、執行失敗、逾時)兩種模式之值相同、失敗訊息相同;
//  兩種模式共用同一份指令組成、解析與事件


let T0 = Date.UTC(2026, 11, 4, 14, 0, 0, 123)

//WIN_OK, 兩列之PowerShell輸出
let WIN_OK = () => ok(winOut([winRow(8, 4, FT(T0), 2, 30000, 'a.exe'), winRow(4, 0, '0', 1, 0, 'System')]))

//SLOW, 注入之spawn以不結束之行程代替(用內建執行函數驗逾時), 回傳還原函數
let slowSpawn = () => {
    let o1 = cp.spawn
    let o2 = cp.spawnSync
    cp.spawn = (prog, args, o) => o1(process.execPath, ['-e', 'setInterval(()=>{},1000)'], o)
    cp.spawnSync = (prog, args, o) => o2(process.execPath, ['-e', 'setInterval(()=>{},1000)'], o)
    return () => {
        cp.spawn = o1
        cp.spawnSync = o2
    }
}


//接線(置於檔首: 傳給執行函數之選項被破壞時先紅, 不致掛在後面以內建執行函數跑不結束行程之逾時案)
describe(`execProcessList opt.useSync: 接線(傳給執行函數之選項、內建執行函數之解碼、警告之函數名標籤; S8)`, function() {

    it(`should pass src, timeout and maxBuffer to the executor in both modes`, async function() {
        let seen = []
        let exec = (prog, args, o) => {
            seen.push(o)
            return ok(PS_REAL)
        }
        execProcessList({ platform: 'linux', exec, timeout: 7000, useSync: true })
        await execProcessList({ platform: 'linux', exec, timeout: 7000 })
        assert.strict.deepStrictEqual(seen, Array.from({ length: 2 }, () => ({ src: 'ps', timeout: 7000, maxBuffer: 64 * 1024 * 1024 })))
        seen.length = 0
        let exec2 = (prog, args, o) => {
            seen.push(o)
            return WIN_OK()
        }
        execProcessList({ platform: 'win32', exec: exec2, timeout: 7000.2, useSync: true })
        await execProcessList({ platform: 'win32', exec: exec2, timeout: 7000.2 })
        assert.strict.deepStrictEqual(seen, Array.from({ length: 2 }, () => ({ src: 'powershell', timeout: 7001, maxBuffer: 64 * 1024 * 1024 }))) //小數無條件進位
    })

    //內建執行函數(portKit.runCmd與runCmdSync)回傳之stdout為位元組以latin1表示之字串, 由流程以utf8還原; 以替身供給非ASCII之位元組驗證
    it(`should decode the stdout of the built-in executors from latin1 bytes as UTF-8 in both modes (non-ASCII process name)`, async function() {
        let line = '  4242     1   512 00:00:01 Mon Dec  7 08:00:00 2026 程序甲\n'
        let stdout = Buffer.from(line, 'utf8').toString('latin1')
        let o1 = portKit.runCmd
        let o2 = portKit.runCmdSync
        let used = []
        portKit.runCmd = async () => {
            used.push('async')
            return { status: 0, stdout, error: null }
        }
        portKit.runCmdSync = () => {
            used.push('sync')
            return { status: 0, stdout, error: null }
        }
        try {
            let a = await execProcessList({ platform: 'linux' })
            let s = execProcessList({ platform: 'linux', useSync: true })
            assert.strict.deepStrictEqual(used, ['async', 'sync'])
            for (let rows of [a, s]) {
                assert.strict.deepStrictEqual(rows.map((p) => [p.pid, p.ppid, p.name]), [[4242, 1, '程序甲']])
            }
        }
        finally {
            portKit.runCmd = o1
            portKit.runCmdSync = o2
        }
    })

    //警告以函數名為標籤(兩種模式相同), funLog收到之fn同; useSync給了非布林者警告其種類與預設
    it(`should tag the invalid-option warnings with the function name in both modes`, async function() {
        let ex = () => ok(PS_REAL)
        let collect = async (call) => {
            getOptReader.resetWarned()
            let got = []
            await call((m, info) => got.push([m, info]))
            return got
        }
        let a = await collect((f) => execProcessList({ platform: 'linux', exec: ex, timeout: -1, debug: true, funLog: f }))
        let s = await collect((f) => execProcessList({ platform: 'linux', exec: ex, timeout: -1, debug: true, funLog: f, useSync: true }))
        assert.strict.deepStrictEqual([a.length, s.length], [1, 1])
        assert.strict.ok(a[0][0].startsWith('[wsemi execProcessList] invalid opt.timeout: '), a[0][0])
        assert.strict.ok(s[0][0].startsWith('[wsemi execProcessList] invalid opt.timeout: '), s[0][0])
        assert.strict.deepStrictEqual([a[0][1].fn, s[0][1].fn], ['wsemi execProcessList', 'wsemi execProcessList'])

        //useSync給了非布林: 警告固定詞彙(不含輸入值)並取預設(非同步)
        let u = await collect((f) => execProcessList({ platform: 'linux', exec: ex, useSync: 'SECRET-true', debug: true, funLog: f }))
        assert.strict.deepStrictEqual(u.map((x) => x[0]), ['[wsemi execProcessList] invalid opt.useSync: must be a boolean, using default false'])
        assert.strict.deepStrictEqual(u[0][1], { fn: 'wsemi execProcessList', reason: 'invalid', key: 'useSync' })
    })

})


describe(`execProcessList opt.useSync: 同一組輸入兩種模式(S4、S5)`, function() {

    it(`should give the same rows in both modes for the Windows and ps outputs (S4)`, async function() {
        let { sync } = await both((u) => execProcessList(withMode({ platform: 'win32', exec: WIN_OK }, u)), 'win32')
        assert.strict.deepStrictEqual(sync.value, [
            { pid: 4, ppid: 0, name: 'System', startMs: null, memBytes: 1, cpuMs: 0 },
            { pid: 8, ppid: 4, name: 'a.exe', startMs: T0, memBytes: 2, cpuMs: 3 },
        ])
        let u = await both((x) => execProcessList(withMode({ platform: 'linux', exec: () => ok(PS_REAL) }, x)), 'linux')
        assert.strict.deepStrictEqual(u.sync.value.map((p) => [p.pid, p.ppid, p.name]), [[1, 0, 'sh'], [7, 1, 'sh'], [8, 7, 'sleep'], [10, 7, 'ps']])
    })

    it(`should fail with the same message in both modes for every execution failure (S5)`, async function() {
        let timeoutErr = () => ({ status: null, stdout: '', error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }) })
        let bad = [
            ['non-zero exit code', () => ({ status: 1, stdout: '', error: null })],
            ['no rows', () => ok(winOut([]))],
            ['unparseable output', () => ok('nonsense')],
            ['timeout error', timeoutErr],
            ['spawn error', () => ({ status: null, stdout: '', error: Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' }) })],
            ['exec returns null', () => null],
            ['exec returns a non-object', () => 1],
            ['exec throws', () => {
                throw new Error('boom')
            }],
            ['exec throws a string', () => {
                throw 'plain string' // eslint-disable-line no-throw-literal
            }],
        ]
        for (let platform of ['win32', 'linux']) {
            for (let [name, exec] of bad) {
                let { sync, async } = await both((u) => execProcessList(withMode({ platform, exec }, u)), `${platform} ${name}`)
                assert.strict.strictEqual(sync.ok, false, `${platform} ${name}`)
                assert.strict.ok(typeof async.message === 'string' && async.message.startsWith('process list query failed: '), `${platform} ${name}: ${async.message}`)
            }
        }
    })

    //逾時: 以內建執行函數(spawn與spawnSync各一)跑不結束之行程, 兩種模式之失敗訊息相同
    it(`should fail with the same timeout message in both modes using the built-in executors`, async function() {
        let restore = slowSpawn()
        try {
            for (let platform of ['win32', 'linux']) {
                let { sync, async } = await both((u) => execProcessList(withMode({ platform, timeout: 300 }, u)), platform)
                assert.strict.ok(/timeout\[300ms\]/.test(async.message), async.message)
                assert.strict.strictEqual(sync.ok, false)
            }
        }
        finally {
            restore()
        }
    })

    //S8: 指令之組成(程式、引數、逾時、輸出上限)只有一份, 兩種模式交給執行函數者相同
    it(`should hand the same command, arguments and limits to opt.exec in both modes (S8)`, async function() {
        for (let [platform, timeout] of [['win32', undefined], ['linux', 7000], ['linux', 'abc'], ['win32', '2500']]) {
            let seen = { sync: null, async: null }
            let mk = (k) => (prog, args, o) => {
                seen[k] = { prog, args, o }
                return platform === 'win32' ? WIN_OK() : ok(PS_REAL)
            }
            let opt = { platform }
            if (timeout !== undefined) {
                opt.timeout = timeout
            }
            runSync(() => execProcessList({ ...opt, exec: mk('sync'), useSync: true }))
            await runAsync(() => execProcessList({ ...opt, exec: mk('async') }))
            assert.strict.deepStrictEqual(seen.sync, seen.async, `${platform} ${timeout}`)
            assert.strict.strictEqual(typeof seen.sync.o.timeout, 'number')
        }
    })

    it(`should notify the same events in the same order in both modes, frozen (S8)`, async function() {
        let cases = [
            ['win32 success', 'win32', WIN_OK],
            ['linux success', 'linux', () => ok(PS_REAL)],
            ['linux code failure', 'linux', () => ({ status: 3, stdout: '', error: null })],
            ['win32 exec throws', 'win32', () => {
                throw new Error('boom')
            }],
        ]
        for (let [name, platform, exec] of cases) {
            let s = recorder()
            let a = recorder()
            runSync(() => execProcessList({ platform, exec, useSync: true, timeout: 7000, onTrace: s.on }))
            await runAsync(() => execProcessList({ platform, exec, timeout: 7000, onTrace: a.on }))
            assert.strict.deepStrictEqual(s.events, a.events, name)
            assert.strict.deepStrictEqual(s.events.map((e) => e.type), ['run', 'result', 'settle'], name)
            assert.strict.ok([...s.frozen, ...a.frozen].every(Boolean), name)
        }
        //失敗時settle事件帶訊息, 同拋出/reject之字串
        let s = recorder()
        let r = runSync(() => execProcessList({ platform: 'linux', exec: () => ({ status: 3, stdout: '', error: null }), useSync: true, onTrace: s.on }))
        assert.strict.strictEqual(s.events[2].msg, r.message)
        assert.strict.strictEqual(r.message, 'process list query failed: ps code[3]')
    })

    //S6/同步無法等待: 同步模式下exec回傳Promise視為失敗(不留未處理之rejection); 非同步模式則正常等待
    it(`should treat a Promise from exec as a failure in the sync mode only, leaving no unhandled rejection`, async function() {
        let got = []
        let onRej = (e) => got.push(e)
        process.on('unhandledRejection', onRej)
        try {
            let s = runSync(() => execProcessList({ platform: 'win32', useSync: true, exec: () => Promise.reject(new Error('later')) }))
            assert.strict.deepStrictEqual([s.ok, s.message], [false, 'process list query failed: powershell exec failed: exec returned a Promise, which the sync version cannot wait for'])
            //原型為null之原生Promise(無then屬性)亦視為Promise並承接其拒絕
            let z = runSync(() => execProcessList({ platform: 'win32', useSync: true, exec: () => Object.setPrototypeOf(Promise.reject(new Error('null proto')), null) }))
            assert.strict.deepStrictEqual([z.ok, z.message], [false, s.message])
            let a = await runAsync(() => execProcessList({ platform: 'win32', exec: () => Promise.resolve(WIN_OK()) }))
            assert.strict.deepStrictEqual([a.ok, a.value.length], [true, 2])
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(got, [])
        }
        finally {
            process.off('unhandledRejection', onRej)
        }
    })

    //非原生之thenable(如其他Promise實作)以自身之then掛上拒絕處理器
    it(`should attach a rejection handler to a non-native thenable returned by exec in the sync mode`, function() {
        let handlers = []
        let r = runSync(() => execProcessList({ platform: 'win32', useSync: true, exec: () => ({ then: (a, b) => handlers.push([a, b]) }) }))
        assert.strict.strictEqual(r.ok, false)
        assert.strict.strictEqual(handlers.length, 1)
        assert.strict.strictEqual(typeof handlers[0][1], 'function')
    })

    //規格(JSDoc opt.onTrace): result事件之errorCode為reason為'error'時之錯誤碼字串, 取不到錯誤碼、其餘reason與成功皆為null; 兩種模式相同
    it(`should give the system error code in errorCode of the result event only for the reason 'error', in both modes`, async function() {
        let mkErr = (e) => () => ({ status: null, stdout: '', error: e })
        let rows = [
            ['cannot start', mkErr(Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' })), 'error', null, 'ENOENT'],
            ['output exceeds the limit', mkErr(Object.assign(new Error('x'), { code: 'ENOBUFS' })), 'error', null, 'ENOBUFS'],
            ['error without a code', mkErr(new Error('x')), 'error', null, null],
            ['timeout', mkErr(Object.assign(new Error('x'), { code: 'ETIMEDOUT' })), 'timeout', null, null],
            ['exit code', () => ({ status: 3, stdout: '', error: null }), 'code', 3, null],
            ['unparseable output', () => ok('nonsense'), 'parse', 0, null],
            ['exec throws', () => {
                throw new Error('boom')
            }, 'exec', null, null],
        ]
        for (let [name, exec, reason, code, errorCode] of rows) {
            let s = recorder()
            let a = recorder()
            await both((u) => execProcessList(withMode({ platform: 'linux', exec, onTrace: (u ? s : a).on }, u)), name)
            assert.strict.deepStrictEqual(s.events[1], { type: 'result', src: 'ps', ok: false, reason, code, errorCode, via: '', count: null }, name)
            assert.strict.deepStrictEqual(a.events, s.events, name)
        }
        let s = recorder()
        runSync(() => execProcessList({ platform: 'linux', exec: () => ok(PS_REAL), useSync: true, onTrace: s.on }))
        assert.strict.deepStrictEqual(s.events[1], { type: 'result', src: 'ps', ok: true, reason: 'ok', code: 0, errorCode: null, via: '', count: 4 })
    })

})


describe(`execProcessList opt.useSync: 模式選擇(S1、S2、S5)`, function() {

    it(`should default to the async mode: a Promise, and never throw synchronously, even when exec throws`, async function() {
        for (let exec of [WIN_OK, () => {
            throw new Error('boom')
        }]) {
            let p = null
            try {
                p = execProcessList({ platform: 'win32', exec })
            }
            catch (err) {
                assert.fail(`must not throw synchronously: ${err.message}`)
            }
            assert.strict.ok(p instanceof Promise)
            await p.catch(() => {})
        }
    })

    it(`should return the rows directly (not a Promise) and throw an Error (not null) in the sync mode`, function() {
        let r = execProcessList({ platform: 'win32', exec: WIN_OK, useSync: true })
        assert.strict.ok(Array.isArray(r) && r.length === 2)
        assert.strict.throws(() => execProcessList({ platform: 'win32', exec: () => ({ status: 1, stdout: '', error: null }), useSync: true }), (e) => e instanceof Error && e.message === 'process list query failed: powershell code[1]')
    })

    it(`should take the default async mode when useSync is not the boolean true, including a throwing getter (S2)`, async function() {
        for (let [name, opt] of hostileOpts({ platform: 'win32', exec: WIN_OK })) {
            let p = null
            try {
                p = execProcessList(opt)
            }
            catch (err) {
                assert.fail(`${name}: must not throw synchronously: ${err.message}`)
            }
            assert.strict.ok(p instanceof Promise, name)
            assert.strict.strictEqual((await p).length, 2, name)
        }
    })

    it(`should not take the sync mode from a polluted Object.prototype.useSync`, async function() {
        Object.prototype.useSync = true // eslint-disable-line no-extend-native -- 刻意汙染原型以驗不採用繼承鍵
        try {
            let p = execProcessList({ platform: 'win32', exec: WIN_OK })
            assert.strict.ok(p instanceof Promise)
            assert.strict.strictEqual((await p).length, 2)
        }
        finally {
            delete Object.prototype.useSync
        }
    })

})


describe(`execProcessList opt.useSync: 本機實跑(內建執行函數)`, function() {

    it(`should list this process in both modes with the same name and parent`, async function() {
        needProgs(this, ['ps'])
        this.timeout(180000)
        let s = runSync((u) => execProcessList(withMode({}, u)))
        assert.strict.ok(s.ok, s.message)
        let a = await runAsync((u) => execProcessList(withMode({}, u)))
        assert.strict.ok(a.ok, a.message)
        for (let list of [s.value, a.value]) {
            let me = list.find((p) => p.pid === process.pid)
            assert.strict.strictEqual(me.ppid, process.ppid)
            assert.strict.strictEqual(me.name.toLowerCase(), path.basename(process.execPath).toLowerCase())
            assert.strict.ok(me.memBytes > 1024 * 1024)
        }
    })

})


describe(`execProcessList JSDoc(S3、S10)`, function() {

    let read = (n) => fs.readFileSync(new URL(`../src/${n}.mjs`, import.meta.url), 'utf8')

    it(`should document opt.useSync with its default, both modes of @returns, a sync example, the blocking warning, and errorCode of the result event`, function() {
        let s = read('execProcessList')
        assert.strict.ok(/不能處理其他事/.test(s) && /一般情況用非同步/.test(s), 'S10')
        assert.strict.ok(/@param \{Boolean\} \[opt\.useSync=false\]/.test(s))
        assert.strict.ok(/@returns \{Promise\|Array\}/.test(s))
        assert.strict.ok(/@throws \{Error\}/.test(s))
        assert.strict.ok(/useSync: true/.test(s))
        assert.strict.ok(/@param \{Function\} \[opt\.onTrace=null\][^\n]*errorCode/.test(s))
    })

})
