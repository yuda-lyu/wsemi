import diagIfAsked from './_diagIfAsked.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import toResultError from './_toResultError.mjs'
import { fsErrOrig } from './_fsErrMsg.mjs'


/**
 * 取結果物件型fs函數之診斷情境，內部共用不對外(R-FS-DIAG-01)
 *
 * 於函數入口呼叫一次：以pickDiagOpt取opt之logDetail、funLog快照(各鍵讀一次、讀取拋錯或型別不合視為未給、永不拋錯)，其後之診斷皆用此快照不再讀opt；
 * label為固定詞彙'[wsemi <name>] can not <act>'(name為對外函數名、不帶Core，不含任何輸入值)
 *
 * @param {Object} opt 輸入設定物件(Core傳fsDepsOpt正規化後者)
 * @param {String} name 輸入對外函數名字串
 * @param {String} act 輸入動作詞彙字串
 * @returns {Object} 回傳物件{ diag: { logDetail, funLog }, label }
 */
function fsDiagCtx(opt, name, act) {
    return { diag: pickDiagOpt(opt), label: `[wsemi ${name}] can not ${act}` }
}


/**
 * 同fsDiagCtx，快照取自getOptReader之讀取函數(同一次讀取，與opt.debug之警告共用funLog；R-FS-DIAG-01規則7)，內部共用不對外
 *
 * rd須於建立時以ropt.keys預讀'funLog'、'logDetail'(入口快照)；rd.read讀取拋錯或opt非一般物件者為undefined(視為未給)；logDetail須===true，funLog須為函數，其餘為false、null；永不拋錯
 *
 * defer為true者(批2：Safe系與原子寫入家族)另帶q(佇列)：其後之診斷先依序存入，於檔案作業、清除與結果物件定稿後由fsDiagFlush依序送出(外審B F05：診斷之出口〔使用端程式〕不得於收尾之前執行而改變同次操作之結果)
 *
 * @param {Function} rd 輸入getOptReader之回傳
 * @param {String} name 輸入對外函數名字串
 * @param {String} act 輸入動作詞彙字串
 * @param {Boolean} [defer=false] 輸入是否延後送出診斷布林值，預設false(當下送出)
 * @returns {Object} 回傳物件{ diag: { logDetail, funLog }, label }，defer為true者另帶q
 */
function fsDiagCtxRd(rd, name, act, defer = false) {
    let fl = rd.read('funLog')
    let dctx = { diag: { logDetail: rd.read('logDetail') === true, funLog: typeof fl === 'function' ? fl : null }, label: `[wsemi ${name}] can not ${act}` }
    if (defer) {
        dctx.q = []
    }
    return dctx
}


/**
 * 送出延後之診斷(fsDiagCtxRd之defer)，依存入之次序各一則，送出後清空佇列；無佇列者不動作，內部共用不對外(R-FS-DIAG-01規則8)
 *
 * 經_diagIfAsked(永不拋錯：出口拋錯、回傳rejected Promise皆吞)；於結果物件定稿後、回傳前呼叫
 *
 * @param {Object} dctx 輸入fsDiagCtxRd之回傳
 */
function fsDiagFlush(dctx) {
    let q = dctx.q
    if (q === undefined || q.length === 0) {
        return
    }
    dctx.q = []
    for (let [o, d] of q) {
        diagIfAsked(dctx.diag, dctx.label, o, false, d)
    }
}


/**
 * 結果物件之error值正規化並於原生錯誤被淨化時出診斷，內部共用不對外(R-FS-DIAG-01，結果物件型fs函數之單一淨化點)
 *
 * 先以toResultError(err)組好回傳值(讀取原錯誤之次序與修前相同，出口其後改寫原錯誤亦不影響回傳)；回傳值為新建之Error者即Node原生錯誤被淨化為'operation failed (code X)'，只此情形經_diagIfAsked以dctx之快照與label交出原錯誤(不再讀原錯誤之code)：
 * detail為原錯誤本身，給rel者(走訪樹之函數)為{ rel, err }；err為內層已淨化之Error者(fsErrSan所登記，取自_fsErrMsg之fsErrOrig)改交其最內層之原錯誤；原錯誤之path、dest於細節內遮罩(R-DIAG-01規則5)；未給funLog亦未開logDetail則不輸出。
 * 其餘之值(本套件之固定訊息、無code之Error、字串)不出診斷。永不拋錯(出口拋錯、回傳rejected Promise皆吞)
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @param {Object} dctx 輸入fsDiagCtx之回傳
 * @param {String} [rel] 輸入走訪樹之函數出錯處之相對路徑(根為'')，單一路徑之函數不給
 * @returns {Error|String} 回傳同toResultError
 */
function toResultErrorDiag(err, dctx, rel) {
    return sanitize(err, dctx, (o) => (rel === undefined ? o : { rel, err: o }))
}


/**
 * 同toResultErrorDiag，供批2(fs之Safe系與原子寫入家族，R-FS-DIAG-01規則5、6)：detail為{ step, err }，給rel者(fsCopyFolderSafe之copy步)為{ step, rel, err }，內部共用不對外
 *
 * @param {*} err 輸入捕捉之錯誤值
 * @param {Object} dctx 輸入fsDiagCtxRd之回傳
 * @param {String} step 輸入失敗之步驟字串(如'prepare'、'copy'、'commit'、'cleanup')
 * @param {String} [rel] 輸入複製資料夾出錯處之相對路徑(根為'')，其餘不給
 * @returns {Error|String} 回傳同toResultError
 */
function toResultErrorStep(err, dctx, step, rel) {
    return sanitize(err, dctx, (o) => (rel === undefined ? { step, err: o } : { step, rel, err: o }))
}


/**
 * 寫入、刪除類結果物件函數之失敗結果附原錯誤，內部共用不對外(第1369項⓪之二)
 *
 * res.error為fsErrSan淨化所得之Error(原生錯誤)者，於res加不列舉之cause(最內層之原錯誤)供呼叫端併入自家之診斷出口；列舉屬性、JSON.stringify與error之訊息不變；
 * 其餘(本套件之固定訊息、無code之Error、字串)及成功之結果不加。cause含路徑等原生屬性，只供程式內使用，不可原樣寫入記錄或回應(R-FS-ERRMSG-01)
 *
 * @param {Object} res 輸入結果物件
 * @returns {Object} 回傳res本身
 */
function withCause(res) {
    let o = fsErrOrig(res.error)
    if (o !== res.error) {
        Object.defineProperty(res, 'cause', { value: o, enumerable: false, writable: true, configurable: true })
    }
    return res
}


//sanitize, toResultErrorDiag與toResultErrorStep之單一實作: 先組回傳值, 回傳為新建之Error(原生錯誤被淨化)者以mkDetail(原錯誤)為細節出診斷(dctx帶佇列者先存入, 由fsDiagFlush送出)
//  原錯誤取fsErrSan所登記者(r為toResultError經fsErrSan所建; 內層已淨化而再拋出者為其最內層之原錯誤, 如fsCopyFolderCore之prepareGuard、fsCleanFolderCore經fsCreateFolderCore建立、fsCopyFileSafe之sha256驗證經fsGetFileHashCore之同步模式; R-FS-DIAG-01規則5、6)
function sanitize(err, dctx, mkDetail) {
    let r = toResultError(err)
    if (r !== err && typeof r === 'object') {
        let o = fsErrOrig(r)
        if (Array.isArray(dctx.q)) {
            dctx.q.push([o, mkDetail(o)])
        }
        else {
            diagIfAsked(dctx.diag, dctx.label, o, false, mkDetail(o))
        }
    }
    return r
}


/**
 * 包裝展開opt(mergeInject)所得之物件以入口之快照覆寫診斷兩鍵，內部共用不對外(R-FS-DIAG-01規則7)
 *
 * 供以mergeInject展開opt再交Core之包裝(fsCopyFile、fsCopyFolder、fsCreateFile)：Core與包裝之catch共用入口之同一快照(不因getter每次回傳不同值而分歧)；展開本身照舊(讀opt之全部可列舉鍵，拋錯由包裝之catch轉結果物件，同修前)
 *
 * @param {Object} o 輸入mergeInject之回傳(本函數改寫並回傳之)
 * @param {Object} dctx 輸入fsDiagCtx之回傳
 * @returns {Object} 回傳o
 */
function fsDiagSnapInto(o, dctx) {
    o.logDetail = dctx.diag.logDetail
    o.funLog = dctx.diag.funLog
    return o
}


export { fsDiagCtx, fsDiagCtxRd, fsDiagFlush, toResultErrorDiag, toResultErrorStep, withCause, fsDiagSnapInto }
