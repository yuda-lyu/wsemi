import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import isundefined from './isundefined.mjs'
import pickOpt from './_pickOpt.mjs'


/**
 * o2j之本體(不含診斷出口)，內部共用不對外(排程第920項子項3)
 *
 * 行為與o2j相同(回傳值、狀態模式、opt之讀取)，唯序列化失敗時不經診斷出口，改呼叫onFail(err)(給了才呼叫)；
 * o2j以本函數加診斷出口組成；不需診斷輸出之內部呼叫端直接用本函數，其打包不併入診斷模組
 *
 * @param {*} v 輸入任意資料
 * @param {Boolean} [bFormat=false] 輸入是否格式化布林值，預設為false
 * @param {Object} [opt={}] 輸入設定物件，同o2j(不讀logDetail、funLog)，預設{}
 * @param {Function} [onFail=null] 輸入序列化失敗時之回呼函數，格式為(err)=>{}，於回傳失敗結果之前呼叫，預設null
 * @returns {String|Object} 回傳同o2j
 */
function o2jBase(v, bFormat = false, opt = {}, onFail = null) {

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(C1/K3: 無法轉型回預設值, 不拋錯)
    let optSnap = pickOpt(opt, ['returnWithStateAndMsg'], [])

    //returnWithStateAndMsg
    let returnWithStateAndMsg = get(optSnap, 'returnWithStateAndMsg', null)
    if (!isbol(returnWithStateAndMsg)) {
        returnWithStateAndMsg = false
    }

    //retError
    let retError = (msg) => {
        if (returnWithStateAndMsg) {
            return {
                state: 'error',
                msg,
            }
        }
        else {
            return ''
        }
    }

    //check
    if (isundefined(v)) {
        return retError('invalid v: must not be undefined')
    }

    //c, 序列化失敗(如含BigInt、循環參照)原為catch吞掉回'', 與「本就轉出空字串」無從分辨
    let c = ''
    try {
        if (bFormat) {
            c = JSON.stringify(v, null, 2)
        }
        else {
            c = JSON.stringify(v)
        }
    }
    catch (err) {
        //try內會執行呼叫端之toJSON、getter與Proxy陷阱, 可拋出任意值(含null、無原型物件); 原生訊息帶輸入內容(循環參照之構造器名與屬性名、toJSON所拋之文字), 故回固定訊息(V19、V20), 細節交onFail(o2j為診斷出口, 預設靜默)
        if (onFail !== null) {
            onFail(err)
        }
        return retError('invalid v: must be serializable to JSON')
    }

    if (returnWithStateAndMsg) {
        return {
            state: 'success',
            msg: c,
        }
    }
    else {
        return c
    }
}


export default o2jBase
