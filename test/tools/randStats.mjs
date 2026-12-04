//[0,1)亂數序列之統計粗查(測試用): 單點頻率、遊程(Wald–Wolfowitz)、自相關, 皆回標準化量z
//  以固定種子之產生器取值, 結果為決定性; 門檻|z|<4為粗查, 非完整之隨機性檢定(如BigCrush)

//小於0.5之比例對0.5之z
export function zFrequency(us) {
    let n = us.length
    let n1 = 0
    for (let u of us) {
        if (u < 0.5) {
            n1++
        }
    }
    return (n1 - n / 2) / Math.sqrt(n / 4)
}


//旗標(u<0.5)之遊程數對期望值之z
export function zRuns(us) {
    let n = us.length
    let n1 = 0
    let runs = 0
    let prev = null
    for (let u of us) {
        let b = u < 0.5
        if (b) {
            n1++
        }
        if (b !== prev) {
            runs++
        }
        prev = b
    }
    let n0 = n - n1
    let mu = 2 * n1 * n0 / n + 1
    let va = (mu - 1) * (mu - 2) / (n - 1)
    return (runs - mu) / Math.sqrt(va)
}


//延遲lag之樣本自相關係數乘sqrt(n)
export function zAutocorr(us, lag) {
    let n = us.length
    let m = 0
    for (let u of us) {
        m += u
    }
    m /= n
    let c0 = 0
    let ck = 0
    for (let i = 0; i < n; i++) {
        c0 += (us[i] - m) * (us[i] - m)
        if (i + lag < n) {
            ck += (us[i] - m) * (us[i + lag] - m)
        }
    }
    return (ck / c0) * Math.sqrt(n)
}


//全部粗查之|z|, 回{ frequency, runs, autocorr1, ..., autocorr624 }; 延遲含MT19937狀態長度相關之397與624
export function statsOf(us) {
    let r = {
        frequency: Math.abs(zFrequency(us)),
        runs: Math.abs(zRuns(us)),
    }
    for (let lag of [1, 2, 3, 4, 5, 8, 32, 397, 624]) {
        r[`autocorr${lag}`] = Math.abs(zAutocorr(us, lag))
    }
    return r
}


//[0,1)分100格之卡方統計量(自由度99, 期望99, 0.1%臨界值148.23); 任一值不在[0,1)(含NaN)回Infinity, 不得被分格略過
export function chiSquare100(us) {
    let c = new Array(100).fill(0)
    for (let u of us) {
        if (!(u >= 0 && u < 1)) {
            return Infinity
        }
        c[Math.floor(u * 100)]++
    }
    let e = us.length / 100
    let s = 0
    for (let v of c) {
        s += (v - e) * (v - e) / e
    }
    return s
}
