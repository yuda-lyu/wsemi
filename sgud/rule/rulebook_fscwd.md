# 規則帳本(相對路徑於呼叫當時定案)

2026-12-31 新建(wl2094).索引見 `sgud/rule/rulebook.md`.

## R-FS-CWD-01 收檔案或資料夾路徑之函數,相對路徑一律以呼叫當時之工作目錄為準

- **依據**: 跨套件規格「輸入參數之檢測機制」V25.工作目錄屬整個行程,呼叫端於函數等待期間切換(`process.chdir`)者,相對路徑會指到另一個項目:串流於下一輪事件才開檔;Linux、macOS 之非同步 fs 函數於執行緒池輪到時才由系統解析;計時器、事件與重試更晚.
- **規則**:
  1. **檢測之後、任何等待之前**轉為絕對路徑,其後之讀、寫、刪、比對、監看與子程序只用該值.單一實作 `src/_fsPathAbs.mjs` 之 `fsPathAbs(fp, path)`,不各自寫 `path.resolve`.空字串須已由檢測攔下(`path.resolve('')` 為工作目錄本身).
  2. **指向之項目不變**: 已為絕對路徑者原樣(Windows 須為完整路徑: 磁碟代號加分隔字元,或兩個分隔字元後接兩段名稱;沒有分享名之 `//a` 接到目前磁碟,於呼叫當下轉換,同 R-FS-ABSPATH-01);**具名管道之寫法(`\\.\pipe\x`)於各平台皆原樣**,由其後之判定拒收(晚於 1.9.136;破壞性變更第 276 項);尾端之分隔字元保留(指定須為資料夾);Linux、macOS 之路徑含 `.`、`..` 者只接於工作目錄之後,不以字面消去(連結之後之 `..` 為其所指處之上層,R-FS-OVERLAP-01 規則 6).
  3. **回傳值、結果物件之訊息、事件之欄位維持所給之字串**(改前即為絕對路徑者照舊).例外: 交給使用端回呼之 `fsCopyFolder` 之 `opt.funSkip` 第 2 引數,非同步模式改為絕對路徑,與同步模式相同(破壞性變更第 263 項).
  4. **Core 以注入之 `opt.path` 轉換**: 提供 `resolve` 與 `sep`(為 `'/'` 或反斜線)者才轉換;未給、缺其一、`sep` 為其他值或呼叫時拋錯者照原字串交給 `opt.fs`,不因此失敗.沒有 `sep` 即不知平台語意: Linux、macOS 上逕以 `resolve` 轉換會先消去連結之後之 `..` 而指到另一處(規則 2;2027-01-02 wl2135b,晚於 1.9.137).
  5. **使用端自給 `opt.fs` 而未給 `opt.path` 者不轉換**(虛擬檔案系統沒有工作目錄,相對路徑為其自己之鍵名): `_mergeInject` 交下之 `path` 為 `rawPathOf` 所建之同方法物件,以物件身分辨識,逐層傳下仍不轉換.
  6. 只轉給下層者不自行轉換,由下層於同一輪事件內處理(V8).同步執行至結束之函數不必轉換.
  7. 前後端皆可用之函數不得靜態匯入 Node 內建模組: 執行平台之 path 模組經 `platformPath()`(`process.getBuiltinModule`)取得.
  8. 外部程序之 `opt.cwd` 亦為路徑: 重試、啟動失敗之判定與逐行解讀皆在其後,於呼叫當時轉換.
- **站點全集**(收實體檔案或資料夾路徑之公開函數共 112 個,2027-01-03 增 3 個;表由盤點腳本以 `src/index.mjs` 之匯出與 JSDoc 之 `@param` 列出後逐一判定):

  | 判定 | 個數 | 函數 |
  |---|---|---|
  | 已套,本輪改 | 37 | `fsMergeFiles`、`fsDownloadFile`、`fsCopyFile`(非同步)、`fsCopyFolder`(非同步)、`fsSyncFolder`、`fsGetFileHash`(非同步)、`fsGetFileBasicHash`、`fsGetFileXxHash`、`fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`、`fsGetFolderBasicHash` 各含 `Core`(22);`fsReadTextCore`、`fsReadJsonCore`(非同步);`fsBuildReadStreamText`、`fsBuildWriteStreamText`、`fsGetBinManifestEntry`、`fsTask`、`fsTaskCp`、`fsEvem`、`fsWatchFile`、`fsWatchFolder`、`fsSrlog`;`execCli`、`execCliSession`、`execProcess`(`opt.cwd`);`downloadExcelFileFromData`(後端寫檔) |
  | 改前即合,或新增時即合 | 9 | `fsAcquireLock`、`fsDeleteByRule`(2027-01-03;於呼叫當時即轉換並持續使用轉換後者);`fsDownloadFileVerify`、`fsEnsureBins` 各含 `Core`;`execJsCode`、`execCliJsonFile`(`cwd` 於入口轉絕對,`script`、`outputPath` 以該夾為基準);`execCliJsonRpc`(`cwd` 原樣交 `execCliSession`) |
  | 同步執行,不受影響 | 66 | `fsFindPkgRoot`(2027-01-03);`fsAppendLine`、`fsChkFileTarget`、`fsCleanFolder`、`fsCopyFileSafe`、`fsCopyFolderSafe`、`fsCreateFile`、`fsCreateFolder`、`fsDeleteFile`、`fsDeleteFileSafe`、`fsDeleteFolder`、`fsDeleteFolderSafe`、`fsExists`、`fsGetEntryKind`、`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsIsFile`、`fsIsFolder`、`fsIsPathOverlap`、`fsIsSameFile`、`fsRealPath`、`fsRenameFile`、`fsRenameFileSafe`、`fsRenameFolder`、`fsRenameFolderSafe`、`fsTreeFolder`、`fsWriteBufferAtomic`、`fsWriteJson`、`fsWriteText`、`fsWriteTextAtomic` 各含 `Core`(58);`fsReadText`、`fsReadJson`、`fsIsRoot`、`genTmpFilePath`、`isPathInside`、`fsEnsureBinsBudget`、`execCliCore` |

- **不列入**: 只處理路徑字串而不讀寫者(`fsGetAbsPath`、`getFileName`、`getPathParent`、`filepathToTree`、`treeToFilepath` 等);`genFspObj`(虛擬檔案系統);瀏覽器之下載名稱與資源網址.
- **盤點**: `git grep -n --untracked -e "fsPathAbs(" -- src`;新增收路徑之函數,依其有無等待歸入上表.
- **測試**: `test/fsCwdFix.test.mjs`(每個案例於子行程內以三種方式執行: 相對路徑而不切換、相對路徑且呼叫後立即切換至放有同名項目之另一資料夾、絕對路徑且切換;斷言結果取自原資料夾,另一資料夾逐位不變;呼叫前先占滿執行緒池;檔案與資料夾之改名另斷言 `opt.backupName` 於兩種模式皆收到所給之寫法)、`test/tools/fsCwdFixRunner.mjs`.切換工作目錄只在子行程內為之.
- **已知限制**:
  1. `fsWatchFile`、`fsWatchFolder` 交給 chokidar 者為絕對路徑,其內建略過之暫存檔樣式(`.swp`、`.swx` 等)依整個路徑判定,工作目錄之路徑含「.」者可能多略過或少略過此類檔案.
  2. Linux、macOS 之絕對路徑受系統之路徑總長上限與上層資料夾之搜尋權限限制;相對路徑原可避開者,轉換後可能失敗.
  3. 診斷輸出(`opt.logDetail`、`opt.funLog` 之細節)內原生錯誤之路徑為絕對路徑.
  4. 工作目錄已被刪除(Linux、macOS)而無法轉換者照原字串執行,由其後之檔案操作回報.
  5. Linux、macOS 之工作目錄被改名後,Node 主執行緒快取之 `process.cwd()` 仍回舊名,`fsPathAbs` 經 `path.resolve` 接出舊位置之路徑(對外之 `fsGetAbsPath` 另取 `realpathSync.native('.')`,不受影響,見 R-FS-ABSPATH-01).

## R-FS-ABSPATH-01 對外函數 `fsGetAbsPath(fp, opt)`: 路徑於呼叫當下轉為絕對路徑(2027-01-01)

- **依據**: 使用者 2027-01-01 裁示收錄;各使用端自寫之同用途函數以此取代.指向之項目與作業系統於呼叫當下解析原字串者相同.
- **規則**:
  1. 非字串、空字串、只有空白者原樣回傳(同一值),不拋錯;呼叫端自行檢測,無效輸入不得變成工作目錄.
  2. Windows: 完整路徑(磁碟代號加分隔字元,或兩個分隔字元後接兩段名稱: `\\主機\分享`、`\\?\…`、`\\.\…`)原樣(不改分隔字元、不消去 `..`);其餘以 `path.resolve` 解析,尾端分隔字元保留.沒有分享名之 `\\a` 不是完整路徑(Node 之 fs 接到目前磁碟,原樣交回者換磁碟後指向他處);內部之 `fsPathAbs`(R-FS-CWD-01)同.
  3. Linux、macOS: 絕對路徑原樣;相對路徑接於工作目錄之後、不正規化(`..` 由系統依實際位置解析),工作目錄為 `/` 時不產生 `//`.工作目錄取 `realpathSync.native('.')`,不用快取之 `process.cwd()`(改名、刪除後仍回舊值);取不到者原樣回傳.
  4. `opt.cwd`: 基準資料夾,須為絕對路徑(Windows 須完整路徑)且不含 NUL,無效者視為未給(`debug` 時警告).
  5. 瀏覽器等沒有 path 模組者原樣回傳;任何拋錯原樣回傳.
- **寫檔者先判定再轉換**(2027-01-02): 轉換後字面可能已改變(Windows 之 `tags.json/.` 成為 `…\tags.json`、沒有分享名之 `\\a` 成為磁碟根之檔案),寫檔函數依字面之拒收即不再生效;要寫檔者先以原字串經 `fsChkFileTarget` 判定,JSDoc 附一例.
- **不涵蓋**: 不檢查項目是否存在、不讀寫;內部各函數仍用 `fsPathAbs`(R-FS-CWD-01),不改.
- **測試**: `test/fsGetAbsPath.test.mjs`(Windows 與 Linux 各有案例;改名與刪除工作目錄以子行程驗).
