import isfun from './isfun.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'
import strleft from './strleft.mjs'
import strdelleft from './strdelleft.mjs'


/**
 * 由驗證規則建立輸出驗證函數(execCli之opt.validate之規則語法，execCli即以本函數建立)，供自行取得輸出者(如以fetch呼叫API)沿用同一套規則
 *
 * 規則字串支援'nonempty'(非空：trim後非空字串)、'json'(可JSON.parse)、'min:N'(字串長度下限，以UTF-16碼元計；仍須為非空字串，故'min:0'對''回false)，多規則以逗號串接、須全部通過；各規則去頭尾空白，空項略過
 * 'min:N'之N須為有效整數0~4294967295(iseint之use:'count'，數字字串，去頭尾空白後取值)；規則本身無效(如'min:abc'、'min:-3'、'min:1.5'、'min:0x2'、'min:Infinity')時回傳之驗證函數一律回false(不靜默跳過，免得打錯規則卻以為有在驗)
 * 'nonempty'、'json'、'min:'以外之項略過(不影響結果)
 * rule為函數時原樣回傳(自訂驗證，回傳值由呼叫端判讀)；非函數亦非非空字串、或各項皆空時回傳null(不驗證)
 * 本函數與其回傳之驗證函數(規則字串所建者)不拋錯
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/buildOutputValidator.test.mjs Github}
 * @memberOf wsemi
 * @param {String|Function} rule 輸入驗證規則字串('nonempty'、'json'、'min:100'，逗號可串接)或自訂驗證函數
 * @returns {Function|null} 回傳驗證函數(stdout)=>Boolean，rule為函數時回傳該函數，無有效規則回傳null
 * @example
 *
 * let v = buildOutputValidator('nonempty,min:3')
 * console.log(v('abcd'), v('ab'), v(''))
 * // => true false false
 *
 * console.log(buildOutputValidator('json')('{"a":1}'), buildOutputValidator('json')('{a'))
 * // => true false
 *
 * console.log(buildOutputValidator('min:-3')('abc'))
 * // => false
 *
 * console.log(buildOutputValidator(null))
 * // => null
 *
 */
function buildOutputValidator(rule) {

    //自訂函式直接使用
    if (isfun(rule)) {
        return rule
    }

    //check
    if (!isestr(rule)) {
        return null
    }

    //checks, 於建立時切出(其後不再讀rule)
    let checks = String(rule).split(',').map((r) => r.trim()).filter(Boolean)
    if (checks.length === 0) {
        return null
    }

    return (stdout) => {
        for (let check of checks) {

            if (check === 'nonempty') {
                if (!isestr(stdout) || stdout.trim() === '') {
                    return false
                }
            }

            else if (check === 'json') {
                try {
                    JSON.parse(stdout)
                }
                catch {
                    return false
                }
            }

            else if (strleft(check, 4) === 'min:') {

                //規則本身無效(如min:abc、min:-3、min:1.5、min:0x2) → 視為驗證失敗, 不靜默跳過(次數類: iseint count; 使用者2026-11-02裁示, 排程第895項B14)
                let smin = strdelleft(check, 4)
                if (!iseint(smin, { use: 'count' })) {
                    return false
                }

                if (!isestr(stdout) || stdout.length < Number(smin)) {
                    return false
                }
            }

        }
        return true
    }
}


export default buildOutputValidator
