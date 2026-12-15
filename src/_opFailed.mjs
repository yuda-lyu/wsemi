//固定說明詞彙之單一來源(內部模組不進index): 'operation failed'與'operation failed (code X)'
//供_fsErrMsg(fs系函數之錯誤淨化、說明字串、cause)與getDiagBriefErr之opt.format為'error'共用, 兩處之詞彙與Error之形狀(message、自有code、不帶原訊息與堆疊與cause)由此而同
//不含路徑、網址、輸入值與原錯誤之訊息; 本檔無import(依賴閉包不含Node內建模組, 瀏覽器亦可載入), 規則見sgud/rule/rulebook_diag_ext.md之R-DIAG-01規則27


//OP_FAILED, 固定說明詞彙
const OP_FAILED = 'operation failed'


//opFailedMsg, 固定說明字串: 有代碼者'operation failed (code X)', 無者'operation failed'; 代碼須已由呼叫端判定為可輸出之識別字(白名單內或格式合格)
let opFailedMsg = (code) => {
    return code === undefined || code === null ? OP_FAILED : `${OP_FAILED} (code ${code})`
}


//opFailedErr, 新建之固定說明Error: message為opFailedMsg(code), 有代碼者另帶自有資料屬性code(同值同型別); 不帶原錯誤之訊息、堆疊與cause
//code以defineProperty定義(屬性之特性同指派: 可寫、可列舉、可設定), 不用指派: 原型鏈上有唯讀之code或會拋錯之setter(原型污染)時, 指派會拋錯或落空
let opFailedErr = (code) => {
    let e = new Error(opFailedMsg(code))
    if (code !== undefined && code !== null) {
        Object.defineProperty(e, 'code', { value: code, writable: true, enumerable: true, configurable: true })
    }
    return e
}


export { OP_FAILED, opFailedMsg, opFailedErr }
