import isenum from './isenum.mjs'
import optVal from './_optVal.mjs'


//num: opt類參數(JSDoc [num=2]), 有效整數且為個數(iseint, use: 'count', min: 1), 非預期(含0、負數、小數、Infinity、'0x4'、包裝物件、超出個數範圍)改用預設2; 位置參數無opt物件可帶debug, 故不警告
let RULE_NUM = { fn: 'rang', name: 'num', kind: 'eint', chk: { use: 'count', min: 1 } }


/**
 * 依照起訖值與切分數量產生陣列，切分數量代表間隔數量，故切3份時包含起訖點就會有4點
 *
 * rStart與rEnd為必須參數，須為有效數字(isenum，數字字串亦可，去頭尾空白後取值)，無效(含Infinity、NaN、'0x10'、包裝物件、非數字字串)回傳[]；
 * num為opt類參數(預設2)，須為有效整數且為個數(1~4294967295)，非預期之輸入(0、負數、小數、Infinity、'0x4'、包裝物件等)視為未給而改用預設2，不報錯
 * 兩端皆有效但計算結果溢位(如rang(-Number.MAX_VALUE, Number.MAX_VALUE)之間隔溢位為Infinity)，結果元素不為有效數字，回傳[]
 * 首末兩點即為rStart與rEnd(無捨入誤差)，中間各點由兩端算出而不逐點累加，誤差不隨點數增加，且對稱之起訖得對稱之各點；起訖、兩者之差與間隔皆為整數且絕對值不逾Number.MAX_SAFE_INTEGER者，各點皆為精確之整數
 * 各點依起訖方向不倒退(遞增者不小於前一點，遞減者不大於前一點)；起訖極為接近而容不下各點者(間隔小於浮點解析度)，相鄰點可為相同之值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/rang.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} rStart 輸入起始數字，必須參數(有效數字，數字字串亦可)，無效回傳[]
 * @param {Number|String} rEnd 輸入結束數字，必須參數(有效數字，數字字串亦可)，無效回傳[]
 * @param {Integer|String} [num=2] 輸入切分數量，opt類參數(有效整數，個數1~4294967295，數字字串亦可)，非預期之輸入視為未給而改用預設，不報錯，預設2
 * @returns {Array} 回傳起訖值切分後之數字陣列，rStart或rEnd無效、或計算結果溢位(含Infinity)回傳[]
 * @example
 *
 * let r
 *
 * r = rang(0, 10)
 * console.log(r)
 * // => [ 0, 5, 10 ]
 *
 * r = rang(0, 10, 10)
 * console.log(r)
 * // => [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ]
 *
 * r = rang(0, 10, 3)
 * console.log(r)
 * // => [ 0, 3.3333333333333335, 6.666666666666667, 10 ]
 *
 * r = rang(0, 10, 4)
 * console.log(r)
 * // => [ 0, 2.5, 5, 7.5, 10 ]
 *
 * r = rang(0, 1, 10)
 * console.log(r)
 * // => [ 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1 ]
 *
 * r = rang(0, 10, Infinity)
 * console.log(r)
 * // => [ 0, 5, 10 ] (num為非預期之輸入改用預設2)
 *
 * r = rang(0, Infinity)
 * console.log(r)
 * // => [] (rEnd無效)
 *
 * r = rang(-Number.MAX_VALUE, Number.MAX_VALUE)
 * console.log(r)
 * // => [] (兩端有效但間隔溢位)
 *
 */
function rang(rStart, rEnd, num = 2) {

    //check rStart, 必須參數, 有效則取轉換值
    if (!isenum(rStart)) {
        // throw new Error('rStart is not a number')
        return []
    }
    rStart = Number(rStart)

    //check rEnd, 必須參數, 有效則取轉換值
    if (!isenum(rEnd)) {
        // throw new Error('rEnd is not a number')
        return []
    }
    rEnd = Number(rEnd)

    //num為opt類參數, 非預期改用預設2, 有效則取轉換值
    num = optVal(num, 2, RULE_NUM)
    if (num <= 0) {
        throw new Error(`invalid num: must be a positive number`) //num已經optVal改用預設或轉為有效整數(min: 1), 此處為防禦性檢查, 經公開呼叫不會觸發
    }

    //dx
    let dx = (rEnd - rStart) / num

    //兩端皆有效但計算結果溢位(如rStart為-Number.MAX_VALUE且rEnd為Number.MAX_VALUE時dx溢位為Infinity)者, 結果元素不為有效數字, 回傳[](同arrNorm之結果有效性檢查)
    if (!Number.isFinite(dx)) {
        return []
    }

    //lo, hi, 中間各點不得因捨入而超出兩端
    let lo = Math.min(rStart, rEnd)
    let hi = Math.max(rStart, rEnd)

    //useWeight, 兩端乘以份數皆不溢位者以加權計算, 否則(數值極大時)先除再乘
    let useWeight = Number.isFinite(hi * num) && Number.isFinite(lo * num)

    //isExact, 起訖為整數且乘以份數不逾2^53者, 加權之分子為精確之整數而只於相除時捨入一次, 各點即為最近之浮點數; 改用差值反而多一次捨入(rang(1, 2, 100)會得1.1400000000000001)
    let isExact = [rStart, rEnd, hi * num, lo * num].every(Number.isSafeInteger)
    //useDiff, 兩端同號且絕對值相差不逾一倍者(兩端之差無捨入誤差), 自較近之一端以差值計算, 誤差較加權小; 其餘不可用差值, 跨零者於0附近會因相消而失準
    let useDiff = !isExact && ((lo > 0 && hi <= lo * 2) || (hi < 0 && lo >= hi * 2))
    let d = rEnd - rStart
    let part = (k) => (Number.isFinite(d * num) ? d * k / num : d * (k / num))
    //useInt, 起訖、差值與間隔皆為整數且不逾2^53者, 各點直接以整數算出而無誤差: 加權之乘積會逾2^53而使各點不為整數
    let useInt = Number.isSafeInteger(rStart) && Number.isSafeInteger(rEnd) && Number.isSafeInteger(d) && Number.isInteger(dx)
    //half, 自rStart起算之點數: 與兩端等距之中點自絕對值較小之一端起算, 使起訖對調或同時變號者得同一組點
    let half = Math.abs(rStart) <= Math.abs(rEnd) ? num / 2 : (num - 1) / 2

    //rs, 首末兩點直接取兩端; 不逐點累加: 累加之誤差隨點數增加, 使末點不等於rEnd(以各點為分組邊界者會漏掉最大值)
    //  每一點限於前一點與終點之間: 起訖極為接近時, 各點之捨入可使後一點落於前一點之前, 以各點為分組邊界者會把同一值算進兩組
    let rs = [rStart]
    for (let i = 1; i < num; i++) {
        let r = 0
        if (useInt) {
            r = rStart + dx * i
        }
        else if (useDiff) {
            r = i <= half ? rStart + part(i) : rEnd - part(num - i)
        }
        else {
            r = useWeight ? (rStart * (num - i) + rEnd * i) / num : rStart * ((num - i) / num) + rEnd * (i / num)
        }
        rs.push(rStart <= rEnd ? Math.min(Math.max(r, rs[i - 1]), hi) : Math.max(Math.min(r, rs[i - 1]), lo))
    }
    rs.push(rEnd)

    return rs
}


export default rang
