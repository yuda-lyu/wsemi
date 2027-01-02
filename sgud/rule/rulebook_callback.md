# 規則帳本: 選填回呼之呼叫錯誤承接(R-CALLBACK-01,排程第 843、845 項,2026-12-04 ws867)

## R-CALLBACK-01 選填回呼之呼叫錯誤依其契約承接,函式庫自行消費之回傳值不得留下未處理之拒絕

背景: `isfun` 以 `typeof` 判定(第 836 項),`async function*`、已撤銷之函數 Proxy、`Symbol.toStringTag` 被覆寫之函數皆為函數;「選填回呼」(呼叫端可不給,給了由本庫呼叫)通過檢測後,呼叫仍可能拋錯、回傳拒絕中之 Promise,或回傳永遠為真值之 generator 物件.

### 規則(依回呼之性質分類;同一類全庫一致)

1. **觀察與診斷回呼**(`onTrace`、`funLog`、`onRetry`、`fsEnsureBins` 之 `onProgress`、`getDiag` 系之 `getDetail`／`secrets`／`when`、`getOptReader` 之 `check`): 拋錯與拒絕皆忽略,不中斷被觀察之函數.單一擁有者 `getTrace`、`_numOpt` 之 `warnOnce`、`getDiag`.
2. **串流與訊息回呼**(`execCli`／`execProcess`／`execCliSession`／`execCliJsonRpc` 之 `onStdout`、`onStderr`、`cbStdout`、`cbStderr`、`onLine`、`onExit`、`onNotify`、`onServerRequest`;`execCliJsonFile` 之 `onProgress`): 既有明文契約「拋錯不攔截,成為未捕捉例外」(`_callUser`,R-EXEC-FAIL-01 規則 12、R-PM-SETTLE-01 規則 2 之例外);本庫之累積、收尾照常.**async 回呼回傳之拒絕中 Promise 不接住**(Node 預設模式下未處理之拒絕即以未捕捉例外結束,與同步拋錯同一歸宿;接住並改拋會使只掛 `unhandledRejection` 之長駐服務由記錄變成當掉).
3. **事件監聽器內、回傳值由本庫消費之政策回呼**:
   - `domDragPointer.canPress`: 拋錯(含已撤銷之 Proxy)即不上鎖且外拋(既有明文契約);回傳 generator 物件視同拋錯,不上鎖並拋 `invalid opt.canPress: must not return a generator object`.
   - `domDragPointer.cancelTouchMove`、`domDragBarAndScroll.getHeighRatio`／`getWidthRatio`: 拋錯或回傳 generator 物件時用該回呼之預設值(`true`、`1`、`1`)續作,錯誤以微任務原樣重拋(`_callUser` 之 `callPolicy`／`rethrowLater`),使監聽器之其餘工作照常(否則 `pressBar` 不發而 `freeBar` 仍發,touchmove 不取消而拖曳被瀏覽器捲動中斷).
   - 上列回呼為 async 函數時: 拒絕以微任務重拋(不留未處理之拒絕);`canPress`／`cancelTouchMove` 之回傳 Promise 為真值、判定照舊(JSDoc 載明須同步),比例回調之回傳 Promise 以 1 計(原得 `NaN` 座標).
   - 無 `queueMicrotask` 之環境以 `setTimeout` 重拋.
4. **本庫自行消費或丟棄回傳值者,回傳之原生 Promise 被 reject 不得成為未處理之拒絕**: `domDetect.getSize`／`getBase`(視同拋錯而忽略)、`evEmit.funSettle`(忽略)、`evEmit.funEmit`(視同派發拋錯:`funSettle` 收到拒絕值並通報;回傳值仍原樣交回)、`strTruncate.funWithMsg`(視為無附註)、~~`verifyValue.funCustom`~~(已移除,排程第920項)、`filepathToTree.soryItems`(本函數照常以其錯誤通道拋錯)、`pmHook`／`pmHookReject` 之 `cb`(before: 其拒絕視同 cb 拋錯,交 afterCatch;afterCatch: 以該拒絕值 reject;afterThen: 由 `pm.resolve` 承接;**回傳**才採納,cb **同步拋出**之 Promise 照舊以該物件 reject 而不採納〔否則永不落定者懸置〕;`getData` 取 `data` 而捨棄 cb 回傳之 Promise 者另標記已處理)、`fsRenameFileSafe`／`fsRenameFolderSafe` 之 `opt.backupName`(回傳值非原始字串即拒收,拒絕另標記已處理).單一擁有者 `src/_pmMarkHandled.mjs`(`pmMarkHandled`、`pmOnRejected`、`isNativePm`;只認原生 Promise,不呼叫一般 thenable 之 `then`,同 R-PM-SETTLE-01 規則 9).
5. **述詞回呼回傳 generator 物件視為呼叫失敗**: `execCli.validate`(視同驗證失敗,stderr 前綴固定訊息)、`canPress`、`cancelTouchMove`、比例回調、`importResources` 之 `pathItem.func`(立即 reject `invalid pathItems.func: must not return a generator object`,不輪詢至逾次);判定單一擁有者 `src/_isGenObj.mjs`.`stopRetryIf`(`=== true`)對 generator 物件本即不通過;`waitFun` 之 `fun` 為必要參數(第 836 項定案之行為),不在本規則.
6. **同步運算回呼之同步拋錯沿函數之錯誤通道外拋**(使用端之錯誤原樣): `treeObj` 之 `hookFun`、`filepathToTree.soryItems`、`arrLookupByMaxmin.beforeAddResult`、~~`verifyValue.funCustom`~~(已移除,排程第920項)、`strTruncate.funWithMsg`.**無法呼叫之函數(已撤銷之 Proxy,以 `isUncallable` 於拋錯後判定)不以引擎原文外拋**: `strTruncate` 視為無附註(同 opt 不可讀之處置),其餘拋 `invalid <名>: must be a callable function`(`throwCallError`).回傳值為資料者(`hookFun`、`beforeAddResult`、`pmMap`／`pmSeries` 之結果、`evEmit` 之回傳值)原樣交呼叫端,含 Promise,其拒絕由呼叫端承接.

### 盤點指令

- 判定站點: `git grep -n -E "isfun\(" -- src`(含必要函數參數,屬 R-PM-ARG-01)
- 承接站點: `git grep -n -E "callUser\(|callPolicy\(|throwCallError\(|isUncallable\(|isGenObj\(|pmMarkHandled\(|pmOnRejected\(|pmOnSettled\(|isNativePm\(" -- src`
- 觀察與診斷: `git grep -n -E "getTrace\(|funLog" -- src`

### 站點全集與判準(2026-12-04;行號依本輪之工作樹)

| 類別 | 回呼 | 呼叫處 | 處置 |
|---|---|---|---|
| 觀察/診斷 | `onTrace`(各函數經 `getTrace`) | `getTrace.mjs:55` | 已套(修前即忽略) |
| 觀察/診斷 | `funLog`(警告) | `_numOpt.mjs` `warnOnce` | 已套: 以 `pm2resolve` 於當下同步呼叫而不等結果(2027-01-02,wl2135b;原以 `isThenable` 判定後呼叫其 `then`,回傳延遲執行之查詢建構器者即被啟動).測試 `test/funLogOutcome.test.mjs`: 8 個出口 × 13 種結果 |
| 觀察/診斷 | `funLog`(診斷)、`getDetail`、`secrets`、`when` | `getDiag.mjs`、`_diagKit.mjs` | 已套(修前即忽略/fail-closed) |
| 觀察/診斷 | `onRetry`、`fsEnsureBins.onProgress` | `fsDownloadFileVerifyCore.mjs`、`fsEnsureBinsCore.mjs` | 已套(修前即忽略) |
| 觀察/診斷 | `getOptReader` 之 `check` | `getOptReader.mjs` | 已套(修前即未通過) |
| 串流 | `onStdout`、`onStderr` | `execCli.mjs:233,254`、`execCliSession.mjs:403,418,466,474` | 刻意不套(規則 2,契約) |
| 串流 | `cbStdout`、`cbStderr` | `execProcess.mjs:345,369` | 刻意不套(規則 2) |
| 串流 | `onLine`、`onExit` | `execCliSession.mjs:269,368,379` | 刻意不套(規則 2) |
| 串流 | `onNotify`、`onServerRequest`、`onStderr` | `execCliJsonRpc.mjs`(經 Session) | 刻意不套(規則 2) |
| 串流 | `execCliJsonFile.onProgress` | `execCliJsonFile.mjs`(經 `_makeLineEmitter`) | 刻意不套(規則 2) |
| 檢視圖片 | `domShowImages.onImageError`(2026-12-29) | `domShowImages.mjs` 之 `genView` | 刻意不套(規則 2;由圖片元素之事件呼叫,拋錯為頁面之未捕捉例外) |
| 政策 | `canPress` | `domDragPointer.mjs:239` | 已套(generator 物件;拋錯為既有) |
| 政策 | `cancelTouchMove` | `domDragPointer.mjs:318` | 已套(本輪) |
| 政策 | `getHeighRatio`、`getWidthRatio` | `domDragBarAndScroll.mjs:149,150` | 已套(本輪) |
| 述詞 | `execCli.validate` | `execCli.mjs:394` | 已套(拋錯/reject 為既有,generator 物件本輪) |
| 述詞 | `stopRetryIf`、`beforeRetry`、`opt.exec` | `execCli.mjs`、`_execPortPids.mjs` | 已套(修前即承接) |
| 述詞 | `importResources` 之 `pathItem.func` | `importResources.mjs`(載入事件內) | 已套(拋錯/reject 為既有,generator 物件本輪) |
| 消費 | `domDetect.getSize`、`getBase` | `domDetect.mjs:141,216` | 已套(拒絕中之 Promise 本輪) |
| 消費 | `evEmit.funSettle`、`funEmit` | `_evEmitCore.mjs:109,136`(2026-12-09 自 `evEmit.mjs` 分出) | 已套(本輪) |
| 消費 | `strTruncate.funWithMsg` | `strTruncate.mjs:80` | 已套(拒絕本輪;拋錯沿通道) |
| 消費 | ~~`verifyValue.funCustom`~~ | (已移除) | 站點不存在(`verifyValue` 於排程第920項子項2移除) |
| 消費 | `filepathToTree.soryItems` | `filepathToTree.mjs:1055` | 已套(同上) |
| 消費 | `pmHook`／`pmHookReject` 之 `cb` | `pmHook.mjs:294,314,325`、`pmHookReject.mjs:116` | 已套(本輪) |
| 消費 | `fsRenameFileSafe`、`fsRenameFolderSafe` 之 `opt.backupName` | `_fsSafe.mjs` 之 `backupPathOf` | 已套(回傳值非檔名即拒收,原生 Promise 另標記已處理;`test/fsRenameFileSafe.test.mjs`、`test/fsRenameFolderSafe.test.mjs`) |
| 資料 | `treeObj` 之 `hookFun` | `treeObj.mjs`(入口包裝一次) | 已套(規則 6,無法呼叫者固定訊息) |
| 資料 | `arrLookupByMaxmin.beforeAddResult` | `arrLookupByMaxmin.mjs` | 已套(規則 6) |
| 資料 | `pmMap`／`pmSeries` 之 `fun`、`cache.set` 之 `fun` | `pmMap.mjs`、`pmSeries.mjs`、`cache.mjs` | 已套(修前即以 Promise 鏈承接) |
| 非回呼 | 注入相依(`fs*Core` 與 `fsDownloadFileVerify`／`fsEnsureBins` 之 `opt.fs`、`path`、`createHash`、`pipeline`、`spawn` 等) | 各 Core | 不屬本規則(以注入同步型 `fs` 為契約;傳入 async 版之方法屬用法錯誤) |
| 必要函數 | `pmQueue`、`pmThrottle`、`debounce` 等之任務、`arrReduce`／`objSortBy` 之 `fun`、`domDetect` 之元素函數 | — | 不屬本規則(R-PM-ARG-01) |

不含回呼、`isfun` 只用於探測原生能力或第三方模組者(`_getHtmlToText`、`_getDiff2Html`、`_filterXSS`、`_dayjs`、`getUserAgent`、`domIsVisible`、`domIsRendered`、`domRenderMarkdownMind`、`domDrag` 之 `performance.now` 等)不列.

### 測試

- `test/callbackErrors.test.mjs`(規則 3~6 與 `importResources` 之 length)、`test/domDetect.test.mjs` 之 `getSize`／`getBase` 拒絕案;共用工具 `test/tools/callbackKit.mjs`(攔重拋、收集未處理拒絕;mocha 對案內 `unhandledRejection` 不判失敗,故自行收集).
- 指令: `npx mocha --no-parallel test/callbackErrors.test.mjs test/domDetect.test.mjs --timeout 60000`.

### 已知限制

- 規則 2 之串流回呼 async 拒絕未承接(刻意).
- 注入相依(`opt.spawn` 回傳 Promise、`opt.fs` 之 async 版方法)之拒絕未承接(屬注入用法錯誤,未改).
- `domDetect` 之元素函數(必要參數)回傳拒絕中之 Promise 未承接(不屬本規則).
- `getTrace`、`onRetry`、`fsEnsureBins.onProgress` 以 `r.catch` 掛處理器,原型被設為 null 之原生 Promise 不標記(極端用法,未改).
- `pmHook` 之 `cb` 回傳永不落定之 Promise(before、afterCatch)使本 Promise 不落定.
- `importResources` 以 Proxy 之 `ownKeys` 隱藏索引鍵並少報 `length` 者無從偵測(`length` 檢核之規則與全站點見 R-ARRAY-LENGTH-01).

### 變更紀錄

- 2026-12-04(ws867): 新增本條;修 `pmHook`／`pmHookReject`(第 845 項①)、`domDragPointer`、`domDragBarAndScroll`、`domDetect`、`evEmit`、`execCli`、`strTruncate`、`verifyValue`、`filepathToTree`、`treeObj`、`arrLookupByMaxmin`、`importResources`(`func`);外審(neon)9 條實作面發現:async 政策回呼之拒絕、`importResources` 索引鍵上界(本輪引入之回歸)、pmHook 拋出 Promise 之懸置(本輪引入之回歸)、`getData` 捨棄之 Promise、`evEmit` 兩次讀取、`func` 之 generator 物件已修;`strTruncate` 同步拋錯維持外拋、`fsEnsureBins.opt.spawn`(注入相依)與 `domDetect` 元素函數(必要參數)不改;破壞性變更第 107 項.
