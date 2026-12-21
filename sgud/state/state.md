# 狀態

本檔記 wsemi 各功能之**現況**(做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證之版本);只記現況、不寫過程(過程見 `sgud/exp/experience.md`).

本檔 2026-10-28 新建;此前各功能之現況未逐一盤點入檔,以 `sgud/rule/rulebook.md` 各條目之「站點全集」「測試」「已知限制」「變更紀錄」為準.之後完成一項功能或結束一輪工作時於此增列或更新.

## 索引(哪類查哪檔)

### ws1430(2026-12-21,第 1430 項;接 1.9.120,晚於 1.9.120 之版本起生效,未提交):

- **已做**: 5 個功能以 `opt.useSync`(預設 `false`)統一同步與非同步模式——`delay`、`fsGetFileHash`／`fsGetFileHashCore`、`execProcessList`、`execProcessPortPids`、`execProcessKillPid`(R-SYNC-ASYNC-01,依主控規格〈同步與非同步模式之統一〉S1～S10);舊 `*Sync` 名稱 5 個保留為薄包裝(契約不變);`_fsSafe` 之同步等待與 `delay` 之同步模式共用 `src/_sleepSync.mjs`(R-FS-ATOMIC-01 規則 2 之單一擁有者改此);`toolfp` 增 `delay`、`isPathInside`、`fsRealPath`、`fsGetEntryKind`、`str2b64` 5 個匯出.
- **預設行為**: 未給 `useSync` 者逐位同前;舊名回傳契約不變(`true`／`false`／`null`／拋錯).兩模式失敗訊息相同之刻意例外(`fsGetFileHash` 之無效 `opt.type` 與缺 `opt.fs` 方法之清單依模式而異)見規則 11.
- **第二版待移除之舊名**(JSDoc 已標 `@deprecated 將於下一版移除`): `execProcessKillPidSync`、`execProcessListSync`、`execProcessPortPidsSync`、`fsGetFileHashSync`、`fsGetFileHashSyncCore`.移除時須: ①刪該 5 檔、`src/index.mjs` 匯出與其專屬測試(`test/execProcessKillPidSync.test.mjs`、`execProcessListSync.test.mjs`、`execProcessPortPidsSync.test.mjs`、`fsGetFileHashSync.test.mjs` 之舊名契約案);②`execProcessKillPidSync.mjs` 內之同步殺程序原語(以 `killSync` 匯出給 `execProcessKillPid`)須先移至內部模組,並同步更新引用或以檔名釘住該檔之測試(`execProcessKillPid681` 之各檔 `spawnSync` 站點數、`execKillAbsPath` 之站點名、`execKillSpawnOpts`、`execOwnOpt`、`execProcessKillPidUseSync`,及 `test/tools/` 之 `killAbsPathRunner`、`killDecodeRunner`、`ownOptRunner`);③README 之舊名對照表與 `Next release` 說明改寫為已移除;④`src/_execPortPids.mjs` 之 `readInput`(正式流程已走 `readInputMode`,現只被既有測試呼叫)於移除舊名時一併評估去留.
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

### ws1369b(2026-12-19,第 1369 項之效能與打包體積部分及亂數族 `n=0`;接 ws1369a 之工作樹,晚於 1.9.117 之版本起生效,未提交):

- **已做**: ①`chkValues` 稠密原始數值陣列之快路徑(僅 Node;R-CHK-VALUE-01 規則 9);②`chkValue`／`chkValues` 之種類判定可由打包器消除未用者(同上規則 10);③診斷之發送核心拆至 `_getDiagEmit.mjs`,fs 函數不再帶入遮罩與形狀摘要(R-DIAG-01 單一擁有者;守門 `test/getDiag.test.mjs`);④亂數區間批次函數 6 個之 `n=0` 回 `[]` 且不取亂數(R-RAND-COUNT-01;破壞性變更第 133 項).
- **預設行為**: ①～③回傳與拒收逐值不變(新舊對拍 0 差);④為行為變更.
- **測試**: `test/randomCountZero.test.mjs`(新)、`test/chkValues.test.mjs`、`test/getDiag.test.mjs`;驗證結果見 ws1369b 報告.
- **未做／待裁示**: 診斷代碼集合再拆(另省約 6 KB,須改公開 `getDiagBriefErr` 之本體)未做,見 ws1369b 報告〈需裁示〉.

### ws1369a(2026-12-19,第 1369、1370、1360 項之功能部分;接 1.9.117,晚於 1.9.117 之版本起生效,未提交):

- **已做**: `strleft` 之 `opt.byUtf8Bytes`(R-STR-BYTES-01;`_tmpName.headBytes` 改呼叫之);`fsTreeFolder`／`Core` 之 `opt.useLinkKindUnknown`(R-FS-TREE-LINKKIND-01 規則 4);結果物件型 fs 寫入／刪除函數失敗時附不列舉之 `cause`(R-FS-DIAG-01 規則 10);`fsRenameFileSafe` 之 `opt.backupFallbackCodes`、保留裝置名目標之備份名加 `_`(R-FS-SAFE-01 規則 16、17);`diff2html` 3.8.16(R-DEP-MINOR-01,兩呼叫端維持原輸出);測試工具 `test/tools/linkSandbox.mjs` 辨識懸空之掛載點型 junction.
- **預設行為**: 不變(唯一例外:原因保留裝置名備份名而拒收之呼叫改為成功).
- **下游**: 見 ws1369a 報告〈下游受影響站點〉;未開新 opt 者不受影響.
- **驗證**: 全套 38312 passing／12 pending／0 failing(Windows,2026-12-19);改動行變異全數處置;外審(go-deepseek)之屬實項已處理.
- **裁定**(2026-12-19): `diff2html` 維持原輸出;亂數族 `n=0` 改回空陣列(ws1369b 落實).

### ws1332b(2026-12-18,主控對 ws1332r 需裁示之裁定〔修正輪最末輪〕;接 ws1332r 之工作樹,未提交未發布):

- **已做**: `fsRenameFileSafe`／`Core` 之覆蓋退路改由 `opt.useBackupFallback` 明確開啟(原始布林 `true`;預設不走,行為同 1.9.116);`opt.backupName` 於檔案版只在開啟時使用(R-FS-SAFE-01 規則 7、15);`dtpick` 之 `keys` JSDoc 改為與實作相符(實作未改);`README` Node 版本說明依裁定不改;`\\?\UNC\` 多分隔字元之修正依裁定保留.
- **驗證**: 見 ws1332b 報告(全套測試、改動行變異、「預設改為開啟」之自訂變異).
- **下游**: 未給 `useBackupFallback` 之呼叫端行為不變;需要在目標被開著時覆蓋成功者自行開啟.

### ws1332r(2026-12-18,第 1330、1332、1341、1342、1350 項;接 1.9.116,未提交未發布):

- **已做**: 公開 `setOwnKey`(原內部同名模組,8 檔改用);`fsTreeFolder`／`Core` 之 `opt.useLinkKind`(R-FS-TREE-LINKKIND-01);`fsRenameFileSafe` 覆蓋改名之移開再就位退路(其後 ws1332b 改為 `opt.useBackupFallback` 明確開啟)與 `fsRenameFolderSafe`／`fsRenameFileSafe` 之 `opt.backupName`(R-FS-SAFE-01 規則 7、15;`commitFolder` 改名 `commitReplace`);受保護路徑 `\\.\<磁碟>:` 依內層判定(R-FS-PROTECTED-01);`fsChkFileTarget` 之 `\\?\` 磁碟根誤判(R-FS-TARGET-01 規則 6);`chokidar` 6.0.1(只鎖檔).行為改變見破壞性變更紀錄第 132 項.
- **外審後修正**: `\\?\UNC\` 之後有多個分隔字元之分享根改受保護(既有缺陷);`fsChkFileTarget` 之 `\\?\C:\.`、`\\?\C:\a\..` 視為磁碟根;覆蓋改名退路之目標識別只取一次(檢查後被換入之檔不刪);`isListedLink` 先比對名稱完全相同者;`opt.backupName` 回 Promise 之拒絕標記已處理.
- **驗證**: 見 ws1332r 報告(全套測試、改動行變異、外審);各缺陷與行為改變之新案對改前原始碼皆先紅.
- **未做／待裁示**: `dist/`、`docs/` 為發布產物,由發布流程重產(其內仍有改名前之舊模組名);其他待裁示見 ws1332r 報告〈需裁示〉.

### ws1273(2026-12-16,第 1272 項之收尾〔修正輪最末輪〕;接 ws1272 之工作樹,未提交未發布):

- **已做**: `fsChkFileTarget`／`Core` 依主控裁定收嚴——判不出即拒收(連結跟進之 `stat` 失敗不論錯誤碼、本身或上層取不到狀態);非非空字串之 `name` 取 `'fp'`.指向檔案之 junction 維持拒收.R-FS-TARGET-01 已同步.
- **驗證**: 新案對改前原始碼 10 紅;受影響三檔 627 passing、1 pending;本輪改動行變異 49 項殺 47、等價 2;全套 `npm test` 38183 passing、12 pending、0 failing;未經外審(本輪未列).
- **未做/待辦(待主控)**: 同 ws1272(各使用端之改用).

### ws1272(2026-12-16,排程第 1272 項;接 ws1271 之工作樹,未提交未發布):

- **已做**: ①新增對外函數 `fsChkFileTarget`、`fsChkFileTargetCore`(輸出檔路徑之事前檢查;R-FS-TARGET-01,見 `sgud/rule/rulebook_fstarget.md`);②issue #338: `execProcessKillPid`／`Sync` 之 `taskkill` 錯誤輸出解碼同 `execProcess` 之 `codeCmd: 'auto'`(R-EXEC-WINHIDE-01 規則 2),`_execProcessCodec` 增同步版查字碼頁;③`maskDiagCopy` 與診斷細節之共用連線資源亦為 `[Object]`(R-DIAG-01 規則 29,破壞性變更第 131 項之變更 ③).
- **測試**: 新 `test/fsChkFileTarget.test.mjs`、`test/execProcessKillPidDecode.test.mjs`(子行程 `test/tools/killDecodeRunner.mjs`);`test/maskDiagErrConn.test.mjs` 增診斷細節 3 案;`test/fsDepsFailClosed.test.mjs`、`test/fsInvalidPath.test.mjs` 登錄新函數.
- **驗證**: 全套 `npm test` 38176 passing、12 pending、0 failing(改前 38110／11／0);變異 276 項殺 263、等價 13;解碼案對改前原始碼 12 failing／5 passing;未經外審(本輪未列外審).
- **已知缺口**: 指向檔案之 junction 於 Windows 視為懸空(拒收);符號檔案連結案於無建立權限之機器略過.
- **未做/待辦(待主控)**: 各使用端以 `fsChkFileTarget` 取代自寫之輸出路徑判定(本輪只交對照表,未改任何使用端).

### ws1271(2026-12-16,排程第 1271 項;接 1.9.115,未提交未發布):

- **已做**: R-DIAG-01 規則 28(`getDiagSecrets` 之 `opt.queryValues: 'all'`;網址帳密段含 tab/CR/LF 者原字面與剔除後兩種寫法皆列)、規則 29(`maskDiagErr` 之副本內共用之連線資源為 `[Object]`);破壞性變更第 131 項;語料 203 案.
- **測試**: `test/getDiagSecrets.test.mjs`(三組新案,含帳密段與查詢值之最短長度邊界)、新 `test/maskDiagErrConn.test.mjs`、`test/maskDiagErr.test.mjs`(陣列保型與物件 `length` 一案)、語料 U23、U24、R28;全套 38110 passing、11 pending、0 failing.
- **已知缺口**: 規則 28、29 所列之漏判(不繼承 `http.Agent` 之自訂 agent 之佇列、資料庫等其他連線池、使用端自建之共用快取;`'named'` 下含 tab 之查詢值不取剔除形).
- **未做/待辦(待主控)**: 使用端以 `opt.queryValues` 與原網址取代自寫之查詢值與帳密原字面推導(由主控另排).

### cvjs(2026-12-15,排程第 1238 項,主控執行;基於 1.9.114,隨 1.9.115 發布):

- **已做**: ①新增對外函數 `cvJsStr`、`cvJsKey`(R-CVJS-01;使用者核可新增與名稱);②`isFileName` 拒收孤立代理碼元(R-FS-NAME-01,破壞性變更第 130 項),`sanitizeFileName`(R-NAME-SANITIZE-01 規則 3)與 `chkPath` 之 `segment`／`file` 連動.
- **測試**: 新 `test/cvJsStr.test.mjs`、`test/cvJsKey.test.mjs`;擴充 `test/isFileName.test.mjs`、`test/sanitizeFileName.test.mjs`、`test/chkPath.test.mjs`、`test/getOptReaderEnumPath.test.mjs`(匯入清單增 `chkOrmStr`)、`test/chkOrmStr.test.mjs`(單一出處之守門補認花括號寫法,登錄 `cvJsStr`、`sanitizeFileName` 與先前漏認之 `_safeText`).
- **未做/待辦(待主控)**: 兩個自資料庫結構產生模型檔之下游套件改用本函數(其自寫之跳脫移除).

### ws1215e-r1(2026-12-15,主控任務 20261215000600 之 E 段補正〔最末〕:`callerOpt` 模組注入鍵之裁示、推送掃描之假機密字面;接 ws1215e 之工作樹,未提交未發布):

- **已做**: ①〈十〉1 採 A(主控裁示;R-BIN-ENSURE-01 規則 24 ⑫): `fsEnsureBins`／`fsEnsureBinsBudget` 之 `opt.callerOpt` 內之 `crypto`、`Readable`、`pipeline`、`spawn` 與 `path`、`fs` 同類(皆為 Core 於 `buildCtx` 綁入上下文之 Node 內建模組注入鍵),**一律不讀取、不採用**: `src/_ensureBinsOpt.mjs` 第 28 行 `SKIP` 為九鍵(`pkgRoot`、`floatingManifestUrl`、`callerOpt`、`path`、`fs`、`crypto`、`Readable`、`pipeline`、`spawn`);存取器不執行、無效值不報 `E_ARG`,結果與未給逐項相同;外層 opt(套件端)之注入鍵不變(照採用且優先,直接給在外層之無效值仍 `E_ARG`);`fetch`、`env`、`cacheDir`、`mirror`、`offline` 等使用者設定照舊採用.JSDoc(`fsEnsureBins`、`fsEnsureBinsBudget`、`ensureBinsOpt`)、README〈Next release〉、規則 24 ②④⑪⑫、`rulebook_breaking_111on.md` 第 129 項 ⑤⒟ 已同步.②`test/maskDiagHttpUrl.test.mjs` 第 61～62 行之一個網址夾具(查詢含憑證參數之假值,「鍵名=值」之完整形)改以字串相接組出(單一原始碼列不含完整形;組出之字串逐字相同,斷言不變);主控之推送掃描工具對本庫命中 0(修前 1).③dspec E1 之更正由主控辦(不在本庫).
- **測試**: `test/fsEnsureBinsCallerOpt.test.mjs` 140 → 159 案(四鍵各依形態逐案 19 案〔資料屬性之假替身:`crypto`、`Readable`、`pipeline`;計數存取器;拋錯存取器;不可列舉存取器;無效值;`spawn` 只於解壓時使用而下載流程不走到,無資料屬性之假替身形態〕＋`crypto` 專案 1 案〔假 `crypto` 對任何內容回清單 sha256:給在外層則錯誤內容通過,給在 `callerOpt` 內則仍 `E_HASH_MISMATCH`〕,Proxy 案、`ensureBinsOpt` 單元案、直接給在外層之無效值驗證案、`fsEnsureBinsBudget` 案皆擴為六鍵,`SECURITY` 表移除 `spawn`);修前紅 23 案(168 綠)、修後 191 綠(含 `maskDiagHttpUrl`);全套 38035 passing／11 pending／0 failing(ws1215e 基準 38016／11／0 淨增 19 案＝本檔 140 → 159;pending 名單逐項相同).
- **變異(mutcheck,終版程式)**: 自動 1/1 殺、自訂 7/7 殺(`SKIP` 四鍵各拿掉一次 4/4、四鍵皆拿掉、拿掉 `path`、拿掉 `fs`;每鍵各有該鍵之案轉紅),存活 0.
- **未做/待辦(待主控)**: ①下游 17 個 `ensureBins` 包裝遷移為 `callerOpt` 形與 wsemi 下限升版,同 ws1215e 待辦①(由主控另排);②`test/maskDiagHttpUrl.test.mjs`(未追蹤)既有 49 條 eslint 錯誤(46 條 `brace-style` 可 `--fix`、`no-control-regex` 2 條與 `no-useless-escape` 1 條須人改),非本輪之行,未動(本輪只改第 61～62 行).

### ws1215e(2026-12-15,主控任務 20261215000600 之 E 段〔修正輪最末輪:F5 採 (b)、`ua-parser-js` 2.0.11〕;接 ws1215d 之工作樹,未提交未發布):

- **已做**: ①F5 採 (b)(主控裁示;R-BIN-ENSURE-01 規則 24 ②、⑪): `fsEnsureBins`／`fsEnsureBinsBudget` 之 `opt.callerOpt` 內之 `path`、`fs` 與 `pkgRoot`、`floatingManifestUrl`、`callerOpt` 同類,不讀取、不採用(`src/_ensureBinsOpt.mjs` 之 `SKIP` 增二鍵;存取器不執行,無效值不報錯,結果與未給逐項相同;外層 `opt.fs`／`opt.path` 不變;當時其餘注入鍵〔`crypto`、`spawn` 等〕仍採用,ws1215e-r1 起一併不採,見上節);`callerOpt` 於 1.9.114 才首次發布,故與已發布之行為無差異.②測試專用注入通道: `test/tools/ensureBinsInject.mjs` 之 `runInject(manifest, opt, inject)` 把注入物併入 `ensureBinsOpt` 之 defaults(第 1 引數)再交 `fsEnsureBinsCore`,不經 `callerOpt`、不經公開 API,`src/index.mjs` 不匯出 `ensureBinsOpt`(守門案).③相依升級(R-DEP-MINOR-01): `ua-parser-js` 2.0.10 → 2.0.11(`getUserAgent`;冷卻期於 13:23:56 屆滿後安裝,宣告 `^2.0.11`,鎖檔只變 ua 條目且 `integrity` 與 `npm view` 相同): 584 個 UA 字串 × 兩種輸出與 22 組長字串計時案對 2.0.10 基準 **`differences 0`**(負對照被偵測),`test/getUserAgent.test.mjs`、`test/getUserAgentUmd.test.mjs` 10 案全綠;README〈Next release〉增一條.
- **測試**: `test/fsEnsureBinsCallerOpt.test.mjs` 126 → 140 案(5 種給法〔資料屬性、計數存取器、拋錯存取器、不可列舉存取器、無效值〕與「未給」逐項相同、Proxy 陷阱、假 `fs`／重導 `path` 之行為層、defaults 單元、注入通道 4 案、Budget 1 案);既有 callerOpt 內注入 `fs` 之案已改走通道或外層;全套(升 `ua-parser-js` 後之終版,連跑兩次)38016 passing／11 pending／0 failing(ws1215d 基準 38002／11／0,淨增 14 案＝本檔 126 → 140;pending 名單與基準逐項相同).
- **變異(mutcheck,終版程式)**: 自動 1/1 殺、自訂 5/5 殺(`SKIP` 去 `path`／去 `fs`／兩者皆去／多加 `crypto`／多加 `spawn`;ws1215e 時點之界線,現況見 ws1215e-r1),存活 0.
- **未做/待辦(待主控)**: ①下游 17 個 `ensureBins` 包裝仍為舊形,(b) 須待遷移為 `callerOpt` 形(一行版)才對使用者生效,遷移與 wsemi 下限升版由主控另排;②`callerOpt` 之 `crypto`、`Readable`、`pipeline`、`spawn` 是否與 `path`、`fs` 同類而一併不採(**已於 ws1215e-r1 裁為同類並實作,見上節**);③dspec E1 之「三鍵不取」更正(**由主控更正,見上節;現為九鍵**);④其餘沿 ws1215d 之待辦(F2、F18、`maskStr` 網址帳密跨視窗、dspec 補件).

### ws1215d(2026-12-15,主控任務 20261215000600 之 D 段〔修正輪最末輪:三項相依次版號升級、A+B+C 三段之整輪外審處置、C 段四項裁示之承接〕;接 ws1215c 之工作樹,未提交未發布):

- **已做**: ①相依升級(R-DEP-MINOR-01,一次一個、新舊發布包對拍含負對照、只動 `package.json` 之相依欄位與 `package-lock.json` 之對應條目): `@zumer/snapdom` 3.8.3→3.10.0(`domConvertToPic`,真 Chromium 17 場景逐像素全同)、`diff2html` 3.5.0→3.8.6(`strDiffToHtml`、`domCompareText`,3915 輸入:無 CR 與僅 CRLF 者 HTML 全同,含孤立 CR 者 778 個有差異)、`hucre` 1.3.0→1.4.0(Excel 讀寫,寫出 11 案 0 差異,讀取 55 案有兩類邊角差異:`mm\:ss` 類跳脫冒號之數字格式改判日期、無快取值之布林公式由 `false`／`''` 改 `null`);README〈Next release〉只寫實測過之範圍.②整輪外審兩鏈共 19 條意見(sol 鏈 19 條,額度用盡而止;oc 鏈 0 條),**採 16 條皆先紅後綠**: F1(`maxInput` 截點落在網址 authority 內時於視窗尾未定界者 fail-closed,輸出 `https://***`)、F3(`callerOpt` 外層未給時不採原型值,只讀自有屬性)、F4(`getDiagBriefErr` 之 `errCode` 只取自有屬性,`'error'`、`'text'` 兩格式)、F6(`callerOpt` 之陣列以內部品牌判定,含無原型之真陣列與陣列 Proxy,`E_ARG`)、F7(Node 自己拒絕之參數錯誤〔args／env 含 NUL〕`execCli` 歸 `failReason:'params'` 且不帶 `errorCode`,`settle` 事件之 `reason` 仍為 `'error'`)、F8(`execProcess` 逾時殺樹後 3 秒強制定案,孫行程握管線時不再永遠 pending)、F9(`execCli` 之 3 秒後備計時器於各定案路徑清除)、F10(`getDiagBriefErrNodeLoad` 測試簡化:釘「已定名單不含 `ERR_REQUIRE_ESM`」與 `require(esm)` 為開之前提)、F11(兩新選項入口只收一般物件)、F12(`maxInput`／`maxLen` 收十進位精確整數字串)、F13(`scope:'message'` 於單行化後以正規化前之框架起點換算)、F14／F15／F17／F19(文件)、F16(`killAbsPathRunner` 之逾時倒數閘在受害者就緒之後).③C 段四項裁示之承接見 ws1215d 報告〈三〉.
- **測試**: 改或增 `test/execCliFailReason.test.mjs`(+2,並兩案改釘 `'params'`)、`test/execCli.test.mjs`(既有案增 `failReason`／`errorCode` 分流兩端斷言)、`test/execKillAbsPath.test.mjs`(+2)、`test/execProcess.test.mjs`(+2,F8 案另增 2999／3000 毫秒邊界與管線 `destroyed` 斷言)、`test/fsEnsureBinsCallerOpt.test.mjs`(+2,另表驅動案增特殊原型陣列與陣列 Proxy 格)、`test/getDiagBriefErrError.test.mjs`(+1)、`test/getDiagBriefErrNodeLoad.test.mjs`(+2／−1)、`test/maskDiagHttpUrl.test.mjs`(+1)、`test/maskDiagTextLine.test.mjs`(+7,另改兩案之無效值清單)、`test/getDiagSecrets.test.mjs`(複製清單改依 `import` 閉包,新增匯入不再使「另一份已載入之副本」案紅)、`test/tools/killAbsPathRunner.mjs`(`gateTimeout`)、`test/tools/execSignalRunner.mjs`(新增 `errorAfterTimeout` 案);全套 38002 passing／11 pending／0 failing(對 ws1215c 之 37973／11／0 淨增 29 案,pending 名單逐項相同).
- **變異(mutcheck)**: 對外審後改動之 `src` 行跑 4 組共 175 個變異,首輪殺 149、存活 26;存活者之處置:補案後重跑殺 18(`execCli`／`execProcess` 之 3 秒後備計時器之 `error` 事件路徑、`unref`、`destroy`、2999／3000 毫秒邊界,`failReason` 與 `errorCode` 分流兩端,`maskLine` 之 `fAt` 邊界〔未開 `oneline`、框架在 index 0、框架前空白、末字緊鄰框架〕,開放網址起點恰等於輸出上限),其餘 8 個皆等價(`isArrBrand` 之不可達 `catch` 2 個;`fAt` 6 個:`i === 0` 時 `raw[-1]` 為 `undefined`、`-1` 與 `undefined` 與 `-2` 對 `addPatterns` 同義、`slice(undefined, i)`、`pats.length` 為 0 時 `addPatterns` 早退),皆有可重跑之鏡像差分與覆蓋孿生證據(見報告),0 個未處置.
- **未做/待辦(待主控)**: ①`ua-parser-js` 2.0.10→2.0.11 受 `min-release-age=7` 冷卻期限制(2026-12-15 13:23 後才取得得到)未升,對拍腳本與 2.0.10 基準已備(**ws1215e 已於冷卻期屆滿後升級,對拍 0 差異,見上節**);②F5(`callerOpt` 之 `path`／`fs` 注入鍵,規則 24 ④ 與 ② 並存之政策問題;**ws1215e 已採 (b) 並實作,見上節**);③F2(`maxLen` 可切斷遮罩標記:B 段裁示②之既定行為,維持);④F18(`execCliSession` 之 stop 寬限與整體逾時重複樹殺,既有路徑,另輪);⑤`maskStr`(三鍵皆未給之預設路徑)之網址帳密跨視窗缺口未探測;⑥下游遷移(17 站 `ensureBins` 改一行、w-process-status、w-web-sso／perm／api、w-syslog)由主控另排;⑦dspec 補 `callerOpt` 外層優先與原型值不採、`failReason:'params'` 之 Node 自身拒絕、`execProcess` 逾時後 3 秒定案、K7／V4 之新選項入口.

### ws1215c(2026-12-15,排程第 1188 項①、第 1081 項⑪、第 1053 項、第 1122 項③及 B 段更正,主控派工之 C 段〔執行檔取得之使用端 opt、清單錯誤碼、B 段更正、文件〕;接 ws1215b 之工作樹,中間輪,未提交未發布):

- **已做**: ①`fsEnsureBins`／`fsEnsureBinsBudget` 增 `opt.callerOpt`(R-BIN-ENSURE-01 規則 24;單一擁有者 `src/_ensureBinsOpt.mjs`,兩對外入口各一行呼叫,Core 於 `buildCtx` 辨識標記錯誤並改拋固定之 `E_ARG` `invalid opt: must be a readable object`;外層優先、`pkgRoot`／`floatingManifestUrl`／`callerOpt` 不採用、不可列舉自有屬性亦讀);②`opt.names` 與採用之主幹清單(或其鏡像副本)不符而名稱在基準清單內者改 `E_MANIFEST`(規則 25,破壞性變更第 128 項);③`dig` 改以 `decimal.js` 展開(`new Decimal(round(v, idig)).toFixed(idig)`,第 128 項;有效數字 < 16 位之文字逐位同前,`digExp`、`cfinancial` 連動,`cfilesize` 僅 ≥ 約 1.1e26 位元組之 `tb` 受影響);④B 段三更正(`maskDiagText` 之 `maxInput` > 2000000 視為未給、`oneline` 略過純空白之已知秘密、`NODE` 碼集增 8 碼;規則 26、27,`ERR_REQUIRE_ESM` 因 Node 24 不產生未列);⑤`date2dayTZ` 之 `'UTC'` 快速路徑(三次量測:`Date` 輸入快 2.3~6.0 倍、數值輸入快 1.6~1.7 倍,依機器負載而異);⑥第 1053 項 JSDoc 5 處(寫檔族 `ENOTDIR`、`isearr`、`execCli` 取代 `spawnSync` 須明給三項、`maskDiagText` 只遮憑證〔B 段已寫,核對屬實〕、`fsGetFilesInFolder`);⑦第 1122 項③:R12 實測不失敗(注入 6 秒同步停住,130 案全綠),只留證據、測試不改.
- **測試**: 新 `test/fsEnsureBinsCallerOpt.test.mjs`(114 案)、`test/fsEnsureBinsNamesTrunk.test.mjs`、`test/digDecimal.test.mjs`、`test/getDiagBriefErrNodeLoad.test.mjs`;改 `test/date2dayTZ.test.mjs`、`test/maskDiagTextLine.test.mjs`(釘 `maxInput` 界線與純空白秘密)、`test/fsEnsureBinsTrunk.test.mjs`(`E_ARG` 改釘 `E_MANIFEST`;另增一案釘重取後第二次 `ensureAll` 再通知 `manifest` 事件)、`test/getDiagBriefErr.test.mjs`(`ERR_DLOPEN_FAILED` 之 `native` 清單);全套 37973 passing／11 pending／0 failing(B 段基準 37809／11／0,pending 名單逐項相同,淨增 164 案).
- **變異(mutcheck)**: 本段改動行共 4 組:①fsEnsureBins 家族(`_ensureBinsOpt`、兩對外入口、Core 之標記辨識、`names` 判定與 `E_MANIFEST` 呼叫處)149 個,首輪殺 139、存活 10,處置後:補案 2(M100 於 `test/fsEnsureBinsCallerOpt.test.mjs` 增「Budget 不給 env 即讀 process.env」案,M118 於 `test/fsEnsureBinsTrunk.test.mjs` 增「重取後第二次 `ensureAll` 再通知 `manifest` 事件」案,重跑皆被殺)、等價 8(M004 標記訊息不外洩、M013／M014 `defineProperty` 於既有屬性沿用旗標、M054／M055／M058 `getOwnPropertyDescriptor` 描述子恆完整、M079／M080 旗標經 `mergeInject` 展開後消失;證據腳本可重跑);②`dig`、`date2dayTZ` 15 個,殺 13,存活 2 皆等價(M005 `withMs` 只判真假、M006 `slice(undefined, …)`);③B 段更正 23 個,全殺(1 個為模組載入即拋之 crash-only);④還原式變異 7 個(把本段 7 項各改回修前寫法),全殺,即「改回修前即轉紅」之證據.存活之處置與可重跑證據見 ws1215c 報告之〈八、全套測試與變異〉.
- **未做/待辦(待主控)**: 17 個下游 `src/ensureBins.mjs` 改一行與 wsemi 下限升版(w-scan-vulnerability 1 條斷言須改,見 ws1215c 報告 17 站表)由主控另排;dspec 補 `callerOpt` 與 `E_MANIFEST`(`names`)兩處;`toInstantMs` 對數值輸入「拋出再攔住」例外之效能(列回饋,未改);`fsGetFilesInFolder` 之檔案符號連結列舉僅假 fs 證據(本機建立符號連結須權限).

### ws1215b(2026-12-15,排程第 1169 項①、第 1161 項③、第 1184 項①③,主控派工之 B 段〔診斷輸出與遮罩〕;接 ws1215a 之工作樹,中間輪,未提交未發布):

- **已做**: ①新增對外函數 `maskDiagHttpUrl(u, opt)`(`src/maskDiagHttpUrl.mjs`,R-DIAG-01 規則 25): http/https 只留 origin(去 userinfo、路徑、查詢、片段),`opt.keepPath===true` 加 pathname;其他協定只留協定名;無法解析之非空字串為 `'(invalid-url)'`;`''`/`undefined`/`null` 為 `''`;其他非字串為 `'(typeof)'`;陣列逐元素(有界遞迴);永不拋錯;`opt` 只讀自有資料屬性;`keepPath:true` 時與使用端四份私有版逐位相同(四版之差異與留待主控裁示之處見規則 25).②`maskDiagText` 增 `opt.maxInput`(預設 20000;超過 2000000 者 ws1215c 改為視為未給、用預設,不再夾取)、`opt.oneline`、`opt.maxLen`(規則 26;三鍵皆未給時走原 `maskStr`,輸出與修前逐位相同;順序 maxInput → 收合空白 → 控制字元 → 遮罩 → trim → maxLen;含空白之祕密亦須遮;與 `fmtState` 之逐項對照與下游逐站判斷見規則 26);核心在 `src/_diagKit.mjs` 之 `maskLine`／`readLineOpt`／`normLine`.③`getDiagBriefErr` 增 `opt.format:'error'`(規則 27): 回新建 `Error`,訊息 `operation failed (code X)`(僅碼可顯示時帶自有 `code`),否則 `operation failed`;詞彙單一出處 `src/_opFailed.mjs`(`src/_fsErrMsg.mjs` 改委派,訊息不變);w-canvas `errCause`、w-backup `toFixedErr` 之站點核對(唯讀)見規則 27.④README〈Next release〉三項.
- **測試**: 新 `test/maskDiagHttpUrl.test.mjs`(31 案: 表驅動 + 凍結預言機差分 + 隨機組合 20000 + 敵意輸入)、新 `test/maskDiagTextLine.test.mjs`(31 案,含截點後視窗之精確大小、不縮短、縮至 0、代理對於視窗末端、清單快取逐出之案)、新 `test/getDiagBriefErrError.test.mjs`(10 案,含 `Object.prototype`／`Error.prototype` 之 `code` 污染案),改 `test/getDiagSecrets.test.mjs`(複製清單增 `_strCp`);修前紅以鏡像根驗(載入失敗型與斷言紅型各一次);全套 37809 passing、11 pending、0 failing(ws1215a 基準 37737／11／0,增 72 案＝31＋31＋10,pending 名單同).`maskDiagText` 未給三鍵之路徑以 52,920 案對修前版差分 0 差異(差分工具另以 6 個植入變異與負對照驗過).
- **變異(mutcheck)**: 第 1 輪 354 個變異(5 檔: `_diagKit`、`maskDiagText`、`getDiagBriefErr`、`_opFailed`、`maskDiagHttpUrl`),擊殺 309、存活 45: 10 項等價(讀數與路由與快取鍵之無效值/預設值/型別分岔,以原版對變異版之逐位差分 0 差異並附負對照),其餘為缺口——清單快取逐出案、視窗邏輯改為單步延伸並補精確視窗案、冗餘 `try/catch` 移除(`toErr`、`maskDiagHttpUrl` 外層)、`opFailedErr` 改 `defineProperty` 並補原型污染案.第 2 輪於改動區重跑 131 個(含 `_fsErrMsg`),擊殺 126、存活 5: `M062`(縮短下限 0 改 1)與 `M046`(`&&` 改 `||`; 實測 `cutAt` 於視窗末端遇代理對少取 1 碼元,使不單行化路徑亦得「截點後字數不足」,變異令 `maskLine` 拋錯回 `***`)補案後以 `--rerun` 皆殺; `M048`／`M051`／`M060`(視窗已含全文、視窗恰等於需要、縮短量恰為零)等價,附 2762 案差分(逐位相同,含 5 項負對照被判不同)之可重跑腳本於本輪報告.
- **未做/待辦(待主控裁示)**: 四版 maskUrl 之分歧(包裝字串、已撤銷 Proxy,新函數取目前行為);巢狀陣列(派工表寫不遞迴而四版皆遞迴,新函數有界遞迴);`maxInput` 大於 2000000 之處置與 `getDiagBriefErr` 之 `NODE` 碼集增碼(主控已裁,**已於 ws1215c 實作**,見上節);w-syslog `cutText` 是否改用 `maxLen`;下游遷移(w-process-status 直接用 `maskDiagText` 三鍵、w-web-sso／w-web-perm／w-web-api 改用 `maskDiagHttpUrl(u, { keepPath: true })`、w-web-task 已凍結不改)由主控另排.

### ws1215a(2026-12-15,排程第 1186、1176、1161 項,主控任務 20261215000600 之 A 段〔外部程序函數〕;接 ws1081 之工作樹,中段輪,未提交未發布):

- **已做**: ①`taskkill` 與 `execCliCore` 之 `cmd.exe` 退路改為 `<SystemRoot>\System32\…` 絕對路徑(R-EXEC-ABSPATH-01);②`execCli` 新選項 `opt.failOnTruncated`;③`execCli` 之 `ok: false` 結果加 `failReason`／`errorCode`(R-EXEC-REASON-01);④13 個外部程序入口之 `opt` 只讀自有屬性、每鍵一次(R-EXEC-OWNOPT-01,`getOptReader` 之 `keys` 預讀使 `opt.debug` 晚於業務鍵);⑤`cache` JSDoc 與 1 案.規則在 `sgud/rule/rulebook_execopt.md`;現況、測試與主控 2026-12-15 對六點之裁示(全採 A: `getTrace` 全庫統一〔各站點改用入口已讀得之 `onTrace`〕、`execCliJsonFile` 先補 `failReason`、`chcp` 改絕對路徑皆另輪處理;`buildSpawnArgs` 之固定訊息定案;`failOnTruncated` 之使用端由主控通知評估;mutcheck 抽樣不補跑)見 `sgud/state/state_外部程序與檔案_第2輪.md` 首節.全套 37737 passing、11 pending、0 failing(HEAD 基準 37536／11／0);mutcheck 實跑 133(3 組為抽樣),擊殺 114,存活 19 皆已處置(補案 18、等價 1).

### ws1081(2026-12-13,排程第 1081 項 ①②③④⑦⑧⑩⑪⑫⑬;接 ws1043c 之工作樹,未提交未發布):

- **已做**: ①`getOptReader` 未給 `defDesc` 之警告結尾改為 `…, using the default`(給了 `defDesc` 者不變);②`iseint` 之 `opt.use` 增 `'listenPort'`(0～65535,`'port'` 維持 1～65535,`src/_numRange.mjs`);③開發依賴 `playwright-core` 釘 1.65.2;④`rd(key, def, check, …)`、`rd.strict(…)` 之 `check` 非函數於呼叫當下同步拋 `invalid check: must be a function`(破壞性變更第 126 項,`rulebook_breaking_111on.md`);⑦`rd.enum`、`rd.strictEnum`(R-OPT-READER-01 規則 15～17);⑧新增對外函數 `fsGetEntryKind`、`fsGetEntryKindCore`(R-FS-ENTRYKIND-01,`rulebook_fsentry.md`;單一實作 `src/_fsSafe.mjs` 之 `kindOne` 第三參數 `st` 三態,刪除流程維持 fail-closed 歸 `'link'`);⑫`rd.strictPath(key, def, spec)`(R-OPT-READER-01 規則 18;與 `chkPath` 共用單一判定 `src/_chkPathMsg.mjs`,R-CHKPATH-01);⑩⑪⑬`dig`、`isnum`、`ispint`、`isp0int`、`isint`、`getFileNameExt` 只改 JSDoc(行為不變).`isProtectedPath`／`isProtectedFilePath` 自 `src/_fsLink.mjs` 搬至無相依之 `src/_fsProtected.mjs`(避免 `getOptReader → _chkPathMsg → _fsLink → … → getOptReader` 之循環匯入;R-OPT-READER-01 規則 18 之匯入閉包守門).
- **測試**: `test/getOptReader.test.mjs`(增 R15～R18 與 ④ 之拋錯案)、新 `test/getOptReaderEnumPath.test.mjs`(`rd.enum`／`rd.strictEnum`／`rd.strictPath` 表驅動、單一實作與匯入閉包守門)、新 `test/fsGetEntryKind.test.mjs`(規格表逐列、Windows 路徑形態、第二道核對出錯分流)、`test/iseint.test.mjs`、`test/_numRange.test.mjs`、`test/chkValue.test.mjs`、`test/fsDepsFailClosed.test.mjs`(`fs*Core` 40 檔、71 對)、`test/fsInvalidPath.test.mjs`、`test/fsSafeSharedRule.test.mjs`(R-FS-PROTECTED-01 站點改釘 `_fsProtected.mjs`).外審修正與 mutcheck 補案後之全套 37536 passing、11 pending、0 failing(2026-12-13;HEAD 基準 37394／11／0,pending 名單逐一相同,新增 142 案);外審修正之測試(species、超長 bigint、`lstatSync` 回 `null`、`realpathSync` 回非字串)於外審時之程式狀態為 4 案紅、557 案綠;`test/getOptReaderEnumPath.test.mjs` 68 案、`test/fsGetEntryKind.test.mjs` 39 案;HEAD 鏡像之修前紅、mutcheck、外審評分見 ws1081 報告.
- **變異(mutcheck,2026-12-13)**: 436 個變異候選分四組(`getOptReader`／`_chkPathMsg`／`chkPath` 275、`_numRange`／`iseint` 15、`fsGetEntryKind*`／`_fsLink`／`_fsSafe` 83、`_fsProtected` 63;`dig`／`isnum` 等只改 JSDoc、`index.mjs` 為產生檔,不變異),擊殺 419(含補案 2: `rd.enum` 自動說明之非最後一個元素之邊界、`rd.strictEnum` 空字串鍵之訊息)、存活 17 皆為等價並附可重跑之證據(原版與變異版逐位比對腳本含負對照;腳本與各組 `survivors.md` 之處置欄隨本輪修正報告交付主控).`chkPath` 之三個旗標之預設值描述另補一案(`test/chkPath.test.mjs`).
- **外審修正(2026-12-13,B 類 sol 21 條、C 類 deepseek 7 條,四條重疊〔C1＝B20、C2＝B6、C3＝B2、C4＝B9〕,合併後 24 條:採納 14 條、部分採納 4 條〔B4、B5、B7、B16: 只補文件與測試,不改碼〕、不採納 6 條〔B3、B8、B10、B13、B19、C5〕)**: `rd.enum` 清單快照改以索引複製(不經 `slice`,免 `Symbol.species` 令合法清單被拒)、超長 `bigint` 元素截為 32 字元加 `...`(使第 1 個元素恆能呈現);`isRedirectDir` 對注入 `realpathSync` 回非字串者視為核對出錯(記 `st`)、`statOrNull` 對注入 `lstatSync` 回 `null` 者拋錯(不當成不存在);`dig` JSDoc 改指 `idig` 且精度門檻改「約 15 位」;README 與規則帳本補 `fsGetEntryKind` 與 `fsExists` 一致性之例外(具名管道、無 code 之注入錯誤)、警告結尾涵蓋 `rd`、`rd.int`、`rd.num`;測試補強:匯入閉包守門之匯入解析(含雙引號、`export … from`、多行、裸匯入)與自測、`index.mjs` 匯出、公開版無效路徑不取狀態、真 fs 之根路徑形態、`kindOne` 呼叫站點守門(含括號引數)、`fs*Core` 列名與函數名一致、掛載點連結案於取不到磁碟區時略過.
- **未做/待辦**: 排程第 1081 項之 ⑤⑥⑨(新增公開函數,待使用者裁示)不在本輪;下游自有套件之連動(①警告字樣之釘斷言、②以 `{ use: 'safe', min: 0, max: 65535 }` 表監聽埠之站點改 `'listenPort'`、`rd.strictPath` 之改用站點)由主控另排,清單見報告;主控之跨套件規格 `輸入參數之檢測機制.md` 之 `use:'port'` 一段待主控改;`rd.strictPath` 使 `getOptReader`、`getEnvValue`、`pmKeyMutex`、`fsIsFolder`、`fsDeleteFileSafe`、`chkPath` 之 UMD 產物增大(`getOptReader` 9733 → 18523 位元組,主因 `isFileName` 取 lodash-es `get`;`isFileName` 改原生讀 opt 可再省約 5KB,已列回饋).**已知限制與候選(外審提出而未改,皆見 `sgud/feedback/feedback.md`)**: ①`getOptReader` 單鍵讀取快取於 getter 重入時讀兩次(修前即如此);②`isRedirectDir` 對延伸前綴之根(`\\?\C:\`、`\\?\UNC\伺服器\分享`)無從解析上層,`fsIsFolder` 為 `false`、`fsGetEntryKind` 為 `{ error }`(同 HEAD,R-FS-REALDIR-01 規則 2);③`fsGetEntryKind` 於 POSIX 對帶尾端分隔字元之連結路徑跟進連結(OS 語意,與 `fsIsFolder` 一致,JSDoc 載明);④`test/fsSafeSharedRule.test.mjs` 之 `countCalls` 不計區域別名之呼叫;⑤`rd.enum` 之清單元素預期為原始值,物件元素僅同一參照相等(規則 15,不強制拒收);⑥`isRedirectDir` 遇 `realpathSync` 為會拋錯之 getter 時仍為 fail-closed(視為連結),未另設專案(修前即如此,外審 B8 不改);⑦`rd.strictPath` 對所讀之值不警告,但 `spec` 之 `debug`／`funLog` 為 `chkPath` 之設定,`spec` 之鍵非預期時由 `chkPath` 輸出警告(tag 為 `wsemi chkPath`),與排程「不警告」之字面有別(規則 18 與 JSDoc 已載明;外審 B10 不改,已列待裁示);⑧`fsGetEntryKind` 之差分測試以同一 fs 自比,不獨立驗證 `fsIsFolderCore` 等之正確性(外審 C5 不改,該三函數另有各自之測試).

### ws1043c(2026-12-10,排程第 1043 項批 2;接 ws1043b 之工作樹,未提交未發布):

- **已做**: ①批 2 之 16 站(`fsCopyFolderSafe`、`fsCopyFileSafe`、`fsDeleteFileSafe`、`fsDeleteFolderSafe`、`fsRenameFileSafe`、`fsRenameFolderSafe`、`fsWriteTextAtomic`、`fsWriteBufferAtomic` 各含 Core)之診斷出口(R-FS-DIAG-01 批 2,`sgud/rule/rulebook_fsdiag.md`): 淨化點在 `src/_fsSafe.mjs`(`resultErrorOf`、`deleteSafe` 之 catch、`addLeftover`)與 `src/_fsWriteAtomic.mjs`;label 依對外函數名;`detail` 為 `{ step, err }`(`fsCopyFolderSafe` 之 copy 步另帶 `rel`);`leftovers` 每項各一則;`opt.funLog`、`opt.logDetail` 經 `readCoreOpt` 之同一 `getOptReader` 讀一次(`fsDiagCtxRd`),診斷不需 `opt.debug`;`fsCopyFolderSafeCore` 之複製改經內部之拋原錯誤入口 `copyFolderSyncRaw`(破壞性變更第 125 項).②`fsCreateFolder(Core)` 之 funLog 與 debug 改為入口之同一次讀取.③`getDiag` 之 console 至多呼叫一次(B07).④`_pmMarkHandled` 對 `constructor` getter 拋錯之原生 Promise 之退路(B06).⑤README〈Next release〉批 2、B07、B06 各 1 項,並更新批 1 項與 Safe／原子寫入之讀 opt 順序.⑥外審 B(15 條)、C(4 條,皆與 B 重疊)之修正: 出口於結果物件定稿後才送(延後佇列 `fsDiagFlush`,出口改動注入之 fs 不改變同次之結果);`fsCopyFolderSafeCore` 複製前重判相依;內層淨化點之原錯誤改由 `src/_fsErrMsg.mjs` 之 `fsErrOrig`(`fsErrSan` 登記;含雜湊驗證之讀檔失敗);`fsCopyFolderCore` 非字串目錄項之 rel 為所在資料夾;`fsCreateFolderCore` 只判定一次 opt;`_pmMarkHandled` 對自有 `constructor` 不可設定而可寫者只暫改其值;文件補 leftovers 只對淨化之錯誤、noDetail、出口時點、讀取順序、回傳值之例外(F01)、同步 Promise hook 之限制(F08).
- **測試**: `test/fsDiagOut.test.mjs`(批 2 表驅動 T12 擴充〔占用列標 `winOnly`、`codes` 為獨立預期〕、T10 之 opt 讀取次數與逐字預期、站點盤點之精確數、外審 B 補案、規則 7 之 16 站讀取順序、F02 之 path 再核對〔mutcheck M096 補案〕)、`test/getDiag.test.mjs`(B06、B07、F09 之先紅後綠;語料 200 案,增 O27)、改寫 `test/fsSafeSharedRule.test.mjs`(原 312-333)、`test/fsDeleteFileSafe.test.mjs`、`test/fsDeleteFolderSafe.test.mjs`.全套、修前紅、mutcheck、外審之數字見 ws1043c 報告.
- **未做/待辦**: 字串 reject、同步拋出、`cause` 通道之診斷(審計 S4);自有套件下游以 `opt.funLog` 只收警告者之盤查;診斷細節之 `path`、`dest` 改整欄遮罩(待裁示);`_pmMarkHandled` 之殘餘限制(自有 `constructor` 不可設定且不可寫、不可擴充、無 `util.types.isPromise` 之環境、同步之 Promise hook).

### ws1043b(2026-12-09～10,排程第 1043 項批 1;接 ft1209c 之工作樹,未提交未發布):

- **已做**: ①結果物件型 fs 函數之診斷出口(R-FS-DIAG-01,`sgud/rule/rulebook_fsdiag.md`): 批 1 之 Core 12、包裝 12 與 `fsReadJson` 之讀檔失敗,於淨化原生錯誤之同一處經 `src/_fsDiag.mjs` 之 `toResultErrorDiag` 交 `opt.funLog(label, safe, detail)` 或 `opt.logDetail` 之 console.log;預設靜默、回傳值逐字不變;`fsCopyFolder(Core)` 之 detail 為 `{ rel, err }`(走訪改為 `walkSync` 帶 rel);原只收 `fs` 之包裝 7 個新增末參數 `opt`.②建立資料夾之回傳檢查(R-FS-MKDIR-CHK-01): 9 檔 12 處丟棄 `fsCreateFolderCore` 回傳者改經 `createFolderRaw`(拋原錯誤),另 `fsDownloadFileCore`、`fsMergeFilesCore` 同改;碼改為建立資料夾之真因(破壞性變更第 124 項);建立失敗時修前其後之固定訊息判定仍優先(`fsMergeFilesCore`、`fsCopyFolderCore` 同步走訪);`fsCleanFolderCore` 維持修前之 `fsCreateFolderCore` 呼叫.③README〈Next release〉2 項.④外審 B(13 條)、C(5 條)之修正(2026-12-10):先組回傳值再出診斷、`ORIG` 取內層原錯誤、`fsDiagSnapInto`、Core 只判定一次 opt、`at.rel` 先設、站點盤點逐檔釘住、掃描器越過包裝;未改而列已知限制者見 R-FS-DIAG-01〈已知限制〉④～⑥.
- **測試**: 新 `test/fsDiagOut.test.mjs`(T1～T9、T11、T12 批 1 表驅動 31 列、外審修正 B1～B6/C1/C3、mutcheck 補案 C3b 與非字串目錄項之 rel、站點全集之 AST 盤點〔逐檔呼叫數〕)、`test/fsMkdirChk.test.mjs`(掃描器自測 21 案、允許清單逐檔計數、`createFolderRaw` 6 案、經 Core 之相依缺漏 1 案、各站接線 11 列)、`test/tools/fsMkdirChkScan.mjs`;改 `test/fsMsgNoValue.test.mjs`、`test/fsDownloadFile.test.mjs` DL06、`test/fsCopyFolder.test.mjs` CD02 與新 CD02P(夾具在 `test/tools/fsFailRunner.mjs`)及目標根於寫檔前被換成連結之案(兩模式).修前紅、全套、mutcheck(抽樣 150:存活 14、逾時 1 皆已補案或重跑判殺;12 站逐站吞錯變異 12/12)、外審之數字見 ws1043b 報告.
- **未做/待辦**: `fsSrlog` 之紀錄資料夾建立失敗(刻意不改,R-FS-MKDIR-CHK-01);自有套件下游依賴舊碼(`ENOENT`)之盤查;其餘見上節 ws1043c(批 2、`getDiag` 共用出口之兩項與 `fsCreateFolder(Core)` 之同一次讀取已於 ws1043c 做).

### ft1209c(2026-12-09,排程第 1030 項續、第 1038 項 C1、第 1024 項 D2;接 ft1209、ft1209b 之工作樹,三輪同一次發布;未提交未發布):

- **已做**: ①新增對外函數 `isArrOrTypedArr`(陣列依 `isarr`,TypedArray 依內部槽 `_slotKind.typedArrayName`);②`execCliJsonFile` 讀結果檔移除檔首恰一個 U+FEFF;③`_numOpt` 之 `console.warn` 回傳值標記已處理;④`_diagKit` 對查得 `constructor` 資料值 `undefined` 之原生 Promise 標記(R-DIAG-01,語料 R27);⑤`evEmit` 本體移至 `src/_evEmitCore.mjs`(行為不變);⑥供低層級套件之打包產物: `wsemip` 增匯出 `getOptReader`、`isPlainObj`,新增 `toolparfor/dist/wpf_evEmit.umd.js`,四個產物同批重建(R-BUNDLE-LOWER-01,`rulebook_umd.md`);⑦路徑函數 JSDoc 註明 `/` 與 `\` 皆為分隔字元.破壞性變更第 123 項,README〈Next release〉6 項.
- **測試**: 新 `test/isArrOrTypedArr.test.mjs`、`test/evEmitUmd.test.mjs`;`test/execCliJsonFile.test.mjs`、`test/optValHardening.test.mjs` 增案;語料 199 案(ws1043c 起 200 案);只跑受影響之測試檔,全套由主控跑(數字見 ft1209c 報告).
- **未做/待辦**: `wpf_evEmit` 與新 `wsemip` 換入 w-package-tools(主控於發布後處理);判斷「陣列或 TypedArray」之下游站點改用 `isArrOrTypedArr` 由各套件改.

### ft1209b(2026-12-09,排程第 1030 項續、第 1037 項;接 ft1209 之工作樹,兩輪同一次發布;未提交未發布):

- **已做**: ①`maskDiagErr` 之原型存取器 `code`／`cause`／`errors` 納入須遮罩之判定(R-DIAG-01,`rulebook_diag_ext.md`);原型存取器(含 `name`、`message`)回傳或拋出已拒絕之原生 Promise 者取值時即標記已處理;②`getDiag` 之 console 出口回傳值標記已處理(R-DIAG-01 規則 8,`rulebook_diag.md`);③`getOptReader` 新增 `rd.strictNum`(R-OPT-READER-01 規則 14);④`fsReadJson` 移除檔首恰一個 U+FEFF 後解析.破壞性變更第 122 項,README〈Next release〉4 項.
- **測試**: `test/maskDiagErrProtoAcc.test.mjs`、`test/getDiag.test.mjs`〈getDiag console出口之回傳值〉、`test/getOptReader.test.mjs`〈R14 rd.strictNum〉、`test/fsReadJson.test.mjs`(BOM);診斷共用語料增 R25、R26、O26(`src/_diagCases.mjs`,計 198 案);受影響之 248 個測試檔 16447 passing、8 pending、0 failing(2026-12-09);全套由主控跑.
- **已知限制**(載於 JSDoc,不改): `maskDiagErr` 之 getter 若改動原物件或已檢查之值者不重新檢查;置於 `Map`、`Set` 或下層一般物件內之錯誤,其副本不定義原型存取器之值(仍列入判定);`getDiag` 之 console 回傳值其 `species` 為使用端建構子者不保證.
- **未做/待辦**: 下游改用 `rd.strictNum` 之站點由各套件改.(`execCliJsonFile` 讀結果檔之 BOM、`_numOpt` 之 `warnOnce` 回傳值、`_diagKit` 之 `speciesSafe` 三項已由 ft1209c 處置,見上節.)

### ft1209(2026-12-09,排程第 1030 項;基於 1.9.110,未提交未發布):

- **已做**: ①`fsTask` 之 `change` 無監聽器時不上鎖、下一輪再判(`onTrace` 之 `skip` `reason: 'no listener'`;`fsTaskCp` 實測無同形缺陷,不改);②`evEmit` JSDoc 補回覆型二邊界(行為不改)(R-EVEM-RAW-01;詳 `state_事件派發.md`).破壞性變更第 121 項.
- **測試**: `test/fsTask.test.mjs` 新 5 案、`test/evEmitDispatch.test.mjs` 契約6、7;只跑受影響之測試檔,全套由主控跑(數字見 ft1209 報告).
- **未做/待辦**: 無(`maskDiagErr` 之原型存取器判定、`getDiag` console 出口之回傳值已由 ft1209b 處置,見上節).

### ws1209(2026-12-09,排程第 1024 項第 0 批、第 1025 項;基於 1.9.109,未提交未發布):

- **已做**: ①`evEmit` 對 eventemitter3 形狀之事件物件逐一呼叫監聽器,新增 `opt.funError`(`src/_evDispatch.mjs`);`fsEvem` 本地派發隨之;`domDragPointer` 接手路徑之 `free` 改經 `evEmit`(R-EVEM-RAW-01;詳 `state_事件派發.md`);②新增對外函數 `isCallbackFun`、`isAbortSignal`(內部槽判定在 `src/_slotKind.mjs`).破壞性變更第 120 項.
- **測試**: 新 `test/evEmitDispatch.test.mjs`、`evEmitParity.test.mjs`、`isCallbackFun.test.mjs`、`isAbortSignal.test.mjs`、`isAbortSignalBrowser.test.mjs`;`evEmit`、`evEmitDelay`、`fsEvem`、`domDragPointer` 之案增改;`test/tools/browserKit.mjs` 之 import map 加 `eventemitter3`.受影響測試檔 7395 passing、0 failing;修前紅、mutcheck 與外審見 ws1209 報告.只跑受影響之測試檔,全套由主控跑.
- **已知缺口**: Node 之 AbortSignal 以自有 Symbol 屬性判定,Proxy 包裝之真 signal 為 `true`、把其自有屬性複製到自訂原型者亦可能為 `true`(見 `isAbortSignal` JSDoc).
- **未做/待辦**: 使用端站點之連動(清單見 ws1209 報告〈下游〉);`fsTask` 之 `change` 無監聽器時鎖不解已由 ft1209 處置.

### ws1208(2026-12-08,排程第 1014、1012、1013、1009、1010 項;基於 1.9.108,未提交未發布):

- **已做**: ①`maskDiagErr` 之遮罩副本以自有資料屬性帶原型存取器之 `code`、`cause`、`errors`(R-DIAG-01,`rulebook_diag_ext.md`);②`isPathInside` 對缺分享名之 `\\?\UNC\伺服器` 原樣視為不同之根,判準與 `fsRealPathCore` 共用 `_fsLink.reNsUnc`;`_fsLink.rePipe` 涵蓋遠端具名管道(R-FS-ENTRY-01 規則 3、R-FS-INSIDE-01);③`getCsvStrFromData` 非字串格含分隔字元者照字串格寫法(R-CSV-QUOTE-01);④`interp1` 重複 x 回錯誤、欄位只讀自有屬性(R-INTERP-XY-01);⑤`fs*Core` 讀相依經 `src/_fsDepsOpt.mjs`,`opt` 須一般物件、讀取拋錯同缺漏(R-FS-DEPS-01 規則 7).破壞性變更第 119 項.
- **測試**: 新 `test/fsPipeRemote.test.mjs`;`test/maskDiagErrProtoAcc.test.mjs`、`test/isPathInside.test.mjs`、`test/getCsvStrFromData.test.mjs`、`test/interp1.test.mjs`、`test/fsDepsFailClosed.test.mjs`〈F〉增案;`test/fsMergeFiles.test.mjs` MG07 與 `test/tools/fsFailRun.mjs`、`fsFailRunner.mjs`、`fsHashFailRunner.mjs` 之 Core「opt 不可讀」期望改依規則 7.修前紅、與 1.9.108 之對拍(非預期差異 0)、兩份外審(屬實者已修)與 mutcheck(存活皆補案或附等價證據)之數字見 ws1208 報告.只跑受影響之測試檔(212 檔:15174 passing、7 pending、0 failing),全套由主控跑.
- **已知缺口**: 對外函數(非 Core)於不可讀之 `opt` 仍回讀取之原錯誤(`{ …, ...opt }` 展開,R-FS-REJECT-01 規則 2 之通道),與 Core 之缺漏訊息不同(待裁示);使用端套件內有 `getCsvStrFromData` 之近似複本(字串格之雙引號未重複、非字串格不加引號),不在本套件、本輪未改.
- **未做/待辦**: 以含重複 x 之資料呼叫 `interp1` 之使用端須於本版發布前後處理(站點見 ws1208 報告〈下游待辦〉).

### ws920c(2026-12-08,排程第 920 項 c 輪〔第 1005 項、第 998 項高 5、第 1004 項④〕;接 ws920b 之工作樹,未提交未發布):

- **已做**: ①新增對外函數 `sanitizeFileName`、`isHttpUrl`、`encodeRfc5987`(規則 `sgud/rule/rulebook_helper.md` R-NAME-SANITIZE-01、R-URL-HTTP-01、R-ENC-RFC5987-01),三者永不拋錯;裝置名判定自 `isFileName` 抽為 `src/_winDevName.mjs`(線性時間,`isFileName` 判定逐位不變);②`getCsvStrFromData` 格內雙引號依 RFC 4180 重複(R-CSV-QUOTE-01;只影響含雙引號之格,屬缺陷修正);③`_maxminsLimits` 讀上下限拋錯改拋固定訊息;④`haskey` 只補 JSDoc(`in` 語意)與釘住行為之測試;⑤`fsRealPathCore` 對 `\\?\UNC\伺服器\分享…`(含懸空連結之目標)於解析前改寫為 `\\伺服器\分享…`(R-FS-REALPATH-01);⑥`diff2html` 升 `^3.5.0`(輸出比對相同).
- **測試**: 新 `test/sanitizeFileName.test.mjs`、`test/isHttpUrl.test.mjs`、`test/encodeRfc5987.test.mjs`;`test/isFileName.test.mjs`、`test/fsRealPath.test.mjs`、`test/getCsvStrFromData.test.mjs`、`test/getDataFromExcelFileU8Arr.test.mjs`、`test/arrGroupByMaxmin.test.mjs`、`test/arrLookupByMaxmin.test.mjs`、`test/haskey.test.mjs` 增改案.只跑受影響之測試檔,全套由主控跑;修前紅、對拍、變異與外審之數字見 ws920c 報告.
- **已知缺口**: `sanitizeFileName` 不處理 DEL、C1 與 Unicode 格式字元、截斷以碼位為界(組合字元可能被拆);`getCsvStrFromData` 移除格內換行之既有行為不變;`arrGroupByMaxmin`／`arrLookupByMaxmin` 複製區間時會再讀一次各鍵,存取器於此時才拋錯者仍外拋原錯誤(既有行為,待裁示).
- **未做/待辦**: 使用端自寫之同類函數改用(清單見 ws920c 報告〈下游待辦〉).

### ws920b(2026-12-08,排程第 920 項 b 輪〔isb64、genTmpFilePath、genErr、strOneline、fsRealPath、timeTZ2ms、第 923 項③、第 993 項〕;接 ws920a 之工作樹,未提交未發布):

- **已做**: 新增對外函數 `isb64`、`genErr`、`genTmpFilePath`、`strOneline`、`fsRealPath`／`fsRealPathCore`、`timeTZ2ms`(規則 `sgud/rule/rulebook_helper.md` R-B64-01、R-GEN-ERR-01、R-TMP-PATH-01、R-STR-ONELINE-01、R-TIME-TZ2MS-01;`sgud/rule/rulebook_fspath.md` R-FS-REALPATH-01).內部單一實作: `src/_b64Fault.mjs`(`b642u8arr` 改用,訊息逐字不變)、`src/_tmpName.mjs` 之 `headBytes`(`tmpNameOf` 改用)、`src/_fsRealLocation.mjs`(自 `_fsOverlap` 抽出)、`src/_tmpPath.mjs`(`genTmpFilePath` 之相依注入實作).`execCliFailDetail` 之壓行改用 `strOneline`(大於 4294967295 之 `n` 不再拋錯,其餘逐位不變).`interp1`／`arrGroupByMaxmin`／`arrLookupByMaxmin`／`pm2resolve` 補 JSDoc 與釘住現行行為之測試(第 923 項③、第 993 項).外審(sol、deepseek 各 13 條)後修: `fsRealPathCore` 驗注入之回傳(realpath 結果須非空、無 NUL、絕對;readlink 目標須非空、無 NUL;絕對與否以層數多於該值長度之兩基準判定,同 Node 之 `isAbsolute`;dirname 不往上視同到根而回 `null`,以包裝之 dirname 交給 `_fsRealLocation`,後者不改)、續解 40 次後不再讀第 41 個目標;`genTmpFilePath` 之 prefix 另拒 `< > " | ? *`(不分平台);`genErr` 依當下自有描述子取值.
- **測試**: 新 `test/isb64.test.mjs`、`test/genErr.test.mjs`、`test/genTmpFilePath.test.mjs`、`test/strOneline.test.mjs`、`test/fsRealPath.test.mjs`、`test/timeTZ2ms.test.mjs`;`test/execCliFailDetail.test.mjs`、`test/interp1.test.mjs`、`test/arrGroupByMaxmin.test.mjs`、`test/arrLookupByMaxmin.test.mjs`、`test/pm2resolve.test.mjs` 增改案;登記 `test/tools/fsPathSites.mjs`(新通道 `null`)、`test/fsInvalidPath.test.mjs`、`test/fsDepsFailClosed.test.mjs`(39 個 `fs*Core`)、`test/isThrowFree.test.mjs`(`optFns` 加 `isb64`).內部改用者以 a 輪末之副本對拍逐位相同(數字見 ws920b 報告).變異(mutcheck 依函數分組,存活補案或附等價證據;src 改動後之組全範圍重跑)與外審評分見 ws920b 報告.只跑受影響之測試檔(19 檔 1062 案 0 failing),全套由主控跑;本輪新增之 6 個測試檔已過 lint.
- **已知缺口**: `_jsonType` 之 `reU8A` 未改用 `isb64`(語意不同,待裁示);`fsRealPath` 懸空連結採續解至目標(待裁示,R-FS-REALPATH-01);`genErr` 保留呼叫端給之原生 `cause`(dspec V20 是否涵蓋,待裁示).
- **未做/待辦**: 使用端自寫之同類函數改用(清單見 ws920b 報告〈下游待辦〉).

### ws920a(2026-12-08,排程第 920 項 5 子項〔C-2 檢查函數、移除 verifyValue、j2o/o2j/cint 拆核心、maskDiagErr 原型存取器、第 982 項〕;接 ws917b 之工作樹,未提交未發布):

- **已做**: ①新增對外函數 `chkValue`／`chkValues`(宣告式檢查,永不拋錯、不呼叫值之方法、包裝物件無效、訊息不回顯輸入、陣列首個無效元素帶索引;內部 `src/_chkKind.mjs`〔種類宣告與判定〕、`src/_chkNum.mjs`〔數值範圍〕;規則 `sgud/rule/rulebook_chk.md`,同語意之既有判定收斂表與不同語意清單在該檔;`isnum`／`cdbl`／`cbol`／`isbol` 語意不變);②移除 `verifyValue`(與其測試、文件;README〈Breaking changes〉列替代寫法,破壞性變更紀錄);③`j2o`／`o2j`／`cint` 拆為內部核心 `src/_j2oBase.mjs`／`src/_o2jBase.mjs`／`src/_cintBase.mjs`(不含診斷模組)加原函數之診斷包裝,對外行為逐位不變(含 `logDetail`、`funLog`);內部呼叫端(`_cellText`、`b642obj`、`bodyLog`、`domDrag`、`fsEvem`、`isn0int`／`isnint`／`isp0int`／`ispint`、`obj2b64`、`obj2pb64`、`oo`、`pb642obj` 等)改用核心,不新增公開名稱;④`maskDiagErr` 對原型存取器之 name／message(DOMException、跨 realm)以 getter 取值後檢查,副本以自有資料屬性定義(R-DIAG-01 刻意與已知限制;`sgud/rule/rulebook_diag_ext.md`);⑤第 982 項: `fsTreeFolderCore` 列舉前重驗根資料夾失敗即同步拋錯、子資料夾消失仍略過,兄弟函數經之繼承;`fsSyncFolderCore` 列舉失敗不刪不寫,另以內部選項 `strictSub` 使子資料夾取狀態失敗(非不存在)即 reject(R-FS-ROOT-RECHECK-01).外審(sol 12 條全屬實、go-deepseek 1 條與 sol 重疊)後修: O1 排除陣列與原型被改之包裝物件、U1 Blob 拒可偵測之 Proxy、markers 鍵含前後空白與單側 `Number.MAX_VALUE` 空範圍為宣告錯誤、S3 訊息長度上限、訊息組不成時之固定訊息、`chkValues` 之 nonEmpty 非陣列訊息、maskDiagErr 之 getter 後重讀自有鍵與 32 層原型鏈上限、`strictSub`.
- **測試**: 新 `test/chkValue.test.mjs`、`test/chkValues.test.mjs`、`test/maskDiagErrProtoAcc.test.mjs`(24 案,含 vm 他 realm)、`test/fsRootRecheck.test.mjs`;`test/j2o.test.mjs`、`test/o2j.test.mjs`、`test/catchErrText676.test.mjs`、`test/msgV19.test.mjs`、`test/optHostile663.test.mjs`、`test/callbackErrors.test.mjs`、`test/tools/catchSiteKit.mjs` 增改案;刪 `test/verifyValue.test.mjs`.修前紅、變異(mutcheck 多輪,存活皆補案或附等價證據)、位元組表與外審之數字見 ws920a 報告.只跑受影響之測試檔,全套由主控跑.
- **已知缺口**: `chkValues` 之索引檢查經 `_arrayLength`(`Object.keys`),不可列舉之索引配合少報 `length` 之 Proxy 無從偵測(改 `Reflect.ownKeys` 影響全部使用檔,待裁示;R-ARRAY-LENGTH-01 已知限制);U1 Blob 之偽造物件(非 Proxy、以存取器偽裝)仍收且其 getter 會被執行(JSDoc 已載);`isPlainObj` 對原型為 null 之陣列與包裝物件之缺口未改(`chkValue` 自行排除);`strictSub` 為內部鍵(是否對外待裁示);刪除階段之重讀失敗時已刪者不回復(R-FS-ROOT-RECHECK-01 規則 6).
- **未做/待辦**: 各套件內聯之輸入檢查改用 `chkValue`／`chkValues`(範圍待裁示)、`cint`／`j2o`／`o2j` 之精簡版是否對外(需新公開名稱,待裁示);清單見 ws920a 報告〈下游待辦〉〈需裁示〉.

### ws917b(2026-12-07,排程第 917 項 b 輪〔第 956 項§5、第 876 項、第 916 項 js916 裁示 1、第 912 項〕;接 ws917a 之工作樹,未提交未發布):

- **已做**: `randomIntRange`／`randomIntsNdpRange` 之 `opt.random`(R-PRNG-01 規則 5;內部 `src/_randomFun.mjs` 為讀取與取值之單一實作;未給時輸出與耗用逐位同前版;給了時部分 Fisher–Yates、記憶體 O(n);opt 非一般物件拒收為破壞性變更第 115 項①);`getOptReader` 之轉值不經 `cint`(R-OPT-READER-01 規則 13;`getOptReader`／`getEnvValue`／`pmKeyMutex` 之最小打包不再帶入診斷模組,UMD −76%～−86%);`getEnvValue` 之 `opt.keepUndefined`(預設 `false` 同前;R-ENV-CASE-01);`fsDownloadFileVerifyCore` 之 `.part` 暫存名經 `tmpNameOf`(單一實作移至內部 `src/_tmpName.mjs`;R-FS-SAFE-01 規則 14,第 115 項②;ws917a 之已知缺口已補);只改文件: `execCli` 之 `truncated`(名稱維持,主控裁示)、`round` 之半位、`pmKeyMutex` 之 `waitMs` 計時器不 unref 與續行時序(R-PM-SETTLE-01 增列);README〈Next release〉6 項;`src/index.mjs` 重產(無差異,新檔皆內部).外審(sol 14 條、go-deepseek 3 條〔皆與 sol 重疊〕)後修: 暫存名截短後與目標名相同者再少保留一字元、`tmpNameOf` 之平台改由呼叫端傳入(Core 無全域 `process` 亦可用)、`randomIntRange` 給了 `opt.random` 時個數須為安全整數(同 `randomIntsNdpRange`);文件: 下載之長檔名舊敘述、`pmKeyMutex` 之 waitMs 準時性與續行時序限縮、`execCli.truncated` 對應之嘗試、`round` 之 -0、兩路同值限 [0,1)、README 之存放全部候選之條件.
- **測試**: 新 `test/randomOptRandom.test.mjs`(S1～S6 與預設、安全整數邊界、兩路同值、稀疏上限)、`test/tools/randomDefaultRunner.mjs`、`test/round912.test.mjs`;`test/getEnvValue.test.mjs`、`test/pmKeyMutex.test.mjs`、`test/fsSafeTmpName.test.mjs` 增案;`test/getOptReader.test.mjs` 只改註解與標題之 cint 字樣.修前紅 16 案(鏡像根)＋外審後修前紅 5 案(`fsSafeTmpName` 4、`randomOptRandom` 1)、新舊對拍(隨機預設路徑 6300 筆、`toInt` 42 萬次呼叫,皆 0 差異且工具以變異驗過)、變異與外審之數字見 ws917b 報告.只跑受影響之測試檔(169 檔),全套未跑.
- **已知缺口**: `j2o`／`o2j`／`cint` 之診斷出口屬其 `logDetail`／`funLog` 契約,本輪未拆(待裁示:維持／拆精簡核心／另立輕量版;2026-12-08 ws920a 已拆內部核心、對外不變,內部呼叫端改用核心);`randomIntRange`／`randomIntsNdpRange` 之打包因 `getOptReader` 增約 4.5KB(UMD);`randomIntsNdpRange` 給了 `opt.random` 而 n 超過 8388608 且範圍超過 2^32−1 時拋原生 `RangeError`;`pseudoRandomIntsNdpRange` 之大範圍記憶體(約 209 位元組／候選)未改(同種子輸出須維持,建議改用 `randomIntsNdpRange` 加 `opt.random`);外審記下而不改者: `opt.random` 之換算於極大個數或極大 `vstart` 時機率不完全相等、opt 之存取器副作用可改變未給時之序列、`keepUndefined` 先於查找讀取(皆見各帳本之已知限制).
- **未做/待辦**: 下游改用 `opt.random`(取代自寫之抽樣)、`keepUndefined` 由各套件自行改,清單見 ws917b 報告〈下游待辦〉.

### ws917a(2026-12-07,排程第 917 項 fs 系 9 項之中段修正輪;1.9.104 之工作樹,未提交未發布):

- **已做**: 新匯出 `fsIsSameFile`／`fsIsSameFileCore`(R-FS-SAMEFILE-01 規則 9;`_fsLink` 之 `sameOfStats`／`sameFileOf` 為內部同一檔判定之單一實作,原 `isSameFile`／`isSameFilePath`／`isSameFileFollow` 改經之,新舊對拍 0 差異);`fsIsFile`／`fsIsFolder` 之 `opt.followLink`、`fsIsFile` 之 `opt.minSize`、`fsCreateFolder` 之 `opt.followLink`(R-FS-ENTRY-01 規則 2a);判定函數之 lstat 錯誤一律回 `false`(規則 2,破壞性變更第 114 項①,波及前置檢查之函數);長檔名之暫存名截短(R-FS-SAFE-01 規則 14,第 114 項②);`isPathInside` 收 `\\?\`(第 114 項③)與 `opt.real`(R-FS-INSIDE-01);`chkPath` 之 `opt.file`(R-CHKPATH-01 規則 5);`fsEnsureBins` 錯誤物件之 `rejectText`(R-BIN-ENSURE-01 規則 23);原子寫入之 `opt.createParent`(R-FS-ATOMIC-01);README〈Next release〉10 項;`src/index.mjs` 重產.外審(sol、go-deepseek 等)屬實者已修: `isPathInside` 之 `opt.real` 於 posix 之 `..` 依實際位置、懸空連結 fail-closed、具名管道不取實際位置、`sep` 等之存取器讀取在 try 內(相依增 `lstatSync`);`fsIsSameFileCore` 之 `path.resolve` 回非字串為無法判定;`fsIsFileCore`／`fsIsFolderCore` 對不合之狀態物件回 `false`;`isProtectedPath` 之 `\\?\UNC\?\…` 不再遞迴(R-FS-PROTECTED-01 規則 ④);`fsDownloadFileCore` 之 JSDoc 更正暫存名之限制.
- **測試**: 新 `test/fsIsSameFile.test.mjs`(規格行為表逐列)、`test/fsSafeTmpName.test.mjs`、`test/fsWriteAtomicCreateParent.test.mjs`;`fsIsFile`、`fsIsFolder`、`fsCreateFolder`、`isPathInside`、`chkPath`、`fsEnsureBins`、`fsEntryKind`、`fsDepsFailClosed` 增案;釘住舊行為之前置檢查案改期望(列於第 114 項①);站點全集 `fsPathSites.mjs`、`fsSafeSharedRule` 增列.變異 7 組初跑、外審修正後 3 組補跑(`isPathInside`、`_fsLink`／`fsIsSameFile`、`fsIsFile`／`fsIsFolder`)與 `_fsSafe` 之全量補跑(初跑為抽樣),存活與逾時皆已處置(補案後 `--rerun` 轉殺或判等價,見 ws917a 報告).只跑受影響之測試檔(fs 相關 84 檔,最終 3101 案 0 紅、6 pending),全套未跑;本輪改動之 `.mjs` 經 eslint 無新增錯誤(`src/index.mjs` 之 `eol-last` 為 HEAD 既有).
- **已知缺口**: ~~`fsDownloadFileVerifyCore` 自有之暫存名未截短~~(ws917b 已補);`opt.real` 對大小寫有別之資料夾、同名而 `ino` 不穩之檔案系統(FAT)維持字串判定為主(外審 sol #3,已知限制).
- **未做/待辦**: 下游改用(`fsIsSameFile`、`rejectText`、`isPathInside` 之 `opt.real`、`chkPath` 之 `opt.file`)由各套件自行改,清單見 ws917a 報告;第 917 項 b 輪見上節 ws917b.

### ws907(2026-12-04,排程第 907 項併第 903 項;1.9.101 之工作樹,未提交未發布):

- **已做**: 新匯出 `pmRetry`、`isPidAlive`、`execProcessList`／`execProcessListSync`(R-PM-RETRY-01、R-PROC-ALIVE-01、R-PROC-LIST-01,`sgud/rule/rulebook_proc.md`);`fsEnsureBinsCore` 之鎖存活判定改經 `isPidAlive`、`opt.env` 之鍵名於 Windows 不分大小寫(R-ENV-CASE-01;破壞性變更第 113 項);README〈Next release〉4 項;`dist/` 已重建(ESM 逐檔與 UMD 皆取得新匯出).
- **測試**: 新 `test/pmRetry.test.mjs`、`test/isPidAlive.test.mjs`、`test/execProcessList.test.mjs`、`test/execProcessListSync.test.mjs`、`test/tools/procListKit.mjs`;`test/fsEnsureBins.test.mjs` 增第 903 項 4 案、`test/fsEnsureBinsLock.test.mjs` 增超過 `pid_t` 之紀錄值 1 案.全套與變異之數字見 ws907 報告.
- **未做/待辦**: BusyBox `ps` 不支援 `lstart`(精簡 Linux 映像查詢即失敗);`pmRetry` 不套 `execCli`、`fsDownloadFileVerify` 之內建重試;下游改用站點見 ws907 報告(各套件自行改).

### ws895／ws895b(2026-12-04,排程第 895 項與其續輪,併第 890 項與第 876 項之 `chkPath` 純空白;兩輪同一次發布;未提交未發布):

- **已做**: 依使用端收斂需求以 opt 擴充 17 組既有函數(清單與嚴格鍵之分見 `sgud/rule/rulebook_optext.md` R-OPT-EXT-01),新匯出 `buildOutputValidator`、`execProcessKillPidSync`、`fsGetFileHashSync`／`Core`、`getEnvValue`;`min:` 判定收嚴(破壞性變更第 111 項,`sgud/rule/rulebook_breaking_111on.md`);README〈Next release〉19 項(破壞性者於行內標 `(breaking)`);`dist/` 已重建;第 890 項(`domDetect` onTrace 案)改以事件同步與不變式斷言.外審(sol)後另修: `fsCopyFolder` 排除例外之防線(正規化建立、一般檔不作目標、目標根目錄身分重驗)、標籤秘密拼回之再比對、`fsCopyFileSafe.expected` 緊接 rename 比對、`execCli` 強制定案銷毀管道、同步殺程序之 `SIGKILL`、`waitFun`／`pmKeyMutex` 期限以單調時鐘比對、`getOptReader` `known` 先濾後限、`excludeNames` 依索引讀.ws895b: `pmKeyMutex` 之 `run` 補 `opt.onTrace`(R-TRACE-01);`execCliCore` 之批次檔解析與 `getEnvValue` 共用查找規則(`src/_envLookup.mjs`,第 112 項,R-EXEC-FAIL-01 規則 6).主控裁定: `fsCopyFolder` 之 `funSkip` 重疊例外保留.
- **測試**: 各函數測試檔之〈排程第895項〉案(含〈排程第895項外審〉);新 `test/buildOutputValidator.test.mjs`、`test/getEnvValue.test.mjs`、`test/execProcessKillPidSync.test.mjs`、`test/fsGetFileHashSync.test.mjs`.全套 36439 passing、9 pending、0 failing.
- **未做/待辦**: `_makeLineEmitter` 不匯出(單一使用端);`fsGetFileHashSync` 不支援 `xxhash64`;`fsCopyFolder` 之目標根目錄重驗只縮小不能消除路徑式競態;標籤為呼叫端指定字樣、原樣輸出(不得以秘密充當).

### ws885／ws885b(2026-12-04,排程第 885 項,Gitea #287、#294;1.9.99 之工作樹,未提交未發布,兩輪同一次發布):

- **已做**: `pseudoRandom` 之 MT19937 修正(`mag01` 原為超大空陣列,扭轉漏 `MATRIX_A`,任何種子約自第 12,050 個起週期 7,264);`pseudoRandom*` 與 `random`、`randomRange`、`randomsRange`、`randomIntRange`、`randomIntsRange` 之亂數來源隨之修正(範圍換算之既有邊界見下);JSDoc 補演算法、換算、種子處理、逐值產生器(`pseudoRandom(seed, true)` 即「給種子→逐值取數」,不新增 API),範例值依修正後重算;**種子收嚴**(只收 `'start1'`、有限數字、字串,其他拋固定訊息;主控裁定).規則 R-PRNG-01(`sgud/rule/rulebook_random.md`),破壞性變更第 110 項,README〈Next release〉2 項.
- **測試**: `test/pseudoRandom.test.mjs`(公開參考值、BigInt 參考實作、不進入短週期、產生器、種子取值與收嚴、統計粗查與負對照)、`test/pseudoRandom*Range.test.mjs`、`test/random.test.mjs`、`test/randIntBounds.test.mjs`、`test/optValG4randRandom.test.mjs`;工具 `test/tools/mt19937Ref.mjs`、`randOracle.mjs`、`randStats.mjs`.修前紅、變異與全套數字見 ws885、ws885b 報告.
- **未做/待辦**: 範圍函數換算之既有邊界(R-PRNG-01 已知限制;主控已併入待排項);下游內嵌舊產生器之 UMD 於各自重建時更新(w-optimization、w-statistic、w-trade-solve、w-trade-strategy).

### ws867c 最末輪(2026-12-04,排程第 874 項;與 ws867、ws867b 同一次發布;未提交未發布):

- **已做**: `time2msTZ` 取樣與「前後各 1 日至多一次轉換」不符即四模式回 `null`(`sgud/rule/rulebook_time.md` R-TIME-CALC-01 反向);JSDoc 加常見組合(`'earlier'` 與預設相同即採用＝空窗拒收、重疊取早)、單次成本與限制.破壞性變更第 109 項.
- **測試**: `test/time2msTZ.test.mjs` 增 4 案(注入偏移表、Intl 層偽造時區、單一轉換守門、組合用法).數字見 ws867c 報告.
- **未做/待辦**: 兩次轉換而四個取樣看不出者無從偵測(現行 IANA 掃描無此例;加密取樣與否待裁示,見 ws867c 報告).

### ws867b 最末輪(2026-12-04,排程第 867 項續與第 868 項;與 ws867 同一次發布;未提交未發布):

- **已做**: ①陣列 Proxy 之 `length` 檢核抽為 `_arrayLength`,套 `pmSeries`／`pmMap`／`pmChain`／`blobs2u8arrs`／`blobs2b64s`／`files2data`／`fsMergeFiles`,及 exec 家族之 `args`／`requests`(R-ARRAY-LENGTH-01,`sgud/rule/rulebook_arraylength.md`;`execCliJsonFile` 相對 `outputPath` 之讀取基準另改為啟動前定案);②`execCliJsonFile` 轉交 `validate`／`stopRetryIf`／`beforeRetry`／`debug`／`funLog`;③`date2str` 系五函數不收數字字串(第 868 項);④README 補 now2str 系改用 `Date.now()` 之假時鐘注意、`istimeTZ`／`istimemsTZ` JSDoc 互指、過時註解更正、`pmHook` JSDoc 明載 cb 永不落定.破壞性變更第 108 項.
- **測試**: 新 `test/arrayLength.test.mjs`、`test/instantInput.test.mjs`;`test/execCliJsonFile.test.mjs` 增 10 案;`test/date2str.test.mjs`、`test/time864.test.mjs` 改寫收數字字串之斷言.數字見 ws867b 報告.
- **未做/待辦**: 陣列 Proxy 以 `ownKeys` 隱藏索引鍵、多報者無從偵測(R-ARRAY-LENGTH-01 已知限制).下游: 兩套件之假時鐘只換 `Date` 建構子,升版後「現在」不被假冒(由各套件改).

### ws867 修正輪(2026-12-04,排程第 843、845、862 項〔第 867 項〕;1.9.98 之工作樹,未提交未發布):

- **已做**: 選填回呼之呼叫錯誤承接(R-CALLBACK-01,`sgud/rule/rulebook_callback.md`,含站點全集): `domDragPointer`／`domDragBarAndScroll` 之政策回呼、`domDetect`／`evEmit`／`strTruncate`／`verifyValue`／`filepathToTree` 之回傳拒絕、已撤銷 Proxy 之固定訊息(另 `treeObj`、`arrLookupByMaxmin`)、`execCli.validate`／`importResources` 之 `func` 之 generator 物件、`pmHook`／`pmHookReject` 之 async cb 拒絕(第 845 項①);`importResources` 之陣列 Proxy `length`(②);`execCliJsonFile` 轉交 `env`(第 862 項).破壞性變更第 107 項.
- **測試**: 新 `test/callbackErrors.test.mjs`、`test/tools/callbackKit.mjs`;`test/domDetect.test.mjs` 增 1 案、`test/execCliJsonFile.test.mjs` 增 3 案.修前紅、變異與全套數字見 ws867 報告.
- **未做/待辦**: 串流類回呼與 `execCliJsonFile.onProgress` 之 async 拒絕刻意不接住(R-CALLBACK-01 規則 2),`fsEnsureBins.onProgress` 之契約為忽略、與前者不同(是否統一待裁示);`getTrace` 系以 `r.catch` 掛處理器(原型為 null 之 Promise 不標記).

### ws864 修正輪(2026-12-04,排程第 864 項〔第 849、852 項〕;1.9.97 之工作樹,未提交未發布)之現況:

- 見 `sgud/state/state_時間判斷與轉換.md` 首節: `istimeTZ`／`istimemsTZ` 只收有效偏移、`genClockTZ` 年份 0000～0099、now2str 系與判斷函數不需 dayjs;新增星期、曆日差、時間差、IANA 時區換算(`date2strTZ`、`time2msTZ` 等)、時分秒加減等 14 函數(`sgud/rule/rulebook_time.md`;破壞性變更第 106 項).

### ws846 修正輪(2026-12-03,排程第 846 項;1.9.96 之工作樹,未提交未發布)之現況:

- 見 `sgud/state/state_時間判斷與轉換.md` 首節: 新增 `addDay`、`addYear`、`getMonthLastDay`(R-DAY-CALC-01,不經本機時間、不經 dayjs),`getTimeBetween` 起訖相同改回 `[tstart]`(破壞性變更第 105 項).

### ws836 合併輪(2026-12-03,排程第 836 項〔第 835 項需裁示 ①,主控裁甲〕併第 167 項;1.9.95 之工作樹,未提交未發布)之現況:

- **已做(836)**: `isfun` 改 `typeof`(lodash `isFunction` 自 `src/` 移除);`isblob`／`isfile` 改內建存取器(`src/_slotKind.mjs` 之 `isBlobSlot`／`isFileSlot`:全域只讀一次且受保護、存取器自檢〔對一般物件須拋錯、對新建實例須回應有型別〕才採用、載入時取並於延後出現時再取、取得後快取;原型為 `Object.prototype`／`null` 者拒〔擋 Node 之自有 Symbol 屬性複製〕;無全域 File 退為真 Blob＋File 標籤);`_browserData.isBlobBrand` 改指同一實作;`isarr`／`isobj`／`ispm`／`isErr` 只補 JSDoc;以 `isfun` 判函數參數之 6 檔 JSDoc 與 `pmThrottle`／`importResources`／`setTimeoutHp`／`setIntervalHp` 之註解更正;`chkReadable` JSDoc 更正(`opt.fun` 不再與 `isfun` 同源).規則: R-JUDGE-NATIVE-01 規則 3、4,R-JUDGE-SOURCE-01,R-PM-ARG-01〈第 836 項之影響〉;破壞性變更第 104 項.
- **已做(167)**: 效能時限類測試改相對比較(`test/tools/workScale.mjs` 之行程 CPU 時間比)或決定性計數,新規則 R-TEST-PERF-01(`rulebook_test.md`,含站點全集、刻意不套之計時器類、Windows 15.6ms 解析度之下限原則).
- **測試**: 新 `test/isfunCallableOdd.test.mjs`、`test/tools/slotEnvRunner.mjs`、`test/tools/workScale.mjs`;共用值軸 `nonFunValues()` 改 10 值並新增 `callableOddValues()`;改寫 `isfun`／`isblob`／`isfile`／`chkReadable`／`isThrowFree`／`judgeSourceGuard` 與 W-15 各檔之值軸,以及效能類 21 檔與 8 個執行器.修前紅、變異、負載試驗與全套之數字見 ws836 報告.
- **未做/待辦**: 執行點之 `isfun` 再驗(`pmThrottle:318`、`importResources:162`、`setTimeoutHp`／`setIntervalHp` 之 `'invalid'`)於 `typeof` 下不可達而保留為防禦(需裁示);其他以 `isfun` 驗證之選填回呼於呼叫處未承接呼叫錯誤者(如 `domDragPointer` 之 `cancelTouchMove`),已撤銷之函數 Proxy 現與「會拋錯之函數」同處置,未逐站盤點 57 檔(需裁示);下游 w-guidechart 1 案、w-converhp 4 案、w-serv-webdata 4 案(另測試行程不結束)須各自調整(破壞性變更第 104 項⑥);既有路徑(範圍外): `pmHook` 之回調回傳拒絕中之 Promise 時其拒絕無人承接、`importResources` 信任陣列 Proxy 之 `length`.

### ws835 合併輪(2026-12-03,排程第 835 項併第 816、487、218、160、437、466 項;1.9.94 之工作樹,未提交未發布)之現況:

- **已做**: ①`execProcessPortPids(Sync)` 新增 `opt.returnDetail`(查詢結果回 `{ ok, src, pids, msg, sources }`,useBoth 時 PowerShell 失敗仍可得 netstat 之 PID;R-PORT-PIDS-01 規則 11);②`execCli` 新增 `opt.stopRetryIf`、`opt.beforeRetry`(可回 Promise,`done` 之 `reason` `'stopped'`;R-EXEC-RETRY-SEAM-01);③`execProcessKillPid` 於 Linux/macOS 自行 `ps -A -o pid=,ppid=` 列舉(15 秒逾時、嚴格解析、pid 0 不發、ps 不可用仍對 pid 發出後 reject),`tree-kill` 自相依與打包設定移除(R-EXEC-KILLTREE-01);④`optVal` 第 4 參數移除,全庫 46 檔經 `optVal.defer()`,debug 於業務鍵讀完後至多讀一次(R-OPT-VAL-DEFER-01);⑤`preciseNum`(12 位)與 `getPathParent` 之 UNC 經核實已於前輪落實,補 `judge` 之小數值／大數值案;⑥破壞性帳本第 102、103 項(新檔 `rulebook_breaking_102on.md`;第 103 項追補只記於〈變更紀錄〉之 2026-10-06～10-14 等輸出改變,含 R-EXCEL-READ-01),處理要點第 6 節(帳本之收錄範圍).README〈Next release〉4 項.
- **測試**: 新增 `test/execProcessPortPidsReturnDetail.test.mjs`(9)、`test/execCliRetrySeam.test.mjs`(9)、`test/execProcessKillPidPosix.test.mjs`(14,子行程 `test/tools/killPosixRunner.mjs`)、`test/optValDeferDebug.test.mjs`(10)、`test/judgePreciseMagnitude.test.mjs`(3);改 `test/execProcessKillPid681.test.mjs`(非 Windows 案與站點數)、`test/tools/killWinRunner.mjs`、`test/tools/execArgGuardRunner.mjs`(ps 替身);盤點工具 `test/tools/scanOptValCalls.mjs`.全套與變異之數字見 ws835 報告.
- **W5②(第 662 項同題)只盤點未改**: `isblob`／`isfile`／`isarr`／`isobj`／`ispm` 仍以標籤判型(偽造 `Symbol.toStringTag` 可通過),`isfun`／`isErr` 經 lodash;`isu8arr`／`isu16arr`／`isab`／`isDate`／`isstr` 已為內部槽或原生判定.可行性與下游影響見 ws835 報告〈W5②〉,待主控裁示.
- **未做/待辦**: 讀取中途拋錯而例外直接外拋之函數不輸出已收集之 debug 警告(已知限制,R-OPT-VAL-DEFER-01);下游 4 套件之 `toolg/gDistRollup.mjs` 仍列 `'tree-kill'` 為 external(無害殘留,由各套件改);使用端派工套件刪除其重試接管與自寫樹殺(依 R-EXEC-RETRY-SEAM-01〈使用端改用對照〉,由該套件改).

### ws805 修正輪(2026-12-02,排程第 805 項〔ws802 需裁示 1、2 主控裁 A、vws802 注記 N1、第 795 項 df795c 回饋〕;1.9.93 之工作樹,未提交未發布;全套由主控於發布時跑)之現況:

- **已做**: ①`fsRenameFolderSafe(Core)` 之原資料夾於入口判定其為實體資料夾之前即記 `dev`／`ino`,commit 之每次嘗試前比對,不符即 `not committed: the folder was replaced by another entry`(取不到不比對);②`fsCopyFolderSafe(Core)`、`fsRenameFolderSafe(Core)` 之 commit 與 restore 之每次嘗試前重判目標種類(`commitFolder` 之 `tarMsg`,入口同一組訊息;restore 時目標已被放入項目者不移回,`leftovers` 之 `not restored: the target already exists`);③兩函數清除時資料夾已成為連結、檔案等者之 `leftovers` 訊息改為 `not removed: the folder was replaced by another entry`(改程式,不改文件);④`getOptReader` 增 `rd.strictInt`(`rd.int` 不變).R-FS-SAFE-01 規則 9、10、11、R-OPT-READER-01 規則 12;破壞性變更第 101 項(`rulebook_breaking_96on.md`),README〈Next release〉4 項.
- **測試**: `test/fsRenameFolderSafe.test.mjs`〈原資料夾之識別比對與目標種類之重判(第805項①②③)〉17 案、`test/fsCopyFolderSafe.test.mjs`〈就位與移回前重判目標之種類…(第805項②③)〉11 案＋既有「清除前換成 junction」1 案改寫、`test/getOptReader.test.mjs`〈R13 rd.strictInt〉10 案;修前紅 38/39(1 案為移回時檢查順序之守門,修前亦綠,由變異證其鑑別力)、變異 16/17 殺(1 項等價),受影響之測試 37 檔 2517 passing,數字見 ws805 報告.
- **ws805b(最末輪,需裁示 1 主控裁 A)**: 暫存檔(原子寫入家族、`fsCopyFileSafe`)清除時已非一般檔案者之 `leftovers` 訊息改為 `not removed: the temporary file was replaced by another entry`(與③同一句式;R-FS-SAFE-01 規則 11、破壞性變更第 101 項③之二、README 1 項);測試 4 檔 6 案,修前紅 6/6,受影響之測試 35 檔 2427 passing,變異 18/19 殺(1 等價),數字見 ws805b 報告.
- **未做/待辦**: backup 之目的暫存名不重判(已知限制);下游可改用 `rd.strictInt` 之 6 站點由各套件改(只列不改,見破壞性變更第 101 項⑤).

### ws802 修正輪(2026-12-01,排程第 802 項〔第 801 項 ws801 需裁示 1～5,主控皆裁 A〕;1.9.92 之工作樹,未提交未發布;全套由主控於發布時跑)之現況:

- **已做**: ①`fsEnsureBins(Core)`、`fsEnsureBinsBudget` 之 `opt.cacheDir` 給了而無效(非原始字串、空字串、含 NUL)即 `E_ARG`,未給(`undefined`／`null`)照舊(R-OPT-WRITE-TARGET-01 規則 1、R-SEC-OPT-01 規則 3);②`fsCopyFolderSafe(Core)` 之就位前比對暫存資料夾之識別、兩函數之移回前比對移開者之識別,不符即不改名(就位失敗 `not committed: …`;不移回而入 `leftovers` `not restored: …`;識別取不到者不比對)(R-FS-SAFE-01 規則 10);③原子寫入家族與 `fsCopyFileSafe(Core)` 之暫存檔識別取不到者不刪而入 `leftovers`(`not removed: the temporary file identity is unavailable`),寫入／複製中途失敗者於失敗當下記識別(規則 11);④`fsEvem.clear()` 只刪本實例寫入之事件檔(識別比對),事件資料夾只在由本實例建立且已空時 `rmdirSync`(新規則 R-FS-EVEM-CLEAR-01,`rulebook_fs.md`);⑤`isPathInside` 之 `path` 之方法拋錯時拋 `invalid opt.path: must be an object whose methods do not throw`(R-FS-INSIDE-01).破壞性變更第 100 項(`rulebook_breaking_96on.md`),README〈Next release〉5 項.
- **測試**: `test/fsEnsureBins.test.mjs`(① 6 案,原釘住舊行為 4 處改寫)、`test/fsSecurityOpts.test.mjs`(① 1 案,原 2 案改寫)、`test/fsCopyFolderSafe.test.mjs`(② 7 案)、`test/fsRenameFolderSafe.test.mjs`(② 4 案)、`test/fsWriteTextAtomicCore.test.mjs`(③ 4 案)、`test/fsCopyFileSafe.test.mjs`(③ 4 案)、`test/fsWriteBufferAtomicCore.test.mjs`(③ 1 案)、`test/fsEvem.test.mjs`(④ 8 案,頂層 describe)、`test/isPathInside.test.mjs`(⑤ 1 案,原「拋錯回 false」之斷言移除).修前紅 32/32(另 4 案為決策守門,修前亦綠)、變異 22/22 殺,受影響之測試 97 檔 4498 passing,數字見 ws802 報告.
- **未做/待辦**: 同形而未改(列 ws802 報告待裁示): `fsRenameFolderSafeCore` 之 commit 不比對原資料夾 `fdOld` 之識別;資料夾版之 commit 前不重判目標種類(`commitTmp` 有)——此兩項已於 ws805 處置(見上節);`fsEnsureBins` 之 `opt.env.W_BIN_CACHE` 非字串或空者視為未設(環境變數之慣例);下游 w-canvas 之 JSDoc 載 `opt.cacheDir=''` 為預設位置而原樣轉傳(由該套件改,只列不改).

### ws801 修正輪(2026-12-01,排程第 801 項〔併第 793、792、784、754 項與第 796 項之 snapdom 3.8.3〕;1.9.91 之工作樹,未提交未發布;全套由主控於發布時跑)之現況:

- **已做**: ①`fsCopyFolderSafe(Core)`、`fsRenameFolderSafe(Core)` 之暫存資料夾(建立後)與舊目標(判定為實體資料夾時)記 `dev`／`ino`,清除前每次嘗試比對,不符或取不到即不刪而入 `leftovers`(R-FS-SAFE-01 規則 10、11);②`_numOpt`、`_cellText` 之 opt 判定改用 `isPlainObj`(R-PLAIN-OBJ-01 表);③`fsEvem.opt.fd`、`fsSrlog.opt.fdLog`、`fsTask.opt.fdStorage` 給了而無效即同步拋錯、未給取預設,經 `rd.strict`(新規則 R-OPT-WRITE-TARGET-01,`rulebook_secopt.md`);④`isPathInside` 取不到 `path` 且無可用之 `opt.path` 時拋錯,`package.json` 宣告 `engines.node`(R-FS-INSIDE-01);⑤`@zumer/snapdom` 3.8.3.破壞性變更第 99 項(`rulebook_breaking_96on.md`),README〈Next release〉5 項＋相依 1 項.
- **測試**: `test/fsCopyFolderSafe.test.mjs`、`test/fsRenameFolderSafe.test.mjs`(第793項 13 案)、`test/isenum.test.mjs`、`test/iseint.test.mjs`(第792項各 2 案,原釘住「讀標籤即拋錯之一般物件視為 {}」者改寫)、`test/elemLevelRulesB3.test.mjs`(第792項 1 案)、`test/fsLevelLimitOptPath.test.mjs`＋`test/tools/fsOptPathRunner.mjs`(原 W-12 改寫為第784項 3 案)、`test/isPathInside.test.mjs`(第754項 1 案改寫)、`test/fsInvalidPath.test.mjs`(排除理由之文字);`domConvertToPic` 真瀏覽器 34 案.修前紅 22/22、變異 22/22(另 3 項等價候選存活),受影響之測試 320 檔 27895 passing,數字與所跑之檔見 ws801 報告.
- **未做/待辦**: (需裁示 1～5 已於 ws802 處置,見上節)下游 13 套件之 `isPathInside` 未給 `opt.path` 者宜補 `{ path }`(只列不改).

### 774b 最末輪(2026-12-01,排程第 774 項②,使用端 Gitea #259;接 c774、a774 之工作樹,未提交未發布;全套由主控於凍結碼跑)之現況:

- **已做**: 原子寫入家族之共用流程 `src/_fsWriteAtomic.mjs`(建於 `_fsSafe` 之 `readCoreOpt`／`retryBusy`／`tmpPathOf`／`targetKind`／`removeOwned`／`finish`／`newState`／`ownedId`);新對外 `fsWriteBufferAtomic(Core)`(R-FS-ATOMIC-02);`fsWriteTextAtomic(Core)` 為薄殼並行為變更(R-FS-ATOMIC-01:移除 `fallbackOverwrite`〔D10〕、連結與資料夾目標拒收〔D9〕、受保護路徑與尾端分隔字元拒收、暫存檔 `wx` 與 `dev`／`ino` 所有權比對、清除經 `removeOwned` 與 `leftovers`、事件帶 `step`、相依加 `lstatSync`、opt 經 `readCoreOpt`〔V4 丙〕);Safe 系 6 個對外函數不展開 opt(4 個 Core 分出具名匯出 `runCore`;刪除者經 `deleteSafe(…, fixed)`)、`retryBusy` 每次失敗取碼一次、`readRetries` 改 `rd.int`、`fsCopyFileSafeCore` 之暫存亦記識別、`_fsLink.detachHardLink` 對本機具名管道不取狀態;移除 `_fsSafe` 之 `readSafeOpt`、`optView`.外審(sol)後另加:就位前重判目標種類與暫存識別(`_fsSafe.commitTmp`,原子寫入家族與 `fsCopyFileSafeCore` 共用)、Buffer 寫入前重判內容、同一錯誤只取一次碼(`codeOnce`,含清除路徑)、暫存被換掉之訊息 `not committed／not removed: the temporary file was replaced by another entry`、`isProtectedPath` 之裝置路徑後綴含換行者受保護、`fsDownloadFileCore` 之注入寫入流無 `on` 照舊可用.破壞性變更第 98 項(`rulebook_breaking_96on.md`).
- **測試**: 新 `test/fsWriteBufferAtomicCore.test.mjs`、`test/fsWriteBufferAtomic.test.mjs`(草案 83 案修正後採入並補案)、`test/tools/fsWriteBufferAtomicRunner.mjs`;改 `test/fsWriteTextAtomic*.test.mjs`、`fsSafeSharedRule`、`fsDepsFailClosed`(`fs*Core` 36)、`test/tools/fsPathSites.mjs`、`fsParentDir`、`fsSingleWriteLink`(管道 2 案)、Safe 系 5 檔之 opt 不可讀案、`fsCopyFileSafe`(暫存被換掉)、`getOptReader`(接線 5 案)、`fsTaskRecordFail`(紀錄檔之位置為資料夾時 `failed to write task record` 無 `code`,R-FS-RECORD-01 規則 3).受影響之測試以 `test/tools/revdepsTests.mjs`(反向相依之全集,`sgud/proc/process.md` §5)與名稱比對之聯集重跑;修前紅與變異見主控任務之 774b、774b 續輪報告.
- **未做/待辦**: 下游 7 個使用端之連帶(以注入 fs 呼叫 Core 者須提供 `lstatSync` 並依 `flag`;一個使用端之文件載「符號連結目標之連結本身被取代」須改為拒收)由主控另派;`ownedId` 取不到(`lstatSync` 拋錯、無 `ino`)或暫存檔寫入中途失敗者清除時不比對識別(ws802 已處置: 取不到者不刪、中途失敗者當下記識別);資料夾暫存與移開之舊目標之識別比對(ws801 清除、ws802 就位與移回已處置);V4 丙之其他函數接線改到時套用.

### a774 中間輪(2026-11-30～12-01,排程第 770 項①②;接 c774 之工作樹,未提交未發布;774b 另派)之現況:

- **已做**: `getOptReader(tag, opt, { keys })` 依 dspec §4 V4 丙改寫(一般物件、只讀自有屬性、每鍵一次之快照、讀取拋錯於 debug 時警告)並增 `rd.strict`／`rd.int`／`rd.status`／`rd.opt`(R-OPT-READER-01 規則 1～11);新對外 `isPlainObj`(內部 `_plainKind`,R-PLAIN-OBJ-01)、`chkPath`(R-CHKPATH-01;淨化抽為內部 `_safeText`);`ltdtmerge`、`importResources` 改用 `isPlainObj`,`_numOpt`、`_cellText`、`cvOrmFind`、`clearXSS` 語意不同而不改(理由見 R-PLAIN-OBJ-01 表);README、破壞性變更第 97 項、R-MSG-V19-01 規則 3 詞彙.
- **測試**: `test/getOptReader.test.mjs`、`test/isPlainObj.test.mjs`(新)、`test/chkPath.test.mjs`(新)、`test/ltdtmerge.test.mjs`(+2)、`test/importResources.test.mjs`(+1 種,`test/tools/pmSettleRunner.mjs`)、`test/isThrowFree.test.mjs`(`isPlainObj` 之例外);受影響之測試檔皆綠,修前紅與變異見主控任務之 a774 報告.
- **未做/待辦**: V4 丙之各函數接線(讀 K3 例外鍵者改 `rd.strict`)改到時套用;`fsWriteTextAtomic(Core)` 仍先以 `get(opt, …)` 讀 `retries`／`fallbackOverwrite`、經 `_fsSafe` `optView` 以 `opt.debug` 讀 debug(非一般物件之 opt 仍採其值,屬 774b);`_numOpt`／`_cellText` 之 opt 判定仍要求 `[object Object]` 標籤(與 `isPlainObj` 不同,另案);下游三個資料下載套件之改用由主控另派;全套由主控於最末輪跑.

### c774 中間輪(2026-11-30,排程第 769 項其餘併第 790 項,使用端 Gitea #259、#263;1.9.90 之工作樹,未提交未發布;774a、774b 另派)之現況: 見 `sgud/state/state_檔案原子複製與改名.md` 首節(寫入類函數之入口拒收受保護路徑與以分隔字元結尾之路徑 `invalid <名>: must be a file path`、本機具名管道例外擴及直接寫入者、ws765 之 4 站訊息統一、`fsCreateFile` 排他建立、`fsDownloadFile` 唯一暫存檔名;`strDiffToHtml`／`domCompareText` 移除標記列).

### ws765b 修正輪、ws765c 續輪、ws765d 最末輪(2026-11-30,排程第 765 項,使用端 Gitea #253、#255;package.json version 1.9.89 之工作樹,未提交未發布;主控將發布為 1.9.90)之現況: 見 `sgud/state/state_檔案原子複製與改名.md` 首節(`fsDeleteFileSafe`／`fsDeleteFolderSafe` 改為 Safe 系之同步結果物件、受保護路徑 R-FS-PROTECTED-01、清除與清空改經同一刪除;ws765c: 非 Safe 之 `fsDeleteFolderCore` 改經 `rmTree`、`fsCleanFolderCore` 套受保護路徑、`fsDeleteFileCore` 拒收以分隔字元結尾之路徑;ws765d: `fsMergeFilesCore` 之切片與輸出套同一判定,同形狀之他函數只列不改).

### ws745c 續輪(2026-11-30,修 1.9.88 之 `isPathInside` 根比對缺陷〔先解析再比根〕併第 754 項之文件;package.json version 1.9.88 之工作樹,未提交未發布)之現況: 見 `sgud/state/state_檔案判定與紀錄.md` 首節之 R-FS-INSIDE-01 一項.

### ws745 修正輪與收尾輪 ws745b(2026-11-30,排程第 745、747 項併第 737 項下游之回報;ws745b 依主控更正把補判之比較鍵改為只不分大小寫;隨 1.9.88 發布)之現況:

- `sgud/state/state_檔案判定與紀錄.md`(置於該檔最前): 指向同層他項之掛載點型連結與 UNC 分享根下一層之判定(R-FS-REALDIR-01 規則 1、3)、`isPathInside` 之根不同與不於頂層匯入 Node 模組(R-FS-INSIDE-01)、`getOptReader` 陣列型之鍵之文件、詞彙表.
- `sgud/state/state_檔案原子複製與改名.md`(更新): 已知缺口③已處置(Safe 系改用同一判定).

### ws741b 收尾輪(2026-11-30,排程第 741 項之裁定與第 742 項;與 ws741 同一次發布;package.json version 1.9.86 之工作樹,未提交未發布)之現況:

- `sgud/state/state_檔案原子複製與改名.md`(更新): 主控之裁定、`fsWriteTextAtomicCore` 改用 `_fsSafe` 之單一實作與 `opt.debug`(R-FS-ATOMIC-01 規則 2、6;R-FS-SAFE-01).
- 第 742 項(使用端,Gitea #246): `test/fsParentDir.test.mjs` 之磁碟根案之記憶體 fs 另含工作目錄所在之磁碟根(只改測試;R-FS-PARENT-01 之測試,`sgud/rule/rulebook_fssync.md`).

### ws741 修正輪(2026-11-29,排程第 741 項;package.json version 1.9.86 之工作樹,未提交未發布)之現況:

- `sgud/state/state_檔案原子複製與改名.md`(新增): 新增 `fsCopyFileSafe`、`fsRenameFileSafe`、`fsCopyFolderSafe`、`fsRenameFolderSafe`(各含 Core)與共用之 `_fsSafe`(R-FS-SAFE-01,`sgud/rule/rulebook_fssafe.md`);測試檔與已知缺口見該檔.

### ws725 修正輪與收尾輪 ws725b(2026-11-29,排程第 725、728、731 項;ws725b 補 `fsTask`／`fsEvem` 之讀寫回報與 `fsWriteText`／`fsMergeFiles` 之硬連結目標;package.json version 1.9.85 之工作樹,未提交未發布)之現況:

- `sgud/state/state_檔案判定與紀錄.md`(新增): `fsTaskCp` 紀錄檔之讀寫回報與無原型鍵表、`fsExists`／`fsIsFile`／`fsIsFolder` 之項目種類、lstat 為資料夾而實際位於他處者之第二道、`fsCopyFile` 之硬連結目標與 `fsDownloadFile` 之暫存檔、新增 `isFileName`／`isPathInside`／`chkFsResult`(R-FS-ENTRY-01、R-FS-REALDIR-01、R-FS-RECORD-01、R-FS-NAME-01、R-FS-INSIDE-01、R-FS-RESULT-THROW-01);已知缺口見該檔.

### ws722、ws722b、ws722c 修正輪(2026-11-29,排程第 721、722 項;package.json version 1.9.84 之工作樹,未提交未發布)之現況:

- `sgud/state/state_檔案同步.md` 首節: 差異同步拒收含連結之來源、`fsCopyFolder` 系之連結處置、資料夾來源與目標重疊拒收、與來源為同一檔之目標不覆寫不刪除(含 `fsCopyFile` 系同一檔不寫、`fsMergeFiles` 系輸出即切片拒收)、硬連結覆寫先移除、寫入類 Core 之上層資料夾依平台推導(磁碟根不建立)與 `getClearPathName` 系之 UNC／尾端分隔(R-FS-SYNC-LINK-01 規則 5、R-FS-COPY-LINK-01、R-FS-OVERLAP-01、R-FS-SAMEFILE-01、R-FS-HARDLINK-01、R-FS-PARENT-01);已知缺口見該節.

### ws719 修正輪(2026-11-29,排程第 719 項;package.json version 1.9.83 之工作樹,未提交未發布)之現況:

- `sgud/state/state_檔案同步.md`(新增): `fsSyncFolder` 之反斜線轉換依平台、差異同步之落點核對(R-FS-SYNC-PATH-01)、測試與對拍數字、已知缺口;接續輪 ws719b(同日,同一版發布)增目標內連結與整份複製來源連結之拒收(R-FS-SYNC-LINK-01).

### wsr1 修正輪(2026-11-27,主控任務 20261127030143;package.json version 1.9.81 之工作樹,未提交未發布)之現況分在下列各檔,驗證數字(全套、發布包配置、變異、複審)見本輪報告與各檔:

- `sgud/state/state_時間判斷與轉換.md`(新增): 第 428 項判斷與轉換不經本機時間往返,同批小項(包裝物件、`getltdtkeys`).
- `sgud/state/state_診斷與遮罩_第2輪.md`(置於該檔最前): 第 650 項遮罩器內建 JSON 跳脫形、第 621 項之核實與 `UND_ERR_SOCKS`.
- `sgud/state/state_瀏覽器函數.md`(置於該檔最前): 第 647 項 `domDragPreview` 補回 canvas 與 select、`_domCloneFix`.
- `sgud/state/state_事件派發.md`(新增): 第 599 項② R-EVEM-RAW-01 之 21 站判定與 5＋2 站待辦.
- `sgud/state/state_測試.md`(置於該檔最前): 第 599 項③ R-JUDGE-SOURCE-01 守門測試.
- 文件整理: 第 599 項① `sgud/rule/rulebook_data.md` 依類型拆為本檔＋`rulebook_excel.md`＋`rulebook_filetype.md`;經驗檔 `sgud/exp/experience.md` 之 2026-11-12～11-25 之 17 節抽至 `experience_20261127.md`;破壞性變更紀錄另開 `rulebook_breaking_84on.md`(第 84 項).

### wsr2 修正輪(2026-11-27,主控任務 20261127030143,B 輪;與 wsr1 同一次發布;package.json version 1.9.81 之工作樹,未提交未發布)之現況分在下列各檔:

- `sgud/state/state_判斷與轉型.md`(置於該檔最前): 第 663 項批 11——62 個轉型／編碼／字串／時間字串轉換類函數之 opt 讀取不拋錯、state 模式 9 站訊息固定詞彙、fs 列舉同步 6 函數讀鍵拋錯視為未給、新增對外函數 `getOptReader`(有限數字判斷不收錄)、`o2j` 取回原因範例;驗證數字(全套 34245／8／0、發布包配置同、修前紅、變異、複審)與已知缺口.
- `sgud/state/state_檔案系統列舉.md`: 已知缺口③(同步函數讀 `opt.levelLimit` 等拋錯)已處置.
- `sgud/state/state_事件派發.md`(置於該檔最前): R-EVEM-RAW-01 之 7 站(未套 5＋部分 2)處置落實(6 站經 `evEmit`、1 站刻意不套)、規則 2 涵蓋 Promise 鏈與 microtask.
- `sgud/state/state_診斷與遮罩_第2輪.md`: `ERR_SSL_PROTOCOL_ERROR` 已移除(NODE 集合限以 Node 或 undici 實證之代碼).
- `sgud/state/state_測試.md`(置於該檔最前): R-C1-HOSTILE-01 之 AST 守門(`optReadScan`).
- 文件整理(A 輪需裁示 ⑤): `sgud/state/state_dom與資料.md`(約 37.9KB)依功能類型拆為本檔＋`state_結構函數.md`＋`state_非計算類函數參數.md`;`sgud/rule/rulebook_diag.md`(單節 R-DIAG-01,約 52.7KB)依規則類型拆為本檔(規則 1~12)＋`rulebook_diag_ext.md`(規則 13~22、盤點、限制)＋`rulebook_diag_log.md`(測試、變更紀錄);節號與標題不變、內容逐字搬移,逐行驗證缺 0(`state_dom與資料` 非空 77 行、`rulebook_diag` 非空 60 行,新增之行僅標頭與說明).破壞性變更紀錄第 85 項附於 `rulebook_breaking_84on.md`.

### wsr3 修正輪(2026-11-27,主控任務 20261127121903;package.json version 1.9.82 之工作樹,未提交未發布)之現況分在下列各檔(驗證數字見該輪報告):

- `sgud/state/state_時間判斷與轉換.md`(置於該檔最前): 第 675 項 `getTimeBetween`／`getTimeObject` 不經本機時間(`_tz.parseWallUnit`)、`timemsTZ2past`／`expire` 之天周月年改日曆差(`_calDayDiff.mjs`)、同機制盤點(`addMonth` 窮舉無缺陷).
- `sgud/state/state_判斷與轉型.md`(置於該檔最前): 第 676 項 38 站＋`j2o` 之 catch 改固定詞彙(R-CATCH-TEXT-01,規則檔 `sgud/rule/rulebook_catch_text.md`)、5 函數之 opt 讀取不拋錯.
- `sgud/state/state_診斷與遮罩_第2輪.md`(置於該檔最前): 第 678 項遮罩器內建兩層 JSON 跳脫形(R-DIAG-01 規則 23,含評估數據與成本上限).
- `sgud/state/state_外部程序三函數輸入檢測.md`(置於該檔最前): 第 681 項 `execProcessKillPid` 於 Windows 自行 `spawn(windowsHide)`(R-EXEC-WINHIDE-01).
- `sgud/state/state_測試.md`(置於該檔最前): 第 676、681 項之守門(`catchErrTextScan`、`cpHideScan`、`catchSiteKit` 故障注入).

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
- 查詢埠之監聽者 `execProcessPortPids`／`execProcessPortPidsSync`(R-PORT-PIDS-01;含 wu312 改以 OS API、wu316 改 Reflection.Emit 兩段現況)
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
