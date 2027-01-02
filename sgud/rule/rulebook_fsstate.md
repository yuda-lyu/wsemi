# 規則帳本(fs 系之狀態讀取、狀態不合之代碼、列舉之完整性、Windows 名稱)

本檔 2026-12-25 新建;全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.四條規則互相接續:R-FS-STATE-01 決定「讀不到」與「不存在」如何分,R-FS-STATEERR-01 決定分出來之結果如何回報,R-FS-LIST-01 把前者套到列舉與輪詢,R-FS-WINNAME-01 為建立類函數入口之名稱判定.對外之代碼表在 `README.md`〈Codes of file functions〉,為代碼之唯一正本.

## R-FS-STATE-01 讀不到狀態不當成不存在,亦不當成種類不合

- **依據**: 1.9.127 以布林判定(`fsIsFileCore` 等,任何錯誤皆為 `false`)決定後續動作,無權限、占用、開檔數用盡時:刪除類回「不存在」而成功、建立類照常建立、改名類蓋掉既有目標、同步類整份複製而不刪多出之項目、監看類對全部檔案誤發刪除事件.
- **規則**:
  1. 只有 `ENOENT`、`ENOTDIR` 算不存在(跟進連結時 `ELOOP` 為連結本身).其他錯誤碼 X 一律以 X 失敗,其後不寫入、不改名、不刪除、不建立資料夾、不送出請求.建立上層資料夾之函數,目標之狀態先於建立上層取得(`fsWriteTextCore` 以 `statOrNull`,`fsAppendLineCore` 以 `targetOf`).
  2. 取種類只經 `src/_fsSafe.mjs` 之 `entryOf(fp, { fs, followLink })`:回 `{ kind, err }`、不拋錯,`kind` 為 `'none'`、`'file'`、`'dir'`、`'link'`、`'other'`、`'unknown'`(僅此時帶原錯誤);具名管道為 `'other'` 且 0 次取狀態.每個函數對同一路徑之前置判定以一次 `entryOf` 分流,不以兩個布林判定各取一次,亦不得於失敗後再讀而改走「不存在」.為防其間被換掉而設之重判(列舉根資料夾之前、Safe 系與原子寫入就位之前)維持.
  3. lstat 為資料夾者之實際位置由 `src/_fsLink.mjs` 之 `dirKind` 核對;核對出錯即拋該錯誤,不當成連結.`ENOENT`、`ENOTDIR`、`EISDIR` 而項目仍在者改 `EINVAL`(存在之資料夾不得以這三碼回報).
  4. 由呼叫端路徑推導之**上層**資料夾讀不到者不判定,交由建立資料夾或寫檔之結果決定;`opt.createParent` 為 `false` 時上層即為判定對象,適用規則 1.
  5. 布林判定(`fsExists`、`fsIsFile`、`fsIsFolder`)之契約不變:讀不到為 `false`.`src/` 內之函數不得以其結果決定刪除、覆寫或回報不存在;要分辨者用 `fsGetEntryKind`.
- **站點全集**(`entryOf`,2026-12-28;29 檔 42 處):
  - 已套: `fsBuildReadStreamText`、`fsCleanFolderCore`、`fsCopyFileCore`、`fsCopyFileSafeCore`、`fsCopyFolderSafeCore`、`fsCreateFileCore`、`fsDeleteFileCore`、`fsDeleteFolderCore`、`fsDownloadFileCore`(建立上層與送出請求之前)、`fsGetFileBasicHashCore`、`fsGetFilesInFolderCore`、`fsGetFileXxHashCore`、`fsGetFolderBasicHashCore`、`fsGetFoldersInFolderCore`、`fsMergeFilesCore`、`fsRenameFileSafeCore`、`fsRenameFolderSafeCore`、`fsTreeFolderCore`、`_fsGetFileHashRun`、`_fsCopyAtomic`(暫存名是否與來源同層撞名;讀不到者不採用該名)各 1,`fsCopyFolderCore`、`fsCreateFolderCore`、`fsGetFilesWithHashInFolderCore`、`fsRenameFileCore`、`fsRenameFolderCore`、`_fsSafe`(`chkGone`)各 2,`fsTask`、`fsTreeFolderWithHashCore` 各 3,`fsSyncFolderCore` 4;經 `removeEntry`、`targetKind`(`_fsSafe`)、`chkRecordFolder`(`_fsRecord`)、`detachTarget`、`detachHardLink`(`_fsLink`)者另計.
  - 刻意不套: `rmTree` 與 `fsCleanFolderCore` 之樹內項目(實際位置讀不到者以 `rmdirSync` 處理,非空即失敗,不進入亦不誤報成功);`fsRenameFolderSafeCore` 於判定前取原資料夾之識別(取不到即不比對);`fsRenameFolderCore` 之重疊判定(實際位置讀不到或未注入 `path.resolve`、`path.dirname`、`fs.realpathSync` 者略過);`fsRealPath`(回 `null`)、`fsIsSameFile`(回 `opt.whenUnknown`)、`fsChkFileTarget`(本即拒絕)、`fsWatchFile`(只延後開始監看)、`fsEvem`、`fsSrlog`(其後之寫檔失敗會回報).
- **盤點指令**: `Grep "\bentryOf\(" src`(逐檔計數如上);`Grep "fsIsFileCore\(|fsIsFolderCore\(|fsExistsCore\(" src`,新出現者須說明其 `false` 不決定刪除、覆寫或「不存在」.
- **測試**: `test/fsStateCore.test.mjs`(共用函數本身)、`test/fsStateUnreadable.test.mjs`(結果物件型:函數 × 角色 × lstat、stat、實際位置讀不到 × 七碼,寫入類替身 0 次;會建立上層之 14 種呼叫 × 目標讀不到而上層不存在,不留下資料夾)、`test/fsRejectState.test.mjs`(reject 型)、`test/fsListUnreadable.test.mjs`(列舉與監看);故障替身 `test/tools/fsFaultKit.mjs`.

## R-FS-STATEERR-01 狀態不合為帶 `code` 之 Error,引數無效為字串

- **依據**: 1.9.127 之狀態不合為說明字串,使用端只能比對訊息文字才分得出「不存在」與「種類不合」,且同一函數之系統錯誤已是帶 `code` 之 Error.
- **規則**:
  1. 引數無效與相依無效為說明字串(同步拋出者為沒有 `code` 之 Error);狀態不合與系統錯誤為帶 `code` 之 Error.形狀不因 Core 與非 Core、`opt.useSync` 真假而異.
  2. 狀態不合只由 `src/_fsErrMsg.mjs` 之 `fsStateErr(msg, code)` 或 `src/_fsSafe.mjs` 之 `wantErr(e, want, msg)` 建立:訊息為固定訊息(不帶路徑,文字同 1.9.127),`code` 為自有屬性,沒有 `cause`、不出診斷(R-FS-DIAG-01 規則 2).`wantErr` 於 `kind` 為 `'unknown'` 時回原錯誤.
  3. 代碼: 需檔案者 `ENOENT`、`EISDIR`、`EINVAL`(連結與特殊項目),需資料夾者 `ENOENT`、`ENOTDIR`;已存在 `EEXIST`;同一檔、重疊、含連結、切片重複 `EINVAL`;與 `opt.expected` 不符 `E_SIZE_MISMATCH`、`E_HASH_MISMATCH`;途中被換掉 `E_REPLACED`;取不到識別 `E_NO_ID`;瀏覽器之 Blob、File 讀得之長度與開始時之大小不符亦為 `E_SIZE_MISMATCH`(R-BLOB-READ-01,不另立代碼).
  4. 對外代碼與系統錯誤碼不同者(`EEXIST` 改 `ENOTDIR`、實際位置核對不出改 `EINVAL` 等)只經 `fsErrAs(err, code)`,原錯誤仍由診斷與 `cause` 交出.
  5. reject 型之出口一律 `fsErrRej(err)`:沒有 `code` 之固定訊息為字串,其餘同 `toResultError`.
  6. 判別「是不是狀態不合」一律用 `isStateErr(err)`,不得用 `typeof error === 'string'` 或比對訊息(`fsSyncFolderCore` 之 `copyErrToSync` 先以 `isStateErr` 過濾,再以對照表換訊息而保留代碼).
  7. 同一訊息只有一種形狀.例外只有以字面拒收者,皆為字串且不取狀態:受保護路徑(R-FS-PROTECTED-01)、具名管道、建立類函數入口之名稱(R-FS-WINNAME-01,含資料流路徑);及注入之 `fs` 拋出沒有錯誤碼之值時之切片訊息.
- **站點全集**(2026-12-28,以語法樹計呼叫處): `fsStateErr` 20 檔 63 處、`wantErr` 29 檔 39 處、`isStateErr` 4 檔 6 處、`fsErrAs` 2 檔 3 處、`fsErrRej` 19 檔 26 處.直接交出字串之 5 檔 7 處(皆為規則 7 之例外;2027-01-03 另有 `fsDeleteByRule` 2 處,受保護路徑)與交給共用函數者由 `test/fsStateErrShape.test.mjs` 逐檔釘住.
- **盤點指令**: `node test/tools/fsStateMsgScan.mjs ./src`(以 acorn 解析,經常數、單行函數與匯入追蹤狀態訊息之取用點,列出不在 `fsStateErr`、`wantErr` 引數內者;1.9.127 之原始碼得 84 處,其中 `error`、`reject`、`throw`、`return` 共 74 處).
- **測試**: `test/fsStateErrShape.test.mjs`(結果物件型之代碼 × 四種呼叫、連結目標逐格、管道、靜態掃描與其自測)、`test/fsRejectState.test.mjs`(reject 型、同步拋出、下載);期望值工具 `test/tools/fsErrExpect.mjs` 之 `errShape`、`stateShape`、`sysShape`、`rejectShape`.
- **新增代碼時**: 固定字面之 `E_*` 須同時列入 `src/_diagCodes.mjs` 之 `CODES.WSEMI`、README 之代碼表與 `test/tools/wsemiCodeKit.mjs` 之真實觸發(R-DIAG-01 規則 7).

## R-FS-LIST-01 列舉不回傳不完整之清單;被監看之資料夾讀不到不當成刪除

- **依據**: 1.9.127 之 `fsTreeFolder` 對讀不到之子資料夾少列或列為檔案而照常回傳;`fsTask` 因而把讀不到之資料夾當成全部檔案已刪除.
- **規則**:
  1. 根資料夾於入口與列舉前各以 `entryOf` 判一次:不是資料夾者為固定訊息,不存在 `ENOENT`、其餘 `ENOTDIR`;讀不到為 `operation failed (code X)`.
  2. 子資料夾只在將要進入時判定;`opt.levelLimit`、`opt.excludeNames` 不進入者不判定.讀不到即拋,不略過.
  3. 列舉途中消失者:已得知為子資料夾者,該項照列、內容略過;種類尚未得知(逐項取狀態之前即消失)者不列,不得當成檔案(仍受規則 7 之核對).進入後 `readdirSync` 得 `ENOENT` 或 `ENOTDIR` 者須重取 lstat 確認不存在才略過.目標已刪除之掛載點型目錄連結於 Windows 之 lstat 亦為不存在,以上層之 `Dirent` 為連結識別而照列.名稱無法以字串還原者不是消失,依規則 11.
  4. 逐項之 `statSync` 失敗而非 `ENOENT`、`ENOTDIR`、`ELOOP` 者依 lstat 判種類,再依上層之 `Dirent`(每一上層至多讀一次),仍判不出即拋.得 `ENOENT`、`ENOTDIR` 而緊接之 lstat 取得狀態且不是符號連結者(其間又出現),種類依該 lstat 並記為略去,由規則 7 判為失敗:只看 `statSync` 之失敗會把資料夾列成檔案.
  5. 計算雜湊時得 `ENOENT`、`ENOTDIR`(`isMissing`)者一律記為略去,由規則 7 之核對決定回傳或失敗,不外露其他函數之參數名稱;`opt.forFolder` 為 `true` 者連同該資料夾項與其內之項目略去,含資料夾已算得雜湊而於其後才消失者.項目為目錄連結者不是消失,照拋 `ENOTDIR`.其他失敗一律使整體失敗.
  6. `fsTask` 之失敗輪:不比對、不寫紀錄、不發 `change`,以 `error` 事件(`fun` 為 `readFolder`)通報;連續相同 `code` 只通報一次,只有成功之一輪會清除(沒有 `code` 者彼此視為同一 `code`),`opt.onTrace` 之 `fail` 每一失敗輪一則.恢復後與最後一次成功之內容比對.懸空連結不使該輪失敗,依規則 12.
  7. **有略去者於回傳前核對**(`src/_fsSafe.mjs` 之 `chkGone`):依序核對根資料夾仍為資料夾、各略去之項目仍不存在且其上層已不列有該名(規則 11)、根資料夾仍為資料夾;不符即失敗而不回傳清單.略去之項目又出現(含換成他種)或仍列有該名為 `operation failed (code ENOENT)`,根不是資料夾為規則 1 之固定訊息,讀不到(含其上層之列舉讀不到)為該錯誤.根須前後各判一次:根於逐項核對之間被移開時,各項亦皆不存在.沒有略去者不取任何狀態.途中消失可能只是暫時不在(他程式移開後放回、刪除後重建),不核對即把不完整之清單當成結果.
  8. **`fsSyncFolder` 之來源不略過任何項目**:列舉或雜湊途中消失即以 `ENOENT` 失敗,不刪不寫.有項目將刪除時,於刪除之前再列舉來源兩次(連同首次共三次;每次之前等待 30 毫秒;不計算雜湊;次數與間隔為模組內常數 `N_RELIST`、`MAX_RELIST`、`MS_RELIST`,不開選項),任一次見到將刪除之項目(相對路徑與種類皆同)即以 `invalid fdSrc: must not change during the sync`、`EBUSY` 失敗,不刪不寫.以列舉所得之名稱比對,不逐項取狀態:不分大小寫之檔案系統上,只差大小寫之改名以舊名取狀態亦為存在;列舉所得為首次列舉所無、而大小寫折疊後與將刪除之項目相同者亦為 `EBUSY`(首次已有者即為改名,不計).再列舉途中消失之項目等於、包含或位於將刪除之項目者,以 `ENOENT` 失敗;為其他項目者,該次不算數而再列舉(消失者可能即為將改名成該項目之暫存檔,照算即漏看),再列舉合計至多 5 次(`MAX_RELIST`),有效者仍不足兩次即以 `ENOENT` 失敗.最後一次有效之列舉須含全部將寫入之檔案,有缺者以同一訊息、`ENOENT` 失敗:刪除先於寫入,只差大小寫之改名於刪除舊名後才發現來源已不在者,無從補寫.見到首次所無之新項目不失敗:同步以首次列舉為準,其後新增者由下一次同步處理.對目標內連結之核對置於再列舉之後,使其與刪除之間隔最短.目標內途中消失之項目略過,不經規則 7(其後依來源重新寫入),名稱無法以字串還原者除外(規則 11).計算雜湊途中來源檔消失或換成他種者同此訊息,代碼依當時之種類;複製途中者亦同,惟於核對種類之後、開檔之前才變者為 `operation failed (code ENOENT)`、`operation failed (code EISDIR)`.
  9. **`fsTask` 對略去之項目不下判斷**:該項目及其下各檔沿用前次紀錄之雜湊,不在前次紀錄者不列,故該輪不發 `change`;由下一輪之列舉決定(仍在即照常比對,列舉已無者發刪除),刪除最多晚一輪通知.其他檔照常比對,不因有項目途中消失而使整輪失敗.一輪將判定有項目刪除者,發出之前於同輪再列舉一次(只列舉,不計算雜湊),又在或於其途中消失者同樣沿用前次紀錄,不在前次紀錄而此時已不在者不列(他程式於被監看之資料夾內改名再改回時,暫時之名稱不發新增與其後之刪除);此次列舉失敗者該輪為失敗輪(讀取資料夾與他程式之改名同時發生時,讀取之結果可能沒有該檔).被監看之資料夾本身於一輪進行中消失者(列舉、雜湊、再列舉途中,或首次列舉時在而再列舉時已不在),前次紀錄全部沿用而由下一輪決定;一輪開始時即不存在者為空清單而發刪除.
  10. **資料夾雜湊與清單須為同一內容**(`fsTreeFolderWithHash` 之 `opt.forFolder`):資料夾之雜湊另行列舉該資料夾,其略去之項目以 `GONE_KEY` 轉交外層核對,其納入之檔案以 `HASHED_KEY` 交給外層:納入而清單所無者(超過 `opt.levelLimit` 而本不列出者不計)以 `ENOENT` 失敗,清單所有而未納入者記為略去,由規則 7 判定(仍在者以 `ENOENT` 失敗,已刪除者只略去).雜湊值之算法不變.
  11. **名稱無法以字串還原之項目不是消失,不得漏列**:名稱不是有效 Unicode 者(Windows 為含單獨之 surrogate,其他平台為不是有效 UTF-8),Node 列舉時以 U+FFFD 代替,以該字串取狀態恆為不存在.判準為「取不到狀態(不存在),而上層之列舉仍有該名且不是連結」:列舉時依上層之 `Dirent` 判定並再取一次狀態(取得者為其間又出現),仍不存在者照列、種類依 `Dirent`、不記為略去;為資料夾而將要進入者,其內容讀不到,記為略去;`opt.levelLimit` 使其不被進入者只列出.略去之項目於規則 7 之核對時仍列有該名(`listedReader`)即以 `operation failed (code ENOENT)` 失敗,故雜湊類每次皆失敗.`fsSyncFolder` 之來源或目標有此類項目者亦以 `ENOENT` 失敗、不刪不寫(目標端以 `listedReader` 判定,其既刪不掉亦比對不了).`fsTask` 不通報此類檔案,其他檔照常.
  12. **`fsTask` 遇懸空或互相指向之連結,只略過該項**: 其餘檔案之 `add`、`change`、`del` 照常.該項以 `error` 事件通報一次(`{ fun: 'readLink', msg, fp }`,`msg` 之 `code` 為 `EINVAL` 且訊息不帶路徑,位置只在 `fp`),直到它消失或變為有效才可再通報;`opt.onTrace` 有相應之 `fail`.變為有效時照新檔發 `add`;原為有效而變為懸空者發 `del`.判定為「計算雜湊失敗,且跟進連結之狀態為 `'link'`」,由 `fsGetFilesWithHashInFolderCore` 以 `BROKEN_KEY` 所給之回調交出.列舉類與雜湊類之公開行為不變: 沒有給回調者照舊失敗.
  13. **列舉並計算雜湊之函數跟進指向檔案之連結**(第 202 項): `fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`、`fsGetFolderBasicHash`(與其 Core)及經之者(`fsTask`)之列舉把此種連結列為檔案(`isFolder: false`),其雜湊即以所指檔案之內容計算,兩者一致;由 `LINK_KEY`(模組內之 Symbol)交給單一檔案之雜湊函數,使用端給不出.`fsSyncFolder` 列舉目標時明給 `false`: 目標內之檔案連結照舊整次拒絕,內容恰相同者亦然.單一檔案之雜湊函數(`fsGetFileHash`、`fsGetFileBasicHash`、`fsGetFileXxHash`)直接給連結者照舊以 `EINVAL` 拒絕(R-FS-ENTRY-01).測試 `test/fsHashFileLink.test.mjs`(注入之 fs 與真連結各一組;Windows 一般帳號無法建立檔案連結,真連結之案例須於 Linux 實跑).
  14. **讀不到某一子資料夾者,錯誤指出是哪一夾**(2026-12-29,晚於 1.9.129): `fsTreeFolder` 及經其列舉者(`fsGetFilesInFolder`、`fsGetFoldersInFolder`、`fsTreeFolderWithHash`、`fsGetFilesWithHashInFolder`、`fsGetFolderBasicHash`、`fsSyncFolder`,與其 Core)之錯誤另帶 `rel`: 該夾相對於起點之路徑,以 `/` 相接,起點本身為 `''`(與 `opt.funSkip`、診斷細節之 `rel` 同一寫法).訊息與 `code` 不變;不帶絕對路徑.`fsSyncFolder` 之 `rel` 不分來源與目標.淨化時由 `fsErrSan` 把已淨化錯誤之 `rel` 帶到新 Error.`fsCopyFolder`、`fsCleanFolder` 不經此列舉而不帶(前者之診斷細節已有 `rel`).
  15. **走訪之成本與項目數成正比**: `fsTreeFolderCore` 全程附加於同一結果陣列,不於每個子資料夾複製一次.改前為平方成長(實測同層 1,250／2,500／5,000／10,000 個子資料夾為 28／99／456／1,939 ms,改後 14／17／26／45 ms),結果與次序逐項相同.
- **單一實作**: `src/fsTreeFolderCore.mjs`(`canEnter`、`statAfter`、`entReader`、`isDirOf`、`entIs`)、`src/_fsSafe.mjs`(`entryOf`、`wantErr`、`chkGone`、`listedReader`、`goneErr`)、`src/fsTreeFolderWithHashCore.mjs`(`chkHashed`)、`src/fsSyncFolderCore.mjs`(`treeSrc`、`srcHashErr`、`chkSrcAgain`)、`src/fsTask.mjs`(`listNow`、`calcHash`、`reportFolder`).略去之項目以模組內之 Symbol `GONE_KEY` 所給之回調交給呼叫端:給了回調者(`fsSyncFolderCore`、`fsTask` 與經手轉交者)自行處置,未給者由各函數自行 `chkGone`;`HASHED_KEY`、`SKIP_KEY`(`fsSyncFolderCore` 之 `opt.keepNames` 使列舉略過根資料夾第 1 層之名稱)、`BROKEN_KEY`(規則 12)為同一作法之另三鍵;四鍵不入公開文件,不是公開選項.
- **站點全集**: `fsTreeFolder`、`fsGetFilesInFolder`、`fsGetFoldersInFolder`(同步拋出);`fsTreeFolderWithHash`、`fsGetFilesWithHashInFolder`、`fsGetFolderBasicHash`、`fsSyncFolder`(reject);`fsTask`、`fsTaskCp`(事件).計算雜湊失敗以 `isMissing` 判定者 4 處:`fsGetFilesWithHashInFolderCore`、`fsGetFolderBasicHashCore`、`fsTreeFolderWithHashCore`(記為略去)、`fsSyncFolderCore`(失敗);`chkGone` 4 處:前三者與 `fsTreeFolderCore`;`listedReader` 2 處:`_fsSafe`(`chkGone`)、`fsSyncFolderCore`(目標端);`HASHED_KEY` 之給出 1 處(`fsGetFolderBasicHashCore`)、取用 1 處(`fsTreeFolderWithHashCore`).皆已套.
- **盤點指令**: `Grep "\bisMissing\(|\bchkGone\(|\blistedReader\(|GONE_KEY|HASHED_KEY|SKIP_KEY|BROKEN_KEY|\bfsTreeFolderCore\(|readdirSync\(" src`.
- **測試**: `test/fsListUnreadable.test.mjs`、`test/fsRootRecheck.test.mjs`、`test/fsTreeFolder.test.mjs`、`test/fsTask.test.mjs`、`test/fsTaskBrokenLink.test.mjs`(規則 12).
- **已知限制**: ①列舉之當下不在者無從分辨是「已刪除」或「暫時不在」:來源之檔由他程式以「刪除後重建」方式反覆改寫,而三次列舉當下皆不在時,`fsSyncFolder` 視為來源已刪除而刪去目標內之對應項目(重要資料夾之同步應避開寫入中之時段);`fsTask` 之某輪兩次列舉當下皆不在者(如移到被監看之資料夾之外較久者,或兩次讀取皆與改名同時發生而皆沒有該檔者)發刪除,再現時發新增;再列舉只一次:以真實之兩行程實測,增為三次看不出差別;②被監看資料夾內之懸空連結由規則 12 略過並指出該項;惟目標已刪除之掛載點型目錄連結(Windows)與途中消失者分不出(見③),略過而不通報;③目標已刪除之掛載點型目錄連結(Windows),`lstatSync` 亦為不存在,與途中消失者分不出:列舉類照列而核對通過,雜湊類略去,`fsSyncFolder` 之來源含此者每次皆為 `ENOENT`(1.9.127 亦失敗),須先移除該連結;④檔案於列舉後、計算雜湊前換成資料夾者,三個雜湊函數之訊息為 `invalid fp: must be an existing file`、`EISDIR`,不指出是哪一項;⑤兩次讀取資料夾之間才新增之檔不在清單內,不經 `opt.forFolder` 者無從得知;計算雜湊途中於同一資料夾內改名者,新名不在清單內而舊名已略去且核對時確已不在,故新舊名稱皆不在結果內而不失敗;⑥名稱無法以字串還原之項目(規則 11)使雜湊類與 `fsSyncFolder` 每次皆為 `ENOENT`,訊息不指出是哪一項(列舉類之結果中名稱含 U+FFFD 者即是),須先改名;`fsTask` 不通報該檔;⑦他程式不斷產生又移除暫存檔之資料夾,`fsSyncFolder` 有項目將刪除時,再列舉 5 次仍不足兩次有效者以 `ENOENT` 失敗,稍後再試即可.

## R-FS-JSON-STATE-01 `fsReadJson` 之失敗種類 `state`: 只有 `'missing'` 可當成沒有資料

- **依據**: 使用端讀設定檔或狀態檔時,多處各自以錯誤碼與訊息分辨「不存在」「內容毀損」「暫時讀不到」;分錯時以預設值繼續,下一次存檔即覆寫原檔(晚於 1.9.128).
- **規則**:
  1. `fsReadJson`、`fsReadJsonCore`(同步與 `useSync: false` 皆同)之失敗結果為 `{ error, state }`;`error` 之內容不變,成功之結果不帶 `state`.
  2. `'missing'`: 錯誤碼為 `ENOENT` 或 `ENOTDIR`(檔案或其上層不存在,或上層是檔案;懸空連結跟進不到者亦同).`'corrupt'`: 讀得內容而 `JSON.parse` 失敗,含空檔.`'invalid'`: 相依無效(2026-12-29)與路徑無效(非字串、空字串、含 NUL;2026-12-30),重試無用.`'unreadable'`: 其餘(路徑為資料夾、無權限、被占用等).
  3. 判不出者歸 `'unreadable'`,不歸 `'missing'`(R-FS-STATE-01).
  4. (晚於 1.9.137)`opt.parse` 為取代 `JSON.parse` 之解析函數(如 JSON5),收去除 BOM 後之文字,回傳值(含 `null`)即結果:
     - 給了而非函數(含讀取拋錯)為 `'invalid'`,不讀檔,也不改用 `JSON.parse`;回 Promise 者亦為 `'invalid'`,其後之拒絕不成為未處理之拒絕.
     - 拋錯或回 `undefined` 為 `'corrupt'`: `error` 為訊息固定之 `SyntaxError`,帶 `code: 'E_PARSE'`,可得行列時另帶 `lineNumber`、`columnNumber`(自 1 起之整數;取自原錯誤之同名鍵,或其訊息結尾之 `(line L column C)`).原錯誤之訊息可能含檔案內容(如密碼),故不放入訊息,也不附 `cause`,只交診斷出口.
     - 未給者之結果與改前相同,不帶 `code` 與行列.
- **站點**: `src/fsReadJsonCore.mjs` 之 `fsReadJsonCore` 與其 `parse`(`fsReadJson` 經之);讀 JSON 而不經此二函數者不在此限.
- **測試**: `test/fsReadJsonCore.test.mjs` 案名以 `state` 起首之兩案(錯誤碼全集、實體檔案系統);`test/fsInvalidPath.test.mjs` 之兩站點;`test/fsUseSyncInputs.test.mjs` 之 `fsReadJsonCore`(`opt.useSync` 逐輸入表).
- **變更紀錄**: 2026-12-27 新建(破壞性變更第 189 項: 失敗結果多一鍵).2026-12-30 wc1966: 路徑無效者改為 `'invalid'`(第 230 項).2027-01-02 wl2135b 增規則 4(測試 `test/fsReadJsonParse.test.mjs`).

## R-FS-WINNAME-01 建立類函數於 Windows 拒收其他程式無法開啟或刪除之名稱

- **依據**: Node 以長路徑形式開檔,可於 Windows 建出名為 `NUL`、`a.`、`a `(結尾空白)之項目,其後檔案總管、`del` 與多數程式打不開也刪不掉.
- **規則**:
  1. 字面判定與訊息之單一實作為 `src/_winNameRule.mjs`(`hasBadWinName(fp)`、`msgWinName(name)`;只匯入 `_winDevName`,2026-12-27 自 `_chkFsWinName`、`_fsParentDir`、`_fsLink` 移出,使 `getOptReader` 之匯入閉包可用之而不成循環).寫檔函數之入口經 `src/_chkFsWinName.mjs` 之 `chkFsWinName(fp, name, { path })`,回說明字串或 `null`;使用端先行檢查者用 `chkPath` 之 `opt.winName`(R-CHKPATH-01 規則 6),兩者共用同一份.只依字面、不取狀態;只在 Windows 語意下判定(`_fsParentDir` 之 `getRule`:依 `opt.path` 之 `sep`,未給、讀不到或不是字串者依執行平台),其他平台一律不判定.
  2. 任一段符合下列之一即拒收:以點或半形空白結尾(含整段為空白);為保留裝置名(`isWinDevName`)且不含點.含副檔名之保留名(`con.txt`、`con.zip`)允許.
  3. 分段前去除 `\\?\`、`\\.\`、磁碟代號與 UNC 之伺服器名、分享名;`.` 與 `..` 只看字面消去(`a./../b.txt` 只剩 `b.txt`),`\\?\` 寫法不消;每段取第一個冒號之前之部分(資料流寫法).名稱前沒有其他段之 `..` 不影響判定.本機具名管道整條不判定.
  4. 訊息為 `invalid <參數名>: must not contain a name that is reserved on Windows or ends with a dot or space`,屬引數無效(R-FS-STATEERR-01 規則 1 之字串;`fsDownloadFileVerify`、`fsEnsureBins` 為 `E_ARG`,`fsBuildWriteStreamText` 之 `create` 為 `EINVAL` 之 Error〔R-FS-WRITE-DRAIN-01〕).於相依檢查之後、取狀態與建立之前判定,不依該項目是否已存在.
  5. 例外 `fsCleanFolder`:既存之此類資料夾仍可清空,不存在而要建立時才由 `fsCreateFolderCore` 判定.
  6. 只在對外函數之入口判定一次;內部之 `createFolderRaw`、`mkdirDeep` 不判定.
  7. 不適用: 讀取、刪除、複製與改名之來源(既有之此類項目須能讀出、改名與刪除)、複製或同步之樹內項目、`opt.backupName` 與 `fsEvem` 之事件名(現行已較嚴)、`fsChkFileTarget` 之最末段(維持較嚴,含副檔名之保留名亦拒)、瀏覽器下載之檔名(由瀏覽器自行改名).
  8. (2026-12-30,晚於 1.9.131;使用端回報)**無法如字面建立之名稱同在入口拒收**,判定同 `chkPath` 之 `opt.file`、`opt.winName`(R-CHKPATH-01 規則 5、7、8),單一實作亦為 `_winNameRule`(`msgLone`、`badCharAt`、`msgBadChar`):
     - **孤立之代理碼元,各平台皆拒收**: `invalid <參數名>: must not contain a lone surrogate`.系統以 U+FFFD 存檔,兩個不同之路徑會落在同一檔而皆回成功.
     - **Windows 語意下任一段含控制字元(0x00～0x1F)或 `<>:"|?*` 者拒收**(分段與除外者同規則 3): 路徑為檔案且在最末段者 `invalid <參數名>: must be a file path`,其餘 `invalid <參數名>: must not contain a parent folder name with control characters or <>:"|?*`(資料夾類參數之最末段亦用此訊息).改前多為寫出時之 `ENOENT`;惟含冒號者(`a.txt:1`)寫入 `a.txt` 之資料流而回成功,原子寫入則為 `EINVAL` 並留下空的 `a.txt`.
     - **次序**: 受保護路徑(R-FS-PROTECTED-01)→ 孤立代理 → 規則 2 之名稱 → 最末段之字元 → 上層段之字元.`chkPath` 給 `file` 者同此次序,惟其最末段另套較嚴之 `isFileName`.`chkPath` 只給 `winName` 者拒收之名稱與本條恰同(孤立代理除外,須另給 `wellFormed`;2026-12-31 起含最末段之字元,R-CHKPATH-01 規則 6).
     - `genTmpFilePath` 只於 `opt.reserve: true`(會建立檔案)時對 `opt.fd` 判定本項;`opt.fd` 為既存之資料夾,故不套規則 2.
- **站點全集**(27 個建立類函數、`fsChkFileTarget` 與 `genTmpFilePath`〔只規則 8〕,皆已套;`chkFsWinName` 27 檔 31 處):

| 參數 | 函數 | 判定所在 |
|---|---|---|
| `fp` | `fsWriteText`、`fsWriteJson`、`fsWriteTextAtomic`、`fsWriteBufferAtomic`、`fsCreateFile`、`fsAppendLine` | `fsWriteTextCore`、`fsWriteJsonCore`、`_fsWriteAtomic`(兩函數共用)、`fsCreateFileCore`、`fsAppendLineCore` |
| `create` 之 `fp` | `fsBuildWriteStreamText` | 同檔 |
| `fpTar` | `fsCopyFile`、`fsCopyFileSafe`、`fsCopyFolder`、`fsCopyFolderSafe` | 各 Core |
| `fpOut` | `fsMergeFiles`、`fsDownloadFile`、`fsDownloadFileVerify` | 各 Core |
| `fpNew`、`fdNew` | `fsRenameFile`、`fsRenameFileSafe`、`fsRenameFolder`、`fsRenameFolderSafe` | 各 Core |
| `fd` | `fsCreateFolder`、`fsCleanFolder` | `fsCreateFolderCore`(兩函數共用) |
| `fdTar` | `fsSyncFolder` | Core |
| `fdSrc`、`fdTar` | `fsTaskCp` | 同檔(2 處) |
| `opt.fdStorage`、`opt.fdLog`、`opt.fd` | `fsTask`、`fsSrlog`、`fsEvem` | 同檔 |
| `opt.cacheDir`、環境變數 `W_BIN_CACHE`、`opt.pkgRoot` | `fsEnsureBins` | Core(2 處);訊息指出來源: `invalid opt.cacheDir: …`、`invalid W_BIN_CACHE: …`、`invalid opt.pkgRoot: …`,不帶其值 |
| `fileName` | `downloadExcelFileFromData` | 同檔,只在 Node 環境 |
| `fp` | `fsChkFileTarget`(寫入前之檢查,不建立) | `fsChkFileTargetCore`;測試在 `test/fsChkFileTarget.test.mjs` |
| `opt.fd` | `genTmpFilePath`(`opt.reserve: true`) | `src/_tmpPath.mjs`,只規則 8,直接取用 `msgLone`、`msgBadChar` |

- **刻意不套**:

| 對象 | 理由 |
|---|---|
| `execCliJsonFile` 之 `opt.outputPath` | 由子行程寫出,本函數只讀;寫不出者即為讀不到結果檔之失敗 |
| 讀取、列舉、雜湊、刪除、複製與改名之來源 | 規則 7: 既有之此類項目須能讀出、改名與刪除 |
| 複製與同步之樹內項目 | 名稱來自既存之來源;拒收會使整批失敗 |
| `opt.backupName`、`fsEvem` 之事件名 | 已有較嚴之單段判定 |
| 瀏覽器下載之檔名(`downloadFile*`、`downloadExcelFileFromData` 之瀏覽器分支) | 不經本機檔案系統,由瀏覽器自行改名 |

- **盤點指令**: `Grep "\bchkFsWinName\(" src`;新增建立類函數或以路徑為寫入目標之 opt 鍵時須加一列,並於 `test/fsWinName.test.mjs` 之 `SITES` 加一列.
- **測試**: `test/fsWinName.test.mjs`(判定本體;每站 × 名稱 × 末段與中間段 × 相對、絕對與 `\\?\` 寫法;既存之此類項目可讀、改名、刪除、清空;posix 語意之記憶體檔案系統照常建立).
- **已知限制**: ①`fsDownloadFileVerify` 之 `fpOut` 末段含冒號者(如 `a.:s`)仍由既有之「檔名不得含 `:`」先拒收(`must have a file name that does not contain ':'`),訊息不同而代碼同為 `E_ARG`.
- **變更紀錄**: 2026-12-30 ws1973 規則 8(破壞性變更第 233、234 項).2026-12-28 R-FS-LIST-01 增規則 12(第 195 項),R-FS-WINNAME-01 納入快取位置之另兩個來源(第 196 項),R-FS-STATEERR-01 規則 3 增 Blob 讀不完整(第 199 項);2026-12-25 四條新建(破壞性變更第 171～187 項);同日 R-FS-LIST-01 增規則 7～9,R-FS-STATE-01 規則 1 增「先取目標之狀態才建立上層」.
