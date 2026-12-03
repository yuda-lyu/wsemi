//clearXssLenRunner.mjs: 於限額子行程執行 clearXSS 之極大length案例(R-OBJ-ITER-01), 修前之實作會迭代length次並逐一建立屬性而耗盡記憶體崩潰
//  約定同runChildCase: node [--expose-gc] [--max-old-space-size=N] clearXssLenRunner.mjs <caseName>, 結果以一行'@@R@@'開頭之JSON輸出至stdout
//  caseName: 'len:<數字>'(頂層物件{length,a})、'nest:<數字>'(巢狀於物件與陣列內之{length,a})、'keys:<數字>'(length極大且另有100個自有鍵)、
//  'tag:<數字>'(以Symbol.toStringTag偽稱Array之物件{length,a}: isarr為真而非真陣列, 不得依length迭代)
import clearXSS from '../../src/clearXSS.mjs'


let x = '<script>alert(1)</script>'
let fx = '&lt;script>alert(1)&lt;/script>'

//heapUsed與耗時, 先呼叫一次載入js-xss並gc, 使增量只反映該次clearXSS
//  第167項: 另量同一行程內同種類小length(16)之CPU時間(cpuSmall, 行程user+system微秒, 取3次最小)與受測length之CPU時間(cpuBig), 供測試比較複雜度(不以牆鐘門檻); 小length之量測置於heapMB量測之後, 不汙染heapMB
function measure(build, len) {
    clearXSS({ b: x })
    let inp = build(len)
    if (typeof global.gc === 'function') {
        global.gc()
    }
    let h0 = process.memoryUsage().heapUsed
    let t0 = process.hrtime.bigint()
    let c0 = process.cpuUsage()
    let r = clearXSS(inp)
    let cu = process.cpuUsage(c0)
    let cpuBig = cu.user + cu.system
    let ms = Number(process.hrtime.bigint() - t0) / 1e6
    let heapMB = (process.memoryUsage().heapUsed - h0) / 1048576
    let cpuSmall = Infinity
    for (let i = 0; i < 3; i++) {
        let small = build(16)
        let c = process.cpuUsage()
        clearXSS(small)
        let d = process.cpuUsage(c)
        cpuSmall = Math.min(cpuSmall, d.user + d.system)
    }
    return { r, ms, cpuSmall, cpuBig, heapMB }
}

let caseName = process.argv[2] || ''
let [kind, sn] = caseName.split(':')
let len = Number(sn)
let build
if (kind === 'len') {
    build = (n) => ({ length: n, a: x })
}
else if (kind === 'tag') {
    build = (n) => ({ [Symbol.toStringTag]: 'Array', length: n, a: x })
}
else if (kind === 'nest') {
    build = (n) => ({ p: [{ q: { length: n, a: x } }], b: x })
}
else if (kind === 'keys') {
    build = (n) => {
        let o = { length: n }
        for (let i = 0; i < 100; i++) {
            o['k' + i] = x
        }
        return o
    }
}
else {
    throw new Error('unknown case: ' + caseName)
}

let { r, ms, cpuSmall, cpuBig, heapMB } = measure(build, len)

let out = { kind, len, ms, cpuSmall, cpuBig, heapMB, keys: Object.keys(r), hasIndexKeys: false, cleaned: false, lengthKept: false }
if (kind === 'len' || kind === 'tag') {
    out.cleaned = r.a === fx
    out.lengthKept = r.length === len
}
else if (kind === 'nest') {
    out.cleaned = r.b === fx && r.p[0].q.a === fx
    out.lengthKept = r.p[0].q.length === len
    out.keys = Object.keys(r.p[0].q)
}
else {
    out.cleaned = Object.keys(r).filter((k) => k !== 'length').every((k) => r[k] === fx)
    out.lengthKept = r.length === len
}
out.hasIndexKeys = out.keys.some((k) => /^\d+$/.test(k))
console.log('@@R@@' + JSON.stringify(out))
