import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import isstr from './isstr.mjs'
import b642str from './b642str.mjs'
import j2o from './_j2oBase.mjs' //不需診斷輸出, 用不含診斷出口之本體(排程第920項子項3)
import pickOpt from './_pickOpt.mjs'
import diagIfAsked from './_diagIfAsked.mjs'


/**
 * base64字串轉任意資料
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/b642obj.test.mjs Github}
 * @memberOf wsemi
 * @param {String} b64 輸入base64字串
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入轉換失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，狀態模式之msg為固定詞彙(不含原生錯誤之文字)，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入轉換失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它(label為'[wsemi b642obj] can not convert b64 to obj'，同getDiag)，預設null
 * @returns {*} 回傳任意物件，輸入非字串或解析失敗時回傳空物件；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * 失敗之辨識：預設模式於本函數所偵測之失敗(輸入無效或轉換失敗)時不拋錯而回傳空物件{}，而空物件{}亦為合法輸入之結果(如b642obj('e30=')(即'{}'之base64))，故不可由回傳值判斷成敗；須辨識失敗時請設opt.returnWithStateAndMsg為true，以回傳之state === 'error'判定(只涵蓋本函數所偵測之失敗，msg為錯誤訊息)
 * @example
 *
 * console.log(b642obj('eyJhIjoxfQ=='))
 * // => { a: 1 }
 *
 * console.log(b642obj(NaN, { returnWithStateAndMsg: true }))
 * // => { state: 'error', msg: 'invalid b64: must be a string' }
 *
 */
function b642obj(b64, opt = {}) {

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
    if (!isstr(b64)) {
        return retError('invalid b64: must be a string')
    }

    //obj, 內部一律以returnWithStateAndMsg取狀態, 逐一判識後才把結果交給下一步, 錯誤訊息前置來源函數名以利分辨是哪一步出錯; 另須攔截非預期錯誤, 否則會外拋至呼叫端
    let obj = {}
    try {

        let rstr = b642str(b64, { returnWithStateAndMsg: true })
        if (rstr.state === 'error') {
            return retError(`b642str: ${rstr.msg}`)
        }

        let rj = j2o(rstr.msg, { returnWithStateAndMsg: true })
        if (rj.state === 'error') {
            return retError(`j2o: ${rj.msg}`)
        }
        obj = rj.msg

    }
    catch (err) {
        //訊息為固定詞彙(V19、V20, 不轉出原生錯誤之文字), 細節經opt之診斷出口(預設靜默)
        diagIfAsked(opt, '[wsemi b642obj] can not convert b64 to obj', err)
        return retError('can not convert b64 to obj')
    }

    if (returnWithStateAndMsg) {
        return {
            state: 'success',
            msg: obj,
        }
    }
    else {
        return obj
    }
}


export default b642obj
