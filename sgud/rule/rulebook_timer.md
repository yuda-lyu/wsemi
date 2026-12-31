# 規則帳本(計時器、佇列與 Promise 流程)

本檔自 `sgud/rule/rulebook.md` 搬移而來(2026-10-28 整理,wsemi-run08):各節之節號與標題不變、內容逐字未動;全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

2026-10-29(wsemi-run10)再整理: R-TRACE-01 移至 `sgud/rule/rulebook_trace.md`(節號與標題不變、內容逐字搬移).

本檔於 2026-12-30 續拆為 `rulebook_timer.md`(本檔)、`rulebook_pm.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

## R-TIMER-RELEASE-01 回傳事件物件且持有重複計時器者須可釋放

- 規則:
  1. 回傳事件物件(evem)且由實例持有重複計時器(setInterval)之模組,須提供公開之 `ev.clear` 釋放:清除計時器、取消已排定而未發出之事件計時器,其後不再發出事件,可重複呼叫不拋錯.內部骨架 `_detector` 用 `dispose`,不對外.
  2. 計時器為惰性建立者(如 alive 之 trigger 會重建偵測 interval),釋放須為終態:其後之觸發不建立計時器、不發事件,需重新偵測者另建實例.否則停止後才到之觸發會再撐住行程.
  3. 釋放途中可能由監聽器呼叫(派發中重入),逐筆派發之迴圈每次派發後須檢查已釋放並立即停止.派發前執行到之使用端程式(`onTrace` 之回調、複製資料時之存取器)亦可呼叫釋放,故派發前須再檢查一次,已由 `clear` 回傳之單元不得再派發.
  5. **非同步之一輪於釋放後才接續者**(2026-12-25): 等待檔案讀取、雜湊、去除抖動或使用端之 `msg.pm` 之後,通報、派發、寫紀錄檔之前各查一次已釋放之旗標,已釋放即停止.寫紀錄檔會重建使用端於 `clear` 之後刪除之紀錄資料夾,故 `msg.pm` 於釋放後才 settle 者不更新紀錄;再次啟動時會再派發同一檔(JSDoc 已載).
  4. 釋放本身不發事件;使用端需補發者由回傳值提供(alive.clear 回傳已發出 enter 且尚未 leave 之 `[{ key, data }]`),回傳值與同族不同時須於 JSDoc 寫明.
- 盤點指令: `git grep -l "evem()" -- src`,對所得各檔以 `git grep -n -E "setInterval\(|ev\.(clear|dispose|off)\s*=" -- <檔>` 比對有無釋放.
- 站點全集與判準(2026-10-13 盤點,src 內 setInterval 共 17 處):
  - `src/alive.mjs`: 已套(2026-10-13 新增 clear,終態、回傳已 enter 者、逐出迴圈重入防護;2026-12-24 起另有: 單元數以計數器累計而不逐次列舉全部鍵,同時進出 n 個單元之耗時與 n 成正比;`leave` 事件、`get`、`clear` 之資料逐單元以同一函數 `copyData` 複製,複製拋錯者該單元之資料為 `null`,不拋錯、不影響其他單元與偵測之停止).
  - `src/cacheSt.mjs`、`src/fsTask.mjs`、`src/fsWatchFile.mjs`、`src/fsWatchFolder.mjs`、`src/domDetect.mjs`(2 處): 已套(ev.clear).規則 5 之旗標(`cleared`)另含 `src/fsTaskCp.mjs`、`src/fsEvem.mjs`(計時器在其所用之 `fsWatchFile`、`fsWatchFolder` 內);chokidar 之 `close()` 同步移除全部監聽器,故此四者只有「觀察回調內呼叫 `clear`」與 `fsTaskCp` 去除抖動中之一輪須自行判定.
  - `src/domIsStable.mjs`(event 模式): 經 `_detector` 之 dispose,已套.
  - `src/domDropFiles.mjs`: 僅一次性 setTimeout,釋放為 `off`(DOM 監聽),不適用.
  - `src/pmThrottle.mjs`: 事件物件只在內部使用、不回傳,不適用.
  - debounce、domAlert、domDragPreview、domFadeIn、domFadeOut、domTooltip、pmDebounce、waitFun: 不回傳事件物件且有自行 clearInterval 之路徑(做完即停),不適用.
- 已知限制: (2026-10-13 已修,見 R-KEYMAP-01)alive 之佇列原為一般物件.
- 測試: `test/alive.test.mjs`(範例 test1 序列不變、test2 clear 範例、clear 段 9 項:回傳已 enter 者、立即 clear 取消 enter、只回傳已 enter、離開後再觸發未 enter 不回傳、重複呼叫、clear 後 trigger 無效、enter 派發中 clear、leave 派發中 clear 不拋錯並停止本輪、子行程驗無遺留計時器且立即結束).指令: `npx mocha --no-parallel test/alive.test.mjs --timeout 180000`.子行程查 `process.getActiveResourcesInfo()` 須於呼叫 clear 之計時器回呼結束後(setImmediate)再查.2026-12-24 增〈now〉7 案(同時進出與再進入時每筆事件之單元數、特殊鍵名、停止後重新計數、`onTrace` 之 enter 與 leave 回調及資料存取器內呼叫 clear 三案、大量單元之耗時隨個數線性〔以同機之小量基準換算〕)與〈data〉4 案(不可複製者恰派發一次 leave 且資料為 null 而後停止偵測、子行程無未捕捉例外、`get` 與 `clear` 只有該單元為 null、各種可複製值與函數、Error、Promise 之參照).
- 變更紀錄:
  - 2026-10-13: 依 w-serv-broadcast 之建議wsemi修正.md,alive 新增 clear;原版一次 trigger 即撐住行程至 timeAlive 後(預設約 10016ms 才結束),改版於 100ms 時 clear 後行程隨即結束(自啟動起約 108ms);變異測試 8 項皆被抓到.同日修 evEmit 說明之 `evEmitDefer` 為 `evEmitDelay`.
  - 2026-12-24(晚於 1.9.125): alive 每派發一筆即以 `size(q)` 列舉全部鍵,大量單元同時進出之耗時與個數平方成正比,改為計數器;複製不可複製之資料原會於計時器回呼內拋出未捕捉例外,改為 `null`;`onTrace` 或資料之存取器內呼叫 clear 後仍派發已由 clear 回傳之單元,改為不派發.變異 14/14 殺.

## R-PM-ARG-01 計時與流程函數之函數參數檢測、importResources 之 pathItems 檢測(排程第 492 項第 6 批,ws492g,2026-11-18)

依 dspec〈輸入參數之檢測機制〉§11(使用者 2026-11-16「W-15：甲」,推翻 2026-10-16 裁示 U2 之「其餘寫入 JSDoc」;`importResources` 為第 4 批交件時主控裁定併入),依參數性質分三種處理;`R-PM-SETTLE-01` 規則 12 隨之改寫.

- 規則:
  1. **①建立物件或立即啟動之參數**(必須參數): 無效即於呼叫當下**同步**拋 `Error('invalid fun: must be a function')`(V19 固定格式,不回顯值),**先於任何副作用**(不啟動計時器、不通知 `onTrace`、不輸出 `opt.debug` 警告、不建立實例): `setTimeoutHp`、`setIntervalHp`、`cacheBd` 之 `fun`;`pmHook`、`pmHookReject` 之 `fun`(不再回 `null`).`fun` 之檢測須置於 `optVal`(opt 解析會輸出 `opt.debug` 警告)之前.`pmHook`／`pmHookReject` 之 `cb` 為選填之回調,非函數依 K3 視為未給(改用空回調).
  2. **②執行期提交之工作**: 無效即以固定訊息 reject 該工作,**不同步拋錯**、不影響佇列中其他任務: `pmQueue`、`pmThrottle` 之任務 reject `'invalid fun: must be a function'`(pmQueue 照常排入,輪到時 reject,takeLast 下非函數為最後一筆時其前之任務照常被取消;pmThrottle 不排入,立即 reject;**`pmThrottle` 於執行點(計時器回呼內)再以 `isFunSafe` 驗**〔ws492g2 第 1 點〕: `run()` 通過檢測後、輪到執行前才被撤銷之函數 Proxy,不呼叫、以同一固定字串 reject 該任務,佇列續行、`running` 釋放、計時器照常停止,不得於計時器回呼內外拋;`run` 之參數名為 `fun`,與訊息之名稱一致〔V19〕);`pmKeyMutex` 之 `fn` 立即 reject `'invalid fn: must be a function'`,**不排入該 key 之佇列**(不等同 key 前面之任務,不動 `chains`、`counts`;原為排隊輪到時以引擎原生 `TypeError` reject).
  3. **③清單之元素**: 維持「視為未給」: `pmChain` 之非函數元素略過(前一結果原樣傳下去;**元素以 `isFunSafe` 判定,與 `pmMap`／`pmSeries`／`pmQueue` 同一判準,async generator 函數與已撤銷之函數 Proxy 亦略過**〔ws492g2 第 4 點,原交 `then` 呼叫〕)、`pmMap`／`pmSeries` 之非函數 `fun` 視為未給(`rs` 之元素原樣作為結果);`pmMap.fun`、`pmSeries.fun`、`pmChain.initial` 於 JSDoc 標為選填(`[fun]`、`[initial=null]`).
  4. **函數判定一律經 `isfun`**(2026-11-19 ws492i 起: `isfun` 本身判定拋錯即回 `false`,不再有內部 `_isFunSafe`;`src/_isFunSafe.mjs` 已移除,各站點改回 `isfun`; async generator 函數同為 false): 已撤銷之 Proxy(物件或函數)使 lodash `isFunction` 拋 `TypeError`,舊 `isfun` 直接用時 reject 通道之函數(pmThrottle、pmQueue 佇列監聽器)會改為同步外拋或使任務與其後任務懸置、建構通道之函數洩漏原生訊息(V19、V20);現 `isfun` 對其回 `false`,各站點依自己之失敗通道處理,行為同 `_isFunSafe` 時期.〔歷史: ws492g 時 `isfun` 不改(使用者 2026-10-16 裁示 10),故另設 `_isFunSafe`; 使用者 2026-11-16 批 6 裁定③ 改判斷函數不應拋錯,ws492i 落實.〕
  5. **`importResources(pathItems)`**(回傳 Promise,失敗通道為 reject): `pathItems` 為「非空字串、一般物件,或其陣列」;**於進入時一次讀取並驗證全部項目,先於任何載入與 `_paths`／`_pathItems` 之登記**(含無效項目之前之有效項目亦不載入),其後只處理新建之副本(`{ path, type, func }`),**不改寫呼叫端傳入之陣列與物件**(V9;原會把字串項目換成 `{ path, type }`、補 `type` 欄位,凍結之輸入於嚴格模式拋錯),每個屬性只讀一次、讀取拋錯(存取器、已撤銷之 Proxy)視為無效(V11).`path` 須為非空字串;`type` 只有未給(`undefined`)、`null`、`''` 視為未給而依副檔名推斷(`.js`、`.css`),給了須為 `'js'` 或 `'css'`(區分大小寫;`false`、`0`、`NaN` 等假值亦無效;**明示之 `type` 優先於副檔名**,如 `{ path: 'x.js', type: 'css' }` 以 link 載入),推斷不出者無效;`func` 為選填,非函數依 K3 視為未給(**載入事件內之判定亦經 `isfun`**〔ws492g2 第 2 點,原 `isFunSafe`,ws492i 起改回 `isfun`〕: 進入後才被撤銷之函數 Proxy 視為未給,該資源照常完成,不得於事件回呼內外拋而使 Promise 懸置或 `_paths` 卡在載入中).無效以固定字串 reject(`invalid pathItems: must be …`、`invalid pathItems[<i>]: must be …`、`invalid pathItems[<i>].path: must be a non-empty string`、`invalid pathItems[<i>].type: must be one of 'js', 'css'`〔S3〕、`invalid pathItems[<i>].path: must be a path ending with '.js' or '.css' when type is not given`),不含輸入值(V20),**不再 `console.log` 回顯 `type`**;空陣列不載入任何資源而 resolve 空陣列.
- 盤點指令(ws492i 起): `git grep -n -E "isfun\(" -- src/{setTimeoutHp,setIntervalHp,cacheBd,pmHook,pmHookReject,pmQueue,pmThrottle,pmKeyMutex,pmMap,pmSeries,pmChain,importResources}.mjs`(判定之單一出處為 `isfun`,現 17 站: setTimeoutHp、setIntervalHp、cacheBd、pmChain、pmQueue、pmKeyMutex、pmMap 各 1,pmHook、pmHookReject、pmSeries、pmThrottle〔入口與執行點〕、importResources〔項目讀取與載入事件〕各 2);反向: `git grep -n -E "isFunSafe" -- src` 應為 0(內部模組 `_isFunSafe` 已移除).
- 站點全集與判準(2026-11-18): 已套 12 函數(上列規則 1~3、5);**刻意不套**: `pmDebounce`、`debounce`(回 undefined 並經 `getDiag` 記錄,屬 C14 之另一約定,未列入 W-15)、`pmConvertResolve`／`pm2resolve`(本即建立時同步拋 `Error('fn is not a function')`,訊息格式列待裁示)、`waitFun`(reject 字串 `'waitfunction需輸入函數f'`,同上)、`cache`(`fun` 非函數視為回傳 undefined 之空函數,2026-10-16 既定)、`cacheSt.setWithFree`(原生 TypeError)、`domVirtualCreate`／`domVirtualCreateQueue`(內部使用者).
- 測試(上列 13 檔共 222 → 241 案,淨增 19〔含 `_isFunSafe` 3〕,另改寫既有案〔契約改變,性質保留〕約 15 案;對 `git archive HEAD` 之 `src` 副本逐檔獨立 mocha: 12 檔 23 案紅,`_isFunSafe` 3 案因模組不存在而載入失敗):
  - `test/isfun.test.mjs`(ws492i 起收納原 `test/_isFunSafe.test.mjs` 之 3 案並增判斷函數不拋錯各案)、`test/setTimeoutHp.test.mjs`／`test/setIntervalHp.test.mjs`(各「非函數」案: 12 值 × 計時器啟動點替身計數 0、`onTrace` 無事件、`opt.debug` 無警告、無記錄,含有效 fun 之陽性對照;到期時才變為無法判定者之防禦路徑改以建立後撤銷之函數 Proxy 驗,`hpTraceRunner.mjs` 之 `*RevokedAfterStart`)、`test/cacheBd.test.mjs`、`test/pmHook.test.mjs`、`test/pmHookReject.test.mjs`(fun 12 值同步拋、`cb` 12 值視為未給)、`test/pmQueue.test.mjs`、`test/pmThrottle.test.mjs`(12 值 reject 固定字串、含已撤銷 Proxy)、`test/pmKeyMutex.test.mjs`(3: 12 值 reject、不排入佇列〔以 `setImmediate` 一輪判定,不用延時〕、不留 key 記錄)、`test/pmMap.test.mjs`、`test/pmSeries.test.mjs`、`test/pmChain.test.mjs`(③ 視為未給)、`test/importResources.test.mjs`(無效 24 種、不登記載入狀態、有效輸入含凍結陣列與物件不被改寫).
  - 共用值軸 `test/tools/caseKit.mjs` 之 `nonFunValues()`(12 值: `undefined`、`null`、`0`、`5`、`'abc'`、`true`、`{}`、`[]`、`Promise`、async generator 函數、已撤銷之物件 Proxy 與函數 Proxy)與 `revokedFn()`;執行器案例 `test/tools/pmSettleRunner.mjs` 之 `nonFunHp`、`nonFunCacheBd`、`importResourcesInvalid`、`nonFunQueue`、`nonFunThrottle`.
  - 指令: `npx mocha --no-parallel test/isfun.test.mjs test/setTimeoutHp.test.mjs test/setIntervalHp.test.mjs test/cacheBd.test.mjs test/pmHook.test.mjs test/pmHookReject.test.mjs test/pmQueue.test.mjs test/pmThrottle.test.mjs test/pmKeyMutex.test.mjs test/pmChain.test.mjs test/pmMap.test.mjs test/pmSeries.test.mjs test/importResources.test.mjs --timeout 180000`.
  - **ws492g2 修正輪(2026-11-18)**: 13 檔逐檔計(`node tmp/ws492g2/countPerFile.mjs` 以 mocha json reporter,逐檔和)200 → 208 案(淨增 8;上文 ws492g 所記「222 → 241」於本輪以同 13 檔指令不可重現,逐檔和為 200,其餘數字〔各檔案數、修前紅、變異〕不受影響:`pmThrottle` 6〔通過檢測後才撤銷:拒絕值與事件序、其後任務續行、節流語意不變、無 unhandled、參數名等於訊息名稱、計時器釋放〕、`importResources` 2〔載入事件內撤銷之 func、type 優先於副檔名與推斷〕),改寫既有案:`pmChain`(去掉排除 async generator 與已撤銷函數 Proxy 之 `continue`,12 值全測)、`importResources`(訊息改 V19 S3、無效值 24 → 27 增 `false`／`0`／`NaN`);修前(ws492g 交件時之 `src`)紅 9 案;變異 22 項全擊殺(`pmThrottle` 執行點 5、`importResources` 載入事件內判定 3、參數更名 3、`pmChain` 判準 3、訊息 3、type 假值 2、type 優先 3).新增輔助: `test/tools/caseKit.mjs` 之 `revocableFn()`(撤銷前有效之函數 Proxy 與撤銷器);執行器案例 `throttleRevokedAfterCheck`、`exitThrottleRevoked`、`importResourcesRevokedFunc`、`importResourcesTypePrecedence`.
  - 變異 46 項全擊殺(fun 檢測移除、訊息改回舊字面、改用 `isfun`、檢測移到 `optVal` 之後、改為排隊後才 reject、`importResources` 改寫呼叫端物件／type 值域／回顯值／空字串／副檔名推斷／略過最後項目等).
- 已知限制: ①`importResources` 載入之實際 DOM 行為(script `load`／`error` 事件)只以最小 DOM 替身驗(同既有,真 Chromium 補驗見 R-PM-SETTLE-01 測試段);②`pmQueue`／`pmThrottle` 之 `opt.onTrace` 仍把非函數任務計為 `start`／`end`(`ok: false`)(pmQueue)與不通知(pmThrottle),屬既定不改;③`setTimeoutHp`／`setIntervalHp` 到期時之 `try/catch` 與 `'invalid'` 結果保留為防禦路徑(建立後才變為無法判定之函數,如被撤銷之 Proxy),不再用於「非函數 fun」.
- **第 836 項(2026-12-03 ws836,主控裁甲)之影響**: `isfun` 改以 `typeof` 判定(`rulebook_judge_nothrow.md` R-JUDGE-NATIVE-01 規則 4),async generator 函數與已撤銷之函數 Proxy 由「非函數」變「函數」.上列規則 1~3 之「非函數」隨之不含此二者: ①類不再同步拋 `invalid fun`;②類不再以固定字串 reject,改為呼叫——async generator 之回傳物件(AsyncGenerator,非 Promise)為結果,已撤銷者呼叫即拋 TypeError 而依該函數之呼叫錯誤處置(reject 該 TypeError、`pmConvertResolve` 為 `{ state: 'error' }`);③類不再略過,改為呼叫.「通過檢測後才被撤銷」之防禦路徑(`pmThrottle` 執行點再驗 `src/pmThrottle.mjs:318`、`importResources` 載入事件 `src/importResources.mjs:162`、`setTimeoutHp`／`setIntervalHp` 之 `'invalid'`)因 `typeof` 不隨撤銷改變而不可達(保留為防禦,列 ws836 報告需裁示);可觀察者: 該任務以 TypeError reject(原 `'invalid fun: must be a function'`)、`importResources` 該次 reject 而其後同路徑之呼叫重新載入(原視為未給而完成)、`setTimeoutHp`／`setIntervalHp` 之 `result` 由 `'invalid'` 變 `'error'` 且記錄 label 由 `fun can not be called` 變 `fun threw`.共用值軸 `nonFunValues()` 改 10 值(移除 `asyncGen`、`revokedFn`),二者移至新值軸 `callableOddValues()`(`test/tools/caseKit.mjs`),各類之新行為見 `test/isfunCallableOdd.test.mjs`;破壞性變更第 104 項.

## R-CACHE-EXPIRE-01 cache 過期 key 之自動移除(`removeWhenExpired`／`timeSweep`,Gitea #370,2026-12-20 ws1414)

- 規則:
  1. 開關為 `set`／`getProxy` 之逐 key 選項 `removeWhenExpired`(布林,預設 false,非布林值視為 false,比照 `useCacheWhenError`、`useCloneDeep` 以 `isbol` 判定).未設者之取值、事件與時序與加入前相同;`set` 之 `message` 事件只有開啟者另帶 `removeWhenExpired: true`.
  2. 「視為不存在」之判定:`removeWhenExpired`、非執行中(`d.pm` 為 null)、且距快取時間(未曾寫入快取者自 `set` 時起算)`> timeExpired`(與 `get` 同為 `>`).
  3. 本次之 key 先判定、再看是否掃描:`set`、`get`、`getProxy` 判定本次 key 後,距上次掃描 ≥ `timeSweep` 才走訪全部 key;`update`、`clear`、`remove` 只判定本次 key,不掃描.同一 key 之行為不得取決於掃描時點(`update` 不得使過期 key 復活).
  4. `getProxy` 之設定與取值共用同一判定時刻(兩次各取 `Date.now()` 判定時,中間跨過期限即回 null).
  5. 掃描不用計時器;走訪中觀察回調可同步呼叫本實例之函數,移除函式須容忍 key 已不在;走訪用 `Reflect.ownKeys`(含 symbol 鍵).
  6. 移除之通知:`message` 事件 `{ fun: 'remove', key, msg: 'expired' }`、`onTrace` 之 `expire`(`key`、`age`),不另發 `remove`.
  7. 未曾設定 `removeWhenExpired` 之實例不判定、不掃描;掃描間隔自首個此類 key 設定時起算.
  8. `timeSweep` 為 `cache()` 之實例選項,K3:正整數(`iseint { min:1 }`),非預期用預設 1000,以 `optVal.defer()` 取值.
  9. `timeFrom` 為 `'start'`(預設)者,快取時間為**呼叫 `fun` 之前一刻**另取之 `Date.now()`,不沿用本次過期判定之時刻: 判定之後、呼叫 `fun` 之前尚有掃描與觀察回調,沿用即把其耗時計入,使快取提早過期.`fun` 自身同步階段之耗時計入;`'end'` 自 `fun` 落定時起算.
  10. 交出之值為快取值之複本(`useCloneDeep` 預設),一律經 `src/cloneData.mjs`(R-CLONE-DATA-01),不直接用 lodash 之 `cloneDeep`.
- 站點全集:`src/cache.mjs` 之 `set`、`get`、`getProxy`、`update`、`clear`、`remove`(6).盤點指令:`git grep -n -E "judgeKey\(|judgeAndSweep\(|dropIfExpired\(" -- src/cache.mjs`.判準:新增回傳或變更快取資料之公開函數時,須先呼叫 `judgeKey` 或 `judgeAndSweep`.
- 測試:`test/cache.test.mjs` 之 `cache removeWhenExpired與timeSweep(過期key之自動移除)`(假時鐘與 `onTrace` 事件;子行程自然結束 1 案;2026-12-24 增: 同一實例混用有無 `removeWhenExpired` 之 key 2 案〔規則 1;原「未設定者」之案所用實例未啟用掃描,把掃描改為不看此選項亦不轉紅〕、規則 9 之 `timeFrom` 3 種寫法 × 觀察回調於 `expire`／`get`／`start` 事件耗時 9 案、`start` 與 `end` 之起算 1 案),`test/optValG5timerFlow.test.mjs` 之 `cache opt.timeSweep`(G5).指令:`npx mocha test/cache.test.mjs test/optValG5timerFlow.test.mjs --timeout 180000`.
- **第 845 項②(2026-12-04 ws867)之增訂(規則 5 `importResources`)**: 陣列 Proxy 之 `length` 須為合法陣列長度(0～2^32-1 之整數)且不小於其自有可列舉索引鍵(小於 2^32-1 者)所示,否則 reject `invalid pathItems: must be a non-empty string, an object or an array of them`;`pathItem.func` 回傳 generator 物件即 reject `invalid pathItems.func: must not return a generator object`(R-CALLBACK-01 規則 5);破壞性變更第 107 項.
