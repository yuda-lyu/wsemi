import get from 'lodash-es/get.js'
import isfun from './isfun.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'
import strleft from './strleft.mjs'
import pickOpt from './_pickOpt.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { isUncallable } from './_callUser.mjs'


/**
 * 字串超長時裁切至指定長度並補上刪節號，可另指定函數生成附註訊息
 *
 * 未超長則原樣回傳，不補刪節號
 * 輸入非有效字串回傳空字串(先於maxLen之檢查)
 * maxLen為必須參數(有opt即代表為一般情形，非opt之位置參數為必須)，須為有效整數(iseint，0~4294967295，數字字串亦可，去頭尾空白後取值)；未給或非預期之輸入(null、負數、小數、Infinity、'0x3'、包裝物件、非數字字串等)throw Error('invalid maxLen: must be a non-negative integer')，訊息不帶輸入值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/strTruncate.test.mjs Github}
 * @memberOf wsemi
 * @param {String} str 輸入待裁切字串，非有效字串回傳空字串
 * @param {Integer|String} maxLen 輸入裁切後最大保留長度，必須參數(有效整數，0~4294967295，數字字串亦可)，不含刪節號與附註訊息，非預期之輸入throw Error
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給
 * @param {Function} [opt.funWithMsg=null] 輸入生成附註訊息之函數，格式為(str, maxLen)=>String，其中str為原始未裁切字串，回傳字串將接於刪節號之後，回傳非有效字串(含async函數之回傳Promise，其拒絕忽略)或函數無法呼叫(已撤銷之函數Proxy)視為無附註，其拋錯原樣外拋，預設null代表僅補刪節號
 * @returns {String} 回傳裁切後字串
 * @example
 *
 * console.log(strTruncate('abcdefghij', 3))
 * // => abc...
 *
 * console.log(strTruncate('abcdefghij', 20))
 * // => abcdefghij
 *
 * console.log(strTruncate('abcdefghij', 3, { funWithMsg: (str) => `(truncated, total ${str.length} chars)` }))
 * // => abc...(truncated, total 10 chars)
 *
 * console.log(strTruncate('abcdefghij', 3, { funWithMsg: (str, maxLen) => `(剩餘${str.length - maxLen}字)` }))
 * // => abc...(剩餘7字)
 *
 * console.log(strTruncate('', 3))
 * // =>
 *
 * console.log(strTruncate('abcdefghij', '3'))
 * // => abc...
 *
 * try {
 *     strTruncate('abcdefghij', -1)
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid maxLen: must be a non-negative integer
 *
 */
function strTruncate(str, maxLen, opt = {}) {

    //check, str非有效字串回傳空字串, 先於maxLen之檢查
    if (!isestr(str)) {
        return ''
    }

    //maxLen為必須參數, 未給或非預期throw(訊息不帶值), 有效則取轉換值(字串型數字不可原樣交給下游)
    if (!iseint(maxLen, { use: 'count' })) {
        throw new Error('invalid maxLen: must be a non-negative integer')
    }
    maxLen = Number(maxLen)

    //check, 未超長就原樣回傳, 不補刪節號
    if (str.length <= maxLen) {
        return str
    }

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯
    let optSnap = pickOpt(opt, ['funWithMsg'], [])

    //funWithMsg
    let funWithMsg = get(optSnap, 'funWithMsg')

    //se, 由funWithMsg生成附註訊息, 回傳非有效字串視為無附註
    let se = ''
    if (isfun(funWithMsg)) {
        let t = ''
        try {
            t = funWithMsg(str, maxLen) //str為原始未裁切字串, 故可於訊息內取用原始長度
        }
        catch (err) {
            //已撤銷之函數Proxy(無法呼叫)視為無附註(同opt不可讀之處置), 其餘拋錯原樣外拋
            if (!isUncallable(funWithMsg)) {
                throw err
            }
        }
        pmMarkHandled(t) //async函數之回傳Promise非有效字串而忽略, 其拒絕一併忽略(不留未處理之拒絕)
        if (isestr(t)) {
            se = t
        }
    }

    let r = strleft(str, maxLen) + `...${se}`

    return r
}


export default strTruncate
