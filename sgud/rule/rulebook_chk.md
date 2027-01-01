# 規則帳本(單值與資料陣列之共用檢測 chkValue／chkValues)

本檔收排程第 920 項子項 1(ws920a,2026-12-08)之規則.索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-CHK-VALUE-01 參數種類之判定與轉換以 `chkValue`／`chkValues` 為唯一實作

- **依據**: dspec〈輸入參數之檢測機制〉§3(種類)、§7 第 1、2 點(單值檢測、資料陣列檢測)、§7.2(N1／N2 之歸屬與資料陣列)、§6 V19、V20、V23、V24.
- **單一擁有者**: 宣告解析與判定 `src/_chkKind.mjs`(全部種類);數字類之宣告、判定與種類描述 `src/_chkNum.mjs`(只依賴 `isenum`、`iseint`、`_numRange`,故 `_rangeVal` 之使用者不因此帶入其他種類).對外 `src/chkValue.mjs`、`src/chkValues.mjs` 只做宣告錯誤之前綴與回傳形狀.
- **規則**:
  1. **回傳形狀**: `chkValue` → `{ ok, v, keep, msg }`;`chkValues` → `{ ok, vs, keepIdx, msg }`.有效時 `msg` 為 `''`;無效時 `v`／`vs` 為 `undefined`、`keep` 為 `false`、`keepIdx` 為 `[]`.每次回新物件(新陣列).
  2. **不拋錯**: 對任何 `v`、`kind`、`name`、`opt` 皆不拋錯;判定中拋錯(Proxy 之陷阱等)視為無效(`must be a readable value`);組訊息失敗(`name` 與訊息合計超過字串上限之 `RangeError`)回 `chkValue: can not build the message`／`chkValues: can not build the message`(外審 sol #05).
  3. **不呼叫被檢測值之方法**: 只以 `typeof`、原始值比較、原型(O1,同 `isPlainObj`)、`Array.isArray` 與內建之內部槽判定(U1 之 `_slotKind`;包裝物件以 `util.types.isBoxedPrimitive`,取不到時以各包裝類別之內建 `valueOf` 之品牌檢查)判定;字串之去空白用載入時取得之 `String.prototype.trim`.包裝物件一律無效(O1 亦然,含改過原型者;外審 sol #06).已知限制: Node 之 Blob 無內部槽,品牌檢查讀值之內部 Symbol 鍵——可偵測之 Proxy(Node 之 `util.types.isProxy`)先判無效、不觸發陷阱(外審 sol #03);以 Blob 原型加複製之內部 Symbol 屬性冒充之物件仍判有效,且其該等屬性之 getter 會被執行(無不讀屬性之判法);瀏覽器與 Node<20.16 取不到 `util.types`,Proxy 不可偵測.
  4. **訊息**: `invalid <name>: must be <種類描述>`;`chkValues` 之元素為 `invalid <name>[i]: …`(第一個無效元素即停).不含輸入值;界值、列舉值為宣告者之程式常數,可寫出.`name` 非空原始字串以外以 `?` 代替.
  5. **宣告錯誤 fail-closed**: `kind` 不在表內、`opt` 非一般物件、所用之鍵為存取器或值不合者,回 `ok: false`,訊息以 `chkValue: `／`chkValues: ` 為前綴(§6 V19 之轉交前綴);不改用預設(宣告錯即無從判定).`opt` 只讀所用種類之鍵之自有資料屬性,他鍵忽略;`undefined`、`null` 之鍵視為未給.
  6. **數字類取值**: 非 N3 者以 `isenum`(整數以 `iseint`)判定後 `Number(v)`;N3 只收原始 number.`-0` 原樣回傳.範圍比較不加容差.
  7. **資料陣列**: 容器須 `Array.isArray`(已撤銷之 Proxy 為 `must be a readable array`),非陣列之訊息 `must be an array`(`opt.nonEmpty` 為 `true` 時同空陣列為 `must be a non-empty array`),`length` 經 `_arrayLength.readLength`(R-ARRAY-LENGTH-01);元素以自有屬性描述讀取,存取器為 `must be a readable value`(不呼叫 getter),空洞視為 `undefined`,不讀繼承之索引.空陣列預設有效,`opt.nonEmpty` 為 `true` 時無效.已知限制(外審 sol #04): 長度之核對以 `Object.keys` 列自有可列舉之索引——陣列 Proxy 之 `getOwnPropertyDescriptor` 陷阱於後方索引拋錯者,先報容器 `must be a readable array`(不報第一個無效元素之索引);以不可列舉之索引配合謊報較短之 `length` 者,該索引不檢測(同 R-ARRAY-LENGTH-01 之「Proxy 隱藏索引鍵無從偵測」;改以 `Reflect.ownKeys` 核對可補,影響 `_arrayLength` 之 12 個使用檔,列待辦).
  8. **宣告之防呆**(外審 sol #05、#07、#08): `S3` 之描述超過 1000 字元者改為 `one of the values in opt.list`(描述於宣告時組字,不因允許值過長而拋錯);`N1` 之 `opt.markers` 之鍵有頭尾空白(`String.prototype.trim` 所去者)為宣告錯誤 `invalid opt.markers: must be a plain object of valid numbers whose keys have no leading or trailing whitespace`(輸入去頭尾空白後比對,帶空白之鍵永遠比不中;空字串之鍵合法);只有一端而無任何有限數可滿足(不含端點之下界為 `Number.MAX_VALUE`、上界為 `-Number.MAX_VALUE`)者同範圍為空.
  9. **快路徑(效能,行為不變;2026-12-19 ws1369b)**: 容器可確知非 Proxy(`_chkKind.isKnownNonProxy`,需 `util.types.isProxy`;瀏覽器無此法,恆走原路徑)者,`length` 取資料屬性(不列 `Object.keys`);逐元素以 `hasOwn`、`__lookupGetter__`(載入時取得;取不到者整個不啟用)確認為自有且非存取器、值為原始 `number` 才直接取值,遇第一個不合者起**該次呼叫改走原路徑**(以屬性描述讀取,規則 7).只改取值方式,判定仍經 `kindJudge`.測試:`test/chkValues.test.mjs`(快路徑與原路徑以透明 Proxy 對照、繼承之資料屬性與存取器、Proxy 走原路徑、快路徑確實啟用〔`getOwnPropertyDescriptor`、`Object.keys` 呼叫 0 次〕).
  10. **打包消除(2026-12-19 ws1369b)**: `_chkKind.judgeCore` 為 if 鏈(非 `switch`)、內部 `kindJudge(v, kind, d, st)` 傳字面種類,Rollup(4.69.1,字面參數最佳化)於全打包只用單一字面種類時刪除他種類之分支;模組層之呼叫加 `/*#__PURE__*/`(`TYPES`、`BOX_VALUE_OF`、`trim`、`_slotKind`、`_pmMarkHandled`).full wsemi UMD 因有多種種類使用者,保留全部.

### 套件內之使用站點(晚於 1.9.136;盤點指令: `git grep -n "chkValue(" -- src`)

- 已套: `estimateTicks`、`interp1`、`judge`、`preciseNum`、`color`(`toRatio`、`toCount`)、`sepInt`(`v`)、`str2sha`、`_execPortPids`.訊息與行為同改寫前(38,376 格對拍 0 差).
- 刻意不套(訊息、範圍描述或判定次序與本函數不同,改用即改變輸出): `rep`、`repObj`、`strTruncate`、`sepInt` 之 `n`、`matat`、`pmTimeout`、`pseudoRandom`、`interp1` 之 `px`、`fsDownloadFileVerifyCore` 與 `fsEnsureBinsCore` 之大小、`cvOrmFind`、`lowerFind`、`rang`、`_readMaxNodes`、`_getOptReaderBase`.

### 種類表(kind → 判定、轉換、訊息;對照 dspec §3)

| kind | 判定(有效者) | 轉換(v) | 種類描述(訊息) | 對照 §3 |
|---|---|---|---|---|
| `N1` | 有效數字(同 `isenum`;`opt.int` 時同 `iseint`)且合範圍;其他原始字串為標記 | 數字 → `Number(v)`;標記 → 原字串(`keep: true`,不去空白);`opt.markers` 對中(去頭尾空白、區分大小寫)→ 對應之數字(`keep: false`) | 型別無效 `a number, numeric string or marker string`;數值而不合整數或範圍者同 N2 之描述 | §3.2 N1、標記對應、§7.2 表(`'Infinity'`、`'0x10'`、`'1e400'`、`''` 為標記) |
| `N2` | 同 `isenum`(`opt.int` 時同 `iseint`)且合範圍 | `Number(v)` | `a valid number`／`an integer`／範圍描述(見下) | §3.2 N2、N2 範圍子型、§7.1 |
| `N3` | 原始 number 且有限(`opt.int` 時安全整數)且合範圍 | 原值 | `a finite number`／`an integer`／範圍描述 | §3.2 N3 |
| `B1` | `true`、`false` | 原值 | `a boolean` | §3.3 B1 |
| `B2` | `true`、`false`,或去頭尾空白後為 `'true'`、`'false'` | 布林 | `a boolean or 'true'/'false'` | §3.3 B2 |
| `B3` | `'y'`、`'n'` | 原字串 | `'y' or 'n'` | §3.3 B3 |
| `S1` | 長度大於 0 之原始字串 | 原值 | `a non-empty string` | §3.4 S1 |
| `S2` | 原始字串 | 原值 | `a string` | §3.4 S2 |
| `S3` | `opt.list` 之一(完全相同) | 原值 | `one of 'a', 'b'`(超過 1000 字元者 `one of the values in opt.list`) | §3.4 S3 |
| `T1` | `YYYY-MM-DD` 且為真實日期(年 0000～9999) | 原值 | `a date string YYYY-MM-DD` | §3.5 T1 |
| `T2` | `YYYY-MM-DDTHH:mm:ss`,`.SSS` 依 `opt.ms`、時區依 `opt.tz`(`'none'`／`'opt'`／`'req'`,預設 `'opt'`) | 原值 | `a time string YYYY-MM-DDTHH:mm:ss` + `[.SSS]`／`.SSS` + ` with an optional time zone (Z, +HH:mm or -HH:mm)`／` with a time zone (…)` | §3.5 T2(「各函數宣告收哪幾種」以 `opt.ms`、`opt.tz` 宣告) |
| `F1` | `typeof v === 'function'` | 原值 | `a function` | §3.6 F1 |
| `O1` | `isPlainObj`,且非陣列(`Array.isArray`)、非包裝物件(含改過原型者) | 原值 | `a plain object` | §3.6 O1(排除陣列)、§7(包裝物件無效) |
| `U1` | `opt.type` 之一(`Uint8Array`〔含 Buffer〕、`ArrayBuffer`、`Blob`;以內部槽判定;Blob 之可偵測 Proxy 無效) | 原值 | `a Uint8Array`、`an ArrayBuffer`、`a Blob`、`a Uint8Array or Blob` 等 | §3.6 U1 |

- **不收**: `S4`(識別字、路徑、網址依用途已有單一擁有者 `chkOrmStr`、`chkPath`、`fsDownloadFileVerify` 之網址)、`X`(一律有效,不需檢測)、`T3`(依 N2;時刻入口之例外依 N3)、`A1`～`A3`(以 `chkValues` 之元素種類表達;A2 列物件陣列之錯誤處置由各函數宣告,另議).
- **數字類範圍之鍵**: `int`(布林)、`min`／`max`(含端點)、`gt`／`lt`(不含端點,`int` 時不可給)、`use`(非整數取 `isenum` 之 use 表,整數取 `iseint` 之 use 表,`_numRange` 單一來源);各項取交集;界值須為有效數字(整數宣告須為有效整數);範圍為空者 `invalid opt: must declare a non-empty range`.
- **範圍描述**: 未限 → `a valid number`(N3 `a finite number`)、`an integer`(界值等於安全整數界線者視同未限);`gt 0` → `a positive number`;`min 0` → `a non-negative number`;整數 `min 1` → `a positive integer`、`min 0` → `a non-negative integer`;兩端皆含 → `a number from A to B`／`an integer from A to B`;其餘 `a number > A and <= B` 之類、`an integer >= N`／`<= N`.

### 既有同類檢測之收斂(子項 1)

| 站點 | 與 chkValue 之語意 | 處置 | 證據 |
|---|---|---|---|
| `src/_rangeVal.mjs`(random 系 10 函數之 vstart、vend) | 同(N2／N2 整數,無範圍;`undefined`、`null` 取預設為呼叫端之處置,保留於本檔) | 改經 `_chkNum.numJudge` 與 `DECL` | HEAD 鏡像對拍 5744 案 0 差;負對照 5 種皆抓到(`-0` 轉 0、收 `Infinity`、訊息改字、回字串、先檢 rmin) |
| `src/_maxminsLimits.mjs`(`arrGroupByMaxmin`、`arrLookupByMaxmin`) | 同(N2,訊息帶 `maxmins[i].鍵`) | 改經 `_chkNum` | 同上 |
| `getOptReader`、`_optVal`、`_numOpt`(isenum／iseint 之 opt) | 不同: opt 類非預期即改用預設(K3 寬鬆),不回訊息 | 不改 | — |
| `cbol`、`isbol` | 不同: `cbol` 收 `'1'`、`1` 等(非 B2);`isbol` 為判斷類 | 不改(§7 明定語意不變) | — |
| `arrSort` 之分組 | 不同: 數值依 `isnum`(收 `Infinity`、`'0x10'`;使用者 2026-10-31) | 不改 | — |
| `_arrNum`(廣義數字陣列計算) | 不同: 非有效者以 `opt.base` 代入、不使入口失敗(第 221 項待決 15) | 不改 | — |
| `_chkHashType` | 不同: 安全相關列舉,`crypto.getHashes()` 之動態集合 | 不改 | — |
| `_scrollOpt` | 不同: 寬鬆讀取(K3) | 不改 | — |
| 各函數入口之行內檢測(`src` 內 `must be a valid number` 等 135 檔 239 處) | 多數同語意 | 本輪不逐站改寫(範圍外;逐站改寫須逐函數對拍),列待辦 | `Grep "must be (a valid number|an integer|…)" src` |

### 測試與量測

- `test/chkValue.test.mjs`(數字類矩陣 42 列 × 4 種宣告、K4、範圍與描述、標記對應、布林類 V24-2、字串類、日期時間類、F1／O1／U1〔含他 realm〕、不呼叫方法與 Proxy 陷阱、不帶值、name、宣告錯誤、opt 為 Proxy、回新物件;載入時取得 util.types 之探測以子行程換 `globalThis.process` 重新載入〔`test/tools/chkKindProbeRunner.mjs`〕;S3 多值描述之 1000／1001 字元邊界)、`test/chkValues.test.mjs`(轉換、索引訊息、N1 保留與 keepIdx、與 chkValue 一致、容器、空陣列、元素之存取器／空洞／繼承索引／陷阱拋錯、不呼叫方法、宣告錯誤).
- 收斂之對拍: `tmp` 一次性腳本(HEAD 鏡像),結果見本輪報告;收斂後既有測試(`arrGroupByMaxmin`、`arrLookupByMaxmin`、`random*`、`pseudoRandom*`、`optValG4randRandom`、`randomOptRandom` 共 16 檔)照綠.
- 效能(現值見〈變更紀錄〉2026-12-20;以下為 Node v24,本機,2026-12-08): `chkValues` 100 萬筆 N2 約 190 ms、N1(含 10% 標記)約 170 ms;`chkValue` 逐筆 100 萬次(無 opt)約 30 ms、(帶 `{ int: true, min: 0 }`,每次解析宣告)約 340 ms——大量逐筆呼叫者宜改用 `chkValues` 或於迴圈外不重建 opt 物件(宣告解析每次執行).

### 變更紀錄

- 2026-12-20(ws1375,排程第 1385 項;晚於 1.9.118): 一般路徑之輸出陣列依已核對之 `length` 預配置(`out[i] = st.v`,不 `push`;任一元素無效即回失敗而不交出);未給 `opt` 而帶 `nonEmpty` 之宣告快取凍結(`_chkKind.bareExtra`,免每呼叫展開複製).回傳與拒收逐位不變(對拍 45296 組＋污染 `Object.prototype.nonEmpty` 150 組＋隨機 4000 組,Node 0 差;瀏覽器 45296 組 0 差;植入變異可偵出).效能(5 輪中位數,N2;改前→改後;Node v24.22.1／headless shell Chromium 159.0.8154.6): Node 1024 點 0.0303→0.0293 ms、65536 點 2.35→1.90 ms、1048576 點 36.2→31.2 ms;瀏覽器 0.0537→0.0522、4.78→4.64、86.6→81.2 ms;n=0／1／8(Node)0.034→0.024、0.082→0.066、0.298→0.285 µs.每呼叫固定成本約 25～37 ns,其餘為每元素成本(Node 每元素約 29 ns,其中讀存取器之判定約 15 ns).**瀏覽器不設快路徑**: 頁面腳本無法判定 Proxy(對 Proxy 透明;`Array.isArray` 穿透;`structuredClone` 拋錯於 Proxy 但對真陣列呼叫 getter,不可用),而 `length` 核對與逐元素自有屬性讀取為 R-ARRAY-LENGTH-01 與本條之語意所需.
- 2026-12-19(ws1369b,排程第 1369 項①、⓪之五;晚於 1.9.117): ①`chkValues` 增快路徑(規則 9);②判定改為 if 鏈並加 `/*#__PURE__*/`,使打包器(Rollup)於單一字面種類時可消除未用之種類(規則 10);回傳與拒收之行為逐位不變(新舊對拍 40320 組、純量 98112 組,0 差).
- 2026-12-08(ws920a): 新增本條;`verifyValue` 移除(破壞性變更第 116 項),替代用法見 README〈Next release〉.
- 2026-12-08(ws920a 外審後): 規則 2 增組訊息失敗之固定訊息;規則 3 之 O1 排除陣列與包裝物件(含改過原型者)、U1 之 Blob 先拒可偵測之 Proxy;規則 7 增 `nonEmpty` 時非陣列之訊息與兩項已知限制;新增規則 8(S3 描述上限、標記之鍵、單端之空範圍).
