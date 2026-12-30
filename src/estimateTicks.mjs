import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import range from 'lodash-es/range.js'
import first from 'lodash-es/first.js'
import last from 'lodash-es/last.js'
import sortBy from 'lodash-es/sortBy.js'
import filter from 'lodash-es/filter.js'
import isenum from './isenum.mjs'
import isint from './isint.mjs'
import round from './round.mjs'
import ceil from './ceil.mjs'
import preciseNum from './preciseNum.mjs'
import iseint from './iseint.mjs'
import getOptReader from './_getOptReaderBase.mjs'


let norm = (v, name) => { //name為呼叫端之參數名(rmin或rmax), 僅用於無法正規化(絕對值超出約1e120)時之訊息
    let b = 1
    if (v < 0) {
        b = -1
    }
    v = Math.abs(v)
    let rr = null
    if (v < 0.1) {
        for (let i = 1; i < 16; i++) {
            let r = Math.pow(10, i)
            v *= r
            if (v < 1) {
                rr = {
                    r: 1 / r, //乘值恢復v
                    v: b * v,
                }
                break
            }
        }
    }
    else if (v < 1) {
        return {
            r: 1, //乘值恢復v
            v: b * v,
        }
    }
    else if (v >= 1) {
        for (let i = 1; i < 16; i++) {
            let r = Math.pow(10, i)
            v /= r
            if (v < 1) {
                rr = {
                    r, //乘值恢復v
                    v: b * v,
                }
                break
            }
        }
    }

    if (rr === null) {
        throw errNorm(name)
    }
    return rr
}

//errNorm, 數值過大而得不到刻度之錯誤; name為呼叫端之參數名(rmin或rmax)
let errNorm = (name) => new Error(`invalid ${name}: must be a normalizable number`)

//digOf, 有限數字以十進位(不含指數)書寫所需之小數位數: 由String(v)之最短寫法推得
let digOf = (v) => {
    let [m, e] = String(v).split('e')
    let dec = m.split('.')[1] || ''
    return Math.max(dec.length - Number(e || 0), 0)
}


//genPositions, 預設估計方式之刻度位置: 自中點rngCenter往兩側以間距tickInterval展開, 各刻度取至小數idg位(皆為正規化後之值); tickPositionsTrue為乘回倍率rat(10之irat次方)之實際值, tickDig為其小數位數
let genPositions = (tickNum, tickInterval, rngCenter, idg, rat, irat) => {
    let tickDig = Math.max(idg - irat, 0)
    let tickPositions = []
    let tickPositionsTrue = []
    let tickNumHalf = (tickNum - 1) / 2
    let tMin = rngCenter - tickNumHalf * tickInterval
    for (let i = 0; i < tickNum; i++) {
        let v = tMin + i * tickInterval
        v = round(v, idg)
        tickPositions.push(v)
        tickPositionsTrue.push(round(rat * v, tickDig))
    }
    return { tickPositions, tickPositionsTrue, tickDig }
}


//isEven, 各刻度是否仍等距且間距即tickInterval(容許計算誤差); 取位之位數不足時相鄰刻度會相同或間距不一
let isEven = (tickPositions, tickInterval) => tickPositions.every((v, i) => Math.abs(v - tickPositions[0] - i * tickInterval) < tickInterval * 1e-6)


//ticksOf, 間距為m×10^k時落在[rmin, rmax]之全部刻度: 刻度為n×m×10^k(n為整數), 以十進位字串轉數字(得最接近之雙精度值, 即依間距之小數位數取位之結果), 故判斷是否落在範圍內者即為輸出之值
//  n以BigInt計算: 範圍很窄而數值很大時n可超過安全整數; 個數大於nMax者只回個數不列出; 刻度於雙精度下重複(間距小於可分辨之差)、間距或商不為有限正數者回null(不採用)
let ticksOf = (rmin, rmax, m, k, nMax) => {
    let tickInterval = Number(`${m}e${k}`)
    let q = rmin / tickInterval
    if (![tickInterval, q, rmax / tickInterval].every(Number.isFinite)) { //間距為0時商為無限或NaN
        return null
    }
    let bm = BigInt(m)
    let at = (n) => Number(`${n * bm}e${k}`)

    //lo, 第一個不小於rmin之刻度: 自商之近似值起以倍增之步長夾出範圍再二分(刻度隨n遞增); 不逐一修正: 間距為非正規數時相對誤差大, 商可差至上億
    let one = BigInt(1)
    let lo = BigInt(Math.ceil(q))
    for (let st = one; at(lo) < rmin; st += st) {
        lo += st
    }
    let below = lo - one
    for (let st = one; at(below) >= rmin; st += st) {
        below -= st
    }
    while (lo - below > one) {
        let mid = (lo + below) / BigInt(2)
        if (at(mid) >= rmin) {
            lo = mid
        }
        else {
            below = mid
        }
    }

    //tickPositions, 至多取nMax+1個即足以判定超過
    let tickPositions = []
    for (let n = lo; tickPositions.length <= nMax; n += one) {
        let v = at(n)
        if (v > rmax) {
            break
        }
        if (tickPositions.length > 0 && v === tickPositions[tickPositions.length - 1]) {
            return null
        }
        tickPositions.push(v)
    }
    return { tickInterval, tickPositions, tickDig: Math.max(-k, 0) }
}


//estimateTicksInRange, opt.inRange為true時之估計(R-TICKS-01): 間距為1、2、5乘以10之整數次方, 全部刻度落在[rmin, rmax]; 於個數不超過nMax之間距中取個數最多者, 同個數取間距小者
let estimateTicksInRange = (rmin, rmax, nMax) => {

    //rmin等於rmax, 只有該值本身一個刻度, 間距取其最末位小數之單位(該值必為其整數倍), 小於可表示之最小正數者取該數
    if (rmin === rmax) {
        let tickDig = digOf(rmin)
        return {
            tickNum: 1,
            tickInterval: Number(`1e${-tickDig}`) || Number.MIN_VALUE,
            tickPositions: [rmin === 0 ? 0 : rmin], //-0為0
            tickDig,
        }
    }

    //k0、k1, 10之次方之範圍: 由細(個數必大於nMax)至粗(大於範圍寬度, 其後之刻度皆已含於較細者); 寬度先除以2再相減以免溢位
    let lg = Math.log10(rmax / 2 - rmin / 2) + Math.log10(2)
    if (!Number.isFinite(lg)) {
        lg = Math.log10(rmax - rmin) //寬度為最小之非正規數時除以2得0
    }
    let k0 = Math.floor(lg - Math.log10(nMax + 1)) - 1
    let k1 = Math.ceil(lg) + 1

    //best
    let best = null
    for (let k = k0; k <= k1; k++) {
        for (let m of [1, 2, 5]) {
            let r = ticksOf(rmin, rmax, m, k, nMax)
            if (r === null || r.tickPositions.length > nMax) {
                continue
            }
            if (best === null || r.tickPositions.length > best.tickPositions.length) {
                best = r
            }
        }
    }

    //check, 範圍寬度超過1e308而nMax為1或2時, 所需之間距已超出雙精度可表示之範圍: 沒有刻度
    if (best === null) {
        best = { tickInterval: 1e308, tickPositions: [], tickDig: 0 }
    }

    return {
        tickNum: best.tickPositions.length,
        tickInterval: best.tickInterval,
        tickPositions: best.tickPositions,
        tickDig: best.tickDig,
    }
}


/**
 * 給予最小與最大值，估計適合的繪圖刻度
 *
 * rmin與rmax須為有效數字(isenum: 有限數字，或去頭尾空白後為十進位寫法之數字字串)，其餘(Infinity、'Infinity'、'0x10'、'1e400'、'-'、''、null、包裝物件等)throw。
 * 預設(未給opt.inRange)之刻度涵蓋[rmin, rmax]，故第一個與最後一個刻度常落在範圍之外；繪圖軸兩端固定於rmin與rmax、不容刻度超出者給opt.inRange為true。
 * opt.inRange為true時(R-TICKS-01): 間距只取1、2、5乘以10之整數次方，全部刻度為間距之整數倍且落在[rmin, rmax]，嚴格遞增而不重複；於「個數不超過opt.testTickNums最大值」之間距中取個數最多者，同個數取間距小者。個數可少於opt.testTickNums之最小值；最大值為1，或範圍寬度逾1e308而最大值為2時，可能沒有任何刻度(tickNum為0、tickPositions為[])。rmin等於rmax時只有該值本身一個刻度。相鄰刻度之差小於雙精度可分辨者(範圍只剩數個可表示之值)不採用該間距。
 * tickDig為刻度間距與刻度位置以十進位書寫所需之小數位數上限: 各值以toFixed(tickDig)呈現不會失真，也不會使相鄰刻度相同；數值不需那麼多位者(如tickDig為1之刻度0與1)仍依此呈現即可對齊小數位；超過100者(絕對值極小之範圍)不能用toFixed。
 * 刻度等距，相鄰刻度之差為tickInterval；刻度數量為偶數者之刻度可較間距多需一位小數，此時tickDig隨之多一位。等距指以十進位書寫之值，轉為雙精度後相鄰刻度之差於最後一位可不同(絕對值極小者最明顯)；間距除不盡而數值很大者，刻度經取位而與等距之位置可相差至間距之百萬分之一。
 * 適用範圍(未給opt.inRange時): 絕對值約1e22以下。更大者刻度可能重複、首尾可能因雙精度之誤差而差最後一位以致未涵蓋範圍，選不出刻度時throw(訊息見rmin、rmax)，請改用opt.inRange為true。
 * 有效位數(未給opt.inRange時): rmin等於rmax時tickDig至多計12位有效數字，該值之有效位數更多者以toFixed(tickDig)呈現會捨去其後之位數。
 * 必然之限制(未給opt.inRange時): rmin等於rmax時刻度間距取絕對值之1/10並依其小數位數取整(round之idig上限100)，故刻度間距之小數位數超過100者(絕對值小於約1e-99，有效位數越多越早，12位有效數字時約1e-89，如1e-100、1.234567e-95)，tickInterval會為0、三個刻度位置相同。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/./blob/master/test/estimateTicks.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} rmin 輸入範圍最小值，需為有效數字(數字或數字字串，定義見isenum，不收Infinity與'0x10'等)，否則throw Error('invalid rmin: must be a valid number')；大於rmax時throw Error('invalid rmin: must be <= rmax')；數值過大者依opt.inRange而異：未給時，絕對值約1e24以上而選不出刻度、約1e120以上無法正規化，或rmin等於rmax而外側刻度溢位時，throw Error('invalid rmin: must be a normalizable number')(指rmin與rmax中無法處理或絕對值較大之一)；為true時任何有限數字皆可，不拋此錯
 * @param {Number|String} rmax 輸入範圍最大值，需為有效數字(數字或數字字串，定義見isenum，不收Infinity與'0x10'等)，否則throw Error('invalid rmax: must be a valid number')；數值過大者同rmin，訊息為'invalid rmax: must be a normalizable number'
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Array} [opt.testTickNums=[3, 4, 5]] 輸入可供測試刻度數量陣列，須為非空陣列且各元素為2以上之整數(或其數字字串)，opt.inRange為true時只用其最大值而各元素為正整數即可；任一元素不合即整個改用預設，預設[3, 4, 5]
 * @param {Boolean} [opt.inRange=false] 輸入是否使全部刻度落在[rmin, rmax]之內布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.inRange非布林值或opt.testTickNums無效時提示(每個行程各一次)布林值，預設false
 * @param {Function} [opt.funLog=null] 輸入提示輸出函數，未給則用console.warn，預設null
 * @returns {Object} 回傳繪圖刻度物件，包含刻度數量tickNum、刻度間距tickInterval、刻度位置tickPositions(由小至大)、小數位數tickDig
 * @example
 *
 * let rmin = null
 * let rmax = null
 * let r = null
 *
 * // -4.66~-3.11
 * rmin = -4.66
 * rmax = -3.11
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin -4.66 rmax -3.11 r { tickNum: 3, tickInterval: 0.8, tickPositions: [ -4.7, -3.9, -3.1 ], tickDig: 1 }
 *
 * // 0~0.9
 * rmin = 0
 * rmax = 0.9
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0 rmax 0.9 r { tickNum: 3, tickInterval: 0.5, tickPositions: [ 0, 0.5, 1 ], tickDig: 1 }
 *
 * // 0~1
 * rmin = 0
 * rmax = 1
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0 rmax 1 r { tickNum: 3, tickInterval: 0.5, tickPositions: [ 0, 0.5, 1 ], tickDig: 1 }
 *
 * // 0~99
 * rmin = 0
 * rmax = 99
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0 rmax 99 r { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 }
 *
 * // 0~100
 * rmin = 0
 * rmax = 100
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0 rmax 100 r { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 }
 *
 * // 0.1~0.9
 * rmin = 0.1
 * rmax = 0.9
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.1 rmax 0.9 r { tickNum: 3, tickInterval: 0.4, tickPositions: [ 0.1, 0.5, 0.9 ], tickDig: 1 }
 *
 * // 0.1~1
 * rmin = 0.1
 * rmax = 1
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.1 rmax 1 r { tickNum: 3, tickInterval: 0.5, tickPositions: [ 0, 0.5, 1 ], tickDig: 1 }
 *
 * // 0.1~99
 * rmin = 0.1
 * rmax = 99
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.1 rmax 99 r { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 }
 *
 * // 0.1~100
 * rmin = 0.1
 * rmax = 100
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.1 rmax 100 r { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 }
 *
 * // 0.1~100.1
 * rmin = 0.1
 * rmax = 100.1
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.1 rmax 100.1 r { tickNum: 4, tickInterval: 34, tickPositions: [ 0, 34, 68, 102 ], tickDig: 0 }
 *
 * // 0.89~0.9
 * rmin = 0.89
 * rmax = 0.9
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.89 rmax 0.9 r { tickNum: 3, tickInterval: 0.01, tickPositions: [ 0.88, 0.89, 0.9 ], tickDig: 2 }
 *
 * // 0.89~1
 * rmin = 0.89
 * rmax = 1
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.89 rmax 1 r { tickNum: 3, tickInterval: 0.1, tickPositions: [ 0.8, 0.9, 1 ], tickDig: 1 }
 *
 * // 0.89~99
 * rmin = 0.89
 * rmax = 99
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.89 rmax 99 r { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 }
 *
 * // 0.89~100
 * rmin = 0.89
 * rmax = 100
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.89 rmax 100 r { tickNum: 3, tickInterval: 50, tickPositions: [ 0, 50, 100 ], tickDig: 0 }
 *
 * // 0.89~100.89
 * rmin = 0.89
 * rmax = 100.89
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 0.89 rmax 100.89 r { tickNum: 4, tickInterval: 34, tickPositions: [ 0, 34, 68, 102 ], tickDig: 0 }
 *
 * // 50.89~99
 * rmin = 50.89
 * rmax = 99
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 50.89 rmax 99 r { tickNum: 3, tickInterval: 25, tickPositions: [ 50, 75, 100 ], tickDig: 0 }
 *
 * // 50.89~100
 * rmin = 50.89
 * rmax = 100
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 50.89 rmax 100 r { tickNum: 3, tickInterval: 25, tickPositions: [ 50, 75, 100 ], tickDig: 0 }
 *
 * // 90.89~99
 * rmin = 90.89
 * rmax = 99
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 90.89 rmax 99 r { tickNum: 4, tickInterval: 3, tickPositions: [ 90, 93, 96, 99 ], tickDig: 0 }
 *
 * // 90.89~100
 * rmin = 90.89
 * rmax = 100
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 90.89 rmax 100 r { tickNum: 3, tickInterval: 5, tickPositions: [ 90, 95, 100 ], tickDig: 0 }
 *
 * // 98.9~99
 * rmin = 98.9
 * rmax = 99
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 98.9 rmax 99 r { tickNum: 3, tickInterval: 1, tickPositions: [ 98, 99, 100 ], tickDig: 0 }
 *
 * // 98.9~100
 * rmin = 98.9
 * rmax = 100
 * r = estimateTicks(rmin, rmax)
 * console.log('rmin', rmin, 'rmax', rmax, 'r', r)
 * // => rmin 98.9 rmax 100 r { tickNum: 3, tickInterval: 1, tickPositions: [ 98, 99, 100 ], tickDig: 0 }
 *
 * // 全部刻度落在範圍內
 * console.log(estimateTicks(-4.66, -3.11, { inRange: true }))
 * // => { tickNum: 3, tickInterval: 0.5, tickPositions: [ -4.5, -4, -3.5 ], tickDig: 1 }
 * console.log(estimateTicks(0, 99, { inRange: true }))
 * // => { tickNum: 5, tickInterval: 20, tickPositions: [ 0, 20, 40, 60, 80 ], tickDig: 0 }
 * console.log(estimateTicks(0, 99, { inRange: true, testTickNums: [3] }))
 * // => { tickNum: 2, tickInterval: 50, tickPositions: [ 0, 50 ], tickDig: 0 }
 * console.log(estimateTicks(0.25, 0.25, { inRange: true }))
 * // => { tickNum: 1, tickInterval: 0.01, tickPositions: [ 0.25 ], tickDig: 2 }
 *
 */
function estimateTicks(rmin, rmax, opt = {}) {

    //check rmin
    if (!isenum(rmin)) {
        throw new Error(`invalid rmin: must be a valid number`)
    }
    rmin = Number(rmin) //檢測之值即為使用之值(去頭尾空白後Number)

    //check rmax
    if (!isenum(rmax)) {
        throw new Error(`invalid rmax: must be a valid number`)
    }
    rmax = Number(rmax)

    //inRange, 刻度全部落在範圍內; 於此先行處理, 其餘維持原估計方式
    let rd = getOptReader('wsemi estimateTicks', opt)
    if (rd('inRange', false, (v) => typeof v === 'boolean', 'a boolean', 'false')) {
        if (rmin > rmax) {
            throw new Error(`invalid rmin: must be <= rmax`)
        }
        let spec = { check: (v) => iseint(v, { min: 1 }), desc: 'a positive integer', min: 1 }
        let nums = rd.arr('testTickNums', [3, 4, 5], spec, 'a non-empty array of positive integers', '[3, 4, 5]')
        return estimateTicksInRange(rmin, rmax, nums.reduce((r, v) => Math.max(r, Number(v)), 0))
    }

    //check rmin=rmax
    if (rmin === rmax) {
        let tickInterval = null
        if (rmin === 0) {
            tickInterval = 1
        }
        else {
            tickInterval = Math.abs(rmin / 10)
        }
        let tickDig = preciseNum(tickInterval, { returnDigit: true })
        // console.log('tickDig', tickDig)
        tickInterval = round(tickInterval, tickDig)
        let tickPositions = [rmin - tickInterval, rmin, rmin + tickInterval]
        if (!tickPositions.every(Number.isFinite)) { //接近雙精度上限者, 外側之刻度溢位
            throw errNorm(rmin < 0 ? 'rmin' : 'rmax')
        }
        return {
            tickNum: 3,
            tickInterval,
            tickPositions,
            tickDig,
        }
    }

    //check rmin>rmax
    if (rmin > rmax) {
        throw new Error(`invalid rmin: must be <= rmax`)
    }

    //testTickNums, 至少2個刻度才可能涵蓋範圍; 取原值而不轉數字, 使有效者之結果不變
    let spec = { check: (v) => iseint(v, { min: 2 }), desc: 'an integer of at least 2', min: 1 }
    let testTickNums = rd.arr('testTickNums', [3, 4, 5], spec, 'a non-empty array of integers of at least 2', '[3, 4, 5]')

    let vmin = rmin
    let vmax = rmax
    // console.log('vmin', vmin)
    // console.log('vmax', vmax)

    let nmMin = norm(vmin, 'rmin')
    let nmMax = norm(vmax, 'rmax')
    let rat = Math.max(nmMin.r, nmMax.r)
    let irat = Math.log10(rat)
    // console.log('rat', rat, 'irat', irat, 'nmMin.r', nmMin.r, 'nmMax.r', nmMax.r)

    let yMin = vmin / rat
    let yMax = vmax / rat
    // console.log('yMin', yMin)
    // console.log('yMax', yMax)

    let yCenter = (yMin + yMax) / 2
    // console.log('yCenter', yCenter)

    let yRng = yMax - yMin
    // console.log('yRng', yRng)

    //pickTicks, 產生各種刻度數量、小數位數、間距與中點之組合, 取適應函數值最小者
    let pickTicks = (useMore) => {
        let tks = []
        each(testTickNums, (tickNum) => {
            // console.log('tickNum', tickNum)

            let yIntrv = yRng / (tickNum - 1)
            // console.log('yIntrv', yIntrv)
            // let yIntrvStr = preciseNum(yIntrv)
            // console.log('yIntrvStr', yIntrvStr)
            let yIntrvIdg = preciseNum(yIntrv, { returnDigit: true })
            // console.log('yIntrvIdg', yIntrvIdg)

            //限制yIntrvIdg, 因數據已正規化, 只選擇小數位2位以內去測試
            yIntrvIdg = Math.min(yIntrvIdg, 2)

            //testIdgs
            let testIdgs = range(yIntrvIdg, -1, -1)
            // console.log('testIdgs', testIdgs)

            each(testIdgs, (idg) => {
                // console.log('idg', idg)

                //idgTrue
                let idgTrue = idg - irat
                idgTrue = Math.max(idgTrue, 0)
                // console.log('idgTrue', idgTrue)

                //間距取指定位數之大值
                let testTickInterval = ceil(yIntrv, idg)
                // console.log('testTickInterval', testTickInterval)

                //testTickIntervalDown
                let testTickIntervalDown = testTickInterval - 1 / Math.pow(10, idg)
                testTickIntervalDown = round(testTickIntervalDown, idg)
                // console.log('testTickIntervalDown', testTickIntervalDown)

                //testTickIntervalUp
                let testTickIntervalUp = testTickInterval + 1 / Math.pow(10, idg)
                testTickIntervalUp = round(testTickIntervalUp, idg)
                // console.log('testTickIntervalUp', testTickIntervalUp)

                //testTickIntervals, 添加上下同小數位數之間距
                let testTickIntervals = [
                    testTickIntervalDown,
                    testTickInterval,
                    testTickIntervalUp,
                ]
                testTickIntervals = filter(testTickIntervals, (v) => {
                    return v > 0
                })
                // console.log('testTickIntervals', testTickIntervals)

                //重新指定數據中點
                let testCenter = round(yCenter, idg)
                // console.log('testCenter', testCenter)

                //testCenterDown
                let testCenterDown = testCenter - 1 / Math.pow(10, idg)
                testCenterDown = round(testCenterDown, idg)
                // console.log('testCenterDown', testCenterDown)

                //testCenterUp
                let testCenterUp = testCenter + 1 / Math.pow(10, idg)
                testCenterUp = round(testCenterUp, idg)
                // console.log('testCenterUp', testCenterUp)

                //testCenters, 添加上下同小數位數之數據中點
                let testCenters = [
                    testCenterDown,
                    testCenter,
                    testCenterUp,
                ]
                // console.log('testCenters', testCenters)

                each(testTickIntervals, (tickInterval) => {

                    //tickIntervalTrue
                    let tickIntervalTrue = rat * tickInterval
                    tickIntervalTrue = round(tickIntervalTrue, idgTrue)
                    // console.log('tickIntervalTrue', tickIntervalTrue)

                    each(testCenters, (rngCenter) => {

                        //tickPositions, tickPositionsTrue
                        let { tickPositions, tickPositionsTrue, tickDig } = genPositions(tickNum, tickInterval, rngCenter, idg, rat, irat)

                        //useMore, 取位後不等距者改多取一位小數
                        if (useMore && !isEven(tickPositionsTrue, tickIntervalTrue)) {
                            ({ tickPositions, tickPositionsTrue, tickDig } = genPositions(tickNum, tickInterval, rngCenter, idg + 1, rat, irat))
                        }
                        // console.log('tickPositions', tickPositions)

                        //minTick
                        let minTick = first(tickPositions)
                        // console.log('minTick', minTick)

                        //maxTick
                        let maxTick = last(tickPositions)
                        // console.log('maxTick', maxTick)

                        //check
                        if (minTick > yMin || maxTick < yMax) {
                            return true //跳出換下一個
                        }

                        //overMin
                        let overMin = (yMin - minTick) / yRng
                        // console.log('overMin', overMin)

                        //overMax
                        let overMax = (maxTick - yMax) / yRng
                        // console.log('overMax', overMax)

                        //rd
                        let rd = (overMin + overMax) / 2
                        // console.log('rd', rd)

                        //numInt, 真實刻度值為整數時, 降低權重
                        let numInt = 0
                        each(tickPositionsTrue, (v) => {
                            if (isint(v)) {
                                numInt++
                            }
                        })
                        let ratInt = numInt / tickNum
                        // console.log('numInt', numInt)
                        // console.log('ratInt', ratInt)

                        //num0, 正規化刻度值為0時, 降低權重
                        let num0 = 0
                        each(tickPositions, (v) => {
                            if (v === 0) {
                                num0++
                            }
                        })
                        let rat0 = num0 / tickNum
                        // console.log('num0', num0)
                        // console.log('rat0', rat0)

                        //num5, 正規化刻度值為5,50,500...等序列時, 降低權重
                        let num5 = 0
                        each(tickPositions, (v) => {
                            if (v === 0.5) {
                                num5++
                            }
                        })
                        let rat5 = num5 / tickNum
                        // console.log('num5', num5)
                        // console.log('rat5', rat5)

                        //num10, 正規化刻度值為10,100,1000...等序列時, 降低權重
                        let num10 = 0
                        each(tickPositions, (v) => {
                            if (v === 1) {
                                num10++
                            }
                        })
                        let rat10 = num10 / tickNum
                        // console.log('num10', num10)
                        // console.log('rat10', rat10)

                        //fitness, 適應函數值
                        let fitness = rd + (idg * 0.2) + (tickNum * 0.1) + (overMin * 1.5) + (overMax * 1.5) + (1 - ratInt * 0.25) + (1 - rat0 * 0.4) + (1 - rat5 * 0.3) + (1 - rat10 * 0.3)

                        //tk
                        let tk = {
                            diff: rd,
                            rngCenter,
                            numInt,
                            ratInt,
                            num0,
                            rat0,
                            num5,
                            rat5,
                            num10,
                            rat10,
                            overMin,
                            overMax,
                            fitness,
                            idg,
                            tickNum,
                            _tickDig: idg,
                            // __tickInterval: yIntrv,
                            _tickInterval: tickInterval,
                            _tickPositions: tickPositions,
                            tickDig,
                            tickInterval: tickIntervalTrue,
                            tickPositions: tickPositionsTrue,
                        }
                        // console.log('tk', tk)

                        //push
                        tks.push(tk)

                    })

                })

            })

        })
        // console.log('tks', tks)

        //sortBy
        tks = sortBy(tks, 'fitness')
        // console.log('tks(sortBy)', tks)

        //tk
        let tk = get(tks, 0)
        // console.log('tk', tk)

        //check, 絕對值約1e24以上者, 各組合之刻度可能因雙精度之誤差而皆不涵蓋範圍
        if (tk === undefined) {
            throw errNorm(Math.abs(rmin) > Math.abs(rmax) ? 'rmin' : 'rmax')
        }

        return {
            tickNum: tk.tickNum,
            tickInterval: tk.tickInterval,
            tickPositions: tk.tickPositions,
            tickDig: tk.tickDig,
        }
    }

    //刻度數量為偶數時首個刻度為中點減半個間距, 可較間距多需一位小數, 依原位數取位會使相鄰刻度相同或間距不一: 選到者有此情形才重選, 使此類組合多取一位小數(R-TICKS-01規則7)
    let r = pickTicks(false)
    return isEven(r.tickPositions, r.tickInterval) ? r : pickTicks(true)
}


export default estimateTicks
