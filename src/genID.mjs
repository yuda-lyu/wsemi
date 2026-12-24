import optVal from './_optVal.mjs'
import randStr from './_randStr.mjs'


//BYTES_MAX, getRandomValues單次可取之位元組數上限(Web Crypto之規定, 超過即拋錯), 需要更多時分次取
let BYTES_MAX = 65536

//len: opt類參數(JSDoc [len=32]), 有效整數且為個數(iseint, use: 'count', min: 1), 非預期(含0、負數、小數、Infinity、'0x4'、包裝物件、超出個數範圍)改用預設32; 位置參數無opt物件可帶debug, 故不警告
let RULE_LEN = { fn: 'genID', name: 'len', kind: 'eint', chk: { use: 'count', min: 1 } }


//randBytes, 取至多BYTES_MAX個密碼學強度之亂數位元組: 於呼叫時才取用crypto(不於載入時快取); 須寫globalThis.crypto, 因UMD打包內之crypto為外部模組之參數名; 執行環境不提供時拋錯, 不退回Math.random(會在無人知情下降低強度)
function randBytes(n) {
    let c = globalThis.crypto
    if (!c || typeof c.getRandomValues !== 'function') {
        throw new Error('crypto.getRandomValues is not available')
    }
    return c.getRandomValues(new Uint8Array(Math.min(n, BYTES_MAX)))
}


/**
 * 產生隨機id
 *
 * 由0-9、A-Z、a-z共62種字元組成，各字元機率相同；亂數來源為執行環境之globalThis.crypto.getRandomValues(Node.js與瀏覽器、Web Worker皆有，瀏覽器之非安全來源如http頁面亦可用)，不使用Math.random，故不受其被改寫或替換影響；執行環境不提供者拋錯'crypto.getRandomValues is not available'，不改用強度較低之來源
 *
 * len為opt類參數(預設32)，須為有效整數(iseint，數字字串亦可，去頭尾空白後取值)且為個數(1~4294967295)，非預期之輸入(0、負數、小數、Infinity、'0x4'、包裝物件等)視為未給而改用預設32，不報錯
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/genID.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer|String} [len=32] 輸入uuid長度，opt類參數(有效整數，1~4294967295，數字字串亦可)，非預期之輸入視為未給而改用預設，預設32
 * @returns {String} 回傳uuid字串
 * @example
 *
 * console.log(genID())
 * // => Is1NyImU3A9fyqFyYBWuJu4ivXXcGZAb (is random)
 *
 * console.log(genID(8))
 * // => 7aK2xQ9d (is random)
 *
 * console.log(genID(Infinity).length)
 * // => 32 (非預期之輸入改用預設)
 *
 */
function genID(len = 32) {

    //len為opt類參數, 非預期改用預設32, 有效則取轉換值
    len = optVal(len, 32, RULE_LEN)

    return randStr(len, randBytes)
}


export default genID
