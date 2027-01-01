# 規則帳本(輸出檔路徑之事前檢查)

2026-12-16 新建(ws1272);既有 `rulebook_fs*.md` 多已超過 30KB,故另檔.索引見 `sgud/rule/rulebook.md`.

## R-FS-TARGET-01 輸出檔路徑之事前檢查: 一個公開判定,回傳固定訊息,只依當下狀態,判不出者不放行

- **依據**: 多個使用端各自寫「這個路徑能不能寫出輸出檔」之判定(常見缺漏: 只查是否為資料夾、不查上層、不查懸空連結與特殊項目、不查檔名長度),使用者裁示由本套件提供一個公開函數(2026-12-16);長耗時工作(下載、轉檔)之前先拒,免做完才於寫檔時失敗.
- **對外介面(使用者裁示,不得自行更改)**: `fsChkFileTarget(fp, name = 'fp', opt = {})` 回傳字串,`''` 為可寫入,否則固定訊息(不回顯輸入值).`opt.nameMax` 預設 `true`.

| `fp` 之狀態 | 回傳 |
|---|---|
| 字面不合(空白、任一段為純空白〔2026-12-24〕、含 NUL、以分隔字元結尾、最末段非合法檔名、裝置命名空間等) | `chkPath(fp, name, { nonBlank: true, file: true })` 之訊息 |
| Windows 上任一段為其他程式無法開啟或刪除之名稱(以點或半形空白結尾、不含副檔名之保留裝置名;2026-12-26) | `invalid <name>: must not contain a name that is reserved on Windows or ends with a dot or space` |
| 最末段檔名超過平台上限(Windows 255 個 UTF-16 碼元;其他 255 個 UTF-8 位元組;`opt.nameMax: false` 不檢查) | `invalid <name>: file name too long` |
| 既存之一般檔,或跟進連結(含 junction)後為一般檔 | `''` |
| 既存之資料夾、指向資料夾之連結、FIFO、裝置檔、socket;目錄項為連結(含 junction)而跟進之 stat 失敗(不論錯誤碼: ENOENT、ELOOP、EACCES、EPERM…) | `invalid <name>: must be a file or not exist` |
| 不存在,且最近之既存上層(跟進連結)為資料夾 | `''` |
| 不存在,且上層為檔案(含間接)、跟進不到之連結(不論錯誤碼)或取不到狀態;或往上到根皆無既存項目 | `invalid <name>: must be under a folder` |
| 本身取不到狀態(stat 或 lstat 拋 ENOENT、ENOTDIR 以外之錯誤,如權限不足、被占用;或回傳不合);上層為連結循環者依上列 | `invalid <name>: must be a file or not exist` |

- **規則**:
  1. **單一實作**: 判定只有 `src/fsChkFileTargetCore.mjs` 之 `chkTargetWith`;公開版 `src/fsChkFileTarget.mjs` 固定內建 `fs`、`path`(不讀 `opt.fs`、`opt.path`),Core 取注入者(R-FS-DEPS-01).提供 Core 之理由: FIFO、socket、裝置檔、ELOOP 與權限錯誤須以注入之 fs 驗.
  2. **順序**: 名稱淨化 → opt(只判定一次)→ 字面(`chkPath`,不查 fs)→ 相依檢查 → Windows 名稱(`_chkFsWinName`,R-FS-WINNAME-01;不查 fs)→ 長度 → 狀態.寫入類函數於相同位置以同一判定拒收,故事前檢查與寫入之結果一致(只判最末段時,`CON/a.mp4` 會通過檢查而於寫檔時失敗).字面不合者不檢查相依;相依缺漏同步拋 `Error`(同 `fsRealPathCore`、`fsGetEntryKindCore`),公開版不拋錯.
  3. **種類判定以跟進連結之 stat 為主**(`_fsLink` 之 `statFollowOrNull`),跟進不到者再看目錄項本身(`statOrNull`);不用 `_fsSafe` 之 `kindOne`(不跟進連結).上層逐層取所給寫法之 `dirname`(不先依字面消去 `..`,惟依規則 10 先行整理),層數以寫法之字元數為上限.
  4. **判不出即拒收**(主控 2026-12-16 ws1273,原則 1 預設拒絕;取代 ws1272 之「判不出 → `''`」): 唯一由跟進失敗而放行者為「目錄項不存在且 stat 回 ENOENT(ENOTDIR)」,往上查上層.原放行使「連結而跟進遇權限錯誤」比使用端既有之判定寬.注入之 `path` 拋錯或回傳不合者(非狀態查詢之失敗,公開版不可能發生)仍回 `''`.本函數仍非寫入保證: 權限位元、唯讀屬性、占用、磁碟空間、整段路徑長度不檢查,上層各段檔名只檢查 Windows 名稱.
  5. `opt.nameMax` 依 K3 以 `getOptReader` 讀,只有原始布林 `false` 關閉.`name` 淨化同 `chkPath`(`_safeText`,64 字元),惟非非空字串者取預設 `'fp'`(K3;主控 2026-12-16 ws1273).
  6. **磁碟根之命名空間寫法改以 `X:\` 查詢**(2026-12-18,第 1350 項):上層回溯中,`path.sep` 為 `\` 時形如 `\\?\C:`、`\\.\C:\` 之磁碟根(`reNsDriveRoot`)於呼叫 `statFollowOrNull`／`statOrNull` 之前改寫為 `C:\`(`queryPath`):原 `statSync('\\\\?\\C:\\')` 在 Windows 回 EISDIR(被當成取不到狀態),使 `\\?\C:\<檔名>`、`\\?\C:\<不存在之夾>\…` 被判 `must be under a folder`,同一目標之 `C:\…` 寫法卻可寫.不存在之磁碟照舊判 `under`;非 `\\?\`／`\\.\` 寫法與上層已有既存夾者不受影響;posix 分隔字元之注入 `path` 不改寫.`\\?\C:\.\x`、`\\?\C:\a\..\x` 等經 `.`、`..` 化簡後為磁碟根者同此改寫(Node 於呼叫作業系統前即化簡).
  7. **`opt.chkReadOnly`**(2026-12-29,晚於 1.9.129): 恰為 `true` 時,既存之一般檔(跟進連結)之權限位元全無寫入位者回 `invalid <name>: must not be read-only`;預設不檢查.Windows 為唯讀屬性,直接寫入與以改名取代皆失敗;其他平台以改名取代只需資料夾之寫入權限而仍會成功,故 JSDoc 載明以改名取代者宜只於 Windows 給 `true`.不判存取控制清單與擁有者.
  8. **`opt.atomic`**(2026-12-30,晚於 1.9.130;使用端回報): 恰為 `true` 時,判定改與原子寫入相同,先檢測再實寫者兩者之成敗與錯誤碼一致.
     - **共用同一份實作**: 路徑之解讀與種類(`resolveTar`)、上層(`parentErrOf`)、字面(`fpMsgOf`)由 `src/_fsWriteAtomic.mjs` 匯出,寫入流程與本函數皆呼叫之,不得另寫.其後由作業系統回報之失敗(Windows 之唯讀檔、名稱含 `<>"|?*`、資料流名稱、過長、上層為檔案)依現況推得.
     - `opt.followLink`、`opt.createParent` 只於本模式有作用,須與寫入時所給者相同.`opt.nameMax`、`opt.chkReadOnly` 於本模式不適用.
     - `opt.returnDetail`: 回 `{ ok, msg, code, path }`,`path` 為連結解開後可寫入之位置,寫入時不必再解一次.以 `path` 寫入而不給 `followLink` 者,檢測後該處被換成連結即拒收;上層資料夾被換成連結者不在此限.
     - **已知界線**: 權限、占用、磁碟空間與檢測後之改變不在判定內;Windows 之路徑上層已是檔案而其下另有含冒號之資料夾名者,兩者皆失敗而代碼可能一為 `ENOTDIR`、一為 `ENOENT`.
  9. (2026-12-30)字面之檢查隨 `chkPath`(R-CHKPATH-01 規則 7)另拒收 Windows 上層各段含控制字元或 `<>:"|?*` 者;平台依注入之 `path`.
  10. (2026-12-31,ws2063,晚於 1.9.133;使用端回報)**Linux、macOS 上含 `..` 或重複分隔字元之路徑,判定須與實際寫入一致**: 寫入函數會先建立上層,故 `不存在/../a.txt` 之結果同 `a.txt`,而作業系統對未建立者回 `ENOENT`.單一實作為 `src/fsChkFileTargetCore.mjs` 之 `plainPath`: 有此類寫法者(`reOdd`)才處理;`..` 之前一段不存在者兩者相消,存在者先以作業系統之解讀(連結之目標)為準;起首之分隔字元照留,回傳之 `path` 仍為所給之寫法.兩種模式(`opt.atomic` 給與不給)皆經之.
     - 對拍: 固定種子之隨機樹(資料夾、檔案、連結、懸空連結、`..`、重複分隔字元)於 Linux 逐一先檢測再實寫,`opt.atomic: true` 者成敗與錯誤碼 0 處不同;未給者只有「最末段為懸空連結」一類不同(檢測拒收,依規則 1 之表).
     - `opt.chkReadOnly`(規則 7)亦以整理後之路徑查詢(晚於 1.9.136): 原以所給字串查詢,`不存在/../唯讀檔` 取不到狀態而判為可寫入,實際寫入為 `EACCES`.
- **平台事實**: Windows 上指向檔案之 junction(目錄連結)跟進不到(stat 得 ENOENT),歸入「懸空連結」之列(拒收),經由它寫入(`writeFileSync`、`openSync('w')`)亦回 ENOENT(2026-12-16 實測);POSIX 上跟進為檔案而可.Windows 連結循環之 stat 為 ELOOP,其下之路徑為 ENOENT(其 junction 本身由上層之 lstat 看出).
- **盤點指令**: Grep `chkTargetWith` 於 `src/`: 6 列(公開版之匯入與呼叫、Core 之呼叫、宣告之註解、宣告、匯出).新增「可否寫出輸出檔」之判定者改呼叫本函數,不另寫.
- **站點**: `src/fsChkFileTarget.mjs`(公開版)、`src/fsChkFileTargetCore.mjs`(Core 與單一實作);`src/index.mjs` 匯出二者.本套件內其他寫入函數之自有檢查(`_fsSafe` 等)不改用本函數: 其檢查與寫入為同一流程,且回傳形狀與訊息各有既有契約.
- **測試**: `test/fsChkFileTargetTree.test.mjs`(規則 10: 隨機樹之對拍與固定案);`test/fsChkFileTargetAtomic.test.mjs`(規則 8: 同一批路徑先檢測再實寫,成敗與代碼逐一相同);`test/fsChkFileTarget.test.mjs`(表之每列至少一案、同字面不同狀態之對照案;FIFO、socket、裝置檔與權限錯誤以替身;符號檔案連結案於無建立權限時略過);守門 `test/fsDepsFailClosed.test.mjs`(Core 缺相依)、`test/fsInvalidPath.test.mjs`(列為排除: 本函數即檢查函數).
- **已知限制**: ①結果只反映呼叫當下(TOCTOU);②指向檔案之 junction 於 Windows 視為懸空(見平台事實);③取不到狀態之系統檔(實測: Windows 之分頁檔 `pagefile.sys` 之 stat、lstat 皆 EPERM)回 `must be a file or not exist`,訊息不區分「權限」.
- **變更紀錄**: 2026-12-31 ws2063 規則 10(破壞性變更第 258 項).2026-12-30 wc1966 規則 8(只新增選項,非破壞)、規則 9(破壞性變更第 228 項).2026-12-29 wa1929 規則 7(只新增選項,非破壞).2026-12-16 ws1272 新增(公開函數 `fsChkFileTarget`、`fsChkFileTargetCore`;非破壞).2026-12-16 ws1273(未發布前): 判不出由放行改拒收;非非空字串之 `name` 取 `'fp'`(原 `'value'`).2026-12-18 ws1332r(第 1350 項):規則 6;受保護路徑之判定改依 R-FS-PROTECTED-01 之 `\\.\<磁碟>:` 與 `..` 上溯(第 1342 項③,`chkPath` 之 `file: true` 經之).測試:`test/fsChkFileTarget.test.mjs`〈磁碟根之命名空間寫法(第1350項; Windows)〉4 案與 posix 分隔字元注入 1 案;修前紅見 ws1332r 報告.
