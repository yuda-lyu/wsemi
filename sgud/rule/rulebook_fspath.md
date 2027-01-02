# 規則帳本(fs 路徑參數之無效處置)

本檔收 fs 系函數之路徑參數無效時之處置規則(2026-11-02,ws265,主控任務 20261102014123,排程第 265 項,來源第 216 項①).索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-FS-INVALID-PATH-01 fs 系函數之路徑參數無效(非字串、空字串、含 NUL 字元)須依各函數之失敗通道回報,訊息不帶輸入值,與「不存在」分開,且不得動到任何檔案

- **依據**: 輸入規格(主控之跨套件規格〈輸入參數之檢測機制〉)§5.3 C12(`fs*`「無效路徑回 `{ error }`,不帶值;『無效』與『不存在』分開」,原列缺陷)、跨類別原則 P4(無效、不存在、空,三者分開)、V19 訊息格式;專案原則 14(自有套件不做舊版相容,破壞性變更由下游連帶修正).
- **原缺陷(2026-11-02 以子行程沙箱探測全部 `src/fs*.mjs`,484 筆,腳本 `tmp/ws265/probe-fs.mjs`,已隨結案清除)**:
  - `fsDeleteFile`、`fsDeleteFolder`、`fsDeleteFileSafe`、`fsDeleteFolderSafe`(及其 Core)對 null、undefined、`''`、數字、物件、含 NUL 字串等全部回**成功**(`{ success: 'file does not exist: null' }`、Promise resolve 同字串),且回顯輸入值.
  - `fsCopyFolder(src, '')` 回 `{ success: 'done: ' }` 並把 `src` 內容複製進**工作目錄**;`fsSyncFolder(src, '')` resolve `true` 並複製進工作目錄(`''` 被當成 cwd).
  - `fsReadText(0)` 回 `{ success: '' }`(數字 0 於 `fs.readFileSync` 為檔案描述子,讀到 stdin);`fsWriteText(0, …)`、`fsCreateFile(0, …)` 等寫入走到描述子 0 而 `EBADF`.
  - 其餘結果物件函數雖回 `{ error }`,但訊息為 Node 內部訊息(`The "path" argument must be of type string … Received null`、`Received 'a\x00b'`),**回顯輸入值**且無法與「不存在」之錯誤分辨.
  - 回傳 Promise 之函數(hash 系、列舉系、同步、合併)拒絕值為 `fd[null] is not a folder` 一類,把無效與不是資料夾混為一談且回顯值;`fsGetFileXxHash`、`fsBuildReadStreamText` 之 `fp is not a file` 不回顯但亦不分辨.
  - `fsWatchFolder`、`fsWatchFile`、`fsTask`、`fsTaskCp` 對無效路徑不報錯而回傳監看物件(永遠輪詢一個不存在之路徑);`fsTask` 仍建立 `./_tkfs`、`fsTaskCp` 以 `String(null)` 組出 `null/fpHash.json`.
  - `fsMergeFiles` 之 `fpsIn` 含無效項時,逐片處理到該項才發現,前面之切片已被合併並**刪除**.
- **規則**:
  1. **「無效」之定義(單一擁有者 `src/_chkFsPath.mjs`)**: 非字串(null、undefined、數字〔含 0〕、布林、物件、陣列、函數、symbol、`Buffer`、`URL`、`String` 包裝物件)、空字串、含 NUL(`\0`)字元之字串.**純空白字串、`.`、`..`、非 ASCII、超長字串不是無效**(POSIX 之合法檔名,屬「有效但可能不存在」,走原有之存在判定).Windows 上其他程式無法開啟或刪除之名稱(以點或空白結尾、不帶副檔名之保留裝置名)只由建立類函數於相依檢查之後另行拒收,見 `rulebook_fsstate.md` R-FS-WINNAME-01.
  2. **訊息(不帶輸入值,V19)**: `invalid <參數名>: must be a non-empty string`;含 NUL 者 `invalid <參數名>: must not contain a NUL character`;`fsMergeFiles` 之 `fpsIn` 元素帶索引 `invalid fpsIn[<i>]: …`.參數名為該函數之 JSDoc 參數名(`pah`、`fp`、`fd`、`fpSrc`、`fpTar`、`pahOld`、`pahNew`、`fdSrc`、`fdTar`、`fpOut`).
  3. **依失敗通道回報**(站點全集見下;單一出處 `test/tools/fsPathSites.mjs`):
     - `bool`(判斷類 `fsIsFile`、`fsIsFolder`、`fsExists` 及其 Core): 回 `false`,不拋錯(C2 判斷類回布林;「不是檔案」之判斷對無效路徑為真,不在本規則改動內,只以測試釘住).**2026-11-17(ws492c,W-18)起判斷類 Core 實際呼叫 `chkFsPath`**(原僅靠 `statSync` 拋錯偶然回 `false`,`Buffer`、`Uint8Array`、`URL` 路徑為 Node 所收而回 `true`),非字串一律 `false`;注入相依缺漏之處置見 `rulebook_fsdeps.md` R-FS-DEPS-01(同步拋錯,不回 `false`).
     - `env`(同步結果物件): 回 `{ error: <說明字串> }`(字串,非 Error 物件;R-FS-RESULT-01 規則 1 允許).
     - `rej`(回傳 Promise): reject 該說明字串(R-FS-REJECT-01 規則 1);不同步拋出.(2026-11-30 ws765b 起 `fsDeleteFileSafe`、`fsDeleteFolderSafe` 改屬 `env`,`onTrace` 之 `done` 為 `{ ok: false, reason: 'prepare' }`.)
     - `thr`(同步回陣列者與建構／監看類): 同步拋 `Error`(message 為該說明字串).`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsTreeFolder`(R-FS-REJECT-01 規則 9 之同步拋出);`fsBuildReadStreamText`;`fsWatchFolder`、`fsWatchFile`、`fsTask`、`fsTaskCp`(輸入規格 C20 建構子與工廠:建構參數無效拋錯,不回傳一個永遠輪詢不存在路徑之物件).
     - `null`(回傳值類,2026-12-08 ws920b 起): 回 `null`,不拋錯;`fsRealPath`、`fsRealPathCore`(R-FS-REALPATH-01;無效路徑先於相依檢查).
     - `own`(既有專屬訊息,僅補 NUL): `fsDownloadFile(Core)` 之 `fpOut is not an effective string`、`fsDownloadFileVerify(Core)` 之 `fpOut is not an effective file path`(Error 物件,R-DL-VERIFY-01)、`fsGetBinManifestEntry` 之 `fp is not an effective string`(字串,`Error: …` 前綴),三者原已不回顯、且與網路失敗分開,訊息不改,含 NUL 之路徑改為同樣拒收(原走到連線並於訊息回顯).
  4. **無效於任何副作用之前回報**: 不建立資料夾或檔案、不刪除、不複製、不開 watcher、不建立 `_tkfs`.`fsMergeFiles` 於開檔與刪除任何切片之前檢查 `fpOut` 與 `fpsIn` 全部元素.
  5. **「無效」與「不存在」分開**: 有效但不存在之路徑之行為與訊息不變(`file does not exist: <路徑>` 成功、`fp[<路徑>] is not a file` 等);測試以對照路徑(`nope.txt`、`nopedir`)證其訊息不以 `invalid ` 起頭.
  6. **檢查置於各 Core 之入口(或其唯一之分派入口),公開函數委派 Core 即同步**: `fsCopyFileCore`、`fsCopyFolderCore` 於 `useSync` 分派前檢查(`useSync: false` 時以 Promise resolve 結果物件,不 reject,同其既有契約).
- **刻意不套(不屬路徑必要參數)**: `fsEvem` 之 `opt.fd`、`fsSrlog` 之 `opt.fdSys`／`opt.fdLog`、`fsTask` 之 `opt.fdStorage` 為有預設值之 opt 類選項,非預期之輸入改用預設(R-OPT-VAL-01;**2026-11-17 起 `opt.fd`、`opt.fdLog`、`opt.fdStorage` 之「非預期」比照 `chkFsPath` 含 NUL 與包裝 String,見 `rulebook_fsdeps.md` R-FS-OPT-PATH-01**);`fsEnsureBins(Core)` 之路徑為清單內相對路徑,另由 `E_MANIFEST` 檢核(R-BIN-ENSURE-01).`fsGetAbsPath`(2027-01-01 增)為純路徑字串轉換,不存取檔案系統之項目,沒有失敗通道: 非字串、空字串、只有空白者原樣回傳,含 NUL 者照轉而由其後之檔案操作回報(R-FS-ABSPATH-01).
- **站點全集**: 73 站點(公開函數與 Core 各一)、84 站點×參數位置: `bool` 6、`env` 26、`rej` 25、`thr` 11、`own` 5;`fsWriteTextAtomic(Core)` 之 `fp` 原已回 `invalid fp: …`,本規則補 NUL.完整性由 `test/fsInvalidPath.test.mjs`〈site list〉釘住(新增 `src/fs*.mjs` 未列入站點表或排除名單即紅).第 741 項(2026-11-29)增 `fsCopyFileSafe`、`fsCopyFolderSafe`、`fsRenameFileSafe`、`fsRenameFolderSafe`(公開與 Core,`env`,各 2 個路徑參數;登記於 `test/tools/fsPathSites.mjs`,R-FS-SAFE-01). **2026-12-23(ws1526)重跑**: `test/tools/fsPathSites.mjs` 之 `sites` 為 91 筆(`bool` 8、`null` 2、`env` 42、`rej` 21、`thr` 13、`own` 5),含新增之 `fsReadJsonCore`、`fsWriteJsonCore`;其餘差距為歷次新增函數時未回寫本列. **2026-12-24** 增 `fsAppendLine`、`fsAppendLineCore`(`env`,`fp`): 93 筆(`env` 44,其餘同上),114 個站點×參數位置.
- **測試**: `test/fsInvalidPath.test.mjs`(子行程執行器 `test/tools/fsInvalidPathRunner.mjs` 於夾具資料夾內對 84 站點×參數位置各餵 11 種無效值〔null、undefined、`''`、0、123、true、`{}`、`[]`、函數、含 NUL 字串、symbol〕與 1 個有效但不存在之對照路徑,共 1004 次呼叫,逐一斷言回傳形態、訊息、夾具無任何增刪).
- **已知限制**: ①`Buffer`、`URL` 物件雖為 Node `fs` 所收,依輸入規格(路徑為字串)視為無效(判斷類於 2026-11-17 ws492c 起實際執行,見上規則 3);②純空白路徑於 Windows 之行為隨系統(結尾空白被去除),歸「有效但可能不存在」,不另判;③`fsDownloadFileVerify` 之 `fpOut` 因先經 `unwrap`,`new String('x')` 解包後視為有效(其既載行為,R-DL-VERIFY-01);④`fsTaskCp` 先前遇無效路徑會靜默繼續,現同步拋出,呼叫端須自行確保路徑有值;⑤(**已於 2026-11-17 ws492c 更改**)原: `fsEvem` 之 `opt.fd` 為含 NUL 字元之字串時,`fsEvem` 自身之 `isestr` 判為有效而交給 `fsWatchFolder`,後者同步拋 `Error`,不改用預設值.現: 依主控裁示(W-12 A、K3)含 NUL 者視為非預期而改用預設 `./_evps`,不拋錯(見 `rulebook_fsdeps.md` R-FS-OPT-PATH-01).
- **變更紀錄**: 2026-11-02(ws265)新增本規則;破壞性變更第 49 項.2026-12-08(ws920b)增 `null` 通道與 `fsRealPath`、`fsRealPathCore`(各 1 個路徑參數 `p`,登記於 `test/tools/fsPathSites.mjs`).

## R-FS-REALPATH-01 `fsRealPath(p)`／`fsRealPathCore(p, { fs, path })` 取路徑之實際位置(含尚未存在者),懸空連結依其目標續解

- **依據**: 排程第 920 項 b 輪(ws920b,2026-12-08);使用端自寫之「實際位置」函數兩種(一種懸空連結當不存在、一種當存在而其後拋錯),收錄為單一實作;資料夾複製與同步之重疊判定(R-FS-OVERLAP-01)原有之 `realLocation` 抽為共用(`src/_fsRealLocation.mjs`),`_fsOverlap` 行為不變.
- **規則**(依序):
  1. `p` 無效(`chkFsPath`: 非字串、空字串、含 NUL)回 `null`,先於相依檢查;Windows 具名管道(`_fsLink.mjs` 之 `rePipe`: 本機 `\\.\pipe\`、`\\?\pipe\` 起首,2026-12-08 ws1208 起含遠端 `\\伺服器\pipe\…` 等,R-FS-ENTRY-01 規則 3;含解析後之路徑與續解之目標,故分享名恰為 `pipe` 之 `\\?\UNC\srv\pipe` 亦屬之)回 `null`,不取狀態.
  2. Core 之相依(`opt.fs`: `realpathSync`、`lstatSync`、`readlinkSync`;`opt.path`: `resolve`、`dirname`、`basename`、`join`)缺漏同步拋 `chkFsDeps` 之固定訊息(R-FS-DEPS-01);對外函數固定內建 `fs`、`path`.
  3. 以 `path.resolve` 正規化(相對以呼叫當下之工作目錄;`.`、`..` 依字面,為 Windows 於解析連結之前即消去 `..` 之次序;posix 而含 `..` 者改依規則 7);`\\?\X:\…` 前綴去除(`realpathSync.native` 對 `\\?\C:\` 拋 `EISDIR`;`path.resolve('\\?\C:\')` 回 `'\\?\C:'`,去除後補為 `'C:\'`);`\\?\UNC\伺服器\分享…`(分隔字元 `/`、`\` 皆認,`UNC` 不分大小寫)**於解析之前**改寫為 `\\伺服器\分享…`(懸空連結之目標同),使 `..` 止於分享根——`path.win32.resolve` 視 `\\?\UNC` 為根,事後再去前綴已來不及(2026-12-08 ws920c).只在**伺服器與分享名皆非空、伺服器名非 `.`／`?`** 且 `opt.path` 為 Windows 語意(`path.resolve('//a/b')` 以 `\\` 起首)時改寫:只有伺服器名之 `\\srv` 會被解析為目前磁碟之本機路徑(`C:\srv`);伺服器名與分享名之間之連續分隔字元依 `path.resolve` 之正規化折疊(分享名非缺漏),照樣改寫.`\\?\Volume{…}\…` 與上述不改寫之形式交由底層.
  4. 自本身往上找第一個可解析者(`realpathSync.native`,無則 `realpathSync`);本身可解析回其結果;否則回「最近既存上層之實際位置 + 其餘段(依所給之寫法)」.ENOENT、ENOTDIR 視為不存在,其他錯誤回 `null`.
  5. **懸空連結**(第一個不可解析之段 `lstat` 為連結): 讀其目標(`readlinkSync`;相對目標以連結所在之實際資料夾為基準)接上其餘段後重新解析,至多 40 次(同 Linux 之 MAXSYMLINKS;讀取至多 40 個連結之目標),其後又遇懸空連結(循環或鏈過長)即回 `null`,不再讀第 41 個目標.理由: 寫入經懸空連結之路徑落在其目標處,以連結本身之位置判定「是否位於某資料夾內」會放行實際落在他處之寫入;同 GNU `realpath -m`.
  6. 回傳既存部分為實際位置(8.3 展開、junction 與符號連結解開、大小寫還原、UNC 管理分享維持 UNC),尾段依所給之寫法,不帶尾端分隔字元(根除外);任何拋錯(含注入之 fs、path 回傳不合)回 `null`,不拋錯.注入之回傳不合含: `realpathSync` 回非字串、空字串、含 NUL 或非絕對路徑(以兩個不同且層數多於 `s.length` 之基準解析結果相同判定,只用注入之 `path.resolve`、不改寫值;基準須夠深,否則 `..`、`../x` 自淺基準可消去至根而誤判為絕對,測試 列6 之 `..`、`../r/a`、`..\x` 案釘住;判定與 Node 之 `isAbsolute` 相同,`path.win32` 下無磁碟代號之根路徑 `\r\a`、`/r/a` 為絕對而照回);`readlinkSync` 回非字串、空字串或含 NUL;`dirname` 未往上(回傳非字串或不短於原值者視同已到根;實際之 `dirname` 只在根回原值,故對實際之 path 不變).Core 交給 `_fsRealLocation` 之 path 以此包裝 `dirname`(防注入之 path 使往上之迴圈不止),`_fsRealLocation` 本身不改,`_fsOverlap` 逐位不變.
  7. **posix 之 `..` 依作業系統之次序**(2026-12-29,晚於 1.9.129): `opt.path.sep` 恰為 `'/'` 而 `p` 或懸空連結之目標含 `..` 之段者,不先消去,由左而右逐段解析(`walkReal`):連結之後之 `..` 為其所指處之上層;不存在之段照寫法接上,其後之 `..` 退回一段(同 GNU `realpath -m`);懸空連結之續解次數與判準同規則 5.`path.sep` 未提供之注入者依字面消去.不含 `..` 之路徑走原流程,結果與取用次數不變.
  8. `null` 同時代表「不存在」與「沒有權限等讀不到」,由回傳值分不出;要分辨者用 `fsGetEntryKind`(JSDoc 已載明).
- **已知限制**: ①(2026-12-29 依規則 7 修正;原 posix 上「連結之後接 `..`」者依字面消去)`src/_fsOverlap.mjs` 之 `realLocation` 仍先經 `path.resolve`,故複製、同步之重疊判定於 posix 遇此種寫法者仍依字面;②硬連結無從由路徑辨識(比對同一檔用 `fsIsSameFile`);③檢查與其後之使用之間他行程可改變檔案系統(非原子).(原④「`\\?\UNC\…` 之 `..` 可越過分享根」已於 2026-12-08 ws920c 依步驟 3 修正:`\\?\UNC\srv\A\..\B\x` 由 `\\srv\B\x` 改為 `\\srv\A\B\x`.)
- **刻意之選擇(列為待裁示)**: 懸空連結採「續解至目標」(選項 A);另一選項為「視同不存在而回連結本身之位置」(選項 B,使用端一種之現況)或「回 `null`」(選項 C).A 對「判定寫入落點」安全,B 會放行經懸空連結寫到他處者,C 使呼叫端無法區分無效與懸空.
- **站點**: `src/fsRealPath.mjs`、`src/fsRealPathCore.mjs`(單一實作 `realPathWith`)、`src/_fsRealLocation.mjs`(與 `_fsOverlap` 共用).
- **測試**: `test/fsRealPath.test.mjs`(虛擬 posix 檔案系統替身:既存、尾段不存在、相對與絕對之懸空連結、懸空鏈、循環 ELOOP、續解上限 40／41(讀目標至多 40 次)、其他錯誤與注入不合回 `null`(含 realpath 回空字串、相對、含 NUL,readlink 回空字串、含 NUL)、`path.win32` 替身驗 `\\?\` 去除與懸空連結之目標為具名管道;子行程限時之案驗 `realLocation` 各層皆不存在(含根)時結束、Core 於注入之 dirname 不往上時仍結束;實體檔案系統:junction、目標已刪除之 junction、互指之 junction、大小寫、8.3、`\\?\` 含磁碟根、UNC 管理分享、不存在之磁碟代號、具名管道);`test/fsInvalidPath.test.mjs`(`null` 通道);`test/fsDepsFailClosed.test.mjs`(`thr` 通道,39 個 `fs*Core`);`test/fsOverlap.test.mjs` 等(`_fsOverlap` 不變).

## R-FS-PKGROOT-01 `fsFindPkgRoot(name, opt)`: 由所在位置與工作目錄逐層往上找套件根資料夾(2027-01-03)

- **依據**: 使用者 2027-01-02 裁示收錄(R-SCOPE-01 判準 1: 8 個自有套件各寫一份,用於尋找自己所附之檔案).以固定層數往上數者,由打包後之檔案執行時會找錯;以模組解析者,套件設有 `exports` 或 `package.json` 損壞時拋錯.
- **單一實作**: `src/fsFindPkgRoot.mjs`.
- **規則**:
  1. 由 `opt.fdFrom`(資料夾、檔案路徑或 `file:` 網址)逐層往上,每層先看該資料夾本身,再看其 `node_modules/<name>`;皆以 `package.json` 所載之 `name` 為準,資料夾名稱不算.到根仍無者,改由工作目錄再找一次.
  2. `package.json` 不存在、讀不到、不是 JSON、不是物件、名稱不符者略過並續往上找,不拋錯.檔首之 BOM 略去.
  3. `name` 須為有效之套件名稱(可帶 `@scope/`),否則回 `null`: 不得以 `..` 等組出 `node_modules` 以外之路徑.
  4. `opt.fdFrom` 無效或為其他網址(打包後之 `http:`)者只由工作目錄找起.
  5. 只看檔案,不執行套件之程式、不檢查版本;同一套件有多份者取最先找到者.
- **測試**: `test/fsFindPkgRoot.test.mjs`.
- **已知限制**: 以別名安裝者(資料夾名與 `package.json` 之名稱不同)找不到;沒有 `node_modules` 資料夾之安裝方式(Plug'n'Play)不適用.
- **變更紀錄**: 2027-01-03 新訂並實作(晚於 1.9.138).
