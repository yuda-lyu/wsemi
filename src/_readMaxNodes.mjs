import iseint from './iseint.mjs'
import plainKind from './_plainKind.mjs'


//hasOwn
let hasOwn = Object.prototype.hasOwnProperty


//MSG_MAX_NODES, opt.maxNodes無效之訊息(不帶輸入值)
let MSG_MAX_NODES = 'invalid opt.maxNodes: must be a positive integer'


/**
 * 讀opt.maxNodes(元素數之上限)，內部共用不對外(u8arr2obj、j2o；R-SEC-OPT-02)
 *
 * 為保護用之上限(K3之例外，R-SEC-OPT-01)：給了而無效即拒絕，不得當成不限制；故不經pickOpt(其讀取拋錯視為未給)；
 * 一般物件只認自有屬性(V4)；非一般物件之opt(類別實例等)照舊讀取其鍵，有此鍵者同樣生效；
 * 無從得知有無此鍵者(已撤銷之Proxy、陷阱拋錯)同整個opt不可讀，視為未給(R-C1-HOSTILE-01)
 *
 * @param {*} o 輸入呼叫端所給之opt
 * @returns {Integer|null} 回傳上限正整數，未給(含undefined、null)回傳null，給了而無效或其讀取拋錯回傳0
 */
function readMaxNodes(o) {
    let has = false
    try {
        let kind = plainKind(o)
        has = kind === 'plain' ? hasOwn.call(o, 'maxNodes') : (typeof o === 'object' || typeof o === 'function') && 'maxNodes' in o
    }
    catch (err) {}
    if (!has) {
        return null
    }
    let v
    try {
        v = o.maxNodes
    }
    catch (err) {
        return 0
    }
    if (v === undefined || v === null) {
        return null
    }
    return iseint(v, { min: 1 }) ? Number(v) : 0
}


export { MSG_MAX_NODES }
export default readMaxNodes
