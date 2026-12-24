# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

## 已抽出之舊經驗(索引)

2026-10-28(wsemi-run08)依全域設定§14整理: 本檔原約 82.4KB,將 2026-10-06 至 2026-10-21 之 30 節(約 56.4KB)抽出至 `sgud/exp/experience_20261028.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-10-28 起之 6 節.需要久遠經驗時調閱該檔.被抽出之節:

- 修退化先追既有原則,只補壞掉的型別(2026-10-06)
- 寫檔工具會改寫跳脫字元(2026-10-06、2026-10-10 兩次)
- 時區測試(2026-10-06)
- hucre 與測試用 xlsx(2026-10-06)
- 評估第三方「更全面」之前先讀其原始碼(2026-10-10)
- 真瀏覽器驗證之借用環境(2026-10-06)
- js-xss 之解析模型與瀏覽器不同, 以其回呼做偵測須補洞(2026-10-11)
- 驗清洗函數之安全性: 以瀏覽器解析器批次檢查, 含切兩欄拼接(2026-10-12)
- 驗「釋放後不撐住行程」之量測時點(2026-10-13)
- 會漏計時器之缺陷, 紅燈測試要能自行結束(2026-10-13)
- 執行外部程序之失敗回報: 探測與替身法(2026-10-13)
- 修前紅、修後綠之驗證法(不用 stash/checkout, 2026-10-13)
- promise 包裝與佇列之 settle 審計(2026-10-14)
- 執行外部程序之命令解析、cwd 與回調(2026-10-14)
- 比較候選修法之紀律(2026-10-14)
- 派工套用原型與審查(2026-10-14)
- 大批實作之分工與閘門(2026-10-14, run04)
- 套件升版之供應鏈檢查流程(2026-10-06)
- fs 系失敗出口之真實觸發法與探測架構(2026-10-16, run01 fs 審計)
- 另案彙整之審計(2026-10-16, run01)
- 大範圍實作之分組與第二輪補修(2026-10-16, run02)
- lodash 陣列樣迭代與帶 length 鍵之物件(2026-10-17, R-OBJ-ITER-01)
- E2 八項與第 51 項之實作(2026-10-17, run02)
- cvOrmFind 之實作、測試與外審(2026-10-17, 第33項批0)
- jsdoc 發布與 BigInt 字面值(2026-10-17, cvOrmFind 第 2 次執行)
- cvOrmFind 品牌物件檢查與 Proxy(2026-10-17,wsemi 第 1 次執行)
- clearXSS 走訪重寫與三位外審(2026-10-20,第 62 項 run02)
- getFileType 對照表擴充與不分大小寫(2026-10-20,Gitea issue #7)
- ORM 字串良構檢核(chkOrmStr/chkOrmData/案例表)之實作經驗(2026-10-20,第 66 項批 0)
- 方言中立 IR `lowerFind` 移入 wsemi 與 toctou 補案之經驗(2026-10-21,第 94 項第①步)

2026-10-29(wsemi-run10)再整理: 本檔原約 37.6KB,將 2026-10-28 之 6 節(約 26.1KB)抽出至 `sgud/exp/experience_20261029.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-10-29 起之節.被抽出之節:

- 帶期望雜湊之下載 `fsDownloadFileVerify` 之實作與測試(2026-10-28,第 148 項前半 wsemi-run01)
- `fsDownloadFileVerify` 第三方完整複核與修正之經驗(2026-10-28,wsemi-run03)
- `fsDownloadFileVerify` 補第三方複核之經驗(2026-10-28,wsemi-run02)
- 共用外部執行檔取得 `fsEnsureBins` 之實作與外審(2026-10-28,wsemi-run04)
- 計時器相關函數之觀察回調(opt.onTrace)試行與負載試驗(2026-10-28,wsemi-run06)
- 觀察回調全面套用第 1 輪(dom/pm/cache 系,2026-10-28,wsemi-run07)

2026-10-31(診斷通報輪)再整理: 本檔原約 34.3KB,將 2026-10-29 之 6 節(約 22.1KB)抽出至 `sgud/exp/experience_20261031.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-10-30 起之節.被抽出之節:

- 觀察回調全面套用第 2 輪(fs 系,2026-10-29,wsemi-run08)
- 觀察回調全面套用第 3 輪(最末輪: exec 系、下載/取得、dom 系,2026-10-29,wsemi-run09)
- 檔案組、主幹模式之退路與重取、網址判定收緊(2026-10-29,wsemi-run10)
- 診斷輸出與遮罩之共用函數(2026-10-29,diag-run02)
- 診斷遮罩之發布前第三方複核(2026-10-29,diag-run03)
- 診斷遮罩之發布前收斂輪(2026-10-29,diag-run04)

2026-11-02(ws265)再整理: 本檔原約 41.3KB,將 2026-10-30 至 2026-10-31 之 6 節(約 23.9KB)抽出至 `sgud/exp/experience_20261102.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-11-01 起之節.被抽出之節:

- 查詢埠之監聽者(2026-10-30,主控任務 20261030064553 run01)
- 小輪 9 項(2026-10-30,主控任務 20261030143215 run01)
- 診斷通報輪(2026-10-31,主控任務 20261031121854,排程第 212、207① 項)
- 專用判斷函數 isenum／iseint 與 preciseNum 精度(2026-10-31,主控任務 20261031121854,wsemieff)
- 既有函數改用 isenum／iseint 第一批(2026-10-31,主控任務 20261031121854,wsemi221a)
- opt 類數值參數第一級發布 A:自完成版備份切分(2026-10-31,主控任務 20261031121854,wsemiA)

2026-11-02(ws272c)再整理: 本檔原約 38.7KB,將 2026-11-01 之 4 節(約 13.5KB)抽出至 `sgud/exp/experience_20261101.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-11-02 起之節.需要久遠經驗時調閱該檔.被抽出之節:

- fsEnsureBins 支援壓縮檔類型 tgz(2026-11-01,主控任務 20261031175415,wsemi-tgz,Gitea #32)
- 自執行殼移入 4 件:顯式時區時鐘、結果走 JSON 檔之 CLI 執行、原子寫檔、失敗摘要(2026-11-01,主控任務 20261101152333,wsemi41,Gitea #41)
- wsemi41b 修正輪:對照原測試修三處「推定」(2026-11-01,主控任務 20261101152333)
- 移除全部 *Dyn 函數(2026-11-01,主控任務 20261101202155,wsemi-rmdyn,Gitea #44)

2026-11-02(ws286b)再整理: 本檔原約 33.0KB,將 2026-11-02 之 4 節(約 16.8KB)抽出至既有之 `sgud/exp/experience_20261102.md`(附於該檔末,節號與標題不變、內容逐字搬移),本檔只留 ws272c 起之節.需要時調閱該檔.被抽出之節:

- 整理 sgud 與 4 項待辦:偶發多一筆 timer、全套案數不一、UMD 晚載入、fs 無效路徑(2026-11-02,主控任務 20261102014123,ws265)
- 已知缺陷先修:7 個函數之整數輸入(2026-11-02,主控任務 20261102112347,ws270)
- 第二批第 2 輪「計時與流程類」19 個函數(2026-11-02,主控任務 20261102123434,ws272a)
- 第二批第 2 輪「字串、陣列、數值、編碼類」19 個函數＋3 項缺陷(2026-11-02,主控任務 20261102123434,ws272b)

2026-11-03(ws286e)再整理: 本檔原約 31.9KB,將 2026-11-02 之 4 節(約 15.2KB)抽出至 `sgud/exp/experience_20261103.md`(節號與標題不變、內容逐字搬移),本檔只留 ws286c 起之節.需要時調閱該檔.被抽出之節:

- 第二批第 2 輪「DOM 類、`_optNum` 退役、`fsTask`」＋ws272b 回報後續 6 項＋sgud 拆檔(2026-11-02,主控任務 20261102123434,ws272c)
- 第二批第 3 輪「interp1、arrGroupByMaxmin、arrLookupByMaxmin、strTruncate＋domFadeIn」(2026-11-02,主控任務 20261102171617,ws271)
- 非計算類函數必須參數遇非預期:第一類 4 個函數(2026-11-02,主控任務 20261031121854,ws286a)
- 非計算類函數必須參數遇非預期:第二批 `getTimeRange`＋字串／日期子類 4 個函數＋`cfilesize`(2026-11-02,主控任務 20261031121854,ws286b)

2026-11-12(ws430)再整理: 本檔原約 38.1KB,將 2026-11-03 至 2026-11-09 之 7 節(約 24.0KB)抽出至 `sgud/exp/experience_20261112.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-11-12 起之節.被抽出之節:

- 非計算類函數必須參數遇非預期:差異比對子類 `strDiff`／`strDiffToHtml`／`arrDiff`／`matDiff`／`ltdtDiff`(2026-11-03,主控任務 20261031121854,ws286c)
- 空資料不是失敗:向量處理空進空出、`arrProduct` 任一邊為空即 throw、轉換函數狀態模式、`getCsvStrFromData([])`(2026-11-03,主控任務 20261031121854,ws286d)
- 陣列與結構子類:必須參數無效即 throw、空資料照常(2026-11-03,主控任務 20261031121854,ws286e)
- Windows 查埠改以 OS API(GetExtendedTcpTable),Get-NetTCPConnection 為退回(2026-11-05,主控任務 20261105072000,wu312)
- 查埠腳本由 Add-Type 改 Reflection.Emit(2026-11-05,主控任務 20261105072000,wu316)
- fsDownloadFileVerify 假時鐘案偶發紅:虛擬時間追過真實 I/O(2026-11-07,主控任務 20261107181536,ws314)
- 外部依賴跨主版號升級(chokidar 6、he 2):先差分實測再改測試,錯誤之平台假設不等於放寬(2026-11-09,主控任務 20261109223142,ws01)

2026-11-22(自 Claude Code 自動記憶提取)補入: 2026-09-01 至 2026-10-13 初期工作之經驗(原僅存於依資料夾路徑存放之自動記憶,路徑更名即失聯)新建 `sgud/exp/experience_20261122.md`,本檔其餘各節不動.該檔之節:

- 事件派發之定案與「連續補丁」之教訓(2026-09-07 至 2026-09-13)
- fsMergeFilesCore 失敗路徑重寫(2026-09-07)
- 下載與外部程序輸出解碼(2026-09-13)
- execCliCore／execCliSession／execCliJsonRpc／strCompareForVersion 之提案審查(2026-09-05)
- cache() 改版:共用 in-flight promise(2026-09-01)
- domDragBarAndScroll 兩輪與改建於 domDragPointer(2026-09-22)
- domDetect 改 ResizeObserver、擴充與 toleranceBounce(2026-09-25 至 2026-09-30)
- dom 偵測器與 domDrag 重構(2026-09-27)
- domIsStable 誤判修正(2026-09-14)
- isEmail 重寫(2026-09-15)
- isblob 收 File 與 UMD 之 diff2html 判定(2026-09-18)

2026-11-27(wsr1)依全域技能 role-writer-for-sgud 整理: 本檔原約 74.4KB,將 2026-11-12 至 2026-11-25 之 17 節(約 54.8KB)抽出至 `sgud/exp/experience_20261127.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-11-26 起之節.被抽出之節:

- 假時鐘案的「推進終點」與效能時限案的「量 CPU 不量牆鐘」(2026-11-12,主控任務 20261112065727,ws290)
- 依類別統一無效輸入之處置:探針全格比對、修前副本、規格例與既有裁定衝突(2026-11-12,主控任務 20261112065727,ws426)
- 字串取代之取代值字面化:先找「補償者」、盤點用 AST、不為求全紅而改測法(2026-11-12,主控任務 20261112065727,wsrep)
- 結構運算與參數定義:盤點之「被吞」須以實呼叫核實、判定原則優先於前批回退、修前紅以 HEAD 副本跑同批測試、不能直接跑之變異(2026-11-19,主控任務 20261116102625,ws492h)
- 計時與流程函數之函數參數檢測:已撤銷 Proxy 使 isfun 拋錯、檢測須先於 opt 警告、以替身計數驗「不啟動」、事件迴圈一輪驗「不排隊」(2026-11-18,主控任務 20261116102625,ws492g)
- 外部程序三函數之輸入檢測:殺程序類之測試先攔截再談修前紅、替身要含載入時被取走之 API、變異腳本之陷阱(2026-11-18,主控任務 20261116102625,ws492f)
- DOM 與下載函數之輸入檢測:契約先行、假 DOM 仿原生語義、修前紅逐檔執行、真 Chromium 並排(2026-11-18,主控任務 20261116102625,ws492e)
- 瀏覽器函數之假 DOM 單元測試與真 Chromium 並排驗證、opt 改 iseint 之觀察法(2026-11-12,主控任務 20261112220545,ws430)
- 逐函數裁定之實作:修前行為先實測、字面需求之歧義、寫檔工具吃掉跳脫字元、變異找出漏格(2026-11-14,主控任務 20261114175457,ws430b)
- 換底層演算法而保留結果:抽出單一擁有者、修前副本差分、範例輸出以實跑重產、時區測試以子行程設 TZ(2026-11-15,主控任務 20261115170127,ws430c/ws430c2)
- 第 492 項第 8 批 ws492i(判斷與轉型,2026-11-19)
- 串流遮罩器與收錄評估:切點避整段命中、以舊實作接同一份測試、寫檔工具又改了跳脫字元(2026-11-24,主控任務 20261124085531,twsm1)
- 收尾輪:變異要有對照組、「不可觸發」先實測、零 import 模組之同一規則、Edit 之錨點亦被改寫跳脫(2026-11-24,主控任務 20261124085531,twsm1b)
- 跨程序鎖:資料夾＋更名放入、接手標記、真多程序測試以子行程事件同步、複審抓到之讀取錯誤誤判(2026-11-24,主控任務 20261124223109,twsm2)
- 清除與鎖之競態:不持鎖之清除、事件閘門決定性重現、建夾兩步之 ENOENT(2026-11-25,主控任務 20261124223109,twsm3)
- 升 `@zumer/snapdom` 3.7.6 → 3.8.0:本庫測不到它,以真瀏覽器冒煙代驗(2026-11-25,主控外部依賴每日檢查)
- `domConvertToPic` 修正與真瀏覽器測試:先並排實證成因、猜測要驗、尺寸判準用版面真值(2026-11-25,主控任務 20261125225421,t642)

2026-12-01(ws801)依全域技能 role-writer-for-sgud 整理: 本檔原約 61.0KB,將 2026-11-26 至 2026-11-30(ws745c)之 17 節(約 44.5KB)抽出至 `sgud/exp/experience_20261201.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-11-30 ws765b 起之節.被抽出之節:

- 輸入不可讀之固定詞彙、判型改內部槽之連鎖、複審抓到之快照漏洞(2026-11-26,ws492k,排程第 492 項第 10 批)
- 位置參數改 opt 之遷移期防護、對外函數只讀必要之鍵、內部呼叫端之變異缺口(2026-11-26,t667,排程第 667 項)
- 使用端草案之核實與 `opt` 擴充:空表頭欄位保留 `keepEmptyHeader`(2026-11-26,t670,排程第 670 項,Gitea #221)
- 修正輪 wsr1:夏令空窗之判斷、遮罩之 JSON 跳脫形、內建 undici 之代碼、預覽拷貝、帳本與經驗檔整理(2026-11-27,主控任務 20261127030143,排程第 428、650、621、647、599 項)
- 第 663 項批 11 與 A 輪需裁示 ①②⑤(wsr2,2026-11-27;主控任務 20261127030143)
- wsr3 輪(2026-11-27;第 675、676、678、681 項)
- ws719 輪(2026-11-29;排程第 719 項,`fsSyncFolder` 之路徑處理)
- ws719b 輪(2026-11-29;排程第 719 項接續,資料夾同步與連結)
- ws722 輪(2026-11-29;排程第 721、722 項,連結／硬連結與上層資料夾推導)
- ws722b 輪(2026-11-29;排程第 721、722 項接續,同一檔保護與磁碟根)
- ws722c 輪(2026-11-29;排程第 721、722 項收尾,來源與目標重疊、單一檔複製與合併之同一檔)
- ws725 輪(2026-11-29;排程第 725、728、731 項,任務紀錄之讀寫回報、判定函數之項目種類、掛載點型目錄連結、單一路徑寫入)
- ws725b 輪(2026-11-29;ws725 之收尾,主控裁定 `fsTask`／`fsEvem` 之讀寫回報與 `fsWriteText`／`fsMergeFiles` 之硬連結目標)
- ws741 輪(2026-11-29;排程第 741 項,原子複製與改名之 4 個新函數)
- ws741b 輪(2026-11-30;第 741 項之裁定〔單一實作、`opt.debug`〕與第 742 項)
- ws745 輪(2026-11-30;第 745、747 項)
- ws745c 輪(2026-11-30;修 1.9.88 之 `isPathInside` 根比對)

2026-12-03(ws846)依全域技能 role-writer-for-sgud 整理: 本檔原約 32.3KB,將 2026-11-30(ws765b)至 2026-12-02(ws805)之 6 節(約 11.6KB)抽出至 `sgud/exp/experience_20261203.md`(節號與標題不變、內容逐字搬移),本檔只留 2026-12-03 起之各節.

- ws765b 輪(2026-11-30;第 765 項,刪除之 Safe 系改契約與受保護路徑)
- ws765c 輪(2026-11-30;第 765 項續輪,非 Safe 之刪除與清空收嚴)
- ws765d 輪(2026-11-30;第 765 項最末輪,`fsMergeFilesCore` 之切片與輸出)
- ws801 輪(2026-12-01;第 801 項,併第 793、792、784、754 項與 snapdom 3.8.3)
- ws802 輪(2026-12-01;第 802 項,ws801 需裁示 1～5 之落實)
- ws805 輪(2026-12-02;第 805 項,ws802 需裁示 1、2、vws802 注記 N1、df795c 回饋)

## ws835 輪(2026-12-03;第 835 項,併第 816、487、218、160、437、466 項)

- **移除第三方相依前,先 Grep 測試目錄內該相依之名與其行為之替身**: 改寫 `execProcessKillPid` 之 POSIX 路徑並移除 tree-kill 後,`test/execProcessKillPid681.test.mjs` 仍有「非 Windows 走 tree-kill 之 ps/pgrep」之斷言與子行程站點數(釘 1 處)、兩個執行器之 ps 替身回離開碼 1(tree-kill 之「無子行程」),全套首跑才紅 2 案;改動前以 `Grep 'tree-kill|pgrep|ps\b'` 掃 `test/` 數秒即可列出.
- **派工之事項先核實是否已完成**: 主控所列第 218 項(`preciseNum` 改 15 位)與第 160 項(`getPathParent` 之 UNC)於前輪已落實(218 由使用者改定 12 位,不可改回 15),以實測與 `git log -S` 確認後只補案與修前紅(以修正前之提交跑 `git archive <提交>^ src`),不重做.
- **接縫之形狀要對照使用端之實際接管碼,不只對照需求句**: 初版只給同步之 `stopRetryIf` 與只回逾時之 `retryTimeoutMs`,外審讀了使用端之接管碼才指出其判斷需等待(非同步之截斷判定)、且有期限時每次重試前要再過非同步守門並可中止;改為可回 Promise 之兩回調(`beforeRetry` 回 `{ timeoutMs, stop }`).回調以 `new Promise((r) => r(fn(...)))` 承接(同 `validate`),同步拋錯、reject、回傳值之 `then` getter 拋錯皆不外洩——先 `typeof v.then` 再呼叫之寫法在 getter 拋錯時使整個函數 reject.
- **延後讀取之改造不得順手移動其他鍵之讀取時點**: 子代理把 `pickDiagOpt`、`opt.concurrent`、`consecutiveCharsMinMatch` 前移以便 flush 先於副作用,兩位外審皆指出讀取時點與警告之有無因而改變;改回原時點,以 `try/finally`(其後有副作用而可能拋錯者)或第二個收集器沿用第一次之 debug(`flush` 回傳 `read`)處理.讀取中途拋錯而例外直接外拋者之警告遺失列已知限制(全面補須逐函數把宣告移出區塊).
- **事件欄位只放原始值(R-TRACE-01),要給陣列明細時走回傳值之選項**: `returnDetail` 不放進 `onTrace` 之 `result` 事件,改為選項回明細物件;測試以「各來源明細與 `result` 事件逐項相同」與「給不給選項事件序列相同」兩個獨立通道交叉核對.
- **POSIX 程序樹之列舉要嚴格解析並限 pid 範圍**: 只取「可解析之列」會把部分壞掉之輸出當成完整清單而漏殺;pid 0(macOS kernel_task)不得成為 `process.kill` 之對象;ps 懸置須有逾時.以子行程執行器換 `process.platform` 為 `'linux'`、攔截 `cp.spawn` 與 `process.kill`,修前之 tree-kill 於 `error` 事件即使子行程崩潰(無結果行),可作修前紅.
- **看似重複之檢查要以變異分辨「獨有之防護」與「不可達之防禦」,不先假設互為備援**: 原以為 `parsePs` 之略過 pid 0 與發 signal 前之範圍檢查互為備援;變異顯示前者有獨有之作用——不略過時 pid 0 成為子孫,再經它走訪到 pid 0 之子(init 等)而對 init 發 signal(W2q 被殺,案例之輸出含 `1 0` 列);後者在解析已排除 0 與超限、入口已驗根 pid 之下不可達(W2r 存活,以 pid 0、超限之輸入實跑皆不進該分支),記為等價之防禦.

## ws836 輪(2026-12-03;第 836 項判型函數之偽造標籤,併第 167 項效能時限測試)

- **改判型函數之受影響測試,反向相依與名稱比對兩者都要跑**(處理要點 §5 之實例): 只跑 `revdepsTests.mjs` 之 218 檔得 29 紅,全套才再現 2 紅(`isThrowFree` 以 `readdir` 動態匯入、`judgeSourceGuard` 掃描整個 src 釘住 `isfun.mjs` 之 lodash 匯入)——兩者皆不靜態匯入受改模組,反向閉包看不到;`git grep -l` 受改函數名之聯集 25 檔可在數十秒內抓到.
- **共用之「非函數值軸」會把判定函數之語意凍結在各測試檔**: `caseKit.nonFunValues()` 含 async generator 與已撤銷之函數 Proxy,被約 15 檔與子行程執行器共用;`isfun` 一改,W-15 三類之測試整批轉紅.改法是把值軸拆成「真非函數」與「可呼叫而非一般函數」兩軸,後者之新行為集中於一檔(`test/isfunCallableOdd.test.mjs`)逐類釘住,而不是在各檔改期望.
- **`isfun` 改 `typeof` 使「通過檢測後才被撤銷」之防禦路徑不可達**: `typeof` 不隨 Proxy 撤銷改變,執行點之 `isfun` 再驗恆為真,原「視為無效」之結果(`'invalid'`、固定字串 reject、視為未給)改由呼叫時之 TypeError 走錯誤路徑;JSDoc 與帳本須逐處更正,否則文件描述不可能發生之行為.
- **內建存取器之「內部槽」判定在 Node 不是內部槽**: Node 之 `Blob`／`File` 以實例之自有 Symbol 屬性(`kHandle` 等)判品牌,`Object.assign({}, blob)` 即通過 `Blob.prototype.size`(外審 sol 指出、Node 24 實測);以「原型為 `Object.prototype`／`null` 者拒」擋下一般物件之複製,`Object.create(blob)`、Proxy 包裝仍通過(記為已知限制).取得存取器時另須自檢(對一般物件須拋錯),否則載入前已被換成不做品牌檢查之 polyfill 時,一般物件即可通過.
- **Windows 之行程 CPU 時間解析度約 15.6ms**(`process.cpuUsage` 之差值只出現 15000／16000µs):短工作取多次最小值常讀為 0,比值之上限由下限決定;`floorUs × factor` 至少約 50ms,並先實測正確實作之大規模讀值(`obj2u8arr` 2048 塊實測 62ms,原下限 2ms×24=48ms 會誤紅).小規模讀 0 格或 1 格時上限相差數倍,短工作要以迴圈累積到數格(外審 sol #13).
- **負載試驗重現不出牆鐘門檻之失敗時,以「注入排程等待」決定性對照**: 6 個壓力行程 3 輪下改前之牆鐘測試亦 0 失敗(重現不出 274ms);以 `--import` 預載於受測函數內部之呼叫處 `Atomics.wait` 400ms(不耗 CPU、牆鐘照走),改前 6 案中 5 案紅(402～815ms)、改後 0 紅.預載之停頓次數要有上限並以呼叫之特徵(正則之 source、序列化之長度)限定,否則 mocha 自身之 `--grep` 正則等會先用掉額度.
- **mocha `--grep` 是正則**: 標題含 `+` 之子字串(`whitespace + invalid`)比對不到而 0 案,變異執行器須把「基準 0 案」判為錯誤,不可判為存活.
- **子代理清暫存會刪到主責之檔**: 子代理依「結束前清理 `./tmp/`」把整個 `./tmp/ws836/` 刪除(含主責之執行器、變異清單、打包檔),須重建;派工時寫明「只刪自己建立之子資料夾」.
- **以 tgz 取代下游之 `node_modules/wsemi` 時要保留其巢狀 `node_modules`**: 原版 wsemi 之巢狀相依(he@2 等,與頂層版本衝突者)一併刪除後,下游載入即因頂層 he@1 無具名匯出而崩潰,誤似本輪造成;先以原版跑基準可立即分辨.

## ws846 輪(2026-12-03;第 846 項,`addDay`／`addYear`／`getMonthLastDay` 與 `getTimeBetween` 起訖相同)

- **dayjs 之「年 0～99 對映為 19xx」不只在解析**: utc 模式之 `daysInMonth()`、`endOf('month')` 內部以 `Date.UTC(this.$y, m, d)` 建日期,年 0～99 一樣被對映——`0000-02` 之末日得 `1900-02-28`(年份都變了),`add(n, 'year')` 之夾取經 `daysInMonth` 而把 `0004-02-29` 減 4 年得 `0000-02-28`(0000 年為閏年).年 1～99 之閏年判定恰與 19xx 相同,只有 0000 年不同,故一般抽樣測不到.避法: 一律以 `setUTCFullYear(y, mo - 1, d)` 建 Date(`Date.UTC` 與 `new Date(y, …)` 皆對映);「次月第 0 日」即月末.
- **dayjs 本機模式之加日於整日跳過之時區錯一日**: `dayjs('2011-12-29').add(1, 'day')` 於 Pacific/Apia 得 `2011-12-31`(12-30 不存在,`setDate(30)` 被推到 31 日);夏令午夜起跳之時區(Sao_Paulo)反而不錯.所以「只把運算改回本機時間」之變異只有整日跳過之時區殺得死,多時區矩陣須讓整日跳過之日分別當來源、目的與月末(外審指出來源日與月末兩格原本漏列).
- **Git Bash 之 `TZ=<時區> node` 前綴對 `Pacific/Apia` 等無效**(子行程仍報 Asia/Taipei,只有 `TZ=UTC` 生效);多時區探測由 node 之 `spawnSync(..., { env: { ...process.env, TZ } })` 設定,並由子行程印出 `Intl.DateTimeFormat().resolvedOptions().timeZone` 核對.
- **日曆函數之第二種獨立參考解: 逐日列舉之索引**: 0000～9999 共 3652425 日依月天數表逐日列舉,`addDay(g, n)` 之期望即 `list[idx(g) + n]`,與 Hinnant 整數算法互證;單一時區窮舉 4748 萬次 `addDay`＋2922 萬次 `addYear` 約 3.5 分.參考解只供已驗證之輸入,入口檢測仍以手寫期望驗.
- **「拿掉起大於訖之檢查」是等價變異**: `getTimeBetween` 起大於訖時項數 ≤ 0,lodash `times` 回 `[]`;以隨機對拍(反序 1.5 萬次 0 差)為證,不去補一個不存在之案.
- **`iseint` 對「十進位寫法經浮點轉換恰為整數」者回 false**(`'1.0000000000000001'`、`'1e-324'`):自寫「十進位數字且 `Number.isSafeInteger(Number(n))`」會收下,既有之 `'1.5'`、`'0x2'` 類案例殺不死此差異,須專列(外審 sol 指出).
- **子行程執行器以 JSON 傳參**: 包裝物件經 JSON 變成字串,型別案例須於測試行程內直接呼叫.

## ws864 輪(2026-12-04;第 864 項〔第 849、852 項〕,時區偏移檢查、IANA 時區換算、星期與時間差)

- **Intl 之年份 0000 為「西元前 1 年」**: `formatToParts` 之 `year` 為 `'1'`、需加 `era: 'short'` 才看得到 `'BC'`;以 Intl 欄位算偏移者年 = 1 − Intl 年,否則 0000 年得 0001.0～99 年另須以 `setUTCFullYear` 建立(`Date.UTC` 對映 1900～1999,`genClockTZ` 原得 `+16655048:06`).
- **V8 之 `getTimezoneOffset()` 截去偏移之秒**(Europe/Amsterdam 1800 年實為 +00:17:30 而得 −17,本機 getter 之欄位卻含秒);要精確偏移以「本機 getter 之牆鐘視為 UTC 減時刻」求.IANA 時區之含秒偏移以 Intl `timeZoneName: 'longOffset'` 可讀到(`'GMT+05:41:16'`),可作與「欄位相減」不同取法之參考解.
- **含秒偏移之兩種輸出要分開**: ISO 字串要「字串即原時刻」(偏移取整分、欄位依之換算,使用端之回讀差即此);不含偏移之日期與時間戳要真實牆鐘(否則日界前後 30 秒內日期錯,外審 sol 以 Kathmandu 1900 抓到).
- **Node 24 之 Temporal 須 `--harmony-temporal`**,可作 IANA 換算與 disambiguation 之第二種獨立實作(探測腳本用,不入測試以免依賴旗標);其 `ZonedDateTime` 無 `getTimeZoneTransition`,轉換點以參考偏移每 12 小時取樣加二分法求.
- **ICU 之時區正規名與 IANA 不同**(`resolvedOptions().timeZone` 對 `'Asia/Kathmandu'` 回 `'Asia/Katmandu'`):斷言子行程之 TZ 已生效時,期望值亦經 `Intl.DateTimeFormat(…, { timeZone }).resolvedOptions().timeZone` 正規化.
- **拿掉判斷函數之 assertDayjs 會牽動「把例外包成結果」之呼叫端**: `timemsTZ2past`／`expire` 之 core 有 try,dayjs 不可用之例外被包成「時間轉換失敗」;須在呼叫端於 t 驗證之後自呼叫 `assertDayjs`,先後次序錯了則無效之 t 也拋錯(外審 sol 第 3 條).
- **`--no-parallel` 下有一個測試檔載入失敗即整批中止**: 修前紅之鏡像跑新函數之測試檔(模組不存在)要與缺陷測試分開跑,否則缺陷測試之紅燈看不到.

## ws867 輪(2026-12-04;第 843、845、862 項,選填回呼之呼叫錯誤承接、execCliJsonFile 之 env)

- **「採納回呼回傳之 Promise」要區分「回傳」與「拋出」**: 把 `output = err` 之後以「值是原生 Promise」判定採納,會讓同步 `throw new Promise(() => {})` 永遠懸置(本輪外審抓到);須另以旗標記「cb 正常回傳」.另 `pm.reject(promise)` 不採納 Promise,故 reject 分支須自行掛處理.
- **以自有索引鍵偵測 Proxy 少報 `length` 時,鍵須同時小於 2^32-1**: `arr[4294967295] = 1` 為一般屬性不改 `length`,只比 `>= n` 會誤拒真陣列(本輪自引之回歸,外審抓到).
- **async 回呼被當政策回呼消費時有兩層問題**: 拒絕無人承接,且回傳 Promise 之值是 truthy／`NaN`;只處理拋錯不處理這兩者就是漏做.
- **測試自行收集 `unhandledRejection` 時,被拒之 Promise 須在被測呼叫內建立**:於迴圈外先建好,第一輪就被收集到而假紅.
- **變異含「不掛處理器」者會使測試懸置**:子行程時限先到而無摘要行(未判定),把該變異限定到不會懸置之案組(`--grep`).
- **用 Node 子行程探瀏覽器行為不足**:政策回呼之重拋於真瀏覽器是 `pageerror`,以 headless chromium 加 UMD 一次驗(playwright-core 之 `chromium.launch({ headless: true })`).

## ws867b 輪(2026-12-04;第 867 項續與第 868 項,陣列 Proxy `length`、execCliJsonFile 選項轉交、時刻字串)

- **為守門抽共用「讀一次再複製」之 helper 會改掉三種既有行為**: 偽稱 Array 之物件被複製後 `some` 可用而改走合併(原為 TypeError、不刪檔)、元素全部先讀完才啟動轉換、合併中變動之陣列改依快照;守門應只回「可信長度或否」,元素仍照原順序、原寫法走訪(三者皆為本輪自引、外審抓到).
- **同類掃描之判準要含「照 `length` 展開或傳給子程序」**: 只掃非同步任務流程會漏 exec 家族之 `args`／`requests`(「已檢核範圍」不等於同形已處置:少報與小數仍放行).
- **`isearr` 讀 `length` 兩次**: 判型與檢核之間讀得不同值的 Proxy,須在檢核處另拒讀得 0(`isearr` 讀得非 0).
- **回呼後才讀檔者,路徑基準要在啟動前定案為絕對路徑**: 選項轉交(`validate`)或既有 `onProgress` 內改工作目錄,原讀到別處之檔.
- **子程序之「不啟動」案不以 `NaN` 長度實跑修前版**: `node` 空參數啟動而等 stdin,案子懸置;用少報(1)與小數(1.5).
- **清理既有 Promise 標記之迴圈要逐元素包 try**: 一個元素之 getter 拋錯會中斷其後之標記並把拒絕值換成 getter 之錯誤.

## ws867c 輪(2026-12-04;第 874 項,`time2msTZ` 候選回驗)

- **候選回驗可整併成「四個取樣值與前提一致」之判定,不增取值次數**: 空窗推移後之時刻即兩候選時刻,其偏移在候選回驗時已取得;分開逐 disambiguation 驗推移,會漏「有相符候選而另一取樣為第三偏移」(`'reject'` 亦回值).
- **「只查一側」之變異需要「僅一側回讀不符」之案**: 兩側同時不符之合成時區殺不到拿掉任一側之變異(本輪首跑 1 項存活,外審再指出重疊分支兩側同缺).
- **「取樣型別」不等於「實際轉換次數」**: 中間偏移段不被取樣時,兩次轉換可呈現與單一空窗相同之四值(外審實例);固定取樣只能保證「看得出者拒收」,文件與測試之敘述須寫明,不寫「兩次以上轉換一律拒收」.
- **合成時區之偏移注入點**: `time2msTZ` 經 `_tz` 預設物件呼叫 `zoneOffsetMs`,測試暫換該屬性即可注入偏移表;要走真正取值路徑時改偽造 `Intl.DateTimeFormat` 之特定時區名(格式器以名稱快取,名稱須為本案專用).
- **全部 IANA 時區轉換點枚舉**: 每 6 小時取樣、偏移改變即二分至秒,418 時區 1849～2101 約 14 分(低優先權單執行緒);對拍 72 萬牆鐘 4 模式約 2 分.

## ws885 輪(2026-12-04;第 885 項,`pseudoRandom` 之 MT19937 修正)

- **標準演算法須以公開測試向量驗,舊測試只斷言當時輸出時缺陷可長年為綠**: `mag01 = new Array(0x9908b0df)` 使扭轉漏 `MATRIX_A`,全部既有測試為「現狀指紋」而綠;使用端以統計粗查才發現.
- **CPython 之 `random` 即 Matsumoto 原 C 實作,可作第三方參考**: `random.setstate((3, tuple(init_genrand 之 624 字) + (624,), None))` 後 `getrandbits(32)` 即 `genrand_int32`;`random.seed(int)` 即 `init_by_array`(整數依 32 位元由低至高切成 key).不需 numpy.
- **範圍函數取 `[0, 2^32)`／`[0, 2^32-1]` 即回原始 32 位元值**,可直接以公開參考值斷言各層,不必重寫換算.
- **排序鍵之 off-by-one 於小範圍可能恰得同排列**: `[0, 9]` 之 seed 5489,鍵取 `floor(u*10)` 與 `floor(u*9)` 排列相同,變異存活;須以大量並列鍵之案(101 個值全取)並斷言鑑別前提.
- **首個輸出約半數種子不受影響**(取決於 `mt[1]` 之最低位): 以「首值」比對新舊之案(如 seed 123)修前亦綠,修前紅須看序列.
- **批次重算 JSDoc 範例值時,比對規則要列出「未被比到之 `// =>` 行」**: 只認行尾為值或 `(預設…)` 之規則漏掉行尾另有括號註解之一行,舊值留下(外審抓到);校準(在舊碼上全部相符)不會暴露沒被比到之行.
- **缺陷的後果要查到長序列,不停在「與標準值不同」**(ws885b,#294 指出): 首輪只比前段與固定長度之統計,沒查週期;缺 `MATRIX_A` 之扭轉使任何種子約自第 12,050 個起週期 7,264,`random()` 這類行程共用之串流因此重複.偽隨機之檢查窗取 10 萬以上,並數相異值、查週期;嚴重度與下游影響隨之改寫.
- **缺陷版之參考變體可核對 oracle 忠實度**(提出端之作法): 把自寫 oracle 之串流換成缺陷變體,跑舊原始碼應全綠(直接用公開值之案除外),證明 oracle 之換算公式忠於被測之 wrapper.
- **`git apply` 套用提出端之 patch 到 `./tmp` 之副本**: `git archive` 之換行要依 patch 產生端(npm 包為 CRLF)選 `core.autocrlf`;用 `--directory=<副本相對路徑>` 於 repo 根套用,先 `--check`.

## ws907 輪(2026-12-04;第 907、903 項,`pmRetry`、`isPidAlive`、`execProcessList`)

- **Windows 之 `process.kill(pid, 0)` 對非 4 倍數之 PID 會回成功**(系統捨去低位):實測本行程 PID+1、+2 皆「存活」、5 回 `EPERM`(即 4 之 System).只對實際取得之 PID 有意義,寫進 JSDoc,不要自行改判(系統未保證 PID 恆為 4 倍數).
- **PowerShell 輸出含非 ASCII 之值**:不設 `[Console]::OutputEncoding`(受限語言模式拒絕),改以 `([int[]][char[]]$s) -join ','` 輸出 UTF-16 碼元,受限語言模式可用,JS 端 `String.fromCharCode` 還原.
- **`env LC_ALL=C ps …`** 比改子行程之 env 省事,且 `lstart` 可由 `Date.parse` 解析;BusyBox `ps` 不支援 `lstart`.本機無 Linux 時以斷網容器之現成映像取真實輸出當夾具.
- **變異讓流程永遠等下去者**(如上限判斷改 `<=`、存活恆真)以 `--bail` 單獨跑,否則整批卡在每案之時限而判「未判定」.

## ws917a 輪(2026-12-07;第 917 項,`fsIsSameFile`、判定函數之 `followLink`／`minSize`、lstat 錯誤回 false、暫存名截短、`isPathInside` 之 `opt.real`、`chkPath` 之 `opt.file`、`fsCreateFolder` 之 `followLink`、`fsEnsureBins` 之 `rejectText`、原子寫入之 `createParent`)

- **外審修正晚於 mutcheck 者,修正之新行未經變異**:外審與 mutcheck 並行時,修正先寫在 `./tmp/<案>/staged/`(mutcheck 跑期間不動 src 與所選測試檔),結束後才複製回 src;複製後對受影響之組**重跑一次完整 mutcheck**(新輸出夾),不能拿修正前之摘要當交件證據.
- **修前紅可用 mutcheck 輸出夾之 `orig/src/`**(變異前之原檔):換入 src 跑新測試、`finally` 還原並以 sha256 回驗;工作樹已含本輪前半之改動時,比 `git show HEAD` 準.
- **`getOptReader` 之警告以 tag＋鍵於行程內去重**:斷言警告之案先 `parseNumOpt.resetWarned()`(`import parseNumOpt from '../src/_numOpt.mjs'`),否則前一案已警告過而本案收不到,結果依案序而變.
- **`keys` 預讀(快照)之鑑別法**:opt 帶 `get debug() { this.<鍵> = … }`,讀 debug 時改寫被快照之鍵,斷言判定仍依原值且該鍵只讀一次;刪掉 `keys` 之變異即紅.快照案須直接傳 opt——測試包裝以 `{ ...opt }` 展開會先呼叫存取器,使快照案失去意義.
- **存取器拋錯之測試要算進前置之讀取次數**:注入 path 之 `sep` 於 `isPathModule` 已先讀一次;門檻取 `n > 1` 時拋錯落在「退回平台 path」之分支,新舊碼皆綠;改 `n > 2` 才落在被測之讀取.寫「第 N 次讀取才拋」之替身前,先數被測函數之前有幾次讀取.
- **非嚴格之內部輔助直接單元測**(`sameOfStats`、`sameFileOf` 之 `strict: false`):只經對外函數間接測時,對外函數之前置分支(路徑字串相同、具名管道)會遮住部分變異.
- **同步無窮迴圈之變異**(截短迴圈之條件改反)以 `--bail` 跑,測試本身於子行程推導並設逾時,使同步卡死以逾時現形而不懸置測試行程.
- **`opt.real` 之 posix `..` 不可先字面消去**:`path.resolve('/b/link/../x')` 先消去 `..` 而得 `/b/x`,但作業系統先跟進 `link` 再取上層;posix 保留原字串、由實際位置逐段解析,Windows 之路徑正規化本即在解析連結之前字面消去,故可先 resolve.
- **懸空連結不是「不存在之名稱」**:`realpathSync` 回 ENOENT 而 `lstatSync` 取得者為懸空連結,寫入會經連結落於他處;判定落點之函數須 fail-closed(拋固定訊息),不可把它當不存在之尾段接回原處.
- **報告引用之測試行號在最後一次改測試檔之後才定稿**:`eslint --fix --fix-type layout` 會把單行之 `{ a; b }` 拆成多行,其後各案之行號整批位移;先寫好之站點表、追溯表依舊行號即全錯.定稿前以「引用當時之快照之案名 → 現檔之同名案」對應(同名多處者人工確認),不以行號差推算.
- **mutcheck 以 `--max` 抽樣之組須補全量**:抽樣未選中之候選不在存活表內,「0 未處置」不涵蓋它們;時間許可時以 `--max 200` 補跑全量(本輪 g4 為 80/103),並另立輸出夾,處置照初跑.

## ws917b 輪(2026-12-07;第 917 項 b 輪,`opt.random`、`getOptReader` 不經 `cint`、`getEnvValue` 之 `keepUndefined`、`.part` 暫存名截短、第 912 項之文件)

- **「未給時逐位不變」以子行程換掉亂數來源再對拍**:`randomIntsNdpRange` 經 lodash 取 `Math.random`(載入時取得)、`randomIntRange` 經載入時以時鐘播種之 `random`;於**載入被測模組之前**把 `Math.random` 換成可重設、計次之決定性序列,並把 `Date.prototype.getTime` 固定,才能比對輸出與耗用次數(執行器 `test/tools/randomDefaultRunner.mjs`).修前修後之直接對拍另以雜湊整串輸出與耗用次數,先以 4 種變異(鉗制、順序、多取一次、換算式)驗工具.
- **中段輪之變異範圍要相對於本輪起點,不是 HEAD**:工作樹含前輪未提交之改動時,`mutcheck` 之 `--base` 只收提交;以本輪起點之快照與現檔求改動行(`git diff --no-index -U0`)組成 `--at` 清單,才不把前輪之行混入.
- **變異之存活常揭露新寫之死碼**:部分 Fisher–Yates 之 sparse 路徑原記「第 i 位換入之值」,刪之而測試全綠——第 i 位於本步之後不再被讀,是死寫入;刪除後 Map 至多 k 筆.兩條輸出相同之選路(陣列／Map)之門檻變異,以「兩路同值」之測試加上「可指定門檻之參數＋子行程以極大範圍觀察選路(陣列路徑拋 RangeError)」殺之;門檻常數本身以 JSDoc 所載之值斷言.
- **以給定之產生函數釘住預設參數**:`randomIntRange()` 之預設範圍原只能以「值在範圍內」斷言(預設改壞仍綠);給 `opt.random: () => 0` 與 `() => 1 - 2 ** -53` 即可決定性地斷言兩端為 0 與 100.
- **新訊息須過 V19 之掃描守門**:`msgV19.test.mjs` 掃 src 內 `Error('invalid <名>: …')` 須接 `must `;`'invalid vend: vend - vstart + 1 must be …'` 於受影響測試首跑即紅,改為 `'invalid vend: must make vend - vstart + 1 a safe integer'`.新增拋錯訊息前先 Grep 守門測試之正則.
- **Git Bash 之 `grep -c $'\r$'` 數 CRLF 不可靠**:同一批檔一次全數相符、一次全為 0;改以 node 讀 latin1 數 `\r\n` 與 `\n`,並與本輪起點之快照對照.
- **打包量測要用 wsemi 自身之 rollup 設定且每函數一個最小入口**:`sideEffects` 旗標對「靜態可達」之模組無效(0 位元組差);帶入診斷鏈之原因是 `getOptReader` 經 `cint`,而 `j2o`／`o2j`／`cint` 之診斷出口屬其 `logDetail`／`funLog` 契約,不改行為即拆不掉.
- **截短類之名稱推導要查「截短後恰等於原名」**:暫存名「只保留目標名之開頭、再接尾段」,當目標名本身不超過上限而恰以本次之尾段結尾時,截短結果就是目標名——暫存檔即正式檔(外審以固定亂數重現).逐長度、逐字元類之測試全綠也抓不到,因為它們的目標名都不以尾段結尾;凡「截短＋接尾綴」之推導,另加「結果 ≠ 原名(不分大小寫)」之守門與一案.
- **抽出共用函數時,呼叫端已取得之環境值要以參數傳入**:把 `tmpNameOf` 自 `_fsSafe` 搬出供下載 Core 共用時,其內直接讀 `process.platform`,而下載 Core 原本以 `get(globalThis, 'process…')` 容許無 `process` 之環境;共用後 Core 於開檔前即失敗.搬移「原樣不變」只對原呼叫者成立,新呼叫者之前提(平台、pid 之取法)要逐項對照,能傳入者以參數傳入.
- **同一族函數之新選項,其前置檢查要兩邊一致**:`randomIntsNdpRange` 給了 `opt.random` 時檢查個數為安全整數,`randomIntRange` 卻沒有,外審指出後補上;新增同一選項於多個函數時,逐項列出各函數之檢查與錯誤訊息並排比對.

## ws920a 輪(2026-12-08;第 920 項,`chkValue`／`chkValues`、移除 `verifyValue`、`j2o`／`o2j`／`cint` 拆核心、`maskDiagErr` 原型存取器、第 982 項根資料夾重驗)

- **持續失敗之替身證不到「一時失敗」之缺陷**:`fsSyncFolderCore` 之子資料夾取狀態「每次皆 EPERM」之案於修前版亦 reject(其後之連結核對先拒),修前紅不成立;外審所指為**一次性**失敗(列舉時取不到、其後又取得).替身另給「只失敗一次」之模式才重現刪除與寫入;寫 fs 失敗之替身時,持續與一次性兩種各一案.
- **判定函數對任何錯誤皆回否者,不可在其否之後再補查**:先 `fsIsFolderCore` 回否再 `lstatSync` 查錯誤碼,一次性之失敗於補查時已恢復而查不到;嚴格模式改為只取一次 `lstatSync` 並自錯誤碼判定.
- **`util.types` 之 fallback 須先擋原始值**:`Number.prototype.valueOf.call(1)` 成功,以內建 `valueOf` 之品牌檢查判包裝物件時,原始值會被判為包裝;fallback 先回 `typeof v !== 'object'` 為否.兩路以同一組值(原始值、包裝、跨 realm 包裝、Proxy、一般物件)並排比對.
- **mutcheck `--rerun` 未給 `--test-files`／`--test-cmd` 即每個變異跑 `npm test`**(本庫約 137 秒/變異),背景時限內跑不完;中斷後以 `--restore <輸出夾>` 還原並回驗,再以 `--test-cmd` 或 `--test-files` 重跑剩餘之 id.
- **外審修正使行位移後,`--rerun` 對不上原 id**(以檔、行、欄、運算子對應,判為 gone);改以 `--at <檔:現行行>` 對同一段重產全部變異,報告以舊 id → 新結果對照.
- **原型鏈之走訪有上限時,超過上限要視為「需處理」**:走訪 32 層未到 null 即停,若以「未見存取器」放行,第 33 層之 getter 不被檢查;上限外一律 fail-closed,並以 32 層與 31 層各一案守住.
- **mutcheck 之 `--test-files` 須含直接 import 被變異檔之全部測試檔**:只挑「本輪改動之測試檔」時,既有測試能殺之變異會假存活(ws920a 之 M246、M253 只因清單缺 `test/fsLevelLimitOpt.test.mjs`);組清單前先 Grep `../src/<被變異檔>'` 列出全部 import 者.
- **載入時取得之模組常數(如 `util.types` 之探測)要測其每條退回路徑**:同一行程內模組只載入一次,改不到 `globalThis.process`;以子行程(`test/tools/chkKindProbeRunner.mjs`)逐案換 `process` 或 `getBuiltinModule` 後以帶查詢字串之網址重新載入,讓「被採用之假 types 對任何值皆回 true」與品牌檢查之結果可分辨.

## ws920b 輪(2026-12-08;第 920 項 b 輪,`isb64` 之 `padded`、`genTmpFilePath`、`genErr`、`strOneline`、`fsRealPath`／`fsRealPathCore`、`timeTZ2ms`,第 923 項③、第 993 項之文件)

- **外審要求之防護落在共用模組時,改加在新呼叫端**:`_fsRealLocation` 自 `_fsOverlap` 抽出供 `fsRealPathCore` 共用,外審指出注入之 `dirname` 不往上會使其迴圈不止;初修改了共用模組,重讀任務書「`_fsOverlap` 逐位不變」後改為 Core 以包裝之 `dirname`(不往上即回原值,使原有之 `up === cur` 終止)傳入,共用模組還原至審查時之快照(`cmp` 逐位相同).
- **以「兩個基準解析結果相同」判絕對路徑,基準須深於路徑所能消去之層數**:`path.resolve('/a', s) === path.resolve('/b', s)` 對 `..`、`../x` 為真(兩者皆消去至根),注入之 `realpathSync` 回相對路徑即被放行;改以 `'/a' + '/x'.repeat(s.length)` 為基準(每個 `..` 至少 2 字元),與 `isAbsolute` 於 win32、posix 共 48 種寫法逐筆相同.此缺陷由「等價」變異之證據腳本逐筆跑出(預期全等,實得 10 處不同),不是由測試抓到——變異之等價判定一律以腳本實跑,不只推論.
- **`path.resolve('\\?\C:\')` 回 `'\\?\C:'`(去除尾端分隔字元)**:去除 `\\?\` 前綴後只剩 `C:`(磁碟相對),須補回 `\`;正則須同收有無尾端分隔字元兩種寫法.
- **含「往上至根」「續解連結」迴圈之函數,變異可造成同步無窮迴圈**:`mocha --parallel` 下整次逾時(timeout-sync,逾時不算殺);於該測試檔首位放子行程限時(`spawnSync`,10 秒)之守門案,並以 mutcheck `--bail`(附 `--no-parallel`)跑,real、tmp 兩組之 timeout 由 3、5 降為 0.
- **任務書子項限「只補測試與文件、行為不變」者,外審於該函數指出之缺陷不改碼**:第 923 項③之 `_maxminsLimits` 讀取拋錯外拋原錯誤一事,初修後還原(與修前逐位相同),列需裁示並附可直接套用之改法.
- **本輪新增之測試檔須過 lint**:既有測試以 `/* eslint-disable no-new-wrappers */` 標明刻意之包裝物件;字串內之不可見字元(U+2028 等)改以 `\u{…}` 跳脫(eslint 之 `no-multi-str` 把 U+2028 當換行).以腳本改寫時,腳本內之字元以 `String.fromCodePoint` 取得(Write 工具會把四位之 `\u` 跳脫解碼成字元本身,正則內之 U+2028 即成語法錯誤).

## ws920c 輪(2026-12-08;第 920 項 c 輪,`sanitizeFileName`、`isHttpUrl`、`encodeRfc5987`、`getCsvStrFromData` 之雙引號、`fsRealPathCore` 之 `\\?\UNC\…`)

- **`path.win32.resolve` 對 UNC 之兩個陷阱**:`\\?\UNC\srv\share\…` 之根被視為 `\\?\UNC\`,故 `..` 可消去至分享根之上(須於解析**之前**改寫為 `\\srv\share\…`,事後去前綴無效);只有伺服器名之 `\\srv` 被解析為目前磁碟之本機路徑 `C:\srv`(缺分享名者不可改寫).
- **去尾端字元不用 `/ +$/`、`/[. ]+$/`**:大量該字元後接其他字元時為平方時間(16 萬字元約 8 秒),以迴圈自尾端往回走.
- **比對兩版之警告訊息前先 `getOptReader.resetWarned()`**:同一 tag、鍵每行程只警告一次,不清除則先呼叫者收到、後呼叫者收不到,等價變異之比對腳本因此誤報 1 案差異(差異隨呼叫順序換邊).
- **`getOptReader` 之 `keys`、`use`、固定 `platform` 之變異不會被回傳值測到**:分別以「存取器記錄讀取順序」「超過 `use` 上限時之警告訊息」「暫時改寫 `process.platform`」三種案例擊殺.
- **長時間之唯讀審查派 opencode,只靠提示詞禁用 shell 不夠**(skill[dispatch-opencode] 所列二擇一之前者):提示詞已寫明不得呼叫 shell,模型仍自行呼叫 `echo noop`,`bash: ask` 自動拒絕後整個工作階段結束(15 分鐘無任何產出);改帶 `continueLoopOnDeny: true` 重派即成,收回後自行核對內容(金絲雀、逐條依據).

## ws1208 輪(2026-12-08;第 1014、1012、1013、1009、1010 項,遮罩副本之標準欄位、缺分享名 UNC 與遠端管道、CSV 非字串格、`interp1`、`fs*Core` 讀相依)

- **把外來值抄進「本次之快照物件」時,快照要無原型**:以 `{}` 承接者,缺漏之鍵讀得 `Object.prototype` 上之值;且原型上有不可寫之同名屬性時,指定值即拋 `Cannot assign to read only property`.用 `Object.create(null)`,各鍵於 `try` 內直接讀寫.
- **把各處之選項讀取集中為一支函數時,讀取順序會跟著變**:原本先讀行為旗標、後讀相依者可能對調(存取器有副作用時回傳通道改變).改寫後以「記錄用存取器」逐檔比對新舊之讀取序列,不只比回傳值.
- **述詞之變異會讓走真管道之案掛住(逾時不算殺)**:「可否寫入本機管道」之判定另加一案以只記錄之注入 `fs` 驗放行,變異即以斷言失敗被殺,不必碰實際管道.
- **補案要先確認它真能分出兩者**:深度上限之補案第一版只比「是否拋錯」,變異照樣存活;改為斷言超過上限之值是否為複本(非同一參照)且與自有屬性之結果相同.

## ws1043b 輪(2026-12-09～10;第 1043 項批 1,結果物件型 fs 函數之診斷出口、建立資料夾之回傳檢查)

- **把「回結果物件」之內部呼叫改成「拋原錯誤」時,先把修前那條路徑之全部前置判定原樣搬過去**:`createFolderRaw` 初版只判「已為資料夾否」即 `mkdirSync`,子集 61 案紅——修前經 `createFolderWith` 時,空字串與無效路徑(上層推導為工作目錄或根而得 `''`)、具名管道皆不建立;「已為資料夾」修前先以 `lstatSync` 判實體資料夾,只注入 `lstatSync` 之 fs 替身下,先以 `statSync`(跟進連結)判定即與修前不同.修法:無效或空路徑、管道略過 → 先實體後跟進連結 → `mkdirSync`.
- **「每次失敗只出一次診斷」靠單一淨化點**:內層(遞迴走訪、建立上層、讀寫之 with 函數)一律拋原錯誤或回未淨化之值,只在最外層之 catch 經 `toResultErrorDiag`;走訪樹之函數把 rel 帶在走訪狀態上,catch 時取當下之 rel,事前核對(重疊、連結走訪、`funSkip` 讀取)之 rel 為 `''`.
- **夾具改變失敗點時,保留原覆蓋另立新案**:目標之上層為檔案之舊夾具,修後失敗點由寫入流移到建立資料夾(ENOTDIR、不開串流),原案所驗之「寫入流 EISDIR 時兩端串流皆關閉」即失去覆蓋;舊案改夾具(目標檔名為既有資料夾)保留串流之覆蓋,新夾具另立一案驗新碼.
- **修前紅以 HEAD 之 src 鏡像跑新測試**:新測試含原始碼掃描與新匯出(`createFolderRaw`)者,鏡像上之紅分「功能紅」「匯出不存在紅」「掃描對修前碼紅」;預設靜默與非原生不出等行為保持類之案修前即綠,報告中分列.
- **審查副本要在變異批次開跑前建**:mutcheck 就地改 src,外審若讀工作樹會讀到變異碼;先以 `git ls-files` 加未追蹤之新檔複製審查副本,差異檔以 HEAD(`git show`)與審查副本產生,不讀批次期間之工作樹.
- **外審要改 src 時,先中止進行中之 mutcheck 並以 `--restore` 回驗**:批次就地改 src,中途改碼即與變異互相覆蓋;以 `taskkill /F /T` 終止後跑 `mutcheck --restore <輸出夾>`(sha256 回驗,本輪 28 檔還原 0 失敗),再以 `diff -rq` 對審查副本確認 src 未殘留變異;批次結果作廢,於最終碼重跑.
- **「先判定、後淨化」各讀一次錯誤之欄位即有兩次讀取之落差**:`code` 為 getter 時判定與淨化可得不同值,含路徑之原錯誤因而進入回傳.出口類之包裝一律「先組回傳值、以回傳是否為新建之物判定是否出口」,欄位只讀一次;同理,opt 之一般物件判定(`getPrototypeOf`)每做一次即多一個可被 Proxy 改答之點,Core 只判定一次,相依與快照出自同一結果.
- **內層把原生錯誤淨化後再拋出,外層之診斷就只剩碼**:不改內層之回傳(結果同修前)而以 WeakMap(淨化所得之 Error → 原錯誤)接回原錯誤,外層經同一淨化點時取出;比改內層為拋原錯誤模式更不易改變修前之結果(改為拋原錯誤會使內層原有之說明字串分支變成原生碼).
- **把「丟棄結果後照常繼續」改為「失敗即拋」時,逐站對照 HEAD 其後之判定**:修前建立失敗被吞後,其後之固定訊息判定(同一目錄項、來源不再是資料夾)照常執行;改為立即拋原錯誤即改變這些情形之回報種類.修法為建立失敗時先跑該判定再拋;以 HEAD 鏡像跑同一案確認預期即修前行為.
- **掃描「結果是否被丟棄」須先越過包裝**:只看呼叫之直接父節點時,`f?.()`、`a && f()`、`a ? f() : 0`、`await f()`、宣告後從未引用之 `let r = f()` 皆被誤判為使用;先往上越過可選鏈、await、邏輯右運算元、條件分支、逗號末項,再判父節點,並以宣告所屬範圍內有無引用判未使用之變數.
- **同一實作換到 N 個呼叫點,逐站以「改回修前」之變異驗接線,不靠抽樣之 mutcheck**:`createFolderRaw` 換入 12 站,測試只在 5 站驗了碼(子資料夾、寫檔、下載),mutcheck 抽樣 150/559 只碰到其中 1 站之 `catch` 才現形;以 `mutcheck --custom` 把各站包成 `try { … } catch (e) {}`(修前之丟棄)逐站跑,7 站存活.補表驅動之各站案(注入之 `mkdirSync` 對須建立之上層首次拋 `EPERM`——其後之原生操作於上層不存在時得 `ENOENT`,兩碼可分;子資料夾之步驟只在首次拋,使修前行為於其下之檔案步驟建成而成功)後 12/12 轉紅.
- **注入替身才走得到之分支,mutcheck 之存活多半是「沒有案走到」而非等價**:`fsCopyFolderCore` 之「非字串目錄項」分支只在注入之 `readdirSync` 回非字串、注入之 `path` 收之時可達,10 項變異(同步 4、非同步 6)全存活;以 `Object(name)`(String 物件)為項目、`path.resolve`/`join` 先轉字串之替身,斷言子層之 `rel` 恰為 `'sub/b.txt'`(原始字串)即全殺.
- **「他行程改動」之競態案要選在「只有該道檢查擋得到」之時點**:目標根被換成連結之既有案於下一個建資料夾之步驟即被擋,檔案步驟之同一檢查(`guardTar` 之 guard)拿掉亦全綠;把換的時點移到「下一個項目是檔案」(以建立目標子資料夾為上膛、走訪到來源之檔案之 `lstatSync` 時換)才鑑別得出.

## ws1043c 輪(2026-12-10;第 1043 項批 2,Safe 6 對與原子寫入 2 對之診斷出口、getDiag 共用出口兩項)

- **改共用出口之行為前,先 Grep 語料與案例表**:`getDiag` 之 console 改為至多一次(B07)前未查 `src/_diagCases.mjs` 之語料,其中 O08、O26 釘住修前之「拋錯後再以 `'(unprintable)'` 寫一次」,至子集首跑才紅;語料、案例表與測試同為釘住行為之處,改行為前一併 Grep 其字面(此例為 `'(unprintable)'` 與 console 之呼叫次數).
- **以展開(`{...o}`)複製 opt 會呼叫其全部 getter**:要驗「每鍵只讀一次」之案,不可在測試或包裝內先展開 opt;以帶計數之存取器直接傳入,斷言各 getter 之呼叫次數.
- **在 `Promise.prototype.then` 之前暫設自有 `constructor: undefined`,即可避開使用端之 `constructor` getter 與 species**:依規格,`SpeciesConstructor` 讀到 `undefined` 即取預設之 `%Promise%`,不再讀 `Symbol.species`;只在 `util.types.isPromise` 確認為原生 Promise 時才定義屬性(不對 thenable、Proxy 寫入),掛上後以原描述子還原(原無者刪除),自有 `constructor` 不可設定或物件不可擴充者放棄.
- **OpenCode 之審查者以 bash 讀檔被自動拒絕即整個工作階段結束**:唯讀提示詞寫「只用 Read/Grep/Glob」仍可能呼叫 bash(本輪 `grep -n` 讀差異檔),結果為 `errorType: 'denied'`;派工加 `continueLoopOnDeny: true`,收回後於事件流查有無拒絕並以金絲雀驗讀檔.
- **有 4 小時上限之輪次,mutcheck 與外審並行時以變異範圍限縮重跑**:審查副本先建(批次就地改 src),外審之修正若改 src,只對改動之行以 `--at` 或 `--rerun` 重跑受影響之變異,不整批作廢.
- **「初值未被讀取」之存取器哨兵,輸出不經 console,且每欄分開驗**:本輪以 `console.error` 印哨兵,`fsDiagOut` T12 中檢查「無多餘 console 輸出」之 4 案抓到哨兵自身之輸出而判 killed;拆開後才知全部讀取皆來自 `join`(檔案之清除會把 `st.join` 傳給 `removeEntry`,只是不用)——「讀取但不使用」之欄改以「被呼叫即印」之函數為哨兵.哨兵另須以正向對照(故意設在會被讀之欄)證 log 收得到,否則「0 次」不算數.
- **外審修正移入後,mutcheck `--rerun` 以「檔|行|列」對應前次變異,行位移者判 gone**:移入會改行號之修正前,先對受影響之存活／逾時者跑完 `--rerun`;來不及者以變異鏡像(`src`、`test` 自未被變異之副本複製,不自正被 mutcheck 改動之 repo 複製)重現同一變異.

## ws1081 輪(2026-12-13;第 1081 項,`getOptReader` 之 `rd.enum`／`rd.strictEnum`／`rd.strictPath`、`check` 非函數拋錯、`iseint` 之 `listenPort`、`fsGetEntryKind`)

- **被廣泛匯入之內部模組(如 `getOptReader`)新增靜態匯入前,先畫匯入閉包**:`rd.strictPath` 經 `_chkPathMsg → _fsLink` 取受保護路徑判定,而 `_fsLink` 之匯入鏈回到 `getClearPathName → getOptReader`,形成循環;Node ESM 只在模組層級使用時才會報錯,故全部測試皆綠,**只有 rollup 打包時之 `Circular dependency` 警告抓到**.處置:把判定獨立成無相依之 `src/_fsProtected.mjs`(逐位元組搬移,原模組改匯入並保留匯出),並加匯入閉包守門測試(`test/getOptReaderEnumPath.test.mjs`: 釘靜態匯入閉包之檔數、無循環、不含重型模組).往後凡被 `getOptReader`、`isnum` 這類基礎函數匯入之共用判定,先以 rollup 打一次該基礎函數之 UMD 看有無循環警告與位元組變化.
- **樹搖會掩蓋「多拉了什麼」**:新增一條匯入後,各打包產物之增量不一(`getOptReader` +8790、`getEnvValue` +8798、`pmKeyMutex` +3475、`fsIsFolder` +3372、`fsDeleteFileSafe` +2860、`chkPath` +1237 位元組);主因是 `isFileName` 取 lodash-es `get`、另拉 `_chkFsPath`／`_winDevName`.測試與 lint 看不到此成本,須在動工時量(已列回饋: `isFileName` 改原生讀 opt 可再省約 5KB).
- **對 HEAD 比 passing 與 pending 之快照,不用 `git archive` 還原**:本專案 `core.autocrlf=true`,工作樹 696 檔為 CRLF、340 檔為混合行尾(`git ls-files --eol` 之 `w/crlf`、`w/mixed`),`git archive` 只給 LF,釘雜湊與讀原始碼之測試(契約案例表雜湊、`lowerFind` 之 `RE_CTL` 字面)於快照一律假紅;依 `w/` 欄補 CRLF 對混合檔無效.正解:`src`、`test` 與 `package.json` 取動工前建立之位元組鏡像(`tmp/<案名>/pre`),其餘已追蹤檔取現工作樹,本輪已改之文件取 `git show HEAD:` 並依現工作樹之行尾轉換,最後建 `node_modules` 之 junction(清除前須先拆連結再回驗目標完好);作法腳本見該輪暫存檔,通則已列回饋.
- **`getOptReader` 之警告以 `parseNumOpt.warnOnce` 於行程內去重**:同一(tag、鍵、訊息)之警告在同一行程只出一次,測試要斷言「會警告」須先 `parseNumOpt.resetWarned()`,且被測值用物件而非字串(字串值之訊息會因去重而被前案吃掉).
- **Windows 之檔案符號連結需開發人員模式**:本機建真實檔案符號連結得 `EPERM`,`fsGetEntryKind` 之「符號連結」案改以記憶體 fs 替身(`test/tools/memPathFs.mjs`)與資料夾 junction 驗,真檔案連結之案刪除(未於本機實跑).
- **新增 `fs*Core` 對外函數時,結構守門測試各有一份登記**:`test/fsDepsFailClosed.test.mjs`(`fs*Core` 之檔數與配對數,本輪 40 檔、71 對)、`test/fsInvalidPath.test.mjs`(無路徑參數者之排除表)、`test/jsdocFixes.test.mjs`、`test/msgV19.test.mjs`;`src/index.mjs` 以 `node toolg/gPackageIndex.mjs` 重產.動工前先 Grep 這四處之「檔數」字面,免全套首跑才紅.
- **三態旗標由唯一呼叫者傳入,以變異驗**:`kindOne` 之第三參數 `st`(`{ failed, err }`)只由 `fsGetEntryKindCore` 傳入,刪除流程(`removeEntry`、`targetKind`)不傳而維持 fail-closed 歸 `'link'`;測試須含「注入之 fs 於第二道核對出錯」兩個走向(公開版回 `{ error }`,刪除流程歸 `'link'`),只測一邊時把旗標接線拿掉之變異會存活.
- **對不可信陣列取快照,不用 `slice`、`concat`、`map`、展開以外取 `constructor` 者**:這些方法新陣列之建構器取自該陣列之 `Symbol.species`,陣列子類可令其回傳不可寫之物件(如 `Object.freeze({})`),使合法清單被拒;改以索引逐一取元素於字面量 `[]`(`L[i] = list[i]`)。外審 B 以此抓到 `rd.enum` 之快照缺口;測試須含「子類之 `species` 回傳凍結物件」與「一般子類」兩案.
- **注入之 fs 回傳「非預期型別」時,不可歸入任一正常結果**:`lstatSync` 回 `null` 與「不存在(以拋出 `ENOENT` 表示)」同值而分不出,`realpathSync` 回 `undefined` 既非「位於原處」亦非「位於他處」;一律視為核對出錯(拋固定訊息之 `TypeError`,公開版回 `{ error }`、刪除流程維持 fail-closed 歸 `'link'`)。測試要含這兩種回傳於目標與上層各一次.
- **結構守門之解析器要自測盲點**:`test/getOptReaderEnumPath.test.mjs` 之匯入閉包守門最初只認單引號 `from '…'`,外審植入 `import "./getOptReader.mjs"` 即漏;改為 `depsOfSource`(單雙引號、`export … from`、多行、裸匯入),並以「匯入解析之盲點自測」逐形釘住;`kindOne` 呼叫站點守門之參數正則 `[^()]*` 對含括號之引數不匹配,改為計「無法解析之呼叫」並斷言為空.
- **Windows 真 fs 之路徑形態實測(2026-12-13,Node 本機)**: `lstatSync` 對 junction 帶尾端 `\` 或 `/` 仍回報連結;`\\?\C:\` 經原生 `realpathSync` 得 `EISDIR`(`fsGetEntryKind` 為 `{ error }`、`fsIsFolder` 為 `false`);`\\?\UNC\localhost\C$` 得 `ENOENT`(`fsExists` 為 `true`、`fsIsFolder` 為 `false`);`C:\` 與 `\\localhost\C$` 為 `'folder'`;具名管道 `\\.\pipe\…` 為 `'other'` 而 `fsExists`、`fsIsFile`、`fsIsFolder` 皆 `false`.POSIX 對帶尾端分隔字元之連結路徑跟進連結(OS 語意,不改).
- **外審修正之「修前紅」不另造 HEAD 鏡像**:以審查副本(即外審時之程式狀態)換入修正後之測試檔跑,得 4 案紅、557 案綠;副本之 `node_modules` 以 junction 連真專案,跑完先拆連結(`rmdirSync` 只移除連結)並回驗真 `node_modules` 完好,再清副本.只加強守門(匯入解析、`index.mjs` 匯出、`fs*Core` 列名、`kindOne` 站點)之測試,於正確之程式上本就綠,其鑑別力靠自測與 mutcheck 證明,不列修前紅.
- **mutcheck 於大範圍改動分群跑**:本輪 436 個變異候選、單次測試約 9 秒(`getOptReader` 組)至 60 秒以上(含 `fsDepsFailClosed.test.mjs` 之 458 案約 19 秒);一次抽樣 200 個即逾單輪預算.作法:依源碼檔分三群(`getOptReader` 組、`iseint` 組、`fs` 組),各群只給對應之 `--test-files`(快速且殺傷力高者排前、慢者殿後)並加 `--bail`、`--test-timeout`,以同一把測試鎖序列執行.
- **mutcheck 抽樣與全量之變異編號會重排**:同一變異於抽樣跑為 M073、於全量跑為 M108;`--rerun` 只認同一次跑之編號,跨次引用存活者須以「檔|行|列|運算子」對照,不以編號.補案後之重跑須明給 `--test-files`(取新舊測試檔之聯集;明給者覆蓋前次所記).
- **等價存活者之證明法(本輪 17 個)**:把被變異之檔連同其匯入閉包複製為「變異副本」(匯入改指副本),以同一組輸入(依軸窮舉或有界隨機)同跑原版與變異版,逐位比對輸出與副作用(讀寫點、呼叫序列);**先植一個已知不等價之變異作負對照**,證明比對工具會判不同(本輪 `_fsProtected` 之一例,負對照於深度 ≤ 6 時看不出差異,需放寬至 7 個字元才判得出);比對以排序後之集合為準(`readdir` 之順序不保證).證明腳本與輸出隨報告交主控,sgud 只記方法.
- **變異擊殺之 `crash-only`**:變異使模組載入即拋錯者(如 `_numRange.mjs` 表之語法形狀被改)被每個測試檔殺死,但只證明「模組載得進」;此類不以擊殺數自誇,另以行為層之案(各 `use` 之邊界值)證明語意被釘住.

## ws1215a 輪(2026-12-15;第 1186、1176、1161 項,外部程序函數之 taskkill 絕對路徑、`execCli` 之 `failOnTruncated` 與 `failReason`、opt 只讀自有屬性、`cache` JSDoc)

- **共用之讀取函數,各使用者於修前對「opt 本身不可讀」之處置不一,須逐函數於修前碼實測才能共用**:`execCli`、`execCliSession`、`execCliJsonRpc` 先以 `isobj` 判型,已撤銷之 Proxy 為「非一般物件」而視為未給、照常執行(批 6 裁定③,測試釘住);`execProcess`、`execProcessPortPids(Sync)`、`execCliJsonFile`、`buildSpawnArgs` 讀第一個鍵即因 `opt` 不可讀而回報(固定訊息)或拋出;`execProcessKillPid(Sync)`、`execProcessList(Sync)` 修前已用 `getOptReader`,視為未給.把「opt 不可讀即拋」放進 `execOptRead` 使前三者之 2 案轉紅;改為獨立之 `execOptChk(rd)`,只由須維持回報之 4 處於讀鍵之前呼叫一次.JSDoc 之「已撤銷之 Proxy 等不可讀時回報」與行為不符(既有),以修前行為與測試為準、不以 JSDoc 為準.
- **「只讀自有屬性」之證明分兩種證據**:①可下毒之鍵(讀到即改變結果),於子行程內汙染 `Object.prototype.<鍵>`,比對汙染前後之結果、回調紀錄與警告紀錄逐位相同;②毒值不可行之鍵(與 node `spawn` 之選項同名如 `timeout`、`cwd`、`env`,node 自身會讀繼承鍵;或只在特定路徑才讀),改於 `Object.prototype` 設存取器(getter 回 `undefined`,setter 以 `Object.defineProperty` 定義為自有屬性,以免汙染擴散)並記錄 `new Error().stack` 之呼叫端,堆疊含 `node:` 者視為 node 自身之讀取而不記.spy 須先以正例(本檔之函數讀被偵測之鍵)與負例(node 讀同名鍵)自驗;只以 spy 涵蓋之鍵列表釘住,日後補了行為列即須自表移除.汙染一律在子行程內,不動 mocha 行程.
- **修前紅用「HEAD 鏡像」**:把 HEAD 之 `src` 整份複製為 `./tmp/<案>/head/src`、測試與其工具複製為 `./tmp/<案>/head/test`,使測試內之 `../src` 解析到修前碼,再經 quiet-run 以 mocha 跑;本輪 `execOwnOpt`(141 案)於修前為 50 綠 91 紅.鏡像內之 `node_modules` 以向上解析取得,不建目錄連結.
- **Windows 之真子行程不會以訊號結束而收到 `close` 之 `signal`**:`execCli` 之 `failReason: 'signal'` 路徑無法以真實子行程驗,改以「假 spawn」之子行程跑(`test/tools/execSignalRunner.mjs`:以假 `child_process.spawn` 回傳受控之事件發射器,送出帶 `signal` 之 `close`),並在子行程內量結果;事件之 `settle.reason` 仍為 `'exit'`(依規則帳本),只有結果之 `failReason` 為 `'signal'`.
- **拒絕值為字串之函數,spy 情境之失敗訊息不能用 `err.message` 取**:`execProcessPortPids` 等以字串拒絕,同步版回 `null`;`ownOptRunner` 之 spy 以 `e instanceof Error ? e.message : String(e)` 取,並以 `SPY_ERR` 表逐情境明列預期之失敗(未列者須為 `null`),否則「0 筆讀取」可能只是情境一開始就失敗而根本沒走到讀取之處.
- **先以 `git show HEAD:` 核對再寫帳本**:草稿曾寫「`netstat`、`powershell` 本輪改為絕對路徑」,實查 HEAD 已為絕對路徑(`_execPortPids`、`_execProcList` 之 `SystemRoot` 取法),本輪新增者只有 `taskkill`(`execProcessKillPid(Sync)`)與 `execCliCore` 之 `COMSPEC` 退路之 `cmd.exe`,並把 `SystemRoot` 之取得與有效性判定收斂為單一之 `_execSysRoot`.帳本之「站點全集」須逐站以修前碼驗過才入帳.
- **`SystemRoot` 之有效性與讀取時機**:只在其為磁碟機或 UNC 之絕對路徑(`/^(?:[A-Za-z]:[\\/]|\\\\[^\\/])/`)時採用,否則 `C:\Windows`;於呼叫時才讀環境變數(測試以改 `process.env.SystemRoot` 驗,不快取於模組載入時).POSIX 之 `ps`、`lsof`、`env` 維持依 `PATH`(POSIX 之 `execvp` 只搜 `PATH`,不搜工作目錄;無對應之絕對路徑).
- **公開庫之 sgud 不寫使用端專案名與案情**:盤查使用端之呼叫站點(8 處)與鍵名衝突之結果只寫入交主控之報告,sgud 與 README 僅稱「使用端」並引 Gitea 議題編號;草稿曾於帳本寫出使用端套件名,於定稿前重寫.
- **`getTrace` 為全庫共用(約 40 檔),不於單一議題內改**:本輪以 `getTrace({ onTrace: <已由 getOptReader 讀得之值> })` 繞開其對繼承鍵之讀取,共用函數之改法列入回饋,待主控裁示全庫一致才動.不能原地改為 `getOptReader` 之理由正是下一條(建立 reader 即讀 `debug`).
- **`getOptReader` 於建立時即讀 `opt.debug`,用 `optVal.defer` 之函數須以第 3 參數 `{ keys: [...] }` 預讀全部業務鍵**:本輪初版把 5 個函數(`execCli`、`execCliSession`、`execCliJsonRpc`、`execProcess`、`_execPortPids.readInput`)改用 `getOptReader` 後,`debug` 於入口先讀(早於全部業務鍵),違反 V11(`debug` 於業務鍵讀完後才讀一次、每鍵只讀一次),既有之 `optValDeferDebug`、`optValG17eint` 於全套才紅(子集測試未含該 2 檔);`keys` 預讀順序為 keys、debug、funLog,與 HEAD 之讀取順序一致,各鍵與 `debug` 仍只讀一次.`execCli`、`execProcess` 原無測試釘住,補 2 案(拿掉 `keys` 即紅).**改用共用讀取器前,先 Grep 測試目錄中釘「讀取時點」之斷言**(`order`、`indexOf('debug')`、`optVal.defer`),並把它們列入改前須先跑之子集.
- **既有之偶發紅燈要先量機率再歸因**:全套第二次紅 `aes2str` 1 案(本輪未動該檔),單檔重跑 20 案全綠;以 `node -e` 對同一輸入重複呼叫 2000 次得 7 次非預期結果(約 0.35%,`crypto-js` 對非法密文有機率解出可轉 UTF-8 之位元組),判為既有偶發而非本輪引入,已列回饋;不以「重跑綠了」帶過,亦不為它改碼.
- **mutcheck 對「改動行」整行變異,同行之既有選項也被變異**:本輪只把 `spawn('taskkill', …)` 之第一引數改為 `taskkillExe()`,同一行之 `shell: false`、`stdio: [...]`、`maxBuffer: 1024 * 1024` 皆成候選,存活 8 個全屬修前即未被釘住之舊缺口(原斷言容許未給 `shell`、只核對 `stdio[0]`、警告之 tag 與 `maxBuffer` 無斷言),補案為收嚴既有斷言並新增 `execKillSpawnOpts.test.mjs`;`getOptReader` 之第 1 引數(tag)與薄包裝 `_execOptRead.mjs` 之固定訊息同理,新增 `execOptRead.test.mjs` 單元測試.存活者每個要跑完整套所選測試(約 2~3 分鐘),4 小時上限下改以 `--max` 抽樣(`execCliCore`/`execProcess`/`_execPortPids` 20/74、`execCliJsonFile`/`execCliJsonRpc`/`execCliSession` 12/88、`execCli` 15/195),抽樣數須據實寫入報告.
- **解構預設值若被唯一呼叫點無條件指派而蓋過,其變異為等價,證據用 `--custom` 哨兵**:`execCliOnce` 為模組內部函數,唯一呼叫點之 `onceOpt.failOnTruncated` 於 `parseInput` 內無條件指派為布林,解構之預設 `= false` 不會被求值(`default-change` 存活);哨兵置於預設運算式內(`failOnTruncated = (console.error('…'), false)`),跑完所選測試,哨兵出現 0 次即證不被求值.
- **Windows 之 `process.env` 不分大小寫,分不出「只給 `comspec` 或只給 `COMSPEC`」之邏輯**(`process.env.comspec || process.env.COMSPEC || 退路` 於 Windows 恆讀同一值,`||` 改 `&&` 存活);補案以一般物件(分大小寫)暫換 `process.env`,依 PATH、PATHEXT、SystemRoot 補足後逐一給小寫、大寫、兩者、皆無,並於 `finally` 還原.

## ws1215b 輪(2026-12-15;第 1169 項①、第 1161 項③、第 1184 項①③,診斷輸出與遮罩:`maskDiagHttpUrl`、`maskDiagText` 之 `maxInput`／`oneline`／`maxLen`、`getDiagBriefErr` 之 `format: 'error'`)

- **對拍使用端私有版,各份須以其自己之 `node_modules` 載入,並先查各份實際安裝之 wsemi 版本**:四份網址遮罩之邏輯逐行相同,但其中一份所裝之 wsemi 較舊,`isestr` 對包裝字串、已撤銷 Proxy 之判定不同(照舊版會處理包裝字串、對已撤銷 Proxy 拋錯);先推論「四份一致」會漏掉此差異.載入器為一個動態 `import()` 迴圈(各份以 file URL 載入),語料以「產生函數」表示(每次呼叫回新值,Proxy、陣列等可變物件才不被前一輪用壞),比對時各自 try 並把拋錯形成字串一併比較.
- **敵意輸入不納入對拍,改以規格逐項斷言**:私有版對偽造 `Symbol.toStringTag: 'Array'`、存取器之陣列項、循環陣列等皆拋錯或無上限遞迴,把它們放進對拍等於要求新函數也拋錯;對拍只含一般輸入(137 列語料加 20000 筆隨機組合),敵意輸入另以「永不拋錯、不執行使用端程式、有界」之斷言與陷阱計數(getter、`toString`、Proxy 陷阱之呼叫次數為 0)驗.
- **隨機語料須自檢三種輸出形態皆夠多**:首版以隨機片段拼接,6000 筆中只有 3 筆得出 origin 形態,其餘幾乎全為 `'(invalid-url)'`,對拍形同只測無效路徑;測試內加斷言(三種形態各逾門檻)攔下,才改為前綴加較不具破壞性之片段池.規格表之輸出值(IDN 之 punycode、`127.1` 正規化為 `127.0.0.1`、`\` 視為 `/`、tab 與換行被 URL 規範移除)一律先以實跑核對再寫入,不憑印象.
- **「單行化」使文字變短,截點之後供比對之視窗須以正規化後之字數計**:`oneline` 把連續空白壓成一個空白,截點之後取同長度之原文,正規化後可能不足「最長秘密加 1024」,截點附近之秘密會露出前段;改為不足時以「截點加 1048576」之視窗重算,仍不足者縮短輸出(fail-closed).此類截點案須以「秘密含大量空白、橫跨截點」之夾具驗,隨機切點之性質測試(測試內 `random-cut property`)補單點案之不足.**首版為「依比例延伸視窗至多 3 次」,首輪變異檢查有約 25 個存活者(迴圈次數、比例式之常數與比較界線),逐一補案需為每個常數構造恰好觸界之輸入;改簡化為單一步驟後這些變異不復存在,並以「視窗末端恰一個 y」之夾具(視窗多一碼元、少一碼元,輸出各差一個字)鎖住 `WIN_EXT` 兩側**:變異存活者過多時先問「這段邏輯能否更簡單而結果相同」,再決定補案或簡化.
- **含空白之秘密於 `oneline` 下之處理順序**:秘密之變體(JSON 一、二層跳脫形、百分比編碼形)須先自**原值**算出,再各自以同一正規化函數處理(先正規化原值再衍生,跳脫形之 `\n` 已變成空白而比對不到);標籤須 `norm(label) === label` 才可用,否則以 `***` 代之而值照遮;同一份清單物件於有無 `oneline` 時比對結果不同,正規化版之比對器快取須另立 WeakMap,不與原版共用鍵.
- **差分工具先以植入變異驗**:三鍵皆未給時須與前版逐位相同,以 52920 案對拍;工具本身先植入 6 項變異(含三個分支各一)檢查皆被偵測,並以另一處之相似變異作負對照.第一次植入之「截點標記」變異因錨點指到 `maskLine` 之同樣字樣而非 `maskStr`,工具報「未偵測」,改錨點(含前文)後才偵測,負對照因而獨立成案;**錨點須含周邊文字使其唯一指到被測之那一處**.
- **鏡像根修前紅有兩種形狀,分別記**:鏡像已含新增之模組檔時,新測試只在接線(index 匯出)案紅;移除新增模組檔後整檔「載入失敗」(0 案執行);兩者各給一份 quiet-run 紀錄,報告寫「紅／載入失敗」,不把載入失敗當作逐案之紅.
- **防禦性 `try/catch` 若呼叫對象本身已自帶 try,即不可達之死碼,變異必存活**:`maskDiagHttpUrl` 外層 `try` 包住 `ownData`(自帶 try)與 `mask`(自帶 try),`toErr` 之 `catch` 內退路與 `try` 內為同一個 `new Error`;與其寫「等價」理由,不如移除(「永不拋錯」改由被呼叫者各自帶 try 之結構證明).`toErr` 真正可能拋錯之處是 `e.code = code` 之指派(原型鏈有唯讀 `code` 或會拋錯之 setter,即原型污染,嚴格模式下指派會拋),改以 `Object.defineProperty` 定義(屬性之特性同指派)而根除,並以污染 `Object.prototype`／`Error.prototype` 之測試案(`finally` 內刪除還原)鎖定.
- **清單層級之快取只影響效能,須以「內容快取被沖掉後仍命中同一物件」才觀察得到**:`getMatcher` 之凍結清單快取(WeakMap)之上還有內容快取(至多 32 份,FIFO),單看回傳物件相同,內容快取即可達成;存活之 4 個快取變異(`frozen` 取反、`has(undefined)`、兩處 `set` 刪除)須先建一份、再建 40 份不同內容沖掉內容快取,然後驗原清單仍得同一比對器.
- **改程式碼後之補案須重跑受影響之全部變異,不只存活者**:簡化 `maskLine` 之視窗邏輯後,原先之存活與擊殺紀錄對不上現行行號,以新範圍重跑一組(`--at` 指到改動之行);舊輪之 `survivors.md`、`result.json` 另存為 `run1`,不覆蓋.
- **排程項次與派工代號不同**:JSDoc、測試註解與帳本寫議題之排程項次(第 1169、1161、1184 項),不寫派工代號 `ws1215b`(狀態檔與經驗檔之節標題用派工代號為既有慣例);初稿誤把派工代號當項次寫入 JSDoc,以 Grep `1215` 於 `src/`、`test/` 核出後改正.
- **`getDiagBriefErr` 之詞彙與 fs 訊息共用同一來源**:`'operation failed (code X)'` 原寫於 `_fsErrMsg.mjs` 內部,新增 `format: 'error'` 時抽為無 import 之 `_opFailed.mjs`(`getDiag` 之依賴閉包不得靜態 import Node 內建模組,故不引 `_fsErrMsg` 之 `errToStr`),`_fsErrMsg` 委派之,訊息文字以全部 SYS 與 NODE 代碼之逐項比對鎖定不變.站點核對所見之 `ERR_DLOPEN_FAILED`(原生模組載入失敗)、`MODULE_NOT_FOUND`、`ERR_MODULE_NOT_FOUND` 以 `process.dlopen`、`require`、`import` 實跑取得其 `code`,皆不在 SYS、NODE,列主控裁示是否納入集合(集合政策為以 Node 實測為據).
- **「等價」須以差分證明,不以讀碼推論;推論漏看一個內部函數之邊角即誤判**:第 2 輪存活之 `maskLine` 條件 `norm !== null && w.length < n && …` 改 `||`,起初推論為「不單行化時 `norm` 為 `null`、視窗必含全文、故第二項恆假」而判等價;實測 `cutAt` 於視窗末端遇代理對之高位碼元會少取 1 碼元,不單行化之路徑亦可得「截點後字數不足」,變異令 `norm(w)` 對 `null` 呼叫、`maskLine` 拋錯、`maskDiagText` 回 `***`.以差分工具之同一變異作負對照得 DIFFERENT 才推翻,補「視窗末端為代理對」之案後以 `--rerun --ids` 擊殺.判等價前先逐一列出條件所依賴之每個內部函數之邊角(截斷、取整、夾取)並各舉一例.
- **等價證明工具之負對照須先證明「真能改變輸出」**:本輪兩個負對照為空操作(`readCount` 只收整數,故「小數進位」之負對照於整數語料恆同;`2**53` 之案對短文字無影響),差分報 IDENTICAL 而非 DIFFERENT 才察覺;每個負對照都先單獨跑一次,確認判為 DIFFERENT 後,才採信同一語料上之「IDENTICAL」.
- **邊界條件之等價,附「覆蓋標籤」證明邊界確實被走到**:`w.length < n` 與 `<=`、視窗恰等於需要等邊界,語料量大仍可能沒有任一案落在邊界上;差分時對每個邊界記一個標籤計數(如「視窗已含全文且恰等於」510 案、「恰等於需要」20 案),標籤計數為 0 之邊界不得宣稱等價.
- **Write／Edit 把 `\uXXXX` 解碼為字面字元,測試檔因此混入不可見之字面字元**:`maskDiagTextLine.test.mjs` 內共 25 個字面字元(含 U+202E、U+2066 雙向控制,U+2028、U+2029 行分隔,U+FEFF、U+200B),測試仍綠而肉眼不可見、`git diff` 難審;以腳本掃描「Cc／Cf／不規則空白」之字面字元(行:欄:碼點),確認皆在單引號字串內後改寫為 `\u{xxxx}`,字串值不變、案數不變(72 案全綠).新寫含此類碼點之測試,一開始即寫 `\u{xxxx}` 並於寫後掃描.

## ws1215c 輪(2026-12-15;第 1188 項①、第 1081 項⑪、第 1053 項、第 1122 項③、B 段修正:`fsEnsureBins` 系之 `opt.callerOpt`、`dig` 十進位輸出、`date2dayTZ` 之 UTC 快速路徑、`opt.names` 與主幹清單不符、`maskDiagText`／`getDiagBriefErr` 三項修正)

- **`opt.callerOpt` 之合併一律在公開入口先做完,Core 只認一個標記**:`_ensureBinsOpt.mjs` 先展開外層 opt 一次,再於副本讀 `callerOpt`;`callerOpt` 非一般物件或不可讀時,回傳「外層 opt 副本加一個丟出標記錯誤之 `fs` 存取器」(標記錯誤以模組內 `WeakSet` 認身分),Core 於 `buildCtx` 讀 `fs` 時辨識並改拋 `mkErr('E_ARG', …)`.如此外層之 `onTrace` 仍收到 `settle`(`ok: false, code: 'E_ARG'`)、`rejectText` 照常設定、錯誤訊息不帶 `fsEnsureBins: ` 前綴與 `cause`;若改在入口直接 `throw`,事件與 `rejectText` 皆缺,且 `fsEnsureBinsBudget`(同步拋出,無 `rejectText`)與 `fsEnsureBins`(reject)之形狀分歧要各測.
- **各鍵於呼叫當下以描述子各讀一次,與現有 5 份使用端包裝之「惰性複製描述子」不同**:`Reflect.ownKeys` 取鍵、`getOwnPropertyDescriptor` 取值(存取器以 `callerOpt` 為 `this`、不經 `get`／`has` 陷阱),外層已給(非 `undefined`)之鍵不讀其存取器,`pkgRoot`／`floatingManifestUrl`／`callerOpt` 三鍵不讀.可觀察差異(使用端改一行包裝後):不可列舉鍵與未知鍵於呼叫當下即被讀、`callerOpt: null` 視為未給、訊息固定且無前綴.自有鍵 `__proto__` 以 `defineProperty` 套用才不改原型.
- **全域 `fetch` 守門之斷言放 `after`,不放 `afterEach`**:`afterEach` 內斷言失敗會使 mocha 中止其後之案(整檔剩餘案全不跑,首輪紅燈只見一案);改為 `afterEach` 只記錄、`after` 才斷言並列出洩漏之案名.
- **對拍「直接給」與「callerOpt 給」須含鑑別力自檢**:差分測試另加一案,對 `callerOpt` 加入一個會使結果不同之鍵,斷言兩種給法確實分歧(證明比較器不是恆真);7 個情境之結果、事件序列、錯誤欄位逐項相同.
- **`date2dayTZ` 之 UTC 快速路徑效益受 `toInstantMs` 限制**:`toInstantMs` 對每個數值輸入都「拋出再攔住」一個例外(約 7 µs/次,Node v24.22.1 實測),故數值輸入只快 1.6~1.7 倍,`Date` 物件輸入快 2.3~6.0 倍(三次量測,依機器負載而異);快速路徑取日用 `tz.fmtWall(ms, false).slice(0, 10)`(`getUTC*`,不建 `Intl.DateTimeFormat`).語料以 `toISOString()` 為預言機(年份邊界、1970 前、閏日、4 位年以外之年份由種子化語料取),另以 `formatToParts` 之呼叫計數斷言 `'UTC'` 為 0 次、`'Etc/UTC'`、`'utc'`、`'GMT'` 仍各 1 次(字串須恰為 `'UTC'`).
- **第 1122 項③(R12 之 `spawnSync`)結論為只留證據、不改測試**:同行程伺服器之 `keepAliveTimeout` 預設 5 秒,而 Node 24.22.1 內建 `fetch`(undici)之閒置保活連線逾時約 4 秒、較短,故事件迴圈被同步阻塞 4.5／5.2／6 秒後立即再請求,用戶端已自行丟棄閒置連線,不會沿用已被伺服器關閉者(探測 5＋8＋8 次,同步與非同步阻塞皆 0 次 `ECONNRESET`);於真檔注入延遲(預載模組使 R12 之子行程於結束前同步停住 6 秒)跑整份 `test/fsDownloadFileVerify.test.mjs`,130 案全綠,R12 耗時 7028 ms,故不改為非同步 `spawn`.本套件之下載核心用全域 `fetch`(undici),探測與 R12 同一用戶端;另一套件於 4.6 秒以上失敗者,其用戶端(內建 `fetch`、`http` 模組或 axios)與伺服端設定未查,不能與本套件之結果互相類推;`test/` 內其餘 `spawnSync`／`execFileSync` 皆於「伺服器於同案內建立並關閉」或「純 `net` 連線不跨阻塞」之形狀,逐檔判過(`fsSafeTmpName`、`_execPortPids*`、`execProcessPortPidsSync`、`fsFailRun`、`getDiagBriefErr`、`fsDownloadFile`),無同形.
- **第 1053 項文件核對:能在本機驗者實跑,不能者另以假 fs 與替代物證明並寫明**:寫檔族之上層路徑含檔案,直接上層為檔案得 `EEXIST`、更上層含檔案得 `ENOTDIR`(`fsWriteText`、`fsWriteJson`、`fsWriteTextCore`、`fsWriteTextAtomic`、`fsWriteBufferAtomic` 皆實跑);本機建立檔案符號連結須權限(`EPERM`),「檔案符號連結亦列入」改以注入 `statSync` 之假 fs 驗,「懸空連結」以真實之 junction(指向已刪除之資料夾,`statSync` 拋 `ENOENT`)驗,二者皆列入結果;資料夾本身為目錄連結得 `invalid fd: must be an existing folder`.`isearr([{}, {}])` 為 `true`(多元素不逐一檢查).
- **`dig` 改以 `decimal.js` 展開,取位規則(lodash `round`)不動**:`new Decimal(round(v, idig)).toFixed(idig)`;有效數字(整數位數加小數位數)小於 16 者文字逐位同修前,`Number(輸出)` 恆同;大於 `1e21` 不再為指數形;`1e308` 乘位數溢位仍為 `'NaN'`(修前亦同,不改).隨機對拍之語料須同時涵蓋「小於 16 位」與「16 位以上」兩段,前者斷言逐位相同、後者只斷言 `Number(輸出)` 相同並單獨斷言新寫法.
- **`opt.names` 與主幹清單不符之錯誤碼改 `E_MANIFEST`,連帶使既有測試釘住之 `E_ARG` 轉紅**:`test/fsEnsureBinsTrunk.test.mjs` 之「重取主幹清單後缺基準名稱」案原斷言 `E_ARG`,屬預期之行為變更,改斷言 `E_MANIFEST` 並於破壞性變更第 128 項載明;動工前以 Grep 搜 `invalid opt.names` 與 `must only contain names` 即可列出所有釘住者.
- **工具與守門之限制**:派工之 quiet-run 守門會擋 heredoc、`cat`、重導向寫檔與 `cd`,一律以 Write／Edit／Grep／Glob 與絕對路徑;`node -e` 不得改倉庫檔.
- **盤點「某呼叫者之位數可否達 16 位」須代入各分支之極端值實跑,不以固定位數推論**:起初憑 `cfilesize` 之 `idig` 固定為 1、各單位之值「至多 4 位整數」推定不受 `dig` 改動影響,寫進帳本第 128 項;事後實跑 `cfilesize(1e30)` 才見 `tb` 一支之整數部分不設上限(位元組數約 1.1e26 以上有效數字即達 16 位),輸出由 `'909494701772928256.0 tb'` 變 `'909494701772928300.0 tb'`,`1e40` 由指數形變十進位展開;帳本已更正.回報「呼叫者清單」前先對每個呼叫站點之每個分支以極端輸入(最大有限值、遠超安全整數)各跑一次修前與修後.
- **mutcheck 存活者之判讀: 先問「該旗標或引數是否經得起後面一道重建」**:`_ensureBinsOpt.mjs` 首輪 149 變異殺 139,10 存活中 8 個為等價:①`Object.defineProperty` 於既有屬性上省略之屬性沿用原值(`markFail` 於 `mergeInject` 之結果上改定義 `fs`,`fs` 必已存在且 enumerable、configurable 皆 true,故刪那兩旗標不可觀察);②寫在區域副本 `outer` 之描述子旗標,經 `mergeInject` 之展開重建後消失;③`Object.getOwnPropertyDescriptor`(含 Proxy 陷阱回傳之殘缺描述子)回傳恆完整,存取器必有 get、set 兩鍵;④內部標記錯誤之訊息被 Core 改回固定訊息而不可觀察.另 2 個為真缺口(只由變異逼出):`fsEnsureBinsBudget` 預設注入之 `env: process.env` 無案釘住(以設 `W_BIN_MIRROR` 後預算改變鑑別)、重取主幹清單後第二次 `ensureAll` 之 `trace` 無案釘住(首版誤以 `download` 事件為據而未殺:該事件不經 `ensureAll` 之 `trace` 引數,它只送 `manifest`、`tidy`,須讀碼確認引數實際用途再寫斷言).為等價者備可重跑之腳本(同一旗標以四種組合重放 `mergeInject`、描述子十種形狀),不以文字論證代之.
- **mutcheck 之分組與時程**:本段改動行分散在 8 個檔,依測試集分 3 組(fsEnsureBins 家族 149 個、`dig`／`date2dayTZ` 15 個、B 段更正 23 個)＋還原式變異(`--custom`,每項指定單一測試檔,但其基準仍跑整套 `npm test`,約 3.7 分);`--at` 之行範圍自改前快照以 `git diff --no-index -U0 --ignore-cr-at-eol` 求得(只含本段改動,A、B 段之改動不入);`--bail` 使每個變異於首個紅案即停,殺得快、存活者要跑完所選測試(約 2 分/個),故第 1 組 84 分鐘;`--rerun` 於同 repo 有他組在跑時拒絕(離開碼 3),補案後須等前組結束才能重跑.
- **`eslint-disable-line` 之說明須接 `--`**:`// eslint-disable-line accessor-pairs  //說明` 會把後面之文字當成規則名而報「Definition for rule … was not found」;說明寫成 `// eslint-disable-line accessor-pairs -- 說明`.`eslint --fix` 會把單行之 `{ stmt }` 拆成多行,行上之 `eslint-disable-line` 若原在閉括號之行,拆開後須重新放到實際出錯之行.

## ws1215d 輪(2026-12-15;修正輪最末輪 D 段:相依升級〔`@zumer/snapdom`、`diff2html`、`hucre`〕與 A、B、C 三段之整輪外審修正〔`execCli`／`execProcess` 之逾時與參數檢查、`maskDiagText` 之視窗與選項、`callerOpt`、`getDiagBriefErr` 自有碼〕)

- **相依升級之比對法(第 1053 項)**: 每個相依各取新舊兩版,以同一份語料實跑對拍,README 只寫有證據之數字.`@zumer/snapdom` 3.8.3→3.10.0 於真 Chromium 以 17 個場景逐像素比對(含一個改色之負對照,確認比對器會判不同),全同;`diff2html` 3.5.0→3.8.6 以 3915 個混合輸入比對 HTML,無 CR 與僅 CRLF 者全同,含孤立 CR 者有 778 個不同(行拆分與標頭狀行之判讀);`hucre` 1.3.0→1.4.0 寫出側 11 案 0 差異,讀取側 55 案有兩類邊角差異(跳脫冒號之數值格式如 `mm\:ss` 改判日期、無快取值之布林公式 `false`／空字串改 `null`).`ua-parser-js` 受 `min-release-age=7` 冷卻期限制未升(不繞過),比對腳本與 2.0.10 之基準已備.README 不寫「其餘全同」這類由差異數推出之全稱,只寫實際比對過之範圍.
- **Node 自己拒絕之同步拋錯屬 `failReason: 'params'`,但 `settle` 事件不改**: `spawn` 於 `args` 或 `env` 值含 NUL 時由 Node 同步拋 `ERR_INVALID_ARG_VALUE`／`ERR_INVALID_ARG_TYPE`,原歸 `'error'` 並帶 `errorCode`;改以 `_execFailReason.mjs` 之 `isArgErr` 判出後歸 `'params'`(不帶 `errorCode`),而 `onTrace` 之 `settle` 事件之 `reason` 維持 `'error'`(「事件不改」:事件詞彙不增 `'params'`、`'signal'`).測試之 `settle` 相等斷言於 `failReason === 'params'` 時須放寬為「事件之 reason 為 `'error'`」.
- **`execProcess` 逾時後 `close` 不來須有 3 秒強制定案(同 `execCli` 之 stuck 退路)**: 子程序之孫行程握著輸出管線時,殺掉子程序後 `close` 不會來,原寫法永遠 pending(既有缺陷,外審 F8 抓到,非本輪新增).修法為逾時殺樹後再設一個 3 秒計時器(`unref`),到點以逾時訊息(已收到之輸出)reject 並銷毀管線,之後之 `close` 一律忽略;`close` 正常到來時須清此計時器(F9: 否則留下待決之計時器,以計時器替身斷言).測試用假時鐘加真實之「孫行程握管線」夾具,修前紅確認為逾時未定案.
- **`maskDiagText` 之單行化路徑須在「視窗尾未定界之網址」上 fail-closed**: 截點之後只看一段視窗時,網址 authority(`://` 之後)掃到視窗尾仍未遇空白、`/`、`?`、`#`,其帳密之 `@` 可能在視窗之外;起點在輸出範圍內者改為自 `://` 之後遮至視窗尾(輸出 `https://***` 而非帳密前段);視窗已含全文者掃到結尾即真實結尾,不遮.僅限三鍵生效之路徑(`maskLine`);預設路徑 `maskStr` 之視窗為最長秘密長度加 1024,同形缺口已記入回饋,未於本輪改(三鍵皆未給者輸出須與修前逐位相同).
- **`scope: 'message'` 樣式於單行化後須以正規化前之框架起點換算**: 單行化把換行與四格縮排壓掉,「換行加四格 `at `」之框架標記不復存在,樣式吞掉框架;改為於正規化前之原文求框架起點,再換算為正規化後之位置(框架前之原文正規化後之長度).緊鄰框架之空白連續段(訊息尾端之空白、CRLF 之 `\r`)與框架之換行、縮排併為一個空白,邊界須退到該空白連續段之起點,否則樣式把併成之空白算進訊息,輸出成 `'***at`(空白被吞).此時輸出與非單行化輸出之正規化不同(非單行化以字串結尾定錨,把尾端空白算入訊息而多吞收尾之引號),屬定義之差異,測試明列此案,不以「輸出等於非單行化之正規化」一概而論.
- **數字字串之判定改為精確整數,連帶使舊測試之「無效值」清單過時**: `opt.maxInput`、`opt.maxLen` 之數字字串依輸入參數檢測規格(`iseint`)改判「十進位寫法之精確整數」(`'4.0'`、`'4e0'`、`'+4'` 有效,精度遺失、小數、`'0x4'` 無效);`test/maskDiagTextLine.test.mjs` 兩案原把 `'1e4'`、`'+5'`、`'1e1'`、`'+3'` 列為無效值,於全套首跑才紅(`'1e1'` 對 10 字元輸入恰好不截斷而巧合通過,不能當作它無效之證據).動工前以 Grep 搜「此類字串之字面」即可列出所有釘住舊處置者.
- **只對新鍵加「非一般物件即視為未給」之閘,不全域改讀取函數**: `ownPlain(opt, key)` 只用於 `maskDiagText` 之三鍵與 `maskDiagHttpUrl` 之 `keepPath`(陣列、函數、類別實例上之自有鍵不採用);舊鍵之 `ownData` 行為不變,使「三鍵皆未給時輸出與修前逐位相同」之差分仍成立.
- **`callerOpt` 與 `getDiagBriefErr` 之自有碼**: `callerOpt` 為陣列(含無原型之陣列、`Proxy` 包陣列)一律視為非一般物件,固定 `E_ARG`;`getDiagBriefErr` 之 `errCode` 只取自有屬性(`hasOwn`),`Object.prototype.errCode` 不再被採用,出口 `'text'`、`'error'` 兩格式皆然.
- **以固定倒數測逾時之測試,倒數須閘在「受害者就緒」之後(外審 F16)**: `test/tools/killAbsPathRunner.mjs` 之 `execCli`／`execProcess` 逾時案原以固定 `TIMEOUT_MS`(4 秒)自 spawn 起算,受害者(寫 pid 檔之孫行程啟動者)於忙碌機器上啟動慢於 4 秒時,逾時樹殺發生在孫行程就緒之前,測試讀不到 pid 檔得 `ready: false` 假紅(與被測物之正確無關).不靠機器負載重現: 受害者腳本加環境變數 `WSEMI_KILLABS_START_DELAY`(延後起孫行程與寫 pid 檔),增兩案以延遲 = 逾時 + 1.5 秒決定性重現(修前兩案皆 `ready: false`,見紅);修法為 runner 內 `gateTimeout()` 改寫全域 `setTimeout`,只閘「延遲恰為 `TIMEOUT_MS`」之計時器——到期時 pid 檔未出現即以同一個 handle `refresh()`(`clearTimeout` 仍有效),出現後才呼叫原回調,總等待以 `GUARD_MS` 封頂(始終不就緒時仍放行,使測試以 `ready: false` 失敗而非懸置).閘只閘特定延遲,被測物之 3 秒強制定案等其他計時器不受影響;runner 自身之等待用改寫前留存之 `rawSetTimeout`.延後情境下逾時於第二個 4 秒才觸發(約 8 秒),每案增約 9 秒.
- **整輪外審之處置**: 外審一為訂閱制 CLI 鏈(因額度用盡中止,報告完整,提出 19 條),外審二為免費之 OpenCode Console 鏈(完成,0 條,附 2 條低度備註);19 條中採 16 條(F10 簡化採用)、不採 3 條(F2 以 `maxLen` 切斷遮罩標記:既有測試與裁示釘住 `**...`;F5 `callerOpt.path`／`fs` 注入鍵:帳本規則 24 ④ 准注入 `fs`,列為政策問題;F18 `execCliSession` 停止與逾時之重複樹殺:既有路徑,另列加固回饋).採用者一律先紅後綠.
- **外審後改動行之變異(mutcheck)抓到之測試缺口與等價證據作法**: 先紅後綠之測試只證「該缺陷已修」,變異另抓到修法之邊界與生命週期未被釘住者.①`execCli`／`execProcess` 之 3 秒後備計時器: 補「錯誤事件接在逾時殺樹之後」之清除案(以假 spawn 程序、`pid` 為 `undefined` 使殺樹不殺任何行程)、`execProcess` 之 3 秒邊界(2999 毫秒時尚未定案)、管線 `destroy()`、`unref()`(計時器建立當下 `hasRef()` 為 false);`failReason` 與 `errorCode` 分流之兩端皆斷言(`params` 不帶 `errorCode` 之鍵;`error` 之 `errorCode` 等於 `error` 文字之冒號前段).②`maskLine` 之 `fAt`(框架起點之換算): 補未開 `oneline` 而有樣式與框架(只有 `maxLen`／`maxInput`)、框架在原文開頭(index 0)、框架前只有空白、訊息末字緊鄰框架(或其間隔空白、CRLF 之前,以只比對末字之自訂 `scope: 'message'` 樣式驗)之案;開放網址起點恰等於輸出上限時,不得與跨過截點之已知秘密合併而使其標籤退為 `***`.③等價者之證據不憑口述: 把 `src` 複製為鏡像,逐一套用變異,以子行程對同一語料(`maskDiagText` 之三鍵 × 6 組樣式 × 3 組秘密 × 500 隨機輸入加明確種子與兩千字元以上之長輸入)逐筆比對輸出;**等價者另跑「覆蓋孿生」**(同語意之變異加計數器,證明語料確實走到被改之分支,hits>0,免得沒走到而假等價),並以「不改語意只加計數」之孿生自驗工具(0 差異);同檔之可殺變異作負對照(差異>0,證明語料與比對有鑑別力).等價之例: `fAt` 之 `while (i > 0 && …)` 改 `>= 0`／`> -1`(`i` 為 0 時 `raw[-1]` 為 `undefined`,`/\s/.test(undefined)` 測字串 `'undefined'` 為 false,迴圈不進)、`return -1` 改 `undefined`／`-2`(`addPatterns` 只判 `iFrame < 0`;單行化後之文字不含換行,自行搜尋亦得 -1)、`slice(0, i)` 改 `slice(undefined, i)`.腳本 `eqFAt.mjs`、`eqFAtChild.mjs`、`eqArrBrand.mjs` 隨報告交付(不入 repo).

## ws1215e 輪(2026-12-15;修正輪最末輪 E 段:`callerOpt` 之 `path`／`fs` 不採用〔F5 採(b)〕與測試專用注入通道、`ua-parser-js` 2.0.10→2.0.11)

- **`callerOpt` 內「決定基準清單位置與讀取方式」之鍵與 `pkgRoot` 同類,一律不讀**: Core 於 `buildCtx` 把合併後之 `path.resolve` 綁入上下文、以 `fs.readFileSync` 讀基準清單,故 `callerOpt.path`(可重導 `resolve`)與 `callerOpt.fs`(可回另一份清單)等於改了信任錨;與 `pkgRoot`、`floatingManifestUrl`、`callerOpt` 同列入 `_ensureBinsOpt.mjs` 之 `SKIP`(只加兩個字串,不執行存取器,值無效亦不報錯,與未給逐項相同)。其餘注入鍵(`fetch`、`env`、`crypto`、`Readable`、`pipeline`、`spawn`)當時主控裁示不動,測試釘住此界線並於報告列「是否同類」待裁(**已於 ws1215e-r1 裁為同類,`crypto`、`Readable`、`pipeline`、`spawn` 一併不採,見下節**)。
- **斷言「不被讀取」要涵蓋各種給法,否則一種給法漏網即假綠**: 資料屬性(`Proxy` 包真模組計 `get`)、計數存取器、拋錯存取器(讀到即 `E_ARG`)、不可列舉存取器、無效值(`fs: {}`、`path: 1`),各與「未給」比對結果、事件、請求,並另以 `Proxy` 之 `callerOpt` 驗描述子陷阱看不到 `fs`、`path` 而看得到其他鍵(證陷阱有效);行為層以另一份清單之假 `fs`、重導 `resolve` 之假 `path` 驗「清單與套件根確實不被改」。計數類斷言只證「沒被讀」,不證「結果不變」;另以行為層斷言(實際讀到之清單、實際落地之根)為信任錨之證據。
- **測試注入通道=`ensureBinsOpt` 之 defaults(第 1 引數)**: 不經 `callerOpt`、也不經外層 opt,`test/tools/ensureBinsInject.mjs` 之 `runInject(manifest, opt, inject)` 把注入物併入 defaults 再交同一個 `ensureBinsOpt` 與 `fsEnsureBinsCore`,流程同 `fsEnsureBins`。通道本身另有兩案防漂移:無注入時與 `fsEnsureBins` 之結果、事件、請求逐項相同;不可用之 `callerOpt` 之標記錯誤仍優先於注入之 `fs`。公開 API(`fsEnsureBins`、`fsEnsureBinsBudget`)之 defaults 恆為 Node 內建,不是參數,使用端之 `opt` 只經 `callerOpt` 進入,故使用端觸及不到。注意 `src/index.mjs` 另匯出 `fsEnsureBinsCore`(收 `opt.fs`),它是套件作者層之公開入口,與使用者經套件 `ensureBins(opt)` 給的 `opt` 不同層。
- **下游 17 個 `ensureBins` 包裝皆仍為舊形(`{ ...o, pkgRoot }` 或 `fwd`)**: 使用者之 `opt` 以外層 opt 進入 `fsEnsureBins`,其內之 `fs`、`path` 不在 `SKIP` 之範圍;**(b)只對改用 `callerOpt` 形之包裝生效**,故下游遷移是 F5 真正收口之條件(已在排程中)。
- **`npm view <套件>@<版>` 不受 `min-release-age` 約束**(回得到尚在冷卻期之版本);真正之閘是 `npm i <套件>@<版> --dry-run`(冷卻期內為 `ETARGET`,不寫檔)。等冷卻期用後者輪詢,不以 `view` 判可取得。
- **冷卻期屆滿後之升版步驟與副作用(`ua-parser-js` 2.0.11,2026-12-15 13:24 `--dry-run` 轉可行)**: 取得「發布時間 + 7 天」為截止時刻(2.0.11 發布於 05:23:56Z → 13:23:56 +0800),以 `npm i <套件>@<版> --dry-run` 輪詢至成功才真正安裝,不讀使用者層級之 npm 設定檔(含憑證)、不加 `--before`。`npm i` 除了 `package.json`(`^2.0.11`)與 `package-lock.json` 之 ua 三處,另會(1)把鎖檔根之兩行 `version` 同步為目前之套件版本(1.9.108 → 1.9.113),(2)給 `package.json` 補檔尾換行,二者皆非本輪之變更:升版前先留 `package.json`、`package-lock.json` 之副本,升版後逐行 diff,只剩 ua 條目為止,多出者以 Edit 還原(檔尾換行以含結尾換行之錨點整段替換)。鎖檔 `integrity` 與 `npm view <套件>@<版> dist.integrity` 相同才算數。輸出之 `install-scripts` 警告(`@parcel/watcher`、`core-js`)為本次未被重裝者(`changed 1 package`),不處置。
- **對拍工具之基準先驗穩定再比新版**: 沿用 ws1215d 之 `cmp-ua.mjs`(584 個 UA × `getUserAgent` 與原生 `getResult()`,22 組長字串計時案;`diff` 含負對照)。升版前以已裝之舊版重產一份基準並與已存基準比對(0 差異),證明基準與工具穩定,之後新版之 `differences 0` 才有意義;計時比值為單次量測,只作量級參考(0.3~1.8)。2.0.11 對 2.0.10 輸出完全相同,故無須分類差異。`getUserAgent` 於 UMD 為 external(`toolg/gDistRollup.mjs`),升版不改打包產物之內容。

## ws1215e-r1 輪(2026-12-15;E 段補正〔最末〕:`callerOpt` 模組注入鍵一併不採〔裁示採 A〕、推送掃描之假機密字面)

- **「同類」之全集以 Core 之 `buildCtx` 為準**: 該函數開頭一次取出並綁入上下文之模組只有六個(`fs`、`path`、`crypto`、`Readable`、`pipeline`、`spawn`),其餘讀取之鍵(`fetch`、`env`、`mirror`、`offline`、`names` 等)為使用者設定;`SKIP` 之九鍵＝套件根與主幹網址(3)＋模組注入鍵(6).判「某鍵是否同類」時以 `Grep "get(opt, '"` 於 `buildCtx` 列全集,不憑印象.`fetch` 雖也可注入,但為使用者處理認證之入口(JSDoc 明載),不在此列.
- **替身只在某分支才被用之鍵(`spawn` 僅於解壓)無「資料屬性替身採用即壞」之形態**: 該形態於下載流程觀察不到,不為湊齊形態而造走不到之案;改以存取器之讀取次數(含拋錯存取器、不可列舉存取器)與無效值(直接給為 `E_ARG`,經 `callerOpt` 與未給相同)兩種證明,並於報告寫明無行為層證據.`crypto` 另有專案: 假 `crypto` 對任何內容回清單 sha256,**先以同一個假 `crypto` 給在外層 opt 證明它確能使錯誤內容通過(前提),再給在 `callerOpt` 內斷言仍 `E_HASH_MISMATCH`**,被拒才確實來自「未採用」,而非假 `crypto` 本身壞了.
- **增一行註解使 `mutcheck --at` 之行號位移**: `SKIP` 之上多一行註解後由第 27 行移至第 28 行,`--at …:27` 回「未選到任何可變異之位置」(該行之後無可變異運算子時才會),改動後先 `--dry` 確認;自訂變異(`--custom`)之 `from` 取 `Set` 之整段尾端字串(含全部鍵),避免前綴相同而誤配.自訂變異之基準跑整套 `npm test`(約 3.5 分),自動變異只跑 `--test-files` 指定之檔(約 3 秒);兩者之基準案數可交互核對全套案數(本輪自訂基準 38035 passing 與全套一致).
- **推送掃描(假機密)會命中遮罩類測試之夾具字面**: 一列網址夾具含「鍵名=值」之完整形即命中(本輪 1 列,`test/maskDiagHttpUrl.test.mjs`),以字串相接組出後為 0(組出之字串與原字面逐字相同,斷言不變);交件前以主控之推送掃描工具對本庫跑一次.
- **接手之未追蹤測試檔可能帶既有之 eslint 錯誤**: `test/maskDiagHttpUrl.test.mjs`(未追蹤)於本輪前即有 49 條(46 條 `brace-style`、2 條 `no-control-regex`、1 條 `no-useless-escape`),以改前之副本再跑 eslint 得同一數字、改動行無錯,即可證明非本輪所致;未動(超出本輪範圍),列待辦與回饋.

## ws1271 輪(2026-12-16;第 1271 項,`getDiagSecrets` 之 `opt.queryValues` 與帳密原字面、`maskDiagErr` 之共用連線資源)

- **驗字面帳密段之衍生須用 WHATWG URL 解析器拒收之網址(如埠 99999)**: `fromUrl` 另以 `new URL` 取帳密再列一次,可解析之網址上,字面衍生之最短長度等變異全被遮蔽而存活;同一斷言各以可解析與拒收兩種網址驗.
- **連線池物件之辨識只讀自有資料屬性之形狀**: `http.Agent` 之 `sockets`／`freeSockets`／`requests` 為原型 `null` 之物件,`net.Socket` 有自有 `connecting`、`_pendingData`、兩個 stream 狀態;不用 `instanceof`(瀏覽器可載入、不執行使用端程式).Node 24 之 `ClientRequest.path` 是原型存取器,副本沒有 `path`,斷言副本之請求列改看 `_header`.

## ws1272 輪(2026-12-16;第 1272 項,`fsChkFileTarget`、issue #338 之解碼、診斷細節之連線資源)

- **只看跟進連結之 `stat` 分不出懸空與不存在**: Windows 上懸空 junction、指向檔案之 junction 之 `stat` 皆 `ENOENT`,連結循環本身 `ELOOP` 而其下路徑 `ENOENT`;須併看目錄項之 `lstat`,上層逐層兩者皆查.
- **模組級快取(系統字碼頁)之測試每案一個新子行程**: 子行程函數全換替身即可不起任何程式;新增起系統程式之站點須經 `execSysRoot`(R-EXEC-ABSPATH-01),自行讀 `process.env.SystemRoot` 會漏掉「須為絕對路徑」之判定.
- **新增 `child_process` 呼叫會使第 681 項之各檔站點數守門轉紅**(`test/execProcessKillPid681.test.mjs`),屬預期,審視後改數.
- **變異測試依原始碼檔分組並加 `--bail`**: 全部改動檔配全部相關測試檔時每項約 20 秒(283 項逾 90 分,超過背景指令上限);每組只帶該檔之測試檔則每項 2~4 秒.中途停止者以工具之 `--restore` 還原並以 sha256 回驗(停下當時可能有一檔仍是變異內容).

## ws1369a 輪(2026-12-19;第 1369、1370、1360 項功能部分)

- **相依升版之新預設限制只在大輸入出現**: `diff2html` 3.8.16 之行內標示上限(編輯距離 1000、預算 `max(1e7, 字元數×100)`)在短輸入之對拍全部 0 差異,須以數千字元之長行語料才現形;升版對拍之語料須含超過各上限之長度,並讀新版之選項預設.
- **`lstat` 對懸空掛載點型 junction 回 `ENOENT`**,其上層 `readdirSync(…, { withFileTypes: true })` 之 Dirent 仍為 `isSymbolicLink()`;測試工具之走訪判連結須以 Dirent 為退路(`test/tools/linkSandbox.mjs`).
- **「預設值寫在 `...opt` 之前」擋不住明給之 `undefined`／`null`**: 展開把該鍵覆蓋掉,下游函式庫改用自己之預設(`diff2html` 之 `highlightBudget: null` 使整份不標示).為維持輸出而注入之鍵,須於展開之後依 K3 補回(`domCompareText`).

## ws1273 輪(2026-12-16;第 1272 項收尾)

- **事前檢查之「判不出」預設拒收**: 「交寫入時報錯」之放行,會比使用端既有之 `stat` 失敗改看 `lstat` 之退路寬(連結而跟進遇權限錯誤者原拒新收).提供公開檢查函數取代使用端判定時,「無放寬」以對拍取證(照抄使用端之判定 × 替身 fs 窮舉 `stat`／`lstat` 所得;字面另以隨機字串),讀碼推論易漏單一分支.

## ws1369b 輪(2026-12-19;第 1369 項 B 段:效能與打包大小、隨機函數 `n=0`)

- **打包剔除未用之判定分支**: rollup 4 依呼叫端之常數引數消除死分支,只對 `if` 鏈有效,`switch` 全留;載入時取得內建之頂層呼叫(`getGetter`、建品牌存取器等)須以 PURE 註記標示才會隨未用者剔除.打包最小入口比大小須含「只用單一種類」與「動態傳 kind」兩類.
- **行註解不可含 PURE 註記之字面**: rollup 解析到註解內之字面即警告「annotation … cannot interpret」並移除該註解;說明註解改用文字描述.
- **`npm test` 之連續兩次**: mocha `--parallel` 之測試檔於派工時才載入,跑中途改動之測試檔會被新版讀到;宣告「連續兩次全綠」須於最後一次改動後起算.
- **亂數之「不消耗」要直接驗**: `pseudoRandom` 之序號只在 seed 為 `'start1'` 時自增;只驗 `n=0` 後序號不變,分不出「`n>0` 也沒自增」,須另驗一次有取亂數之呼叫確實改變下一值(此缺口由變異檢出).`random()` 為時間種子之 MT,測「不取」以替身 `Date.prototype.getTime` 固定種子後比對下一值.
- **搬移既有函式到新檔後做變異,存活者多為原本就缺之測試**: 新檔整檔被視為改動行,需補案(本輪 `_getDiagEmit` 45 個存活中 28 個靠新案轉紅,其餘為快取或防禦分支之等價).

## ws1375 輪(2026-12-20;第 1393、1385、1375 項)

- **「固定成本」先拆成每呼叫與每元素兩段再改**: 以 n=0、1、8、1024 分別量;使用端量到的小陣列成本多為每元素成本(本函數每呼叫僅約 25～37 ns),改宣告解析之類只能省個位數百分比.
- **`eslint --fix` 對 CRLF 工作檔只插入 LF**: 改完以 `git ls-files --eol` 回驗,出現 `w/mixed` 即補回 CRLF.
- **只改 lint 之批次以語法樹比對證明語意未變**(忽略位置、原始字面寫法、屬性鍵引號;列出唯一差異即為刻意刪除與等價改寫),比整批讀 diff 可靠.
- **瀏覽器頁面腳本無法判定 Proxy**: 不可為省逐元素讀取而設「看似已知非 Proxy」之快路徑.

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

## 2026-12-24 一批(選項讀取與工具函數、檔案系統與外部程序、診斷與錯誤、前端、測試、文件合併)

### 選項讀取與工具函數

- **掃描型功能之測試須同一實例混用[有開]與[沒開]兩種鍵**: `cache` 原「未設定 `removeWhenExpired` 者不移除」一案所用實例根本未啟用掃描,把掃描改為不看此選項仍全綠.
- **取時刻之位置要緊鄰所計之事**: `cache` 沿用過期判定時之時刻當成 `fun` 之開始,中間之掃描與觀察回調耗時即計入,快取提早過期.
- **以計數器取代逐次列舉鍵後,耗時測試須等全部事件到齊再停錶**,且以同機之小量基準換算上限;固定毫秒數於忙碌之機器會誤判.
- **轉交 opt 時不可把讀取拋錯之鍵略過**: 下層之嚴格鍵(寫入目標、刪除時機)會由拒絕變成未給而用預設.改為帶上會拋固定訊息之存取器,轉交與直接傳入之結果才相同;`opt` 整個不是一般物件者沒有鍵可帶,須先以 `rd.assertOpt()` 擋下.
- **安全用途之選項(`rejectUnknown`、`maxNodes`)給了而無效時須拋錯或失敗**,不可靜默當成未啟用.
- **UMD 打包內 `crypto` 會成為外部模組之參數名**,要用 Web Crypto 須寫 `globalThis.crypto`.
- **直接相依升級時只看自己程式是否相容不夠,`engines.node` 亦須核對**: `hucre` 改宣告 `>=24` 後本套件之宣告落後而無測試發現,現由 `test/enginesDeps.test.mjs` 守住.
- **規則帳本與 JSDoc 之規則編號不一定相同**(`getOptReader` 之 `known` 警告於 JSDoc 為規則 13,帳本之規則 13 為另一件事),互引時須各查各的.

### 檔案系統與外部程序

- **共用小工具檔可能在 `fs*Core` 之匯入閉包內**: `_execKillKit.mjs` 為 `isPidAlive`、`fsEnsureBinsCore` 所用;在其中匯入引用 `child_process` 或 `fs` 之檔,瀏覽器即無法載入.由 `test/genFspObj.test.mjs` 封鎖內建模組之案抓到,改拆出 `_execKillVerify.mjs`.
- **只憑 PID 終止前「再查一次」仍有空隙**: Windows 先取得行程物件之控制代碼再比對起始時刻,持有期間 PID 不會重用;腳本結尾仍須引用該物件,否則控制代碼可能於 `taskkill` 完成前被回收.
- **計時器到期時「還沒讀到結果」不等於「沒有結果」**: 事件迴圈被占用時,子指令之輸出已在緩衝區而回呼尚未執行;先結束子指令、等其 `close` 讀完輸出再定案.測試以替身使計時器先到、輸出後到.
- **`src` 內不可寫 BigInt 字面值**(如 `1n`): jsdoc 會中止而測試與 eslint 皆綠;用 `BigInt(1)`,守門為 `test/_srcBigIntLiteral.test.mjs`.
- **移除 `fs*Core` 時須同改之計數**: `fsDepsFailClosed`(檔數、組數)、`fsNoNode`(檔數下限)、`genFspObj` 之缺方法表、`fsInvalidPath` 之站點表.
- **「先核對全部、再動第一個」之函數,變異要包含「核對移到建立資料夾之後」**: 只斷言切片俱在者看不出先後,須另斷言上層資料夾未建立.核對之項目亦須含「存在而不能開啟讀取」,只看存在與種類者,被占用之切片仍會中途失敗.
- **以替身檔案系統測兩路徑各自比對時,須能只改其中一個名稱之識別**: 不分大小寫之替身兩名稱恆為同一項,拿掉任一邊之比對皆照樣全綠.
- **測試所起之長駐子行程以有限時間自行結束**(計時器到期即離開),測試行程中途被中止時不留孤兒.

### 診斷與錯誤

- **擴大某類鍵之值段時,續找位置不得跳過段內之其他憑證鍵**: Cookie 之值段向後延伸後,比對自段尾續找,其後之密碼與權杖因而不再遮罩.此類改動須以隨機組合與改前版對拍,判準為「改前有遮者現行不得漏出」,不能只驗新形.
- **以長文測 `maskDiagText` 之耗時須給 `opt.maxInput`**,否則只處理預設長度內之字元而恆綠;Windows 之 CPU 計時單位約 15.6 毫秒,倍數之基數須設下限,並與「不含該鍵之同文字」相比,單比長度倍數分不出 N 與 N 之 1.5 次方.
- **串流遮罩器之窗自切點起算**: 變動鍵之前之文字不會改變窗尾與值之相對位置,要涵蓋窗尾落在分號處,須變動第一項之值之長度;切點落在鍵中間之字樣時(如 `mycookie` 之 `cookie`),下一窗以鍵開頭而被當成標頭形.此類測試須以「改回去」驗證會紅.
- **以樣式自原始碼取代碼清單時,字元類須含數字**: 原樣式把 `UND_ERR_SOCKS5` 截成 `UND_ERR_SOCKS`,把不存在之代碼當成有實證.
- **讀取多層外來物件時,失敗須收在該層**: 各層共用最外層之 `catch` 者,任一層讀取拋錯即連同已取得之外層訊息一起遺失.

### 前端與內嵌產物

- **打包體積之元兇常是「選用功能」之靜態匯入**: 事件派發函數只為細節輸出而匯入遮罩系列,產物由約 23 KB 變 57 KB.縮小之作法是把選用功能改由進入點傳入,核心不匯入它;不可用預設參數值代替(預設值仍是靜態匯入),也不可另寫一份精簡實作(兩份會分岔).
- **守門用之相依走訪須先證明走得下去**: 進入點只有 `export { default as x } from` 時,只認 `import` 之走訪得到空集合而使「不含某模組」恆真.先斷言結果含已知模組.
- **以標記判定「已被後起者取代」之計時器,停止後須立刻返回**: `clearInterval` 不中斷本次回呼,其後之寫入與清除標記照常執行,會把後起者之標記刪掉.一般間隔之測試測不到,須在前一次開始與將結束之前後逐毫秒掃描.
- **修正時序缺陷後,須以改前版對各種先後與初始狀態對拍才寫得出影響範圍**: `domFade*` 之修正原以為只影響前一次將走完之約 10 毫秒,對拍另得兩類(元素已為終點值者、後一次帶 `delay` 者).
- **假 DOM 能證明與不能證明者要分開寫**: 事件順序與顯示狀態可用假 DOM;Tab 停駐、Enter 與空白鍵觸發 `click`、焦點外框是瀏覽器對原生元素之行為,只能以標籤與屬性間接判定,須另有真瀏覽器案.

### 測試

- **等待次數很多之隨機測試用假時鐘**: 約 2,500 次之 3 毫秒真實等待在忙碌時會逾時;改推進假時鐘後該案 39 毫秒,種子與斷言不變,兩個變異仍轉紅.
- **測試之打包次數就是忙碌時之風險**: 閒置時每份約 2 秒,整機忙碌時同一檔由 9 秒變 3 分.只打包要驗之產物(用壓縮後者同時驗大小與行為),並依份數訂 `before` 之上限.
- **盤點測試碼之時限須以 AST 判讀,不以樣式比對**: 夾具字串內之 `this.timeout(0)` 曾被誤認為該案不限時,因而漏列三個確實不足之案;`describe` 之別名(依條件選 `describe` 或 `describe.skip`)亦使整檔被漏掃.靜態判讀遇檔內會被改寫之同名變數只能視為不明,供迴圈與時限共用之清單取檔內唯一之名稱.
- **時限不足之案平時全綠,把時限改回去不會轉紅**;證明須以盤點結果加機制示範,不能以單跑結果代替.
- **夾具原始碼以換行串接陳述式時,次行以 `[` 或 `(` 起首者會與前行相接成一個運算式**,夾具改以宣告起首.
- **變異或全套出現「無結果」、大量案數不見、bash fork 失敗、`spawn UNKNOWN` 時先查結束碼與系統記憶體認可量**: 0xC000012D 與 0xC0000409 於本機皆為記憶體不足所致,一次 19 紅隔後重跑全綠;此類結果須重跑,不算轉紅.

### 文件合併

- **各區交付之 README 草稿須逐句以改前版與現行實跑對照後才併入**: 本批草稿有 4 處與實測不符(文字內之 `cookieCount` 並不遮罩、函數帶 `message` 者於 `cvErr` 與 `getErrorMessage` 之結果不同、`cause` 鏈之條件寫窄、`domFade*` 之影響範圍寫窄).
- **草稿之版本標示以已發布之版號為準**: 各區各寫各的「晚於」版號,併入時須一律改為現行已發布版.

## 2026-12-24 第二批(檔案附寫與串流之完成時點、markdown、截斷與診斷代碼、錯誤訊息)

### 檔案附寫

- **Windows 以 `'a+'` 開啟資料夾不會報錯**,到寫入時才得 `EISDIR`;故「對象是不是一般檔案」須自行以狀態判定,不能靠開檔失敗.開啟具名管道、裝置本身即有作用,判定須先於開檔;開檔後再以 `fstatSync` 判一次,以防其間被換掉.以 `'a+'` 開啟目標已不存在之目錄連結,還會在連結所指之處建出空資料夾.
- **注入之 fs 所回之狀態不可直接拿來比大小**: 缺 `size` 時 `undefined > 0` 為假,「不知道檔尾」會被當成「空檔」而照寫.先判是否為大於等於 0 之有限數字.
- **附寫不可沿用覆寫類「先移除硬連結之名稱再重建」之作法**: 附寫須保留原內容,移除後各名稱之內容即分家.
- **會刪除來源之函數,逐名稱試驗時每次都要重建來源**: `fsMergeFiles` 成功後刪切片,只建一次切片而連試多個輸出名稱時,第一個成功,其後皆以「切片不存在」失敗,而被誤讀為「這些名稱已被拒絕」.判「被拒」須看失敗訊息所指之參數,並對調試驗次序再跑一次.

### 串流之完成時點與測試方法

- **寫入流之 `finish`、讀取流之讀畢(`read()` 得 `null`、`end`)都不是檔案已關閉**: 其後才關閉並發出 `close`.於此即回報完成者,呼叫端隨即改名資料夾會得 `EPERM`(實測寫入流約百分之一,讀取流約千分之四),易被當成環境偶發.核對寫檔函數之完成時點時,一併核對同一流程內只讀不寫之串流.
- **發生率低者,少數幾次實跑為 0 次不足以判定沒有問題**: 發生率千分之四者跑 100 次,一次都沒遇到之機率約三分之二.改記錄「回報完成之當下是否仍有未關閉之串流」(每次必現),並附不經串流之對照組.
- **把偶發改成必現: 扣住關閉**.`fs.createWriteStream(p, { fs: { open, write, close } })` 可換掉實際之 `close`,由測試決定何時放行,即可斷言「關閉前未落定、關閉後才落定」,不必反覆執行.讀取流同理(`{ open, read, close }`).
- **`stream/promises` 之 `pipeline` 是否等到關閉,視串流而定**: 寫入流以 `emitClose: false` 建立者,落定時尚未關閉;來源為非同步產生器而出錯者亦同.來源為串流而出錯者則會等.推論前先以扣住關閉之方式實測.
- **以 `for await` 讀取內建讀取流者,讀畢與讀取出錯時,迴圈皆於串流關閉後才結束**;迴圈本體出錯而提前離開者,或以 `emitClose: false` 建立者則不等.改用 `readable`、`data`、`end` 事件自行收尾者一律不等,須自行等 `close`.
- **`autoClose: false` 之讀取流讀畢後不會自行關閉**: 等關閉之前須自行銷毀;先定下結果再銷毀,以免銷毀時之錯誤蓋過已得之結果.
- **`destroy()` 可同步再發出 `error`(自製串流)**: 錯誤監聽內又呼叫 `destroy()` 者會互相呼叫至堆疊溢位,溢位若發生於開始等待關閉之前,Promise 永不落定.銷毀集中於一個記住已銷毀者之函數,且一律先記下結果才銷毀.內建串流之 `destroy()` 只發一次且於其後才發出,只用內建串流測不到;測試須含「每次都發」與「只發第一次」兩種.
- **沒有 `error` 監聽之串流,銷毀中發出之 `error` 會由 `emit` 拋出而中斷銷毀,檔案因此未關閉**: `for await` 結束後即屬此情形,銷毀前先掛空的監聽.
- **非同步函數之 Promise 不會早於函數本體結束**: `for await` 還在等讀取流時,先 reject 內部之 Promise 也不會讓呼叫端收到.因此少等一端之錯誤寫法,有時會被本體之等待遮住;測試須選一個本體已經離開迴圈之時點(如在多塊之檔中途失敗).
- **測試替身須與契約同步**: 開始等待 `close` 之後,從不發出 `close` 之替身會使各案等滿上限.先查全部自製串流之替身再改程式,讀取流與寫入流皆查.
- **延後落定後比對新舊之事件次序,須以單一串流為單位**: 逐檔處理者改為前一檔關閉後才開下一檔,跨檔之整體次序因此不同而屬預期;各串流自身之事件次序與結果才是應相同者.
- **變異可用模組載入掛鉤於記憶體內取代原始碼**(`module.registerHooks`): 不改檔,中斷時不會留下壞掉之原始碼;取代之錨點須斷言恰命中一次,否則變異沒有生效而被誤判為存活.會造成懸置之變異加 `--bail`,否則每案各等一次逾時.
- **mocha 於載入階段失敗時沒有摘要行**: 只擷取 `passing`、`failing` 之摘要腳本會印出空白,不可當成結果,須看原始輸出.

### markdown 之產生與切章

- **表格之跳脫要照解析器之順序想**: 先分欄、再解析行內語法.故行內程式碼內之 `|` 也要補反斜線(分欄時還原),而補不補要數前面連續反斜線之奇偶,只看前一字遇 `\\|` 會多出一欄.
- **標籤起首之 `<` 用 `&lt;`,不用 `\<`**: 網址緊接在前時,反斜線會被算進網址而標籤生效.使用端已寫成 `\<` 者也要一併改寫.
- **反引號是不是程式碼之起點,不同解析器看法不同**,共四種情形: 落在連結之目標或標題內;有未成對之反引號而另有 `[` 或內容含反引號之程式碼;`[` 之後之程式碼內容含「](」;與前面之裸網址之間沒有空白.第二種之成因是 `markdown-it` 記有各長度之反引號最後出現之位置,略過一段後該記錄會變小而誤判沒有結尾.遇到這四種就整格改用保守寫法,比逐一模仿各解析器穩;實際文件約 47 萬個相異之格,只有 1 個因第一輪之後加上之條件而改變顯示.
- **放行「已寫成連結之網址」時,不能只看連結本身**: `[` 之前緊接另一個網址或 `]`,方括號內另有方括號、連續之反引號或 `~`,圓括號內有二層圓括號,都會使某一解析器不把它當成一個連結,其後之程式碼跟著錯開.判定須於遇到 `[` 之當下做,到了 `](` 才回頭看時,其間若有行內程式碼,已看不出 `[` 之前緊接網址.放行之條件先以各解析器列舉短組合定出,再以隨機長組合找漏.
- **保證要寫明以哪些解析器核對**: 只以開發依賴所附之版本核對者,對新版與其他實作不一定成立;`markdown-it` 14、`marked` 4 與 18、lute 四者各有自己的例外.文件寫明成立之範圍與各自之例外,不寫成無條件.
- **清單記號同一行之圍欄,不能只把結尾之縮排上限加大**: 只加大上限時,與 `markdown-it` 不同之隨機文件反而變多.還要以清單項之結束為界,並判定「緊接於段落之下而不能另起清單」者.
- **段落之起始欄位由第一行決定,續行不改;段落除空行外,還止於標題、圍欄、分隔線與底線式標題之底線**: 清單項之文字常於下一行頂格續寫,以續行之縮排重設者,其後同級之項會誤判為段落之文字;不認分隔線者,其後號碼不是 1 之項亦然.只改續行一項而不認分隔線,會使原本正確之文件變錯,兩者須一起改.清單項之內容為標題、分隔線或縮排之程式碼者不是段落,亦須分開.
- **手寫之期望值要逐案與參考解析器比對**: 「不能另起清單」有一案之期望值寫反,把錯誤釘成測試,到第三輪才發現.
- **比對要逐份看舊、新、參考三者**: 只看總數會以為改善,看不出原本相同而改後不同之文件.剩餘之不同再看「補一個空行後是否相同」,才知道已知限制之文字寫得對不對.
- **隨機案須斷言語料確有走到要測之分支**: 第一輪表格隨機案之第一版幾乎沒有成對之反引號(1,500 筆只有 23 筆),全綠而沒有測到程式碼;加上計數斷言才看出.對付特定組合者另用樣板產生(如反引號必落在連結目標內、連結之後必接行內程式碼).
- **線性耗時之寫法**: 有沒有關閉之圍欄,改由後往前記「其後可結束者之最大個數」,不逐一往後找;是否緊接於網址之後,以只往後走之指標記最後一個空白與網址起首,不逐次往回找(大量連結時為平方時間);`/[ \t]+$/`、`/(\\*)\|/` 遇長段空白或反斜線為平方時間,改用迴圈;`Math.max(...陣列)` 遇大量元素會溢位.
- **以變異找出沒有案之分支**: 三輪 99、135、64 種各有 8、9、6 種因缺案而存活,多為「較保守之判斷被放寬」一類,隨機案不會轉紅,須直接釘住文件所寫之判準.補上之案也要重跑變異: 有 3 種補案後仍存活,因為該案之後續各行縮排過深,兩種寫法切出之標題相同;要讓判定之不同影響到其後看得到之標題才算測到.判為等價者以大量隨機輸入逐一比對輸出,並附一個必有差異之對照,證明該批輸入有走到該處.變異也可能使程式不會結束,執行器須有時限,並以原版能結束作對照.

### 截斷與代理對、診斷代碼

- **加防護前先算該處到不到得了**: `lowerFind` 之 `p.slice(-100)` 原擬一併改,逐段計算欄名、運算子與索引之最大長度後得知切點恆在 `$and`、`$or` 之段內,寫不出會轉紅之測試,故只留註解說明.
- **截斷類之期望值另算**: 以逐碼位累加算出理想結果,再對 `from`、`ellipsis`、`inclusive` 與各長度之全組合比對;只寫幾個例子時,取尾與刪節號本身之截短容易漏.
- **孤立代理碼元須有案**: 只看高位或只看低位之寫法對成對字元全對,卻會誤刪輸入本來就有之孤立碼元.
- **奇偶位置須各測一次**: 截點由長度推算之函數,夾具多一個或少一個前綴字元,才能一案落在代理對中間、一案不落;首版兩例奇偶相同,測不到.
- **帳本寫「原已避開」之站點亦須以規則之每一點實測**: `cutAt` 只驗過成對者即列為合規,實際會丟掉孤立高位.
- **遮罩之新舊比對以獨立之理想輸出為準**: 把孤立代理碼元換成一般字元交舊版遮、再換回來比;只以「新版較長」判為露出會誤報(孤立碼元為秘密之首碼元時,新版多的是一個 `***`).
- **下游掃描除找釘住之字面,另找測試內自寫之截斷替身與凍結之改前實作,並列出含非 BMP 字元之測試檔**: 期望值由輔助檔算出者,以函數名或字面搜不到.
- **行為統一後只剩轉手之內部函數即刪除**: `execOptDbg` 不再拋錯後,與直接取 `rd.debug`、`rd.funLog` 無異,留著只會讓人以為另有規則.
- **代碼清單依來源分集合**: `NODE` 限以 Node 或 undici 實證之代碼且有測試核對,本套件自己之代碼放進去會使該核對失去意義,故另立 `WSEMI`.

### 錯誤訊息

- **Node 連主機名而各位址皆連不上時,錯誤之 `message` 為空字串**: 各次連線之錯誤在 `errors`,自身只有 `code`(`fetch` 則把它放在 `cause`).只取 `message` 者得到沒有原因之紀錄;以單一位址(如 `127.0.0.1`)測試者看不到此情形,須以 `localhost` 連一個沒有監聽之埠實測.
- **內部模式與一般模式共用同一候選階梯時,每加一個來源,兩種模式須各有案**: `getErrorMessage` 加取 `errors` 後,把內部模式之開關改為恆開,只驗錯誤物件之 `cvErr` 案照樣全綠(錯誤物件不經該路徑),補上「非錯誤之物件 `{ message: '', errors }`」一案才轉紅.

### 文件合併

- **本套件各檔之換行並不一致**(CRLF 與 LF 混用,原始碼、測試、帳本皆然): 以腳本編輯前以 node 逐檔計數判定,改後比對改前改後之 CRLF 與 LF 計數;MSYS 之 `grep -c $'\r$'` 會把 LF 檔誤報為 CRLF,不可用來判定.
- **各區分頭改同一套件時,合併後以雜湊逐檔核對「各區改到之檔等於該區、其餘等於底本」**,兩區皆改之檔另自兩個方向套用差異而得同一結果;只看測試全綠看不出漏併之檔.
