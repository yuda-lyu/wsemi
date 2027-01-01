import getDiagBriefErr from './getDiagBriefErr.mjs'
import maskDiagText from './maskDiagText.mjs'
import safeText from './_safeText.mjs'


//REASON_MAX, reason至多取之字元數(wsemi輸入檢測之說明字串皆短於此)
let REASON_MAX = 300


//SCAN_MAX, 判定與遮罩時看原字串之字元數
let SCAN_MAX = 1024


/**
 * 檢查wsemi檔案函數之結果物件，失敗時以呼叫端給定之固定訊息拋出Error
 *
 * wsemi之檔案函數(fsCopyFile、fsCleanFolder、fsDeleteFolder、fsWriteTextAtomic等)失敗時回傳{ error }而不拋錯，本函數供呼叫端於「失敗即中止」之流程一行檢查：結果物件之error為真值時拋出new Error(msg)，訊息只為msg(不帶路徑與原錯誤之訊息)；結果之代碼為已知之系統錯誤碼(如ENOENT、EBUSY)或本套件之固定代碼(如E_READ_TAIL)時，拋出之Error之code即該代碼(依getDiagBriefErr之errCode)，其他文字不抄錄(無code)
 *
 * 原錯誤帶leftovers且為字串陣列(未能清除而留下之項目之路徑)者，拋出之Error亦帶leftovers，為其副本(空陣列照帶)；路徑只在該屬性，不寫進訊息，寫紀錄時勿整個輸出。其他形狀(如元素為{ fp, error }物件)與結果物件本身之leftovers不帶出，須由呼叫端自結果物件讀取
 *
 * 原錯誤為wsemi輸入檢測之說明字串('invalid <名稱>: …'，固定詞彙，不含輸入值)者，拋出之Error另帶reason，為該字串(本文經maskDiagText之內建遮罩，控制字元、零寬與方向控制字元換成?，至多300字元)，供判讀是哪一個參數無效；訊息仍只為msg。不是該形式之字串、本文帶路徑或網址樣式(反斜線、'://'、斜線兩側為名稱字元、詞首之'/x'；'and/or'不算)者、Error物件與其他值不帶reason(內容來源不明，可能含路徑)
 *
 * 結果物件不是物件(含null、undefined)或讀取其error即拋錯(已撤銷之Proxy等)者，無法證明成功，同樣拋出new Error(msg)(無code)；error為假值者視為成功，回傳其success(未提供者為undefined)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/chkFsResult.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} r 輸入wsemi檔案函數之結果物件{ success }或{ error }
 * @param {String} msg 輸入失敗時之訊息字串，須為非空字串(呼叫端之固定詞彙，勿帶路徑或輸入值)；非字串或空字串時同步拋出Error('invalid msg: must be a non-empty string')，先於檢查r
 * @returns {*} 回傳結果物件之success
 * @example
 *
 * console.log(chkFsResult({ success: 'done' }, 'failed to copy'))
 * // => 'done'
 *
 * try {
 *     chkFsResult({ error: Object.assign(new Error('operation failed (code EPERM)'), { code: 'EPERM' }) }, 'failed to copy')
 * }
 * catch (err) {
 *     console.log(err.message, err.code)
 *     // => failed to copy EPERM
 * }
 *
 * try {
 *     chkFsResult({ error: Object.assign(new Error('can not read the last byte of the file'), { code: 'E_READ_TAIL' }) }, 'failed to append')
 * }
 * catch (err) {
 *     console.log(err.message, err.code)
 *     // => failed to append E_READ_TAIL
 * }
 *
 * try {
 *     chkFsResult({ error: 'invalid fd: must be a non-empty string' }, 'failed to delete result folder')
 * }
 * catch (err) {
 *     console.log(err.message, err.code, err.reason)
 *     // => failed to delete result folder undefined invalid fd: must be a non-empty string
 * }
 *
 */
function chkFsResult(r, msg) {

    //check msg, 呼叫端之固定訊息須為非空字串, 先於檢查r
    if (typeof msg !== 'string' || msg === '') {
        throw new Error('invalid msg: must be a non-empty string')
    }

    //error, success, 結果物件不是物件或讀取拋錯者無法證明成功
    let error = null
    let success
    let ok = false
    try {
        if (r !== null && typeof r === 'object') {
            error = r.error
            if (!error) {
                success = r.success
                ok = true
            }
        }
    }
    catch (err) {
        ok = false
        error = null
    }
    if (ok) {
        return success
    }

    //err, 固定訊息; 原錯誤之代碼(系統錯誤碼或本套件之固定代碼)設於code, 其leftovers(字串陣列)設於leftovers
    let err = new Error(msg)
    if (error) {
        let code = getDiagBriefErr(error).errCode
        if (code !== undefined) {
            err.code = code
        }
        let left = leftoversOf(error)
        if (left !== null) {
            err.leftovers = left
        }
        let reason = typeof error === 'string' ? reasonOf(error) : null
        if (reason !== null) {
            err.reason = reason
        }
    }
    throw err
}


//RE_REASON, wsemi輸入檢測之說明字串(dspec V19): 'invalid <名稱>: '起首, 名稱為識別字、點路徑與索引(如fp、opt.fs、files[0].path); 第1群為起首, 第2群為本文
let RE_REASON = /^(invalid [A-Za-z_$][\w$.[\]-]*: )(\S[\s\S]*)$/


//RE_PATHLIKE, 本文帶路徑或網址之樣式: 反斜線, '://', 斜線兩側皆為名稱字元(相對路徑、'./x'、'C:/x'、'//主機'), 以及詞首之'/x'(絕對路徑)
let RE_PATHLIKE = /\\|:\/\/|[^\s'"`(),;=<>|[\]{}]\/[^\s'"`(),;=<>|[\]{}]|(?:^|[\s'"`(),;=<>|[\]{}:])\/[^\s/]/


//reasonOf, 由原錯誤之說明字串取reason, 不採用者回null: 非V19形式者; 本文帶路徑樣式者(fail-closed, wsemi自身之說明字串不含路徑, 'and/or'除外); 本文經內建遮罩(R-DIAG-01)
//僅看前SCAN_MAX字元(reason取至多REASON_MAX字元, 其後之內容不會交出), 使超長字串之成本有界
function reasonOf(s) {
    let m = RE_REASON.exec(s.slice(0, SCAN_MAX))
    if (m === null || RE_PATHLIKE.test(m[2].replace(/(^|\s)and\/or(?=$|[\s,.;:)])/g, '$1'))) { //只有獨立之'and/or'不算路徑('a/and/or'仍算)
        return null
    }
    return safeText(m[1] + maskDiagText(m[2]), REASON_MAX, '')
}


//leftoversOf, 原錯誤之leftovers(未能清除而留下之項目之路徑)之副本; 不是字串陣列或讀取拋錯者為null
function leftoversOf(error) {
    try {
        let v = error.leftovers
        if (!Array.isArray(v)) {
            return null
        }
        let r = Array.from(v)
        return r.every((s) => typeof s === 'string') ? r : null
    }
    catch (err) {
        return null
    }
}


export default chkFsResult
