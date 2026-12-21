# 規則帳本:同步與非同步模式之統一

## R-SYNC-ASYNC-01 同一功能之同步與非同步模式以 `opt.useSync` 統一(預設 `false` 為非同步),不另立 `*Sync` 函數;舊 `*Sync` 名稱保留為薄包裝並於下一版移除

- 來源: 使用者裁示(2026-12-21)與主控規格〈同步與非同步模式之統一〉(S1～S10;下列「S 號」即其條號);排程第 1430 項(ws1430,單輪修正).
- 範圍(5 個功能、6 個對外函數): `delay`、`fsGetFileHash`／`fsGetFileHashCore`、`execProcessList`、`execProcessPortPids`、`execProcessKillPid`.
- 規則:
  1. **選項與預設(S1、S2、S3)**: 同一功能一個公開名,以 `opt.useSync` 選模式;預設 `false`(同前之非同步,即不帶 Sync 之同名函數原有行為);只讀 opt 之**自有**屬性,值須為原始布林 `true` 才走同步,`'true'`、`1`、`null`、`false`、包裝物件、讀取拋錯之存取器、繼承而來者一律取預設 `false`(讀取拋錯時不外拋).讀法: 有 `getOptReader` 者經 `rd('useSync', false, 布林檢測, …)`(`execProcessList`、`execProcessPortPids`、`execProcessKillPid`),`delay`、`fsGetFileHash`(Core)經共用之 `src/_readUseSync.mjs`(只讀一般物件之自有屬性,V4;不增 `opt.debug` 警告),不各寫一份.
  2. **單一實作(S8)**: 每個功能只有一份流程,兩模式只在「等待方式」與「失敗呈現」不同,不得為同步另寫第二份流程.擁有者: `delay` 之同步等待為 `src/_sleepSync.mjs`;`fsGetFileHash` 系為 `src/_fsGetFileHashRun.mjs`(`run(fp, opt, forceSync)`,對外函數、Core 與舊名皆經它);`execProcessList` 為 `src/_execProcList.mjs`(沿用 `_execPortPids` 之 `runCmd`／`runCmdSync`);`execProcessPortPids` 為 `src/_execPortPids.mjs` 之產生器流程 `flow()` 加 `driveAsync`／`driveSync` 兩個驅動器;`execProcessKillPid` 為 `src/_execKillFlow.mjs`(`killPid(fn, pid, opt, forceSync, prims)`,`prims.kill` 為非同步原語、`prims.killSync` 為同步原語,流程內不含 `child_process`).
  3. **成功值(S4)**: 兩模式之成功值相同,非同步以 Promise 包同一值: `delay` 為 `undefined`;`fsGetFileHash` 為雜湊字串;`execProcessList` 為程序陣列;`execProcessPortPids` 為 PID 陣列(`returnDetail: true` 為詳情物件);`execProcessKillPid` 為字串 `pid[N] killed`(`returnDetail: true` 為詳情物件).同步模式之回傳值不得是 Promise,非同步模式不得同步拋錯.
  4. **失敗(S5)**: 非同步為 reject 字串,同步為拋 `Error`,`message` 與非同步之 reject 字串逐字相同、保留 `code`;同步模式不得回 `false`／`null` 代替失敗.`returnDetail: true` 者查詢或殺程序之失敗回詳情物件(兩模式皆然),而參數無效(pid 非 1～2147483647 之整數、port 無效)仍依各函數既有通道失敗,且先於任何動作.
  5. **必須參數無效先於任何動作(S5 末句)**: 無效 pid／port 於兩模式皆在起任何子行程之前失敗(`execProcessKillPid` 以 `cp.spawn`／`cp.spawnSync` 次數替身證明 0 次).
  6. **預設逾時之差異(S9)**: `execProcessKillPid` 之同步預設逾時為 10000 毫秒(`_execKillKit.TIMEOUT_SYNC`),非同步維持原預設;JSDoc 兩者並列.
  7. **做不到即報錯(S6)**: `delay` 之同步模式於環境不可 `Atomics.wait`(瀏覽器主執行緒、無 `SharedArrayBuffer`)時拋固定訊息 `sync wait is not supported in this environment: Atomics.wait is unavailable`(`_sleepSync.MSG_SLEEP_SYNC`),不默默改走非同步.全庫 `Atomics.wait` 之呼叫站點只有 `_sleepSync.mjs`,`_fsSafe.sleepSync` 與 `delay` 同步模式共用同一份(R-FS-ATOMIC-01 規則 2 之同步等待,不另有第二處).
  8. **注入之 `opt.exec`(S6)**: 同步模式下回傳 Promise 者視為查詢失敗(不等待它,不於同步路徑內 `await`).
  9. **舊名(規格〈推行次序〉第 1 步,S1)**: `execProcessKillPidSync`、`execProcessListSync`、`execProcessPortPidsSync`、`fsGetFileHashSync`、`fsGetFileHashSyncCore` 保留為薄包裝,與新寫法呼叫同一實作(強制同步,不讀 `opt.useSync`),**回傳契約不變**(`execProcessKillPidSync` 成功 `true`、失敗 `false`;`execProcessListSync`、`execProcessPortPidsSync` 失敗 `null`;`fsGetFileHashSync(Core)` 照舊拋錯;一律不改為「新寫法之拋錯」);JSDoc 載明 `@deprecated 將於下一版移除,改用 <新寫法>` 與兩者之成功值、失敗呈現之差異.
  10. **不在範圍(S3 已合規、S7 不預先補)**: `fsCopyFile`／`fsCopyFolder`(含 Core)之 `opt.useSync`(預設 `true`)為既有契約,不變;`fsSyncFolderCore`(2 處)與 `fsGetFilesWithHashInFolderCore`(1 處)傳 `useSync: false` 給前者,屬該既有選項.`execCli`、`_execProcessCodec` 之 `spawnSync` 站點與本規則無關(不屬上列 5 個功能).
  11. **刻意之模式差異(S5 之例外,與 S6 之 `xxhash64`;已寫入決定紀錄與 ws1430 報告〈需裁示〉)**: `fsGetFileHash(Core)` 之無效 `opt.type`——非同步可收 `'xxhash64'`,同步不收(同步無 xxhash64 實作,指定 `xxhash64` 者依 S6 拋錯,不默默改非同步),故訊息所列之合法集合依模式而異(非同步 `invalid opt.type: must be 'xxhash64' or one of crypto.getHashes()`、同步 `invalid opt.type: must be one of crypto.getHashes()`);缺 `opt.fs` 方法之清單亦依模式而異(同步另需 `openSync`、`readSync`、`closeSync`).舊名之既有測試已釘此二處,新寫法照舊名.
  12. **同步之提醒(S10)**: 6 個對外函數之 JSDoc 皆寫明「同步模式期間整個執行緒不能處理其他事,一般情況用非同步;僅供行程之 exit、signal 處理器等不可非同步之處使用」(各 `*UseSync.test.mjs` 之 JSDoc 案以字樣釘住).
  13. **瀏覽器載入(任務要求,非規格條號)**: `delay` 在瀏覽器套件內,同步模式之實作 `_sleepSync.mjs` 只用 `Atomics`／`SharedArrayBuffer`,不匯入 node 專用模組;`toolfp` 打包產物於本批新增 `delay`、`isPathInside`、`fsRealPath`、`fsGetEntryKind`、`str2b64` 5 個匯出(供使用端低層級套件取用)後由 135090 增至 146933 位元組,於 Node 載入後五個功能兩模式皆可呼叫.
- 盤點指令(2026-12-21 實跑,工作樹含未追蹤之新檔,故加 `--untracked`):
  - `git grep --untracked -l "useSync" -- src` → **24 檔**,分類: ①新寫法對外 6(`delay`、`fsGetFileHash`、`fsGetFileHashCore`、`execProcessList`、`execProcessPortPids`、`execProcessKillPid`);②內部實作 7(`_readUseSync`、`_sleepSync`、`_fsGetFileHashRun`、`_execProcList`、`_execPortPids`、`_execKillKit`、`_execKillFlow`);③保留之舊名 5(`execProcessKillPidSync`、`execProcessListSync`、`execProcessPortPidsSync`、`fsGetFileHashSync`、`fsGetFileHashSyncCore`);④既有 `useSync` 預設 `true`: `fsCopyFile`、`fsCopyFileCore`、`fsCopyFolder`、`fsCopyFolderCore` 4;⑤內部呼叫端傳 `useSync: false`: `fsSyncFolderCore`、`fsGetFilesWithHashInFolderCore` 2(6+7+5+4+2＝24).新增含 `useSync` 之檔須對照本分類.
  - `git grep --untracked -n "@deprecated 將於下一版移除" -- src` → **5**(上列③,各一).
  - `git grep --untracked -n "Atomics.wait(new" -- src` → **1**(`src/_sleepSync.mjs:25`).
  - `git grep --untracked -n -E "cp\.spawnSync\(" -- src` → 4 處: `_execPortPids.mjs:456`(`runCmdSync`)、`execProcessKillPidSync.mjs:27`(Windows `taskkill`)與 `:48`(其他平台 `ps`)為本規則之同步原語;`_execProcessCodec.mjs:162` 為編碼探測,不屬本規則.
  - `git grep --untracked -n -E "runCmdSync|killSync|hashSync" -- src` → 17 處、6 檔(`_execKillFlow`、`_execPortPids`、`_execProcList`、`_fsGetFileHashRun`、`execProcessKillPid`、`execProcessKillPidSync`).
- 站點全集(2026-12-21): 統一之功能 5 組(對外 6 函數)、保留之舊名 5、私有同步原語 4(`_sleepSync` 之 `sleepSync`、`_execPortPids` 之 `runCmdSync`、`_fsGetFileHashRun` 之 `hashSync`、`execProcessKillPidSync` 匯出之 `killSync`;處置: 全部已套).
- 測試(皆走兩模式比對同一輸入: 有效、無效參數、執行失敗、逾時、`returnDetail`;斷言 S3～S5、同步不回 Promise、非同步不同步拋錯、`useSync` 之 `'true'`／`1`／`null`／拋錯存取器取預設、`onTrace` 事件型別與順序兩模式相同、舊名契約不變):
  - `test/delayUseSync.test.mjs`(34 案;以事件與不等式斷言,不比對確切毫秒;非 `Atomics.wait` 環境以替身拋錯驗證、`Atomics.wait` 站點只在 `_sleepSync.mjs` 之守門;另含 `_sleepSync` 傳給 `Atomics.wait` 之引數 18 案——以擷取替身逐值以 `Object.is` 釘住 17 種輸入之正規化結果與呼叫形狀,置於檔首使正規化破壞時先紅、不致掛在真等待;JSDoc 案釘住 S10 字樣)
  - `test/fsGetFileHashUseSync.test.mjs`(20 案;含同步模式 1 MiB 分塊之緩衝長度與 `readSync` 引數、回報位元組數之界線〔恰 1 MiB 可,多 1、負數、`NaN`、`null`、`undefined` 拒絕〕2 案)
  - `test/execProcessListUseSync.test.mjs`(18 案)
  - `test/execProcessPortPidsUseSync.test.mjs`(99 案;含輸入讀取順序、`useSync` 警告字樣與 `timeout` 警告之 tag)
  - `test/execProcessKillPidUseSync.test.mjs`(26 案;含流程層假原語之案、逾時值與警告字樣之逐值釘住、原語拋錯之明細、同步模式 POSIX 路徑之 `ps`／`kill` 引數、兩模式預設逾時、只殺本測試自起之程序樹、無效 pid 之 `cp.spawn`／`cp.spawnSync` 零次、流程檔不含 `child_process` 之掃描)
  - 工具 `test/tools/useSyncKit.mjs`(惡意 opt 集、兩模式驅動).
  - `test/fsSafeSharedRule.test.mjs`(同步等待之單一擁有者 `_sleepSync.mjs`;`_fsSafe` 匯入而非自持 `Atomics`).
  - 指令: `npx mocha --no-parallel test/delayUseSync.test.mjs test/fsGetFileHashUseSync.test.mjs test/execProcessListUseSync.test.mjs test/execProcessPortPidsUseSync.test.mjs test/execProcessKillPidUseSync.test.mjs test/fsSafeSharedRule.test.mjs --timeout 180000`.
- 已知限制: ①`delay` 同步模式期間整個執行緒不能處理其他事(計時器、I/O 回調、畫面),僅供行程之 exit、signal 處理器等不可非同步之處;②(已修,2026-12-21 主控)`delay` 以已撤銷之 Proxy 為 `opt` 時原於 `getTrace` 拋錯:`getTrace` 讀取拋錯改為視為未給(全部呼叫端一致);③`execProcessKillPid` 同步模式於 Windows 以 `taskkill`、其他平台以 `ps` 列舉程序樹再送訊號,與非同步之樹狀收尾同語意但不共用 `tree-kill`(R-EXEC-KILLTREE-01);④兩模式之失敗訊息逐字相同之例外見規則 11.
- 變更紀錄: 2026-12-21(ws1430)新增.非破壞性變更: 新增 `opt.useSync`,未給者行為同前;舊名之回傳契約不變;未列入 `rulebook_breaking*.md`.下一版移除舊名之待辦見 `sgud/state/state.md` 〈ws1430〉.
