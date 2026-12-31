import path from 'path'
import fs from 'fs'
import fsCopyFolderCore from './fsCopyFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, fsDiagSnapInto, withCause } from './_fsDiag.mjs'
import mergeInject from './_mergeInject.mjs'
import readUseSync, { omitUseSync } from './_readUseSync.mjs'


/**
 * 後端nodejs複製資料夾
 *
 * 任何寫入之前先以實際路徑判定來源與目標：兩者相同或互相包含(含經連結、大小寫不同寫法等到達；目標尚不存在者取其最近之既存上層)回傳error，其訊息為'invalid fpTar: must not be the same as, inside, or contain fpSrc'(code：'EINVAL')，不寫入任何項目
 * 來源任一層含連結(符號連結、Windows之junction)回傳error，其訊息為'invalid fpSrc: must not contain a link'(code：'EINVAL')；寫入目標之對應路徑(fpTar本身除外)含連結回傳error，其訊息為'invalid copy target: must not be or cross a link inside fpTar'(code：'EINVAL')；兩者皆於任何寫入之前判定，不把連結建到目標。目標與來源為同一檔(dev與ino相同，不論連結數)者不寫入(視為已同步；磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫)；覆寫目標內連結數大於1之其他檔案(硬連結)時先移除該目標路徑再寫入，其他硬連結不受影響，該目標檔成為新檔(細節見fsCopyFolderCore)
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * 非Windows之系統上，fpSrc與fpTar之路徑含'..'者以作業系統實際到達之資料夾為準(連結之後之'..'為其所指處之上層)。'..'之前有一段不存在或為檔案者(如'不存在/../a')作業系統到不了，一律拒收而不建立、寫入、改名或刪除任何項目：來源同不存在者，回傳error，其訊息為'invalid fpSrc: must be an existing folder'(code：'ENOENT')；目標回傳error，其訊息為'invalid fpTar: must be a folder or not exist'(code：'ENOENT'或'ENOTDIR')。目標之上層尚未建立而不含此種'..'者(如'新夾/子夾')照常建立
 *
 * 路徑寫法之檢查(非空字串、不含NUL、以點或半形空白結尾之名稱、保留裝置名等)先於任何opt.fs之呼叫：寫法無效者不呼叫opt.fs之任何函數即回傳error
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；回傳值與訊息仍為所給之字串；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源資料夾路徑字串
 * @param {String} fpTar 輸入目的資料夾路徑字串，須不存在，或為資料夾、指向資料夾之連結；為檔案、特殊項目或指向已不存在處之連結者，於讀取來源之前即回傳error，其訊息為'invalid fpTar: must be a folder or not exist'(code：'ENOTDIR')，來源為空資料夾時亦同
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步函數布林值，須恰為false才改為非同步並回傳Promise(只讀一般物件之自有屬性)，給了而非布林(如'false'、0、null)、讀取拋錯、為繼承鍵，或opt非一般物件(類別實例、陣列、函數)者視為未給取預設true(同步)，預設true
 * @param {Function} [opt.funSkip=null] 輸入排除回呼(rel, fpSrcItem, { isFolder })=>Boolean，回傳true者不複製、資料夾不走入；規則(回傳值、訊息、目標位於被排除子樹內時允許複製)見fsCopyFolderCore之opt.funSkip，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之細節布林值，須為true才生效，預設false(靜默)，細節見fsCopyFolderCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsCopyFolder] can not copy folder'，detail為{ rel, err }，rel為出錯處自fpSrc起之相對路徑，err為原錯誤，其path、dest遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsCopyFolderCore
 * @returns {Object|Promise} 若useSync=true回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，若useSync=false則回傳Promise，resolve回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(同上)，不觸發reject，複製完成與失敗皆於讀寫兩端之檔案關閉後才resolve(R-FS-STREAM-DONE-01)，故可立即改名、刪除所在之資料夾，寫入端於關閉時才回報之錯誤亦為error，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let testSyncEmpty = async () => {
 *     let ms = []
 *
 *     let fpSrc = './_test_fsCopyFolder_src'
 *     let fpTar = './_test_fsCopyFolder_tar'
 *     fsCreateFolder(fpSrc)
 *     fsDeleteFolder(fpTar)
 *
 *     fsCreateFolder(`${fpSrc}/lay1/lay2`)
 *     fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)
 *
 *     // fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
 *     // fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
 *     // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
 *     // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')
 *
 *     let rc = fsCopyFolder(fpSrc, fpTar)
 *     ms.push({ 'sync-empty-copy-folder': rc })
 *
 *     let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
 *     ms.push({ 'sync-empty-is-folder-1': b1 })
 *     let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
 *     ms.push({ 'sync-empty-is-folder-2': b2 })
 *     let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
 *     ms.push({ 'sync-empty-is-file-1': b3 })
 *     let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
 *     ms.push({ 'sync-empty-is-file-2': b4 })
 *
 *     fsDeleteFolder(fpSrc)
 *     fsDeleteFolder(fpTar)
 *
 *     // console.log('ms', ms)
 *     return ms
 * }
 *
 * let testSync = async () => {
 *     let ms = []
 *
 *     let fpSrc = './_test_fsCopyFolder_src'
 *     let fpTar = './_test_fsCopyFolder_tar'
 *     fsCreateFolder(fpSrc)
 *
 *     fsCreateFolder(`${fpSrc}/lay1/lay2`)
 *     fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)
 *
 *     fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
 *     fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
 *     fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
 *     fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')
 *
 *     let rc = fsCopyFolder(fpSrc, fpTar)
 *     ms.push({ 'sync-copy-folder': rc })
 *
 *     let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
 *     ms.push({ 'sync-is-folder-1': b1 })
 *     let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
 *     ms.push({ 'sync-is-folder-2': b2 })
 *     let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
 *     ms.push({ 'sync-is-file-1': b3 })
 *     let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
 *     ms.push({ 'sync-is-file-2': b4 })
 *
 *     fsDeleteFolder(fpSrc)
 *     fsDeleteFolder(fpTar)
 *
 *     // console.log('ms', ms)
 *     return ms
 * }
 *
 * let testAsyncEmpty = async () => {
 *     let ms = []
 *
 *     let fpSrc = './_test_fsCopyFolder_src'
 *     let fpTar = './_test_fsCopyFolder_tar'
 *     fsCreateFolder(fpSrc)
 *
 *     fsCreateFolder(`${fpSrc}/lay1/lay2`)
 *     fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)
 *
 *     // fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
 *     // fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
 *     // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
 *     // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')
 *
 *     await fsCopyFolder(fpSrc, fpTar, { useSync: false })
 *         .then((res) => {
 *             // console.log('res', res)
 *             ms.push({ 'async-empty-copy-folder': res })
 *         })
 *         .catch((err) => {
 *             console.log('err', err)
 *         })
 *
 *     let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
 *     ms.push({ 'async-empty-is-folder-1': b1 })
 *     let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
 *     ms.push({ 'async-empty-is-folder-2': b2 })
 *     let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
 *     ms.push({ 'async-empty-is-file-1': b3 })
 *     let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
 *     ms.push({ 'async-empty-is-file-2': b4 })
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
 *     let fpSrc = './_test_fsCopyFolder_src'
 *     let fpTar = './_test_fsCopyFolder_tar'
 *     fsCreateFolder(fpSrc)
 *
 *     fsCreateFolder(`${fpSrc}/lay1/lay2`)
 *     fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)
 *
 *     fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
 *     fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
 *     fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
 *     fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')
 *
 *     await fsCopyFolder(fpSrc, fpTar, { useSync: false })
 *         .then((res) => {
 *             // console.log('res', res)
 *             ms.push({ 'async-copy-folder': res })
 *         })
 *         .catch((err) => {
 *             console.log('err', err)
 *         })
 *
 *     let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
 *     ms.push({ 'async-is-folder-1': b1 })
 *     let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
 *     ms.push({ 'async-is-folder-2': b2 })
 *     let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
 *     ms.push({ 'async-is-file-1': b3 })
 *     let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
 *     ms.push({ 'async-is-file-2': b4 })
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
 *     ms = [...ms, ...await testSyncEmpty()]
 *     ms = [...ms, ...await testSync()]
 *     ms = [...ms, ...await testAsyncEmpty()]
 *     ms = [...ms, ...await testAsync()]
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // => ms [
 * //   {
 * //     'sync-empty-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' }
 * //   },
 * //   { 'sync-empty-is-folder-1': true },
 * //   { 'sync-empty-is-folder-2': true },
 * //   { 'sync-empty-is-file-1': false },
 * //   { 'sync-empty-is-file-2': false },
 * //   { 'sync-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' } },
 * //   { 'sync-is-folder-1': true },
 * //   { 'sync-is-folder-2': true },
 * //   { 'sync-is-file-1': true },
 * //   { 'sync-is-file-2': true },
 * //   {
 * //     'async-empty-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' }
 * //   },
 * //   { 'async-empty-is-folder-1': true },
 * //   { 'async-empty-is-folder-2': true },
 * //   { 'async-empty-is-file-1': false },
 * //   { 'async-empty-is-file-2': false },
 * //   {
 * //     'async-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' }
 * //   },
 * //   { 'async-is-folder-1': true },
 * //   { 'async-is-folder-2': true },
 * //   { 'async-is-file-1': true },
 * //   { 'async-is-file-2': true }
 * // ]
 *
 */
function fsCopyFolder(fpSrc, fpTar, opt = {}) {
    let dctx = fsDiagCtx(opt, 'fsCopyFolder', 'copy folder') //診斷出口之快照, 入口取一次, Core與catch共用(R-FS-DIAG-01規則7)

    //useSync, 模式只讀一次(只讀一般物件之自有屬性且須恰為布林; 非布林、不可讀者取預設true即同步, S2)
    let useSync = readUseSync(opt, true)

    try {
        let o = mergeInject({ path, fs }, omitUseSync(opt)) //opt.fs、opt.path給undefined視為未給取Node內建(V5); useSync已讀過, 展開時剔除(其存取器拋錯不使整個失敗)
        o.useSync = useSync //Core之模式即此值
        return fsCopyFolderCore(fpSrc, fpTar, fsDiagSnapInto(o, dctx))
    }
    catch (err) {

        //opt本身或其他屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 轉為結果物件而不同步拋出; 回傳形式同fsCopyFolderCore(useSync為false時以Promise resolve)
        let r = withCause({
            error: toResultErrorDiag(err, dctx, ''), //Error原樣, 其餘轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01; 展開opt之錯誤rel為'')
        })
        return useSync ? r : Promise.resolve(r)

    }
}


export default fsCopyFolder
