# 狀態: fs 之原子複製與改名(第 741 項)

只記現況;規則見 `sgud/rule/rulebook_fssafe.md` R-FS-SAFE-01.

## ws741(2026-11-29;package.json version 1.9.86 之工作樹,未提交未發布)

- **功能**: 新增 `fsCopyFileSafe`、`fsRenameFileSafe`、`fsCopyFolderSafe`、`fsRenameFolderSafe`(各含 Core),內部共用 `src/_fsSafe.mjs`;index 匯出 8 個.既有函數(`fsCopyFile`、`fsCopyFolder`、`fsRenameFile`、`fsRenameFolder`、`fsWriteTextAtomic` 及其 Core)未改.
- **介面**(主控已裁定,ws741b): 新增函數而不在既有函數加選項;名稱維持 `…Safe`;`retries` 預設 3、不加上限;`success` 為 `'done: <目標>'`;連結目標一律拒收;跨磁碟 `EXDEV` 立即失敗;殘留以 `leftovers: [{ fp, error }]` 回報;只提供同步版;對外函數固定內建 `fs` 與 `path`.
- **單一實作**(ws741b): `fsWriteTextAtomicCore` 之占用類重試、暫存名、取錯誤碼與 `retries` 之讀取改用 `_fsSafe`(事件形狀不變);其 opt 經 `getOptReader` 並支援 `opt.debug`(`retries`、`fallbackOverwrite` 之讀取拋錯仍回 `{ error }`).
- **測試**: `test/fsCopyFileSafe.test.mjs`、`test/fsRenameFileSafe.test.mjs`、`test/fsCopyFolderSafe.test.mjs`、`test/fsRenameFolderSafe.test.mjs`(工具 `test/tools/fsSafeKit.mjs`);單一規則之守門與 `fsWriteTextAtomic` 之 `opt.debug`: `test/fsSafeSharedRule.test.mjs`(工具 `test/tools/safeRuleScan.mjs`);站點 `test/tools/fsPathSites.mjs`、`test/fsDepsFailClosed.test.mjs`.驗證數字見 ws741、ws741b 報告.
- **已知缺口與待辦**: ①4 個 Safe Core 未列入 `test/fsParentDir.test.mjs` 之平台語意案;②非 Windows 平台之 `(win32)` 真實占用案未實跑(pending);③(2026-11-30 ws745 已處置,排程第 745 項)R-FS-REALDIR-01 規則 3 已一般化至判定函數與清空、複製、同步之走訪,本組之「取代目標」改用同一判定(`_fsLink` 之 `isRedirectDir`;一般資料夾不列舉);④`fsWriteTextAtomic` 之 `retries`／`fallbackOverwrite` 讀取拋錯回 `{ error }`,Safe 系視為未給(兩家族不同,待裁示是否一致化).
