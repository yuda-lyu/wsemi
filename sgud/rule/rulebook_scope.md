# 規則帳本:收錄判準

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## R-SCOPE-01 收錄判準:函數須符合其一才收進 wsemi(使用者 2026-11-01)

本節之 〈各條目全標題〉 已分冊,所在之檔見 `rulebook.md` 之索引.

- **規則**:新增函數(或擴充既有函數之語意)須符合其一:①兩個以上自有套件實際共用(附使用端 `file:line` 全集);②基於本套件既有函數或家族之延伸(附延伸自何者,例:`fsWriteText` 加原子寫入、`execCli` 家族加結果走檔案之變體);③與領域無關之常見處理函數,且本套件無等價者(附 `Grep src/` 之查核).
- **不收**:單一套件專用者;帶領域語意者(AI、管線、抓取、資料庫、通知通道,歸 w-dispatch-ai、w-data-pipeline、w-fetch-web、w-orm-* 等);行程層政策與設定載入慣例(屬應用層);與既有函數重複者(改用既有).
- **處置**:收件(含主控轉交之建議)先判本條;不符者回覆理由與建議落點,不實作.已收而事後僅剩單一使用端者不主動移出,但不再擴充其語意.
- **why**:使用者:「否則就會變成一堆下游自有套件把函數往wsemi塞, 這樣wsemi就會變大雜燴」.跨套件全文見主控 dspec 之〈wsemi 收錄原則〉.
- **已收清單**(依本條判定後收錄者,附依據;新增時附於此):
  - 2027-01-03(使用者 2027-01-02 裁定): **收** `fsAcquireLock`(判準 1: 7 個自有套件各自以鎖檔、心跳或行程編號推論存活)→ `rulebook_lock.md` R-FS-LOCK-01;`fsDeleteByRule`、`genTmpNameRule`(判準 1: 多個套件各自清理過期檔與殘留暫存檔;判準 2: 延伸 Safe 系之暫存名)→ `rulebook_fstmprule.md`;`isPublicIp`(判準 1: 兩個以上套件各自維護位址清單)→ `rulebook_publicip.md`;`fsFindPkgRoot`(判準 1: 8 個套件各寫一份)→ `rulebook_fspath.md` R-FS-PKGROOT-01;`getWinSysExe`(判準 1;判準 2: 內部既有之單一實作對外)→ `rulebook_execopt.md` R-EXEC-ABSPATH-01 規則 7.
  - 2026-12-29(使用者裁定): **收** `isThenable`(判準 1: 15 個套件共 26 處各自手寫「有 `then` 函數者」之判定,寫法不一;判準 2: 延伸 `ispm`,該函數只認原生 Promise 之標籤,不能代替)→ `rulebook_judge_kind.md` R-THENABLE-01.
  - 2026-12-24(使用者裁定): **收** `fsAppendLine`、`fsAppendLineCore`(判準 1: 多個使用端各自寫「看檔尾有無換行再附寫」;判準 2: 延伸 `fsWriteText`／`fsWriteTextCore`)→ `rulebook_fswrite.md` R-FS-APPEND-LINE-01.
  - 2026-12-24(使用者裁定): **收** `mdTable`、`mdQuote`、`mdCode`、`mdCodeBlock`、`mdGetSections`(判準 1: 表格、引用區塊、行內程式碼、程式碼區塊、依標題切章各有多個使用端手寫;判準 3: `src` 內無等價者);**不收**: 把文字放成單獨一行者(以 `strOneline` 套在值上即可)與公開之儲存格跳脫函數 → `rulebook_md.md`.
  - 2026-12-23 ws1526(Gitea #402、#403,使用者與主控裁定): **收** `fsReadJsonCore`、`fsWriteJsonCore`(判準 2: `fsReadJson`、`fsWriteJson` 之可注入版本,同 `fsReadTextCore`／`fsWriteTextCore` 之例)、`genFspObj`(判準 2: 延伸 `fs*Core` 之注入介面與 `domDropFiles` 之回傳)→ `rulebook_fsbrowser.md`.
  - 2026-12-22 ws1443(排程第 1443 項,主控裁定、使用者 2026-12-22 定名稱與用途): ①**收** `cvErr`(判準 1: w-comor-hapi、w-comor-mqtt、w-comor-socketio、w-comor-websocket 四套件各自之 `packErr`〔`src/WComor*Server.mjs`〕;判準 2: 組合既有 `isErr`、`getErrorMessage`、`maskDiagErr`,不另寫序列化)→ `rulebook_cverr.md` R-CV-ERR-01;②**收** `getOptReader` 之 `ropt.removed`(判準 1: w-scan-dep `src/scanOpt.mjs`、w-scan-stress `src/WScanStress.mjs`、w-data-html-minify `src/WDataHtmlMinify.mjs`、w-package-tools-e2e `src/assertBaselineMatch.mjs` 各自寫一份「已移除之鍵,給了即拒」;判準 2: 延伸 `getOptReader`)→ `rulebook_optreader.md` R-OPT-READER-01 規則 20.
  - 2026-12-09 ft1209c(排程第 1038 項 C1,主控裁定): **收** `isArrOrTypedArr`(判準 1: 四個使用端各自手寫之判定式逐字相同——`Array.isArray` 或非 `DataView` 之 view;判準 2: 延伸 `isarr` 家族)→ `rulebook_judge_nothrow.md` R-JUDGE-NATIVE-01.
  - 2026-11-27 wsr2(排程第 663 項,主控派工「評估公開 opt 讀取函數」「評估原始 number 且有限之判斷函數」): ①**收** `getOptReader(tag, opt)`(判準 1: w-gis `geojsonToMultiPolygon.mjs:29`、w-ftp `downloadViaTemp.mjs:57`、w-dwdata-ftp `_optReader.mjs:54` 三套件語意相同;判準 2: 延伸 `_optVal` 之警告出口至任意種類;判準 3: 內部 203 處手寫)→ `rulebook_optreader.md` R-OPT-READER-01;②**不收** 「原始 number 且有限」之判斷函數(語言原生 `Number.isFinite(v)` 即此語意,單一使用端 w-gis `isCoord`,非既有函數之延伸).
  - 2026-11-01 wsemi41(Gitea #41,使用端自執行殼抽提,主控裁定): ①`genClockTZ`(顯式時區時鐘;②延伸 `now2str` 家族＋①w-dispatch-ai 要求注入之 `stamp`／`getDate`、w-data-pipeline #39 `createLogger`;`createTime` 之預設時區 `'Asia/Taipei'` **不收**,屬專案群慣例)→ `rulebook_clock.md` R-CLOCK-01.②`execCliJsonFile`(結果走 JSON 檔之 CLI 執行;②`execCli` 家族之變體＋①w-knowledge-capture、使用端;逐行切分器 `_makeLineEmitter` 為**內部模組不匯出**,單一使用端)→ `rulebook_execfile.md` R-EXEC-JSONFILE-01.③`fsWriteTextAtomic`／`fsWriteTextAtomicCore`(原子寫檔;②延伸 `fsWriteText`＋①5 個使用端;**採信封式**,`fsWriteText` 不改)→ `rulebook_fs.md` R-FS-ATOMIC-01.④`execCliFailDetail`(`execCli` 結果之失敗摘要;②＋①三個自有套件使用)→ `rulebook_execfile.md`.**不收**(同案已裁): `readJson`／`writeJson`(與 `fsReadJson`／`fsWriteJson` 重複)、`queueAge`、`firstLineClamp`(單一套件專用).

各條目全標題:
