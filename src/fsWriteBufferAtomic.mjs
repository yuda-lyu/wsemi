import fs from 'fs'
import path from 'path'
import fsWriteAtomic, { KIND_BUF } from './_fsWriteAtomic.mjs'


/**
 * 後端nodejs原子寫入二進位內容(Buffer或Uint8Array)至檔案(先以排他方式寫入同資料夾之暫存檔，再以rename取代目標檔)
 *
 * 同fsWriteTextAtomic之契約(兩者共用同一份實作)，差別只在內容為二進位：逐位元組寫入(不帶編碼，不經任何字串轉換)。寫入中途中止(行程被終止、當機)時，目標檔不會是寫到一半的半份，仍為原內容或完整新內容；適用於正式輸出之圖檔、二進位快取與索引檔等由記憶體位元組產生之檔案(fsCreateFile只建立新檔且直接寫入、fs.writeFileSync為直接覆寫，中止時皆會留下半份)。以rename取代目標，故目標成為新檔：不保留原目標檔之權限(含擁有者與ACL)、建立時間與檔案識別碼，皆依作業系統對新檔之規定(fsWriteTextAtomic亦同)；須保留者請就地覆寫。不呼叫fsync，故不保證斷電後之耐久性
 *
 * buf須為可讀之Uint8Array(Node之Buffer屬之；長度0為有效內容；View只寫出其檢視之範圍)，否則回傳error說明字串'invalid buf: must be a Uint8Array'(字串、null、ArrayBuffer、DataView、其他TypedArray)或'invalid buf: must be readable binary'(底層ArrayBuffer已分離或越界之檢視)，不建立資料夾亦不寫入。目標為資料夾、連結或特殊項目者回傳error，其訊息為'invalid fp: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')；fp以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者回傳'invalid fp: must be a file path'
 *
 * Windows下目標檔被任何行程開著時rename之有上限重試(EPERM、EBUSY、EACCES)，用盡即回傳error，目標維持原內容，不退回就地覆寫。同fs系列函數以結果物件回報，不同步拋錯；任何失敗路徑皆清除本次建立之暫存檔(仍無法清除者附leftovers)。固定使用Node內建之fs與path(不讀呼叫端之opt.fs、opt.path)，opt只讀一般物件之自有屬性，細節見fsWriteBufferAtomicCore
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * 非Windows平台取代既有之一般檔時，新檔沿用原檔之權限位元(讀、寫、執行共9個位元；不受umask影響，setuid、setgid、sticky位元與擁有者、群組不沿用)，opt.followLink為true者以所指之檔為準，其餘同fsWriteTextAtomic
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteBufferAtomic.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑非空字串，必須給定；上層資料夾不存在時自動建立(opt.createParent為false者不建立)
 * @param {Uint8Array} buf 輸入檔案內容，必須給定且為可讀之Uint8Array(Node之Buffer屬之)；其餘皆為無效，不隱含轉換(字串請用fsWriteTextAtomic)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，只讀其自有屬性，非一般物件或不可讀時各鍵取預設，預設{}
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可)，非預期輸入視為未給，預設3；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)
 * @param {Boolean} [opt.createParent=true] 輸入上層資料夾不存在時是否自動建立布林值，只有原始布林false才不建立：上層須為既存之資料夾(或指向資料夾之連結)，否則回傳error，其訊息為'invalid fp: must be in an existing folder'(code：上層不存在為'ENOENT'，更上層之某一段為檔案者亦同；上層為檔案或特殊項目者為'ENOTDIR')，不建立任何項目；非預期之輸入視為未給(取預設true)，預設true(自動建立)
 * @param {Boolean} [opt.followLink=false] 輸入fp為連結時是否寫入其所指之檔布林值，只有原始布林true才生效，預設false(連結一律回傳error)；生效時連結本身保留，暫存檔建於所指之檔之資料夾並就地取代該檔，success仍為所給之fp：①所指尚不存在(懸空)者於其所指之位置建立(同一般寫入；上層資料夾之建立依opt.createParent)；②連結循環、解析途中無權限者回傳error，其訊息為'invalid fp: must be a file or not exist'(code：'EINVAL')；③所指為資料夾者同訊息(code：'EISDIR')；連結於呼叫之初解析一次，其間改指他處者不跟著改
 * @param {String} [opt.name='fp'] 輸入訊息內之參數名稱，供使用端以自己之參數名回報(如給'fpOut'者訊息為'invalid fpOut: must be a file path')，只換fp之名稱而不影響判定；淨化同chkPath(控制字元、零寬與方向控制字元換成?，至多64字元)，非非空字串者視為未給，預設'fp'
 * @param {Number|Date} [opt.mtime=null] 輸入檔案之修改時間，為毫秒之有限數(1970年起算，可為小數與負數)或有效之Date，未給、undefined或null者不設定。於暫存檔就位之前設定，目標檔自出現起即為此時間，不會先以現在之時間出現；存取時間為寫入當下。給了而無效(NaN、Infinity、Invalid Date、字串等；含opt非一般物件而有此鍵)者不寫入，回傳error為說明字串'invalid opt.mtime: must be a finite number of milliseconds or a valid Date'；設不了者不就位、清除暫存檔並回傳error，原檔不變：設定後即回讀核對，與所給相差逾2秒者(檔案系統或Node無法表示，Windows為1970年以前與2106年2月7日以後)其訊息為'invalid opt.mtime: must be a time that the file system can store'(code：'EINVAL')。精度依檔案系統：Windows之NTFS實測與所給相差不到0.01毫秒，FAT系為2秒，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.createParent、opt.followLink為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsWriteBufferAtomic] can not write file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'write'(寫入暫存檔)、'commit'(就位))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'cleanup'，不含殘留之路徑；順序同leftovers)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試以事件(而非等待時間)同步與診斷，事件種類見fsWriteTextAtomicCore，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串(同fsWriteTextAtomic)；提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表)，不帶輸入值；上層資料夾建立失敗者為Error物件，上層路徑之某一段為檔案者code為'ENOTDIR')；暫存檔無法清除時另帶leftovers為[{ fp, error }]；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsWriteBufferAtomic'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fp = `${fdt}/abc/t1.bin`
 *
 *     let b1 = fsWriteBufferAtomic(fp, new Uint8Array([0, 1, 254, 255]))
 *     console.log('fsWriteBufferAtomic', b1)
 *     ms.push({ 'fsWriteBufferAtomic': b1 })
 *
 *     let b2 = fsWriteBufferAtomic(fp, Buffer.from([255, 254, 0, 128, 3])) //取代既有檔, 不留暫存檔
 *     ms.push({ 'overwrite': b2 })
 *     ms.push({ 'readFileSync': [...fs.readFileSync(fp)] }) //逐位元組相同, 不經編碼轉換
 *     ms.push({ 'tmp left': fs.readdirSync(`${fdt}/abc`) })
 *
 *     let b3 = fsWriteBufferAtomic(fdt, new Uint8Array(1)) //目標為資料夾, 回傳error為帶code之Error物件
 *     ms.push({ 'folder target': [b3.error.message, b3.error.code] })
 *
 *     let b4 = fsWriteBufferAtomic(fp, 'abc') //內容非Uint8Array, 回傳error說明字串
 *     ms.push({ 'invalid buf': b4 })
 *
 *     let b5 = fsWriteBufferAtomic('', new Uint8Array(1)) //必須參數無效, 回傳error說明字串
 *     ms.push({ 'invalid fp': b5 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsWriteBufferAtomic { success: './_test_fsWriteBufferAtomic/abc/t1.bin' }
 * // ms [
 * //   { fsWriteBufferAtomic: { success: './_test_fsWriteBufferAtomic/abc/t1.bin' } },
 * //   { overwrite: { success: './_test_fsWriteBufferAtomic/abc/t1.bin' } },
 * //   { readFileSync: [ 255, 254, 0, 128, 3 ] },
 * //   { 'tmp left': [ 't1.bin' ] },
 * //   {
 * //     'folder target': [ 'invalid fp: must be a file or not exist', 'EISDIR' ]
 * //   },
 * //   { 'invalid buf': { error: 'invalid buf: must be a Uint8Array' } },
 * //   { 'invalid fp': { error: 'invalid fp: must be a non-empty string' } }
 * // ]
 *
 */
function fsWriteBufferAtomic(fp, buf, opt = {}) {
    return fsWriteAtomic(fp, buf, opt, KIND_BUF, { fs, path }) //固定使用內建fs與path, 不展開opt(不讀opt.fs、opt.path)
}


export default fsWriteBufferAtomic
