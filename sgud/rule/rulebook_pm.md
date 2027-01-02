# 規則帳本:Promise 流程之落定、取消與先後

本檔由 `rulebook_timer.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## R-PM-SETTLE-01 以呼叫端函數或 Promise 之結果決定流程者:必定 settle、不產生未處理之 rejection/例外、佇列必定續行、失敗路徑必清理且可重試

- 單一擁有者: 任務結果正規化 `src/pmConvertResolve.mjs`(即 pm2resolve);`{ state, msg }` → resolve/reject `src/_pmSettleByState.mjs`(內部,不進 index);呼叫端先行產生之 Promise 陣列之預先觀察 `src/_pmMarkHandled.mjs`(內部;2026-10-30 run01 第 181 項起**以品牌判定**:直接以載入時之 `Promise.prototype.then` 執行,非原生 Promise 者於 then 之品牌檢查即拋而忽略〔不讀屬性、不觸發 Proxy 陷阱、不呼叫一般 thenable 之 then〕;跨 realm 與原型為 null 之原生 Promise 亦標記〔原以 instanceof 判定而漏標〕;原型為 null 者無 then 非 thenable,pmSeries/pmMap 依原值交出;原始值直接略過,`util.types.isPromise` 可用時先預檢〔非 Promise 者不進 then,免每次建例外:10 萬個一般值約 296ms→0.4ms,`run01-evidence/probe-pmh-perf.mjs`〕;測試 `test/_pmMarkHandled.test.mjs`,有 util 與無 util 兩種環境);容器於進入時取值 `src/_pmReadItems.mjs`(內部,規則 17);Promise 判定 `src/ispm.mjs`.
- 規則:
  1. 呼叫端函數之任何結果(同步回傳任意值、同步拋出任意值含 null/undefined、Promise resolve/reject 任意值含讀取即拋錯者)使回傳之 Promise 必定 settle;唯永不 settle 之 Promise 或永不呼叫回呼之 thenable 例外(依原生語意等待,需逾時者以 pmTimeout 包裝,JSDoc 載明).
  2. 不得產生 unhandledRejection 或 uncaughtException;檢查或分類結果值之讀取一律在 try 內或交由原生 Promise 機制;計時器回呼與事件監聽器內不得有可拋出之未保護呼叫;記錄與清理本身亦不得拋出(記錄包 try).明文例外: 文件契約為「回調拋錯不攔截、成為未捕捉例外」之串流回調,經 `src/_callUser.mjs` 承接後以 `queueMicrotask` 原樣重拋(R-EXEC-FAIL-01 規則 12)——此為兌現契約之刻意重拋,不得改為吞掉.
  3. 佇列類之後續任務必定執行;狀態復原(cb、running、state、lock)在任務結束之單一出口.
  4. 佇列類之任務結果經 pm2resolve 正規化;`{ state, msg }` 之對應經 `_pmSettleByState`,取消一律以 `{ reason: 'cancelled' }` 傳出;非佇列類以原生機制承接(`new Promise((resolve) => resolve(fn()))`),不以 ispm 分支手寫 then/catch;掛載 then 一律單次 `then(onS, onR)`(不用 `then().catch()`,覆寫 catch 之子類別與 then 回傳 undefined 之 thenable 會失效).
  5. 失敗路徑之清理(計時器、DOM 臨時元素、lock、載入標記)於成功與失敗皆執行,且復原為可重試狀態;清理不得覆蓋原錯誤(清理包 try).
  6. 回呼(如 pmHook 之 cb)拋錯以該錯誤 reject,不得懸置.
  7. 取消慣例不變: `{ reason: 'cancelled' }` 之拒絕值 → pmConvertResolve 為 `{ state: 'cancelled', msg: '' }`;同步拋出之值不判取消;讀取 reason 拋錯者為 error 且 msg 為原值.
  8. ispm 對任何輸入回傳布林值(讀取即拋錯之值回 false).
  9. 持有呼叫端先行產生之 Promise 而延後取用者(pmSeries、pmMap 未給 fun),於進入時即標記已處理;只對原生 Promise 以 `Promise.prototype.then.call(v, undefined, () => {})` 為之,不呼叫一般 thenable 之 then.
  10. 不回傳 Promise 之任務排程者(debounce、pmDebounce、setIntervalHp、setTimeoutHp)之任務失敗以 console.log 記錄(記錄包 try),不外拋.
  11.(2026-10-16 增訂,N12/D29)單一飛行之快取(cache.get)於呼叫 fun **之前**建立並保存本次執行之 Promise(以 `new Promise` 取得 resolve/reject 之參照,run 之結果經單次 `then(resolve, reject)` 轉交),本次執行者 await 所保存之參照(不可 await 可能已被 finally 清回 null 之欄位),等待者於判定當下取用 d.pm: fun 內(含同步階段)呼叫同 key 之 get 共用本次執行而不重複執行;fun 同步拋錯與 async reject 同樣於結束後清除執行中狀態,下次 get 重新執行,clear、過期後亦重新執行(修前同步拋錯使該 key 永久卡死).fun 等待同 key 之 get 之結果為互等而永不 settle(設計限制,JSDoc 載明).
  12.(2026-10-16 增訂,N14、裁示 5 U2;**2026-11-18 ws492g 依 dspec〈輸入參數之檢測機制〉§11 W-15「甲」改寫,詳 R-PM-ARG-01;下列已為改寫後之內容,其中原『其餘入口維持現行約定』之各項見括號內之更正**)pmThrottle 之任務非函數時不排入(不取消已排入者),回傳之 Promise 以固定字串 `'invalid fun: must be a function'` reject(原回 undefined,與 `@returns` 矛盾;2026-11-18 起訊息由 `'fun is not a function'` 改 V19 格式);pmQueue 維持現行: 照常排入,輪到時以同一字串 reject(takeLast 下非函數為最後一筆時其前之任務照常被取消);其餘入口維持現行約定並各自寫入 JSDoc(pmDebounce/debounce 回 undefined 並記錄、setIntervalHp/setTimeoutHp〔**2026-11-18 改: fun 非函數於呼叫當下同步拋 `Error('invalid fun: must be a function')`,不啟動計時器**〕、pmConvertResolve 建立時同步拋出、pmHook/pmHookReject〔**2026-11-18 改: 同步拋同一 Error,不再回 null**〕、cache.set 視為回傳 undefined 之空函數、cacheBd〔**2026-11-18 改: fun 非函數於 cacheBd 呼叫當下同步拋同一 Error,不再延後至 get 之 TypeError 與 getFromCache 之輪詢至 nMax**〕、waitFun reject 字串、pmKeyMutex〔**2026-11-18 改: fn 非函數立即以 `'invalid fn: must be a function'` reject,不排隊**〕、pmInvResolve 之 pm 非 Promise 時同步拋出),且 `@returns` 之型別與實回相符(N16: pmConvertResolve、pmHook、pmHookReject 實回 Function〔pmHook 原另可回 null,2026-11-18 移除,`@returns {Function}`〕;pmInvResolve 實為 resolve msg 本身).
  13.(2026-10-16 增訂,裁示 6 D22-B)輪詢(waitFun)不重疊: 每個 timeInterval 週期計 1 次;前一次呼叫未完成時該週期不呼叫 fun(只計次);逾次(計數 > attemptNum)於呼叫完成時判定,故 fun 最多被呼叫 attemptNum+2 次(立即 1 次 + 輪詢);回 true 即 resolve 並停止(不再判逾次);fun 回傳永不 settle 之 Promise 時亦不 settle(不再累積呼叫;計數超過 attemptNum 後於跳過之週期清除 interval,使行程可自然結束——外審 opus F20,原 interval 永存;需逾時者以 pmTimeout 包裝,JSDoc 載明).
  14.(2026-10-16 增訂,裁示 7 D28-O1、N13)結果物件之反轉(pmInvResolve)之 msg 原樣傳遞(含 undefined),不以 `{}` 補預設;輸入 pm 被 reject 時原樣 reject.掛載依規則 4 單次 `then(onS, onR)`,onS 包 try,掛載本身包 try(可呼叫 thenable 之 then 回 undefined、覆寫 catch 之子類別不得使其同步拋出).
  15.(2026-10-16 增訂,裁示 9)非單一飛行之快取(cacheBd): 以執行中之 get 之登記(啟動序號,先登記再執行,於 async 內 finally 移除,失敗亦移除而可重試;不在回傳之 Promise 上掛處理器,呼叫端未接之失敗仍如 HEAD 成為 unhandledRejection——外審 opus F16,原以 `then(remove, remove)` 掛於回傳之 Promise 而吞掉之)取代布林 lock,getFromCache 只在尚無快取且無任何執行中之 get(含直接呼叫之 get)時才觸發(只判執行中者時,首位觸發者完成後其餘等待者於下一輪醒來會再觸發一次);寫入快取以遞增之啟動序號守門——啟動序號小於已寫入者之結果不覆蓋快取(get 本身仍回傳其自身之結果,失敗仍向外報錯).
  16.(2026-10-16 增訂,D30)迴圈與逐元素回呼內不得重複判定不變之值: pmSeries、pmMap 之 `isfun(fun)` 於進入時判一次(lodash getRawTag 對 async 函數拋錯再捕捉,V8 擷取之非同步堆疊隨 promise 鏈加深,成平方);pmMap 不經 queue,以索引派發、以完成計數判定全部完成並只 resolve 一次(修前每次完成皆 `size(ts)`、每個 finally 皆 `values(ts)`,4e4 筆約 100 秒);輸入(陣列以 `Array.prototype.slice.call` 複製、物件轉內部陣列)於進入時取值(同 HEAD),派發時不再讀呼叫端之容器,讀取元素拋錯即依規則 1 reject(外審 opus F12: 改派發時讀取曾使元素 getter 拋錯時懸置並生 unhandledRejection、呼叫後改動陣列改變 fun 之輸入;HEAD 於進入時同步拋出,現改 reject).
  17.(2026-10-17 增訂,第 51 項,run02;外審補修同日)持有呼叫端容器、於進入時讀取其元素/值之入口(pmMap、pmSeries、pmChain)讀取拋錯(元素 getter 拋錯、已撤銷 Proxy、物件值 getter 拋錯、`Symbol.toStringTag` 讀取拋錯)一律以該錯誤 reject,不同步拋出、不懸置、不產生 unhandledRejection: 單一擁有者 `src/_pmReadItems.mjs`(內部),於 try 內於進入時取值——真陣列以索引迴圈複製為**明確建立之普通陣列**(不用 `slice`:其結果由使用端之 `Symbol.species` 決定,且須保留空洞語意)、物件(`isobj` 或 `isarr` 為真而非真陣列者)以 `Object.keys` 展開為 `[{ k, v }]`、pmChain 只接受真陣列;讀取中途拋錯時,**已讀到之元素若為先行產生之原生 Promise 先標記已處理**(`pmMarkHandled`,規則 9;其後不會被取用,否則其 reject 成為 unhandledRejection)再拋出;其後只處理複本,呼叫後改動呼叫端之容器不影響已進入之執行(與 pmMap 一致).物件輸入與陣列之判定依 R-OBJ-ITER-01 規則 1、2.
- 盤點指令: Glob `src/pm*.mjs`;Grep `src/` 之 `ispm\(|pm2resolve\(|await (fun|fn|func|cb|callback|f|task|m\.func|d\.fun)\(|setInterval\(async|\.on\('message'|try \{\s*fun\(\)`;逐一核對規則 1~10.
- 站點全集與判準(2026-10-14 盤點;軸: 入口 × 結果通道 4 × 值 14 × 處理器有無,判定 1204 格,見 run01 全盤):
  - 已套(修正後): pmConvertResolve/pm2resolve(規則1、2、4、7)、pmInvResolve(規則4、14,2026-10-16 改單次 then;原 `then().catch()` 未套)、pmQueue(含 takeLast)、pmThrottle(規則4,經 `_pmSettleByState`;規則12)、pmDebounce(規則3、10)、debounce、setIntervalHp、setTimeoutHp(規則10)、pmMap(有無 fun、takeLimit 1/0;規則1、9、16、17)、pmSeries(未給 fun;規則9、16、17)、pmChain(規則17)、pmHook、pmHookReject(規則1、6)、waitFun(輪詢中與立即呼叫;拋錯即停止並 reject;規則13)、ispm(規則8)、domVirtualCreate、domVirtualCreateQueue(規則5)、importResources(規則1、5:共用載入中之 Promise,失敗刪除標記可重試)、cacheBd(規則5、15)、cacheSt.setWithFree(規則2:組訊息包 try,原錯誤外傳)、cache.get(規則5、11,2026-10-16;原列「修前即合規」不成立).
  - 修前即合規(以原生機制承接): pmKeyMutex、pmTimeout、execJsCode(pmChain 之元素讀取拋錯於 2026-10-17 因規則 17 改列已套).
  - 規則 12 之 JSDoc(2026-10-16 已套): pmConvertResolve(`@returns {Function}`,建立時同步拋出)、pmHook/pmHookReject(`@returns {Function|null}`;2026-11-18 起 `{Function}`,fun 非函數同步拋錯)、pmInvResolve(`@returns` 改為 resolve msg、pm 非 Promise 同步拋出)、pmQueue、pmThrottle、pmDebounce、debounce、setIntervalHp、setTimeoutHp、cache(fun 非函數視為回傳 undefined 之空函數)、cacheBd(`[opt.nMax=200]`、`[opt.nTrigger=3]` 為正整數;原「get 以 TypeError reject、getFromCache 輪詢至 nMax」於 2026-11-18 起改為 fun 非函數同步拋錯)、waitFun;queue(`get` 為陣列前端移出,積壓量大時成本與積壓數成正比).其餘非函數入口(pmKeyMutex、cacheSt.setWithFree 原生 TypeError、domVirtualCreate(Queue)、execJsCode Error、pmMap/pmSeries/pmChain 視為未給、pmTimeout)JSDoc 已載或屬原生,未改.
  - 規則 16 盤點(2026-10-16): Grep `src/{pm*,cache*,waitFun,debounce,setIntervalHp,setTimeoutHp,queue}.mjs` 之 `isfun\(` 共 15 處,皆為每次呼叫判其自身輸入之入口檢查或進入時一次;迴圈/逐元素回呼內判定不變值者 0 處.
  - 排除(附理由): exec 家族(execProcess、execCli、execCliSession、execCliJsonRpc)之回呼為串流/事件型,屬 R-EXEC-FAIL-01;evem/evEmit/queue 為事件派發(監聽器同步拋錯由 evEmit 處理);fs*Core、domDropFiles 以 pmSeries 循序;fsTask、fsTaskCp 為原生 then/catch/finally 鏈;cacheSt、domShowImages、_getHtmlToText 內部之 waitFun 謂詞不拋錯且已 catch 或 await 傳遞;pmIni、genPm 無呼叫端結果.
- 已知限制與設計事實: ispm 認帶 then 之函數、標籤為 Promise 之物件、Promise 之 Proxy 為 true,一般物件 thenable 為 false(同步回傳一般物件 thenable 時 pm2resolve 判 success;`pmQueue` 於晚於 1.9.137 之版本等其落定才讓出名額〔R-QUEUE-WAIT-01 規則 12〕,`pmThrottle`、`pmDebounce` 尚未,其執行中之判定早於該物件落定);同步拋出之值不判取消;永不 settle 之任務使 pmQueue(takeLimit≥1)、pmKeyMutex、pmThrottle、pmDebounce 之後續任務等待,任務內再排入同一佇列並等待其結果為互等;pmQueue 之任務函數為已撤銷 Proxy 時監聽器內 isfun 拋錯(2026-11-18 ws492g 已修: 視為無效任務而 reject 固定字串,其後任務照常;ws492g 時改經內部 `_isFunSafe`,2026-11-19 ws492i 起 `isfun` 本身判定拋錯即回 `false`、`_isFunSafe` 已移除,見 R-PM-ARG-01 規則 4 與 `rulebook_judge_nothrow.md` R-JUDGE-NOTHROW-01).
  - 2026-10-16 增列: 非函數之任務仍有多種約定(D16,裁示 U2 只修 pmThrottle,其餘寫入 JSDoc,見規則 12;**2026-11-18 ws492g 已依 W-15「甲」統一為三種處理,見規則 12 與 R-PM-ARG-01,下列 cacheBd 之『吞掉 fun 之真實錯誤、逾 nMax』情形對非函數之 fun 已不存在**);queue 以 `splice(0,1)` 取出,積壓量大時每次 get 之成本與積壓數成正比(D30,改索引法會改變 message 監聽器收到之陣列而破壞範例與 2 個既有測試,裁示文件化);cacheBd 之 getFromCache 吞掉 fun 之真實錯誤,逾 nMax 只得 `exceeded nMax[N]`(預設約 200 秒),以 `cc !== null` 判定有無快取(fun resolve null 視為無快取而續等、resolve undefined 視為已有快取),async generator 函數之 fun 不經 isfun 而 resolve generator 物件;cache.get 之 fun 等待同 key 之 get 為互等(規則 11);pmThrottle `src/pmThrottle.mjs:300-314` 與 pmSeries `:268-270` 之非函數分支不可達(既有死碼,只提出);isfun 改 typeof 本次不做(裁示 10);cacheSt `:224,255` 逾時訊息低估實際等待(訊息文字,不修).
  - 2026-12-07 增列(ws917b,排程第 912 項;只改 JSDoc,行為不變): **`pmKeyMutex` 之 `waitMs` 等候計時器不 `unref`**——本條「必定 settle」之保證:前面執行中之 fn 不佔事件迴圈(等待永不落定之 Promise、或其內之計時器已 unref)時,若等候計時器 unref,行程會帶著未落定之呼叫直接結束(子行程實測:不 unref 時 200ms 後如實 reject 'exceeded waitMs';未給 waitMs 時行程照常結束、呼叫未落定);代價為此情形下行程最多多存活 waitMs,寫入 JSDoc;計時器只保證行程存活至有機會處理逾時,不保證準時(事件迴圈被同步佔住時 reject 隨之延後;外審 ws917b-sol#8 後改寫,原寫「必於 waitMs 內落定」過強),`waitMs: 0` 之敘述同步改為「計時器觸發時仍未輪到即 reject」(前面之 fn 於此之前以微任務完成者仍會輪到).**續行時序**:fn 落定後同 key 之下一個呼叫若緊接在後且會執行(未因逾 waitMs 而放棄),其 fn 於微任務中開始(外審 ws917b-sol#9 後限縮:下一個為已放棄者時先略過,其後之 fn 與本次之續行孰先不保證,外審之實測序列為 `A fn → skip → A cont → C fn`,不以測試釘住此不保證之先後),先於本次呼叫端 `await run(...)` 之後之續行(給 waitMs 時,下一個 fn 在其第一個 await 之後之部分亦可能先於該續行;實測序列 未給 `A fn, B fn start, A cont, B fn end, B cont`、給 `A fn, B fn start, B fn end, A cont, B cont`);互斥只涵蓋 fn 本身,寫入 JSDoc.測試: `test/pmKeyMutex.test.mjs` 之「第 912 項」describe(子行程之 settle 保證、兩種序列皆 B 之同步部分先於 A 之續行).
- 2026-10-16 審計(run01)之更正已於 run02 實作: pmInvResolve 規則 4、cache.get 規則 5/11、pmThrottle 規則 12(見上列站點).
- 另案待辦(主控 2026-10-14 裁示另案)之 D16、D22、D28、D29、D30、cacheBd 單一飛行: 2026-10-16 依 run01 複審裁示實作為規則 11~16(D30 之 queue 為文件化,見已知限制).
- 測試(2026-10-16 增列,44 案;describe 標題皆含 `R-PM-SETTLE-01`): pmSettleRunner 新增子行程案 `cacheReentrant`、`cacheMutualWait`、`invResolveThenable`、`nonFunThrottle`、`nonFunQueue`、`nonFunHp`、`nonFunPmDebounce`、`nonFunDebounce`、`waitFunNoOverlap`、`waitFunHang`、`cacheBdSingleFlight`、`cacheBdNoTriggerWhileRunning`、`cacheBdSeqGuard`;`test/cache.test.mjs`「cache 重入與同步拋錯(R-PM-SETTLE-01規則11)」12、`test/pmInvResolve.test.mjs`「…(規則14)」7、`test/pmThrottle.test.mjs`「…(規則12)」3、`test/pmQueue.test.mjs` 1、`test/pmConvertResolve.test.mjs` 2、`test/pmHook.test.mjs`、`test/pmHookReject.test.mjs` 各 1、`test/waitFun.test.mjs`「waitFun 輪詢不重疊(規則13)」6、`test/cacheBd.test.mjs`「cacheBd 並發與寫入序(規則15)」4、`test/setIntervalHp.test.mjs`、`test/setTimeoutHp.test.mjs`、`test/pmDebounce.test.mjs`、`test/debounce.test.mjs` 各 1、`test/pmMap.test.mjs`「pmMap 派發與完成(規則16)」3(同時執行數最大值 = takeLimit、結果依輸入順序、reject 後未派發者 fun 0 次).HEAD 副本 22 紅(另 22 案為 JSDoc 句或無對外變更者,HEAD 亦綠),變異 11/11 被抓;pmSeries 之 isfun 外提以盤點指令驗,不寫牆鐘測試.代表性資料: 1e5 筆 pmMap 237~317ms、pmSeries(async) 32ms(HEAD 2e4 筆 4.7~45 秒).
- 外審補修(2026-10-16,opus F12、F16、F20、F23): pmMap 4 案(元素 getter 拋錯 takeLimit 1/0 與未給 fun 皆 reject 且無 unhandled、呼叫後改動陣列不影響輸入、物件值 getter 拋錯 reject)、cacheBd 2 案(直接 get 失敗且未接時子行程有 1 則 unhandledRejection;登記先於執行之守門)、waitFun 1 案(永不 settle 之 fun 於逾次後行程自然結束,natural 模式)、pmQueue 1 案(`pmQueue(0, true)` 之 takeLast 與非函數).已知限制增列: pmSeries、pmChain 之元素 getter 拋錯仍同步拋出(HEAD 同,非回歸,與修後之 pmMap 不一致,另案)——**2026-10-17 已修,見規則 17**.
- 變更紀錄(2026-10-16): 規則 11~16 實作;破壞性變更見文末〈破壞性變更紀錄〉第 3~6 條;waitFun JSDoc 範例 test2 末行 `// waiting: 3`(落定後之重疊呼叫)刪除;`test/pmInvResolve.test.mjs` 標題誤用 `${r1}` 改 `${r3}`.
- 測試: 子行程執行器 `test/tools/pmSettleRunner.mjs`(每案獨立子行程,掛 unhandledRejection/uncaughtException 記錄器與看門狗;被測模組由本檔位置推得 `../../src/`;「計時器已釋放」以子行程是否被逾時終止判定,不用牆鐘門檻),共用呼叫端 `test/tools/pmSettleRun.mjs`(`runPmSettle`,無結果行即拋可判讀之錯誤);33 案分置 18 檔之 `describe(\`<函數> settle(R-PM-SETTLE-01)\`)` 段: `test/pmConvertResolve.test.mjs`(5)、`test/pmQueue.test.mjs`(4,含 pmQueue/pmThrottle/pmInvResolve 之取消值)、`test/pmThrottle.test.mjs`(3,含 pmThrottle/pmInvResolve 之 `throw null` 與計時器釋放)、`test/pmDebounce.test.mjs`(2)、`test/debounce.test.mjs`(2)、`test/pmMap.test.mjs`(1)、`test/pmSeries.test.mjs`(1,含 pmMap 之先行產生 Promise)、`test/pmHook.test.mjs`(1,含 pmHookReject)、`test/waitFun.test.mjs`(2)、`test/ispm.test.mjs`(1)、`test/pmTimeout.test.mjs`(1,ispm 之使用端)、`test/domVirtualCreate.test.mjs`(2)、`test/domVirtualCreateQueue.test.mjs`(1)、`test/importResources.test.mjs`(3)、`test/cacheBd.test.mjs`(1)、`test/cacheSt.test.mjs`(1)、`test/setIntervalHp.test.mjs`(1)、`test/setTimeoutHp.test.mjs`(1).指令: `npx mocha --no-parallel test/pm*.test.mjs test/debounce.test.mjs test/setIntervalHp.test.mjs test/setTimeoutHp.test.mjs test/waitFun.test.mjs test/ispm.test.mjs test/domVirtualCreate*.test.mjs test/importResources.test.mjs test/cacheBd.test.mjs test/cacheSt.test.mjs --timeout 180000`.importResources 之 script/link 載入事件以真 Chromium 補驗(`tmp/run03/d14-browser.mjs`,借 w-aggrid-vue 之 playwright).
- 變更紀錄:
  - 2026-10-14: 依 w-converhp 之 `建議wsemi修正.md`(pmConvertResolve 之敵意拒絕值)與主控 run01 複審(依類別一次修完),見本條規則 1~10;可觀察之變更:pmQueue 任務之取消由 `''` 改為 `{ reason: 'cancelled' }`;`throw null` 之任務由成功改為失敗;pmMap 之 fun 可回傳一般值、同步拋錯改 reject;pmHook 之 before cb 與 fun 同步拋錯改 reject(cb 隨後收到 afterCatch);waitFun 輪詢中拋錯改 reject 並停止(原為無限未處理);ispm 對讀取即拋錯之值回 false(waitFun 之謂詞回傳此類值改為輪詢至逾次、pmTimeout 之錯誤訊息改 `invalid pm`);importResources 載入中之後到者與首位同成敗、失敗後可重新載入(原為假成功 `'loaded'`);pmDebounce、debounce、setIntervalHp、setTimeoutHp 之任務失敗以 console.log 記錄;文件:pmDebounce 無回傳值、waitFun 逾次為 reject、pmChain 為函數陣列、setIntervalHp/setTimeoutHp 之回傳值.

## R-PM-ABORT-01 `pmTimeout` 之取消選項 `opt.signal`(晚於 1.9.129;2026-12-29)

- **依據**: 使用端於請求中斷後,`pmTimeout` 之計時器仍留到逾時才釋放.
- **規則**:
  1. `opt.signal` 只收 `AbortSignal`(以 `isAbortSignal` 判定);給了而無效者 reject,訊息為固定詞彙,不視為未給,因為呼叫端以為可以取消.未給與 `undefined` 相同.
  2. 檢測次序為 `pm`、`ms`、`signal`;任一無效皆不啟動計時器.
  3. 取消時同步清除計時器,並以 `signal.reason` 原值拒絕(不包裝).呼叫時已中止者不啟動計時器.
  4. `pm` 或逾時先定案者,其後之取消不改變結果;落定後移除監聽器.
  5. 取消只結束等待,不中止 `pm` 本身;其後 `pm` 之拒絕不成為未處理之拒絕.
  6. trace 之 `settle` 事件,`by` 為 `'abort'`.
  7. **定案只有一次,且先於任何通知**(2026-12-29,wb1930): `pm` 之結果於其回呼內同步定案,與取消、逾時共用同一個「已定案」旗標;`settle` 事件之 `by`、`ok` 取自定案時之值.改前 `pm` 落定與 `signal` 中止於同一段同步程式發生時,事件所載可能與實際結果不符.
  8. **不再等待 `pm` 而拒絕者(`ms` 或 `signal` 無效、呼叫時已中止),`pm` 其後之拒絕亦須接住**(規則 5 之適用範圍;同上).原生 Promise 以 `_pmMarkHandled` 標記,不讀取其 `then`;其他 thenable 照原樣承接.破壞性變更第 221 項.
- **站點**: `src/pmTimeout.mjs`.其他 `pm*` 函數沒有此選項;要加者照本條.
- **測試**: `test/pmTimeoutSignal.test.mjs`;規則 7、8 為 `test/pmTimeoutSettle.test.mjs`.

## R-PM-TIMEVALUE-01 `pmTimeout` 逾時改以指定值完成: `opt.useResolve`、`opt.valueTimeout`(2027-01-02,wl2135b,晚於 1.9.137)

- **依據**: 多個使用端各自以 `Promise.race` 與計時器寫「逾時回指定值」.
- **規則**:
  1. `useResolve` 為 `true` 者,逾時以 `valueTimeout`(預設 `undefined`)完成;未給、`undefined`、`null`、`false` 者照舊拒絕.
  2. 只改變逾時之結果: `pm` 自身之拒絕(含 `code` 為 `'TIMEOUT'` 者)、`signal` 之取消、`pm`／`ms`／`signal` 無效仍為拒絕;負數之 `ms` 不當成 0.
  3. `useResolve` 給了而非布林、`valueTimeout` 為 Promise 者拒絕(固定詞彙),不啟動計時器;檢測次序在 `signal` 之後.`valueTimeout` 於 `useResolve` 未給或為 `false`、`null` 時不讀取;誤給之 Promise 先以 `pmMarkHandled` 承接,且**先於任何檢查**: 因 `pm`、`ms`、`signal` 或 `useResolve` 無效而提早拒絕者,其拒絕亦不成為未處理之拒絕.
  4. trace 不變: 逾時者 `settle` 之 `by` 為 `'timeout'`、`ok` 為 `false`.
- **站點**: `src/pmTimeout.mjs`.**測試**: `test/pmTimeoutResolve.test.mjs`.

## R-PM-INUSE-01 `cacheSt.setWithFree` 占用時之拒絕值: `opt.errInUse`(2027-01-02,wl2135b,晚於 1.9.137)

- **依據**: 多個使用端以比對固定訊息判斷是否為「鍵使用中」,再換成自己之錯誤.
- **規則**:
  1. 非空字串者以該字串拒絕;函數者以被占用之鍵呼叫,以其回傳值拒絕(不限字串);未給、空字串、其他型別者以原訊息拒絕.
  2. 先釋放本次已占之鍵並發出 `setWithFree` 事件(其 `msg` 不變),才呼叫該函數.
  3. 函數拋錯,或回傳 `undefined`、`null`、`''`、Promise 者改以原訊息拒絕(`setWithFree` 之 `opt.debug` 為 `true` 者警告一次);其 Promise 之拒絕依 R-PM-SETTLE-01 承接.
  4. `fn` 自己之拒絕一律原樣傳出,不經 `errInUse`.
- **站點**: `src/cacheSt.mjs`.**測試**: `test/cacheStErrInUse.test.mjs`.

## R-PM-STARTNOW-01 `pmKeyMutex` 之 `run` 之 `opt.startNow`(2026-12-29,wb1930,晚於 1.9.129)

- **依據**: 使用端須於呼叫當下即開始(同一段同步程式內接著讀取 `fn` 已改之狀態),原一律於微任務開始.
- **規則**: ①恰為 `true` 且同 key 沒有執行中或排隊者時,`fn` 於 `run` 之呼叫內開始;其餘照排隊,先後次序不變.②`fn` 同步拋錯仍為所回傳之 Promise 之拒絕,不由 `run` 同步拋出.③`fn` 內以同 key 再呼叫者排在本次之後(計數與鏈結之更新先於呼叫 `fn`).④已開始者不設等候時限之計時器,不使行程多存活.⑤未給者之時序與事件逐位同前.
- **測試**: `test/pmKeyMutexStartNow.test.mjs`.
