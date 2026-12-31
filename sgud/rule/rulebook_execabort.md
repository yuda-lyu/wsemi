# 規則帳本(外部程序之取消與輸出字碼頁)

2026-12-30 新建(晚於 1.9.130);`rulebook_exec.md` 與 `rulebook_execopt.md` 已近或逾 30KB,故另檔.全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-EXEC-ABORT-01 `execProcess`、`execCli` 之 `opt.signal`: 取消時終止整棵程序樹,確認結束後才以 `signal.reason` 拒絕

- **依據**: 使用端自寫「中止時結束子程序」而只結束直接之子程序,其孫程序留下(使用端回報).
- **單一擁有者**: `src/_execAbort.mjs`(內部,不進 index): `execAbort`(中止之處置)、`untilAbort`(等一個 Promise 或中止)、`delayAbort`(等一段時間或中止).值之檢測為 `isAbortSignal`,經 `readNewKey`.
- **規則**:
  1. 中止之處置同逾時: 以 `execProcessKillPid` 終止子程序與其子孫.
  2. **落定時機**: 終止程序已回報且子程序已 `close` 才拒絕,使呼叫端收到時子程序與其子孫皆已結束.終止程序限時 15 秒(Windows 之 `taskkill` 本身無時限);其回報後 3 秒仍無 `close`(孫程序握著管線而子程序已先結束)即銷毀管線並落定.
  3. 以 `signal.reason` 之原值拒絕,不包裝、不附子程序之輸出.`execCli` 其他失敗皆為結果物件,只有取消為拒絕;呼叫端以 `signal.aborted` 判別.
  4. **先發生者決定**: 子程序已結束、逾時已觸發、無法啟動者先發生時,其後之中止不生作用;中止先發生者,逾時計時器即清除.
  5. 呼叫時已中止者不起任何子程序,含 `codeCmd` 為 `'auto'`、`'system'`、`'ansi'` 時之查詢;查詢期間中止者亦同.
  6. `execCli`: 中止後不再重試;等待重試間隔,或等 `stopRetryIf`、`beforeRetry`、`validate` 之 Promise 期間中止者立即拒絕.最後一次嘗試已定案後才中止者回傳該次結果.
  7. **給了而無效即拒收,不視為未給**(視為未給則呼叫端無從取消而不知): `execProcess` 拒絕、`execCli` 回失敗結果,訊息 `invalid opt.signal: must be an AbortSignal`,不起子程序.`undefined`、`null` 為未給.
  8. 落定後不留監聽器與計時器(強制落定者留 `close` 之監聽以通知 `exit`,見 R-EXEC-EXIT-01;不使本程序延後結束).`onTrace` 之事件: 中止為 `kill` 與 `settle`(`reason: 'abort'`),`signal` 無效為 `settle`(`reason: 'signal'`).
- **站點**: `src/execProcess.mjs`、`src/execCli.mjs`.`execCliSession`、`execCliJsonRpc` 已有 `stop()`,不另給.
- **測試**: `test/execAbort.test.mjs`(`execCli` 與 `execProcess` 三種模式;孫程序以 `detached` 起,只結束直接子程序者會留下).

## R-EXEC-CODEPAGE-01 子程序輸出之字碼頁: 主控台字碼頁與 ANSI 字碼頁分開取得,`TextDecoder` 不支援者以內建對照表解碼

- **依據**: Windows 有兩個字碼頁.主控台(OEM)字碼頁為主控台程式所用,由 `chcp` 查得;ANSI 字碼頁為以 ANSI 版 API 或 C 執行階段預設編碼輸出之程式所用(如以 Python 打包之程式).中日韓、泰、越語系兩者相同,其他語系不同(美國 437 與 1252、西歐 850 與 1252、中歐 852 與 1250),解錯者得到別的字元而無從察覺(使用端回報).
- **單一擁有者**: `src/_execProcessCodec.mjs`;對照表為 `src/_oemTables.mjs`(內部,來源與核對方式見該檔檔頭).
- **規則**:
  1. **內建對照表 10 種**: 437、720、737、775、850、852、855、857、858、862,即 Windows 各地區設定作為主控台字碼頁而 `TextDecoder` 不支援之單位元組字碼頁,另加 850 之歐元版 858.`'cp850'`、`'850'`、`'ibm850'` 等寫法與 `'system'`、`'auto'` 皆用之.860、861、863、864、865、869 為舊 DOS 字碼頁而不收,需要時依同一來源增列.
  2. 437 原對照為 `windows-1252`,0x80 以上之重音字與框線皆錯,改用對照表.未定義之位元組為 U+FFFD.
  3. 單位元組解碼沒有跨段之狀態,串流解碼與整段解碼相同;`'auto'` 改判後亦同.
  4. `chcp` 輸出取最後一段數字,其後可有非數字之文字(德文以句點結尾).
  5. **`'ansi'`**: 以 `<SystemRoot>\System32\reg.exe`(絕對路徑)讀登錄檔之 ACP 一次並快取,只讀不寫;查不到者為 utf-8 且不快取,同 `'system'`.非 Windows 一律 utf-8.
  6. `'auto'` 之退路仍為主控台字碼頁.程式之輸出有時為 utf-8、有時為 ANSI 者沒有單一設定可用,由使用端依該程式擇一.
- **測試**: `test/_execProcessCodePage.test.mjs`(對照表逐碼與系統之對照檔相同、每一種切點之串流、句點結尾、ANSI 之查詢、主控台 850 與 ANSI 1252 之替身系統);`test/_execProcessCodec.test.mjs`.本機之字碼頁不變更,其他語系以替身之輸出驗.
- **變更紀錄**(兩條): 2026-12-30 wc1966 新增;破壞性變更第 227 項(字碼頁);`opt.signal` 只新增選項,非破壞.

## R-EXEC-EXIT-01 強制落定後,子程序真正結束時以 `opt.onTrace` 通知一次 `exit`

- **依據**: 逾時或中止後已終止程序樹,3 秒仍無 `close` 者強制落定,呼叫端無從得知子程序何時真正結束(排程第 2004 項,2026-12-31).
- **單一擁有者**: `src/_execExitTrace.mjs`(內部,不進 index),`execProcess`、`execCli` 與 `execCliSession` 共用,`execCliJsonFile` 經 `execCli`,`execCliJsonRpc` 經 `execCliSession`.
- **規則**:
  1. 只有強制落定者通知;按時收到 `close` 者沒有此事件,事件序列與先前相同.`settle` 仍恰一次且先於 `exit`.
  2. 欄位 `{ pid, code, signal }`: `code` 為離開碼數字或 `null`,`signal` 為訊號名稱或 `null`.
  3. 由 `close` 觸發: node 於子程序已結束且其管線皆已關閉後才發出,故通知當下該 PID 已不存在.`execProcess` 強制落定時銷毀三條管線,衍生行程握著管線者不再阻擋 `close`;`execCli` 未給 `opt.exitGraceMs` 者不銷毀管線,衍生行程放開後才通知,可能晚於其後之 `attempt` 與 `done`.
  4. 只表示子程序本身已結束,不表示其衍生之行程已結束.子程序早已結束而衍生行程仍握著管線者,落定後隨即通知.
  5. 不多持有參照: 監聽器為原有之 `close` 監聽器,不另設計時器,本程序之結束時刻不變.
  6. `execCliSession`(2026-12-31,主控裁示 #449): 強制落定為 `stop()` 或逾時而終止後,`killWaitMs` 仍未結束(`settle` 之 `exited: false`);管線不銷毀,衍生行程握著者於其放開後才通知.
- **不通知**: 執行中管線讀取失敗之提早落定,不屬強制落定.
- **盤點指令**: Grep `src/` 之 `execExitTrace(`.
- **測試**: `test/execExitTrace.test.mjs`(工具 `test/tools/execForcedKit.mjs`: 終止程序換成只記錄之替身,使子程序於強制落定後仍在,再放行).

## R-EXEC-TMPFOLDER-01 `execProcess` 之 `opt.useTmpFolder`: 子程序用專屬之暫存資料夾,結束後整夾刪除

- **依據**: 單檔打包之執行檔(如 PyInstaller 之 onefile)每次執行把自己解開到系統暫存資料夾,逾時被結束時來不及刪除.使用端只能以資料夾名稱或時刻辨識殘留;何時可刪只有本函數知道(2026-12-31).
- **單一擁有者**: `src/_execTmpFolder.mjs`(內部,不進 index): `hasTmpEnv`、`createTmpFolder`、`removeTmpFolder`.
- **規則**:
  1. 恰為 `true` 才生效.未給者之環境變數、時序與事件不變.
  2. 於系統暫存資料夾以 `mkdtemp` 建立(名稱以 `wsemi-exec-` 起首),以 `TEMP`、`TMP`(Windows)或 `TMPDIR`(其他平台)給子程序.`opt.env` 已給同名變數者(Windows 不分大小寫;值為 `undefined` 亦算已給)以其為準,不建立.
  3. 建立失敗者不起子程序,`settle` 之 `reason` 為 `'tmpFolder'`,拒絕值為 `tmpFolder[<碼>]:\n…`,不含路徑.
  4. **刪除之時機**: 子程序 `close` 之後.正常者於 `settle` 之前刪除(`cleanup` → `settle`),使呼叫端收到結果時已無殘留;強制落定者於 `exit` 之後(`settle` → `exit` → `cleanup`),因子程序仍在使用.
  5. 重試合計約 1.8 秒(計時器,不阻塞).刪不掉者不影響結果,由 `cleanup` 之 `{ ok, code, n }` 回報.
  6. 每次刪除之前核對種類與識別(`_fsLink.fileId`);已被換成別的項目者不刪(`code: 'E_REPLACED'`,不重試).
- **已知限制**: 本程序先於子程序結束者(含被強制終止),資料夾留下.衍生行程仍在使用其內之檔者於 Windows 刪不掉.取得同一 inode 之同種類替換分不出(同 R-FS-SAFE-01 規則 11).
- **測試**: `test/execTmpFolder.test.mjs`.
