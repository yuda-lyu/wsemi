# 規則帳本:公開之 opt 讀取函數 `getOptReader`:規則 18～35

本檔由 `rulebook_optreader.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

以下各條原在 〈R-OPT-READER-01〉 之下.

  18. **`rd.strictPath(key, def, spec)`**(`spec.abs` 見本條末之 2026-12-31 增訂)(嚴格,K3 例外之路徑鍵: 寫入目標、資料夾、檔案路徑;2026-12-13 第 1081 項⑫,wr1212 B-3 同批之使用端回饋〔≥3 處寬鬆讀寫入目標路徑〕): `spec` 為 `chkPath` 之 opt(`segment`、`nonBlank`、`file`、`winName`、`platform`;非一般物件視為 `{}`,不拋錯);拋錯之條件經 `rd.strict`: opt 非一般物件拋 `'invalid opt: must be a readable object'`、key 非字串拋 `'invalid opt.?: must be a non-empty string'`;未給原樣回傳 `def`(不檢查 `def`);給了則以 `chkPath(v, 'opt.<key>', spec)` 判定(key 經淨化至多 64 字元): 回 `''` 原樣回傳(不轉換、不 trim),否則拋 `Error(chkPath 之說明字串)`(如 `invalid opt.fdData: must be a non-empty string`、`… must not contain a NUL character`、`… must be a file path`);讀取拋錯者拋 `chkPath(undefined, …)` 之說明字串;不警告;給了 `''` 即拋錯(要視為未給者以 `rd.strict` 自訂 `check`);**不提供寬鬆版 `rd.path`**.**單一實作**: 判定本體在內部 `src/_chkPathMsg.mjs`(`chkPathMsg(v, name, rd)`),`chkPath` 與 `rd.strictPath` 共用,`getOptReader` 不 import `chkPath`(`chkPath` 自身 import `getOptReader`,否則成循環匯入),`_chkPathMsg` 不 import `getOptReader`(讀取函數由呼叫端傳入);**`_chkPathMsg` 亦不 import `_fsLink`**(其匯入鏈 `_fsParentDir → getPathParent → getClearPathName → getOptReader` 會成循環匯入,且使 `getOptReader` 之 UMD 打包帶入整個 `_fsLink`),受保護路徑之判定 `isProtectedFilePath` 自 `_fsLink` 移至不匯入任何模組之 `src/_fsProtected.mjs`(R-FS-PROTECTED-01 之單一實作,`_fsLink` 匯入後再匯出);`getOptReader.mjs` 之靜態匯入閉包釘為 15 檔(`_chkFsPath`、`_chkPathMsg`、`_const`、`_fsProtected`、`_numOpt`、`_numRange`、`_plainKind`、`_pmMarkHandled`、`_safeText`、`_winDevName`、`getOptReader`、`isFileName`、`isPlainObj`、`iseint`、`isenum`),不含循環,不含 `_fsLink`、`_chkFsDeps`、`getClearPathName`、`getPathParent`(`test/getOptReaderEnumPath.test.mjs`〈單一實作之守門〉;2026-12-27 起為 18 檔,增 `chkOrmStr`、`_arrayLength`、`_winNameRule`,全集以該測試所列為準);`chkPath` 之行為不變.另有差分測試(`rd.strictPath` 之判定與 `chkPath(v, name, spec)` 之 `''`/非 `''` 在 spec 全集 × 值語料上逐值相同).
  19. **`ropt.name`(訊息中代表設定物件之名稱;2026-12-20 ws1375,排程第 1393 項,使用端回饋)**: 上列各規則訊息中之 `opt` 一律改為 `name`(預設 `'opt'`)——嚴格讀取之 `invalid <name>.<key>: …`／`invalid <name>.?: …`／`invalid <name>: must be a readable object`、警告之 `[tag] invalid <name>.<key>: …`、未宣告鍵之 `<name>.<鍵>`／`<name>`、`rd.strictPath`(`<name>.<key>` 整串至多 64 字元,沿 `chkPath`).讀法同 `keys`、`known`(一般物件之自有資料屬性,存取器不呼叫、讀取拋錯不拋);非非空字串者用 `'opt'`;控制字元與零寬字元換 `?`、至多 64 字元;建立時讀一次.未給或給 `'opt'` 者訊息與警告之去重識別逐字同前;不同 `name` 之同 tag、同鍵之警告各自成立(去重 id 僅於 `name !== 'opt'` 時帶 `name`);`funLog` 之 `info` 不因 `name` 改變.**不提供逐次呼叫之改名**: 一個讀取器對應一個設定物件,多個區段各建一個讀取器(逐次傳參須改 14 個讀取方法之簽章,且使 `known`／`keys` 失去對應之設定物件).盤點指令: `Grep "invalid opt\b|invalid \$\{nm\}" src/getOptReader.mjs`——程式行之訊息一律 `${nm}`,`invalid opt` 只出現於註解與 JSDoc 範例.
  20. **`ropt.removed`(已移除或改名之鍵,給了即拒;2026-12-22 ws1443,排程第 1443 項,主控裁定,dspec V6「已移除之鍵」;使用端 w-scan-dep `src/scanOpt.mjs`、w-scan-stress `src/WScanStress.mjs`、w-data-html-minify `src/WDataHtmlMinify.mjs`、w-package-tools-e2e `src/assertBaselineMatch.mjs` 各寫一份,收錄依 R-SCOPE-01 判準 1)**: `getOptReader(tag, opt, { removed: { <已移除之鍵>: '<改用之說明>' } })`.
     - **拒絕而非取預設**: 該鍵給了(值非 `undefined`、`null`)或讀取拋錯(存取器、描述子取不到),於**建立讀取器時同步拋** `Error('invalid <name>.<key>: removed, use <說明>')`;說明為空字串(含非字串者,視為空字串)為 `invalid <name>.<key>: removed`;`<name>` 為規則 19 之 `ropt.name`(預設 `opt`).未給(含自有屬性值為 `undefined`、`null`)不拋,`false`、`0`、`''` 視為給了.
     - **多鍵**: 依 `removed` 宣告之順序(自有可列舉字串鍵之順序)拋第一個;至多取 1024 個(同 `keys`).
     - **opt 非一般物件、不可讀**(規則 2 之 `'invalid'`／`'unreadable'`)各鍵視為未給,不因 `removed` 拋錯(`rd.opt` 照現行).
     - **與 `known`／`debug`**: 先於任何警告即拋(含 `opt.debug` 為 true 時之未宣告鍵提示);未給時,`removed` 之鍵不列為「未宣告之鍵」(併入 `known` 之跳過集合).
     - **`removed` 本身之讀法同 `keys`、`known`、`name`**: 須為 `ropt` 之自有資料屬性且其值為一般物件,存取器不呼叫;否則視為未給,不拋錯;某項之說明須為該鍵之自有資料屬性且為字串,否則視為空字串;讀取拋錯者略過其餘(已取得者保留).
     - **每鍵只取一次描述子、只讀自有屬性**(規則 2): 與 `keys`、`debug` 共用單一快取 `entry(key)`,`removed` 之鍵同時為 `keys` 或 `debug` 時不重讀;讀取順序為 `keys`、`debug`、`funLog`、再 `removed` 之鍵.
     - **訊息只含程式常數**: 鍵名與說明經與規則 5 相同之淨化(控制字元、零寬與方向控制字元、孤立代理碼元換 `?`);鍵名至多 64 字元(同規則 19 之 `name`),說明至多 200 字元(同規則 7 之種類描述 `desc`;主控 2026-12-22 複審改定,原為 64: 說明為給使用端之改用指引,截斷即成半句);不含傳入之值(K9).
     - **未給 `removed`**: 行為與修改前逐位相同(`test/getOptReader.test.mjs` 等既有案全數不變).
     - **規格三句檢查(dspec §11)**: ①`removed` 不讀取任何決定刪除、接管或寫入範圍之鍵,只讀 `ropt` 之 `removed` 與其所列之鍵名之有無;②屬**拒絕**(給了即拋,不取預設),方向為更嚴(fail-closed),與 K3「非預期取預設」之相反方向,故不與 K3 衝突;③訊息固定詞彙、不含值.
     - **盤點指令**: `Grep "readRemoved\(|\.\.\.removed|of removed|: removed" src/_getOptReaderBase.mjs`(命中 9 行,其中程式行 5: `readRemoved` 定義、呼叫、`for … of removed`、拋錯訊息、`known` 跳過集合之 `...removed.map`;其餘 4 行為註解與 JSDoc);使用端之手寫版: `git grep -n -E "removed, use" -- src` 於各使用端套件(跨套件盤點由主控執行).
     - **測試**: `test/getOptReaderRemoved.test.mjs`(行為表每列、讀一次、讀取順序、與 `debug`／`name`／`known` 並用、淨化與長度上限(鍵名 64、說明 200)、1024 鍵、他 realm 與無原型之 `removed`、拋錯後無副作用、說明之描述子取不到仍列為已移除〔fail-closed〕且只對 removed 自有之鍵取描述子);修前紅 18/21(HEAD 之 src 鏡像跑該檔,3 案為「不拋錯」之行為保持).mutcheck(ws1443): 本函數改動行 `readRemoved` 與拋錯段之變異全殺或等價(等價: `readRemoved` 首行之 `d !== undefined && hasOwn.call(d, 'value')` 之 `&&`→`||`,例外被同一 try 接住且 `out` 仍空).
  21. **`ropt.prefix`(因輸入而拋之訊息之前綴;2026-12-24,晚於 1.9.125;收錄依 R-SCOPE-01 判準 1: 使用端以 try/catch 包住各次嚴格讀取,只為在訊息前加函數名)**: 凡因輸入而拋之訊息一律為 `<prefix>: <原訊息>`,含 `rd.strict` 與其衍生者、`removed`(規則 20)、`rejectUnknown`(規則 22)、`assertOpt`(規則 23)與 `rest` 所帶存取器(規則 24).**不加**: 程式誤用(`invalid check`、`invalid list`、`invalid rejectUnknown`、`invalid known`、`invalid omit`)與警告(已有 `[tag]`).讀法、淨化與長度上限同規則 19 之 `name`;未給、空字串、非字串、存取器者不加,訊息逐位同前.程式內凡因輸入而拋者一律經 `mkErr`.
  22. **`ropt.rejectUnknown`(拒收未宣告之鍵;2026-12-24)**: 為 `true` 時,opt 之自有可列舉字串鍵有不在宣告清單(`known`、`debug`、`funLog`、`removed` 之鍵)者,於建立讀取器時拋 `Error('invalid <name>: must only have keys a, b')`.
     - **訊息**列宣告過之 `known`(程式常數,淨化;合計逾 1000 字元者只列放得下之完整鍵名,其後 ` and N more`).
     - (2026-12-31,ws2063,晚於 1.9.133;使用端回報)**第一個未宣告之鍵為 32 字元以內之識別字者於末尾指出**: ` (unknown key: zz)`,判定同規則 13 之警告(`IDENT`);不是識別字者不指出,亦不改指其後之鍵(改指會使讀者以為只有那一個).鍵之列舉拋錯者不指出.鍵名本身可能為誤置之祕密者(值與鍵寫反),使用端不宜把訊息交給他人;README 載明.
     - **只列鍵名、不讀值**: 值為 `undefined` 之未宣告鍵亦拒;不可列舉鍵、Symbol 鍵、繼承鍵不檢查;鍵之列舉拋錯者同樣拒絕(無法確認即不放行).
     - **opt 本身**: 未給者通過;非一般物件或不可讀拋 `invalid <name>: must be a readable object`.
     - **先後**: 程式誤用 → `removed` → 未宣告之鍵 → 警告;通過者不再提示未宣告之鍵(`ropt.known` 之警告).
     - **程式誤用不得靜默成未啟用**(此選項用於決定刪除對象、存取控制之函數): `ropt` 有 `rejectUnknown` 此自有鍵而讀不出布林(非布林、存取器、`ropt` 本身非一般物件)拋 `invalid rejectUnknown: must be a boolean`;為 `true` 而 `known` 非陣列、讀取拋錯或無非空字串拋 `invalid known: must be an array with at least one non-empty string when rejectUnknown is true`;兩者先於讀取 opt,不論 opt 為何.連自有鍵都無法查詢之 `ropt`(已撤銷之 Proxy)同其他選項視為未給.
     - 此時 `known` 不套用警告用之 1024 個上限(套用即拒收其後之合法鍵).
  23. **`rd.assertOpt()`(2026-12-24)**: opt 給了而非一般物件或不可讀即拋 `invalid <name>: must be a readable object`(與規則 8 同一份 `errOpt`),否則回傳 `rd`(可於建立時串接);不讀任何鍵.供只以寬鬆讀取或 `rd.read` 讀鍵、而 opt 本身給錯仍須拒絕之函數使用;只讀一般之鍵者不呼叫(規則 7).
  24. **`rd.rest(omit)`(2026-12-24)**: 回傳新建之一般物件,為 opt 之自有可列舉字串鍵去掉 `omit` 所列者,供轉交下層.值取自共用快照(每鍵只讀原 opt 一次),原參照不複製;`undefined`、`null` 照帶;鍵數不設上限;一律以 `defineProperty` 寫入(`'__proto__'` 為自有屬性).
     - **讀取拋錯之鍵不略過**,帶為會拋 `invalid <name>.<key>: must be a readable value` 之自有可列舉存取器: 略過會使下層之嚴格鍵(寫入目標、刪除時機)由拒絕變成未給而用預設.後果為含此類鍵時不可直接展開或序列化,須先列入 `omit`.
     - opt 非一般物件、未給、不可讀或鍵之列舉拋錯者回 `{}`.**opt 給了而非一般物件、不可讀或列舉拋錯者,此時下層之嚴格鍵得預設而非拒絕**(與直接傳入 opt 不同);下層有嚴格鍵者先呼叫 `rd.assertOpt()`(規則 23)拒絕非一般物件與不可讀者.只有鍵之列舉拋錯(`ownKeys` 或 `getOwnPropertyDescriptor` 陷阱拋錯之 Proxy)而其餘可讀者 `assertOpt` 不拒,仍得 `{}`(已知限制).
     - `omit` 未給不去除任何鍵、非字串元素略過、給了而非陣列(含讀取拋錯)拋 `invalid omit: must be an array`.
  25. **`rd.arr(key, def, spec, desc, defDesc)`(寬鬆)與 `rd.strictArr(key, def, spec, desc)`(嚴格)(2026-12-27,晚於 1.9.128;收錄依 R-SCOPE-01 判準 1)**: 未給者原樣回傳 `def`(不檢測);有效者回傳檢測當下所取之**副本**(新陣列,元素本身不複製).
     - **判定**: 須為真陣列(`Array.isArray`,他領域之陣列亦收)且 `length` 可信(R-ARRAY-LENGTH-01 之 `readLength`);類陣列、`Set`、偽造標籤者、已撤銷之 Proxy、元素讀取拋錯者皆不合.依索引逐一讀取並檢測,每個元素只讀一次,讀得之值即收入副本: 檢測之值即使用之值.遇第一個不合者即停,不讀其後之元素(長度極大之稀疏陣列不致耗盡記憶體;未給 `check` 與 `take` 者仍與長度成正比).稀疏之格為 `undefined`.
     - **`spec`**(程式常數;未給為不逐元素檢測、個數不限、讀取全部元素): `check` 逐元素之檢測函數(判定同規則 3)、`desc` 元素之種類描述、`min` 最少個數(預設 0)、`take` 只讀取並回傳前幾個元素(其後者不讀取、不檢測;`min` 仍以整個陣列之長度計).只用到固定個數者給 `take`,如 `mdTable` 之 `aligns` 只讀欄數內者(R-MD-TABLE-01 規則 10).`spec` 非一般物件、`check` 非函數、`min` 或 `take` 非非負整數者於呼叫當下拋 `invalid spec: must be a readable object`、`invalid check: must be a function`、`invalid min: must be a non-negative integer`、`invalid take: must be a non-negative integer`,先於 opt 之判定(靜默忽略會使檢測失效而看不出).
     - **訊息**: 元素不合且給了 `spec.desc` 者指到第一個不合者: `invalid <name>.<key>[<序號>]: must be <spec.desc>`;`desc` 與 `spec.desc` 皆未給者為 `invalid <name>.<key>[<序號>]: must be a valid value`(自動組成之描述不足以說明);其餘(非陣列、個數不足、元素讀取拋錯,及只給 `desc` 者之元素不合)為 `invalid <name>.<key>: must be <desc>`,`desc` 未給者自動組為 `an array` 或 `an array with at least <min> elements`.不含值.
     - **寬鬆版**任一元素不合即整個取 `def`,不去除不合之元素後照用;警告之去重與 `funLog` 之 `key` 不含序號(同一鍵只告知一次).嚴格版之拋錯條件經 `strictRead`(規則 8 同一份).
     - **站點**: `src/_fsSafe.mjs` 之 `backupFallbackCodes`、`src/mdTable.mjs` 之 `aligns`、`src/estimateTicks.mjs` 之 `testTickNums`(只在 `inRange` 為 `true` 時).盤點指令: `Grep "rd\.(arr|strictArr)\(" src`(註解與 JSDoc 之外 3 處);於 `check` 內自行複製者: `Grep "\[\.\.\.v\]" src`(應為 0).
  26. **`rd.warn(key, desc, defDesc, lead)` 之 `lead`(2026-12-27)**: 訊息開頭之字,預設 `invalid`;供不是「給錯」之提示用,如沒有給而建議給者以 `missing` 得 `[tag] missing opt.<key>: must be <desc>, ignored`.非空字串才採用,淨化同規則 5,至多 32 字元;`invalid` 以外者另計去重,`funLog` 之 `reason` 為該字.未給者之訊息、去重與 `reason` 逐位同前.
  27. **`ropt.nested`(本設定物件為巢狀者;2026-12-27)**: 為 `true` 時不讀 opt 之 `debug`、`funLog`(`rd.debug` 為 `false`、`rd.funLog` 為 `null`,本讀取器不警告),二鍵同一般之鍵: `rejectUnknown` 為 `true` 時須列於 `known`,否則同未宣告之鍵一併拒收(提示之開關只在最外層,寫在內層者不生效,應拒收而非靜默忽略).有此自有鍵而讀不出布林者拋 `invalid nested: must be a boolean`,條件同規則 22 之 `rejectUnknown`(共用 `readFlag`).
  28. **`ropt.warned`(告知之去重範圍;2026-12-27)**: 呼叫端所給之 `Set`;本讀取器之全部警告以它去重,不與整個行程共用之去重表互通,使同一頁之多個元件實例各告知一次(各實例各持一個,每次讀取傳同一個).由本函數寫入識別字串,已有 256 個元素者不再警告.須為一般物件之自有資料屬性且為真 `Set`(以內部槽判定),其餘視為未給,不拋錯;`resetWarned()` 不清除之.
  29. **`rd.strictRaw(key)`(2026-12-28)**: 原樣回傳快照之值,不檢測種類;未給者為 `undefined`,自有之 `null` 照回 `null`(同 `rd.read`).讀取拋錯者拋 `invalid <name>.<key>: must be a readable value`,opt 本身非一般物件或不可讀、`key` 非字串者之拋錯同規則 8(經同一份 `strictRead`);訊息不含原錯誤之文字,不警告.與 `rd.read` 之差異只在讀不到時: `rd.read` 回 `undefined`,與未給分不出來.供決定範圍、寫入目標、篩選而種類由呼叫端自行檢測之鍵使用.
     - **`spec.max`(規則 25 之增訂;2026-12-29,wb1930,晚於 1.9.129)**: `rd.arr`、`rd.strictArr` 之個數上限,預設不限;以整個陣列之 `length` 判定,先於讀取任何元素.非非負整數(`undefined`、`null` 為未給)者於呼叫當下拋 `invalid max: must be a non-negative integer`.自動組成之描述只列有限制者: `an array with at least 1 element`、`an array with at most 5 elements`、`an array with at least 1 element and at most 5 elements`(1 個為單數).與 `take` 並用時仍以整個陣列之長度計.
     - **名稱之長度上限(規則 19 之增訂;同上)**: `ropt.name` 至多 200 字元(原 64;使用端之名稱為多層路徑時被截斷而指不出是哪一鍵),鍵名仍為 64.`rd.strictPath` 之 `<name>.<key>` 隨之至多 265 字元;`chkPath` 本身之名稱上限不變(`src/_chkPathMsg.mjs` 之 `chkPathMsg` 以第 4 參數 `nameMax` 給入,預設 64).
  30. **`rd.strictBol(key, def)`、`rd.strictFun(key, def)`、`rd.strictObj(key, def)`(2026-12-29,wb1930)**: 等同 `rd.strict` 分別配 `isbol`／`'a boolean'`、`isfun`／`'a function'`、一般物件(同規則 1 之 opt)／`'a readable object'`: 未給回 `def`,給了而不合或讀取拋錯者拋錯,訊息同規則 8.供安全相關或決定刪除、寫入之鍵使用(K3 之例外);一般之鍵仍用寬鬆讀取.
  31. **說明文字只在需要時組成(2026-12-29,wb1930)**: `rd.enum`、`rd.strictEnum` 之自動說明(`one of 'a', 'b'`)於要拋錯或警告時才組;清單本身之檢查仍於呼叫當下進行(程式誤用不得延後現形).同一清單 20 萬次讀取由 117～141 毫秒降為 11～13 毫秒.
  32. **`ropt.names`(單一值之完整名稱;2026-12-29,wb1930)**: `{ <鍵>: '<完整名稱>' }`,訊息中 `<name>.<key>` 整串改為該名稱,供不屬於某個設定物件之單一值(命令列之 `--port`、環境變數名).讀法、淨化同規則 19,至多 200 字元;只取自有資料屬性,非字串或空字串者視為未給.元素序號照接其後(`--port[2]`),`ropt.prefix` 照加.未給者訊息逐位同前.
  33. **`rd.pick(keys)`(2026-12-29,wb1930)**: 回傳新建之一般物件,只含 `keys` 所列而 opt 自有之鍵(**含不可列舉者**,`rd.rest` 取不到),順序依 `keys`,值取自共用快照(每鍵只讀一次),`undefined`、`null` 照帶.讀取拋錯之鍵同規則 24: 帶為讀取即拋 `invalid <name>.<key>: must be a readable value` 之自有存取器,不略過.opt 未給、非一般物件或不可讀者回 `{}`(先後同規則 24).`keys` 之非字串元素略過;非陣列(含未給、已撤銷之 Proxy)拋 `invalid keys: must be an array`(程式誤用).
     - **`spec.abs`(規則 18 之增訂;2026-12-31,wl2094,晚於 1.9.134)**: 恰為 `true` 時,`rd.strictPath` 回傳 `path.resolve` 後之絕對路徑,以取值當下之工作目錄為準(R-FS-CWD-01);預設不變.
       - 檢測與訊息一律以原字串;未給者原樣回傳 `def`,不轉換(同「不檢查 `def`」).
       - 與 `segment: true` 同給為程式誤用,不論該鍵有無給皆拋 `invalid spec.abs: must not be used with spec.segment`;執行環境沒有 Node.js 之 path 模組者(瀏覽器)拋 `invalid spec.abs: must be used where the path module of Node.js is available`.工作目錄已被刪除而無法轉換者拋 `invalid <name>.<key>: must be an absolute path when the working folder can not be read`,不交出相對路徑.
       - 已知限制: Linux、macOS 之「連結/..」依字面消去(同 `path.resolve`);須以作業系統到達之位置為準者原樣取值,交給 wsemi 之函數.
       - 測試: `test/getOptReaderAbsPath.test.mjs`.
  34. **`rd.bol(key, def)`(2027-01-01,晚於 1.9.135)**: `rd.strictBol` 之寬鬆版,恰等於 `rd(key, def, isbol, 'a boolean', String(def))`: 只收 `true`、`false`;未給取 `def` 不警告;其他值與讀取拋錯取 `def`,`debug` 時警告 `…: must be a boolean, using default <String(def)>`.`names`、`nested`、`warned`、`prefix` 同 `rd`.測試: `test/getOptReaderBol.test.mjs`(與 `rd(…)` 逐格對拍).
  35. **`rd.REQUIRED`(必須之鍵;2027-01-02,wl2135b,晚於 1.9.137;收錄依 R-SCOPE-01 判準 1: 多個使用端各自於嚴格讀取之後再判一次未給,並重寫同一句訊息)**: 作為嚴格讀取之 `def` 時,未給即拋錯,訊息與給了無效值者同一句.
     - **行為表**(嚴格讀取: `strict`、`strictInt`、`strictNum`、`strictEnum`、`strictPath`、`strictArr`、`strictBol`、`strictFun`、`strictObj`):

       | 該鍵 | `def` 為 `rd.REQUIRED` | 其他 `def`(不變) |
       |---|---|---|
       | 鍵不存在、值為 `undefined` 或 `null`、opt 未給 | 拋 `invalid <name>.<key>: must be <desc>`(陣列類不帶序號) | 回 `def` |
       | 有效值 | 回該值 | 同左 |
       | 無效值、讀取拋錯 | 拋同一句 | 同左 |
       | opt 給了而非一般物件 | 拋 `invalid <name>: must be a readable object` | 同左 |

     - **寬鬆讀取**(`rd`、`rd.bol`、`rd.int`、`rd.num`、`rd.enum`、`rd.arr`)以之作 `def` 為程式誤用: 無效時會把標記當成值交回,故於呼叫當下拋 `invalid def: must not be rd.REQUIRED except with rd.strict, rd.strictInt and the other strict readers`,不論 opt 之狀態與該鍵是否給了;`check`、`list`、`spec` 之誤用先於此.
     - 為 `Symbol`,各讀取器同一個值;同名之另一個 `Symbol` 為一般之 `def`.`rd.strictRaw` 沒有 `def`,不適用.
     - **單一實作**: 判定只在 `strictRead`;`strictInt`、`strictNum`、`strictArr` 以 `reqOr(def)` 轉交.盤點指令: `Grep "REQUIRED" src/_getOptReaderBase.mjs`.
     - 測試: `test/getOptReaderRequired.test.mjs`.
     - **`spec.min` 只看個數(規則 25 之說明;同上)**: `['']`、`[null]`、`[{}]` 皆算 1 個,與 `isearr` 視其為無效不同;由 `isearr` 改用者另以 `check` 排除空元素.測試同檔.
