# 規則帳本(錯誤值轉可傳輸物件 `cvErr`)

本檔 2026-12-22(ws1443,排程第 1443 項)新建.依據: dspec〈輸入參數之檢測機制〉V19(固定詞彙)、V20(不回顯輸入值與原生錯誤文字)、K9(警告不含傳入之值)、§11(決定刪除、接管或寫入範圍之鍵)、dspec〈診斷輸出與遮罩〉(對外錯誤值不含憑證).

## R-CV-ERR-01 `cvErr(err)`: 把 catch 或 reject 收到之任意值轉為可傳輸(可 `JSON.stringify`)之全新一般物件 `{ err, name?, code? }`,永不拋錯、不含憑證、不輸出函數原始碼(排程第 1443 項;2026-12-22 ws1443)

- **命名依據(使用者 2026-12-22)**: 資料型態互轉之函數用 `型2型`(如 `str2b64`、`o2j`);`cv` 開頭用於「轉換用途」之函數(轉成可交給呼叫端或下游之形狀,非單純型態互轉),故為 `cvErr`(`cvOrmFind` 同屬此類).不取 `err2obj`: 輸入不限錯誤,輸出亦非單純之型態對應(含遮罩、固定詞彙).
- **用途與收錄**: 取代 w-comor-hapi、w-comor-mqtt、w-comor-socketio、w-comor-websocket 四套件各自之 `packErr`(`src/WComor*Server.mjs`;其 `String(err)` 會把伺服器端函數原始碼送給呼叫端).收錄依 R-SCOPE-01 判準 1(四個使用端各自寫一份同用途之 `packErr`,使用端對照見下列〈使用端對照〉).「錯誤轉文字」已有 `getErrorMessage`,本函數不重複;第一版不設選項,使用者原意為「預設轉物件,有需要轉其他資訊時再以 opt 擴充」(JSDoc 已載).
- **規則**:
  1. **簽章與回傳**: `cvErr(err)`,回傳**全新**之一般物件 `{ err, name?, code? }`;`err` 恆為非空字串;`name`、`code` 只在輸入為錯誤(`isErr`)時才可能有;鍵限於 `err`、`name`、`code`(不附 `stack`、`cause` 與其他自有屬性).
  2. **永不拋錯、不改動輸入**: 外層 `try/catch` 回 `{ err: 'unknown error' }`;函數不讀任何屬性;讀取拋錯之存取器與已撤銷之 Proxy 視為該欄位未給或經 `maskDiagErr` 為 `'***'`.
  3. **先遮罩再取值,輸出再遮罩一次**: 先經 `maskDiagErr(err)`(不帶秘密清單,內建樣式);輸出之每個字串欄位(`err`、`name`、`code`)再經一次 `maskDiagErr`(第一次看不到 `toJSON`、`toString` 產出之文字).如 `connect mongodb://user:pa55word@db.local/x` 得 `connect mongodb://***@db.local/x`、鍵名為 `password` 之值為 `***`.
  4. **錯誤**: `err` 取 `message`(非空字串),否則取 `name`,皆無為 `'unknown error'`;`name` 取非空字串;`code` 取有限數字(含 0;`-0` 正規化為 `0`,使經 JSON 傳輸前後相等)或非空字串,其餘(空字串、`NaN`、`Infinity`、物件、布林等)不帶 `code` 鍵;他 realm 之錯誤(`vm` 之 `RangeError`)同;`message` 為空者**不帶出 `cause` 之文字**(cause 屬內部診斷,不外傳).
  5. **非錯誤**: 以 `getErrorMessage` 取文字(字串原樣、物件為 JSON、循環參照處 `[Circular]`、數字、布林、BigInt、Symbol、Date 為其文字);結果為空之原始值取 `String(值)`(`NaN` 為 `'NaN'`、`undefined` 為 `'undefined'`、`null` 為 `'null'`);仍得不到文字(空字串、`toJSON` 拋錯)為 `'unknown error'`.**不另寫一份序列化**,判定是否為錯誤用 `isErr`(原則同 R-DIAG-01 單一擁有者).
  6. **函數不輸出原始碼**: 輸入為函數(含類別)回 `{ err: '[Function]' }`,不讀其任何屬性;非錯誤之物件其 `message` 或 `cause` 鏈(至多 8 層,同 `getErrorMessage` 之 `levelCauseMax`)上有函數者亦為 `'[Function]'`(`getErrorMessage` 之最後一階對函數取 `String`,會輸出原始碼).
  7. **前後端皆可用**: 只匯入 `isErr`、`getErrorMessage`、`maskDiagErr`,匯入閉包不含 Node 內建模組(`test/cvErr.test.mjs` 以靜態匯入閉包釘住).
  8. **匯入**: `src/index.mjs` 以 `node toolg/gPackageIndex.mjs` 產生(增 1 行).
- **規格三句檢查(dspec §11)**: ①本函數不讀取任何決定刪除、接管或寫入範圍之鍵(只讀輸入值本身之 `message`、`name`、`code`,與其 `cause` 鏈上是否有函數);②不取預設、不拒絕輸入,對任何值都回有效物件;③回傳形狀固定,只含 `err`、`name`、`code` 三鍵,字串欄位已遮罩.
- **已知限制(刻意)**: ①函數原始碼之防護只涵蓋「函數輸入」與「非錯誤之物件之 `message`/`cause` 鏈」;更深處(陣列元素、深層巢狀值)之函數未另掃: 經 `maskDiagErr` 副本化者為 `'[Function]'` 字串,未副本化者由 JSON 序列化略去(物件之鍵)或為 `null`(陣列元素),兩者皆不輸出原始碼(主控 2026-12-22 實測);②輸出字串未設長度上限(規格未定);③`code` 之 `-0` 正規化為 `0`;④`err` 之文字來自輸入,輸入本身若含非憑證之敏感內容(姓名、內部路徑)不在遮罩範圍(同 `maskDiagErr`).
- **使用端對照(主控另派,本庫不改他套件)**: w-comor-hapi、w-comor-mqtt、w-comor-socketio、w-comor-websocket 之 `packErr` → `cvErr`;差異: 函數輸入由其原始碼改為 `'[Function]'`;訊息先遮罩憑證(hapi、socketio 原未遮罩);帶字串 `message` 之非錯誤物件由整個物件之 JSON 改為只取 `message`(空字串者為 `unknown error`);他 realm 之錯誤視為錯誤;無效之 `code`(空字串、`NaN`、`Infinity`)不帶.
- **盤點指令**: `Grep "cvErr" src/index.mjs`(預期 1 行);`Grep "^import" src/cvErr.mjs`(預期 3 行: `isErr`、`getErrorMessage`、`maskDiagErr`);`Grep "JSON.stringify|instanceof Error" src/cvErr.mjs`(預期 1 命中,為 JSDoc 敘述之 `JSON.stringify` 字樣,程式行 0;`test/cvErr.test.mjs`〈原始碼守門〉去註解後斷言 0).
- **測試**: `test/cvErr.test.mjs`(行為表每列至少一案;函數原始碼之夾具以字串字面量置於函數本體內,並以前置條件證明 `String(f)` 與 `getErrorMessage` 確實含該標記,使斷言可轉紅;惡意值集〔`test/tools/hostileValues.mjs` 加補充值〕斷言不拋錯、`err` 為非空字串、`JSON.stringify` 往返相等、不含憑證與 `stack`、鍵限 `err`/`name`/`code`;不改動輸入〔凍結物件〕、回傳為全新一般物件、與 `isErr`/`getErrorMessage` 一致、匯入閉包無 Node 內建模組、`index.mjs` 匯出).新對外函數無修前版,修前紅不適用(模組不存在).變異見 ws1443 報告.
