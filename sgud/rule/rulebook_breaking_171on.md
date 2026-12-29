# 規則帳本(破壞性變更紀錄,第 171 項起)

本檔自 `sgud/rule/rulebook_breaking_134on.md`(第 170 項後封存)之後另開(2026-12-25);各項依項號續排,索引見 `sgud/rule/rulebook_breaking.md`.收錄範圍同 `_102on` 檔首.第 171～188 項為同一輪(晚於 1.9.127),第 171～184、187、188 項與 `README.md`〈Changelog〉逐條相對;代碼之全表見 `README.md`〈Codes of file functions〉.第 189 項起晚於 1.9.128.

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

189.(2026-12-27,晚於 1.9.128;R-FS-JSON-STATE-01)`fsReadJson`、`fsReadJsonCore` 之失敗結果,舊 → 新:
   - **以前**: `{ error }`.
   - **現在**: `{ error, state }`,`state` 為 `'missing'`、`'corrupt'` 或 `'unreadable'`;`error` 不變,成功之結果不變.
   - **使用端要做什麼**: 以整個物件比對失敗結果之測試改為比對 `error`,或加上 `state`;把失敗結果整個序列化或轉交者會多此鍵.

190.(同上輪;R-CLONE-DATA-01)`cache` 之 `get`、`getProxy` 交出之值(`useCloneDeep` 為預設之 `true` 時),舊 → 新:
   - **以前**: 值為 `Buffer` 或內含 `Buffer` 者,打包後之版本交出與快取共用記憶體之值,改動它即改到快取;值本身為 `Error`、`URL`、`Blob`、`BigInt64Array`、`SharedArrayBuffer` 者得空物件 `{}`,為函數者得只帶其自有可列舉屬性之物件.
   - **現在**: 位元組值一律整塊複製,不共用記憶體;無法複製者(`Error`、`URL`、`Blob`、函數等)交回原物件.另掛於位元組值上之屬性與其子類別之實例欄位不再複製;指向緩衝區一段之型別陣列,其複本之緩衝區只含該段(`byteOffset` 為 0).
   - **使用端要做什麼**: 不再需要自行複製.靠改動取回之 `Buffer` 更新快取者改用 `update`;大型位元組值而不會改動者給 `useCloneDeep: false` 免去複製.把其他資料掛在型別陣列上者,改為並列於同一物件內.

191.(同上輪;R-TICKS-01 規則 7)`estimateTicks` 未給 `opt.inRange` 而取位後刻度重複或間距不一之範圍,舊 → 新:
   - **以前**: 刻度數量為偶數時可得重複或不等距之刻度,且與 `tickInterval` 不符: `4` 至 `7` 為 `[4, 4, 6, 7]`,`766` 至 `966` 為 `[760, 840, 900, 980]`(間距 70).預設之 `testTickNums` 下,0～150 之整數兩兩成對約 0.8%,一位小數者約 2.4%;只含偶數之 `testTickNums` 者更多.
   - **現在**: 刻度等距且差為 `tickInterval`: 前二例為 `[4, 5.5, 7]`(間距 1.5)、`[765, 835, 905, 975]`(間距 70).原結果已等距者逐位不變.
   - **使用端要做什麼**: 把上述錯誤結果釘為期望值之測試與標準圖改為新結果.

192.(2026-12-28,晚於 1.9.128;R-TICKS-01 規則 8)`estimateTicks` 之過大數值與 `opt.testTickNums` 含無效元素,舊 → 新:
   - **以前**: 約 1e24 以上而得不到刻度者拋原生錯誤或得非有限值;`testTickNums` 為 `['a']`、`[1]`、`[1, 3]`、`[3, 'x']` 者拋 `invalid v: must be a valid number`,`[2.5]` 得 2.5 個刻度,`[0]` 得空刻度.`opt` 為類別實例者其 `testTickNums` 有效.
   - **現在**: 得不到刻度者拋固定訊息 `invalid rmin: must be a normalizable number`(或 `rmax`);`testTickNums` 任一元素不是 2 以上之整數(或其數字字串)者,整個改用預設 `[3, 4, 5]`(`opt.debug` 為 `true` 時警告一次;`rmin` 等於 `rmax` 時不用此鍵,故不警告).`opt` 須為一般物件,類別實例視為未給.有效值之結果逐位不變.
   - **使用端要做什麼**: 比對原生錯誤文字者改為比對固定訊息.

193.(同上輪;R-CLONE-DATA-01 規則 5)`alive`、`arr2dt`、`arrGroupByMaxmin`、`arrLookupByMaxmin`、`arrPull`、`arrPullAt`、`arrReverse`、`composeToTree`、`dtmapping`、`filepathToTree` 交出之資料,舊 → 新:
   - **以前**: 內含 `Buffer` 者,打包後之版本交出與傳入者共用記憶體之值,改一邊即改到另一邊;`BigInt64Array`、`SharedArrayBuffer` 不複製;型別陣列上另掛之屬性一併複製.
   - **現在**: 以公開函數 `cloneData` 複製,位元組值一律整塊複製;型別陣列上另掛之屬性不複製.內含函數、`Error` 者前後相同,皆為原物件;例外: `arr2dt` 之 `values`、`dtmapping` 之 `def` 本身即為 `Error`、`URL`、`Blob` 者,原各欄位得 `{}`,現各欄位皆為該原物件.
   - **使用端要做什麼**: 多數不必改.把其他資料掛在型別陣列上者,改為並列於同一物件內.

194.(同上輪;R-FS-SYNC-ATOMIC-01)`fsSyncFolder`、`fsSyncFolderCore` 寫入目標檔之方式,舊 → 新:
   - **以前**: 直接覆寫目標檔;來源開不起來、讀到一半失敗或途中消失者,目標之前次內容遺失.目標沿用原檔之識別碼、建立時間與權限(硬連結者除外).他程式以共享寫入開著之目標可直接覆寫.
   - **現在**: 先寫同資料夾之暫存檔再改名就位,失敗者目標之前次內容逐位元組不變而 reject 帶 `code`.寫入之目標檔一律為新檔(識別碼、建立時間、權限、擁有者與 ACL 依新檔);硬連結之其他名稱不變.目標被他程式開著者共試 4 次(等待期間不阻塞事件迴圈),仍失敗即 reject,不改為直接覆寫.大量小檔時較慢(1500 個 2 KB 之檔,整份複製約由 2.1～3.3 秒增為 3.5～3.9 秒,差異同步全部變動約由 3.1～6.8 秒變為 5.2～5.7 秒).
   - **使用端要做什麼**: 特殊權限設於目標資料夾而不設於其內之檔案;`EBUSY`、`EPERM`、`EACCES` 者再試;自行注入 `opt.fs` 給 `fsSyncFolderCore` 者補 `renameSync`.

195.(同上輪;R-FS-LIST-01 規則 12)`fsTask` 之被監看資料夾內有懸空或互相指向之連結,舊 → 新:
   - **以前**: 該資料夾之 `change` 全停,以 `error` 事件 `readFolder` 通報一次而不指出哪一項.
   - **現在**: 只略過該項,其餘照常;該項以 `error` 事件 `{ fun: 'readLink', msg, fp }` 通報一次.變為有效者發 `add`,原為有效而變為懸空者發 `del`.
   - **使用端要做什麼**: `error` 監聽器須接受 `fun` 之新值 `readLink`.

196.(同上輪;R-FS-WINNAME-01)`fsEnsureBins`、`fsEnsureBinsBudget` 之快取夾取自環境變數 `W_BIN_CACHE` 或 `opt.pkgRoot` 者,於 Windows 含以點或空白結尾之名稱或不帶副檔名之保留裝置名,舊 → 新:
   - **以前**: 照字面建出,其他程式無法開啟或刪除.
   - **現在**: 與 `opt.cacheDir` 同一判定,不建立任何項目而失敗(`fsEnsureBins` 為 reject,`fsEnsureBinsBudget` 為同步拋出,`code` 皆為 `E_ARG`),訊息指出來源而不帶其值(`invalid W_BIN_CACHE: …`、`invalid opt.pkgRoot: …`).
   - **使用端要做什麼**: 改用其他資料夾名稱.

197.(同上輪;R-FS-RESULT-THROW-01)`chkFsResult` 拋出之錯誤,舊 → 新:
   - **以前**: 不帶原錯誤之 `leftovers`.
   - **現在**: 原錯誤之 `leftovers` 為字串陣列者(含空陣列),帶其副本;不寫進訊息.
   - **使用端要做什麼**: 不可記錄路徑之處不整個輸出該錯誤;比對錯誤之全部屬性之測試須更新.

198.(同上輪;R-FS-PROTECTED-02)`fsDeleteFolder`、`fsDeleteFolderSafe`、`fsCleanFolder`(與其 Core)之目標為工作目錄本身或其上層,舊 → 新:
   - **以前**: 只依字面拒收 `.`、`..`、磁碟根等;以絕對路徑、`\\?\`、8.3 短名、網路分享或經連結指到者,Windows 上先刪去部分內容才失敗,其他平台整個刪去;`fsCleanFolder` 以絕對路徑清空工作目錄本身者原可成功.
   - **現在**: 任何寫法皆不刪除任何項目,回 `{ error: 'invalid fd: must not be the working directory or contain it' }`(說明字串).
   - **使用端要做什麼**: 確要刪除者先以 `process.chdir()` 換到別的資料夾.

199.(同上輪;R-BLOB-READ-01)`getFileHash`、`getFileBasicHash`、`getFileXxHash` 與瀏覽器環境之 `fsGetFileHash`、`fsGetFileBasicHash`、`fsGetFileXxHash`,Blob、File 讀不完整,舊 → 新:
   - **以前**: 沒有 `code` 之 Error;`fs*Core` 為字串.
   - **現在**: 帶 `code` 為 `E_SIZE_MISMATCH` 之 Error,文字不變.
   - **使用端要做什麼**: 以 `err.code` 判斷,文字取自 `err.message`.

200.(同上輪;R-FS-SAFE-01 規則 6)`fsWriteTextAtomic`、`fsWriteBufferAtomic`、`fsCopyFileSafe`(與其 Core)於就位前取不到暫存檔之狀態,舊 → 新:
   - **以前**: 略過核對而照樣就位.
   - **現在**: 視同無法確認其為本次所建: 依既有次數重試,仍取不到即失敗,目標不變.
   - **使用端要做什麼**: 已檢查 `error` 者不必改.

201.(同上輪;R-DIAG-01 規則 30、31)`maskDiagText`、`maskDiagErr`、`maskDiagCopy` 與串流遮罩之憑證鍵名與 JSON 字面值,舊 → 新:
   - **以前**: 文字之鍵名須以憑證字結尾才遮,`{"secretKey":"…"}`、`secretAccessKey=…`、`tokenValue: …`、`{"passwordHash":"…"}` 原樣輸出;物件之鍵名含憑證字即遮,`maxTokens`、`tokenCount`、`tokenType`、`secretary`、`passwordPolicy` 亦遮;`{"password":null,"b":1}` 得 `{"password":***"b":1}`,不是合法之 JSON.
   - **現在**: 文字、物件與串流用同一份判定: 憑證字之後另有字者亦遮,只有該字為說明用者(`count`、`limit`、`type`、`expiry`、`name`、`url` 等)、錯誤之類別名(`AuthorizationError`)與用量(`maxTokens`)不遮;可為用量亦可為憑證者(`tokens`、`readTokens`、`tokens_in`、`tokenUsed`)由其值判定;文字中含連字號之名稱緊接埠號或行號者(`token-service:3000`)不當成鍵;有引號之鍵其值為 `null`、布林、數字者取代為 `"***"` 而保留其後之逗號.
   - **使用端要做什麼**: 釘住上述文字之測試須更新;名稱如 `tokenType` 而其值確需隱藏者,把該值列入秘密清單(第二引數).

202.(同上輪;R-FS-LIST-01 規則 13)`fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`、`fsGetFolderBasicHash`(與其 Core)與 `fsTask`,資料夾內有指向檔案之連結,舊 → 新:
   - **以前**: 整次以 `invalid fp: must be an existing file`(`EINVAL`)失敗;`fsTask` 每輪皆為 `error` 事件而不派發任何變更.
   - **現在**: 該連結以所指檔案之內容計算雜湊,其餘檔案照常;`fsTask` 於所指檔案之內容改變時派發 `diff`.
   - **使用端要做什麼**: 不必改;原先避開此種資料夾之作法可移除.

203.(2026-12-29 wa1929,晚於 1.9.129;R-EXEC-STDIN-01)`execProcess` 之子程序標準輸入,舊 → 新:
   - **以前**: 三種模式皆不結束,會讀標準輸入之程式永久停住(或至 `opt.timeout`).
   - **現在**: 啟動後立即結束,程式讀到空內容.
   - **使用端要做什麼**: 不必改;要餵內容者用 `execCli` 之 `opt.input`,要保持開啟者用 `execCliSession`.

204.(同上輪;R-EXEC-QUOTE-01)`execProcess` 之 `exec` 模式,陣列型 `args` 之元素,舊 → 新:
   - **以前**: 只對含空白者加雙引號;`a&b`、`a>b` 之後半為另一條指令或導向,空字串消失,以反斜線結尾而含空白者吃掉收尾之引號,換行之後全部不執行而離開碼仍為 0;非 Windows 之 `$名稱`、萬用字元會展開.
   - **現在**: 每個元素恰為一個參數;Windows 上含換行者 reject `invalid args[i]: must not contain a line break in exec mode`.已含雙引號者、字串型 `args`、`prog` 與另兩種模式不變.
   - **使用端要做什麼**: 刻意以陣列元素傳 shell 語法(`|`、`>`、`&&`、`$名稱`、萬用字元)者,改以字串型 `args` 給整段指令列.

205.(同上輪;R-FS-REALPATH-01 規則 7)Linux、macOS 上 `fsRealPath` 對含 `..` 之路徑,舊 → 新:
   - **以前**: 先依字面消去 `..` 才解析,`link/../x` 得連結所在資料夾之 `x`.
   - **現在**: 依作業系統之次序,得連結所指處上層之 `x`,與實際開檔之位置相同.Windows 不變.
   - **使用端要做什麼**: 不必改;要字面結果者先自行 `path.resolve`.

206.(同上輪;R-FS-LIST-01 規則 14)列舉資料夾之函數讀不到某一子資料夾時之錯誤,舊 → 新:
   - **以前**: 只有訊息與 `code`,看不出是哪一夾.
   - **現在**: 另帶 `rel`(相對於起點、以 `/` 相接,起點本身為 `''`):`fsTreeFolder`、`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsTreeFolderWithHash`、`fsGetFilesWithHashInFolder`、`fsGetFolderBasicHash`、`fsSyncFolder`(與其 Core).訊息與 `code` 不變.
   - **使用端要做什麼**: 比對錯誤之全部屬性之測試須更新;不可記錄相對路徑之處不整個輸出該錯誤.

207.(同上輪;R-FS-DIAG-01 規則 5)`fsCopyFile`、`fsCopyFileCore` 之 `opt.funLog` 第 3 引數與 `opt.logDetail` 之輸出,舊 → 新:
   - **以前**: 原錯誤本身.
   - **現在**: `{ rel: '', err }`,與 `fsCopyFolder` 相同.
   - **使用端要做什麼**: 由 `detail.err` 取錯誤.

208.(同上輪;R-WATCH-ROOT-LINK-01、R-WATCH-ROOT-REPLACE-01、R-WATCH-DENIED-01、R-WATCH-ROOT-NAME-01、R-WATCH-WRITE-01)`fsWatchFolder`(與內部使用它之 `fsEvem`),舊 → 新:
   - **以前**: ①監看路徑為連結者不監看而沒有通報;②監看路徑於兩次輪詢之間換成另一個資料夾者仍監看舊夾,初次掃描期間者 `ready` 可能不到;③夾內沒有權限列舉之子資料夾只有 `addDir`;④根之名稱如 `data~`、`.x.swp` 者沒有任何檔案事件;⑤初次掃描所得之檔一律於 `ready` 之前通知 `add`,寫到一半者內容不完整.
   - **現在**: ①照常監看所指之資料夾;②派發 `unlinkDir` 後重新監看;③另派發 `error`: `{ fun: 'watcher', msg, fp }`;④照常派發;⑤修改時間不足 2 秒者待其寫完才通知,可能晚於 `ready`.
   - **使用端要做什麼**: 不可把 `ready` 當成「全部檔案皆已通知」;等待寫完期間即被刪除之檔,`add` 與 `unlink` 皆不通知;監聽 `error`;不希望經連結監看者先以 `fsGetEntryKind` 判定.
   - **下游**: 直接使用者只有 `w-data-syncer`,其相關測試 420 案中 2 案轉紅(根為連結;以剛寫入之檔之 `unlink` 作同步點),1.9.129 皆為綠;須由該套件配合,見 R-WATCH-ROOT-LINK-01、R-WATCH-WRITE-01.

209.(同上輪;R-TMP-PATH-01 規則 4)`genTmpFilePath` 之 `opt.prefix` 使檔名於 Windows 不可用者(孤立之代理碼元、組成後為保留裝置名如 `con.`),舊 → 新:
   - **以前**: 照用,所得之路徑寫不出檔案或指到裝置.
   - **現在**: 與其他不可用之前綴相同,整個略去.`opt.debug` 之警告文字改為 `… or control characters, that makes a valid file name on every platform …`.
   - **使用端要做什麼**: 以外來之檔名為前綴者先經 `sanitizeFileName`.

210.(同上輪;R-BIN-ENSURE-01)`fsEnsureBins`、`fsEnsureBinsBudget` 之環境變數與鏡像網址,舊 → 新:
   - (2026-12-29 wb1930: 本項關於 `W_BIN_CACHE` 首尾空白之敘述由第 211 項取代,仍去除首尾空白;`mirrorPath` 之敘述不變.)
   - **以前**: `W_BIN_CACHE` 先去除首尾空白;`missing` 之 `mirrorPath` 以所給之鏡像字串組成,與實際請求之網址可能不同.
   - **現在**: `W_BIN_CACHE` 與 `opt.cacheDir` 同一判定,Windows 上以空白結尾者為 `E_ARG`;`mirrorPath` 為正規化後之網址.
   - **使用端要做什麼**: 命令提示字元寫 `set "W_BIN_CACHE=C:\cache"`,不寫 `set W_BIN_CACHE=C:\cache && …`(後者之值以空白結尾).
