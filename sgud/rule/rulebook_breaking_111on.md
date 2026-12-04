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
