# 規則帳本(測試檔結構)

索引見 `sgud/rule/rulebook.md`〈索引〉.全域測試規範見 skill role-coder-for-test §3、§4(共用層與輔助工具不帶 `.test.` 中綴且放 `test/tools/`).

## R-TEST-STRUCT-01 測試檔之間不得互相 import;`test/tools/` 之檔不得於載入時(頂層)註冊 describe、it、hook

- **依據**: 排程第 254 項(2026-11-02,ws265,主控任務 20261102014123):全套 `npm test` 通過數偶發少 3 案(22914／22917;皆 0 failing;缺的是 `blob2*` 家族 3 個案名各 1 次).wsemiA 報告 §5 已指出 `blob2b64.test.mjs` 被 6 個測試檔 `import`、其 `describe` 註冊 2 或 3 次(以 log 之 describe 次數得證);本輪重現並修正.
- **成因**: `test/blob2b64.test.mjs` 同時是測試檔(被 `test/*.test.mjs` 收進)與共用輔助(匯出 `getRes`,被 `blob2ab`、`blob2str`、`blob2u8arr`、`blobs2u8arrs`、`blobs2b64s`、`files2data` 六個測試檔 `import`).ESM 模組快取使一個模組在同一行程只求值一次,其頂層之 `describe('blob2b64', …)` 只在**該行程第一次載入該模組時**註冊(註冊進當時載入中之那個檔案之執行);`mocha --parallel` 把測試檔分派給 N 個 worker(預設 CPU 數減 1),**每個載入過這七個檔案任一個之 worker 各註冊並執行一次** `blob2b64` 之 3 案.故該 3 案之執行次數等於「分到這七檔之 worker 數」,隨每次全套之分派而異.
- **證據(修前,7 檔 `--parallel --jobs N`,各 5 次,腳本 `tmp/ws265/jobs-matrix.mjs`,已隨結案清除)**: 通過數 = 25 + 3×(N−1)——jobs 1→25、2→28、3→31、4→34、5→37、6→40、7→43;`--no-parallel` 為 25.修後(每種 jobs 各 5 次)一律 25.
- **規則**:
  1. 測試檔(`test/*.test.mjs`)不得 `import`(靜態、動態 `import()`、`require()`)另一個 `*.test.mjs`;共用者放 `test/tools/`(不帶 `.test.` 中綴),`getRes` 改置於 `test/tools/resKit.mjs`.
  2. `test/tools/*.mjs` 不得在頂層(第 0 欄)呼叫 `describe`／`it`／`before`／`after`／`beforeEach`／`afterEach`／`context`;須註冊者包在由測試檔呼叫之函數內(各測試檔各呼叫一次,如 `defineOptParam`、`diagSuite` 之現況).
  3. 以 `test/testStructure.test.mjs` 靜態釘住(掃 `test/` 與 `test/tools/` 全部檔案).
  4. **測試不得把行程層全域留在被改過之狀態**: 載入或執行會改動 `Error.prepareStackTrace`／`Error.stackTraceLimit`、`process` 監聽器、`globalThis` 屬性之相依(如 `w-package-tools` 之 `rollupFile` 打包會換掉 `Error.prepareStackTrace`)者,須於測試內(`before`／`finally`)先存後還原,不得靜態 `import`(載入即污染)又不還原;`mocha --parallel` 同一 worker 之後續測試會受影響(第 254 項同族,2026-11-02 `getUserAgentUmd.test.mjs` 污染 `maskDiagErr` 之 capi #14,全套連跑 3 次中 2 次紅).偵測法: 把疑似污染之測試檔與受害檔以 `mocha --no-parallel A B` 同一行程相接重現,再於子行程以 `Error.prepareStackTrace === 載入前之值` 等比對二分.
- **測試**: `test/testStructure.test.mjs`(4 案,含 pattern 之正反例);變異 6 項全擊殺(blob2ab 又 import `blob2b64.test.mjs`、工具檔頂層 `describe`／`it.skip`、pattern 不抓 `import()`／`require()`、掃描不含 `test/tools`).
- **不採**: 以測試跑 `mocha --parallel --jobs N` 驗案數恆定(測試內啟動 mocha,慢且巢狀);改以靜態結構檢查加報告內之 `--jobs` 矩陣與全套連跑證據.
- **變更紀錄**: 2026-11-02(ws265)新增本規則(僅測試目錄,無對外行為變更).

## R-TEST-BROWSER-01 真瀏覽器行為測試之基建: playwright-core(devDependencies)＋`test/tools/browserKit.mjs`,不依賴 `./dist`、不比標準圖

- **依據**: 排程第 642 項(2026-11-25): `domConvertToPic` 之測試原為空殼(`import` 被註解、只斷言 `1 === 1`),snapdom 升版無任何自動化保護.限制: wsemi 為 Level 3,**不得依賴 w-playwright(Level 3)或 w-package-tools-e2e(Level 4)**(依賴即須升 Level 而連帶全庫改名);故以外部套件 `playwright-core` 自建最小基建.
- **規則**:
  1. **依賴**: `package.json` 之 `devDependencies` 有 `playwright-core`(版本取同 w-playwright 所依者之同一範圍,現為 `1.65.1` 精確版);`dependencies` 不增.
  2. **瀏覽器之取得**(`browserKit.launchBrowser`): 先直接啟動 Playwright 受管之 headless shell,已安裝者不下載;錯誤訊息為 `Executable doesn't exist` 時才以 `playwright-core/cli.js install --no-remove --only-shell chromium` 安裝(子行程 `windowsHide: true`,`process.execPath` 執行,逾 `INSTALL_TIMEOUT`〔10 分鐘〕結束整個子行程樹並拋錯),裝完再啟動一次.**並行安裝由 Playwright 自身之目錄鎖序列化**(瀏覽器目錄內 `__dirlock`,`registry.install` 取鎖,重試約 10 分鐘;`playwright-core/lib/coreBundle.js` 之 `install`),共用其瀏覽器快取、不另設鎖.**取不到瀏覽器(離線、安裝失敗)即拋錯(fail-closed),不 skip**——skip 會使 passing 靜默少案而失去保護;離線環境預先安裝或設 `PLAYWRIGHT_BROWSERS_PATH`.不依 `dspec` 外部執行檔規格之 `fsEnsureBins`(該規格明列 playwright 受管瀏覽器為例外,由 playwright 統一處理).
  3. **頁面載入 wsemi 原始碼**: `page.route` 供應虛擬主機 `http://wsemi.test/` 之 `/src/*`、`/node_modules/*`(讀本庫實檔,限此二前綴並擋路徑跳脫)＋ import map 解析 `@zumer/snapdom`、`lodash-es`(新增 src 之裸模組相依時須補 `IMPORT_MAP`),模組以 `window.mods[名稱]`(命名空間)暴露;**不開埠、不連網、不依賴 `./dist`、不寫入本庫任何檔案**.跨源資源用另一虛擬主機 `CROSS_HOST`(`opt.crossRoutes`).
  4. **斷言為行為量測,不比標準圖**: 輸出尺寸、指定區塊之平均色與非白像素數、原始 RGBA 之透明度、同次執行內兩輸出之像素雜湊是否相同(`analyzePic`);snapdom 升版之反鋸齒差異不應使測試轉紅.
  5. **修前紅驗證**: `openPage` 之 `opts.overrides` 可以他檔取代某路徑之內容;`test/domConvertToPic.test.mjs` 讀環境變數 `WSEMI_DOMCONVERTTOPIC_SRC`(指向改前之 `domConvertToPic.mjs`)即改載該檔,供修前紅與變異驗證;未設時載本庫現檔.`snapdomFailStub.mjs` 以同法取代 snapdom 使截圖必定失敗.
  6. **清理**: 每案之 context 於 `afterEach` 關閉,瀏覽器於 `after` 關閉;結束後無遺留之 chrome／node 行程(實查).
- **盤點**: `Grep "browserKit" test/`(現只有 `test/domConvertToPic.test.mjs`);新增真瀏覽器測試檔沿用本基建,不另寫一份.
- **已知限制**: 首次取得瀏覽器須連網(Playwright 之 CDN);全套之 `--parallel` 下僅此一檔起瀏覽器.
- **變更紀錄**: 2026-11-25(t642)新增本規則.

## R-TEST-PERF-01 效能類測試不以牆鐘門檻: 以同一行程內兩種規模之行程 CPU 時間比(`test/tools/workScale.mjs`)或決定性指標(讀取次數、呼叫次數)斷言

- **依據**: 排程第 167 項(2026-12-03 升為中;ws836): `test/obj2u8arr.test.mjs`〈should merge many blocks in linear time〉以牆鐘 274ms > 200ms 失敗而擋下發布(全機 CPU 78%);全域技能 role-coder-for-test §8(計時器以事件同步、不以延時偵測;負載試驗為穩定之判準).
- **規則**:
  1. 受測者非計時器函數、而斷言「X 毫秒內完成」者(效能時限類),一律改為: ①**複雜度之相對比較**——同一行程內同一工作於兩種規模之行程 CPU 時間(`process.cpuUsage`,user+system)取多次最小值後之比值,上限取介於「正確實作之比值」與「被防之退化之比值」之間(例: 規模 ×8,線性約 8、平方約 64 → 24;與 length 無關者小 length 對大 length,正確約 1 → 20);或 ②**決定性指標**——輸入之讀取次數(Proxy 之 `get` 陷阱、getter 計數)、內建函式之呼叫次數(計數包裝),上限取規格之值加常數.不得只加大門檻、不得重試.
  2. **解析度**: Windows 之行程 CPU 時間以時鐘中斷為單位(實測一格 15000～16000µs),短於一格之工作常讀為 0;`floorUs × factor` 至少約 50000µs(3 格以上),且先實測正確實作之大規模讀值(須遠低於上限)、以變異實證被防之退化之讀值(須遠高於上限).單次耗時短於一格者改用 `avgCpuUs`(重複執行至累計約 8 格再取平均):單次讀值只有 0 或整格之倍數,無從比較.
  3. 量測順序: 子行程執行器內之小規模基準須排在 heap 量測之後(避免基準之配置汙染 heapMB 之斷言);既有之決定性斷言(heapMB、extMB、離開碼、calls、nReads、結果)一律保留.
  4. 計時器類函數(逾時、重試延遲、輪詢、等待上限、kill 逾時等,時間本身是規格)不在本規則,依 R-TRACE-01 與全域技能 §8(事件同步、假時鐘).
  5. **記憶體限額與 CPU 比分開量**(第 1493 項): 受測規模使堆積貼近 `--max-old-space-size` 時,GC(含其並行執行緒)之 CPU 時間計入行程而占大半,小規模則幾乎無 GC,比值被放大而隨全機負載轉紅.限額子行程只驗離開碼、結果、heapMB;CPU 比另以 `ARGV_SCALE`(`test/tools/workScale.mjs`)起子行程量.
  6. **案之時限與子行程時限**(第 1493、1522 項): mocha 於同步案結束時以實耗比時限,而 `spawnSync` 期間逾時計時器不能觸發,故各子行程皆未逾時而合計超過案之時限者,案仍判失敗,且只在全機忙碌時發生.
     - 一案依序起多個子行程者,案之時限不小於各子行程時限之和加 20000 毫秒;並行者(`Promise.all`)取最大者加 20000 毫秒.
     - 子行程數隨清單而定者,時限寫成算式(`this.timeout(zones.length * 60000 + 20000)`),清單增列時不必另改.
     - 一律調高案之時限,不調低子行程之時限;每處註明算法.
     - 只起 1 個子行程而餘裕未達 20000 毫秒者不在此限: 不會發生「各自未逾時而合計超過」.但案之時限仍不得小於該子行程之時限.
     - 盤點: `node test/tools/scanCaseBudget.mjs`(加 `--all` 連同其餘各案列出).以 AST 靜態判讀,有誤判,故只列清單供人工判讀,不作守門測試;新增會起子行程之案後執行一次,〈不足〉須為 0 或已註明於下列站點全集.
  7. **兩種規模取樣相同**(第 1522 項): CPU 比之受測規模與小規模須同樣取多次(至少 3 次)之最小值,輸入之建構不計入;只有小規模取最小而受測規模只量 1 次者,全機忙碌造成之膨脹只進分子,比值因而貼近上限.退化之實作每次都慢,取最小不會漏判.heapMB 只取第 1 次,其餘各次置於其後且先放開前一次之輸入.
  8. **單次耗時短、或受測者用到 `split`／`replace`／`match` 等正規表示式方法者,於獨立子行程量**(`runChildCase` 加 `ARGV_SCALE`):同一行程先跑過換掉 `RegExp.prototype.exec`、`flags`、`RegExp[Symbol.species]` 之測試檔後,即使已還原,V8 仍不再走快速路徑,耗時為 5～10 倍且比值不穩;`mocha --parallel` 之工作行程會接著跑別的檔,故只在整套時轉紅.
     - 實測(2026-12-27,`fsWinName` 之 160000 個 `/`):單獨 6.9 毫秒;同行程先跑 `chkOrmStr` 後 52 毫秒,`chkOrmData` 後 47 毫秒;整套中 62 與 148 毫秒而轉紅.存活物件多(堆積 300MB)不影響(7.8 毫秒).
     - 換內建方法之測試檔:`chkOrmData`、`chkOrmStr`(盤點:Grep `RegExp.prototype.exec =` 於 `test/*.test.mjs`).
     - 驗證方式:不只單獨跑該檔,另於同一行程依序跑 `chkOrmStr.test.mjs` 與該檔.
- **工具**: `test/tools/workScale.mjs`(`cpuUs`、`minCpuUs`、`minCpuUsAsync`、`scaleOk(small, big, factor, floorUs)` 回 `{ ok, msg }`);`test/tools/scanCaseBudget.mjs`(規則 6 之盤點,自測為 `test/scanCaseBudget.test.mjs`);既有同形寫法 `test/maskDiagText.test.mjs`、`test/getDiag.test.mjs`、`test/maskDiagErr.test.mjs`、`test/maskDiagCopy.test.mjs`(兩規模之 CPU 比)與 `test/clearXSS.test.mjs`〈cycle〉(CPU 絕對上限,舊寫法).
- **站點全集與判準(2026-12-03 ws836,盤點: Grep `ms <`、`dt <`、`Date.now()` 差、`performance.now`、`hrtime`、`cpuUsage` 於 `test/` 與 `test/tools/`)**:
  - 已套(同行程 15 處): `obj2u8arr`〈merge many blocks〉(256 對 2048 塊,24 倍,下限 16ms)、`isEmail`〈linear time〉(24 對 240 碼兩形,迴圈 20000 次,40 倍,4ms)、`isenum`〈E4b〉3 案(5000 對 50000,40 倍,4ms)、`iseint`〈I5b〉(六形合計,40 倍,4ms)、`chkOrmData` 4 案(原型方法數 4 對 400、類別實例對一般物件、DAG 8 對 20 層、稀疏陣列 length 1e5 對 1e7)、`chkReadable` 2 案(length 1e3 對 1e7;`maxReads` 改 `get` 陷阱計數 ≤ 1010)、`cvOrmFind` 2 案(共享參照深度 15 對 25;一般 find 之逐物件探針 `Map.prototype.has` 呼叫 0 次,對照 ≥ 100)、`objSortByKeys`／`treeToFilepath`〈fakes an Array〉(偽陣列 length 1e3 對 2e8／3e6).
  - 已套(子行程執行器 12 個 `it` 模板): `clearXSS`〈within 1000 ms〉、`color`、`objSortBy`、`objSortByKeys` 2、`replaceObj`(`test/tools/objIterG3Runner.mjs`)、`keysmat2ltdt`、`ltdtmerge`、`mat2ltdt`(`objIterG4Runner.mjs`)、`pmMap`、`pmSeries`(`pmObjLenRunner.mjs`)、`u8arr2obj` 2(`u8arrLenRunner.mjs`): 基準為同種類小 length(16),20 倍,下限 16ms;`clearXSS`〈deep〉(深度 n/10 對 n,30 倍,70ms)、〈DAG〉(500 對 1000 層,8 倍)(`clearXssWalkRunner.mjs`);`cvOrmFind`〈rejectedFast〉與 2420／2430／2439／2443(`cvOrmFindRunner.mjs` 之 `twinOf` 小規模,20～30 倍);`chkOrmData`〈stress input〉7 種(`chkOrmDataRunner.mjs`,小規模 1/10 或 1/100,8～30 倍).
  - 外審(sol)後追加之已套 4 處: `chkOrmData`〈成本(規則7)〉(原牆鐘每份文件 30µs → 與同一文件之 `JSON.stringify` 之 CPU 時間比,16 倍,兩側各 20000 次)、`cvOrmFind`〈cheap path for a single condition object〉(原牆鐘 4 倍比較 → 逐物件探針 `Map.prototype.has` 呼叫 0 次,對照 ≥ 1／≥ 4)、`clearXSS`〈cycle of 1000000 nodes〉(原 CPU 絕對上限 12s → 100000 對 1000000 節點之 CPU 比,40 倍)、`elemLevelRules`〈六-3〉(原 CPU 絕對上限 3s → 2000 對 20000 鍵之 CPU 比,40 倍);`cvOrmFindRunner` 之 twin 無「同路徑且較小」者(`dag:40`、`andlen:1001`、`str:5000000`)不比,由拒收訊息與 heapMB 負責(測試以清單釘住),CPU 與堆積之取樣緊接受測呼叫、不含結果檢查.
  - 刻意不套(計時器類,時間是規格): `alive`(未 clear 時行程結束,另有 `getActiveResourcesInfo` 之決定性檢查)、`domConvertToPic`(圖片等待上限)、`execCli`／`execProcess`(逾時)、`execProcessKillPidPosix`(ps 逾時)、`pmTimeout`、`fsDownloadFileVerify`(逾時與關閉等待)、`intInputHangG5`(延遲上限退回預設).
  - 已為兩規模之 CPU 比者(不改): `getDiag`、`maskDiag*`.
- **規則 6 之站點全集(2026-12-24,第 1522 項;盤點指令見規則 6)**: 677 檔、21563 個案與鉤子,其中會起子行程者 586 個.
  - 已套(17 檔 33 案): `chkOrmData`〈stress input〉、`cvOrmFind`〈reject arrays whose length reads 4294967295〉與〈treat length as an ordinary column name〉、`execProcessKillPid681`、`execProcessKillPidDecode` 3 案、`execProcessKillPidPosix`、`execProcessList`、`_execPortPidsOsApi` 3 案、`genClockTZ` 3 案、`fsDownloadFileVerify`、`fsEnsureBins`(並行)、`pmKeyMutex`、`elemLevelRulesB3` 4 案、`time864` 5 案、`dayCalc846`、`timeWallGap428`、`loadTrial` 3 案、`timeBetween675`〈前提〉.
  - 誤判 1 案: 其中 `timeBetween675`〈前提〉改後仍列〈不足〉——`runAll` 依時區快取,該案之 11 次呼叫只起 8 個子行程,時限以不重複之時區數計(500000 毫秒)已足夠.
  - 刻意不套 115 案(〈單一〉): 只起 1 個子行程而餘裕未達 20000 毫秒,多為經 `test/tools/` 內各子行程執行器之案.
  - 不適用 113 案(〈待判讀〉): 皆因其中有未給時限之子行程(建立目錄連結、改權限等短指令,或由案內事件收尾者),合計無從計算;已知時限部分之和皆未逾案之時限.
- **規則 7 之站點全集(2026-12-24,第 1522 項)**: 已套 `cvOrmFindRunner.mjs`、`chkOrmDataRunner.mjs`(回傳 `cpuBigs`,由測試斷言次數為 3 且 `cpuBig` 為其最小)、同行程而以 `minCpuUs` 預設次數量兩規模者.未套: `clearXssLenRunner`、`clearXssWalkRunner`、`objIterG3Runner`、`objIterG4Runner`、`pmObjLenRunner`、`u8arrLenRunner` 與 `objSortByKeys`／`treeToFilepath`〈fakes an Array〉(受測規模仍只量 1 次,現有餘裕較大),遇其轉紅或改到時依本規則改.
- **測試與證據**: 上列 21 檔綠(全套 35774 passing);變異 27 項全殺(平方 concat、規格原式之平方回溯正則、`/\s+$/` 去尾空白、合成平方工作、原型與種類記憶失效、共享參照展開、依 length 走訪、上限放寬、快路徑關閉;其中 `clearXSS`〈DAG〉與〈cycle〉之 memo 失效變異由既有之 heap／離開碼斷言殺死,CPU 比為備援);負載試驗(6 個壓力行程)見 ws836 報告.
- **已知限制**: length 家族之 `1e8`、`5e6` 等案,一般之依 length 走訪(1e8 次迴圈約 46ms)低於上限而抓不到,由 heapMB 與離開碼負責;`u8arr2obj`、`cvOrmFind` 部分案與 `chkOrmData` map／set 之 CPU 比無對應變異,實際攔住退化者為離開碼、逾時、heapMB、extMB 或結果斷言;`it` 標題之「within 1000 ms」等字樣未改(字面已過時).
- **變更紀錄**: 2026-12-24(第 1522 項)改寫規則 6(由「大於各子行程時限之和」改為「不小於其和加 20000 毫秒」,並定並行者之算法與盤點指令)、新增規則 7.`cvOrmFind`〈many〉受測規模之讀值由單次 188000～297000µs 降為 3 次最小 156000～234000µs(上限 900000µs),`chkOrmData`〈deep〉為上限之 0.18～0.28;變異 7 項(兩執行器各改回單次、各改取最大,及三種超線性之實作)皆判紅.2026-12-23(第 1493 項)新增規則 5、6: 發布前全套以 `clearXSS`〈100 萬層 obj〉比值超限(2703ms 對上限 2100ms)與 `randomCountZero`(一案 4 個子行程,時限 30 秒)轉紅,同一產品碼單獨重跑亦半數超限.已套規則 5: `clearXSS`〈deep〉5 種(比值由 16～38 降為 8～18,上限 30 不變)、`chkOrmData` 之 array 與 wide;平方級變異(每層多走堆疊之千分之一)之比值 32,仍判紅.`isEmail` 之迴圈由 100000 次增為 300000 次(小規模原常只有 1 格).32 處之餘裕已實測,其餘最高者 `cvOrmFind`〈many:99999〉0.49～0.73、`chkOrmData`〈deep〉0.31～0.60(限額下),未改.2026-12-03(ws836)新增本規則.

## R-TEST-CLEAN-01 起子行程之測試檔,清理暫存夾時須帶重試(2026-12-24)

- **規則**: 子行程以暫存夾為工作目錄,或執行檔放在其內者,被結束後作業系統仍短暫占用該夾,此時遞迴刪除得 `EPERM` 或 `EBUSY`.清理一律寫 `fs.rmSync(夾, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })`,不只試一次.斷言全過而收尾之鉤子轉紅,多為此因.
- **站點全集**: `execCli`、`execCliFailReason`、`execCliJsonFile`、`execCliSession`、`execKillAbsPath`、`execOwnOpt`、`execProcess`、`_execSpawnError`、`fsInvalidPath`、`fsLevelLimitOptPath`、`fsWriteBufferAtomic`、`fsWriteTextAtomic`(皆已套,共 29 處).
- **盤點**: 於 `test/` 找同檔內有 `cwd:` 與 `rmSync(…recursive` 而無 `maxRetries` 者;子行程不以暫存夾為工作目錄、也不在其內放執行檔者不在此限.
- **不可改以本庫之 `fsDeleteFolderSafe` 代替**: 其預設重試之總時間約 0.3 秒,且它本身是被測物.
