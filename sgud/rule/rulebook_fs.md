# 規則帳本(檔案系統、下載與外部執行檔取得)

本檔自 `sgud/rule/rulebook.md` 搬移而來(2026-10-28 整理,wsemi-run08):各節之節號與標題不變、內容逐字未動;全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

2026-10-29(wsemi-run10)再整理: R-DL-VERIFY-01 移至 `sgud/rule/rulebook_dl.md`、R-BIN-ENSURE-01 移至 `sgud/rule/rulebook_bin.md`(節號與標題不變、內容逐字搬移).

## R-FS-RESULT-01 fs 結果物件之形狀與文件;逐項刪除不跟隨連結

- 規則:
  1. 文件載為「結果物件」之 fs 函數,所有出口回 `{ success }` 或 `{ error }`(error 值為錯誤訊息字串或 Error 物件,文件載明),不回裸值.
  2. 回傳結果物件者其 JSDoc 必載為結果物件(含 success 與 error 各代表什麼).
  3. 清空資料夾之逐項刪除以 `fs.lstatSync` 判型別(不跟隨連結): 真資料夾 `rmSync(recursive, force)`;檔案與連結(符號連結、junction,含目標已不存在之懸空連結)`unlinkSync` 只移除本身.檔案不用 rmSync: Windows 下 rmSync 之錯誤訊息帶 `\\?\` 前綴且非 ASCII 路徑亂碼.
  4. 清空之目標本身為連結(junction、符號連結)時不清空,回 `{ error: 'input path is not a folder' }`(不經連結刪除他處內容,設計事實).
- 盤點指令: `src/fs*.mjs` 之 `return` 敘述與 `@returns` 對照(2026-10-14 以 `tmp/run02/scan-fs-returns.mjs` 盤點).
- 站點全集與判準(2026-10-14): 66 檔,回傳結果物件 24 檔;出口形狀: fsCleanFolderCore 之建立失敗原回 `r.error`(裸值)——已套;JSDoc: fsReadText、fsReadTextCore、fsReadJson、fsWriteText、fsWriteTextCore、fsWriteJson 原與實作不符——已套. 2026-12-23 ws1526 增 `fsReadJsonCore`、`fsWriteJsonCore`(已套;非同步模式同為結果物件). 2026-12-24 增 `fsAppendLine`、`fsAppendLineCore`(規則 5～7 已套;R-FS-APPEND-LINE-01).
- 已知限制: 清空時某項刪除失敗即回 `{ error }` 並停止(已刪者不復原);子資料夾內被占用之檔,其錯誤訊息來自 rmSync(亂碼,Node 端問題).
- (2026-11-17 ws492d 註: 下列測試描述之「win32 下執行中之檔案之錯誤訊息保留原完整路徑(無 `\\?\`)」已依 R-FS-ERRMSG-01 改為斷言 `message === 'operation failed (code EPERM)'`、`code === 'EPERM'`、不含路徑與 `\\?\`.)
- 測試: `test/fsCleanFolder.test.mjs` 之 `describe(\`fsCleanFolder 結果物件(R-FS-RESULT-01)\`)` 段 8 案(夾具 `test/_tmp/fsCleanFolder/`,after 刪除):建立失敗 3 形(上層為檔案、undefined、空字串)回 `{ error }` 而非裸 Error;目標為檔案;內含懸空 junction 與檔案時清空成功;內含 junction 時不動其指向之外部資料夾;目標本身為 junction 時不清空;win32 下執行中之檔案之錯誤訊息保留原完整路徑(無 `\\?\`).守門變異 G5(逐項一律 rmSync)被抓.指令: `npx mocha --no-parallel test/fsCleanFolder.test.mjs --timeout 180000`.
- 變更紀錄:
  - 2026-10-14: 依 w-component-vue 之 `建議wsemi修正-fsCleanFolder.md` 與主控裁示:建立失敗(上層為檔案、undefined、空字串等)由裸 Error 改為 `{ error }`;懸空連結不再使清空中止;6 檔 JSDoc 更正.w-package-tools 內附之 wsemip 需重新打包方生效.
- 2026-10-16 增訂(主控 run01 複審裁示 2、N8):
  5. (**2026-11-17 ws492d 增訂,見 `rulebook_secopt.md` R-FS-ERRMSG-01**: 捕捉之值為 Node 原生錯誤〔真 Error 且 `code` 為不以 `E_` 起頭之字串,如 ENOENT、EPERM〕者,不再原樣回傳,改為**新建之 Error**,`message` 為 `operation failed (code <CODE>)`、只保留 `code`〔無 `path`、`dest`、`syscall`、`errno`、`cause`〕;無 `code` 之 Error、字串與其餘值之處置不變;win32 下執行中之檔之 EPERM 因而不再保留原完整路徑.)`error` 值恆為 truthy: 捕捉之值一律經單一擁有者 `src/_toResultError.mjs`(內部,不進 index,只匯入 `_errToStr`、`_isRealError`): 真 Error(經 `_isRealError`,含跨 realm 與無原型者,原樣回傳而保留 code;2026-10-16 外審 opus F03,原只以 instanceof 判定而把跨 realm 之 Error 轉成字串)或非空字串原樣;其餘(null、undefined、空字串等)經 `_errToStr`,仍為空字串者 `'unknown error'`.是否出錯一律以布林旗標判定,不以錯誤值 `!== null` 為哨兵(錯誤值本身可為 null).修前之觀察: fsWriteJson 之 toJSON、fsReadTextCore/fsWriteTextCore 之注入 fs 拋 null 時回 success 並寫出空內容,拋 undefined 時回 `{ error: undefined }`;fsCleanFolderCore 之目標不存在而自動建立拋 null 時偽回 `{ success: 'done: …' }`.
  6. JSDoc 載 error 之型別「(說明字串或Error物件)」: fsCreateFile、fsCreateFolder、fsDeleteFile、fsDeleteFolder、fsRenameFile、fsRenameFolder 及其 Core(12 檔),與 fsCopyFile、fsCopyFileCore、fsCopyFolder、fsCopyFolderCore(4 檔).結果物件之 error 不統一型別(規則 1 已允許兩型).
  7.(run02 同類補齊)回傳結果物件之 fs 函數不同步拋出: 前置檢查(fsExistsCore、fsIsFileCore、fsIsFolderCore、上層資料夾之檢查與建立,含注入 opt.fs 之 lstatSync/statSync 拋錯)與實際操作置於同一 try 內,轉為 `{ error }`(error 依規則 5).fsCopyFile、fsCopyFolder 同(R-FS-REJECT-01 規則 2).opt 本身或其屬性不可讀(getter 拋錯、已撤銷之 Proxy)同: 對外函數之 `{ fs, ...opt }` 展開在 try 內(useSync:false 者 resolve `{ error }`);Core 之相依讀取依 R-FS-DEPS-01 規則 7(2026-12-08:不可讀者視為相依缺漏,回缺漏之固定說明字串,不帶讀取之原錯誤),其他鍵之讀取在 try 內. **例外(2026-12-23 ws1526)**: `fsWriteJsonCore` 之 `opt.useFormat` 非決定結果正確性之鍵,與相依同一次讀取,讀取拋錯取預設 `false` 而照常寫入(K3);對外 `fsWriteJson` 維持 `{ error }`(其對外行為不在該輪變更範圍).
- 站點全集與判準(2026-10-16,結果物件 24 檔;盤點: Grep `src/fs*.mjs` 之 `error:`、`success:`,與 `existsSync\(|lstatSync\(|statSync\(|fsIsFileCore\(|fsIsFolderCore\(|fsExistsCore\(|getPathParent\(` 是否於 try 內):
  - 規則 5 已套: fsWriteJsonCore(ws1526 起,fsWriteJson 為其包裝)、fsReadTextCore、fsWriteTextCore、fsCreateFileCore、fsCopyFileCore(sync/async)、fsCopyFolderCore(sync/async)、fsCreateFolderCore、fsDeleteFileCore、fsDeleteFolderCore、fsRenameFileCore、fsRenameFolderCore、fsCleanFolderCore;對外 11 檔委派 Core.刻意不套: fsReadJsonCore(fsReadJson 為其包裝;讀檔錯誤由 `readTextWith` 回傳,其已把非字串之內容判為相依無效,故 JSON.parse 之輸入恆為字串,失敗以固定訊息之 SyntaxError 回報);fsReadText、fsWriteText 對外(固定內建 fs,error 恆為 Error,既載正確).
  - 規則 7 已套: fsDeleteFileCore、fsDeleteFolderCore、fsCreateFolderCore、fsRenameFileCore、fsRenameFolderCore、fsCleanFolderCore、fsWriteTextCore、fsCreateFileCore、fsCopyFileCore、fsCopyFolderCore;不適用: fsReadTextCore(無前置檢查)、fsWriteJsonCore(前置檢查不拋,寫檔委派 `writeTextWith`)、fsReadJsonCore.
  - 規則 6 已套: 上列 16 檔 JSDoc;fsWriteJson、fsWriteJsonCore、fsReadTextCore、fsReadJsonCore、fsWriteTextCore 補「拋出非Error之值時為其字串」.
- 已知限制(2026-10-16): 庫內呼叫端忽略 fsCreateFolderCore/fsDeleteFileCore/fsDeleteFolderCore 之結果物件者(fsCopyFileCore、fsCopyFolderCore、fsRenameFileCore、fsRenameFolderCore、fsWriteTextCore、fsCreateFileCore、fsDownloadFileCore、fsMergeFilesCore、fsSyncFolderCore 之上層夾建立與切片刪除),規則 7 使注入之 lstatSync 拋錯改回 `{ error }` 而被忽略;建立資料夾類者後續操作自行失敗並回報(不致偽成功);fsMergeFilesCore 之切片刪除失敗被忽略、合併仍 resolve、切片殘留(真實 EBUSY 於 HEAD 即如此,是否回報屬另裁).回布林之 fsIsFileCore、fsIsFolderCore 於注入之 lstatSync 拋錯時同步拋出(JSDoc 未載,另案).fsCreateFileCore 之 JSDoc 載 opt 可為編碼字串,實作取 `get(opt, 'encoding')` 而忽略字串 opt(讀碼,另案).
- 測試(2026-10-16): 子行程執行器 `test/tools/fsFailRunner.mjs`(RO17~RO38、CF/CD 各案;每案掛 unhandledRejection/uncaughtException 記錄器;夾具 `test/_tmp/fsFail-<案名>/` 用到才建、finally 刪)、呼叫端 `test/tools/fsFailRun.mjs`(`runFsFail`、`rErr`);各檔 `describe(\`<函數>[Core] 結果物件(R-FS-RESULT-01)\`)`: fsWriteJson 4、fsReadText 1、fsWriteText 2、fsCreateFile 2、fsCopyFile 6、fsCopyFolder 5、fsDeleteFile 2、fsDeleteFolder 2、fsCreateFolder 2、fsRenameFile 2、fsRenameFolder 2、fsCleanFolder 3.指令: `npx mocha --no-parallel test/fsWriteJson.test.mjs test/fsReadText.test.mjs test/fsWriteText.test.mjs test/fsCreateFile.test.mjs test/fsCopyFile.test.mjs test/fsCopyFolder.test.mjs test/fsDeleteFile.test.mjs test/fsDeleteFolder.test.mjs test/fsCreateFolder.test.mjs test/fsRenameFile.test.mjs test/fsRenameFolder.test.mjs test/fsCleanFolder.test.mjs --grep "R-FS-RESULT-01" --timeout 180000`.

## R-FS-REJECT-01 fs 系回傳 Promise 者: 拒絕值一律為字串、不同步拋出、失敗不偽成功、不懸置、不殘留資源

- 依據: 主控 run01 複審裁示 1(① (a) 全改字串,格式依族保留)與必修 N1~N7、N9、N11;審計輸入空間表 `tmp/run01-1016/fs/fs-reject-table.md`(66 檔 140 格).
- 單一擁有者: 錯誤值轉字串 `src/_errToStr.mjs`(R-CODEC-ERR-01 規則 3).
- 範圍: 回傳 Promise 之 fs 函數 18 個(對外與 Core 各 9): fsGetFileBasicHash、fsGetFileXxHash、fsGetFileHash、fsGetFolderBasicHash、fsTreeFolderWithHash、fsGetFilesWithHashInFolder、fsSyncFolder、fsMergeFiles、fsDownloadFile 及其 Core(2026-11-30 ws765b 起 fsDeleteFileSafe、fsDeleteFolderSafe 改為同步結果物件,移出本規則,改屬 R-FS-SAFE-01 規則 13);另 fsBuildWriteStreamText 之 create/end、fsSrlog;fsCopyFile、fsCopyFolder 之 `useSync:false`(resolve 結果物件、不觸發 reject,屬 R-FS-RESULT-01)適用規則 2、6.
- 規則:
  1. (**2026-11-17 ws492d 增訂,見 `rulebook_secopt.md` R-FS-ERRMSG-01、R-FS-MSG-V20-01**: 捕捉之錯誤值為 Node 原生錯誤〔帶 `code` 之真 Error,不含 `E_` 起頭者〕者,拒絕值為 `operation failed (code <CODE>)`〔不含 `Error: ` 前綴與路徑〕,經 `_fsErrMsg.fsErrMsg`;無 `code` 之 Error 仍為 `String(err)`;前置檢查中「不是檔案/資料夾」之說明字串不再回顯路徑,改 `invalid fp: must be an existing file` 等 V19 格式;`fsDownloadFileCore` 之下載失敗訊息由 `failed to download url[…] to file[…]: <原因>` 改 `failed to download: <原因>`.)拒絕值一律為字串(`typeof v === 'string'`): 前置檢查為說明字串;捕捉之錯誤值(Error、null、undefined、注入物拋出之任意值)經 `_errToStr`(Error 得 `String(err)` 即 `名稱: 訊息`).例外依既載格式: fsMergeFiles(Core 與對外包裝)為 message(message 為字串者取之,否則 `_errToStr`;R-CODEC-ERR-01 規則 2;外審 opus F15 與 fsopt ⑦-1);fsDownloadFileCore 之下載失敗與輸出夾之檢查/建立失敗(含注入之 lstatSync 拋錯)維持 `failed to download url[…] to file[…]: <訊息>`,其輸入檢查(urlIn、fpOut、opt.pipeline)改為說明字串.
  2. 不得同步拋出、不得以非字串 reject: 前置檢查(含呼叫端 `opt.fs` 經對外函數之 `{ fs, ...opt }` 覆蓋內建 fs 後之 lstatSync/statSync 拋錯,與 fsTreeFolderCore、fsGetFilesInFolderCore 之同步拋錯經雜湊族傳上者)一律在 try 內(或 async 函數內並捕捉),依規則 1 轉字串;回傳結果物件者(fsCopyFile、fsCopyFolder)轉為 `{ error }`,不觸發 reject.**opt 本身或其屬性不可讀**(getter 拋錯、已撤銷之 Proxy)同: 對外函數之 `{ fs, ...opt }` 展開在 try 內(2026-10-16 外審 opus F02;原 22 函數中 21 個同步拋出或以 Error 物件 reject);Core 之相依讀取依 R-FS-DEPS-01 規則 7(2026-12-08:不可讀者以相依缺漏之固定說明字串 reject,不帶讀取之原錯誤).
  3. 串流事件監聽器(`'readable'`、`'data'`、`'end'`、`'error'`)本體包 try: 呼叫注入物(hash.update/digest、input.read、hasher.update)拋錯即銷毀串流並以規則 1 之字串 reject(兩支雜湊 Core 於讀取流關閉後才落定,見 R-FS-STREAM-DONE-01);不得成未捕捉例外、不得懸置、不得以出錯後之雜湊 resolve(同 R-CODEC-ERR-01 規則 2、R-PM-SETTLE-01 規則 2).
  4. 不得偽成功:
     a. fsGetFileXxHash(及 fsGetFileHash 之 xxhash64 分支)之 chunkSize 非正整數(0、負數、小數、非數字)或超過上限 2^30 時改用預設值(以 ispint 判定;0 讀出空內容而得空雜湊 `ef46db3751d8e999`,負數與小數原為 highWaterMark 錯誤;Node 24 下 2^31 懸置、2^32 得空雜湊、2^53 與 Infinity 為 RangeError——外審 opus F21).
     b. (2026-11-30 ws765b 起不適用: 兩函數改為同步結果物件,重試與不存在之處置見 R-FS-SAFE-01 規則 13;以下為舊契約之紀錄)fsDeleteFileSafe、fsDeleteFolderSafe 之最後一次嘗試仍為可重試之錯誤(EBUSY)時 reject 字串(最後一次之錯誤經 `_errToStr`),不得 resolve `done: …`;非 EBUSY 之錯誤立即 reject;標的不存在仍視為成功(既有設計),含重試期間標的被他方刪除(檔案版遇 ENOENT 且標的確已不存在時 resolve `file does not exist: …`,與資料夾版之 `rmSync({ force: true })` 一致——外審 opus F18).
     c. fsSyncFolder 之內部複製(fsCopyFolderCore、fsCopyFileCore)與刪除目標內多出之項目(fsDeleteFileCore、fsDeleteFolderCore)之結果物件帶 `error` 鍵即視為失敗(不以 error 值之真假判定,同 R-FS-RESULT-01 規則 5 不以錯誤值為哨兵),reject 該錯誤之字串,不得 resolve true(刪除一段為外審 opus F13).
  5. 不得懸置: fsBuildWriteStreamText 之 create 失敗或未 create 時呼叫 end() 須 resolve(不同步拋出、無開啟中之串流即直接 resolve,以 `stream === null || stream.closed` 判定);create 回傳 Promise(JSDoc 載明),該 Promise 先標記已處理(`pm.catch(() => {})`,await 者仍收到 rejection),create 失敗後之 write 不動作不拋錯(依 JSDoc 範例流程 create→write→end→await 給無效 fp 時,不同步拋出、無 unhandledRejection——外審 opus F14;「未呼叫 create 即 write」維持同步拋 TypeError 之既有約定).
  6. 不得殘留資源: fsCopyFileCore、fsCopyFolderCore(async)以 pipe 複製時,讀取流或寫入流任一端出錯即 destroy 兩端(釋放檔案控制代碼);含寫入流之建構子同步拋錯(目標路徑含 NUL 等)時銷毀已建立之讀取流(2026-10-16 外審 opus F01,CF11、CD10).測試判準為串流本身之 `destroyed` 與 `fd`(以 opt.fs 代理攔得之串流);`process.getActiveResourcesInfo()` 看不到開啟中之 fd(修前修後皆 `[]`),只作附帶斷言.落定之時點(兩端皆關閉後)見 R-FS-STREAM-DONE-01.
  7. 內部產生之 Promise 不得無人接: fsSrlog 之 `core()` 須接 rejection 並以 console.log 記錄(記錄包 try),不得成 unhandledRejection 致無處理器時行程以離開碼 1 結束(同 R-PM-SETTLE-01 規則 2、10).
  8. catch 內讀錯誤值之屬性(`err.code` 等)須可承受 null、undefined 與任意值(以 `get` 讀取或先判物件).
  9. JSDoc: 上列 22 檔之 `@returns` 載「reject回傳錯誤訊息字串」;同步回陣列者(fsTreeFolder、fsGetFilesInFolder、fsGetFoldersInFolder 及其 Core)、fsBuildReadStreamText、fsEvem 之 emit 之同步拋錯載於 JSDoc(N11);fsBuildWriteStreamText 載 create/end 之回傳.
  10. (2026-10-29 wsemi-run09,run08 只列不修缺陷②③,專案原則 14)注入之 `fs` 與重試終點: ①`fsDeleteFileSafeCore`、`fsDeleteFolderSafeCore` 之 `opt.fs` 為 null、非物件(字串、數字)或無 `statSync` 函數時 reject 字串 `opt.fs is invalid: it must be an object providing statSync (and lstatSync, unlinkSync|rmSync)`,並通知 `fail`(n 為 0、code 為 null)(原 `fsExistsCore` 吞掉對 null 呼叫 `statSync` 之 TypeError 而判標的不存在,回傳 `file does not exist: …` 之成功而未刪任何東西;對外函數 `{ fs, ...opt }` 展開使呼叫端給 `fs: null` 或 `fs: undefined` 亦然).僅檢 `statSync` 是因 `fsExistsCore` 只吞它之錯誤;缺 `lstatSync`、`unlinkSync`、`rmSync` 者其 TypeError 本在 try 內以字串 reject,不另檢.內部檢查模組 `src/_fsMissFns.mjs`.②重試耗盡不多等: 最後一次嘗試遇 EBUSY 後直接 reject(原再 `await delay(300)` 才 reject,多等 300ms 且無用),`onTrace` 之 `retry` 只在之後還有下一次嘗試時通知(n 小於 numRetry),`giveup` 於最後一次失敗當下通知.
- 盤點指令: Glob `src/fs*.mjs`;Grep 其內 `reject\(|throw new Error|\.on\('(error|readable|data|end)'|err\.code|errTemp !== null`,逐一核對規則 1~8;`git grep -n "@returns" -- "src/fs*.mjs"` 核對規則 9.
- 已知限制: 拒絕值為字串後拿不到 `err.code` 與 stack(自有下游經查不讀 code,`tmp/run01-1016/downstream/downstream.md` A 類);fsSyncFolder 之目標內多出之項目為連結(junction)時 fsDeleteFolderCore 以 lstat 判非資料夾而回 error,規則 4c 使同步 reject `input path is not a folder`(修前 resolve true 而連結殘留;是否改以 unlinkSync 移除連結待裁示);fsSrlog 回傳 log 函數(非 Promise),其 opt 不可讀之處置無規格句(未套規則 2 之 opt 句);fsTask 監看夾內有懸空 junction 時雜湊失敗之 reject 被吞,不發 change 亦不發 error(N10,屬監看語意,主控裁示文件化,另案);注入之串流以非 Buffer 之 data(如數字)餵入時 XxHash 仍得空雜湊(XH12,僅注入可觸發);fsCopyFile(async)之來源讀取失敗時目標檔可能已被寫入流建立為空檔,不刪除(不刪呼叫端可能既有之檔).
- 站點全集與判準(2026-10-16,run02 實作後):
  - 已套: fsGetFileBasicHashCore(1、2、3、9)、fsGetFileXxHashCore(1、2、3、4a、9)、fsGetFileHashCore(2、9)、fsGetFolderBasicHashCore(1、2、9;補資料夾前置檢查)、fsTreeFolderWithHashCore(1、2、9)、fsGetFilesWithHashInFolderCore(1、2、9)、fsSyncFolderCore(1、2、4c、9)、fsDeleteFileSafeCore/fsDeleteFolderSafeCore(1、2、4b、8、9)、fsMergeFilesCore(1 例外 message、2、9)、fsDownloadFileCore(1、2、9)、fsBuildWriteStreamText(1、2、5、9)、fsCopyFileCore/fsCopyFolderCore(2、6)、fsSrlog(7;另 `srlog()` 於 useLoc 而堆疊無呼叫端位置時同步拋 `can not parse stackLines`,JSDoc 已載);對外 11 檔之 `@returns` 同改(9).
  - 只改 JSDoc(規則 9/N11,行為不改): fsTreeFolder、fsGetFilesInFolder、fsGetFoldersInFolder 及其 Core(同步回陣列者,fd 非資料夾或列舉失敗同步拋 Error)、fsBuildReadStreamText(fp 非檔案同步拋 Error)、fsEvem(emit 寫入失敗同步拋 Error).
  - 刻意不套: fsBuildWriteStreamText 之 write 未 create 即同步拋 TypeError(JSDoc 載須於create後呼叫,無規格句);XxHashCore `'end'` 內 digest 為第三方 wasm 不可注入(已包 try,無測試).fsDownloadFileVerify(Core)(2026-10-28 新增)之規則 1 刻意不套: 以 Error 物件(帶 code 等)reject,見 R-DL-VERIFY-01 規則 4;規則 2(不同步拋出、opt 不可讀轉為 reject)、5(不懸置)、6(不殘留)照套.
- 測試(2026-10-16): 子行程執行器 `test/tools/fsHashFailRunner.mjs`(雜湊族與 fsSyncFolder:BH01–15、XH01–17、FH01–05、GB01–08、TW01–06、FW01–07、SY01–06,無處理器 5 案;XH12 為 pending 之已知限制;Error 來源之期望值於子行程以同一錯誤直接呼叫得 `String(err)`)與 `test/tools/fsFailRunner.mjs` + `test/tools/fsFailRun.mjs`(DF01–09、DD01–08、MG01–05、DL01–08、WS01–07、CF、CD、EV02/EV03 各兩模式);各檔 `describe(\`<函數> 失敗回報(R-FS-REJECT-01)\`)`.Windows 真實觸發(icacls ACL 拒讀、cmd ping 持檔之 EBUSY、他程序 cwd 之 EPERM)於他平台 skip,夾具與子程序 finally 清除並回驗.HEAD 副本紅 88 案(fsh 41、fso 47)、修後綠.守門變異 fso 6/6 被抓.外審補修(2026-10-16)增列: CF11、CD10(寫入流建構子同步拋錯,F01)、opt 不可讀 36 函數 × 2 形(getter 拋錯、已撤銷 Proxy;`fsFailRun.mjs` 之 `itOptUnreadable` 與 fsHashFailRunner 之對應案,F02;修前 36 紅)、SY07–SY08(刪除多出項目失敗,F13)、WS08–WS11(範例流程 × 無效 fp,F14)、MG06–MG07 與 message 非字串 6 案、OU-fsMergeFiles(對外與 Core 同格式,F15)、DF10–DF12、DD09–DD11(EBUSY→成功、EBUSY→EPERM、EBUSY→ENOENT,F18/F19)、XH18–XH20、FH06(chunkSize 2^31、2^32、2^53,F21);變異 13/14 被抓(未抓者為重複 create 之等價變異).指令: `npx mocha --no-parallel test/fsGetFileBasicHash.test.mjs test/fsGetFileXxHash.test.mjs test/fsGetFileHash.test.mjs test/fsGetFolderBasicHash.test.mjs test/fsTreeFolderWithHash.test.mjs test/fsGetFilesWithHashInFolder.test.mjs test/fsSyncFolder.test.mjs test/fsDeleteFileSafe.test.mjs test/fsDeleteFolderSafe.test.mjs test/fsMergeFiles.test.mjs test/fsDownloadFile.test.mjs test/fsBuildWriteStreamText.test.mjs test/fsCopyFile.test.mjs test/fsCopyFolder.test.mjs test/fsSrlog.test.mjs --grep "R-FS-REJECT-01" --timeout 180000`.
- 變更紀錄: 2026-10-16 依主控 run01 複審裁示 1 與 N1–N7、N9、N11 新訂並實作(破壞性變更見文末〈破壞性變更紀錄〉第 1 條).2026-10-29 wsemi-run09 增規則 10(注入 fs 驗 statSync、重試耗盡不多等 300ms;破壞性變更見 `rulebook_breaking_39to44.md` 第 41 項).


## R-FS-EVEM-NAME-01 fsEvem 之事件名稱即事件檔案檔名: 須為單一安全檔名,寫入不得離開事件資料夾,含 `.` 之名稱原樣送達

- 依據: wsemi-run08 〈發現之問題〉§8 第 3 項(安全缺陷,主控 wsemi-run09 令最優先處理): `fsEvem` 的 `emit(evName, …)` 以 `path.resolve(fd, evName)` 為事件檔案位置,事件名稱含 `..`、路徑分隔字元或絕對路徑者可寫出事件資料夾之外(`'../x'` 寫到上一層;絕對路徑直接寫到該位置);收端又以 `getFileTrueName` 去掉最後一段,含 `.` 之名稱(`'user.login'`)收端還原為 `'user'`.專案原則 14: 不做舊版相容、直接改正確行為.
- 規則:
  1. 事件名稱須為單一安全檔名,否則 `emit` 同步拋 `Error`(`fsEvem: invalid event name "<前 40 字>": <原因>`)且不寫出任何檔案: 非字串(含 `String` 包裝物件、null、undefined、數字、物件)、空字串、UTF-8 位元組數逾 200、含路徑分隔字元(`/`、`\`)或 `< > : " | ? *` 或控制字元(碼位小於 32)、等於 `.` 或 `..`、以 `.` 或空白結尾(Windows 去掉結尾之 `.` 與空白而與他名衝突)、為 Windows 裝置名稱(`CON`、`PRN`、`AUX`、`NUL`、`COM1`–`COM9`、`LPT1`–`LPT9`,不分大小寫,含其後接副檔名者).單一擁有者: `src/fsEvem.mjs` 之 `checkEvName`.
  2. 寫入前再驗: `path.resolve(path.resolve(fd), evName)` 之 `dirname` 須恰等於事件資料夾絕對路徑且 `basename` 等於事件名稱(規則 1 之保險),不合同樣拋 Error、不寫檔.
  3. 事件名稱即檔名(含 `.` 與副檔名): 收端以 `path.basename(msg.fp)` 取名稱,不再去掉最後一段; `'user.login'`、`'v1.2.3'` 原樣送達本程序監聽器與 `onTrace` 之 `emit` 事件.事件資料夾內其他程序或人工放入之檔案(如 `bad.txt`)之事件名稱為其完整檔名(`skip` 事件之 `evName` 同).
  4. 只擋「名稱」: 事件內容(`{ pkg, time }`)、keySys 本地派發等既有語意不變(`clear()` 原刪除整個事件資料夾,2026-12-01 ws802 起只刪本實例寫入之事件檔,見 R-FS-EVEM-CLEAR-01).
- 盤點指令: Grep `path\.resolve\(fd|getFileTrueName` 於 `src/fsEvem.mjs`(應無 `getFileTrueName`);Grep 其他以使用者字串組檔案位置之站點 `path\.resolve\(\w+, \w+\)` 於 `src/fs*.mjs` 逐一判斷是否同類(本輪未全面盤點,見已知限制).
- 站點全集與判準: 已套: `fsEvem` 之 `writeEventFile`(寫)與 `evl.on('change')`(讀)兩站;刻意不套: 無.
- 測試: `test/fsEvem.test.mjs` 〈事件名稱安全案〉新增 4 案(3 案修前紅、1 案安全名稱對照修前後皆綠)+ 1 案更新(`skip` 之 `evName` 為完整檔名,修前紅).修前紅(HEAD 副本 `src`、四個測試檔)共 11 案紅,含此 4 案(摘要 `agent-out/wsemi-run09-evidence/quiet-run-summaries/` 之 `defect-red2`);修後 112 passing(含 fsDeleteFileSafe、fsDeleteFolderSafe、fsTask、evemSafe).
- 已知限制:
  - 不分大小寫之檔案系統(Windows、macOS 預設)上大小寫不同之名稱(`'Foo'` 與 `'foo'`)為同一事件檔案,收端得到先建立者之大小寫(JSDoc 已載).
  - (2026-12-01 ws802 已處置,R-FS-EVEM-CLEAR-01)多程序共用同一事件資料夾時,一個程序 `clear()` 會刪除整個資料夾而影響其他程序(run08 §8 第 3 項③).
  - 其他 `fs*` 函數以呼叫端字串組檔案位置者(如 `fsCreateFile` 之 `fp`)本就以位置為介面,不在本規則範圍.
- 變更紀錄: 2026-10-29 wsemi-run09 新訂並實作(破壞性變更見 `rulebook_breaking_39to44.md` 第 41 項).

## R-FS-EVEM-CLEAR-01 fsEvem 之 `clear()` 只刪除本實例寫入之事件檔,事件資料夾只在由本實例建立且已空時移除

- 依據: 第 802 項④(ws801 內部複審之範圍外發現,主控裁 A): 原 `clear()` 以 `fsDeleteFolder(opt.fd)` 遞迴刪除整個事件資料夾,使用端把 `opt.fd` 指向既有資料夾者連同其中非事件檔一併刪除;多程序或多實例共用同一資料夾者,一方之 `clear()` 刪掉他方之事件檔.裁示之兩選項「依命名規則只刪事件檔」與「只在資料夾由本函數建立時才刪整夾」之取捨: 事件檔之命名規則(R-FS-EVEM-NAME-01 規則 1)為任一安全檔名,與非事件檔無從區分,故改以「本實例寫入者」(寫入後所記之識別)判定;資料夾只在本實例建立時才移除,且以 `rmdirSync`(只移除空資料夾)而不遞迴——本實例建立後他方放入之檔亦保留.兩者並用,刪除範圍恆為「本實例寫入之事件檔＋本實例建立之空資料夾」.
- 規則(2026-12-01 ws802):
  1. **記錄**: `emit` 寫出事件檔後即以 `_fsSafe.ownedId`(`lstatSync` 之 bigint `dev`／`ino`)記 `絕對路徑 → 識別`(每次寫入皆重取);事件資料夾於建立前不存在而由本實例 `fsCreateFolder` 建立,且建立後為實體資料夾者記其識別(`fdId`;原已存在或取不到識別者為 null).
  2. **清除**(`clear()`,每次呼叫): 停止監看後,對所記之每個事件檔經 `_fsSafe.removeEntry`(`isDir: false`、`id`、`requireId: true`、`retries: 3`、不跟進連結、占用類重試)刪除——已不存在者略過,種類不合、識別不符(被他方換掉)或取不到者不刪;之後清空所記.事件資料夾: `fdId` 非 null 且現為實體資料夾、識別相同者,以 `rmdirSync` 移除(`retryBusy`,可重試碼為占用類 `BUSY_CODES`,**不含 `ENOTEMPTY`**——仍有他方之事件檔或使用端之檔為常態,不為之同步等待約 300 ms;內部複審指出),移除成功即把 `fdId` 設為 null(其後之 `clear()` 不再以舊識別移除他方於原處重建之資料夾:檔案系統可能重用 ino);仍有他方之檔者移除失敗而保留.一律不拋錯(無法刪除者留下且不通報,同原 `clear()` 之不回報).
  4. **同一事件名稱之事件檔為各實例共用之同一檔**(跨程序廣播即寫同名檔): 他實例其後以 `writeFileSync` 就地覆寫者 `dev`／`ino` 不變,仍視為本實例寫入而於本實例之 `clear()` 刪除(內部複審指出;以內容或時間比對另判非本規則之範圍,JSDoc 已載).
  3. **不刪除**: `opt.fd` 原已存在者之資料夾本身與其中之其他檔案、他程序或他實例寫入之事件檔(含收到之事件)、本實例建立後他方放入之檔、被移走後於原處重建之資料夾.
- 盤點指令: Grep `fsDeleteFolder|rmSync|rmdirSync|removeEntry` 於 `src/fsEvem.mjs`(預期只有 `removeEntry` 1、`rmdirSync` 1,無 `fsDeleteFolder`、`rmSync`).
- 站點全集與判準: `fsEvem` 之 `clear`(已套);同類(刪除呼叫端給定之資料夾)之他函數: `fsTask`、`fsSrlog` 無清除資料夾之介面,`fsCleanFolder`／`fsDeleteFolder` 為呼叫端明示之刪除(刻意不套).
- 測試: `test/fsEvem.test.mjs`〈fsEvem clear只刪除本實例寫入之事件檔(第802項④)〉8 案: 既有資料夾內之他檔與資料夾保留、既有之空資料夾保留、本實例建立而只含自己事件檔者移除(不變之守門)、本實例建立後他方放入之檔保留、事件檔被換掉者不刪、資料夾被換掉者不刪、同名事件檔被他實例就地覆寫者仍刪(規則 4 之守門)、同一資料夾之他實例之他名事件檔保留;修前紅 6/8(守門 2 案修前亦綠),變異 6/6 殺(見 ws802 報告).
- 已知限制: ①同一資料夾之多個實例中,未建立資料夾之實例最後清除時,空資料夾留下(不移除非本實例建立者);刪除待決之事件檔使資料夾暫時非空者,建立者之 `rmdirSync` 不重試而空資料夾留下;②識別取不到之檔案系統上,事件檔皆不刪(fail-closed,同 R-FS-SAFE-01 規則 11);③強制終止之程序之事件檔留下(原可由他程序之 `clear()` 一併刪除);④識別比對與刪除之間之競態只縮小、不能消除;⑤「移除後 `fdId` 設為 null」無測試鎖住(本機 NTFS 於原處重建之資料夾 ino 必不同,既有之識別比對已擋,拿掉此設定之變異於本機為等價).
- 變更紀錄: 2026-12-01 ws802 新訂並實作(破壞性變更見 `rulebook_breaking_96on.md` 第 100 項).

## R-FS-ATOMIC-01 需「寫到一半中止不留半份」之檔案寫入經原子寫入家族(`fsWriteTextAtomic`、`fsWriteBufferAtomic`):暫存檔以排他方式建立加 rename、占用類錯誤有上限重試、不退回就地覆寫、信封式回報、任何失敗路徑清除本次建立之暫存檔

- 單一擁有者: 流程為 `src/_fsWriteAtomic.mjs`(內部,不進 index;774b 起),其 opt 讀取、占用類重試、暫存名、目標種類、暫存檔之清除與收尾為 `src/_fsSafe.mjs` 之單一實作(`readCoreOpt`、`retryBusy`、`tmpPathOf`、`targetKind`、`removeOwned`、`finish`、`newState`、`ownedId`;與 R-FS-SAFE-01 共用).對外 4 函數皆為薄殼: `fsWriteTextAtomicCore`(注入 `opt.fs`)、`fsWriteTextAtomic`(固定內建 `fs`、`path`)、`fsWriteBufferAtomicCore`、`fsWriteBufferAtomic`(R-FS-ATOMIC-02),各恰一次呼叫 `fsWriteAtomic(fp, c, opt, KIND_TEXT|KIND_BUF, fixed)`(Core 之 `fixed` 為 `null`,對外函數為 `{ fs, path }`,不展開 opt).收錄依據 R-SCOPE-01 ②(延伸 `fsWriteText`:其直接 `fs.writeFileSync`,寫到一半中止會留下半份)與 ①(使用端 5 個,Gitea #41).來源: Gitea #41 §3,主控 2026-11-01 裁定收、採 `fs*` 家族之信封慣例(`{ success }`／`{ error }`,不拋錯);Gitea #259(二進位版)與排程第 774 項(774b,2026-12-01:共用流程建於 `_fsSafe`、D9 連結目標拒收、D10 移除 `fallbackOverwrite`、V4 丙).
- 規則:
  1. 流程: ①讀 opt(`readCoreOpt`,規則 5)→ ②`fp`(`chkFsPath`;受保護路徑與以 `/`、`\` 結尾者經 `isProtectedFilePath` 拒收 `invalid fp: must be a file path`,不查狀態,R-FS-PROTECTED-01)→ ③內容(Text 為字串;Buffer 見 R-FS-ATOMIC-02)→ ④相依(R-FS-DEPS-01: `lstatSync`、`mkdirSync`、`writeFileSync`、`renameSync`、`unlinkSync`)→ ⑤目標種類(`targetKind`,不跟進連結: `none`、`file`〔含硬連結〕照常;資料夾、連結〔符號連結、junction、掛載點型目錄連結;D9〕、特殊項目回 `invalid fp: must be a file or not exist`,不重試、不建資料夾)→ ⑥上層資料夾(依平台推導,R-FS-PARENT-01;`mkdirSync(fd, { recursive: true })`,已存在之資料夾或指向資料夾之連結不視為錯誤;純檔名推得 `''` 不建立;**`opt.createParent` 為原始布林 `false` 者不建立**〔2026-12-07 ws917a,排程第 917 項第 9 項,gm916b 裁 5〕: 上層須為既存之資料夾或指向資料夾之連結〔`fsIsFolderCore(fd, { fs, followLink: true })`,以 `statSync` 跟進〕,否則回 `invalid fp: must be in an existing folder`〔固定訊息,不帶路徑〕,不建立任何項目、不建暫存檔;此時④之相依另加 `statSync`;未給或非預期之值取預設 `true`〔同前版〕)→ ⑦暫存檔 `<目標>.<pid>-<時間戳base36>-<隨機4碼>.tmp`(沒有全域 `process` 之環境 pid 為 0,ws1526) 以排他方式建立(`writeFileSync(tmp, data, { encoding: 'utf8', flag: 'wx' })`;Buffer 為 `{ flag: 'wx' }`;`EEXIST` 者非本次建立,不經之寫入亦不清除),建立後以 `ownedId`(`lstatSync` 之 bigint `dev`／`ino`)記其識別 → ⑧`commitTmp`(`_fsSafe`,與 `fsCopyFileSafeCore` 共用;外審 sol R11):每次嘗試於 `attempt` 事件之後、`renameSync(tmp, fp)` 之前重判目標種類(非 `none`／`file` 即 `invalid fp: must be a file or not exist`,不重試:Windows 之 rename 遇資料夾、junction 亦回 `EPERM`,不當占用)與暫存檔之識別(被換掉即 `not committed: the temporary file was replaced by another entry`,不就位他方之內容),再改名取代目錄項(目標為他檔之硬連結者只取代此名稱).Buffer 版於⑦之前另重判內容(R-FS-ATOMIC-02 規則 3).
  2. rename 遇占用類錯誤碼(`EPERM`／`EBUSY`／`EACCES`)重試至多 `opt.retries`(預設 3)次,第 n 次重試前等待 50·n ms(同步阻塞,經 `src/_sleepSync.mjs` 之 `Atomics.wait`:自 ws1430 起該同步等待之單一擁有者為 `_sleepSync.mjs`,`_fsSafe.sleepSync` 與 `delay` 之同步模式〔`opt.useSync: true`,R-SYNC-ASYNC-01〕共用,`_fsSafe.mjs` 內不再有 `Atomics` 站點);非占用類錯誤立即停止(含 `EXDEV`、`code` 非字串、無碼、讀 `code` 拋錯者).`retryBusy` 每次失敗只取一次錯誤碼(`_fsSafe.codeOnce`,同一錯誤物件之首次值),是否重試、其後 `retry` 事件之 `code`、清除時之不存在判定與 `leftover` 事件共用該值(外審 B-R14、774b 外審 sol R15).不得自寫占用類碼、間隔、暫存名或重試迴圈(守門 `test/fsSafeSharedRule.test.mjs`). **不能同步等待之環境(2026-12-23 ws1526;瀏覽器主執行緒、無 `SharedArrayBuffer`)**: 不等待而立即再試,仍以 `retries` 為限,用盡時拋最後一次之占用錯誤本身(`code`、`cause`、一次診斷同前),不得改報「不能等待」;能等待之環境逐位不變.站點為 `retryBusy` 一處,Safe 系與原子寫入家族共用.測試: `test/fsRetryNoSleep.test.mjs`.
  3. 用盡即回 `{ error }`(最後一次之錯誤,Error 保留 `code`),目標維持原內容,**一律不退回就地覆寫**(774b D10 移除 `opt.fallbackOverwrite`:自有套件 `src` 使用 0 處;退回覆寫有兩類競態——重試期間目標被換成連結而寫入跟進、硬連結之退回先移除名稱再寫而寫失敗則目標消失;原則 14 不保留相容;給了亦不讀、不警告).
  4. 任何失敗路徑之暫存檔經 `finish` → `removeOwned(tmp, false, st, tmpId)` 清除(同 R-FS-SAFE-01: 判種類＋刪除＋占用類重試,step `cleanup`;識別與建立時不同者或已非一般檔案者〔被他方換掉:換成他檔,或換成資料夾、連結等;後者 ws805b 起與前者同一訊息,原為 `invalid fp: must be a file or not exist`〕不刪,記入 `leftovers`,訊息 `not removed: the temporary file was replaced by another entry`);無法清除者附 `leftovers: [{ fp, error }]`(error 不帶路徑)與 `leftover{ step, code }` 事件,`done.ok` 為主操作之成敗(不因 leftovers 而改變).rename 成功後不再清除.強制終止時暫存檔殘留(無從清理).
  5. opt(V4 丙,774b): 經 `readCoreOpt` → 同一份 `getOptReader`(只讀一般物件之自有屬性、每鍵只取一次描述子、不拋錯),於入口依序預讀 `fs`、`path`、`onTrace`、`retries`、`createParent`(對外函數不讀 `fs`、`path`,其存取器亦不被呼叫;`createParent` 為 ws917a 增列,只原子寫入家族讀,`readCoreOpt` 之 `withCreate`).opt 非一般物件或不可讀: 各鍵視為未給——對外函數以預設寫入,Core 取不到 `opt.fs` 而回相依無效;鍵層之讀取拋錯(`retries`、`debug`、`funLog`、`onTrace`)視為未給(取預設;原「`retries`、`fallbackOverwrite` 讀取拋錯回 `{ error }`」之契約廢止,審計報告 §1 第 8 列).`retries` 經 `rd.int('retries', 3, { min: 0 }, 'a non-negative integer')`(數字字串轉換後使用);`opt.debug === true` 時非預期之值警告 `[wsemi fsWriteTextAtomic|fsWriteBufferAtomic] invalid opt.retries: must be a non-negative integer, using default 3`(不含輸入值,同鍵每行程一次).
  6. 信封式、不同步拋錯: 全部操作在同一 try 內,`error` 經 `_toResultError`(Node 原生錯誤為 `operation failed (code X)`,R-FS-ERRMSG-01);必須參數不合回說明字串(`invalid fp: must be a non-empty string`、`invalid c: must be a string`),不建立任何檔案或資料夾;檢查順序 `fp`(含受保護路徑)、內容、相依、目標種類.
  7. 觀察回調 `opt.onTrace`(R-TRACE-01;774b 起同 Safe 系): `attempt{ step, n }`、`retry{ step, n, ms, code }`(step 為 `commit`〔rename〕或 `cleanup`〔清除暫存檔〕)、`leftover{ step, code }`、`done{ ok, reason }`(reason: 成功 `renamed`;失敗 `prepare`〔輸入、相依、種類、上層資料夾〕、`write`〔暫存檔建立或寫入〕、`rename`);`done` 於每個出口恰一次;同步、凍結、拋錯與 rejection 忽略、未傳零成本.
- 盤點指令: `git grep -n "fsWriteAtomic\|KIND_TEXT\|KIND_BUF" -- src test`(流程只在 `_fsWriteAtomic`,4 個對外函數各一次);`git grep -n "renameSync" -- src`(寫入類新增站點須對照本規則).
- 站點全集(2026-12-01): `src/_fsWriteAtomic.mjs`(流程)、`fsWriteTextAtomic(Core)`、`fsWriteBufferAtomic(Core)`;`fsWriteText`／`fsWriteTextCore`／`fsWriteJson` 刻意不改(直接寫入).下游 7 個使用端之受影響處列於 774b 報告之〈下游待辦〉(不在本庫).
- 測試: `test/fsWriteTextAtomicCore.test.mjs`(注入 fs 替身逐格: 占用碼 3 種×重試序列〔事件帶 step〕、非占用碼 9 種、不退回覆寫 2 案、暫存檔寫入失敗/寫一半、清除失敗之重試與 leftovers、opt 與鍵之讀取拋錯〔V4 丙〕、非 Error 拋出、onTrace;子行程 `crashAtomic`／`crashPlain`)、`test/fsWriteTextAtomic.test.mjs`(真實 fs: 目標為資料夾之種類訊息、opt 不可讀照常寫入、忽略注入之 fs)、`test/fsWriteBufferAtomicCore.test.mjs`、`test/fsWriteBufferAtomic.test.mjs`(R-FS-ATOMIC-02)、`test/fsSafeSharedRule.test.mjs`(4 函數委派單一流程、對外函數不展開 opt、`retryBusy` 每次失敗取碼一次、opt.debug 警告)、`test/fsSingleWriteLink.test.mjs`(硬連結目標不就地覆寫、缺 `lstatSync` 先拒)、`test/fsDepsFailClosed.test.mjs`(相依 5 項)、`test/fsParentDir.test.mjs`(posix 以反斜線結尾之名稱拒收)、`test/fsWriteAtomicCreateParent.test.mjs`(ws917a: 對外與 Core × Text 與 Buffer 各 4 案〔預設與 `true` 建多層上層;`false` 而上層不存在、為檔案、為懸空連結者回固定訊息且不建任何項目;`false` 而上層為資料夾、指向資料夾之連結者照常寫入且不留暫存檔;非原始布林之值取預設〕、`false` 時相依加 `statSync`、`false` 時不呼叫 `mkdirSync`)、`test/fsSafeTmpName.test.mjs`(長檔名之暫存名,R-FS-SAFE-01 規則 14).指令: `npx mocha --no-parallel test/fsWriteTextAtomic.test.mjs test/fsWriteTextAtomicCore.test.mjs test/fsWriteBufferAtomic.test.mjs test/fsWriteBufferAtomicCore.test.mjs test/fsSafeSharedRule.test.mjs --timeout 180000`.
- 已知限制: ①不呼叫 `fsync`,不保證斷電後耐久性;②重試為同步阻塞(`retries` 預設 3 約 0.3 秒);③強制終止時暫存檔殘留;④目標種類與暫存檔之識別於建暫存檔前與每次 rename 嘗試前判定(規則 1 之⑧),判定與 rename 之間仍有極短之競態(路徑式操作,Node 無以控制代碼改名之 API);⑤`fp` 為相對路徑時相對於本進程工作目錄,`onTrace` 回調中改 cwd 會使其後之路徑指向他處(呼叫端之動作,外審 B-R10 不採);⑥暫存檔建立失敗於寫入中途(非 `EEXIST`)者,或建立後取識別時 `lstatSync` 拋錯、注入之 fs 不回 `ino` 者(`ownedId` 為 null),無識別可比,清除時只依種類判定(外審 nemotron 指出;須「取識別失敗」與「其後暫存名被他方換掉」兩者同時發生才會誤刪,列已知限制);⑦整組多檔之一致(先寫資料檔再寫標記檔)不在本函數範圍,須以世代名寫齊後再原子切換指標(使用端之責,外審 B-R27).
- 變更紀錄: 2026-11-01(wsemi41)新增;2026-11-29(ws741b)重試與暫存名改用 `_fsSafe`、opt 經 `getOptReader` 並支援 `opt.debug`;**2026-12-01(774b)**: 流程抽為 `_fsWriteAtomic` 並建於 `_fsSafe` 之 `newState`／`removeOwned`／`finish`、`targetKind`(連結與資料夾目標拒收,D9)、暫存檔 `wx` 與所有權比對、移除 `fallbackOverwrite`(D10)、opt 經 `readCoreOpt`(V4 丙,對外函數不展開 opt)、事件帶 `step`、`leftovers`、相依加 `lstatSync`、受保護路徑與尾端分隔字元拒收;破壞性變更見 `rulebook_breaking_96on.md` 第 98 項;**2026-12-07(ws917a)**: JSDoc 寫明上層資料夾自動建立,新增 `opt.createParent`(預設 `true` 同前版);暫存名於長檔名時截短(R-FS-SAFE-01 規則 14,破壞性變更第 114 項②).

## R-FS-ATOMIC-02 需「寫到一半中止不留半份」之二進位檔寫入經 `fsWriteBufferAtomic`:與 R-FS-ATOMIC-01 同一份實作,差別只有內容須為可讀之 Uint8Array、逐位元組寫入

- 單一擁有者: `src/_fsWriteAtomic.mjs` 之 `KIND_BUF`;`src/fsWriteBufferAtomicCore.mjs`(注入 `opt.fs`)、`src/fsWriteBufferAtomic.mjs`(固定內建 `fs`、`path`)為薄殼,皆對外匯出(Fn 加 Core 成對).收錄依據 R-SCOPE-01 ②(`fsWriteTextAtomic` 之同族新成員: `fsCreateFile` 可寫二進位但為直接覆寫,中止時留下半份;`fsCopyFileSafe` 須由既存來源檔複製).來源: Gitea #259(使用端草案,774b 依審計報告 §1 修正後採入).
- 規則:
  1. 契約同 R-FS-ATOMIC-01(流程、種類、排他建立、重試、不退回覆寫、清除與 leftovers、opt、事件、信封式),不另寫一份.
  2. 內容 `buf` 為必須參數,須為 Uint8Array(經 `isu8arr` 以內部槽判定: Node 之 `Buffer`、跨 realm 與子類皆收,`Symbol.toStringTag` 偽造者、Proxy、已撤銷之 Proxy 不收);字串、`null`、`ArrayBuffer`、`SharedArrayBuffer`、`DataView`、其他 TypedArray、陣列一律 `invalid buf: must be a Uint8Array`(V19 詞彙 `a Uint8Array`,不回顯值,不隱含轉換).
  3. 可讀性: 以載入時取得之內建 `%TypedArray%.prototype.keys` 判定(已分離之 ArrayBuffer、可變長 ArrayBuffer 縮小後之越界檢視與長度追蹤越界皆拋 TypeError)→ `invalid buf: must be readable binary`(R-MSG-V19-01 既有詞彙);原先此類檢視之長度為 0 而會把目標靜默換成 0 位元組;入口判定之後、寫入暫存檔之前再判一次(其間 Core 之注入 fs 與 `opt.path` 可執行呼叫端之程式而使緩衝區分離或縮小;外審 sol R13),內容不另複製.判定後以內建存取器(`buffer`、`byteOffset`、`byteLength`)重建一份 `Uint8Array` 寫入(子類覆寫之存取器、自有屬性皆不影響寫入之範圍);長度 0 為有效內容;底層為 SharedArrayBuffer 者照收.
  4. 寫入為 `fs.writeFileSync(<暫存檔>, view, { flag: 'wx' })`,不帶編碼、不經字串轉換;警告前綴為 `[wsemi fsWriteBufferAtomic]`.
- 站點全集與守門: `test/fsSafeSharedRule.test.mjs`(`_fsWriteAtomic` 為家族成員、4 個對外函數各一次 `fsWriteAtomic`)、`test/fsDepsFailClosed.test.mjs`(`fs*Core` 36)、`test/tools/fsPathSites.mjs`(`fsWriteBufferAtomic` 站點)、`test/fsParentDir.test.mjs`.
- 測試: `test/fsWriteBufferAtomicCore.test.mjs`(注入 fs 替身逐格,比照 Text 版;另含位元組值 0~255 與非法 utf-8、BOM、CRLF、NUL 逐位元組相同,寫入選項 `{ flag: 'wx' }` 不帶編碼,View 之 `byteOffset`,跨 realm 與子類,內容無效 23 種,已分離／越界／長度追蹤越界之檢視,SAB 與長度追蹤在界內之檢視,子類謊報長度,資料夾／符號連結／junction／管道／尾端分隔字元之目標,暫存名預存之硬連結〔EEXIST 不經之寫入亦不刪〕,暫存檔被換掉〔不刪、leftovers〕,清除遇占用重試,注入之 EXDEV 不退回,`opt.fs` 為 getter 只讀一次,子行程寫一半中止)、`test/fsWriteBufferAtomic.test.mjs`(真實 fs;Windows 下目標被子行程開著之重試與用盡,碼屬占用類集合;`opt.fs`、`opt.path` 之 getter 0 次;opt 不可讀照常寫入).夾具 `test/_tmp/fsWriteBufferAtomic*/` 由 `after` 刪除;子行程執行器 `test/tools/fsWriteBufferAtomicRunner.mjs`(替身轉傳寫入選項).
- 已知限制: ①同 R-FS-ATOMIC-01 之已知限制;②只收 Uint8Array,不收 `DataView` 與其他 TypedArray(呼叫端以 `new Uint8Array(v.buffer, v.byteOffset, v.byteLength)` 轉入);③底層為 SharedArrayBuffer 者於寫入期間被他執行緒改寫時,寫出之位元組為混合(同 `fs.writeFileSync`).
- 變更紀錄: 2026-12-01(774b)新增(使用端草案 83 案修正後採入,另補審計報告 §1 第 14 列之案).

## R-FS-APPEND-LINE-01 逐列累加之文字檔以 `fsAppendLine(fp, text, opt)` 附寫:檔尾缺換行者先補換行,與各列為同一次寫入

- **單一擁有者**: `src/fsAppendLineCore.mjs`(注入 `opt.fs`,選配 `opt.path`);`src/fsAppendLine.mjs` 為薄殼(固定內建 `fs`、`path`,`opt` 只取 `logDetail`、`funLog`).收錄依據 R-SCOPE-01 ①(多個使用端各自寫「看檔尾有無換行再附寫」)、②(延伸 `fsWriteText`).
- **規則**:
  1. **檔尾**: 只看最後一個位元組是否為 `\n`(以 `\r\n` 結尾亦成立;UTF-8 之多位元組字元不含此值).檔案不存在、為空、以 `\n` 結尾者直接附寫,其餘先補 `\n`.寫出之換行一律為 `\n`,不依平台.
  2. **同一次寫入**: 補之換行與本次各列編成一份位元組,只呼叫一次 `writeSync`.不逐列寫,不另寫換行(分次寫則其間中止會留下多餘之空行,他方之附寫亦可能插入其間).
  3. **`text`**: 非空字串(一列)或非空陣列(每個元素一列,須皆為非空字串);任一含 `\r`、`\n` 者整批不寫.每個元素只讀一次,檢測之值即寫入之值;`length` 依 R-ARRAY-LENGTH-01.U+2028、U+2029 不視為換行,照寫(`JSON.stringify` 不跳脫此二字元).訊息: `invalid text: must be a non-empty string or a non-empty array of non-empty strings`、`invalid text[i]: must be a non-empty string`、`invalid text: must not contain a CR or LF character`(元素者為 `text[i]`).
  4. **`fp`**: 無效依 R-FS-INVALID-PATH-01;受保護路徑依 R-FS-PROTECTED-01,**本機之 Windows 具名管道亦拒收**(與 `fsWriteText` 不同: 管道沒有檔尾可讀).已存在者須為一般檔案(跟進連結),開檔前判一次(開啟管道、裝置本身即有作用),開檔後以 `fstatSync` 再判一次(其間可能被換掉): 資料夾回 `EISDIR`(同 `fsWriteText`;Windows 以 `'a+'` 可開啟資料夾,故自行判定),其餘回 `invalid fp: must be a file or not exist`.
  5. **連結**: 符號連結附寫至其指向之檔;硬連結就地附寫,**不得先移除名稱**(R-FS-HARDLINK-01 只適用於覆寫;附寫須保留原內容,移除後重寫會使各名稱之內容分家).
  6. **檔尾讀不到即不寫**: 讀取失敗回其錯誤碼;讀得 0 位元組(取得大小後檔案被截短),或 `fstatSync` 所回之 `size` 不是大於等於 0 之有限數字(注入之 fs 可不提供)者為 `E_READ_TAIL`.不得當成「有換行」或「沒有換行」而寫入.
  7. **只寫入一部分**: 回 `{ error }`(`E_WRITE_PARTIAL`;原生錯誤為其碼),不截斷(可能刪到他方剛附寫之內容)、不續寫(他方之附寫可能已插入其間).檔案可能留下不完整之末列,下一次呼叫依規則 1 先補換行,其後各列不受影響.
  8. **不拋錯,一律關檔**: 結果物件依 R-FS-RESULT-01,診斷依 R-FS-DIAG-01(label `'[wsemi fsAppendLine] can not append line'`);`E_READ_TAIL`、`E_WRITE_PARTIAL` 非原生錯誤,不淨化、不出診斷.關檔之錯誤只在先前無錯誤時回報.
  9. **檢查順序**: `fp` → `text` → 相依 → 編碼 → 建立上層資料夾 → 對象種類 → 開檔.前四步失敗時不建立任何項目.
  10. **不提供鎖**: 多個行程同時附寫時可能多出空行或各列交錯,由呼叫端處理(JSDoc 已載).
- **站點與判準**(盤點指令: Grep `src/` 之 `appendFileSync\(|'a\+'`): `fsAppendLineCore` 為唯一實作;`fsSrlog` 之 `appendFileSync` 刻意不套(每則訊息為多列之區塊,內容可含換行,格式不同).新增「逐列附寫」之需求一律經本函數,不自寫檔尾判定.
- **測試**: `test/fsAppendLineCore.test.mjs`(檔尾 11 種 × 一列、三列,各驗內容與 `writeSync` 恰一次;`text` 無效 28 種皆不碰 fs;受保護路徑與管道、資料夾、非一般檔案、開檔前後被換掉;硬連結之 `ino`、`nlink` 與兩名稱內容;符號連結〔記憶體 fs 必跑,實體者無權限建立時略過〕;部分寫入、磁碟已滿、檔尾讀不到、`size` 無效 9 種、關檔失敗、非 Error 之拋出、占用、唯讀、上層為檔案)、`test/fsAppendLine.test.mjs`(範例、與 Core 同結果、忽略 `opt.fs` 與 `opt.path`、診斷出口之 `funLog` 與 `logDetail`),另列於 fsInvalidPath、fsDepsFailClosed、fsDiagOut、fsMkdirChk、fsParentDir、fsResultCause、fsSafeSharedRule、fsWriteTargetSep、fsPipeRemote、fsNoNode、genFspObj 之站點表.指令: `npx mocha --no-parallel test/fsAppendLineCore.test.mjs test/fsAppendLine.test.mjs --timeout 180000`.
- **已知限制**: ①判定檔尾與寫入之間他方仍可附寫(規則 10);②只支援 UTF-8(UTF-16 檔之末位元組不可作此判定);③原檔以 `\r\n` 換行者,新增之列仍以 `\n` 換行;④不呼叫 `fsync`;⑤Windows 保留裝置名(`NUL` 等)與尾端點、空白之檔名照字面處理,同 `fsWriteText`;⑥Windows 上 `fp` 為目標已不存在之目錄連結(junction)時,回 `EISDIR` 而不寫入,惟以 `'a+'` 開檔會於該連結所指之處建出空資料夾(`fsWriteText` 以 `'w'` 開檔,為 `ENOENT` 且不建出).
- **變更紀錄**: 2026-12-24 新增.


## R-FS-STREAM-DONE-01 以串流寫檔者與以串流讀檔計算雜湊者,成功與失敗皆於檔案關閉後才落定;失敗時讀寫兩端皆銷毀;等待有上限

- **依據**: 寫入流之 `finish` 只代表資料已寫出,檔案於其後才關閉(`close`);讀取流讀畢(`read()` 得 `null`、`end`)時亦仍開著;`destroy()` 只是要求關閉.於此之前即回報完成者,呼叫端隨即改名、移動或刪除所在之資料夾時,Windows 得 `EPERM`、`EBUSY`.發生率約千分之幾至百分之一,次數少時看不到,故以「檔案何時關閉由測試決定」之方式檢查,不以反覆執行偵測.
- **單一擁有者**: `src/_fsStreamDone.mjs`(內部,不進 index): `watchClose`(串流建立後即監看 `close`)、`waitClose`(等關閉,回是否已關閉,不 reject)、`destroyStream`(銷毀串流: 每支只呼叫一次 `destroy()`,呼叫前先掛空的 `error` 監聽,拋錯者略過)、`copyByStream`(以串流複製單一檔案)、`genSettle`(讀檔計算者之落定: 等讀取流關閉後才 resolve 或 reject,只取最先之結果).
- **規則**:
  1. **完成**: 內容全部寫出(`finish`)且寫入流已關閉;有讀取流者亦須已關閉.只讀檔者(計算雜湊): 讀畢且讀取流已關閉;讀畢不自行關閉之串流(`autoClose: false`)由本函數銷毀.
  2. **失敗**: 任一端出錯即銷毀讀寫兩端,兩端皆關閉後才回報.回報最先發生之錯誤: 先記下結果才銷毀,銷毀時才發出之錯誤不得取代之;內容已寫完或讀畢者亦先記下成功才銷毀.
  3. **關閉時才回報之錯誤亦為失敗**: `finish` 之後、關閉之前寫入流出錯者(如網路磁碟於關閉時才回報寫入失敗),不得回報成功.內容寫完之後讀取流之錯誤不影響結果;只讀檔者,讀畢之後之錯誤亦不影響已得之雜湊值.
  4. **已關閉之判定**: 收到 `close` 事件,或 `closed` 屬性為 `true`(每 20ms 查一次;以 `emitClose: false` 建立者只有後者).只認布林值 `true`.
  5. **不得懸置**: 既不發出 `close` 亦沒有 `closed` 屬性者,於寫完或出錯後等滿 5000ms 即落定;沒有 `on` 亦沒有 `closed` 者無從等待,立即續行.`destroy()` 每次都同步再發 `error` 者,錯誤監聽不得與銷毀互相呼叫,照樣以最先之錯誤落定.
  6. **原有之次序不變**: `fsBuildWriteStreamText` 之 `create` 仍先於 `end` 落定;診斷(R-FS-DIAG-01)與 `onTrace` 之事件仍於落定之前;`fsMergeFiles` 仍於各切片之內容確實寫出後即刪該切片,不等輸出關閉.
  7. **銷毀一律經 `destroyStream`**: 它記住已銷毀者,故可於錯誤監聽內呼叫;先掛空的 `error` 監聽是因沒有監聽者時,銷毀中再發出之 `error` 會拋出而使檔案未關閉.直接呼叫 `destroy()` 者只限下表(由測試釘住各檔次數).
- **寫入流之站點全集**(盤點指令: Grep `src/` 之 `createWriteStream\(`,呼叫站點共 5 處;各檔之次數由測試釘住):

| 函數 | 如何寫檔 | 成功以何者為完成 | 失敗以何者為完成 |
|---|---|---|---|
| `fsCopyFileCore`(`useSync: false`) | `copyByStream` | `finish` 後讀寫兩端皆關閉 | 銷毀兩端後皆關閉 |
| `fsCopyFolderCore`(`useSync: false`) | 逐檔 `copyByStream` | 同上,逐檔等待後才複製下一檔 | 同上 |
| `fsSyncFolderCore` | 經上列兩者 | 同上列兩者;沒有檔案需要複製者,雜湊之讀取流皆已關閉(見下表) | 同左 |
| `fsMergeFilesCore` | 自有寫入流,逐片 `for await` 讀取 | `finish` 後寫入流與最末片之讀取流皆關閉 | 銷毀兩端後皆關閉 |
| `fsBuildWriteStreamText` 之 `create` | 自有寫入流 | `finish` 後 `close` | `error` 後 `close`(內建寫入流出錯即自行銷毀) |
| `fsBuildWriteStreamText` 之 `end` | 同上 | `close`(原即如此) | `close`(原即如此) |
| `fsDownloadFileCore` | 注入之 `pipeline` | `pipeline` 完成後寫入流關閉,才核對大小與改名 | 銷毀兩端後寫入流關閉,才清除暫存檔 |
| `fsDownloadFileVerifyCore` | 注入之 `pipeline` | 寫入流關閉後才重讀核對與更名;5000ms 內未關閉者為 `E_FS`(原即如此) | 銷毀後寫入流關閉,才清除暫存檔(原即如此) |
| `fsEnsureBinsCore` | 下載經 `fsDownloadFileVerifyCore`,串接以同步寫入 | 不自行開寫入流,不適用 | 不適用 |

- **讀取流之站點全集**(盤點指令: Grep `src/` 之 `createReadStream\(`,呼叫站點共 10 處;各檔之次數由測試釘住):

| 站點 | 如何讀取 | 以何者為完成 | 處置 |
|---|---|---|---|
| `_fsStreamDone.mjs` 之 `copyByStream` | `pipe` 至寫入流 | 讀寫兩端皆關閉 | 已套(`watchClose`、`waitClose`) |
| `fsMergeFilesCore` | `for await` | 各片讀畢即關閉;末片另由 `waitClose` 等待 | 已套(同上) |
| `fsGetFileBasicHashCore` | `readable` 事件 | 讀畢後讀取流關閉;失敗者銷毀後關閉 | 已套(`genSettle`) |
| `fsGetFileXxHashCore` | `data`、`end` 事件 | 同上 | 已套(同上) |
| `fsBuildReadStreamText` | `readline` | 回傳事件物件而非 Promise;讀取流之 `close` 即其 `close` 事件 | 不套: 原即以關閉為結束之訊號 |
| `fsGetBinManifestEntry` | `for await` | 迴圈結束 | 不套: Node 內建讀取流讀畢與讀取出錯時,迴圈皆於其關閉後才結束(扣住關閉實測;由測試釘住);本函數只用內建 fs |
| `fsDownloadFileVerifyCore` 之 `hashFile`(重讀核對、比對既有檔) | `for await` | 同上 | 不套: 同上;逾時者只銷毀不等關閉(見刻意不套) |
| `fsEnsureBinsCore` 之 `hashFile`(核對快取檔) | `for await` | 同上 | 不套: 同上 |
| `fsEnsureBinsCore` 之 `concatFiles`(串接分割檔) | `for await` | 同上,逐檔 | 不套: 同上 |
| `fsEnsureBinsCore` 之 `localFetch`(讀本地鏡像檔) | `Readable.toWeb` 交 `fsDownloadFileVerifyCore` | 網路串流於讀取流關閉後才結束 | 不套: 同為 Node 內建之行為(扣住關閉實測) |

- **直接呼叫 `destroy()` 之站點全集**(盤點指令: 於 `src/` 開檔案串流之各檔 Grep `\.destroy\(`,除 `destroyStream` 自身外共 5 處):

| 站點 | 何時銷毀 | 處置 |
|---|---|---|
| `fsDownloadFileVerifyCore` 之 `hashFile` | `for await` 結束、出錯或逾時後,於 `finally`,已包 `try` | 不套: 沒有自行掛 `error` 監聽,不會互相呼叫;結果已先定 |
| `fsEnsureBinsCore` 之 `hashFile` | `for await` 結束或出錯後,於 `finally`,已包 `try` | 不套: 同上 |
| `fsEnsureBinsCore` 之 `concatFiles` | 同上,未包 `try` | 不套: 同上;注入之串流其 `destroy()` 會拋錯者,該錯誤取代結果(原即如此,見已知限制) |
| `fsEnsureBinsCore` 之 `localFetch` | 取消訊號到達時 | 不套: 錯誤由 `Readable.toWeb` 轉交讀取端;取消訊號只觸發一次 |
| `fsGetBinManifestEntry` | `for await` 結束或出錯後,於 `finally`,未包 `try` | 不套: 同 `concatFiles`;本函數只用內建 fs |

`execCli`、`execProcess` 銷毀者為子行程之管道,不屬檔案串流,不適用本條.

經 `fsGetFileBasicHashCore`、`fsGetFileXxHashCore` 讀檔者(`fsGetFileHashCore` 之非同步模式、`fsGetFolderBasicHashCore`、`fsGetFilesWithHashInFolderCore`、`fsTreeFolderWithHashCore`、`fsSyncFolderCore`)隨之成立,且逐檔為前一檔關閉後才開下一檔.

- **刻意不套**: 同步讀寫(`copyFileSync`、`writeFileSync`、`readSync` 後 `closeSync` 等返回時已關閉);`fsDownloadFileVerifyCore` 重讀核對逾時者之讀取流(只銷毀不等關閉,否則超出 `totalMs`).
- **測試**: `test/_fsStreamDone.test.mjs`: 以串流之 `opt.fs` 扣住實際之關閉,各站點 ×(成功、寫入出錯、讀取出錯或連線中斷)斷言關閉前未落定(Windows 另核對此時資料夾確實不能改名)、放行後才落定且結果同前;讀取流之關閉被扣住者同;關閉時回報錯誤者為失敗;不表示關閉之寫入流以假時鐘驗 4999ms 未落定、5000ms 落定;`waitClose`、`copyByStream` 之各形態;站點全集.雜湊: 兩支 Core、`fsTreeFolderWithHashCore`、`fsSyncFolderCore`(沒有檔案需要複製、只複製一檔)×(成功、讀取出錯)同上,另監聽器內出錯、先後兩個結果、讀畢不自行關閉、不表示關閉、0 位元組至多塊(含剛好為讀取塊之倍數)之雜湊值.沒有 `closed` 屬性之串流於開始等待之前已關閉者,`copyByStream` 兩端、`fsMergeFilesCore` 兩端、`fsDownloadFileCore`、`fsDownloadFileVerifyCore`、兩支雜湊各有一案(拿掉該站點之 `watchClose` 即轉紅).`destroy()` 每次(及只第一次)都同步再發 `error` 之串流: 全部寫入站點之寫入端與讀取端、兩支下載之回應串流、兩支雜湊,斷言假時鐘不推進即以最先之錯誤落定(拿掉只銷毀一次之記錄、對調先記結果與銷毀之次序、拿掉空的 `error` 監聽,各自轉紅).另 `test/fsMergeFilesStream.test.mjs`、`test/tools/memFsKit.mjs` 之寫入流替身與 `test/tools/fsFailRunner.mjs`、`test/tools/fsHashFailRunner.mjs` 之讀取流替身,於 `end`、`destroy` 之後發出 `close`(替身不發者,各案會等滿 5000ms).指令: `npx mocha --no-parallel test/_fsStreamDone.test.mjs test/fsMergeFilesStream.test.mjs --timeout 180000`.
- **已知限制**: ①不表示關閉之自製串流(讀寫皆然),每檔多等 5000ms(複製資料夾與計算資料夾內各檔之雜湊者逐檔累加);只有 `closed` 屬性而不發 `close` 者(如以 `emitClose: false` 建立),每檔多約 20～30 毫秒;②串流 5000ms 內未關閉者,除 `fsDownloadFileVerifyCore` 外仍依內容是否寫完或讀畢回報,此時檔案可能尚未關閉;③雜湊類之注入 fs 沒有 `createReadStream` 而改以 `openAsBlob` 計算者,無從得知檔案何時關閉,落定當下可能仍開著(Windows 實測: 立即改名所在之資料夾得 `EPERM`,0.1 秒後可以);④上表以 `for await` 讀取而不套者,注入之讀取流以 `emitClose: false` 建立時,或迴圈本體出錯而提前離開時,不等其關閉;⑤`fsEnsureBinsCore` 之 `concatFiles` 與 `fsGetBinManifestEntry` 於 `finally` 之 `destroy()` 未包 `try`: 串流之 `destroy()` 會拋錯者,已讀畢之成功變為失敗(Node 內建之讀取流不拋錯).
- **變更紀錄**: 2026-12-24 新增,同日納入雜湊之讀取流(完成時點變更,見破壞性變更紀錄 `rulebook_breaking_134on.md`);2026-12-25 補規則 2、5 之銷毀次序與規則 7(每支只銷毀一次).
