# 規則帳本: 破壞性變更(第 211 項起)

本檔為 `rulebook_breaking.md` 之分冊,收第 211 項起(第 211～225 項: 2026-12-29,wb1930,晚於 1.9.129;第 226～232 項: 2026-12-30,wc1966,晚於 1.9.130).各項與 README〈Next release〉之 breaking 條目逐條相對;規則見括號內之規則號.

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
