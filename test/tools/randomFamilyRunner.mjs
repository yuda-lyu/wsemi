//random系共用串流之子行程執行器: 先固定時鐘, 再載入random.mjs與其上之4個函數(新行程, 模組未被他人取用), 依固定順序取值後以JSON輸出
//  參數: argv[2]為固定之毫秒時間戳
let t = Number(process.argv[2])
let RealDate = globalThis.Date
globalThis.Date = class extends RealDate {
    constructor(...args) {
        super(...(args.length > 0 ? args : [t]))
    }

    static now() {
        return t
    }
}

let random = (await import('../../src/random.mjs')).default
let randomRange = (await import('../../src/randomRange.mjs')).default
let randomsRange = (await import('../../src/randomsRange.mjs')).default
let randomIntRange = (await import('../../src/randomIntRange.mjs')).default
let randomIntsRange = (await import('../../src/randomIntsRange.mjs')).default
globalThis.Date = RealDate

let r = {
    random: [random(), random(), random()],
    randomRange: randomRange(12.3, 456.7),
    randomsRange: randomsRange(0, 1, 30000),
    randomIntRange: randomIntRange(0, 9),
    randomIntsRange: randomIntsRange(10, 20, 5),
    randomsRangeAfter: randomsRange(12.3, 456.7, 4),
}
process.stdout.write(JSON.stringify(r))
