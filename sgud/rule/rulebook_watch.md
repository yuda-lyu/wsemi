# 規則帳本(fsWatchFolder 之被監看資料夾本身消失)

索引見 `sgud/rule/rulebook.md`〈索引〉.計時器觀察回調之規則另見 `rulebook_trace.md`(R-TRACE-01).

## R-WATCH-ROOT-ONCE-01 `fsWatchFolder` 被監看之資料夾本身消失之 `unlinkDir`,一次消失只派發一次

- **依據**: 排程第 238 項(2026-11-02,ws265,主控任務 20261102014123):`test/fsWatchFolder.test.mjs`「should notify frozen events … (fake chokidar)」偶發多一筆 `'timer'` emit(主控記錄之失敗序列 `emit` 之 `src` 為 `['watcher','timer','timer']`,期望 `['watcher','timer']`);全套偶發 1 紅,已間歇擋發布閘門.
- **成因**: 週期輪詢(`timeInterval`)偵測到被監看資料夾消失即派發 `unlinkDir`(`src: 'timer'`),並以 `setTimeout(unWatch, 1)` 延後 `unWatch`(監聽觸發中不能直接 unwatch);`unWatch` 之 `watcher.close()` 為非同步,`watcher` 於其完成後才置 `null`.輪詢回呼內耗時超過 `timeInterval` 時(同步 `stat` 於資料夾剛被刪除時變慢、`onTrace` 或監聽器阻塞、行程被排程器擱置),`setInterval` 之下一次到期時刻以**回呼開始時**計(`start` 於回呼前取得),而 `setTimeout(…, 1)` 以**建立當下**計,故下一次輪詢之到期時刻早於延後之 `unWatch`,先於它執行;此時 `watcher` 仍非 `null`、資料夾仍不存在,於是重複派發.實測(Node 24):回呼內先阻塞 60ms 再建立 `setTimeout(…, 1)`,下一次 20ms 輪詢先於該 timeout(5/5);未阻塞時 timeout 先(5/5).chokidar 於部分平台亦回報該資料夾之 `unlinkDir`(`src: 'watcher'`),與輪詢先後到達亦同樣重複.
- **規則**:
  1. 以內部旗標 `rootGone` 記「該次消失已派發」: 輪詢偵測消失時 `!exists && !rootGone` 才派發並設為 true;chokidar 回報被監看資料夾本身之 `unlinkDir`(`path.resolve(fpSpe) === fp`)時,若 `rootGone` 已為 true 則略過(不派發、不通知 `onTrace`),否則設為 true 再派發.
  2. `rootGone` 於**建立新 watcher 時歸零**(資料夾再現、`closed` 後之下一次輪詢建立新 watcher),故「一次消失」只派發一次,不是整個生命週期只一次;再現後再消失須再通知.
  3. 只有被監看之資料夾**本身**之 `unlinkDir` 計入;其子資料夾之 `unlinkDir`(及同一子資料夾之重複事件)照常派發,不設旗標.
  4. 不改: 輪詢週期、`unWatch` 延後 1ms 之設計、`onTrace` 事件之種類與順序(`watch`、`ready`、`emit`、`unwatch`、`closed`、`clear`)、`ev.clear()` 之語意.
- **來源為競態,測試不斷言來源**: 被監看資料夾本身消失時,輪詢合成(`src: 'timer'`,Windows 下 chokidar 通常不偵測)與 chokidar 回報(`src: 'watcher'`)誰先到達為競態,兩者皆正確、只派發一次.原測試於 Windows 下斷言最後一筆之 `src` 恆為 `'timer'`,最終碼整檔連跑 100 次中第 43 次失敗於 `'watcher' !== 'timer'`(同一競態之另一結果;修前則表現為重複派發而於一一對應之斷言即紅).故兩處真 chokidar 案(第一案與〈synthesize a timer unlinkDir〉案)改斷言 `src` 為 `timer` 或 `watcher`,「僅一筆」仍由事件序與一一對應之斷言釘住;`timer` 之 `src` 由假 chokidar 之決定性案(〈should synthesize unlinkDir with src timer …〉)釘住,不因此失去對輪詢合成路徑之覆蓋.此為修正測試之錯誤平台假設,非放寬時間門檻(已列報告〈需裁示〉).
- **同類掃描**: `fsWatchFile` 無輪詢合成之事件(已有 watcher 時 `tick` 不查檔案),無此缺陷;`fsEvem` 內部以 `fsWatchFolder` 監看事件資料夾,隨之修正.
- **測試**: `test/fsWatchFolder.test.mjs` 末段 5 案(假 chokidar,事件閘門,不看時間;以 `test/tools/fsWatchKit.mjs` 之 `blockLoop` 於 `onTrace` 內同步阻塞事件迴圈超過 `timeInterval` 一次,為可重現之延遲注入,同負載試驗之事件迴圈阻塞,不是等待條件之手段): ①輪詢先偵測、②chokidar 先回報、③輪詢先而 chokidar 隨後(微任務)、④子資料夾 `unlinkDir` 不受影響且其後本身消失照常通知一次、⑤再現後再消失再通知.
- **變更紀錄**: 2026-11-02(ws265)新增本規則;破壞性變更第 50 項.

## R-WATCH-ROOT-LINK-01 監看路徑本身為連結者照常監看

- 監看路徑是否為資料夾一律跟進連結(`fsIsFolder(fd, { followLink: true })`;輪詢與建立共用一處).改前不跟進,連結(junction、指向資料夾之符號連結)之根從不建立監看而沒有任何事件或錯誤.連結被移除或改為懸空者即「消失」,派發 `unlinkDir`.
- 不另設選項;要拒收連結者由使用端先以 `fsGetEntryKind` 判定.
- `fsWatchFile` 亦同(2026-12-29,wb1930,晚於 1.9.129): 路徑為指向檔案之連結者照常監看所指之檔;改前沒有任何事件.
- **連結之後接 `..`(Linux、macOS;2026-12-31,ws1708,晚於 1.9.132)**: 監看之位置為作業系統實際到達者(`realUpDiff`,R-FS-OVERLAP-01 規則 6),因監看套件先依字面消去.於**每次建立監看時**取得: 路徑或其連結可於呼叫之後才出現或改指.存在與更換之判定一律用所給之路徑,由作業系統解析;連結改指即「換成另一個資料夾」(R-WATCH-ROOT-REPLACE-01).事件之 `fp` 為實際位置.
  - **連結改指後之跟進**: 每次輪詢比對此刻之實際位置與所監看者.`fsWatchFolder` 不同即視為已更換(只比檔案識別碼不足: 同一資料夾隨其上層搬走而連結改指者識別碼不變,原路徑卻已不存在);`fsWatchFile` 不同且改指處確有該檔者,派發原檔之 `unlink`(其 `add` 尚未派發或已派發 `unlink` 者不派),停止後由其後之輪詢改看該檔並派發 `add`;改指處沒有該檔者不動作,原檔之事件照常.其餘寫法之 `realUpDiff` 恆回所給之路徑,行為不變.
  - 測試: `test/fsUpSeg.test.mjs`(實體連結,於 Linux 執行).
- **下游**: `w-data-syncer` 之 `WDataSourceFromCsv` 文件寫明連結之根不會開始監看,其 `select()` 拒絕連結之根.本條生效後它會送出 `insert`,而 `select()` 仍拒絕,須由該套件擇一配合(於入口拒收連結,或使 `select()` 亦接受).

- `clear()` 後,等待寫入完成(R-WATCH-WRITE-01)之計時器一併清除,行程可自行結束(2026-12-30 補測試: `test/fsWatchFileFirstScan.test.mjs` 之子行程案,`fsWatchFile`).

## R-WATCH-ROOT-REPLACE-01 監看路徑換成另一個資料夾者,視同消失後再出現

- 建立 watcher 之前取監看路徑所指之狀態(`dev`、`ino`,`bigint`),每次輪詢比對;為另一個資料夾者派發一次 `unlinkDir`(`src: 'timer'`)並重新監看,其後由新 watcher 通知 `addDir` 與各項 `add`.涵蓋短於輪詢間隔之改名、整夾替換、連結改指他處,以及初次掃描期間被刪除並重建(改前 `ready` 不到).
- 狀態須於建立 watcher **之前** 取: 其後才更換者由下一次輪詢得知;倒過來則其間之更換永遠看不到.任一狀態取不到或沒有識別碼者不視為已更換.
- 本身已消失之後,舊 watcher 所得之 `add`、`addDir`、`change` 不派發,否則與新 watcher 重複.
- **已知限制**: 刪除後立即重建而檔案系統重用同一識別碼者(部分 Linux 檔案系統)比對不出,由 chokidar 自身之偵測處理.

## R-WATCH-DENIED-01 夾內沒有權限列舉之子資料夾以 `error` 事件通報

- chokidar 對初次掃描與其後新增之子資料夾,遇 `EPERM`、`EACCES` 時不通報.故每個子資料夾之 `addDir` 後另開啟一次(`fs.promises.opendir`,依序逐一,不同時占用大量檔案代碼),失敗者派發 `error`: `{ fun: 'watcher', msg, fp }`,`fp` 為該夾之絕對路徑,`msg` 為帶 `code` 之 Error 而不帶路徑.已不存在者不算.每夾只通報一次,chokidar 亦通報者(部分平台)不重複.
- 其後才失去權限者不重新檢查.

## R-WATCH-ROOT-NAME-01 根之名稱符合監看套件固定略過之樣式者,仍監看其內項目

- chokidar 之 `atomic`(非輪詢時為預設)以 `/\..*\.(sw[px])$|~$|\.subl.*\.tmp/` 比對**整條路徑**,根如 `data~`、`.x.swp` 者全部事件被略過而沒有錯誤.此時關閉其 `atomic`,改以 `ignored` 對根以下之相對路徑套用同一樣式,故夾內之編輯器暫存檔仍略過.根之名稱不符合者設定不變.
- 樣式抄自 chokidar 6.0.1,升版時核對(R-DEP-MAJOR-01).

## R-WATCH-WRITE-01 初次掃描所得之檔可能尚未寫完者,待其寫完才通知 `add`

- `awaitWriteFinish` 只作用於 `ready` 之後.初次掃描所得之檔,修改時間距今不足 2 秒者先不派發,每 2 秒比對大小與修改時間,連續兩次相同才派發 `add`(`onTrace` 有 `{ type: 'hold', fp }`);等待中由 chokidar 得知其變更者以 `add` 派發,已移除者因從未通知 `add` 故 `unlink` 亦不通知(以此 `unlink` 作同步點之使用端測試會等不到,`w-data-syncer` 之 `test/sfcsv_disk.test.mjs` 有一案).其餘檔案照舊於 `ready` 之前通知.
- 故 `ready` 只代表初次掃描完成,不代表全部檔案皆已通知(`fsEvem` 同).`clear()` 與根消失時一併取消等待.
- 持續寫入而間隔短於 2 秒者於停止寫入後才通知;修改時間為未來 2 秒內者同樣等待.
- **測試**(以上各條): `test/fsWatchFolderRoot.test.mjs`(真 chokidar 與假 chokidar 各案;無權限案於 Windows 以存取控制清單、其他平台以模式位元造出,以超級使用者執行者略過).
- **盤點指令**: Grep `src/fsWatchFolder.mjs` 之 `fsIsFolder(`、`isReplaced(`、`chkDir(`、`reAtomic`、`hold(`.
- **單一擁有者**(2026-12-29,wb1930): 等待寫完之判定與檔案表在 `src/_watchHold.mjs`(`isWriting`、`genWatchHold`),`fsWatchFolder` 與 `fsWatchFile` 共用;新增之監看函數不自行實作.`fsWatchFile` 之測試: `test/fsWatchFileFirstScan.test.mjs`(連結、寫入中、等待中被刪除、`clear`;建立檔案連結須有權限,Windows 上無權限者略過,於 Linux 容器另跑).盤點指令: Grep `src/` 之 `genWatchHold(`(2 檔).破壞性變更第 215 項.
- **變更紀錄**: 2026-12-29 wa1929 新增本五條;破壞性變更第 208 項.
- **變更紀錄**: 2026-12-29 wb1930: R-WATCH-ROOT-LINK-01、R-WATCH-WRITE-01 之範圍擴及 `fsWatchFile`(破壞性變更第 215 項).
