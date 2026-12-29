//pmQueue於沒有setImmediate之環境之子行程執行器(測試工具); 用法 node pmQueueYieldRunner.mjs <案名>
//  channelThrow: MessageChannel之建構式拋錯, 印作業與後續處理之次序及setTimeout之次數
//  channelExit: 以MessageChannel讓出, 全部作業完成後不另結束行程(行程須自行結束)

let name = process.argv[2]
globalThis.setImmediate = undefined

let nTimer = 0
if (name === 'channelThrow') {
    globalThis.MessageChannel = class {
        constructor() {
            throw new Error('not available')
        }
    }
    let real = globalThis.setTimeout
    globalThis.setTimeout = (...a) => {
        nTimer += 1
        return real(...a)
    }
}

let pmQueue = (await import('../../src/pmQueue.mjs')).default

if (name === 'channelThrow') {
    let ms = []
    let q = pmQueue(1)
    await Promise.all(['a', 'b', 'c', 'd'].map((k) => {
        return q(async () => {
            ms.push(`start ${k}`)
            return k
        }).then((v) => v).then((v) => ms.push(`then ${v}`))
    }))
    process.stdout.write(JSON.stringify({ ORDER: ms, nTimer }))
}
else {
    let q = pmQueue(1)
    let n = 0
    for (let i = 0; i < 300; i++) {
        q(async () => {
            n += 1
        }).then(() => {
            if (n === 300) {
                process.stdout.write(`done ${n}`)
            }
        })
    }
}
