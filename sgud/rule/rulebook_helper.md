# 規則帳本(輔助小工具函數: base64 判定、帶代碼之錯誤物件、暫存檔路徑、壓行、帶時區時間轉時刻)

本檔收排程第 920 項 b 輪(ws920b,2026-12-08)新增之五個輔助函數,與 c 輪(ws920c,同日,第 1005 項)新增之三個函數及 CSV 引號之規則.需求出處為使用端多處自寫之同類函數(收錄於本套件,使用端其後改用).索引見 `sgud/rule/rulebook.md`〈索引〉.fs 類之 `fsRealPath` 見 `rulebook_fspath.md` R-FS-REALPATH-01.

## R-B64-01 base64 之格式規則只有一份實作(`_b64Fault`),`isb64` 判定與 `b642u8arr` 驗證共用

- **依據**: RFC 4648 §4(標準字母表)、§3.2(補齊)、§3.3(字母表外之字元須拒收)、§10(空字串為空資料之編碼);TC39 `Uint8Array.fromBase64` 之預設 `lastChunkHandling: 'loose'`;跨套件規格〈輸入參數之檢測機制〉C2(判斷類回布林、永不拋錯、不轉換).
- **規則**:
  1. **單一實作**: 字母表、補齊字元之位置與個數、末段長度之規則只寫在 `src/_b64Fault.mjs`(回缺陷種類 `'alphabet'`、`'single'`、`'pad1'`、`'pad2'` 或 `null`).`b642u8arr` 以缺陷種類對映原有之四則訊息(逐字不變),`isb64` 以 `null` 判 true.
  2. **`isb64(v, opt)` 之語意**: 只收原始字串;預設同 `b642u8arr`(末段 2、3 字元可不補齊;長度模 4 為 1 者 false;有補齊者須與末段長度配對);`opt.padded` 恰為 `true` 時另要求長度為 4 之倍數;空字串 true;不收空白(`b642u8arr` 解碼前剝除 ASCII 空白,`isb64` 不剝)、不收 URL 安全字母表(`-`、`_`)、不收 `String` 包裝物件;不檢查末段未用之位元(同 `b642u8arr`).
  3. **opt 依 K3**: 經 `getOptReader`;opt 非一般物件或讀取拋錯 → 未給;`padded` 非布林 → 未給(debug 警告固定詞彙).
  4. **與 `b642u8arr` 之等價**: 不含空白之字串 s,`isb64(s)` 為 true 若且唯若 `b642u8arr(s, { returnWithStateAndMsg: true }).state === 'success'`.
- **刻意不改用**: `src/_jsonType.mjs` 之 `reU8A`(`'[Uint8Array]::'` 前綴之內容)為「字母表 + 至多 2 個 `=`」,不檢末段長度(`'[Uint8Array]::A'` 為 u8a 標記而解為空陣列);改用 `isb64` 會使此類字串改判為一般字串,非逐位相同,故不改(列為待裁示).
- **測試**: `test/isb64.test.mjs`(行為表 8 列;小字母表 5 種字元長度 0~8 共 488281 筆窮舉對 RFC 4648 逐字正則、4 種字元長度 0~7 窮舉對 `b642u8arr`、惡意值與惡意 opt);`test/b642u8arr.test.mjs`(既有;訊息逐字);`test/isThrowFree.test.mjs`(`isb64` 列入 `optFns`).
- **盤點指令**: `git grep -n "_b64Fault" -- src`(應只有 `b642u8arr.mjs`、`isb64.mjs` 兩處匯入);`git grep -n -E "A-Za-z0-9\+/" -- src`(其他自寫之 base64 正則逐處判讀).

## R-GEN-ERR-01 `genErr(code, message, extra)` 產生帶代碼之錯誤物件,訊息不併入值

- **依據**: 跨套件規格 V20(訊息不回顯值);本套件內部 `fsEnsureBinsCore`、`fsDownloadFileVerifyCore` 之 `mkErr(code, message, extra)` 與使用端多數之寫法(參數順序 code 在前).
- **規則**:
  1. 回傳 `new Error(message)`,`name` 為 `'Error'`,`message` 原樣(不併入 `code` 與 `extra` 之值;需 `'[code] 訊息'` 之字串者自行組字).
  2. `code` 為自有可列舉屬性(最後設定),同 Node 系統錯誤之 `err.code`.
  3. `extra` 之自有可列舉字串鍵逐一以 `Object.defineProperty` 設為自有屬性(不經 setter;`'__proto__'` 只成為一般屬性、不改原型);`cause` 同原生為不可列舉;`code`、`message`、`name`、`stack` 不採用;Symbol 鍵與繼承鍵不採用;存取器只讀一次(先快照再建錯誤物件);逐鍵依當下之自有描述子取值,先前之存取器已移除之鍵略過、不往原型鏈取同名之繼承值(排程第920項b輪外審).
  4. `extra` 為選配(K3):未給、非一般物件(陣列、Error、類別實例)或任一鍵讀取拋錯 → 整份視為未給(原子),不拋錯.
  5. `code`、`message` 為必須:須為非空原始字串,否則同步拋 `invalid code: must be a non-empty string`／`invalid message: must be a non-empty string`(先 code 後 message;無效時不讀 extra).
  6. 有 `Error.captureStackTrace` 者(V8)堆疊自呼叫端起算.
- **測試**: `test/genErr.test.mjs`(行為表 6 列).
- **盤點指令**: `git grep -n -E "function mkErr|e\.code = |err\.code = " -- src`(內部自寫之同類組法;本輪不改既有站點,見下).
- **刻意不改用(本輪)**: 內部 `fsEnsureBinsCore`、`fsDownloadFileVerifyCore` 之 `mkErr` 另有 `rejectText` 等欄位與既有輸出,改用須逐位比對,不在本輪範圍.

## R-TMP-PATH-01 `genTmpFilePath(ext, opt)` 之名稱、截短、遠端路徑與預留

- **依據**: 使用端之暫存檔命名(截短目標名作前綴、pid、亂數、`wx` 預留、遠端 posix 路徑);R-OPT-WRITE-TARGET-01(寫入目標之鍵為 K3 例外);R-FS-ERRMSG-01(錯誤訊息固定詞彙加錯誤碼).
- **規則**:
  1. **名稱**: `prefix(截至 150 個 UTF-8 位元組) + pid + '.' + 8 碼英數 + ('.' + ext)`;截短與既有暫存名截短共用 `src/_tmpName.mjs` 之 `headBytes`(依碼位,不拆代理對、不切多位元組字元;孤立代理碼元以 3 位元組計).一段至多 150 + 10 + 1 + 8 + 1 + 32 = 202 位元組.
  2. **亂數**: `crypto.randomBytes` 拒絕取樣(位元組 ≥ 248 捨棄,`% 62`),無模偏差;位元組轉字元為內部 `src/_randStr.mjs` 之單一實作,與 `genID` 共用(2026-12-24 抽出,行為不變;來源不同: 本函數為 Node 之 `randomBytes`,`genID` 為 Web Crypto,見 R-PRNG-01 規則 2 之 a).
  3. **ext**: 可帶一個開頭之點;以點分隔之英數、`_`、`-` 段,至多 32 字元;未給(undefined、null、`''`)無副檔名;給了而無效同步拋錯(固定訊息).
  4. **opt**: `prefix`、`posix`、`reserve` 為一般之鍵(K3,非預期 → 預設);`prefix` 不收路徑分隔字元(`/`、`\`)、Windows 檔名禁用字元(`< > : " | ? *`,同 `isFileName` 之 Windows 字元集;不分平台、遠端亦同,使同一前綴之結果不依執行平台)與控制字元(含 NUL、DEL)(排程第920項b輪外審補 `< > " | ? *`);另須使組成之檔名合於 `isFileName(…, { platform: 'win32', win32Strict: true })`(2026-12-29,晚於 1.9.129;不分平台):孤立之代理碼元、組成後為保留裝置名者(`con.`、`NUL.x`、`com` 加 pid 為 1～9)不可用.先截短再判定.不可用者整個前綴略去而不淨化(同本函數其他一般之鍵),以外來檔名為前綴者由使用端先經 `sanitizeFileName`;`fd` 為寫入目標(`rd.strict`:給了而非「非空且不含 NUL 之字串」即拋;opt 非一般物件亦拋).
  5. **本機**(預設): `path.resolve(fd ?? os.tmpdir(), 名稱)`;不建資料夾.
  6. **遠端**(`posix: true`): `path.posix.join(fd, 名稱)`,不碰本機檔案系統;須給 `fd`;不可與 `reserve` 併用(皆拋錯).
  7. **預留**(`reserve: true`): `openSync(路徑, 'wx')` 後關閉;`EEXIST` 換名重試至多 5 次(用盡拋 `operation failed (code EEXIST)`);其他錯誤即拋(經 `fsErrSan`,不帶路徑);關閉失敗先刪本次建立之檔再拋.`fd` 含孤立之代理碼元(各平台)或 Windows 不允許之字元(Windows)者,於建檔前拋固定訊息(R-FS-WINNAME-01 規則 8);不預留者只產生路徑,不判定.
  8. 相依注入之實作在 `src/_tmpPath.mjs`(`tmpPathWith`),對外函數固定內建 `fs`、`path`、`os`、`crypto.randomBytes`、`process.pid`;瀏覽器不支援.
- **測試**: `test/genTmpFilePath.test.mjs`(行為表 8 列;替身 fs 驗重試、錯誤去路徑、關閉失敗之清除;預留時 `fd` 之名稱判定,兩種平台;實體夾具驗預留;多位元組與代理對之截短界線;2000 次不重複且 62 種字元皆出現);`test/fsSafeTmpName.test.mjs`(既有,`tmpNameOf` 不變).
- **盤點指令**: `git grep -n "headBytes" -- src`(應只有 `_tmpName.mjs` 定義與 `_tmpPath.mjs` 一處使用).

## R-STR-ONELINE-01 `strOneline(s, maxLen)` 壓行與截斷,`execCliFailDetail` 之摘要即以此產生

- **規則**:
  1. 連續空白(JavaScript `\s`,含換行、Tab、不換行空格、全形空格、行分隔字元、BOM)壓成單一半形空格,再去頭尾空白;零寬空格等非 `\s` 之格式字元保留.
  2. `maxLen` 為有效整數(`iseint(…, { use: 'count' })`,0~4294967295,數字字串可)時委派 `strTruncate`(UTF-16 碼元計長、超長補 `'...'`、不切開代理對〔R-STR-CUT-01〕);未給或非預期 → 不截斷(K3),不拋錯.
  3. 非原始字串 → `''`;永不拋錯.
  4. `execCliFailDetail` 之 stderr 壓行與截斷改為 `strOneline(stderr, n)`:對修前不拋錯之全部輸入逐位相同;修前於 `n` 為大於 4294967295 之安全整數且 stderr 壓行後非空時經 `strTruncate` 拋 `invalid maxLen`(違其「永不拋錯」),現回完整壓行後之文字(既有缺陷之修正,列為待裁示).
  5. **`opt.useCleanCtl`(第 3 引數,預設 `false`;2026-12-29,wb1930,晚於 1.9.129)**: 為 `true` 時,先把控制字元(C0、DEL、C1)與改變文字方向之字元換成空白,再依規則 1 壓行.供外來文字寫入單行紀錄: 未換者可在終端機改寫已輸出之內容.未給者逐位同前.
- **測試**: `test/strOneline.test.mjs`(行為表 4 列;與「壓行後交 `strTruncate`」於 0~110 各長度同值);`test/execCliFailDetail.test.mjs`(既有 + 大 n 不拋錯一案).

## R-STR-CUT-01 截斷字串而輸出給人看或寫檔者,切點不得落在一對代理碼元中間

- **規則**:
  1. 以 UTF-16 碼元計長而切點落在一對代理碼元(高位後接低位)中間時,該對整個不取: 結果短 1 個碼元,不超過上限.取頭、取尾、刪節號本身之截短(`strTruncate` 之 `inclusive`)皆同.
  2. 輸入本來就有之孤立代理碼元照留: 不補、不刪、不換(要換者另用 `_safeText` 等).
  3. 是否超長之判定不變(仍以碼元數比較上限);以 code point 計者(`strTruncate` 之 `byCodePoint`、`maskDiagText` 之 `maxLen`)行為不變.
  4. **單一實作**: `src/_strCp.mjs` 之 `headCu(s, n)`、`tailCu(s, n)`(碼元計)、`headCp`、`tailCp`(code point 計)、`splitsPair(s, i)`(某位置是否會切開;`_diagKit` 匯入後照舊再匯出).`_diagKit` 之 `cutAt` 即 `headCu`(只是別名,不另寫).例外: `lowerFind.mjs`、`lowerFindEq.mjs` 須零 import(R-LOWER-01),各自帶同一個 `halfAt`.新增含代理碼元範圍之檔須登錄於 `test/chkOrmStr.test.mjs` 之站點清單.
- **站點全集(2026-12-24;以 AST 列出改前 `src` 之 `slice`／`substring`／`substr` 方法呼叫 258 處與 `strleft` 系五個函數之呼叫 48 處,逐一判讀;改後連同同輪新增之函數為 268 處與 47 處)**:
  - 已套: `strTruncate`(`strOneline`、`execCliFailDetail`、`execCli` 之 stdout／stderr 截短經它)、`getErrorMessage` 之 `lengthMessageMax`、`execCliSession` 之 `stderrKeep`(取尾;逐段累加與一次取尾同值)、`maskDiagToken` 之頭尾、`evEmit` 之 `opt.tag`(64)、`maskDiagText` 單行化而縮短輸出之截點(`_diagKit` 之 `maskLine`)、`_diagKit` 之 `cutAt`(`maskDiagText` 之輸入上限與比對視窗、`getDiagShape` 之鍵名、`getDiag` 與 `genDiagFunLog` 之 label 及 safe 字串;原自寫者凡截點前為高位碼元即少取 1 個,把輸入原有之孤立高位一併丟掉而違規則 2,已改用 `headCu`)、`lowerFind`／`lowerFindEq` 之 `clean`(路徑之欄名 30、訊息 200).
  - 原已避開: `genDiagStreamMasker`、`_ormPathCut`、`_tmpName`／`_tmpPath`(以 UTF-8 位元組計)、`sanitizeFileName`(以碼位計).
  - 刻意不套: `strleft`、`strright`、`strmid`、`strdelleft`、`strdelright`(契約為恰取或恰刪 n 個碼元,兩段須可接回原字串,不是截斷輸出);`_safeText` 與 `_ormMsgClean`(留下之半個已換成 `?` 或清除);`getOptReader` 之 `enumItem`(只對數字、bigint、布林之 ASCII 字串取段);`lowerFind` 之 `p.slice(-100)`(末段之欄名、運算子與索引合計不及 100 碼元,切點恆在 `$and`、`$or` 之段內);日期時間欄位、雜湊、磁碟代號、分隔字元、已知前綴等固定格式之取段;同輪新增之 markdown 系 17 處: `_mdCell` 10 處(切點為所尋得之 ASCII 語法記號、換行、頭尾之半形空格與 Tab 或字串結尾,各段依序接回而不丟字元,其中唯一以固定長度取段者只供比對 `http://`、`https://` 前綴)、`mdGetSections` 6 處(5 處之切點為行界、`#`、數字、反引號或空白之位置,1 處為陣列取段)、`mdQuote` 1 處(陣列取段,單位為整行).
- **測試**: `test/strTruncate.test.mjs`(手寫表;孤立者照留;`from` × `ellipsis` × `inclusive` × 各長度之全組合,期望值以逐碼位累加另算)、`test/strOneline.test.mjs`、`test/execCliFailDetail.test.mjs`、`test/getErrorMessage.test.mjs`、`test/execCliSession.test.mjs`、`test/maskDiagToken.test.mjs`、`test/evEmit.test.mjs`、`test/maskDiagTextLine.test.mjs`、`test/lowerFind.test.mjs`、`test/lowerFindEq.test.mjs`;`cutAt` 之孤立者照留另見 `test/maskDiagTextLine.test.mjs`(`maxInput` 之 8 格 × 是否單行化,及以孤立代理碼元為秘密一部分而跨截點者仍整段遮)、`test/maskDiagText.test.mjs`(預設上限 20000)、`test/getDiagShape.test.mjs`、`test/getDiag.test.mjs`(label 與 safe 字串之 200).
- **盤點指令**: `grep -nE "\.(slice|substring|substr)\([^()]*\)\)?\}?(\.\.\.|…)|\.(slice|substring|substr)\([^()]*\) \+ '(\.\.\.|…)|(\.\.\.|…)\\$\{[^}]*\.(slice|substring|substr)\(" src/*.mjs`,應只剩 `getOptReader.mjs`(`enumItem`)與 `lowerFind.mjs`(`p.slice(-100)`)兩處;不帶刪節號之截短(如 tag、保留尾端)此式不命中,新增時依規則 1.

## R-TIME-TZ2MS-01 `timeTZ2ms(t)` 帶時區之時間字串轉時刻

- **規則**:
  1. 有效之定義即 `istimeTZ(t) || istimemsTZ(t)`: 三者共用 `_tz.parseTimeTZ`(單一出處,見 `rulebook_time.md` R-TZ-OFFSET-01 規則 5);其餘(不帶時區、只有日期、其他小數位數、無效偏移如 `+24:00`、無效日期、非字串、`String` 包裝物件)回 `null`,永不拋錯.
  2. 以 `_tz.parseTimeTZ` 逐欄解析**一次**(不先呼叫兩個判斷函數再解析),牆鐘減偏移;不經本機時間與 `Date.parse`,故不受執行環境時區影響;年份 0000~0099 不對映 1900~1999;無 `-0`.
  3. 結果與 ISO 8601 之 `Date.parse` 同值(測試以之對拍).
- **與使用端之差異(下游待辦)**: 使用端有以 `Date.parse` 接受任意字串者(含不帶時區之字串依本機時區解讀),改用本函數時該類輸入改回 `null`,須先確認其輸入皆帶時區.
- **測試**: `test/timeTZ2ms.test.mjs`(行為表 5 列;11208 格有效輸入對 `Date.parse`;子行程以 4 個 TZ 驗不受本機時區影響;三函數有效性之矩陣 8 種牆鐘 × 8 種小數 × 16 種偏移;列 5 以建立牆鐘時刻之次數驗一次呼叫只解析一次).
- **變更紀錄**: 2027-01-02 `wl2135b`(晚於 1.9.137): 有效之字串一次呼叫由解析 3 次改為 1 次,結果逐值不變.

## R-NAME-SANITIZE-01 `sanitizeFileName(name, opt)` 之回傳值恆為可用之單一檔名

- **依據**: 排程第 1005 項(使用者 2026-12-08 收錄);使用端多處各自寫法不一(有的未處理裝置名、控制字元或尾端點).
- **不變式**: 任何輸入(含任何 `opt`)下回非空字串,且 `isFileName(回傳值, { platform: 'win32', win32Strict: true })` 為 `true`,且不含 DEL(U+007F);惟 `opt.def` 給空字串者,沒有可用之名稱時回空字串(由呼叫端判斷);不拋錯.
- **規則**(依序):
  1. `name` 非原始字串(含 `String` 包裝物件) → `def`.
  2. 取**最末有效段**: 以 `/` 與 `\` 切分(不分平台),自最後一段往前略過空段、`.` 與 `..`;皆無者為空字串(2026-12-24;原固定取最後一個分隔字元之後,`a/b/`、`a/..` 因而得 `def`).由後往前單趟掃描,不切出全部段.
  3. `< > : " | ? *`、U+0000～U+001F、DEL(U+007F;2026-12-24 增,`isFileName` 不拒此字元)與孤立之代理碼元(未成對之 U+D800～U+DFFF;成對者保留)一字換一字為 `_`(孤立代理碼元 2026-12-15 排程第 1238 項增,同 R-FS-NAME-01).
  4. 去尾端之點與半形空格(U+0020,同 `isFileName`);全形空格、不換行空格不去.
  5. 空字串 → `def`.
  6. 保留裝置名(判定單一實作 `src/_winDevName.mjs`,與 `isFileName` 共用)前加 `_`.
  7. `maxLength`(正整數,數字字串可;`iseint` count 且 `min: 1`): 以**碼位**計,超過者保留副檔名(最後一個點起;其碼位數 ≥ `maxLength` 則直接截);截後再做 4(空 → `def`)、6;因 6 加了 `_` 者再截一次,故回傳(`def` 除外)之碼位數 ≤ `maxLength`.
  8. (2026-12-31,ws1708,晚於 1.9.132)**`maxBytes`**(同 `maxLength` 之檢測): UTF-8 位元組數上限,副檔名之規則同 7;兩者並用時皆須滿足.
  9. (同上)**截斷之單位為使用者所見之一個字**(grapheme;單一實作 `src/_graphemes.mjs`,經 `Intl.Segmenter`): 組合字元、表情序列與旗標整個保留或整個去除.沒有 `Intl.Segmenter` 者以碼位為單位,同 1.9.132.`maxLength` 之計量單位仍為碼位.
- **opt**(K3): `def` 須為空字串(2026-12-24 起可用)或本身滿足不變式之原始字串(含 DEL 者不合),否則 `'unknown'`;`def` 不清洗、不截斷(可長於 `maxLength`);`maxLength` 非預期 → 不截斷.
- **刻意不做**: C1、雙向控制等字元不換(`isFileName` 亦收);不保證唯一.
- **已知限制**: 「不拋錯」不含超過引擎字串長度上限者(V8 約 5.4 億碼元;如整串即達上限之裝置名再加 `_`),由引擎拋 `RangeError`.
- **效能**: 去尾端以迴圈,不用 `/[. ]+$/`(大量空格後接其他字元時為平方時間).
- **測試**: `test/sanitizeFileName.test.mjs`(各列 + 固定種子 4000 筆不變式性質測試 + 60 萬字元線性時間).
- **盤點指令**: `git grep -n "_winDevName" -- src`(應只有 `isFileName.mjs`、`sanitizeFileName.mjs`、`_fsSafe.mjs` 匯入;後者供 `guardDevName`,見 R-FS-SAFE-01 規則 17).

## R-URL-HTTP-01 `isHttpUrl(v, opt)` 只判字面完整之 http／https 絕對網址

- **依據**: 排程第 1005 項;使用端現有四種寬嚴不一之寫法(只看前綴、`new URL` 看協定、前綴加主機字元、嚴格版).
- **規則**: 全部成立才 `true`: ①原始字串;②不含空白(`\s`)與 U+0000～U+001F、U+007F(不代去);③`^https?://` 起首(不分大小寫)且其後第一字元非 `/`、`\`;④`new URL` 可解析;⑤`opt.noAuth === true` 時 `username`、`password` 皆空.不另檢 `protocol`(③已保證).opt 依 K3;不拋錯.
- **不判斷**: 主機是否存在或為內部位址、是否允許查詢字串與片段(使用端自判);反斜線依 URL 標準視同 `/`,依主機放行者須比對 `new URL(v).hostname`.
- **執行環境**: ④以所在環境之 URL 實作為準(Node 24 與 Chromium 159 對拍約 5700 筆判定一致,少數 `hostname` 寫法不同).
- **刻意不改用**: 內部 `_binRules`(只收 https)、`fsDownloadFileCore`、`fsDownloadFileVerifyCore`、`fsEnsureBinsCore` 之網址檢查各有自己之契約(收前後空白或只收 https 等),改用非逐位相同,故不改.
- **測試**: `test/isHttpUrl.test.mjs`(規格範例表、各列、`opt`)、`test/isHttpUrlBase.test.mjs`.
- **`opt.base`(2026-12-29,wb1930,晚於 1.9.129)**: 給了有效之 http／https 絕對網址者,`v` 亦可為相對網址: 以 `new URL(v, base)` 解析,結果須仍為 http／https,其餘條件(空白、控制字元、`noAuth`)照舊判定.供判定轉址之 `Location` 標頭、網頁內之連結.`base` 無效者視為未給(K3),即只收絕對網址,不會因此放寬.未給者固定種子 33,000 組與修改前 0 差異.

## R-ENC-RFC5987-01 `encodeRfc5987(s)` 依 RFC 8187 之 attr-char

- **依據**: RFC 8187 §3.2.1(`ext-value`、`attr-char`);排程第 1005 項.
- **規則**: 非原始字串 → `''`;以 `TextEncoder` 取 UTF-8 位元組(孤立代理碼元自成 U+FFFD);位元組屬 `A-Z a-z 0-9 ! # $ & + - . ^ _ \` | ~` 者原樣,其餘 `%XX`(大寫).只回值部分.
- **刻意不改用**: `getDiagSecrets` 之編碼變體與 `fsEnsureBinsCore` 之網址路徑段編碼(`encodeURIComponent`)字元集不同、用途不同.
- **已知限制**: 編碼結果超過引擎字串長度上限者(每個非 attr-char 位元組佔 3 碼元)由引擎拋 `RangeError`,不另處理.
- **測試**: `test/encodeRfc5987.test.mjs`(ASCII 128 字逐一、多位元組邊界、固定種子 2000 筆可由 `decodeURIComponent` 還原).

## R-CSV-QUOTE-01 `getCsvStrFromData` 之儲存格含分隔字元者一律照字串格之寫法

- **依據**: RFC 4180 §2 第 6、7 點;排程第 998 項高 5(修前原樣寫出,儲存格含 `"` 時欄位界線錯亂);排程第 1013 項(2026-12-08 ws1208: 非字串格同缺陷).
- **規則**: 字串儲存格: 先去換行(既有行為),`"` 換為 `""`,再以 `"` 包住(`quoteCell`,單一寫法).布林寫 `true`／`false`、不加引號.布林與其餘型別之轉文字由 `_textOf` 擔任(與 md 系列共用,`rulebook_md.md` R-MD-TEXT-01),其餘型別即 `cstr`,轉出之文字含 `,`、`"`、CR、LF 任一者經同一 `quoteCell`,否則原樣不加引號(數字格輸出不變).分隔 `,`、行界 `\r\n`.
- **刻意不變**: 儲存格內之換行仍移除(既有文件化行為,非 RFC 4180 之保留寫法).
- **備註**: 經 `cstr` 轉出文字可含上述字元者只有 `String` 包裝物件、`Symbol` 與 `Symbol` 包裝物件;一般物件、類別實例(含自訂 `toString` 者)、陣列、函數、`Date`、`null`、`undefined`、`Boolean` 包裝物件經 `cstr` 為空字串.
- **測試**: `test/getCsvStrFromData.test.mjs`(以 `hucre/csv` 之 `parseCsv` 往返,含 500 筆固定種子隨機列;非字串格之往返案)、`test/getDataFromExcelFileU8Arr.test.mjs`(`fmt: 'csv'` 往返).

## R-INTERP-XY-01 `interp1` 之資料點: x 預設不得重複,欄位只讀自有屬性

- **依據**: 排程第 1009 項(2026-12-08 ws1208);專案原則 14(收嚴,不保留舊行為).
- **規則**:
  1. 有效資料點(x、y 皆為有效數字)經單調檢查時,相鄰兩點 x 相同者回 `{ err: 'invalid ps[<i>]: must have a distinct x' }`(`i` 為濾除無效點後之索引,不帶 x 值),不內插(原 `checkTrend` 回之 `{ err }` 被入口忽略而照常內插,結果隨點序而定或為 `NaN`);明給 `opt.dupX: 'jump'` 者例外,見 R-INTERP-JUMP-01.
  2. 物件元素之欄位(`opt.keyX`、`opt.keyY`,預設 `x`、`y`)只讀自有屬性(`interp1.mjs` 之 `ownField`): 字串沒有資料欄位;元素本身為陣列、函數或字串包裝物件者,其 `length` 不是資料欄位(只看元素本身: `keyX` 明給之巢狀路徑如 `a.length` 仍讀 `a` 之自有 `length`;字串包裝物件上另行指定之自有欄位照讀);物件有同名之自有鍵者取該鍵,否則依 lodash 路徑逐段取且各段皆須為自有屬性,每段只讀一次.字串包裝物件以內部槽判定(`String.prototype.valueOf`),不讀 `Symbol.toStringTag`.
- **刻意不套**: 陣列元素以索引 `[0]`、`[1]` 取值(不經 `keyX`／`keyY`);`px` 與 `ps` 之純數值元素.
- **測試**: `test/interp1.test.mjs`〈interp1 重複x與keyX之自有屬性(ws1208)〉.

## R-INTERP-JUMP-01 `interp1` 之 `opt.dupX: 'jump'`: 重複之 x 為跳躍點,左極限取組首、右極限取組末

- **依據**: 使用端有以同一 x 給兩點表示突變之資料(分層數據、分段曲線),各自於呼叫前另寫處理且寫法不一.
- **規則**(`src/interp1.mjs` 之 JSDoc 同載而編為 (1)～(7),測試檔內之編號依 JSDoc):
  1. ps 之 x 須不減或不增(相鄰可相同),否則回 `{ err: 'invalid ps: must be monotonic in x' }`;不增者先反轉,由大到小給與由小到大給結果相同;全部之 x 皆相同者依給定順序.組首(F)、組末(L)以排為由小到大後之順序計.
  2. 同一 x 有 3 點以上者只用 F 與 L(`keepEnds`),中間之點不影響結果,`out of x-range` 之 `data.ps` 亦不含.
  3. 各 mode 之取值:

     | | `linear` | `stairs` | `blocks` |
     |---|---|---|---|
     | 左側 | 內插至 F | F 之 bar | F 之 bar |
     | 右側 | 自 L 起內插 | L 之 bar | 下一個 x 之 F(各點為 bar 之終點) |
     | 恰在跳躍點上 | F | F | F |
     | 恰在跳躍點上,且其為起點 | F | F | L(沒有左側之 bar) |
     | 全部之 x 皆相同 | F | F(`xMin` 側為 F、`xMax` 側為 L) | L |

     恰在跳躍點上者直接取 F 之 y,不經內插算式(算式於端點有末位捨入之差).

  4. 「相同」為轉成數字後相等(`1` 與 `'1'`、`0` 與 `-0`);極接近而不相等者不是跳躍點,以容許差判定屬使用端.
  5. 只收 `'jump'`(大小寫須相同);未給、其他值、讀取拋錯、繼承而來者一律為未給,照 R-INTERP-XY-01 規則 1 拒絕.給了而無效時於 `opt.debug: true` 警告一次(`getOptReader` 之慣例).
  6. 讀取時點: 只於有重複 x 時讀 `dupX`(其後 `debug`、`funLog` 依讀取器);沒有重複 x 者不讀,讀取 opt 鍵之次數與次序不變.`opt.mode` 照舊以 `get` 讀取(含繼承),`dupX` 只讀自有屬性.
- **單一實作**: `interp1.mjs` 之 `keepEnds`(留組首、組末)、`checkTrend(ps, allowDup)`(單調與重複之判定);內插三函數除 `linear` 之長度 0 區段外未增分支.
- **已知限制**(沿用原有算式,未另處理):
  - `stairs` 以兩點之中點為 bar 之界線: 鄰點只差 1 ulp 或為次正規數時中點捨入到點上,|x| 逾約 8.98e307 時中點溢位;此時該側之極限不照上表.沒有重複 x 之資料亦同.
  - `linear` 之 x、y 相乘溢位者(約 1e308)得 `Infinity` 或 `NaN`.
- **測試**: `test/interp1DupX.test.mjs`(76 案;期望值為手算之表,每列以單一 px 與陣列 px 各驗一次,並驗反轉後同值).
- **驗證**: 以有理數(BigInt)依極限定義另寫之參考解對拍 240,000 次 0 差;另以極近、極大、次正規之 x 對拍,`linear` 相對誤差最大 2.8e-16,`stairs`、`blocks` 除上列已知限制外 0 差;未給 `dupX` 者新舊 200,000 次(含讀取 opt 鍵之次序)0 差;沒有重複 x 而給 `dupX` 者 29,058 次 0 差.
- **變更紀錄**: 2027-01-02 `wl2135b`(晚於 1.9.137): 新增(非破壞).

## R-CVJS-01 產生 JS 原始碼時外來文字之寫法 `cvJsStr`、`cvJsKey`

- **依據**: 排程第 1238 項(使用者 2026-12-15 核可新增兩函數與其名稱);兩個自有套件(自資料庫結構產生模型檔者)各自寫了字串拼接,其一未跳脫而使表名、欄名可成為程式碼,另一已自寫跳脫.
- **不變式**: 輸出是單一之 JS 字串字面值(`cvJsKey` 為單一之屬性名),執行後之值與輸入逐碼元相同;以 UTF-8 寫檔再讀回執行亦同.
- **規則**(`cvJsStr(v, opt)`):
  - **T1 須跳脫者**: 反斜線與所用之引號;U+0000～U+001F、U+007F～U+009F;U+2028、U+2029;雙向控制字元 U+061C、U+200E、U+200F、U+202A～U+202E、U+2066～U+2069(即 Unicode 之 `Bidi_Control` 全部,以測試列舉核對;U+061C 為 2026-12-24 補);孤立之代理碼元.**其餘格式字元不跳脫**(U+00AD、U+200B～U+200D、U+2060～U+2064、U+206A～U+206F、U+FEFF、U+FFF9～U+FFFB、標籤字元等 158 個;診斷用之 `RE_CTL` 涵蓋而本函數不涵蓋者): 不改變文字方向,且 U+200D 用於表情符號、U+200C 用於部分語言之正常文字;兩份清單用途不同(`RE_CTL` 把字元換成 `?`,本函數只改寫法、不改值),不需相同.有簡寫者用簡寫(\b \t \n \v \f \r \\),其餘 U+00FF 以下為 \xHH、以上為四位十六進位(小寫);NUL 不用 \0(其後接數字會成八進位跳脫).
  - **T2 原樣者**: 其餘全部(英數、空白、中文、成對之代理碼元、另一種引號).
  - **T3 引號**: `opt.quote` 只收單引號或雙引號,預設單引號;未給或非預期用預設(K3,`rd.enum`).
  - **T4 型別**: `v` 非原始字串(含 `String` 包裝物件、數字、`null`)同步拋錯 `invalid v: must be a string`;空字串可.
  - **T5 往返**: 對 U+0000～U+FFFF 每一碼元與隨機字串,執行字面值所得與輸入相同,且輸出不含 T1 所列之原字元.
- **規則**(`cvJsKey(v, opt)`):
  - **K1**: 一律寫成字串字面值(委派 `cvJsStr`),不因恰為識別字而省略引號.
  - **K2**: `__proto__` 寫成計算鍵(物件字面值內之一般寫法是設定原型,不成為自有屬性).
  - **K3**: 型別錯誤與 `cvJsStr` 同.
- **站點全集**: 跳脫規則之單一擁有者為 `src/cvJsStr.mjs`;`src/cvJsKey.mjs` 只加 K2.盤點指令: `git grep -n "cvJsStr" -- src`(應只有此二檔與 `src/index.mjs`).
- **刻意不處理**: 置於 HTML 之 script 標籤內時之 `</script>`、`<!--`(由呼叫端處理,JSDoc 已載);輸出不是 JSON.
- **原始碼寫法**: 本函數之正則以 `\u{…}`(帶 u 旗標)與 \xHH 表示;四位十六進位之寫法會被部分編輯工具於寫入時解碼為字元本身.
- **測試**: `test/cvJsStr.test.mjs`(T1～T5)、`test/cvJsKey.test.mjs`(K1～K3).

## R-TICKS-01 `estimateTicks` 之刻度: 取位後仍等距;`opt.inRange` 使其全部落在範圍內

- **依據**: 使用端之繪圖軸兩端固定於資料之最小與最大值,而 `estimateTicks` 之刻度涵蓋該範圍,第一個與最後一個常落在軸外(晚於 1.9.128).
- **規則**(1～6 為 `opt.inRange` 恰為 `true` 時,7、8 為未給時;`opt.testTickNums` 兩者皆以 `rd.arr` 讀取,任一元素不合即整個改用預設):
  1. 間距為 1、2、5 乘以 10 之整數次方;刻度為間距之整數倍,由整數序號算出而不累加,值為該十進位寫法最接近之雙精度值(即依 `tickDig` 取位之結果),以此值判斷是否在 `[rmin, rmax]` 之內.
  2. 於個數不超過 `opt.testTickNums` 最大值之間距中取個數最多者,同個數取間距小者.個數可少於 `testTickNums` 之最小值.
  3. 刻度嚴格遞增而不重複;間距小於雙精度可分辨之差而使刻度重複者,該間距不採用.
  4. `rmin` 等於 `rmax` 者回一個刻度,為該值本身;間距為其末位小數之單位,小於可表示之最小正數者取該數(不得為 0).
  5. 可能沒有任何刻度(`tickNum` 為 0、`tickPositions` 為 `[]`): 最大個數為 1 而每個間距皆多於 1 個或為 0 個者;範圍寬度逾 1e308 而最大個數為 1 或 2 者.
  6. 不經正規化,絕對值逾 1e120 者亦可用.
  7. **未給 `inRange` 時,取位後之刻度仍須等距且不重複**: 刻度數量為偶數時,首個刻度為中點減半個間距,可較間距多需一位小數;依間距之位數取位會使相鄰刻度相同或間距不一(原 `4` 至 `7` 得 `[4, 4, 6, 7]`).先依原方式選取,結果等距者原樣回傳;不等距者(任一刻度與等距之位置相差達間距之百萬分之一)才重選一次,重選時取位後不等距之組合改多取一位小數(`tickDig` 隨之),與其餘組合以同一適應函數比較.故原結果已等距者逐位不變(破壞性變更第 191 項).
  8. **得不到刻度者拋固定訊息,不拋原生錯誤,亦不回傳非有限值**(破壞性變更第 192 項): 絕對值約 1e24 以上而每個組合皆不涵蓋範圍者,及 `rmin` 等於 `rmax` 而外側刻度溢位者,為 `invalid rmin: must be a normalizable number`(或 `rmax`: 絕對值較大之一).絕對值約 1e22 以上者刻度可能重複、首尾可能差最後一位而未涵蓋範圍,算法不改,說明請改用 `opt.inRange`.`opt.testTickNums` 須為非空陣列且各元素為 2 以上之整數(1 個刻度不能涵蓋範圍),`rmin` 等於 `rmax` 時不讀此鍵;以 1e-130～1e130 各數量級與隨機範圍共 16635 組前後對拍,有效者之結果逐位相同.
- **`tickDig` 之定義**(兩種模式皆同): 間距與刻度位置以十進位書寫所需小數位數之上限;以 `toFixed(tickDig)` 呈現不失真、不使相鄰刻度相同(超過 100 者不能用 `toFixed`).`0.89` 至 `0.9` 為 2(說明範例原誤寫 1,程式無誤).
- **第一個刻度之序號**以倍增步長夾出再二分求得,不逐一修正: 間距為非正規數時商之誤差可達上億,逐一修正會看似不結束.
- **測試**: `test/estimateTicks.test.mjs`〈opt.inRange(R-TICKS-01)〉,與以 BigInt 計算之獨立參考解 `test/tools/ticksRef.mjs` 核對(寬、跨 0、負值、窄、極端範圍);規則 7、8 為〈ticks are evenly spaced〉7 案,規則 7 以全部列舉(0～60 之整數與一位小數兩兩成對,及只含偶數之 `testTickNums`)判定,不以少數固定值;其中〈ranges that were already evenly spaced in 1.9.128 give the same output〉以 `test/tools/ticksSame.mjs` 之固定種子 1600 組核對原已等距者(1483 組)之輸出不變,對照之摘要由 1.9.128 產生,不得以現行輸出重產.

## R-CLONE-DATA-01 複製使用端之任意資料後交出者,一律經公開函數 `cloneData`

- **依據**: 打包後之 CommonJS 環境內,lodash 之 `cloneDeep` 以 `buffer.slice()` 複製 `Buffer`,得到的是同一塊記憶體;且對最外層之 `Error`、`URL`、`Blob`、函數、`BigInt64Array`、`SharedArrayBuffer` 回空物件.`cache` 因而交出與快取共用記憶體之值,或把值變成 `{}`(晚於 1.9.128).使用者 2026-12-27 裁定公開為 `cloneData(data)`: 任何值皆收,沒有無效輸入,沒有選項(2026-12-29 wb1930 起有一選項,見規則 7).
- **規則**:
  1. 位元組值(`Buffer`、全部型別陣列、`DataView`、`ArrayBuffer`、`SharedArrayBuffer`)整塊複製而不共用記憶體,種類與原型不變;指向一段者只複製該段(複本之 `byteOffset` 為 0);同一物件出現多次者共用同一份複本;另掛於其上之屬性(含子類別之實例欄位)不複製: 得知有無須列舉全部索引鍵,1 MB 約需 50 毫秒以上,而複製本身約 0.3 毫秒.
  2. 無法複製者(`Error`、`URL`、`Blob`、函數、`Promise`、`WeakMap`、緩衝區已分離或縮小至不足之 `DataView` 等)不論在最外層或內層皆交回原物件.
  3. 其餘同 `cloneDeep`(循環與共用之參照、`Map`、`Set`、`Date`、類別實例之原型、Symbol 鍵);`Map` 之鍵不複製.
  4. 執行環境沒有 `Buffer`、`SharedArrayBuffer`、`Float16Array` 者照常運作: 種類以內部槽判定,不取用全域之 `Buffer`.沒有 `SharedArrayBuffer` 而仍由 WebAssembly 取得共用記憶體者,其緩衝區本身無從認出而交回原物件(已知限制),指向其上之型別陣列照常複製.
  5. **使用處之判準**: 值可能為使用端之任意資料而複製後交出(或複製後改寫再交出)者用 `cloneData`;只複製本套件自己產生之純資料,或複本不交出者,沿用 lodash 之 `cloneDeep`.新增使用處須先依此判定.
  6. **說明之用字**: 不寫「完全獨立」「深層複製一切」: 無法複製者交回原物件,位元組值上之自訂屬性不複製,`Map` 之鍵為原參照.
  7. **`opt.keepInstance`(預設 `false`;2026-12-29,wb1930,晚於 1.9.129)**: 為 `true` 時,類別實例(原型鏈不是該種類之原型與 `Object.prototype` 兩層者,含內建容器之子類別)不論在最外層或內層皆交回原物件: 含私有欄位或系統資源(連線、檔案代碼)之實例,複本之方法呼叫即拋錯.一般物件、陣列、`Map`、`Set`、`Date` 與位元組值照常複製,他執行環境者亦同.
  8. **偽造標籤者交回原物件**(同上): 以 `Symbol.toStringTag` 之存取器自稱內建種類而內部槽不符者,`cloneDeep` 拋錯或得空物件,故先以內部槽確認(`isBrand`).
  9. `opt` 有給物件才讀取: 本函數常於大量資料逐一呼叫,建立讀取器較複製小物件本身為慢.`isErr`、`getErrorMessage` 之選項同此作法.
  10. **`opt.skipUnreadable`(預設 `false`;2027-01-02,wl2135b,晚於 1.9.137)**: 為 `true` 時略過讀取即拋錯之部分(getter 拋錯、Proxy 之陷阱拋錯、已撤銷之 Proxy),其餘照複製;未給者原樣拋出.資料皆讀得到者,結果、存取器之執行次序與次數皆同未給.

      | 讀取拋錯之處 | 複本 |
      |---|---|
      | 物件之鍵(含 Symbol 鍵) | 沒有該鍵 |
      | 陣列之元素 | 自有之 `undefined`;長度不變、其後不移位 |
      | 整個值讀不到(已撤銷之 Proxy、列舉鍵即拋錯、陣列之 `length` 讀不到或不可信、種類之標籤讀不到) | 視同所在之鍵或元素讀不到;`Map` 之值者略過該組,`Set` 之成員者略過該成員,輸入資料本身者回 `undefined` |
      | 只用來決定複製方式之 `constructor`、`length`、首元素 | 略過該鍵,原型照保留 |

      `Map`、`Set` 之成員以內建之 `set`、`add` 放入,子類別覆寫者不被呼叫(來源之鍵值已是其處理過者);種類為 `Map`、`Set`、`Date` 等而依 `constructor` 建立時拋錯者,以內建者建立並照留原型;陣列元素因原型上有同索引之存取器而寫入拋錯者,以 `Object.defineProperty` 建立自有屬性.

      可與 `keepInstance` 併用.交回原物件者(規則 2、7、8)不走訪,其內讀取即拋錯之鍵仍在.巢狀(含最外層)上限 10,000 層,超過者拋 `RangeError`: 每次讀取皆回新物件之存取器使結構沒有盡頭;未給者約 2,000 餘層即因堆疊用盡而拋錯.**不以遞迴實作**: 遞迴至堆疊用盡之錯誤會被逐鍵之 `catch` 當成該鍵讀取拋錯,靜默少掉資料.建立複本之方式取自 lodash 之內部函數(`_initCloneObject` 等),lodash 升版時以規則 10 之對拍案核對.
- **站點全集**(`cloneData` 12 檔 18 處): `cache` 2、`clearXSS` 1(只用於位元組值,另補上自有屬性;晚於 1.9.136)、`filepathToTree` 5、`composeToTree` 2、`alive`、`arr2dt`、`arrGroupByMaxmin`、`arrLookupByMaxmin`、`arrPull`、`arrPullAt`、`arrReverse`、`dtmapping` 各 1.**刻意不套**(`cloneDeep` 7 檔 8 處): `arrFilterByNum`、`arrFilterByPnum`(複本只供篩選,只交出轉換後之數字)、`arrSort`(本檔自建之 `{ key, value }`)、`domShowImages`(顯示選項,內含之函數須保留原參照)、`flattenToConn`(`treeObj` 所給之鍵路徑)、`fsTask`(紀錄檔讀出之 JSON 字典)、`treeObj`(本檔自建之鍵路徑,2 處).盤點指令: `Grep "\bcloneData\(|\bcloneDeep\(" src`.
- **規則 7、8 之測試**: `test/cloneDataOpt.test.mjs`;未給選項者與修改前逐值相同: 固定種子 5,500 組 0 差異.
- **規則 10 之測試**: `test/cloneDataSkipUnreadable.test.mjs`(20 案);未給選項者與修改前、給 `true` 者與未給,於可讀之資料逐值相同: 固定種子 12,000 組 0 差異(含 `keepInstance`).
- **測試**: `test/cloneData.test.mjs`(`src`、打包後之 UMD〔測試時自行打包〕、沒有 `Buffer` 與 `SharedArrayBuffer` 之環境)、`test/cloneDataUses.test.mjs`(規則 5: 11 個函數於 `src` 與打包後之 CommonJS 各以內含 `Buffer`、`Error`、函數之值核對;使用 `cloneDeep` 之檔須與上列「刻意不套」相同).**只測 `src` 看不出共用記憶體**: ES 模組形式之 lodash 取不到 `Buffer`,走的是另一支;打包後之案另以自備之 `shareDeep`(`buffer.slice()`)作對照,證明檢查方法測得出共用;同時斷言打包後之 `cloneDeep` 亦不再共用(w-package-tools 1.1.44 起於打包時修正).
- **變更紀錄**: 2027-01-02(wl2135b,晚於 1.9.137)增規則 10;2026-12-28 公開(原內部檔 `_cloneData`),增規則 5、6,10 檔改用(破壞性變更第 193 項);2026-12-27 新建(破壞性變更第 190 項).
