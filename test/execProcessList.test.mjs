import assert from 'assert'
import cp from 'child_process'
import fs from 'fs'
import path from 'path'
import execProcessList from '../src/execProcessList.mjs'
import kit from '../src/_execProcList.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { FT, winRow, winOut, ok, PS_REAL } from './tools/procListKit.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//規格(JSDoc): 回傳[{ pid, ppid, name, startMs, memBytes, cpuMs }](依pid由小到大); 失敗reject 'process list query failed: <src> <原因>', 不以部分清單代替; 'win32'走PowerShell, 其餘走ps


let T0 = Date.UTC(2026, 11, 4, 14, 0, 0, 123)

//fixed, 注入固定輸出之exec並記錄呼叫
let fixed = (res) => {
    let calls = []
    let exec = (prog, args, o) => {
        calls.push({ prog, args, o })
        return typeof res === 'function' ? res() : res
    }
    return { calls, exec }
}

let rejectsMsg = async (opt, re) => {
    let got = null
    await execProcessList(opt).then(() => assert.fail('should reject'), (e) => {
        got = e
    })
    assert.strict.strictEqual(typeof got, 'string')
    assert.match(got, re)
    return got
}


describe(`execProcessList`, function() {

    describe(`Windows輸出之解析(注入)`, function() {

        it(`should convert FILETIME, 100ns CPU time and UTF-16 names, and sort by pid`, async function() {
            let stdout = winOut([
                winRow(300, 4, FT(T0 + 5, 9999), 4096, 25000000, 'node.exe'),
                winRow(4, 0, FT(T0), 139264, 399651090000, 'System'),
                winRow(0, 0, '0', 8192, 0, 'System Idle Process'),
                winRow(512, 300, FT(T0 + 10), 1, 10009, '中文 程式.exe'),
                `520 4 ${FT(T0)} 0 0 `,
            ])
            let r = await execProcessList({ platform: 'win32', exec: fixed(ok(stdout)).exec })
            assert.strict.deepStrictEqual(r, [
                { pid: 0, ppid: 0, name: 'System Idle Process', startMs: null, memBytes: 8192, cpuMs: 0 },
                { pid: 4, ppid: 0, name: 'System', startMs: T0, memBytes: 139264, cpuMs: 39965109 },
                { pid: 300, ppid: 4, name: 'node.exe', startMs: T0 + 5, memBytes: 4096, cpuMs: 2500 },
                { pid: 512, ppid: 300, name: '中文 程式.exe', startMs: T0 + 10, memBytes: 1, cpuMs: 1 },
                { pid: 520, ppid: 4, name: '', startMs: T0, memBytes: 0, cpuMs: 0 },
            ])
        })

        it(`should accept both api and cim output and LF line ends`, async function() {
            for (let via of ['api', 'cim']) {
                let ev = []
                let r = await execProcessList({ platform: 'win32', exec: fixed(ok(winOut([winRow(8, 4, FT(T0), 2, 30000, 'a.exe')], { via, eol: '\n' }))).exec, onTrace: (e) => ev.push(e) })
                assert.strict.strictEqual(r.length, 1)
                assert.strict.strictEqual(ev.find((e) => e.type === 'result').via, via)
            }
        })

        it(`should call PowerShell under SystemRoot with the script as -EncodedCommand and pass timeout and maxBuffer`, async function() {
            let f = fixed(ok(winOut([winRow(8, 4, '0', 1, 1, 'a.exe')])))
            await execProcessList({ platform: 'win32', exec: f.exec, timeout: '1234.5' })
            let [c] = f.calls
            assert.match(c.prog, /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/)
            assert.strict.deepStrictEqual(c.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand'])
            assert.strict.strictEqual(Buffer.from(c.args[3], 'base64').toString('utf16le'), kit.PS_SCRIPT)
            assert.strict.deepStrictEqual(c.o, { src: 'powershell', timeout: 1235, maxBuffer: 64 * 1024 * 1024 })
        })

        it(`should not read or emit command lines`, function() {
            assert.doesNotMatch(kit.PS_SCRIPT, /CommandLine/i)
            //CIM查詢只取所需屬性(不指定-Property時WMI回傳含CommandLine之完整物件)
            assert.match(kit.PS_SCRIPT, /Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,CreationDate,WorkingSetSize,KernelModeTime,UserModeTime,Name \|/)
        })

        it(`should reject incomplete or unparseable output instead of returning a partial list`, async function() {
            let row = winRow(8, 4, FT(T0), 2, 3, 'a.exe')
            let bad = [
                ['no begin', winOut([row], { begin: false })],
                ['no end', winOut([row], { end: false })],
                ['count mismatch', winOut([row], { n: 2 })],
                ['no rows', winOut([])],
                ['bad row', winOut([row, '9 x 1 1 1 97'])],
                ['bad via', winOut([row], { via: 'other' })],
                ['empty', ''],
            ]
            for (let [label, stdout] of bad) {
                let got = await rejectsMsg({ platform: 'win32', exec: fixed(ok(stdout)).exec }, /^process list query failed: powershell unparseable output$/)
                assert.ok(got, label)
            }
        })

    })

    describe(`ps輸出之解析(注入)`, function() {

        it(`should parse real procps output with the UTC lstart and run ps with a fixed locale and time zone`, async function() {
            let f = fixed(ok(PS_REAL))
            let r = await execProcessList({ platform: 'linux', exec: f.exec })
            //lstart以TZ=UTC0取得, 一律按UTC解析(與本機時區無關)
            assert.strict.deepStrictEqual(r, [
                { pid: 1, ppid: 0, name: 'sh', startMs: Date.UTC(2026, 11, 4, 14, 25, 7), memBytes: 1868 * 1024, cpuMs: 0 },
                { pid: 7, ppid: 1, name: 'sh', startMs: Date.UTC(2026, 11, 4, 14, 25, 7), memBytes: 1816 * 1024, cpuMs: 0 },
                { pid: 8, ppid: 7, name: 'sleep', startMs: Date.UTC(2026, 11, 4, 14, 25, 7), memBytes: 1524 * 1024, cpuMs: 0 },
                { pid: 10, ppid: 7, name: 'ps', startMs: Date.UTC(2026, 11, 4, 14, 25, 8), memBytes: 3952 * 1024, cpuMs: 0 },
            ])
            assert.strict.strictEqual(f.calls[0].prog, 'env')
            assert.strict.deepStrictEqual(f.calls[0].args, ['LC_ALL=C.UTF-8', 'TZ=UTC0', 'ps', '-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'rss=', '-o', 'time=', '-o', 'lstart=', '-o', 'comm='])
            assert.strict.strictEqual(f.calls[0].o.src, 'ps')
        })

        it(`should convert the time column (hh:mm:ss, days, macOS m:ss.cc) and take the file name of a full-path comm`, async function() {
            let L = (t, comm) => `  5     1   100 ${t} Mon Jan  5 01:02:03 2026 ${comm}`
            let cases = [
                ['00:00:01', 1000],
                ['01:02:03', 3723000],
                ['1-02:03:04', 93784000],
                ['0:00.01', 10],
                ['75:05.67', 4505670],
            ]
            for (let [t, ms] of cases) {
                let r = await execProcessList({ platform: 'darwin', exec: fixed(ok(L(t, 'x'))).exec })
                assert.strict.strictEqual(r[0].cpuMs, ms, t)
            }
            let names = []
            for (let comm of ['/usr/local/bin/node', 'kworker/0:1', 'Google Chrome Helper', 'name <defunct>']) {
                let r = await execProcessList({ platform: 'darwin', exec: fixed(ok(L('0:01', comm))).exec })
                names.push(r[0].name)
            }
            assert.strict.deepStrictEqual(names, ['node', 'kworker/0:1', 'Google Chrome Helper', 'name <defunct>'])
        })

        it(`should name a Linux process whose comm is exactly 'MainThread' after its executable file, and read nothing for the others`, function() {
            //規格: execProcessList之JSDoc「Linux之comm…node 24起一律為'MainThread'，故該名稱者改取執行檔之檔名(如'node'；讀不到者，如他人之行程，仍為'MainThread'…)」
            let exes = { 11: '/usr/local/bin/node', 12: '/opt/a b/node (deleted)', 13: 'node', 14: '/', 15: '' }
            let reads = []
            let readLink = (fp) => {
                reads.push(fp)
                let pid = /^\/proc\/(\d+)\/exe$/.exec(fp)[1]
                if (exes[pid] === undefined) {
                    throw new Error('EACCES')
                }
                return exes[pid]
            }
            let mk = () => [[1, 'sh'], [11, 'MainThread'], [12, 'MainThread'], [13, 'MainThread'], [14, 'MainThread'], [15, 'MainThread'], [16, 'MainThread'], [17, 'mainthread'], [18, 'MainThread2'], [19, '']].map(([pid, name]) => ({ pid, ppid: 0, name }))
            let rows = mk()
            let r = kit.mainThreadNames(rows, readLink)
            assert.strict.strictEqual(r === rows, true)
            assert.strict.deepStrictEqual(r.map((p) => [p.pid, p.ppid, p.name]), [[1, 0, 'sh'], [11, 0, 'node'], [12, 0, 'node'], [13, 0, 'node'], [14, 0, 'MainThread'], [15, 0, 'MainThread'], [16, 0, 'MainThread'], [17, 0, 'mainthread'], [18, 0, 'MainThread2'], [19, 0, '']])
            assert.strict.deepStrictEqual(reads, [11, 12, 13, 14, 15, 16].map((v) => `/proc/${v}/exe`))
        })

        it(`should leave 'MainThread' as given by opt.exec, whose pids need not be processes of this machine`, async function() {
            let L = `  ${process.pid}     1   100 00:00:01 Mon Jan  5 01:02:03 2026 MainThread`
            for (let useSync of [false, true]) {
                let r = await execProcessList({ platform: 'linux', useSync, exec: useSync ? () => ok(L) : fixed(ok(L)).exec })
                assert.strict.deepStrictEqual(r.map((p) => [p.pid, p.name]), [[process.pid, 'MainThread']])
            }
        })

        it(`should keep a row whose comm is empty and decode a Buffer stdout as utf8`, async function() {
            let r = await execProcessList({ platform: 'linux', exec: fixed(ok(Buffer.from('  9     1   100 0:01 Mon Jan  5 01:02:03 2026\n 10 1 1 0:01 Mon Jan  5 01:02:03 2026 程式\n', 'utf8'))).exec })
            assert.strict.deepStrictEqual(r.map((p) => p.name), ['', '程式'])
        })

        it(`should reject a bad line, a localized start time or empty output`, async function() {
            for (let stdout of [
                `${PS_REAL}garbage\n`,
                '  5     1   100 00:00:01 金 12月  4 14:25:07 2026 sh\n',
                '',
                '\n\n',
            ]) {
                await rejectsMsg({ platform: 'linux', exec: fixed(ok(stdout)).exec }, /^process list query failed: ps unparseable output$/)
            }
        })

    })

    describe(`失敗通道`, function() {

        let src = { platform: 'win32' }

        it(`should reject non-zero exit codes, timeouts, spawn errors and bad exec results`, async function() {
            let eTimeout = Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' })
            let eSpawn = Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT', errno: -4058 })
            let cases = [
                [{ status: 1, stdout: 'WSEMI-PROCLIST-ERR\r\n', error: null }, /^process list query failed: powershell code\[1\]$/],
                [{ status: null, stdout: '', error: eTimeout }, /^process list query failed: powershell timeout\[30000ms\]$/],
                [{ status: null, stdout: '', error: eSpawn }, /^process list query failed: powershell error\[ENOENT\]: spawn x ENOENT$/],
                [null, /^process list query failed: powershell exec failed: result is not an object$/],
                [{ status: 0, stdout: 5, error: null }, /^process list query failed: powershell exec failed: stdout is not a string$/],
                [{ status: null, stdout: '', error: null }, /^process list query failed: powershell code\[null\]$/],
            ]
            for (let [res, re] of cases) {
                await rejectsMsg({ ...src, exec: fixed(res).exec }, re)
            }
        })

        it(`should reject a throwing or rejecting exec`, async function() {
            await rejectsMsg({
                ...src,
                exec: () => {
                    throw new Error('boom')
                }
            }, /^process list query failed: powershell exec failed: boom$/)
            await rejectsMsg({ ...src, exec: () => Promise.reject('plain text') }, /^process list query failed: powershell exec failed: plain text$/)
        })

        it(`should accept an exec that resolves later`, async function() {
            let r = await execProcessList({ platform: 'win32', exec: () => Promise.resolve(ok(winOut([winRow(8, 4, '0', 1, 1, 'a.exe')]))) })
            assert.strict.strictEqual(r.length, 1)
        })

        it(`should report run, result and settle events`, async function() {
            let ev = []
            await execProcessList({ platform: 'win32', timeout: 5000, exec: fixed(ok(winOut([winRow(8, 4, '0', 1, 1, 'a.exe')]))).exec, onTrace: (e) => ev.push(e) })
            assert.strict.deepStrictEqual(ev, [
                { type: 'run', src: 'powershell', timeout: 5000 },
                { type: 'result', src: 'powershell', ok: true, reason: 'ok', code: 0, errorCode: null, via: 'api', count: 1 },
                { type: 'settle', ok: true, reason: 'ok', src: 'powershell', count: 1, msg: '' },
            ])
            ev = []
            await execProcessList({ platform: 'linux', exec: fixed({ status: 2, stdout: '', error: null }).exec, onTrace: (e) => ev.push(e) }).catch(() => {})
            assert.strict.deepStrictEqual(ev.slice(1), [
                { type: 'result', src: 'ps', ok: false, reason: 'code', code: 2, errorCode: null, via: '', count: null },
                { type: 'settle', ok: false, reason: 'code', src: 'ps', count: null, msg: 'process list query failed: ps code[2]' },
            ])
        })

    })

    describe(`opt`, function() {

        it(`should default the timeout to 30000 and warn for invalid values with debug`, function() {
            getOptReader.resetWarned()
            let def = (prog) => prog
            for (let v of [0, -1, NaN, Infinity, 2147483648, 'x', {}]) {
                assert.strict.strictEqual(kit.readInput('execProcessList', { timeout: v }, def).timeout, 30000)
            }
            let msgs = []
            let r = kit.readInput('execProcessList', { timeout: -1, platform: '', exec: 5, onTrace: 'x', debug: true, funLog: (m) => msgs.push(m) }, def)
            assert.strict.strictEqual(r.timeout, 30000)
            assert.strict.strictEqual(r.platform, process.platform)
            assert.strict.strictEqual(r.exec, def)
            assert.strict.strictEqual(r.trace, null)
            assert.strict.deepStrictEqual(msgs.map((m) => m.split(': must')[0]), [
                '[wsemi execProcessList] invalid opt.timeout',
                '[wsemi execProcessList] invalid opt.platform',
                '[wsemi execProcessList] invalid opt.exec',
                '[wsemi execProcessList] invalid opt.onTrace',
            ])
        })

        it(`should treat a non-plain or unreadable opt as not given`, function() {
            let p = Proxy.revocable({}, {})
            p.revoke()
            for (let opt of [null, 5, 'x', [], p.proxy, new Map()]) {
                let r = kit.readInput('execProcessList', opt, 'DEF')
                assert.strict.deepStrictEqual(r, { timeout: 30000, platform: process.platform, exec: 'DEF', trace: null })
            }
        })

    })

    describe(`本機實跑(只讀程序清單; 只對本測試所起之子行程送訊號)`, function() {

        it(`should list this process and a child of this test with matching ppid, name and start time`, async function() {
            needProgs(this, ['ps'])
            this.timeout(180000)
            let t0 = Date.now()
            let child = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, stdio: 'ignore' })
            await new Promise((resolve, reject) => {
                child.once('spawn', resolve)
                child.once('error', reject)
            })
            let t1 = Date.now()
            let ev = []
            let list
            try {
                list = await execProcessList({ onTrace: (e) => ev.push(e) })
            }
            finally {
                child.kill()
                await new Promise((resolve) => (child.exitCode !== null || child.signalCode !== null ? resolve() : child.once('exit', resolve)))
            }
            let me = list.find((p) => p.pid === process.pid)
            let c = list.find((p) => p.pid === child.pid)
            let base = path.basename(process.execPath).toLowerCase()
            assert.strict.strictEqual(me.ppid, process.ppid)
            assert.strict.strictEqual(me.name.toLowerCase(), base)
            //記憶體與CPU時間之欄位對應: 與本行程自己量得者同量級(常駐記憶體4倍內; 累計CPU時間不超過其後之自身量測)
            let rss = process.memoryUsage().rss
            let u = process.cpuUsage()
            assert.ok(me.memBytes > rss / 4 && me.memBytes < rss * 4, `memBytes ${me.memBytes} rss ${rss}`)
            //ps之time欄只到秒(非Windows可為0)
            assert.ok((process.platform === 'win32' ? me.cpuMs > 0 : me.cpuMs >= 0) && me.cpuMs <= (u.user + u.system) / 1000 + 1000, `cpuMs ${me.cpuMs} usage ${(u.user + u.system) / 1000}`)
            assert.strict.strictEqual(c.ppid, process.pid)
            assert.strict.strictEqual(c.name.toLowerCase(), base)
            //起始時間落在本測試起子行程之前後; 下界放寬2秒: Linux之procps由開機時刻(取整秒)加起始刻數再取整秒, 兩次捨去最多早近2秒(2026-12-21於Ubuntu 24.04實測早671至1634毫秒)
            assert.ok(c.startMs >= t0 - 2000 && c.startMs <= t1 + 1000, `startMs ${c.startMs} not in ${t0}..${t1}`)
            assert.ok(list.every((p, i) => i === 0 || p.pid >= list[i - 1].pid))
            if (process.platform === 'win32' && process.arch === 'x64') {
                assert.strict.strictEqual(ev.find((e) => e.type === 'result').via, 'api') //正常之64位元Windows走作業系統API, 非退回CIM
            }
        })

        it(`should give the same identity fields through the CIM fallback as through the API (Windows)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            this.timeout(380000) //依序3個子行程, 各120000, 加20000(R-TEST-PERF-01規則6)
            let anchor = 'if ([IntPtr]::Size -ne 8) { throw \'bitness\' }'
            let forced = kit.PS_SCRIPT.replace(anchor, 'throw \'forced\'')
            assert.notStrictEqual(forced, kit.PS_SCRIPT)
            let run = (script) => {
                let cmd = kit.buildCmd('win32')
                let args = [...cmd.args.slice(0, 3), Buffer.from(script, 'utf16le').toString('base64')]
                let r = cp.spawnSync(cmd.prog, args, { windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 })
                return kit.classify('powershell', { status: r.status, stdout: r.stdout, error: r.error }, 120000)
            }
            let cim = run(forced)
            assert.strict.strictEqual(cim.ok, true, cim.detail)
            assert.strict.strictEqual(cim.via, 'cim')
            let api = run(kit.PS_SCRIPT)
            assert.strict.strictEqual(api.ok, true, api.detail)
            if (process.arch === 'x64') {
                assert.strict.strictEqual(api.via, 'api') //否則本案比的是兩次CIM
            }
            //受限語言模式(腳本首行切換): API路徑不可用而退回CIM
            let clm = run(`$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n${kit.PS_SCRIPT}`)
            assert.strict.strictEqual(clm.ok, true, clm.detail)
            assert.strict.strictEqual(clm.via, 'cim')
            assert.ok(clm.rows.some((v) => v.pid === process.pid && v.name.toLowerCase() === path.basename(process.execPath).toLowerCase()))
            let pick = (rows, pid) => {
                let p = rows.find((v) => v.pid === pid)
                return p && { ppid: p.ppid, name: p.name, startMs: p.startMs }
            }
            assert.ok(pick(cim.rows, process.pid))
            assert.strict.deepStrictEqual(pick(api.rows, process.pid), pick(cim.rows, process.pid))
            //兩路徑之記憶體與CPU時間同量級(先後兩次查詢, CPU只增)
            let a = api.rows.find((v) => v.pid === process.pid)
            let b = cim.rows.find((v) => v.pid === process.pid)
            assert.ok(a.memBytes > b.memBytes / 4 && a.memBytes < b.memBytes * 4, `memBytes api ${a.memBytes} cim ${b.memBytes}`)
            assert.ok(a.cpuMs >= b.cpuMs && a.cpuMs <= b.cpuMs + 30000, `cpuMs api ${a.cpuMs} cim ${b.cpuMs}`)
        })

        it(`should fall back to CIM in 32-bit PowerShell (Windows 64-bit)`, async function() {
            let ps32 = `${process.env.SystemRoot}\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe`
            if (process.platform !== 'win32' || !fs.existsSync(ps32)) {
                this.skip()
            }
            this.timeout(180000)
            let cmd = kit.buildCmd('win32')
            let r = cp.spawnSync(ps32, cmd.args, { windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 })
            let p = kit.classify('powershell', { status: r.status, stdout: r.stdout, error: r.error }, 120000)
            assert.strict.strictEqual(p.ok, true, p.detail)
            assert.strict.strictEqual(p.via, 'cim')
            assert.ok(p.rows.some((v) => v.pid === process.pid))
        })

    })

})
