# 規則帳本(資料與型別判定、格式轉換)

本檔自 `sgud/rule/rulebook.md` 搬移而來(2026-10-28 整理,wsemi-run08):各節之節號與標題不變、內容逐字未動;全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

2026-11-27(wsr1,排程第 599 項①)依類型拆檔(原約 35.6KB): R-EXCEL-READ-01 移至 `sgud/rule/rulebook_excel.md`、R-FILETYPE-01 移至 `sgud/rule/rulebook_filetype.md`;節號與標題不變、內容逐字搬移,本檔留判定與型別、字串編碼、環境判斷之各條.

## R-UTF8-01 字串與 Uint8Array 之 UTF-8 互轉:原生、失敗不失真

- 單一擁有者: `src/str2u8arr.mjs`、`src/u8arr2str.mjs`;呼叫端 `src/obj2u8arr.mjs`、`src/u8arr2obj.mjs`.
- 規則:
  1. 字串→位元組用原生 `TextEncoder`;編碼前檢查良構(`String.prototype.isWellFormed`,無此方法之環境以正則判孤立代理碼元),含孤立代理碼元者視為失敗,不得讓 TextEncoder 靜默換成 U+FFFD.
  2. 位元組→字串用 `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`:非合法 UTF-8 視為失敗,不得靜默換成 U+FFFD,也不得回成功之空字串;開頭 BOM 保留為 U+FEFF,與編碼端往返一致. 刻意不套: `genFspObj` 之 `promises.readFile(fp, 'utf8')`(`decodeUtf8`)只用 `ignoreBOM: true` 而不用 `fatal`,因其須與 Node 之 `fs` 相同(無效位元組換成 U+FFFD).
  3. 失敗依 wsemi 慣例回空值,`returnWithStateAndMsg` 時回 `{ state: 'error', msg }`;內部呼叫其他轉換函數須以 `returnWithStateAndMsg` 取狀態,不得以預設模式吞掉錯誤.
  4. 不引入第三方套件做 UTF-8 轉換: fflate 之 `strToU8`/`strFromU8` 於現代環境即原生 TextEncoder/TextDecoder 之預設選項(去除開頭 BOM、壞資料換成 U+FFFD,fflate 0.8.3 `esm/index.mjs:1678-1680`、`:1798`、`:1837`),無法滿足規則 1、2.
- 盤點指令: 以 Grep 於 `src/` 搜 `new TextEncoder|new TextDecoder|crypto-js/enc-utf8`.
- 站點全集與判準(2026-10-10 盤點):
  - `src/str2u8arr.mjs`、`src/u8arr2str.mjs`: 已套.
  - `src/str2b64.mjs`、`src/b642str.mjs`(字串與 base64 互轉): 已套(2026-12-30,經 `src/_b64.mjs`,R-B64-CALC-01);失敗之錯誤種類與訊息沿用原 crypto-js 者(孤立代理為 `URIError`、非合法 UTF-8 為 `Malformed UTF-8 data`).
  - `src/aes2str.mjs`(crypto-js AES 解密後之 UTF-8): 刻意不套,屬 crypto-js AES 流程之一環.
  - `src/execCli.mjs`、`src/execCliSession.mjs`、`src/_execProcessCodec.mjs`(外部程序輸出之串流解碼): 刻意不套,輸出顯示不可因壞位元組中斷,以 U+FFFD 取代並另有字碼頁判定.
- 測試: `test/str2u8arr.test.mjs`(UTF-8 位元組、孤立代理失敗、無 isWellFormed 之退路、大字串)、`test/u8arr2str.test.mjs`(BOM 保留、6 種非法 UTF-8 失敗、subarray 與 Buffer、300 筆隨機良構字串往返並與 Buffer 之 UTF-8 對照);呼叫端 `test/obj2u8arr.test.mjs`、`test/u8arr2obj.test.mjs`.指令: `npx mocha --no-parallel test/str2u8arr.test.mjs test/u8arr2str.test.mjs test/obj2u8arr.test.mjs test/u8arr2obj.test.mjs --timeout 180000`.
- 變更紀錄:
  - 2026-10-10: 由 crypto-js 經 base64 轉換改為原生 TextEncoder/TextDecoder;3000 筆隨機良構字串新舊輸出一致;`u8arr2str` 遇非法 UTF-8 由 `{ state: 'success', msg: '' }` 改為 `{ state: 'error' }`(原呼叫 `b642str` 未取狀態而吞掉錯誤),預設模式仍回 `''`;孤立代理之錯誤訊息由 `str2b64: URIError: URI malformed` 改為 `invalid str, contains lone surrogates`;50MB 往返由約 9.3 秒降為約 0.12 秒.

## R-ENV-01 環境判斷函數(回布林)於非目標環境回 false、不拋錯

- 依據: 主控 run01 複審裁示 11(⑤ 同修).
- 規則: 讀取瀏覽器全域(location、navigator、document)前以 `typeof X !== 'undefined'` 防護;未宣告之全域直接讀取為 ReferenceError,`if (location)` 不是防護.isDev 用 `typeof location`(Web Worker 亦有 location,不可改用 isWindow),判準不變(`location.href` 含 localhost 為開發;下游 e2e 依賴此判準).
- 站點全集與判準(2026-10-16,環境判斷 6 函數): isDev(Node 下拋 ReferenceError)、isIE(無 navigator 時拋)、isEleExistByID(無 document 時拋)——修;isWindow、getEnv、isNarrow——已套(以 isWindow 防護).
- isIE 另於 `navigator.userAgent` 非字串時回 false(navigator 存在而無字串 userAgent 之環境).
- JSDoc: isDev、isIE、isEleExistByID 之 `@returns` 補「非瀏覽器環境(無location/navigator/document)回傳false」.
- 盤點指令: Grep `src/` 之 `^\s*if \((location|navigator|document|window)\)`(2026-10-16 為 0 筆)與 `typeof (location|navigator|document|window)`(domDetect、isDev、isIE、isEleExistByID、isWindow).
- 測試(2026-10-16): `test/isDev.test.mjs` 3、`test/isIE.test.mjs` 4、`test/isEleExistByID.test.mjs` 3(`describe(\`<函數> 非瀏覽器環境與判準(R-ENV-01)\`)`;原為占位案);全域替身以 `test/tools/envGlobal.mjs` 之 `withGlobal` 依屬性描述子可還原地移除/替換(Node 24 之 navigator 為可配置 getter).

## R-WRAPPER-01 包裝物件(new String/Number/Boolean)之處理: 判斷函數只收原始值,轉型函數照舊拆包

- 依據(2026-11-19 ws492i 起,**取代** 2026-10-16 之 A-lite〔包裝物件視同其型別、值判定函數拆包〕與 2026-10-31 之規則 4〔`isenum`／`iseint` 為例外〕): 使用者 2026-11-16「W-20 甲」(排程第 492 項;dspec〈輸入參數之檢測機制〉§11〈包裝物件〉:「看起來像字串、數字、布林，但實際上是物件, 用new建構者所得之值會導致判斷(===)失敗, 且用typeof 會無法準確判斷真值型別」→ 判斷函數一律只收原始值,轉型函數照舊拆包);另批 6 裁定③(判斷函數不應拋錯,見 `rulebook_judge.md` R-JUDGE-NOTHROW-01).
- 規則:
  1. **判斷函數(`is*`)只收原始值,包裝物件一律無效(判斷結果 `false`)**: `isstr`(`typeof v === 'string'`)、`isnbr`(`'number'`)、`isbol`(`'boolean'`)、`isnan`(`Number.isNaN`)四個底層函數改以 `typeof`／`Number.isNaN` 判型——**不再讀內部標籤**,故偽造 `Symbol.toStringTag` 為 `'String'`／`'Number'`／`'Boolean'` 之一般物件亦為 `false`;其上之 `isestr`、`isstr0`、`iser`、`isernot`、`isnum` 族(`isnum`、`isint`、`ispint`、`isp0int`、`isnint`、`isn0int`、`isnnum`、`isn0num`、`ispnum`、`isp0num`)、`isDate`、`isday`／`istime`／`istimems`／`istimeTZ`／`istimemsTZ`、`isEmail`、`isStrHas*`、`isUserName`／`isUserIdentify`／`isUserPw` 隨之一致;`isenum`／`iseint` 原即不收,不再為例外.語意相反者 `isernot(Object(p))` 為 `true`(包裝物件有值);驗證函數 `isUserName`／`isUserIdentify` 對包裝字串 reject(同非字串)、`isUserPw` 同步拋固定訊息(既有契約).
  2. **轉型函數(`cdbl`、`cint`、`cstr`、`cbol`)照舊拆包**: 經內部 `src/_unbox.mjs`(先以內部標籤預篩、再以 `String.prototype.valueOf`／`Number.prototype.valueOf`／`Boolean.prototype.valueOf` 內部槽取原始值,不呼叫物件自身之 `valueOf`／`toString`,偽造標籤者無內部槽故原樣回傳)先拆包再轉;`f(Object(p))` 與 `f(p)` 結果相同(含跨 realm 之包裝物件).轉型不再依賴判斷函數收包裝物件.
  3. **以判斷函數守門之函數收到包裝物件即依其類別之失敗通道處理**(隨規則 1 自動成立): opt 之字串、布林、數字鍵視為未給(K3);字串函數之主參數依各函數無效輸入之通道(`strleft` 等回 `''`、`replace` 之 `r` 為包裝字串回 `''`、`getFileType` 回全表、`arrFilterByKeywords` 之元素為 `{ hasKeyword: false, weight: 0 }`、`strFindSimilar` 回空結果、`execCli.opt.input` 等視為未給).
  4. **不經判斷函數而直接判型之入口依同原則**: `src/` 內以 lodash `isNumber` 判型者 5 檔 7 處(`domDrag`〔座標 `x`／`y` 與 `e.buttons`〕、`domDragPointer`〔`e.buttons`〕、`domGetWindowSize`〔視窗尺寸候選〕、`flattenToConn`〔鍵〕、`pseudoRandom`〔種子;自 2026-12-04 ws885b 起非字串亦非有限數字即拋錯,包裝物件不再依文字,見 R-PRNG-01〕)改用 `isnbr`(與 lodash 之差異只有包裝物件;`NaN`、`Infinity` 照舊為數字,另屬 W-24);`clearXSS` 之包裝 `String` 屬資料樹內之字串值,**清除而非判斷,不得因 `isestr` 只收原始值而略過**(否則未清除之包裝字串轉字串後即可含危險標記),故以內部槽自行拆包後清除(`boxedStringOf`,空字串之包裝物件維持走 `slow` 複製,同修前).
  5. **顯式拆包處(非判斷函數,不變)**: `_cellText`(arrDiff 欄值)、`getltdtkeys`(包裝字串列不貢獻鍵)、`_diagKit`／`maskDiag*`／`getDiagSecrets`(遮罩以內部槽取包裝字串,fail-closed 不可略過)、`cbol`／`cdbl`／`cint`／`cstr`(規則 2).
- JSDoc: `isstr`、`isnbr`、`isbol`、`isnan`、`isestr`、`isstr0`、`isnum` 族、`isDate` 載「只收原始值,包裝物件為 false」與「對任何輸入皆不拋錯」;`cdbl`／`cint`／`cstr`／`cbol` 載「轉型函數照舊拆包」;`@returns` 之「包裝物件依其原始值判定」舊敘述已移除.
- 盤點指令: ①全表 `npx mocha --no-parallel test/isstr.test.mjs --grep "全表" --timeout 180000`(工具 `test/tools/wrapperCases.mjs`,自 `src` 以 readdir 取 `is*` 與 `cbol`／`cdbl`／`cint`／`cstr`,扣環境/DOM/Blob/Promise 9 個,× 23 原始值;判斷函數之包裝物件結果須為 `boolean:false`〔例外 `isernot` 為 `true`、`isUserName`／`isUserIdentify` reject、`isUserPw` 拋固定訊息〕,轉型函數須 `f(Object(p)) === f(p)`;新增之 `is*` 函數自動入表);②直接判型: `git grep -n -E "lodash-es/(isString|isNumber|isBoolean)\.js|instanceof (String|Number|Boolean)" -- src` 應為 0;`git grep -n "Object.prototype.toString.call" -- src` 應只剩 `_tagOf.mjs`、`ispm.mjs`(自帶 try)與非判型用途(`_cellText`、`_numOpt`、`getErrorMessage`、`getObjSize`、`_isRealError`、`_lowerFindCases`、`clearXSS`〔`toStr`〕).
- 測試(2026-11-19 ws492i): `test/isstr.test.mjs` 末段〈包裝物件全表〉(4 案)、各檔「<函數> 包裝物件(R-WRAPPER-01, W-20: 判斷函數只收原始值)」段(`isstr`、`isestr`、`isstr0`、`isbol`、`isnbr`、`isnan`、`isnum`、`isint`、`isn0int`、`isn0num`、`isp0int`、`isp0num`、`iser`、`isernot`、`isUserName`、`isUserIdentify`)、`cbol` 之「轉型函數照舊拆包」段、`test/_unbox.test.mjs`;下游行為隨之改變而改寫之既有案: `arrFilterByKeywords`〈二-1〉、`strFindSimilar`〈三-9〉、`replace`、`getFileType`、`execCli`／`execCliSession`／`execCliJsonRpc`／`execCliJsonFile`／`execProcess`(已撤銷 Proxy 與包裝字串之 opt 改視為未給)、`pmMap`／`pmSeries`(容器標籤讀取拋錯)、`time*TZ2past／expire`(物件 `tNow`)、`isenum`／`iseint` 之 E10／I10.
- 已知限制(2026-11-19): ①`Symbol` 之包裝物件(`Object(Symbol())`)與 `BigInt` 之包裝物件不在本規則內(`cstr` 仍以 lodash `isSymbol` 判 Symbol 包裝,`isbigint` 以內部標籤);②`isSymbol`(lodash)對已撤銷之 Proxy 仍拋錯,故 `cstr(已撤銷之 Proxy)` 仍拋(轉型函數非判斷函數,列待裁示 Q-3);③`isEle`、`isErr` 仍委派 lodash,以 try 包裝回 `false`.

## R-NUM-INPUT-01 數值輸入支援字串型數字;isnum 照字面;排序時無法轉數字者放最末

- 依據: 使用者 2026-09-27 裁示之三條通則(2026-11-22 自本套件之 Claude Code 自動記憶提取).理由: 外部資料常為字串型數字(網頁 input、表格元件轉存、前後端傳遞);空白被當 0 會使數值欄排序退回字典序,或把空格當 0 參與計算.審查者曾主張 `domDrag` 之選項「只收數字以維持原合法集合」,被使用者否決.
- 規則:
  1. **數值輸入一律支援字串型數字**(如 `'12.34'`→12.34、`'5'`→5、`' 7 '`→7;**例外**: 時刻參數 `date2str`、`datems2str`、`date2strTZ`、`datems2strTZ`、`date2dayTZ` 不收數字字串——字串究為時間字串或毫秒無從分辨,見 R-TIME-CALC 之時刻輸入〔排程第 868 項,`rulebook_time.md`;**使用者 2026-12-04 裁示 A 認可此例外**,主控 dspec〈輸入參數之檢測機制〉§3.5 同載〕): 先轉數字再判定,不可因「原本只收數字」而拒收字串.新寫或修改任何接受數值之函數時預設接受數字字串.十六進位、指數、小數寫法不在本通則延伸範圍(`'0.999…9'`→1、`'1e-324'`→0 轉數字後失真);新式輸入判定 `isenum`／`iseint` 依 R-ENUM-01 另定(視為非預期).
  2. **`isnum` 照字面**: 只有數字(NaN 除外)與數字字串為 true;空字串、純空白或多空白字串(含 tab、換行、全形空白)一律 false;數字前後帶空白者(`' 5 '`)維持 true(否則 `cdbl(' 5 ')` 會變 0).
  3. **排序函數若支援非數字輸入**: 數字與數字字串依數值排最前,其他字串其次,無法轉數字或無法解析者(空格、null、undefined、NaN、布林、物件等)無法排序,一律放最末並維持原順序(同 Excel,空格排最後);已落實於 `arrSort`,`objSortBy` 以 `arrSort` 排序.
- 盤點指令: `git grep -n -E "isnum\(" -- src`(核對呼叫端未把空白字串當 0);排序類 `git grep -n -E "arrSort|objSortBy" -- src`.改動 `isnum` 這類核心判斷後,以差分方式(舊版副本 vs 新版)全面檢查依賴者.
- 測試: `test/isnum.test.mjs`(純空白字串為 false、前後帶空白為 true)、`test/arrSort.test.mjs`〈無法轉數字或無法解析者放最末〉(`arrSort([10, '', 9, 'N/A', ' ', null, 100])` → `[9, 10, 100, 'N/A', '', ' ', null]`)、`test/objSortBy.test.mjs`.
- 現況(2026-11-22 實跑 src): `isnum('   ')`、`isnum('')`、`isnum('\t\n')`、`isnum('　')`、`isnum(NaN)` 為 false;`isnum(' 5 ')`、`isnum('12.34')` 為 true;`cdbl(' 5 ')` 為 5.
- 變更紀錄: 2026-09-27 裁示並落實(`isnum` 純空白為 false、`arrSort` 非數字放最末、`objSortBy` 改用 `arrSort`);2026-11-16 W-20 起判斷函數只收原始值(R-WRAPPER-01),本規則對原始值之語意不變.

## R-STR-BYTES-01 依 UTF-8 位元組數截取字串前段:`strleft(c, n, { byUtf8Bytes: true })` 單一實作

- **依據**: 第 1370 項(使用者 2026-12-19 裁示:應基於 `strleft` 之 opt 擴充,不另增公開函數);命名比照 `strTruncate` 之 `opt.byCodePoint`.
- **規則**:
  1. `opt.byUtf8Bytes` 只認原始布林 `true`(另收 `opt.debug`、`opt.funLog`,經 `getOptReader`);未給或非 `true` 時行為同前版(n 以 UTF-16 碼元計).
  2. 開啟且 n 有效(同未開啟之 n 判定)時,回傳自頭起、UTF-8 位元組數不超過 n 之最長前段;依碼位切分、不拆代理對;孤立代理碼元以 3 位元組計.n 無效或未給回整串;n 為 0 回 `''`;c 非字串回 `''`.
  3. UTF-8 位元組數之單一實作為內部 `src/_utf8Len.mjs`(`strleft` 與 `_tmpName` 共用);暫存名之截短 `_tmpName.headBytes` 改呼叫 `strleft`(R-FS-SAFE-01 規則 14 之輸出不變).
- **站點**: `src/strleft.mjs`、`src/_tmpName.mjs`.盤點指令: `Grep "byUtf8Bytes|utf8Len" src`.
- **測試**: `test/strleft.test.mjs`(5 案)、`test/fsSafeTmpName.test.mjs`(暫存名長度,既有)、`test/chkOrmStr.test.mjs`(代理對判定之站點清單含 `_utf8Len.mjs`).
- **變更紀錄**: 2026-12-19 ws1369a 新增.

## R-JUDGE-SOURCE-01 布林與函數之判斷單一出處: 只經 isbol／isfun

- 依據: 使用者 2026-09-22 明示(2026-11-22 自本套件之 Claude Code 自動記憶提取): `src/` 內判斷布林與函數一律用自有 `isbol`／`isfun`,不得自行 import lodash 之 `isBoolean`／`isFunction`.理由: 同一判斷只有一個出處,之後要換實作(如 `isfun` 由 toString 標籤改委派 lodash)只改一檔.當日已把 `pmQueue`、`treeObj`、`domDragPointer`、`domDragBarAndScroll` 改齊.
- 規則:
  1. `src/` 內不得 import lodash 之 `isFunction` 與 `isBoolean`,無例外(第 836 項〔2026-12-03 ws836,主控裁甲〕起 `isfun` 自身改以 `typeof v === 'function'` 判型,不再委派 lodash;2026-11 起 `isbol` 以 `typeof v === 'boolean'`,見 R-WRAPPER-01).
  2. 其他 lodash 判斷函數(`isNumber` 等)不受本規則,依 R-WRAPPER-01 規則 4 與各檔既有用法.
  3. `isfun` 之判定(第 836 項起): `typeof` 為 `'function'` 者即為函數——async generator 函數、已撤銷之函數 Proxy、設有偽標籤之真函數皆為 true;偽造 `Symbol.toStringTag` 之非函數物件為 false;不讀標籤、不觸發陷阱、永不拋錯(`rulebook_judge_nothrow.md` R-JUDGE-NATIVE-01 規則 4).2026-11-22～12-03 間委派 lodash 時之差異(generator 函數 true、async generator false、判定拋錯回 false)已不適用.
- 盤點指令: `git grep -n -E "lodash-es/(isBoolean|isFunction)" -- src`(第 836 項起應為 0 站點;2026-11-22 只命中 `src/isfun.mjs:1`).
- 測試: `test/isbol.test.mjs`、`test/isfun.test.mjs`;守門測試 `test/judgeSourceGuard.test.mjs`(2026-11-27 wsr1,排程第 599 項③;掃描器 `test/tools/judgeSourceScan.mjs` 以 acorn 解析、不計註解與字串;站點之形含單檔路徑之預設匯入〔含無副檔名、`lodash/`〕、自整包或彙整模組〔`lodash-es`／`lodash` 與其 `lodash.js`、`lodash.default.js`、`lang.js`、`lang.default.js`〕之具名匯入〔含別名與字串名〕、命名空間或預設匯入〔計為 `'*'`〕、獨立套件 `lodash.isfunction`／`lodash.isboolean`、上述來源之 re-export 與 `export *`、字面來源之動態 `import()` 與 require 類呼叫〔`require`、名稱含 require 者、`createRequire(...)` 之結果所賦之變數、`createRequire(...)(...)`〕;非字面之來源〔字串相加〕無法判定;附 26 正例與 10 反例之盲點自測(彙整模組、獨立套件與 require 類為獨立複審所補);掃描檔數須 ≥500,允許之站點以各檔釘住為 `{ 'isfun.mjs': ['isFunction'] }`(第 836 項起為 `{}`),新增或消失皆失敗;`WSEMI_JUDGE_SRC` 可改掃他資料夾供變異驗證).
- 盤點指令(守門測試之外之人工核對)同上;2026-11-27 仍只命中 `src/isfun.mjs:1`.

## R-PKT-KIND-01 `obj2u8arr`／`u8arr2obj` 之二進位值以原種類、原數值還原;封包之格式只增不改

- **原缺陷**: 只有 `Uint8Array`、`Uint16Array`、`ArrayBuffer` 有標記,其他型別陣列與 `DataView` 經 JSON 成為以索引為鍵之一般物件,`Buffer` 成為 `{ type: 'Buffer', data: […] }`,而沒有錯誤(2026-12-29,wb1930,晚於 1.9.129).
- **規則**:
  1. **種類**: 全部型別陣列(含 `BigInt64Array`、`BigUint64Array`、`Float16Array`)、`DataView`、`Buffer` 逐位元組打包.種類以內部槽判定,不看 `Symbol.toStringTag`;指向一段者只打包該段.
  2. **格式**: 分塊資訊(標頭之 JSON 陣列)內,原三種照舊只記長度;其餘記 `'種類:長度'` 之字串.**只含原三種之封包,位元組與 1.9.129 相同**;1.9.129 以前之解碼端遇字串以「非整數」拒收整個封包,不會當成 `Uint8Array` 還原.改格式者須守住這兩點.
  3. **解碼**: 種類不在清單或執行環境沒有者(`Float16Array`)整包失敗(`E_KIND`);長度不是元素大小之倍數者為封包損毀(`E_PACKET`).沒有 `Buffer` 之環境還原為 `Uint8Array`.位元組順序為執行環境者(現行平台皆為小端).
  4. **不依封包內容另行配置**: 種類就地取出(`splitPks`),不另建與分塊數等長之陣列;種類表只在有種類時才有項目.70 萬個零長度分塊之封包,解析之堆積用量與修改前相同(約 5.4 MB).
  5. **失敗結果之代碼**(`returnWithStateAndMsg`): 不可列舉之 `code`,為 `E_ARG`(輸入或 `opt.maxNodes` 無效)、`E_MAX_NODES`、`E_KIND`、`E_PACKET`、`E_READ`(讀取輸入時拋錯).訊息字樣不變;不可列舉故逐鍵比對與 `JSON.stringify` 不變.皆收入 `src/_diagCodes.mjs` 之 WSEMI 集合(R-DIAG-01 規則 7),新增代碼者同時改該檔與 `test/tools/wsemiCodeKit.mjs`.
- **站點**: `src/obj2stru8arr.mjs`(`toStru8arr`,`obj2u8arr` 共用)、`src/obj2u8arr.mjs`、`src/u8arr2obj.mjs`(`splitPks`、`checkKinds`、`restoreKind`).對外之 `obj2stru8arr` 行為不變: 其輸出沒有記種類之處,只分離原三種,其餘照舊經 JSON.
- **測試**: `test/u8arr2objKinds.test.mjs`;與 1.9.129 之互通以固定種子 8,000 組核對: 只含原種類之 6,921 組封包逐位元組相同,含新種類之 1,079 組全被 1.9.129 拒收.
- 破壞性變更第 216 項.

## R-B64-CALC-01 base64 與位元組、UTF-8 字串互轉之計算只有一份實作,不經 crypto-js 與 `Buffer`,記憶體與內容成固定比例

- **依據**: 原經 crypto-js 之字組陣列轉換,每 4 個位元組與每個 base64 字元各占一個陣列元素,中間資料為內容之十餘倍;數十 MB 之檔案即耗用逾 1 GB(晚於 1.9.131 改).
- **規則**:
  1. 單一擁有者 `src/_b64.mjs`(`encodeB64`、`decodeB64`、`strToB64`、`b64ToStr`),供 `u8arr2b64`、`b642u8arr`、`str2b64`、`b642str`;各函數之輸入檢測與回傳形狀仍在各檔.格式之判定不在此(R-B64-01 之 `_b64Fault`).
  2. 直接以 `Uint8Array` 計算,不把內容放進一般陣列,不逐段串接字串.
  3. 不用 `Buffer`(打包工具會帶入墊片),不用 `Uint8Array.fromBase64`、`toBase64`(環境不一定提供,且遇字母表外之字元即拋錯).base64 之計算各環境走同一條路徑;UTF-8 之編解碼用環境之 `TextEncoder`、`TextDecoder`,沒有者(部分模擬瀏覽器之測試環境)改以 `encodeURIComponent`、`decodeURIComponent` 取得,結果相同,不得因此回空字串或空陣列.
  4. **改寫不改變結果**(第 5 點除外): 受理範圍、失敗之判定、錯誤之種類與訊息皆同 crypto-js 版.`b642str` 照舊不驗證格式(於第一個 `=` 截斷,字母表外之字元當成 0).
  5. 位元組只依索引取值,不判定其所屬領域: 其他領域(jest 之 vm、iframe)所建之 `Uint8Array` 得其內容之 base64,與 `isu8arr` 之受理範圍一致;環境之編碼器建於另一領域者亦然.crypto-js 以 `instanceof` 辨識,不符者把每個元素寫成 4 個位元組(破壞性變更第 238 項).
- **站點**: 上列四函數.仍用 crypto-js 者為 `aes2str`、`str2aes` 與雜湊類,不在本規則範圍.
- **盤點指令**: `git grep -n -e "crypto-js/enc-base64" -e "crypto-js/lib-typedarrays" -e "crypto-js/enc-utf8" -- src`.
- **測試**: `test/b64Core.test.mjs`(與 crypto-js 對拍: 長度 0～300 逐一與隨機內容、合法與不合法之 base64、孤立代理與非合法 UTF-8 含錯誤種類;沒有編碼器、沒有解碼器、兩者皆無、編碼器屬另一領域之四種環境;堆積上限 64 MB 之子行程轉換 16 MB;不匯入 crypto-js 與 `Buffer`).

## R-JSON-INT-01 `j2o` 之 `opt.useUnsafeIntText`: 超過安全範圍之整數回原文字串

- **依據**: JSON 內之整數超過正負 9007199254740991 者(如資料庫之 64 位元流水號),解析為數字時尾數改變而不報錯;使用端回報(晚於 1.9.131).
- **規則**:
  1. 恰為 `true` 且為 opt 之自有屬性才生效.生效時,字串以外、文字只有負號與數字、且 `Number.isSafeInteger` 為否之整數回其原文字串(含負號);其餘(安全範圍內之整數、含小數點或指數者、字串內之數字)與未給時相同.
  2. 作法為先照原文解析一次(不合法者於此失敗,訊息與診斷不變),再將此類整數之文字加上引號後解析;不用 `JSON.parse` 還原函數之 `context.source`(環境不一定提供).
  3. `opt.maxNodes` 以原文計數.
- **單一實作**: `src/_parseJsonIntText.mjs`;字串之略過與 `_isJsonTextNodesOver` 共用 `endOfStr`.
- **測試**: `test/j2oUnsafeInt.test.mjs`(行為表、只認 `true` 與自有屬性、不合法 JSON、`maxNodes`、與還原函數之 `context.source` 對拍、耗時與長度成正比).
