import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'


//fsLockRacer.mjs: fsLockKit.mjs之race所起之競爭方, 反覆取得、於標記檔寫入自己之識別、持有0至4毫秒、核對標記未被他方改寫、釋放
//  用法: fork(fsLockRacer.mjs, [src資料夾, 鎖資料夾, 標記檔, 識別]); 每次取得回報{ prev, kept, took }, 未取得或釋放失敗者回報{ code }(占用不回報)
let [fdSrc, fdLock, fpMark, id] = process.argv.slice(2)
let fsAcquireLock = (await import(pathToFileURL(path.join(path.resolve(fdSrc), 'fsAcquireLock.mjs')).href)).default


//io, 標記檔之讀寫(Windows上他方正在讀寫時短暫失敗者再試)
let io = (f) => {
    for (let i = 0; ; i++) {
        try {
            return f()
        }
        catch (err) {
            if (i >= 200) {
                throw err
            }
        }
    }
}


let once = () => {
    let r = fsAcquireLock(fdLock, { waitMs: Math.random() < 0.5 ? 0 : 200 })
    if (r.success !== 'locked') {
        let code = r.error.code || String(r.error)
        if (code !== 'E_LOCKED') {
            process.send({ code })
        }
        return
    }
    let prev = io(() => fs.readFileSync(fpMark, 'utf8'))
    io(() => fs.writeFileSync(fpMark, id))
    let t = performance.now()
    let ms = Math.random() * 4
    while (performance.now() - t < ms) {} // eslint-disable-line no-empty
    let kept = io(() => fs.readFileSync(fpMark, 'utf8')) === id
    if (kept) {
        io(() => fs.writeFileSync(fpMark, ''))
    }
    let took = r.took.length
    let e = r.release().error
    process.send({ prev, kept, took })
    if (e) {
        process.send({ code: e.code })
    }
}


process.on('disconnect', () => process.exit(0))
let run = () => {
    once()
    setImmediate(run)
}
run()
