import assert from 'assert'
import cp from 'child_process'
import path from 'path'
import { pathToFileURL } from 'url'
import execProcessKillPidSync from '../src/execProcessKillPidSync.mjs'


//execKillSpawnOpts.test.mjs: execProcessKillPid／Sync 起taskkill之spawn選項與getOptReader之警告tag(R-EXEC-ABSPATH-01、R-EXEC-OWNOPT-01; mutcheck存活者之補案)
//  規格:
//    Windows以spawnSync起taskkill之選項恆為 { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'], timeout, killSignal: 'SIGKILL', maxBuffer: 1 MiB }
//      shell須明給false(不依spawn之預設: 呼叫端或被汙染之Object.prototype可使繼承值為true而經cmd解析指令字串), stdio不開stdin與stdout, 逾時以SIGKILL結束, stderr上限1 MiB
//    opt之警告以函數名為tag: '[wsemi execProcessKillPid] invalid opt.timeout: …'、funLog收到之fn為'wsemi execProcessKillPid'(Sync同, 函數名為'wsemi execProcessKillPidSync')
//  async版(taskkillTree)之spawn選項由test/execProcessKillPid681.test.mjs之攔截替身鎖定(shell、stdio皆為嚴格相等)


let srcDir = path.resolve(import.meta.dirname, '..', 'src')

//callWithBadTimeout, 於子行程(警告去重表為行程內, 免與本行程他案互相影響)呼叫函數: opt.timeout為無效值(debug與funLog收集), pid為無效值(不殺任何程序)
let callWithBadTimeout = (fileName, isAsync) => {
    let href = pathToFileURL(path.join(srcDir, fileName)).href
    let code = [
        `let m = (await import(${JSON.stringify(href)})).default`,
        `let calls = []`,
        `let opt = { timeout: 'x', debug: true, funLog: (msg, info) => calls.push([msg, info]) }`,
        isAsync ? `let r = await m('bad', opt).then(() => 'resolved', () => 'rejected')` : `let r = m('bad', opt)`,
        `console.log(JSON.stringify({ r, calls }))`,
    ].join('\n')
    let res = cp.spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    assert.strict.deepStrictEqual(res.status, 0, String(res.stderr).slice(0, 300))
    let lines = String(res.stdout).trim().split(/\r?\n/)
    return JSON.parse(lines[lines.length - 1])
}


describe(`execKillSpawnOpts(execProcessKillPid／Sync之spawn選項與警告tag)`, function() {

    it(`should start taskkill with spawnSync options { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'], timeout, killSignal: 'SIGKILL', maxBuffer: 1 MiB } (win32 path)`, function() {
        let orig = cp.spawnSync
        let plat = Object.getOwnPropertyDescriptor(process, 'platform')
        let seen = []
        cp.spawnSync = (prog, args, o) => {
            seen.push({ args, o })
            return { status: 0, stderr: Buffer.from(''), stdout: Buffer.from('') }
        }
        try {
            Object.defineProperty(process, 'platform', { ...plat, value: 'win32' })
            let r1 = execProcessKillPidSync(2147483646)
            let r2 = execProcessKillPidSync(2147483646, { timeout: 7777 })
            assert.strict.deepStrictEqual([r1, r2], [true, true])
        }
        finally {
            Object.defineProperty(process, 'platform', plat)
            cp.spawnSync = orig
        }
        assert.strict.deepStrictEqual(seen.length, 2)
        assert.strict.deepStrictEqual(seen[0].args, ['/pid', '2147483646', '/T', '/F'])
        //預設逾時10000 ms, opt.timeout給定時用之
        assert.strict.deepStrictEqual(seen[0].o, { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'], timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 })
        assert.strict.deepStrictEqual(seen[1].o, { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'], timeout: 7777, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 })
    })

    it(`should warn with the function name as tag for an invalid opt.timeout (execProcessKillPid)`, function() {
        let { r, calls } = callWithBadTimeout('execProcessKillPid.mjs', true)
        assert.strict.deepStrictEqual(r, 'rejected') //pid無效, 未殺任何程序
        assert.strict.deepStrictEqual(calls.length, 1, JSON.stringify(calls))
        assert.strict.deepStrictEqual(calls[0][0].startsWith('[wsemi execProcessKillPid] invalid opt.timeout: '), true, calls[0][0])
        assert.strict.deepStrictEqual(calls[0][1], { fn: 'wsemi execProcessKillPid', reason: 'invalid', key: 'timeout' })
    })

    it(`should warn with the function name as tag for an invalid opt.timeout (execProcessKillPidSync)`, function() {
        let { r, calls } = callWithBadTimeout('execProcessKillPidSync.mjs', false)
        assert.strict.deepStrictEqual(r, false) //pid無效, 未殺任何程序
        assert.strict.deepStrictEqual(calls.length, 1, JSON.stringify(calls))
        assert.strict.deepStrictEqual(calls[0][0].startsWith('[wsemi execProcessKillPidSync] invalid opt.timeout: '), true, calls[0][0])
        assert.strict.deepStrictEqual(calls[0][1], { fn: 'wsemi execProcessKillPidSync', reason: 'invalid', key: 'timeout' })
    })

})
