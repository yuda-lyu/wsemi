//fsWatchFileClearRunner.mjs: 於子行程監看剛寫入之檔(第1參數為其路徑), 開始等待寫入完成(hold)後即clear, 回報監看結束(closed)後尚存之計時器數
//  結果以一行'@@R@@'開頭之JSON輸出(runChildCase之約定). WSEMI_WATCHFILE_SRC可指定src資料夾(供變異驗證)
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

let fdSrc = process.env.WSEMI_WATCHFILE_SRC || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src')
let fsWatchFile = (await import(pathToFileURL(path.join(fdSrc, 'fsWatchFile.mjs')).href)).default

let count = () => process.getActiveResourcesInfo().filter((s) => s === 'Timeout').length

let guard = setTimeout(() => process.exit(3), 25000) //防懸置, 不計入
let kinds = []
let waits = {}
let wait = (type) => new Promise((resolve) => {
    waits[type] = resolve
})
let onHold = wait('hold')
let onReady = wait('ready')
let onClosed = wait('closed')
let ev = fsWatchFile(process.argv[2], {
    timeInterval: 20,
    onTrace: (e) => {
        if (waits[e.type]) {
            waits[e.type](true)
        }
    },
})
ev.on('change', (m) => kinds.push(m.type))

let held = await onHold
await onReady
let base = 2 //guard與fsWatchFile之輪詢計時器
let timersHeld = count() - base //等待寫入完成者

ev.clear()
await onClosed
let timers = count() - 1 //guard

clearTimeout(guard)
console.log(`@@R@@${JSON.stringify({ held, timersHeld, timers, kinds })}`)
