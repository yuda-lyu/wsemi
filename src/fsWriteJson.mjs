import fs from 'fs'
import { writeJsonWith } from './fsWriteJsonCore.mjs'


/**
 * 後端nodejs將物件或陣列轉成JSON格式文字再儲存至檔案
 *
 * 寫檔經fsWriteTextCore：目標已存在且為他檔之硬連結(連結數大於1)時，先移除目標此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)；目標為符號連結者照舊經之寫入其指向
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteJson.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {Object|Array} inp 輸入物件或陣列數據
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useFormat=false] 輸入是否格式化(縮排2空白)布林值，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsWriteJson] can not write json'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串，提供鍵error代表錯誤訊息(inp非物件或陣列時為說明字串'invalid inp: must be an object or array'，inp之toJSON回傳undefined或函數等而無法以JSON表示時為說明字串'invalid inp: must be serializable to JSON'(不建立資料夾、不寫檔)，序列化或寫檔失敗時為Error物件，寫檔之Node原生錯誤其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(原錯誤經opt.funLog、opt.logDetail之診斷出口取得；上層資料夾建立失敗即回傳該錯誤(上層路徑之某一段為檔案者code為'ENOTDIR'))，toJSON拋出非Error之值時為其字串)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fp: must be a file path'(本機之Windows具名管道照常寫入，同fsWriteTextCore)；路徑之檢查於inp之型別檢查之後、序列化(執行toJSON)之前；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsWriteJson'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let inp = { str: '測試中文', val: 123.45, int: 5 }
 *
 *     let fn1 = 't1.json'
 *     let fp1 = `${fdt}/${fn1}`
 *
 *     let r1 = fsWriteJson(fp1, inp)
 *     console.log('fsWriteJson', r1)
 *     ms.push({ 'fsWriteJson': r1 })
 *
 *     let c1 = fs.readFileSync(fp1, 'utf8')
 *     console.log('readFileSync', c1)
 *     ms.push({ 'readFileSync': c1 })
 *
 *     let fn2 = 't2.json'
 *     let fp2 = `${fdt}/${fn2}`
 *
 *     let r2 = fsWriteJson(fp2, inp, { useFormat: true })
 *     console.log('fsWriteJson', r2)
 *     ms.push({ 'fsWriteJson': r2 })
 *
 *     let c2 = fs.readFileSync(fp2, 'utf8')
 *     console.log('readFileSync', c2)
 *     ms.push({ 'readFileSync': c2 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsWriteJson { success: './_test_fsWriteJson/t1.json' }
 * // readFileSync {"str":"測試中文","val":123.45,"int":5}
 * // fsWriteJson { success: './_test_fsWriteJson/t2.json' }
 * // readFileSync {
 * //   "str": "測試中文",
 * //   "val": 123.45,
 * //   "int": 5
 * // }
 * // ms [
 * //   { fsWriteJson: { success: './_test_fsWriteJson/t1.json' } },
 * //   { readFileSync: '{"str":"測試中文","val":123.45,"int":5}' },
 * //   { fsWriteJson: { success: './_test_fsWriteJson/t2.json' } },
 * //   {
 * //     readFileSync: '{\n  "str": "測試中文",\n  "val": 123.45,\n  "int": 5\n}'
 * //   }
 * // ]
 *
 */
function fsWriteJson(fp, inp, opt = {}) {
    return writeJsonWith(fp, inp, opt, fs)
}


export default fsWriteJson


