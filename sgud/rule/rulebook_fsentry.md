# 規則帳本(fs 判定函數之項目種類、實際位置之第二道、任務紀錄之讀寫、共用之名稱與路徑判定)

本檔收排程第 725、728、731 項(ws725,2026-11-29;收尾輪 ws725b 同日依主控裁定補 `fsTask`、`fsEvem` 之讀寫回報與 `fsWriteText`、`fsMergeFiles` 之硬連結目標,與 ws725 同一次發布)之處置規則.索引見 `sgud/rule/rulebook.md`〈索引〉.依據: 專案原則 1(預設拒絕)、4(所有入口一致)、14(自有套件不做舊版相容),R-FS-DEPS-01,dspec〈wsemi收錄原則〉(判準 1 多套件共用)與〈診斷輸出與遮罩〉(固定詞彙、不帶輸入值).需求出處: 使用端回報(第 725 項;任務狀態位置被占用時各項照列成功、`__proto__` 鍵不儲存),第 728、731 項(使用端之同類判定與複審實測).

## R-FS-ENTRY-01 判定函數之項目種類: 存在＝有項目(不跟進連結),檔案＝一般檔案本身,資料夾＝實體資料夾本身

- **規則**:
  1. `fsExistsCore`: 以 `lstatSync` 判定;連結本身即為項目(懸空連結亦 `true`),其他特殊項目(FIFO、socket、裝置檔)亦 `true`.`lstatSync` 拋 `ENOENT`／`ENOTDIR` 為 `false`;拋其他錯誤者改以 `statSync` 判定(亦拋錯為 `false`).
  2. `fsIsFileCore`: `lstatSync` 之 `isFile()`;`fsIsFolderCore`: `lstatSync` 之 `isDirectory()` 且通過 R-FS-REALDIR-01 之第二道.連結、特殊項目皆非檔案亦非資料夾.`lstatSync` 拋 `ENOENT`／`ENOTDIR` 為 `false`;拋其他錯誤者 `statSync` 亦拋錯為 `false`,`statSync` 可取得者照拋 `lstatSync` 之錯誤(無法判定型別;同前版先 `statSync` 判存在、再 `lstatSync` 判型別之結果,前置檢查拋錯回報之契約 R-FS-REJECT-01 不變).
  3. Windows 具名管道路徑(`\\.\pipe\`、`\\?\pipe\`,分隔字元不拘、大小寫不分)不交給 fs(取狀態即連上管道並耗用一個連線,且回報為檔案),三者皆 `false`.單一擁有者 `src/_fsLink.mjs` 之 `rePipe`.
  4. 相依: 三個 Core 皆須 `statSync`、`lstatSync`(`fsExistsCore` 原只需 `statSync`);`realpathSync` 為 `fsIsFolderCore` 之選配(第二道).
  5. 刪除與建立類依同一判定: 路徑有項目而非資料夾(檔案)者,`fsDeleteFolder`、`fsCreateFolder`、`fsCleanFolder` 回 `'invalid fd: must be a folder or not exist'`,`fsDeleteFile` 回 `'invalid fp: must be a file or not exist'`(懸空連結原分別回「不存在」之成功而連結仍在、`operation failed (code EEXIST)` 類之錯誤).
- **站點全集**(2026-11-29;盤點指令: Grep `src/` 之 `fsExistsCore\(|fsIsFileCore\(|fsIsFolderCore\(`,共 50 處): 三個 Core 為單一實作,對外 `fsExists`／`fsIsFile`／`fsIsFolder` 與 fs 系各 Core(刪除、建立、清空、複製、同步、列舉、雜湊、合併、更名、寫入、下載)皆經之,不另判.`_execSpawnError`、`execCliCore`、`execJsCode`、`fsGetBinManifestEntry`、`fsDownloadFileVerifyCore`、`fsEnsureBinsCore`、`fsTask` 之 `statSync` 判定刻意不套(判斷可執行檔、清單檔、紀錄資料夾等跟進連結之用途,另有其規則).
- **測試**: `test/fsEntryKind.test.mjs`(實體 fs: 檔、資料夾、目錄連結、懸空連結、`.`／`..`／根／相對路徑、Windows 具名管道與連線計數;注入 fs: FIFO、socket、裝置檔、錯誤碼分支、管道路徑不呼叫 fs;刪除與建立類對懸空連結之回傳)、`test/fsDepsFailClosed.test.mjs`(相依訊息).指令: `npx mocha --no-parallel test/fsEntryKind.test.mjs test/fsDepsFailClosed.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄第 90 項.

## R-FS-REALDIR-01 lstat 為資料夾而實際位於他處者視同連結(第二道)

- **規則**:
  1. **判定**(`src/_fsLink.mjs` 之 `isRedirectDir`): `lstatSync` 為資料夾之項目,以 `realpathSync.native`(無 native 者 `realpathSync`)取其實際路徑;實際路徑為 Windows 形式(磁碟代號或 UNC 起首)者,以 Windows 之 `dirname` 比較「其實際位置之上層」與「其上層之實際位置」(**兩側去尾端分隔字元後比較**: `realpathSync.native` 對 UNC 分享根回 `\\srv\share`、`dirname` 回 `\\srv\share\`,逐字比較會把分享根下一層之實體資料夾誤判為連結;ws745,排程第 745 項),不等即視為連結.用途: Windows 之掛載點型目錄連結(junction 指向磁碟區 GUID 路徑者,不需系統管理員即可建立)Node 之 `lstatSync` 回報為資料夾、與指向處同 `ino`,只有 `realpathSync.native` 解得出(JS 版之 `realpathSync` 解不出;readdir 之 Dirent 回報為連結).
  2. 名稱(去尾端分隔字元後之最末段)為空、`.`、`..`(根或無法定位之目錄項)者不核對;實際路徑為 posix 形式者不核對(此類連結只在 Windows;含於 Windows 上以 posix 語意注入之 fs);fs 未提供 `realpathSync` 者不核對(判定函數之 Core 為選配,複製與同步之 Core 本為必要,R-FS-OVERLAP-01);實際路徑取不到(拋錯)者視為連結(無法證明位於原處).
  3. **指向同一上層資料夾內之他項者**(實際上層相同;ws745,排程第 745 項起判出): 上層相同而「實際路徑之最末段」與「路徑之最末段」不同者(比較鍵: **只轉大寫**,即 Windows 不分大小寫;尾端點與空白照字面——Node 之 fs 照字面建立與解析 `t.`、`t `,`t` 與 `t.` 為兩個目錄項;ws745 首版曾去尾端點與空白,使「連結 `t` → 同層 `t.`」兩鍵相同而不列舉、清空時清掉他項,ws745b 依主控更正改正,使用端實測),列舉其上層一次(`readdirSync(上層, { withFileTypes: true })`),該名稱(同一比較鍵)之 Dirent 為 `isSymbolicLink()`(libuv 對全部重解析點皆是)即視為連結;最末段相同者(一般資料夾,含大小寫不同、尾端分隔字元之寫法)**不列舉**.列舉中找不到該名稱者(以 8.3 短名指定: 列舉只有長名稱)依前之判定(非連結;以 8.3 短名指定之此類連結判不出,已知缺口);fs 未提供 `readdirSync` 者不做此核對;列舉拋錯者視為連結(無法證明位於原處).判定、清空、複製、同步之走訪與 Safe 系皆經此單一實作(Safe 系原 `_fsSafe` 之 `isListedLink` 已移除,`targetKind` 經 `kindByLstat`).與「實際位置仍在基準夾內」之關係: 複製與同步自基準夾之下逐段核對,任一段之實際位置在基準夾外者其實際上層必不同而被判出;指向基準夾內他層與同層他項者亦判出(較嚴,與第一道之「連結一律拒收」一致).
  4. **各站點**: `fsIsFolderCore`(非資料夾;經之者含 `fsTreeFolderCore` 之走訪: 此類連結列出而不進入);`_fsLink` 之 `kindOf`(經 `kindByLstat` 與 `chkCopyTree`: 差異同步之目標逐段核對 `crossesLink`、差異同步之來源核對、整份複製之事前走訪之來源與目標、複製期間之 `guardTar`;Safe 系之 `targetKind`)為 `'link'`;`fsCopyFolderCore` 複製期間之來源項目(`isSrcLink`);`fsCleanFolderCore` 之資料夾內項目以 `rmdirSync` 只移除其本身(`unlinkSync` 對其回 `EPERM`;不以 `rmSync` 遞迴: 依 Node 版本可能進入指向處),`rmdirSync` 用到時才檢查;2026-11-30 ws765b 起其內實體資料夾經 `_fsLink.rmTree`(深層之此類連結亦先以 `rmdirSync` 只移除,再 `rmSync`),`rmTree` 為 `fsDeleteFolderSafeCore` 與 Safe 系之清除共用之單一實作(以名稱列舉走訪,判定即本規則之 `isRedirectDir`);**2026-11-30 ws765c 起非 Safe 之 `fsDeleteFolderCore` 亦經 `rmTree`**(主控裁示 ws765b 需裁示 1 → A: 同一規則只留一份;結果物件形狀不變;相依另需 `readdirSync` 與 `opt.path.join`,`realpathSync` 選配、`rmdirSync` 用到時才檢查,同 `fsCleanFolderCore`;經之者含 `fsDeleteFolder` 與 `fsSyncFolderCore` 刪除目標內多出之資料夾).
  5. 只判定最末段;路徑中間經過此類連結者不論(同第一道).資料夾之遞迴刪除一律經 `rmTree`(`fsDeleteFolderCore`、`fsDeleteFolderSafeCore`、Safe 系之清除、`fsCleanFolderCore` 之實體子資料夾;守門 `test/fsSafeSharedRule.test.mjs`: `rmTree` 只定義於 `_fsLink`,`fsCleanFolderCore` 匯入之,`fsDeleteFolderCore` 只經之而無自寫之刪除).
- **站點全集**(2026-11-29;盤點指令: Grep `src/` 之 `kindByLstat|kindOf\(|chkCopyTree|isSymbolicLink\(\)|isRedirectDir`): `fsIsFolderCore` 已套;`fsSyncFolderCore`(`crossesLink`、來源核對)、`fsCopyFolderCore`(`chkBeforeCopy`→`chkCopyTree`、`guardTar`、同步與非同步之 `isSrcLink`)已套;`fsCleanFolderCore` 已套;(2026-11-30 ws765c)`fsDeleteFolderCore` 經 `rmTree` 已套(盤點另加 Grep `src/` 之 `rmTree\(`: `_fsLink`〔定義〕、`_fsSafe.removeEntry`、`fsCleanFolderCore`、`fsDeleteFolderCore`);(2026-11-30 ws745)Safe 系之 `targetKind` 經 `kindByLstat` 已套(原 `_fsSafe` 之 `isListedLink` 已移除,Grep `src/` 之 `isListedLink` 只見 `_fsLink`);`_fsLink` 之 `detachHardLink`(目標為資料夾者不處理)刻意不套;`fsEnsureBinsCore` 之 `isSymbolicLink`(快取檔之判定,檔案)刻意不套.
- **實測**(本機,Windows 11、Node 24.22.1,夾具於 `./tmp`): 指向 `\\?\Volume{GUID}\<夾具路徑>` 之 junction,`lstatSync` 為資料夾非連結、`realpathSync.native` 回指向處、`realpathSync` 回字面路徑、Dirent 為連結、`unlinkSync` 回 `EPERM`、`rmdirSync` 只移除連結;修前之差異同步經之刪除並寫入指向處之內容、資料夾複製經之寫入,`fsIsFolder` 回 `true`、`fsDeleteFolder` 回成功而移除連結;Node 之 `rmSync`、修前之清空與刪除不進入指向處.
- **測試**: `test/fsRealDir.test.mjs`(實體 fs 之掛載點型 junction〔`test/tools/linkSandbox.mjs` 之 `makeMountLink`,以 `mountvol` 取磁碟區 GUID;Windows 才建,建不出即失敗〕與記憶體 fs〔`test/tools/memPathFs.mjs` 之 `init.mounts`／`setMount`,`path.win32` 語意,與平台無關〕;複製期間才出現之目標與來源、中間段之掛載點、未提供 `realpathSync` 與 posix 語意之不核對);ws745 增 `test/fsRealDirSibling.test.mjs`(規則 1 之 UNC 與規則 3 之同層他項: 實體 fs 之同層掛載點型連結作為判定、建立、刪除、清空、複製、同步、Safe 系之目標、來源與其內項目;以注入之計數 fs 斷言一般資料夾、檔案、junction 之 `readdirSync` 次數為 0、同層連結為 1;本機回送之系統管理分享唯讀;記憶體 fs 之大小寫、8.3 短名、未提供 `readdirSync`、列舉拋錯、UNC 分享根之模擬;ws745b 增名稱只差尾端點或空白之同層他項〔實體 fs: `t`→`t.`、`t`→`t `、`t.`→`t`、`t `→`t`,與 `plain`／`plain.` 兩實體資料夾之對照;記憶體 fs: 同四種加 `t`→`T.`,與列舉依字面名稱查找〕;`memPathFs` 之 `readdirSync` 支援 `withFileTypes`).指令: `npx mocha --no-parallel test/fsRealDir.test.mjs test/fsRealDirSibling.test.mjs --timeout 180000`.ws765c 增 `test/fsDeleteFolder.test.mjs`〈fsDeleteFolderCore 經rmTree〉(記憶體 fs: 直接與深層之掛載點型連結先以 `rmdirSync` 只移除再一次 `rmSync`、以「會進入連結之遞迴刪除」之替身驗指向處不變、`rmSync` 之選項、缺 `rmdirSync` 時不刪除、未提供 `realpathSync` 時照常刪除;Windows 實體掛載點型連結經 Core 與對外 `fsDeleteFolder`).
- **行為改變**: 見破壞性變更紀錄第 90 項、第 91 項(ws745)、第 94 項(ws765c).

## R-FS-RECORD-01 任務紀錄檔之讀寫失敗一律回報;鍵表為無原型物件

- **規則**:
  1. 讀取: 不存在(`ENOENT`)為空紀錄;其他讀取錯誤拋 `'failed to read task record'`;內容不是 JSON 物件(含空檔、陣列、`null`、無法解析)拋 `'invalid task record: must be a JSON object'`.
  2. 寫入: 經 `fsWriteTextAtomic`(暫存檔再更名;讀取端不讀到寫一半之內容,否則嚴格讀取會把寫入中之空檔誤報為失敗);失敗拋 `'failed to write task record'`;`writeKp` 之 `kp` 不是一般物件拋 `'invalid kp: must be an object'`.
  3. 訊息不帶路徑與原錯誤之訊息;原錯誤為系統錯誤者其代碼設於 `code`(經 `getDiagBriefErr` 之允許集合:系統錯誤名、Node 內部碼等);原錯誤不是系統錯誤者不設 `code`,不另造代碼——774b 起寫入經原子寫入家族,紀錄檔之位置為資料夾、連結或特殊項目時於建暫存檔前即以說明字串 `invalid fp: must be a file or not exist` 拒收(R-FS-ATOMIC-01 規則 1,未呼叫系統),故此情形之 `failed to write task record` 無 `code`(原為 rename 之 `EPERM`／`EISDIR`;破壞性變更第 98 項⑪之二).測試: `test/fsTaskRecordFail.test.mjs`〈writeHash 之 error 事件〉、`test/fsTaskCpRecord.test.mjs`〈writeKp〉斷言無 `code`;系統錯誤之 `code` 由〈fpResult.json can not be replaced〉(唯讀檔之取代失敗)等案守住.
  4. 鍵表為無原型物件(`Object.create(null)`),鍵照字面儲存與取得(`__proto__`、`constructor`、含 `.` 者);`get` 只取自有鍵(不經 lodash `get` 之路徑解析).
  5. `fsTaskCp`: 建立時 `fdSrc`／`fdTar` 無法建立或使用為資料夾(經 `statSync` 跟隨連結為資料夾,其內 `fpHash.json` 已存在者須為檔案)同步拋 `'fsTaskCp: <名稱> can not be created or used as a folder'`(同 `fsTask` 之 `opt.fdStorage`);兩端之 `set`、`get`、`remove`、`readKp`、`writeKp` 同步拋出上列錯誤,`set`、`remove` 失敗不派發事件;偵測端於偵測時讀取失敗不派發 `change`、任務成功後寫入失敗不更新紀錄,以 `error` 事件 `{ fun: 'readKp' | 'writeKp', msg }` 回報,無 `error` 監聽者經 `getDiag`(同一快照之 `opt.logDetail`、`opt.funLog`)輸出,`opt.onTrace` 另通知 `'fail'`(含 `fun`).
- **單一擁有者**: `src/_fsRecord.mjs`(`readRecord`、`writeRecord`、`mkErr`、`toKp`;內部,不進 index).
- **站點全集**(2026-11-29;盤點指令: Grep `src/fs{Task,TaskCp,Evem}.mjs` 之 `readFileSync|writeFileSync` 與其後之 `catch (err) {}`):

| 站點 | 判定 |
|---|---|
| `fsTaskCp` 之 `_readKpOb`、`_writeKpOb`、`_getOb`、`_setOb`、`_removeOb` | 已套 |
| `fsTask` 之 `readObHash`、`writeObHash`、`readObResult`、`writeObResult` | 已套(ws725b,主控裁定 (a)): `getResult`、`setResult`、`getAndEliminateResult` 同步拋 `'failed to read task result record'`、`'failed to write task result record'`、`'invalid task result record: must be a JSON object'`;掃描迴圈之 `fpHash.json` 讀取失敗本輪不比對不派發、任務成功後寫入失敗不更新紀錄,以 `error` 事件 `{ fun: 'readHash' \| 'writeHash', msg }` 回報(訊息 `'failed to read task record'` 等),無監聽者以 `console.error` 輸出固定詞彙與安全摘要(本函數之 `opt.funLog` 為格式不同之警告輸出,不轉用);`opt.onTrace` 之 `'fail'` 含 `fun`;結果之取得只取自有鍵 |
| `fsEvem` 收取端讀事件檔 | 已套(ws725b): 讀取失敗(已不存在除外)不派發,於本程序派發 `error` 事件 `{ fun: 'readEvent', name, msg: Error('failed to read event file') }`(經原生 `emit`,不寫檔廣播),無監聽者經 `getDiag`(同一快照之 `opt.logDetail`、`opt.funLog`);內容非物件者照舊略過(寫入端就地覆寫,讀到寫一半者由其後之 `change` 送達) |

- **測試**: `test/fsTaskCpRecord.test.mjs`(建立時之占用、執行時兩端之讀寫失敗與 `code`、異常內容、不存在、`writeKp` 之非物件、原子寫入無暫存殘留、`__proto__` 等鍵、偵測端之 `error` 事件與診斷輸出、對照案)、`test/fsTaskCp.test.mjs`;ws725b 增 `test/fsTaskRecordFail.test.mjs`(`fsTask` 之 `fpHash.json` 被資料夾占用、任務期間被占用、無監聽者之輸出、`fpResult.json` 為資料夾與無法取代、鍵照字面之對照;`fsEvem` 之事件檔無法讀取〔Windows 以 `icacls` 拒絕讀取資料,其他平台 `chmod 000`〕、無監聽者之 `opt.funLog`、對照),`test/fsTask.test.mjs` 之異常內容案改為回報.指令: `npx mocha --no-parallel test/fsTaskCpRecord.test.mjs test/fsTaskCp.test.mjs test/fsTaskRecordFail.test.mjs test/fsTask.test.mjs --timeout 180000`.
- **行為改變**: 見破壞性變更紀錄第 90 項.

## R-FS-NAME-01 單一名稱判定 `isFileName`

- **規則**: 字串原樣、有限數字與 bigint 字串化,其餘型別 `false`;非空、非 `.`／`..`(以 `..` 起首之一般名稱可用),不含 `/`、反斜線、NUL;`opt.platform`(預設 `process.platform`,取不到 `process` 時套用 Windows 規則)恰為 `'win32'` 時另拒冒號與 `< > " | ? *`、控制字元 0x01~0x1F;`opt.win32Strict === true` 且為 Windows 規則時另拒尾端點或空白與保留裝置名(CON、PRN、AUX、NUL、CONIN$、CONOUT$、COM0~9、LPT0~9 與上標數字者,比對第一個點之前去尾端空白之部分,大小寫不分).不拋錯(`opt` 不可讀視為未給).不檢查長度.
- **收錄依據**(dspec〈wsemi收錄原則〉判準 1): 使用端之單一名稱判定(基本規則同、Windows 另拒冒號)見本輪報告之使用端清單;尾端點／空白與保留裝置名: 使用端以 Node 操作者經實測照字面處理、主控已裁定不另拒,下載後要給其他程式開啟者另拒,故以 `opt.win32Strict` 選配.
- **測試**: `test/isFileName.test.mjs`(各平台之基本規則、字串化、各禁用字元、`win32Strict` 之裝置名與尾端、平台注入與預設).

## R-FS-INSIDE-01 路徑嚴格位於基準夾內 `isPathInside`

- **規則**: 單一擁有者 `src/_isPathInside.mjs`(R-FS-SYNC-PATH-01 規則 2 之判定);對外 `isPathInside(fdBase, fp, opt)` 檢查兩路徑為非空字串且不含 NUL(否則 `false`),`opt.path` 須提供 `relative`、`isAbsolute` 與非空字串 `sep`,不合者用執行平台之 `path`;所用之 `path` 之方法(`relative`、`isAbsolute`、`resolve`)於判定中拋錯者無從判定,**同步拋出 `Error('invalid opt.path: must be an object whose methods do not throw')`**(2026-12-01 ws802,第 802 項⑤主控裁定: fail-closed,原回 `false`,對「在內則拒絕」之用法為放行;與第 754 項之取不到 `path` 一致;訊息 V19、不帶輸入值與原錯誤之訊息;兩路徑無效之 `false` 先判).基準夾本身為 `false`(`opt.includeSelf: true` 者 `relative` 為空字串即 `true`;決定判定結果之鍵,給了而非布林即拋 `invalid opt.includeSelf: must be a boolean`,2026-12-04 ws895 B2).只判斷字串,不存取檔案系統.
  - **解析後根不同者一律為外**(ws745,排程第 745 項之同輪,使用端回報;ws745c 更正): 先以注入之 `path.resolve` 解析兩路徑(與 `relative` 同一解析基準: 相對路徑依執行行程之工作目錄),兩者之根**皆完整而不同**者回 `false`,先於 `relative`(Node 之 `path.win32.relative` 先去除前導反斜線,`\\C:\x\y` 對 `C:\x` 原判為內).完整之根: Windows 為 UNC 根或磁碟根(`c:\`),posix 為 `/`;相對路徑、目前磁碟之根(`\`)、磁碟代號而無分隔字元(`C:`)解析後即為完整.根依注入之 `path.sep` 所示平台語意取得(反斜線者同 `path.win32.parse` 之 root,以 `_fsParentDir` 之 `rootWin32`;其餘同 `path.posix.parse`),不另要求注入之 `path` 提供 `parse`;比對鍵: Windows 之 `/` 與反斜線視為相同、轉小寫(同 `relative` 之比較),UNC 根去尾端分隔字元.不同之根: 另一磁碟機、UNC 之伺服器或分享不同(含伺服器名寫成磁碟代號形者).**混用相對與絕對者依解析後之位置判定**(同 1.9.87;1.9.88 以未解析之原字串取根而一律為外,為缺陷,ws745c 修正,使用端之發布閘門重現).注入之 `path` 未提供 `resolve` 者以原字串取根,只在兩者之根皆完整時比對(其餘交 `relative`);`fsSyncFolderCore` 之 `opt.path` 契約本含 `resolve`(R-FS-SYNC-PATH-01,不變).其餘既有結果不變(新舊對拍見 ws745、ws745c 報告).
  - **不於模組頂層匯入 Node 內建模組**(ws745,排程第 747 項③): 未給或不合之 `opt.path` 於呼叫時以 `process.getBuiltinModule('path')` 取執行平台之 `path`(Node 20.16、22.3 起;先例 `_diagKit`、`_pmMarkHandled`),取不到(瀏覽器、較舊之 Node)且未給可用之 `opt.path` 者**同步拋出 `Error('invalid opt.path: must be an object providing relative, isAbsolute, sep')`**(2026-12-01 ws801,第 754 項主控裁定: fail-closed;原一律回 `false`,對「在內則拒絕」之用法為放行;訊息詞彙同 R-FS-DEPS-01 之 `must be an object providing …`,V19、不帶輸入值;兩路徑無效之 `false` 先判、注入之 `path` 拋錯之 `false` 當時不變〔ws802 改為拋錯,見上〕;JSDoc 契約由「回布林、不拋錯」改為「環境不支援時拋錯」;`package.json` 宣告 `engines.node` 為 `^20.16.0 || >=22.3.0`,出處為 Node 官方發行公告 v20.16.0〔2024-07-24〕與 v22.3.0〔2024-06-11〕之 notable changes 皆列 `process: add process.getBuiltinModule(id)`〔#52762〕,Node 21 無此 API);瀏覽器打包之使用端給 `opt.path`,Node 端呼叫者亦宜給 `{ path }`(固定平台語意、不依賴 `process.getBuiltinModule`;第 754 項,JSDoc 與 README 已載).匯入圖(含 `_isPathInside`、`_fsParentDir` 等)無 Node 內建模組.
- **收錄依據**: 判準 1,使用端之嚴格版判定式(基準夾本身為外)見本輪報告之使用端清單.
- **測試**: `test/isPathInside.test.mjs`(win32、posix 表列,相對路徑,無效輸入,注入之 path;ws745 增根不同之表列、根依注入之 `sep`、匯入圖無 Node 內建模組〔以測試檔之位置定位 `src`〕、無 `process.getBuiltinModule` 時之處置;ws745c 改寫混用相對與絕對之列〔依解析判定〕、增主控之預期結果表 14 案、`\` 依工作目錄之磁碟解析〔非 Windows 執行平台為 pending〕、注入之 `path` 無 `resolve` 之案);`test/fsSyncFolderPath.test.mjs` 之 `_isPathInside` 表列.
- **變更紀錄**: 2026-11-29 ws725 新增;2026-11-30 ws745 增根不同之比對與不於頂層匯入(1.9.88 發布);2026-11-30 ws745c 更正根之比對: 先解析再比根(1.9.88 之「相對路徑對絕對路徑為不同之根」為主控任務書寫法之疏失所致之缺陷;破壞性變更第 92 項).2026-12-01 ws801(第 754 項): 取不到 `path` 且未給可用之 `opt.path` 者拋錯(上列);`test/isPathInside.test.mjs` 之無 `process.getBuiltinModule` 案改寫(4 種替身 × 6 種 opt 皆拋、在內與在外皆拋、有效 `opt.path` 照常、無效路徑仍 `false`),修前紅 1/1、變異 1/1 殺;破壞性變更第 99 項.第 747 項③(頂層匯入 `path` 對瀏覽器打包之影響)已於 1.9.88 解決(匯入圖無 Node 內建模組之守門案仍綠),本輪不另改.2026-12-01 ws802(第 802 項⑤): `path` 之方法拋錯時改為拋錯(上列);`test/isPathInside.test.mjs` 原「拋錯之 path 回 false」之斷言移除,增 1 案(`relative`／`resolve` 拋錯 × 在內、在外、基準夾本身,`isAbsolute` 拋錯 × 在內,拋非 Error 之值;斷言固定訊息且不含原錯誤之文字;未換方法者照常、無效路徑仍 `false`),修前紅 1/1、變異 2/2 殺(改回 `return false`、改用取不到 path 之訊息);破壞性變更第 100 項.

## R-FS-RESULT-THROW-01 wsemi fs 結果物件之失敗轉拋錯 `chkFsResult`

- **規則**: `msg` 須為非空字串(否則先拋 `'invalid msg: must be a non-empty string'`);`r` 為物件且 `error` 為假值者回 `r.success`;`error` 為真值、`r` 不是物件或讀取拋錯者拋 `new Error(msg)`,原錯誤之系統錯誤碼(`getDiagBriefErr` 之 `errCode`)設於 `code`.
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
| `fsWriteTextCore` 之 `writeFileSync`(`fsWriteText`、`fsWriteJson` 經之)、`fsMergeFilesCore` 之輸出 `createWriteStream` | 已套(ws725b,主控裁定 (a)): 寫入前經 `src/_fsLink.mjs` 之 `detachTarget`(無來源者之去硬連結: 非資料夾、非連結且連結數大於 1 者先移除該名稱;符號連結照舊經之寫入;Windows 具名管道不取狀態;`unlinkSync` 用到時才檢查);`fsMergeFilesCore` 之輸出與切片同一檔者仍先依 R-FS-SAMEFILE-01 拒收 |
| `fsCreateFileCore`(目標須不存在) | 刻意不套(既存即拒) |

- **測試**: `test/fsSingleWriteLink.test.mjs`(實體 fs 之硬連結、殘留、資料夾、移除後被再建之排他建立;記憶體 fs 之符號連結與缺 `unlinkSync`;ws725b 增 `fsWriteText`、`fsWriteTextCore`、`fsWriteTextAtomic`〔正常路徑為對照〕、`fsWriteTextAtomicCore` 之退回覆寫〔`renameSync` 恆回 `EBUSY` 之記憶體 fs〕與缺 `lstatSync`、`fsMergeFiles` 之硬連結輸出、符號連結照舊之對照、寫入 Windows 具名管道路徑時只連一次)、`test/fsSameFileSingle.test.mjs`.
