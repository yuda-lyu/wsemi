//workScale.mjs: 效能類測試之相對比較工具(第167項): 以行程CPU時間(user+system, 微秒)量同一工作於兩種規模之耗時, 斷言其比值, 不以牆鐘門檻
//  為何不用牆鐘: 牆鐘含排程等待, 全機高負載時同一工作之牆鐘可膨脹數倍(2026-12-03 obj2u8arr 以274ms>200ms失敗); 行程CPU時間只計本行程實際執行之時間, 負載下膨脹小,
//  且兩種規模於同一行程內、同一時段量測, 比值不受負載絕對值影響
//  比值之下限floorUs: 小規模之耗時過短時以floorUs代之, 避免分母趨近0而放大雜訊
//  解析度: Windows之行程CPU時間以時鐘中斷為單位(實測一格15000~16000µs), 短於一格之工作常讀為0(取最小值時更然); 故floorUs * factor須至少約3格(≥50000µs),
//  且正確實作之大規模讀值須遠低於該上限(先實測讀值再定), 被防之退化之讀值須遠高於該上限(以變異實證)
//  用法: 線性者大小規模之比為k時耗時比約k, 平方者約k^2; 依此取介於兩者之factor(如k=8時取24, 平方為64)
//  與庫內既有寫法一致(maskDiagText、getDiag、maskDiagErr之「兩規模之CPU時間比」)
//  記憶體限額(--max-old-space-size)與CPU比須分開量(第1493項): 大規模之輸入使堆積貼近限額時, GC(含其並行執行緒)之CPU時間計入行程而占大半, 小規模則幾乎無GC,
//  比值被GC放大而貼近上限(clearXSS之100萬層實測16~38, 上限30; 全機忙碌時即轉紅, 而演算法為線性). 限額子行程只驗離開碼、結果與heapMB, CPU比另以ARGV_SCALE起子行程量(同例實測8~18)
//  大小規模須同樣取多次之最小(第1522項): 全機忙碌時單次讀值可膨脹數成至一倍, 只有小規模取最小而大規模只量1次者, 膨脹只進分子, 比值因而貼近上限;
//  退化之實作每次都慢, 取最小不會使其漏判. 自行量測者(不經minCpuUs)亦同, 且輸入之建構不得計入

//ARGV_SCALE, 量CPU比之子行程所用之Node參數: 新生代與堆積皆大於受測規模所需, 使GC不隨規模放大
let ARGV_SCALE = ['--expose-gc', '--max-old-space-size=2048', '--max-semi-space-size=256', '--min-semi-space-size=256']


/**
 * 執行同步函數一次之行程CPU時間(微秒)
 *
 * @param {Function} fn 輸入同步函數
 * @returns {Number} 回傳user+system之微秒數
 */
function cpuUs(fn) {
    let t = process.cpuUsage()
    fn()
    let d = process.cpuUsage(t)
    return d.user + d.system
}


/**
 * 執行同步函數rounds次, 取最小之行程CPU時間(微秒); 首次另執行一次暖機(不計)
 *
 * @param {Function} fn 輸入同步函數
 * @param {Number} [rounds=3] 輸入取樣次數
 * @returns {Number} 回傳最小之微秒數
 */
function minCpuUs(fn, rounds = 3) {
    fn()
    let best = Infinity
    for (let i = 0; i < rounds; i++) {
        best = Math.min(best, cpuUs(fn))
    }
    return best
}


/**
 * 重複執行同步函數至累計之行程CPU時間達totalUs, 取每次之平均(微秒); 首次另執行一次暖機(不計)
 *
 * 供單次耗時短於一格(約15600微秒)之工作: 其單次讀值為0或整格之倍數, 取最小值仍無法比較; 累計約8格以上時平均值之誤差約一成
 *
 * @param {Function} fn 輸入同步函數
 * @param {Number} [totalUs=120000] 輸入累計之微秒數
 * @returns {Number} 回傳每次平均之微秒數
 */
function avgCpuUs(fn, totalUs = 120000) {
    fn()
    let t = process.cpuUsage()
    let n = 0
    let us = 0
    while (us < totalUs) {
        fn()
        n++
        let d = process.cpuUsage(t)
        us = d.user + d.system
    }
    return us / n
}


/**
 * 執行非同步函數rounds次, 取最小之行程CPU時間(微秒); 首次另執行一次暖機(不計)
 *
 * @param {Function} fn 輸入回傳Promise之函數
 * @param {Number} [rounds=3] 輸入取樣次數
 * @returns {Promise} 回傳Promise, resolve最小之微秒數
 */
async function minCpuUsAsync(fn, rounds = 3) {
    await fn()
    let best = Infinity
    for (let i = 0; i < rounds; i++) {
        let t = process.cpuUsage()
        await fn()
        let d = process.cpuUsage(t)
        best = Math.min(best, d.user + d.system)
    }
    return best
}


/**
 * 判斷大規模之耗時是否在小規模耗時(以floorUs為下限)之factor倍內
 *
 * @param {Number} small 輸入小規模之微秒數
 * @param {Number} big 輸入大規模之微秒數
 * @param {Number} factor 輸入倍數上限
 * @param {Number} floorUs 輸入小規模耗時之下限微秒數
 * @returns {Object} 回傳{ ok, msg }, ok為布林值, msg為供斷言失敗訊息之字串
 */
function scaleOk(small, big, factor, floorUs) {
    let ok = big <= Math.max(small, floorUs) * factor
    let msg = `cpu small ${small}us, big ${big}us, limit max(small, ${floorUs}us) * ${factor} = ${Math.max(small, floorUs) * factor}us`
    return { ok, msg }
}


export { ARGV_SCALE, cpuUs, minCpuUs, avgCpuUs, minCpuUsAsync, scaleOk }
