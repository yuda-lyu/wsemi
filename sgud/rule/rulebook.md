# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

## 索引(哪類查哪檔)

2026-10-28(wsemi-run08)依全域設定§14整理: 本檔原約 301.4KB,現依類型拆為下列各檔(同目錄);各節之節號與標題不變、內容逐字搬移,既有引用(如 `sgud/rule/rulebook.md R-FIND-01`)改至下表所列之檔查閱.新增條目時附於相近類型之檔,並同步更新本索引.

2026-10-29(wsemi-run10)再整理(各檔約 30KB 以上者): `rulebook_fs.md` 之 R-DL-VERIFY-01 移至 `rulebook_dl.md`、R-BIN-ENSURE-01 移至 `rulebook_bin.md`;`rulebook_timer.md` 之 R-TRACE-01 移至 `rulebook_trace.md`;`rulebook_breaking.md` 之第 1～38 項(2026-10-16 至 2026-10-21)抽至 `rulebook_breaking_20261021.md`(同一節標題、項號不變).節號與標題不變、內容逐字搬移.單節即逾 30KB 之 R-FIND-01、R-ORMSTR-01 與約 30KB 之 `rulebook_exec.md`(二節)未拆.

2026-11-02(ws272c)再整理(依全域設定 §14,各檔約 30KB 以上者): `rulebook_judge_sites.md`(原約 81.2KB)依類型拆為 `_inv_a`(§1~§5)、`_inv_b`(§6、§7、耦合摘要)、`_r1`(第一批、發布 A、ws270 處置結果)、`_r2`(ws272a、ws272b 處置結果)四檔,主檔只留標題、〈共通說明〉(風險代號)與索引;ws272c 起之處置結果節附於新檔 `_r2c`.`rulebook_breaking.md`(原約 49.4KB)依項號拆為 `rulebook_breaking_39to44.md`、`rulebook_breaking_45to51.md`、`rulebook_breaking_52on.md`(第 52 項起,新增之項附於此檔),主檔只留索引.節號與標題不變、內容逐字搬移(僅檔內指向兩檔特定節或項之引用同步改指新檔).

| 類 | 檔 | 條目 | 約 KB |
|---|---|---|---|
| 輸入無效之失敗訊息格式(V19,第 492 項第 9 批 ws492j,2026-11-19: `invalid <名稱>: must …`、不帶輸入值、描述詞彙表、轉交前綴為合規、fs 系參數名 `pah` 更正為 `fp`／`fd`)與共用可讀性探針 `chkReadable`(第 558 項:可讀回 `''`、不可讀回固定原因字串、永不拋錯、不呼叫存取器與 `toJSON`、讀取範圍與判斷函數同源) | `sgud/rule/rulebook_msg.md` | R-MSG-V19-01、R-READABLE-01 | 約 12 |
| 輔助小工具函數(排程第 920 項 b 輪 ws920b,2026-12-08): base64 判定 `isb64` 與 `b642u8arr` 共用 `_b64Fault`、帶代碼之錯誤物件 `genErr`、暫存檔路徑 `genTmpFilePath`(截短與 `_tmpName` 共用 `headBytes`)、壓行 `strOneline`(`execCliFailDetail` 改用)、帶時區時間轉時刻 `timeTZ2ms`;(c 輪 ws920c,第 1005、998 項)單一檔名清洗 `sanitizeFileName`、網址判定 `isHttpUrl`、RFC 5987 編碼 `encodeRfc5987`、CSV 儲存格引號(非字串格同,第 1013 項 ws1208);`interp1` 之 x 不重複與欄位只讀自有屬性(第 1009 項 ws1208);產生 JS 原始碼時外來文字之字串字面值 `cvJsStr` 與屬性名 `cvJsKey`(第 1238 項) | `sgud/rule/rulebook_helper.md` | R-B64-01、R-GEN-ERR-01、R-TMP-PATH-01、R-STR-ONELINE-01、R-TIME-TZ2MS-01、R-NAME-SANITIZE-01、R-URL-HTTP-01、R-ENC-RFC5987-01、R-CSV-QUOTE-01、R-INTERP-XY-01、R-CVJS-01 | 約 21 |
| 參數種類之單值與資料陣列共用檢測 `chkValue`／`chkValues`(排程第 920 項子項 1,ws920a,2026-12-08: 種類表 N1～U1 對照 dspec §3、回傳形狀、不拋錯、不呼叫方法、宣告錯誤 fail-closed、範圍描述、`_rangeVal`／`_maxminsLimits` 之收斂與不收斂之站點、效能) | `sgud/rule/rulebook_chk.md` | R-CHK-VALUE-01 | 約 9 |
| 計時器、佇列與 Promise 流程(含第 492 項第 6 批 ws492g,2026-11-18: 計時與流程函數之函數參數三種處理、`importResources` 之 `pathItems` 檢測) | `sgud/rule/rulebook_timer.md` | R-TIMER-RELEASE-01、R-PM-SETTLE-01、R-PM-ARG-01、R-CACHE-EXPIRE-01 | 約 30 |
| 計時器相關函數之觀察回調 | `sgud/rule/rulebook_trace.md` | R-TRACE-01 | 24.6 |
| 安全相關 opt 為 K3 之例外(雜湊演算法、`fsEnsureBins`／`fsDownloadFileVerify` 之 offline、mirror、fetch、names 等)、決定寫入目標之路徑型 opt 鍵為 K3 之例外(`fsEvem.fd`、`fsSrlog.fdLog`、`fsTask.fdStorage`;第 784 項 ws801,2026-12-01;`fsEnsureBins.cacheDir`,第 802 項 ws802)、fs 系錯誤訊息不回顯路徑／網址／輸入值、Node 原生錯誤固定詞彙加錯誤碼(第 492 項第 3 批 ws492d,2026-11-17) | `sgud/rule/rulebook_secopt.md` | R-HASH-TYPE-01、R-SEC-OPT-01、R-SEC-OPT-02(`u8arr2obj` 之 `opt.maxNodes`)、R-OPT-WRITE-TARGET-01、R-FS-ERRMSG-01、R-FS-MSG-V20-01 | 約 22 |
| DOM 與下載函數之輸入檢測:改畫面者同步拋固定訊息、查詢類回空、回 Promise 者 reject;opt 逐鍵檢測(`domAlert` 樣式字串 opt 與 `type`、`domScroll*`、`domFade*`);下載族同一通道;`color` 之 `amount`／`w1`／`w2` 與訊息不帶值(第 492 項第 4 批 ws492e,2026-11-18) | `sgud/rule/rulebook_domarg.md` | R-DOM-ARG-01、R-DOM-OPT-01、R-DL-ARG-01、R-COLOR-ARG-01 | 約 14 |
| 執行外部程序三函數之輸入檢測:`execProcess` 之 `prog`(三模式一致,exec 不再轉型)與 `args`、`opt.codeCmd` 依 K3、原生錯誤固定詞彙;`execProcessKillPid` 之 `pid` 須 1~2147483647 之整數(0、負數 fail-closed 先於殺程序);`execJsCode` 之 `fpJsCode` 與 `opt` 直通(第 492 項第 5 批 ws492f,2026-11-18) | `sgud/rule/rulebook_execarg.md` | R-EXEC-ARG-01 | 約 10 |
| fs 之原子複製與改名(`fsCopyFileSafe`、`fsRenameFileSafe`、`fsCopyFolderSafe`、`fsRenameFolderSafe`,各含 Core): 暫存或移開後以 rename 就位、占用類有上限重試、用盡即失敗不退回就地寫入、任何失敗路徑清除暫存、連結目標拒收(排程第 741 項,2026-11-29 ws741);清除、就位與移回前比對識別、取不到識別者不刪(ws801、ws802);改名版之原資料夾亦比對、就位與移回前重判目標種類、資料夾被換成連結或檔案之清除訊息同「被換掉」(ws805);長檔名之暫存名截短至一段 255 位元組(規則 14,ws917a);檔案改名之覆蓋退路(占用類用盡時移開再就位;`opt.useBackupFallback` 明確開啟,預設關閉)與改名之 `opt.backupName`(規則 7、15,ws1332r) | `sgud/rule/rulebook_fssafe.md` | R-FS-SAFE-01 | 約 45 |
| 檔案系統(含 `fsWriteTextAtomic`、`fsWriteBufferAtomic` 原子寫檔;774b 起建於 `_fsSafe`、連結目標拒收、無退回覆寫;`fsEvem.clear()` 只刪本實例寫入之事件檔,ws802;原子寫檔之 `opt.createParent`,ws917a) | `sgud/rule/rulebook_fs.md` | R-FS-RESULT-01、R-FS-REJECT-01、R-FS-EVEM-NAME-01、R-FS-EVEM-CLEAR-01、R-FS-ATOMIC-01、R-FS-ATOMIC-02 | 約 42 |
| 資料夾差異同步與複製之路徑與連結處理: 反斜線只在其為分隔字元之平台換成 `/`,刪除與寫入之目標須嚴格位於目標資料夾內且不經過目標內之連結,來源含連結即拒收(排程第 719、722 項,2026-11-29 ws719、ws719b、ws722、ws722b、ws722c);複製函數同理、來源與目標重疊拒收、與來源為同一檔者不覆寫不刪除(含單一檔複製與合併)、覆寫硬連結檔先移除再寫;寫入類 Core 之上層資料夾依平台推導與 `getClearPathName` 系之 UNC、尾端分隔(第 721 項);同一檔判定之對外函數 `fsIsSameFile`(Core)與內部共用之單一實作(排程第 917 項,ws917a) | `sgud/rule/rulebook_fssync.md` | R-FS-SYNC-PATH-01、R-FS-SYNC-LINK-01、R-FS-COPY-LINK-01、R-FS-OVERLAP-01、R-FS-SAMEFILE-01、R-FS-HARDLINK-01、R-FS-PARENT-01 | 約 24 |
| fs 判定函數之項目種類(存在＝有項目不跟進連結、檔案＝一般檔案本身、資料夾＝實體資料夾本身、Windows 具名管道不取狀態)、lstat 為資料夾而實際位於他處者視同連結(第二道)、任務紀錄檔之讀寫失敗回報與無原型鍵表、共用之單一名稱判定 `isFileName`、基準夾判定 `isPathInside`、結果物件轉拋錯 `chkFsResult`、單一路徑寫入之硬連結與暫存檔(排程第 725、728、731 項,2026-11-29 ws725;收尾輪 ws725b 補 `fsTask`、`fsEvem` 之讀寫回報與 `fsWriteText`、`fsMergeFiles`、原子寫入退回覆寫之硬連結目標);判定函數之 lstat 錯誤一律為否、`opt.followLink`／`opt.minSize`、`fsCreateFolder` 之 `opt.followLink`、`isPathInside` 收 `\\?\` 與 `opt.real`(排程第 917 項,ws917a) ;列舉家族之根資料夾重驗失敗即失敗、子資料夾消失略過、`fsSyncFolderCore` 列舉失敗不刪(排程第 982 項,ws920a) | `sgud/rule/rulebook_fsentry.md` | R-FS-ENTRY-01、R-FS-ROOT-RECHECK-01、R-FS-REALDIR-01、R-FS-RECORD-01、R-FS-NAME-01、R-FS-INSIDE-01、R-FS-PATHOVERLAP-01、R-FS-RESULT-THROW-01(另擴充 R-FS-HARDLINK-01 之單一路徑寫入) | 約 30 |
| 結果物件型 fs 函數之診斷出口(淨化原生錯誤之同一處經 `opt.funLog`／`opt.logDetail` 交出原錯誤、預設靜默、回傳值逐字不變;批 1 之 27 站已套、批 2 之 16 站已套〔ws1043c,2026-12-10〕)、建立資料夾之回傳須被處理與內部之 `createFolderRaw`(排程第 1043 項批 1,ws1043b,2026-12-09) | `sgud/rule/rulebook_fsdiag.md` | R-FS-DIAG-01、R-FS-MKDIR-CHK-01 | 約 13 |
| 輸出檔路徑之事前檢查 `fsChkFileTarget`／`fsChkFileTargetCore`(回傳固定訊息、只依當下狀態、判不出不放行;2026-12-16 ws1272、ws1273) | `sgud/rule/rulebook_fstarget.md` | R-FS-TARGET-01 | 約 5 |
| 顯式時區時鐘 `genClockTZ` | `sgud/rule/rulebook_clock.md` | R-CLOCK-01 | 約 6 |
| 結果走 JSON 檔之 CLI 執行 `execCliJsonFile` 與失敗摘要 `execCliFailDetail` | `sgud/rule/rulebook_execfile.md` | R-EXEC-JSONFILE-01 | 約 7 |
| 帶期望雜湊之下載 | `sgud/rule/rulebook_dl.md` | R-DL-VERIFY-01 | 23.2 |
| 外部執行檔取得(規則 22: `fsEnsureBinsBudget` 之 `opt.concurrent` 並行最壞預算,2026-11-25 t642;規則 23: 錯誤物件之 `rejectText`,2026-12-07 ws917a) | `sgud/rule/rulebook_bin.md` | R-BIN-ENSURE-01 | 約 51 |
| 執行外部程序與編碼(含 `execProcessKillPid` 於 Windows 不開視窗) | `sgud/rule/rulebook_exec.md` | R-EXEC-FAIL-01、R-CODEC-ERR-01、R-EXEC-WINHIDE-01 | 約 41 |
| 外部程序函數之三項(排程第 1186、1176、1161 項,ws1215a,2026-12-15,中段輪未發布): Windows 內建程式以 `<SystemRoot>\System32\…` 絕對路徑啟動(`taskkill`、COMSPEC 退路之 `cmd.exe`;`SystemRoot` 有效性收嚴;裸名啟動站點全集與處置)、`execCli` 失敗結果之 `failReason`／`errorCode` 與 `opt.failOnTruncated`、外部程序 13 函數之 opt 只讀自有屬性(V4) | `sgud/rule/rulebook_execopt.md` | R-EXEC-ABSPATH-01、R-EXEC-REASON-01、R-EXEC-OWNOPT-01 | 約 19 |
| `execCli` 之重試接縫(`opt.stopRetryIf`、`opt.beforeRetry`)、`execProcessKillPid` 於 Linux/macOS 自行列舉程序樹(不經 tree-kill)(2026-12-03 ws835,排程第 487 項) | `sgud/rule/rulebook_execseam.md` | R-EXEC-RETRY-SEAM-01、R-EXEC-KILLTREE-01 | 約 9 |
| `opt.debug` 於業務鍵全部讀完後才至多讀一次(`optVal.defer()`,全庫 46 檔;2026-12-03 ws835,排程第 437 項①) | `sgud/rule/rulebook_optval_defer.md` | R-OPT-VAL-DEFER-01 | 約 7 |
| catch 不轉出原生錯誤文字(38 站＋`j2o` 改固定詞彙 `can not convert <種類>`、細節只經診斷出口)、5 函數(`arrMax`、`arrMin`、`arrGroupByMaxmin`、`arrLookupByMaxmin`、`treeObj`)之 opt 讀取不拋錯 | `sgud/rule/rulebook_catch_text.md` | R-CATCH-TEXT-01 | 約 9 |
| 錯誤值轉可傳輸物件 `cvErr(err)`(任意值 → 全新一般物件 `{ err, name?, code? }`;先遮罩再取值、輸出再遮罩、函數不輸出原始碼、永不拋錯;命名依據: `型2型` 用於資料型態互轉、`cv` 開頭用於轉換用途;2026-12-22 ws1443,取代四個 w-comor 套件之 `packErr`) | `sgud/rule/rulebook_cverr.md` | R-CV-ERR-01 | 約 7 |
| XSS 偵測與清洗 | `sgud/rule/rulebook_xss.md` | R-XSS-01、R-XSS-WALK-01 | 19.7 |
| 物件迭代與鍵表 | `sgud/rule/rulebook_obj.md` | R-KEYMAP-01、R-OBJ-ITER-01 | 24.1 |
| 事件派發: `evem` 只回裸 eventemitter3、計時器／串流／監視器回呼內之派發經 `evEmit`／`evEmitDelay`(使用者原則 2026-09-13;2026-11-22 自自動記憶提取) | `sgud/rule/rulebook_evem.md` | R-EVEM-RAW-01(2026-11-27 wsr2: 規則 2 明文涵蓋 Promise 鏈與 microtask 回呼、21 站逐站處置已落實;2026-12-09: `evEmit` 逐一呼叫監聽器、`opt.funError`、回覆型須給 `funSettle`、行為表 14 列;同日 ft1209: 回覆型二邊界、`fsTask` 無 `change` 監聽器不上鎖) | 約 14 |
| 資料與型別判定、字串編碼、環境判斷(2026-11-27 wsr1 依類型拆檔,原約 35.6KB: R-EXCEL-READ-01 移至 `rulebook_excel.md`、R-FILETYPE-01 移至 `rulebook_filetype.md`) | `sgud/rule/rulebook_data.md` | R-UTF8-01、R-STR-BYTES-01、R-ENV-01、R-WRAPPER-01(ws492i 起: 判斷函數只收原始值、轉型函數照舊拆包)、R-NUM-INPUT-01(數值輸入支援字串型數字、isnum 照字面、排序非數字放最末;使用者 2026-09-27)、R-JUDGE-SOURCE-01(布林與函數之判斷單一出處 isbol／isfun;使用者 2026-09-22;後二者 2026-11-22 自自動記憶提取;2026-11-27 wsr1 補 AST 守門測試) | 約 16 |
| 讀取 Excel 之值(提取原值轉字串、`keepEmptyHeader`) | `sgud/rule/rulebook_excel.md` | R-EXCEL-READ-01 | 約 7 |
| `getFileType` 副檔名對照表 | `sgud/rule/rulebook_filetype.md` | R-FILETYPE-01 | 約 14 |
| w-orm 系列條件(find)之形狀檢核 | `sgud/rule/rulebook_orm-find.md` | R-FIND-01 | 38.5 |
| w-orm 系列字串良構 | `sgud/rule/rulebook_orm-str.md` | R-ORMSTR-01 | 36.9 |
| SQL 族後端共用之方言中立條件 IR | `sgud/rule/rulebook_orm-lower.md` | R-LOWER-01 | 18.7 |
| 診斷輸出與遮罩(含規則 14 通報站點經 getDiag、規則 15 形狀摘要 getDiagShape、規則 16～20〔2026-11-24 twsm1: maskDiagCtrl、maskDiagToken、pickDiagOpt、warn 與行內摘要、函數內自行 console 之 AST 盤點;twsm1b: label 與 lowerFind 路徑之控制字元單一規則、常駐路徑 5 函數經 getDiag、除錯殘留〕;規則 21 已知秘密內建 JSON 跳脫形、規則 22 NODE 代碼以內建 undici 核對〔2026-11-27 wsr1,第 650、621 項〕;**2026-11-27 wsr2 依規則類型拆為三檔**: 本檔留依據、單一擁有者與規則 1~12;規則 13~22 與盤點指令、站點全集、刻意與已知限制、實作輪自行決定、X65 見下列 `rulebook_diag_ext.md`;測試與變更紀錄見 `rulebook_diag_log.md`;三檔同為 R-DIAG-01,節號與標題不變) | `sgud/rule/rulebook_diag.md` | R-DIAG-01(規則 1~12) | 22.9 |
| 診斷輸出與遮罩(續): R-DIAG-01 規則 13~23(通報站點經 getDiag、形狀摘要、控制字元、權杖遮罩、pickDiagOpt、warn 與行內摘要、console 盤點、JSON 跳脫形、NODE 代碼集合限以 Node 或 undici 實證、兩層 JSON 跳脫形與成本上限)、盤點指令與站點全集、刻意與已知限制、實作輪自行決定、X65 之輸出差異 | `sgud/rule/rulebook_diag_ext.md` | R-DIAG-01(規則 13~29;2026-12-15 ws1215b 增規則 25 網址遮罩 `maskDiagHttpUrl`、規則 26 `maskDiagText` 之 `maxInput`／`oneline`／`maxLen`、規則 27 `getDiagBriefErr` 之 `format: 'error'`;2026-12-16 ws1271 增規則 28 帳密段原字面與 `opt.queryValues`、規則 29 共用之連線資源) | 約 50 |
| 診斷輸出與遮罩(續): R-DIAG-01 之測試與變更紀錄 | `sgud/rule/rulebook_diag_log.md` | R-DIAG-01(測試、變更紀錄) | 9.2 |
| 串流遮罩器 `genDiagStreamMasker`(逐列、長列分段不切開命中、與切塊無關;兩份使用端實作之對照與改用要點;2026-11-24 twsm1 新增) | `sgud/rule/rulebook_diag_stream.md` | R-DIAG-02 | 6.6 |
| 查詢埠之監聽者 | `sgud/rule/rulebook_port.md` | R-PORT-PIDS-01 | 16.0 |
| 字串取代之取代值須字面化: `replace`／`replaceAll` 站點全集(`$&`、`$'`、`` $` ``、`$$` 不得被展開;2026-11-12 ws427 wsrep 新增) | `sgud/rule/rulebook_replace.md` | R-REPLACE-LITERAL-01 | 約 8 |
| fs 路徑參數無效(非字串、空字串、含 NUL)之處置: 依失敗通道回報、不帶值、與不存在分開(第 216 項①);路徑之實際位置 `fsRealPath`(含尚未存在者、懸空連結依目標續解,排程第 920 項 b 輪 ws920b,2026-12-08) | `sgud/rule/rulebook_fspath.md` | R-FS-INVALID-PATH-01、R-FS-REALPATH-01 | 約 13 |
| fs 系 Core 缺注入相依(fs、path、crypto、Readable、pipeline)依家族通道 fail-closed、對外函數注入鍵 undefined 取內建;`levelLimit` 之 `null` 取預設 1(已由 R-LEVEL-LIMIT-02 取代);fs 列舉家族第 2 參數改為 opt、未給 `opt.levelLimit` 即窮舉、遷移期非物件報錯(第 667 項,2026-11-26);路徑型 opt 鍵非預期取預設;N-A 之 fs 函數入口檢測(第 492 項第 2 批 ws492c,2026-11-17) | `sgud/rule/rulebook_fsdeps.md` | R-FS-DEPS-01、R-LEVEL-LIMIT-01、R-LEVEL-LIMIT-02、R-FS-OPT-PATH-01、R-FS-ENTRY-CHECK-01 | 約 12 |
| `fsWatchFolder` 被監看資料夾本身消失之 `unlinkDir` 一次消失只派發一次(第 238 項) | `sgud/rule/rulebook_watch.md` | R-WATCH-ROOT-ONCE-01 | 約 4 |
| 外部依賴跨主版號升級: chokidar 6、he 2 之使用處全集、新舊差分、`close()` 後不沿用、UMD 打包驗證(2026-11-09 ws01);次版號升級: snapdom、diff2html、hucre 之一次一個、前後輸出對拍含負對照、鎖檔證據、冷卻期不繞過(2026-12-15 ws1215d);chokidar 6.0.1 修訂版只升鎖檔(2026-12-18 ws1332r) | `sgud/rule/rulebook_deps.md` | R-DEP-MAJOR-01、R-DEP-MINOR-01 | 約 25 |
| UMD 版 external(ua-parser-js、xss)晚載入須可用(第 258 項);供低層級套件之 `toolfp`、`toolparfor` 打包產物與其引用站點(第 1024 項,2026-12-09) | `sgud/rule/rulebook_umd.md` | R-UMD-EXTERNAL-01、R-BUNDLE-LOWER-01 | 約 8 |
| 測試檔結構: 測試檔互不 import、工具檔頂層不註冊 describe(第 254 項);真瀏覽器行為測試之基建: playwright-core(devDependencies)、`test/tools/browserKit.mjs`、不依賴 `./dist`、不比標準圖(第 642 項,2026-11-25 t642);效能類測試不以牆鐘門檻,改兩規模之行程 CPU 時間比(`test/tools/workScale.mjs`)或決定性計數(第 167 項,2026-12-03 ws836) | `sgud/rule/rulebook_test.md` | R-TEST-STRUCT-01、R-TEST-BROWSER-01、R-TEST-PERF-01 | 約 14 |
| 判斷函數不拋錯(惡意值集、`_tagOf`、`isfun` 不拋錯而移除 `_isFunSafe`)、C1／C2 之定義(`cbol` 依 B2、`isDate` 收嚴、`cint` JSDoc;第 492 項第 8 批 ws492i,2026-11-19);轉型與驗證函數對惡意值不拋錯(`cstr`／`cint`／`isUserPw`,第 551 項)、判型改語言原生或內部槽(`isnull`／`isundefined`／`isbigint`／`isab`／`isu8arr`／`isu16arr`,第 552 項;第 492 項第 10 批 ws492k,2026-11-26);包裝物件之處理見 `rulebook_data.md` R-WRAPPER-01(同批改寫);**第 663 項批 11(2026-11-27 wsr2)**: R-C1-HOSTILE-01 規則 3~6(62 個轉型／編碼／字串／時間字串轉換類函數與 fs 列舉同步 6 函數對惡意值之 opt 不拋錯、9 站 state 訊息改固定詞彙、AST 守門)、新增 R-OPT-READER-01(公開之 opt 讀取函數 `getOptReader` 之收錄評估與規則;有限數字判斷不收錄);**第 836 項(2026-12-03 ws836)**: R-JUDGE-NATIVE-01 規則 4(`isfun` 改 `typeof`、`isblob`／`isfile` 改內建存取器)、規則 3(`isarr`／`isobj`／`ispm`／`isErr` 維持並於 JSDoc 註明) | `sgud/rule/rulebook_judge_nothrow.md` | R-JUDGE-NOTHROW-01、R-C1C2-DEF-01、R-C1-HOSTILE-01、R-JUDGE-NATIVE-01、R-OPT-READER-01、R-PLAIN-OBJ-01、R-CHKPATH-01(2026-11-30 a774: `getOptReader` 擴充、`isPlainObj`、`chkPath`;2026-12-07 ws917a: `chkPath` 之 `opt.file`) | 約 47 |
| 判斷類專用函數 `isenum`／`iseint`、`preciseNum` 精度,及既有函數改用第一批 | `sgud/rule/rulebook_judge.md` | R-ENUM-01、R-PRECISE-01、R-ENUM-CALLERS-01 | 約 24 |
| 判斷類專用函數之改用站點全集(排程第 221 項輸入;217 站點、符合 191)——主檔只留〈共通說明〉(風險代號)與本類之索引(2026-11-02 ws272c 拆為下列 5 檔,原約 81.2KB) | `sgud/rule/rulebook_judge_sites.md` | 標題、〈共通說明〉、索引 | 約 6.2 |
| 同上——§1~§5(計時毫秒、埠號、索引、個數、位元) | `sgud/rule/rulebook_judge_sites_inv_a.md` | R-ENUM-01 之站點全集(§1~§5) | 21.8 |
| 同上——§6 一般數值運算、§7 不符合、耦合與缺陷 | `sgud/rule/rulebook_judge_sites_inv_b.md` | R-ENUM-01 之站點全集(§6、§7、耦合摘要) | 18.4 |
| 同上——處置結果:第 221 項第一批、第二批第一級發布 A、已知缺陷先修(ws270,7 個函數) | `sgud/rule/rulebook_judge_sites_r1.md` | R-ENUM-CALLERS-01 之已套／未套、R-OPT-VAL-01 之已套／未套(發布 A)、ws270 處置結果 | 16.8 |
| 同上——處置結果:第 221 項第 2 輪 ws272a(計時與流程類 19 個函數)、ws272b(字串、陣列、數值、編碼類 19 個函數＋3 項缺陷) | `sgud/rule/rulebook_judge_sites_r2.md` | ws272a、ws272b 處置結果 | 22.2 |
| 同上——處置結果:第 221 項第 2 輪 ws272c(`_optNum` 退役、DOM 類、`fsTask`、ws272b 回報後續 6 項)、第 3 輪 ws271(`interp1`、`arrGroupByMaxmin`、`arrLookupByMaxmin`、`strTruncate`、`domFadeIn`);第 221 項 §11 第 6 項 ws286a(DOM 4 個函數與 3 個呼叫端)、ws286b(`getTimeRange`、`rep`、`replaceObj`、`replacePlus`、`sepInt`、`cfilesize`);此檔已逾 30KB,其後新增節另開 `rulebook_judge_sites_r2d.md` | `sgud/rule/rulebook_judge_sites_r2c.md` | ws272c、ws271、ws286a、ws286b 處置結果 | 33.8 |
| 同上——處置結果:第 221 項 §11 第 6 項 ws286c(差異比對子類 `strDiff`、`strDiffToHtml`、`arrDiff`、`matDiff`、`ltdtDiff` 與內部呼叫鏈逐站確認)、ws286d(空資料不是失敗:`arrAdd`／`arrMulti`／`arrAccum` 空進空出、`arrProduct` 任一邊為空即 throw、5 個轉換函數狀態模式、`getCsvStrFromData([])`;更正第 15 項「空陣列亦 throw」)、ws286e(陣列與結構子類 `arrFilterByENum`、`arrReverse`、`arrSep`、`matConcat`、`matat`、`ltdtpull` 必須參數無效即 throw、空資料照常);此檔 ws286e 後已逾 30KB,其後新增之處置結果節另開 `rulebook_judge_sites_r2e.md` | `sgud/rule/rulebook_judge_sites_r2d.md` | ws286c、ws286d、ws286e 處置結果 | 31.9 |
| 同上——處置結果:第 426 項 ws426(R-SYNC-INVALID-01,同步工具函數遇無效輸入之處置:C10 隨機範圍無效即 throw、C7 非數值結構運算之次參數無效回空值不回原值、C6 只補「失敗之辨識」文件;2026-11-12 新開);第 430 項 ws430(opt 數值改 `iseint` 14 站:`execCli` 4、`execCliJsonRpc` 1、`execCliSession` 4、`fsTreeFolderCore` 1、`isUserPw` 3、`dig` 1,逐站舊 → 新,R-OPT-VAL-01) | `sgud/rule/rulebook_judge_sites_r2e.md` | ws426、ws430 處置結果;第 492 項 ws492a(對外入口之數值參數以 `isenum` 判定、通過即 `cdbl` 轉型:`domIsClientXYIn` 無效回 `false`、`domGetBoudRectRefSelf`、`interp1` 之 stairs `xMin`／`xMax`,R-ENTRY-CONVERT-01,2026-11-16);第 492 項 ws492b(已裁定未落實:`objSortByKeys`、`treeToFilepath`、`arr2dt`,`pseudoRandomIntsNdpRange` 值域,JSDoc 文字修正,R-ENTRY-THROW-01、R-RANGE-VALUE-01,2026-11-16) | 約 33 |
| 開分頁類函數(`browserView` 系、`openLink`)與彈窗訊息 `domAlert`: 無效即同步拋錯且先於副作用、開不成即拋錯、Blob 網址延遲 60 秒釋放、協定與類型不設白名單而以文件載明責任;`domAlert` 之 D1～D7(2026-11-12 ws430 新增);`domConvertToPic`: 複本補回 canvas 位圖與單選 select 之選取、等複本 img 完成再截圖、成敗皆移除放入之節點(2026-11-25 t642 新增);`domDragPreview` 之拷貝同補 canvas 與 select、複本補正之單一出處 `_domCloneFix`(2026-11-27 wsr1,第 647 項) | `sgud/rule/rulebook_browser.md` | R-BROWSER-OPEN-01、R-DOMALERT-01、R-DOMPIC-01 | 約 18 |
| opt 類數值參數非預期之輸入改用預設(含超出範圍)、`opt.debug` 警告、廣義數字陣列之 `opt.base`、`preciseNum` 整數路徑、`arrFilterByENum`(第 221 項第二批第一級發布 A;ws270、ws272a、ws272b 起納入含 `Infinity` 邊界或有下游站點之函數) | `sgud/rule/rulebook_optval.md` | R-OPT-VAL-01 | 約 21 |
| 破壞性變更紀錄——主檔只留標題、說明與依項號之索引(2026-11-02 ws272c 拆為下列 4 檔,原約 49.4KB;ws286b 起第 57 項後另開第 5 檔) | `sgud/rule/rulebook_breaking.md` | 破壞性變更紀錄(索引) | 約 1.1 |
| 破壞性變更紀錄(第 1～38 項) | `sgud/rule/rulebook_breaking_20261021.md` | 破壞性變更紀錄 | 28.2 |
| 破壞性變更紀錄(第 39～44 項) | `sgud/rule/rulebook_breaking_39to44.md` | 破壞性變更紀錄 | 12.2 |
| 破壞性變更紀錄(第 45～51 項) | `sgud/rule/rulebook_breaking_45to51.md` | 破壞性變更紀錄 | 23.4 |
| 破壞性變更紀錄(第 52～56 項;第 52 項為 ws270、第 53 項為 ws272a、第 54 項為 ws272b、第 55 項為 ws272c、第 56 項為 ws271) | `sgud/rule/rulebook_breaking_52on.md` | 破壞性變更紀錄 | 23.9 |
| 破壞性變更紀錄(第 57～64 項;第 57 項為 ws286a、第 58 項為 ws286b、第 59 項為 ws286c、第 60 項為 ws286d、第 61 項為 ws286e、第 62 項為 ws290、第 63 項為 ws426、第 64 項為 ws427;第 64 項後封存) | `sgud/rule/rulebook_breaking_57on.md` | 破壞性變更紀錄 | 約 26 |
| 破壞性變更紀錄(第 65 項起;第 65 項為 ws430、第 66 項為 ws430b、第 67 項為 ws430c、第 68 項為 ws492a、第 69 項為 ws492b;其後之 `_71on`、`_74on`、`_77on` 各檔見 `rulebook_breaking.md` 之索引) | `sgud/rule/rulebook_breaking_65on.md` | 破壞性變更紀錄 | 約 15 |
| 破壞性變更紀錄(第 102 項起;第 102 項為 ws835、第 103 項為 ws835 之追補〔排程第 466 項〕;新增之項附於此檔,2026-12-03 起;第 96～101 項在 `rulebook_breaking_96on.md`,索引見 `rulebook_breaking.md`) | `sgud/rule/rulebook_breaking_102on.md` | 破壞性變更紀錄 | 約 9 |
| 破壞性變更紀錄(第 84 項起;第 84 項為 wsr1〔第 428、650、621②、647 項〕、第 85 項為 wsr2〔第 663 項批 11 併 A 輪需裁示 ①②⑤〕、第 86 項為 wsr3、第 87 項為 ws719、第 88 項為 ws719b、第 89 項為 ws722、第 90 項為 ws725;新增之項附於此檔,2026-11-27 起) | `sgud/rule/rulebook_breaking_84on.md` | 破壞性變更紀錄 | 約 25 |
| 結構函數之元素層級與自有鍵: 參數層回空結果、元素層依用途拋錯或佔位、鍵只看自有可列舉字串鍵、欄位名正規化、函數值視為 null、長度不符之 `opt.debug` 提示(排程第 430 項第二批 14 個函數;2026-11-14 ws430b 新增) | `sgud/rule/rulebook_elem.md` | R-ELEM-LEVEL-01 | 約 10 |
| 結構函數第三批: 列之訊息指出 row[i]、單一空元素不當空陣列、中性可設定之預設值(`opt.empty`／`opt.emptyHead`)、範圍參數;儲存格文字表示法單一擁有者 `_cellText`;差異比對之 modify 配對單一擁有者 `_diffPair`(arrDiff 逐格比對);帶時區時刻依其時區驗證(排程第 430 項第三批 14 個函數;2026-11-15 ws430c 新增) | `sgud/rule/rulebook_elem_b3.md` | R-ELEM-LEVEL-02、R-CELL-TEXT-01、R-DIFF-PAIR-01、R-TZ-WALL-01、R-DAY-CALC-01(日曆日加減與月末日,第 846 項 ws846,2026-12-03) | 約 25 |
| 時間函數: 帶時區之偏移只收 'Z'／'±HH:mm'、IANA 與本機時區之換算單一擁有者 `_tz`、星期、曆日差、時間差、時分秒加減、判斷函數與 now2str 系不需 dayjs(排程第 864 項〔第 849、852 項〕;2026-12-04 ws864 新增) | `sgud/rule/rulebook_time.md` | R-TZ-OFFSET-01、R-TZ-ZONE-01、R-TIME-CALC-01、R-TIME-NODAYJS-01 | 約 9 |
| 結構運算與參數定義(排程第 492 項第 7 批 ws492h,2026-11-19): C7 第 1 參數型別不對回輸出型別之空結果、單一空元素視為一個元素(18 函數)、`arrSep` 只收設定物件、範圍型 opt 超出範圍改預設與帶預設值之位置參數視同 opt(N-B 19 列處置表)、W-06 簽名／JSDoc／行為一致 | `sgud/rule/rulebook_struct7.md` | R-STRUCT-ARG1-01、R-ELEM-LEVEL-03、R-ARRSEP-OBJ-01、R-OPT-RANGE-01 | 約 12 |
| 選填回呼之呼叫錯誤承接: 觀察／串流／政策／消費／述詞／資料各類回呼之處置、站點全集(排程第 843、845 項;2026-12-04 ws867 新增) | `sgud/rule/rulebook_callback.md` | R-CALLBACK-01 | 約 7 |
| 陣列 Proxy 之 `length`: 收陣列而照 `length` 走訪之非同步流程先確認可信(排程第 845 項②、第 867 項;2026-12-04 ws867b 新增) | `sgud/rule/rulebook_arraylength.md` | R-ARRAY-LENGTH-01 | 約 3 |
| 重試與退避 `pmRetry`、程序存活 `isPidAlive`、程序清單 `execProcessList`／`execProcessListSync`、注入環境變數物件之鍵名大小寫(排程第 907、903 項;2026-12-04 ws907 新增) | `sgud/rule/rulebook_proc.md` | R-PM-RETRY-01、R-PROC-ALIVE-01、R-PROC-LIST-01、R-ENV-CASE-01 | 約 6 |
| 偽隨機數: `pseudoRandom` 為 MT19937(公開參考值與獨立實作驗;缺 `MATRIX_A` 時約第 12,050 個起週期 7,264)、`pseudoRandom*`／`random*` 之亂數單一出處、逐值產生器 `pseudoRandom(seed, true)`、種子只收 `'start1'`／有限數字／字串(排程第 885 項,Gitea #287、#294;2026-12-04 ws885、ws885b);亂數族之 `n` 為個數、0 回 `[]` 且不取亂數(排程第 1369 項,2026-12-19 ws1369b) | `sgud/rule/rulebook_random.md` | R-PRNG-01、R-RAND-COUNT-01 | 約 8 |
| 依使用端收斂需求以 opt 擴充既有函數(17 組: 站點全集、嚴格鍵與一般鍵之分、重疊例外與標籤遮罩之指引;2026-12-04 ws895,排程第 895 項) | `sgud/rule/rulebook_optext.md` | R-OPT-EXT-01 | 約 4 |
| 同一功能之同步與非同步模式以 `opt.useSync` 統一(原即同步之 `fsReadTextCore`、`fsReadJsonCore`、`fsCopyFile(Core)`、`fsCopyFolder(Core)` 預設 `true`;其餘預設 `false`: `delay`、`fsGetFileHash`／`Core`、`execProcessList`、`execProcessPortPids`、`execProcessKillPid`;單一實作、失敗訊息兩模式相同、舊 `*Sync` 名稱保留為薄包裝並於下一版移除;排程第 1430 項,2026-12-21 ws1430) | `sgud/rule/rulebook_syncasync.md` | R-SYNC-ASYNC-01 | 約 14 |
| fs 系 Core 於瀏覽器使用(不依賴 Node 內建模組、`process`、`Buffer`、同步等待;無 `createReadStream` 時以 `openAsBlob` 計算雜湊)、Blob 與 File 之雜湊須讀得完整內容、選入檔案之唯讀 `{ fs, path }` `genFspObj`(2026-12-23 ws1526,Gitea #402、#403) | `sgud/rule/rulebook_fsbrowser.md` | R-FS-BROWSER-01、R-BLOB-READ-01、R-FSP-OBJ-01 | 約 7 |

## R-SCOPE-01 收錄判準:函數須符合其一才收進 wsemi(使用者 2026-11-01)

- **規則**:新增函數(或擴充既有函數之語意)須符合其一:①兩個以上自有套件實際共用(附使用端 `file:line` 全集);②基於本套件既有函數或家族之延伸(附延伸自何者,例:`fsWriteText` 加原子寫入、`execCli` 家族加結果走檔案之變體);③與領域無關之常見處理函數,且本套件無等價者(附 `Grep src/` 之查核).
- **不收**:單一套件專用者;帶領域語意者(AI、管線、抓取、資料庫、通知通道,歸 w-dispatch-ai、w-data-pipeline、w-fetch-web、w-orm-* 等);行程層政策與設定載入慣例(屬應用層);與既有函數重複者(改用既有).
- **處置**:收件(含主控轉交之建議)先判本條;不符者回覆理由與建議落點,不實作.已收而事後僅剩單一使用端者不主動移出,但不再擴充其語意.
- **why**:使用者:「否則就會變成一堆下游自有套件把函數往wsemi塞, 這樣wsemi就會變大雜燴」.跨套件全文見主控 dspec 之〈wsemi 收錄原則〉.
- **已收清單**(依本條判定後收錄者,附依據;新增時附於此):
  - 2026-12-23 ws1526(Gitea #402、#403,使用者與主控裁定): **收** `fsReadJsonCore`、`fsWriteJsonCore`(判準 2: `fsReadJson`、`fsWriteJson` 之可注入版本,同 `fsReadTextCore`／`fsWriteTextCore` 之例)、`genFspObj`(判準 2: 延伸 `fs*Core` 之注入介面與 `domDropFiles` 之回傳)→ `rulebook_fsbrowser.md`.
  - 2026-12-22 ws1443(排程第 1443 項,主控裁定、使用者 2026-12-22 定名稱與用途): ①**收** `cvErr`(判準 1: w-comor-hapi、w-comor-mqtt、w-comor-socketio、w-comor-websocket 四套件各自之 `packErr`〔`src/WComor*Server.mjs`〕;判準 2: 組合既有 `isErr`、`getErrorMessage`、`maskDiagErr`,不另寫序列化)→ `rulebook_cverr.md` R-CV-ERR-01;②**收** `getOptReader` 之 `ropt.removed`(判準 1: w-scan-dep `src/scanOpt.mjs`、w-scan-stress `src/WScanStress.mjs`、w-data-html-minify `src/WDataHtmlMinify.mjs`、w-package-tools-e2e `src/assertBaselineMatch.mjs` 各自寫一份「已移除之鍵,給了即拒」;判準 2: 延伸 `getOptReader`)→ `rulebook_judge_nothrow.md` R-OPT-READER-01 規則 20.
  - 2026-12-09 ft1209c(排程第 1038 項 C1,主控裁定): **收** `isArrOrTypedArr`(判準 1: 四個使用端各自手寫之判定式逐字相同——`Array.isArray` 或非 `DataView` 之 view;判準 2: 延伸 `isarr` 家族)→ `rulebook_judge_nothrow.md` R-JUDGE-NATIVE-01.
  - 2026-11-27 wsr2(排程第 663 項,主控派工「評估公開 opt 讀取函數」「評估原始 number 且有限之判斷函數」): ①**收** `getOptReader(tag, opt)`(判準 1: w-gis `geojsonToMultiPolygon.mjs:29`、w-ftp `downloadViaTemp.mjs:57`、w-dwdata-ftp `_optReader.mjs:54` 三套件語意相同;判準 2: 延伸 `_optVal` 之警告出口至任意種類;判準 3: 內部 203 處手寫)→ `rulebook_judge_nothrow.md` R-OPT-READER-01;②**不收** 「原始 number 且有限」之判斷函數(語言原生 `Number.isFinite(v)` 即此語意,單一使用端 w-gis `isCoord`,非既有函數之延伸).
  - 2026-11-01 wsemi41(Gitea #41,使用端自執行殼抽提,主控裁定): ①`genClockTZ`(顯式時區時鐘;②延伸 `now2str` 家族＋①w-dispatch-ai 要求注入之 `stamp`／`getDate`、w-data-pipeline #39 `createLogger`;`createTime` 之預設時區 `'Asia/Taipei'` **不收**,屬專案群慣例)→ `rulebook_clock.md` R-CLOCK-01.②`execCliJsonFile`(結果走 JSON 檔之 CLI 執行;②`execCli` 家族之變體＋①w-knowledge-capture、使用端;逐行切分器 `_makeLineEmitter` 為**內部模組不匯出**,單一使用端)→ `rulebook_execfile.md` R-EXEC-JSONFILE-01.③`fsWriteTextAtomic`／`fsWriteTextAtomicCore`(原子寫檔;②延伸 `fsWriteText`＋①5 個使用端;**採信封式**,`fsWriteText` 不改)→ `rulebook_fs.md` R-FS-ATOMIC-01.④`execCliFailDetail`(`execCli` 結果之失敗摘要;②＋①三個自有套件使用)→ `rulebook_execfile.md`.**不收**(同案已裁): `readJson`／`writeJson`(與 `fsReadJson`／`fsWriteJson` 重複)、`queueAge`、`firstLineClamp`(單一套件專用).

各條目全標題:

- `破壞性變更紀錄` → `rulebook_breaking.md`(索引)、`rulebook_breaking_20261021.md`(第 1～38 項)、`rulebook_breaking_39to44.md`(第 39～44 項)、`rulebook_breaking_45to51.md`(第 45～51 項)、`rulebook_breaking_52on.md`(第 52～56 項)、`rulebook_breaking_57on.md`(第 57 項起): 破壞性變更紀錄(2026-10-16,第 39 項,主控 run01 複審裁示)
- `R-BIN-ENSURE-01` → `rulebook_bin.md`: R-BIN-ENSURE-01 外部執行檔之取得一律經 `fsEnsureBins`(清單校驗、快取→鏡像→GitHub、離線)
- `R-BROWSER-OPEN-01` → `rulebook_browser.md`: R-BROWSER-OPEN-01 開分頁類函數(`browserView` 系、`openLink`):無效即同步拋錯且先於副作用、開不成即拋錯、Blob 網址延遲釋放、協定與類型不設白名單而以文件載明責任
- `R-DOMALERT-01` → `rulebook_browser.md`: R-DOMALERT-01 `domAlert` 之輸入、關閉與事件綁定(D1～D7)
- `R-CACHE-EXPIRE-01` → `rulebook_timer.md`: R-CACHE-EXPIRE-01 `cache` 過期 key 之自動移除(`removeWhenExpired`／`timeSweep`;本次 key 先判定、`getProxy` 共用判定時刻、不用計時器、`update` 不復活過期 key)
- `R-CLOCK-01` → `rulebook_clock.md`: R-CLOCK-01 需以指定時區取「現在」者一律經 `genClockTZ`:時間欄位取自 Intl、不隨系統時區、不改全域物件、無預設時區
- `R-CODEC-ERR-01` → `rulebook_exec.md`: R-CODEC-ERR-01 codec 之錯誤值轉換與失敗回報:只轉真 Error、catch 不外拋
- `R-DIAG-02` → `rulebook_diag_stream.md`: R-DIAG-02 串流文字之遮罩一律經 `genDiagStreamMasker`(逐列、與 maskDiagText 同一套規則、長列分段不切開命中、與塊之切法無關)
- `R-DIAG-01` → `rulebook_diag.md`(規則 1~12)、`rulebook_diag_ext.md`(規則 13~29、盤點、限制)、`rulebook_diag_log.md`(測試、變更紀錄): R-DIAG-01 診斷輸出與遮罩一律經 wsemi 之共用函數(單一實作、預設不輸出資料值、對外錯誤值不含憑證、永不拋錯且有界、一份共用語料)
- `R-DEP-MAJOR-01` → `rulebook_deps.md`: R-DEP-MAJOR-01 外部依賴跨主版號升級: 使用處全集、新舊差分、`close()` 後不沿用(每次新建 watcher)、he 具名匯入、UMD 打包驗證
- `R-DEP-MINOR-01` → `rulebook_deps.md`: R-DEP-MINOR-01 外部依賴次版號升級: 一次一個、前後輸出對拍(含負對照與雙跑穩定)、鎖檔 integrity 證據、冷卻期不繞過(snapdom、diff2html、hucre 已升;ua-parser-js 待冷卻期)
- `R-DL-VERIFY-01` → `rulebook_dl.md`: R-DL-VERIFY-01 下載執行檔或二進位資產一律經 `fsDownloadFileVerify` 驗證 SHA-256(與大小)
- `R-ENUM-01` → `rulebook_judge.md`(站點全集另見 `rulebook_judge_sites_inv_a.md`、`rulebook_judge_sites_inv_b.md`,索引見 `rulebook_judge_sites.md`): R-ENUM-01 計算類函數判定數字／整數參數一律經 `isenum`／`iseint`(判斷類、單一擁有者、`opt.use` 範圍表單一來源 `_numRange`、opt 無效必拋且不帶值)
- `R-ENUM-CALLERS-01` → `rulebook_judge.md`(已套／未套站點見 `rulebook_judge_sites_r1.md` 〈第 221 項第一批處置結果〉): R-ENUM-CALLERS-01 排程第 221 項第一批:24 個既有函數(三角 9、round/ceil/floor、dig 系、judge/preciseNum/estimateTicks/color、arrAdd/arrMulti/arrMax/arrMin)之數字／整數判定改經 `isenum`／`iseint`,失敗通道不變(null／''／throw),陣列計算非有效數字以預設值 0／1,arrMax/arrMin 無有效數字 throw
- `R-ENV-01` → `rulebook_data.md`: R-ENV-01 環境判斷函數(回布林)於非目標環境回 false、不拋錯
- `R-EVEM-RAW-01` → `rulebook_evem.md`: R-EVEM-RAW-01 evem 只回裸 eventemitter3(不包裝、不攔截監聽器);計時器、串流、監視器、Promise 鏈之 catch、microtask 等無人承接之回呼內對使用者可掛監聽器之事件物件派發者,一律經 `evEmit`(同堆疊 try 攔截、pm 先 settle 再通報)或 `evEmitDelay`;timer 毫秒進 setTimeout 前須在上限內
- `R-EXCEL-READ-01` → `rulebook_excel.md`(2026-11-27 自 `rulebook_data.md` 移入): R-EXCEL-READ-01 讀取Excel之值:提取原值轉字串
- `R-EXEC-FAIL-01` → `rulebook_exec.md`: R-EXEC-FAIL-01 執行外部程序之失敗回報:字串或結果物件、不含參數與環境變數之值、不崩潰
- `R-EXEC-ABSPATH-01` → `rulebook_execopt.md`: R-EXEC-ABSPATH-01 Windows 內建程式(taskkill、netstat、powershell、COMSPEC 退路之 cmd.exe)以系統資料夾之絕對路徑啟動,不以裸名;`SystemRoot` 取得與有效性之單一實作 `_execSysRoot`
- `R-EXEC-REASON-01` → `rulebook_execopt.md`: R-EXEC-REASON-01 `execCli` 失敗結果之機器可判讀欄位 `failReason`(8 個固定詞彙)與 `errorCode`、`opt.failOnTruncated`;詞彙與 `settle` 事件之 reason 共用單一出處 `_execFailReason`
- `R-EXEC-OWNOPT-01` → `rulebook_execopt.md`: R-EXEC-OWNOPT-01 外部程序 13 函數之 opt 只讀自有屬性、每鍵一次(dspec V4),經 `getOptReader`;非一般物件視為未給;V4 不符清單(`getTrace` 全庫共用)
- `R-EXEC-WINHIDE-01` → `rulebook_exec.md`: 起子行程一律 `windowsHide: true`,含經第三方庫起者(`execProcessKillPid` 於 Windows 自行 `spawn('taskkill', …)`;實測 detached 背景行程呼叫時修前閃出終端機視窗)
- `R-CV-ERR-01` → `rulebook_cverr.md`: R-CV-ERR-01 `cvErr(err)` 把 catch 或 reject 收到之任意值轉為可傳輸之全新一般物件 `{ err, name?, code? }`(先經 `maskDiagErr` 再取值且輸出再遮罩、`isErr`／`getErrorMessage` 單一來源、函數輸入與 `message`／`cause` 鏈上之函數為 `'[Function]'`、`message` 為空不帶出 `cause`、永不拋錯、前後端皆可用;命名依據與使用端對照見該檔)
- `R-CATCH-TEXT-01` → `rulebook_catch_text.md`: 轉換函數之 catch 不得把捕捉到之原生錯誤文字轉出為回傳值(V19 固定詞彙、V20 不回顯),細節只經 `diagIfAsked`;允許之例外各 1 站、以各檔數釘住;含 5 函數之 opt 讀取不拋錯
- `R-EXEC-JSONFILE-01` → `rulebook_execfile.md`: R-EXEC-JSONFILE-01 結果走 JSON 檔之 CLI 執行一律經 `execCliJsonFile`;失敗摘要經 `execCliFailDetail`:失敗以結構化物件回報、必須參數缺漏 reject、半行不黏連、相對輸出路徑與子進程一致
- `R-FILETYPE-01` → `rulebook_filetype.md`(2026-11-27 自 `rulebook_data.md` 移入): R-FILETYPE-01 getFileType 副檔名對照表: 鍵為小寫副檔名、比對不分大小寫、新增項目附於表尾、既有項目逐項不變
- `R-JUDGE-SOURCE-01` → `rulebook_data.md`: R-JUDGE-SOURCE-01 布林與函數之判斷單一出處: `src/` 內只經 `isbol`／`isfun`,除 `src/isfun.mjs` 外不得 import lodash 之 `isFunction`,`isBoolean` 無例外
- `R-NUM-INPUT-01` → `rulebook_data.md`: R-NUM-INPUT-01 數值輸入一律支援字串型數字;`isnum` 照字面(純空白為 false、前後帶空白為 true);排序函數支援非數字輸入時,無法轉數字或無法解析者放最末並維持原順序(同 Excel)
- `R-FIND-01` → `rulebook_orm-find.md`: R-FIND-01 w-orm 系列條件(find)之形狀檢核: 單一擁有者 `cvOrmFind`、白名單、fail-closed、檢查之值即使用之值
- `R-FS-ATOMIC-01` → `rulebook_fs.md`: R-FS-ATOMIC-01 需「寫到一半中止不留半份」之檔案寫入經原子寫入家族(`fsWriteTextAtomic`、`fsWriteBufferAtomic`):暫存檔以排他方式建立加 rename、占用類錯誤有上限重試、不退回就地覆寫、信封式回報、任何失敗路徑清除本次建立之暫存檔
- `R-FS-ATOMIC-02` → `rulebook_fs.md`: R-FS-ATOMIC-02 需「寫到一半中止不留半份」之二進位檔寫入經 `fsWriteBufferAtomic`:與 R-FS-ATOMIC-01 同一份實作,內容須為可讀之 Uint8Array、逐位元組寫入
- `R-FS-SAFE-01` → `rulebook_fssafe.md`: R-FS-SAFE-01 原子複製與改名: 暫存或移開後以 rename 就位、占用類有上限重試、用盡即失敗不退回就地寫入、任何失敗路徑清除暫存
- `R-FS-EVEM-NAME-01` → `rulebook_fs.md`: R-FS-EVEM-NAME-01 fsEvem 之事件名稱即事件檔案檔名: 須為單一安全檔名,寫入不得離開事件資料夾,含 `.` 之名稱原樣送達
- `R-FS-EVEM-CLEAR-01` → `rulebook_fs.md`: R-FS-EVEM-CLEAR-01 fsEvem 之 `clear()` 只刪除本實例寫入之事件檔(識別比對),事件資料夾只在由本實例建立且已空時移除(`rmdirSync`,不遞迴;2026-12-01 ws802,第 802 項④)
- `R-FS-ENTRY-01` → `rulebook_fsentry.md`: R-FS-ENTRY-01 判定函數之項目種類: `fsExists` 以 lstat 判有項目(含懸空連結),`fsIsFile` 只認一般檔案本身,`fsIsFolder` 只認實體資料夾本身;Windows 具名管道不取狀態;刪除與建立類依同一判定
- `R-FS-ENTRYKIND-01` → `rulebook_fsentry.md`: R-FS-ENTRYKIND-01 取得路徑之項目種類 `fsGetEntryKind`／`fsGetEntryKindCore`(五種種類 `'none'`／`'file'`／`'folder'`／`'link'`／`'other'`,判不出回 `{ error }` 不歸為他種,種類判定只有一份 `kindOne`,三態 `st` 僅公開版給、刪除類維持 fail-closed;第 1081 項⑧,2026-12-13)
- `R-FS-TREE-LINKKIND-01` → `rulebook_fsentry.md`: R-FS-TREE-LINKKIND-01 樹列舉(`fsTreeFolder`／`fsTreeFolderCore`)之連結列法不變(目錄連結列入不走入、懸空連結列為檔案),`opt.useLinkKind` 開啟時各項多 `linkKind`(`'none'`／`'folder'`／`'file'`／`'dangling'`;第 1330 項,2026-12-18)
- `R-FS-REALDIR-01` → `rulebook_fsentry.md`: R-FS-REALDIR-01 lstat 為資料夾而實際位於他處者(Windows 之掛載點型目錄連結)以 `realpathSync.native` 比對後視同連結: 判定函數、複製與同步之各連結站點、清空只移除其本身;上層比較去尾端分隔字元(UNC 分享根下一層)、指向同層他項者以最末段不同時列舉上層之 Dirent 判出(ws745,Safe 系同一實作)
- `R-FS-RECORD-01` → `rulebook_fsentry.md`: R-FS-RECORD-01 任務紀錄檔之讀寫失敗一律回報(固定訊息、系統錯誤碼設 code)、原子寫入、鍵表為無原型物件(`fsTaskCp`、`fsTask`;`fsEvem` 收取端之讀取失敗以 `error` 事件通報;ws725b 起)
- `R-FS-NAME-01` → `rulebook_fsentry.md`: R-FS-NAME-01 單一名稱判定 `isFileName`(基本規則、Windows 規則、選配 `win32Strict`)
- `R-FS-INSIDE-01` → `rulebook_fsentry.md`: R-FS-INSIDE-01 路徑嚴格位於基準夾內 `isPathInside`(單一擁有者 `_isPathInside`,`path` 可注入;根不同者一律為外、不於頂層匯入 Node 內建模組,ws745;取不到 `path` 拋錯 ws801、`path` 之方法拋錯時拋錯 ws802)
- `R-FS-PATHOVERLAP-01` → `rulebook_fsentry.md`: R-FS-PATHOVERLAP-01 一組路徑有無重疊 `fsIsPathOverlap`(依實際位置、與 `isPathInside` 之 `opt.real` 單一實作 `_pathRealOf`、判不出拋錯不回 `false`;第 1461 項)
- `R-FS-RESULT-THROW-01` → `rulebook_fsentry.md`: R-FS-RESULT-THROW-01 wsemi fs 結果物件之失敗轉拋錯 `chkFsResult`(固定訊息、保留系統錯誤碼、回 `success`)
- `R-FS-SYNC-LINK-01` → `rulebook_fssync.md`: R-FS-SYNC-LINK-01 資料夾同步之刪除與寫入不經過目標資料夾內之連結(逐段 `lstatSync`,目標資料夾本身除外);整份複製分支另拒收含連結之來源;皆先於任何刪除與寫入,不合即 reject 固定訊息
- `R-FS-SYNC-PATH-01` → `rulebook_fssync.md`: R-FS-SYNC-PATH-01 差異同步之反斜線只在 `path.sep` 為反斜線時換成 `/`;刪除與寫入之目標以 `path.relative`／`isAbsolute` 核對須嚴格位於目標資料夾內,先於任何刪除與寫入,不合即 reject 固定訊息
- `R-FS-TARGET-01` → `rulebook_fstarget.md`: R-FS-TARGET-01 輸出檔路徑之事前檢查 `fsChkFileTarget`／`fsChkFileTargetCore`:一個公開判定,回傳固定訊息,只依當下狀態,判不出者不放行(2026-12-16 ws1272、ws1273)
- `R-FS-REJECT-01` → `rulebook_fs.md`: R-FS-REJECT-01 fs 系回傳 Promise 者: 拒絕值一律為字串、不同步拋出、失敗不偽成功、不懸置、不殘留資源
- `R-ELEM-LEVEL-01` → `rulebook_elem.md`: R-ELEM-LEVEL-01 結構函數:參數層回空結果、元素層依用途拋錯或佔位、鍵只看自有可列舉字串鍵(`__proto__` 經 `setOwnKey`)、欄位名經 `_normKey`、函數值視為 null、長度不符之 `opt.debug` 提示(排程第 430 項第二批 14 個函數,ws430b)
- `R-ELEM-LEVEL-02` → `rulebook_elem_b3.md`: R-ELEM-LEVEL-02 結構函數第三批:列之訊息指出位置、單一空元素不當空陣列、欄位鍵經 `_normKey.field`、只讀自有可列舉同名欄位、中性可設定之預設值(`_cellText.readFill`)、函數值視為 null、長度不符之 `opt.debug`、範圍參數(排程第 430 項第三批 14 個函數,ws430c)
- `R-CELL-TEXT-01` → `rulebook_elem_b3.md`: R-CELL-TEXT-01 儲存格之文字表示法單一擁有者 `_cellText`(`ltdtkeys2mat` 與 `arrDiff` 共用;鍵排序後之 JSON `stableStringify` 與 `ltdtDiffByKey` 共用)
- `R-DIFF-PAIR-01` → `rulebook_elem_b3.md`: R-DIFF-PAIR-01 差異比對之「先刪後增配對為 modify」單一擁有者 `_diffPair`(`strDiff` 與 `arrDiff` 共用;arrDiff 以 diffArrays 逐元素、逐列再逐格)
- `R-TZ-WALL-01` → `rulebook_elem_b3.md`: R-TZ-WALL-01 帶時區之時刻依其時區之固定偏移逐欄驗證(`istimeTZ`、`istimemsTZ`;`_tz.isWallTime`),不經本機時間往返比對
- `R-TZ-OFFSET-01` → `rulebook_time.md`: R-TZ-OFFSET-01 帶時區之時間字串只收有效之 UTC 偏移('Z' 或 '±HH:mm',HH 00～23、mm 00～59;第 864 項)
- `R-TZ-ZONE-01` → `rulebook_time.md`: R-TZ-ZONE-01 時刻與時區之換算單一擁有者 `_tz`(Intl 或本機牆鐘之差取偏移、年 0000～9999、含秒之偏移: 不含偏移之輸出取真實牆鐘、ISO 字串取整分偏移;`time2msTZ` 同 Temporal 之 disambiguation)
- `R-TIME-CALC-01` → `rulebook_time.md`: R-TIME-CALC-01 星期、曆日差、時間差、時分秒加減與固定偏移換算不經本機時間
- `R-TIME-NODAYJS-01` → `rulebook_time.md`: R-TIME-NODAYJS-01 判斷函數與 now2str 系不需 dayjs;`timemsTZ2past`／`expire` 於 t 驗證後自呼叫 `assertDayjs`
- `R-DAY-CALC-01` → `rulebook_elem_b3.md`: R-DAY-CALC-01 日曆日之加減與月末日(`addDay`、`addYear`〔2/29 落在非閏年取 2/28〕、`getMonthLastDay`)經 `_tz.utcDay` 以 UTC 日曆運算,不經本機時間、不經 dayjs(dayjs 之時區與年 0～99 對映缺陷),年 0000～9999、無效回 `''`;`getTimeBetween` 起訖相同回 `[tstart]`(頭尾皆含)
- `R-ENTRY-CONVERT-01` → `rulebook_judge_sites_r2e.md`(〈第 492 項 ws492a 處置結果〉): R-ENTRY-CONVERT-01 對外入口之數值參數(必須參數或 opt 鍵)以 `isenum`(整數 `iseint`)判定,通過即 `cdbl`(`cint`)轉型後使用、取值只讀一次;內部已必為數值者(瀏覽器事件屬性、已轉型之值、依型別分流)可用 lodash／原生判斷不改;回布林者無效回 `false`,opt 無效視為未給,訊息不帶值(使用者 2026-11-16;`domIsClientXYIn`、`domGetBoudRectRefSelf`、`interp1` stairs 之 `xMin`／`xMax`)
- `R-ENTRY-THROW-01` → `rulebook_judge_sites_r2e.md`(〈第 492 項 ws492b 處置結果〉): R-ENTRY-THROW-01 必須參數為陣列或物件者無效即同步拋 `invalid <名稱>: must be <種類>`(不帶值,元素帶索引),空陣列／空物件合法;真陣列以 `Array.isArray` 判定(R-OBJ-ITER-01 規則 2);opt 非一般物件視為未給、布林鍵只有 `true` 生效;鍵只看自有可列舉字串鍵(使用者 2026-11-03「都A」;`objSortByKeys`、`treeToFilepath`)
- `R-RANGE-VALUE-01` → `rulebook_judge_sites_r2e.md`(〈第 492 項 ws492b 處置結果〉): R-RANGE-VALUE-01 回傳「範圍內之值」之函數,值域須為 `[vstart, vend]`;`pseudoRandomIntsNdpRange` 排序用之值不含 `vstart`,取 `n` 個後加 `vstart`(`vstart=0` 時與修前逐位相同)
- `R-FS-DEPS-01` → `rulebook_fsdeps.md`: R-FS-DEPS-01 fs 系 Core 缺注入相依(fs、path、crypto、Readable、pipeline)依家族通道 fail-closed(不回成功、不動檔案、訊息 `invalid opt.<名>: must be …` 不帶值,單一擁有者 `_chkFsDeps`),判斷類 Core 同步拋錯不回 false;對外函數(`fsDeleteFileSafe`、`fsDeleteFolderSafe`、`fsDownloadFileVerify`,第 492 項第 3 批另加 12 個: `fsEnsureBins`、`fsCreateFile`、`fsCopyFile`、`fsCopyFolder`、`fsMergeFiles`、`fsGetFileHash`、`fsGetFileBasicHash`、`fsGetFileXxHash`、`fsGetFolderBasicHash`、`fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`、`fsSyncFolder`,單一擁有者 `_mergeInject`)注入鍵 undefined 取 Node 內建;Core 之 `opt` 須為一般物件、相依讀取拋錯同缺漏(規則 7,單一擁有者 `_fsDepsOpt`,2026-12-08 ws1208)
- `R-LEVEL-LIMIT-01` → `rulebook_fsdeps.md`: R-LEVEL-LIMIT-01 `levelLimit` 之 `null` 依 K3 取預設 1(fs 列舉家族 10 函數與 `fsTask`),無窮遍歷給 `4294967295`(fs 列舉家族 10 函數部分已由 R-LEVEL-LIMIT-02 取代;`fsTask` 部分仍有效)
- `R-LEVEL-LIMIT-02` → `rulebook_fsdeps.md`: R-LEVEL-LIMIT-02 fs 列舉家族 10 函數之第 2 參數由 `levelLimit` 改為 `opt`(Core 之注入相依同在此 opt);`opt.levelLimit` 為有效正整數(iseint count,1～4294967295)才限定層數,未給或無效即窮舉全部;遷移期第 2 參數給了而非物件(含舊寫法之數字)依家族通道報 `invalid opt: must be an object`、第 3 個引數有給報 `invalid arguments: must be fd and opt only`(dspec K3 例外,第 667 項,Gitea #220;單一擁有者 `_chkFsLevelOpt`)
- `R-FS-OPT-PATH-01` → `rulebook_fsdeps.md`: R-FS-OPT-PATH-01 路徑型 opt 鍵(`fsSrlog.fdLog`、`fsTask.fdStorage`、`fsEvem.fd`)非字串、空字串、含 NUL 取預設;`fsTask` 紀錄資料夾無法使用即建構時拋錯
- `R-FS-ENTRY-CHECK-01` → `rulebook_fsdeps.md`: R-FS-ENTRY-CHECK-01 N-A 之 fs 函數入口檢測先於副作用(`fsCreateFileCore` data、`fsWriteText(Core)` c、`fsDownloadFileCore` urlIn/fpOut、`fsEnsureBins` manifest 路徑與 pkgRoot、`fsGetBinManifestEntry` fp、判斷類非字串路徑回 false)
- `R-HASH-TYPE-01` → `rulebook_secopt.md`: R-HASH-TYPE-01 雜湊演算法 `opt.type`／`opt.typeHash` 為安全相關 opt,給了而無效即拒絕(不改用預設;`crypto.getHashes()` 成員、`xxhash64` 依路徑,不經物件鍵查找),入口先於任何 IO,同一函數所有路徑一致;單一擁有者 `_chkHashType`(第 492 項第 3 批 ws492d)
- `R-SEC-OPT-01` → `rulebook_secopt.md`: R-SEC-OPT-01 `fsEnsureBins(Core)`／`fsDownloadFileVerify(Core)` 之安全相關 opt(offline、mirror、fetch、names、floatingManifestUrl、期望值、包裝物件)給了而無效即 E_ARG,`names: []` 合法,非安全 opt(cacheDir、onProgress、布林旗標)依 K3 取預設
- `R-OPT-WRITE-TARGET-01` → `rulebook_secopt.md`: R-OPT-WRITE-TARGET-01 決定寫入目標之路徑型 opt 鍵(`fsEvem.fd`、`fsSrlog.fdLog`、`fsTask.fdStorage`)為 K3 之例外: 未給取預設,給了而無效即同步拋 V19 訊息(不改用預設),經 `rd.strict`(opt 非一般物件或不可讀亦拒),先於建立資料夾(2026-12-01 ws801,第 784 項);`fsEnsureBins(Core)`／`fsEnsureBinsBudget` 之 `opt.cacheDir` 比照(`E_ARG`,2026-12-01 ws802,第 802 項①)
- `R-FS-ERRMSG-01` → `rulebook_secopt.md`: R-FS-ERRMSG-01 Node 原生錯誤(帶 code 之真 Error,不含 `E_` 起頭者)一律改固定詞彙加錯誤碼 `operation failed (code X)`,各通道(結果物件新建 Error、字串 reject、同步拋出、cause);單一擁有者 `_fsErrMsg`
- `R-FS-DIAG-01` → `rulebook_fsdiag.md`: R-FS-DIAG-01 結果物件型 fs 函數於 R-FS-ERRMSG-01 淨化原生錯誤之同一處經 getDiag 之出口交出原錯誤(`opt.funLog` 以 `(label, safe, detail)`、`opt.logDetail`;只對有原生碼者、每次失敗一次、預設靜默、回傳值逐字不變;單一擁有者 `_fsDiag`)
- `R-FS-MKDIR-CHK-01` → `rulebook_fsdiag.md`: R-FS-MKDIR-CHK-01 建立資料夾之結果須被處理(不得丟棄回傳);以「該資料夾須可用」為前提之內部呼叫經 `createFolderRaw` 拋原錯誤(碼正確);AST 掃描之允許清單逐檔釘住
- `R-FS-MSG-V20-01` → `rulebook_secopt.md`: R-FS-MSG-V20-01 fs 系錯誤訊息、console、reject 不回顯路徑、網址、輸入值(V19 `invalid <名>: must be <種類>`);成功訊息不變;結構欄位(url、fp、expected、actual、leftovers、missing)保留
- `R-DOM-ARG-01` → `rulebook_domarg.md`: R-DOM-ARG-01 DOM 函數輸入檢測通則:改畫面、觸發事件、掛載監聽者者同步拋固定訊息(V19、不帶值、先於任何改動);查詢類回 `false`／`null`／`[]`;回 Promise 者 reject 固定字串;數值檢測通過即轉型;站點全集 19 函數(第 492 項第 4 批 ws492e)
- `R-DOM-OPT-01` → `rulebook_domarg.md`: R-DOM-OPT-01 opt 逐鍵檢測:`domAlert` 四個樣式字串 opt(只認原始字串、空字串合法)與 `type`(自有鍵)、`domScrollIntoView`／`domScrollTo`(列舉與數值鍵、不直通未知鍵、單一擁有者 `_scrollOpt`)、`domFadeIn`／`domFadeOut` 之 `delay`／`opacityIni`(不夾限)
- `R-DL-ARG-01` → `rulebook_domarg.md`: R-DL-ARG-01 下載族(`downloadFileFromB64`／`Blob`／`Text`／`U8Arr`)同一通道,輸入無效同步拋固定訊息,先於環境檢查;`withBOM` 非布林取預設;`downloadExcelFileFromData` 走 `{ error }` 通道、含 NUL 之檔名與寫檔失敗固定詞彙
- `R-COLOR-ARG-01` → `rulebook_domarg.md`: R-COLOR-ARG-01 `color` 之 `amount`／`w1`／`w2` 須為 0~1 之有效數字(單一擁有者 `toRatio`)、顏色無效之訊息與 console 不回顯輸入、`num`／`fmtOutput` 訊息 V19、`interp` 內部權重不檢測
- `R-EXEC-ARG-01` → `rulebook_execarg.md`: R-EXEC-ARG-01 外部程序三函數之輸入檢測:`execProcess.prog` 非空原始字串且不含 NUL(三模式一致,exec 不再把非字串轉成指令)、`args` 元素為字串或有限數字、先於任何子程序之建立(含 chcp);`opt.codeCmd` 不支援依 K3 取預設;`execProcessKillPid.pid` 須 1~2147483647 之整數(0、負數、環繞值先於殺程序拒絕);`execJsCode.fpJsCode` 固定訊息與「不存在」分開、`opt` 整份直通;驗法為子行程攔截替身(`test/tools/execArgGuardRunner.mjs`,第 492 項第 5 批 ws492f)
- `R-EXEC-FAIL-01` 規則 15 → `rulebook_exec.md`: `execProcess` 無法啟動子進程之原生錯誤(帶錯誤碼)改固定詞彙 `spawn[ENOENT]:\noperation failed (code ENOENT)`(`execSpawnError` 之 `opt.fixed`;`execCli` 系不傳,行為不變)
- `R-STRUCT-ARG1-01` → `rulebook_struct7.md`: R-STRUCT-ARG1-01 C7 結構運算之第 1 參數型別不對,一律回輸出型別之空結果、不拋錯,且先於次參數檢測(次參數與元素層依各函數既有裁定仍拋;`arrDiff`／`arrFilterByENum`／`arrReverse`／`arrSep`／`ltdtDiff`／`ltdtpull`／`matConcat`／`matDiff`／`matat`／`objSortByKeys`／`treeToFilepath`;ws492h)
- `R-ELEM-LEVEL-03` → `rulebook_struct7.md`: R-ELEM-LEVEL-03 單一空元素之陣列(`[null]`、`['']`、`[{}]` 等)視為一個元素,參數層一律 `isarr`＋長度,不得以 `isearr` 當空陣列(18 函數之逐函數處置;ws492h)
- `R-ARRSEP-OBJ-01` → `rulebook_struct7.md`: R-ARRSEP-OBJ-01 `arrSep` 之 `opt` 只收設定物件,舊式整數寫法移除,`numCount`／`numGroup` 二擇一必給(ws492h)
- `R-OPT-RANGE-01` → `rulebook_struct7.md`: R-OPT-RANGE-01 範圍型 opt 超出範圍改預設(`domDrag.timeDragStartDelay`、`domConvertToPic.scale`、`color.spread*` 之 `num`)、帶預設值之位置參數視同 opt、N-B 19 列處置表、W-06 判定原則之落實(ws492h)
- `R-FS-RESULT-01` → `rulebook_fs.md`: R-FS-RESULT-01 fs 結果物件之形狀與文件;逐項刪除不跟隨連結
- `R-KEYMAP-01` → `rulebook_obj.md`: R-KEYMAP-01 以呼叫端字串為鍵之長期內部表須用無原型物件
- `R-LOWER-01` → `rulebook_orm-lower.md`: R-LOWER-01 SQL 族後端共用之方言中立條件 IR: 單一擁有者 `lowerFind` / `lowerFindEq`、契約案例表 `_lowerFindCases`、IR 快照 `_lowerFindSnapshots`
- `R-OBJ-ITER-01` → `rulebook_obj.md`: R-OBJ-ITER-01 迭代使用端傳入之物件:只依自有可列舉字串鍵,`length` 鍵不得使走訪改成陣列樣
- `R-OPT-VAL-01` → `rulebook_optval.md`(已套／未套站點見 `rulebook_judge_sites_r1.md` 末節〈第 221 項第二批第一級發布 A 處置結果〉): R-OPT-VAL-01 opt 類數值參數遇非預期之輸入(含超出範圍)視為未給、改用預設(共用 `_optVal.mjs`、`opt.debug` 警告固定詞彙不含值),必須參數才報錯;廣義數字陣列 `opt.base` 與每陣列至少 1 個有效數字(尾端 `undefined`／`null` 視為未給 opt);`preciseNum` 整數路徑;`arrFilterByENum`;`setTimeoutHp`／`setIntervalHp` 之 `interval` 用 `positive` 不設上限;發布 A 只含下游 0 站點之函數,ws270(7 個)、ws272a(計時與流程類 19 個,判準:交給原生計時器者 `use:'timer'`、只與時間差比較者不設上限)、ws272b(字串、陣列、數值、編碼類 19 個;`bufWrite` 照 IEEE754 原樣編碼、成功回 `true`)與 ws272c(`_optNum` 退役〔6 個呼叫端 19 處,`inf:'keep'` 移除〕、DOM 類 9 個、`fsTask`、ws272b 回報後續 6 項;`Infinity` 一律非預期)續納入
- `R-ORMSTR-01` → `rulebook_orm-str.md`: R-ORMSTR-01 w-orm 系列字串良構: 單一擁有者 `chkOrmStr` / `chkOrmData`、契約案例表 `_cvOrmStrCases`、只因良構性拒收
- `R-ARRAY-LENGTH-01` → `rulebook_arraylength.md`: 收陣列而照 `length` 走訪之非同步流程,須先確認 `length` 為合法陣列長度且不小於自有索引鍵所示(2026-12-04 ws867b)
- `R-CALLBACK-01` → `rulebook_callback.md`: 選填回呼之呼叫錯誤依其契約承接;函式庫自行消費之回傳值不得留下未處理之拒絕;述詞回呼回傳 generator 物件視為失敗(2026-12-04 ws867)
- `R-PRNG-01` → `rulebook_random.md`: 偽隨機數一律經 `pseudoRandom` 之 MT19937(`genrand_real2`),輸出以公開參考值與獨立實作驗;逐值產生器用 `pseudoRandom(seed, true)`;種子非 `'start1'`／有限數字／字串即拋錯(2026-12-04 ws885、ws885b,排程第 885 項)
- `R-RAND-COUNT-01` → `rulebook_random.md`: 亂數族(`random*`／`pseudoRandom*` 之 `…Range` 批次函數 6 個)之 `n` 是個數,0 回 `[]` 且不取亂數;非預期值取 1(2026-12-19 ws1369b,排程第 1369 項)
- `R-OPT-EXT-01` → `rulebook_optext.md`: 既有函數加 opt 時不給新鍵之呼叫逐位不變;影響判定、列舉或寫入之鍵給了而無效即失敗,其餘依 K3(2026-12-04 ws895,排程第 895 項)
- `R-EXEC-RETRY-SEAM-01` → `rulebook_execseam.md`: `execCli` 之 `opt.stopRetryIf`(失敗而將重試時判定中止,可回 Promise)、`opt.beforeRetry`(每次重試前給逾時或中止,可回 Promise),`done` 之 `reason` `'stopped'`;未給時逐位元同修前(2026-12-03 ws835)
- `R-EXEC-KILLTREE-01` → `rulebook_execseam.md`: `execProcessKillPid` 於 Linux/macOS 以 `ps -A -o pid=,ppid=` 一次列舉、由深至淺發 SIGKILL,ps 不可用時仍對 pid 發出後 reject,不經 tree-kill(已自相依移除)(2026-12-03 ws835)
- `R-OPT-VAL-DEFER-01` → `rulebook_optval_defer.md`: 數值類 opt 之 debug 警告一律經 `optVal.defer()`,業務鍵全部讀完後才至多讀一次 debug;站點全集 46 檔與盤點指令 `node test/tools/scanOptValCalls.mjs`(2026-12-03 ws835)
- `R-PORT-PIDS-01` → `rulebook_port.md`: R-PORT-PIDS-01 查詢「誰在監聽某 TCP 埠」一律經 `execProcessPortPids`／`execProcessPortPidsSync`: 不依狀態欄、Windows 以 PowerShell 呼叫 OS API(GetExtendedTcpTable)確認而 Get-NetTCPConnection 為退回、失敗與無人嚴格分開
- `R-PRECISE-01` → `rulebook_judge.md`: R-PRECISE-01 `preciseNum` 以 decimal.js 之 12 位有效數字(`PRECISE_DIGITS`;使用者 2026-10-31 由 15 位改定)取代固定 `eps = 1e-9`(小數值不歸零;整數路徑不變〔**第 221 項第二批第一級發布 A 起整數路徑改為保留全部位數並正規化,見 R-OPT-VAL-01 規則 11**〕;`judge`、`estimateTicks` 隨之)
- `R-PM-ARG-01` → `rulebook_timer.md`: R-PM-ARG-01 計時與流程函數之函數參數檢測(dspec §11 W-15「甲」): ①建立或立即啟動者(`setTimeoutHp`、`setIntervalHp`、`cacheBd`、`pmHook`、`pmHookReject`)之 `fun` 無效同步拋固定訊息、先於任何副作用;②執行期提交之任務(`pmQueue`、`pmThrottle`、`pmKeyMutex`)reject 固定字串、不同步拋錯、`pmKeyMutex` 不排隊、`pmThrottle` 於執行點再驗(通過檢測後才撤銷者同以固定字串 reject、佇列續行);③清單元素(`pmChain`、`pmMap`、`pmSeries`)視為未給;函數判定經內部 `_isFunSafe`(已撤銷 Proxy 視為非函數;`pmChain` 同族一致);`importResources.pathItems` 進入時驗證並複製、無效 reject 固定字串(V19,`type` 明示優先於副檔名、只有未給／`null`／`''` 視為未給)、不改寫呼叫端輸入、載入事件內之 `func` 判定經 `isFunSafe`(第 492 項第 6 批 ws492g 與修正輪 ws492g2)
- `R-PM-SETTLE-01` → `rulebook_timer.md`: R-PM-SETTLE-01 以呼叫端函數或 Promise 之結果決定流程者:必定 settle、不產生未處理之 rejection/例外、佇列必定續行、失敗路徑必清理且可重試
- `R-REPLACE-LITERAL-01` → `rulebook_replace.md`: R-REPLACE-LITERAL-01 字串取代之取代值須字面化: `replace`／`replaceAll` 之取代值(第 2 引數)為函式、不含 `$` 之字面值,或刻意之 `$` 樣式(正規式捕獲群、`$&`);`replace(c, t, r)` 之 `r` 為字面文字,`replaceObj` 不再預先逸出 `$`
- `R-TIMER-RELEASE-01` → `rulebook_timer.md`: R-TIMER-RELEASE-01 回傳事件物件且持有重複計時器者須可釋放
- `R-TRACE-01` → `rulebook_trace.md`: R-TRACE-01 計時器相關函數之觀察回調(opt.onTrace)與其測試: 以事件同步、斷言語意,不以延時偵測
- `R-UTF8-01` → `rulebook_data.md`: R-UTF8-01 字串與 Uint8Array 之 UTF-8 互轉:原生、失敗不失真
- `R-STR-BYTES-01` → `rulebook_data.md`: R-STR-BYTES-01 依 UTF-8 位元組數截取字串前段:`strleft(c, n, { byUtf8Bytes: true })` 單一實作(第 1370 項,2026-12-19)
- `R-SYNC-ASYNC-01` → `rulebook_syncasync.md`: R-SYNC-ASYNC-01 同一功能之同步與非同步模式以 `opt.useSync` 統一(預設 `false`;讀檔與複製類預設 `true`),單一實作、成功值相同、失敗 reject 字串與拋出之 `Error.message` 相同,舊 `*Sync` 名稱(5 個)保留為薄包裝並於下一版移除(第 1430 項,2026-12-21)
- `R-FS-BROWSER-01` → `rulebook_fsbrowser.md`: R-FS-BROWSER-01 `fs*Core` 只依賴注入之物件: 沒有 Node 內建模組、全域 `process` 與 `Buffer`、不能同步等待之環境亦可使用(ws1526)
- `R-BLOB-READ-01` → `rulebook_fsbrowser.md`: R-BLOB-READ-01 以 Blob 或 File 計算雜湊須讀得完整內容,讀不到或讀不全即失敗(ws1526)
- `R-FSP-OBJ-01` → `rulebook_fsbrowser.md`: R-FSP-OBJ-01 `genFspObj(files, opt)`: 以選入之檔案做成唯讀之 `{ fs, path }`,供 `fs*Core` 注入(ws1526)
- `R-SEC-OPT-02` → `rulebook_secopt.md`: R-SEC-OPT-02 `u8arr2obj` 之 `opt.maxNodes`: 收取外來封包之元素數上限為安全相關 opt,給了而無效即失敗(ws1526)
- `R-WRAPPER-01` → `rulebook_data.md`: R-WRAPPER-01 包裝物件(new String/Number/Boolean)之處理: 判斷函數只收原始值(包裝物件為 false)、轉型函數(cdbl/cint/cstr/cbol)照舊拆包、直接判型之入口依同原則(2026-11-19 ws492i 改寫,取代 A-lite)
- `R-JUDGE-NOTHROW-01` → `rulebook_judge_nothrow.md`: R-JUDGE-NOTHROW-01 判斷函數(`is*`)對任何輸入皆不拋錯(型別無法判定回 false、內容檢查拋錯回 false);內部 `_isFunSafe` 已移除(ws492i)
- `R-C1C2-DEF-01` → `rulebook_judge_nothrow.md`: R-C1C2-DEF-01 C1／C2 之定義: `cbol` 依 B2、`isDate` 收嚴、`cint` 行為不改而 JSDoc 寫明失真(ws492i)
- `R-C1-HOSTILE-01` → `rulebook_judge_nothrow.md`: R-C1-HOSTILE-01 轉型與驗證函數對惡意值不拋錯(`cstr`、`cint`/`isUserPw` 之 opt 取快照 `_pickOpt`;ws492k;2026-11-27 wsr2 擴及 62 個轉型／編碼／字串／時間字串轉換類函數與 fs 列舉同步 6 函數,state 模式 9 站之失敗訊息改固定詞彙)
- `R-PLAIN-OBJ-01` → `rulebook_judge_nothrow.md`: R-PLAIN-OBJ-01 一般物件之判定只有一份: 對外 `isPlainObj`(內部 `_plainKind`),只看原型、不讀標籤、永不拋錯;wsemi 內自寫判定 6 處之改用與不改之理由(2026-11-30 a774)
- `R-CHKPATH-01` → `rulebook_judge_nothrow.md`: R-CHKPATH-01 路徑參數與路徑之一段之單一判定 `chkPath(v, name, { segment })`(2026-11-30 a774)
- `R-OPT-READER-01` → `rulebook_judge_nothrow.md`: R-OPT-READER-01 公開之 opt 讀取函數 `getOptReader(tag, opt, { keys })`(2026-11-30 a774 擴充: 一般物件、自有屬性、每鍵一次之快照、`rd.strict`／`rd.int`／`rd.status`／`rd.opt`;2026-12-02 ws805 增 `rd.strictInt`;2026-12-09 ft1209b 增 `rd.strictNum`;2026-12-13 第 1081 項增 `rd.enum`／`rd.strictEnum`／`rd.strictPath`、`check` 非函數同步拋錯、警告尾巴 `using the default`;2026-12-22 ws1443 增規則 20 `ropt.removed`〔已移除或改名之鍵給了即於建立時同步拋 `invalid <name>.<key>: removed, use <說明>`〕;讀取拋錯視為未給、給了就檢測、非預期取預設、`opt.debug` 警告同鍵每行程一次、`funLog` 出口;收錄評估與使用端對照;wsr2)
- `R-JUDGE-NATIVE-01` → `rulebook_judge_nothrow.md`: R-JUDGE-NATIVE-01 判型改語言原生或內部槽(`isnull`/`isundefined`/`isbigint`/`isab`/`isu8arr`/`isu16arr`;`isarr`/`isobj`/`isblob`/`isfile` 停於該函數待裁示;ws492k)
- `R-EXEC-FAIL-01` 規則 16 → `rulebook_exec.md`: exec 家族輸入不可讀(opt、args 元素、opt.env、requests)之 V19 固定訊息與入口快照(`_execSnap`)、command 含 NUL 入口擋下、`buildSpawnArgs` 非字串拋固定 TypeError(ws492k)
- `R-MSG-V19-01` 規則 9 → `rulebook_msg.md`: 失敗訊息固定詞彙化與診斷出口 `_diagIfAsked`(`o2j` 族、Excel 寫檔器、`fsEnsureBinsCore` 未知鍵名、`fsReadJson`、`execCliJsonFile` 結果檔;ws492k)
- `R-XSS-01` → `rulebook_xss.md`: R-XSS-01 js-xss 之取得與設定單一出處;偵測回報清洗會轉義或刪除之可疑項目
- `R-XSS-WALK-01` → `rulebook_xss.md`: R-XSS-WALK-01 clearXSS 之走訪: 顯式堆疊、來源物件只處理一次、複製後依終態清除、型別處置表
