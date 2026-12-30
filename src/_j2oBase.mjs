import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import isestr from './isestr.mjs'
import pickOpt from './_pickOpt.mjs'


/**
 * j2o之本體(不含診斷出口)，內部共用不對外(排程第920項子項3)
 *
 * 行為與j2o相同(回傳值、狀態模式、opt之讀取)，唯解析失敗時不經診斷出口，改呼叫onFail(err)(給了才呼叫)；
 * j2o以本函數加診斷出口組成；不需診斷輸出之內部呼叫端直接用本函數，其打包不併入診斷模組；
 * 不讀opt.maxNodes與opt.useUnsafeIntText：其讀取與處理由j2o經chk與parse給入，內部呼叫端之行為與打包不受影響
 *
 * @param {String} v 輸入json格式字串
 * @param {Object} [opt={}] 輸入設定物件，同j2o(不讀maxNodes、useUnsafeIntText、logDetail、funLog)，預設{}
 * @param {Function} [onFail=null] 輸入解析失敗時之回呼函數，格式為(err)=>{}，於回傳失敗結果之前呼叫，預設null
 * @param {Function} [chk=null] 輸入解析前之檢查函數，格式為()=>{}，於v確為非空字串之後、JSON.parse之前呼叫，回傳非空字串者即以其為錯誤訊息而失敗(不解析，亦不呼叫onFail)，預設null
 * @param {Function} [parse=null] 輸入解析函數，格式為(v)=>{}，不合法者拋錯，預設null代表JSON.parse(於呼叫當下取用)
 * @returns {*} 回傳同j2o
 */
function j2oBase(v, opt = {}, onFail = null, chk = null, parse = null) {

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
            return {}
        }
    }

    //check
    if (!isestr(v)) {
        return retError('invalid v: must be a non-empty string')
    }

    //chk, 解析前之檢查, 非解析失敗故不經onFail
    let errChk = chk === null ? '' : chk()
    if (errChk !== '') {
        return retError(errChk)
    }

    //c, 解析失敗原為catch吞掉回{}, 與「輸入本就是{}」無從分辨
    let c = {}
    try {
        c = parse === null ? JSON.parse(v) : parse(v)
    }
    catch (err) {
        //SyntaxError之訊息帶輸入片段(V20), 改為固定訊息; 其餘(引擎自身之非預期錯誤)亦為固定詞彙(V19、V20, 不轉出原生錯誤之文字), 細節交onFail(j2o為診斷出口, 預設靜默)
        if (onFail !== null) {
            onFail(err)
        }
        return retError(err instanceof SyntaxError ? 'invalid v: must be a valid JSON text' : 'can not convert v to obj')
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


export default j2oBase
