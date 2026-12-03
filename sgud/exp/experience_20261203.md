# 累積經驗(2026-11-30 至 2026-12-02)

本檔為 `sgud/exp/experience.md` 於 2026-12-03(ws846)抽出之 6 節(節號與標題不變、內容逐字搬移);索引見 `sgud/exp/experience.md`〈已抽出之舊經驗(索引)〉.

## ws765b 輪(2026-11-30;第 765 項,刪除之 Safe 系改契約與受保護路徑)

- **重現刪除之占用要以不共用之開啟**: Node 之 `openSync(fp, 'r')` 帶共用刪除,他行程之 `unlinkSync` 照常成功;改 `openSync(fp, O_RDONLY | 0x10000000)`(libuv 之 UV_FS_O_EXLOCK)即得 `unlinkSync` EBUSY、`rmSync` EPERM(同 CPython 之 `open()`).放開以「同步寫旗標 → 同步輪詢子行程寫出之已關閉標記」於觀察回調內完成,下一次嘗試必成功,不依等待時間(`test/tools/fsSafeKit.mjs` 之 `holdLocked`).
- **受保護路徑之測試不得用真實 fs**: 變異拿掉保護時,`fsDeleteFolder('..')` 會真的遞迴刪除工作目錄之上層;一律交只記錄之替身並斷言 0 次呼叫,範例與 JSDoc 之示範亦不在測試內以真實 fs 執行.
- **計數守門之語意**: `test/fsRealDirSibling.test.mjs` 以「`withFileTypes` 之列舉次數為 0」證明不列舉上層;新走訪若用 `withFileTypes` 即紅而與上層無關.`rmTree` 改以名稱列舉＋`isRedirectDir`(同 `fsCleanFolderCore` 頂層之既有判定)後通過,且單一判定不分兩種.
- **Node 24 之 `rmSync` 失敗時之內層等待**: 即使 `maxRetries: 0` 仍等約 `retryDelay`(預設 100 ms);自行重試者明傳 `retryDelay: 0`,並以注入之 `rmSync` 記錄引數之案釘住(時間量測不穩).

## ws765c 輪(2026-11-30;第 765 項續輪,非 Safe 之刪除與清空收嚴)

- **「本機 Node 不進入連結」時,端到端不變式以模擬最壞版本之替身驗**: 本機 Node 24 之 `rmSync` 不進入掛載點型目錄連結,修前之實體 fs 案只能以呼叫順序分辨;另以記憶體 fs 包一層「遞迴刪除遇其內之連結即先刪其指向處」之 `rmSync`,斷言指向處不變,修前紅、修後綠,不依賴 Node 版本.
- **變異之間會留夾具**: 部分舊測試把夾具建在工作目錄根(`./_test_fsDeleteFolder` 等),某項變異使其清除失敗後殘留於鏡像根,下一項變異之同一測試因「已存在」而假紅(首跑 C1e 被 C1d 之殘留殺死).變異腳本於每項之前清除鏡像根之 `_test_*` 與 `test/_tmp`(不跟進連結),並看殺死之首案是否與該項變異相關.
- **收嚴刪除之連帶要追到不檢查結果之內部呼叫者**: `fsMergeFilesCore` 合併後以 `fsDeleteFileCore` 刪切片而不看結果,`fsDeleteFileCore` 拒收尾端分隔字元後,Windows 上 `p1.txt/`(`fsIsFileCore` 判為檔案、可讀)合併照常而切片留下;Grep 內部呼叫者並對前後兩版各跑一次探測才看得出.

## ws765d 輪(2026-11-30;第 765 項最末輪,`fsMergeFilesCore` 之切片與輸出)

- **Windows 上原生檔案呼叫一律把 `a.txt/`、`a.txt\` 當成 a.txt**(Node v24.22.1 夾具實測,`/` 與 `\` 皆然): `openSync(…, 'w')`、`writeFileSync`、`appendFileSync`、`createWriteStream`、`truncateSync` 寫入或截空該檔,不存在者建出去除後之名;`unlinkSync`、`rmSync` 刪除;`renameSync` 之來源被移走、目標被取代或建出;`copyFileSync` 之目標被覆寫;`createReadStream`、`statSync`、`lstatSync().isFile()`、`existsSync` 皆視同該檔.故「以檔案路徑為輸入」之函數,只要未在字面上拒收尾端分隔字元,在 Windows 上即作用於去除後之檔.
- **把「受保護路徑」判定套到寫入目標前,先找該函數原即支援之特殊目標**: `isProtectedPath` 把 `\\.\` 起首者全列為受保護,但 `fsMergeFilesCore` 之輸出原即支援本機具名管道(R-FS-SAMEFILE-01 規則 3,`test/fsSameFileSingle.test.mjs` 以真實管道釘住);受影響測試首跑即紅 1 案.寫入目標之判定改為「同一判定、本機具名管道除外」,並以替身案釘住例外與遠端管道照拒.
- **聯集判定套到寫入目標會改到 posix 之既有契約**: R-FS-PARENT-01 規則 1 以 posix 名稱 `a:\`、`\` 等驗「寫到該名稱」,`fsMergeFilesCore` 之輸出套 `isProtectedFilePath` 後改為拒收;改動前 Grep 測試目錄內帶尾端 `\\` 之寫入路徑即可先列出(`test/fsParentDir.test.mjs` 2 案、`test/fsSameFileSingle.test.mjs` 1 案).
- **getter 元素之「檢查之值即使用之值」**: 入口判定讀一次元素、逐片使用時又讀一次;入口通過而使用處之值改為帶分隔字元者,須於使用處以實際之值再判.測試以「開啟輸出時才切換 getter 之回傳值」之替身決定性重現,修前紅(照常合併)、修後綠.

## ws801 輪(2026-12-01;第 801 項,併第 793、792、784、754 項與 snapdom 3.8.3)

- **資料夾之識別(Windows NTFS,Node v24.22.1 實測)**: `lstatSync(p, { bigint: true })` 對資料夾可取非 0 之 `ino`,改名後不變、刪後重建不同,故可比照暫存檔之 `ownedId` 比對.測「清除前被換成另一實體資料夾」不用令 `lstat` 謊報: 於觀察回調之 `attempt`／`retry`(step `cleanup`)事件內,以真實 `renameSync` 移走暫存名並在原名 `mkdirSync` 他方之資料夾(含檔與子夾),修前即被遞迴刪除(紅)、修後留下且入 `leftovers`;fail-closed 案以只對暫存名(`.<pid>-<base36>-<4碼>.tmp`)與目標路徑之 bigint `lstat` 回 `ino: 0n` 或拋錯之替身注入,其餘照實體 fs.
- **識別要在「判定」之當下記,不在「使用」之後記**: 初版於舊目標移開後才記 `dev`／`ino`,內部複審(sonnet,唯讀)指出判定種類之後、移開之前(`fsCopyFolderSafeCore` 為整份複製至暫存資料夾之期間)目標被換成他方之資料夾者,移開後所記即為他方之識別而照刪;改為判定為 `dir` 時即記(`tarId` → `commitFolder` 之 `expectId`),以 `attempt`(step `backup`)事件為注入點補 2 案,「改回移開後才記」之變異被殺.同形之檢查: 凡「先判定、後動作、再清除」者,清除所比對之識別須取自判定之當下.
- **改「無效即改預設」為「給了而無效即拒」時,K3 例外之鍵要最先讀**: 函數其他鍵以 lodash `get` 讀 opt 時,已撤銷之 Proxy 會先在 `get` 拋原生 `TypeError`;把 `rd.strict` 之鍵移到其他鍵之前,opt 本身之判定(`invalid opt: must be a readable object`)才先於任何原生錯誤.`rd.strict` 之 check 與 `_chkFsPath` 皆判原始字串而重疊,拿掉 check 之變異存活(等價: 非字串改由 `_chkFsPath` 回同一訊息),保留以分層出訊息.
- **自寫判定改共用時,先 Grep 釘住舊判定之測試**: isenum／iseint 之 E7／I8 有一案斷言「讀標籤即拋錯之一般物件整份視為 {}」(舊判定讀 `toString` 而拋錯),改用只看原型之 `isPlainObj` 後此案必紅——依規格改寫為「讀其鍵」並補偽標籤、`arguments`、仿 `Object.prototype` 之原型三種新案(後者行為反向: 原讀鍵 → 視為未給).
- **子代理之盤點「待人工確認」者要自己核**: 下游盤點以未加字界之 `fsEvem|fsSrlog|fsTask` 搜得 w-data-scheduler 3 檔,實為 `fsTaskCp`(本輪未改);下游處數寫入帳本前以 Grep 之內容逐行數(排除註解、變異腳本之字串),初稿憑印象寫之處數有誤.
- **`npm i <名>@<版>` 之連帶**: 依 lockfile 之根項目把 `version` 同步為 `package.json` 之版號(本輪 1.9.88 → 1.9.91,lockfile 原未同步)、補 `package.json` 之檔尾換行;加 `engines` 後以 `npm i --package-lock-only --ignore-scripts` 同步 lockfile 根之 `engines`,其餘不動.

## ws802 輪(2026-12-01;第 802 項,ws801 需裁示 1～5 之落實)

- **fail-closed 只用於不可回復之動作**: 識別取不到時,清除(刪除)不做(fail-closed),但就位與移回(改名)照常而不比對——改名不刪除任何內容,若改名也拒,不提供 `ino` 之檔案系統上複製與取代整個失效;與 774b 之 `commitTmp`(`st.tmpId` 為 null 時不比對)一致.此決定以「識別取不到時照常改名」之守門案釘住(修前亦綠),「null 即拒」之變異被殺.
- **把「取不到即不刪」推到暫存檔前,先補「中途失敗」之識別**: 原子寫入之 `writeFileSync`(`wx`)或複製之 `COPYFILE_EXCL` 中途失敗時,原本 `tmpId` 從未記錄(只在成功後記),若直接改為 `requireId: true`,半份之暫存檔會一律留下;於非 `EEXIST` 之失敗當下以 `ownedId` 記識別(未建立者為 null,清除時判為不存在而無殘留),既有之「半份暫存檔被清除」案即成為此路徑之守門(拿掉此記錄之變異被殺).
- **既有測試夾具會選錯對象**: `swapAt` 取 `tmpsIn(d)[0]`,取代(overwrite)之 commit／restore 時暫存資料夾與移開之舊目標同時存在而皆為暫存名,須依內容挑選(暫存資料夾內有 `a.txt`、舊目標內有 `old.txt`);新案另寫 `swapOf(…, want)`.
- **`isAbsolute` 只在部分路徑被呼叫**: `_isPathInside` 對 `relative` 之結果為 `''` 或以 `..` 起首者直接回 false,不呼叫 `isAbsolute`;「方法拋錯即拋」之案對 `isAbsolute` 只能以在內之路徑觸發,逐方法列觸發之路徑,不一律三種皆斷言.
- **修前紅要以斷言失敗呈現**: 夾具資料夾被修前之 `clear()` 整個刪除時,`readdirSync` 拋 ENOENT 而非斷言失敗;列目錄之輔助改為不存在回 null,使修前紅 32/32 皆為 `AssertionError`.新 describe 誤寫在檔尾另一 describe 之內(標題被併入他節),以腳本只搬移並去 4 格縮排移為頂層.

## ws805 輪(2026-12-02;第 805 項,ws802 需裁示 1、2、vws802 注記 N1、df795c 回饋)

- **改名至共用路徑之每一步都要重判,不只 commit**: 只在 commit 前重判目標種類時,取代(overwrite)之情形 commit 失敗後之 restore 會把移開之舊目標改名回目標——目標已被他方放入檔案者,Windows 之資料夾改名照樣蓋掉該檔(role-command-windows §2.6 之實測),②之修正等於只把「蓋掉他方之檔」由 commit 移到 restore.同類判準為「rename 之目的為他方可寫入之路徑」: commit 與 restore 皆是;backup 之目的為本次新取之暫存名,列已知限制.
- **重判之錯誤訊息取「呼叫端入口之同一組」**: `commitFolder` 共用而訊息依函數(`fpTar`／`fdNew`)與 `overwrite` 不同,由 Core 傳 `tarMsg(種類)`,入口之判定亦改經同一函數(單一來源);其間出現之實體資料夾不取代(非本次判定、未移開之目標)而回「不得已存在」.
- **兩項檢查之先後是規格就要有案**: JSDoc 寫了「就位時種類先於識別、移回時識別先於種類」,對調順序之變異無案可殺,補「兩者同時不符」之 2 案後才殺;不寫入規格之先後則不必測.
- **種類判定與識別記錄是兩次 lstat 時,先記識別再判定**: 初版於 `fsIsFolderCore` 判定為實體資料夾之後才 `ownedId`,兩者之間被換成連結者記到的是連結之識別、其後比對相符而被改名(內部複審指出);改為判定之前先記: 記錄後被換掉者,判定看到換入者而拒收,或判定後被換掉而就位前比對不符.以注入之 `lstatSync` 於判定之 lstat(非 bigint)取得結果之後真實換掉原資料夾,「判定後才記」之變異即被殺.先記時須避開判定本身刻意不取狀態之路徑(Windows 具名管道,取 lstat 會耗用連線).
- **「識別記錄之時點」在無事件可掛時以 fs 呼叫為注入點**: 改名版於 commit 前無任何 `attempt` 事件(未取代時),「入口即記」與「commit 前才記」以事件無法區分;以注入之 `lstatSync` 於第一次查目標路徑時(原資料夾已判定、任何事件之前)真實改名移走原資料夾,「晚記」之變異即被殺(§9.2: 於指定 fs 呼叫時做真實操作,不令查詢謊報).
- **轉值之冗餘正規化為等價變異**: `rd.int`／`rd.strictInt` 之 `n === 0 ? 0 : n` 拿掉後全綠——`cint` 本身於回傳前把 `String(r) === '0'` 者設為 `0`(`src/cint.mjs` 之 check -0),探測 7 種 `-0` 寫法皆回 `0`;記為等價(附讀碼與探測),不為它補案.
