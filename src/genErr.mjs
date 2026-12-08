import isPlainObj from './isPlainObj.mjs'


//RESERVED, extra內不採用之鍵: code、message由位置參數決定, name、stack屬Error本身
let RESERVED = ['code', 'message', 'name', 'stack']


//載入時取得之內建(呼叫端其後改寫全域不影響)
let objKeys = Object.keys
let getOwnDesc = Object.getOwnPropertyDescriptor
let defProp = Object.defineProperty
let captureStackTrace = typeof Error.captureStackTrace === 'function' ? Error.captureStackTrace : null


//snapExtra, extra之快照: 一般物件之自有可列舉字串鍵(不含RESERVED); 非一般物件或讀取拋錯(已撤銷之Proxy、存取器拋錯)整份視為未給(K3), 不拋錯
function snapExtra(extra) {
    if (extra === undefined || extra === null) {
        return []
    }
    try {
        if (!isPlainObj(extra)) {
            return []
        }
        let kvs = []
        for (let k of objKeys(extra)) {
            if (RESERVED.indexOf(k) >= 0) {
                continue
            }
            //依當下之自有描述子取值: 先前之存取器已移除本鍵者略過(不往原型鏈取繼承之值)
            let d = getOwnDesc(extra, k)
            if (d === undefined) {
                continue
            }
            kvs.push([k, typeof d.get === 'function' ? d.get.call(extra) : d.value])
        }
        return kvs
    }
    catch (err) {
        return []
    }
}


/**
 * 產生帶代碼之錯誤物件(Error)
 *
 * 參數順序為(code, message, extra)，同wsemi內部fsEnsureBins、fsDownloadFileVerify之錯誤物件與多數使用端之寫法
 * 回傳new Error(message)，其code為所給之代碼(自有可列舉屬性，同Node系統錯誤之err.code)；message原樣，不併入code與extra之值(訊息不回顯值，需'[code] 訊息'之字串者自行組字)；name為'Error'
 * extra之自有可列舉字串鍵逐一設為錯誤物件之自有可列舉屬性(以defineProperty設定，'__proto__'等鍵亦只成為一般屬性，不改原型)；其中cause依原生Error之cause設為自有不可列舉屬性(同new Error(message, { cause }))；code、message、name、stack四鍵不採用(由位置參數與Error本身決定)；Symbol鍵與繼承鍵不採用
 * extra為選配：未給(undefined、null)、非一般物件(陣列、Error、類別實例等)或讀取拋錯(已撤銷之Proxy、存取器拋錯)者整份視為未給，不拋錯(K3)
 * code與message為必須參數：須為非空原始字串，否則同步拋出Error('invalid code: must be a non-empty string')或Error('invalid message: must be a non-empty string')(訊息不帶輸入值)
 * 執行環境提供Error.captureStackTrace(V8，含Node與Chromium)時，堆疊自呼叫端起算(不含本函數之框)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/genErr.test.mjs Github}
 * @memberOf wsemi
 * @param {String} code 輸入錯誤代碼字串，須為非空字串，如'E_COPY'、'E_TIMEOUT'
 * @param {String} message 輸入錯誤訊息字串，須為非空字串，原樣作為Error之message
 * @param {Object} [extra={}] 輸入附加欄位物件，須為一般物件，自有可列舉字串鍵逐一設於錯誤物件(cause為不可列舉，code、message、name、stack不採用)，非預期之輸入視為未給，預設{}
 * @returns {Error} 回傳錯誤物件
 * @example
 *
 * let err = genErr('E_COPY', 'can not copy the file', { step: 'place' })
 * console.log(err instanceof Error, err.code, err.message, err.step)
 * // => true E_COPY can not copy the file place
 *
 * let errCause = genErr('E_READ', 'can not read the manifest', { cause: new Error('inner') })
 * console.log(errCause.cause.message, Object.keys(errCause))
 * // => inner [ 'code' ]
 *
 * try {
 *     genErr('', 'msg')
 * }
 * catch (e) {
 *     console.log(e.message)
 * }
 * // => invalid code: must be a non-empty string
 *
 */
function genErr(code, message, extra = {}) {

    //check, code、message為必須參數(訊息不帶值)
    if (typeof code !== 'string' || code === '') {
        throw new Error('invalid code: must be a non-empty string')
    }
    if (typeof message !== 'string' || message === '') {
        throw new Error('invalid message: must be a non-empty string')
    }

    //kvs, extra之快照(先於建立錯誤物件讀完, 讀取拋錯整份視為未給)
    let kvs = snapExtra(extra)

    //err
    let err = new Error(message)
    if (captureStackTrace !== null) {
        captureStackTrace(err, genErr) //堆疊自呼叫端起算
    }

    //extra之欄位: 以defineProperty設定(不經setter, '__proto__'亦為一般屬性); cause同原生為不可列舉
    for (let [k, v] of kvs) {
        defProp(err, k, { value: v, writable: true, enumerable: k !== 'cause', configurable: true })
    }

    //code, 最後設定(同Node系統錯誤為自有可列舉屬性)
    defProp(err, 'code', { value: code, writable: true, enumerable: true, configurable: true })

    return err
}


export default genErr
