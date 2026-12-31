import { fsErrCode } from './_fsErrMsg.mjs'


//execFailReason, execCli結果之機器可判讀失敗欄位(failReason、errorCode)與settle事件reason之共用詞彙, 單一出處, 內部共用不對外(R-EXEC-REASON-01)
//  failReason(僅ok為false之結果帶此鍵, 值為固定詞彙, 不含輸入值):
//    error     子進程未能啟動(spawn同步拋錯、'error'事件、cwd不存在、不存在之.cmd/.bat等), 另帶errorCode(作業系統或node之錯誤碼, 取不到時不帶此鍵)
//    params    輸入無效而未啟動(command非非空字串或含NUL、opt及其選項值不可讀、spawn同步拋錯之node參數檢查失敗如args或env值含NUL; 後者settle事件仍為error(事件不改), 故此情形事件reason與failReason不同))
//    timeout   逾時, 樹殺後收到close
//    stuck     逾時, 樹殺後3秒仍未收到close而強制定案(子進程未能結束)
//    exit      非零離開碼(未被訊號終止)
//    signal    被訊號終止
//    validate  離開碼0而opt.validate判定失敗
//    truncated 離開碼0而輸出因maxBuffer被丟棄, 且opt.failOnTruncated為true
//  settle事件之reason與其共用同一詞彙: ok、exit(非零離開碼或被訊號終止, 後者另帶signal, failReason則分為exit與signal)、timeout、validate、error、stuck、truncated、abort; params無事件(啟動前即回報), signal不是settle事件之reason
//    abort     由opt.signal中止: 本函數以signal.reason reject而無結果物件, 故不是failReason之取值
//  done事件之reason另有spawn、enoent、code2、stopped、exhausted(不屬本詞彙), 失敗而因truncated結束者為truncated, 由opt.signal中止者為abort
let EXEC_REASON = Object.freeze({
    ok: 'ok',
    error: 'error',
    params: 'params',
    timeout: 'timeout',
    stuck: 'stuck',
    exit: 'exit',
    signal: 'signal',
    validate: 'validate',
    truncated: 'truncated',
    abort: 'abort',
})


//FAIL_REASONS, failReason之全部取值(供測試與文件核對)
let FAIL_REASONS = Object.freeze(['error', 'params', 'timeout', 'stuck', 'exit', 'signal', 'validate', 'truncated'])


//SETTLE_REASONS, settle事件reason之全部取值(供測試與文件核對)
let SETTLE_REASONS = Object.freeze(['ok', 'exit', 'timeout', 'validate', 'error', 'stuck', 'truncated', 'abort'])


//ARG_ERR_CODES, node自身檢查spawn參數(args、env、cwd等之型別或值, 如含NUL)失敗時之錯誤碼; 此類失敗源於使用端輸入, 非作業系統之啟動失敗
let ARG_ERR_CODES = new Set(['ERR_INVALID_ARG_VALUE', 'ERR_INVALID_ARG_TYPE'])


/**
 * 判定spawn同步拋錯是否為node之參數檢查失敗(內部共用不對外)
 *
 * 真Error且code為ERR_INVALID_ARG_VALUE或ERR_INVALID_ARG_TYPE者屬之(如args含NUL、env值含NUL); ENOENT、EPERM、ENAMETOOLONG、UNKNOWN等作業系統層之啟動失敗不屬之; 不拋錯
 *
 * @param {*} err 輸入spawn同步拋出之錯誤值
 * @returns {Boolean} 回傳是否為node之參數檢查失敗
 */
function isArgErr(err) {
    let c = fsErrCode(err)
    return c !== null && ARG_ERR_CODES.has(c)
}


/**
 * 組失敗結果之機器可判讀欄位(內部共用不對外)
 *
 * @param {String} reason 輸入失敗原因字串，取EXEC_REASON之值
 * @param {*} [err=undefined] 輸入未能啟動時之錯誤值，只於reason為error時取其錯誤碼，真Error且code為英數字與底線字串(不含本套件E_起頭者)才帶errorCode，取不到時不帶此鍵
 * @param {String} [code=''] 輸入execSpawnError所得之錯誤碼，取得到err之錯誤碼且有給時以此為準(cwd無效者其碼一律為ENOENT)，使errorCode與error文字所列者相同，預設''
 * @returns {Object} 回傳{ failReason }或{ failReason, errorCode }，供展開至結果物件；不拋錯
 */
function failFields(reason, err, code = '') {
    let f = { failReason: reason }
    if (reason === EXEC_REASON.error) {
        let c = fsErrCode(err)
        if (c !== null) {
            f.errorCode = code || c
        }
    }
    return f
}


export { EXEC_REASON, FAIL_REASONS, SETTLE_REASONS, failFields, isArgErr }
