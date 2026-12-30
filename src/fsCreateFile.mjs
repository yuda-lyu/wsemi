import fs from 'fs'
import fsCreateFileCore from './fsCreateFileCore.mjs'
import { fsDiagCtx, toResultErrorDiag, fsDiagSnapInto, withCause } from './_fsDiag.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs建立檔案
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Buffer|TypedArray|DataView|String} [data=''] 輸入檔案內容資料，預設''；未給(undefined)或null視為未給而取預設''；其餘非字串、非Buffer、TypedArray、DataView者(數字、布林、物件、陣列、函數、包裝String等)為無效，回傳error為說明字串'invalid data: must be a string, Buffer, TypedArray or DataView'(不帶輸入值)，於建立上層資料夾與寫檔之前判定
 * @param {Object} [opt={}] 輸入寫入設定物件，只讀取其encoding、logDetail與funLog鍵；非物件(含編碼字串簡寫，如'utf8')不被採用，編碼為預設'utf8'，預設{}
 * @param {String} [opt.encoding='utf8'] 輸入編碼字串，預設'utf8'
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsCreateFileCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsCreateFile] can not create file'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsCreateFileCore
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fp: must be a file path'；路徑已存在時(含判定之後、建立之前被他方建立者，以排他方式建立)回傳error，其訊息為'invalid fp: must not already exist'(code：'EEXIST')，不寫入(細節見fsCreateFileCore)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；寫入過程遇Node原生錯誤(讀寫、建立資料夾之失敗，error之訊息因此為固定詞彙加錯誤碼)者，結果物件另有不可列舉之cause為原錯誤，供程式判斷或診斷，引數無效、狀態不合等本套件自身之訊息則沒有；cause含路徑，不可原樣寫入記錄或回應；cause之code可與error之code不同(如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，路徑已存在之'EEXIST'等由本函數自行判定者沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsCreateFile'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsCreateFile(before)', b1)
 *     ms.push({ 'fsCreateFile(before)': b1 })
 *
 *     let b2 = fsCreateFile(fp, 'abc', { encoding: 'utf8' })
 *     console.log('fsCreateFile', b2)
 *     ms.push({ 'fsCreateFile': b2 })
 *
 *     let b3 = fsIsFile(fp)
 *     console.log('fsCreateFile(after)', b3)
 *     ms.push({ 'fsCreateFile(after)': b3 })
 *
 *     let c = fs.readFileSync(fp, 'utf8')
 *     console.log('readFileSync', c)
 *     ms.push({ 'readFileSync': c })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsCreateFile(before) false
 * // fsCreateFile { success: 'done: ./_test_fsCreateFile/abc/t1.txt' }
 * // fsCreateFile(after) true
 * // readFileSync abc
 * // ms [
 * //   { 'fsCreateFile(before)': false },
 * //   { fsCreateFile: { success: 'done: ./_test_fsCreateFile/abc/t1.txt' } },
 * //   { 'fsCreateFile(after)': true },
 * //   { readFileSync: 'abc' }
 * // ]
 *
 */
function fsCreateFile(fp, data, opt = {}) {
    let dctx = fsDiagCtx(opt, 'fsCreateFile', 'create file') //診斷出口之快照, 入口取一次, Core與catch共用(R-FS-DIAG-01規則7)
    try {
        return fsCreateFileCore(fp, data, fsDiagSnapInto(mergeInject({ fs }, opt), dctx)) //opt.fs給undefined視為未給取Node內建fs(V5)
    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 轉為結果物件而不同步拋出; Error原樣, 其餘轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }
}


export default fsCreateFile
