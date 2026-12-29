//execStreamErrRunner.mjs: 子行程管線(stdout、stderr)發出error時, 執行外部程序各函數之結果; 由test/execStreamErr.test.mjs以runChildCase呼叫
//  於獨立子行程執行: 修前無人監聽該error而成未捕捉例外, 會拉倒執行者
//  用法: node execStreamErrRunner.mjs <案名>, 案名為「<函數>[:<模式>]@<情形>」, 情形為cwd長度數字, 或'midOut'、'midErr'(執行中之讀取失敗, 以注入之spawn重現)
import fs from 'fs'
import path from 'path'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'


let [target, kase] = process.argv[2].split('@')
let [fn, mode] = target.split(':')
let uncaught = []
let traces = []
process.on('uncaughtException', (err) => {
    uncaught.push(`${err.code}|${err.message}`)
})


//mkLen, 建立絕對路徑恰為n字元之資料夾(各段不逾100字元)
let fdt = path.resolve('./test/_tmp', `execStreamErr-${process.pid}`)
let mkLen = (n) => {
    let d = fdt
    while (n - d.length > 101) {
        d = path.join(d, 'd'.repeat(99))
    }
    let rest = n - d.length - 1
    if (rest > 0) {
        d = path.join(d, 'e'.repeat(rest))
    }
    fs.mkdirSync(d, { recursive: true })
    return d
}


//執行中之讀取失敗: 真的起子行程(持續輸出而不自行結束), 收到首個chunk後於指定管線發出error
let pidChild = null
if (kase === 'midOut' || kase === 'midErr') {
    let ori = { spawn: cp.spawn, exec: cp.exec, execFile: cp.execFile }
    let wrap = (f) => (...args) => {
        let p = f(...args)
        pidChild = p.pid
        p.stdout.once('data', () => {
            setImmediate(() => {
                let err = Object.assign(new Error('read ECONNRESET'), { errno: -4077, code: 'ECONNRESET', syscall: 'read' })
                p[kase === 'midOut' ? 'stdout' : 'stderr'].emit('error', err)
            })
        })
        return p
    }
    //只包裝第一次(被測函數起之子行程), 其後結束行程樹所起之taskkill等照常
    for (let k of Object.keys(ori)) {
        cp[k] = (...args) => {
            for (let k2 of Object.keys(ori)) {
                cp[k2] = ori[k2]
            }
            syncBuiltinESMExports()
            return wrap(ori[k])(...args)
        }
    }
    syncBuiltinESMExports()
}


let isAlive = (pid) => {
    try {
        process.kill(pid, 0)
        return true
    }
    catch (err) {
        return false
    }
}


let run = async () => {
    let f = (await import(`../../src/${fn}.mjs`)).default
    let isMid = kase === 'midOut' || kase === 'midErr'
    let cwd = isMid ? fdt : mkLen(Number(kase))
    fs.mkdirSync(fdt, { recursive: true })
    let code = isMid ? 'setInterval(function () { process.stdout.write(String(1)) }, 50)' : 'process.stdout.write(process.cwd().length.toString())'
    let onTrace = (ev) => traces.push(ev.type === 'settle' ? `settle:${ev.reason}` : ev.type)
    let r = null
    if (fn === 'execProcess') {
        r = await f(process.execPath, ['-e', code], { cwd, mode, onTrace }).then((v) => ({ ok: v }), (e) => ({ err: e }))
    }
    else if (fn === 'execCli') {
        let v = await f(process.execPath, ['-e', code], { cwd, onTrace })
        r = { ok: v.ok, stdout: isMid ? '' : v.stdout, error: v.error.replace(process.execPath, '<node>'), failReason: v.failReason, errorCode: v.errorCode, attempts: v.attempts }
    }
    else {
        r = await new Promise((resolve) => {
            f(process.execPath, ['-e', code], { cwd, onExit: (v) => resolve({ code: v.code, error: v.error.replace(process.execPath, '<node>') }) })
        })
    }

    //無法啟動者另發之error晚於結果; 執行中之讀取失敗者, 子行程須被結束
    let killed = null
    if (isMid) {
        let t0 = Date.now()
        while (isAlive(pidChild) && Date.now() - t0 < 10000) {
            await new Promise((resolve) => setTimeout(resolve, 50))
        }
        killed = !isAlive(pidChild)
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
    return { r, uncaught, settles: traces.filter((v) => v.startsWith('settle')), killed }
}


run()
    .then((r) => {
        process.stdout.write(`@@R@@${JSON.stringify(r)}\n`)
    })
    .catch((err) => {
        process.stdout.write(`@@R@@${JSON.stringify({ runnerError: String(err && err.stack) })}\n`)
    })
    .finally(() => {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })
