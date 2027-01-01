# 規則帳本(fs 判定函數之項目種類、實際位置之第二道、任務紀錄之讀寫、共用之名稱與路徑判定)

本檔收排程第 725、728、731 項(ws725,2026-11-29;收尾輪 ws725b 同日依主控裁定補 `fsTask`、`fsEvem` 之讀寫回報與 `fsWriteText`、`fsMergeFiles` 之硬連結目標,與 ws725 同一次發布)之處置規則.索引見 `sgud/rule/rulebook.md`〈索引〉.依據: 專案原則 1(預設拒絕)、4(所有入口一致)、14(自有套件不做舊版相容),R-FS-DEPS-01,dspec〈wsemi收錄原則〉(判準 1 多套件共用)與〈診斷輸出與遮罩〉(固定詞彙、不帶輸入值).需求出處: 使用端回報(第 725 項;任務狀態位置被占用時各項照列成功、`__proto__` 鍵不儲存),第 728、731 項(使用端之同類判定與複審實測).

本檔於 2026-12-26 續拆為 `rulebook_fsentry.md`(本檔)、`rulebook_fsinside.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

## R-FS-ENTRY-01 判定函數之項目種類: 存在＝有項目(不跟進連結),檔案＝一般檔案本身,資料夾＝實體資料夾本身

- **規則**:
  1. `fsExistsCore`: 以 `lstatSync` 判定;連結本身即為項目(懸空連結亦 `true`),其他特殊項目(FIFO、socket、裝置檔)亦 `true`.`lstatSync` 拋 `ENOENT`／`ENOTDIR` 為 `false`;拋其他錯誤者改以 `statSync` 判定(亦拋錯為 `false`).
  2. `fsIsFileCore`: `lstatSync` 之 `isFile()`;`fsIsFolderCore`: `lstatSync` 之 `isDirectory()` 且通過 R-FS-REALDIR-01 之第二道.連結、特殊項目皆非檔案亦非資料夾.`lstatSync` 拋任何錯誤皆為 `false`,不拋錯(`src/_fsLink.mjs` 之 `lstatOrFalse`;2026-12-07 ws917a,排程第 917 項第 3 項〔ds916 回饋 #10〕: 原於 `statSync` 可取得時照拋 `lstatSync` 之錯誤,Node 原生錯誤之訊息帶路徑,判定函數不得以之拋出;項目本身之種類判不出即為否).布林之契約只供使用端判斷;`src/` 內之前置檢查自 2026-12-25 起改以 `entryOf` 分流,讀不到狀態者以系統錯誤碼失敗而不當成不存在(R-FS-STATE-01,`rulebook_fsstate.md`);前置檢查在 try 內之契約(R-FS-RESULT-01 規則 7)不變.`fsExistsCore` 原即不拋(`lstatSync` 出錯改以 `statSync` 判存在),不改.注入之 fs 所回之狀態不合(非物件、`isFile`／`isDirectory` 非函數或拋錯、`minSize` 所讀之 `size` 拋錯)者 `fsIsFileCore`、`fsIsFolderCore` 亦為 `false`、不拋錯(兩種模式;ws917a 外審 sol #10,原拋 `TypeError` 或原錯誤).
  2a. **`opt.followLink`**(ws917a,排程第 917 項 B-1;`fsIsFile`／`fsIsFolder` 與其 Core;K3 寬鬆,非原始布林視為未給): 預設 `false` 依規則 2;`true` 以 `statSync` 跟進連結判定(`src/_fsLink.mjs` 之 `statOrFalse`),指向檔案／資料夾之連結為 `true`,任何錯誤(懸空連結、無權限)為 `false`,`fsIsFolderCore` 不做 R-FS-REALDIR-01 之第二道(跟進即為實際位置);Windows 具名管道仍不取狀態.**`fsIsFile` 之 `opt.minSize`**(預設 `null` 不限): 非負整數(經 `rd.int`,字串型數字可用;非預期之值視為未給),檔案大小(所取之狀態之 `size`,`followLink: true` 時為所指之檔)不小於之才為 `true`.**`fsCreateFolder` 之 `opt.followLink`**(第 917 項第 7 項,dp916 回饋 #12;預設 `false`): `true` 時以 `entryOf(fd, { fs, followLink: true })` 判「已存在」,指向資料夾之連結回成功訊息 `input folder is already exists: <fd>`,不建立、不改動;懸空連結、檔案仍回 `invalid fd: must be a folder or not exist`.對外函數(`fsIsFile`、`fsIsFolder`、`fsCreateFolder`)固定內建 `fs`、不讀 `opt.fs`(`*With` 具名匯出共用單一實作).
  3. Windows 具名管道路徑(本機 `\\.\pipe\`、`\\?\pipe\`;2026-12-08 ws1208,排程第 1012 項起含遠端 `\\伺服器\pipe\…`、`\\?\UNC\伺服器\pipe\…`、`\\.\UNC\伺服器\pipe\…`;分隔字元不拘、大小寫不分;遠端各形以 `/` 起首者〔`//伺服器/pipe/…`、`//?/UNC/伺服器/pipe/…`〕只在 win32 平台認,posix 平台該字串為一般路徑)不交給 fs(取狀態即連上管道並耗用一個連線,且回報為檔案),三者皆 `false`.單一擁有者 `src/_fsLink.mjs` 之 `rePipe`(本機輸出之例外 `isLocalPipeOut` 只認本機兩形,見 R-FS-PROTECTED-01).測試: `test/fsPipeRemote.test.mjs`(字串層,不連任何伺服器).
  4. 相依: 三個 Core 皆須 `statSync`、`lstatSync`(`fsExistsCore` 原只需 `statSync`);`realpathSync` 為 `fsIsFolderCore` 之選配(第二道).
  5. 刪除與建立類依同一判定(經 `entryOf`): 路徑有項目而非資料夾(檔案)者,`fsDeleteFolder`、`fsCreateFolder`、`fsCleanFolder` 回 `'invalid fd: must be a folder or not exist'`,`fsDeleteFile` 回 `'invalid fp: must be a file or not exist'`,皆為帶 `code` 之 Error(R-FS-STATEERR-01)(懸空連結原分別回「不存在」之成功而連結仍在、`operation failed (code EEXIST)` 類之錯誤).
- **站點全集**(2026-11-29;盤點指令: Grep `src/` 之 `fsExistsCore\(|fsIsFileCore\(|fsIsFolderCore\(`,共 50 處): 三個 Core 為單一實作,對外 `fsExists`／`fsIsFile`／`fsIsFolder` 與 fs 系各 Core(刪除、建立、清空、複製、同步、列舉、雜湊、合併、更名、寫入、下載)皆經之,不另判.`_execSpawnError`、`execCliCore`、`execJsCode`、`fsGetBinManifestEntry`、`fsDownloadFileVerifyCore`、`fsEnsureBinsCore`、`fsTask` 之 `statSync` 判定刻意不套(判斷可執行檔、清單檔、紀錄資料夾等跟進連結之用途,另有其規則).
- **測試**: `test/fsEntryKind.test.mjs`(實體 fs: 檔、資料夾、目錄連結、懸空連結、`.`／`..`／根／相對路徑、Windows 具名管道與連線計數;注入 fs: FIFO、socket、裝置檔、錯誤碼分支、管道路徑不呼叫 fs;刪除與建立類對懸空連結之回傳)、`test/fsDepsFailClosed.test.mjs`(相依訊息).指令: `npx mocha --no-parallel test/fsEntryKind.test.mjs test/fsDepsFailClosed.test.mjs --timeout 180000`.ws917a 增: `test/fsIsFile.test.mjs`、`test/fsIsFolder.test.mjs`〈opt.followLink…〉(junction、懸空 junction、掛載點型 junction、`minSize` 之界線與字串型數字、注入 `lstatSync` 拋錯而 `statSync` 可取得者為 `false`;檔案符號連結無權限時略過)、`test/fsCreateFolder.test.mjs`〈opt.followLink〉;連帶之 RO31~RO36、RO38(`test/fsDeleteFile.test.mjs` 等 7 檔)改斷言新結果.
- **行為改變**: 見破壞性變更紀錄第 90 項、第 114 項①(ws917a).

## R-FS-ENTRYKIND-01 取得路徑之項目種類 `fsGetEntryKind(fp, opt)`／`fsGetEntryKindCore(fp, opt)`: 五種種類、判不出不歸為他種、種類判定只有一份 `kindOne`(排程第 1081 項⑧;2026-12-13 ws1081)

- **依據**: 使用者 2026-12-12 裁收(主控提規格,依 wsemi 檔案函數之慣例回結果物件、對外稱 `'folder'`);需求出處: 使用端之審計回饋(多處自寫約 50 行之五態判定,`fsIsFolder`／`fsIsFile`／`fsExists` 以布林回傳而分不出「不存在」與「判不出」);R-FS-ENTRY-01(種類之定義)、R-FS-REALDIR-01(第二道核對)、R-FS-DEPS-01(相依)、R-FS-INVALID-PATH-01(無效路徑)、R-FS-DIAG-01(診斷出口).
- **規則**:
  1. **介面**: `fsGetEntryKind(fp, opt = {})`(同步,固定 Node 內建 `fs`,不讀 `opt.fs`);`fsGetEntryKindCore(fp, opt)`(`opt.fs` 注入,比照 `fsIsFolderCore`).預設不跟進連結(跟進見規則 8).回傳 `{ success: kind }` 或 `{ error }`;`kind` ∈ `'none'`、`'file'`、`'folder'`、`'link'`、`'other'`;呼叫端以 `chkFsResult(fsGetEntryKind(fp), '<固定訊息>')` 取 `kind` 或拋錯.
  2. **種類對照**:
     | 情境 | 回傳 |
     |---|---|
     | 不存在(`ENOENT`)、上層不是資料夾(`ENOTDIR`) | `{ success: 'none' }` |
     | 一般檔案(含硬連結) | `'file'` |
     | 實體資料夾 | `'folder'` |
     | 符號連結(含懸空)、junction;lstat 為資料夾而實際位於他處之掛載點型目錄連結(R-FS-REALDIR-01) | `'link'` |
     | FIFO、socket、裝置檔;Windows 具名管道路徑(不取狀態,同 `fsIsFolder`;取其狀態會連上管道而耗用一個連線) | `'other'` |
     | lstat 之其他錯誤(`EPERM`、`EACCES`、`EBUSY`、`ELOOP`…);第二道核對(`realpathSync`、`readdirSync`)出錯(`ENOENT`、`ENOTDIR`、`EISDIR` 而該資料夾仍在者改 `EINVAL`: 存在之資料夾不以這三碼回報) | `{ error }`(判不出不歸為他種): `Error` 物件,`message` 為 `operation failed (code X)`,`code` 設於 `error.code`,不帶路徑;原錯誤經 `opt.funLog`／`opt.logDetail` 診斷出口交出恰一次(label `[wsemi fsGetEntryKind] can not get entry kind`);注入之 `lstatSync` 回傳 `null` 者(不存在以拋出 `ENOENT`／`ENOTDIR` 表示,`null` 不是狀態、不是不存在)亦為 `{ error }`(`statOrNull` 拋 `TypeError`,第 1081 項外審 B 17) |
     | `fp` 無效(非字串含 `Buffer`／`URL`／包裝 `String`、空字串、含 NUL) | `{ error: 'invalid fp: must be a non-empty string without NUL' }`(使用者裁示之字面,不回顯值,先於 fs 檢查,不走到 fs,不出診斷) |
     | `Core` 之 `opt.fs` 缺 `lstatSync` | 同步拋 `'invalid opt.fs: must be an object providing lstatSync'`(R-FS-DEPS-01 規則 7;`realpathSync`、`readdirSync` 選配,缺者不做第二道核對) |
     | `opt` 非一般物件或不可讀 | 各鍵取預設(K3);相依視為缺漏(Core 拋) |
  3. **與既有判定一致**: 同一 fs、同一狀態下 `'folder'` ⇔ `fsIsFolderCore` 為 true、`'file'` ⇔ `fsIsFileCore` 為 true、非 `'none'` ⇔ `fsExistsCore` 為 true(差分測試).**界線(皆為與既有函數相同之既有行為,非本函數另訂;外審 B 4、5、16、20)**: ①Windows 具名管道路徑本函數為 `'other'`,而 `fsExists`／`fsIsFile`／`fsIsFolder` 對其皆為 `false`(不取狀態),故「非 `'none'` ⇔ `fsExists` 為 true」不含此類;②延伸前綴之根(`\\?\C:\`、`\\?\UNC\伺服器\分享`)取不到狀態,回 `{ error }`,`code` 為系統錯誤碼(Node 26 為 `EISDIR`);其直屬之資料夾(如 `\\?\C:\Windows`)之上層無從以 `realpathSync` 解析,屬第二道核對出錯,`code` 為 `EINVAL`;兩者之 `fsIsFolder` 皆為 `false`(見 R-FS-REALDIR-01),不歸為 `'folder'`;③POSIX 路徑之尾端分隔字元(`lnk/`)由作業系統之 `lstat` 解讀為跟進該連結,指向資料夾之連結寫成 `lnk/` 時為 `'folder'`(`fsIsFolder` 亦然;Windows 之 junction 不受影響,以 `lstatSync('jn\\')` 實測仍為連結);要判連結本身請勿帶尾端分隔字元.
  4. **種類判定只有一份**: `src/_fsSafe.mjs` 之 `kindOne(fp, fs, tooLongAsNone)`(內部 `'dir'` 於對外改稱 `'folder'`;同一次判定只取一次狀態),實際位置之核對經 `src/_fsLink.mjs` 之 `dirKind(fp, { fs })`(`kindOf`、`kindByLstat`、`fsCopyFolderCore` 之 `isSrcLink` 亦經之);`src/fsGetEntryKindCore.mjs` 之 `kindWith(fp, opt, fsFixed)` 為 `fsGetEntryKind`(固定內建 fs)與 `fsGetEntryKindCore`(注入)共用之單一入口,Core 檔不自行呼叫 `lstatSync`、`statSync`、`realpathSync`、`readdirSync`.內部之前置判定用不拋錯之 `entryOf`(R-FS-STATE-01 規則 2),其內亦經 `kindOne`.
  5. **第二道核對出錯即拋該錯誤**: `dirKind` 不把核對出錯當成連結;`fsGetEntryKindCore` 以 `{ error }` 回報,刪除與取代類(`removeEntry`、`targetKind`)因而以真正原因失敗,仍不刪除、不取代(R-FS-SAFE-01).`kindOne` 之呼叫站點 5 處: `_fsSafe` 4(`entryOf`、`targetKind`、`removeEntry` 2)、`fsGetEntryKindCore` 1(`test/fsGetEntryKind.test.mjs` 之原始碼守門).`isRedirectDir` 之第三參數 `st` 供 `dirKind` 與 `fsTreeFolderCore` 之 `linkKindOf` 取核對之錯誤;未給者(`fsIsFolderCore`、`rmTree`、`fsCleanFolderCore` 之樹內項目)核對出錯仍回 `true`.
  6. **不擴充既有函數之理由**: `fsIsFolder`、`fsExists` 依設計回布林、出錯一律 `false`;以 `opt` 改其回傳型別更差.
  7. **`opt.tooLongAsNone`(2026-12-27,晚於 1.9.128)**: 恰為 `true` 時,取項目本身之狀態得 `ENAMETOOLONG` 者(名稱或路徑過長,不可能存在)回 `{ success: 'none' }`,不出診斷;預設回 `{ error }`.判定於 `kindOne` 之第三參數(取項目本身狀態之同一次呼叫內;原先失敗後另取一次,兩次之間狀態改變者會把該錯誤當成不存在);狀態取得到而第二道核對得此碼者仍為 `{ error }`.**適用時機**: 名稱取自外部清單而逐一查有無者;呼叫端指定之單一目標不用: 其後之寫入必失敗,視為不存在只會使該錯誤延後才出現.
  8. **`opt.followLink`(2026-12-29,晚於 1.9.129)**: 恰為 `true` 時以一次 `statSync` 判定所指(`fsGetEntryKindCore` 之 `kindOfTarget`):指向檔案、資料夾、特殊項目之連結依序為 `'file'`、`'folder'`、`'other'`,懸空者與不存在同為 `'none'`,不會得 `'link'`;連結循環(`ELOOP`)、無權限等照既有之錯誤通道.此時 `Core` 之 `opt.fs` 須有 `statSync` 而不需 `lstatSync`,不做第二道核對.測試: `test/fsFollowLink.test.mjs`.
  9. **`opt.useSelfPath`(晚於 1.9.135)**: 恰為 `true` 時判定「該寫法所指之項目本身」,`fsGetEntryKind` 與 `fsGetEntryKindCore` 共用 `selfPathOf`:①去掉尾端之分隔字元與 `.` 段(根保留;全為 `.` 段之相對路徑為 `.`),故指向資料夾之連結寫成 `lnk/`、`lnk/.` 亦為 `'link'`(POSIX 之 `lstat` 原會跟進而得 `'folder'`),`f.txt/` 為 `'file'`(原為 `'none'`);②POSIX 而上層含 `..` 者,以上層之實際位置(`fsRealPathCore`,尚不存在之段依字面退回)接最末段判定,`..` 不字面消去;此時注入之 fs 另須提供 `realpathSync`、`readlinkSync`(未提供者照寫法由系統解析);Windows 不展開(系統本即字面消去 `..`).`followLink` 生效時本選項無作用;未給時行為不變.站點: `src/fsGetEntryKindCore.mjs`(單一實作)、`src/fsGetEntryKind.mjs`(文件).測試: `test/fsGetEntryKindSelfPath.test.mjs`(指令: `npx mocha --no-parallel test/fsGetEntryKindSelfPath.test.mjs test/fsGetEntryKind.test.mjs --timeout 180000`;需 Linux 之案例於非 Windows 跑).
- **規格未明處之決定**(第 1081 項,於決策紀錄): 只要求 `lstatSync`(其餘選配,同 `fsIsFolderCore`);診斷出口採 R-FS-DIAG-01 之 `opt.funLog`／`opt.logDetail`(與同類 fs 函數一致,預設靜默);`fp` 無效之判定即 `chkFsPath`(R-FS-INVALID-PATH-01),訊息取使用者裁示之字面而非 `invalid fp: must be …` 之一般式.
- **站點**: `src/fsGetEntryKind.mjs`、`src/fsGetEntryKindCore.mjs`(新,對外;`src/index.mjs` 增 2 行);`src/_fsSafe.mjs`(`kindOne` 增第三參數並匯出)、`src/_fsLink.mjs`(`isRedirectDir` 增第三參數);登記: `test/fsDepsFailClosed.test.mjs`(`fs*Core` 共 40 個、對偶 71 組)、`test/fsInvalidPath.test.mjs`(`excluded`: 本函數之無效路徑為結果物件而非 `chkFsPath` 之拒收,各附理由).
- **測試**: `test/fsGetEntryKind.test.mjs`(39 案: 實體 fs 之各種類〔含 junction、懸空連結、Windows 具名管道、掛載點型目錄連結〕、替身 fs 之 FIFO／socket／裝置檔與 lstat 錯誤碼、第二道核對與三態、`fp` 無效、`opt.fs` 缺漏與 `opt` 讀取、公開版不讀 `opt.fs`、診斷出口、單一實作與不改變之原始碼守門);`test/fsDepsFailClosed.test.mjs`、`test/fsInvalidPath.test.mjs`(結構登記).指令: `npx mocha --no-parallel test/fsGetEntryKind.test.mjs test/fsDepsFailClosed.test.mjs test/fsInvalidPath.test.mjs --timeout 180000`.新對外函數無修前版,修前紅不適用(模組不存在);鑑別力以變異檢驗(mutcheck,見排程第 1081 項報告).
- **變更紀錄**: 2026-12-29 wa1929 規則 8(`opt.followLink`;只新增選項,非破壞);2026-12-27 規則 7(`opt.tooLongAsNone`;只新增選項,非破壞);2026-12-25 規則 4、5 改以 `dirKind` 核對(`kindOne` 不再有第三參數)、核對不出而仍存在者為 `EINVAL`(破壞性變更第 173 項);2026-12-13 ws1081 新建(新增對外函數,非破壞;`kindOne`／`isRedirectDir` 之 `st` 預設 `null`,既有呼叫不變).

## R-FS-ROOT-RECHECK-01 列舉家族之根資料夾重驗失敗即失敗,子資料夾消失則略過(排程第 982 項;ws920a 子項 5)

- **規則**:
  1. `fsTreeFolderCore` 於入口檢查之後、首次列舉之前重驗根資料夾;重驗失敗**同步拋**,不回 `[]`: 期間被刪除、換成檔案或連結者為 `'invalid fd: must be an existing folder'`(與入口檢查同一訊息,不含路徑)與代碼 `ENOENT`、`ENOTDIR`,讀不到狀態者為 `operation failed (code X)`.兩次判定皆經 `entryOf`(R-FS-LIST-01 規則 1).
  2. 子資料夾於走訪時消失或不再為資料夾者**略過**其內容,該項照列,並於回傳前核對其仍不存在(R-FS-LIST-01 規則 7;換成檔案等他種者因而失敗);讀不到狀態者不在此限,一律拋錯(R-FS-LIST-01 規則 2、3).
  3. 拋出之錯誤以 `wantErr` 建立(R-FS-STATEERR-01);非同步兄弟(`fsTreeFolderWithHashCore`、`fsGetFilesWithHashInFolderCore`、`fsGetFolderBasicHashCore`)reject 同訊息、同 `code` 之 Error,同步兄弟(`fsGetFilesInFolderCore`、`fsGetFoldersInFolderCore`)拋同一 Error——皆經 `fsTreeFolderCore` 繼承,不各自重驗.
  4. `fsSyncFolderCore` 列舉來源或目標時遇第 1 條之失敗,reject `invalid fdSrc: must be an existing folder`／`invalid fdTar: must be an existing folder`(保留代碼),**不刪除、不寫入**(原以空清單比對,來源消失時會刪除目標之全部項目).其他錯誤原樣外拋.
  5. **據以刪除與寫入之列舉,子資料夾之取狀態失敗不得當成空資料夾**(ws920a 外審 sol #01): 2026-12-25 起此為全部列舉函數之唯一行為,內部選項 `strictSub` 已移除,見 R-FS-LIST-01(`rulebook_fsstate.md`).
  6. 保證範圍只及於列舉階段: 刪除階段之重讀(如連結核對)失敗時已刪者不回復,不在本條.
- **不同類者**: `fsCopyFolderCore` 之遞迴檢查已回 `{ error }`(fail-closed);`fsCleanFolderCore`、`fsDeleteFolderCore` 只於頂層判定,無列舉後之重驗,不在本條.
- **測試**: `test/fsRootRecheck.test.mjs`(以 `opt.fs` 注入於實體 fs 上之替身: 根之 `lstatSync`／`statSync` 自首次列舉前之那一次起拋 EPERM;刪除與寫入只記錄並拋錯;同步 3 函數拋 Error、非同步 3 函數 reject 帶 `code` 之 Error;`fsSyncFolderCore` 來源與目標各 1 案不刪不寫;子資料夾消失 2 案仍略過;對照 1 案).修前紅 8/8.ws920a 外審後加: 子資料夾 EPERM 拋、ENOENT／ENOTDIR 略過、取狀態為非資料夾者與實際位於他處者(注入之 `realpathSync`,限 Windows)略過其內容;`fsTreeFolderWithHashCore` reject;`fsSyncFolderCore` 來源與目標之子資料夾 EPERM(一次性與持續)皆 reject 而不刪不寫;入口檢查先於讀取 `opt.levelLimit`(不存在之 fd 拋錯而不警告).外審修正之修前紅 5 案(一次性 EPERM 時修前版已刪除或寫入).
- **行為改變**: 見破壞性變更紀錄第 116 項②.

## R-FS-TREE-LINKKIND-01 樹列舉之連結列法不變,種類以選配欄位回報(第 1330 項,2026-12-18)

- **依據**: 使用端刪除類流程需分辨「列為資料夾而未走入之目錄連結」與「列為檔案之懸空連結」,原列舉結果只有 `isFolder`;改列法會破壞既有使用端,故只增選配欄位.
- **規則**:
  1. 列舉行為不變(本規則只記錄現況並增欄位): 目錄連結(含 junction、掛載點型目錄連結)列入(`isFolder: true`)而不走入;懸空連結(含掛載點型目錄連結之指向已刪除)列入且 `isFolder: false`;載於 `fsTreeFolder`／`fsTreeFolderCore` 之 `@returns`.
  2. `opt.useLinkKind`(只認原始布林 `true`,非布林而給了者發 debug 警告,預設 `false`;未給時輸出逐位不變)開啟時每一項多 `linkKind`: `'none'`(非連結)、`'folder'`(目錄連結,列入未走入)、`'file'`(指向檔案之連結)、`'dangling'`(跟進不到: `ENOENT`／`ENOTDIR`／`ELOOP`,含指向已刪除之掛載點型目錄連結).判定單一實作 `fsTreeFolderCore.linkKindOf`:以項目之 `lstatSync` 與 `_fsLink.isRedirectDir`;`lstat` 失敗(指向已刪除之掛載點型 junction 回 `ENOENT`)時以其上層之 Dirent(`_fsLink.isListedLink`: 先取名稱完全相同者,無之才以不分大小寫之第一個相符者)判為連結;跟進之狀態依列舉時之 `statSync` 結果與錯誤碼.
  3. 種類以呼叫當下之狀態判定,非列舉原子快照.`linkKind` 只及於**不進入**之項目;將要進入而讀不到狀態者拋錯,不列出(R-FS-LIST-01 規則 2).
  4. **判不出之連結**(2026-12-19 ws1369a,第 1369 項):跟進連結取狀態失敗而非 `ENOENT`／`ENOTDIR`／`ELOOP`(例:指向拒絕存取之資料夾之 junction、`stat` 拋 `EPERM`／`EACCES`)者,預設列 `'file'`(同前版);`opt.useLinkKindUnknown`(只認原始布林 `true`,且須同時開 `opt.useLinkKind`;非布林而給了者與 `useLinkKind` 同樣於 `opt.debug` 發警告)開啟時列 `'unknown'`,`isFolder` 仍為 `false`,其他種類不變.
- **站點**: `src/fsTreeFolderCore.mjs`、`src/fsTreeFolder.mjs`(公開版把 `useLinkKind`、`useLinkKindUnknown` 傳入);經 `fsTreeFolderCore` 之兄弟函數(`fsGetFilesInFolderCore` 等)不傳,輸出不變.
- **測試**: `test/fsTreeFolder.test.mjs`〈fsTreeFolder(opt.useLinkKind, 第1330項)〉(每種一案、關閉時輸出不變、無法建立之檔案符號連結以注入 fs 代替);判不出者 3 案(注入 fs 拋 `EACCES`、未開 `useLinkKind` 時忽略、`(win32)` 以 `icacls` 拒絕存取之實體 junction).

## R-FS-REALDIR-01 lstat 為資料夾而實際位於他處者視同連結(第二道)

- **規則**:
  1. **判定**(`src/_fsLink.mjs` 之 `isRedirectDir`): `lstatSync` 為資料夾之項目,以 `realpathSync.native`(無 native 者 `realpathSync`)取其實際路徑;實際路徑為 Windows 形式(磁碟代號或 UNC 起首)者,以 Windows 之 `dirname` 比較「其實際位置之上層」與「其上層之實際位置」(**兩側去尾端分隔字元後比較**: `realpathSync.native` 對 UNC 分享根回 `\\srv\share`、`dirname` 回 `\\srv\share\`,逐字比較會把分享根下一層之實體資料夾誤判為連結;ws745,排程第 745 項),不等即視為連結.用途: Windows 之掛載點型目錄連結(junction 指向磁碟區 GUID 路徑者,不需系統管理員即可建立)Node 之 `lstatSync` 回報為資料夾、與指向處同 `ino`,只有 `realpathSync.native` 解得出(JS 版之 `realpathSync` 解不出;readdir 之 Dirent 回報為連結).
  2. 名稱(去尾端分隔字元後之最末段)為空、`.`、`..`(根或無法定位之目錄項)者不核對;實際路徑為 posix 形式者不核對(此類連結只在 Windows;含於 Windows 上以 posix 語意注入之 fs);fs 未提供 `realpathSync` 者不核對(判定函數之 Core 為選配,複製與同步之 Core 本為必要,R-FS-OVERLAP-01);實際路徑取不到(拋錯,或注入之 `realpathSync` 回傳非字串: 目標與其上層之實際路徑皆然,第 1081 項外審 B 6)者 `isRedirectDir` 回 `true`(無法證明位於原處),經 `dirKind` 之站點改為拋出該錯誤(仍不刪除、不取代、不進入;R-FS-ENTRYKIND-01 規則 5;原回傳非字串者歸為位於原處而可刪除,改為 fail-closed);延伸前綴之根(`\\?\C:\`、`\\?\UNC\伺服器\分享`)之直屬資料夾,其上層無從解析,屬此類(`fsIsFolder` 為 `false`,`fsGetEntryKind` 為 `{ error }`,`code` 為 `EINVAL`);該根本身取不到狀態,為系統錯誤碼.
  3. **指向同一上層資料夾內之他項者**(實際上層相同;ws745,排程第 745 項起判出): 上層相同而「實際路徑之最末段」與「路徑之最末段」不同者(比較鍵: `_fsParentDir.mjs` 之 `winNameKey`,見 R-NAME-FOLD-01 規則 3〔晚於 1.9.136;原只轉大寫,把 `ß` 與 `SS` 等算成同一項〕;尾端點與空白照字面——Node 之 fs 照字面建立與解析 `t.`、`t `,`t` 與 `t.` 為兩個目錄項;ws745 首版曾去尾端點與空白,使「連結 `t` → 同層 `t.`」兩鍵相同而不列舉、清空時清掉他項,ws745b 依主控更正改正,使用端實測),列舉其上層一次(`readdirSync(上層, { withFileTypes: true })`),該名稱(同一比較鍵)之 Dirent 為 `isSymbolicLink()`(libuv 對全部重解析點皆是)即視為連結;最末段相同者(一般資料夾,含大小寫不同、尾端分隔字元之寫法)**不列舉**.列舉中找不到該名稱者(以 8.3 短名指定: 列舉只有長名稱)依前之判定(非連結;以 8.3 短名指定之此類連結判不出,已知缺口);fs 未提供 `readdirSync` 者不做此核對;列舉拋錯者視為連結(無法證明位於原處).判定、清空、複製、同步之走訪與 Safe 系皆經此單一實作(Safe 系原 `_fsSafe` 之 `isListedLink` 已移除,`targetKind` 經 `kindByLstat`).與「實際位置仍在基準夾內」之關係: 複製與同步自基準夾之下逐段核對,任一段之實際位置在基準夾外者其實際上層必不同而被判出;指向基準夾內他層與同層他項者亦判出(較嚴,與第一道之「連結一律拒收」一致).
  4. **各站點**: `fsIsFolderCore`(非資料夾;經之者含 `fsTreeFolderCore` 之走訪: 此類連結列出而不進入);`_fsLink` 之 `kindOf`(經 `kindByLstat` 與 `chkCopyTree`: 差異同步之目標逐段核對 `crossesLink`、差異同步之來源核對、整份複製之事前走訪之來源與目標、複製期間之 `guardTar`;Safe 系之 `targetKind`)為 `'link'`;`fsCopyFolderCore` 複製期間之來源項目(`isSrcLink`);`fsCleanFolderCore` 之資料夾內項目以 `rmdirSync` 只移除其本身(`unlinkSync` 對其回 `EPERM`;不以 `rmSync` 遞迴: 依 Node 版本可能進入指向處),`rmdirSync` 用到時才檢查;2026-11-30 ws765b 起其內實體資料夾經 `_fsLink.rmTree`(深層之此類連結亦先以 `rmdirSync` 只移除,再 `rmSync`),`rmTree` 為 `fsDeleteFolderSafeCore` 與 Safe 系之清除共用之單一實作(以名稱列舉走訪,判定即本規則之 `isRedirectDir`);**2026-11-30 ws765c 起非 Safe 之 `fsDeleteFolderCore` 亦經 `rmTree`**(主控裁示 ws765b 需裁示 1 → A: 同一規則只留一份;結果物件形狀不變;相依另需 `readdirSync` 與 `opt.path.join`,`realpathSync` 選配、`rmdirSync` 用到時才檢查,同 `fsCleanFolderCore`;經之者含 `fsDeleteFolder` 與 `fsSyncFolderCore` 刪除目標內多出之資料夾).
  5. 只判定最末段;路徑中間經過此類連結者不論(同第一道).資料夾之遞迴刪除一律經 `rmTree`(`fsDeleteFolderCore`、`fsDeleteFolderSafeCore`、Safe 系之清除、`fsCleanFolderCore` 之實體子資料夾;守門 `test/fsSafeSharedRule.test.mjs`: `rmTree` 只定義於 `_fsLink`,`fsCleanFolderCore` 匯入之,`fsDeleteFolderCore` 只經之而無自寫之刪除).
- **站點全集**(2026-11-29;盤點指令: Grep `src/` 之 `kindByLstat|kindOf\(|chkCopyTree|isSymbolicLink\(\)|isRedirectDir`): `fsIsFolderCore` 已套;`fsSyncFolderCore`(`crossesLink`、來源核對)、`fsCopyFolderCore`(`chkBeforeCopy`→`chkCopyTree`、`guardTar`、同步與非同步之 `isSrcLink`)已套;`fsCleanFolderCore` 已套;(2026-11-30 ws765c)`fsDeleteFolderCore` 經 `rmTree` 已套(盤點另加 Grep `src/` 之 `rmTree\(`: `_fsLink`〔定義〕、`_fsSafe.removeEntry`、`fsCleanFolderCore`、`fsDeleteFolderCore`);(2026-11-30 ws745)Safe 系之 `targetKind` 經 `kindByLstat` 已套(原 `_fsSafe` 之 `isListedLink` 已移除,Grep `src/` 之 `isListedLink` 只見 `_fsLink`);`_fsLink` 之 `detachHardLink`(目標為資料夾或指向資料夾之連結者拋 `EISDIR`,不核對實際位置)刻意不套;`fsEnsureBinsCore` 之 `isSymbolicLink`(快取檔之判定,檔案)刻意不套.
- **實測**(本機,Windows 11、Node 24.22.1,夾具於 `./tmp`): 指向 `\\?\Volume{GUID}\<夾具路徑>` 之 junction,`lstatSync` 為資料夾非連結、`realpathSync.native` 回指向處、`realpathSync` 回字面路徑、Dirent 為連結、`unlinkSync` 回 `EPERM`、`rmdirSync` 只移除連結;修前之差異同步經之刪除並寫入指向處之內容、資料夾複製經之寫入,`fsIsFolder` 回 `true`、`fsDeleteFolder` 回成功而移除連結;Node 之 `rmSync`、修前之清空與刪除不進入指向處.
- **測試**: `test/fsRealDir.test.mjs`(實體 fs 之掛載點型 junction〔`test/tools/linkSandbox.mjs` 之 `makeMountLink`,以 `mountvol` 取磁碟區 GUID;Windows 才建,建不出即失敗〕與記憶體 fs〔`test/tools/memPathFs.mjs` 之 `init.mounts`／`setMount`,`path.win32` 語意,與平台無關〕;複製期間才出現之目標與來源、中間段之掛載點、未提供 `realpathSync` 與 posix 語意之不核對);ws745 增 `test/fsRealDirSibling.test.mjs`(規則 1 之 UNC 與規則 3 之同層他項: 實體 fs 之同層掛載點型連結作為判定、建立、刪除、清空、複製、同步、Safe 系之目標、來源與其內項目;以注入之計數 fs 斷言一般資料夾、檔案、junction 之 `readdirSync` 次數為 0、同層連結為 1;本機回送之系統管理分享唯讀;記憶體 fs 之大小寫、8.3 短名、未提供 `readdirSync`、列舉拋錯、UNC 分享根之模擬;ws745b 增名稱只差尾端點或空白之同層他項〔實體 fs: `t`→`t.`、`t`→`t `、`t.`→`t`、`t `→`t`,與 `plain`／`plain.` 兩實體資料夾之對照;記憶體 fs: 同四種加 `t`→`T.`,與列舉依字面名稱查找〕;`memPathFs` 之 `readdirSync` 支援 `withFileTypes`).指令: `npx mocha --no-parallel test/fsRealDir.test.mjs test/fsRealDirSibling.test.mjs --timeout 180000`.ws765c 增 `test/fsDeleteFolder.test.mjs`〈fsDeleteFolderCore 經rmTree〉(記憶體 fs: 直接與深層之掛載點型連結先以 `rmdirSync` 只移除再一次 `rmSync`、以「會進入連結之遞迴刪除」之替身驗指向處不變、`rmSync` 之選項、缺 `rmdirSync` 時不刪除、未提供 `realpathSync` 時照常刪除;Windows 實體掛載點型連結經 Core 與對外 `fsDeleteFolder`).
- **行為改變**: 見破壞性變更紀錄第 90 項、第 91 項(ws745)、第 94 項(ws765c).

## R-FS-RECORD-01 任務紀錄檔之讀寫失敗一律回報;鍵表為無原型物件

- **規則**:
  1. 讀取: 不存在(`ENOENT`)為空紀錄;其他讀取錯誤拋 `'failed to read task record'`;內容不是 JSON 物件(含空檔、陣列、`null`、無法解析)拋 `'invalid task record: must be a JSON object'`.檔首恰一個 U+FEFF(部分 Windows 編輯器存檔時加上)者略過(2026-12-31 ws2063,同 `fsReadJson`;其他位置與第二個者不略過,寫回時不帶).
  2. 寫入: 經 `fsWriteTextAtomic`(暫存檔再更名;讀取端不讀到寫一半之內容,否則嚴格讀取會把寫入中之空檔誤報為失敗);失敗拋 `'failed to write task record'`;`writeKp` 之 `kp` 不是一般物件拋 `'invalid kp: must be an object'`.
  3. 訊息不帶路徑與原錯誤之訊息;原錯誤帶代碼者其代碼設於 `code`(經 `getDiagBriefErr` 之允許集合:系統錯誤名、Node 內部碼、本套件之 `E_*`),沒有代碼者不設、不另造.紀錄檔之位置為資料夾者 `code` 為 `EISDIR`,為連結或特殊項目者 `EINVAL`(原子寫入家族之狀態不合,於建暫存檔前即拒收;R-FS-ATOMIC-01 規則 1).測試: `test/fsTaskRecordFail.test.mjs`〈writeHash 之 error 事件〉、`test/fsTaskCpRecord.test.mjs`〈writeKp〉;系統錯誤之 `code` 由〈fpResult.json can not be replaced〉(唯讀檔之取代失敗)等案守住.
  4. 鍵表為無原型物件(`Object.create(null)`),鍵照字面儲存與取得(`__proto__`、`constructor`、含 `.` 者);`get` 只取自有鍵(不經 lodash `get` 之路徑解析).
  5. 建立時之檢查由 `src/_fsRecord.mjs` 之 `chkRecordFolder(fd, fns, msg)` 單一實作: `fsTask` 為 `opt.fdStorage` 與 `fpHash.json`、`fpResult.json`,`fsTaskCp` 為 `fdSrc`、`fdTar` 各與 `fpHash.json`.無法建立或使用為資料夾(指向資料夾之連結可用),或紀錄檔讀不到、不是檔案者,於啟動計時器前同步拋固定訊息(`'fsTaskCp: <名稱> can not be created or used as a folder'` 等),`code`: 路徑或其上層為檔案 `ENOTDIR`,紀錄檔為資料夾 `EISDIR`、特殊項目 `EINVAL`,讀不到為系統錯誤碼.`fsTaskCp`:兩端之 `set`、`get`、`remove`、`readKp`、`writeKp` 同步拋出上列錯誤,`set`、`remove` 失敗不派發事件;偵測端於偵測時讀取失敗不派發 `change`、任務成功後寫入失敗不更新紀錄,以 `error` 事件 `{ fun: 'readKp' | 'writeKp', msg }`(被監看資料夾讀不到者為 `fsTask` 之 `readFolder`,R-FS-LIST-01 規則 6) 回報,無 `error` 監聽者經 `getDiag`(同一快照之 `opt.logDetail`、`opt.funLog`)輸出,`opt.onTrace` 另通知 `'fail'`(含 `fun`).
- **單一擁有者**: `src/_fsRecord.mjs`(`readRecord`、`writeRecord`、`mkErr`、`toKp`、`chkRecordFolder`;內部,不進 index).
- **站點全集**(2026-11-29;盤點指令: Grep `src/fs{Task,TaskCp,Evem}.mjs` 之 `readFileSync|writeFileSync` 與其後之 `catch (err) {}`):

| 站點 | 判定 |
|---|---|
| `fsTaskCp` 之 `_readKpOb`、`_writeKpOb`、`_getOb`、`_setOb`、`_removeOb` | 已套 |
| `fsTask` 之 `readObHash`、`writeObHash`、`readObResult`、`writeObResult` | 已套(ws725b,主控裁定 (a)): `getResult`、`setResult`、`getAndEliminateResult` 同步拋 `'failed to read task result record'`、`'failed to write task result record'`、`'invalid task result record: must be a JSON object'`;掃描迴圈之 `fpHash.json` 讀取失敗本輪不比對不派發、任務成功後寫入失敗不更新紀錄,以 `error` 事件 `{ fun: 'readHash' \| 'writeHash', msg }` 回報(訊息 `'failed to read task record'` 等),無監聽者以 `console.error` 輸出固定詞彙與安全摘要(本函數之 `opt.funLog` 為格式不同之警告輸出,不轉用);`opt.onTrace` 之 `'fail'` 含 `fun`;結果之取得只取自有鍵 |
| `fsEvem` 收取端讀事件檔 | 已套(ws725b): 讀取失敗(已不存在除外)不派發,於本程序派發 `error` 事件 `{ fun: 'readEvent', name, msg: Error('failed to read event file') }`(經原生 `emit`,不寫檔廣播),無監聽者經 `getDiag`(同一快照之 `opt.logDetail`、`opt.funLog`);內容非物件者照舊略過(寫入端就地覆寫,讀到寫一半者由其後之 `change` 送達) |

- **測試**: `test/fsTaskCpRecord.test.mjs`(建立時之占用、執行時兩端之讀寫失敗與 `code`、異常內容、不存在、`writeKp` 之非物件、原子寫入無暫存殘留、`__proto__` 等鍵、偵測端之 `error` 事件與診斷輸出、對照案)、`test/fsTaskCp.test.mjs`;ws725b 增 `test/fsTaskRecordFail.test.mjs`(`fsTask` 之 `fpHash.json` 被資料夾占用、任務期間被占用、無監聽者之輸出、`fpResult.json` 為資料夾與無法取代、鍵照字面之對照;`fsEvem` 之事件檔無法讀取〔Windows 以 `icacls` 拒絕讀取資料,其他平台 `chmod 000`〕、無監聽者之 `opt.funLog`、對照),`test/fsTask.test.mjs` 之異常內容案改為回報.指令: `npx mocha --no-parallel test/fsTaskCpRecord.test.mjs test/fsTaskCp.test.mjs test/fsTaskRecordFail.test.mjs test/fsTask.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄第 90 項、第 183 項.

## R-FS-RESULT-THROW-01 wsemi fs 結果物件之失敗轉拋錯 `chkFsResult`

- **規則**: `msg` 須為非空字串(否則先拋 `'invalid msg: must be a non-empty string'`);`r` 為物件且 `error` 為假值者回 `r.success`;`error` 為真值、`r` 不是物件或讀取拋錯者拋 `new Error(msg)`,原錯誤之代碼(`getDiagBriefErr` 之 `errCode`: 已知之系統錯誤碼,或本套件之固定代碼 `TIMEOUT` 與 18 個 `E_*`)設於 `code`;其他文字不抄錄.原錯誤之 `leftovers` 為字串陣列者(刪除、取代與原子寫入類未能清除而留下之路徑),其副本設於 `leftovers`,不寫進訊息;元素不是字串者(`fsDownloadFileVerify`、`fsEnsureBins` 之 `{ fp, error }`)不帶(2026-12-28,破壞性變更第 197 項).
- **`reason`**(2026-12-30,晚於 1.9.130): 原錯誤為本套件輸入檢測之說明字串(`invalid <名稱>: …`,名稱為識別字、點路徑或索引)者,拋出之 Error 另帶 `reason`,為該字串(冒號後之內文經 `maskDiagText` 遮罩,全字串經 `_safeText` 至多 300 字元;只取前 1024 字元判定).內文含似路徑或網址者(含 `\`、`://`、以 `/` 起首或兩端皆接非分隔符之 `/`;獨立之 `and/or`〔前為起首或空白、後為結尾、空白或標點〕除外)不帶 `reason`(晚於 1.9.135).其他字串、Error 物件與其他值不帶: 內容來源不明,可能含路徑.訊息仍只為 `msg`.
- **收錄依據**: 判準 1,使用端 3 套件之逐字相同複本(見本輪報告);直接以 `new Error(r.error)` 轉拋之寫法(帶出原訊息、丟失 `code`)不收,建議改用本函數.
- **測試**: `test/chkFsResult.test.mjs`.

## R-FS-HARDLINK-01 之單一路徑寫入(本輪擴充;規則本文見 `rulebook_fssync.md`)

- `fsCopyFileCore`(同步、非同步): 同一檔判定(R-FS-SAMEFILE-01)之後,目標為他檔之硬連結者經 `detachHardLink` 先移除該名稱再寫;缺 `unlinkSync` 回相依訊息而不寫.目標本身為符號連結者照舊經連結寫入其指向(呼叫端給定之路徑).
- `fsDownloadFileCore` 之暫存檔: c774 起為每次唯一之 `<fpOut>.<pid>-<時間>-<亂數>.tmp`(`_fsSafe.tmpPathOf`),以 `flags: 'wx'` 排他建立(同名項目已存在即 `EEXIST` 而 reject,不經之寫入亦不刪除之);失敗時只清除本次建立者(寫入流之 `open` 事件或 `pipeline` 完成為已建立);最後之 `renameSync` 取代目錄項,不經 `fpOut` 之連結或硬連結寫入.原固定名 `${fpOut}.download` 之既存者先移除再建立之作法已移除(第 96 項).774b(外審 sol R01、R14):注入之寫入流無 `on` 者照舊可用(以 `pipeline` 完成為已建立,`pipeline` 失敗時其暫存檔留下);「已建立」不比對檔案識別,開檔後暫存名被他方換掉者失敗時仍被刪除(已知限制,同路徑式操作之競態;原子寫入家族則以 `dev`／`ino` 比對,R-FS-ATOMIC-01).
- **單一路徑寫入函數之盤點**(2026-11-29;盤點指令: Grep `src/fs*Core.mjs` 之 `writeFileSync\(|createWriteStream\(|copyFileSync\(|openSync\(`):

| 站點 | 判定 |
|---|---|
| `fsCopyFileCore` 同步之 `copyFileSync`、非同步之 `createWriteStream` | 已套(本輪) |
| `fsDownloadFileCore` 之暫存檔 | 已套(本輪) |
| `fsDownloadFileVerifyCore`、`fsEnsureBinsCore` 之暫存檔 | 已符合(`openSync(…, 'wx')` 排他建立且名稱含 pid 與亂數;最後更名) |
| `fsWriteTextAtomicCore` | 正常路徑已符合(暫存檔名含 pid、時間與亂數,最後更名取代目錄項);暫存檔未以排他建立(名稱不可預測,未改);`opt.fallbackOverwrite` 之退回就地覆寫已套(ws725b,`detachTarget`;`lstatSync` 用到時才檢查) |
| `fsWriteTextCore` 之 `writeFileSync`(`fsWriteText`、`fsWriteJson(Core)` 經之)、`fsMergeFilesCore` 之輸出 `createWriteStream` | 已套(ws725b,主控裁定 (a)): 寫入前經 `src/_fsLink.mjs` 之 `detachTarget`(無來源者之去硬連結: 非資料夾、非連結且連結數大於 1 者先移除該名稱;符號連結照舊經之寫入;Windows 具名管道不取狀態;`unlinkSync` 用到時才檢查);`fsMergeFilesCore` 之輸出與切片同一檔者仍先依 R-FS-SAMEFILE-01 拒收 |
| `fsCreateFileCore`(目標須不存在) | 刻意不套(既存即拒) |
| `fsAppendLineCore` 之 `openSync(fp, 'a+')`、`writeSync`(2026-12-24) | 刻意不套(附寫須保留原內容,移除名稱再寫會使各名稱之內容分家;就地附寫,R-FS-APPEND-LINE-01 規則 5;`test/fsAppendLineCore.test.mjs` 以 `ino`、`nlink` 釘住) |

- **測試**: `test/fsSingleWriteLink.test.mjs`(實體 fs 之硬連結、殘留、資料夾、移除後被再建之排他建立;記憶體 fs 之符號連結與缺 `unlinkSync`;ws725b 增 `fsWriteText`、`fsWriteTextCore`、`fsWriteTextAtomic`〔正常路徑為對照〕、`fsWriteTextAtomicCore` 之退回覆寫〔`renameSync` 恆回 `EBUSY` 之記憶體 fs〕與缺 `lstatSync`、`fsMergeFiles` 之硬連結輸出、符號連結照舊之對照、寫入 Windows 具名管道路徑時只連一次)、`test/fsSameFileSingle.test.mjs`.
