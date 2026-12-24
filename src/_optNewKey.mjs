import plainKind from './_plainKind.mjs'


//本檔為內部使用, 不由index匯出: 讀「既有函數新增之K3例外鍵」(影響判定結果、資料口徑或寫入內容之opt鍵; dspec〈輸入參數之檢測機制〉§4 V4、§11), 排程第895項
//  只在呼叫端確實給了該自有鍵時才嚴格; 其餘情形視為未給, 使未給新鍵之呼叫行為逐位不變(getOptReader之rd.strict對非一般物件之opt一律拋錯, 會改變既有呼叫):
//    opt非物件(undefined、null、原始值)、不可讀(查自有鍵即拋錯, 如已撤銷之Proxy)、無此自有鍵、值為undefined或null: 未給
//    有此自有鍵而opt非一般物件(類別實例、陣列等; 判定同isPlainObj): err 'invalid opt: must be a readable object'
//    讀取拋錯、未通過check(回傳非恰為true、拋錯): err 'invalid opt.<key>: must be <desc>'(不帶輸入值)
//  只讀一次(檢測之值即使用之值)
//  rejectNull為true者, null亦為「給了」而須通過check(值為null代表呼叫端自己都不明, 視為未給會放行原應核對之動作者用之: execProcessKillPid之opt.startMs)


//readNewKey, 回傳{ err, v }: err為null代表未給(v為undefined)或有效(v為原值), 否則為固定詞彙之訊息字串
function readNewKey(opt, key, check, desc, rejectNull = false) {

    //未給
    if (opt === null || (typeof opt !== 'object' && typeof opt !== 'function')) {
        return { err: null, v: undefined }
    }
    let has = false
    try {
        has = Object.prototype.hasOwnProperty.call(opt, key)
    }
    catch (e) {
        has = false //不可讀(已撤銷之Proxy、陷阱拋錯): 同未給, 既有行為不變
    }
    if (!has) {
        return { err: null, v: undefined }
    }

    //讀取一次
    let v
    try {
        v = opt[key]
    }
    catch (e) {
        return { err: `invalid opt.${key}: must be ${desc}`, v: undefined }
    }
    if (v === undefined || (v === null && rejectNull !== true)) {
        return { err: null, v: undefined }
    }

    //V4: 嚴格鍵之opt須為一般物件
    if (plainKind(opt) !== 'plain') {
        return { err: 'invalid opt: must be a readable object', v: undefined }
    }

    let ok = false
    try {
        ok = check(v) === true
    }
    catch (e) {
        ok = false
    }
    if (!ok) {
        return { err: `invalid opt.${key}: must be ${desc}`, v: undefined }
    }

    return { err: null, v }
}


export default readNewKey
