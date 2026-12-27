import crypto from 'crypto'


//estimateTicks未給opt.inRange時「原已等距者輸出不變」之對照(R-TICKS-01規則7): 固定種子之輸入與輸出之摘要; 對照值由1.9.128產生
//  摘要之數值取12位有效數字, 不受各版執行環境之對數與次方末位差異影響


//cases, 固定種子之輸入: 整數、一位小數、各量級之範圍, 刻度個數為預設或指定
function cases() {
    let seed = 20261227
    let rnd = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648
        return seed / 2147483648
    }
    let pick = (a) => a[Math.floor(rnd() * a.length)]
    let gens = [
        () => Math.floor(rnd() * 200) - 100,
        () => Math.floor(rnd() * 20) - 10,
        () => Math.round(rnd() * 1000) / 10 - 50,
        () => (rnd() - 0.5) * 10 ** Math.floor(rnd() * 12 - 6),
    ]
    let nums = [undefined, undefined, undefined, [3], [5], [3, 5], [4, 5, 6], [7], [2, 3]]
    let r = []
    while (r.length < 1600) {
        let g = pick(gens)
        let a = g()
        let b = g()
        let ns = pick(nums)
        if (a !== b) {
            r.push([Math.min(a, b), Math.max(a, b), ns === undefined ? undefined : { testTickNums: ns }])
        }
    }
    return r
}


//digest, 每100組一個摘要(略過skip所列之序號), 不同時可知在哪一段
function digest(estimateTicks, cs, skip) {
    let ss = new Set(skip)
    let p = (v) => Number(v.toPrecision(12))
    let r = []
    for (let from = 0; from < cs.length; from += 100) {
        let h = crypto.createHash('sha256')
        for (let i = from; i < from + 100; i++) {
            if (!ss.has(i)) {
                let t = estimateTicks(...cs[i])
                h.update(`${i} ${t.tickNum} ${p(t.tickInterval)} ${t.tickPositions.map(p).join(',')} ${t.tickDig}\n`)
            }
        }
        r.push(h.digest('hex').slice(0, 12))
    }
    return r
}


//SKIP, 1.9.128於該組之刻度重複或不等距者(規則7所修正), 不比對
let SKIP = [
    0, 22, 24, 55, 64, 90, 91, 108, 115, 135, 158, 164, 177, 181, 182, 226, 231, 232, 262, 274, 279, 295, 317, 318, 324, 327, 347, 352, 374, 387,
    395, 414, 434, 458, 459, 462, 475, 494, 515, 522, 524, 556, 559, 585, 588, 619, 620, 622, 629, 630, 634, 665, 683, 688, 702, 715, 720, 724, 734, 750,
    761, 779, 783, 789, 812, 817, 838, 842, 843, 848, 885, 907, 927, 939, 947, 948, 961, 988, 1016, 1019, 1032, 1033, 1060, 1078, 1130, 1137, 1143, 1158, 1160, 1163,
    1196, 1209, 1241, 1252, 1264, 1286, 1295, 1320, 1351, 1352, 1354, 1368, 1369, 1387, 1406, 1431, 1432, 1433, 1443, 1458, 1461, 1499, 1512, 1517, 1521, 1586, 1599,
]


//DIGESTS, 1.9.128之輸出之摘要
let DIGESTS = [
    'c4a2382432e1', 'dc7302cc9ff2', '5f34aafbc057', 'cd67ae51aed8', '82d99b8834e6', '4921588fd5c6', '5bb5c0c0463c', '6782029aa8fc',
    'a6765eeb7915', '9e94b6b69df3', 'e15f5c570339', '07fa34feba96', 'd2258be780cc', '288e37ad65a7', '8036b4f3ee1e', 'df3ab54629df',
]


export { cases, digest, SKIP, DIGESTS }
