//killPosixRunner.mjs: execProcessKillPid之Linux/macOS路徑(排程第487項①)之子行程執行器
//  於獨立子行程把process.platform換為'linux', 並以「攔截替身」取代child_process之spawn與process.kill: 替身一律不呼叫真實之函數, 故任何案例(含修前之碼)皆不可能真的列程序或殺程序;
//  spawn替身依案例模擬ps之各種結果(error事件、同步拋錯、離開碼非0、無輸出、程序樹); 修前之碼(tree-kill)於ps之error事件或無輸出時成為uncaught而使本行程崩潰(無結果行), 由呼叫端判為失敗
//  被測實作固定為本檔往上兩層之src/(由本檔位置推得, 測試複製到修前副本旁即測副本之src); 須於替身掛上後才載入被測模組(tree-kill於載入時即取走child_process之spawn)
//  結果以一行'@@R@@'開頭之JSON輸出至stdout, 由呼叫端(runChildCase)剖析
//用法: node test/tools/killPosixRunner.mjs <caseName>
import cp from 'child_process'
import path from 'path'
import { EventEmitter } from 'events'
import { pathToFileURL, fileURLToPath } from 'url'

let implDir = fileURLToPath(new URL('../../src/', import.meta.url))
let [caseName] = process.argv.slice(2)

//--- 平台與攔截替身(須先於載入被測模組) ---
Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })

let spawns = [] //spawn之呼叫記錄: 'prog arg1 arg2 ...'
let kills = [] //process.kill之呼叫記錄: [pid, signal]
let psMode = null //ps之模擬: { kind: 'error'|'throw'|'exit'|'tree'|'hang'|'streamError', code, out, err, thenClose }
let killErr = {} //pid -> 錯誤碼(process.kill對該pid拋出之錯誤)
let psKills = [] //對ps子行程之kill呼叫(逾時、輸出超限時強制結束ps)

//mkPs, 依psMode模擬ps子行程: 事件於下一個tick發出(同真實spawn)
let mkPs = () => {
    let c = new EventEmitter()
    c.stdout = new EventEmitter()
    c.stderr = new EventEmitter()
    c.pid = 31337
    c.kill = (sig) => {
        psKills.push(sig)
        return true
    }
    setImmediate(() => {
        if (psMode.kind === 'error') {
            let e = new Error('spawn ps ENOENT')
            e.code = 'ENOENT'
            c.emit('error', e)
            if (psMode.thenClose) {
                c.emit('close', -2, null) //error之後又發close: 只落定一次
            }
            return
        }
        if (psMode.kind === 'hang') {
            if (psMode.out) {
                c.stdout.emit('data', Buffer.from(psMode.out, 'latin1')) //輸出一部分後懸置, 不發close
            }
            return
        }
        if (psMode.kind === 'overflow') {
            //輸出逾16MB(超限), 其後又送資料、error與close: 只定案一次、只結束ps一次
            c.stdout.emit('data', Buffer.alloc(16 * 1024 * 1024 + 1, 0x20))
            c.stdout.emit('data', Buffer.from('  101   100\n', 'latin1'))
            c.emit('error', new Error('late error after kill'))
            c.emit('close', null, 'SIGKILL')
            return
        }
        if (psMode.kind === 'streamError') {
            c.stdout.emit('data', Buffer.from(psMode.out, 'latin1'))
            c.stdout.emit('error', new Error('read EIO'))
            c.emit('close', 0, null)
            return
        }
        if (psMode.out) {
            c.stdout.emit('data', Buffer.from(psMode.out, 'latin1'))
        }
        if (psMode.err) {
            c.stderr.emit('data', Buffer.from(psMode.err, 'latin1'))
        }
        c.emit('exit', psMode.code, null)
        c.emit('close', psMode.code, null)
    })
    return c
}
cp.spawn = (prog, args) => {
    spawns.push(`${prog} ${Array.isArray(args) ? args.join(' ') : ''}`.trim())
    if (psMode.kind === 'throw') {
        let e = new Error('spawn EMFILE')
        e.code = 'EMFILE'
        throw e
    }
    return mkPs()
}
cp.exec = () => {
    throw new Error('exec must not be called on linux')
}
process.kill = (pid, sig) => {
    kills.push([pid, sig])
    let code = killErr[pid]
    if (code) {
        let e = new Error(`kill ${code}`)
        e.code = code
        throw e
    }
    return true
}

async function imp(name) {
    return (await import(pathToFileURL(path.join(implDir, name + '.mjs')).href)).default
}

//settle, 等待p之結果, 逾時回{ s: 'pending' }
function settle(p, ms = 8000) {
    return new Promise((resolve) => {
        let t = setTimeout(() => resolve({ s: 'pending' }), ms)
        Promise.resolve(p).then((v) => {
            clearTimeout(t)
            resolve({ s: 'resolve', v: String(v) })
        }, (e) => {
            clearTimeout(t)
            resolve({ s: 'reject', v: typeof e === 'string' ? e : String(e && e.message) })
        })
    })
}

//run, 以指定之ps模擬執行一次execProcessKillPid(pid)
async function run(pid, mode, errs = {}, waitMs = 8000) {
    psMode = mode
    killErr = errs
    spawns = []
    kills = []
    psKills = []
    let kill = await imp('execProcessKillPid')
    let sync = null
    let p
    let t0 = Date.now()
    try {
        p = kill(pid)
    }
    catch (e) {
        sync = String(e && e.message) //本函數不得同步拋錯
    }
    let r = sync !== null ? { s: 'throw', v: sync } : await settle(p, waitMs)
    let ms = Date.now() - t0
    //落定後再讓出事件迴圈數輪, 確認不再有遲到之signal(只落定一次、定案後不再處理)
    for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
    return { ...r, spawns, kills, psKills, ms }
}

//樹: 100 -> 101, 102; 101 -> 103; 103 -> 104; 無關之200(父為1)、205(父為200); 1為init
let TREE = [
    '    1     0',
    '  100     1',
    '  101   100',
    '  102   100',
    '  103   101',
    '  104   103',
    '  200     1',
    '  205   200',
    '', //結尾空行
].join('\n')

let cases = {}
cases.psError = async () => run(100, { kind: 'error' })
cases.psThrow = async () => run(100, { kind: 'throw' })
cases.psExit1 = async () => run(100, { kind: 'exit', code: 1, err: 'ps: unknown option' })
cases.psEmpty = async () => run(100, { kind: 'exit', code: 0, out: '' })
cases.psTree = async () => run(100, { kind: 'tree', code: 0, out: TREE })
cases.psTreeErrs = async () => run(100, { kind: 'tree', code: 0, out: TREE }, { 103: 'EPERM', 102: 'ESRCH' })
cases.psTreeGone = async () => run(100, { kind: 'tree', code: 0, out: TREE }, { 100: 'ESRCH', 101: 'ESRCH', 102: 'ESRCH', 103: 'ESRCH', 104: 'ESRCH' })
cases.psCycle = async () => run(100, { kind: 'tree', code: 0, out: '  100   101\n  101   100\n  102   102\n' })
//pid為0之列(macOS之kernel_task為「0 0」; 另植一列「0 100」)不得成為發signal之對象
cases.psPidZero = async () => run(100, { kind: 'tree', code: 0, out: '    0     0\n    0   100\n  101   100\n    1     0\n' })
//部分列無法解析: 不以有效之部分當成完整清單 -> 只對pid本身發signal並reject
cases.psPartial = async () => run(100, { kind: 'tree', code: 0, out: '  101   100\nPID PPID\n  102   100\n' })
//超過pid_t上限之列 -> 無法解析
cases.psHuge = async () => run(100, { kind: 'tree', code: 0, out: '  2147483648   100\n' })
//stdout之串流錯誤 -> 輸出可能不完整, 不採用
cases.psStreamError = async () => run(100, { kind: 'streamError', out: TREE })
//error之後又發close -> 只落定一次、只對pid本身發一次
cases.psErrorThenClose = async () => run(100, { kind: 'error', thenClose: true })
//ps輸出逾上限 -> 強制結束ps一次、只對pid本身發signal並reject(其後之資料、error、close皆不影響)
cases.psOverflow = async () => run(100, { kind: 'overflow' })
//ps失敗而pid本身已不存在 -> 訊息不宣稱已發出
cases.psErrorRootGone = async () => run(100, { kind: 'error' }, { 100: 'ESRCH' })
//ps懸置 -> 15秒逾時後強制結束ps、只對pid本身發signal並reject
cases.psHang = async () => run(100, { kind: 'hang', out: '  101   100\n' }, {}, 40000)
//ps失敗且對pid本身發signal亦失敗 -> 訊息如實註明
cases.psErrorRootEperm = async () => run(100, { kind: 'error' }, { 100: 'EPERM' })
//兩個非ESRCH錯誤 -> 以先遇到者(由深至淺之順序中先發者: 104)回報
cases.psTwoErrors = async () => run(100, { kind: 'tree', code: 0, out: TREE }, { 104: 'EACCES', 102: 'EPERM' })

let out
try {
    if (!Object.prototype.hasOwnProperty.call(cases, caseName)) {
        throw new Error('unknown case: ' + caseName)
    }
    out = await cases[caseName]()
}
catch (e) {
    out = { runnerError: e instanceof Error ? e.message : String(e) }
}
console.log('@@R@@' + JSON.stringify({ out }))
process.exit(0)
