# 規則帳本(佇列之讓出與成本;前端語法之下限)

2026-12-30 新建(晚於 1.9.130);`rulebook_timer.md`、`rulebook_umd.md` 之相關條目另見各檔.全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-QUEUE-YIELD-01 佇列於作業間讓出執行權而不用計時器;取出與派發之成本不隨積壓平方成長

- **依據**: `pmQueue` 於每個作業前等待 1 毫秒之計時器,Windows 之計時器解析度約 15 毫秒,5,000 個空作業約需 76 秒而 CPU 只用 0.5 秒(使用端回報);瀏覽器之計時器另有 4 毫秒下限,背景分頁更受節流.
- **單一擁有者**: `src/_yieldTask.mjs`(讓出至下一個巨任務)、`src/_fifo.mjs`(先進先出之容器);皆內部,不進 index.
- **規則**:
  1. **讓出之語意不可省略**: 作業不於呼叫當下同步開始;前一作業之後續處理(含鏈接之多段 `then`、以 async 函數包裝者)先於後一作業之開始.故須讓出至下一個巨任務,不可改為微任務.
  2. 依序用 `setImmediate`(Node)、`MessageChannel`(瀏覽器與其 worker)、`setTimeout`(兩者皆無或不能建立),於呼叫當下取用.
  3. `MessageChannel` 之埠只於有等候者時使行程不結束(`ref`、`unref`),沒有等候者時行程可自行結束.
  4. 取出以指標前移,已取出之格達 1,024 且過半才截去,搬移之總數與個數成正比;不以 `splice(0, 1)` 或 `shift()` 逐一移出.
  5. `queue` 之 `opt.useSnapshot`(預設 `true`)恰為 `false` 者,`message` 事件不帶佇列快照.`pmQueue` 只以 `get` 取用,故內部不傳快照.只於給了該自有鍵時才判定(`readNewKey`),警告與 `takeLimit` 併於同一次 `flush`,`opt.debug` 至多讀一次.
  6. (2026-12-31,ws2063,晚於 1.9.133)**派發不遞迴**: `message` 監聽器內同步呼叫 `cb`、`push` 所觸發之派發只記下,由最外層依序續派(`src/queue.mjs` 之 `dispatch`).改前逐筆遞迴,同步取用並同步 `cb` 者積壓約兩千筆即超過呼叫堆疊,其後之消息留在佇列而不再派發.
     - 輪到時重新判定(`isDue`): 佇列已空者不派發;記下後處理中數量增加而達 `takeLimit` 者不派發(增加者完成時之 `cb` 會再觸發);未增加者照派,一次取用多筆而只呼叫一次 `cb` 之寫法才不會停住.`clear` 一併取消所記下者.
     - 次序: 某次派發之全部監聽器先返回,才派發其間所觸發者;改前為在監聽器中途插入.取用之項目與次數不變.
- **站點**: `src/pmQueue.mjs`、`src/queue.mjs`.盤點指令: Grep `src` 之 `delay\(1\)`,應為 0(2026-12-30 實跑為 0,同式於改前之 `pmQueue.mjs` 命中 1).
- **測試**: `test/pmQueueYield.test.mjs`(次序三種寫法、`setTimeout` 不前進仍完成、三種讓出方式、行程之結束、複製與搬移之計數、無 `setImmediate` 之真瀏覽器);規則 6 為 `test/queueBacklog.test.mjs`(積壓之筆數、巢狀深度、次序、`takeLimit`、`clear`;以事件閘門控制先後).效能以計數驗,不以牆鐘時間驗.
- **變更紀錄**: 2026-12-31 ws2063 規則 6(修正缺陷,非破壞).2026-12-30 wc1966 新增;破壞性變更第 226 項(時序);`opt.useSnapshot` 只新增選項,非破壞.

## R-FRONT-SYNTAX-01 `src` 不使用使瀏覽器下限升高之語法;README 載明最低版本與依據

- **依據**: 正則之 lookbehind 於 Safari、iOS 16.4 以前為語法錯誤,且於載入時即發生,整個套件不能用,與是否呼叫該函數無關(使用端回報).
- **規則**:
  1. `src` 內不得有 lookbehind(`(?<!`、`(?<=`),含以字串建立之正則.
  2. 不得有正則之 `v`、`d` 旗標與區域修飾(`(?i:`);`Object.hasOwn` 只用於 Node 專用之函數,前端所經之路徑用 `Object.prototype.hasOwnProperty.call`.
  3. 語法(語法盤點 2026-12-30: `src` 695 檔與打包產物)之下限為 Chrome 85、Firefox 79、Safari 14.1,載於 README〈Oldest versions that can be used〉.要用使下限升高之語法者,先改該節並列為破壞性變更.
  4. **改寫 lookbehind 時不得成平方**: 「前面不是反斜線」改為由該處往前之反斜線一併取入,而不是自每一個反斜線起各試一次.`_diagKit` 之兩處: JSON 鍵結尾(`RE_JSON_KEY` 於錨定結尾之片段比對)、已成文字之終端機色碼(命中後再往前併入反斜線).
- **證明**(2026-12-30): 以遮罩測試集與固定種子之隨機文字 20,000 組,新舊兩版之 `maskDiagText`、`maskDiagCopy` 結果逐字相同;8 萬個反斜線之長串,新舊皆不到 1 毫秒,未防護之寫法約 3～4 秒.
- **測試**: `test/frontSyntax.test.mjs`.未於舊版瀏覽器實測.
- **變更紀錄**: 2026-12-30 wc1966 新增;非破壞.
