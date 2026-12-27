# 規則帳本(fs 系 Core 於瀏覽器使用、Blob 完整讀取、選入檔案之唯讀 fs)

本檔 2026-12-23 新建(ws1526,Gitea #402、#403;排程第 1526、1540 項);全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-FS-BROWSER-01 `fs*Core` 只依賴注入之物件: 沒有 Node 內建模組、全域 `process` 與 `Buffer`、不能同步等待之環境亦可使用

- **規則**:
  1. `fs*Core` 及其靜態匯入之模組不匯入任何 Node 內建模組(`fs`、`path`、`crypto`、`events`、`stream` 等),不以存在為前提使用全域 `process`、`Buffer`.只有對外函數(不帶 Core)匯入內建.
  2. **雜湊**: 注入之 `opt.fs` 無 `createReadStream` 而有 `openAsBlob` 者,以其 Blob 分塊計算,不需 `opt.crypto`;有 `createReadStream` 者一律走原途徑.判定與允許之演算法之單一擁有者 `src/_fsBlob.mjs`(`isBlobFs`、`openBlob`、`BLOB_HASH_TYPES`).回傳非 Blob 者為相依無效.
  3. **讀文字與 JSON**: 內容只能非同步取得者用 `useSync: false` 與 `opt.fs.promises.readFile`(R-SYNC-ASYNC-01〔預設 true〕).
  4. **暫存檔名**: 沒有全域 `process` 者 pid 以 `0` 代之(`_fsSafe.tmpPathOf`〔Safe 系、原子寫入、`fsDownloadFileCore`〕、`fsDownloadFileVerifyCore`、`fsEnsureBinsCore`).
  5. **寫入流之背壓**(`fsMergeFilesCore`): `write` 回傳非 `true` 者等待該塊之 write callback,與寫入流之錯誤競速;不等 `drain` 事件(同步發出、不發出或 `write` 不回傳布林者皆不懸置),不留監聽器.任一塊之 callback 帶錯誤或 `write` 拋錯即視同寫入流出錯而中止(不論 `write` 之回傳值與是否為末塊),刪除切片前須等到該片全部塊之 callback 皆成功(注入之寫入流不保證依序觸發),此等待亦與寫入流之錯誤競速.callback 之錯誤於寫入流之 `errored` 為 Error 者改取後者(已 `destroy(err)` 之 Node 寫入流只給 `ERR_STREAM_DESTROYED`).寫入流於不帶錯誤之 `destroy()` 後不呼叫 callback 者仍會懸置,屬注入物之責任,JSDoc 已載.
  6. **占用重試**: 不能同步等待者立即再試(R-FS-ATOMIC-01 規則 2).
  7. **自製之 `opt.fs`** 須符合之行為寫於各函數 JSDoc: `readFile(fp, 'utf8')` 保留 BOM、無效位元組換成 U+FFFD、讀不全即拒絕;`lstatSync`(含 `{ bigint: true }`)提供 `dev` 與非 0 之 `ino`(否則 Safe 系無從認定所有權而保留項目並列於 `leftovers`).
- **盤點**: `test/fsNoNode.test.mjs` 於子行程以模組載入掛鉤封鎖全部內建模組並移除 `process`、`Buffer`、`Atomics.wait`,以純 JavaScript 之記憶體 fs(`test/tools/memFsKit.mjs`)實跑讀、寫、改名、合併、雜湊;封鎖失效者該檔之對照案轉紅.
- **測試**: 上列,另 `test/fsGetFileHashBlob.test.mjs`、`test/fsMergeFilesStream.test.mjs`、`test/fsRetryNoSleep.test.mjs`、`test/fsReadTextCore.test.mjs`、`test/fsReadJsonCore.test.mjs`、`test/fsWriteJsonCore.test.mjs`.指令: `npx mocha --no-parallel "test/fsNoNode.test.mjs" "test/fsGetFileHashBlob.test.mjs" "test/fsMergeFilesStream.test.mjs" "test/fsRetryNoSleep.test.mjs" --timeout 180000`.
- **已知限制**: `fsRenameFileSafeCore` 之暫存名於同一毫秒、同一隨機碼時可相同,與有無 `process` 無關(既有).

## R-BLOB-READ-01 以 Blob 或 File 計算雜湊須讀得完整內容,讀不到或讀不全即失敗

- **依據**: 使用者選入之檔案其後被刪除或改動者,瀏覽器可回報大小 0 或較短之內容;以空內容或部分內容算得之雜湊看似正常而被當成該檔之雜湊.
- **規則**: ①大小只於開頭讀一次;②大小為 0 者仍實際讀一次,讀不到者拒絕,讀得非 0 位元組者亦拒絕,真正之空檔回空內容之雜湊;③每塊之位元組數須等於應有之長度,否則拒絕,為帶 `code` 之 Error: 代碼 `E_SIZE_MISMATCH`,訊息 `can not read the whole content: the file may have been changed or removed`(2026-12-28 起;原為沒有 `code` 之 Error,`fs*Core` 為字串;破壞性變更第 199 項);②之讀得非 0 位元組者同此;④讀取失敗之原錯誤原樣交出(`getFile*`),`fs*Core` 依 R-FS-REJECT-01 處置.
- **單一擁有者**: `src/_blobChunks.mjs`(`readBlobChunks`);站點 `getFileBasicHash`、`getFileXxHash`(`getFileHash` 經此二者;雜湊類 6 個 Core 之 Blob 途徑亦經之).盤點指令: `git grep --untracked -n "readBlobChunks(" -- src`(定義 1、呼叫 2).
- **測試**: `test/getFileHashUnread.test.mjs`(大小 0 讀不到、讀得非 0、途中大小變 0、各塊多或少 1 位元組 × 三個函數,6 個 Core).
- **已知限制**: 內容改變而長度與修改時間皆未變者無從察覺.

## R-FSP-OBJ-01 `genFspObj(files, opt)`: 以選入之檔案做成唯讀之 `{ fs, path }`,供 `fs*Core` 注入

- **來源**: Gitea #403,排程第 1540 項;使用者裁定 `files` 為必須參數.收錄判準 R-SCOPE-01 ②(延伸 `fs*Core` 之注入介面與 `domDropFiles` 之回傳).
- **規則**:
  1. **`files` 必須給**: 未給、`null`、類陣列物件等同步拋 `invalid files: must be a FileList or an array`.本函數於任何環境皆不匯入、不取得、不回傳執行環境內建之 fs(不用 `process.getBuiltinModule`、動態匯入);Node 端讀磁碟者由其入口自行注入 `{ fs, path }`.why: 忘記給 `files` 時若改回傳真實 fs,同一段程式會讀到磁碟上之檔案而不報錯.
  2. **只讀**: 不提供任何寫入方法,亦不提供做不到之同步讀內容方法;需要者由各 Core 之相依檢查指出方法名稱.
  3. **行為對照 Node**: 種類、大小、修改時間、列舉次序、錯誤之 `code` 與 `syscall`、BOM 與無效位元組之處置同 Node;`path` 同 `path.posix`(工作路徑為 `/`;單一擁有者 `src/_pathPosix.mjs`).訊息與欄位不帶路徑;不支援之選項拋錯而不忽略.
  4. **輸入檢查**: 同一路徑重複、同一路徑既為檔案又為資料夾、檔案之路徑為根者同步拋錯,訊息以索引指出元素.
  5. **讀取失敗**: 選入後被刪除者 `ENOENT`(執行環境不分者 `EIO`),被改動、讀不全者 `EIO`,原錯誤置於 `cause`;不得回空內容.
  6. `opt.useIgnoreCase`(預設 `false`)經 `getOptReader` 讀取,非預期者取預設(K3).
- **可用之 Core**(以全部 44 個 `fs*Core` 實跑,`test/tools/genFspObjCores.mjs` 之呼叫表須含每一個 Core): 可用 18 個(判定與列舉 10、`fsReadTextCore`／`fsReadJsonCore` 之 `useSync: false`、雜湊 6);`fsRealPathCore` 缺 `readlinkSync`,`fsGetFileHashCore` 之 `useSync: true` 缺 `openSync`、`readSync`、`closeSync`,寫入類 25 個缺寫入方法(`fsAppendLineCore` 缺 `openSync`、`fstatSync`、`readSync`、`writeSync`、`closeSync`).
- **測試**: `test/genFspObj.test.mjs`(與 Node 之 `fs`、`path.posix` 對照、固定種子亂數路徑、內建模組封鎖之子行程、真實 fs 不外流)、`test/genFspObjBrowser.test.mjs`(Chromium: `<input webkitdirectory>`、`filesTree`、`entries`、逾 100 檔、刪除與改動;打包結果不含任何模組匯入).
- **已知限制**: 大小寫對照與列舉次序於喬治亞、切羅基、帶下標 iota 之希臘字母及較新之擴充字母與 Windows 不盡相同;只以 Chromium 實測,未測 Firefox、Safari.
