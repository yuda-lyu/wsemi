# 狀態(外部依賴升版)

只記現況、不寫過程(過程見 `sgud/exp/experience.md`).

## 外部依賴次版號升級: snapdom 3.10.0→3.10.2(R-DEP-MINOR-01;wd1493b,2026-12-23;晚於 1.9.123)

- **現況**: `package.json` 宣告 `@zumer/snapdom ^3.10.2`;`src/domConvertToPic.mjs`、`src/_domCloneFix.mjs` 不需改動.真 Chromium 22 個場景×3 組選項(66 張)新舊逐像素 0 差異,負對照(改 1 個像素)判為不同.
- **`_domCloneFix` 仍需保留**: 其所補者(`cloneNode` 不帶走 canvas 位圖、select 選取與 radio 狀態)為 DOM 複製本身之語意,不是 snapdom 之缺陷,兩版不補時皆呈現空白或預設值.

## 外部依賴次版號升級: snapdom 3.8.3→3.10.0、diff2html 3.5.0→3.8.6、hucre 1.3.0→1.4.0(R-DEP-MINOR-01;主控任務 20261215000600 ws1215d,2026-12-15;工作樹,未提交未發布)〔本節於 2026-12-15 新增,置於該檔最前〕

- **現況(已實作)**: `package.json` 宣告 `@zumer/snapdom ^3.10.0`、`diff2html ^3.8.6`、`hucre ^1.4.0`(`package-lock.json` 之 `integrity` 與倉庫 `dist.integrity` 相同,鎖檔只變此三套件);`src/` 與 `toolg/` 無改動.UMD 以既有建置指令於暫存位置產出,內嵌三套件之新版,`strDiffToHtml` 與 Excel 往返之煙霧通過.
- **`ua-parser-js` 2.0.10→2.0.11 未升**: 冷卻期(7 天)未到,不繞過;2.0.10 基準輸出與對拍腳本已備(位置與到期後之執行指令見主控報告),`package.json` 仍宣告 `^2.0.10`.
- **行為差分(下游須知)**: ①diff2html: 含孤立 CR 且該行形似檔頭之輸入,逐行資料保留 CR(`strDiffToHtml` 預設先正規化換行,不受影響).②hucre: 自訂格式 `mm\:ss` 之儲存格由數值變為日期(輸出 `'YYYY-MM-DDTHH:mm:ss.SSS'`,超範圍者 `''`);公式儲存格 `t="b"`／`t="str"` 無快取值者由 `false`／`''` 變 `null`(wsemi 陣列與 CSV 輸出為 `''`);寫入無差異.③snapdom: 17 場景逐像素無差異.細節見 `sgud/rule/rulebook_deps.md` R-DEP-MINOR-01.
- **規則帳本對應**: R-DEP-MINOR-01 → `sgud/rule/rulebook_deps.md`.
- **測試**: 既有測試涵蓋(`test/domConvertToPic.test.mjs` 29 案、`strDiffToHtml`／`domCompareText` 相關 159 案、Excel 相關 104 案、`getCsvStrFromData` 37 案)皆全綠;對拍腳本與輸出為一次性證據,存於主控任務資料夾之 `agent-out/`,不入本庫.
- **已知缺口與待辦**: ①`ua-parser-js` 2.0.11 待冷卻期後升並對拍;②hucre 之 `mm\:ss` 與無快取值公式儲存格之差異尚未寫入 `test/` 之釘住案(上游行為,非 wsemi 之規則;下游依賴者見 README〈Next release〉).

## 外部依賴跨主版號升級: chokidar 5→6、he 1→2(R-DEP-MAJOR-01;主控任務 20261109223142 ws01,2026-11-09;package.json version 1.9.53 之工作樹,未提交未發布)〔本節於 2026-11-09 新增,置於該檔最前〕

- **現況(已實作)**: `package.json` 宣告 `chokidar ^6.0.0`、`he ^2.0.0`(`package-lock.json` 同步;其頂層 `version` 由 1.9.52 對齊為 1.9.53 係 npm 依 `package.json` 既有版號同步,非本輪改版號);未新增 `engines`;README〈Installation〉補一句 Node.js >= 22.22 之需求.
- **src 改動**: `src/fsWatchFile.mjs:162-163`、`src/fsWatchFolder.mjs:238-239`(`pollingInterval`／`pollingBinaryInterval`);`src/htmlEncode.mjs:2,32`、`src/htmlDecode.mjs:2,32`(具名匯入).站點全集與處置見 `sgud/rule/rulebook_deps.md`.
- **規則帳本對應**: R-DEP-MAJOR-01 → `sgud/rule/rulebook_deps.md`.
- **測試檔**: `test/htmlEncode.test.mjs`(+6 案)、`test/htmlDecode.test.mjs`(+9 案)、`test/fsWatchFolder.test.mjs`(+1 真 chokidar 案、假 chokidar 案增斷言、1 案之錯誤平台假設修正)、`test/fsWatchFile.test.mjs`(+1 真 chokidar 案)、`test/evemSafe.test.mjs`(EPERM 案改 `polling: true`)、`test/optValG2fsWatch.test.mjs`／`test/tools/optValG5Kit.mjs`(觀察欄位改新名)、`test/tools/fsWatchKit.mjs`(`withSpyChokidar`、假 watcher 擬終結態).
- **驗證(2026-11-09)**: 全套 `npm test` 29956 passing、8 pending(皆為既有之平台／線上／已知限制案)、0 failing;建置驗證(暫存副本,不動 `toolg/`、`dist/`): `node ./toolg/gDistRollup.mjs` 成功,產出 `wsemi.umd.js` 1,405,883 bytes(現行 `dist/` 為 1,394,604 bytes),he 已打包(無 `require('he')`)、chokidar 保持 external;瀏覽器式沙箱(vm,無 require/module)與 Node CJS 兩條載入路徑之 `htmlEncode`／`htmlDecode`／`fsWatchFolder` 皆通過.
- **已知缺口與待辦**: ①真瀏覽器(Chromium)未驗,只以 vm 沙箱驗證 UMD(本機 `node_modules` 無 playwright);he 2 要求 `Object.hasOwn`(Chrome 93／Firefox 92／Safari 15.4 以上;現行 UMD 已含另一處 `Object.hasOwn`).②chokidar 6 之行為差分(Windows 原生監看: 被監看資料夾本身消失多由 chokidar 先回報、拒絕存取之子資料夾不再回報 EPERM)已寫入 R-DEP-MAJOR-01,下游若依賴原行為須知.③`dist/`、版號、發布不屬本輪.
