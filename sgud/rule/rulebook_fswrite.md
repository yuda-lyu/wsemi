# 規則帳本:fs 之原子寫入、附寫與串流

本檔由 `rulebook_fs.md` 於 2026-12-26 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## R-FS-ATOMIC-01 需「寫到一半中止不留半份」之檔案寫入經原子寫入家族(`fsWriteTextAtomic`、`fsWriteBufferAtomic`):暫存檔以排他方式建立加 rename、占用類錯誤有上限重試、不退回就地覆寫、信封式回報、任何失敗路徑清除本次建立之暫存檔

- 單一擁有者: 流程為 `src/_fsWriteAtomic.mjs`(內部,不進 index;774b 起),其 opt 讀取、占用類重試、暫存名、目標種類、暫存檔之清除與收尾為 `src/_fsSafe.mjs` 之單一實作(`readCoreOpt`、`retryBusy`、`tmpPathOf`、`targetKind`、`removeOwned`、`finish`、`newState`、`ownedId`;與 R-FS-SAFE-01 共用).對外 4 函數皆為薄殼: `fsWriteTextAtomicCore`(注入 `opt.fs`)、`fsWriteTextAtomic`(固定內建 `fs`、`path`)、`fsWriteBufferAtomicCore`、`fsWriteBufferAtomic`(R-FS-ATOMIC-02),各恰一次呼叫 `fsWriteAtomic(fp, c, opt, KIND_TEXT|KIND_BUF, fixed)`(Core 之 `fixed` 為 `null`,對外函數為 `{ fs, path }`,不展開 opt).收錄依據 R-SCOPE-01 ②(延伸 `fsWriteText`:其直接 `fs.writeFileSync`,寫到一半中止會留下半份)與 ①(使用端 5 個,Gitea #41).來源: Gitea #41 §3,主控 2026-11-01 裁定收、採 `fs*` 家族之信封慣例(`{ success }`／`{ error }`,不拋錯);Gitea #259(二進位版)與排程第 774 項(774b,2026-12-01:共用流程建於 `_fsSafe`、D9 連結目標拒收、D10 移除 `fallbackOverwrite`、V4 丙).
- 規則:
  1. 流程: ①讀 opt(`readCoreOpt`,規則 5)→ ②`fp`(`chkFsPath`;受保護路徑與以 `/`、`\` 結尾者經 `isProtectedFilePath` 拒收 `invalid fp: must be a file path`,不查狀態,R-FS-PROTECTED-01)→ ③內容(Text 為字串;Buffer 見 R-FS-ATOMIC-02)→ ④相依(R-FS-DEPS-01: `lstatSync`、`mkdirSync`、`writeFileSync`、`renameSync`、`unlinkSync`)→ ⑤目標種類(`targetKind`,不跟進連結: `none`、`file`〔含硬連結〕照常;資料夾、連結〔符號連結、junction、掛載點型目錄連結;D9〕、特殊項目回 `invalid fp: must be a file or not exist`〔代碼: 資料夾 `EISDIR`,連結與特殊項目 `EINVAL`;讀不到狀態者為系統錯誤碼〕,不重試、不建資料夾)→ ⑥上層資料夾(依平台推導,R-FS-PARENT-01;`mkdirDeep(fd, fs)`,上層有一段是檔案者 `ENOTDIR`,已存在之資料夾或指向資料夾之連結不視為錯誤;純檔名推得 `''` 不建立;**`opt.createParent` 為原始布林 `false` 者不建立**〔上層不存在 `ENOENT`、不是資料夾 `ENOTDIR`、讀不到為系統錯誤碼;2026-12-07 ws917a,排程第 917 項第 9 項,gm916b 裁 5〕: 上層須為既存之資料夾或指向資料夾之連結〔`fsIsFolderCore(fd, { fs, followLink: true })`,以 `statSync` 跟進〕,否則回 `invalid fp: must be in an existing folder`〔固定訊息,不帶路徑〕,不建立任何項目、不建暫存檔;此時④之相依另加 `statSync`;未給或非預期之值取預設 `true`〔同前版〕)→ ⑦暫存檔 `<目標>.<pid>-<時間戳base36>-<隨機4碼>.tmp`(沒有全域 `process` 之環境 pid 為 0,ws1526) 以排他方式建立(`writeFileSync(tmp, data, { encoding: 'utf8', flag: 'wx' })`;Buffer 為 `{ flag: 'wx' }`;`EEXIST` 者非本次建立,不經之寫入亦不清除),建立後以 `ownedId`(`lstatSync` 之 bigint `dev`／`ino`)記其識別 → ⑧`commitTmp`(`_fsSafe`,與 `fsCopyFileSafeCore` 共用;外審 sol R11):每次嘗試於 `attempt` 事件之後、`renameSync(tmp, fp)` 之前重判目標種類(非 `none`／`file` 即 `invalid fp: must be a file or not exist`,不重試:Windows 之 rename 遇資料夾、junction 亦回 `EPERM`,不當占用)與暫存檔之識別(被換掉即 `not committed: the temporary file was replaced by another entry`,不就位他方之內容),再改名取代目錄項(目標為他檔之硬連結者只取代此名稱).Buffer 版於⑦之前另重判內容(R-FS-ATOMIC-02 規則 3).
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

## R-FS-ATOMIC-05 原子寫入取代既有一般檔時沿用其權限位元(非 Windows)

- 單一擁有者: `src/_fsKeepMode.mjs` 之 `modeToKeep`、`applyMode`、`setFdMode`(晚於 1.9.136 自 `_fsWriteAtomic.mjs` 抽出,與下載就位共用).
- 規則:
  1. 非 Windows 語意(依 `path.sep`,未給 `path` 者依執行平台)且目標為一般檔、`lstatSync` 給得出 `mode` 者,沿用 `mode & 0o777`;setuid、setgid、sticky 不沿用.目標不存在、不是一般檔、注入之 fs 不給 `mode` 者維持預設;讀不到狀態者拋原錯誤(不得改以預設之較寬權限寫入).Windows 維持原行為.
  2. 暫存檔於建立時即帶 `mode`(`writeFileSync(tmp, data, { flag: 'wx', mode })`),只會較窄不先寬後窄;被 umask 拿掉之位元經描述子補回(`O_NOFOLLOW` 開啟、只改識別相同且 `nlink` 為 1 者).開啟失敗、不支援、注入之 fs 缺方法者照常寫入(權限維持建立時者).
  3. `followLink` 者以連結所指之實際檔為準.擁有者不同而新檔屬呼叫者:照常寫入並沿用位元(擁有者本身不改).
- 站點全集(盤點指令: Grep `src/` 之 `renameSync\(`): 原子寫入家族(`fsWriteTextAtomic(Core)`、`fsWriteBufferAtomic(Core)`,經 `_fsRecord` 之紀錄檔寫入亦隨之)已套;`fsWriteText(Core)`、`fsWriteJson` 為就地寫入,本即保留;`fsCopyFile*`、`fsRenameFile*`、`fsSyncFolderCore` 以來源檔之屬性就位,不套;`fsDownloadFileCore`、`fsDownloadFileVerifyCore` 之下載就位已套(晚於 1.9.136;破壞性變更第 277 項: `fpOut` 為連結者以所指之檔為準;原檔沒有擁有者讀取位元者,`fsDownloadFileVerify` 之暫存檔先帶該位元供重讀核對,更名前去除);`fsEnsureBinsCore` 之快取就位不套(快取內之檔由本套件自己建立).
- 測試: `test/fsWriteAtomicMode.test.mjs`(非 Windows 之各權限值、umask、擁有者不同、連結與懸空、注入 fs 之缺相依;Windows 分支以注入之 `path.sep` 驗不呼叫)、`test/fsDownloadFileMode.test.mjs`(兩個下載函數).
- 變更紀錄: 晚於 1.9.135 新增(破壞性變更見 `rulebook_breaking_211on.md`).

## R-FS-APPEND-LINE-01 逐列累加之文字檔以 `fsAppendLine(fp, text, opt)` 附寫:檔尾缺換行者先補換行,與各列為同一次寫入

- **單一擁有者**: `src/fsAppendLineCore.mjs`(注入 `opt.fs`,選配 `opt.path`);`src/fsAppendLine.mjs` 為薄殼(固定內建 `fs`、`path`,`opt` 只取 `logDetail`、`funLog`).收錄依據 R-SCOPE-01 ①(多個使用端各自寫「看檔尾有無換行再附寫」)、②(延伸 `fsWriteText`).
- **規則**:
  1. **檔尾**: 只看最後一個位元組是否為 `\n`(以 `\r\n` 結尾亦成立;UTF-8 之多位元組字元不含此值).檔案不存在、為空、以 `\n` 結尾者直接附寫,其餘先補 `\n`.寫出之換行一律為 `\n`,不依平台.
  2. **同一次寫入**: 補之換行與本次各列編成一份位元組,只呼叫一次 `writeSync`.不逐列寫,不另寫換行(分次寫則其間中止會留下多餘之空行,他方之附寫亦可能插入其間).以迴圈逐一串接,不經 `Array.prototype.join`:同一行程內之程式改寫該方法時,不得寫出別的內容而仍回成功.
  3. **`text`**: 非空字串(一列)或非空陣列(每個元素一列,須皆為非空字串);任一含 `\r`、`\n` 者整批不寫.每個元素只讀一次,檢測之值即寫入之值;`length` 依 R-ARRAY-LENGTH-01.U+2028、U+2029 不視為換行,照寫(`JSON.stringify` 不跳脫此二字元).訊息: `invalid text: must be a non-empty string or a non-empty array of non-empty strings`、`invalid text[i]: must be a non-empty string`、`invalid text: must not contain a CR or LF character`(元素者為 `text[i]`).
  4. **`fp`**: 無效依 R-FS-INVALID-PATH-01;受保護路徑依 R-FS-PROTECTED-01,**本機之 Windows 具名管道亦拒收**(與 `fsWriteText` 不同: 管道沒有檔尾可讀).已存在者須為一般檔案(跟進連結),開檔前判一次(開啟管道、裝置本身即有作用),開檔後以 `fstatSync` 再判一次(其間可能被換掉): 資料夾回 `EISDIR`(同 `fsWriteText`;Windows 以 `'a+'` 可開啟資料夾,故自行判定),其餘回 `invalid fp: must be a file or not exist`,`code` 為 `EINVAL`;兩者皆為狀態不合,不出診斷.Windows 上 `fp` 為懸空連結者於建立上層與開檔之前回 `ENOENT`,不建立任何項目(`'a+'` 開檔會於連結所指之處建出空資料夾);其他平台經連結建立其指向之檔.
  5. **連結**: 符號連結附寫至其指向之檔;硬連結就地附寫,**不得先移除名稱**(R-FS-HARDLINK-01 只適用於覆寫;附寫須保留原內容,移除後重寫會使各名稱之內容分家).
  6. **檔尾讀不到即不寫**: 讀取失敗回其錯誤碼;讀得 0 位元組(取得大小後檔案被截短),或 `fstatSync` 所回之 `size` 不是大於等於 0 之有限數字(注入之 fs 可不提供)者為 `E_READ_TAIL`.不得當成「有換行」或「沒有換行」而寫入.
  7. **只寫入一部分**: 回 `{ error }`(`E_WRITE_PARTIAL`;原生錯誤為其碼),不截斷(可能刪到他方剛附寫之內容)、不續寫(他方之附寫可能已插入其間).檔案可能留下不完整之末列,下一次呼叫依規則 1 先補換行,其後各列不受影響.
  8. **不拋錯,一律關檔**: 結果物件依 R-FS-RESULT-01,診斷依 R-FS-DIAG-01(label `'[wsemi fsAppendLine] can not append line'`);`E_READ_TAIL`、`E_WRITE_PARTIAL` 非原生錯誤,不淨化、不出診斷.關檔之錯誤只在先前無錯誤時回報.
  9. **檢查順序**: `fp` → `text` → 相依 → 名稱 → 編碼 → 對象之狀態與種類 → 懸空連結(Windows)→ 建立上層資料夾 → 開檔.建立上層資料夾之前任一步失敗時不建立任何項目.
  10. **不提供鎖**: 多個行程同時附寫時可能多出空行或各列交錯,由呼叫端處理(JSDoc 已載).
- **站點與判準**(盤點指令: Grep `src/` 之 `appendFileSync\(|'a\+'`): `fsAppendLineCore` 為唯一實作;`fsSrlog` 之 `appendFileSync` 刻意不套(每則訊息為多列之區塊,內容可含換行,格式不同).新增「逐列附寫」之需求一律經本函數,不自寫檔尾判定.
- **測試**: `test/fsAppendLineCore.test.mjs`(檔尾 11 種 × 一列、三列,各驗內容與 `writeSync` 恰一次;`text` 無效 28 種皆不碰 fs;受保護路徑與管道、資料夾、非一般檔案、開檔前後被換掉;硬連結之 `ino`、`nlink` 與兩名稱內容;符號連結〔記憶體 fs 必跑,實體者無權限建立時略過〕;部分寫入、磁碟已滿、檔尾讀不到、`size` 無效 9 種、關檔失敗、非 Error 之拋出、占用、唯讀、上層為檔案)、`test/fsAppendLine.test.mjs`(範例、與 Core 同結果、忽略 `opt.fs` 與 `opt.path`、診斷出口之 `funLog` 與 `logDetail`),另列於 fsInvalidPath、fsDepsFailClosed、fsDiagOut、fsMkdirChk、fsParentDir、fsResultCause、fsSafeSharedRule、fsWriteTargetSep、fsPipeRemote、fsNoNode、genFspObj 之站點表.指令: `npx mocha --no-parallel test/fsAppendLineCore.test.mjs test/fsAppendLine.test.mjs --timeout 180000`.
- **已知限制**: ①判定檔尾與寫入之間他方仍可附寫(規則 10);②只支援 UTF-8(UTF-16 檔之末位元組不可作此判定);③原檔以 `\r\n` 換行者,新增之列仍以 `\n` 換行;④不呼叫 `fsync`;⑤(2026-12-25 已處置)Windows 保留裝置名與以點、空白結尾之檔名依 R-FS-WINNAME-01 拒收;⑥(2026-12-25 已處置)Windows 之懸空連結見規則 4.
- **變更紀錄**: 2026-12-25 規則 4 增代碼與懸空連結之處置(破壞性變更第 177 項)、規則 9 改為先取對象之狀態再建立上層、規則 2 不經陣列之方法;2026-12-24 新增.


## R-FS-STREAM-DONE-01 以串流寫檔者與以串流讀檔計算雜湊者,成功與失敗皆於檔案關閉後才落定;失敗時讀寫兩端皆銷毀;等待有上限

- **依據**: 寫入流之 `finish` 只代表資料已寫出,檔案於其後才關閉(`close`);讀取流讀畢(`read()` 得 `null`、`end`)時亦仍開著;`destroy()` 只是要求關閉.於此之前即回報完成者,呼叫端隨即改名、移動或刪除所在之資料夾時,Windows 得 `EPERM`、`EBUSY`.發生率約千分之幾至百分之一,次數少時看不到,故以「檔案何時關閉由測試決定」之方式檢查,不以反覆執行偵測.
- **單一擁有者**: `src/_fsStreamDone.mjs`(內部,不進 index): `watchClose`(串流建立後即監看 `close`)、`waitClose`(等關閉,回是否已關閉,不 reject)、`destroyStream`(銷毀串流: 每支只呼叫一次 `destroy()`,呼叫前先掛空的 `error` 監聽,拋錯者略過)、`copyByStream`(以串流複製單一檔案)、`genSettle`(讀檔計算者之落定: 等讀取流關閉後才 resolve 或 reject,只取最先之結果).
- **規則**:
  1. **完成**: 內容全部寫出(`finish`)且寫入流已關閉;有讀取流者亦須已關閉.只讀檔者(計算雜湊): 讀畢且讀取流已關閉;讀畢不自行關閉之串流(`autoClose: false`)由本函數銷毀.
  2. **失敗**: 任一端出錯即銷毀讀寫兩端,兩端皆關閉後才回報.回報最先發生之錯誤: 先記下結果才銷毀,銷毀時才發出之錯誤不得取代之;內容已寫完或讀畢者亦先記下成功才銷毀.
  3. **關閉時才回報之錯誤亦為失敗**: `finish` 之後、關閉之前寫入流出錯者(如網路磁碟於關閉時才回報寫入失敗),不得回報成功.內容寫完之後讀取流之錯誤不影響結果;只讀檔者,讀畢之後之錯誤亦不影響已得之雜湊值.
  4. **已關閉之判定**: 收到 `close` 事件,或 `closed` 屬性為 `true`(每 20ms 查一次;以 `emitClose: false` 建立者只有後者).只認布林值 `true`.
  5. **不得懸置**: 既不發出 `close` 亦沒有 `closed` 屬性者,於寫完或出錯後等滿 5000ms 即落定;沒有 `on` 亦沒有 `closed` 者無從等待,立即續行.`destroy()` 每次都同步再發 `error` 者,錯誤監聽不得與銷毀互相呼叫,照樣以最先之錯誤落定.
  6. **落定時點與拒絕值之形狀無關**: 拒絕值依 R-FS-REJECT-01 規則 1.**原有之次序不變**: `fsBuildWriteStreamText` 之 `create` 仍先於 `end` 落定;診斷(R-FS-DIAG-01)與 `onTrace` 之事件仍於落定之前;`fsMergeFiles` 仍於各切片之內容確實寫出後即刪該切片,不等輸出關閉.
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

- **直接呼叫 `destroy()` 之站點全集**(盤點指令: 於 `src/` 開檔案串流之各檔 Grep `\.destroy\(`,除 `destroyStream` 自身外共 6 處):

| 站點 | 何時銷毀 | 處置 |
|---|---|---|
| `fsDownloadFileVerifyCore` 之 `hashFile` | `for await` 結束、出錯或逾時後,於 `finally`,已包 `try` | 不套: 沒有自行掛 `error` 監聽,不會互相呼叫;結果已先定 |
| `fsEnsureBinsCore` 之 `hashFile` | `for await` 結束或出錯後,於 `finally`,已包 `try` | 不套: 同上 |
| `fsEnsureBinsCore` 之 `concatFiles` | 同上,未包 `try` | 不套: 同上;注入之串流其 `destroy()` 會拋錯者,該錯誤取代結果(原即如此,見已知限制) |
| `fsEnsureBinsCore` 之 `localFetch` | 取消訊號到達時 | 不套: 錯誤由 `Readable.toWeb` 轉交讀取端;取消訊號只觸發一次 |
| `fsGetBinManifestEntry` | `for await` 結束或出錯後,於 `finally`,未包 `try` | 不套: 同 `concatFiles`;本函數只用內建 fs |
| `fsBuildWriteStreamText` 之 `destroy()`(只於給了 `opt.atomic` 時提供) | 呼叫端放棄寫入時;開檔中者待其開啟才銷毀 | 不套: 須以 `ABORT_ERR` 之錯誤銷毀,該錯誤即 `create()` 之 Promise 之拒絕值;error 監聽不再呼叫 `destroy`,不會互相呼叫 |

`execCli`、`execProcess` 銷毀者為子行程之管道,不屬檔案串流,不適用本條.

經 `fsGetFileBasicHashCore`、`fsGetFileXxHashCore` 讀檔者(`fsGetFileHashCore` 之非同步模式、`fsGetFolderBasicHashCore`、`fsGetFilesWithHashInFolderCore`、`fsTreeFolderWithHashCore`、`fsSyncFolderCore`)隨之成立,且逐檔為前一檔關閉後才開下一檔.

- **刻意不套**: 同步讀寫(`copyFileSync`、`writeFileSync`、`readSync` 後 `closeSync` 等返回時已關閉);`fsDownloadFileVerifyCore` 重讀核對逾時者之讀取流(只銷毀不等關閉,否則超出 `totalMs`).
- **測試**: `test/_fsStreamDone.test.mjs`: 以串流之 `opt.fs` 扣住實際之關閉,各站點 ×(成功、寫入出錯、讀取出錯或連線中斷)斷言關閉前未落定(Windows 另核對此時資料夾確實不能改名)、放行後才落定且結果同前;讀取流之關閉被扣住者同;關閉時回報錯誤者為失敗;不表示關閉之寫入流以假時鐘驗 4999ms 未落定、5000ms 落定;`waitClose`、`copyByStream` 之各形態;站點全集.雜湊: 兩支 Core、`fsTreeFolderWithHashCore`、`fsSyncFolderCore`(沒有檔案需要複製、只複製一檔)×(成功、讀取出錯)同上,另監聽器內出錯、先後兩個結果、讀畢不自行關閉、不表示關閉、0 位元組至多塊(含剛好為讀取塊之倍數)之雜湊值.沒有 `closed` 屬性之串流於開始等待之前已關閉者,`copyByStream` 兩端、`fsMergeFilesCore` 兩端、`fsDownloadFileCore`、`fsDownloadFileVerifyCore`、兩支雜湊各有一案(拿掉該站點之 `watchClose` 即轉紅).`destroy()` 每次(及只第一次)都同步再發 `error` 之串流: 全部寫入站點之寫入端與讀取端、兩支下載之回應串流、兩支雜湊,斷言假時鐘不推進即以最先之錯誤落定(拿掉只銷毀一次之記錄、對調先記結果與銷毀之次序、拿掉空的 `error` 監聽,各自轉紅).另 `test/fsMergeFilesStream.test.mjs`、`test/tools/memFsKit.mjs` 之寫入流替身與 `test/tools/fsFailRunner.mjs`、`test/tools/fsHashFailRunner.mjs` 之讀取流替身,於 `end`、`destroy` 之後發出 `close`(替身不發者,各案會等滿 5000ms).指令: `npx mocha --no-parallel test/_fsStreamDone.test.mjs test/fsMergeFilesStream.test.mjs --timeout 180000`.
- **已知限制**: ①不表示關閉之自製串流(讀寫皆然),每檔多等 5000ms(複製資料夾與計算資料夾內各檔之雜湊者逐檔累加);只有 `closed` 屬性而不發 `close` 者(如以 `emitClose: false` 建立),每檔多約 20～30 毫秒;②串流 5000ms 內未關閉者,除 `fsDownloadFileVerifyCore` 外仍依內容是否寫完或讀畢回報,此時檔案可能尚未關閉;③雜湊類之注入 fs 沒有 `createReadStream` 而改以 `openAsBlob` 計算者,無從得知檔案何時關閉,落定當下可能仍開著(Windows 實測: 立即改名所在之資料夾得 `EPERM`,0.1 秒後可以);④上表以 `for await` 讀取而不套者,注入之讀取流以 `emitClose: false` 建立時,或迴圈本體出錯而提前離開時,不等其關閉;⑤`fsEnsureBinsCore` 之 `concatFiles` 與 `fsGetBinManifestEntry` 於 `finally` 之 `destroy()` 未包 `try`: 串流之 `destroy()` 會拋錯者,已讀畢之成功變為失敗(Node 內建之讀取流不拋錯).
- **變更紀錄**: 2026-12-24 新增,同日納入雜湊之讀取流(完成時點變更,見破壞性變更紀錄 `rulebook_breaking_134on.md`);2026-12-25 補規則 2、5 之銷毀次序與規則 7(每支只銷毀一次).

## R-FS-WRITE-DRAIN-01 以串流續寫者提供背壓: `write` 回布林、`drain()` 不 reject,失敗只由 `create` 之 Promise 以 `Error` 交出

- **依據**: `fsBuildWriteStreamText` 之 `write` 原無回傳,寫入快於磁碟者之內容全數積在記憶體;`create` 對無效路徑 reject 字串,而開檔失敗 reject `Error`,呼叫端須分兩種處理(使用端回報;晚於 1.9.131).
- **規則**:
  1. `write(c)` 回 `true` 表示可續寫,`false` 表示待寫之內容已達串流之上限(`highWaterMark`),內容仍已收下,不必重寫.`create` 已失敗者不寫入而回 `true`,使迴圈不會卡在等候;呼叫 `end()` 之後才 `write` 者亦回 `true` 而不寫入,其時 `create` 尚未落定者以 `ERR_STREAM_WRITE_AFTER_END` reject,先前已收下而未寫出之內容可能遺失(本函數原本之行為,屬呼叫端之錯誤,不靜默).未 `create` 即呼叫者照舊同步拋錯.
  2. `drain()` 回 Promise,**不 reject**:不須等候者(未 `create`、已失敗、已 `end`、自上次全部寫出後未曾有 `write` 回 `false`)立即 resolve;其餘於內容寫出、失敗、關閉或 `end()` 時 resolve.每次 `create` 之等候者各自獨立.
  3. 失敗只由 `create` 之 Promise 交出,**一律為 `Error`**: 引數無效者 `code` 為 `'EINVAL'`、訊息為原說明字串;系統錯誤依 R-FS-STATEERR-01.
  4. 用法: `if (!w.write(line)) { await w.drain() }`;待寫之內容不超過上限加最後一次寫入之內容.
- **站點**: `src/fsBuildWriteStreamText.mjs`(已套).同類之 `fsBuildReadStreamText` 未套,另案.
- **測試**: `test/fsBuildWriteStreamText.test.mjs`〈drain〉各案(上限內外之回傳值、3,000 列之待寫量、各時點與各失敗之落定、重複 `create`)與路徑無效之 `EINVAL` 各案.

## R-FS-WRITE-ATOMIC-STREAM-01 以串流續寫而不得留下半份者: `fsBuildWriteStreamText({ atomic: true })` 寫於同夾暫存檔,正常結束才就位

- **依據**: 使用端逐段組出大檔,寫到一半失敗時原檔已被清空;各自以「同夾暫存檔、寫完改名、失敗刪除」實作(2027-01-02 wl2135b,晚於 1.9.137).內容可一次組成字串者仍用 `fsWriteTextAtomic`.
- **單一實作**: 流程於 `src/fsBuildWriteStreamText.mjs`;暫存名、識別、就位與清除用 `_fsSafe` 之 `tmpPathOf`、`ownedId`、`commitTmpAsync`、`removeOwnedAsync`,目標之判定用 `_fsWriteAtomic.resolveTar`,權限位元用 `_fsKeepMode`(R-FS-ATOMIC-05),不另寫.
- **規則**:
  1. 預設 `false`,未給、`undefined`、`null`、`false` 者行為與回傳之鍵不變.給了而不是布林值或讀取拋錯者,`create` 以 `invalid opt.atomic: must be a boolean`(`EINVAL`)reject,不開檔,不改為直接覆寫.
  2. 目標之種類於開檔前判定(不跟隨連結;資料夾 `EISDIR`,連結與特殊項目 `EINVAL`),就位前再判一次;本機具名管道拒收.不建立上層資料夾.
  3. 暫存檔以 `wx` 建立,`open` 時記下識別;就位與清除只認本次建立者.
  4. 檔案關閉後才就位;`create` 之 Promise 於就位後 resolve,失敗者於清除暫存檔後 reject;`end()` 於就位或清除後 resolve.開檔、寫入、關閉、就位任一失敗與 `destroy()` 皆不改變目標.
  5. 就位遇占用類錯誤最多重試 3 次,以計時器等待(不阻塞),不提供次數選項.
  6. `destroy()` 只於給了 `atomic` 時提供(未採暫存檔者原檔於開檔時即已清空,無從放棄): `create` 以 `aborted by destroy`(`ABORT_ERR`)reject,其前已發生或其後才發生之開檔、寫入、關閉錯誤皆不蓋過它;未 `create`、已落定、已開始就位者不動作.可重複呼叫,同一次只掛一組監聽.
  7. **各次 `create` 各自持有其狀態(兩種模式皆然)**: 同一物件於前一次尚未落定時再次 `create` 者(`destroy()` 未等待、開檔失敗、關檔中、就位中),兩次互不影響.串流、失敗、等候 `drain()` 者與工作紀錄皆記於該次之物件(`newCur`),監聽函數只用該次者,不讀各次共用之變數;`write`、`drain`、`end`、`destroy` 對最近一次.
  8. `destroy()` 於開始就位前皆有效,含內容已寫完而檔案正在關閉者(此時串流不再派發 `error`,故於就位前另看 `job.abort`).
- **測試**: `test/fsBuildWriteStreamTextAtomic.test.mjs`(27 案,檔案符號連結與權限位元 2 案於不能執行之平台略過;`test/tools/fsBuildWriteStreamTextAtomicCases.mjs`).
- **已知限制**: ①行程於結束前被強制終止者留下暫存檔,目標不變;②不呼叫 `fsync`;③暫存檔清除不了者留下,錯誤物件不另載明;④Windows 之唯讀目標以 `EPERM` 失敗(其他平台會被取代);⑤兩個寫入端同時寫同一目標者,後就位者為準;⑥前一次未 `end()` 即再次 `create` 者,前一次之檔案沒有人關閉,其 Promise 不落定.
- **變更紀錄**: 2027-01-02 wl2135b 新增;非破壞.同輪修正預設模式: 原以各次共用之旗標記失敗、以共用之變數指目前之串流,前一次開檔失敗而未等其落定即再次 `create` 者,後一次之內容可遺失而 `create` 仍 resolve;前一次尚在關檔者,其 Promise 依後一次之檔案落定.沒有此情形者,回傳、落定次序、訊息與檔案內容皆不變.
