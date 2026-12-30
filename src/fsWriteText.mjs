import fs from 'fs'
import fsWriteTextCore from './fsWriteTextCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs寫入utf-8文字至檔案
 *
 * 目標已存在且為他檔之硬連結(連結數大於1)時，先移除目標此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)；目標為符號連結者照舊經之寫入其指向。詳見fsWriteTextCore
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteText.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {String} c 輸入utf-8文字數據，必須為字串(空字串為有效內容)；非字串(含Buffer、TypedArray、undefined、null、數字、物件等)為無效，回傳error為說明字串'invalid c: must be a string'(不帶輸入值)，不建立上層資料夾亦不寫檔
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsWriteTextCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsWriteText] can not write file'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsWriteTextCore
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串，提供鍵error代表錯誤訊息(寫檔或建立上層資料夾之Error物件，上層路徑之某一段為檔案者code為'ENOTDIR')，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fp: must be a file path'，不建立上層資料夾亦不寫檔(本機之Windows具名管道照常寫入，細節見fsWriteTextCore)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；寫入過程遇Node原生錯誤(讀寫、建立資料夾之失敗，error之訊息因此為固定詞彙加錯誤碼)者，結果物件另有不可列舉之cause為原錯誤，供程式判斷或診斷，引數無效、狀態不合等本套件自身之訊息則沒有；cause含路徑，不可原樣寫入記錄或回應；cause之code可與error之code不同(如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，路徑已存在之'EEXIST'等由本函數自行判定者沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsWriteText'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     let b1 = fsIsFile(fp)
 *     console.log('fsWriteText(before)', b1)
 *     ms.push({ 'fsWriteText(before)': b1 })
 *
 *     let b2 = fsWriteText(fp, 'abc')
 *     console.log('fsWriteText', b2)
 *     ms.push({ 'fsWriteText': b2 })
 *
 *     let b3 = fsIsFile(fp)
 *     console.log('fsWriteText(after)', b3)
 *     ms.push({ 'fsWriteText(after)': b3 })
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
 * // fsWriteText(before) false
 * // fsWriteText { success: './_test_fsWriteText/abc/t1.txt' }
 * // fsWriteText(after) true
 * // readFileSync abc
 * // ms [
 * //   { 'fsWriteText(before)': false },
 * //   { fsWriteText: { success: './_test_fsWriteText/abc/t1.txt' } },
 * //   { 'fsWriteText(after)': true },
 * //   { readFileSync: 'abc' }
 * // ]
 *
 */
function fsWriteText(fp, c, opt = {}) {
    return fsWriteTextCore(fp, c, { fs, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs固定
}


export default fsWriteText
