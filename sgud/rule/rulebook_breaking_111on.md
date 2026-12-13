# 規則帳本(破壞性變更紀錄,第 111 項起)

本檔自 `sgud/rule/rulebook_breaking_102on.md`(約 25.8KB,第 110 項後封存)之後另開(2026-12-04 ws895);各項依項號續排,索引見 `sgud/rule/rulebook_breaking.md`.收錄範圍同 `_102on` 檔首.

111.(2026-12-04,ws895,排程第 895 項併第 890、876 項;規則見 `rulebook_optext.md` R-OPT-EXT-01;1.9.100 之工作樹)舊 → 新:
   - **①`execCli` 之 `opt.validate` 規則 `min:N`(收嚴,破壞性;使用者 2026-11-02 之定)**: `isnum` 判定後 `cint` 取值(`min:-3` 恆通過、`min:0x2`、`min:1.5` 以 2 計)→ `N` 須為 `iseint`(`use: 'count'`)之有效整數,否則規則本身無效、每次驗證皆失敗(`OUTPUT_VALIDATION_FAILED`),同 `min:abc`.規則由新匯出之 `buildOutputValidator` 擁有.下游盤點(全部自有套件之 `src`、`test`、`toolg`、`tools`、`server`,163 套件 8070 檔): 使用 `min:` 之呼叫皆為 `min:100`、`min:100000`,不受影響.
   - **②`getFileType`／`getFileAccept`**: `css`、`js`、`mjs`、`cjs`、`map`、`webmanifest` 由 `null` → 列物件;`getFileAccept()` 195 → 201 列,`getFileAccept('group')['']`、`('exec')['']`、`('acp')` 各增成員.
   - **③秘密清單中之 `{ value, label }` 物件項**(`maskDiagText` 系): 由略過(不遮)→ 遮罩並以標籤取代(遮得較多).
   - **④`execCli` 結果**: 有輸出因 `maxBuffer` 被丟棄者多一鍵 `truncated: true`(其餘鍵與值不變;未丟棄者結果形狀不變).
   - **不變**: 其餘新增之 opt 未給時,各函數之回傳值、訊息、事件與時序不變(B1～B10、B12～B13、B15、B17;見 R-OPT-EXT-01).
112.(2026-12-04,ws895b,排程第 895 項續;規則見 `rulebook_exec.md` R-EXEC-FAIL-01 規則 6;與第 111 項同一次發布)舊 → 新:
   - **`execCli`／`execCliSession`／`execCliJsonRpc`／`execCliJsonFile`／`execCliCore.buildSpawnArgs`(Windows)之批次檔解析**: 子進程 env 有大小寫不同之同名變數(`PATH`、`NoDefaultCurrentDirectoryInExePath`)並存時,取插入序第一個 → 取字典序第一個(同 Node 傳給子進程者).例: `opt.env = { Path: a, PATH: b }` 之 `x.cmd` 由 `a` 解析(子進程卻拿到 `b`)→ 由 `b` 解析;字典序第一個之值為 `undefined` 者視為未設定.只有一種寫法者、env 不可讀者行為不變.
113.(2026-12-04,ws907,排程第 903 項併第 907 項;規則見 `rulebook_proc.md` R-ENV-CASE-01;1.9.101 之工作樹)舊 → 新:
   - **`fsEnsureBins`／`fsEnsureBinsCore`／`fsEnsureBinsBudget`(僅 Windows)之 `opt.env`**: 只認與變數名完全相同之鍵 → 鍵名不分大小寫(`W_BIN_CACHE`、`W_BIN_MIRROR`、`W_BIN_OFFLINE`、`SystemRoot`、`COMPUTERNAME` 等).例: `opt.env = { w_bin_offline: '1' }`(如以 `{ ...process.env }` 展開而變數以小寫設定者): 舊=照常連網下載;新=離線(缺檔以 `E_OFFLINE_MISSING` 拒絕),鏡像與快取位置亦依其值.原名一律先直接取值(含繼承與不可列舉者,同舊);僅原名之自有可列舉鍵不存在時才取大小寫變體(多個並存取字典序第一個,同 Node 傳給子行程者).其他平台、`opt.env` 未給之行為不變;`opt.env` 讀取拋錯同舊以 `E_ARG` 拒絕.
   - **非破壞,新增**: `pmRetry`、`isPidAlive`、`execProcessList`、`execProcessListSync`(R-PM-RETRY-01、R-PROC-ALIVE-01、R-PROC-LIST-01).
   - **下游影響**: 以 `opt.env` 注入且依賴「他種大小寫不生效」之使用端無已知者;各套件之離線守門以此函數者,行為由「可能連網」改為離線,不需改碼.
114.(2026-12-07,ws917a,排程第 917 項;規則見 `rulebook_fsentry.md` R-FS-ENTRY-01 規則 2、R-FS-INSIDE-01,`rulebook_fssafe.md` R-FS-SAFE-01 規則 14;1.9.104 之工作樹)舊 → 新:
   - **①判定函數之 lstat 錯誤(第 3 項,ds916 回饋 #10)**: `fsIsFile`／`fsIsFolder`(含 Core)於 `lstatSync` 拋出不存在(ENOENT、ENOTDIR)以外之錯誤(EPERM、EACCES、EBUSY 或注入之 fs 拋出之任何值)而 `statSync` 可取得時,照拋 `lstatSync` 之錯誤(Node 原生錯誤之訊息帶路徑)→ 回 `false`(項目本身之種類判不出,依「只認項目本身」為否;`statSync` 亦失敗者同舊回 `false`).**波及以之為前置檢查之函數**(同一情境,即該項目之 lstat 失敗而 stat 可取得;實務上罕見,多見於注入之 fs): `fsDeleteFile`、`fsDeleteFolder`、`fsCleanFolder`、`fsCreateFolder`(含 Core)由 `{ error: <lstat 之錯誤> }` → `{ error: 'invalid fp: must be a file or not exist' }`／`'invalid fd: must be a folder or not exist'`(不刪、不建);`fsRenameFile`／`fsRenameFolder` → `'invalid fpOld: must be an existing file'`／`'invalid fdOld: must be an existing folder'`;`fsCopyFile`／`fsCopyFolder` → `'invalid fpSrc: must be an existing file|folder'`;`fsSyncFolder` → reject `'invalid fdSrc: must be an existing folder'`;`fsMergeFiles(Core)` 之切片 → reject `'invalid fpsIn[<i>]: must be an existing file'`(寫入流照舊 destroy、不刪任何切片);雜湊族(`fsGetFileBasicHash`、`fsGetFileHash`、`fsGetFileXxHash`、`fsGetFilesWithHashInFolder`、`fsGetFolderBasicHash`、`fsTreeFolderWithHash`)→ reject `'invalid fp: must be an existing file'`／`'invalid fd: must be an existing folder'`;**上層資料夾之判定**(`fsCreateFile`、`fsWriteText(Core)`〔含經之 `fsWriteJson`〕之上層、`fsDownloadFile(Core)`、`fsMergeFiles(Core)` 之輸出夾;外審 sol #14 補列後兩者)由失敗 → 視為不是資料夾而以 `mkdirSync(recursive)` 建立(已存在者無作用),其後照常寫入、下載或合併.另(同輪外審 sol #10): 注入之 fs 所回之狀態不合(非物件、`isFile`／`isDirectory` 非函數或拋錯、`size` 拋錯)者 `fsIsFile`／`fsIsFolder`(含 Core)由拋 `TypeError` 或原錯誤 → `false`.訊息皆為固定字串、不帶路徑(原為帶路徑之原生錯誤或注入之值).釘住舊行為之測試已改(RO31～RO36、RO38、CF05、CF06、CD04、CD06、SY06、DL08、BH09、BH10、FH05、XH09、XH10、FW07、GB08、TW06;`fsMergeFiles` 之「切片檢查拋出值之轉換」改注入於讀取流以保留 R-CODEC-ERR-01 之 2 之覆蓋,另增 9 案釘新行為).
   - **②暫存名截短(第 4 項,dp916 回饋 #9)**: 原子寫入家族、`fsCopyFileSafe`、`fsCopyFolderSafe`、`fsDownloadFile(Core)` 與 `commitFolder` 之暫存名 `<目標名>.<pid>-<時間>-<亂數>.tmp` 最末段逾 255 UTF-8 位元組者,目標名之部分依碼位自頭保留而截短(原照接,目標名約 230 字元以上時暫存名逾檔案系統之一段上限,寫出失敗).**使用端以「目標名 + `.`」前綴比對暫存檔者**(清殘留、忽略清單)於長檔名時比對不到,改以尾段 `.<pid>-<base36>-<亂數>.tmp` 比對;短檔名之暫存名不變.
   - **③`isPathInside` 收 `\\?\`(第 5 項,dp916 回饋 #10)**: Windows 語意(`path.sep` 為反斜線)下,`\\?\C:\…`、`\\?\UNC\srv\share\…` 先去掉前綴再判定 → 與 `C:\…`、`\\srv\share\…` 同結果(原當成另一個根,一律為外;例 `isPathInside('C:\\x', '\\\\?\\C:\\x\\y')` 由 `false` → `true`);posix 語意不變.另增 `opt.real`(真實位置判定,預設 `false` 不變;同輪外審修正: posix 語意之 `..` 由實際位置解析、經懸空連結者拋 `invalid opt.real: …`、具名管道不取實際位置、相依增 `lstatSync`,皆為新功能之內,無舊行為).
   - **非破壞,新增**: `fsIsSameFile`／`fsIsSameFileCore`(R-FS-SAMEFILE-01 規則 9);`fsIsFile`／`fsIsFolder` 之 `opt.followLink`、`fsIsFile` 之 `opt.minSize`、`fsCreateFolder` 之 `opt.followLink`(R-FS-ENTRY-01 規則 2a);`chkPath` 之 `opt.file`(R-CHKPATH-01 規則 5);`fsEnsureBins` 錯誤物件之 `rejectText`(R-BIN-ENSURE-01 規則 23);`fsWriteTextAtomic`／`fsWriteBufferAtomic` 之 `opt.createParent`(R-FS-ATOMIC-01).未給時行為同舊.
   - **下游影響**: ①依賴「判定函數拋出 lstat 錯誤」之使用端無已知者(本庫內之呼叫端已列於上);②以前綴比對暫存檔之使用端,本輪報告〈下游待辦〉列出;③以 `isPathInside` 判 `\\?\` 形式而依賴其為外者無已知者.
115.(2026-12-07,ws917b,排程第 917 項 b 輪;規則見 `rulebook_random.md` R-PRNG-01 規則 5、`rulebook_fssafe.md` R-FS-SAFE-01 規則 14;與第 114 項同一次發布)舊 → 新:
   - **①`randomIntRange`／`randomIntsNdpRange` 多收 `opt`(第 3、4 個引數)**: 原不讀該位置之引數(多給之引數被忽略)→ 給了而非一般物件(陣列、字串、數字、布林、函數、類別實例、自訂原型之物件)或不可讀(已撤銷之 Proxy)者 `throw Error('invalid opt: must be a readable object')`;`opt.random` 給了而非函數者 `throw Error('invalid opt.random: must be a function')`.`undefined`、`null`、`{}`、無 `random` 之一般物件之結果與亂數耗用同舊(對拍見 R-PRNG-01 規則 5 之測試).**只影響多給引數之呼叫**(如以 `arr.map(randomIntRange)` 一類把索引、陣列傳入者:`randomIntRange(v, i, arr)` 之第 3 引數為陣列而拋錯;舊版忽略).
   - **②`fsDownloadFileVerify(Core)` 之 `.part` 暫存名截短**: 同第 114 項②,暫存名 `<目標名>.<pid>.<12 位 16 進位>.part` 最末段逾 255 UTF-8 位元組者目標名之部分依碼位自頭保留而截短(原照接,長檔名寫出失敗);以「目標名 + `.`」前綴比對 `.part` 者於長檔名時比對不到,改以尾段比對;短檔名不變;截短後與目標名相同者再少保留一個字元(暫存檔不會是正式檔).
   - **非破壞,新增或只改文件**: `randomIntRange`／`randomIntsNdpRange` 之 `opt.random`(給了時之取值方式為新功能;給了時個數須為安全整數,兩函數皆同);`getEnvValue` 之 `opt.keepUndefined`(預設 `false` 同舊);`getOptReader` 之轉值不經 `cint`(值同舊,只影響打包內容);`execCli` 之 `truncated`、`round` 之半位、`pmKeyMutex` 之計時器與時序只改 JSDoc 與 README.
   - **下游影響**: ①以 `map`／`forEach` 直接傳入 `randomIntRange`、`randomIntsNdpRange` 者無已知者(盤點由主控跨套件執行,見本輪報告〈下游待辦〉);②同第 114 項②.
116.(2026-12-08,ws920a,排程第 920 項;規則見 `rulebook_chk.md` R-CHK-VALUE-01、`rulebook_fsentry.md` R-FS-ROOT-RECHECK-01、`rulebook_diag_ext.md`〔R-DIAG-01 之原型存取器〕)舊 → 新:
   - **①移除 `verifyValue`(子項 2,原則 14 不保留相容)**: `verifyValue(value, type, opt)` 不再匯出.改用 `chkValue(v, kind, name, opt)`(回 `{ ok, v, keep, msg }`,`err` 即 `!ok`、`errmsg` 即 `msg`、`value` 即 `v`;`v` 與舊 `value` 之差異: 數字類回轉換後之數字〔舊版保留有效之數字字串如 `'12'`〕,無效時為 `undefined`〔舊版為 `''`、`0` 或 `null`〕).型別對照: `'isstr'` → `'S2'`;`'isnum'` → `'N2'`(較嚴: 不收 `Infinity`、`'0x10'`、`'Infinity'`);`'isp0num'` → `'N2', { min: 0 }`;`'isn0num'` → `'N2', { max: 0 }`;`'isint'` → `'N2', { int: true }`;`'ispint'` → `'N2', { int: true, min: 1 }`;`'isp0int'` → `'N2', { int: true, min: 0 }`;`'isnint'` → `'N2', { int: true, max: -1 }`;`'isn0int'` → `'N2', { int: true, max: 0 }`;`'any'`(數字或任意字串)→ `typeof v === 'string' || chkValue(v, 'N3', name).ok`(較嚴: `Infinity` 與包裝物件無效);`'custom'` 與以函數為 `type`(舊版回 `type(value)` 為 `value` 且不失敗)→ 呼叫端自行呼叫其函數;字串 `'isfun'` 原即非有效類型(恆回錯誤),無對應(2026-12-08 ws920a 外審 sol #10 更正: 原載 `'any'` → 不檢測、`'isfun'` → `'F1'` 不成立,README 同步).訊息由中文改為 V19 之 `invalid <name>: must be …`.
   - **②根資料夾於列舉時消失或不可讀(子項 5,排程第 982 項)**: `fsTreeFolderCore` 等列舉家族於入口檢查後、首次列舉前之根資料夾重驗失敗,由回 `[]`(視同空資料夾)→ 同步家族拋 `Error('invalid fd: must be an existing folder')`、非同步家族 reject 同字串;子資料夾消失仍略過(回該分支之 `[]`).`fsSyncFolderCore` 之來源或目標列舉失敗由「以空清單比對、可能刪除目標之全部項目」→ reject `invalid fdSrc: …`／`invalid fdTar: must be an existing folder`,不刪不寫.`fsSyncFolderCore` 列舉時子資料夾之取狀態失敗而非不存在(EPERM 等;外審 sol #01)由「當成空資料夾、其後可能刪除目標之對應項目」→ reject `operation failed (code <碼>)`,不刪不寫(內部選項 `strictSub`;對外列舉函數之子資料夾仍略過,不變).
   - **③`maskDiagErr` 之原型存取器(子項 4)**: name、message 只在原型存取器上之錯誤(如 DOMException)含秘密者,由原樣回傳(秘密外洩)→ 回遮罩後之副本(副本以自有資料屬性定義 name、message);不含秘密者仍回原物件.
   - **非破壞,新增或內部**: `chkValue`、`chkValues`(R-CHK-VALUE-01);`j2o`、`o2j`、`cint` 拆為內部本體(`_j2oBase`、`_o2jBase`、`_cintBase`)＋診斷出口,對外行為逐位不變,內部呼叫端改用本體(打包較小);`_rangeVal`、`_maxminsLimits` 經 `_chkNum`(逐位不變).
   - **下游影響**: ①使用 `verifyValue` 者須改用 `chkValue`(盤點由主控跨套件執行,見本輪報告〈下游待辦〉);②依賴「根資料夾消失時列舉回 `[]`」者無已知者;③無.

117.(2026-12-08,ws920b,排程第 920 項 b 輪;規則見 `rulebook_helper.md` R-B64-01、R-GEN-ERR-01、R-TMP-PATH-01、R-STR-ONELINE-01、R-TIME-TZ2MS-01,`rulebook_fspath.md` R-FS-REALPATH-01;與第 116 項同一次發布)舊 → 新:
   - **①`execCliFailDetail` 之大 `n`(非破壞,修正)**: `n` 為大於 4294967295 之安全整數且 stderr 壓行後非空時,由經 `strTruncate` 拋 `invalid maxLen`(違其「永不拋錯」)→ 回完整之壓行後文字;其餘輸入逐位不變(對拍 6038 組).
   - **非破壞,新增**: `isb64`、`genErr`、`genTmpFilePath`、`strOneline`、`fsRealPath`／`fsRealPathCore`、`timeTZ2ms`;內部 `_b64Fault`(`b642u8arr` 改用,訊息逐字不變,對拍 677896 組)、`_tmpName.headBytes`(`tmpNameOf` 改用,對拍 20093 組不變)、`_fsRealLocation`(`_fsOverlap` 改用,對拍不變)、`_tmpPath`.
   - **文件**: `interp1` 之 `px` 元素形式與 `ps` 無效時之回傳形狀、`arrGroupByMaxmin`／`arrLookupByMaxmin` 之「先檢 `maxmins`」、`pm2resolve` 為 `pmConvertResolve` 之別名(行為不變,補測試釘住).
   - **下游影響**: 無破壞;使用端自寫之同類函數可改用(盤點見本輪報告〈下游待辦〉).

118.(2026-12-08,ws920c,排程第 920 項 c 輪、第 1005、998、1004 項;規則見 `rulebook_helper.md` R-NAME-SANITIZE-01、R-URL-HTTP-01、R-ENC-RFC5987-01、R-CSV-QUOTE-01;與第 116、117 項同一次發布)舊 → 新:
   - **①`getCsvStrFromData` 字串儲存格內之雙引號(缺陷修正)**: 原樣寫出(`"5" pipe"`,破壞欄位界線)→ 依 RFC 4180 寫兩個(`"5"" pipe"`).只影響含 `"` 之字串儲存格;`getDataFromExcelFileU8Arr` 之 `fmt: 'csv'` 同.下游若在輸入端自行先把 `"` 寫成兩個者,改用後會變成四個,須移除自行處理.
   - **②`arrGroupByMaxmin`／`arrLookupByMaxmin` 讀取上下限即拋錯者**: 外拋讀取之原錯誤 → 拋固定訊息 `invalid maxmins[i].<鍵>: must be a valid number`;其餘輸入逐位不變(對拍 20000 組).
   - **非破壞,新增**: `sanitizeFileName`、`isHttpUrl`、`encodeRfc5987`;`fsRealPath`／`fsRealPathCore`(第 117 項之新函數,未曾發布)之 `\\?\UNC\` 前綴去除;內部 `_winDevName`(`isFileName` 改用,判定不變,對拍 800044 組;長名稱由平方時間改為線性).
   - **相依**: `diff2html` `^3.4.66` → `^3.5.0`,`strDiffToHtml`、`domCompareText` 之輸出不變(對拍 1842 組).
   - **文件**: `haskey` 以 `in` 判定(含原型鏈),行為不變.

119.(2026-12-08,ws1208,排程第 1014、1012、1013、1009、1010 項;規則見 `rulebook_diag_ext.md`(R-DIAG-01 之原型存取器)、`rulebook_fsentry.md` R-FS-ENTRY-01 規則 3 與 R-FS-INSIDE-01、`rulebook_helper.md` R-CSV-QUOTE-01 與 R-INTERP-XY-01、`rulebook_fsdeps.md` R-FS-DEPS-01 規則 7;1.9.108 之工作樹)舊 → 新:
   - **①`maskDiagErr` 之副本(修正)**: 只在原型存取器上之 `code`、`cause`、`errors`(如 `DOMException.code`),副本上讀取拋 `TypeError` → 為遮罩後之自有資料屬性;不含秘密者仍回原物件.其餘輸入逐位不變(對拍 6035 組).
   - **②`isPathInside` 之缺分享名 UNC(破壞性,Windows)**: `\\?\UNC\伺服器` 去前綴為 `\\伺服器`(解析為本機路徑,`isPathInside('\\?\UNC\srv', 'C:\srv\x')` 為 `true`)→ 原樣、為不同之根(`false`).其餘輸入逐位不變(對拍 163830 組).
   - **③遠端具名管道(破壞性,邊角)**: `\\伺服器\pipe\…`、`\\?\UNC\伺服器\pipe\…`、`\\.\UNC\伺服器\pipe\…`(以 `/` 起首之寫法如 `//伺服器/pipe/…` 只於 win32)由取狀態(會連上對方之管道)→ 同本機管道不取狀態(`fsExists`、`fsIsFile`、`fsIsFolder` 為 `false`,`fsRealPath` 為 `null`);可寫入之路徑不變(`isLocalPipeOut`、`isProtectedPath` 對拍不變).
   - **④`getCsvStrFromData` 非字串格(缺陷修正)**: `String` 包裝物件、`Symbol`(含包裝)之轉出文字含 `,`、`"`、CR、LF 者原樣寫出 → 照字串格加引號、`"` 寫兩個、去換行.其餘儲存格逐位不變(對拍 10184 組).
   - **⑤`interp1` 之重複 x(破壞性)**: 濾除無效點後相鄰兩點 x 相同者照常內插(結果隨點序而定,或 `NaN`)→ `{ err: 'invalid ps[i]: must have a distinct x' }`;不相鄰之重複原即為 `invalid ps: must be monotonic in x`(不變).替代: 呼叫前去除或合併相同之 x.
   - **⑥`interp1` 之欄位讀取(破壞性)**: `keyX`／`keyY` 含繼承之屬性、類別 getter、字串之屬性、元素本身為陣列或函數時之 `length` → 只讀自有屬性.替代: 給一般物件或 `[x, y]`.⑤⑥以外逐位不變(隨機對拍 40000 組,差異全部為重複 x).
   - **⑦`fs*Core` 之 `opt`(破壞性)**: 陣列、函數、類別實例、繼承而來之相依照常採用,getter 拋錯與已撤銷之 Proxy 外拋原錯誤 → 視為相依缺漏,依各家族通道回缺漏之固定說明字串;非一般物件時其他鍵(`useSync` 等)亦不採用.對外函數不變.一般物件與非物件之 `opt` 逐位不變(33 個入口對拍,回傳、fs 呼叫與檔案樹 528 組全同).
   - **下游影響**: ⑤影響以含重複 x 之資料呼叫 `interp1` 之使用端(本輪報告〈下游待辦〉列站點);①為改善;②③④⑥⑦盤點無實質受影響之站點(邊角見報告).

120.(2026-12-09,ws1209,排程第 1024 項第 0 批、第 1025 項;規則見 `rulebook_evem.md` R-EVEM-RAW-01 規則 3、5 與其行為表;1.9.109 之工作樹)舊 → 新(`evEmit` 對 eventemitter3 形狀之事件物件;`evEmitDelay`、`queue`、`fsEvem`、`cache` 等經它派發者隨之):
   - **①通知型監聽器同步拋錯(破壞性)**: 首個拋錯即中止該次派發,其後之監聽器不被呼叫 → 其餘照呼叫.依賴「拋錯即擋下其後者」之使用端改給 `opt.funSettle`(回覆型,仍中止)或把把關併入單一監聽器.給 `funSettle` 者不變.
   - **②原生 Promise 之拒絕(破壞性)**: 不觀察,成 `unhandledRejection` → 由 `evEmit` 通報(`opt.funError`、`error` 事件或 `console.error` 安全摘要),回覆型並呼叫 `funSettle`.預設通報不含堆疊,只靠全域 `unhandledRejection` 監控者收不到;替代: `opt.logDetail`／`opt.funLog` 取細節,或以 `opt.funError` 自行上報.監聽器回傳回覆用或共用之 Promise 者,其業務上之拒絕會被當成監聽器失敗(監聽器改為不回傳它).
   - **③通報次數(破壞性,邊角)**: 每次派發至多一次 → 每個拋出值一次(多個監聽器拋錯即多則).`funSettle` 仍整次至多一次.
   - **④`fsEvem` 本地派發**: 首個監聽器拋錯即中止其餘、async 拒絕成 unhandled → 同①②(皆通知型);收取端 `readEvent` 之 `error` 監聽器亦逐一呼叫.
   - **⑤`domDragPointer` 接手路徑**: 補發之 `free` 之監聽器拋錯成瀏覽器 uncaught、本次 `press` 不發 → 經 `evEmit` 通報(`error` 事件或 `console.error '[wsemi domDragPointer] listener threw'`),照發 `press`.
   - **非破壞,新增**: `evEmit`／`evEmitDelay` 之 `opt.funError`;`isCallbackFun`、`isAbortSignal`.全部監聽器正常時之派發與原生 `emit` 逐位相同(對拍 20000 組).覆寫 `emit`、Node EventEmitter、只有 `emit` 之物件與給 `funEmit` 者行為不變.
   - **下游影響**: 以本輪工作樹疊上使用端之複本實跑,僅 1 案轉紅:某排程類使用端斷言「async 監聽函數之 reject 不攔截、行程以非 0 離開」(② 之舊行為),升版時須翻轉該案並改其說明文件;同類說明(「拋錯者之後之監聽函數不再被呼叫」「reject 不攔截」)另見於相依之使用端.自帶 `funEmit` 派發者與只發 `error` 事件而單一監聽者之使用端不受影響.回覆型而仍直接 `emit` 之站點不因升版改變,須各自改用 `evEmit` 並給 `funSettle`.站點清單見本輪報告.

121.(2026-12-09,ft1209,排程第 1030 項;規則見 `rulebook_evem.md` R-EVEM-RAW-01 規則 3 之回覆型站點;1.9.110 之工作樹)舊 → 新(`fsTask`):
   - **`change` 無監聽器時偵測到變更**: 上鎖並建 `msg.pm`,無人能落定它,鎖永不解、之後之變更皆不派發(含晚掛之監聽器) → 不上鎖、不建 `pm`、不更新紀錄,下一輪再判;監聽器晚掛或 `once`／`off` 之後重掛者,以當下之檔案內容收到該變更.
   - **`opt.onTrace`**: 新增 `skip` 之 `reason: 'no listener'`,該輪不派發;派發前即無監聽器者不通知 `emit`,`emit`(派發前之通知)回調內移除最後一個監聽器者,接著通知該 `skip`.
   - **不變**: 有監聽器時之事件、順序、payload、紀錄檔內容;`fsTaskCp`(實測無懸置、無遺失,不改).
   - **下游影響**: 覆寫回傳事件物件之 `emit` 以接收 `change` 而未掛任何監聽器者,不再被呼叫(盤點之自有套件無此用法,`fsTask` 亦無使用端).

122.(2026-12-09,ft1209b,排程第 1030、1037 項;規則見 `rulebook_diag_ext.md`〔R-DIAG-01 之原型存取器〕、`rulebook_diag.md` R-DIAG-01 規則 8、`rulebook_judge_nothrow.md` R-OPT-READER-01 規則 14;1.9.110 之工作樹)舊 → 新:
   - **①`maskDiagErr` 之原型存取器 `code`、`cause`、`errors`(行為變更)**: 不納入是否須遮罩之判定,只有該值含秘密之錯誤原樣回傳(秘密外洩) → 同 name、message 納入判定: 含秘密、getter 拋錯、原型鏈無從確認者回副本;值無法完整檢查者(二進位、Promise、不透明物件、帶自有存取器、超過深度或節點上限;依自有屬性之同一規則,不含秘密亦然)由原樣回傳改回副本.其餘不含秘密者仍回原物件,惟三鍵之原型 getter 每次呼叫多執行一次(如 `DOMException.code`);以 getter 計次或有副作用者受影響.
   - **②原型存取器回傳或拋出已拒絕之原生 Promise(修正)**: `name`、`message` 之 getter 回之且錯誤置於 `Map` 內者,以及原型 getter 拋出之者,成未處理之拒絕 → 取值時即標記已處理.
   - **③`getDiag` 之 console 出口(行為變更)**: console(被換成非同步記錄器者)回傳之 rejection 成未處理之拒絕(Node 預設結束行程) → 同 `funLog` 之回傳標記已處理;經 `getDiag` 之診斷輸出皆然(含 `evEmit` 之預設通報).依賴全域 `unhandledRejection` 監控非同步 console 之失敗者收不到.
   - **④`fsReadJson` 收 BOM(行為變更)**: 檔首為 U+FEFF 之 JSON 回 `invalid json` → 移除恰一個後解析(同 Node 之 `require`);其他位置不變.
   - **非破壞,新增**: `getOptReader` 之 `rd.strictNum`.
   - **下游影響**(自有套件原始碼之呼叫站點盤點;第三方套件之錯誤類別未盤查):
     - ①`maskDiagErr` 之使用者眾;自有套件中未見以存取器定義這三欄者.第三方之錯誤類別如此且值須遮罩者,使用端拿到副本(原物件之身分、私有欄位不在).
     - ③未見以非同步函數替換 console 者.
     - ④`fsReadJson` 之呼叫站點皆把失敗當作無資料或錯誤處置,未見以「BOM 檔解析失敗」為預期者.

123.(2026-12-09,ft1209c,排程第 1030 項續、第 1038 項 C1、第 1024 項 D2;規則見 R-DIAG-01、`rulebook_umd.md` R-BUNDLE-LOWER-01;1.9.110 之工作樹)舊 → 新:
   - **①`execCliJsonFile` 讀結果檔(行為變更)**: 檔首為 U+FEFF 之結果檔回 `JSON parse failed` → 移除恰一個後解析(同 `fsReadJson`);其他位置不變.
   - **②無效數值設定之 `console.warn`(行為變更)**: 回傳 rejection 之 console 成未處理之拒絕 → 回傳值標記已處理.
   - **③`maskDiagErr`、`maskDiagCopy` 捨棄之原生 Promise(修正)**: `constructor` 查得資料值 `undefined` 者不標記而成未處理之拒絕 → 標記.
   - **④`src/evEmit.mjs` 移除具名匯出 `evEmitCore`**: 移至內部模組 `src/_evEmitCore.mjs`(預設匯出);套件入口本未匯出之,`evEmit`、`fsEvem` 行為不變.以 `wsemi/src/evEmit.mjs` 深層具名匯入者受影響(自有套件原始碼盤點無此匯入).
   - **非破壞,新增**: 對外函數 `isArrOrTypedArr`;打包產物 `wsemip` 增匯出 `getOptReader`、`isPlainObj`,新增 `toolparfor/dist/wpf_evEmit.umd.js`.
   - **下游影響**: ①②③僅使原本失敗或未處理之情形改為成功或已處理.

124.(2026-12-09～10,ws1043b,排程第 1043 項批 1;主控裁示 7;規則見 `rulebook_fsdiag.md` R-FS-MKDIR-CHK-01、R-FS-DIAG-01)舊 → 新:
   - **①建立資料夾失敗之碼(行為變更)**: 修前內部呼叫 `fsCreateFolderCore` 而丟棄其回傳(審計 ws1043a §8,9 檔 12 處),建立失敗被吞——其後之寫檔、複製、改名以非真因之碼失敗(如 `ENOENT`、`ENOTDIR`),`fsCopyFolder(Core)` 之空子資料夾建立失敗被略過而回 success → 經 `createFolderRaw` 拋原錯誤,回建立資料夾之原生碼(`operation failed (code X)`;路徑本身為檔案 `EEXIST`、上層為檔案 `ENOTDIR`、無權限 `EPERM`).涉及之對外函數: `fsCopyFolder`、`fsCopyFolderSafe`(經 `fsCopyFolderCore`)、`fsCopyFile`、`fsCreateFile`、`fsRenameFile`、`fsRenameFolder`、`fsWriteText`、`fsWriteJson`(各含 Core);`fsSyncFolder(Core)`(經 `fsCopyFolderCore`、`fsCopyFileCore` 之複製,外審 C 第 6 條補列);`fsDownloadFile`、`fsMergeFiles`(各含 Core)之 reject 字串內之碼(如 `failed to download: operation failed (code EEXIST)`).同屬此項:注入之 fs 其 `mkdirSync` 失敗、而其後之操作本身可建立上層並完成者(如自行建立上層之 `writeFileSync` 替身),修前成功 → 回 `mkdirSync` 之碼(外審 B 第 11 條;實體 fs 下建立失敗時其後之操作亦失敗);`fsCopyFolder(Core)` 之目標子資料夾建立失敗後不再走入該子資料夾(修前續走,其下於事前核對後才出現之來源連結回 `'invalid fpSrc: must not contain a link'` → 回 `mkdir` 之碼).**不變**: 建立失敗時修前其後照常進行之固定訊息判定仍優先——`fsMergeFiles(Core)` 之「尚不存在之切片與輸出為同一目錄項」reject `'invalid fpOut: must not be the same file as any of fpsIn'`、`fsCopyFolder(Core)` 同步走訪之子資料夾於核對後不再是資料夾回 `'invalid fpSrc: must be an existing folder'`(外審 C 第 6 條);`fsCleanFolder(Core)` 之回傳不變(原已檢查;回到修前之 `fsCreateFolderCore` 呼叫,原生錯誤經內層記下之原錯誤出診斷,外審 B 第 10 條).
   - **②`fsCopyFolder(Core)` 目標之上層為檔案(行為變更)**: 修前已開讀寫兩端串流(皆關閉)後回 `ENOENT` → 不開任何串流,回 `ENOTDIR`.
   - **③注入之 fs 缺 `mkdirSync` 而須建立上層資料夾者(行為變更)**: 修前略過建立而由其後之操作回原生碼 → 回相依說明字串 `'invalid opt.fs: must be an object providing statSync, lstatSync, mkdirSync'`(下載、合併為 reject 字串之內容);不須建立者不檢查(同修前).
   - **④結果物件之回傳值(不變)**: 除上列之碼外,批 1 之 24 檔之訊息字面、`code`、鍵集合逐字不變.
   - **非破壞,新增**: 批 1 之結果物件型函數(Core 12、包裝 12)之 `opt.funLog`(`(label, safe, detail)`)、`opt.logDetail` 診斷出口,預設靜默;原無 `opt` 之包裝 `fsCleanFolder`、`fsDeleteFile`、`fsDeleteFolder`、`fsReadText`、`fsRenameFile`、`fsRenameFolder`、`fsWriteText` 新增選配之末參數 `opt`(只讀此二鍵);`fsCreateFolder(Core)` 之 `opt.funLog` 兼收診斷(原只收 `opt.debug` 警告,呼叫形狀同 `fsWatchFile`);`fsReadJson` 之讀檔失敗亦出診斷(解析失敗原已有).內部具名匯出 `createFolderRaw`(`src/fsCreateFolderCore.mjs`)與內部模組 `src/_fsDiag.mjs`,套件入口皆未匯出.
   - **下游影響**: ①②③只更正原本之誤報或靜默成功;依賴「上層建立失敗時為 `ENOENT`」或「空子資料夾建立失敗仍回 success」者受影響.自有套件原始碼之呼叫站點未於本輪盤查(本套件之測試已同步: `test/fsMsgNoValue.test.mjs`、`test/fsDownloadFile.test.mjs` DL06、`test/fsCopyFolder.test.mjs` CD02、CD02P).

125.(2026-12-10,ws1043c,排程第 1043 項批 2;主控裁示 1～7;規則見 `rulebook_fsdiag.md` R-FS-DIAG-01、`rulebook_diag.md` R-DIAG-01 規則 8)舊 → 新:
   - **①Safe 6 對與原子寫入 2 對之 `opt.funLog` 語意擴大(行為變更)**: `fsCopyFolderSafe`、`fsCopyFileSafe`、`fsDeleteFileSafe`、`fsDeleteFolderSafe`、`fsRenameFileSafe`、`fsRenameFolderSafe`、`fsWriteTextAtomic`、`fsWriteBufferAtomic`(各含 Core)之 `opt.funLog` 修前只於 `opt.debug` 為 true 時收警告 `(msg, { fn, reason, key })` → 另於 Node 原生錯誤被淨化為 `operation failed (code X)` 時(不需 `opt.debug`)以 `(label, { errType, errCode }, detail)` 收診斷(label 如 `'[wsemi fsCopyFolderSafe] can not copy folder'`,detail 為 `{ step, err }`,複製資料夾之 copy 步另帶 `rel`;`leftovers` 中其 error 為被淨化之原生錯誤者每項各一則,固定訊息之殘留不出;funLog 帶 `noDetail === true` 者只收 `(label, safe)`;診斷於檔案作業與清除完成、結果物件定稿之後才送出,funLog 之副作用不影響同次之結果);`opt.logDetail === true` 時寫 `console.log`;皆未給則靜默(同修前).以 `funLog` 收警告而假設「只會收到 `(msg, info)`」者,失敗時會多收到診斷之呼叫(第 2 引數無 `reason`,有 `errType`).原則 14 不留相容.
   - **②opt 之讀取(行為變更)**: 批 2 之 `opt.funLog` 修前只於 `opt.debug` 為 true 時讀 → 於入口一律讀一次(另讀 `opt.logDetail`),順序在既有預讀鍵之後、`debug` 之前;存取器之呼叫次數:funLog、logDetail 各 1 次.`fsCreateFolder(Core)` 之 `opt.funLog` 修前讀兩次(診斷以 `pickDiagOpt`、警告另經 `getOptReader`) → 經同一 `getOptReader` 讀一次(只讀一般物件之自有屬性;對 opt 只判定一次,不另經 `fsDepsOpt`);**讀取之順序與時點**:修前先判路徑與相依、`opt.followLink` 於使用時才讀、`opt.debug` 於路徑與相依檢查之後 → 入口依序讀 `opt.fs`(只 Core)、`opt.funLog`、`opt.logDetail`、`opt.followLink`,其後 `opt.debug`,各一次,皆先於路徑與相依之檢查(路徑無效者存取器亦被呼叫;外審 B(ws1043c) F06,依主控裁示 2 與原則 14 為預期之改變).
   - **③`getDiag` 之 console 出口(行為變更)**: console 拋錯時修前以 `(label, '(unprintable)')` 再呼叫一次 → 不再呼叫(console 至多一次;組引數拋錯者仍以 `(label, '(unprintable)')` 呼叫一次).經 `getDiag` 之出口皆然(含 `evEmit` 之預設通報、R-FS-DIAG-01 之 `logDetail`).
   - **④回傳值(不變)**: 批 2 之訊息字面、`code`、鍵集合、`leftovers` 之結構逐字不變;`fsCopyFolderSafe(Core)` 之複製改經內部之拋原錯誤入口,其錯誤修前經兩層淨化、修後一層,結果相同——**例外**:原錯誤之 `code` 為存取器且首次讀回 `undefined`、其後回錯誤碼者(注入之 fs 才可能),修前第二層判定時淨化,修後只讀一次而回原錯誤本身(不淨化、不出診斷;外審 B(ws1043c) F01,依單一讀取之原則〔R-FS-DIAG-01 規則 2〕不回復兩次判定).
   - **非破壞,修正**: `_pmMarkHandled`(`getDiag` 之 funLog、console 回傳值,`pmMarkHandled` 之各呼叫站點)對 `constructor` 之 getter 拋錯、species 不合之原生 Promise,修前無從標記而成未處理之拒絕 → 標記(暫時之自有資料屬性,掛上後還原;自有 `constructor` 為不可設定而可寫者只暫改其值,外審 B(ws1043c) F09).內部具名匯出 `copyFolderSyncRaw`(`src/fsCopyFolderCore.mjs`)、`_fsDiag.mjs` 之 `fsDiagCtxRd`、`toResultErrorStep`、`_fsSafe.mjs` 之 `resultErrorOf`,套件入口皆未匯出.
   - **下游影響**: ①②只在使用端給了 `opt.funLog` 或 `opt.logDetail` 時可見;③只在使用端替換之 console 拋錯時可見.自有套件原始碼之呼叫站點未於本輪盤查(本套件之測試已同步: `test/fsSafeSharedRule.test.mjs`、`test/fsDeleteFileSafe.test.mjs`、`test/fsDeleteFolderSafe.test.mjs`、`test/getDiag.test.mjs`).

126.(2026-12-13,ws1081,排程第 1081 項①②④⑦⑧⑫;規則見 `rulebook_judge_nothrow.md` R-OPT-READER-01 規則 3、5、8、15～18 與 R-CHKPATH-01、`rulebook_fsentry.md` R-FS-ENTRYKIND-01、`rulebook_port.md`)舊 → 新:
   - **①警告尾巴(行為變更,只改文字)**: `getOptReader` 之 `rd`／`rd.int` 等寬鬆讀取,未給 `defDesc`(含空字串、非字串)時警告結尾 `, using default the default` → `, using the default`;給了非空 `defDesc` 者不變(含恰為 `the default` 者仍為 `, using default the default`);`rd.warn` 自訂警告之結尾不變.以警告全文比對之使用端測試須改字串(自有套件之釘住站點全集見排程第 1081 項報告).
   - **④`rd`／`rd.strict` 之 `check` 非函數(行為變更)**: 修前 `check` 非函數(漏給、傳成值)被當成「檢測未通過」,寬鬆版靜默永遠取 `def`、`rd.strict` 對給了之值拋 `invalid opt.<key>: must be <desc>`;修後於呼叫當下同步拋 `Error('invalid check: must be a function')`(程式誤用,先於 opt 狀態、鍵是否給了、`key` 是否為字串之判定;`rd.int`、`rd.num`、`rd.strictInt`、`rd.strictNum` 之 `check` 為內部,不受影響).依賴「漏給 `check` 而取預設」者(通常為誤用)受影響.自有套件之呼叫站點已盤查(55 個套件、607 站):全部之 `check` 為函數字面、具名函數、工廠回傳之函數或識別字,0 站為非函數;其中 1 站為套件內無呼叫端之轉遞介面,其呼叫端不在盤查範圍.
   - **②(非破壞)** `iseint` 之 `opt.use` 新增 `'listenPort'`(0～65535,監聽埠;`'port'` 仍為 1～65535).既有 `{ use: 'safe', min: 0, max: 65535 }` 之判定結果與 `'listenPort'` 相同,不須改.
   - **非破壞,新增**: `rd.enum`／`rd.strictEnum`(列舉類讀取,規則 15～17)、`rd.strictPath`(路徑鍵之嚴格讀取,規則 18;判定與 `chkPath` 共用內部 `chkPathMsg`,`chkPath` 行為不變)、對外 `fsGetEntryKind(fp, opt)`／`fsGetEntryKindCore(fp, opt)`(以 `lstat` 判一個路徑為 `'file'`／`'folder'`／`'link'`／`'missing'`,不跟進連結,失敗回結果物件,R-FS-ENTRYKIND-01;原刪除類流程之 fail-closed `'link'` 不變).
   - **下游影響**: ①只影響以警告全文比對之測試;④只影響漏給或誤傳 `check` 之呼叫(已盤查,0 站);②③⑦⑧⑫ 為新增.本套件之測試已同步: `test/getOptReader.test.mjs`、`test/getOptReaderEnumPath.test.mjs`、`test/fsGetEntryKind.test.mjs`、`test/iseint.test.mjs`、`test/_numRange.test.mjs`.
