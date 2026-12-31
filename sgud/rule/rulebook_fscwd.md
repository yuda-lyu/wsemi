# 規則帳本(相對路徑於呼叫當時定案)

2026-12-31 新建(wl2094).索引見 `sgud/rule/rulebook.md`.

## R-FS-CWD-01 收檔案或資料夾路徑之函數,相對路徑一律以呼叫當時之工作目錄為準

- **依據**: 跨套件規格「輸入參數之檢測機制」V25.工作目錄屬整個行程,呼叫端於函數等待期間切換(`process.chdir`)者,相對路徑會指到另一個項目:串流於下一輪事件才開檔;Linux、macOS 之非同步 fs 函數於執行緒池輪到時才由系統解析;計時器、事件與重試更晚.
- **規則**:
  1. **檢測之後、任何等待之前**轉為絕對路徑,其後之讀、寫、刪、比對、監看與子程序只用該值.單一實作 `src/_fsPathAbs.mjs` 之 `fsPathAbs(fp, path)`,不各自寫 `path.resolve`.空字串須已由檢測攔下(`path.resolve('')` 為工作目錄本身).
  2. **指向之項目不變**: 已為絕對路徑者原樣;尾端之分隔字元保留(指定須為資料夾);Linux、macOS 之路徑含 `.`、`..` 者只接於工作目錄之後,不以字面消去(連結之後之 `..` 為其所指處之上層,R-FS-OVERLAP-01 規則 6).
  3. **回傳值、結果物件之訊息、事件之欄位維持所給之字串**(改前即為絕對路徑者照舊).例外: 交給使用端回呼之 `fsCopyFolder` 之 `opt.funSkip` 第 2 引數,非同步模式改為絕對路徑,與同步模式相同(破壞性變更第 263 項).
  4. **Core 以注入之 `opt.path` 轉換**: 提供 `resolve` 者才轉換,另讀 `sep`;未給、不提供或呼叫時拋錯者照原字串交給 `opt.fs`,不因此失敗.
  5. **使用端自給 `opt.fs` 而未給 `opt.path` 者不轉換**(虛擬檔案系統沒有工作目錄,相對路徑為其自己之鍵名): `_mergeInject` 交下之 `path` 為 `rawPathOf` 所建之同方法物件,以物件身分辨識,逐層傳下仍不轉換.
  6. 只轉給下層者不自行轉換,由下層於同一輪事件內處理(V8).同步執行至結束之函數不必轉換.
  7. 前後端皆可用之函數不得靜態匯入 Node 內建模組: 執行平台之 path 模組經 `platformPath()`(`process.getBuiltinModule`)取得.
  8. 外部程序之 `opt.cwd` 亦為路徑: 重試、啟動失敗之判定與逐行解讀皆在其後,於呼叫當時轉換.
- **站點全集**(收實體檔案或資料夾路徑之公開函數共 109 個;表由盤點腳本以 `src/index.mjs` 之匯出與 JSDoc 之 `@param` 列出後逐一判定):

  | 判定 | 個數 | 函數 |
  |---|---|---|
  | 已套,本輪改 | 37 | `fsMergeFiles`、`fsDownloadFile`、`fsCopyFile`(非同步)、`fsCopyFolder`(非同步)、`fsSyncFolder`、`fsGetFileHash`(非同步)、`fsGetFileBasicHash`、`fsGetFileXxHash`、`fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`、`fsGetFolderBasicHash` 各含 `Core`(22);`fsReadTextCore`、`fsReadJsonCore`(非同步);`fsBuildReadStreamText`、`fsBuildWriteStreamText`、`fsGetBinManifestEntry`、`fsTask`、`fsTaskCp`、`fsEvem`、`fsWatchFile`、`fsWatchFolder`、`fsSrlog`;`execCli`、`execCliSession`、`execProcess`(`opt.cwd`);`downloadExcelFileFromData`(後端寫檔) |
  | 改前即合 | 7 | `fsDownloadFileVerify`、`fsEnsureBins` 各含 `Core`;`execJsCode`、`execCliJsonFile`(`cwd` 於入口轉絕對,`script`、`outputPath` 以該夾為基準);`execCliJsonRpc`(`cwd` 原樣交 `execCliSession`) |
  | 同步執行,不受影響 | 65 | `fsAppendLine`、`fsChkFileTarget`、`fsCleanFolder`、`fsCopyFileSafe`、`fsCopyFolderSafe`、`fsCreateFile`、`fsCreateFolder`、`fsDeleteFile`、`fsDeleteFileSafe`、`fsDeleteFolder`、`fsDeleteFolderSafe`、`fsExists`、`fsGetEntryKind`、`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsIsFile`、`fsIsFolder`、`fsIsPathOverlap`、`fsIsSameFile`、`fsRealPath`、`fsRenameFile`、`fsRenameFileSafe`、`fsRenameFolder`、`fsRenameFolderSafe`、`fsTreeFolder`、`fsWriteBufferAtomic`、`fsWriteJson`、`fsWriteText`、`fsWriteTextAtomic` 各含 `Core`(58);`fsReadText`、`fsReadJson`、`fsIsRoot`、`genTmpFilePath`、`isPathInside`、`fsEnsureBinsBudget`、`execCliCore` |

- **不列入**: 只處理路徑字串而不讀寫者(`getFileName`、`getPathParent`、`filepathToTree`、`treeToFilepath` 等);`genFspObj`(虛擬檔案系統);瀏覽器之下載名稱與資源網址.
- **盤點**: `git grep -n --untracked -e "fsPathAbs(" -- src`;新增收路徑之函數,依其有無等待歸入上表.
- **測試**: `test/fsCwdFix.test.mjs`(每個案例於子行程內以三種方式執行: 相對路徑而不切換、相對路徑且呼叫後立即切換至放有同名項目之另一資料夾、絕對路徑且切換;斷言結果取自原資料夾,另一資料夾逐位不變;呼叫前先占滿執行緒池)、`test/tools/fsCwdFixRunner.mjs`.切換工作目錄只在子行程內為之.
- **已知限制**:
  1. `fsWatchFile`、`fsWatchFolder` 交給 chokidar 者為絕對路徑,其內建略過之暫存檔樣式(`.swp`、`.swx` 等)依整個路徑判定,工作目錄之路徑含「.」者可能多略過或少略過此類檔案.
  2. Linux、macOS 之絕對路徑受系統之路徑總長上限與上層資料夾之搜尋權限限制;相對路徑原可避開者,轉換後可能失敗.
  3. 診斷輸出(`opt.logDetail`、`opt.funLog` 之細節)內原生錯誤之路徑為絕對路徑.
  4. 工作目錄已被刪除(Linux、macOS)而無法轉換者照原字串執行,由其後之檔案操作回報.
