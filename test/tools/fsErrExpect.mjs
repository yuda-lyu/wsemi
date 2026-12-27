//fsErrExpect.mjs: fs系函數之原生錯誤固定詞彙(R-FS-ERRMSG-01, W-23)之測試期望值算法, 單一定義供各測試與執行器共用
//  獨立於src(不import src/_fsErrMsg.mjs), 依契約自行算出期望值, 免得實作與期望同源而斷言空轉
//  狀態不合、讀不到狀態、系統錯誤之對外形狀為帶code之Error(R-FS-STATEERR-01、R-FS-STATE-01), 引數無效為說明字串; 以errShape描述實際值, 以stateShape、sysShape、rejectShape算出期望值, 兩者以deepStrictEqual比對
//  原生錯誤: 真Error且code為字串(/^[A-Za-z0-9_]{1,64}$/)而不以E_起頭(ENOENT、EPERM、EBUSY、EISDIR、ERR_INVALID_ARG_TYPE等); 無code之Error與非Error值不屬之


//expectErrCode, 取原生錯誤之code, 非原生錯誤(含本套件自建E_起頭者)回傳null
function expectErrCode(err) {
    try {
        if (err instanceof Error || Object.prototype.toString.call(err) === '[object Error]') { //含跨realm之Error
            let c = err.code
            if (typeof c === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(c) && !c.startsWith('E_')) {
                return c
            }
        }
    }
    catch (e) {}
    return null
}


//errShape, 描述錯誤值: Error為['Error', message, code](沒有code者為null), 其餘為[型別, String(值)]
//  帶有code鍵而其值不是字串者(含null、undefined)另加一項'code is not a string', 與沒有code者可分辨: 沒有錯誤碼之錯誤不得設code: null
function errShape(v) {
    if (v instanceof Error) {
        let r = ['Error', v.message, Object.prototype.hasOwnProperty.call(v, 'code') ? v.code : null]
        return 'code' in v && typeof v.code !== 'string' ? [...r, 'code is not a string'] : r
    }
    return [v === null ? 'null' : typeof v, String(v)]
}


//stateShape, 狀態不合之期望值: 固定訊息msg與代碼code之Error
function stateShape(msg, code) {
    return ['Error', msg, code]
}


//sysShape, 讀不到狀態與系統錯誤之期望值: 固定詞彙加錯誤碼, 且帶同一code
function sysShape(code) {
    return ['Error', `operation failed (code ${code})`, code]
}


//stateErr、sysErr, 同stateShape、sysShape之期望值, 以Error物件表示: 供以deepStrictEqual直接比對結果物件者使用(比對名稱、訊息、自有可列舉鍵〔code〕與cause)
function stateErr(msg, code) {
    let e = new Error(msg)
    e.code = code
    return e
}
function sysErr(code) {
    return stateErr(`operation failed (code ${code})`, code)
}


//rejectShape, 注入之相依拋出err時, 以Error交出之函數(結果物件型與reject型)之期望值: 原生錯誤同sysShape, 其他Error原樣, 非Error之值為說明字串
function rejectShape(err) {
    let c = expectErrCode(err)
    if (c !== null) {
        return sysShape(c)
    }
    return err instanceof Error ? errShape(err) : ['string', String(err)]
}


export { errShape, stateShape, sysShape, stateErr, sysErr, rejectShape }
