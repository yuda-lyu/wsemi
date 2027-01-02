# 規則帳本:一般物件、thenable 與路徑參數之單一判定

本檔由 `rulebook_judge_nothrow.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## R-PLAIN-OBJ-01 一般物件之判定只有一份: 對外 `isPlainObj(v)`(內部 `_plainKind`),只看原型、不讀標籤、不寫入、不呼叫存取器、永不拋錯(排程第 770 項;2026-11-30 a774)

- **依據**: dspec〈輸入參數之檢測機制〉表 O1「一般物件: 原型為 `Object.prototype` 或 `null`」、§4 V4(opt 須為一般物件,不讀 `Symbol.toStringTag`);ws774 審計報告 §3.1(沿 `ltdtmerge` 之 `isPlain`,不用 lodash `isPlainObject`: 其結果受 `Symbol.toStringTag` 左右且判定時暫寫並刪除受檢物之屬性);主控補充「`isPlainObj` 對外」(使用者已確認名稱).
- **規則**:
  1. `isPlainObj(v)`: `typeof v === 'object'` 且非 null,原型為 `Object.prototype` 或 `null` ⇒ true;原型之原型為 null 且原型之自有 `constructor` 為**資料屬性**、其值為函數且 `Function.prototype.toString` 結果等於原生 `Object` 者(他 realm 之原生 Object 原型)⇒ true;其餘 false.判型拋錯(已撤銷之 Proxy、陷阱拋錯)⇒ false,不拋錯.
  2. 不讀 `Symbol.toStringTag`(偽標籤不影響;讀標籤即拋錯之一般物件為 true——`test/isThrowFree.test.mjs` 對本函數之「型別無法判定恆為 false」另列例外)、不寫入受檢物、不呼叫存取器(`constructor` 以描述子取);Proxy 只觸發 `getPrototypeOf`(他 realm 原型者另觸發該原型之 `getPrototypeOf` 與 `getOwnPropertyDescriptor`).
  3. 內建於載入時取得(`Object.getPrototypeOf`、`Object.getOwnPropertyDescriptor`、`Object.prototype.hasOwnProperty`、`Function.prototype.toString`).
  4. 判型之內部函數 `_plainKind(v)` 回 `'plain'`／`'other'`／`'error'`,供 `getOptReader` 區分 `'invalid'` 與 `'unreadable'`;`isPlainObj` 為其薄殼.
  5. **已知限制**: 原型為「無原型且自有 `constructor` 為原生 Object 函數」之物件(結構同他 realm 之 Object.prototype,只檢 `constructor`)判為 true;`arguments` 物件與模組命名空間物件(原型為 `Object.prototype`／`null`)判為 true.
- **wsemi 內自寫判定之處置(逐處;主控派工列 6 處)**:
  | 站點 | 判定 | 處置 | 理由 |
  |---|---|---|---|
  | `src/ltdtmerge.mjs:19`(原 `isPlain`) | 原型 `Object.prototype`／null 或他 realm 原生 Object 原型,不讀標籤 | **改用**(`let isPlain = isPlainObj`) | 本規則之來源,語意相同;差異只在判型拋錯由外拋改回 false(該值改為直接取用)、`constructor` 為存取器者不再呼叫而判 false |
  | `src/importResources.mjs:17`(原 `isPlainObj`) | 原型為 null 或原型之原型為 null(O1) | **改用** | 註解所載語意即 O1;原寫法另收「原型為任一無原型物件」者(近似實作之缺口),改用後拒收(`invalid pathItems: …`);判型拋錯原由外層 try 轉為同一訊息,不變 |
  | `src/_numOpt.mjs:160`(原) | 另要求 `[object Object]` 標籤,原型之自有 `isPrototypeOf` | **改用**(2026-12-01 ws801,第 792 項;原 a774 列「不改」) | 原則 4(所有入口一致)、14(不留相容): 自寫判定刪除,`import isPlainObj`;只 `parseNumOpt` 用之(呼叫者只 `isenum`、`iseint`: `Grep "parseNumOpt\(" src/`),`_optVal` 之 `opt.debug` 讀取不經此判定.行為改變: 帶偽 `Symbol.toStringTag`(含讀標籤即拋錯)之一般物件與 `arguments` 物件改讀其鍵;原型只以自有 `isPrototypeOf` 仿 `Object.prototype`(無原生 Object 之 `constructor`)者改視為未給(破壞性變更第 99 項) |
  | `src/_cellText.mjs:144`(原) | 同 `_numOpt` | **改用**(同上,第 792 項) | 與 `_numOpt` 同步改,不分歧;只 `readFill` 用之(`ltdtkeys2mat`、`ltdtkeysheads2mat` 之 `opt.empty`／`opt.emptyHead`、`matConcat` 之 `opt.empty`),行為改變同上 |
  | `src/cvOrmFind.mjs:243` | 非陣列、原型為**同 realm** `Object.prototype` 或 null、標籤 `[object Object]`、非 TypedArray | **不改** | 刻意不收他 realm 物件且要求標籤(w-orm 條件白名單之形狀檢核,`rulebook_orm-find.md` R-FIND-01;載入時取得之內建),語意不同 |
  | `src/clearXSS.mjs:41`(`newObj`)、`:240` | `newObj` 為 lodash `initCloneObject` 之複製原型規則;`:240` 為快速路徑之 `[object Object]` 且同 realm `Object.prototype` | **不改** | 非一般物件判定(前者決定複本之原型,後者為快速路徑之條件,其餘走慢路徑),語意不同 |
- **站點**: `src/isPlainObj.mjs`(新,對外)、`src/_plainKind.mjs`(新,內部);`src/index.mjs` 重產增 1 行.使用: `src/getOptReader.mjs`、`src/ltdtmerge.mjs`、`src/importResources.mjs`;2026-12-01 ws801(第 792 項)增 `src/_numOpt.mjs`、`src/_cellText.mjs`.測試另見 `test/isenum.test.mjs`、`test/iseint.test.mjs`(E7／I8 之「第792項」2 案,原「讀標籤即拋錯之一般物件視為 {}」之斷言改為讀其鍵)、`test/elemLevelRulesB3.test.mjs`(第792項 1 案).
- **盤點指令**: `Grep "getPrototypeOf" src/`(自寫原型判定之候選),逐處對照上表;新增者須用 `isPlainObj` 或寫明不同之理由.
- **測試**: `test/isPlainObj.test.mjs`(P1 一般物件 18 種、P2 偽標籤與讀標籤拋錯、原始值、非一般物件 23 種、他 realm 之 constructor 判準 5 種、P3 惡意值集與判型拋錯 4 種、P4 陷阱計數與存取器不呼叫、P5 全域改寫);`test/getOptReader.test.mjs`(rd.opt 與 `isPlainObj` 同一判定);`test/ltdtmerge.test.mjs`(判型拋錯之 Proxy 直接取用、他 realm 與偽標籤依鍵合併)、`test/importResources.test.mjs`(`protoNullProto` 拒收);`test/isThrowFree.test.mjs`(本函數之例外).變異 M17～M21、M28、M29 全殺.
- **變更紀錄**: 2026-11-30 a774 新建(破壞性變更第 97 項).2026-12-01 ws801(第 792 項): `_numOpt`、`_cellText` 改用(上表);修前紅 5/5(isenum 2、iseint 2、elemLevelRulesB3 1),變異 2/2 殺(還原標籤判定: `_numOpt` 使 isenum／iseint 之第792項案紅 2、`_cellText` 使 elemLevelRulesB3 紅 1);破壞性變更第 99 項.

## R-THENABLE-01 「`await` 會等待之值」之單一判定 `isThenable(v)`(使用者 2026-12-29 裁定收錄)

- **依據**: 收錄判準 R-SCOPE-01 之 1、2.15 個套件 26 處與本套件 4 處各自手寫 `v && typeof v.then === 'function'` 之變體: 有的漏掉帶 `then` 之函數,有的於 `then` 讀取拋錯時整個拋出.
- **規則**:
  1. 物件或函數,且其 `then` 為函數者為 `true`(與語言之 `await` 相同);原始值一律 `false`,不看其原型上之 `then`.
  2. `then` 只讀取一次、不呼叫,不讀其他屬性(不看標籤,不看 `subscribe`).
  3. 任何輸入皆不拋錯(R-JUDGE-NOTHROW-01): 讀取 `then` 即拋錯者(會拋錯之 getter、已撤銷之 Proxy)回 `false`;此與 `await` 不同,`await` 會因該錯誤而拒絕.
- **何時用哪一個**:
  | 情形 | 用法 |
  |---|---|
  | 可在非同步函數內直接等待 | 直接 `await`,不先判斷(`await` 一般值即得原值) |
  | 對方回傳一般值時須維持同步;不等待結果但須接住其拒絕;只支援同步而須拒收非同步之結果 | `isThenable` |
  | 須辨認原生 Promise 之標籤 | `ispm`(維持標籤判定,R-JUDGE-NATIVE-01 規則 3;自訂 thenable、資料庫查詢建構器、第三方 Promise 函式庫之物件為 `false`) |
- **站點**: `src/isThenable.mjs`(對外).使用: `src/_execPortPids.mjs`(`driveSync`)、`src/_execProcList.mjs`(同步模式)、`src/_errInUse.mjs` 與 `src/fsReadJsonCore.mjs`(拒收非同步之結果)、`src/pmTimeout.mjs`(`valueTimeout`).`src/_numOpt.mjs` 之 `warnOnce` 自 2027-01-02 起改用 `pm2resolve`(不呼叫只有 `then` 之物件,R-CALLBACK-01).`src/ispm.mjs` 之 `then` 為標籤判定之一部分,刻意不套.
- **改用後之差異**: 注入之 `opt.exec` 於同步模式回傳帶 `then` 之函數者,訊息由 `result is not an object` 改為 `exec returned a Promise, which the sync version cannot wait for`;回傳之物件讀取 `then` 即拋錯而其他屬性可讀者,訊息由該錯誤之文字改為 `code[null]`.兩者改前改後皆為失敗;其餘 64 格(17 種回傳值 × 2 函數 × 同步與非同步)不變.
- **盤點指令**: `Grep "\.then === 'function'" src/`,預期只有 `isThenable.mjs`、`ispm.mjs`.
- **測試**: `test/isThenable.test.mjs`(以語言之 `await` 為對照: 會等待者 14 種、得原值者 25 種;讀取即拋錯;只讀一次而不呼叫;原始值不看原型;與 `ispm` 之分別;入口匯出),`test/isThrowFree.test.mjs` 自動入表.變異 11 項殺 10,餘 1 項(不先排除 `null`)等價: 讀取拋錯後同樣回 `false`.
- **變更紀錄**: 2026-12-29 新建(只新增函數,非破壞性變更).

## R-CHKPATH-01 路徑參數與路徑之一段之單一判定 `chkPath(v, name, { segment })`(排程第 770 項②;2026-11-30 a774)

- **依據**: ws774 審計報告 §3.2;收錄(dspec〈wsemi收錄原則〉)判準 1(使用端 Gitea 方案所列兩個資料下載套件各自寫一份「非空字串、不含 NUL、一段另經 `isFileName` 之 Windows 嚴格規則」之判定,布林判定相同)、判準 2(延伸 `_chkFsPath`〔R-FS-INVALID-PATH-01〕與 `isFileName`).
- **規則**:
  1. 回 `''`(有效)或 V19 說明字串,永不拋錯,不回顯值;基本判定即 `_chkFsPath`(非空字串、不含 NUL;其內部回 `null` 之慣例不變,公開函數轉為 `''`).
  2. `opt.segment === true` 時另須 `isFileName(v, { platform: 'win32', win32Strict: true })`(固定 Windows 嚴格規則,各平台同結果),否則 `invalid <name>: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)`;基本判定在前(數字雖為 `isFileName` 所收,仍回非空字串之訊息).
  2a. `opt.nonBlank === true` 時整串不可為純空白(`invalid <name>: must be a non-blank string`),且(2026-12-24)路徑之任一段亦不可為純空白(`invalid <name>: must not contain a blank path segment`): 以 `/` 與反斜線切分(第一段先去磁碟代號 `X:`),長度大於 0 而 `trim()` 後為空之段即不合,如 `'./  '`、`'a/ /b'`、`'C:  '`——多為組路徑時帶入空白值所致,實際可建立名稱只有空白之資料夾.空段(連續、起首或結尾之分隔字元,UNC 之前置雙分隔字元)與首尾帶空白而非全空白之段不在此列.單一實作 `_chkPathMsg.mjs` 之 `hasBlankSeg`,`chkPath`、`rd.strictPath`、`fsChkFileTarget`(固定 `nonBlank`)同此.
  3. `name` 經 `_safeText`(至多 64 字元,控制、零寬與方向控制字元換成 `?`),非字串或空字串為 `'value'`.
  4. opt 依 V4 經 `getOptReader('wsemi chkPath', opt)` 讀 `segment`(布林,須恰為 true;`opt.debug` 時非布林警告).
  5. (2026-12-07 ws917a,排程第 917 項第 6 項,dp916 回饋 #11;收錄判準 1: 使用端以「可寫之檔案路徑」自寫判定)`opt.file === true` 時另須為**可寫入之檔案路徑**(`isWritableFilePath`): ①與寫入類 fs 函數之入口拒收同一判定 `isProtectedFilePath`(R-FS-PROTECTED-01: 以 `/` 或反斜線結尾、最末段為 `.` 或 `..`、空根、磁碟根與 `C:`、UNC 之 `\\srv` 與分享根、`\\.\` 起首之裝置命名空間〔含具名管道〕、`\\?\` 起首而其後非磁碟亦非 UNC 者)為否;②最末段(以 `/` 與反斜線切分;只有一段者先去掉起首之 `X:`)須經規則 2 之 `isFileName` Windows 嚴格規則(控制字元、`<>:"|?*`、尾端點或空白、保留裝置名為否);否則 `invalid <name>: must be a file path`.順序在 `segment` 之後;非布林視為 `false`(`opt.debug` 時警告).**預設(未給)不變**.只判字串形態,不查檔案系統(存在與否、上層是否為資料夾由寫入函數判).
  6. (2026-12-27,晚於 1.9.128;收錄判準 1: 使用端須於工作開始前先檢查輸出路徑,而寫檔函數之名稱判定原只有內部函數)`opt.winName === true` 時另拒收 Windows 上其他程式無法開啟或刪除之名稱,判定與訊息即寫檔函數所用之同一份(R-FS-WINNAME-01,`src/_winNameRule.mjs`): `a./b.txt`、`a /b.txt`、`nul/b.txt` 拒收而 `nul.txt` 放行.
     - 只適用 Windows: `opt.platform` 為字串者恰為 `'win32'` 才判定,未給或非字串依執行環境,取不到平台者(瀏覽器)不判定.於 `opt.file` 之後判定,只依字面.
     - **與 `opt.file` 之分工**: 要與寫檔函數之名稱拒收恰同者只給 `winName`;`opt.file` 之最末段另套 `isFileName` 之嚴格規則(各平台皆同,`nul.txt` 亦拒收),併給者較寫檔函數嚴.`opt.file` 不看中間各段,不能代替 `winName`.要連同目標之狀態一併檢查者用 `fsChkFileTarget`.
     - (2026-12-31,ws2063,晚於 1.9.133;使用端回報)**最末段含控制字元或 `<>:"|?*` 者亦拒收**(`C:/x/a:b.txt`): `invalid <name>: must not contain a name with control characters or <>:"|?*`(`_winNameRule.msgBadName`).改前只有給 `file` 者拒收,寫檔與建立資料夾之函數則一律拒收,事前檢查放行而寫入失敗.不知該路徑為檔案或資料夾,故用不分種類之訊息;先於規則 7 之上層各段.給 `file` 者之訊息不變.
     - 測試: `test/chkPath.test.mjs`〈opt.winName, opt.platform〉;與 `fsWriteTextAtomicCore`、`fsWriteTextCore`、`fsCreateFolderCore`(兩種平台)及 Windows 實體檔案系統之對拍於 `test/fsWinName.test.mjs`(名稱 × 段位 × 寫法,0 處不同).
  7. (2026-12-30,晚於 1.9.130;使用端回報)`opt.file` 或 `opt.winName` 為 `true` 時,依 Windows 語意另拒收**上層各段**含控制字元(0x00～0x1F)或 `<>:"|?*` 者: `invalid <name>: must not contain a parent folder name with control characters or <>:"|?*`.此類資料夾於 Windows 無從存在亦無從建立,原放行者於寫出時才得 `ENOENT`.
     - 各段之切分同規則 6(`src/_winNameRule.mjs` 之 `segsOf`、`badCharAt`): `\\?\` 前綴、磁碟代號、UNC 之伺服器名與分享名、與 `..` 相消之段不判定.其他平台為合法名稱,不判定.
     - 排在最後判定,原已被拒收者之訊息不變.寫檔函數於入口以同一份判定拒收(2026-12-30 起,R-FS-WINNAME-01 規則 8;原由系統回 `ENOENT`).
  8. (2026-12-30,使用端回報)`opt.wellFormed === true` 時另拒收含孤立代理碼元者: `invalid <name>: must not contain a lone surrogate`;此類路徑可由 Node 建立而多數程式無法開啟.判定委派單一擁有者 `chkOrmStr`(R-ORMSTR-01),不另寫.**未給任何選項與只給 `winName` 者不檢查;`opt.file` 為 `true` 者一律檢查**(2026-12-30,晚於 1.9.131): 訊息同上,於受保護路徑之後、最末段名稱之前判定;原只由最末段之 `isFileName` 拒收(訊息為 `must be a file path`),上層段含之者放行.`opt.segment` 為 `true` 者原即拒收,訊息仍為單段之訊息.
     - `opt.file` 為 `true` 時,`\\.\<磁碟>:\…` 依內層路徑判定而放行(R-FS-PROTECTED-01);Node 可寫入,Office 類程式無法存取此寫法,JSDoc 已載明.
- **站點**: `src/chkPath.mjs`(新,對外;ws917a 增 `isWritableFilePath`,自 `_fsLink` 取 `isProtectedFilePath`,R-FS-PROTECTED-01 之站點全集〔`test/fsSafeSharedRule.test.mjs`〕增此 1 處;**2026-12-13 第 1081 項⑫**: 判定本體移至內部 `src/_chkPathMsg.mjs`〔`chkPathMsg(v, name, rd)`,`chkPath` 與 `getOptReader` 之 `rd.strictPath` 共用,R-OPT-READER-01 規則 18〕,`chkPath` 僅讀 `opt` 後委派,行為不變;R-FS-PROTECTED-01 之站點因而為 `_chkPathMsg.mjs`,`chkPath.mjs` 不再直接取 `isProtectedFilePath`);`src/_safeText.mjs`(新,內部,自 `getOptReader` 抽出);`src/index.mjs` 重產增 1 行.
- **使用端(本庫不改他套件;主控另派)**: 審計報告 §4.3 所列兩個資料下載套件之 `checkPaths`(訊息 `a single folder name` → `a single file or folder name`;分層訊息).
- **測試**: `test/chkPath.test.mjs`(C1 有效 11 種、無效型別 12 種、NUL 4 種、與 `_chkFsPath` 同一判定、不回顯值;C2 單段有效 12 種、無效 38 種、基本在前、與 `isFileName` 同一判定、控制字元指 0x00～0x1F(DEL 與 C1 通過)、`process.platform` 改為 linux 結果不變、segment 非 true 不檢;C3 名稱淨化 6 種、惡意值;C4 非一般物件之 opt、繼承鍵、debug 警告).變異 M22～M27 全殺.ws917a 增 describe `chkPath opt.file`(5 案: 可寫之路徑 14 種〔相對、絕對、`C:a.txt`、`.hidden`、UNC 分享內、`\\?\C:\…`、`\\?\UNC\…`、`/` 寫法〕、拒收 40 種〔尾端分隔字元、最末段 `.`／`..`、各種根、`\\.\` 與具名管道、`\\?\GLOBALROOT\…`、`\\?\Volume{…}\…`、最末段含保留裝置名、尾端點或空白、`<>:"|?*`、控制字元〕、預設〔未給、`false`、非布林〕全收、檢查順序〔基本、nonBlank、segment 在前〕、debug 警告不含值).
- **變更紀錄**: 2026-11-30 a774 新建(破壞性變更第 97 項).2026-12-07 ws917a: 規則 5(`opt.file`;只新增選項,預設不變,非破壞性變更).2026-12-24: 規則 2a 之純空白段(破壞性變更;給了 `nonBlank` 者與 `fsChkFileTarget`).2026-12-27: 規則 6(`opt.winName`、`opt.platform`;只新增選項,非破壞).2026-12-30 wc1966: 規則 7(破壞性變更第 228 項)、規則 8(只新增選項,非破壞).2026-12-30 ws1973: 規則 8 之 `opt.file`(破壞性變更第 234 項).2026-12-31 ws2063: 規則 6 之最末段字元(破壞性變更第 260 項).
