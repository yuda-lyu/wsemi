# 規則帳本(外部依賴跨主版號升級)

索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-DEP-MAJOR-01 外部依賴跨主版號升級: 使用處全集、新舊差分、關閉後不沿用、建置打包驗證

- **依據**: 主控 2026-11-09 外部依賴跨主版號升級(使用者原則:「有新版且沒問題就升,破壞性更新得連動更新」;主控任務 20261109223142 ws01):chokidar 5.0.0 → 6.0.0、he 1.2.0 → 2.0.0.`package.json` 宣告 `^6.0.0`、`^2.0.0`.Node 需求見規則 5(當時未宣告 `engines`,其後已宣告).
- **使用處全集**(盤點指令: `Grep "from 'chokidar'|from 'he'" src`;`fsEvem` 不直接 import,經 `fsWatchFolder`):

  | 套件 | 站點 | 處置 |
  |---|---|---|
  | chokidar | `src/fsWatchFile.mjs`(`chokidar.watch`)、`src/fsWatchFolder.mjs`(`chokidar.watch`) | 選項 `interval`／`binaryInterval` 改 `pollingInterval`／`pollingBinaryInterval`(chokidar 6 起之名,舊名仍有別名);`close()` 後不沿用(見規則 2);其餘選項(`usePolling`、`awaitWriteFinish`)不變 |
  | he | `src/htmlEncode.mjs`、`src/htmlDecode.mjs` | `import he from 'he'` 改具名匯入 `import { encode } from 'he'`／`import { decode } from 'he'`(he 2 為純 ESM,`exports` 僅 `./src/he.mjs`,無預設匯出) |

- **規則**:
  1. **選項用新名**: 傳給 `chokidar.watch` 者一律 `pollingInterval`／`pollingBinaryInterval`;測試以假 `chokidar.watch` 觀察之欄位亦同(`test/optValG2fsWatch.test.mjs`、`test/tools/optValG5Kit.mjs`).
  2. **chokidar 6 之 `close()` 為終結態**(`FSWatcher.close()` 後 `closed` 為 true、`add()` 丟 `Cannot add paths after FSWatcher.close() has been called`、`index.js:293`): wsemi 兩個函數皆**每次以 `chokidar.watch` 新建 watcher**,`unWatch` 以 `close()` 關閉後將 `watcher` 置 `null`,再現時下一次輪詢新建,**從未對已關閉者呼叫 `add`**(`fsWatchFolder` 於被監看資料夾消失→再現時新建;`fsWatchFile` 於 `clear` 後不再新建).此為不變式,新增使用 chokidar 之處須遵守.
  3. **he 2 之匯入為具名**: 新增使用 he 之處一律 `import { encode, decode, escape, unescape } from 'he'`,不用預設匯入.`htmlDecode` 之 `opt.onlyTerminated`(預設 `false`;2027-01-02 wl2135b,晚於 1.9.137)恰為 `true` 時只解以分號結尾之完整參照:

     | 輸入 | 預設(同 he) | `onlyTerminated: true` |
     |---|---|---|
     | `?a=1&copy=2&region=tw` | `?a=1©=2®ion=tw`(改寫網址) | 不變 |
     | `&amp;`、`&#38;`、`&#x26;`、`&copy;` | 解碼 | 解碼 |
     | `&zzz;`(未知名稱) | 不變 | 不變 |
     | `&notit;`(開頭恰為舊式名稱) | `¬it;` | 不變 |
     | `&#x110000;`、`&#xD800;`、`&#0;`;`&#x80;` | U+FFFD;`€` | 同左(沿用 he 對完整參照之結果) |
     | 併給 `strict: true` | 未以分號結尾、未知、不合法者皆拋錯 | 完整參照而未知或不合法者拋錯;未以分號結尾者不是參照,不拋錯 |
     | 併給 `isAttributeValue` | 影響未以分號結尾者 | 無作用 |

     已知限制: 查詢參數之名稱恰為實體名稱而其後緊接分號者(`?a=1&copy;b=2`)與實體無從分辨,仍會解碼.測試: `test/htmlDecodeOnlyTerminated.test.mjs`(11 案);預設之輸出與修改前逐值相同(1,600,224 組 0 差異).
  4. **UMD 打包**: he **打包進** `dist/wsemi.umd.js`(`toolg/gDistRollup.mjs` 之 `globals`／`external` 內 `'he'` 為註解掉,前端 `bodyLog` 須用 `htmlEncode`);chokidar 為 external(Node 專用).升版後須於暫存位置以既有建置指令產出並驗證(不改 `toolg/`、`script.txt`,不手改 `dist/`).
  5. **`engines.node` 不得低於各直接相依之宣告**(2026-12-24,晚於 1.9.125): 升級任一直接相依(不分主版號、次版號)時,`package.json` 之 `engines.node` 須不低於 `dependencies` 各套件自己之 `engines.node` 下限,README〈Installation〉所寫之最低版本與其相同.低於者,使用端於宣告範圍內之 Node 安裝時得到 `EBADENGINE`(`engine-strict` 者直接失敗)或執行期才出錯.現為 `>=24`,由 `hucre` 之 `>=24` 決定(原為 `^20.16.0 || >=22.3.0`,`hucre` 改宣告後未同步);其他較高者為 `he` 之 `>= 22`、`chokidar` 之 `>= 20.19.0`.守門: `test/enginesDeps.test.mjs`(4 案: 範圍寫法之解析與拒收未知寫法、版本比較、各直接相依、README).
- **行為差分(實測)**:
  - **diff**(10.0.1 對 9.0.0,2026-12-31): `diffArrays`、`diffLines`、`createTwoFilesPatch` 以 20,000 組亂數文字(含 CR、空行、標記列)比對,內容 0 處不同;回傳物件之鍵 `count` 移到 `added`、`removed` 之後;unified diff 之 `Index:` 列於標題含非 ASCII 字元、引號、反斜線、換行或以空白起訖時改為加引號並跳脫.`diff2html` 仍依賴 9,安裝時兩版並存.破壞性變更第 249 項.
  - **@zumer/snapdom**(3.11.1 對 3.11.0,2026-12-31): 相關測試全過.
  - **he**(2.0.0 對 1.2.0,以 mocha 內嵌之 1.2.0 CJS 與專案 2.0.0 經 wsemi 之 `htmlEncode`／`htmlDecode` 比對,腳本與結果隨報告): 編碼 5436 案(ASCII 全表 `\x01`–`ɏ`、CJK、日韓、astral、代理對殘片、9 組選項)**0 差異**;解碼 23084 案(HTML5 全部具名實體〔含無分號〕、數值參照 0x00–0x17F 與邊界、4 組選項)**非嚴格模式 0 差異**,只有 `strict: true` 之 3960 案(皆拋錯)錯誤訊息文字不同(`...was not terminated by a semicolon` → `...was not recognized`,針對無分號之已知實體名),拋錯與否一致.wsemi 之 `htmlDecode(str, opt)` 把 `opt` 原樣交給 he,使用端若比對 strict 之錯誤訊息文字須知.
  - **chokidar 6**:
    - Windows 原生監看(`usePolling: false`)下,被監看資料夾**本身**消失,chokidar 6 多半先回報(`unlinkDir`,onTrace 之 `src: 'watcher'`),chokidar 5 恆由 `fsWatchFolder` 之輪詢合成(`src: 'timer'`);實測各 20 次: chokidar 5 為 timer 20/watcher 0,chokidar 6 為 timer 1~6/watcher 14~19.對外仍**只派發一次** `unlinkDir`(R-WATCH-ROOT-ONCE-01 之 `rootGone` 同時涵蓋兩條路徑,沿用);僅 `onTrace` 之 `emit.src` 分佈與其前是否有 `tick` 改變.
    - Windows 原生監看對**拒絕存取之子資料夾**,chokidar 6 不再回報 `EPERM`(其 `backend.js:250` 將原生監看之 EPERM 視為資料夾已消失而靜默處理;只見 `addDir deny`、不列其內容),chokidar 5 會回報;輪詢模式(`usePolling: true`)仍回報 `EPERM`(realpath).故 `fsWatchFolder`/`fsWatchFile` 之 `error { fun: 'watcher' }` 轉發機制不變,但原生監看下 Windows 權限拒絕之子資料夾不再有 error 事件(下游若依賴此事件須知).
  - 事件語意(add/change/unlink/addDir/unlinkDir、rename 序列、`awaitWriteFinish` 穩定期、`ready`)以既有真 chokidar 案驗證無變(`test/fsWatchFile.test.mjs`、`test/fsWatchFolder.test.mjs`、`test/fsEvem.test.mjs`).
- **測試**:
  - he: `test/htmlEncode.test.mjs`(新增 6 案: CJK、日文＋標記、astral、已是實體之 `&` 再轉義、三種引號、選項透傳 `useNamedReferences`／`decimal`／`encodeEverything`／`allowUnsafeSymbols`)、`test/htmlDecode.test.mjs`(新增 9 案: 具名實體、ASCII 外具名實體、CJK 十六進位／十進位、astral、原字元保留、無分號舊式實體與未知實體、Windows-1252 表與 U+FFFD、選項透傳 `isAttributeValue`／`strict`、編碼再解碼往返).
  - chokidar: `test/fsWatchFolder.test.mjs`(假 chokidar 案增斷言: 新舊 watcher 為不同實例、舊者 `closed`＋`add` 丟錯且從未被 `add`、新者以新選項名建立;新增真 chokidar 案〈create a new real chokidar watcher after the previous one is closed〉經 `withSpyChokidar` 取真實例,驗證消失→關閉→再現→新建→新增檔案回報 `add`)、`test/fsWatchFile.test.mjs`(新增真 chokidar 案: `clear` 後 watcher 終結且不再新建);假 watcher `fakeWatcher` 擬 chokidar 6 終結態(`closed`、`add` 丟錯);新增 `test/tools/fsWatchKit.mjs` 之 `withSpyChokidar`.
  - 既有測試因 chokidar 6 差分之調整(只改錯誤之平台假設,不放寬時間門檻): `test/fsWatchFolder.test.mjs`〈synthesize a timer unlinkDir …〉不再斷言 `emit` 前必有 `tick`(僅 `src` 為 `timer` 時斷言);`test/evemSafe.test.mjs` 之 EPERM 案改 `polling: true`(原生監看不再回報,見上).
- **同類掃描**: `Grep "chokidar" src`、`Grep "from 'he'" src` 全集即上表兩套件四站點;`test/tools/optValG2fsexecKit.mjs`、`test/tools/fsWatchKit.mjs` 之假 `chokidar.watch` 取代仍有效(chokidar 6 預設匯出仍為 `{ watch, FSWatcher }` 物件,`index.js:750`).
- **變更紀錄**: 2027-01-02(wl2135b,晚於 1.9.137)規則 3 增 `htmlDecode` 之 `opt.onlyTerminated`.2026-11-09(ws01,主控任務 20261109223142)新增本規則.2026-12-24(晚於 1.9.125)增規則 5 與其守門測試,`engines.node` 改為 `>=24`.

## R-DEP-MINOR-01 外部依賴次版號升級: 一次一個、前後輸出對拍(含負對照)、鎖檔證據、冷卻期不繞過

- **依據**: 2026-12-15 修正輪最末輪(ws1215d,主控任務 20261215000600):`@zumer/snapdom` 3.8.3 → 3.10.0、`diff2html` 3.5.0 → 3.8.6、`hucre` 1.3.0 → 1.4.0(`package.json` 宣告 `^3.10.0`、`^3.8.6`、`^1.4.0`);`ua-parser-js` 2.0.10 → 2.0.11 因 7 天冷卻期(`min-release-age`)延後,至 2026-12-15 13:23:56(+0800;2.0.11 發布於 2026-12-08T05:23:56Z)屆滿後於 ws1215e 升級(宣告 `^2.0.11`;未繞過冷卻期,未讀取使用者層級之 npm 設定檔).
- **使用處全集**(盤點指令: `Grep "snapdom|diff2html|hucre|ua-parser-js" src toolg`):

  | 套件 | 站點 | 打包 |
  |---|---|---|
  | `@zumer/snapdom` | `src/domConvertToPic.mjs` | 打包進 UMD |
  | `diff2html` | `src/_getDiff2Html.mjs`(`strDiffToHtml`、`domCompareText` 經它取得) | 打包進 UMD |
  | `hucre` | `src/getDataFromExcelFileU8Arr.mjs`(`readXlsx`)、`src/_writeXlsxSafe.mjs`(`writeXlsx`) | 打包進 UMD |
  | `ua-parser-js` | `src/getUserAgent.mjs` | external(UMD 不含) |

- **規則**:
  1. **一次升一個套件**,每個各自以「舊版 vs 新版」同一組輸入對拍(舊版以 `npm pack <套件>@<舊版>` 解開後,經 `module.registerHooks` 之解析重導取得,與新版並跑於同一行程);對拍工具須先過負對照(植入已知差異必判為不同)並雙跑穩定(同一版跑兩次輸出相同),否則「0 差異」不採信.
  2. **鎖檔證據**: `package-lock.json` 不寫 `resolved`(`omit-lockfile-registry-resolved=true`),只比 `integrity`;升版後以 `npm view <套件>@<版> dist.integrity` 核對與鎖檔相同,並以前後 `git diff` 確認鎖檔只變該三套件之條目(附帶之頂層 `version` 同步行與 `package.json` 檔尾換行須還原,不屬本輪之變更).
  3. **冷卻期不繞過**: 有新版而冷卻期未到者,先備好對拍腳本與舊版基準輸出,到期後安裝、對拍、跑相關測試,再改宣告範圍;不以 `--min-release-age=0` 或改 `~/.npmrc` 強裝.
  4. **UMD**: 三個打包進 UMD 之套件升版後,以既有建置指令於暫存位置產出並驗證三者內嵌之版本與 `strDiffToHtml`、Excel 往返之煙霧(不改 `toolg/`、`script.txt`,不手改 `dist/`).
- **行為差分(實測,Node v24.22.1)**:
  - **snapdom 3.10.0**: 17 個場景(區塊、縮放與 JPEG、SVG 輸出、文字框、flex／grid、大小圖片、背景圖、canvas、表單控制項、超高溢位、transform、行內 SVG、缺字型、跨來源圖、`toBase64` 關閉等;其中 SVG 輸出比對原始碼,其餘比對像素)於真 Chromium(Playwright headless shell)逐像素 **0 差異**(最大色差 0);另 2 個負對照(改 1 個像素、位移 5 像素)皆被判為不同(最大色差 252、5);`test/domConvertToPic.test.mjs` 29 案全綠.
  - **diff2html 3.8.6**(內部 `diff` 9.0.0): 435 對輸入 × 9 種呼叫(`strDiffToHtml` 預設與 `nonorm`、`domCompareText` 預設／並排與逐行／逐字／標題、`parse`、`html` 並排逐字等)比對;**不含 CR 或僅含 CRLF 之輸入 0 差異**;**含孤立 CR(`\r` 不接 `\n`)且該行形似檔頭之輸入有差異**(混合語料 3915 項中 778 項;解析結果之內容保留 CR),差異只出現於此形狀;`strDiffToHtml` 預設輸出(先正規化換行)不受影響.159 案相關測試全綠.
  - **hucre 1.4.0**: 讀 55 案、寫 11 案;**寫入 0 差異**;讀取之差異全集(25 個葉值):①自訂格式 `mm\:ss` 現被判為日期格式(1.3.0 回數值):儲存格值由數值變為 `Date`,wsemi 依既有慣例輸出 `'YYYY-MM-DDTHH:mm:ss.SSS'`,超出範圍者為 `Invalid Date`,wsemi 字串模式輸出 `''`(同其他日期格式);②公式儲存格 `t="b"`／`t="str"` 且無或空之 `<v>`:原值 `false`／`''` 改為 `null`,wsemi 陣列與 CSV 輸出之 `false` 變 `''`;③超連結範圍、資料表公式(data table)與帶 `vm` 屬性之儲存格:原始層(raw)之完整性補齊(1.3.0 曾產生鍵為 `NaN,0` 之儲存格).安裝版 1.4.0 與 `npm pack` 之 1.4.0 對拍 0 差異.Excel 相關 104 案、`getCsvStrFromData` 37 案全綠.
  - **ua-parser-js 2.0.11**(ws1215e,Node v24.22.1): 584 個 UA 字串(桌面、行動、App、機器人、主機、電視、怪異、長度變形)各以 wsemi `getUserAgent` 與原生 `getResult()` 輸出,對 2.0.10 之基準(同一對拍工具;基準於本輪另以全新行程重產一次,與已存之基準 0 差異)比對:**`differences 0`**(`wsemi` 0、`raw` 0、`err` 0、`missing` 0),負對照(改一個字元)被判為不同;22 組長字串計時案(各 1e3、1e4、1e5、1e6 字元)之輸出雜湊皆相同,單次量測之時間比 0.3~1.8(同量級,抖動範圍內);`test/getUserAgent.test.mjs`、`test/getUserAgentUmd.test.mjs` 10 案全綠.無差異,無須分類「修正之誤判」或「退化」,升級成立.鎖檔 `integrity`(`sha512-psggL9R6…`)與 `npm view ua-parser-js@2.0.11 dist.integrity` 相同.
  - **diff2html 3.8.16**(2026-12-19 ws1369a,相依不變、無安裝腳本;3.8.17 未滿冷卻不取):3.8.16 起 `Diff2Html.html` 預設限制行內標示(`maxEditLengthHighlight: 1000`、`highlightBudget: max(1e7, 字元數×100)`),超過 1000 編輯距離之行不再加 `<del>`／`<ins>`、成本超過預算者略過單字比對.以 2265 組(含 3000 字元之長行)對 3.8.6:不加選項有 140 組不同(去除 `<del>`／`<ins>` 後全同);`strDiffToHtml` 與 `domCompareText` 於呼叫時給兩者為 `Infinity`(`domCompareText` 之使用端 `opt` 可覆寫,給 `undefined`／`null` 者視為未給而維持 `Infinity`),兩函數之 1560 組輸出 **0 差異**,其餘差異只見於直接呼叫 `Diff2Html.html` 之對照(即負對照).新增長行回歸案(`test/strDiffToHtml.test.mjs`、`test/domCompareText.test.mjs`,於舊原始碼配 3.8.16 皆紅);鎖檔 `integrity` 與 `npm view diff2html@3.8.16 dist.integrity` 相同;UMD 於暫存位置產出並與原始碼對照 0 差異.
  - **snapdom 3.10.2**(2026-12-23 wd1493b,自 3.10.0;主控安裝,`package.json` 宣告 `^3.10.2`): 22 個場景×3 組選項(66 張)於真 Chromium 逐像素 **0 差異**,重複輸出穩定,負對照(改 1 個像素)判為不同;`src/domConvertToPic.mjs` 不需改動.`src/_domCloneFix.mjs` 所補者(`cloneNode` 不帶走 canvas 位圖、select 選取、radio 狀態)為 DOM 複製本身之語意,兩版不補時皆呈現空白或預設值,故仍須保留.
- **同類掃描**: 站點全集即上表四套件;`toolg/gDistRollup.mjs` 之 `external`／`globals` 設定未變(ua-parser-js 為 external).
- **變更紀錄**: 2026-12-15(ws1215d,主控任務 20261215000600)新增本規則;2026-12-18 ws1332r(第 1341 項)`chokidar` 6.0.0 → 6.0.1(修訂版;`package.json` 之 `^6.0.0` 不動,只 `package-lock.json` 之 `version`、`integrity`、`engines`〔`>= 22.22` → `>= 20.19.0`〕與隨之同步之頂層 `version` 行;6.0.1 發布於 2026-12-10,過 7 日冷卻期;驗證: 全套測試與 chokidar 相關測試〔`fsWatchFile`、`fsWatchFolder`、`fsEvem`、`evemSafe`〕,見 ws1332r 報告);同日 ws1215e 升 `ua-parser-js` 2.0.10 → 2.0.11(冷卻期屆滿後,對拍 0 差異),並補規則 3 之作法:判斷「能否取得」用 `npm i <套件>@<版> --dry-run`(`npm view` 不受冷卻期約束,會列出尚不可取得之版本;冷卻期內 `--dry-run` 為 `ETARGET`),不讀使用者層級之 npm 設定檔(其內可能含憑證),設定只以 `npm config get <非機密之鍵>` 取得.2026-12-19 ws1369a 升 `diff2html` 3.8.6 → 3.8.16(`package.json` 宣告 `^3.8.16`),兩呼叫端給 `maxEditLengthHighlight`、`highlightBudget` 為 `Infinity` 以維持輸出.
