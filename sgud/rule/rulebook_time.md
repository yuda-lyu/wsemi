# 規則帳本(時間函數: 時區偏移、IANA 時區與本機時區之換算、星期、曆日差、時間差、時分秒加減)

本檔 2026-12-04(ws864,排程第 864 項〔第 849、852 項〕)新建;`rulebook_elem_b3.md` 已約 25KB,時間類之新規則另開此檔.索引見 `rulebook.md`;既有之 R-TZ-WALL-01、R-DAY-CALC-01 仍在 `rulebook_elem_b3.md`.

## R-TIME-MONO-01 經過時間一律以單調時鐘相減

- **依據**: 系統時鐘可被校時或由使用者改動;以 `Date.now()` 相減判斷逾時或間隔者,時鐘往回撥即延後(甚至不觸發),往前撥即提早.
- **單一擁有者**: `src/_nowMono.mjs` 之 `nowMono`(可帶小數)、`nowMonoMs`(整數毫秒,粒度同 `Date.now`).只可相減,不是時刻.
- **規則**:
  1. 判斷逾時、間隔、期限者用單調時鐘;對外回報之時刻、寫入檔案供他程序比對者、與檔案之修改時間比對者用系統時鐘.
  2. 以單調時鐘取得之值不寫入檔案,不交給另一個行程或執行緒(起點各自不同).
- **站點全集**(盤點指令: `git grep -n -e "Date.now()" -e "nowMono" -- src`): `alive`、`cache`、`cacheSt`、`debounce`、`pmDebounce`、`domAlert`、`_execTmpFolder`、`fsEnsureBinsCore`(等鎖之期限、進度間隔)、`execCli`、`execCliJsonRpc`、`execCliSession`(`durationMs`,2027-01-02)、`fsAcquireLock`(等待期限,2027-01-03)已套.
  刻意維持系統時鐘: `fsEnsureBinsCore` 之鎖內時刻與修改時間之比對(4 處)、`_watchHold`(與修改時間比對)、`_nowLocal`、`genClockTZ`、各暫存檔名.
- **測試**: `test/nowMono.test.mjs`(時鐘往回、往前各撥 1 小時之各函數,與全部 `Date.now()` 站點之清單);`test/execCliDuration.test.mjs`(`durationMs` 之 11 條路徑 × 系統時鐘撥回、撥快、不動);假時鐘經 `test/tools/timeKit.mjs` 之 `useFakeClock`,`Date` 與單調時鐘可分別撥動.
- **已知限制**: 單調時鐘於電腦休眠期間是否前進依平台而定(未實測);不前進者,休眠之時間不計入.
- **變更紀錄**: 晚於 1.9.136 新增(破壞性變更第 270 項).

## R-TZ-OFFSET-01 帶時區之時間字串只收有效之 UTC 偏移('Z' 或 '±HH:mm',HH 00～23、mm 00～59)

- **出處**: 排程第 864 項缺陷 1(使用端回報 `'+99:99'`、`'+24:00'`、`'|08:00'` 判為真;Gitea 編號見主控之第 846 項彙整).取代 R-TZ-WALL-01〈十四-6〉之「checkTZ 寬鬆收錄」.
- **規則**:
  1. `_tz.checkTZ` 之偏移判定為 `/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/`(ISO 8601、RFC 3339 之 time-numoffset)或結尾 `'Z'`;`_tz.isOffset(s)` 判整個字串恰為有效偏移,`_tz.offsetMin(s)` 轉分鐘數.修前之 `/[+|-]\d\d:\d\d/`(字元類內之 `|` 為字面)只檢後 6 字元有無此形.
  2. 不收 `'±HHmm'`、`'±HH'`、小寫 `'z'`、秒、單位數之時、非 ASCII 數字;`'-00:00'` 收(RFC 3339 之未知本地偏移,修前即收).**不收 `±HHmm` 之理由**: 修前即不收(`checkTZ` 要冒號),使用端全掃描無此寫法(dayjs 之 `format('Z')` 為有冒號形,未見 `ZZ`),收之屬擴充而非修正.
  3. **時之上限 23**: 依 RFC 3339 之文法(`time-hour` 為 00～23);不用現行實際偏移之範圍(−12:00～+14:00),因地方平時曾有 ±15 時以上(如 Asia/Manila 1844 年前 −15:56)且字串文法與資料無關.
  4. 適用: `istimeTZ`、`istimemsTZ`、`timeTZ2ms`(經 `_tz.parseTimeTZ`,以 `isOffset` 判定)、`isDate`(其字串判定)、`timeTZ2day`／`hour`／`min`／`past`／`expire`、`timemsTZ2day`／`hour`／`min`／`time`／`past`／`expire`,及 `getTimeDiff`、`addHour`／`addMinute`／`addSecond`、`timeTZ2offset`(經 `_tz.parseTimeAny`).
  5. **單一出處**: 牆鐘時刻之有效定義與取值為 `_tz.parseWall(t, withMs)`(無效回 null),`isWallTime` 即其結果不為 null;帶時區之秒或毫秒時間為 `_tz.parseTimeTZ(t)`,回 `{ wall, offStr, withMs }` 或 null,一個字串只解析一次(偏移之分鐘數由需要者以 `offsetMin(offStr)` 取得).`istimeTZ` 為其 `withMs` 為 false 者、`istimemsTZ` 為 true 者、`timeTZ2ms` 為兩者皆收;三者不得各自再判偏移或欄位.
- **測試**: `test/time864.test.mjs`〈缺陷1〉(6 種符號 × 100 × 100 之後綴全集 60000 個,期望取自逐字元判定之參考 `isOffsetRef`,另 17 種其他寫法;鑑別前提: 修前寬鬆判定與規格不同者 > 1000);改寫 `test/elemLevelRulesB3.test.mjs`〈十四-6〉〈十五-3〉、`test/timeWallGap428.test.mjs`(原以無效偏移驗空窗之列改用有效偏移).
- **變異**: M01(時可為 24)、M02(分可為 60～99)、M03(改回修前判定)皆殺.
- **變更紀錄**: 2027-01-02 `wl2135b`(晚於 1.9.137): 增規則 5,`istimeTZ`、`istimemsTZ`、`timeTZ2ms` 改共用 `_tz.parseTimeTZ`;全部測試檔之字串常值與其變形、隨機字串及異常值共三個種子新舊對拍 0 差.

## R-TZ-ZONE-01 時刻與時區之換算單一擁有者 `_tz`(偏移取自 Intl 或本機牆鐘之差、年份 0000～9999、含秒之偏移之處置)

- **出處**: 排程第 864 項缺陷 2、3 與新增 7、8.
- **規則**:
  1. 牆鐘一律以「視為 UTC 之毫秒數」表示,`_tz.wallMs` 以 `setUTCFullYear`/`setUTCHours` 建立(年 0～99 不對映為 1900～1999),`_tz.fmtWall` 以 `toISOString` 取字串且年份須在 0000～9999(否則 `''`).
  2. **IANA 時區之偏移**: `_tz.zoneFormatter(timeZone)` 為 `Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', era: 'short', … })`(語系固定;快取至多 1000 鍵,超過清空);`_tz.zoneOffsetMs(f, ms)` = 該時區之牆鐘欄位(紀元 BC 者年 = 1 − Intl 年;0000 年為 Intl 之西元前 1 年)視為 UTC 減時刻(取至整秒).修前 `genClockTZ` 以 `Date.UTC` 致 0099 年偏移為 `+16655048:06` 類、0000 年之年得 0001.
  3. **本機時區之偏移**: `_tz.localOffsetMs(ms)` = 本機 getter 之牆鐘(`getFullYear` 不對映)視為 UTC 減時刻;不用 `getTimezoneOffset`(V8 對含秒之偏移截去秒,如 Europe/Amsterdam 1800 年 +00:17:30 得 −17).
  4. **含秒之偏移(約 1900 年前之地方平時)**: `_tz.zoneWall(ms, f?)` 回 `{ wall, isoWall, offM }`——`wall` 為真實牆鐘(時刻加精確偏移),供不含偏移之輸出(`date2dayTZ`、`nowDay2str`、`now2strp`、`nowms2strp`、`genClockTZ` 之 `stamp8`／`date8`／`day8`／`getTimestamp`／`getDay`／`getDate`);`offM` 為偏移取最接近之整分(半分遠離 0,`roundOffMin`),`isoWall` 為時刻加 `offM`,供含偏移之 ISO 字串(`date2str`、`datems2str`、`date2strTZ`、`datems2strTZ`、`now2str`、`nowms2str`、`genClockTZ().iso8`),使字串以 `Date.parse` 即得原時刻.偏移為整分者(1900 年代以後之各時區)兩者相同.不用 dayjs 之 `format('Z')`(捨入至 15 分).
  5. **時刻輸入**(`_instant.mjs`): Date 以 `Date.prototype.getTime.call` 之內部槽判定(他 realm 之 Date 收、偽造標籤與 Proxy 不收),數值只收有限之原始數字(小數依內建 Date 截去;超出 ±8.64e15 無效).**數字字串不收**(排程第 868 項,2026-12-04 ws867b): `'2026'` 一類字串究為年份或毫秒無從分辨,原以 `isenum` 當毫秒,`date2dayTZ('2026', 'America/New_York')` 靜默得 1969-12-31(主控依原則 1、3 收嚴);為 R-NUM-INPUT-01(數值輸入收字串型數字)之明示例外.型別全集(改前→改後): 有限數字(含 −0、小數)收→收;有效 Date(含他 realm)收→收;數字字串(`'0'`、`'2026'`、`' 12 '`、`'-1'`、`'+5'`、`'.5'`、`'1e3'`)**收→`''`**;時間字串(`'2026-01-01'`、`'…T00:00:00Z'`)`''`→`''`(本家族原即不收);非數字字串、包裝物件、BigInt、布林、null、undefined、NaN、±Infinity、超出範圍、Invalid Date、物件、陣列、函數、Symbol、偽造標籤、Proxy `''`→`''`.測試 `test/instantInput.test.mjs`.
  6. **反向 `time2msTZ`**: 以牆鐘前後各 1 日之偏移(offB、offA)為候選、回驗候選時刻之偏移(sB、sA)即候選偏移,得唯一、空窗或重疊;前提為其間至多一次轉換,依此四個取樣只可能為: 唯一(sB=sA∈{offB,offA})、重疊(offB>offA、sB=offB、sA=offA)、空窗(offA>offB、sB=offA、sA=offB;推移後之時刻即兩候選,其回讀即由此確認).**不屬上列者(兩次以上轉換)四種處置皆回 `null`**(排程第 874 項,2026-12-04 ws867c;fail-closed,原則 1;原回傳某一候選或推移值而可能錯誤).限制(固定取樣之固有限制,JSDoc 同載): 兩次以上轉換而取樣看不出者無從偵測,可能重疊判唯一、或存在之時刻判空窗而回推移值;空窗推移後之牆鐘若又因下一次轉換出現兩次,回與推移相應者(不另依 Temporal 取最早/最晚).每 6 小時取樣掃描 IANA 全部時區 1850～2100 所見相鄰轉換最短 167 小時.呼叫次數: `formatToParts` 3 次(offB=offA)或 4 次,未因回驗增加.測試 `test/time2msTZ.test.mjs`(合成時區: 注入 `_tz.zoneOffsetMs` 之偏移表與 Intl 層偽造時區);`opt.disambiguation` 同 TC39 Temporal 之 ZonedDateTime(`compatible` 預設: 空窗以空窗前之偏移、重疊取早;`earlier`: 空窗以空窗後之偏移、重疊取早;`later`: 空窗同 compatible、重疊取晚;`reject`: 回 null),opt 以 `getOptReader` 讀一次.牆鐘年份 0000～9999,換算後之時刻可在 UTC 之範圍外(同 Temporal).
  7. **now2str 系**(缺陷 3): 經 `_nowLocal.mjs`(`Date.now()` → `zoneWall`)格式化,不經 dayjs;不受使用端 dayjs 全域語系與 `preParsePostFormat` 影響(修前加阿拉伯語系時得 `٢٠٢٦-١٢-٠٤…`).
- **外部套件查核(dspec〈函數歸屬與數值計算來源〉二)**: dayjs(已依賴)之 utc／timezone 外掛須 `dayjs.extend` 改全域、年 0～99 對映、`format('Z')` 捨入至 15 分、受全域語系影響——屬外部實作之已知缺陷無法以包裝避開;Temporal 於 Node 24 須旗標(`--harmony-temporal`)、瀏覽器支援不齊,不能作為執行期依賴,只作測試外之對拍參考.故以內建 `Intl.DateTimeFormat`(成熟之 ICU 時區資料)與 `Date` 之 UTC 方法包裝,未自寫時區資料或曆法.
- **驗證**: 參考解 `test/tools/timeRef864.mjs`(偏移取自 Intl `timeZoneName: 'longOffset'`,與被測之「牆鐘欄位相減」不同取法;牆鐘以 Hinnant 整數算法,不經 Date;反向以前後 36 小時逐小時之偏移為候選);對拍(探測腳本,數字見 ws864 報告): 15 個時區 × 正向 368250 次對參考解與對 Temporal 皆 0 差、反向 4 模式 485640 次對 Temporal 0 差、本機 15 時區子行程 × 334125 次 0 差.
- **變異**: M04(紀元不換算)、M05(`wallMs` 改 `Date.UTC`)、M06(有號 `Math.round`,負半分朝 0;America/Indiana/Knox 1850 −05:46:30 → −05:47)、M07(`getTimezoneOffset`)、M08(真實牆鐘改整分牆鐘)、M09、M10、M11(now2strp 改回 dayjs)、M20～M25、M29、M32 皆殺.
- **站點全集**: `src/_tz.mjs`、`src/_instant.mjs`、`src/_nowLocal.mjs`、`src/genClockTZ.mjs`、`src/now2str.mjs`、`src/nowms2str.mjs`、`src/nowDay2str.mjs`、`src/now2strp.mjs`、`src/nowms2strp.mjs`、`src/date2str.mjs`、`src/datems2str.mjs`、`src/date2strTZ.mjs`、`src/datems2strTZ.mjs`、`src/date2dayTZ.mjs`、`src/time2msTZ.mjs`.盤點: `Grep "Intl.DateTimeFormat|Date.UTC|getTimezoneOffset" src` 除 `_tz.mjs` 外 0 處(2026-12-04).

## R-TIME-CALC-01 星期、曆日差、時間差、時分秒加減與固定偏移換算不經本機時間

- **出處**: 排程第 864 項新增 5、6、8(第 849 項星期;使用端之持倉天數、瞬時差、固定位移換算).
- **規則**:
  1. `getDayOfWeek(g)`(0 為星期日～6,同 `Date#getDay`)、`getMonthNthDayOfWeek(g, n, w)`(n 為 1～5 或 −1～−5,−1 為最後一個;g 為 `'YYYY-MM'` 或 `'YYYY-MM-DD'` 只取年月;無第 n 個回 `''`)、`getDayDiff(gStart, gEnd)`(gEnd − gStart 之整數日,O(1)):日曆欄位於 UTC 運算.
  2. `getTimeDiff(tStart, tEnd, unit)`: 同為帶時區者依偏移換算為時刻相減;同為不帶時區者(日、秒、毫秒時間)視為同一固定時區之牆鐘相減;一帶一不帶回 null;`unit` 為必須參數(`'milliseconds'`～`'days'`,只認自有鍵;無效回 null,不以預設代之以免單位錯而不自知),不取整.
  3. `addHour`／`addMinute`／`addSecond(t, n)`(`_addTime.mjs` 單一實作): 牆鐘加 n × 固定長度,偏移與精度照輸入('Z' 仍為 'Z');`timeTZ2offset(t, offset)`: 同一時刻換成另一有效偏移之寫法.
  4. 數值結果無效回 null,字串結果無效回 `''`(dspec §5.3 C3);整數參數以 `iseint`(數字字串可).
- **驗證**: 窮舉(探測腳本): `getDayOfWeek` 全部 3652425 日對 Sakamoto 0 差;`getDayDiff` 全部日對兩錨點(各 3652425)對 Hinnant 日數 0 差;`getMonthNthDayOfWeek` 全部 120000 月 × 10 個 n × 7 個 w(840 萬)對逐日列舉 0 差;`addHour`／`addMinute`／`addSecond`／`timeTZ2offset`／`getTimeDiff` 隨機各 30 萬對參考解 0 差.
- **變異**: M14、M16～M19、M26～M28、M30、M31 皆殺;M15(n 收 −6)為等價(任一星期於一月內至多 5 次,n = −6 時 d ≤ 31 − 35 < 1 必回 `''`).
- **站點全集**: `src/getDayOfWeek.mjs`、`src/getMonthNthDayOfWeek.mjs`、`src/getDayDiff.mjs`、`src/getTimeDiff.mjs`、`src/_addTime.mjs`、`src/addHour.mjs`、`src/addMinute.mjs`、`src/addSecond.mjs`、`src/timeTZ2offset.mjs`、`src/_tz.mjs`(`parseTimeAny`).

## R-TIME-NODAYJS-01 判斷函數與 now2str 系不需 dayjs

- **出處**: 排程第 864 項評估 4(使用端回報只用判斷函數之 UMD 內嵌 dayjs,約 +9 KB).
- **規則**: `isday`、`istime`、`istimems`、`ismonth`、`istimeTZ`、`istimemsTZ`(連帶 `isDate`)與 now2str 系不 import `_dayjs`／`dayjs`,dayjs 不可用時不再拋 `invalid dayjs`.仍經 dayjs 解析者(`timemsTZ2past`／`expire`、`timeTZ2past`／`expire`、`getTimeObj`、`addMonth`)維持 dayjs 不可用時之失敗形式: `timemsTZ2past`／`expire` 於 t 驗證**之後**自呼叫 `_dayjs.assertDayjs()`(無效之 t 仍回其錯誤物件,同修前;外審 sol 第 3 條).
- **證據**: 變更函數之匯入閉包(67 檔)之裸匯入只有 `lodash-es`;迷你 UMD(dayjs 不列 external,模擬下游打包): `isday`＋`istime` 16388 → 10828 位元組、`istimemsTZ` 16376 → 10837,皆不再內嵌 dayjs;`now2str` 7575 → 10914(不再內嵌 dayjs,但 `_tz` 較大,只用 now2str 者體積增加);完整 UMD 於無 dayjs 全域之 vm 環境呼叫上列函數皆不拋錯.
- **變異**: M12(`isday` 改回修前)、M13(`assertDayjs` 移回 t 驗證前)皆殺.
