import get from 'lodash-es/get.js'
import isfun from './isfun.mjs'
import isestr from './isestr.mjs'
import iseint from './iseint.mjs'
import pickOpt from './_pickOpt.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { isUncallable } from './_callUser.mjs'
import { headCp, tailCp, headCu, tailCu } from './_strCp.mjs'


//isStrPrim, isBolPrim, isFrom, 新增之opt鍵之種類檢測(原始值; K3非預期改用預設)
let isStrPrim = (v) => typeof v === 'string'
let isBolPrim = (v) => typeof v === 'boolean'
let isFrom = (v) => v === 'start' || v === 'end'


/**
 * 字串超長時裁切至指定長度並補上刪節號，可另指定函數生成附註訊息
 *
 * 未超長則原樣回傳，不補刪節號
 * 輸入非有效字串回傳空字串(先於maxLen之檢查)
 * maxLen為必須參數(有opt即代表為一般情形，非opt之位置參數為必須)，須為有效整數(iseint，0~4294967295，數字字串亦可，去頭尾空白後取值)；未給或非預期之輸入(null、負數、小數、Infinity、'0x3'、包裝物件、非數字字串等)throw Error('invalid maxLen: must be a non-negative integer')，訊息不帶輸入值
 * 是否超長以maxLen比較字串長度(預設以UTF-16碼元計，opt.byCodePoint為true時以code point計)，未超長者不受其他opt影響而原樣回傳
 * 兩種計長皆不切開代理對：以UTF-16碼元計而切點(保留段或刪節號之截斷處)落在一對代理碼元中間時，該對整個不取，結果因此短1個碼元，不超過上限；輸入本來就有之孤立代理碼元照留
 * 超長時之組成：opt.from為'start'(預設)回傳「保留段+刪節號+附註」，為'end'回傳「刪節號+附註+保留段」(附註皆接於刪節號之後)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/strTruncate.test.mjs Github}
 * @memberOf wsemi
 * @param {String} str 輸入待裁切字串，非有效字串回傳空字串
 * @param {Integer|String} maxLen 輸入裁切後最大保留長度，必須參數(有效整數，0~4294967295，數字字串亦可)，不含附註訊息；預設不含刪節號(opt.inclusive為true時含)，非預期之輸入throw Error
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給；ellipsis、inclusive、from、byCodePoint只讀一般物件之自有屬性(getOptReader)，非預期之輸入視為未給而改用預設
 * @param {Function} [opt.funWithMsg=null] 輸入生成附註訊息之函數，格式為(str, maxLen)=>String，其中str為原始未裁切字串，回傳字串將接於刪節號之後，回傳非有效字串(含async函數之回傳Promise，其拒絕忽略)或函數無法呼叫(已撤銷之函數Proxy)視為無附註，其拋錯原樣外拋，預設null代表僅補刪節號
 * @param {String} [opt.ellipsis='...'] 輸入刪節號字串，須為原始字串(空字串代表不補)，非字串視為未給，預設'...'
 * @param {Boolean} [opt.inclusive=false] 輸入maxLen是否含刪節號布林值，須恰為true才生效：保留段長度為maxLen減刪節號長度(同一計長單位)，故保留段加刪節號不超過maxLen；刪節號本身長於maxLen時保留段為空、刪節號截至maxLen。附註(funWithMsg)不計入，預設false
 * @param {String} [opt.from='start'] 輸入保留之端字串，'start'保留開頭(刪節號在後)、'end'保留結尾(刪節號在前)，其他值視為未給，預設'start'
 * @param {Boolean} [opt.byCodePoint=false] 輸入是否以code point計長與裁切布林值，須恰為true才生效：maxLen、刪節號長度皆以code point計(代理對算1)，孤立代理碼元亦算1；false時以UTF-16碼元計(代理對算2)，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於ellipsis、inclusive、from、byCodePoint為非預期之輸入而改用預設時輸出警告布林值，須恰為true才生效(警告為固定詞彙，不含輸入值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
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
 * console.log(strTruncate('abcdefghij', 4, { ellipsis: '…' }))
 * // => abcd…
 *
 * console.log(strTruncate('abcdefghij', 4, { ellipsis: '…', inclusive: true }))
 * // => abc…
 *
 * console.log(strTruncate('abcdefghij', 4, { ellipsis: '…', inclusive: true, from: 'end' }))
 * // => …hij
 *
 * console.log(strTruncate('a𝌆b𝌆c', 2))
 * // => a...
 *
 * console.log(strTruncate('a𝌆b𝌆c', 2, { byCodePoint: true }))
 * // => a𝌆...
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

    //ellipsis、inclusive、from、byCodePoint(排程第895項B1): 一般物件之自有屬性, 非預期改用預設(K3)
    let rd = getOptReader('wsemi strTruncate', opt)
    let ellipsis = rd('ellipsis', '...', isStrPrim, 'a string', '\'...\'')
    let inclusive = rd('inclusive', false, isBolPrim, 'a boolean', 'false') === true
    let from = rd('from', 'start', isFrom, '\'start\' or \'end\'', '\'start\'')
    let byCodePoint = rd('byCodePoint', false, isBolPrim, 'a boolean', 'false') === true

    //check, 以code point計者未超長亦原樣回傳(碼元數超過而code point數未超過)
    if (byCodePoint && headCp(str, maxLen).length === str.length) {
        return str
    }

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

    //n, 保留段長度與刪節號; opt.inclusive時maxLen含刪節號, 刪節號長於maxLen者截至maxLen而保留段為空
    let n = maxLen
    let el = ellipsis
    if (inclusive) {
        let elLen = byCodePoint ? Array.from(ellipsis).length : ellipsis.length
        n = maxLen - elLen
        if (n < 0) {
            el = byCodePoint ? headCp(ellipsis, maxLen) : headCu(ellipsis, maxLen)
            n = 0
        }
    }

    //kept, 保留段(以碼元計者之切點落在代理對中間時, 該對整個不留, 故短1個碼元)
    let kept = ''
    if (from === 'end') {
        kept = byCodePoint ? tailCp(str, n) : tailCu(str, n)
    }
    else {
        kept = byCodePoint ? headCp(str, n) : headCu(str, n)
    }

    //r, 附註接於刪節號之後
    let r = from === 'end' ? `${el}${se}${kept}` : `${kept}${el}${se}`

    return r
}


export default strTruncate
