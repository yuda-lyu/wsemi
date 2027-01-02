import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads'
import { pathToFileURL, fileURLToPath } from 'url'


//fsLockChild.mjs: fsAcquireLock測試之另一方(子行程或執行緒), 依父行程經IPC所給之指令執行並回覆結果; 由fsLockKit.mjs起動
//  用法: fork(fsLockChild.mjs, [src資料夾]); 指令為{ id, op, ...引數 }, 回覆為{ id, r }或{ id, err }, 父行程斷線即結束
//  以執行緒起動者(workerData.fd)取得後回報結果即停住, 由父執行緒terminate


let THIS = fileURLToPath(import.meta.url)


//plainErr, 錯誤轉可傳遞之純值
let plainErr = (e) => (e instanceof Error ? { message: e.message, code: e.code } : e)


//plain, 取得之結果轉可傳遞之純值(不含isHeld、release)
let plain = (r) => {
    let o = { ...r }
    delete o.isHeld
    delete o.release
    if ('error' in o) {
        o.error = plainErr(o.error)
    }
    return o
}


//load, 載入被測函數(src資料夾可指定, 供以改壞之版本驗證探測方式)
let load = async (fdSrc) => (await import(pathToFileURL(path.join(fdSrc, 'fsAcquireLock.mjs')).href)).default


//spin, 同步佔住執行緒ms毫秒
let spin = (ms) => {
    let t = performance.now()
    while (performance.now() - t < ms) {} // eslint-disable-line no-empty
}


async function main() {
    let fdSrc = path.resolve(process.argv[2])
    let fsAcquireLock = await load(fdSrc)
    let h = null
    let workers = []

    let ops = {

        //acquire, 取得並保留handle
        acquire: ({ fd, opt }) => {
            let r = fsAcquireLock(fd, opt)
            if (r.success === 'locked') {
                h = r
            }
            return plain(r)
        },

        isHeld: () => h.isHeld(),
        release: () => {
            let r = h.release()
            return 'error' in r ? { error: plainErr(r.error) } : r
        },

        //drop, 丟棄全部參照後強制回收數次, 回傳可否強制回收(須以--expose-gc起動)
        drop: async () => {
            h = null
            for (let i = 0; i < 5; i++) {
                globalThis.gc()
                await new Promise((resolve) => setTimeout(resolve, 20))
            }
            return typeof globalThis.gc
        },

        //spin, 先回覆再佔住執行緒
        spin: ({ ms }) => {
            setImmediate(() => spin(ms))
            return 'spinning'
        },

        //grandchild, 起一個與本行程無關之長駐行程, 回傳其編號(由測試端結束)
        grandchild: () => {
            let cp = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore', windowsHide: true })
            cp.unref()
            return cp.pid
        },

        //thread, 起一個執行緒取得該鎖; terminate, 終止全部執行緒
        thread: ({ fd }) => new Promise((resolve, reject) => {
            let w = new Worker(THIS, { workerData: { fd, fdSrc } })
            workers.push(w)
            w.once('message', resolve)
            w.once('error', reject)
        }),
        terminate: async () => {
            for (let w of workers.splice(0)) {
                await w.terminate()
            }
            return 'terminated'
        },

        //tryAt, 至指定之時刻(毫秒時間戳)才嘗試一次, 取得者立即釋放, 回傳{ got, code, took }
        tryAt: ({ fd, at }) => {
            while (Date.now() < at) {} // eslint-disable-line no-empty
            let r = fsAcquireLock(fd)
            if (r.success !== 'locked') {
                return { got: false, code: plainErr(r.error).code }
            }
            let e = r.release().error
            return { got: true, took: r.took, code: e === undefined ? null : plainErr(e).code }
        },

        //tryMany, 連續取放n次, 回傳未成功者之代碼
        tryMany: ({ fd, n }) => {
            let bad = []
            for (let i = 0; i < n; i++) {
                let r = fsAcquireLock(fd)
                let e = r.error || r.release().error
                if (e) {
                    bad.push(plainErr(e).code || plainErr(e))
                }
            }
            return bad
        },

        //loop, 反覆執行直到旗標檔出現: kind為'peek'者查看現況, 'read'者讀取指定檔; 先回覆再開始, 結束後以stopped取次數
        loop: ({ kind, fd, fp, fpStop }) => {
            setImmediate(() => {
                let n = 0
                while (!fs.existsSync(fpStop)) {
                    for (let i = 0; i < 20; i++) {
                        if (kind === 'peek') {
                            fsAcquireLock(fd, { peek: true })
                            n++
                            continue
                        }
                        try {
                            fs.readFileSync(fp)
                            n++
                        }
                        catch (err) {} //不存在或占用者不計
                    }
                }
                count = n
            })
            return 'started'
        },
        stopped: () => count,

        //readFile, 於本行程內開啟再關閉檔案
        readFile: ({ fp }) => {
            try {
                return fs.readFileSync(fp).length
            }
            catch (err) {
                return err.code
            }
        },

        pid: () => process.pid,
        exit: () => process.exit(0), //不釋放而正常結束
    }
    let count = null

    process.on('message', async (m) => {
        try {
            process.send({ id: m.id, r: await ops[m.op](m) })
        }
        catch (err) {
            process.send({ id: m.id, err: String(err && err.stack) })
        }
    })
    process.on('disconnect', () => process.exit(0))
    process.send({ id: 0, r: 'ready' })
}


if (isMainThread) {
    await main()
}
else {
    let fsAcquireLock = await load(workerData.fdSrc)
    parentPort.postMessage(plain(fsAcquireLock(workerData.fd)))
    setInterval(() => {}, 1000)
}
