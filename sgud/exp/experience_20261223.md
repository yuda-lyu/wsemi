# 累積經驗(較早之章節)

本檔由 `experience.md` 於 2026-12-26 抽出(只搬移,標題與內容不變),索引見該檔.內文之「本檔」「上節」等為抽出前之說法.

## ws1430 輪(2026-12-21;第 1430 項,`opt.useSync` 統一同步與非同步模式)

- **兩模式共用一份流程之作法**: 流程寫成產生器(`yield` 要執行之外部步驟),由兩個驅動器分別以非同步與同步方式逐步執行(`execProcessPortPids`);或流程接收「原語表」(`execProcessKillPid` 之 `prims.kill`／`prims.killSync`)而本身不含 `child_process`.兩者皆使「改了一邊忘了另一邊」不可能,測試只需對同一輸入跑兩模式比對.
- **非同步模式之原語同步拋錯會破壞「不同步拋錯」**: 原語表之非同步原語(如 `cp.spawn` 起不來)可能同步拋出,須包 `try` 轉為失敗結果並以一次性旗標確保只 settle 一次;本批以「原語拋錯」之假原語案發現(修前紅).
- **單一擁有者搬家會使既有之站點釘住測試紅**: 把 `_fsSafe` 私有之 `Atomics.wait` 移至 `_sleepSync.mjs`(使 `delay` 同步模式共用,`delay` 在瀏覽器套件內不能匯入 `_fsSafe`),`test/fsSafeSharedRule.test.mjs` 釘「`_fsSafe` 內 `Atomics` 站點 1」須改為釘「`_fsSafe` 匯入 `_sleepSync`、`_sleepSync` 內 1 處」;這是該釘住測試之既有斷言必改處,須於回報明列.
- **盤點新檔須含未追蹤者**: 工作樹內新建之檔未 `git add` 前,`git grep` 看不到;盤點指令加 `--untracked`.
- **盤站點時要分四類**: 新寫法、私有實作、保留之舊名、既有同名選項(`fsCopyFile`／`fsCopyFolder` 之 `useSync` 預設 `true`);類別數加總須等於 `git grep -l` 之檔數,否則有漏列.

## ws1443 輪(2026-12-22;第 1443 項,`cvErr`、`getOptReader` 之 `ropt.removed`)

- **以「函數原始碼不外洩」為斷言時,標記須寫在函數本體之字面量內**: 以變數值當標記(`let marker = 'SECRET'; function f() { return marker }`)時,`String(f)` 只含 `marker` 之名字、不含其值,斷言「輸出不含 SECRET」永遠成立而無鑑別力.夾具改為字串字面量置於函數本體(`function f() { return 'SECRET-SRC' }`),並加前置條件斷言 `String(f)` 與 `getErrorMessage(f)` 確實含該標記,使破壞時可轉紅.
- **`Object.assign(target, source)` 會觸發 `source` 之 getter**: 以它把「讀取即拋錯」之存取器(如 `get [Symbol.toStringTag]() { throw … }`)併入夾具時,拋錯發生在建夾具處而非被測物;須用 `Object.defineProperty(target, key, { get })`.函數之 `name` 為唯讀,`Object.assign(fn, { name })` 亦拋錯.
- **`maskDiagErr` 對深或髒之結構做副本**(深度 > 5 等),副本中之函數為 `'[Function]'` 字串;故「函數在 `cause` 鏈第 N 層」之斷言不能預期固定輸出,只能斷言不含原始碼標記(深度 1、3 可精確為 `'[Function]'`).`cvErr` 之函數防護只掃 `message` 與 `cause` 鏈(至多 8 層),更深處依賴 `maskDiagErr` 之副本(已知限制,見 R-CV-ERR-01).
- **`getErrorMessage` 之末階對函數取 `String(f)`**,會輸出原始碼;`message` 為空時又會帶出 `cause` 之文字.對外傳輸之轉換須在呼叫它之前先擋函數、且不採用錯誤之 `cause`(cause 屬內部診斷).
- **以「第 3 參數選項」擴充已讀取多鍵之讀取器時**,新增之鍵(`removed` 所列者)須共用既有之 `entry(key)` 快取(每鍵一次描述子,與 `keys`／`debug` 重疊者不重讀),並先於 `known` 之警告拋出;`known` 之跳過集合要併入 `removed` 之鍵,否則「未給之已移除鍵」會被列為未宣告.
- **README 為 CRLF 時**,以 Edit 插入後以 `tr -cd '\r' < 檔 | wc -c` 與 `tr -cd '\n' < 檔 | wc -c` 比對 CR、LF 數相等(見 skill[role-handler-for-command-windows] §2.5),不以 grep 判.
- **修前紅之取法**: `git archive HEAD src test/tools` 解到 `./tmp/ws1443/pre/`,再把新測試檔複製入,以 `quiet-run --cwd <複本根>` 跑(守門禁用 `cd`);`cvErr` 為新模組,修前紅不適用(模組不存在).

## ws1461 輪(2026-12-22;第 1461 項,`fsIsPathOverlap`)

- **自既有公開函數抽出內部模組時,注入物件之屬性讀取次數也是既有行為**: `isPathInside` 之測試以「`sep` 只在第 N 次讀取拋錯」釘住讀取次序;抽出時保持 `pm.sep` 之讀取次數不變(呼叫端仍自己讀一次傳入).新增以 `chkFsDeps` 檢查字串成員之 Core 時注意其讀兩次(型別與空字串),「檢查通過後之讀取拋錯」之案須讓存取器自第 3 次起拋.
- **新增 `fs*`／`fs*Core` 函數要登記兩個守門測試**: `test/fsDepsFailClosed.test.mjs` 之 `cores` 表(含兩個計數:站點數、(Core, 相依鍵)組數)與 `test/fsInvalidPath.test.mjs` 之站點表或 `excluded`;缺一即紅.
- **新函數沒有改前版時,修前紅以「使用端現行寫法」之替身取得**: 複製 `src/`、`test/tools/linkSandbox.mjs` 與新測試檔到 `./tmp/<案名>/prered/`,只覆寫被測函數為只比路徑文字之版本,跑行為表:連結列轉紅而字串列照綠,即證明測試鑑別得出兩者.
- **兩兩判定而「先得 true 即回傳」之函數,遇會拋錯之子判定時結果隨陣列順序而異**: 另一對之身分判定拋權限錯誤時,重疊之對排在前回 `true`、排在後拋錯(兩元素對調亦然).改為每一對之兩個方向皆判定完才回傳(拋錯一律傳出);測試以兩種以上順序斷言同一結果.
- **`path.resolve` 之收尾會掩蓋前段之解析缺漏**: 磁碟機相對寫法 `C:x` 未先 `resolve` 時,往上爬層之末段 `resolve` 仍解得回原處;只有「junction 之下尚不存在之段」才使結果不同,變異案要用此情境.
- **變異檢查之耗時由全機 CPU 決定**: 他套件同時跑測試時,工具於每個變異前等 CPU,215 個由約 12 分鐘拉長到以小時計;改碼前先讀完存活可能性之來源(順序、選項轉傳),避免跑到一半才改碼重跑.
- **升 Node 大版本後,寫死 V8 用量與內建模組內部位置之測試會轉紅,先分辨「環境變了」與「產品壞了」再改**(Node 24.22.1 → 26.15.1,2 項):
  - `chkOrmData` 陣列案以 `--max-old-space-size=64` 證明「不逐元素保留」;V8 列舉一百萬個索引鍵之用量變大,最小可行堆積由 48(24.24.0)升為 80 MB.判法:`--expose-gc` 量走訪後經回收之存活堆積(兩版皆回到走訪前之 12 MB ⇒ 產品未保留).新上限不是「調到會過」,而是取「現行版 80」與「每個元素保留一個節點之改壞版 104」之間(92),鑑別力才還在;其餘各案重量後仍有餘裕,未改.
  - `maskDiagErr` 之內建 fetch 案讀 `Symbol.for('undici.globalDispatcher.1')`;Node 26.15.1 之實體改在 `.2`,`.1` 為包裝(實體在私有欄位,取不到請求資料).改為逐一檢查存在之各鍵:取得到進行中請求者一律須為佔位字串,且至少一個取得到(前提),不綁某一鍵.

## wd1493 輪(2026-12-23;第 1493 項,`domDropFiles` 拖曳資料夾)

- **`DataTransferItem` 只在事件派發期間可讀**(Chromium 159 實測): 監聽器返回後之微任務檢查點仍可讀,派發結束後 `kind` 回 `''`、`webkitGetAsEntry`／`getAsFile` 回 `null`.`await` 之後要用的值(`kind`、項目讀法之 entry、控制代碼之 promise)一律在處理函數之同步段取齊;漏取 `kind` 時 `file://` 下「拖曳文字+檔案」之字串項目被當成檔案,數量對不上而退回以類型判定,無副檔名檔靜默消失.
- **瀏覽器物件之替身要模擬「派發後失效」,否則同步段漏取之缺陷測不出**: 在 `dispatchEvent` 之監聽器跑完後以真的 `setImmediate` 失效(讓微任務檢查點仍可讀),控制代碼之 promise 於失效之後才 resolve;同步就失效則過嚴(既有案於改前碼轉紅).
- **非安全環境呼叫 `getAsFileSystemHandle` 會讓渲染行程直接結束**,不是拋錯: 真瀏覽器探針之每一步(CDP 派發、`evaluate`)須自帶逾時並監聽 `crash`,否則整支探針懸置.
- **`file://` 下項目讀法之 `file()`／`readEntries` 以 `EncodingError` 失敗**;拖曳文字或連結時字串項目排在檔案項目之前,檔案項目之相對順序與 `dataTransfer.files` 一致;同名資料夾同拖時瀏覽器把後者改名為 `<名> (1)`.
- **真瀏覽器之非安全來源用 `page.route` 掛在文件位址段(`http://192.0.2.1`)** 即可取得 `isSecureContext === false`,不必依賴本機有可用之區網位址.
- **不透明來源之訊號用讀取 `localStorage` 是否拋錯,不用 `window.origin`**(wd1493b,Chromium 159 逐一強制呼叫 `getAsFileSystemHandle` 對照): `window.origin` 在一般 `file://` 頁面與不透明來源皆為 `'null'`;`localStorage` 可讀者(http 頁、`file://` 頁、同源 iframe、srcdoc、http 之 blob iframe、帶 `allow-same-origin` 之沙箱)呼叫皆正常,讀取拋 `SecurityError` 者(沙箱、CSP sandbox、`data:`、`file://` 內之 blob iframe)呼叫即分頁結束.非安全環境不論 `localStorage` 可否讀取皆結束,兩條件不可互代.
- **「本頁協定為 `file:`」不等於「內容來自 `file://`」**: `file://` 內之 srcdoc iframe 其 `localStorage` 可讀而 `location.protocol` 為 `about:`,故走項目讀法、資料夾讀不到.CSP sandbox 只能由 http 標頭給(`<meta>` 內之 `sandbox` 指令依規範被忽略),`file://` 無此案.
- **`window.FileSystemFileEntry` 在 Chromium 159 為 `undefined`**: 真瀏覽器案要使 `entry.file()` 失敗,須包住 `DataTransferItem.prototype.webkitGetAsEntry` 而改寫回傳之物件,不能改全域之原型;`FileSystemFileHandle.prototype.getFile` 則可直接改寫.
- **最外層檔案之後備要在同步段備妥**: 該項目是檔案或資料夾由同步段之 `webkitGetAsEntry().isDirectory` 判,控制代碼讀法亦須一併取 entry;非字串項目數與 `dataTransfer.files` 數不符者無從對應,維持 `error`.
- **第三方繪圖套件之小版升級用新舊兩份對同一組場景逐像素比對**(22 場景×3 選項,另加一像素之差為反例驗工具): 比讀壓縮後之原始碼可靠,且可直接回答「自家繞過之缺陷上游修了沒」.

## ws1526 輪(2026-12-23;第 1526、1536、1540 項,Gitea #402、#403;fs 系 Core 於瀏覽器使用、`u8arr2obj` 之 `maxNodes`、`genFspObj`、`rang`)

- **瀏覽器之檔案「讀不到」常以大小 0 出現,不拋錯**: 選入後被刪除之 `File`,`size` 可為 0 而 `slice().arrayBuffer()` 得空內容,逐塊讀取之迴圈一次都不執行,便回空內容之雜湊.大小 0 者須先整份讀一次(`arrayBuffer()`)才知是真的空檔;讀得長度須與開頭所記之大小相符.檢查只放一處(`_blobChunks.mjs`),測試以「`arrayBuffer` 恰被呼叫 1 次」釘住,否則每層各讀一次.
- **「不能同步等待」與「沒有 Node 內建模組」要在同一行程內逐項拿掉才驗得到**: 只以注入之記憶體 fs 測,核心仍可暗中用到全域 `process`、`Buffer`、`Atomics.wait`.作法: 子行程先載入模組,再刪除全域物件並使 `Atomics.wait` 拋錯,然後才呼叫;另以真瀏覽器打包「有未解析之匯入即失敗」為第二道,並附一個確實匯入 `fs` 之函數當反例.
- **串流之背壓不要用 `once(stream, 'drain')`**: 寫入途中出錯時 `drain` 永不發生,`once` 之等待與監聽器都留下.改以「本次寫入之完成」與「整體寫入之失敗」兩個 Promise 競賽.
- **浮點數列之性質要逐條寫成斷言,只驗幾組字面值會漏**: `rang` 首版修正通過全部字面值案,卻①調換起訖後中點不對稱(中點歸哪一端決定誤差);②跨零、自 0 起之大整數仍非精確整數(隨機組之 30～57%).定案前以 147 萬組隨機起訖對 BigInt 精確值量誤差,並驗調換起訖、變號、不倒退、整數四條性質.JSDoc 先寫「整數起訖得精確整數」再補實作,是量測時才發現主張不成立.
- **測試之期望值不要取自平台之另一個表示法**: Node 之 `Stats.mtime` 於一次執行中為 `Invalid Date` 而同一物件之 `mtimeMs` 正常,其後 190 萬次呼叫、73 個新行程、90 次重跑皆未再現.比對改為只取 `mtimeMs`,`mtime` 只驗自家輸出與其一致.
- **共享狀態使紅案依賴執行順序**: `fsDownloadFileVerify` 之進行中下載表為模組層;`optValG7optNumRetire` 內被放棄之下載留在表中,同一行程其後之「完成後移除鍵」案因此轉紅(先跑後者則綠).改以 `useShare: false` 使該案不登記.`--parallel` 各檔獨立行程,看不到此類紅;合併成單一行程跑才現形.
- **以數份複本並行跑測試時,同一測試檔不得同時在兩份內跑**: 固定埠(如 8803)相撞而紅,與改動無關;依檔案分配者先盤點「兩個以上測試檔共用之固定埠」.
- **新舊對拍之夾具不得以真實 `fs` 餵入磁碟根**: 複製、列舉、雜湊類函數之引數表若含磁碟根,會走訪或寫入整個磁碟;根、分享根與工作目錄只以記錄用之替身測.對拍工具另以三處植入之差異驗其抓得到(檔案內容、回傳文字、雜湊各一),植入處若只是註解則等於沒驗.
- **雜湊函數支援 Blob 後單獨打包變大**: `fsGetFileHash` 單獨打包(最小化)由 39 KB 增為 92 KB,其中 `hash-wasm` 占未最小化增量 82 KB 之 62 KB;屬靜態匯入之必然,改動態載入亦會併回單檔.
- **Git Bash 之 `grep -c $'\r'` 對 CRLF 檔得 0**,據以判為 LF 而使多行錨點比對落空;以 `git ls-files --eol` 判.
- **包裝注入之寫入流時,callback 之錯誤與回傳值要分開看**: 只在 `write` 回 `false` 時才等 callback,則回 `true` 而 callback 帶錯者被吞掉,合併回報成功.測試須把「回傳值 × 第幾塊失敗 × 失敗管道(callback、`error` 事件、同步拋錯)」列成格,首版只測了回 `false` 之一格,由外審發現.
- **剔除一個鍵而另建物件時,其餘鍵不可只複製值或只搬描述元**: 複製 getter 之描述元會使 `this` 變成新物件,由 Proxy 或類別實例供應之 `fs` 因而讀不到而靜默改用內建 fs.改以轉呼叫原物件之 getter.
- **規則帳本寫到之測試須以搜尋確認存在**: 帳本曾寫「以固定種子逐筆對拍」而測試檔內沒有該案,由外審指出後才補.
- **「確認寫入後才刪除」之屏障,替身若立即回報成功就測不出**: `fsMergeFilesCore` 刪掉末塊之等待後全部測試仍綠,因替身以 `setImmediate` 回呼,早於讀取流結束.須把末塊之回呼扣住一段時間,於回呼前斷言切片仍在、下一片尚未開始;另加「較早之塊失敗而末塊之回呼不觸發」一格,驗不懸置.兩者皆由機械變異發現,外審與既有 27 格皆未涵蓋.
- **機械變異之單一大檔以行範圍分組並行**: 全機忙碌時工具於每一項前等待,單線每分鐘約 5 項;以 `--at 檔:起-迄` 分成三組於三份複本並行後,各線每分鐘約 15 項.一組未跑完即中止者沒有存活清單,須整組重跑.
