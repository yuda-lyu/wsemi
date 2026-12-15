//execSignalRunner.mjs: R-EXEC-REASON-01之failReason為'signal'之子行程執行器(約定同runChildCase: node <runner> <caseName> [exitMode], 結果一行'@@R@@'JSON)
//  為何需要: Windows下node之close事件之signal恆為null(結束子行程只回離開碼), 真實子行程產生不了'被訊號終止'之結果; 本執行器於子行程內把child_process.spawn換成假行程(只發出exit、close事件與空輸出),
//            使execCli走到「close(code=null, signal='SIGTERM')」之分支; 換入以module.syncBuiltinESMExports使execCli之具名匯入同步生效, 只在本子行程內, 不動mocha行程
//  環境變數: WSEMI_FAILREASON_SRC(被測src資料夾, 未給為本庫之src; 先紅後綠時指向修前鏡像)
import path from 'path'
import cp from 'child_process'
import { EventEmitter } from 'events'
import { PassThrough, Writable } from 'stream'
import { syncBuiltinESMExports } from 'module'
import { fileURLToPath, pathToFileURL } from 'url'


let here = path.dirname(fileURLToPath(import.meta.url))
let srcDir = process.env.WSEMI_FAILREASON_SRC ? path.resolve(process.env.WSEMI_FAILREASON_SRC) : path.resolve(here, '../../src')
let imp = async (name) => (await import(pathToFileURL(path.join(srcDir, name)).href)).default

let spawned = [] //假spawn之呼叫紀錄(證明換入確實生效)


//fakeSpawn, 回傳假子行程: 無輸出, 立即以(code, signal)結束(先exit後close)
function fakeSpawnOf(code, signal) {
    return (file, args, opt) => {
        spawned.push(file)
        let p = new EventEmitter()
        p.pid = 424242
        p.stdout = new PassThrough()
        p.stderr = new PassThrough()
        p.stdin = new Writable({
            write(chunk, enc, cb) {
                cb()
            },
        })
        setImmediate(() => {
            p.stdout.end()
            p.stderr.end()
            p.emit('exit', code, signal)
            p.emit('close', code, signal)
        })
        return p
    }
}


//runWith, 以假行程(code, signal)結束執行execCli一次, 回傳結果與settle事件
async function runWith(code, signal, opt = {}) {
    let realSpawn = cp.spawn
    cp.spawn = fakeSpawnOf(code, signal)
    syncBuiltinESMExports()
    try {
        let execCli = await imp('execCli.mjs')
        let events = []
        let r = await execCli(process.execPath, ['-e', '1'], { ...opt, onTrace: (e) => events.push(e) })
        let settle = events.find((e) => e.type === 'settle') || null
        let done = events.filter((e) => e.type === 'done').at(-1) || null
        return { r: { ...r, durationMs: undefined, pid: undefined }, settle, done, spawnedCount: spawned.length, attempts: events.filter((e) => e.type === 'attempt').length }
    }
    finally {
        cp.spawn = realSpawn
        syncBuiltinESMExports()
    }
}


let cases = {

    //signal: 被訊號終止(close之code為null、signal為'SIGTERM'): failReason為'signal', 而settle事件之reason維持'exit'並帶signal(事件不變)
    async signal() {
        return await runWith(null, 'SIGTERM')
    },

    //signalNoRetry: 同上並給maxRetries: 被訊號終止屬可重試之失敗(同非零離開碼), 假行程每次皆被訊號終止, 共嘗試maxRetries+1次
    async signalRetry() {
        return await runWith(null, 'SIGKILL', { maxRetries: 2, retryDelayMs: 1 })
    },

    //exit: 對照, 非零離開碼且無訊號: failReason為'exit'(證明假行程之換入能區分兩者)
    async exit() {
        return await runWith(3, null)
    },

    //ok: 對照, 離開碼0: 成功, 無failReason
    async ok() {
        return await runWith(0, null)
    },

    //errorAfterTimeout: 逾時殺樹後(3000ms備援計時器已建立)子行程才發出'error'事件(外審F9之error路徑): 落定時須清除該備援計時器;
    //  假行程無pid(execProcessKillPid收到無效pid, 不殺任何程序), 不會自行結束; 只計execCli.mjs所建之3000ms計時器(以建立處之堆疊辨識)
    async errorAfterTimeout() {
        let realSpawn = cp.spawn
        let proc = null
        cp.spawn = (file, args, opt) => {
            spawned.push(file)
            proc = new EventEmitter()
            proc.pid = undefined
            proc.stdout = new PassThrough()
            proc.stderr = new PassThrough()
            proc.stdin = new Writable({
                write(chunk, enc, cb) {
                    cb()
                },
            })
            return proc
        }
        syncBuiltinESMExports()
        let made = []
        let cleared = new Set()
        let st = globalThis.setTimeout
        let ct = globalThis.clearTimeout
        globalThis.setTimeout = function(fn, ms, ...a) {
            let h = st(fn, ms, ...a)
            if (ms === 3000 && /execCli\.mjs/.test(new Error().stack)) {
                made.push(h)
            }
            return h
        }
        globalThis.clearTimeout = function(h) {
            cleared.add(h)
            return ct(h)
        }
        try {
            let execCli = await imp('execCli.mjs')
            let events = []
            let r = await execCli(process.execPath, ['-e', '1'], {
                timeoutMs: 100,
                onTrace: (e) => {
                    events.push(e)
                    if (e.type === 'kill') {
                        setImmediate(() => proc.emit('error', Object.assign(new Error('boom'), { code: 'EPERM' })))
                    }
                },
            })
            return {
                r: { ok: r.ok, failReason: r.failReason, errorCode: r.errorCode },
                made: made.length,
                allCleared: made.every((h) => cleared.has(h)),
                settle: events.filter((e) => e.type === 'settle').map((e) => e.reason),
            }
        }
        finally {
            globalThis.setTimeout = st
            globalThis.clearTimeout = ct
            cp.spawn = realSpawn
            syncBuiltinESMExports()
        }
    },

}


let name = process.argv[2]
let exitMode = process.argv[3]
if (typeof cases[name] !== 'function') {
    console.log('@@R@@' + JSON.stringify({ error: `unknown case: ${name}` }))
    process.exit(0)
}
let r = await cases[name]()
console.log('@@R@@' + JSON.stringify(r))
if (exitMode !== 'natural') {
    process.exit(0)
}
