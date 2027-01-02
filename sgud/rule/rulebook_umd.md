# 規則帳本(UMD 版對 external 之晚載入、供低層級套件之打包產物)

索引見 `sgud/rule/rulebook.md`〈索引〉.`xss` 之同類處置見 `rulebook_xss.md` R-XSS-01 規則 1.

## R-UMD-EXTERNAL-01 UMD 版之 external 套件(ua-parser-js、xss)於 wsemi 之後才載入時仍須可用: 取用於呼叫時再找全域,不得於載入時固定

- **依據**: 排程第 258 項(2026-11-02,ws265,主控任務 20261102014123).
- **成因**: `toolg/gDistRollup.mjs` 把 `ua-parser-js` 列為 external 且對應全域 `UAParser`.UMD 包裝於 **wsemi 載入當下**取 `global.UAParser` 作為因子,`import { UAParser } from 'ua-parser-js'` 編譯為對該因子之屬性存取 `uaParserJs.UAParser`;ua-parser-js 於 wsemi 之後才載入時因子為 `undefined`,屬性存取拋 `TypeError: Cannot read properties of undefined (reading 'UAParser')`(原碼 `UAParser || g.UAParser` 之回找來不及執行).瀏覽器版 ua-parser-js 只掛 `window.UAParser`(建構子本身無 `UAParser` 屬性,見 `ua-parser-js/dist/ua-parser.min.js` 末段),故先載入時屬性存取得 `undefined` 而落到全域回找.
- **規則**:
  1. `getUserAgent` 之 `getUAParser()` 於**呼叫時**取建構子: 先以 `try` 取 import 進來者(屬性存取拋錯視為未取得),為函數即用;否則以 `get(getGlobal(), 'UAParser', null)` 找全域,為函數即用;皆非函數拋 `Error('invalid UAParser, g.UAParser, use script for import')`(同 `_filterXSS` 之訊息風格,不再是 `Cannot read properties of undefined`／`is not a constructor`).`getGlobal()` 於無 `self`／`window`／`global` 之環境回 `null`,以 `get` 讀取不拋 TypeError.
  2. 結果不快取: 先因缺相依而失敗、其後才載入 ua-parser-js,下一次呼叫即成功.
  3. 全域值非函數(如被覆寫為物件)視為未載入.
  4. README 註明 ua-parser-js 之 script 可先於或晚於 wsemi 載入.
  5. 新增 external 套件時,凡於 UMD 以「import 進來之屬性存取」取用者,須同樣考慮晚載入(`try` 加全域回找),並補順序測試.
- **測試**: `test/getUserAgentUmd.test.mjs`(9 案,含全域污染之防護案): 以 `w-package-tools` 之 `rollupFile`(回傳程式碼模式,設定同 `gDistRollup.mjs` 對 ua-parser-js 者;另以一案比對 `toolg/gDistRollup.mjs` 之 globals／external 仍含該對應)於記憶體把 `src/getUserAgent.mjs` 打包成 UMD,再於 Node `vm` 新環境(`self`、`window` 指向頂層物件,無 `require`／`module`,故 ua-parser-js 走掛 `window.UAParser` 之分支)依序載入真實 `node_modules/ua-parser-js/dist/ua-parser.min.js` 與該 UMD: 先 ua-parser-js 後 wsemi、先 wsemi 後 ua-parser-js、先呼叫失敗後載入、無參數呼叫(`navigator`)兩序、皆未載入、無頂層物件、全域值非函數.臨時檔於 `test/_tmp/getUserAgentUmd/` 並於 `after` 刪除.**全域污染**: `rollupFile` 於打包執行期間把 `Error.prepareStackTrace` 換成其相依之 `stackTraceRewriter` 且不還原(實測;於獨立 node 行程 import 另會把 `stackTraceLimit` 由 10 改 16,mocha 內已為 Infinity 無變),留在行程內會使 `mocha --parallel` 同一 worker 其後之 `maskDiagErr` 之 capi #14 失敗(首次最終碼全套連跑 3 次中 2 次;`getUserAgentUmd.test.mjs` 後接 `maskDiagErr.test.mjs` 單一行程可重現).故 `before` 內動態 import `rollupFile`、打包後於 `finally` 還原兩者,並以一案釘住(變異: 不還原 `prepareStackTrace` 時該案與 `maskDiagErr` 之 capi #14 皆紅;不還原 `stackTraceLimit` 於 mocha 內等價,為防環境不同之保險).
- **已知限制**: 完整 `dist/wsemi.umd.js` 於本輪未重建(`dist/` 為發布管線產物);測試用之 mini UMD 與完整建置之差別僅在打包範圍(同一份 `src/getUserAgent.mjs`、同一組 globals／external).
- **變更紀錄**: 2026-11-02(ws265)新增本規則;破壞性變更第 51 項.

## R-BUNDLE-LOWER-01 `toolfp`、`toolparfor` 之產物供層級低於 wsemi 之自有套件使用: 匯出或內容變動即重建並通知主控換入使用端

- **依據**: 排程第 1024 項 D2(2026-12-09,ft1209c);主控跨套件規格〈自有套件之發布與建置腳本〉規則 5-4.
- **用途**: wsemi 之建置依賴 w-package-tools,故 w-package-tools 及其產出不依賴 wsemi 套件本身,改把 wsemi 建好之單檔 UMD 複製到其 `src/` 引用.
- **產物與引用站點**(w-package-tools 1.1.40;盤點: 於該套件 `src/` 搜 `umd.js`):

  | 產物 | 進入點(建置指令) | 匯出 | 引用站點 |
  |---|---|---|---|
  | `toolfp/dist/wsemip.umd.js` | `toolfp/src/index.mjs`(`node toolfp/gDistRollup.mjs`) | 清單即該檔(`test/wsemipUmd.test.mjs` 逐名核對產物;2027-01-02 增 `foldFileName`);需 `path`、`fs` | `cleanFolder`、`extractHtml`、`getFiles`、`parseVueCode`、`rollupCode`、`rollupFile`、`rollupFiles`、`rollupParfor`、`rollupVueToHtml`、`rollupWorker`、`rollupWorkerCore` 共 11 檔 |
  | `toolparfor/dist/wpf.umd.js` | `toolparfor/src/index.mjs`(`node toolparfor/gDistRollup.mjs`) | `pmMap`、`ispint`、`isfun`、`iseobj`、`isearr`、`isbol`、`cint`(取自 `src/_cintBase.mjs`,規則 5) | `rollupParfor` 產出之 parfor 程式(`genParforCode`) |
  | `toolparfor/dist/wpf_pmSeries.umd.js` | `src/pmSeries.mjs`(同上指令) | 預設匯出 `pmSeries` | `rollupParfor` 產出之核心程式(`genParforCoreCode`) |
  | `toolparfor/dist/wpf_evEmit.umd.js` | `toolparfor/src/evEmitBrief.mjs`(同上指令;`src/evEmit.mjs` 之精簡版,規則 5) | 預設匯出 `evEmit` | `rollupWorker` 樣板之產出(瀏覽器與 Node;待主控換入) |

- **規則**:
  1. `tool*/src/index.mjs` 增刪匯出,或產物所含函數有破壞性變更、擴充: 重建產物,並通知主控換入 w-package-tools(回報中列出).
  2. 以單一 `src` 檔為進入點者,該檔只能有預設匯出(`rollupFile` 之建置檢查 `WPT_MIXED_EXPORTS`);內部共用之函數放 `_` 起首之檔(例: `evEmitCore` 在 `src/_evEmitCore.mjs`);進入點須與公開函數不同者(規則 5)放 `toolparfor/src/`.
  3. 供瀏覽器使用之產物(`wpf`、`wpf_pmSeries`、`wpf_evEmit`)不得帶入 `fs`、`path`、`child_process` 等 Node 內建(`process.getBuiltinModule` 與 lodash 之 `util` 可得性探測不算).
  4. 四個產物之版本字串同 `package.json`,與原始碼同批重建;發布流程只跑 `toolfp`、`toolparfor` 之 `gDistRollup.mjs`,不新設 `tool*` 資料夾.
  5. **全文內嵌於他套件產物者(`wpf`、`wpf_evEmit`)只帶執行所需之模組**(2026-12-24): 使用端每產出一份 worker 或 parfor 程式即多帶一份,故不帶細節遮罩之相依(`maskDiagCopy`、`getDiag` 系),壓縮後各不超過 26,000 bytes.
     - `wpf_evEmit` 之進入點為 `toolparfor/src/evEmitBrief.mjs`(不自 `index.mjs` 匯出,非公開函數).派發與診斷之發送和 `evEmit` 共用同一份程式(`_evEmitCore.mjs`、`_diagEmitCore.mjs`),**不得另寫一份**;只差建診斷出口時細節遮罩函數傳 `null`.與 `evEmit` 之差異只有兩項:

       | 項目 | `evEmit` | `wpf_evEmit` |
       |---|---|---|
       | `opt.logDetail: true` | 以遮罩後細節取代安全摘要 | 無作用,恆為安全摘要 |
       | `opt.funLog` | 得 `(label, safe, detail)` | 只得 `(label, safe)` |

       其餘(派發順序、`funSettle`、`funError`、`funEmit`、`tag`、`error` 事件、label 與安全摘要之內容、出口拋錯或被拒之隔離)相同.
     - `_evEmitCore.mjs` 之診斷出口由進入點以第 6 引數 `genDiag` 傳入,該檔不得匯入 `getDiag`、`_getDiagEmit`,亦不得以其為參數之預設值: 靜態匯入即使未用到也可能被打包帶入.
     - `wpf` 之 `cint` 取自 `_cintBase.mjs`: 樣板只以單一引數呼叫,而 `cint.mjs` 之診斷出口(`_diagIfAsked.mjs`: 轉換失敗之細節經 `opt.logDetail`、`opt.funLog` 交出,預設靜默)會帶入診斷輸出之相依.
     - 實測(2026-12-24,同 `toolparfor/gDistRollup.mjs` 之設定,含檔首版本註記;括號內為 gzip): `wpf_evEmit` 57,123(20,489) → 23,064(8,845);`wpf` 62,900(22,882) → 21,356(7,794);`wpf_pmSeries` 7,458(2,912)不變.
- **測試**: `test/evEmitUmd.test.mjs`(2026-12-24 改寫: 於記憶體以同一設定打包 `wpf_evEmit`、`wpf` 兩份;進入點設定、大小上限、匯入閉包不含細節遮罩之模組〔`test/tools/importClosure.mjs`,`import` 與 `export … from` 皆收,並先斷言已走訪到已知模組〕、無 external 相依、無 Node 內建之 `vm` 環境可用、兩項差異之行為表、其餘情形與 `src/evEmit.mjs` 同輸出、`wpf` 之匯出名與 `cint` 之結果同 `src/cint.mjs`).`wpf_pmSeries`、`wsemip` 無自動測試,重建後以載入呼叫查核.
- **變更紀錄**: 2026-12-09(ft1209c)新增本規則與 `wpf_evEmit`;`wsemip` 增匯出 `getOptReader`、`isPlainObj`.2026-12-24 規則 5: `wpf_evEmit` 改用精簡進入點、`wpf` 之 `cint` 改取 `_cintBase.mjs`.
