//fs之Safe系(fsCopyFileSafe、fsRenameFileSafe、fsCopyFolderSafe、fsRenameFolderSafe)測試共用: 夾具、樹快照、持檔子行程、依觀察回調之步驟注入失敗之fs
//  夾具一律在test/_tmp/fsSafe/<名稱>之下; 清除經linkSandbox.removeSandbox(先移除連結本身並回驗其指向, 再遞迴刪除)
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { snapshot, removeSandbox } from './linkSandbox.mjs'


let fdBase = path.resolve('./test/_tmp/fsSafe')


//mkRoot, 建立空夾具資料夾(既存者先清除)
function mkRoot(name) {
    let root = path.join(fdBase, name)
    removeSandbox(root)
    fs.mkdirSync(root, { recursive: true })
    return root
}


//rmRoot, 清除夾具資料夾; 全部清空後一併移除test/_tmp/fsSafe
function rmRoot(name) {
    removeSandbox(path.join(fdBase, name))
    try {
        if (fs.readdirSync(fdBase).length === 0) {
            fs.rmdirSync(fdBase)
        }
    }
    catch (err) {}
}


//put, 依{ 相對路徑: 內容 }建立檔案(內容為null者建資料夾)
function put(root, files) {
    for (let [rel, c] of Object.entries(files)) {
        let fp = path.join(root, rel)
        if (c === null) {
            fs.mkdirSync(fp, { recursive: true })
        }
        else {
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, c, 'utf8')
        }
    }
}


//tree, 夾具之樹快照(不跟進連結): 'd 相對路徑'、'f 相對路徑=內容'、'l 相對路徑'; 不存在為null
function tree(fd) {
    if (!fs.existsSync(fd)) {
        return null
    }
    return snapshot(fd)
}


//tmpsIn, 資料夾內暫存名(同fsWriteTextAtomic之格式: .<pid>-<base36>-<4碼>.tmp)之項目
let reTmp = /\.\d+-[0-9a-z]+-[0-9a-z]*\.tmp$/
function tmpsIn(fd) {
    return fs.readdirSync(fd).filter((n) => reTmp.test(n))
}


//holdOpen, 起子行程以fs.openSync(fp, 'r')開著fp(只讀), 收到'OPEN'後resolve; 子行程於旗標檔出現或逾capMs(防懸置)時關閉並結束
//  回傳{ release, exited }: release()同步寫旗標檔(可於被測函數之觀察回調內呼叫, 被測函數同步阻塞時子行程仍可自行偵測), exited為子行程結束之Promise
function holdOpen(fp, flag, capMs = 15000) {
    let code = [
        `const fs=require('fs');`,
        `const h=fs.openSync(${JSON.stringify(fp)},'r');`,
        `process.stdout.write('OPEN\\n');`,
        `const t=Date.now();`,
        `const iv=setInterval(()=>{if(fs.existsSync(${JSON.stringify(flag)})||Date.now()-t>${capMs}){clearInterval(iv);fs.closeSync(h);process.exit(0)}},10);`,
    ].join('')
    let c = spawn(process.execPath, ['-e', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let exited = new Promise((resolve) => {
        c.on('exit', () => resolve())
    })
    let opened = new Promise((resolve, reject) => {
        let buf = ''
        c.stdout.on('data', (b) => {
            buf += String(b)
            if (buf.includes('OPEN')) {
                resolve()
            }
        })
        c.on('exit', () => reject(new Error('holder exited before OPEN')))
    })
    let release = () => {
        fs.writeFileSync(flag, '')
    }
    return opened.then(() => ({ release, exited }))
}


//holdLocked, 起子行程以fs.openSync(fp, O_RDONLY | UV_FS_O_EXLOCK)開著fp(不共用存取, 含刪除; Windows之libuv旗標0x10000000), 收到'OPEN'後resolve; 用於重現刪除之占用(unlinkSync得EBUSY、rmSync得EPERM; holdOpen之openSync帶共用刪除而重現不出)
//  回傳{ release, exited, child }: release()同步寫旗標檔並同步等待子行程寫出「已關閉」標記(輪詢之防懸置上限capMs), 返回true時檔案已關閉; 可於被測函數之觀察回調內呼叫(被測函數同步阻塞時子行程仍自行偵測), 不依等待時間猜測放開之時點
//  旗標檔與標記檔建於dirSig(不得在被刪除之資料夾內); 子行程逾capMs亦自行關閉並結束; exited為子行程結束之Promise
let nHold = 0
function holdLocked(fp, dirSig, capMs = 15000) {
    nHold++
    let flag = path.join(dirSig, `hold${nHold}.flag`)
    let closed = path.join(dirSig, `hold${nHold}.closed`)
    let code = [
        `const fs=require('fs');`,
        `const h=fs.openSync(${JSON.stringify(fp)},fs.constants.O_RDONLY|0x10000000);`,
        `process.stdout.write('OPEN\\n');`,
        `const t=Date.now();`,
        `const iv=setInterval(()=>{if(fs.existsSync(${JSON.stringify(flag)})||Date.now()-t>${capMs}){clearInterval(iv);fs.closeSync(h);fs.writeFileSync(${JSON.stringify(closed)},'');process.exit(0)}},5);`,
    ].join('')
    let c = spawn(process.execPath, ['-e', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let exited = new Promise((resolve) => {
        c.on('exit', () => resolve())
    })
    let opened = new Promise((resolve, reject) => {
        let buf = ''
        c.stdout.on('data', (b) => {
            buf += String(b)
            if (buf.includes('OPEN')) {
                resolve()
            }
        })
        c.on('exit', () => reject(new Error('holder exited before OPEN')))
    })
    let release = () => {
        fs.writeFileSync(flag, '')
        let t = Date.now()
        while (!fs.existsSync(closed)) {
            if (Date.now() - t > capMs) {
                return false
            }
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
        }
        return true
    }
    return opened.then(() => ({ release, exited, child: c }))
}


//mkErr, 帶code之Error(同Node原生錯誤之形狀)
function mkErr(code) {
    return Object.assign(new Error(`injected ${code}`), { code })
}


//thrower, 呼叫即拋出v之函數(替身方法)
function thrower(v) {
    return () => {
        throw v
    }
}


//counted, 包裝方法並計數(cnt.n)
function counted(f, cnt) {
    return (...args) => {
        cnt.n++
        return f(...args)
    }
}


//mkRig, 依被測函數之觀察回調(attempt事件之step、n)注入失敗之fs: 以實體fs為底, 只攔各步之主操作方法
//  plan: { [step]: { codes: ['EBUSY', ...] (第n次嘗試拋codes[n-1], 超出者照常), always: 'EPERM' (每次皆拋) } }; step之方法: backup/commit/restore為renameSync, cleanup為rmSync與unlinkSync
//  另可給copyFail: { nth, code, partial } (第nth次copyFileSync拋code; partial為true者先寫入部分內容), copyExist: true (copyFileSync之目標先被他方建立再拋EEXIST)
//  回傳{ fs, onTrace, events, calls }: events為收到之事件, calls為被攔方法之呼叫紀錄{ method, step, n, args }
function mkRig(plan = {}, base = fs) {
    let events = []
    let calls = []
    let cur = { step: '', n: 0 }
    let nCopy = 0
    let fault = (method) => {
        let p = plan[cur.step]
        let mine = cur.step === 'cleanup' ? (method === 'rmSync' || method === 'unlinkSync') : method === 'renameSync'
        if (!p || !mine) {
            return null
        }
        if (p.always) {
            return p.always
        }
        if (p.codes && p.codes[cur.n - 1]) {
            return p.codes[cur.n - 1]
        }
        return null
    }
    let wrap = (method) => (...args) => {
        calls.push({ method, step: cur.step, n: cur.n, args })
        let c = fault(method)
        if (c) {
            throw mkErr(c)
        }
        return base[method](...args)
    }
    let rfs = {
        ...base,
        renameSync: wrap('renameSync'),
        rmSync: wrap('rmSync'),
        unlinkSync: wrap('unlinkSync'),
        copyFileSync: (...args) => {
            nCopy++
            calls.push({ method: 'copyFileSync', step: cur.step, n: nCopy, args })
            if (plan.copyExist) {
                base.writeFileSync(args[1], 'FOREIGN')
                throw mkErr('EEXIST')
            }
            if (plan.copyFail && plan.copyFail.nth === nCopy) {
                if (plan.copyFail.partial) {
                    base.writeFileSync(args[1], 'PART')
                }
                throw mkErr(plan.copyFail.code)
            }
            return base.copyFileSync(...args)
        },
    }
    let onTrace = (e) => {
        events.push(e)
        if (e.type === 'attempt') {
            cur = { step: e.step, n: e.n }
        }
    }
    return { fs: rfs, onTrace, events, calls }
}


//evOf, 事件之摘要字串(供逐字比對): 'attempt:commit:1'、'retry:commit:2:50:EBUSY'、'leftover:cleanup:EBUSY'、'done:false:rename'
function evOf(e) {
    if (e.type === 'attempt') {
        return `attempt:${e.step}:${e.n}`
    }
    if (e.type === 'retry') {
        return `retry:${e.step}:${e.n}:${e.ms}:${e.code}`
    }
    if (e.type === 'leftover') {
        return `leftover:${e.step}:${e.code}`
    }
    if (e.type === 'done') {
        return `done:${e.ok}:${e.reason}`
    }
    return e.type
}


export { fdBase, mkRoot, rmRoot, put, tree, tmpsIn, holdOpen, holdLocked, mkErr, thrower, counted, mkRig, evOf }
