# 狀態:較早之歷輪紀錄(1.9.119～1.9.130)

本檔由 `sgud/state/state.md` 抽出(只搬移、未改寫),依原順序由新到舊;現況以 `state.md` 與規則帳本為準,各段內「待辦」「未提交」「進行中」等字樣為該輪當時之狀態.

### 2026-12-29 一批(接 1.9.129,晚於 1.9.129 之版本起生效,進行中):

- **已做**: 新增 `isThenable`,本套件 3 處改用(R-THENABLE-01).
- **測試檔**: 新增 `isThenable.test.mjs`.
- **最近一次驗證**: 見下一節(同一工作樹).

### wa1929(2026-12-29;接上一節,同版生效):

- **已做**(外部程序與計時): `execProcess` 結束子程序之標準輸入、`opt.env`、`exec` 模式之參數引號(R-EXEC-STDIN-01、R-EXEC-QUOTE-01);`pmTimeout` 之 `opt.signal`.
- **已做**(檔案): 連結目標之同意選項(R-FS-ATOMIC-03、R-FS-DELETE-LINK-01、R-FS-ENTRYKIND-01 規則 8);`fsRealPath` 之 `..`;列舉線性化與錯誤之 `rel`(R-FS-LIST-01 規則 14、15);`fsIsPathOverlap` 之 `opt.returnDetail`;`fsCopyFile` 之 `opt.funLog` 第 3 引數與 `fsCopyFolder` 同形;`fsWatchFolder` 五點(`rulebook_watch.md`);`fsChkFileTarget` 之 `opt.chkReadOnly`;`genTmpFilePath` 之前綴.
- **破壞性變更**: 第 203～210 項(`rulebook_breaking_171on.md`;第 210 項之 `W_BIN_CACHE` 由第 211 項取代).
- **測試檔**: 新增 `_execShellQuote`、`execProcessStdinEnv`、`pmTimeoutSignal`、`fsFollowLink`、`fsPathTreeDetail`、`fsWatchFolderRoot` 各 `.test.mjs`.
- **待下游配合**: `w-data-syncer` 之 `WDataSourceFromCsv`(根為連結時開始監看,而其 `select()` 仍拒絕;見 R-WATCH-ROOT-LINK-01).
- **已知缺口**: `execCli` 之子程序於呼叫端被強制結束後不保證執行完畢(未提供選項,見 `sgud/exp/experience.md`).
- **最近一次驗證**: 全套 `npm test` 42130 passing／21 pending／0 failing(Windows,Node 26.15.1,2026-12-29).未給新選項之行為以 942 個呼叫與 1.9.129 對拍,0 處不同;機械變異 301 項(抽樣),未殺者 4 項為等價.`fsWatchFolder.mjs` 可變異之 78 行只驗到 45 行.檔案與行程類測試另於 Linux 容器(Node 24)實跑,失敗者於 1.9.129 同樣失敗.

### wb1930(2026-12-29;接上一節,同版生效):

- **已做**(選項與診斷): `getOptReader` 之 `spec.max`、`rd.strictBol`、`rd.strictFun`、`rd.strictObj`、`ropt.names`、`rd.pick`(R-OPT-READER-01 規則 30～33);遮罩之終端機色碼與剩餘堆疊(R-DIAG-01 規則 32～34);`getErrorMessage`、`strOneline`、`isErr`、`isHttpUrl`、`cloneData`、`chkOrmData`、`pmKeyMutex` 之新選項.
- **已做**(資料與畫面): 封包之全部二進位種類(R-PKT-KIND-01);`chkReadable` 深探加速;`flattenTree` 主鍵 0;空資料之鍵清單檢查;選檔、Esc 取消拖曳、圖片載入失敗通報(R-DOM-PICK-01).
- **已做**(外部程序與檔案): 管線之 `error` 一律接住(R-EXEC-FAIL-01 規則 17、R-BIN-ENSURE-01 規則 26);`exec` 模式於 Linux、macOS 之離開碼(R-EXEC-POSIX-01);複製與同步之 `..`(R-FS-OVERLAP-01 規則 6);`fsWatchFile` 之連結與寫入中之檔;`pmTimeout` 之定案.
- **破壞性變更**: 第 211～225 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `getOptReaderNames`、`cloneDataOpt`、`chkOrmDataOwnKeys`、`u8arr2objKinds`、`chkReadableDeep`、`isHttpUrlBase`、`pmKeyMutexStartNow`、`pmTimeoutSettle`、`getErrorMessageOpt`、`maskDiagErrRoom`、`maskDiagTextColorKey`、`execStreamErr`、`execProcessExecTail`、`fsEnsureBinsExtractFail`、`fsUpSeg`、`fsWatchFileFirstScan`、`domPickAndViewBrowser` 各 `.test.mjs`.
- **待做**(已裁定,下一輪): 工作目錄過長時執行函數之訊息寫明原因(回饋 #416);`ltdtkeys2mat` 於空資料時仍檢查鍵清單(#417);`fsReadJson`、`fsReadJsonCore` 路徑無效之 `state` 改為 `'invalid'`(#418).
- **刻意不做**: 列舉類函數於 Linux、macOS 回傳之路徑依字面組成(#415,有使用端提出再議);`maskDiagErr` 於循環處維持 `'[Circular]'`(#419).
- **最近一次驗證**: 2026-12-30 全套 42,408 通過、25 略過、0 紅;下游試跑 20 個套件,須隨本版調整者 3 個:`w-conver-hapi` 之 `api-vanishingOutput`(釘住型別陣列之舊行為)、`w-batch` 之時限案(以讀標準輸入之程式代表不會結束者)、`w-data-syncer` 之連結案(R-WATCH-ROOT-LINK-01).機械變異:封包 268 項、遮罩 60 項(抽樣),存活者經逐項判讀為等價;`_watchHold.mjs` 存活 1 項已補案(同名資料夾再出現時不重複通知).

### ws129a(2026-12-27;接 1.9.128,晚於 1.9.128 之版本起生效):

- **已做**: `estimateTicks` 之 `opt.inRange`,與未給時取位後仍等距(R-TICKS-01);`getOptReader` 之 `rd.arr`、`rd.strictArr`、`rd.warn` 之 `lead`、`ropt.nested`、`ropt.warned`(R-OPT-READER-01 規則 25～28);`fsReadJson`、`fsReadJsonCore` 失敗結果之 `state`(R-FS-JSON-STATE-01);`fsGetEntryKind` 之 `opt.tooLongAsNone`(R-FS-ENTRYKIND-01 規則 7);`chkPath` 之 `opt.winName`、`opt.platform`(R-CHKPATH-01 規則 6);`isab` 先排除原始值;`cache` 交出之值以 `cloneData` 複製(R-CLONE-DATA-01);`.jsdoc` 之外掛改用 w-package-tools 所附者.
- **破壞性變更**: 第 189～191 項(`rulebook_breaking_171on.md`).
- **測試檔**: 新增 `getOptReaderArr`、`cloneData` 各 `.test.mjs` 與工具 `test/tools/ticksRef.mjs`、`ticksSame.mjs`,其餘改於各函數既有之測試檔.
- **最近一次驗證**: 見下一節(同一工作樹).

### ws129b(2026-12-28;接 ws129a,同版生效):

- **已做**: 公開 `cloneData` 並由 10 個函數改用(R-CLONE-DATA-01);`fsSyncFolder` 以暫存檔就位與 `opt.keepNames`(R-FS-SYNC-ATOMIC-01);`fsTask` 只略過懸空連結(R-FS-LIST-01 規則 12);`isPathInside` 之 `opt.byFile`、`fsIsSameFile` 之 `opt.missingByPath`;刪除與清空資料夾拒收工作目錄或其上層(R-FS-PROTECTED-02);`chkFsResult` 帶 `leftovers`;原子寫入取不到暫存檔狀態即失敗;`rd.strictRaw`(R-OPT-READER-01 規則 29);憑證鍵名單一判定與 JSON 字面值(R-DIAG-01 規則 30、31);`estimateTicks` 之過大數值與 `testTickNums`(R-TICKS-01 規則 8).
- **外審後另做**: 列舉並計算雜湊之函數與 `fsTask` 跟進指向檔案之連結(R-FS-LIST-01 規則 13;`fsSyncFolder` 之目標照舊拒絕);文字內鍵名於憑證字之後之上限由 40 改為 200 個字元(R-DIAG-01 規則 30);`_fsStreamDone.test.mjs` 改為直接計數本函數所開之檔.
- **破壞性變更**: 第 192～202 項(`rulebook_breaking_171on.md`).
- **測試檔**: 新增 `cloneDataUses`、`maskDiagKeyName`、`fsSyncFolderAtomic`、`fsDeleteCwd`、`fsTaskBrokenLink`、`isPathInsideByFile`、`fsIsSameFileMissing`、`fsAtomicTmpState`、`fsHashFileLink` 各 `.test.mjs`.
- **已知限制**: `fsSyncFolder` 之目標檔被他程式長時間開著者每次皆失敗(原可直接覆寫者改為 reject),大量小檔時較慢;`fsTask` 對目標已刪除之掛載點型目錄連結(Windows)略過而不通報;`fsAppendLine` 寫入失敗後不收回已寫入之半列.
- **最近一次驗證**: 全套 `npm test` 41887 passing／19 pending／0 failing(Windows,Node 26.15.1,2026-12-28;含外審後之修正).檔案類測試另於 Linux 容器(Node 24)實跑,失敗者與 1.9.128 相同(57 案: 未裝 `bsdtar`、測試以 `rmdirSync` 移除連結等),連結檔案之案例全數通過.

### 2026-12-27 一批: Excel 寫出之整欄格式,標題文字之去空白(接 1.9.127,與下一節同版生效):

- **已做(Excel)**: `getExcelWorksheetFromData`、`getExcelWorkbookFromData`(第 3 參數 `opt`)、`addExcelWorksheetFromData`(第 4 參數 `opt`)、`getExcelU8ArrFromData`、`downloadExcelFileFromData` 收 `opt.columnFormats`,依欄序指定整欄之數值格式代碼(`'@'` 為文字),含表頭與尚無資料之儲存格;未給者輸出不變(R-EXCEL-FORMAT-01,`rulebook_excel.md`;Gitea #427).
- **已做(markdown)**: `mdGetSections` 之標題文字只去除前後之半形空白與定位字元,全形空白等照留,與 CommonMark 一致(`rulebook_md.md` 規則 6).
- **測試檔**: 新增 `excelColumnFormats.test.mjs` 與工具 `test/tools/readXlsxParts.mjs`;`mdGetSections.test.mjs` 增規則 6.
- **最近一次驗證(本節與下一節合併之工作樹)**: 全套 `npm test` 41496 passing／12 pending／0 failing(Windows,Node 26.15.1,2026-12-27).

### 2026-12-25 一批: 檔案系統之狀態、代碼與名稱,診斷之代碼與遮罩(接 1.9.127,晚於 1.9.127 之版本起生效):

- **已做(狀態與代碼)**: 讀不到狀態(無權限、占用、開檔數用盡等)者以系統錯誤碼失敗而不改動任何項目(R-FS-STATE-01);狀態不合一律為帶 `code` 之 Error,引數、相依與名稱之無效維持字串(R-FS-STATEERR-01);代碼之全表在 `README.md`〈Codes of file functions〉.
- **已做(建立資料夾)**: 建立上層之函數先取目標之狀態,讀不到者不留下資料夾;遞迴建立只經 `mkdirDeep`(規則所列之例外除外),上層有一段是檔案者一律 `ENOTDIR`(R-FS-MKDIR-CHK-01);複製、下載與同步之目標種類先於任何寫入或送出請求判定;`fsRenameFolder` 納入重疊判定(R-FS-OVERLAP-01).
- **已做(列舉與輪詢)**: 列舉不回傳不完整之清單:讀不到即失敗,途中消失而略去者於回傳前核對其仍不存在且根資料夾仍在,名稱無法以字串還原者照列而雜湊與同步以 `ENOENT` 失敗;`fsSyncFolder` 之來源不略過任何項目,刪除之前再列舉來源兩次(間隔 30 毫秒;途中有項目消失之一次不算數,合計至多 5 次)並確認將寫入之檔案仍在;`fsTask`、`fsTaskCp` 被監看之資料夾讀不到時該輪略過並以 `error` 事件 `readFolder` 通報,途中消失者(含被監看之資料夾本身)由下一輪決定,發刪除之前於同輪再列舉一次(R-FS-LIST-01).
- **已做(釋放)**: `fsTask`、`fsTaskCp`、`fsWatchFile`、`fsWatchFolder`、`fsEvem` 於 `clear()` 之後不發事件、不寫紀錄檔,進行中之一輪與觀察回調內之呼叫亦然(R-TIMER-RELEASE-01 規則 5).
- **已做(名稱)**: 27 個建立類函數(含 Node 環境之 `downloadExcelFileFromData`)於 Windows 拒收以點或空白結尾之名稱與不帶副檔名之保留裝置名(R-FS-WINNAME-01).
- **已做(診斷與遮罩)**: `getDiagBriefErr`、`getDiag`、`chkFsResult` 收本套件之 18 個 `E_*` 與 Node 之全部系統錯誤名;`maskDiagErr` 之陣列元素保有類別而遮蔽類別所定之取文字與檢視方法,並檢查 `toJSON`、`toString` 所得之文字;副本不帶入會被換成字樣之自有 `toString`、`Symbol.toPrimitive`,其原本遮住之類別自訂方法一併遮住,`String(副本)` 不因此二鍵拋錯(最外層之值與各層錯誤之類別方法讀取私有欄位者仍拋錯);以 `URLSearchParams` 編碼之秘密可遮(R-DIAG-01 規則 3、6、7;共用語料 213 案).
- **破壞性變更**: 第 171～188 項(`rulebook_breaking_171on.md`).
- **測試檔**: 新增 `fsStateCore`、`fsStateUnreadable`、`fsStateErrShape`、`fsRejectState`、`fsListUnreadable`、`fsWinName` 各 `.test.mjs` 與工具 `fsFaultKit`、`fsStateMsgScan`、`errCodeScan`、`wsemiCodeKit`、`diagItemShapes`(皆於 `test/tools/`),其餘改於各函數既有之測試檔.
- **已知限制**: 同步模式下注入相依所拋之非 Error 值原樣拋出;列舉之當下不在者無從分辨是已刪除或暫時不在,故來源之檔反覆以「刪除後重建」改寫而三次列舉皆不在時,`fsSyncFolder` 仍刪去目標內之對應項目,`fsTask` 於兩次列舉皆不在時亦會發刪除再發新增;計算雜湊途中於同一資料夾內改名者,新舊名稱可能皆不在結果內;有名稱無法以字串還原之項目(Windows 為含單獨之 surrogate,其他平台為不是有效 UTF-8)時,雜湊類與 `fsSyncFolder` 每次皆為 `ENOENT` 且不指出哪一項,`fsTask` 不通報該檔;三個雜湊函數於列舉後遇檔案換成資料夾者,訊息仍為 `invalid fp: must be an existing file`(`EISDIR`);`fsEnsureBins` 只判定 `opt.cacheDir` 之名稱;`maskDiagErr` 對位於一般物件內之陣列不保元素之類別,陣列元素以外之物件之 `valueOf`、`Symbol.toPrimitive`,與錯誤、陣列、Map、Set 自帶之 `toJSON`、`toString` 仍可帶出秘密.皆待裁示是否另立項.
- **待辦**: 內嵌診斷程式之產物(`toolparfor/dist`)重建後,低層級套件換入新產物(內嵌之代碼清單有變;引用站點見 R-BUNDLE-LOWER-01).

### 2026-12-24 第二批: 檔案附寫與串流之完成時點、markdown、截斷與診斷代碼、錯誤訊息(接 1.9.126,晚於 1.9.126 之版本起生效):

- **已做(檔案系統)**: 新增 `fsAppendLine`、`fsAppendLineCore`(逐列附寫,檔尾缺換行者先補換行並與各列同一次寫入;R-FS-APPEND-LINE-01);以串流寫檔者(非同步之 `fsCopyFile`、`fsCopyFolder`,`fsSyncFolder`、`fsMergeFiles`、`fsBuildWriteStreamText`、`fsDownloadFile`)與以串流讀檔計算雜湊者(`fsGetFileBasicHash`、`fsGetFileXxHash`、非同步之 `fsGetFileHash`、`fsGetFolderBasicHash`、`fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`)於檔案關閉後才落定,共用內部檔 `src/_fsStreamDone.mjs`(R-FS-STREAM-DONE-01),銷毀時同步再發出錯誤之串流亦以最先之錯誤立即落定;`fs*Core` 共 44 個.
- **已做(markdown)**: 新增 `mdTable`、`mdQuote`、`mdCode`、`mdCodeBlock`、`mdGetSections`(規則 `sgud/rule/rulebook_md.md`);值轉文字抽為內部檔 `_textOf`,與 `getCsvStrFromData` 之儲存格共用,CSV 輸出不變.已知限制: `mdTable` 之保證以 `markdown-it` 第 14 版核對成立,`marked` 第 4 版、第 18 版與 lute 各有少數例外;`mdQuote` 內之連結定義仍對整份文件生效,要完全隔開者用 `mdCodeBlock`;`mdTable` 內之連結,網址以 `<` 與 `>` 包住者多會失效(空白寫成 `%20` 而不包住即可);`mdGetSections` 不認清單項內縮排逾 3 格之圍欄,對緊接於表格、引用、HTML、縮排之程式碼或二層清單之後而號碼不是 1 之清單項可能判錯,留一個空行即可避免.全部列於 `rulebook_md.md` 與各函數之 JSDoc.
- **已做(字串、診斷與外部程序)**: 以碼元計長之截斷不切開代理對、孤立代理碼元一律照留(R-STR-CUT-01,`rulebook_helper.md`;單一實作 `src/_strCp.mjs`,`_diagKit` 之 `cutAt` 即其 `headCu`);`getDiagBriefErr` 之代碼集合新增恆含之 `WSEMI`,現只有 `TIMEOUT`(R-DIAG-01 規則 7),`chkFsResult` 之轉拋亦隨之帶出;`execCli`、`execCliJsonFile` 之 `opt.debug`、`opt.funLog` 讀取拋錯視為未給,全家族一致(R-EXEC-OWNOPT-01 規則 4).
- **已做(錯誤訊息)**: `getErrorMessage` 對訊息為空且取不到 `cause` 之文字者,不論 `useAggregate` 取 `errors` 各項(`cause` 鏈之各層同);`cvErr` 仍不帶出 `cause` 與 `errors` 之文字(R-CV-ERR-01 規則 4、5).
- **破壞性變更**: 第 166～170 項(`rulebook_breaking_134on.md`).
- **測試檔**: 新增 `fsAppendLine`、`fsAppendLineCore`、`_fsStreamDone`、`mdTable`、`mdQuote`、`mdCode`、`mdCodeBlock`、`mdGetSections`、`_textOf` 各 `.test.mjs`(md 系共用工具 `test/tools/mdKit.mjs`),其餘改於各函數既有之測試檔.
- **已補**: 當時所列之三項已知限制(`chkFsResult` 不帶出本套件之 `E_*`、摘要不收其他函數之 `E_*`、寫檔函數照字面建出 Windows 保留名)皆於 2026-12-25 一批處置.
- **待辦**: 內嵌診斷程式之產物(`toolparfor/dist`)重建後,低層級套件換入新產物(內嵌之代碼清單、截斷與 `opt.tag` 有變;引用站點見 R-BUNDLE-LOWER-01).

### 2026-12-24 一批: 選項讀取與工具函數、檔案系統與外部程序、診斷與錯誤、前端、測試(接 1.9.125,晚於 1.9.125 之版本起生效):

- **已做(選項讀取與工具函數)**: `getTimeObject` 更名為 `getTimeObj`;`getOptReader` 之 `prefix`、`rejectUnknown`、`assertOpt`、`rest`(R-OPT-READER-01 規則 21～24);`genID` 改用 Web Crypto(R-PRNG-01 規則 2 之 a);`alive` 之計數改線性、資料逐單元複製(不可複製者為 `null`)、`clear` 重入(R-TIMER-RELEASE-01);`cache` 之 `timeFrom: 'start'` 起算點(R-CACHE-EXPIRE-01 規則 9);`strFindFuzz` 之 `strkey`、`bscore`;`chkReadable` 之 `elements: 'first'`(R-READABLE-01);`j2o` 之 `opt.maxNodes`(R-SEC-OPT-02);`engines.node` 為 `>=24`(R-DEP-MAJOR-01 規則 5);`iseint`、`isenum`、`arrFilterBy*`、`pmTimeout` 之 JSDoc.
- **已做(檔案系統與外部程序)**: 合併切片先核對全部切片(既存、可開啟讀取、彼此不為同一檔),輸出為某檔之資料流者拒收(R-FS-MERGE-CHK-01);`sanitizeFileName` 取最末有效段、換 DEL、`def` 可為空字串(R-NAME-SANITIZE-01);`nonBlank` 拒收純空白之段(R-CHKPATH-01 規則 2a);改名類四函數可只改大小寫(R-FS-SAFE-01 規則 18);`execProcessKillPid` 之 `opt.startMs`(R-PROC-KILLSTART-01);埠與程序查詢之 `errorCode`(R-PORT-PIDS-01 規則 12);移除五個 `*Sync` 舊名(R-SYNC-ASYNC-01 規則 9);`fs*Core` 共 43 個.
- **已做(診斷與錯誤)**: 憑證鍵值對之引號不限層數、鍵名含 `cookie` 者視為憑證(R-DIAG-01 規則 4);NODE 代碼改列 SOCKS5 一族與 `UND_ERR_PRX_CONN`(規則 22);`getDiagSecrets` 之 `values` 另列去空白與方案名稱者、少斜線網址另列 base64(規則 28);`cvJsStr`、`cvJsKey` 跳脫 U+061C;`cvErr` 對非錯誤之物件忽略 `cause`(R-CV-ERR-01);`getErrorMessage` 對函數回 `'[Function]'`、`useAggregate` 用於空訊息與各層 `cause`、空訊息之層不重複其後文字;`execCli` 三函數與 `j2o` 之 JSDoc 更正.
- **已做(前端)**: `domAlert` 之關閉按鈕為原生 `button`,可由鍵盤到達與關閉(R-DOMALERT-01 D8);`domFadeIn`、`domFadeOut` 被後呼叫者取代時立即停止(R-DOM-OPT-01 規則 5);`color` 輸入無效時只拋錯(R-COLOR-ARG-01 規則 2);供內嵌之產物 `wpf_evEmit`、`wpf` 縮為約 23 KB、21 KB,診斷之發送程式仍只有一份,在 `src/_diagEmitCore.mjs`(R-BUNDLE-LOWER-01 規則 5);`readOpt` 併為一份(`_diagKit.mjs`).
- **已做(測試)**: 案之時限不小於依序所起各子行程時限之和加 20000 毫秒(R-TEST-PERF-01 規則 6),盤點指令 `node test/tools/scanCaseBudget.mjs` 只列清單不作守門,現列〈不足〉1 案為已註明之誤判;`cvOrmFind`、`chkOrmData` 之 CPU 比兩種規模皆取 3 次最小(規則 7),其餘未套站點見帳本;`domDetect` 之隨機案改用假時鐘.
- **破壞性變更**: 第 144～165 項(`rulebook_breaking_134on.md`).
- **測試檔**: 新增 `getOptReaderPrefixRest`、`j2oMaxNodes`、`enginesDeps`、`execProcessKillPidStartMs`、`fsRenameSameEntry`、`fsLinkRootRecipe`、`useSyncRemovedNames`、`scanCaseBudget` 各 `.test.mjs`,其餘改於各函數既有之測試檔.
- **已知限制**: `rejectUnknown` 於 `ropt` 為已撤銷之 Proxy 時視為未給;`rd.rest` 於 `opt` 給了而非一般物件時回 `{}`,下層有嚴格鍵者須先呼叫 `rd.assertOpt()`(規則 24);`j2o` 之 `maxNodes` 計數耗時與 `JSON.parse` 同量級,未給者不計數;`opt.startMs` 於 Linux、macOS 只以替身驗,精度為秒;Windows 之 8.3 短檔名改為長檔名未實測;標頭名稱與值分列之陣列不遮罩 Cookie;`domAlert` 關閉按鈕之 Tab 停駐、Enter 與空白鍵、焦點外框未以真瀏覽器驗證,聚焦不暫停倒數;`fsEvem` 單獨打包未縮小(仍匯入 `getDiag`).
- **待辦**: `dist`、`toolfp/dist`、`toolparfor/dist` 重建後,低層級套件換入新產物(引用站點見 R-BUNDLE-LOWER-01);各使用端是否給 `maxNodes` 由各套件決定.

### ws1526(2026-12-23,第 1526、1536、1540 項,Gitea #402、#403;接 1.9.124,晚於 1.9.124 之版本起生效,未提交):

- **已做**: fs 系 17 個函數可只以瀏覽器之檔案使用(R-FS-BROWSER-01,`rulebook_fsbrowser.md`),新增 `fsReadJsonCore`、`fsWriteJsonCore`;`getFileHash` 三函數讀不到或讀不全即 reject(R-BLOB-READ-01);`fsMergeFilesCore` 依寫入流之背壓、callback 失敗即中止;`genFspObj(files, opt)` 把拖入或選入之檔案轉成唯讀 fs(R-FSP-OBJ-01);`u8arr2obj` 之 `opt.maxNodes`(R-SEC-OPT-02);`rang` 中間各點之整數與首末對稱;`color` 之 `toHsv`、`toHsva` 之 `opt.useRound`(R-COLOR-ARG-01 之 4,主控加).破壞性變更第 136～143 項(`rulebook_breaking_134on.md`).
- **測試**: `fsReadTextCore`、`fsReadJsonCore`、`fsWriteJsonCore`、`getFileHashUnread`、`fsMergeFilesStream`、`fsRetryNoSleep`、`fsUseSyncInputs`、`fsNoNode`、`fsGetFileHashBlob`、`u8arr2objMaxNodes`、`genFspObj`、`genFspObjBrowser`(真 Chromium)、`rang` 各 `.test.mjs`;全套 `npm test` 39441 passing／12 pending／0 failing(Windows,Node 26.15.1,2026-12-23);mutcheck 1463 變異,首輪存活 104(補案 52 皆轉被殺、等價 52),逾時 8(既有案走到而懸置).
- **已知限制**: `fsMergeFilesCore` 之注入寫入流若被 `destroy()` 而未給錯誤,仍不會了結(JSDoc 已載);`genFspObj` 之物件唯讀,只供注入 `*Core`;`maxNodes` 之 `opt` 為讀取即拋錯之 Proxy 時視同未給(`optHostile663` 所釘);`fsGetFileHash` 單獨打包由 39 KB 增為 92 KB(靜態匯入 `hash-wasm`).
- **主控裁定(2026-12-23)**: `maxNodes` 之 `opt` 讀取即拋錯者維持視同未給;滿是跳脫引號之內容掃描耗時 20.6% 可接受,不另行最佳化;`fsGetFileHash` 維持靜態匯入.
- **複審修正(2026-12-23,主控)**: `rang` 於起訖為整數且乘積不逾 2^53 者不用差值;`fsMergeFilesCore` 等到該片全部塊之 callback 才刪切片、`write` 回傳非 `true` 之真值亦等待、已 `destroy(err)` 者回報真正原因.
- **已補**: `fsMergeFiles(Core)` 於後面之切片不存在時失去前面內容一節,2026-12-24 改為先核對全部切片(R-FS-MERGE-CHK-01).

### wd1493、wd1493b(2026-12-23,第 1493 項,Gitea #397;接 1.9.123,晚於 1.9.123 之版本起生效,未提交):

- **已做**: `domDropFiles` 讀完整個資料夾(`readEntries` 重複至回空);四個條件(`file://`、安全環境、有 `getAsFileSystemHandle`、來源非不透明〔`localStorage` 可讀〕)皆成立才以 `getAsFileSystemHandle` 讀,其餘走項目讀法;資料夾或其內檔案讀不到即派發 `error`、不派發 `getFiles` 且自行離場,最外層檔案讀不到改用 `dataTransfer.files` 內對應之 `File`;`files` 以項目判資料夾、列入類型為空之檔案;`entries` 一律陣列,元素 `{ type, path, name, entry, handle, file }`(破壞性變更第 134 項,`rulebook_breaking_134on.md`).
- **已做(未發布)**: `rang` 首末兩點即為起訖、中間各點以兩端加權算出(破壞性變更紀錄第 135 項;中間各點之算法已由第 142 項修正).
- **測試**: `test/domDropFiles.test.mjs`、`test/domDropFilesBrowser.test.mjs`(真瀏覽器:http、`file://`、非安全來源,及同源／沙箱／srcdoc／blob iframe、CSP sandbox)、`test/jsdocFixes.test.mjs` 皆綠;全套 38852 passing／12 pending／1 failing(Windows,Node 26.15.1,2026-12-23),紅案為 `test/randIntBounds.test.mjs`〈rang overflow〉之「只有累加溢位時回 `[]`」,與第 135 項 `rang` 之新算法不合,該檔於 ws1526 後全綠.
- **已知限制**: 只以 Chromium 實測.不透明來源之頁面(沙箱 iframe、CSP sandbox、`file://` 內之 srcdoc 與 blob iframe)及無 `getAsFileSystemHandle` 之 `file://` 頁面讀不到資料夾(含資料夾時為 `error`,只拖檔案則正常);`file://` 下列舉資料夾時瀏覽器略過部分檔名(如 `*.lnk`、`*.url`、`desktop.ini`、含 `~` 之短檔名)而不報錯;資料夾內之目錄連結由瀏覽器略過;不檢查內容可否讀取;`file.type` 依讀法與瀏覽器而異.
- **下游**: w-component-vue 之 `WDropfiles.vue` 原樣轉發,唯讀核對不需修改.
- **待辦**: 待 wsemi 發布.

### ws1461(2026-12-22,第 1461 項;接 1.9.122,晚於 1.9.122 之版本起生效,未提交):

- **已做**: 新增 `fsIsPathOverlap(ps)`／`fsIsPathOverlapCore(ps, opt)`(R-FS-PATHOVERLAP-01,`rulebook_fsentry.md`):一組路徑中任兩個依實際位置指向同一處或互相包含回 `true`,判不出即同步拋固定訊息;`isPathInside` 之取實際位置與身分判定抽至內部模組 `src/_pathRealOf.mjs` 兩處共用,`isPathInside` 之行為與訊息不變.
- **測試**: `test/fsIsPathOverlap.test.mjs`(35 案,含固定種子 500 組亂數路徑與 `isPathInside` 兩兩呼叫對拍);mutcheck 214 變異 208 殺、6 等價;全套 38734 passing／12 pending／2 failing(`chkOrmData` 成本(規則7)、`maskDiagErr` 規則29),兩項為 Node 26.15.1 之環境差異而非產品缺陷,同日已改測試(見經驗〈ws1461 輪〉末條),兩檔於 Node 24.24.0 與 26.15.1 皆通過.
- **已知限制**: 依呼叫當下之檔案系統判定;硬連結視為同一檔.
- **待辦**: 四個使用端之手寫重疊判定改用本函數(主控另派,見 `sgud/feedback/feedback.md` 2026-12-22 列);待 wsemi 發布.

### ws1443(2026-12-22,第 1443 項;接 1.9.121,晚於 1.9.121 之版本起生效,未提交):

- **已做**: ①新增對外函數 `cvErr(err)`(`src/cvErr.mjs`,R-CV-ERR-01,`rulebook_cverr.md`): 把 catch／reject 收到之任意值轉為可傳輸之全新一般物件 `{ err, name?, code? }`(先遮罩再取值且輸出再遮罩、函數與 `message` 為函數者為 `'[Function]'` 不輸出原始碼、非錯誤之物件忽略最外層 `cause`、錯誤之 `message` 為空不帶出 `cause`、永不拋錯、前後端皆可用);第一版不設選項;命名依據: `型2型` 用於資料型態互轉、`cv` 開頭用於轉換用途(使用者 2026-12-22).②`getOptReader` 第 3 參數增 `removed`(R-OPT-READER-01 規則 20): 已移除或改名之鍵給了即於建立時同步拋 `invalid <name>.<key>: removed, use <說明>`,屬拒絕而非取預設;未給 `removed` 時行為逐位同前.
- **測試**: `test/cvErr.test.mjs`(行為表每列、惡意值集、規則 1～4 與函數深度前提)、`test/getOptReaderRemoved.test.mjs`(21 案);全套 `npm test` 38694 passing、0 failing、12 pending(2 次全套皆綠);mutcheck 180 變異首輪 167 殺、13 存活,補案 5 轉被殺、8 為等價(哨兵與正對照見 ws1443 報告).
- **已知限制**: `cvErr` 之函數防護只涵蓋函數輸入與非錯誤物件之 `message`,更深處依賴 `maskDiagErr` 之副本(R-CV-ERR-01 已知限制);輸出字串無長度上限.
- **待辦**: 四個使用端 `packErr` 改用 `cvErr`、四個使用端之手寫「已移除之鍵」改用 `removed`(主控另派,見 `sgud/feedback/feedback.md` 2026-12-22 列);待 wsemi 發布.

### ws1430(2026-12-21,第 1430 項;接 1.9.120,晚於 1.9.120 之版本起生效,未提交):

- **已做**: 5 個功能以 `opt.useSync`(預設 `false`)統一同步與非同步模式——`delay`、`fsGetFileHash`／`fsGetFileHashCore`、`execProcessList`、`execProcessPortPids`、`execProcessKillPid`(R-SYNC-ASYNC-01,依主控規格〈同步與非同步模式之統一〉S1～S10);舊 `*Sync` 名稱 5 個當時保留為薄包裝,2026-12-24 已移除(R-SYNC-ASYNC-01 規則 9);`_fsSafe` 之同步等待與 `delay` 之同步模式共用 `src/_sleepSync.mjs`(R-FS-ATOMIC-01 規則 2 之單一擁有者改此);`toolfp` 增 `delay`、`isPathInside`、`fsRealPath`、`fsGetEntryKind`、`str2b64` 5 個匯出.
- **預設行為**: 未給 `useSync` 者逐位同前.兩模式失敗訊息相同之刻意例外(`fsGetFileHash` 之無效 `opt.type` 與缺 `opt.fs` 方法之清單依模式而異)見規則 11.
- **測試**: 新 5 檔 197 案——`test/delayUseSync.test.mjs`(34;含 `_sleepSync` 引數正規化 18 案)、`fsGetFileHashUseSync.test.mjs`(20)、`execProcessListUseSync.test.mjs`(18)、`execProcessPortPidsUseSync.test.mjs`(99)、`execProcessKillPidUseSync.test.mjs`(26),工具 `test/tools/useSyncKit.mjs`;`test/fsSafeSharedRule.test.mjs` 之同步等待站點釘住改為 `_sleepSync.mjs`,`test/optValG3countHashChunk.test.mjs` 增一條警告全文斷言(未移除任何斷言).全套 38637 passing／12 pending／0 failing(Windows,2026-12-21).
- **主控複審後補**(2026-12-21): `useSync` 之局部讀取抽為 `src/_readUseSync.mjs`(`delay`、`fsGetFileHash` 系共用,非一般物件視為未給);`getTrace` 讀取拋錯視為未給;Linux 實機驗證所見三項(不存在 pid 之斷言依平台、`lstart` 可早近 2 秒之容許值與說明、核心執行緒名不受 15 字元限);`aes2str` 兩個偶發案改為恆定.
- **已知限制**: `delay` 同步模式期間整個執行緒不能處理其他事;`fsCopyFile`／`fsCopyFolder` 之 `useSync` 預設 `true` 為既有契約,不在本批.

### ws1414(2026-12-20,Gitea #370;接 1.9.119,晚於 1.9.119 之版本起生效,未提交):

- **已做**: `cache` 之逐 key 選項 `removeWhenExpired`(過期且非執行中即視為不存在)與實例選項 `cache({ timeSweep })`(預設 1000 ms,不用計時器);R-CACHE-EXPIRE-01.
- **預設行為**: 未設 `removeWhenExpired` 者取值、事件、時序同前;只有開啟者之 `set` `message` 多 `removeWhenExpired: true`.
- **下游**: 使用端之自有套件共 4 個檔、9 個 `cache()` 實例(皆無選項、只用 `getProxy`、未訂閱 `message`),不受影響.
- **測試**: `test/cache.test.mjs`(新 23 案)、`test/optValG5timerFlow.test.mjs`(`timeSweep` G5);全套 38440 passing／12 pending／0 failing(Windows,2026-12-20).
- **可見差異**: `get` 本身由 async 函數改為回傳 async 實作 promise 之一般函數(回傳值、失敗通道、解析次序、`length` 同前).
- **已知限制**: 掃描走訪全部 key(含未開啟 `removeWhenExpired` 者),成本與 key 數成正比,每 `timeSweep` 至多一次;無任何呼叫時不移除.

### ws1375(2026-12-20,第 1393、1385、1375 項;接 1.9.118,晚於 1.9.118 之版本起生效,未提交):

- **已做**: ①`getOptReader` 第 3 參數增 `name`(訊息中之設定物件名稱,預設 `'opt'`;R-OPT-READER-01 規則 19);②`chkValues` 輸出陣列預配置與預設宣告快取(R-CHK-VALUE-01 變更紀錄);③`src`、`test`、`toolg` 既有 eslint 錯誤清除(只改不影響行為者),全庫僅餘 `src/index.mjs` 之 `eol-last` 1 條(生成檔,`toolg/gPackageIndex.mjs` 不加結尾換行,未改生成腳本).
- **預設行為**: ②回傳與拒收逐值不變(新舊對拍 0 差);①未給 `name` 者訊息逐字同前.
- **測試**: `test/getOptReader.test.mjs`(〈ropt.name (第1393項)〉9 案);驗證結果見 ws1375 報告.
- **已知限制**: 瀏覽器端 `chkValues` 無快路徑(頁面腳本無法安全判定 Proxy).
