import isPlainObj from './isPlainObj.mjs'
import plainKind from './_plainKind.mjs'


let hasOwn = Object.prototype.hasOwnProperty

/**
 * fs系Core讀注入相依之單一函數，內部共用不對外(R-FS-DEPS-01規則7，排程第1010項)
 *
 * opt須為一般物件(isPlainObj)：陣列、函數、類別實例、已撤銷之Proxy等視為{}(各鍵未給)；相依鍵只讀自有屬性、各讀一次，讀取拋錯(getter、Proxy之陷阱)該鍵視為未給。缺漏之回報由呼叫端以chkFsDeps依各Core原有失敗通道處理
 * Core之其他鍵須自回傳之opt讀取，使非一般物件之opt各鍵一律未給
 *
 * @param {*} opt 輸入呼叫端之opt
 * @param {Array} keys 輸入相依鍵字串陣列，如['fs', 'path']
 * @returns {Object} 回傳無原型物件：opt鍵為供讀取其他鍵之物件(原opt非一般物件時為{})，各相依鍵為讀得之值(未給者讀得undefined，不經Object.prototype取得)
 */
function fsDepsOpt(opt, keys) {
    let o = isPlainObj(opt) ? opt : {}
    let r = Object.create(null)
    r.opt = o
    for (let k of keys) {
        try {
            if (hasOwn.call(o, k)) {
                r[k] = o[k]
            }
        }
        catch (err) {} //讀取拋錯(getter、Proxy之陷阱)視為未給
    }
    return r
}


//fsOptOrNone, 供「不可讀之opt另有固定訊息」之Core於入口使用(fsDownloadFileVerifyCore、fsEnsureBinsCore、fsEnsureBinsBudgetCore: E_ARG 'invalid opt: must be a readable object'):
//  可讀而非一般物件者回{}(各鍵未給, 與fsDepsOpt同一判定); 一般物件原樣回傳; 取原型即拋錯者以已撤銷之Proxy代之, 使該Core之讀取皆拋錯而回報不可讀(原物件之get陷阱可能照常回值)
function fsOptOrNone(opt) {
    let kind = plainKind(opt)
    if (kind === 'other') {
        return {}
    }
    if (kind === 'error') {
        let p = Proxy.revocable({}, {})
        p.revoke()
        return p.proxy
    }
    return opt
}


export { fsOptOrNone }
export default fsDepsOpt
