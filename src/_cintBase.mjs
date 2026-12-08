import get from 'lodash-es/get.js'
import round from 'lodash-es/round.js'
import isbol from './isbol.mjs'
import isnum from './isnum.mjs'
import cdbl from './cdbl.mjs'
import unbox from './_unbox.mjs'
import pickOpt from './_pickOpt.mjs'


/**
 * cint之本體(不含診斷出口)，內部共用不對外(排程第920項子項3)
 *
 * 行為與cint相同(回傳值、拋錯、狀態模式、opt之讀取)，唯轉換失敗時不經診斷出口，改呼叫onFail(err)(給了才呼叫)；
 * cint以本函數加診斷出口組成；不需診斷輸出之內部呼叫端直接用本函數，其打包不併入診斷模組
 *
 * @param {Number|String} v 輸入數字或字串
 * @param {Object} [opt={}] 輸入設定物件，同cint(不讀logDetail、funLog)，預設{}
 * @param {Function} [onFail=null] 輸入轉換失敗時之回呼函數，格式為(err)=>{}，於回傳或拋出失敗結果之前呼叫，預設null
 * @returns {Integer} 回傳同cint
 */
function cintBase(v, opt = {}, onFail = null) {

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(C1: 轉型函數無法轉型回預設值, 不拋錯)
    opt = pickOpt(opt, ['useClampSafe', 'useLimitSafe', 'returnWithStateAndMsg'])

    //useClampSafe
    let useClampSafe = get(opt, 'useClampSafe', null)
    if (!isbol(useClampSafe)) {
        useClampSafe = false
    }

    //useLimitSafe
    let useLimitSafe = get(opt, 'useLimitSafe', null)
    if (!isbol(useLimitSafe)) {
        useLimitSafe = false
    }

    //returnWithStateAndMsg
    let returnWithStateAndMsg = get(opt, 'returnWithStateAndMsg', null)
    if (!isbol(returnWithStateAndMsg)) {
        returnWithStateAndMsg = false
    }

    //retSuccess
    let retSuccess = (v) => {
        if (returnWithStateAndMsg) {
            return {
                state: 'success',
                msg: v,
            }
        }
        else {
            return v
        }
    }

    //retError, 預設模式沿用既有之拋出錯誤, 不改變既有行為
    let retError = (msg) => {
        if (returnWithStateAndMsg) {
            return {
                state: 'error',
                msg,
            }
        }
        else {
            throw new Error(msg)
        }
    }

    //拆包, 轉型函數照舊轉換包裝物件(isnum只收原始值)
    v = unbox(v)

    //check
    if (!isnum(v)) {
        return retSuccess(0)
    }

    //r, 須攔截cdbl與round之非預期錯誤, 否則returnWithStateAndMsg為true時仍會外拋至呼叫端
    let r = null
    try {

        v = cdbl(v)

        r = round(v)

        //clamp, 須於round之後鉗制, 因cdbl對Infinity與超出範圍數值會轉為Number.MAX_VALUE, 其必超出安全整數範圍而取得邊界值
        if (useClampSafe) {
            if (r > Number.MAX_SAFE_INTEGER) {
                r = Number.MAX_SAFE_INTEGER
            }
            else if (r < Number.MIN_SAFE_INTEGER) {
                r = Number.MIN_SAFE_INTEGER
            }
        }

    }
    catch (err) {
        //訊息為固定詞彙(V19、V20, 不轉出原生錯誤之文字; 預設模式拋出之Error亦同), 細節交onFail(cint為診斷出口, 預設靜默)
        if (onFail !== null) {
            onFail(err)
        }
        return retError('can not convert v to integer')
    }

    //check, 須於round之後檢查r而非之前檢查v, 因v為四捨五入前之數值可為小數(如1.5), 對其取Number.isSafeInteger必為false而誤報; 且useClampSafe為true時r已被鉗制至安全整數範圍, 故此處不會觸發
    if (useLimitSafe) {
        if (!Number.isSafeInteger(Number(r))) {
            return retError(`invalid v: must be a safe integer`) //V20: 不帶v之值
        }
    }

    //check -0
    if (String(r) === '0') {
        r = 0
    }

    return retSuccess(r)
}


export default cintBase
