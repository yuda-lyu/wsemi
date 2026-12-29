//ownOptRunner.mjs: R-EXEC-OWNOPT-01(dspec V4)之子行程執行器(約定同runChildCase: node <runner> <caseName> [exitMode], 結果一行'@@R@@'JSON; caseName為被測函數名)
//  規則: 各函數只讀opt之自有屬性(非一般物件視為未給), 不經原型鏈(被汙染之Object.prototype上之同名屬性不得洩入)
//  做法(兩種互補, 皆在本子行程內改Object.prototype, 不動mocha行程):
//    behaviors: 逐鍵汙染, 對每個鍵k各跑兩次同一情境: clean(原型未汙染)與dirty(Object.prototype[k]設為「若被讀取即改變結果」之毒值), 回傳兩者之摘要(結果+回調紀錄+警告紀錄), 規格為兩者逐位相同
//    spies: 偵測式, 對被測函數之全部opt鍵於Object.prototype設存取器(讀取時記錄讀取者之堆疊並回傳undefined, 不改變行為), 跑一次最小情境, 回傳被「非node內建」程式碼讀取之紀錄(規格為無)
//         用途: 毒值不可行之鍵(如timeout與node之spawn/exec選項同名, 毒值會被node自身讀取而改變結果)、與涵蓋「只在特定路徑才讀」之鍵; 讀取者判定為堆疊第2框(第1框為存取器本身), 位於node:內建者不算
//  工作目錄為夾具資料夾(由父行程以cwd傳入): 本執行器於其內寫出腳本與結果檔, 由父行程之測試於結束時刪除
//  環境變數: WSEMI_OWNOPT_SRC(被測src資料夾, 未給為本庫之src; 先紅後綠時指向修前鏡像)
//  只殺本行程自起之孫行程(以process.kill), 不用taskkill
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'


let here = path.dirname(fileURLToPath(import.meta.url))
let srcDir = process.env.WSEMI_OWNOPT_SRC ? path.resolve(process.env.WSEMI_OWNOPT_SRC) : path.resolve(here, '../../src')
let fx = process.cwd() //夾具資料夾

let imp = async (name) => (await import(pathToFileURL(path.join(srcDir, name)).href)).default
let node = process.execPath
let ghosts = new Set() //本行程自起而須於結束時殺掉之行程pid
let hardKill = (pid) => {
    try {
        process.kill(pid, 'SIGKILL')
    }
    catch (err) {}
}
let NOFOLDER = path.join(fx, 'no-such-folder-zz') //不存在之資料夾(毒值用)


//---- 夾具腳本(寫入夾具資料夾)
let SC_ECHO_JSON = [
    `import fs from 'fs'`,
    `import path from 'path'`,
    `let a = process.argv.slice(2)`,
    `console.log('hello')`,
    `fs.writeFileSync(a[a.length - 1], JSON.stringify({ args: a.slice(0, -1), cwd: path.basename(process.cwd()), envp: process.env.WSEMI_OWNOPT_POISON || null }))`,
].join('\n')
let SC_FAIL_JSON = `process.exit(3)\n`
fs.writeFileSync(path.join(fx, 'echo.mjs'), SC_ECHO_JSON, 'utf8')
fs.writeFileSync(path.join(fx, 'fail.mjs'), SC_FAIL_JSON, 'utf8')

//子行程腳本(以-e傳入)
let SC_CWD = 'process.stdout.write(require("path").basename(process.cwd()))'
let SC_ENV = 'process.stdout.write(String(process.env.WSEMI_OWNOPT_POISON))'
let SC_STDIN = 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>process.stdout.write("in["+s+"]"))'
let SC_TWO = 'process.stdout.write("a".repeat(10));setTimeout(()=>process.stdout.write("b".repeat(10)),300)' //兩片段(間隔300ms), maxBuffer為10時第二片段被丟棄
let SC_BIG5 = 'process.stdout.write(Buffer.from([0xB5, 0xB4]))' //big5之「無」, 以utf8解碼為替代字元
let SC_HOLDER = [
    'const cp = require("child_process")',
    'const g = cp.spawn(process.execPath, ["-e", "setTimeout(() => {}, 25000)"], { detached: true, stdio: ["ignore", "inherit", "inherit"], windowsHide: true })',
    'g.unref()',
    'process.stdout.write("gpid:" + g.pid + "\\n")',
].join(';') //孫行程握住管線: 子進程結束而close不來
//session腳本: 啟動即輸出cwd與env, 另寫stderr, 收到EOF即結束
let SC_SESSION = 'console.log("cwd:" + require("path").basename(process.cwd()) + " env:" + process.env.WSEMI_OWNOPT_POISON);console.error("e".repeat(100));process.stdin.on("data",()=>{});process.stdin.on("end",()=>process.exit(0))'
let SC_HANG = 'setInterval(()=>{},1000)'
//JSON-RPC伺服器(同execCliJsonRpc.test.mjs之scServer, 另寫一行stderr)
let SC_RPC = `
    let rl = require('readline').createInterface({ input: process.stdin })
    process.stderr.write('server err line\\n')
    process.stdout.write('server log line (not json)\\n')
    process.stdout.write(JSON.stringify({ method: 'log', params: { msg: 'hello' } }) + '\\n')
    process.stdout.write(JSON.stringify({ id: 0, method: 'roots/list' }) + '\\n')
    rl.on('line', (l) => {
        let m = JSON.parse(l)
        if (m.id === undefined) return
        if (m.method === 'fail') {
            process.stdout.write(JSON.stringify({ id: m.id, error: { code: -1, message: 'bad' } }) + '\\n')
        }
        else {
            process.stdout.write(JSON.stringify({ id: m.id, result: { method: m.method, params: m.params, jsonrpc: m.jsonrpc } }) + '\\n')
        }
    })
    rl.on('close', () => process.exit(0))
`


//---- 每次執行之輔助物件
function mkHelper() {
    let h = {
        leak: [], //回調被呼叫之紀錄(毒值回調被讀取而呼叫時才有內容)
        warns: [], //console.warn之紀錄(opt.debug與警告)
        rec: (tag) => (...a) => {
            h.leak.push(tag)
        },
        trace: [], //onTrace事件之紀錄(型別與選定欄位)
        onTrace: (e) => {
            h.trace.push(e)
        },
        outPath: (tag) => path.join(fx, `out-${tag}.json`),
    }
    return h
}

//evMs, 事件陣列中指定type者之ms欄位
let evMs = (h, type) => h.trace.filter((e) => e.type === type).map((e) => e.ms)

//normText, 去掉數字(pid、埠、耗時)後之文字
let normText = (s) => String(s).replace(/\d+/g, 'N')

//victim, 起一個會存活之子行程供殺程序類函數測試(記入ghosts於結束時清除)
function victim() {
    let p = spawn(node, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore', windowsHide: true })
    ghosts.add(p.pid)
    return p
}

//sleeper, 殺程序類之結果摘要: 物件取ok與notFound、timedOut, 字串去數字
let killSum = (r) => (r !== null && typeof r === 'object' ? { kind: 'object', ok: r.ok, notFound: r.notFound, timedOut: r.timedOut } : { kind: typeof r, text: normText(r) })


//---- behaviors: 各函數之逐鍵汙染情境
//  每列: { key, poison: (h)=>毒值, go: async (h)=>摘要 }; poison為null者只跑一次(clean), 由父行程之測試依其規格另行斷言
//  毒值之設計: 若該鍵被經由原型鏈讀取, clean與dirty之摘要必不同(逾時、錯誤、回調被呼叫、輸出不同等)
let B = {}

//execCli
{
    let ex = async (opt, code = 'process.stdout.write("ok")', args = null) => {
        let execCli = await imp('execCli.mjs')
        return await execCli(node, args || ['-e', code], opt)
    }
    let sum = (r) => ({ ok: r.ok, code: r.code, error: r.error, stdout: r.stdout, stderr: r.stderr, attempts: r.attempts, truncated: r.truncated === undefined ? null : r.truncated, failReason: r.failReason === undefined ? null : r.failReason })
    B.execCli = [
        { key: 'cwd', poison: () => NOFOLDER, go: async () => sum(await ex({}, SC_CWD)) },
        { key: 'input', poison: () => 'POISON', go: async () => sum(await ex({}, SC_STDIN)) },
        { key: 'env', poison: () => ({ WSEMI_OWNOPT_POISON: 'p' }), go: async () => sum(await ex({}, SC_ENV)) },
        { key: 'validate', poison: () => () => false, go: async () => sum(await ex({})) },
        { key: 'onStdout', poison: (h) => h.rec('onStdout'), go: async () => sum(await ex({})) },
        { key: 'onStderr', poison: (h) => h.rec('onStderr'), go: async () => sum(await ex({}, 'process.stderr.write("e")')) },
        { key: 'timeoutMs', poison: () => 1, go: async () => sum(await ex({}, 'setTimeout(()=>process.stdout.write("done"),700)')) },
        { key: 'maxBuffer', poison: () => 5, go: async () => sum(await ex({}, SC_TWO)) },
        {
            key: 'exitGraceMs',
            poison: () => 1,
            go: async () => {
                let r = await ex({ timeoutMs: 1500 }, SC_HOLDER)
                let m = /gpid:(\d+)/.exec(r.stdout)
                if (m) {
                    ghosts.add(Number(m[1]))
                }
                return { ok: r.ok, error: r.error, failReason: r.failReason === undefined ? null : r.failReason, hasGpid: m !== null }
            },
        },
        {
            key: 'keepFailOutput',
            poison: () => true,
            go: async () => {
                let r = await ex({}, 'process.stdout.write("o".repeat(2000));process.exitCode=1'); return { ok: r.ok, error: r.error, outLen: r.stdout.length }
            }
        },
        { key: 'failOnTruncated', poison: () => true, go: async () => sum(await ex({ maxBuffer: 10 }, SC_TWO)) },
        { key: 'maxRetries', poison: () => 2, go: async () => sum(await ex({ retryDelayMs: 1 }, 'process.exit(3)')) },
        {
            key: 'retryDelayMs',
            poison: () => 7,
            go: async (h) => {
                let r = await ex({
                    maxRetries: 1,
                    stopRetryIf: (res, info) => {
                        h.leak.push(`delayMs:${info.delayMs}`); return true
                    }
                }, 'process.exit(3)')
                return sum(r)
            },
        },
        {
            key: 'stopRetryIf',
            poison: (h) => (r, info) => {
                h.leak.push('stopRetryIf'); return true
            },
            go: async () => sum(await ex({ maxRetries: 1, retryDelayMs: 1 }, 'process.exit(3)'))
        },
        {
            key: 'beforeRetry',
            poison: (h) => () => {
                h.leak.push('beforeRetry'); return { stop: true }
            },
            go: async () => sum(await ex({ maxRetries: 1, retryDelayMs: 1 }, 'process.exit(3)'))
        },
        {
            key: 'onTrace',
            poison: (h) => (e) => {
                h.leak.push(e.type)
            },
            go: async () => sum(await ex({}))
        },
        { key: 'debug', poison: () => true, go: async () => sum(await ex({ timeoutMs: 'abc' })) },
        {
            key: 'funLog',
            poison: (h) => (msg) => {
                h.leak.push('funLog')
            },
            go: async () => sum(await ex({ debug: true, timeoutMs: 'abc' }))
        },

        //V4之其他面向(不以毒值): 非一般物件視為未給; 未知鍵之getter不被呼叫
        {
            key: '@classInstance',
            poison: null,
            go: async () => {
                class Opt {
                    constructor() {
                        this.timeoutMs = 1 //若被讀取則逾時
                    }
                }
                return sum(await ex(new Opt(), 'setTimeout(()=>process.stdout.write("done"),700)'))
            },
        },
        {
            key: '@unknownGetter',
            poison: null,
            go: async (h) => {
                let opt = { zzUnknown: 1 }
                Object.defineProperty(opt, 'zzGetter', {
                    enumerable: true,
                    get() {
                        h.leak.push('zzGetter'); return 1
                    }
                })
                return sum(await ex(opt))
            },
        },
    ]
}

//execCliSession
{
    let ses = async (code, opt, onSpawn = null) => {
        let execCliSession = await imp('execCliSession.mjs')
        let s = execCliSession(node, ['-e', code], opt)
        if (onSpawn) {
            await onSpawn(s)
        }
        return await s.stop()
    }
    let sumS = (r, lines) => ({ lines, exited: r.exited, timeout: r.timeout, killed: r.killed, error: String(r.error).slice(0, 40), code: r.code })
    let linesGo = (extra = {}) => async (h) => {
        let lines = []
        let r = await ses(SC_SESSION, {
            onLine: (l) => {
                lines.push(l)
            },
            ...extra
        })
        return sumS(r, lines)
    }
    B.execCliSession = [
        { key: 'cwd', poison: () => NOFOLDER, go: linesGo() },
        { key: 'env', poison: () => ({ WSEMI_OWNOPT_POISON: 'p' }), go: linesGo() },
        { key: 'timeoutMs', poison: () => 1, go: async () => sumS(await ses(SC_SESSION, {}), null) },
        {
            key: 'exitGraceMs',
            poison: () => 1234,
            go: async (h) => {
                let r = await ses(SC_SESSION, { onTrace: h.onTrace }); return { ...sumS(r, null), stopMs: evMs(h, 'stop') }
            }
        },
        {
            key: 'killWaitMs',
            poison: () => 1234,
            go: async (h) => {
                let r = await ses(SC_HANG, { timeoutMs: 300, onTrace: h.onTrace }); return { ...sumS(r, null), killMs: evMs(h, 'kill') }
            }
        },
        {
            key: 'stderrKeep',
            poison: () => 10,
            go: async () => {
                let r = await ses(SC_SESSION, {}); return { ...sumS(r, null), stderrLen: r.stderr.length }
            }
        },
        { key: 'onLine', poison: (h) => h.rec('onLine'), go: async () => sumS(await ses(SC_SESSION, {}), null) },
        { key: 'onStdout', poison: (h) => h.rec('onStdout'), go: async () => sumS(await ses(SC_SESSION, {}), null) },
        { key: 'onStderr', poison: (h) => h.rec('onStderr'), go: async () => sumS(await ses(SC_SESSION, {}), null) },
        { key: 'onExit', poison: (h) => h.rec('onExit'), go: async () => sumS(await ses(SC_SESSION, {}), null) },
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => sumS(await ses(SC_SESSION, {}), null) },
        { key: 'debug', poison: () => true, go: async () => sumS(await ses(SC_SESSION, { timeoutMs: 'abc' }), null) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => sumS(await ses(SC_SESSION, { debug: true, timeoutMs: 'abc' }), null) },
    ]
}

//execCliJsonRpc
{
    let rpc = async (reqs, opt, code = SC_RPC) => {
        let execCliJsonRpc = await imp('execCliJsonRpc.mjs')
        return await execCliJsonRpc(node, ['-e', code], reqs, opt)
    }
    let sumR = (r) => ({ ok: r.ok, errorType: r.errorType, error: String(r.error).slice(0, 60), results: JSON.stringify(r.results), exitCode: r.exitCode })
    let one = [{ method: 'a' }]
    B.execCliJsonRpc = [
        { key: 'timeoutMs', poison: () => 1, go: async () => sumR(await rpc(one, {})) },
        { key: 'jsonrpc', poison: () => true, go: async () => sumR(await rpc(one, {})) },
        { key: 'continueOnError', poison: () => true, go: async () => sumR(await rpc([{ method: 'fail' }, { method: 'after' }], {})) },
        { key: 'onNotify', poison: (h) => h.rec('onNotify'), go: async () => sumR(await rpc(one, {})) },
        { key: 'onServerRequest', poison: (h) => h.rec('onServerRequest'), go: async () => sumR(await rpc(one, {})) },
        { key: 'onStderr', poison: (h) => h.rec('onStderr'), go: async () => sumR(await rpc(one, {})) },
        { key: 'cwd', poison: () => NOFOLDER, go: async () => sumR(await rpc(one, {})) },
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => sumR(await rpc(one, {})) },
        { key: 'debug', poison: () => true, go: async () => sumR(await rpc(one, { timeoutMs: 'abc' })) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => sumR(await rpc(one, { debug: true, timeoutMs: 'abc' })) },
    ]
}

//execCliJsonFile
{
    let jf = async (tag, opt, base = {}) => {
        let execCliJsonFile = await imp('execCliJsonFile.mjs')
        let out = path.join(fx, `out-${tag}.json`)
        fs.rmSync(out, { force: true })
        let o = { script: path.join(fx, 'echo.mjs'), outputPath: out, exe: node, ...base, ...opt }
        for (let k of Object.keys(o)) {
            if (o[k] === undefined) {
                delete o[k] //undefined者視為不給(毒值是否被讀取才可見)
            }
        }
        let r = await execCliJsonFile(o)
        return JSON.stringify(r)
    }
    B.execCliJsonFile = [
        { key: 'script', poison: () => path.join(fx, 'echo.mjs'), go: async () => await jf('script', { script: undefined }) },
        { key: 'outputPath', poison: () => path.join(fx, 'out-outputPath.json'), go: async () => await jf('outputPath', { outputPath: undefined }) },
        { key: 'args', poison: () => ['POISON'], go: async () => await jf('args', {}) },
        { key: 'exe', poison: () => 'no-such-exe-zz', go: async () => await jf('exe', { exe: undefined }) },
        { key: 'onProgress', poison: (h) => h.rec('onProgress'), go: async () => await jf('onProgress', {}) },
        {
            key: 'progressPrefix',
            poison: () => 'zzz',
            go: async (h) => await jf('progressPrefix', {
                onProgress: (l) => {
                    h.leak.push(`line:${l}`)
                }
            })
        },
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => await jf('onTrace', {}) },
        { key: 'timeoutMs', poison: () => 1, go: async () => await jf('timeoutMs', {}) },
        { key: 'cwd', poison: () => NOFOLDER, go: async () => await jf('cwd', {}) },
        { key: 'env', poison: () => ({ WSEMI_OWNOPT_POISON: 'p' }), go: async () => await jf('env', {}) },
        {
            key: 'maxRetries',
            poison: () => 2,
            go: async (h) => {
                let s = await jf('maxRetries', { script: path.join(fx, 'fail.mjs'), retryDelayMs: 1, onTrace: h.onTrace }); return { s, attempts: h.trace.filter((e) => e.type === 'attempt').length }
            }
        },
        {
            key: 'retryDelayMs',
            poison: () => 7,
            go: async (h) => {
                let s = await jf('retryDelayMs', {
                    script: path.join(fx, 'fail.mjs'),
                    maxRetries: 1,
                    stopRetryIf: (res, info) => {
                        h.leak.push(`delayMs:${info.delayMs}`); return true
                    }
                }); return { s }
            }
        },
        { key: 'validate', poison: () => () => false, go: async () => await jf('validate', {}) },
        {
            key: 'stopRetryIf',
            poison: (h) => () => {
                h.leak.push('stopRetryIf'); return true
            },
            go: async () => await jf('stopRetryIf', { script: path.join(fx, 'fail.mjs'), maxRetries: 1, retryDelayMs: 1 })
        },
        {
            key: 'beforeRetry',
            poison: (h) => () => {
                h.leak.push('beforeRetry'); return { stop: true }
            },
            go: async () => await jf('beforeRetry', { script: path.join(fx, 'fail.mjs'), maxRetries: 1, retryDelayMs: 1 })
        },
        { key: 'debug', poison: () => true, go: async () => await jf('debug', { timeoutMs: 'abc' }) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => await jf('funLog', { debug: true, timeoutMs: 'abc' }) },
    ]
}

//execProcess
{
    let ep = async (opt, code = 'process.stdout.write("ok")') => {
        let execProcess = await imp('execProcess.mjs')
        try {
            return { res: await execProcess(node, ['-e', code], opt) }
        }
        catch (err) {
            return { rej: String(err).slice(0, 80) }
        }
    }
    B.execProcess = [
        { key: 'mode', poison: () => 'exec', go: async (h) => ({ ...(await ep({ onTrace: h.onTrace })), spawnMode: (h.trace.find((e) => e.type === 'spawn') || {}).mode }) },
        { key: 'cbStdout', poison: (h) => h.rec('cbStdout'), go: async () => await ep({}) },
        { key: 'cbStderr', poison: (h) => h.rec('cbStderr'), go: async () => await ep({}, 'process.stderr.write("e")') },
        { key: 'codeCmd', poison: () => 'big5', go: async () => await ep({}, SC_BIG5) },
        { key: 'cwd', poison: () => NOFOLDER, go: async () => await ep({}, SC_CWD) },
        { key: 'env', poison: () => ({ WSEMI_OWNOPT_POISON: 'p' }), go: async () => await ep({}, SC_ENV) },
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => await ep({}) },
        { key: 'debug', poison: () => true, go: async () => await ep({ codeCmd: 'no-such-encoding-zz' }) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => await ep({ debug: true, codeCmd: 'no-such-encoding-zz' }) },
    ]
}

//execProcessKillPid之非同步與同步模式(useSync為自有屬性)
for (let [name, file, isSync] of [['execProcessKillPid', 'execProcessKillPid.mjs', false], ['execProcessKillPidUseSync', 'execProcessKillPid.mjs', true]]) {
    let kp = async (opt) => {
        let f = await imp(file)
        let v = victim()
        try {
            return killSum(isSync ? f(v.pid, { ...opt, useSync: true }) : await f(v.pid, opt))
        }
        catch (err) {
            return { kind: 'threw', text: normText(err) }
        }
    }
    B[name] = [
        { key: 'returnDetail', poison: () => true, go: async () => await kp({}) },
        { key: 'startMs', poison: () => 1, go: async () => await kp({}) }, //毒值若被讀取即核對不符而不終止(失敗)
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => await kp({}) },
        { key: 'debug', poison: () => true, go: async () => await kp({ timeout: 'abc' }) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => await kp({ debug: true, timeout: 'abc' }) },
    ]
}

//execProcessPortPids之非同步與同步模式(以假exec觀察, 不起真實子指令; 回傳固定之netstat與lsof輸出)
for (let [name, file, isSync] of [['execProcessPortPids', 'execProcessPortPids.mjs', false], ['execProcessPortPidsUseSync', 'execProcessPortPids.mjs', true]]) {
    let NETSTAT = '  TCP    0.0.0.0:8080           0.0.0.0:0              LISTENING       4242\r\n'
    let mkExec = (calls) => (prog, args, o) => {
        calls.push(`${o.src}:${o.timeout}`)
        let stdout = o.src === 'netstat' ? NETSTAT : '4242\n'
        let r = { status: 0, stdout }
        return isSync ? r : Promise.resolve(r)
    }
    let pp = async (opt) => {
        let f = await imp(file)
        let calls = []
        let res
        try {
            res = await f(8080, { exec: mkExec(calls), ...opt, ...(isSync ? { useSync: true } : {}) })
        }
        catch (err) {
            res = { rej: String(err).slice(0, 80) }
        }
        return { res: JSON.stringify(res), calls }
    }
    B[name] = [
        { key: 'timeout', poison: () => 7777, go: async () => await pp({}) },
        { key: 'useBoth', poison: () => true, go: async () => await pp({}) },
        { key: 'returnDetail', poison: () => true, go: async () => await pp({}) },
        { key: 'platform', poison: () => 'linux', go: async () => await pp({}) },
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => await pp({}) },
        { key: 'debug', poison: () => true, go: async () => await pp({ timeout: 'abc' }) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => await pp({ debug: true, timeout: 'abc' }) },
    ]
}

//execProcessList之非同步與同步模式(以假exec回傳無法解析之輸出, 結果為固定之拒絕訊息; 以呼叫紀錄觀察src與timeout)
for (let [name, file, isSync] of [['execProcessList', 'execProcessList.mjs', false], ['execProcessListUseSync', 'execProcessList.mjs', true]]) {
    let mkExec = (calls) => (prog, args, o) => {
        calls.push(`${o.src}:${o.timeout}`)
        let r = { status: 0, stdout: 'garbage' }
        return isSync ? r : Promise.resolve(r)
    }
    let pl = async (opt) => {
        let f = await imp(file)
        let calls = []
        let res
        try {
            res = await f({ exec: mkExec(calls), ...opt, ...(isSync ? { useSync: true } : {}) })
        }
        catch (err) {
            res = { rej: String(err).slice(0, 80) }
        }
        return { res: JSON.stringify(res), calls }
    }
    B[name] = [
        { key: 'timeout', poison: () => 7777, go: async () => await pl({}) },
        { key: 'platform', poison: () => 'linux', go: async () => await pl({}) },
        { key: 'onTrace', poison: (h) => h.rec('onTrace'), go: async () => await pl({}) },
        { key: 'debug', poison: () => true, go: async () => await pl({ timeout: 'abc' }) },
        { key: 'funLog', poison: (h) => h.rec('funLog'), go: async () => await pl({ debug: true, timeout: 'abc' }) },
    ]
}


//---- spies: 偵測式(全部opt鍵一次設存取器)
//  每列: { name, keys: 被偵測之鍵, go: async ()=>void(跑最小情境, 結果不記錄) }
//  情境須不起真實之外部子指令(或只起無害者), 各鍵之讀取點須於情境中被走到
let S = {}
{
    let KEYS_CLI = ['cwd', 'input', 'env', 'validate', 'onStdout', 'onStderr', 'timeoutMs', 'maxBuffer', 'exitGraceMs', 'keepFailOutput', 'failOnTruncated', 'maxRetries', 'retryDelayMs', 'stopRetryIf', 'beforeRetry', 'onTrace', 'funLog']
    S.execCli = [{
        name: 'all',
        keys: KEYS_CLI,
        own: { debug: true },
        go: async (own) => {
            let f = await imp('execCli.mjs'); await f(node, ['-e', '1'], own)
        }
    }]
    let KEYS_SES = ['cwd', 'env', 'timeoutMs', 'exitGraceMs', 'killWaitMs', 'stderrKeep', 'funLog', 'onLine', 'onStdout', 'onStderr', 'onExit', 'onTrace']
    S.execCliSession = [{
        name: 'all',
        keys: KEYS_SES,
        own: { debug: true },
        go: async (own) => {
            let f = await imp('execCliSession.mjs'); let s = f(node, ['-e', SC_SESSION], own); await s.stop()
        }
    }]
    let KEYS_RPC = ['timeoutMs', 'cwd', 'env', 'exitGraceMs', 'funLog', 'jsonrpc', 'continueOnError', 'onNotify', 'onServerRequest', 'onStderr', 'onTrace']
    S.execCliJsonRpc = [{
        name: 'all',
        keys: KEYS_RPC,
        own: { debug: true },
        go: async (own) => {
            let f = await imp('execCliJsonRpc.mjs'); await f(node, ['-e', SC_RPC], [{ method: 'a' }], own)
        }
    }]
    let KEYS_JF = ['script', 'outputPath', 'args', 'exe', 'onProgress', 'progressPrefix', 'onTrace', 'timeoutMs', 'cwd', 'maxRetries', 'retryDelayMs', 'env', 'validate', 'stopRetryIf', 'beforeRetry', 'funLog', 'input', 'maxBuffer', 'keepFailOutput', 'failOnTruncated', 'onStdout', 'onStderr']
    S.execCliJsonFile = [{
        name: 'all',
        keys: KEYS_JF,
        own: { debug: true },
        go: async (own) => {
            let f = await imp('execCliJsonFile.mjs'); await f(own)
        }
    }] //script未給: 回報缺漏之失敗物件, 讀取在檢查之前
    let KEYS_EP = ['mode', 'cbStdout', 'cbStderr', 'codeCmd', 'useChcp', 'timeout', 'cwd', 'onTrace', 'funLog']
    S.execProcess = [{
        name: 'all',
        keys: KEYS_EP,
        own: { debug: true },
        go: async (own) => {
            let f = await imp('execProcess.mjs'); await f(node, ['-e', '1'], own)
        }
    }]
    let modeOf = (isSync) => (isSync ? { useSync: true } : {}) //同步模式之列另以自有屬性給useSync
    for (let [name, file, isSync] of [['execProcessKillPid', 'execProcessKillPid.mjs', false], ['execProcessKillPidUseSync', 'execProcessKillPid.mjs', true]]) {
        S[name] = [{
            name: 'all',
            keys: ['returnDetail', 'startMs', 'timeout', 'onTrace', 'funLog'],
            own: { debug: true, ...modeOf(isSync) },
            go: async (own) => {
                let f = await imp(file)
                let v = victim()
                try {
                    await f(v.pid, own)
                }
                catch (err) {}
            },
        }]
    }
    for (let [name, file, isSync] of [['execProcessPortPids', 'execProcessPortPids.mjs', false], ['execProcessPortPidsUseSync', 'execProcessPortPids.mjs', true]]) {
        let fakeExec = (prog, args, o) => (isSync ? { status: 0, stdout: '' } : Promise.resolve({ status: 0, stdout: '' }))
        S[name] = [
            {
                name: 'all-but-exec',
                keys: ['timeout', 'useBoth', 'returnDetail', 'platform', 'onTrace', 'funLog'],
                own: { debug: true, exec: fakeExec, ...modeOf(isSync) },
                go: async (own) => {
                    let f = await imp(file); await f(8080, own)
                }
            },
            {
                name: 'exec',
                keys: ['exec'],
                own: { debug: true, platform: 'linux', ...modeOf(isSync) },
                go: async (own) => {
                    let f = await imp(file); await f(0, own)
                }
            }, //埠號不合法: 不起真實子指令, 讀取在檢查之前
        ]
    }
    for (let [name, file, isSync] of [['execProcessList', 'execProcessList.mjs', false], ['execProcessListUseSync', 'execProcessList.mjs', true]]) {
        let fakeExec = (prog, args, o) => (isSync ? { status: 0, stdout: 'garbage' } : Promise.resolve({ status: 0, stdout: 'garbage' }))
        S[name] = [
            {
                name: 'all-but-exec',
                keys: ['timeout', 'platform', 'onTrace', 'funLog'],
                own: { debug: true, exec: fakeExec, ...modeOf(isSync) },
                go: async (own) => {
                    let f = await imp(file); try {
                        await f(own)
                    }
                    catch (err) {}
                }
            },
            {
                name: 'exec',
                keys: ['exec'],
                own: { debug: true, platform: 'linux', ...modeOf(isSync) },
                go: async (own) => {
                    let f = await imp(file); try {
                        await f(own)
                    }
                    catch (err) {}
                }
            }, //linux走ps: Windows上無ps而立即失敗, 有ps者為無害之查詢
        ]
    }
    //buildSpawnArgs(只在win32路徑讀opt.cwd與opt.env)
    S.buildSpawnArgs = [{
        name: 'all',
        keys: ['cwd', 'env'],
        own: {},
        go: async (own) => {
            let core = await imp('execCliCore.mjs'); core.buildSpawnArgs('echo', [], own)
        }
    }]
}


//installSpies, 於Object.prototype對keys設存取器: 讀取時記錄讀取者(堆疊第2框, 非node內建者才記)並回傳undefined; 賦值時於實例上建立自有屬性(不被存取器攔截); 回傳{ hits, remove }
function installSpies(keys) {
    let hits = []
    for (let k of keys) {
        // eslint-disable-next-line no-extend-native
        Object.defineProperty(Object.prototype, k, {
            configurable: true,
            enumerable: false,
            get() {
                let frames = String(new Error('spy').stack).split('\n')
                let reader = (frames[2] || '').trim()
                if (!reader.includes('node:')) {
                    hits.push(`${k} <- ${reader.replace(/file:\/\/\/[^)]*[\\/](src|node_modules)[\\/]/g, '$1/').slice(0, 160)}`)
                }
                return undefined
            },
            set(v) {
                Object.defineProperty(this, k, { value: v, writable: true, enumerable: true, configurable: true })
            },
        })
    }
    return {
        hits,
        remove: () => keys.forEach((k) => {
            delete Object.prototype[k]
        })
    }
}


//runBehavior, 對一列情境各跑clean與dirty, 回傳摘要
async function runBehavior(row, resetWarned) {
    let out = {}
    for (let mode of row.poison === null ? ['clean'] : ['clean', 'dirty']) {
        let h = mkHelper()
        resetWarned()
        let ow = console.warn
        console.warn = (m) => {
            h.warns.push(String(m))
        }
        if (mode === 'dirty') {
            // eslint-disable-next-line no-extend-native
            Object.defineProperty(Object.prototype, row.key, { value: row.poison(h), writable: true, configurable: true, enumerable: false })
        }
        let summary
        try {
            summary = await row.go(h)
        }
        catch (err) {
            summary = { threw: String(err && err.message).slice(0, 120) }
        }
        finally {
            if (mode === 'dirty') {
                delete Object.prototype[row.key]
            }
            console.warn = ow
        }
        out[mode] = { summary, leak: h.leak.slice(), warns: h.warns.slice() }
    }
    return out
}


//runSpy, 跑一個偵測式情境
async function runSpy(row, resetWarned) {
    resetWarned()
    let ow = console.warn
    console.warn = () => {}
    let sp = installSpies(row.keys)
    let err = null
    try {
        await row.go({ ...row.own })
    }
    catch (e) {
        err = String(e !== null && e !== undefined && e.message !== undefined ? e.message : e).slice(0, 120) //拒絕值可為字串(fs類)
    }
    finally {
        sp.remove()
        console.warn = ow
    }
    return { keys: row.keys, hits: sp.hits, err }
}


let name = process.argv[2]
let exitMode = process.argv[3]

//spySelf: 偵測器之自驗(正例: 本檔函數讀取被偵測之鍵須被記錄; 負例: node內建之spawn讀取同名選項timeout不被記錄)
if (name === 'spySelf') {
    let sp = installSpies(['zzSpyKey', 'timeout'])
    let readsInherited = (o) => o.zzSpyKey //本檔之函數經原型鏈讀取未給之鍵
    readsInherited({})
    let p = spawn(node, ['-e', '1'], { stdio: 'ignore', windowsHide: true }) //node之spawn會讀options.timeout(原型鏈)
    await new Promise((resolve) => p.on('close', resolve))
    sp.remove()
    console.log('@@R@@' + JSON.stringify({ hits: sp.hits.map((x) => x.split(' <- ')[0]) }))
    process.exit(0)
}

if (!(name in B) && !(name in S)) {
    console.log('@@R@@' + JSON.stringify({ error: `unknown case: ${name}` }))
    process.exit(0)
}
let numOpt = (await import(pathToFileURL(path.join(srcDir, '_numOpt.mjs')).href)).default
let resetWarned = () => numOpt.resetWarned()
let result = { behaviors: {}, spies: {} }
try {
    for (let row of (B[name] || [])) {
        result.behaviors[row.key] = await runBehavior(row, resetWarned)
    }
    for (let row of (S[name] || [])) {
        result.spies[row.name] = await runSpy(row, resetWarned)
    }
}
finally {
    for (let pid of ghosts) {
        hardKill(pid)
    }
}
console.log('@@R@@' + JSON.stringify(result))
if (exitMode !== 'natural') {
    process.exit(0)
}
