# 規則帳本(資料夾同步與複製之路徑與連結處理、寫入類之上層資料夾)

本檔收排程第 719 項(ws719、ws719b,2026-11-29)與第 721、722 項(ws722、ws722b、ws722c,2026-11-29)之處置規則.索引見 `sgud/rule/rulebook.md`〈索引〉.依據: 專案原則 1(預設拒絕)、4(所有入口一致)、14(自有套件不做舊版相容),R-FS-DEPS-01(破壞性 Core 之相依先於第一個破壞性動作齊備),dspec〈診斷輸出與遮罩〉(套件自組之固定詞彙訊息不帶輸入值).

## R-FS-SYNC-PATH-01 差異同步: 反斜線只在以其為分隔字元之平台換成 `/`;刪除與寫入之目標須嚴格位於目標資料夾內

- **規則**:
  1. 由列舉得到之名稱組成相對路徑時,**只在 `path.sep` 為反斜線(Windows)時把反斜線換成 `/`**;其他平台之反斜線是合法之檔名字元,原樣比對、刪除與寫入.用於決定刪除、寫入目標之路徑,不得做不分平台之分隔字元替換.
  2. **落點核對**: 差異同步之刪除與寫入目標,以注入之 `path.relative` 自目標資料夾之絕對路徑起算;結果為空字串(目標資料夾本身)、`'..'`、以 `'..'` 加 `path.sep` 起首,或為絕對路徑(另一磁碟機、UNC)者一律拒收;只有名稱以 `..` 起首者(`..a`、`...`)仍在其內,不得以「字串以 `..` 起首」判定.`relative` 回傳非字串、`isAbsolute` 回傳非 `false` 者拒收(預設拒絕).不得以字串前綴比對代替.單一擁有者 `src/_isPathInside.mjs`(內部,不進 index).
  3. **順序與訊息**: 全部刪除與寫入之目標先算出並核對,任一不合即 reject 固定訊息 `invalid sync target: must be strictly inside fdTar`(不帶路徑;`code` 為 `'EINVAL'` 之 `Error`,R-FS-STATEERR-01),此次不做任何刪除與寫入;其後以核對過之同一字串操作.
  4. 注入之 `path` 須另提供 `relative`、`isAbsolute`(併入 R-FS-DEPS-01,缺漏於任何刪除與寫入之前 reject).
  5. 本條所核對者為由 `path.resolve` 組出之路徑字串;實際落點另依 R-FS-SYNC-LINK-01 以檔案系統判定.
- **適用範圍(判準)**: 以另一側之列舉決定刪除或寫入目標、且在其間對路徑做轉換之函數.同一資料夾內以 `path.join(<夾>, <列舉名>)` 直接組目標而不做字元替換者(複製、清空)刻意不套: 名稱未經轉換,內建 fs 之列舉名不含該平台之分隔字元,亦不含 `.`、`..`.
- **盤點指令**(Grep 工具,範圍 `src/`): `replaceAll\('\\\\'|replace\(/\\\\/g|replace\(/\\\\\\\\/g|split\('\\\\'\)|replace\('\\\\\\\\'`;另查以兩種分隔字元為準之判定 `\[\\\\/\]|\[/\\\\\]`.
- **站點全集與判準**(2026-11-29):

| 站點 | 判定 |
|---|---|
| `fsSyncFolderCore` 之相對路徑組成 | 已套(規則 1) |
| `fsSyncFolderCore` 差異同步之刪除、寫入目標 | 已套(規則 2、3) |
| `fsSyncFolderCore` 目標不是資料夾時之整份複製(`fsCopyFolderCore`) | 刻意不套(名稱未經轉換,`path.join(目標, 列舉名)`);連結核對另套 R-FS-SYNC-LINK-01 |
| `fsSrlog` 之工作目錄字串 `replaceAll` | 刻意不套(只用於記錄文字中之位置顯示,不作檔案操作) |
| `fsDownloadFileVerifyCore` 之 `fpOut` 尾端分隔判定與拼接 | 已依平台(`win32` 旗標) |
| `filepathToTree` 之分段 | 刻意不套(純字串函數,不做檔案操作,兩種分隔皆認) |
| `getDiagSecrets`、`_diagCases` | 刻意不套(遮罩之變體,不作檔案操作) |
| `_binRules`、`fsEnsureBinsCore` 之清單相對路徑 | 刻意不套(先經 `isBinRel` 拒收反斜線) |
| `fsTreeFolder`、`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsGetFilesWithHashInFolder` 之 JSDoc 範例 | 刻意不套(範例輸出之顯示) |
| 以上層資料夾為寫入目標之 fs 寫入函數與純字串函數 `getClearPathName` 系 | 不在本條,見 R-FS-PARENT-01 |

- **行為改變**(見破壞性變更紀錄第 87 項): 非 Windows 上含反斜線之名稱照原樣同步;落點不合者由原結果改為 reject;自給 `opt.path` 缺 `relative`、`isAbsolute` 者改 reject.Windows 上經內建 fs 之結果不變.
- **測試**: `test/fsSyncFolderPath.test.mjs`(記憶體 fs `test/tools/memPathFs.mjs`,以 `path.posix`／`path.win32` 驗兩平台語意,與執行測試之平台無關;含 `_isPathInside` 之表列案與一組真實 fs 案)、`test/fsSyncFolder.test.mjs`、`test/fsDepsFailClosed.test.mjs`(相依訊息).指令: `npx mocha --no-parallel test/fsSyncFolderPath.test.mjs test/fsSyncFolder.test.mjs test/fsDepsFailClosed.test.mjs --timeout 180000`.
- **改此邏輯時**: 另跑新舊對拍(記憶體 fs 隨機樹: Windows 語意與不含反斜線之 posix 語意須與前版完全相同;含反斜線之 posix 語意須「目標資料夾外不變、成功時目標檔案集合等於來源」),並先以「多寫一檔、少刪一項、改一個來源路徑」三種變體確認對拍工具抓得到.

## R-FS-SYNC-LINK-01 資料夾同步之刪除與寫入不經過目標資料夾內之連結

- **規則**:
  1. **判定方式**: 以注入之 `fs.lstatSync`(不跟進連結)之 `isSymbolicLink()` 判定(Windows 之 junction 亦回 `true`).自目標資料夾之下一段起逐段判定至目標本身;遇不存在(`ENOENT`)或上層非資料夾(`ENOTDIR`)即止(其下沒有項目);其他錯誤 reject(預設拒絕).目標資料夾本身是呼叫端給定之路徑,不在判定範圍.
  2. **差異同步**: 本次要刪除與寫入之全部目標路徑,先於任何刪除與寫入判定;任一段為連結即整批 reject `invalid sync target: must not be or cross a link inside fdTar`(不帶路徑;本條各拒收皆為 `code` 是 `'EINVAL'` 之 `Error`,R-FS-STATEERR-01).
  3. **整份複製**(目標不是資料夾: 不存在、為檔案或本身為連結): 寫入前走訪全部來源(組路徑與遞迴之判定與實際複製相同);來源任一層為連結即 reject `invalid fdSrc: must not contain a link`;寫入目標之對應路徑為連結依第 2 點之訊息 reject;皆先於任何寫入.複製期間於每次建資料夾與寫檔前以同一判定再核對該目標路徑(檢查之值即使用之值: 事前走訪之後目標內才出現之連結),且不建立任何連結——同步不把來源之連結建到目標.
  4. 判定所需之 `lstatSync`、`readdirSync` 與 `path.join`、`relative`、`sep` 列入必要相依(R-FS-DEPS-01),缺漏於任何刪除與寫入之前 reject.
  5. **差異同步之來源側**: 來源任一層含連結即 reject `invalid fdSrc: must not contain a link`(同整份複製),於雜湊、刪除與寫入之前;判定對象是據以決定刪寫之列舉清單本身(`fsTreeFolderCore` 列舉後逐項 `lstatSync`,通過才計算雜湊),不為此另走訪(目錄連結不被進入而在清單呈現為空資料夾,據此刪寫會誤刪目標同名資料夾內之檔);來源途中變動之判定與刪除前之重新列舉見 R-FS-LIST-01 規則 8.目標端之檔案連結沿列舉雜湊之既有行為 reject;目標內未被任何刪除或寫入經過之連結不使呼叫失敗.
- **適用範圍(判準)**: 以列舉某一側決定刪除或寫入目標之函數(同步、整份複製).單一擁有者: 判定 `src/_fsLink.mjs`(內部,不進 index: 訊息常數、`statOrNull`、`kindByLstat`、`fileId`、`chkCopyTree`、`detachHardLink`);整份複製(R-FS-COPY-LINK-01)之事前走訪與複製期間核對在 `src/fsCopyFolderCore.mjs`(`chkBeforeCopy`、`guardTar`),同步之整份複製分支經它並改用同步之訊息而保留代碼(`copyErrToSync`,以 `isStateErr` 加訊息對照表 `COPY_TO_SYNC` 判定;差異同步之單檔複製亦經之);差異同步之目標核對在 `src/fsSyncFolderCore.mjs` 之 `crossesLink`.
- **站點全集與判準**(2026-11-29):

| 站點 | 判定 |
|---|---|
| `fsSyncFolderCore` 差異同步之刪除、寫入目標 | 已套(規則 2) |
| `fsSyncFolderCore` 差異同步之來源 | 已套(規則 5) |
| `fsSyncFolderCore` 整份複製分支 | 已套(規則 3,經 R-FS-COPY-LINK-01) |
| `fsSyncFolder`(經 Core) | 已套 |
| `fsCopyFolder`、`fsCopyFolderCore` | 已套(R-FS-COPY-LINK-01) |
| `fsCleanFolderCore` | 刻意不套(只移除連結本身不跟隨,R-FS-RESULT-01) |
| 其他寫入、刪除類函數(寫入呼叫端給定之單一路徑者) | 另案評估(交主控) |

- **測試**: `test/fsSyncFolderLink.test.mjs`(實體檔案系統以 junction、非 Windows 為符號連結,工具 `test/tools/linkSandbox.mjs`;符號連結之情形以記憶體 fs `test/tools/memPathFs.mjs` 驗,與執行平台無關).指令: `npx mocha --no-parallel test/fsSyncFolderLink.test.mjs test/fsSyncFolderPath.test.mjs test/fsSyncFolder.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄第 88、89 項.

## R-FS-COPY-LINK-01 複製資料夾之來源不得含連結,寫入不經過目標資料夾內之連結

- **規則**(`fsCopyFolderCore`、`fsCopyFolder`,同步與非同步兩模式;判定方式同 R-FS-SYNC-LINK-01 規則 1):
  1. 寫入任何項目之前走訪全部來源(組路徑同實際複製);來源任一層含連結,`error` 為訊息 `invalid fpSrc: must not contain a link`、`code` 為 `'EINVAL'` 之 `Error`(以下各拒收同,R-FS-STATEERR-01).
  2. 同一走訪核對寫入目標之對應路徑(`fpTar` 本身除外),任一段為連結者訊息為 `invalid copy target: must not be or cross a link inside fpTar`.兩者皆不寫入任何項目.`fpTar` 本身為使用者給定之路徑,為連結者允許;`fpSrc` 本身為連結者沿既有行為視為非資料夾.
  3. 複製期間,每次建資料夾與寫檔之前再核對 `fpTar` 以下至該項目之各段(事前走訪之後目標內才出現連結者);事前走訪後才出現之來源連結回規則 1 之訊息;**任何情形都不建立連結**.
  4. 連結判定只用 `lstatSync`、`readdirSync`、`path.dirname` 與 `resolve`／`join`;`lstatSync` 對不存在之路徑須回 `ENOENT`／`ENOTDIR`,其他錯誤即失敗.(重疊判定另需 `realpathSync`,見 R-FS-OVERLAP-01.)
- **站點**: `fsCopyFolderCore`(同步、非同步)、`fsCopyFolder`(經 Core)已套;`fsSyncFolderCore` 之整份複製分支經 Core 並換用同步之訊息.
- **測試**: `test/fsCopyFolderLink.test.mjs`(實體檔案系統與記憶體 fs,兩模式).指令: `npx mocha --no-parallel test/fsCopyFolderLink.test.mjs test/fsCopyFolder.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄第 89 項.

## R-FS-OVERLAP-01 資料夾複製與同步之來源與目標不得相同或互相包含

- **規則**:
  1. 任何寫入與刪除之前判定;來源與目標相同、目標在來源內、來源在目標內(經任何寫法與連結)即以固定訊息拒收(`code` 為 `'EINVAL'` 之 `Error`;複製之 `error` 訊息 `invalid fpTar: must not be the same as, inside, or contain fpSrc`,同步 reject `invalid fdTar: must not be the same as, inside, or contain fdSrc`),不寫不刪.次序: 來源須為既存資料夾、目標須為資料夾(含指向資料夾之連結)或不存在,皆先於本判定;同步之目標種類另先於列舉來源(來源為空資料夾者亦拒收).
  2. **判定**: 路徑依實際操作所用之組法正規化(`path.resolve`;非同步複製之 `path` 未提供者 `path.join`)後取實際路徑(`fs.realpathSync.native`,無 `native` 者 `fs.realpathSync`);尚不存在者取最近之既存上層.以實際路徑字串相同,或以 `statSync({ bigint: true })` 之 `dev`、`ino` 相同(同一資料夾之他處掛載、大小寫寫法)逐層比對;上層屬性不可讀(`EPERM`、`EACCES`)者只比字串;其他錯誤(不存在除外)即失敗.
  3. `realpathSync` 為 `fsCopyFolderCore`(兩模式)與 `fsSyncFolderCore` 之必要方法(R-FS-DEPS-01),缺漏於任何寫入前回相依訊息.
  4. 同步之整份複製分支於複製端再判定一次,其拒收改用同步之訊息;同一檔保護(R-FS-SAMEFILE-01)保留為第二道.
  5. **唯一例外(2026-12-04 ws895,排程第 895 項 B8)**: `fsCopyFolderCore`(含 `fsCopyFolder`)給了 `opt.funSkip` 時,**目標嚴格位於來源之內**(非相同、非目標包含來源)且目標之某一段前綴資料夾被 `funSkip` 回 `true` 者允許(走訪不進入該子樹);複製前先建立目標並取其 `dev`、`ino`,走訪中遇同一資料夾一律不進入(防呼叫端寫法與實際名稱不同,如大小寫、無 `realpathSync.native` 之注入 fs);取不到檔案識別碼或 `path` 無 `basename` 者仍拒收.前綴判定時之 `isFolder` 依該段實際種類(尚不存在者為 `true`),建立目標用與重疊判定相同之正規化路徑(含 `..` 之寫法於 POSIX 直接交給 `mkdir` 會建到判定以外之處),建不成資料夾即拒收;複製期間每次建立或寫入前另核對目標根目錄仍為同一 `dev`、`ino`(他行程換成指向來源內他處之連結即停,否則遞迴複製進自己).單一擁有者 `_fsOverlap.relNamesInside` 與 `fsCopyFolderCore.chkInside`.用途: 把專案樹複製到其內之工作夾(排除該夾).
  6. **Linux、macOS 之 `..`(2026-12-29,wb1930,晚於 1.9.129)**: 入口先把路徑自起首至最後一個 `..` 為止之部分換成實際位置(`src/_fsUpSeg.mjs`),其後之判定、列舉與組各項目之路徑皆用它.作業系統由左而右逐段解析,`link/..` 為連結所指處之上層;`path.resolve`、`path.join` 則先依字面消去.改前列舉用前者、組路徑用後者,故複製得 `ENOENT` 或寫至他處,實際在來源內之目標未被拒收,字面在內而實際不在者誤拒.最末段不跟進(仍指該連結本身);取不到實際位置者原樣,由其後之操作回報.Windows 由系統先依字面消去,不變.成功訊息仍為所給之路徑.(2026-12-31,ws1708,晚於 1.9.132)**凡「先列舉或判定,再以自組之路徑刪除、改名、寫入或交給使用端」者皆須套用**: 刪除類(`fsCleanFolderCore`、`fsDeleteFolderCore`、`_fsSafe` 之資料夾刪除)以 `realUpExist` 展開,**`..` 之前有一段不存在或為檔案者不展開**(作業系統以 `ENOENT`、`ENOTDIR` 拒絕整個路徑;`realUp` 對不存在之段逐段退回,會把 `不存在/../keep` 變成既存之 `keep` 而刪除),展開前與展開後之路徑皆判定受保護路徑與工作目錄;把路徑交給使用端者(`fsTreeFolderCore`、`_tmpPath`、`fsEvem`)以 `realUpDiff` 展開(`..` 之前之段同此要求),只在兩種解讀為不同位置時才改,其餘寫法之回傳逐字不變.**複製、同步、改名(Safe)**(同日,主控裁示 #456)亦以 `realUpExist` 展開;目標另以 `upCode` 判定: `..` 之前有一段不存在或為檔案者,以各函數既有之目標訊息拒收(代碼 `ENOENT`、`ENOTDIR`),於建立、改名、刪除之前.不可只靠其後之取狀態: 目標為 `ENOENT` 者視為尚未建立而會建立其上層.來源為 `ENOENT` 即拒收,不另判定.目標之上層尚未建立而不含這種 `..` 者照常建立.`realUp`(對不存在之段逐段退回)只供重疊判定,不得用於會寫入或刪除之路徑.**已知限制(只影響自行注入相依者)**: 注入之 `fs` 未提供 `readlinkSync` 者看不出連結,`path` 未提供 `sep` 者無從得知平台(同步類之 `sep` 為必要),兩者皆不展開也不報錯,`..` 仍先依字面消去;四函數之 JSDoc 已寫明,是否改列必要相依見回饋 #459.
- **適用範圍(判準)**: 以資料夾為來源與目標、遞迴寫入或以列舉決定刪寫之函數,及 `fsRenameFolder`(2026-12-25 納入: 新路徑位於舊資料夾之內者,原先建立上層而於舊資料夾內留下空夾才由作業系統拒絕).`fsRenameFolderCore` 之判定於建立上層之前,訊息 `invalid fdNew: must not be the same as, inside, or contain fdOld`(`'EINVAL'`,單一擁有者 `_fsOverlap.MSG_RENAME_OVERLAP`,與 `fsRenameFolderSafeCore` 共用);`path.resolve`、`path.dirname`、`fs.realpathSync` 為選配,任一未注入或實際位置讀不到者略過本判定,由建立上層與改名之結果決定.
- **單一擁有者**: `src/_fsOverlap.mjs`(`isOverlap`);複製端於 `chkBeforeCopy` 呼叫,同步端於 `fsSyncFolderCore` 判定來源之後呼叫.實際位置(含尚不存在者取最近之既存上層)之計算 `realLocation` 於 2026-12-08(ws920b,排程第 920 項 b 輪)自本檔抽至 `src/_fsRealLocation.mjs`,與 `fsRealPathCore` 共用(R-FS-REALPATH-01);`_fsOverlap` 之行為不變(對拍 576 組路徑 × `isOverlap`／`relNamesInside` × 兩種 `path` 注入皆逐位相同).
- **盤點指令**(Grep,範圍 `src/`): `isOverlap`.
- **站點全集**(2026-11-29): `fsCopyFolderCore`(同步、非同步)、`fsSyncFolderCore`(兩分支)、`fsCopyFolder`、`fsSyncFolder`(經 Core)已套;`fsRenameFolderCore`、`fsRenameFolder` 於 2026-12-25 已套(選配相依,見適用範圍);第 741 項之 `fsCopyFolderSafeCore`(同訊息)與 `fsRenameFolderSafeCore`(新舊路徑互相包含即拒收,訊息 `invalid fdNew: must not be the same as, inside, or contain fdOld`;取代既存目標時移開與刪除會牽動原資料夾,相依為必要)已套,見 `rulebook_fssafe.md` R-FS-SAFE-01.
- **規則 6 之站點**: `fsCopyFolderCore`、`fsCopyFolderSafeCore`、`fsRenameFolderSafeCore`、`fsSyncFolderCore`、`_fsOverlap.mjs`;2026-12-31 增 `fsCleanFolderCore`、`fsDeleteFolderCore`、`_fsSafe.mjs`(`deleteSafe` 之資料夾)、`fsTreeFolderCore`(`fsGetFilesInFolder`、`fsGetFoldersInFolder` 與附雜湊者皆經之)、`_tmpPath.mjs`(`genTmpFilePath`)、`fsEvem.mjs`(`opt.fd`)、`fsWatchFolder.mjs`、`fsWatchFile.mjs`(每次建立監看時)、`fsEnsureBinsCore.mjs`(套件根與快取夾).盤點指令: Grep `src/` 之 `realUp(`、`realUpExist(`、`realUpDiff(` 與 `upCode(`;`realUp(` 應只命中 `_fsOverlap.mjs` 與其定義,`upCode(` 應命中複製、同步、改名之五個 Core(`fsCopyFolderCore`、`fsCopyFolderSafeCore`、`fsSyncFolderCore`、`fsRenameFolderSafeCore`,2026-12-31 ws2063 增 `fsRenameFolderCore`: 只於 `fdNew` 不存在時判定,先於建立上層)與其定義.
  - 不需套用(以所給之路徑一次交給作業系統,2026-12-31 於 Linux 逐一實跑): `fsDeleteFile`、`fsDeleteFileSafe`、`fsRenameFile`、`fsRenameFileSafe`、`fsCopyFile`、`fsCopyFileSafe`、`fsMergeFiles`、`fsCreateFile`、`fsCreateFolder`、`fsWriteText`、`fsAppendLine`、原子寫入、`fsTask`、`fsSrlog`.
  - `fsEnsureBins` 之鏡像資料夾與清單檔(只讀取): 2026-12-31(wl2094)已套,R-BIN-ENSURE-01 規則 28.
  - 測試: `test/fsUpSeg.test.mjs`(記憶體 fs 於各平台;實體連結之案於 Linux 執行).破壞性變更第 214、243、253、254、259 項.
- **測試**: `test/fsOverlap.test.mjs`(實體檔案系統帶寫入上限之 fs `test/tools/capFs.mjs` 與記憶體 fs)、`test/fsDepsFailClosed.test.mjs`;`fsRenameFolder` 者 `test/fsStateErrShape.test.mjs`〈新路徑位於或包含原路徑〉與 `test/fsStateUnreadable.test.mjs`(實際位置讀不到者略過判定).指令: `npx mocha --no-parallel test/fsOverlap.test.mjs test/fsDepsFailClosed.test.mjs --timeout 180000`.改此邏輯時,新舊版皆可能寫入自身之情境只用記憶體 fs 或帶上限之 fs 實跑.目標位於來源之內(`opt.funSkip` 排除目標)之防線另見 `test/fsCopyFolder.test.mjs`〈opt.funSkip目標在來源之內之防線〉:複製期間目標根被換成連結者,於建資料夾之步驟、寫檔之步驟各一案(後者 2026-12-10 ws1043b 補:`guardTar` 之檔案步驟亦核對目標根,mutcheck M060).
- **行為改變**: 見破壞性變更紀錄第 89 項.

## R-FS-SAMEFILE-01 不覆寫、不刪除與來源為同一檔之寫入目標

- **規則**:
  1. **判定**: 兩者以 `{ bigint: true }` 取得之 `dev` 與 `ino` 相同且 `ino` 非 0 即為同一檔;超過 2^53 之識別碼以 Number 比較會把不同檔判為同一檔.只比 `dev`、`ino`: 磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同,此時視為同一檔而不寫(JSDoc、README 註明).
  2. **資料夾覆寫**: 覆寫既存目標檔之前(同步與複製之全部寫檔站點,兩種模式)先判定;同一檔(**不論連結數**,含目標經任何其他路徑到達者)不寫入,視為已同步,不回錯誤.
  3. **刪除**: 差異同步列為多出而要刪除之目標項目,與來源資料夾本身或來源任一項目為同一檔者(含來源檔之硬連結),及目標資料夾內含有該等項目之各層資料夾,不刪除;全部判定先於任何刪除.
  4. **回傳**: 差異同步之「是否同步」不計入保留之項目與不寫入之檔(只有它們時回 `false`);新增之資料夾項目照原判定計入.整份複製分支成功即回 `true`.
  5. 取不到 `ino`(未回傳或為 0,如記憶體 fs 或平台不支援)者無法判定,照常寫入與刪除;忽略 `{ bigint: true }` 而回 Number 者照樣比對(超過 2^53 之識別碼可能使不同檔被視為同一檔,結果為不寫入、不刪除,不毀檔);JSDoc 註明.判定時 `ENOENT`／`ENOTDIR` 以外之錯誤即失敗.
  6. **單一檔複製**(`fsCopyFile` 系): 寫入前以「兩路徑字串相同,或跟進連結(`statSync`)後同一檔」判定,同一檔回成功而不寫;取不到 `ino` 者只認字串相同.
  7. **合併**(`fsMergeFiles` 系): 建立資料夾、開啟輸出與刪除任何切片之前,輸出與任一切片依規則 6 同一者,reject `invalid fpOut: must not be the same file as any of fpsIn`(`code` 為 `'EINVAL'` 之 `Error`);全部切片皆為既存檔案先於本判定、彼此不為同一檔於其後,皆由 R-FS-MERGE-CHK-01 於建立資料夾之前核對(尚不存在之切片因而一律先得該規則之訊息,原「尚不存在而與輸出為同一目錄項」之另行判定於 2026-12-24 移除);逐片讀取前再判定一次,此處判定出錯視為無法判定.切片或輸出為受保護路徑或以分隔字元結尾者先於本規則以 R-FS-PROTECTED-01(`rulebook_fsprotected.md`)拒收(ws765d;輸出帶尾端分隔字元而又與切片同一目錄項者得該規則之訊息),本機具名管道之輸出不在其列(規則 8).
  8. Windows 具名管道不是檔案,不取其狀態(取狀態即耗用連線).
  9. **對外 `fsIsSameFile(fpA, fpB, opt)`／`fsIsSameFileCore`**(排程第 917 項,ws917a;規格為主控任務夾之 fsIsSameFile 規格): 同一實作(`sameOfStats`、`sameFileOf`)之三態結果('same'、'diff'、'unknown')對外為布林:①無效路徑(非字串、空字串、含 NUL)`false`,先於相依檢查;②經 `path.resolve` 後字串相同 `true`(不取狀態);③任一為 Windows 具名管道 `false`(不取狀態);④以 `{ bigint: true }` 取狀態(`opt.followLink` 預設 `true` 以 `statSync`,`false` 以 `lstatSync`),任一不存在(`ENOENT`、`ENOTDIR`)`false`——**不存在優先於無法判定**(另一側出錯亦 `false`);⑤無法判定(`ino` 為 0 或缺、取狀態拋出其他錯誤、`opt.path.resolve` 拋錯或回非字串〔外審 sol #9: 原兩側同為 `undefined` 等非字串時以「字串相同」判 `true`〕)回 `opt.whenUnknown`(預設 `false`),不拋錯、不回顯路徑.**`opt.missingByPath`(預設 `false`;晚於 1.9.128)**: 為 `true` 時,兩路徑皆尚不存在者以各自最近之既存上層為同一資料夾,且其餘各段相同(Windows 不分大小寫,其他平台逐字元)判為同一處;一存在一不存在者仍為 `false`;既存上層之識別取不到者依無法判定;決定寫入目標之判定,故給了而非布林即拋 `invalid opt.missingByPath: must be a boolean`.未給者之判定與取狀態之次數不變.`followLink`、`whenUnknown` 依 K3 寬鬆(非原始布林視為未給).Core 需 `opt.fs` 之 `statSync`、`lstatSync` 與 `opt.path.resolve`,缺者同步拋出固定訊息(R-FS-DEPS-01);對外固定內建 `fs`、`path`.內部 `isSameFileFollow`(字串相同先判、`strict` 照拋)、`isSameFilePath`(不跟進、`strict`)之語意不變(修前修後對拍 2394 組 0 差異,見 state);`followLink` 預設 `true` 與 `fsIsFile`／`fsIsFolder` 之 `followLink`(預設 `false`)不同,依用途(寫入會跟進連結)而定,JSDoc 註明.
- **適用範圍(判準)**: 讀 A 寫 B 之 fs 函數(資料夾複製與同步之各寫檔站點與依列舉之刪除、單一檔複製、合併).刻意不套: `fsRenameFile`／`fsRenameFolder` 系(新路徑須不存在)、`fsDownloadFile`／`fsDownloadFileVerify` 系(來源為網路)、`fsEnsureBinsCore` 之分割檔串接(輸出以排他建立)、`fsWriteText` 系(寫給定內容);來源與目標巢狀重疊由 R-FS-OVERLAP-01 事前拒收.
- **單一擁有者**: `src/_fsLink.mjs`(`sameOfStats` 為兩狀態之判定、`sameFileOf` 為兩路徑之判定——內部 `isSameFile`、`isSameFilePath`、`isSameFileFollow`、對外 `fsIsSameFileCore`(`src/fsIsSameFileCore.mjs` 之 `sameFileWith`)與 `isPathInside` 之 `opt.real` 身分判定皆經之;`fileId`、`detachHardLink`、`chkCopyTree`);刪除側 `src/fsSyncFolderCore.mjs` 之 `keptOfSource`;合併之切片彼此比對為 `src/fsMergeFilesCore.mjs` 之 `chkParts`(R-FS-MERGE-CHK-01,識別取 `fileId`).
- **盤點指令**(Grep,範圍 `src/`): `detachHardLink|keptOfSource|fileId|isSameFile|copyFileSync\(|createWriteStream\(`;每一以讀 A 寫 B 之寫檔站點之前須有本條判定,資料夾依列舉之刪除之前須經 `keptOfSource`.
- **站點全集**(2026-11-29): `fsCopyFolderCore` 同步與非同步之寫檔與事前走訪、`fsSyncFolderCore` 差異同步之寫檔與刪除、整份複製分支(經 `fsCopyFolderCore`)、`fsCopyFileCore`(同步、非同步)、`fsMergeFilesCore`、各包裝(經 Core)已套;`fsCleanFolderCore` 刻意不套(無來源).
- **測試**: `test/fsIsSameFile.test.mjs`(對外函數之行為表逐列,含 junction、8.3、UNC 管理分享、硬連結、`\\?\`、具名管道之 Windows 實況;檔案符號連結無權限時略過)、`test/fsIsSameFileMissing.test.mjs`(`opt.missingByPath`)、`test/fsSameFile.test.mjs`(資料夾)、`test/fsSameFileSingle.test.mjs`(單一檔複製與合併;實體 fs 用帶寫入上限之 `test/tools/capFs.mjs`)、記憶體 fs `test/tools/memPathFs.mjs`.指令: `npx mocha --no-parallel test/fsSameFile.test.mjs test/fsSameFileSingle.test.mjs test/fsHardLink.test.mjs --timeout 180000`.改此邏輯時,輸出即輸入之情境只用記憶體 fs 或帶上限之 fs 實跑.
- **行為改變**: 見破壞性變更紀錄第 89 項.

## R-FS-MERGE-CHK-01 合併切片: 全部切片核對通過才建立輸出

- **原缺陷**(2026-12-24 實測): `fsMergeFiles` 併入一片即刪除該片,而逐片於輪到時才判定是否存在;中間一片不存在即 reject,此時前面之切片已刪除、輸出只有前段,以同一批路徑重試則因第一片已不在而失敗,且輸出再被清空,內容完全遺失.
- **規則**:
  1. **先核對全部切片**: 路徑有效性、受保護路徑、相依、輸出之名稱(R-FS-WINNAME-01)與資料流(規則 7)之後,建立上層資料夾、開啟(截空)輸出與刪除任何切片之前,依下列次序核對,每一道皆走完全部切片才進下一道:①全部切片之種類(規則 2);②任一切片與輸出為同一檔(R-FS-SAMEFILE-01 規則 7);③切片彼此重複(規則 3)與能否開啟(規則 6).不合者只報第一個,此時不建立資料夾、不開啟輸出(既有輸出之內容不變)、不刪除任何切片,補齊(或放開)後可以同一批路徑重試.
  2. **須為既存檔案**(`fsIsFileCore`: 一般檔案,連結與資料夾不算): 不符者 reject 訊息 `invalid fpsIn[i]: must be an existing file` 之 `Error`,代碼依種類(不存在 `'ENOENT'`、資料夾 `'EISDIR'`、連結與特殊項目 `'EINVAL'`);讀不到狀態者不當成不存在,於同一句後附 ` (code X)` 並帶該代碼(沒有錯誤碼者為不帶代碼之固定句).
  3. **彼此不為同一檔**: 路徑字串相同,或跟進連結後 `dev` 與非 0 之 `ino` 相同(只差大小寫之寫法、經目錄連結、硬連結)者 reject `invalid fpsIn[i]: must not repeat another item`(`'EINVAL'`;`i` 為後出現者): 併入一片即刪除該片,重複者輪到時已不存在.任一者取不到 `ino` 時,Windows 語意下只差大小寫者亦視為同一檔(無從分辨,不放行).
  4. **每片只取一次識別**,以 `Set`、`Map` 比對,不兩兩比對(切片可達數萬).
  5. **核對後仍可能失敗**: 切片於核對後才被他方刪除、占用,能開啟而內容讀不到(他程式以範圍鎖鎖住其中一段,規則 6 只核對能否開啟),或寫入出錯者中止,已併入之切片不還原;JSDoc 載明.
  6. **能開啟讀取**(2026-12-24): 存在而不能開啟者(被他程式獨占、無讀取權限)原於輪到時才失敗,同樣留下半途之結果.每片於規則 2、3 之後以 `openSync(fp, 'r')` 開啟、隨即 `closeSync`(不讀內容),任一步拋錯即 reject,訊息沿規則 2 之句型而後附系統錯誤碼: `invalid fpsIn[i]: must be an existing file (code EBUSY)`,且為帶該 `code` 之 `Error`;無系統錯誤碼(`fsErrCode` 回 `null`,如自製 `opt.fs` 拋出者)則不附,為說明字串.
  7. **輸出不得為某檔之資料流**(2026-12-24): Windows 語意之路徑最末段(磁碟代號不計)含冒號者(如 `a.txt:s`、`C:\w\a::$DATA`)指某檔之資料流,隨該檔一併刪除;輸出為切片之資料流時,併入後刪除該片即連同輸出一併消失而仍回成功.於相依檢查之後、任何狀態查詢之前 reject `invalid fpOut: must be a file path`(2026-12-30 起由 R-FS-WINNAME-01 規則 8 一併判定,原訊息為 `must be a file or not exist`),不分該檔是否為切片.不受影響者: 本機具名管道(名稱可含冒號)、以裝置寫法表示之磁碟檔案(`\\.\C:\…`、`\\?\C:\…`)、磁碟相對路徑(`C:x`)、其他平台(冒號為合法之檔名字元).
- **單一擁有者**: `src/fsMergeFilesCore.mjs` 之 `chkPartKind`(種類;輪到該片時再核對一次)與 `chkParts`(重複與能否開啟);比較鍵 `src/_fsParentDir.mjs` 之 `fsPathKey`(Windows 語意者經 `winNameKey`,R-NAME-FOLD-01 規則 3);資料流之判定同檔之 `isStreamPath`(平台依 `opt.path` 之 `sep`,未給者依執行平台,同 R-FS-PARENT-01).
- **盤點指令**: Grep `src/` 之 `chkPartKind\(|chkParts\(|fsPathKey\(|isStreamPath\(`: `chkPartKind` 宣告 1、呼叫 2,`chkParts` 宣告與呼叫各 1(皆 `fsMergeFilesCore`),`fsPathKey`、`isStreamPath` 各為宣告 1(`_fsParentDir`)、呼叫 1(`fsMergeFilesCore`).讀 A 寫 B 而隨即刪除 A 之函數只有本族(`fsSyncFolder` 刪的是目標之多出項目,適用 R-FS-SAMEFILE-01 規則 3).
- **測試**: `test/fsSameFileSingle.test.mjs`〈先核對全部切片〉(`fsMergeFiles` 與其 Core: 中間切片不存在、為資料夾、為目錄連結、為懸空連結;既有輸出不變、上層未建立、切片俱在、補齊後重試成功;重複切片之同一字串、相對路徑、`.` 段、目錄連結、硬連結、只差大小寫,與取不到或每次不同之 `ino`)、`test/fsMergeFiles.test.mjs`(取狀態拋錯、核對後才被刪除者;規則 6: 各索引 × 各錯誤碼、無錯誤碼、關閉失敗、Windows 之真實占用與放開後重試、核對後才占用者中途失敗;規則 7: 各種資料流寫法零 fs 呼叫拒收,磁碟相對、裝置寫法、具名管道、其他平台照常)、`test/fsDepsFailClosed.test.mjs`、`test/fsDiagOut.test.mjs`.指令: `npx mocha --no-parallel test/fsMergeFiles.test.mjs test/fsMergeFilesStream.test.mjs test/fsSameFileSingle.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄(2026-12-24 之 `fsMergeFiles` 項;核對次序與拒絕值之形狀見〈第 171 項起〉).

## R-FS-SYNC-ATOMIC-01 資料夾同步之每一檔先寫暫存檔再改名就位,失敗者目標之前次內容不變

- **依據**: 原以串流直接覆寫目標檔: 來源被他程式獨占、讀到一半失敗或於途中消失者,目標已被截斷,前次內容遺失(使用端回報;晚於 1.9.128).
- **規則**:
  1. **寫入**: 整份複製與差異同步兩分支之每一檔,先以串流寫至與目標同資料夾之暫存檔(排他建立),讀寫兩端皆關閉後才改名取代目標.任一步失敗者,目標之前次內容逐位元組不變(原不存在者仍不存在),本次建立之暫存檔清除,reject 帶 `code`.就位前核對目標仍為不存在或一般檔案、暫存檔仍為本次所建.
  2. **目標被占用**(`EPERM`、`EBUSY`、`EACCES`): 改名共試 4 次,第 n 次重試前等 50*n 毫秒,次數與間隔同原子寫檔,而等待不阻塞事件迴圈(同步阻塞者,同一行程內正在讀取目標檔者無從於期間關檔,重試必然失敗);仍失敗即 reject,**不改為直接覆寫**.其他錯誤碼不重試.已完成之刪除與寫入不復原.
  3. **目標一律成為新檔**: 識別碼、建立時間、權限、擁有者與 ACL 依新檔.目標為硬連結者,其他名稱之內容與屬性不變.連結數大於 1 且唯讀者,Windows 不能以改名取代,先把該名稱移開再就位,失敗則移回;連結數為 1 之唯讀目標於 Windows 為 reject 而內容不變(原亦如此).
  4. **暫存名**: 目標名後接 `.<pid>-<時間>-<亂數>.tmp`,且來源同層沒有同名之項目(至多換名 5 次).被強制終止而留下之暫存檔因此恆為來源所無,由下一次差異同步當成目標多出之項目移除;整份複製不移除多出之項目,故不清除.
  5. **`opt.keepNames`**(字串陣列,預設 `[]`): 差異同步時,目標**第 1 層**中名稱在清單內而來源沒有同名者不刪除,亦不取其狀態、不列舉其內;來源有同名者照常同步.名稱之比對於 Windows 不分大小寫,其他逐字元.決定刪除之範圍,故以 `rd.strictArr` 讀取,給了而非陣列或任一元素不是單一段名稱即以說明字串 reject,先於任何刪除與寫入(整份複製時亦檢查);檢測當下取快照.
- **單一擁有者**: `src/_fsCopyAtomic.mjs`(`copyAtomic`),就位經 `src/_fsSafe.mjs` 之 `commitTmpAsync`、`commitReplace`(後者只用於連結數大於 1 且唯讀之目標,其重試為同步等待);由模組內之 Symbol `ATOMIC_KEY` 令 `fsCopyFileCore`、`fsCopyFolderCore`(限非同步)改走此途.此鍵不是公開選項,`fsCopyFile`、`fsCopyFolder` 本身之寫法不變.略過保留之名稱經 `SKIP_KEY`.
- **盤點指令**: `Grep "ATOMIC_KEY|copyAtomic\(|SKIP_KEY" src`: `copyAtomic` 呼叫 2 處(`fsCopyFileCore`、`fsCopyFolderCore`);`fsSyncFolderCore` 內不得有直接寫入目標檔之呼叫.
- **必要相依**: `fsSyncFolderCore` 之 `opt.fs` 增 `renameSync`(R-FS-DEPS-01),缺者於任何刪除與寫入之前 reject.
- **測試**: `test/fsSyncFolderAtomic.test.mjs`(失敗步驟開檔、讀取中途、寫入、關檔、改名 × `EBUSY`、`EPERM`、`ENOENT`、`ENOSPC` × 兩分支;占用 2 次後成功;同一行程內之讀取者於等待期間關檔而成功;複製期間目標換成資料夾、連結、特殊項目;Windows 真實占用;硬連結與唯讀;殘留與撞名;`keepNames` 之有效、無效與快照)、`test/fsHardLink.test.mjs`、`test/fsSyncFolderPath.test.mjs`.
- **已知限制**: ①目標被他程式長時間開著者,Windows 上每次皆失敗(原可直接覆寫者,改為 reject);②每檔多一次建立與改名,大量小檔時較慢;③同步進行中需要之磁碟空間多一個最大檔案之大小.
- **變更紀錄**: 2026-12-28 新建(破壞性變更第 194 項).

## R-FS-HARDLINK-01 覆寫目標內之硬連結檔先移除再寫

- **規則**(資料夾複製;資料夾同步自 2026-12-28 起改經 R-FS-SYNC-ATOMIC-01 之暫存檔就位,不先移除,結果同規則 1 之「其他硬連結不變、目標成為新檔」): 資料夾複製覆寫目標檔之前,目標為非資料夾、非連結、`nlink > 1` 且與來源非同一檔者(同一檔依 R-FS-SAMEFILE-01 不寫入: 移除可能即移除來源本身):
  1. 先 `unlinkSync` 該目標路徑再寫入,其他硬連結之內容與屬性不變;目標檔成為新檔(識別碼、建立時間、權限、擁有者、ACL 為新檔者;唯讀者亦取代).
  2. 硬連結目標只有「移除後寫入」與「不寫入」兩種結局: 此時來源已非檔案(事前走訪後被換成連結或資料夾)、缺 `unlinkSync`、移除失敗者皆回報錯誤而不寫入(交由其後之寫入回報會先改到其他硬連結);來源為連結者用來源含連結之訊息(`'EINVAL'`),為資料夾者 `'EISDIR'`.目標為資料夾或指向資料夾之連結者,寫入必失敗,於寫入前以 `'EISDIR'` 之 `Error` 回報(不分模式,沒有切換之選項).
  3. `fsCopyFolderCore` 之 `unlinkSync` 只在須覆寫硬連結檔時需要,事前走訪發現而缺少者於任何寫入前回相依訊息(R-FS-DEPS-01),複製期間才出現者於該次寫入前回報.
  4. `nlink` 為 1 且與來源非同一檔者照舊就地覆寫(只限資料夾複製).
- **單一擁有者**: `src/_fsLink.mjs` 之 `detachHardLink`(事前偵測在 `chkCopyTree`).
- **站點全集**: `fsCopyFolderCore` 同步與非同步之寫檔已套;`fsSyncFolderCore` 之兩分支改依 R-FS-SYNC-ATOMIC-01(其來源與目標之種類核對仍為 `_fsLink` 之 `copyTarOf`);`fsCopyFile` 系與 `fsDownloadFile` 系之暫存檔於 ws725(2026-11-29)已套,其他單一路徑寫入函數之盤點見 `rulebook_fsentry.md`〈R-FS-HARDLINK-01 之單一路徑寫入〉.
- **測試**: `test/fsHardLink.test.mjs`(實體檔案系統之硬連結與記憶體 fs).指令: `npx mocha --no-parallel test/fsHardLink.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄第 89 項.

## R-FS-PARENT-01 寫入類 Core 之上層資料夾依平台推導;純字串推導保留 UNC 並一致處理尾端分隔

- **規則**:
  1. fs 寫入類 Core(`fsWriteTextCore`、`fsAppendLineCore`、`fsWriteTextAtomicCore`、`fsCreateFileCore`、`fsRenameFileCore`、`fsRenameFolderCore`、`fsDownloadFileCore`、`fsMergeFilesCore`)推導要建立之上層資料夾,**只經 `src/_fsParentDir.mjs`**,不得用 `getPathParent`(不分平台之字串推導).語意同 Node 之 `path.posix.dirname`／`path.win32.dirname`(Core 不匯入 `path`,R-FS-DEPS-01;自行實作並以隨機路徑與 Node 逐一對拍).
  2. 選配 `opt.path.dirname` 有函數者以之推導(平台依其 `sep`;`sep` 未提供或不是字串者依 `process.platform`,2027-01-02 wl2135b,晚於 1.9.137: 原視為非 Windows,使 Windows 上之比較鍵分大小寫、名稱限制不檢查);未給、無 `dirname`、讀取拋錯者依 `process.platform`(K3);注入之 `dirname` 拋錯依各函數之失敗通道回報.
  3. 沒有要建立之資料夾時回 `''`: 上層為本進程工作目錄;Windows 之 UNC 共用根目錄(含 `\\?\C:\`、`\\?\UNC\server\share\`);Windows 之磁碟根(`C:\`、`C:/`,及目前磁碟之根 `\`、`/`;必然已存在,對磁碟根呼叫 `mkdirSync` 回 `EPERM`).Windows 下末段以冒號結尾之路徑沿純字串推導(照 `dirname` 推導會先建出上層,原子寫入且留下 0 位元組之檔).
  4. 純字串函數 `getClearPathName`／`getPathParent`／`getFileName`(公開,前後端皆用,與執行平台無關,`'/'` 與 `'\'` 皆視為分隔字元): UNC(以兩個反斜線起首)保留前置雙反斜線,只有 server 或 server 與 share(`\\?\UNC\` 含其後兩段)者為根並以反斜線結尾;尾端分隔字元(含混用)全部去除,`'/'`、`'\'`、`'C:\'`、`'C:/'` 為根;`getFileName` 對 UNC 之根回最末段、其餘根回根本身.以 `'//'` 起首者仍視為一般路徑收合;以冒號結尾之判定不變.
- **適用範圍(判準)**: 為寫入、更名、下載、合併而推導上層資料夾並建立之 fs 函數.
- **盤點指令**(Grep,範圍 `src/`): `getPathParent|fsParentDir`——`fs*Core.mjs` 內只得 `fsParentDir`.
- **站點全集**(2026-11-29;2026-12-24 增 `fsAppendLineCore`): 上列 8 個 Core 已套;第 741 項之 4 個 `fs*SafeCore` 亦只經 `fsParentDir`(未列入 `test/fsParentDir.test.mjs` 之記憶體 fs 平台語意案,見 R-FS-SAFE-01 已知限制⑥);`getPathParent` 之使用者只剩其自身、index 匯出與 `_fsParentDir`(冒號結尾之沿用);`fsMergeFilesCore` 之 `fnOut` 預設仍為 `getFileName`、`fsTask` 事件之檔名亦同,屬檔名標籤、不作檔案操作,刻意不套.
- **測試**: `test/fsParentDir.test.mjs`(上列 8 個 Core 與 `fsWriteBufferAtomicCore` 以記憶體 fs 驗 posix 與 win32 語意,含 UNC;不連網路分享;磁碟根案之記憶體 fs 另含工作目錄所在之磁碟根——`'/f'`、`'\f'` 依執行行程之工作目錄解析,第 742 項〔使用端,Gitea #246〕: 工作目錄不在 C、D 槽時原 7 案紅,以 `subst` 之他槽為工作目錄重現與驗證;`fsMergeFilesCore` 之輸出以 `\` 結尾者〔posix 名稱 `a:\`、`\` 等〕自 ws765d 起依 R-FS-PROTECTED-01 拒收零操作,以 `tailSepMsg` 標示)、`test/getClearPathName.test.mjs`、`test/getPathParent.test.mjs`、`test/getFileName.test.mjs`.指令: `npx mocha --no-parallel test/fsParentDir.test.mjs test/getClearPathName.test.mjs test/getPathParent.test.mjs test/getFileName.test.mjs --timeout 180000`.
- **改此邏輯時**: 另跑新舊對拍(寫入類 7 個 Core、同步與複製;實體 fs 與記憶體 fs 之隨機路徑與隨機樹;不含連結、硬連結、UNC、posix 反斜線與冒號結尾檔名之輸入須與前版完全相同),並先以「少刪一項、多寫一夾、上層多建一夾」三種變體確認對拍工具抓得到.
- **行為改變**: 見破壞性變更紀錄第 89 項.
