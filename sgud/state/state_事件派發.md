# 狀態(事件派發)

本檔 2026-11-27(wsr1)新建: R-EVEM-RAW-01(`sgud/rule/rulebook_evem.md`)之站點判定現況與待辦;只記現況、不寫過程(過程見 `sgud/exp/experience.md`);索引見 `sgud/state/state.md`.新增之現況附於本檔最前.

## fsTask 無 change 監聽器不上鎖、evEmit 回覆型二邊界(排程第 1030 項;ft1209,2026-12-09;package.json version 1.9.110 之工作樹,未提交未發布)

- **現況**(已實作;規則見 `rulebook_evem.md` R-EVEM-RAW-01 規則 3;破壞性變更第 121 項): `fsTask` 派發前查 `listenerCount('change')`,為 0 即不上鎖、不建 `msg.pm`、不更新紀錄,`onTrace` 之 `skip`(`reason: 'no listener'`),下一輪再判(`onTrace` 之 `emit` 回調移除監聽器者,派發前再查一次亦走此路徑);`fsTaskCp` 無鎖且下次偵測仍列出,不改.`evEmit` 行為未改,JSDoc 補回覆型二邊界(呼叫端須知 6、7).
- **測試**: `test/fsTask.test.mjs`〈fsTask 之change無監聽器時不上鎖〉5 案(以 HEAD 之 `src` 跑 5 案皆紅);`test/evEmitDispatch.test.mjs`「契約6、7」(固定現行行為).受影響 20 檔全綠(數字見 ft1209 報告);全套由主控跑.
- **未做/待辦**: (`maskDiagErr` 之原型存取器判定、`getDiag` console 出口之回傳值已由 ft1209b 處置,見 `state.md` 之 ft1209b 節;破壞性變更第 122 項.)`evEmit` 對覆寫 `emit` 之實例退回整次呼叫: 主控裁維持(契約).

## evEmit 逐一派發與 opt.funError、domDragPointer 接手路徑、fsEvem 本地派發(排程第 1024 項第 0 批;ws1209,2026-12-09;package.json version 1.9.109 之工作樹,未提交未發布)

- **現況**(已實作;規則見 `rulebook_evem.md` R-EVEM-RAW-01 規則 3、5 與行為表;破壞性變更第 120 項): `evEmit` 對 eventemitter3 形狀之事件物件逐一呼叫監聽器(`src/_evDispatch.mjs`),通知型拋錯不中止、回覆型(給 `funSettle`)同步拋錯即中止,原生 Promise 之拒絕由其承接,新增 `opt.funError`;`fsEvem` 本地派發經 `evEmitCore(..., true)`(本體自 2026-12-09 ft1209c 起在 `src/_evEmitCore.mjs`,`evEmit.mjs` 只有預設匯出,可直接打包為 `wpf_evEmit`,見 R-BUNDLE-LOWER-01);`domDragPointer` 接手路徑之 `free` 改經 `evEmit`;`evem()`、`evEmitDelay` 簽章不變.
- **測試**: `test/evEmitDispatch.test.mjs`(行為表 14 列＋契約)、`test/evEmitParity.test.mjs`(與原生 `emit` 對拍 20000 組,種子固定);`evEmit`／`evEmitDelay`／`fsEvem`／`domDragPointer` 之案增改;瀏覽器內案在 `test/isAbortSignalBrowser.test.mjs`.受影響測試檔 7395 passing、0 failing(全套由主控跑);mutcheck 四組(`_evDispatch`＋`evEmit`、述詞、`fsEvem`＋`domDragPointer`、`fsTask`)存活者皆已補案擊殺,餘 9 個為等價;修前紅、mutcheck 逐列與外審見 ws1209 報告.
- **未做/待辦**: ①使用端之站點(帶回覆通道而未給 `funSettle` 者、把「拋錯即擋下其後監聽器」當把關者)於其升版時處理,逐站清單見 ws1209 報告〈下游〉.(②`fsTask` 之無監聽器鎖不解已由 ft1209 處置,見上節;`fsTaskCp` 無鎖,實測無此缺陷,未改.)
- **已知限制**: 可逐一派發之判定沿原型鏈至多找 100 層;監聽函數以 `Reflect.apply` 直接呼叫(原生 `emit` 經其 `call`、`apply` 屬性);改寫 eventemitter3 原型本身之 `emit` 不在判定範圍.

## R-EVEM-RAW-01 未套 5 站與部分 2 站之處置落實(排程第 663 項批 11 併 A 輪需裁示 ②;主控任務 20261127030143 wsr2,2026-11-27;package.json version 1.9.81 之工作樹,與 wsr1 同一次發布,未提交未發布)

- **現況**(已實作,規則見 `rulebook_evem.md` R-EVEM-RAW-01 規則 2 之 wsr2 增訂與站點全集;破壞性變更第 85 項⑤): 7 站中 **6 站已經 `evEmit`**——`domDetect.mjs`(`post` 之 `deferred` 路徑,即計時器、節流後續、`refresh`;`resize` 之監聽器拋錯不再成為 uncaught,其後之 `resizeWithWindow` 仍發出)2 站、`domDropFiles.mjs` 之 100ms 計時器內 `dropOut` 與 `.catch` 內 `error` 2 站、`domDrag.mjs` 之 microtask 路徑(`deliver`／`endDrag` 之 `safe` 參數,僅 `scheduleTeardown`、`checkSourceLater` 傳 `true`)2 站;**1 站刻意不套**——`domDropFiles.mjs` 之 `getFiles`(監聽器拋錯轉為 `error` 事件為文件化契約,payload 為拋出值本身,`onTrace('error')` 於其前通知;鏈尾 `.catch` 承接).維持直接派發者(各有測試鎖定外拋): `domDetect` 之 `sync` 路徑、`domDrag` 之 DOM 事件路徑、瀏覽器 DOM 事件回呼內之同步派發.規則 2 已明文涵蓋 Promise 鏈與 microtask(判準: 回呼內拋錯有無人承接).
- **測試**: `test/domDetect.test.mjs`(新增 2 案,既有「監聽器拋錯不中斷其他偵測器」案改寫)、`test/domDropFiles.test.mjs`(新增 3 案)、`test/domDrag.test.mjs`(新增 1 案);含 `R-EVEM-RAW-01` 之案於修前鏡像根 7 failing／1 passing,修後 7 passing(連跑 20 次皆綠);變異 `X35`～`X42` 全被殺;全套與發布包配置見 `state_判斷與轉型.md` 最前節(34245／8／0).
- **待裁示**: `domDropFiles` 之 `getFiles` 是否一致改經 `evEmit`(選項甲: 維持,現況;乙: 改經 `evEmit`,`error` 事件之 payload 對該情形改為 `{ fun: 'listener', name: 'getFiles', msg, args }`,`onTrace('error')` 之語意須同步改——破壞性契約變更).建議甲.

## R-EVEM-RAW-01 之站點逐站判定(排程第 599 項②;主控任務 20261127030143 wsr1,2026-11-27;package.json version 1.9.81 之工作樹,程式未改)

- **現況**: 直接 `.emit(` 21 站逐站判定——已套(間接)1(`fsEvem.mjs:264`)、刻意不套 13(`pmQueue`／`pmThrottle` 之 settle 通道 3、瀏覽器 DOM 事件回呼之同步派發 10)、未套 5、部分 2;已用 `evEmit`／`evEmitDelay` 之 13 模組與 2026-11-22 盤點相同.全表見 `rulebook_evem.md`〈站點全集與判準〉.
- **待辦(未套,需裁示是否於下一輪修)**:
  1. `domDetect.mjs:359`、`:371`: 延後路徑 `setTimeout(() => post(...))` 內直接 emit(規則 2 明文禁止之形).
  2. `domDropFiles.mjs:227`: `setTimeout(100)` 內直接 `ev.emit('dropOut')`.
  3. `domDropFiles.mjs:269`、`:282`: Promise 鏈內派發;`getFiles` 監聽器之同步拋錯被轉為 `error` 事件(語意待裁示).
  4. `domDrag.mjs:117`、`:121` 之 microtask 路徑(`scheduleTeardown`、`checkSourceLater`): 監聽器拋錯成 unhandled rejection,`scheduleTeardown` 之 `kpDgs.delete` 被跳過.
  5. 規則 2 之「無呼叫端之堆疊」是否明文涵蓋 Promise 鏈與 microtask(建議涵蓋).
