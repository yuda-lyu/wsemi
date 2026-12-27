# 累積經驗(較早之章節)

本檔由 `experience.md` 於 2026-12-26 抽出(只搬移,標題與內容不變),索引見該檔.內文之「本檔」「上節」等為抽出前之說法.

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
