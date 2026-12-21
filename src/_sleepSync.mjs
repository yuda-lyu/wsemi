//本檔為內部使用, 不由index匯出: 同步等待之單一擁有者(delay之opt.useSync與_fsSafe之retryBusy共用, 規格〈同步與非同步模式之統一〉S8)
//  不於模組頂層取用SharedArrayBuffer或Atomics(delay為前後端共用, 瀏覽器端載入本檔不得有副作用), 只在呼叫時才取用


//MSG_SLEEP_SYNC, 環境不能同步等待之固定訊息(不含輸入值與原錯誤之文字)
let MSG_SLEEP_SYNC = 'sync wait is not supported in this environment: Atomics.wait is unavailable'


//MS_MAX, 同setTimeout之上限(delay之ms已限於此), 防呼叫端傳入NaN或Infinity而永不返回(Atomics.wait以NaN與Infinity為無限等待)
let MS_MAX = 2147483647


/**
 * 同步等待指定毫秒(Atomics.wait，不佔CPU，期間整個執行緒不能處理其他事)，內部共用不對外
 *
 * 環境不可Atomics.wait(瀏覽器主執行緒、無SharedArrayBuffer)時拋Error，其message為固定訊息，不默默改用另一種方式
 *
 * @param {Number} ms 輸入等待毫秒數，非有限數字或負數視為0，超過2147483647視為2147483647
 * @returns {undefined} 無回傳值
 * @throws {Error} 環境不可同步等待
 */
function sleepSync(ms) {
    let t = typeof ms === 'number' && ms > 0 ? Math.min(ms, MS_MAX) : 0
    try {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, t)
    }
    catch (err) {
        throw new Error(MSG_SLEEP_SYNC)
    }
}


export { MSG_SLEEP_SYNC }
export default sleepSync
