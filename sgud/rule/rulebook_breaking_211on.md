# 規則帳本: 破壞性變更(第 211 項起)

本檔為 `rulebook_breaking.md` 之分冊,收第 211 項起(第 211～225 項: 2026-12-29,wb1930,晚於 1.9.129;第 226～232 項: 2026-12-30,wc1966,晚於 1.9.130;第 233～238 項: 2026-12-30,ws1973,晚於 1.9.131;第 239～255 項: 2026-12-31,ws1708,晚於 1.9.132;第 256～260 項: 2026-12-31,ws2063,晚於 1.9.133;第 261～264 項: 2026-12-31,wl2094,晚於 1.9.134;第 265～269 項: 2027-01-01,wl2103,晚於 1.9.135;第 270～280 項: 2027-01-01,wl2135a,晚於 1.9.136;第 281～284 項: 2027-01-02,wl2135b,晚於 1.9.137).各項與 README〈Next release〉之 breaking 條目逐條相對;規則見括號內之規則號.

211.(wb1930;R-BIN-ENSURE-01 規則 26 與〈環境變數與鏡像網址之取用〉)`fsEnsureBins`、`fsEnsureBinsBudget` 之環境變數、鏡像與快取夾,舊 → 新(舊為 1.9.129):
   - **以前**: `missing` 之 `mirrorPath` 以所給之鏡像字串組成,與實際請求之網址可能不同;`opt.cacheDir` 只有空白者於 Linux、macOS 建立以空白為名之夾;`opt.mirror` 先去除首尾空白.
   - **現在**: `mirrorPath` 為正規化後之網址;`opt.cacheDir` 只有空白者一律 `E_ARG`;`opt.mirror` 照所給之值,空字串或只有空白者視為未給,網址前帶空白者 `E_ARG`.`W_BIN_CACHE`、`W_BIN_MIRROR`、`W_BIN_OFFLINE` 仍去除首尾空白,同 1.9.129.
   - **使用端要做什麼**: `opt.mirror` 不帶多餘空白.
   - **本項取代第 210 項中關於 `W_BIN_CACHE` 之敘述**(第 210 項之作法未隨任何版本發布).

212.(wb1930;R-EXEC-FAIL-01 規則 17、R-BIN-ENSURE-01 規則 26)工作目錄過長(Windows 260 字元以上)而起不來之子行程,舊 → 新:
   - **以前**: 管線之 `read ENOTCONN` 沒有人接,整個 Node.js 行程結束.
   - **現在**: `execProcess`、`execCli`、`execCliSession` 為一般之失敗;`fsEnsureBins` 以 `E_EXTRACT` reject,訊息寫明路徑過長,路徑在 `err.cwd`.
   - **使用端要做什麼**: 不必改.

213.(wb1930;R-EXEC-POSIX-01)`execProcess` 之 `mode: 'exec'` 於 Linux、macOS,舊 → 新:
   - **以前**: 指令列尾端一律加 `& exit`,該處之 `&` 為轉至背景執行,離開碼恆為 0,失敗之指令 resolve.
   - **現在**: 只於 Windows 加;離開碼非 0 或被信號結束者 reject,與另兩種模式相同.被信號結束者為 shell 所給之離開碼(`SIGKILL` 為 `code[137]`).
   - **使用端要做什麼**: 處理 reject.

214.(wb1930;R-FS-OVERLAP-01 規則 6)`fsCopyFolder`、`fsCopyFolderSafe`、`fsRenameFolderSafe`、`fsSyncFolder`(與其 Core)於 Linux、macOS 對含 `..` 之路徑,舊 → 新:
   - **以前**: 先依字面消去 `link/..`,複製得 `ENOENT` 或寫至他處,實際在來源內之目標未被拒收.
   - **現在**: 依作業系統之次序,為連結所指處之上層.Windows 不變.
   - **使用端要做什麼**: 不必改;要字面結果者先自行 `path.resolve`.

215.(wb1930;R-WATCH-ROOT-LINK-01、R-WATCH-WRITE-01)`fsWatchFile`,舊 → 新:
   - **以前**: ①路徑為指向檔案之連結者沒有任何事件;②開始監看時已有之檔立即通知 `add`,寫到一半者亦然.
   - **現在**: ①照常監看;②修改時間不足 2 秒者,待大小與修改時間 2 秒未變才通知 `add`,等待期間 `opt.onTrace` 派發 `hold`.
   - **使用端要做什麼**: 不可預期剛寫入之檔立即得 `add`.

216.(wb1930;R-PKT-KIND-01)`obj2u8arr`、`u8arr2obj` 之二進位種類(`obj2stru8arr` 不變),舊 → 新:
   - **以前**: 只有 `Uint8Array`、`Uint16Array`、`ArrayBuffer` 還原為原種類;其他型別陣列與 `DataView` 成為 `{ "0": 1 }` 之類之一般物件,`Buffer` 成為 `{ type: 'Buffer', data: […] }`.
   - **現在**: 全部型別陣列、`DataView`、`Buffer` 還原為同種類同值.只含舊三種之資料,封包之位元組不變.
   - **相容**: 1.9.129 以前之接收端讀不出含新種類之封包,整包失敗,不會得到錯誤之資料.
   - **使用端要做什麼**: 先更新接收端.

217.(wb1930;R-READABLE-01)`chkReadable` 之 `opt.elements`,舊 → 新:
   - **以前**: 以 `Symbol.toStringTag` 判定陣列,標籤為 `'Array'` 之一般物件亦逐項讀取,標籤非 `'Array'` 之真陣列不讀.
   - **現在**: 以 `Array.isArray` 判定.
   - **使用端要做什麼**: 不必改.

218.(wb1930;R-TREE-KEY-ZERO-01)`flattenTree` 之主鍵為數字 `0` 之節點,舊 → 新:
   - **以前**: 連同其子節點略去.
   - **現在**: 保留.沒有主鍵者與 `''`、`null`、`undefined`、`false`、`NaN` 仍略去.
   - **使用端要做什麼**: 不必改.

219.(wb1930;R-EMPTY-LTDT-KEYS-01)`ltdtkeysheads2mat` 之 `ltdt` 為空陣列時,舊 → 新:
   - **以前**: `keys` 無效亦回成功.
   - **現在**: 同 `ltdt` 非空者,回報 `keys` 無效.
   - **使用端要做什麼**: 要由資料取鍵者不給 `keys` 或給 `[]`.

220.(wb1930;R-FS-STATEERR-01)`fsReadJsonCore` 之 `opt.fs` 未給或缺所需函數時,舊 → 新:
   - **以前**: `state` 為 `'unreadable'`,與檔案被占用無法分辨.
   - **現在**: `state` 為 `'invalid'`.`fsReadJson` 不變;路徑無效者仍為 `'unreadable'`.
   - **使用端要做什麼**: 給 `opt.fs`.

221.(wb1930;R-PM-ABORT-01 規則 7、8)`pmTimeout`,舊 → 新:
   - **以前**: `pm` 落定與 `signal` 中止於同一段同步程式發生時,事件 `settle` 之 `by`、`ok` 可能與實際結果不符;`ms`、`signal` 無效或 `signal` 已中止者,其後 `pm` 之拒絕成為未處理之拒絕.
   - **現在**: 先發生者決定,事件與結果一致;`pm` 之拒絕一律接住.
   - **使用端要做什麼**: 不必改.

222.(wb1930;R-DOM-PICK-01)`domShowInputAndGetFiles`、`domShowInputAndGetFilesU8Arrs`,舊 → 新:
   - **以前**: 再次呼叫即移除前一次仍開著之檔案輸入元素,前一次之 Promise 永不落定.
   - **現在**: 各次各自落定.取消時不派發事件之舊瀏覽器,該次之隱藏元素留在頁面.
   - **使用端要做什麼**: 不必改.

223.(wb1930;R-DIAG-01 規則 32)`maskDiagText`、`maskDiagErr`、`maskDiagCopy` 與串流之遮罩,舊 → 新:
   - **以前**: 鍵或值之內或前後帶終端機色碼、色碼在引號之外、名稱含 `cookie` 之欄位後之 `cookie`,三種寫法未遮罩.
   - **現在**: 遮罩.其他文字不變.
   - **使用端要做什麼**: 更新逐字比對此類輸出之測試.

224.(wb1930;R-DIAG-01 規則 33)`maskDiagErr`,舊 → 新:
   - **以前**: 物件之 `toJSON` 回傳 `Error` 者不檢查該錯誤之訊息、`code` 與其他欄位;堆疊將盡時回傳部分截斷之副本.
   - **現在**: 一併檢查;堆疊不足以完成者回固定之 `new Error('***')`.
   - **使用端要做什麼**: 不必改.

225.(wb1930;R-DIAG-01 規則 34、20)`pickDiagOpt` 與 `domFadeIn`、`domFadeOut`,舊 → 新:
   - **以前**: `pickDiagOpt` 連繼承之 `logDetail`、`funLog` 與類別實例之 `opt` 亦取用(以它取兩鍵之 `evEmit`、`fs*` 等函數同);`domFadeIn`、`domFadeOut` 計時器內之錯誤一律印至主控台.
   - **現在**: `pickDiagOpt` 只讀一般物件之自有鍵,類別實例視為未給;淡入淡出之錯誤於給了 `opt.logDetail: true` 或 `opt.funLog` 時才輸出.
   - **使用端要做什麼**: 兩鍵給為一般物件之自有鍵;要錯誤細節者給 `opt.logDetail` 或 `opt.funLog`.

226.(wc1966;R-QUEUE-YIELD-01)`pmQueue` 於作業間之讓出,舊 → 新(第 226～232 項之舊為 1.9.130):
   - **以前**: 每個作業前等待 1 毫秒之計時器(Windows 實際約 15 毫秒).
   - **現在**: 讓出至下一個巨任務,不經計時器.次序與「不於呼叫當下同步開始」不變.
   - **使用端要做什麼**: 以假時鐘推進 `setTimeout` 使作業開始之測試,改為等待其 Promise.

227.(wc1966;R-EXEC-CODEPAGE-01)`execProcess` 之 `codeCmd`(`'system'`、`'auto'` 與編號寫法),舊 → 新:
   - **以前**: 437 以 `windows-1252` 解碼;720、737、775、850、852、855、857、858、862 不支援而以 utf-8 解碼;`chcp` 輸出以句點結尾之語系取不到編號而以 utf-8 解碼.
   - **現在**: 以各字碼頁之對照表解碼;取得到編號.其他字碼頁不變.`opt.debug` 之警告文字多列 `'ansi'`.
   - **使用端要做什麼**: 兩個字碼頁不同之系統上,輸出 ANSI 文字之程式改給 `codeCmd: 'ansi'`.

228.(wc1966;R-CHKPATH-01 規則 7、R-FS-TARGET-01 規則 9)`chkPath` 與 `rd.strictPath` 之 `file`、`winName`,及 `fsChkFileTarget`,於 Windows 語意,舊 → 新:
   - **以前**: 上層各段含控制字元或 `<>:"|?*` 者放行,寫出時才得 `ENOENT`.
   - **現在**: 拒收,`invalid <name>: must not contain a parent folder name with control characters or <>:"|?*`.原已被拒收者之訊息與其他平台不變.
   - **使用端要做什麼**: 不必改.

229.(wc1966;R-FS-RESULT-THROW-01)`chkFsResult` 拋出之 Error,舊 → 新:
   - **以前**: 原錯誤為說明字串者,看不出是哪一個參數無效.
   - **現在**: 該字串為 `invalid <名稱>: …` 形式者另帶 `reason`.訊息不變.
   - **使用端要做什麼**: 更新比對該錯誤全部屬性之測試.

230.(wc1966;R-FS-JSON-STATE-01)`fsReadJson`、`fsReadJsonCore` 之路徑無效(非字串、空字串、含 NUL),舊 → 新:
   - **以前**: `state` 為 `'unreadable'`,與檔案被占用無法分辨.
   - **現在**: `state` 為 `'invalid'`;`error` 不變.
   - **使用端要做什麼**: 以 `'unreadable'` 代表其他一切失敗者,一併處理 `'invalid'`.

231.(wc1966;R-EXEC-FAIL-01 規則 18)Windows 上工作目錄長於 258 字元,`execProcess`、`execCli`、`execCliSession`、`execCliJsonRpc` 之訊息,舊 → 新:
   - **以前**: 同找不到執行檔之訊息.
   - **現在**: `invalid cwd: must not be longer than 258 characters on Windows`;代碼仍為 `ENOENT`.
   - **使用端要做什麼**: 不必改.

232.(wc1966;R-EMPTY-LTDT-KEYS-01)`ltdtkeys2mat` 之 `ltdt` 為空陣列且給 `returnWithStateAndMsg` 時,舊 → 新:
   - **以前**: `keys` 無效亦回成功.
   - **現在**: 同 `ltdt` 非空者,回報 `keys` 無效.未給該選項者仍回 `[]`.
   - **使用端要做什麼**: 要由資料取鍵者不給 `keys` 或給 `[]`.

233.(ws1973;R-FS-WINNAME-01 規則 8)寫檔類與建立資料夾類函數之目標路徑,舊 → 新:
   - **以前**: 含孤立代理碼元者照寫,系統以 U+FFFD 存檔,兩個不同之路徑可落在同一檔.Windows 上含控制字元或 `<>:"|?*` 者多為寫出時之 `ENOENT`(帶代碼之 Error);`fsWriteText` 對 `a.txt:1` 建立空的 `a.txt`、內容寫入其資料流而回成功,原子寫入為 `EINVAL` 並留下空的 `a.txt`;`fsMergeFiles` 之輸出為 `invalid fpOut: must be a file or not exist`.
   - **現在**: 於入口即拒收,不取狀態、不建立任何項目,錯誤為說明字串(引數無效):孤立代理 `invalid <參數名>: must not contain a lone surrogate`(各平台);Windows 之檔名 `invalid <參數名>: must be a file path`、資料夾名 `invalid <參數名>: must not contain a parent folder name with control characters or <>:"|?*`.失敗之交出方式照各函數原有者:多數為字串(於 `error`,或 `fsMergeFiles`、`fsDownloadFile`、`fsSyncFolder` 之 reject);`fsBuildWriteStreamText` 為 `EINVAL` 之 Error(第 235 項);`fsDownloadFileVerify`、`fsEnsureBins` 為 `E_ARG` 之 Error;`fsTaskCp`、`fsTask`(`opt.fdStorage`)、`fsEvem`(`opt.fd`)、`fsSrlog`(`opt.fdLog`)與給 `reserve: true` 之 `genTmpFilePath`(`opt.fd`)拋出無代碼之 Error.`fsDownloadFileVerify` 之檔名含 `:` 者仍為其原有訊息.
   - **不變**: 讀取、列舉、刪除、複製與改名之來源、複製與同步之樹內項目;磁碟代號、UNC、`\\?\` 前綴與本機具名管道.
   - **使用端要做什麼**: 外來之檔名先經 `sanitizeFileName`;刻意寫資料流者改用 Node 之 `fs`;以 `ENOENT` 判斷此類失敗者改看字串.

234.(ws1973;R-CHKPATH-01 規則 8)`chkPath` 與 `rd.strictPath` 給 `file: true`(未給 `wellFormed`)而路徑含孤立代理碼元時,舊 → 新:
   - **以前**: 在最末段者為 `invalid <name>: must be a file path`;在上層段者放行.
   - **現在**: 皆為 `invalid <name>: must not contain a lone surrogate`.未給任何選項、只給 `winName` 與給 `segment` 者不變.
   - **使用端要做什麼**: 不必改;比對訊息之測試更新.

235.(ws1973;R-FS-WRITE-DRAIN-01)`fsBuildWriteStreamText` 之 `create` 對無效路徑,舊 → 新:
   - **以前**: reject 說明字串,與開檔失敗之 `Error` 不同形狀.
   - **現在**: reject `Error`,`code` 為 `'EINVAL'`,訊息為原字串.
   - **使用端要做什麼**: 改讀 `err.message`.

236.(ws1973;R-EXEC-JSONFILE-01 規則 7a)`execCliJsonFile` 之失敗物件,舊 → 新:
   - **以前**: `{ status, message }`.
   - **現在**: 另帶 `failReason`,`execCli` 有給 `errorCode` 者亦帶之.
   - **使用端要做什麼**: 更新比對整個物件之測試.

237.(ws1973;R-TRACE-01)`fsEvem`、`fsTask`、`pmKeyMutex` 之 `opt.onTrace`,舊 → 新:
   - **以前**: 繼承之函數(如被改寫之 `Object.prototype`)亦被呼叫.
   - **現在**: 只認自有屬性,同其他選項.
   - **使用端要做什麼**: 不必改;由原型提供者改為自有屬性.

238.(ws1973;R-B64-CALC-01 規則 5)`u8arr2b64`(與經它轉換者,如 `obj2str` 之位元組資料)對其他領域(iframe、vm、jsdom)所建之 `Uint8Array`,舊 → 新:
   - **以前**: 每個位元組寫成 4 個位元組,結果不是原內容之 base64,也不報錯.
   - **現在**: 為原內容之 base64,同本領域者.
   - **使用端要做什麼**: 不必改;以往存下之此類資料解開後每 4 個位元組取第 4 個即為原內容.

239.(ws1708;R-NAME-SANITIZE-01 規則 9)`sanitizeFileName` 給 `maxLength` 而須截斷之名稱,舊 → 新:
   - **以前**: 以碼位為單位截斷,組合字元、表情序列可能被切開.
   - **現在**: 以使用者所見之一個字為單位.
   - **不變**: 不須截斷者;不含多碼位字者(40,000 組亂數名稱逐字相同);沒有 `Intl.Segmenter` 之環境.
   - **使用端要做什麼**: 以同一輸入重算檔名去找既有檔案者,改為保存當時所用之檔名.

240.(ws1708;R-DIAG-01 規則 13)`getDiag` 之 `diag.with(src)` 與 `getDiagSecrets(src)` 給了而不是來源物件(陣列、字串、數字、布林、函數等),舊 → 新:
   - **以前**: 當成沒有秘密,文字原樣輸出,沒有訊息.
   - **現在**: 全部輸出為 `***`.
   - **不變**: `undefined`、`null` 為未給;物件照列其已知鍵.其值之型別不合與其他鍵見第 255 項.
   - **使用端要做什麼**: 給物件,如 `{ values: ['…'] }`.

241.(ws1708;R-BIN-ENSURE-01 規則 27)`fsEnsureBins` 之 `opt.env.W_BIN_OFFLINE` 給布林或數字,舊 → 新:
   - **以前**: 視為未給而連網.
   - **現在**: 取其文字判定,`true` 與 `1` 為離線.
   - **使用端要做什麼**: 不必改.

242.(ws1708;R-KEYMAP-01)鍵名為 `__proto__` 之外來資料: `getDataFromExcelFileU8Arr` 之表頭、`treeObj` 之鍵、`execCliJsonRpc` 之方法名、`execProcess`／`execCli`／`execCliSession` 之 `opt.env`、`filepathToTree` 之 `opt.bindRoot`,舊 → 新:
   - **以前**: 該鍵遺失而沒有訊息;`filepathToTree` 拋錯.
   - **現在**: 為自有鍵,照常處理.
   - **使用端要做什麼**: 不必改.

243.(ws1708;R-FS-OVERLAP-01 規則 6)Linux、macOS 上路徑於連結之後接 `..` 者,`fsCleanFolder`、`fsDeleteFolder`、`fsDeleteFolderSafe`、列舉類(`fsTreeFolder`、`fsGetFilesInFolder`、`fsGetFoldersInFolder` 與附雜湊者)、`genTmpFilePath`、`fsEvem` 之 `opt.fd`,舊 → 新:
   - **以前**: `..` 於部分步驟先依字面消去.
   - **現在**: 以作業系統實際到達之資料夾為準,同其他檔案函數;列舉所回之 `path` 位於該資料夾之下.
   - **不變**: Windows;沒有連結後接 `..` 者,回傳之路徑逐字相同.
   - **使用端要做什麼**: 要字面消去者先以 `path.resolve` 處理.

244.(ws1708;R-FS-PROTECTED-01)Linux、macOS 上 `fsRenameFolderSafe`、`fsCopyFolderSafe` 之目標最末段為 `..` 者,舊 → 新:
   - **以前**: 該資料夾存在時照常執行.
   - **現在**: 拒收,同 Windows.
   - **使用端要做什麼**: 給該資料夾本身之路徑.

245.(ws1708;R-EXEC-FAIL-01 規則 7)Linux、macOS 上 `opt.cwd` 為檔案者(`execProcess`、`execCli`、`execCliSession`、`execCliJsonRpc`),舊 → 新:
   - **以前**: 代碼 `ENOTDIR` 與一般訊息.
   - **現在**: 代碼 `ENOENT`,訊息 `invalid cwd: must be an existing folder`,同 Windows.
   - **使用端要做什麼**: 不必改.

246.(ws1708;R-FS-SAFE-01 規則 11)暫存檔或暫存資料夾於就位前被換成另一種項目者,舊 → 新:
   - **以前**: Linux 可能為 `ENOTDIR`.
   - **現在**: 各平台皆 `E_REPLACED`.
   - **使用端要做什麼**: 不必改.

247.(ws1708;R-PROC-LIST-01 規則 6)Linux 上 `execProcessList` 之 `name`,舊 → 新:
   - **以前**: Node 24 之行程為 `MainThread`.
   - **現在**: 為執行檔之檔名,如 `node`.
   - **使用端要做什麼**: 不必改.

248.(ws1708)Linux、macOS 上 `fsSrlog` 之 `useLoc`,舊 → 新:
   - **以前**: 呼叫端位置為去掉開頭 `/` 之完整路徑.
   - **現在**: 為相對於工作目錄之路徑,同 Windows.
   - **使用端要做什麼**: 不必改;依此欄篩選舊紀錄者留意兩種寫法.

249.(ws1708;R-DEP-MAJOR-01)相依套件 `diff` 由 9 升為 10,舊 → 新:
   - **以前**: `strDiff` 回傳之 `diff` 各項,鍵 `count` 在 `added`、`removed` 之前;`domCompareText` 之 unified diff 之 `Index:` 列為標題原文.
   - **現在**: `count` 在 `added`、`removed` 之後;標題含非 ASCII 字元、引號、反斜線或換行者,`Index:` 列改為加引號並跳脫(`---`、`+++` 兩列原已如此);標題以空白起訖者三列皆加引號.
   - **不變**: 差異之內容、畫面上之標題、`arrDiff`.
   - **使用端要做什麼**: 更新比對其文字或 JSON 之測試.

250.(ws1708;R-MD-TABLE-01 規則 4)`mdTable` 之連結與圖片,網址以 `<` 與 `>` 包住而以英文字母、`/`、`!`、`?` 起首者(如 `[規格](<docs/a b.md>)`),舊 → 新:
   - **以前**: 寫成 `[規格](&lt;docs/a b.md>)`,連結指到錯誤之網址或成為純文字.
   - **現在**: 寫成 `[規格](docs/a%20b.md)`,連結有效.寫法不單純者照舊(見該條已知限制).
   - **不變**: 不是連結之文字、以其他字元起首者、表格之欄列.
   - **使用端要做什麼**: 不必改;比對輸出文字之測試須更新.

251.(ws1708;R-MD-TABLE-01 規則 6 ③、⑤)`mdTable` 之格同時含強調記號或「][」與特定寫法之行內程式碼者(列於該規則),舊 → 新:
   - **以前**: 程式碼內之標籤原樣;`marked` 第 18 版(「][」者含第 4 版)會使該標籤生效而表格提早結束.
   - **現在**: 該格之行內程式碼內,標籤起首之 `<` 寫成 `&lt;`,各解析器照字面顯示,表格完整.
   - **使用端要做什麼**: 不必改.

252.(ws1708;R-MD-SECTION-01 規則 4)`mdGetSections` 於縮排 4 格以上之程式碼之後,緊接號碼不是 1 而以圍欄起首之清單項者,舊 → 新:
   - **以前**: 該項被當成段落之文字,其程式碼區塊內之 `#` 可能算成標題,其後之標題可能漏掉.
   - **現在**: 為清單項,標題與 `markdown-it` 相同.
   - **使用端要做什麼**: 不必改.

253.(ws1708;R-FS-OVERLAP-01 規則 6)Linux、macOS 上 `fsCopyFolder`、`fsCopyFolderSafe`、`fsRenameFolderSafe`、`fsSyncFolder`(與其 Core)之來源或目標,`..` 之前有一段不存在或為檔案者(`不存在/../a`),舊 → 新:
   - **以前**: 視同 `a` 而照常執行.
   - **現在**: 拒收而不動任何資料夾.來源為 `must be an existing folder`(`ENOENT`),目標為 `must be a folder or not exist`(`ENOENT` 或 `ENOTDIR`).
   - **不變**: Windows;目標之上層尚未建立而不含這種 `..` 者(`新夾/子夾`)照常建立.
   - **使用端要做什麼**: 不必改;要字面消去者先以 `path.resolve` 處理.

254.(ws1708;R-FS-OVERLAP-01 規則 6、R-WATCH-ROOT-LINK-01、R-BIN-ENSURE-01 規則 28)Linux、macOS 上路徑於連結之後接 `..` 者,`fsWatchFolder`、`fsWatchFile`,與 `fsEnsureBins` 之 `opt.pkgRoot`、`opt.cacheDir`、`W_BIN_CACHE`,舊 → 新:
   - **以前**: 先依字面消去,監看或使用另一資料夾.
   - **現在**: 以作業系統實際到達之位置為準;事件之 `fp` 與回傳之路徑為該位置之絕對路徑.
   - **不變**: Windows;沒有連結後接 `..` 者;鏡像資料夾與清單檔之路徑.
   - **使用端要做什麼**: 要字面消去者先以 `path.resolve` 處理.

255.(ws1708;R-DIAG-01 規則 13)`getDiagSecrets(src)` 所列之鍵給了而型別不合(`{ values: { a: '…' } }`、布林、函數),與 `diag.with(src)` 帶有其他鍵(`{ token: '…' }`),舊 → 新:
   - **以前**: 當成沒有該項秘密,文字原樣輸出,沒有訊息.
   - **現在**: 全部輸出為 `***`.
   - **不變**: `getDiagSecrets` 可傳入整個設定物件,其餘之鍵不影響結果;值為 `undefined`、`null` 者為未給.
   - **使用端要做什麼**: 秘密置於所列之鍵;`diag.with` 只給這些鍵.

256.(ws2063;R-OPT-READER-01 規則 22)`getOptReader` 之 `rejectUnknown: true` 之訊息,舊 → 新:
   - **以前**: `invalid opt: must only have keys a, b`;鍵多者於 1000 字元處截斷,可能斷在鍵名中間.
   - **現在**: 第一個未宣告之鍵為 32 字元以內之識別字者,末尾加 ` (unknown key: zz)`;鍵多者只列完整之鍵名,其後 ` and N more`.
   - **不變**: 拒收與否;合計 1000 字元以內而該鍵不是識別字者之訊息.
   - **使用端要做什麼**: 更新比對整句之測試;鍵名可能為祕密者不把訊息交給他人.

257.(ws2063;R-ARRAY-LENGTH-01 規則 1)收陣列而核對 `length` 之函數,對造假之陣列 Proxy,舊 → 新:
   - **以前**: 少報 `length` 而略過者全為空位、不可列舉或經 `ownKeys` 隱藏者放行;`ownKeys` 拋錯者拒收.
   - **現在**: 前三者拒收;`ownKeys` 拋錯而 `length` 相符者放行.`chkValues` 對屬性描述陷阱於某索引拋錯者,訊息指出該元素.
   - **不變**: 真陣列;不攔截 `length` 之 Proxy.
   - **使用端要做什麼**: 不必改.

258.(ws2063;R-FS-TARGET-01 規則 10)`fsChkFileTarget` 於 Linux、macOS 對含 `..` 或重複分隔字元之路徑,舊 → 新:
   - **以前**: `不存在/../a.txt`、`a//b.txt` 一類之結果可能與實際寫入不同.
   - **現在**: 與實際寫入相同(`opt.atomic` 給與不給皆是;最末段為懸空連結而未給 `opt.atomic` 者仍拒收).
   - **不變**: Windows;沒有此類寫法之路徑.
   - **使用端要做什麼**: 不必改.

259.(ws2063;R-FS-OVERLAP-01 規則 6)`fsRenameFolder` 於 Linux、macOS 之新路徑,`..` 之前有一段不存在或為檔案者,舊 → 新:
   - **以前**: 先建立該段再改名;改名失敗時該段仍留下.
   - **現在**: 回 `invalid fdNew: must be a folder or not exist`(`ENOENT`、`ENOTDIR`),不建立任何資料夾,同 `fsRenameFolderSafe`.
   - **不變**: Windows;`新夾/a` 一類尚未建立之上層.
   - **使用端要做什麼**: 要字面消去者先以 `path.resolve` 處理.

260.(ws2063;R-CHKPATH-01 規則 6)`chkPath`、`rd.strictPath` 之 `winName: true`,於 Windows 語意下最末段含控制字元或 `<>:"|?*` 者,舊 → 新:
   - **以前**: 放行,至寫檔或建立資料夾時才失敗.
   - **現在**: `invalid <name>: must not contain a name with control characters or <>:"|?*`.
   - **不變**: 其他平台;給 `file: true` 者(原即拒收).
   - **使用端要做什麼**: 不必改;比對 `chkPath` 結果之測試依新訊息更新.

261.(wl2094;R-DL-VERIFY-01 規則 5)`fsDownloadFileVerify`(含 `Core`)失敗時之錯誤(權杖類,只記現行行為):
   - **現在**: `err.url` 只有來源與路徑(`https://host/path/file.zip`),不含帳號密碼、查詢與片段;無法解析者為 `(invalid-url)`,不是 http(s) 者只有協定.訊息、`cause` 各層與 `rejectText` 內之查詢參數值與帳號密碼一律為 `***`,主機與路徑仍可辨認;轉址後之網址同此.
   - **不變**: 錯誤碼、步驟、重試次數;`opt.onTrace` 之事件;成功時之結果.
   - **使用端要做什麼**: 以 `err.url` 重新下載者改用自己所給之網址;比對 `err.url` 之測試更新.

262.(wl2094;R-DIAG-01 規則 35)`maskDiagText`、`maskDiagErr`、`maskDiagCopy`、`genDiagStreamMasker` 與 `getDiag` 之輸出,對網址查詢內之簽章(權杖類,只記現行行為):
   - **現在**: 前一字元為 `?` 或 `&` 之 `sig`、`signature`、`X-Amz-Signature`、`X-Goog-Signature`(不分大小寫),其值為 `***`,不須列於秘密清單.
   - **不變**: 一般文字之 `signature: …`、`sig=…`;名稱只是含有這些字者(`signatures`、`my-signature`);`opt.credPatterns` 為 `false` 者;其他查詢參數.
   - **使用端要做什麼**: 不必改;比對遮罩後文字之測試更新.

263.(wl2094;R-FS-CWD-01)收檔案或資料夾路徑而需要等待之函數(站點見該條之表),呼叫後才切換工作目錄(`process.chdir`)者,舊 → 新:
   - **以前**: 相對路徑於實際讀寫時才解析,可能讀寫切換後之工作目錄下之項目.
   - **現在**: 一律以呼叫當時之工作目錄為準.`fsCopyFolder` 非同步模式之 `opt.funSkip` 第 2 引數改為絕對路徑(同步模式原即如此);`opt.path` 有給而提供 `resolve` 之 `Core`,交給 `opt.fs` 者為絕對路徑;`fsWatchFile`、`fsWatchFolder` 交給 chokidar 者為絕對路徑.
   - **不變**: 絕對路徑;回傳值、訊息與事件欄位之寫法;自給 `opt.fs` 而未給 `opt.path` 者.
   - **使用端要做什麼**: 以 `opt.funSkip` 第 2 引數比對相對路徑者改用第 1 引數 `rel`;測試之替身 `opt.fs` 若比對所收到之路徑,改以絕對路徑比對.

264.(wl2094;R-FS-OVERLAP-01 規則 6)`fsEnsureBins`(含 `Core`、`fsEnsureBinsBudget`)於 Linux、macOS,鏡像資料夾(`opt.mirror`、`W_BIN_MIRROR`)與清單檔之路徑於連結之後接 `..`(`link/../a`)者,舊 → 新:
   - **以前**: 先依字面消去,讀取另一位置.
   - **現在**: 以作業系統實際到達之位置為準,同 `opt.pkgRoot`、`opt.cacheDir`.
   - **不變**: Windows;沒有連結後接 `..` 者;`opt.path` 沒有 `sep` 者.
   - **使用端要做什麼**: 要字面消去者先以 `path.resolve` 處理.

265.(wl2103;R-FS-ATOMIC-05)`fsWriteTextAtomic`、`fsWriteBufferAtomic`(含 `Core` 與 `fsTask`、`fsTaskCp` 之紀錄檔)於 Linux、macOS 取代既有檔案時之權限位元,舊 → 新(第 265～269 項之舊為 1.9.135):
   - **以前**: 新檔為預設模式(`0666` 扣除 umask),原為 `0600` 者變 `0644`.
   - **現在**: 沿用被取代檔案之權限位元,不受 umask 影響;setuid、setgid、sticky 不沿用;`followLink` 者取連結所指之檔.
   - **不變**: 新建之檔;Windows.
   - **使用端要做什麼**: 不必改;要預設模式者先刪除該檔.

266.(wl2103)`isCallbackFun`(與以它檢查回呼選項之函數)對同步產生器函數(`function*`),舊 → 新:
   - **以前**: `true`.
   - **現在**: `false`,同非同步產生器函數:呼叫只回傳迭代器,本體不執行.
   - **不變**: 一般、箭頭、async、class、bound 函數與其 Proxy.
   - **使用端要做什麼**: 改給一般或 `async` 函數;測試把 `function*` 列為可用回呼者移除該值.

267.(wl2103;R-FS-RESULT-THROW-01)`chkFsResult` 拋出之 Error 之 `reason`,舊 → 新:
   - **以前**: `invalid <名>: ` 之後之文字原樣.
   - **現在**: 依 `maskDiagText` 遮罩;文字含路徑或網址(`\`、`://`、作路徑用之 `/`)者沒有 `reason`.
   - **不變**: `message`、`code`.
   - **使用端要做什麼**: 不必改.

268.(wl2103;R-DIAG-01)`getDiagBriefErr`、`getDiag`、`chkFsResult` 保留之代碼增 `ESTALE`、`ENETRESET`、`EDQUOT`、`ERR_REQUIRE_ESM`、`ERR_DLOPEN_DISABLED`、`ERR_FS_EISDIR`、`ERR_UNKNOWN_BUILTIN_MODULE`、`ERR_REQUIRE_CYCLE_MODULE`、`ERR_INTERNAL_ASSERTION`、`ERR_WORKER_INIT_FAILED`,舊 → 新:
   - **以前**: 不在清單者不帶代碼;`fsDownloadFile` 對 `ESTALE`、`ENETRESET`、`EDQUOT` 給 `E_NETWORK`.
   - **現在**: 摘要帶該代碼;`getErrorMessage` 給 `useCodeMsg: true` 時為 `operation failed (code X)`;`fsDownloadFile` 給該代碼.
   - **不變**: 其他代碼.
   - **使用端要做什麼**: 比對整段摘要之測試更新.

269.(wl2103;R-BIN-ENSURE-01 規則 24⑬)`fsEnsureBins`、`fsEnsureBinsBudget` 之 `opt.callerOpt.env`,舊 → 新:
   - **以前**: 其中之 `SystemRoot`、`windir` 決定執行哪一個 `tar.exe`,主機名亦取自它.
   - **現在**: 只採用 `W_BIN_CACHE`、`W_BIN_MIRROR`、`W_BIN_OFFLINE`;系統資料夾與主機名取自 `process.env`.
   - **不變**: 本套件自己之 `opt.env`.
   - **使用端要做什麼**: 不必改;要指定系統資料夾者由自己之 `opt.env` 給.

270.(wl2135a;R-TIME-MONO-01)經過時間之計算,舊 → 新(第 270～280 項之舊為 1.9.136):
   - **以前**: `alive`、`cache`、`cacheSt`、`debounce`、`pmDebounce`、`domAlert` 之自動關閉,與 `fsEnsureBins`、`execProcess` 等待期限之判斷以系統時鐘相減;時鐘往回撥者延後或不觸發,往前撥者提早.
   - **現在**: 以單調時鐘相減,不受系統時鐘改動影響.
   - **不變**: 對外回報之時刻;時鐘未改動時之結果.
   - **使用端要做什麼**: 測試只替換 `Date` 者,另須替換 `performance.now`.

271.(wl2135a;R-EXCEL-READ-01 規則 5)`getDataFromExcelFileU8Arr` 於 `fmt: 'ltdt'` 之重複表頭,舊 → 新:
   - **以前**: 同名之鍵只留最後一欄之值,其餘各欄遺失而沒有提示.
   - **現在**: 由左至右命名為 `memo`、`memo_1`、`memo_2`…,各欄皆保留;`memo` 為第一欄之值.與真實表頭同名者序號往後取(`memo, memo, memo_1` 得 `memo`、`memo_2`、`memo_1`).
   - **不變**: 沒有重複表頭之檔案;`fmt` 為 `'array'`、`'csv'`.
   - **使用端要做什麼**: 要最後一欄之值者改讀最後一個編號之鍵;不收同名欄者於讀入後檢查鍵名.

272.(wl2135a;R-EXCEL-ROWS-01)`getExcelU8ArrFromData`、`getExcelU8ArrFromWorkbook`、`downloadExcelFileFromData` 之列數上限,舊 → 新:
   - **以前**: 一個分頁超過 1,048,576 列(含表頭)者照樣寫出,Excel 無法完整開啟.
   - **現在**: 不寫檔,回 `{ error: 'invalid data: must have at most 1048576 rows per sheet including the header row' }`(`getExcelU8ArrFromWorkbook` 之名稱為 `wb.sheets`).
   - **使用端要做什麼**: 分成多個分頁.

273.(wl2135a;R-COLOR-ARG-01 規則 6)`color` 對顏色字串之解析,舊 → 新:
   - **以前**: 十六進位只看是否含有兩個以上之十六進位數字(`'#1g2233'`、`'#12345'` 皆可用);函數寫法缺少之分量補 0、多出者忽略,括號與名稱可出現在任何位置(`'rgb(255)'`、`'rgb(2(5)5,0,0)'`).
   - **現在**: 皆拋 `invalid color: must be a valid color`.十六進位須為 `#` 後接 2、3、6 或 8 個十六進位數字;函數寫法須有 3 或 4 個分量.
   - **不變**: `'#cd'`、`'#abc'`、`'#aabbcc'`、`'#aabbccdd'`、`'rgb(1, 2, 3)'`、`'rgb 1 2 3'`、`'rgba(1 2 3 0.5)'` 等寫法與名稱顏色之結果.
   - **使用端要做什麼**: 輸入框逐字傳入未完成之字串者,以 try/catch 處理.

274.(wl2135a;R-EXEC-FAIL-01 規則 6b)`execCli`、`execCliSession`、`execCliJsonRpc`、`execCliCore.buildSpawnArgs` 對套件管理工具所產生之 `.cmd`,舊 → 新:
   - **以前**: 只有 npm 7 以上之全域安裝者直接以 node 執行,且不看指令檔寫明之直譯器(入口為 python 之指令檔亦以 node 執行)、不帶指令檔所給之參數;專案之 `node_modules\.bin`、npm 6 以下、yarn 1 與 pnpm 者經 cmd.exe,多行參數自第二行起遺失.
   - **現在**: 上列各種皆直接執行其程式,多行參數完整;只有以 node 執行之入口才用 node,其他直譯器交 cmd.exe;指令檔所給之參數與環境變數(pnpm 之 `NODE_PATH`)照帶;入口不存在者為 `ENOENT`.
   - **不變**: 自寫之批次檔;未給環境變數而呼叫 `buildSpawnArgs` 者之回傳形狀(指令檔設有環境變數者 `opt.env` 為完整之環境變數).
   - **使用端要做什麼**: 不必改.

275.(wl2135a;R-DIAG-01 規則 14、20、34)監聽器拋錯與瀏覽器函數之診斷輸出,舊 → 新:
   - **以前**: `alive`、`cache`、`cacheSt`、`queue`、`fsTask`、`domDetect`、`domDrag`、`domDragPointer`、`domDropFiles`、`domIsStable`、`domIsVisible` 之監聽器拋錯一律寫 console,不交給 `opt.funLog`;`domCompareText`、`domIsClientXYIn`、`domIsFocused`、`domShowImages`、`domShowInputDatatime` 直接印出錯誤物件;`getDiag(opt)` 亦採用 `opt` 原型上之 `logDetail`、`funLog`.
   - **現在**: 前者交給 `opt.funLog`(未給則 console);後者只印固定詞彙與錯誤種類;`getDiag` 只讀 `opt` 之自有鍵.
   - **使用端要做什麼**: 以 `Object.create(設定)` 傳入 `opt` 者改給一般物件.

276.(wl2135a;R-FS-CWD-01 規則 2)檔案函數對具名管道寫法與沒有分享名之路徑,舊 → 新:
   - **以前**: Linux、macOS 上 `\\.\pipe\x` 被接成工作目錄下之檔案路徑(雜湊函數回 `ENOENT`,非同步之 `fsCopyFolder` 建立同名資料夾);Windows 上 `//a` 於非同步函數內被視為完整路徑.
   - **現在**: 前者各平台皆依管道寫法處理(雜湊函數為 `EINVAL`);後者於呼叫當下接到目前磁碟,與同步函數相同.
   - **使用端要做什麼**: 不必改.

277.(wl2135a;R-FS-ATOMIC-05)`fsDownloadFile`、`fsDownloadFileVerify`(含 `Core`)於 Linux、macOS 取代既有檔案時之權限位元,舊 → 新:
   - **以前**: 新檔為預設模式(`0666` 扣除 umask).
   - **現在**: 沿用被取代檔案之權限位元;setuid、setgid、sticky 不沿用;`fpOut` 為連結者取所指之檔.
   - **不變**: 新建之檔;Windows;`useSkipIfMatch` 而未下載者.
   - **使用端要做什麼**: 下載執行檔取代沒有執行權限之舊檔者,自行 `chmod` 或先刪除舊檔.

278.(wl2135a;R-CLONE-DATA-01)`clearXSS` 對位元組值,舊 → 新:
   - **以前**: 打包後於 CommonJS 執行時,`Buffer` 之複本與輸入共用記憶體;`BigInt64Array`、`BigUint64Array`、`Float16Array`、`SharedArrayBuffer` 交回原物件;緩衝區已分離之 `DataView` 拋錯.
   - **現在**: 一律為獨立之複本,只含所指之部分(`byteOffset` 為 0);無法複製者交回原物件,在最外層者為 `{}`.
   - **使用端要做什麼**: 不必改.

279.(wl2135a;R-NAME-FOLD-01 規則 3)Windows 上名稱是否為同一項之判定,舊 → 新:
   - **以前**: 整串轉大寫後比較,`ß` 與 `SS`、`ı` 與 `i`、`ﬁ` 與 `FI` 等磁碟上之兩項算成同一項: `fsSyncFolder` 之 `keepNames`、`fsMergeFiles` 之切片重複、`fsIsSameFile` 取不到檔案識別時之比對、指向同層他項之連結.
   - **現在**: 磁碟上為兩項者不再算成同一項.
   - **不變**: 磁碟上為同一項者.
   - **使用端要做什麼**: 不必改.

280.(wl2135a;R-FS-TARGET-01 規則 10)`fsChkFileTarget` 之 `opt.chkReadOnly` 於 Linux、macOS 對 `不存在/../唯讀檔`,舊 → 新:
   - **以前**: `''`(可寫入),實際寫入為 `EACCES`.
   - **現在**: `must not be read-only`.
   - **使用端要做什麼**: 不必改.

281.(wl2135b;R-FS-SAFE-01 規則 20)`fsDeleteFile`、`fsDeleteFolder`、`fsDeleteFileSafe`、`fsDeleteFolderSafe`(含 `Core`)刪除後確認已不在,舊 → 新(舊為 1.9.137):
   - **以前**: 系統之刪除沒有拋錯即回 `{ success }`,該項仍在(如網路分享上被他程式開著者)亦然.
   - **現在**: 仍在者 `{ error }`,`code` 為 `E_NOT_REMOVED`;讀不到狀態者回該錯誤.Safe 版於 `retries` 之次數內等待後再確認,不再刪一次.
   - **不變**: 本機 NTFS、ext4 上之結果;原不存在者仍為成功.
   - **使用端要做什麼**: 處理 `error`;自行於其後確認者可移除.注入 `opt.fs` 之替身,刪除後 `lstatSync` 須回 `ENOENT`.

282.(wl2135b;R-DIAG-01 規則 8 之代碼表)`getDiagBriefErr`、`getDiag`、`chkFsResult` 增收錯誤代碼,舊 → 新:
   - **以前**: HTTP 解析器之 `HPE_*`、zlib 之 `Z_*` 不在代碼表內,摘要沒有代碼.
   - **現在**: 收錄;本套件之 `E_NOT_REMOVED`、`E_PARSE` 亦然;`WS_ERR_*` 須給 `codes: ['ws']`.
   - **使用端要做什麼**: 對此類摘要作全等比對之測試改期望值.

283.(wl2135b;R-DIAG-01 規則 37)`getDiagSecrets` 之來源鍵 `cookies`,舊 → 新:
   - **以前**: 不認得之鍵,略過.
   - **現在**: 為標頭之字串或其陣列,各值皆為祕密;其他形狀(物件、含物件之陣列)視為無法使用,整段遮罩.
   - **使用端要做什麼**: 把整份設定交入而 `cookies` 為其他形狀者,去掉該鍵.

284.(wl2135b;R-FS-ROOT-01)`fsIsRoot` 於 Windows 多認得數種磁碟區根之寫法,舊 → 新:
   - **以前**: `\\?\BootPartition\`、`\\?\SystemPartition\`、`\\.\HarddiskVolume1\`、`\\?\HarddiskVolumeShadowCopy1\`、`\\?\Harddisk0Partition1\`、`\\?\GLOBALROOT\Device\` 下之同名者、`\\?\UNC\`、`\\?\GLOBALROOT` 回 `false`.
   - **現在**: `true`.
   - **不變**: `\\.\pipe`、`\\.\PhysicalDrive0`、`\\.\NUL` 為 `false`;其餘輸入.
   - **使用端要做什麼**: 用於拒收者不必改;要一併拒收裝置者另以 `chkPath` 之 `file: true` 判定.

285.(wl2135b;R-QUEUE-WAIT-01 規則 10、12)`pmQueue` 之任務同步回傳只有 `then` 之物件者,與於 `opt.onTrace` 之 `push` 回調內再送入者,舊 → 新(舊為 1.9.137):
   - **以前**: 任務回傳後即發 `end`、讓出名額,其後才由呼叫端之 Promise 等該物件;同時執行之件數因此超過 `takeLimit`.於 `push` 回調內再送入者排在觸發該事件之那一件之前.
   - **現在**: 該物件落定後才發 `end`、讓出名額;再送入者依送入之次序排在其後.
   - **不變**: 呼叫端所得之值與拒絕;回傳 Promise、一般值與同步拋錯之任務;以 `await` 或 `async` 函數包裝查詢者.
   - **使用端要做什麼**: 無;依賴同時執行數高於 `takeLimit` 者調高 `takeLimit`.
