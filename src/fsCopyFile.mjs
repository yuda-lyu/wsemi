import path from 'path'
import fs from 'fs'
import fsCopyFileCore from './fsCopyFileCore.mjs'
import { fsDiagCtx, toResultErrorDiag, fsDiagSnapInto, withCause } from './_fsDiag.mjs'
import mergeInject from './_mergeInject.mjs'
import readUseSync, { omitUseSync } from './_readUseSync.mjs'


/**
 * 後端nodejs複製檔案
 *
 * 目標與來源為同一檔(兩路徑字串相同，或跟進連結後dev與ino相同；含目標經連結、硬連結或其他寫法到達來源者)時回成功而不寫入。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫(細節見fsCopyFileCore)
 *
 * 目標已存在且為他檔之硬連結(連結數大於1，與來源非同一檔)時，先移除目標此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)；目標本身為符號連結者照舊經連結寫入其指向。詳見fsCopyFileCore
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpTar: must be a file path'，上層資料夾名之訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * 路徑寫法之檢查(非空字串、不含NUL、以點或半形空白結尾之名稱、保留裝置名等)先於任何opt.fs之呼叫：寫法無效者不呼叫opt.fs之任何函數即回傳error
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；回傳值與訊息仍為所給之字串；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源檔案路徑字串，須為一般檔案：來源本身為連結(符號連結，不論其所指為何)者不跟進，回傳error，其訊息為'invalid fpSrc: must be an existing file'(code：不存在為'ENOENT'，資料夾為'EISDIR'，連結與特殊項目為'EINVAL')；要複製連結所指之檔案者，先以fsRealPath取其真實路徑再傳入：fsCopyFile(fsRealPath(fpSrc), fpTar)(fsRealPath於無法取得時回傳null，傳入即因路徑無效而回error)
 * @param {String} fpTar 輸入目的檔案路徑字串；為資料夾或指向資料夾之連結者回傳error，其訊息為'operation failed (code EISDIR)'(code：'EISDIR')，不寫入；為指向已不存在處之連結者，Windows為code為'ENOENT'之Error物件，其他平台經連結建立其指向之檔案
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步函數布林值，須恰為false才改為非同步並回傳Promise(只讀一般物件之自有屬性)，給了而非布林(如'false'、0、null)、讀取拋錯、為繼承鍵，或opt非一般物件(類別實例、陣列、函數)者視為未給取預設true(同步)，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsCopyFileCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsCopyFile] can not copy file'，detail為{ rel, err }(同fsCopyFolder)，rel恆為''，err為原錯誤，其path、dest遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsCopyFileCore
 * @returns {Object|Promise} 若useSync=true回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，若useSync=false則回傳Promise，resolve回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(同上)，不觸發reject，複製完成與失敗皆於讀寫兩端之檔案關閉後才resolve(R-FS-STREAM-DONE-01)，故可立即改名、刪除所在之資料夾，寫入端於關閉時才回報之錯誤亦為error，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fpSrc: must be a file path'或'invalid fpTar: must be a file path'，不讀不寫(目標為本機之Windows具名管道者照常寫入，細節見fsCopyFileCore)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let testSync = async () => {
 *     let ms = []
 *
 *     let fpSrc = './_test_fsCopyFile_src'
 *     let fpTar = './_test_fsCopyFile_tar'
 *     fsCreateFolder(fpSrc)
 *     fsCreateFolder(fpTar)
 *
 *     fs.writeFileSync(`${fpSrc}/t1.txt`, 'abc', 'utf8')
 *
 *     let rc = fsCopyFile(`${fpSrc}/t1.txt`, `${fpTar}/_t1.txt`)
 *     ms.push({ 'sync-copy-file': rc })
 *
 *     let b1 = fsIsFile(`${fpTar}/_t1.txt`)
 *     ms.push({ 'sync-is-file': b1 })
 *
 *     fsDeleteFolder(fpSrc)
 *     fsDeleteFolder(fpTar)
 *
 *     // console.log('ms', ms)
 *     return ms
 * }
 *
 * let testAsync = async () => {
 *     let ms = []
 *
 *     let fpSrc = './_test_fsCopyFile_src'
 *     let fpTar = './_test_fsCopyFile_tar'
 *     fsCreateFolder(fpSrc)
 *     fsCreateFolder(fpTar)
 *
 *     fs.writeFileSync(`${fpSrc}/t1.txt`, 'abc', 'utf8')
 *
 *     await fsCopyFile(`${fpSrc}/t1.txt`, `${fpTar}/_t1.txt`, { useSync: false })
 *         .then((res) => {
 *             // console.log('res', res)
 *             ms.push({ 'async-copy-folder': res })
 *         })
 *         .catch((err) => {
 *             console.log('err', err)
 *         })
 *
 *     let b1 = fsIsFile(`${fpTar}/_t1.txt`)
 *     ms.push({ 'async-is-file': b1 })
 *
 *     fsDeleteFolder(fpSrc)
 *     fsDeleteFolder(fpTar)
 *
 *     // console.log('ms', ms)
 *     return ms
 * }
 *
 * let test = async () => {
 *     let ms = []
 *     let msSync = await testSync()
 *     ms = [...ms, ...msSync]
 *     let msAsync = await testAsync()
 *     ms = [...ms, ...msAsync]
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // => ms [
 * //   {
 * //     'sync-copy-file': { success: 'done: ./_test_fsCopyFile_tar/abc/_t1.txt' }
 * //   },
 * //   { 'sync-is-file': false },
 * //   {
 * //     'async-copy-folder': { success: 'done: ./_test_fsCopyFile_tar/abc/_t1.txt' }
 * //   },
 * //   { 'async-is-file': false }
 * // ]
 *
 */
function fsCopyFile(fpSrc, fpTar, opt = {}) {
    let dctx = fsDiagCtx(opt, 'fsCopyFile', 'copy file') //診斷出口之快照, 入口取一次, Core與catch共用(R-FS-DIAG-01規則7)

    //useSync, 模式只讀一次(只讀一般物件之自有屬性且須恰為布林; 非布林、不可讀者取預設true即同步, S2)
    let useSync = readUseSync(opt, true)

    try {
        let o = mergeInject({ path, fs }, omitUseSync(opt)) //opt.fs、opt.path給undefined視為未給取Node內建(V5); useSync已讀過, 展開時剔除(其存取器拋錯不使整個失敗)
        o.useSync = useSync //Core之模式即此值
        return fsCopyFileCore(fpSrc, fpTar, fsDiagSnapInto(o, dctx))
    }
    catch (err) {

        //opt本身或其他屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 轉為結果物件而不同步拋出; 回傳形式同fsCopyFileCore(useSync為false時以Promise resolve)
        let r = withCause({
            error: toResultErrorDiag(err, dctx, ''), //Error原樣, 其餘轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
        return useSync ? r : Promise.resolve(r)

    }
}


export default fsCopyFile
