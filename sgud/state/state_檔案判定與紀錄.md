# 狀態(fs 判定函數之項目種類、實際位置之第二道、任務紀錄之讀寫、共用之名稱與路徑判定)

本檔記 R-FS-ENTRY-01、R-FS-REALDIR-01、R-FS-RECORD-01、R-FS-NAME-01、R-FS-INSIDE-01、R-FS-RESULT-THROW-01 與 R-FS-HARDLINK-01 之單一路徑寫入之現況;規則見 `sgud/rule/rulebook_fsentry.md`.索引見 `sgud/state/state.md`.

## 同層他項之掛載點型連結、UNC 分享根下一層、`isPathInside` 之根與匯入(排程第 745、747 項;ws745,2026-11-30;收尾輪 ws745b 同日依主控更正改補判之比較鍵,兩輪隨 1.9.88 發布;續輪 ws745c 修 1.9.88 之 `isPathInside` 根比對缺陷,package.json version 1.9.88 之工作樹,未提交未發布)

- 現況:
  - R-FS-REALDIR-01 規則 1: 上層之比較兩側去尾端分隔字元(UNC 分享根下一層之實體資料夾為資料夾).規則 3: 指向同一上層資料夾內他項之掛載點型連結判為連結——實際路徑之最末段與名稱不同(只不分大小寫,尾端點與空白照字面;ws745b 依主控更正)才列舉上層一次,以 Dirent 判定;一般資料夾(含大小寫不同之寫法)不列舉.單一實作 `src/_fsLink.mjs` 之 `isRedirectDir`(`isListedLink` 自 `_fsSafe` 移入);判定、建立、刪除、清空、複製、同步、樹之走訪與 Safe 系皆經之.
  - R-FS-INSIDE-01: 先以注入之 `path.resolve` 解析兩路徑,解析後之根(依注入 `path.sep` 之平台語意,`_fsParentDir` 之 `rootWin32`)皆完整而不同者為 `false`;混用相對與絕對者依解析後之位置(ws745c 修正 1.9.88 之缺陷:1.9.88 以未解析之原字串取根,混用者一律 `false`);無 `resolve` 之注入只比完整之原字串根.`isPathInside.mjs` 不於頂層匯入 `path`,呼叫時以 `process.getBuiltinModule` 取得,取不到回 `false`(Node 端宜給 `{ path }`,第 754 項之文件).
  - `getOptReader` 之 JSDoc 規則 6(陣列型之鍵之副本作法,不新增輔助);R-MSG-V19-01 詞彙表收 `an array of at most <N> …`.
- 測試: `test/fsRealDirSibling.test.mjs`(新,29 案〔ws745b 增 11: 名稱只差尾端點或空白之同層他項〕;實體 fs 只在 Windows,UNC 以本機回送之系統管理分享唯讀)、`test/isPathInside.test.mjs`(ws745 增 25 案;ws745c 改寫混用之列並增主控之預期結果表 14 案等,現 74 案)、`test/getOptReader.test.mjs`(增 3 案);工具 `test/tools/memPathFs.mjs` 之 `readdirSync` 支援 `withFileTypes`.
- 驗證(2026-11-30): 見 ws745 報告(修前紅、變異 14 項全殺、新舊對拍、全套).
- 已知缺口: ①以 8.3 短名指定之同層掛載點型連結判不出(列舉只有長名稱);②posix 語意之注入 fs 不核對(實際之 posix 系統無此類項目);③路徑中間段為掛載點型連結者仍只由複製與同步之逐段核對處理;④區分大小寫之資料夾(Windows 之目錄屬性)內,連結與其指向之同層他項名稱只差大小寫者判不出(比較鍵不分大小寫;啟用該屬性需系統管理員,未實測).

## 任務紀錄之讀寫回報、判定函數之項目種類、掛載點型目錄連結、單一路徑寫入、三個共用判定(排程第 725、728、731 項;ws725,2026-11-29;package.json version 1.9.85 之工作樹,未提交未發布)

- 現況:
  - `fsTaskCp`: 建立時紀錄資料夾不可用即拋錯;兩端之 `set`／`get`／`remove`／`readKp`／`writeKp` 讀寫失敗與異常紀錄同步拋固定訊息之 Error(系統錯誤碼設 `code`);偵測端以 `error` 事件 `{ fun: 'readKp' | 'writeKp', msg }` 或診斷輸出回報;原子寫入;鍵表為無原型物件(內部檔 `src/_fsRecord.mjs`).
  - `fsExists`／`fsIsFile`／`fsIsFolder` 與 Core: 以 `lstatSync` 判項目本身(懸空連結為存在、特殊項目非檔案非資料夾、Windows 具名管道不取狀態);`fsExistsCore` 之必要相依為 `statSync, lstatSync`;刪除與建立類對懸空連結回「存在而非資料夾(檔案)」之錯誤.
  - 第二道(`src/_fsLink.mjs` 之 `isRedirectDir`): `lstat` 為資料夾而實際位置之上層不等於上層之實際位置者視同連結,只於實際路徑為 Windows 形式時核對;`fsIsFolderCore`、複製與同步之各連結站點、`fsCleanFolderCore`(以 `rmdirSync` 只移除其本身)已套.
  - `fsCopyFileCore` 之硬連結目標先移除再寫;`fsDownloadFileCore` 之暫存檔既存者先移除再以 `'wx'` 建立.
  - 新增對外函數 `isFileName`、`isPathInside`、`chkFsResult`(index 已加;`isPathInside` 之實作仍為內部 `_isPathInside`).
  - (ws725b,收尾輪,與 ws725 同一次發布;主控裁定 ws725〈需裁示〉1、2 採 (a),3～7 維持)`fsTask`: `getResult`／`setResult`／`getAndEliminateResult` 讀寫失敗與異常紀錄同步拋錯;掃描之 `fpHash.json` 讀取失敗本輪不比對不派發、任務成功後寫入失敗不更新紀錄,以 `error` 事件 `{ fun: 'readHash' | 'writeHash', msg }` 或 `console.error` 回報;原子寫入、無原型鍵表.`fsEvem` 收取端讀事件檔失敗(已不存在除外)不派發,以 `error` 事件 `{ fun: 'readEvent', name, msg }` 或診斷輸出通報.`fsWriteTextCore`(含 `fsWriteText`、`fsWriteJson`)、`fsMergeFilesCore`、`fsWriteTextAtomicCore` 之退回覆寫: 目標為他檔之硬連結者先移除再寫(`_fsLink.detachTarget`),符號連結照舊.
- 測試: `test/fsTaskCpRecord.test.mjs`、`test/fsTaskRecordFail.test.mjs`(ws725b)、`test/fsEntryKind.test.mjs`、`test/fsRealDir.test.mjs`(實體 fs 之掛載點型 junction 只在 Windows)、`test/fsSingleWriteLink.test.mjs`、`test/isFileName.test.mjs`、`test/isPathInside.test.mjs`、`test/chkFsResult.test.mjs`;改寫 `test/fsTaskCp.test.mjs`(移出 null 紀錄案)、`test/fsSameFileSingle.test.mjs`、`test/fsOverlap.test.mjs`、`test/fsDepsFailClosed.test.mjs`;工具 `test/tools/memPathFs.mjs`(`init.mounts`、`setMount`、`rmdirSync`)、`test/tools/linkSandbox.mjs`(`makeMountLink`、`volumeGuidOf`、以 Dirent 辨識連結)、替身修正(`codecThrown`、`delTraceKit`、`fsHashFailRunner`).
- 驗證(2026-11-29): 全套 35039 passing／8 pending／0 failing;新增與改寫之測試對動工前之原始碼 63 failing／350 passing(綠者為對照與行為保持案;3 個新函數之測試檔因模組不存在而載入失敗);變異 55 項殺 54、等價 1(暫存名為資料夾時改為嘗試移除: 可觀察結果相同);新舊對拍 37743 項比較 0 差異(記憶體 fs 兩語意之判定、刪除、建立、清空、複製、同步、單一檔複製,實體 fs 之判定,`fsTaskCp` 來源端,`fsDownloadFile`;不含連結、掛載點、硬連結、特殊項目與異常紀錄之輸入),工具以三種故意改壞驗過;eslint 改動檔 0;JSDoc 0 ERROR;private-guard CLEAN.
- 驗證(ws725b,2026-11-29): 全套 35058 passing／8 pending／0 failing;本輪新增與改寫之測試對本輪動工前(ws725 之狀態)25 failing／45 passing(綠者皆對照案);變異 74 項(ws725 之 55 項＋本輪 19 項)殺 72、等價 1(同 ws725)、存活 1(`fsEvem` 之「事件檔已不存在」分支,無決定性觸發法);新舊對拍(對 1.9.85,增單一路徑寫入、合併與 `fsTask` 結果序列)39532 項 0 差異,工具以三種故意改壞驗過;eslint 改動檔 0;JSDoc 0 ERROR;private-guard CLEAN.
- 已知缺口:
  - ① (ws725b 已處置)`fsTask`、`fsEvem` 之讀寫回報.`fsEvem` 之「事件檔於通知後已不存在」分支無決定性之測試(競態,見 ws725b 報告之變異表).
  - ② (ws725b 已處置,硬連結)`fsWriteTextCore`、`fsMergeFilesCore` 與原子寫入之退回覆寫;目標為符號連結者照舊經之寫入(主控裁定維持).
  - ③ 第二道只判最末段;路徑中間段為掛載點型連結者不論(複製與同步另逐段核對);指向同一上層資料夾內他項之掛載點型連結(ws745 已處置,見上節).判定函數之 Core 於注入 fs 未提供 `realpathSync` 時不核對.`fsDeleteFolderCore` 之資料夾內部依 Node 之 `rmSync`(本機 Node 24 實測不進入指向處).
  - ④ 判定與操作之間他行程改動之情形不涵蓋(同 R-FS-SYNC-LINK-01).
