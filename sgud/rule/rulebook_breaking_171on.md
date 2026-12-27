# 規則帳本(破壞性變更紀錄,第 171 項起)

本檔自 `sgud/rule/rulebook_breaking_134on.md`(第 170 項後封存)之後另開(2026-12-25);各項依項號續排,索引見 `sgud/rule/rulebook_breaking.md`.收錄範圍同 `_102on` 檔首.第 171～188 項為同一輪(晚於 1.9.127),第 171～184、187、188 項與 `README.md`〈Changelog〉逐條相對;代碼之全表見 `README.md`〈Codes of file functions〉.

171.(R-FS-STATEERR-01)結果物件型檔案函數之狀態不合,舊 → 新:
   - **以前**: `error` 為說明字串,如 `invalid fpSrc: must be an existing file`;`chkFsResult` 轉拋之 Error 沒有 `code`.
   - **現在**: `error` 為帶 `code` 之 Error,訊息文字不變.代碼:`ENOENT`、`EISDIR`、`ENOTDIR`、`EINVAL`、`EEXIST`、`E_SIZE_MISMATCH`、`E_HASH_MISMATCH`、`E_REPLACED`、`E_NO_ID`.引數無效與相依無效仍為字串.`chkFsResult` 轉拋之 Error 帶同一 `code`,由錯誤組成之文字亦隨之改變,如 `(Error)` 為 `(Error EISDIR)`.
   - **使用端要做什麼**: 以 `typeof error === 'string'` 或比對文字判斷者改看 `error.code`,取文字改用 `error.message`;釘住「沒有 `code`」之程式與測試須更新.

172.(同上輪;R-FS-REJECT-01、R-FS-STATEERR-01)以 Promise 回報之檔案函數之拒絕值,舊 → 新:
   - **以前**: `fsMergeFiles`、`fsGetFileHash`、`fsGetFileBasicHash`、`fsGetFileXxHash`、`fsGetFilesWithHashInFolder`、`fsGetFolderBasicHash`、`fsTreeFolderWithHash`、`fsSyncFolder`、`fsDownloadFile`、`fsBuildWriteStreamText`、`fsGetBinManifestEntry`(與其 Core)一律以字串 reject;`fsMergeFiles` 先報切片重複或與輸出同一檔,後報切片不存在;`fsGetBinManifestEntry` 之引數訊息以 `Error: ` 起首,對既存之具名管道會連線而成功.
   - **現在**: 狀態不合與系統錯誤為帶 `code` 之 Error,引數無效仍為字串.`fsDownloadFile` 另有 `E_HTTP`(含沒有本體之 2xx 回應,如 204、205;原訊息為 `ERR_INVALID_ARG_TYPE`)、`E_SIZE_MISMATCH`、`E_NETWORK`(含 `ERR_*` 等非系統錯誤碼者).`fsMergeFiles` 之切片讀不到者訊息附代碼(`invalid fpsIn[0]: must be an existing file (code EPERM)`),且切片不存在或讀不到先於重複與同一檔回報.`fsGetBinManifestEntry` 之引數訊息沒有 `Error: ` 前綴,具名管道為 `EINVAL` 且不連線.
   - **使用端要做什麼**: 文字改用 `err.message`,原因改用 `err.code`.

173.(同上輪;R-FS-STATE-01)狀態讀不到(無權限、開啟之檔案過多、網路分享連不上等),舊 → 新:
   - **以前**: 當成不存在.`fsDeleteFile`、`fsDeleteFolder`、`fsCleanFolder`、`fsCreateFolder` 可能回成功,`fsRenameFile` 可能取代既有之檔,`fsSyncFolder` 可能不刪多出之項目,其他函數回報來源不存在.
   - **現在**: 以系統錯誤碼失敗(如 `EPERM`)且不改動任何項目;`fsWriteText`、`fsWriteJson`、`fsAppendLine` 於此情形亦不再先建立上層資料夾.`fsGetEntryKind` 對實際位置解析不出而仍存在之資料夾為 `EINVAL`(原 `EISDIR` 或 `ENOENT`).`fsExists`、`fsIsFile`、`fsIsFolder` 仍回 `false`.
   - **使用端要做什麼**: `error.code` 為 `EBUSY`、`EPERM`、`EACCES`、`EMFILE`、`ENFILE`、`UNKNOWN` 者可有上限地重試;刪除或重建之前改用 `fsGetEntryKind`,不以 `false` 判斷.

174.(同上輪;R-FS-LIST-01)列舉資料夾之函數,舊 → 新:
   - **以前**: 將要進入之子資料夾讀不到狀態者,內容不列或該資料夾列為檔案,皆無通報;列舉途中消失之子資料夾可能拋 `ENOENT`;列舉後、計算雜湊前消失之檔使整體 reject.
   - **現在**: 前者拋錯(或 reject)系統錯誤碼;途中消失者內容略過;`fsTreeFolderWithHash`(含 `opt.forFolder`)、`fsGetFilesWithHashInFolder`、`fsGetFolderBasicHash` 略去雜湊前消失之檔(單獨或連同其資料夾);有略去者於回傳前核對其仍不存在且該資料夾仍在,不符以 `ENOENT` 失敗;`opt.forFolder` 之資料夾雜湊多出清單所無之檔,或少了清單所有而回傳前仍在之檔者亦同.名稱無法以字串還原之項目(R-FS-LIST-01 規則 11)照列,雜湊它或進入該資料夾者以 `ENOENT` 失敗(以前: `invalid fp: must be an existing file`,或把該資料夾列為檔案而沒有其內容).計算雜湊途中於同一資料夾內改名者,新舊名稱可能皆不在結果內.
   - **使用端要做什麼**: 處理該錯誤;代碼為 `ENOENT` 而資料夾仍在者可再試;預期會有這種資料夾者以 `opt.excludeNames` 或 `opt.levelLimit` 限制列舉.

175.(同上輪;R-FS-MKDIR-CHK-01)上層路徑有一段是檔案、複製與下載之目標為資料夾、改名到自己之內、具名管道,舊 → 新:
   - **以前**: 上層有一段是檔案者多為 `EEXIST`;`fsCopyFile` 於 `useSync: true` 複製到資料夾或(Windows)懸空連結為 `EPERM`;`fsDownloadFile` 之目標為資料夾者下載完成後才得 `EPERM`;`fsRenameFolder` 改到自己之內者先建立上層,再得系統之 `EPERM` 或 `EINVAL`;`fsRenameFolder`、`fsRenameFolderSafe`、`fsCopyFolderSafe` 對具名管道會連線而得系統錯誤碼.
   - **現在**: 依序為 `ENOTDIR`;`EISDIR`、`ENOENT`;送出請求前 `EISDIR`;固定訊息 `invalid fdNew: must not be the same as, inside, or contain fdOld` 與 `EINVAL` 且不建立任何東西;以引數無效之字串拒收且不連線.`fsDownloadFileVerify`、`fsEnsureBins`、`fsEvem` 之代碼不變;`fsCopyFolder`、`fsSyncFolder` 之來源為空資料夾而目標不存在者仍成功且不建立任何東西.
   - **使用端要做什麼**: `EEXIST` 只當成「這個名稱已被占用」.

176.(同上輪;R-FS-STATEERR-01、R-FS-OVERLAP-01)`fsCopyFolder`、`fsSyncFolder` 之目標為既存之檔案、特殊項目或懸空連結,舊 → 新:
   - **以前**: 來源為空資料夾時回成功,其餘之代碼依目標而異(`EEXIST`、`ENOENT` 等).
   - **現在**: 複製任何東西之前即以 `ENOTDIR` 失敗,訊息為 `invalid fpTar: must be a folder or not exist`、`invalid fdTar: must be a folder or not exist`;`fsSyncFolder` 目標為來源內之既存檔案者,訊息由重疊改為此訊息.
   - **使用端要做什麼**: 先移除或改名目標位置之項目.

177.(同上輪;R-FS-APPEND-LINE-01)Windows 上 `fsAppendLine` 附寫到懸空連結,舊 → 新:
   - **以前**: 建立連結所指之資料夾,再以 `EISDIR` 失敗.
   - **現在**: `ENOENT`,不建立任何東西.
   - **使用端要做什麼**: 移除該連結,或自行建立其指向.

178.(同上輪;R-FS-WINNAME-01)Windows 上建立檔案或資料夾之 27 個函數之名稱,舊 → 新:
   - **以前**: 以點或空白結尾之名稱、不含副檔名之保留裝置名(`NUL`、`CON`、`PRN`、`AUX`、`COM1` 等)照常建立,其他程式多半打不開也刪不掉.
   - **現在**: 以引數無效拒收 `invalid <參數>: must not contain a name that is reserved on Windows or ends with a dot or space`(`fsDownloadFileVerify`、`fsEnsureBins` 為 `E_ARG`);含副檔名者(`con.txt`)照收.含 Node 環境之 `downloadExcelFileFromData`.寫入前之檢查 `fsChkFileTarget` 對上層各段亦回同一訊息(以前只檢查最末段).讀取、刪除、清空、改名既存之此類項目不變;其他平台不變.
   - **使用端要做什麼**: 換名稱,如以 `sanitizeFileName` 處理.

179.(同上輪;R-FS-STATEERR-01)Node 環境之 `downloadExcelFileFromData` 寫檔失敗,舊 → 新:
   - **以前**: `error` 為字串,如 `operation failed (code ENOENT)`.
   - **現在**: `error` 為帶 `code` 之 Error,訊息文字不變.
   - **使用端要做什麼**: 讀 `error.message` 與 `error.code`.

180.(同上輪;R-FS-STATEERR-01)`fsBuildReadStreamText` 之 `error` 事件,舊 → 新:
   - **以前**: `msg` 為原系統錯誤,訊息含路徑.
   - **現在**: `msg` 為 Error,訊息 `operation failed (code X)`、`code` 為 X.
   - **使用端要做什麼**: 改用 `msg.code`;寫日誌時自行補路徑.

181.(同上輪;R-DIAG-01 規則 7)`getDiagBriefErr`、`getDiag`、`chkFsResult` 之代碼,舊 → 新:
   - **以前**: 本套件之 `E_*` 代碼與 22 個系統錯誤名(如 `UNKNOWN`、`EOF`、`ENXIO`)不入摘要.
   - **現在**: 收本套件實際產生之 18 個 `E_*` 與 Node 之全部系統錯誤名;使用端自訂之代碼仍不收.
   - **使用端要做什麼**: 比對整個摘要之測試須更新;以「沒有 `code`」當成原因不明者須改.

182.(同上輪;R-DIAG-01 規則 3、6)`maskDiagErr`(與 `getDiag` 之 `diag.err`)之非錯誤物件、陣列元素與表單編碼,舊 → 新:
   - **以前**: 非錯誤物件之自有屬性不含秘密即回原物件,`String(value)`、`JSON.stringify(value)` 可能帶出秘密;陣列之元素部分或全部成為一般物件;以 `URLSearchParams` 編碼之秘密(含 `~`、`!`、`(`、`)` 者)不遮.
   - **現在**: 另以 `toJSON`、`toString`(各至多呼叫一次)所得之文字檢查,含秘密者回傳不含此二函數之一般副本;陣列直接位於錯誤之屬性、`cause` 或另一此種陣列內者,其元素保有類別(位於一般物件內之陣列仍為一般副本),類別所定之取文字與檢視方法(`toJSON`、`toString`、`valueOf`、`toLocaleString`、`Symbol.toPrimitive`、`Symbol.toStringTag`、`util.inspect` 之自訂方法)於副本遮蔽;繼承內建類別(`Map`、`Buffer`、`URL` 等)者照舊為一般副本,類別名稱不是字串資料屬性者、原型鏈超過 32 層者、以 `util.inherits` 等舊式寫法繼承 `Error` 而其原型鏈上之 `name`、`message`、`stack` 不是字串資料屬性或含秘密者亦同;副本不帶自有之 `toString`、`Symbol.toPrimitive` 中之存取器與會被換成字樣之函數,其原本遮住之類別自訂方法於副本亦遮住,沒有可取文字之方法者為 `[object Object]`,故 `String(副本)` 不因此二鍵拋錯(最外層之值與各層錯誤沿用類別,類別之方法讀取私有欄位者仍拋 `TypeError`,同以前);表單編碼之秘密照遮.
   - **使用端要做什麼**: 文字含秘密時不預期取回原物件;原因改讀 `getDiagBriefErr`.

183.(同上輪;R-FS-LIST-01、R-FS-RECORD-01)`fsTask`、`fsTaskCp`,舊 → 新:
   - **以前**: 被監看之路徑不是資料夾或讀不到時,全部檔案回報為刪除、恢復後再回報為新增;其中一檔讀不到時該輪略過而不通報;紀錄資料夾不可用之錯誤沒有 `code`.
   - **現在**: 該輪略過,以 `error` 事件 `{ fun: 'readFolder', msg }` 通報(連續相同 `code` 只通報一次,成功一輪後重新計;`opt.onTrace` 每輪一則 `fail`);被監看之路徑於一輪開始時即不存在者仍回報為刪除;途中消失之檔案、子資料夾或被監看之資料夾本身於該輪不回報,由下一輪決定(刪除最多晚一輪);名稱無法以字串還原之檔案不回報,其他檔照常(以前: 有此類檔案時該資料夾之 `change` 全停);紀錄資料夾不可用之錯誤帶 `code`.
   - **使用端要做什麼**: `error` 監聽器須接受 `fun` 之新值 `readFolder`.

184.(同上輪;R-FS-SAFE-01)`Safe` 與 `Atomic` 家族之 `opt.onTrace` 事件 `retry`、`leftover` 之 `code`,舊 → 新:
   - **以前**: 原因為檔案系統之狀態者為空字串.
   - **現在**: 為該狀態之代碼(如 `E_REPLACED`).
   - **使用端要做什麼**: 比對事件之測試須更新.

185.(同上輪;R-FS-REJECT-01;不列於 README)`fsMergeFilesCore` 之注入相依拋出一般物件(如 `{ message: 'x' }`),舊 → 新:
   - **以前**: 拒絕值為其 `message`.
   - **現在**: 拒絕值為 `String()` 之結果,同其他以 Promise 回報之函數.
   - **使用端要做什麼**: 注入之相依改拋 Error.

186.(同上輪;R-FS-LIST-01;不列於 README)列舉核心未列於文件之內部選項 `strictSub`,舊 → 新:
   - **以前**: 給 `true` 時子資料夾讀不到即拋錯.
   - **現在**: 該行為成為唯一行為,選項移除,給了亦不讀取.
   - **使用端要做什麼**: 刪去該選項.

187.(同上輪;R-FS-LIST-01 規則 8)`fsSyncFolder` 進行中來源被他程式改動,舊 → 新:
   - **以前**: 列舉時暫時不在之項目視為來源已刪除,刪去目標內之對應項目而回報成功;雜湊前消失之檔以字串 reject.
   - **現在**: 來源之項目於列舉途中消失以 `ENOENT` 失敗;有項目將刪除時,刪除之前再列舉來源兩次(每次之前等待 30 毫秒),該項目在任一次之來源內者(只差大小寫者亦同)以 `invalid fdSrc: must not change during the sync`、`EBUSY` 失敗;皆不刪不寫.再列舉途中有其他項目消失之一次不算數而再列舉,合計至多 5 次,仍不足兩次有效者以 `ENOENT` 失敗;將寫入之檔案於最後一次列舉時已不在者,以同一訊息、`ENOENT` 失敗;來源或目標有名稱無法以字串還原之項目者每次皆為 `ENOENT`;亦皆不刪不寫.三次列舉皆不在者仍視為已刪除;首次列舉之後新增者由下一次同步處理.計算雜湊或複製途中來源檔消失或換成資料夾者代碼為 `ENOENT`、`EISDIR`,訊息同此(複製途中於開檔前一刻才變者為 `operation failed (code ENOENT)`、`operation failed (code EISDIR)`);複製途中者,已完成之刪除與寫入不復原.
   - **使用端要做什麼**: 代碼為 `EBUSY`,或為 `ENOENT` 而來源資料夾仍在者再試;不於他程式刪除後重建來源檔之期間同步.

188.(同上輪;R-TIMER-RELEASE-01 規則 5)`fsTask`、`fsTaskCp`、`fsWatchFile`、`fsWatchFolder`、`fsEvem` 於 `clear()` 之後,舊 → 新:
   - **以前**: `fsTask`、`fsTaskCp` 進行中之一輪仍可能發 `change`;`msg.pm` 於其後 settle 者仍寫紀錄檔並重建紀錄資料夾;五個函數於 `opt.onTrace` 內呼叫 `clear()` 者該次事件仍發出.
   - **現在**: 不再發事件,亦不寫紀錄檔;再次啟動偵測時會再派發同一檔.
   - **使用端要做什麼**: 需保留紀錄者,`msg.pm` settle 之後才呼叫 `clear()`.
