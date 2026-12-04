import iseint from './iseint.mjs'
import { PID_CHK } from './_execKillKit.mjs'


//codeOf, 讀錯誤之code(讀取拋錯、非物件回undefined)
let codeOf = (err) => {
    try {
        return err.code
    }
    catch (e) {
        return undefined
    }
}


/**
 * 判斷指定PID之程序目前是否存在，以process.kill(pid, 0)探測(只檢查、不送訊號)
 *
 * 判定規則：探測成功為存在；錯誤碼ESRCH為不存在；EPERM(程序存在而無權限)與其他任何錯誤一律視為存在(保守：用於鎖之過期判定時，不把活著的持有者誤判為已死而搶鎖)；執行環境無process.kill(如瀏覽器)無法探測者亦視為存在
 * pid無效(非1至2147483647之整數，見參數說明)回傳false且不做任何探測：POSIX之kill(0, 0)作用於本行程群組、負值作用於行程群組，不得以轉型放行
 *
 * 限制：只能判定該PID目前有程序，不能判定仍是原來那個程序(PID會被回收)，需要身分時配合execProcessList之startMs；Linux/macOS之殭屍程序(已結束而未被回收)視為存在；Windows系統配發之PID為4之倍數，非4之倍數之數值會被系統視為相鄰之程序而回傳true，故只對實際取得之PID有意義
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isPidAlive.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} pid 輸入程序pid，須為1至2147483647(作業系統pid_t之上限)之整數，可為十進位數字字串(去頭尾空白後轉為數字使用，判定同iseint)；0、負數、小數、超出範圍、'0x10'、包裝物件、null、undefined、布林、陣列、物件、NaN、Infinity、BigInt、Symbol皆無效，回傳false且不探測
 * @returns {Boolean} 回傳是否存在布林值
 * @example
 * //need test in nodejs
 *
 * console.log(isPidAlive(process.pid))
 * // => true
 *
 * console.log(isPidAlive(0), isPidAlive(-1), isPidAlive(null))
 * // => false false false
 *
 */
function isPidAlive(pid) {

    //check, 無效即不探測(不得讓0、負數、環繞成負值之超大值到達kill)
    if (!iseint(pid, PID_CHK)) {
        return false
    }
    let n = Number(pid)

    //probe, 於呼叫時才讀process.kill(測試可暫換); 無process.kill或讀取拋錯者無法探測, 依「其他錯誤視為存在」
    try {
        let p = globalThis.process
        let kill = p.kill
        if (typeof kill !== 'function') {
            return true
        }
        kill.call(p, n, 0)
        return true
    }
    catch (err) {
        return codeOf(err) !== 'ESRCH'
    }
}


export default isPidAlive
