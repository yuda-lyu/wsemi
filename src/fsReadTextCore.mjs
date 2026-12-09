import { fsDiagCtx, toResultErrorDiag } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'


/**
 * 後端nodejs由檔案讀取utf-8文字
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsReadTextCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供readFileSync；缺漏(未給、null、非物件、缺少readFileSync)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing readFileSync'(不帶輸入值)
 * @param {Boolean} [opt.logDetail=false] 輸入讀檔失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，讀檔失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsReadText] can not read file'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表檔案內容utf-8字串，提供鍵error代表錯誤訊息(讀檔之錯誤：Node原生錯誤(如ENOENT)之訊息帶出路徑，改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；注入之fs拋出非Error之值時為其字串)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @example
 * need test in nodejs.
 *
 * //see fsReadText
 *
 */
function fsReadTextCore(fp, opt = {}) {
    return readTextWith(fp, opt, null)
}


//readTextWith, fsReadTextCore與fsReadJson共用之單一實作: dctx為呼叫端之診斷快照(fsReadJson以其label, R-FS-DIAG-01規則6), null時由opt取(fsReadText之label)
function readTextWith(fp, opt, dctx) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return {
            error: msgFp,
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7); 呼叫端已給dctx者(fsReadJson)沿用
    let dep = fsDepsOpt(opt, ['fs'])
    if (dctx === null) {
        dctx = fsDiagCtx(dep.opt, 'fsReadText', 'read file')
    }

    let bErr = false //是否出錯以布林旗標判定, 不以errTemp是否為null判定(注入之fs可拋出null)
    let errTemp = null

    //readFileSync
    let j = ''
    try {

        //fs
        let { fs } = dep

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 以說明字串回報(不帶輸入值)
        let msgDeps = chkFsDeps({ fs }, { fs: ['readFileSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        j = fs.readFileSync(fp, 'utf8')
    }
    catch (err) {
        // console.log(err)
        bErr = true
        errTemp = err
    }

    if (bErr) {
        return {
            error: toResultErrorDiag(errTemp, dctx), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        }
    }
    return {
        success: j,
    }
}


export { readTextWith }
export default fsReadTextCore
