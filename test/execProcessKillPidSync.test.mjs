import assert from 'assert'
import cp from 'child_process'
import { fileURLToPath } from 'url'
import execProcessKillPidSync from '../src/execProcessKillPidSync.mjs'
import { gpidOf, isAlive, waitGone, killPid } from './tools/execCliTraceKit.mjs'


let win32 = process.platform === 'win32'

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


describe(`execProcessKillPidSync (排程第895項B5)`, function() {

    it(`should kill the process tree synchronously and return true`, async function() {
        let { c, gpid } = await spawnTree()
        try {
            let events = []
            let r = execProcessKillPidSync(c.pid, { onTrace: (e) => events.push([e.type, e.pid]) })
            assert.strict.deepStrictEqual(r, true)
            assert.strict.deepStrictEqual(events, [['start', c.pid], ['done', c.pid]])
            assert.strict.deepStrictEqual([await waitGone(c.pid), await waitGone(gpid)], [true, true])
        }
        finally {
            await killPid(gpid)
        }
    })

    it(`should return false (or the detail) when the process does not exist`, function() {
        assert.strict.deepStrictEqual(execProcessKillPidSync(2147483646), !win32) //不存在之pid: Windows之taskkill報失敗, 其他平台視為已不存在而成功(同下方明細之ok)
        let d = execProcessKillPidSync('2147483646', { returnDetail: true })
        assert.strict.deepStrictEqual([d.ok, d.pid, d.notFound, d.timedOut], [!win32, 2147483646, true, false])
        if (win32) {
            assert.strict.deepStrictEqual(d.code, 128)
            assert.strict.ok(d.msg.startsWith('pid[2147483646] kill failed: Command failed: taskkill /pid 2147483646 /T /F'), d.msg)
        }
        for (let v of ['true', 1]) {
            assert.strict.deepStrictEqual(execProcessKillPidSync(2147483646, { returnDetail: v }), !win32)
        }
    })

    it(`should reject an invalid pid without running anything`, function() {
        let orig = cp.spawnSync
        let n = 0
        cp.spawnSync = () => {
            n++
            return { status: 0 }
        }
        try {
            let events = []
            for (let pid of [0, -1, 1.5, '0x10', '', null, undefined, true, [1], {}, NaN, Infinity, 2147483648]) {
                assert.strict.deepStrictEqual(execProcessKillPidSync(pid, { returnDetail: true, onTrace: (e) => events.push([e.type, e.msg]) }), false, String(pid))
            }
            assert.strict.deepStrictEqual(n, 0)
            assert.strict.deepStrictEqual(events[0], ['fail', 'invalid pid: must be an integer from 1 to 2147483647'])
        }
        finally {
            cp.spawnSync = orig
        }
    })

    it(`should pass the default or given timeout to the killer and report timedOut`, function() {
        let orig = cp.spawnSync
        let seen = []
        cp.spawnSync = (prog, args, o) => {
            seen.push([o.timeout, o.windowsHide, o.shell])
            return orig(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { ...o, timeout: 300 })
        }
        try {
            let d = execProcessKillPidSync(2147483646, { returnDetail: true })
            assert.strict.deepStrictEqual([d.ok, d.timedOut, d.code], [false, true, null])
            assert.strict.ok(d.msg.includes('killer command timed out'), d.msg)
            execProcessKillPidSync(2147483646, { timeout: '1234' })
            execProcessKillPidSync(2147483646, { timeout: -1 })
            assert.strict.deepStrictEqual(seen, [[10000, true, false], [1234, true, false], [10000, true, false]])
        }
        finally {
            cp.spawnSync = orig
        }
    })

    //逾時之觀察事件(R-TRACE-01, 排程第895項續之同類核對): start後fail, 訊息為逾時
    it(`should notify start then fail through onTrace when opt.timeout elapses`, function() {
        let orig = cp.spawnSync
        cp.spawnSync = (prog, args, o) => orig(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { ...o, timeout: 200 })
        let events = []
        try {
            execProcessKillPidSync(2147483646, { onTrace: (e) => events.push(e) })
        }
        finally {
            cp.spawnSync = orig
        }
        assert.strict.deepStrictEqual(events.map((e) => e.type), ['start', 'fail'])
        assert.strict.ok(events[1].msg.includes('killer command timed out'), events[1].msg)
    })

    it(`should work inside a process exit handler`, async function() {
        let fp = fileURLToPath(new URL('../src/execProcessKillPidSync.mjs', import.meta.url))
        let code = [
            `import cp from 'child_process'`,
            `import { pathToFileURL } from 'url'`,
            `let { default: kill } = await import(pathToFileURL(${JSON.stringify(fp)}).href)`,
            `let g = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore', windowsHide: true })`,
            `g.unref()`,
            `process.stdout.write('gpid:' + g.pid + '\\n')`,
            `process.on('exit', () => { process.stdout.write('ok:' + kill(g.pid) + '\\n') })`,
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

})


describe(`execProcessKillPidSync逾時之終止訊號 (排程第895項外審)`, function() {

    //spawnSync逾時後仍等子指令退出: 忽略SIGTERM之子指令須以SIGKILL終止, 否則本函數不返回
    it(`should end the killer command with SIGKILL on timeout (win32 and posix paths)`, function() {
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
                execProcessKillPidSync(2147483646)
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
