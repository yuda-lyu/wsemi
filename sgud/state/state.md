# 狀態

本檔記 wsemi 各功能之**現況**(做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證之版本);只記現況、不寫過程(過程見 `sgud/exp/experience.md`).

本檔 2026-10-28 新建;此前各功能之現況未逐一盤點入檔,以 `sgud/rule/rulebook.md` 各條目之「站點全集」「測試」「已知限制」「變更紀錄」為準.之後完成一項功能或結束一輪工作時於此增列或更新.

## 索引(哪類查哪檔)

- 1.9.119～1.9.130 之歷輪紀錄 16 段已移至 `sgud/state/state_rounds_20261230.md`(2026-12-30;只搬移、未改寫;各段之「已知限制」「刻意不做」仍有效,以函數名或代號 Grep 該檔).
- 較早之歷輪紀錄 54 段已移至 `sgud/state/state_rounds_20261221.md`(只搬移、未改寫;需要某輪之細節時以代號或日期 Grep 該檔,不必整份讀入).

### wl2103(2027-01-01;接 1.9.135,晚於 1.9.135 之版本起生效):

- **已做**: 原子寫入於非 Windows 沿用被取代一般檔之權限位元(R-FS-ATOMIC-05);`rd.bol`(R-OPT-READER-01 規則 34);`fsGetEntryKind` 之 `opt.useSelfPath`(R-FS-ENTRYKIND-01 規則 9);`fsDownloadFileCore` 非 2xx 不等本體取消;`isCallbackFun` 對同步產生器函數回 `false`;`chkFsResult` 之 `reason` 不帶路徑樣式之內容;`getDiagBriefErr` 增 10 個代碼;`callerOpt.env` 不決定解壓程式(R-BIN-ENSURE-01 規則 24⑬);新公開函數 `fsGetAbsPath`(R-FS-ABSPATH-01).
- **破壞性變更**: 第 265～269 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `fsWriteAtomicMode`、`fsDownloadFileCancel`、`fsEnsureBinsCallerEnv`、`getOptReaderBol`、`fsGetEntryKindSelfPath`、`fsGetAbsPath` 各 `.test.mjs`.
- **已知缺口**: 原子寫入不沿用擁有者與群組;`fsDownloadFile`、`fsDownloadFileVerify` 就位取代不沿用權限位元(#481);`htmlEncode` 仍帶入 `he` 完整具名表(主控裁定維持: `useNamedReferences` 須用到整份具名表);`fsGetFileBasicHash` 於 Linux 把 `\\.\pipe\` 寫法接成檔案路徑而回 `ENOENT`(1.9.135 起,`fsRejectState` 於 Linux 紅 1,#485);內部之 `_fsPathAbs` 仍把沒有分享名之 `\\a` 當完整路徑(`fsGetAbsPath` 不然);macOS 未實跑.
- **待下游配合**: 把 `function*` 當可用回呼之下游測試(#483);自寫絕對路徑函數可改用 `fsGetAbsPath`(#478);`chkFolderLink` 可改用 `useSelfPath`(#480).
- **最近一次驗證**: 2027-01-01(版本 1.9.135,晚於該版之工作樹): Windows 全套 43,260 passing、146 pending(多出之 111 為本輪 Linux 專屬案)、0 failing;Linux 容器跑受影響之 73 檔 4,012 passing、51 pending、1 failing(#485,改前即紅),umask 077 之 10 檔 413 passing;eslint 只有原有之 `src/index.mjs` 檔尾換行 1 條;變異檢查之存活者全部補案或判為等價;9 個下游套件以工作樹之 `src` 試跑,紅者只有把 `function*` 當可用回呼之 6 案(#483).

### wl2094(2026-12-31;接 1.9.134,晚於 1.9.134 之版本起生效):

- **已做**(網址內之權杖): `fsDownloadFileVerify` 之 `err.url` 只含來源與路徑,訊息與 `cause` 各層遮蔽查詢值與帳密而主機、路徑可辨認(R-DL-VERIFY-01 規則 5);診斷遮罩遮網址查詢內之簽章(R-DIAG-01 規則 35);`getDiagSecrets` 之 `opt.keepHttpHost`(規則 36).
- **已做**(相對路徑): 收路徑而需要等待之函數一律以呼叫當時之工作目錄為準(`src/_fsPathAbs.mjs`,R-FS-CWD-01;全部 109 個收路徑之公開函數之判定表在該條);`rd.strictPath` 之 `spec.abs`(R-OPT-READER-01 規則 18);`fsEnsureBins` 之鏡像資料夾與清單檔於 Linux、macOS 之「連結/..」(R-BIN-ENSURE-01 規則 28).
- **破壞性變更**: 第 261～264 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `fsCwdFix`、`diagUrlSecret`、`getOptReaderAbsPath` 各 `.test.mjs`.
- **已知缺口**: 簽章參數之分隔字元已轉寫(`&amp;`、百分比編碼)者不遮;`fsEnsureBins` 清單檔之網址視為公開資料(#474);`fsWatchFile`、`fsWatchFolder` 略過編輯器暫存檔之判定隨工作目錄之路徑而異(R-FS-CWD-01 已知限制).
- **待下游配合**: 三個下載套件可改用 `keepHttpHost`(#473).
- **最近一次驗證**: 2027-01-01(版本 1.9.134,晚於該版之工作樹): Windows 全套 43,168 passing、35 pending、0 failing;Linux 容器跑受影響之 90 檔 4,092 passing、87 pending、0 failing,其後改動所涉之 30 檔再跑 1,849 passing;eslint 只有原有之 `src/index.mjs` 檔尾換行 1 條;變異檢查 635 個,存活者全部補案或判為等價;6 個下游套件以工作樹之 `src` 試跑皆 0 failing.

### ws2063(2026-12-31;接 1.9.133,晚於 1.9.133 之版本起生效):

- **已做**(新公開函數): `fsIsRoot`(是否為磁碟根、分享根,含連結所指;`src/_fsIsRoot.mjs`,R-FS-ROOT-01)、`arrLength`(可用於走訪之長度;R-ARRAY-LENGTH-01)、`foldFileName`(不分大小寫比對檔名;R-NAME-FOLD-01).
- **已做**(檔案): `fsChkFileTarget` 於 Linux、macOS 對重複分隔字元與 `..` 之判定同實際寫入(R-FS-TARGET-01 規則 10);`fsRenameFolder` 同 Safe 版拒收到不了之新路徑(R-FS-OVERLAP-01 規則 6);紀錄檔略過開頭 1 個 BOM(R-FS-RECORD-01);`winName` 另判最末段之字元(R-CHKPATH-01 規則 6).
- **已做**(資料、佇列、選項): `queue` 迴圈式派發,大量積壓不再停住(R-QUEUE-YIELD-01 規則 6);陣列長度以屬性描述核對(R-ARRAY-LENGTH-01);`rejectUnknown` 指出第一個未宣告之鍵(R-OPT-READER-01 規則 22);`downloadExcelFileFromData` 夾有無效列者回 `error`;`cloneData`、`getltdtkeys` 較快而結果不變.
- **已做**(瀏覽器): `domDetect` 之 `emitHide`(R-DOM-DETECT-HIDE-01);`domConvertToPic` 之 `background`(R-DOMPIC-01 規則 5).
- **破壞性變更**: 第 256～260 項(`rulebook_breaking_211on.md`).
- **已知缺口**: `fsIsRoot` 讀不到實際位置時回 `false`,用於拒絕破壞性操作者須另以 `fsGetEntryKind` 確認讀得到;`foldFileName` 與 NTFS 之大小寫表不完全相同(判為相同而磁碟為兩檔者,種類見其 JSDoc);未給 `opt.atomic` 之 `fsChkFileTarget` 對最末段之懸空連結仍拒收;`domDetect` 之 `hide` 須由元件庫之指令轉交才用得到(#465);`cloneData` 對帶有自有 `Symbol.toStringTag` 屬性之 `Map`、`Set` 會拋錯(#469,既有).
- **最近一次驗證**: 2026-12-31,Windows 全套 42,975 通過、0 紅、34 略過;eslint 只有既有之 1 條;Linux 受影響之 96 檔 6,046 通過、231 略過,紅案只有環境限制之 2 檔(缺 Linux 版 rollup、沒有瀏覽器);機械變異 489 項,存活者皆已補案或附等價之理由;下游 6 個套件試跑受影響之測試檔,20 紅皆為訊息之全等比對(#466、#470).

### ws1708(2026-12-31;接 1.9.132,晚於 1.9.132 之版本起生效):

- **已做**(Linux): 全套測試於 Linux 可跑;路徑含「連結/..」者於列舉、清空、暫存路徑、`fsEvem`、`fsWatchFolder`、`fsWatchFile`、`fsEnsureBins` 之套件根與快取夾以作業系統實際到達之位置為準,`..` 之前有一段不存在或為檔案者,複製、同步、改名(Safe)、清空與刪除一律不執行(`src/_fsUpSeg.mjs`,R-FS-OVERLAP-01 規則 6);工作目錄為檔案、行程名稱 `MainThread`、呼叫位置之判定(第 245、247、248 項).
- **已做**(外部程序): 強制落定後子程序才結束者通知 `exit`(`execProcess`、`execCli`、`execCliSession` 與經它們之函數;`src/_execExitTrace.mjs`,R-EXEC-EXIT-01);`execProcess` 之 `opt.useTmpFolder`(`src/_execTmpFolder.mjs`,R-EXEC-TMPFOLDER-01).
- **已做**(名稱、診斷、鍵): `sanitizeFileName` 之 `maxBytes` 與依使用者所見之字切開(`src/_graphemes.mjs`,R-NAME-SANITIZE-01 規則 8、9);`diag.with` 與 `getDiagSecrets` 之形狀、所列之鍵之型別與 `diag.with` 之其他鍵(R-DIAG-01 規則 13);外來鍵名 `__proto__`(R-KEYMAP-01);`W_BIN_OFFLINE` 給布林、數字(R-BIN-ENSURE-01 規則 27).
- **已做**(markdown): `mdTable` 之包住之網址與 `marked` 第 18 版之三種寫法(R-MD-TABLE-01 規則 4、6);`mdGetSections` 之縮排程式碼(R-MD-SECTION-01 規則 4).
- **破壞性變更**: 第 239～255 項(`rulebook_breaking_211on.md`).
- **Linux 執行全套之條件**: README〈On Linux〉;已驗證之環境為 Debian 12 之 Node.js 24,完整映像(另裝 `ps`、`lsof`、`bsdtar`、無瀏覽器)與精簡映像(三者皆無)各一.缺外部程式之案以 `test/tools/sysProgs.mjs` 之 `needProgs` 略過並印出原因.無法於無瀏覽器或 Windows 版 `node_modules` 之環境執行者 12 檔: `cloneData`、`cloneDataUses`、`evEmitUmd`、`getUserAgentUmd`、`domAlertBrowser`、`domConvertToPic`、`domDragPreviewBrowser`、`isAbortSignalBrowser`、`pmQueueYield`、`domDropFilesBrowser`、`domPickAndViewBrowser`、`genFspObjBrowser`.
- **已知缺口**: 自行注入之 `opt.fs` 沒有 `readlinkSync`、`opt.path` 沒有 `sep` 者亦同,沒有訊息(#459);`getDiagSecrets` 不遮蔽放在其他鍵名之秘密與陣列內之物件(R-DIAG-01 規則 13).
- **最近一次驗證**: 2026-12-31,Windows 全套 42,861 通過、0 紅、33 略過;eslint 只有既有之 1 條;Linux 全套(完整映像,746 檔)42,343 通過、415 略過,紅案除環境限制之 12 檔外只有 `test/fsCopyFolder.test.mjs` 1 檔 2 案(前提與規則 6 相反),改後重跑該檔為綠;機械變異 430 項,存活者皆已補案或附等價之理由(`src/execProcess.mjs`、`src/_execTmpFolder.mjs` 各抽 40 項);下游 8 個套件跑完全部單元測試(w-zip、w-dwdata-hub、w-dwload-dlp、w-manage-ai、w-dispatch-ai、w-serv-broadcast、w-conver-core、w-data-scheduler),只有 w-data-scheduler 1 紅,以 1.9.132 單跑同樣為紅(#461).

### ws1973(2026-12-30;接 1.9.131,晚於 1.9.131 之版本起生效):

- **已做**(檔案): 寫檔與建立資料夾類函數、`chkPath` 之 `file` 於入口拒收孤立代理碼元與 Windows 不允許之字元(R-FS-WINNAME-01 規則 8);`fsBuildWriteStreamText` 之 `write` 回布林、`drain()`、`create` 一律以 Error reject(R-FS-WRITE-DRAIN-01).
- **已做**(轉換): base64 四函數不經 crypto-js(`src/_b64.mjs`,R-B64-CALC-01);`j2o` 之 `opt.useUnsafeIntText`(R-JSON-INT-01);`debounce` 只保留最後一筆與計數.
- **已做**(選項與外部程序): 內部各檔改用不含路徑判定之 `src/_getOptReaderBase.mjs`(R-OPT-READER-BASE-01);`fsEvem`、`fsTask`、`pmKeyMutex` 只取自有之 `onTrace`;`execCliJsonFile` 之 `failReason`;`chcp` 以絕對路徑起.
- **破壞性變更**: 第 233～238 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `b64Core`、`j2oUnsafeInt`、`getTraceOwn`、`domAlertBrowser` 各 `.test.mjs`.
- **已裁定**(主控,2026-12-30): 公開 `getOptReader` 之產物大小維持現況(#440);他領域之 `Uint8Array` 改為得正確之 base64(#439,已改);`fsBuildReadStreamText` 之背壓與停止另立一輪(#438).
- **待下游配合**: 三個套件之 `throw r.error` 會拋出字串(#441).
- **最近一次驗證**: 2026-12-30,全套 42,700 通過、0 紅、25 略過;eslint 對 src、test 只有 HEAD 既有之 index.mjs 檔尾換行 1 條;下游 9 個套件試跑,2 紅皆為 1.9.131 即有(各該套件之測試須更新).

### wc1966(2026-12-30;接 1.9.130,晚於 1.9.130 之版本起生效):

- **已做**(佇列): `pmQueue` 之作業間讓出不經計時器,取出不搬移、派發不複製;`queue` 之 `opt.useSnapshot`(R-QUEUE-YIELD-01,`rulebook_queue.md`).
- **已做**(檔案): 上層資料夾名稱之檢測、`chkPath` 之 `opt.wellFormed`、`chkFsResult` 之 `reason`、`fsChkFileTarget` 之 `atomic`、`followLink`、`createParent`、`returnDetail`、原子寫入之 `opt.mtime`、`fsReadJson` 之 `state: 'invalid'`.
- **已做**(外部程序與前端): `opt.signal`、字碼頁對照表與 `codeCmd: 'ansi'`、工作目錄過長之訊息(R-EXEC-ABORT-01、R-EXEC-CODEPAGE-01,`rulebook_execabort.md`);`src` 不用 lookbehind(R-FRONT-SYNTAX-01).
- **破壞性變更**: 第 226～232 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `pmQueueYield`、`execAbort`、`_execProcessCodePage`、`fsChkFileTargetAtomic`、`fsWriteAtomicMtime`、`frontSyntax` 各 `.test.mjs`.
- **寫檔類函數於 Windows 拒收檔名含冒號者**: 已由 ws1973 完成(回饋 #427、#435).`chkFsResult` 之 `reason` 維持列為破壞性變更(第 229 項).
- **待下游配合**: 三個轉檔套件之 `codeCmd` 改 `'ansi'`(回饋 #428,主控已採納);`w-data-syncer` 之連結案(R-WATCH-ROOT-LINK-01,1.9.130 起).
- **已知限制**: 字碼頁未於 437、1252 之系統實測(以替身與系統之轉碼檔核對);`fsChkFileTarget` 檢測後路徑再被換成連結者不在保證之內.
- **最近一次驗證**: 2026-12-30,全套 42,591 通過、0 紅、25 略過;eslint 對 src、test 只有 HEAD 既有之 index.mjs 檔尾換行 1 條;下游 w-orm-reladb、w-orm-mdb、w-data-syncer、w-web-sso、w-runq-ws、w-threejs-vue、w-dwload-file 所跑之檔皆 0 紅.

### `sgud/state/state_時間判斷與轉換.md`(時間字串之判斷與轉換;約 6KB;新增於 2026-11-27)

查: `istime`／`istimems`／`isday`／`ismonth`／`istimeTZ`／`istimemsTZ` 之逐欄驗證、不帶時區之 7 個轉換函數與 `getTimeRange`、`day2cht`、`domShowInputDatatime` 直接取欄位、多時區矩陣測試、差分與變異數字、已知缺口.所含節:

- 判斷與轉換不經本機時間往返(排程第 428 項;wsr1,2026-11-27)〔本節於 2026-11-27 新增〕

### `sgud/state/state_事件派發.md`(事件派發;約 2KB;新增於 2026-11-27)

查: R-EVEM-RAW-01 之直接 `.emit(` 21 站之判定與待辦.所含節:

- R-EVEM-RAW-01 之站點逐站判定(排程第 599 項②;wsr1,2026-11-27)〔本節於 2026-11-27 新增〕

### `sgud/state/state_Excel讀取.md`(讀取 Excel;約 3KB;新增於 2026-11-26)

查: `getDataFromExcelFileU8Arr` 於 `fmt:'ltdt'` 保留表頭空白之欄位之 `opt.keepEmptyHeader`(預設 `false`、命名 `__EMPTY` 系、碰撞規則與真實表頭不改名、非布林視為未給)、對應之規則帳本條目(R-EXCEL-READ-01 規則 5、6)與測試、驗證數字、已知缺口(重複表頭另案,排程第 671 項;Gitea #221).所含節:

- `getDataFromExcelFileU8Arr` 新增 `opt.keepEmptyHeader`(排程第 670 項;t670,2026-11-26)〔本節於 2026-11-26 新增〕

### `sgud/state/state_檔案系統列舉.md`(fs 列舉函數之第 2 參數 opt;約 4KB;新增於 2026-11-26)

查: 10 個列舉函數(`fsTreeFolder`、`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsTreeFolderWithHash`、`fsGetFilesWithHashInFolder` 及各 `*Core`)之第 2 參數由 `levelLimit` 改為 `opt`(未給 `opt.levelLimit` 即窮舉全部)、遷移期防護(第 2 參數非物件、第 3 個引數有給即報錯)、內部呼叫端與 `fsTask` 預設維持 1、驗證數字(修前紅／變異／全套／發布包配置)、`toolfp` bundle 之影響、已知缺口(排程第 667 項,Gitea #220).所含節:

- fs 列舉家族之第 2 參數由 `levelLimit` 改為 `opt`(排程第 667 項;t667,2026-11-26)〔本節於 2026-11-26 新增〕

### `sgud/state/state_外部程序與檔案_第2輪.md`(外部程序與檔案,第 2 輪起;約 9KB;新增於 2026-11-24)

查: Windows 內建程式絕對路徑啟動、`execCli` 之 `failReason`／`opt.failOnTruncated`、外部程序入口之 opt 只讀自有屬性(ws1215a),`fsEnsureBins` 之跨程序只取得一次(鎖之位置與格式、等候、接手、上限、事件、測試、已知缺口)、離線試取清除之競態與無主暫存之清除、取得預算函數 `fsEnsureBinsBudget` 與其並行最壞選項 `opt.concurrent`、`fsDownloadFileVerify` 之 Node 內建 fetch 已知限制.所含節:

- 外部程序函數之 Windows 內建程式絕對路徑啟動、`execCli` 之 `failReason`／`errorCode`／`opt.failOnTruncated`、13 個入口之 opt 只讀自有屬性(排程第 1186、1176、1161 項;ws1215a,2026-12-15)〔本節於 2026-12-15 新增,置於該檔最前〕
- `fsEnsureBinsBudget` 之並行最壞選項 `opt.concurrent`、`fsDownloadFileVerify` 之 Node 內建 fetch 已知限制(排程第 634 項②④;t642,2026-11-25)〔本節於 2026-11-25 新增,2026-12-15 起置於 ws1215a 節之後〕
- `fsEnsureBins` 離線試取清除之競態、無主暫存之清除、取得預算函數(排程第 639 項、第 634 項①③;twsm3,2026-11-25)〔本節於 2026-11-25 新增,置於該檔次位〕

- `fsEnsureBins` 跨程序只取得一次(排程第 632 項;twsm2,2026-11-24)〔本節於 2026-11-24 新增〕

### `sgud/state/state_診斷與遮罩_第2輪.md`(診斷輸出與遮罩,第 2 輪起;約 5KB;新增於 2026-11-24)

查: 串流遮罩器 `genDiagStreamMasker`、`maskDiagCtrl`、`maskDiagToken`、`pickDiagOpt` 之新增,`getDiag` 之 warn、行內摘要格式、`maskDiagText.credPatterns`、`downloadExcelFileFromData` 經 getDiag 出口,收錄判定(含 `logKey` 不收)、全庫 console 之 AST 盤點、驗證數字、待裁示與使用端改用清單.所含節:

- 收尾輪:控制字元單一規則之補齊、常駐路徑之記錄經 getDiag、除錯殘留(主控裁定;twsm1b,2026-11-24;twsm1c 續:監看之監聽器拋錯通報與 fsEvem/fsTaskCp 之轉傳)〔本節於 2026-11-24 新增,置於該檔最前〕
- 串流遮罩器、收錄評估與診斷輸出之擴充(排程第 486、610 項;twsm1,2026-11-24)〔本節於 2026-11-24 新增〕

2026-11-02(ws265)依全域設定§14整理: 本檔原約 53.7KB(13 節),依功能類型拆為下列 5 檔(含同日新增之 `state_測試.md`),各節之節號與標題不變、內容逐字搬移;本檔只留索引.完成一項功能或結束一輪工作時,把現況寫入對應類型檔(無對應類型者新增 `state_<類型>.md` 並於下列增列),不再寫回本檔.2026-11-02(ws272c)另把 `state_數值與判斷.md` 之第 2 輪三節(ws272a、ws272b、ws272c)抽至 `state_數值與判斷_第2輪.md`(原檔約 31.3KB),現共 6 檔.

### `sgud/state/state_訊息格式與可讀性探針.md`(失敗訊息格式 V19／V20 與共用可讀性探針;約 6KB;新增於 2026-11-19)

查: 輸入無效之失敗訊息一律 `invalid <名稱>: must …` 且不帶輸入值(約 170 個對外函數)、移除帶值之 console、fs 系參數名 `pah` 更正為 `fp`／`fd`、`domIsStable.timeDiff` 負數改用預設、JSDoc `@param` 與簽名之全庫斷言、共用可讀性探針 `chkReadable` 之現況:驗證數字(全套／修前紅／變異)、獨立複審之處置、已知缺口與待裁示、下游固定舊行為(排程第 492 項第 9 批、第 558 項).所含節:

- 第 492 項第 10 批(上):第 559 項 exec 家族輸入不可讀改 V19 固定詞彙與 args／env 入口快照、command 含 NUL 入口擋下、`getObjSize` 無原型物件、V20 已知缺口(清單未知鍵名、Excel 寫檔器、`o2j` 族、`fsReadJson`、`execCliJsonFile` 結果檔)、`chkReadable.ownKeys` 讀 Symbol 描述子且有界(ws492k,2026-11-26)〔本節於 2026-11-26 新增,置於該檔最前〕
- 第 492 項第 9 批:訊息格式與文件、第 558 項共用可讀性探針(ws492j,2026-11-19)〔本節於 2026-11-19 新增〕

### `sgud/state/state_判斷與轉型.md`(判斷與轉型;約 5KB;新增於 2026-11-19)

查: 判斷函數只收原始值(包裝物件一律 `false`,轉型函數 `cdbl`／`cint`／`cstr`／`cbol` 照舊拆包)、判斷函數不拋錯(`_tagOf`、`isfun` 不拋錯、`_isFunSafe` 已移除)、`cbol` 依 B2、`isDate` 收嚴、`cint` JSDoc 之現況:驗證數字(全套／HEAD 基準／修前紅／變異)、獨立複審之處置、已知缺口與待裁示、下游固定舊行為(排程第 492 項第 8 批).所含節:

- 第 492 項第 10 批(下):第 551 項轉型函數對惡意值不拋錯(`cstr`／`cint`／`isUserPw`)、第 552 項判型改語言原生或內部槽(`isnull`／`isundefined`／`isbigint`／`isab`／`isu8arr`／`isu16arr`;`isarr`／`isobj`／`isblob`／`isfile` 停於該函數待裁示)(ws492k,2026-11-26)〔本節於 2026-11-26 新增,置於該檔最前〕
- 第 492 項第 8 批:判斷與轉型(ws492i,2026-11-19)〔本節於 2026-11-19 新增〕

### `sgud/state/state_結構運算與參數定義.md`(結構運算與參數定義;約 6KB;新增於 2026-11-19)

查: C7 結構運算第 1 參數無效回輸出型別之空結果(11 函數)、單一空元素之陣列視為一個元素(18 函數)、`arrSep` 只收設定物件、範圍型 opt 超出範圍改預設與帶預設值之位置參數視同 opt(N-B 19 列)、W-06 簽名／JSDoc／行為一致(`domCompareText.title`、`execCliJsonRpc.requests`)之現況:驗證數字(修前紅／變異／全套)、獨立複審之處置、已知缺口與待裁示(排程第 492 項第 7 批).所含節:

- 第 492 項第 7 批:結構運算與參數定義(ws492h,2026-11-19)〔本節於 2026-11-19 新增〕

### `sgud/state/state_計時與流程函數參數檢測.md`(計時與流程函數之函數參數檢測、`importResources` 之 `pathItems` 檢測;約 4KB;新增於 2026-11-18)

查: `setTimeoutHp`／`setIntervalHp`／`cacheBd`／`pmHook`／`pmHookReject`(`fun` 無效同步拋、先於副作用)、`pmQueue`／`pmThrottle`／`pmKeyMutex`(任務無效 reject 固定字串、不排隊)、`pmChain`／`pmMap`／`pmSeries`(視為未給)、`importResources`(進入時驗證並複製、不改寫輸入)之現況(ws492g 當時;`_isFunSafe` 已於 ws492i 移除,見 `state_判斷與轉型.md`):內部 `_isFunSafe`、修前紅／變異驗證數字、獨立複審未執行之原因、已知缺口與待裁示(排程第 492 項第 6 批).所含節:

- 第 492 項第 6 批:計時與流程(ws492g,2026-11-18;ws492g2 修正輪同日續改:`pmThrottle` 執行點再驗、`importResources` 載入事件內判定與 V19 訊息、`pmChain` 判準一致)〔本節於 2026-11-18 新增〕

### `sgud/state/state_外部程序三函數輸入檢測.md`(外部程序三函數之輸入檢測;約 5KB;新增於 2026-11-18)

查: `execProcess`(`prog`、`args`、`opt.codeCmd`、原生錯誤固定詞彙)、`execProcessKillPid`(`pid` 1~2147483647、0 與負數先於殺程序拒絕)、`execJsCode`(`fpJsCode`、`opt` 直通)之輸入檢測現況:子行程攔截替身之驗法、修前紅／變異／全套之驗證數字、獨立複審、已知缺口與待裁示(排程第 492 項第 5 批).所含節:

- 第 492 項第 5 批:外部程序(ws492f,2026-11-18)〔本節於 2026-11-18 新增〕

### `sgud/state/state_dom與下載輸入檢測.md`(DOM 與下載函數之輸入檢測;約 7KB;新增於 2026-11-18)

查: 30 個 DOM 與下載函數(`domFind`／`domRemove`／`domTriggerEvent`／`domTooltip`／`domAlert`／`domScroll*`／`domFade*`／`downloadFileFrom*`／`downloadExcelFileFromData`／`files2data`／`color` 等)之輸入檢測現況:改畫面者同步拋固定訊息、查詢類回空、opt 逐鍵檢測、下載族同一通道、修前紅／變異／真 Chromium 並排之驗證數字、外審用盡與內部複審、已知缺口(排程第 492 項第 4 批).所含節:

- 第 492 項第 4 批:DOM 與下載(ws492e,2026-11-18)〔本節於 2026-11-18 新增〕

### `sgud/state/state_檔案系統安全opt與訊息.md`(fs 之安全相關 opt、錯誤訊息不帶值、原生錯誤固定詞彙;約 5KB;新增於 2026-11-17)

查: 雜湊 `type`／`typeHash` fail-closed、`fsEnsureBins`／`fsDownloadFileVerify` 之安全相關 opt、fs 系訊息不回顯路徑／網址／輸入值、Node 原生錯誤固定詞彙、對外 12 函數之注入鍵 `undefined` 取內建之現況(排程第 492 項第 3 批).所含節:

- fs 之安全相關 opt 與訊息(排程第 492 項第 3 批;ws492d,2026-11-17)〔本節於 2026-11-17 新增〕

### `sgud/state/state_瀏覽器函數.md`(開分頁與彈窗訊息、`domConvertToPic`;約 5KB;新增於 2026-11-12)

查: `browserView` 系、`openLink`、`domAlert` 之現況(規格第 199 項 C18);`domConvertToPic` 之 canvas 內容、壞圖首次呼叫輸出高度、select 選取、單選鈕副作用、殘留節點(排程第 642 項).所含節:

- `domConvertToPic`: canvas 內容、壞圖首次呼叫輸出高度、select 選取、單選鈕副作用、殘留節點(排程第 642 項;t642,2026-11-25)〔本節於 2026-11-25 新增,置於該檔最前〕
- 規格第 199 項 C18:`browserView` 系、`openLink`、`domAlert`(排程第 430 項第一批;ws430,2026-11-12)〔本節於 2026-11-12 新增〕

### `sgud/state/state_相依套件.md`(外部依賴升版;約 4.5KB)

查: 外部依賴跨主版號升級之現況與驗證(2026-11-09 新增)、次版號升級(snapdom、diff2html、hucre,2026-12-15 新增).所含節:

- 外部依賴次版號升級: snapdom 3.8.3→3.10.0、diff2html 3.5.0→3.8.6、hucre 1.3.0→1.4.0(R-DEP-MINOR-01;ws1215d,2026-12-15;ua-parser-js 2.0.11 待冷卻期)〔本節於 2026-12-15 新增,置於該檔最前〕
- 外部依賴跨主版號升級: chokidar 5→6、he 1→2(R-DEP-MAJOR-01;主控任務 20261109223142 ws01,2026-11-09;package.json version 1.9.53 之工作樹,未提交未發布)〔本節於 2026-11-09 新增,置於該檔最前〕

### `sgud/state/state_數值與判斷_第2輪.md`(數值與判斷,第 2 輪起;約 16.7KB)

查: 排程第 221 項第二批第 2 輪(第 272 項)ws272a、ws272b、ws272c 之現況(2026-11-02 ws272c 自 `state_數值與判斷.md` 抽出,逐字搬移),及第 3 輪(第 271 項)ws271 之現況(2026-11-02 新增,置於該檔最前).所含節:

- 已裁定未落實之 `objSortByKeys`、`treeToFilepath`、`arr2dt`,`pseudoRandomIntsNdpRange` 之值域,JSDoc 文字修正(排程第 492 項第 1 批;ws492b,2026-11-16)〔本節於 2026-11-16 新增,置於該檔最前,在下一節之前〕
- 對外入口之數值參數改 `isenum`＋`cdbl`:`domIsClientXYIn`、`domGetBoudRectRefSelf`、`interp1`(stairs)之 `xMin`／`xMax`(排程第 492 項;ws492a,2026-11-16)〔本節於 2026-11-16 新增,置於該檔最前〕
- 規格第 199 項 Q1-h:`cdbl`／`isint` 家族之文件與測試鎖定、opt 數值改 `iseint` 14 站(排程第 430 項第一批;ws430,2026-11-12)〔本節於 2026-11-12 新增,置於該檔最前〕
- 第二批第 3 輪 ws271「`interp1`、`arrGroupByMaxmin`、`arrLookupByMaxmin`、`strTruncate`＋`domFadeIn` 對齊」(排程第 221 項第二批第 271 項之第 3 輪〔第三級,下游已先行改〕;主控任務 20261102171617 ws271,2026-11-02;package.json version 1.9.44 之工作樹,未提交未發布)〔本節於 2026-11-02 新增,置於該檔最前〕

- 第二批第 2 輪 ws272c「DOM 類、`_optNum` 退役、`fsTask`」＋ws272b 回報後續 6 項＋sgud 大檔拆分(排程第 221 項第二批第 272 項之第 2 輪第 3 批〔最末批〕;主控任務 20261102123434 ws272c,2026-11-02;package.json version 1.9.43 之工作樹,未提交未發布)〔本節於 2026-11-02 新增,置於該檔最前〕
- 第二批第 2 輪 ws272b「字串、陣列、數值、編碼類」19 個函數＋ws270 回報 3 項缺陷(涉及 `bufRead`、`addMonth`、六個 `is*`)＋`pmTimeout` 訊息(排程第 221 項第二批第 272 項之第 2 輪第 2 批;主控任務 20261102123434 ws272b,2026-11-02;package.json version 1.9.43 之工作樹,未提交未發布)〔本節於 2026-11-02 新增,置於該檔最前〕
- 第二批第 2 輪 ws272a「計時與流程類」19 個函數(排程第 221 項第二批第 272 項之第 2 輪第 1 批;主控任務 20261102123434 ws272a,2026-11-02;package.json version 1.9.43 之工作樹,未提交未發布)〔本節於 2026-11-02 新增,置於該檔最前〕

### `sgud/state/state_數值與判斷.md`(數值與判斷;約 19.4KB)

查: opt 類數值參數之預設與警告、`isenum`／`iseint`、`preciseNum` 與其呼叫端改用.所含節:

- 已知缺陷先修:`sepInt`／`getFileBasicHash`／`getFileXxHash`／`strmid`／`arrSep`／`addMonth`／`bufRead`(排程第 221 項第二批之「已知缺陷先修」;主控任務 20261102112347 ws270,2026-11-02;package.json version 1.9.42 之工作樹,未提交未發布)〔本節於 2026-11-02 新增,置於該檔最前〕
- opt 類數值參數非預期之輸入改用預設、`opt.debug`、廣義數字陣列 `opt.base`、`preciseNum` 整數路徑、`arrFilterByENum`——第一級發布 A(排程第 221 項第二批;主控任務 20261031121854 wsemiA／wsemiA2,2026-10-31／11-01;package.json version 1.9.36 之工作樹,未提交未發布)
- 既有函數改用 `isenum`／`iseint` 第一批(排程第 221 項;主控任務 20261031121854 wsemi221a,2026-10-31;package.json version 1.9.35 之工作樹,未提交未發布)
- 專用判斷函數 `isenum`／`iseint` 與 `preciseNum` 精度(主控任務 20261031121854 wsemieff,2026-10-31;package.json version 1.9.34 之工作樹,未提交未發布)

### `sgud/state/state_外部程序與檔案.md`(外部程序與檔案;約 25.8KB)

查: 外部執行檔取得與下載校驗、埠查詢、原子寫檔、結果走 JSON 檔之 CLI、`fs*` 系.所含節:

- 自執行殼移入 4 件:`genClockTZ`、`execCliJsonFile`、`fsWriteTextAtomic`／`fsWriteTextAtomicCore`、`execCliFailDetail`(Gitea #41,使用端;主控任務 20261101152333 wsemi41,2026-11-01;package.json version 1.9.38 之工作樹,未提交未發布)
- `fsEnsureBins` 壓縮檔類型支援 `'tgz'`(Gitea #32,新增自有套件 w-canvas;主控任務 20261031175415 wsemi-tgz,2026-11-01;package.json version 1.9.37 之工作樹,未提交未發布)
- 查詢埠之監聽者 `execProcessPortPids`(R-PORT-PIDS-01;含 wu312 改以 OS API、wu316 改 Reflection.Emit 兩段現況)
- 帶期望雜湊之下載 `fsDownloadFileVerify`(R-DL-VERIFY-01)
- 外部執行檔之取得 `fsEnsureBins` 與清單項產生 `fsGetBinManifestEntry`(R-BIN-ENSURE-01)
- fs 系 Core 注入相依 fail-closed、`levelLimit` 之 `null`、路徑型 opt 鍵、N-A 入口檢測(R-FS-DEPS-01 等;排程第 492 項第 2 批;ws492c,2026-11-17)〔本節於 2026-11-17 新增,置於該檔最前〕
- fs* 路徑參數無效之處置(R-FS-INVALID-PATH-01;排程第 265 項來源第 216 項①;ws265,2026-11-02)〔本節於 2026-11-02 新增,置於該檔次位〕

### `sgud/state/state_計時與診斷.md`(計時與診斷;約 18.6KB)

查: 計時器觀察回調 `opt.onTrace`、診斷輸出與遮罩共用函數、`debounce`／`execProcess` 等小輪項目.所含節:

- 兩處測試偶發紅之修正:fsDownloadFileVerify 停滯／fallback 案(假時鐘推進終點)、clearXSS 100 萬節點環案(牆鐘上限改量 CPU 時間)(排程第 393、349 項;ws290,2026-11-12)〔本節於 2026-11-12 新增,置於該檔最前〕
- 診斷通報輪(主控任務 20261031121854,2026-10-31;package.json version 1.9.33 之工作樹,未提交未發布)
- 小輪 run01 之 9 項(主控任務 20261030143215,2026-10-30;package.json version 1.9.32 之工作樹,未提交未發布)
- 診斷輸出與遮罩之共用函數(R-DIAG-01)
- 計時器相關函數之觀察回調 `opt.onTrace`(R-TRACE-01,試行)
- fsWatchFolder 被監看資料夾本身消失之 unlinkDir 一次消失只派發一次(R-WATCH-ROOT-ONCE-01;排程第 238 項;ws265,2026-11-02)〔本節於 2026-11-02 新增,置於該檔最前〕

### `sgud/state/state_測試.md`(測試;新增於 2026-11-02)

查: 測試檔結構(測試檔互不 import、工具檔頂層不註冊)、全套案數一致、測試不得污染行程全域;真瀏覽器行為測試之基建(playwright-core、`browserKit`).所含節:

- 真瀏覽器行為測試之基建(R-TEST-BROWSER-01;排程第 642 項;t642,2026-11-25)〔本節於 2026-11-25 新增,置於該檔最前〕
- 全套案數一致與測試檔結構(R-TEST-STRUCT-01;排程第 254 項;ws265,2026-11-02)

### `sgud/state/state_結構函數.md`(結構函數:元素層級、儲存格文字表示法、差異比對、空資料、陣列與結構子類;約 18.4KB;2026-11-27 wsr2 自 `state_dom與資料.md` 抽出)

查: 結構函數第三批(14 函數儲存格文字表示法、arrDiff 逐格比對、帶時區時刻之驗證)、結構函數之元素層級與自有鍵(14 函數)、差異比對子類修訂、陣列與結構子類必須參數、空資料不是失敗之現況.所含節(節號與標題不變、逐字搬移):

- 結構函數第三批:14 個函數依使用者逐函數裁定、儲存格文字表示法、arrDiff 逐格比對、帶時區時刻之驗證(排程第 430 項第三批;ws430c/ws430c2,2026-11-15)
- 結構函數之元素層級與自有鍵:14 個函數依使用者逐函數裁定(R-ELEM-LEVEL-01;排程第 430 項第二批;ws430b,2026-11-14)
- 差異比對子類修訂:`ltdtDiff` 不支援空物件列、`matDiff`／`arrDiff` 錯誤訊息改 invalid 格式(排程第 290 項;ws290,2026-11-12)
- 陣列與結構子類 6 個函數 `arrFilterByENum`／`arrReverse`／`arrSep`／`matConcat`／`matat`／`ltdtpull` 必須參數無效即 throw、空資料照常(排程第 286 項;ws286e,2026-11-03)
- 空資料不是失敗:向量處理、5 個轉換函數狀態模式、`getCsvStrFromData([])`(排程第 286 項;ws286d,2026-11-03)

### `sgud/state/state_非計算類函數參數.md`(非計算類函數必須參數遇非預期、同步工具函數遇無效輸入;約 13.6KB;2026-11-27 wsr2 自 `state_dom與資料.md` 抽出)

查: 非計算類函數(差異比對 5 函數、`getTimeRange`／`rep`／`replaceObj`／`replacePlus`／`sepInt`／`cfilesize`、`domIsFocused`／`domAppend`／`domPrepend`／`copyStrToClipboard`)必須參數遇非預期之現況,及同步工具函數遇無效輸入之處置(C10、C7、C6;排程第 426 項).所含節(節號與標題不變、逐字搬移): 非計算類函數必須參數遇非預期之第一類、第二批、差異比對子類 3 節(排程第 286 項;ws286a／ws286b／ws286c,2026-11-02～03);同步工具函數遇無效輸入之處置(排程第 426 項;ws426,2026-11-12).

### `sgud/state/state_dom與資料.md`(dom 與資料處理;約 7.1KB;2026-11-27 wsr2 拆檔後,原約 37.9KB)

查: `*Dyn` 函數移除(XSS、UserAgent、dom 轉圖／看圖／Markdown 心智圖、Excel 讀寫)與其後續之瀏覽器端函數、字串取代之取代值字面化(`replace`／`replaceObj`,R-REPLACE-LITERAL-01).所含節(結構函數與非計算類函數各節已移至上列二檔):

- 字串取代之取代值字面化:`replace` 之 `r` 為字面文字、`replaceObj` 不再預先逸出 `$`、`src/` 全庫 67 站點盤點(R-REPLACE-LITERAL-01;排程第 427 項之 wsemi 部分;ws427 wsrep,2026-11-12)〔本節於 2026-11-12 新增,置於該檔最前〕

- 移除全部 *Dyn 函數(使用者 2026-11-01 裁示;Gitea #44;主控任務 20261101202155 wsemi-rmdyn,2026-11-01;package.json version 1.9.39 之工作樹,未提交未發布)
- getUserAgent 之 UMD 晚載入(R-UMD-EXTERNAL-01;排程第 258 項;ws265,2026-11-02)〔本節於 2026-11-02 新增,置於該檔最前〕
