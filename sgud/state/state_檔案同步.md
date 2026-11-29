# 狀態(資料夾差異同步)

本檔記 `fsSyncFolder`／`fsSyncFolderCore`(ws722 起含 `fsCopyFolder` 系之連結與硬連結、寫入類 Core 之上層資料夾推導)之現況;規則見 `sgud/rule/rulebook_fssync.md`.索引見 `sgud/state/state.md`.

## 複製、同步與合併之連結／重疊／同一檔／硬連結、寫入類之上層資料夾(排程第 721、722 項;ws722、ws722b、ws722c,2026-11-29;package.json version 1.9.84 之工作樹,未提交未發布)

- 現況: R-FS-SYNC-LINK-01 規則 5(差異同步拒收含連結之來源)、R-FS-COPY-LINK-01(`fsCopyFolder`／`fsCopyFolderCore` 來源含連結即拒、寫入不經過目標內連結、不建連結)、R-FS-OVERLAP-01(資料夾複製與同步之來源與目標相同或互相包含即拒收)、R-FS-SAMEFILE-01(與來源為同一檔之目標不覆寫不刪除;`fsCopyFile` 系同一檔不寫;`fsMergeFiles` 系輸出即切片拒收)、R-FS-HARDLINK-01(覆寫硬連結目標先移除再寫)、R-FS-PARENT-01(7 個寫入類 Core 依平台推導上層、磁碟根不建立、選配 `opt.path.dirname`;`getClearPathName`／`getPathParent`／`getFileName` 保留 UNC、尾端分隔一致).內部檔 `src/_fsLink.mjs`、`src/_fsOverlap.mjs`、`src/_fsParentDir.mjs`;注入面: `fsCopyFolderCore`、`fsSyncFolderCore` 必要方法增 `realpathSync`;`fsCopyFolderCore` 於須覆寫硬連結檔時多需 `unlinkSync`;覆寫既存目標時以 `{ bigint: true }` 取狀態.
- 測試: `test/fsOverlap.test.mjs`、`test/fsSameFileSingle.test.mjs`、`test/fsSameFile.test.mjs`、`test/fsCopyFolderLink.test.mjs`、`test/fsHardLink.test.mjs`、`test/fsParentDir.test.mjs`、`test/fsSyncFolderLink.test.mjs`、`test/fsDepsFailClosed.test.mjs`、`test/getClearPathName.test.mjs`、`test/getPathParent.test.mjs`、`test/getFileName.test.mjs`;工具 `test/tools/memPathFs.mjs`(硬連結、`writeFileSync`／`copyFileSync`／`renameSync`、`realpathSync`、資料夾 `ino`、磁碟根 `mkdirSync` 回 `EPERM` 之設定、寫入與路徑長度上限)、`test/tools/capFs.mjs`(實體 fs 之寫入上限)、`test/tools/treeBytes.mjs`.
- 驗證(ws722c,2026-11-29): 全套 34794 passing／8 pending／0 failing;受影響之測試 2665 passing／3 pending;本輪新增與改寫之測試對本輪動工前之原始碼 56 failing／404 passing(通過者為第二道保護等行為保持案);變異 133 項皆被抓(其中 1 項使多個遞迴案各耗至上限,以較長守門時限單獨重跑抓到);新舊對拍對 1.9.84 與對本輪動工前之原始碼,差異只在預期類別(記憶體 fs 磁碟根原子寫入〔僅對 1.9.84〕、單一檔複製之同一檔、合併輸出即切片、資料夾重疊),後三類另檢性質 0 違反,五種故意改壞之變體皆被抓到;唯讀獨立複審 1 次(6 項皆已處置).
- 驗證(2026-11-29): 新增與改寫之測試對 1.9.84 原始碼 139 failing／195 passing(通過者為行為保持案);變異 69 項皆被抓(同批變異改用改前之測試,超出改前基準失敗數者僅 12 項);新舊隨機對拍(寫入類 7 個 Core 實體與記憶體 fs、同步與複製,不含連結／硬連結／UNC／posix 反斜線與冒號檔名)0 差異,三種故意改壞之變體皆被對拍工具抓到;Windows 尾端兩種分隔字元混用者結果與前版不同(屬尾端分隔之修正),實體 fs 無「前版成功而本版失敗」之案;全套 34705 passing／8 pending／0 failing;唯讀獨立複審 1 次(3 項: 1 項已修〔來源於移除硬連結目標前被換掉〕,2 項屬本輪之前即有、交主控).
- 驗證(ws722b,2026-11-29;上列 ws722 之數字為接續輪之前者): 全套 34744 passing／8 pending／0 failing;受影響之測試(修正回傳值前一輪)2615 passing／3 pending;本輪新增與改寫之測試(`fsSameFile`、`fsParentDir`、`fsHardLink`)對本輪動工前之原始碼 26 failing／126 passing(其中 `fsHardLink` 1 案紅為競態觸發方式依新走訪步驟改寫所致;磁碟根之非原子寫入 6 案紅為記憶體 fs 之效果,實體 fs 上舊版本即成功者不在內),`fsSameFile` 對 1.9.84 原始碼 16 failing／9 passing;變異 89 項皆被抓(未植變異之基準全綠);新舊對拍對 1.9.84 與對本輪動工前之原始碼,差異只在記憶體 fs 之磁碟根原子寫入(舊失敗 → 新成功,或兩版皆失敗而錯誤碼不同),三種故意改壞之變體皆被抓;混用分隔字元之對拍另有 3 組舊成功新失敗,皆為本機不存在之磁碟代號(實體 fs 兩版皆失敗);唯讀獨立複審 1 次(4 項: 1 項已修〔差異同步略過同一檔仍回 `true`〕,3 項交主控).
- 已知缺口:
  - ① 連結、重疊與同一檔之判定與操作之間他行程改動之情形不涵蓋.
  - ② 目標內保留之來源檔硬連結佔住寫入路徑時回錯誤;不分大小寫之檔案系統上,目標以另一大小寫之**資料夾**名稱保留來源檔硬連結時,每次差異同步仍回 `true`(列為新增之資料夾照計),不寫不刪(主控裁定維持).
  - ③ 單一路徑寫入類函數覆寫連結數大於 1 之他檔(非同一檔)時仍就地覆寫;其他觀察列於交主控之報告.(ws725 已處置 `fsCopyFile` 系與 `fsDownloadFile` 系之暫存檔;其餘見 `sgud/state/state_檔案判定與紀錄.md` 已知缺口 ②.)

## 目標內之連結與整份複製之來源連結(排程第 719 項接續;ws719b,2026-11-29;與下節同一版發布;工作樹,未提交未發布)

- 現況: R-FS-SYNC-LINK-01 全套——差異同步之刪除與寫入目標、整份複製分支之寫入目標,自目標資料夾之下一段起逐段 `lstatSync`,任一段為連結即於任何刪寫前 reject `invalid sync target: must not be or cross a link inside fdTar`;整份複製分支之來源含連結即 reject `invalid fdSrc: must not contain a link`;目標資料夾本身為連結者允許.必要相依方法不增.
- 測試: `test/fsSyncFolderLink.test.mjs`(實體檔案系統以 junction、記憶體 fs 驗符號連結);工具 `test/tools/linkSandbox.mjs`(沙盒清除先移除連結本身並回驗指向仍在)、`test/tools/memPathFs.mjs`(增符號連結).
- 驗證(2026-11-29): 新測試 36 案(對本輪動工前之原始碼 11 passing／25 failing,綠者皆行為保持);變異 28 項皆被抓(同批變異改用本輪之前之測試 0／28);記憶體 fs 隨機樹新舊對拍 12000 組(無連結 6000 組 0 差異;含連結者凡不同皆為連結拒收且無任何操作,新版目標外 0 變動);全套 34543 passing／8 pending／0 failing;唯讀獨立複審 1 次(指出之來源與目標重疊情形與 4 項測試缺口已補).下游盤點與沙盒實測見本輪報告.
- 已知缺口: (ws722 已處置: 差異同步亦拒收含連結之來源,見上節).

## 路徑處理與落點核對(排程第 719 項;ws719,2026-11-29;package.json version 1.9.83 之工作樹,未提交未發布)

- 現況: R-FS-SYNC-PATH-01 全套——反斜線只在 `path.sep` 為反斜線時換成 `/`;差異同步之刪除與寫入目標先全部核對須嚴格位於目標資料夾內(內部檔 `src/_isPathInside.mjs`),不合即 reject `invalid sync target: must be strictly inside fdTar` 且不動任何檔;自給 `opt.path` 須另提供 `relative`、`isAbsolute`.README 新增〈Changelog〉一節.
- 測試: `test/fsSyncFolderPath.test.mjs`(49 案,記憶體 fs `test/tools/memPathFs.mjs`)、`test/fsSyncFolder.test.mjs`、`test/fsDepsFailClosed.test.mjs`.修前紅: 新測試檔對修改前原始碼 6 passing／19 failing(`_isPathInside` 之表列案因模組不存在而整組以 hook 失敗呈現).
- 驗證: 新舊隨機對拍(Windows 語意與不含反斜線之 posix 語意各 1500 組,0 差異;含反斜線之 posix 語意 1500 組全部符合性質);變異 27 項抓 26,存活 1 項為「永不換反斜線」(對拍 1500 組 0 差異,等價);唯讀獨立複審 1 次(指出 3 項測試鑑別力缺口,已補);全套結果見本輪報告.
- 已知缺口:
  - ① 目標資料夾不存在時之整份複製分支不另做落點核對(名稱未經轉換).
  - ② 同步以外之寫入、刪除類函數之路徑觀察,另案(交主控).
  - ③ 來源內含無任何檔案之資料夾,或來源為空資料夾而目標原不存在時,再次同步仍回 `true`(本輪之前即如此,對拍時所見;未改).
  - ④(ws722 已處置,見上節)上層資料夾推導.
