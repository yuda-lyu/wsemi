//ticksRef, estimateTicks之opt.inRange之獨立參考解(R-TICKS-01): 依定義窮舉, 全程以BigInt之十進位定點整數運算, 不用浮點除法與對數
//  定義: 間距為m×10^k(m為1、2、5), 刻度為其整數倍; 於個數不超過nMax之間距中取個數最多者, 同個數取間距小者
//  範圍之兩端取其最短十進位寫法之值; 刻度是否在範圍內以十進位值比較. 與「刻度轉成雙精度後再比較」只在範圍窄到雙精度解析度時才會不同, 故只用於寬度相對於絕對值不小於約1e-12之範圍


//toFixedInt, 有限數字之最短十進位寫法 × 10^scale 之BigInt; scale須足以消去全部小數
let toFixedInt = (v, scale) => {
    let m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(v))
    let frac = m[3] || ''
    let e = Number(m[4] || 0) - frac.length + scale
    if (e < 0) {
        throw new Error('scale is too small')
    }
    let n = BigInt(m[2] + frac) * BigInt(10) ** BigInt(e)
    return m[1] === '-' ? -n : n
}


//floorDiv、ceilDiv, 整數除法(d為正)之向下、向上取整
let floorDiv = (a, d) => {
    let q = a / d
    return a % d < BigInt(0) ? q - BigInt(1) : q
}
let ceilDiv = (a, d) => -floorDiv(-a, d)


//toDecimal, 定點整數轉十進位字串
let toDecimal = (n, scale) => {
    let neg = n < BigInt(0)
    let s = String(neg ? -n : n).padStart(scale + 1, '0')
    let i = s.slice(0, s.length - scale)
    let f = s.slice(s.length - scale).replace(/0+$/, '')
    return `${neg ? '-' : ''}${i}${f === '' ? '' : `.${f}`}`
}


/**
 * @param {Number} rmin 輸入範圍最小值
 * @param {Number} rmax 輸入範圍最大值, 須大於rmin
 * @param {Number} nMax 輸入刻度個數上限
 * @param {Object} [opt={}] 輸入設定物件; scale為定點小數位數(預設60), kMin、kMax為窮舉之10之次方範圍(預設-40至20)
 * @returns {Object} 回傳{ tickNum, tickInterval, tickPositions, tickDig }
 */
function ticksRef(rmin, rmax, nMax, opt = {}) {
    let { scale = 60, kMin = -40, kMax = 20 } = opt
    let a = toFixedInt(rmin, scale)
    let b = toFixedInt(rmax, scale)
    let best = null
    for (let k = kMin; k <= kMax; k++) {
        for (let m of [1, 2, 5]) {
            let d = BigInt(m) * BigInt(10) ** BigInt(scale + k)
            let lo = ceilDiv(a, d)
            let num = floorDiv(b, d) - lo + BigInt(1)
            if (num > BigInt(nMax)) {
                continue
            }
            if (best === null || num > best.num) {
                best = { num, lo, d, k }
            }
        }
    }
    let ps = []
    for (let i = 0; i < Number(best.num); i++) {
        ps.push(Number(toDecimal((best.lo + BigInt(i)) * best.d, scale)))
    }
    return {
        tickNum: ps.length,
        tickInterval: Number(toDecimal(best.d, scale)),
        tickPositions: ps,
        tickDig: Math.max(-best.k, 0),
    }
}


export default ticksRef
