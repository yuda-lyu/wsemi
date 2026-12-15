# 規則帳本(execCli 之重試接縫、Linux/macOS 之程序樹終止)

本檔 2026-12-03 新建(ws835,排程第 487 項①②);全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.

## R-EXEC-RETRY-SEAM-01 `execCli` 之重試接縫:`opt.stopRetryIf`、`opt.beforeRetry`(排程第 487 項②,ws835 2026-12-03)

- **依據**: 使用端(派工套件)為了「本次嘗試命中某條件即不再重試」與「每次重試之逾時依期限封頂、重試前重新排隊」兩項需求,自行複製了 `execCli` 之重試迴圈(約 120 行之接管:不重試判準、間隔公式、觀察事件序列之重現);本套件提供接縫,使其可刪除接管而行為不變.需求原文見排程第 487 項②.
- **規則**:
  1. `opt.stopRetryIf(result, info)`: 某次嘗試失敗而依既有規則將重試(非 `kNoRetry`、非 ENOENT、非離開碼 2,且 `attempt <= maxRetries`)時,於 `retry` 事件與等待之前呼叫並等待其結果;`result` 為該次結果之凍結淺複本(`attempts` 為至今次數),`info` 為凍結之 `{ n, maxRetries, delayMs, timeoutMs }`(`timeoutMs` 為該次嘗試實際採用者).結果恰為 `true` 即中止:以該次結果為最終結果(`attempts` 為 `n`),`done` 之 `reason` 為 `'stopped'`.
  2. `opt.beforeRetry(info)`: 每次重試(第 2 次起)等待之後、`attempt` 事件與啟動之前呼叫並等待其結果,`info` 為凍結之 `{ n(由 2 起算), maxRetries, timeoutMs(opt.timeoutMs 之採用值) }`.結果為物件時: `stop` 恰為 `true` 即不啟動(以上次之結果為最終結果、`attempts` 不變、`done` 之 `reason` 為 `'stopped'`;`stop` 先讀且獨立判定,不受 `timeoutMs` 之讀取拋錯影響);`timeoutMs` 依 `opt.timeoutMs` 之同一規則(`RULE_TIMEOUT_MS`,iseint timer 1~2147483647)判定,有效即為該次之逾時,否則用 `opt.timeoutMs` 之採用值(不警告).
  3. 兩回調一律以原生 Promise 承接(`callHook`,同 `validate` 之寫法): 可回傳一般值或 Promise;同步拋錯、reject、讀取回傳值之 `then` 拋錯皆不外拋、不使 `execCli` reject,視為「繼續」(`stopRetryIf`)或 `{}`(`beforeRetry`);不帶接收者呼叫(直接 `fn(...args)`,不經 `fn.call`);回傳之 Promise 不受 `timeoutMs` 約束,永不落定時 `execCli` 亦不落定(同 `validate`,文件載明).
  4. 非函數視為未給;未給兩者時行為與修前逐位元相同(迴圈之事件序列、間隔、`attempts`、`done` 之 `reason`).
  5. 兩者自 `onceOpt`(opt 展開之副本)讀取,不交 `execCliOnce`;`beforeRetry` 給之逾時只作用於該次重試(另建 `{ ...onceOpt, timeoutMs }`).
- **使用端改用對照**(派工套件之接管 → 本條之接縫;正式修改由該套件另行為之): ①「命中即不重試」(其 `stopRetryIf`) → `opt.stopRetryIf`;②重試前之 `retryFits`(剩餘 − 退避 < 最低嘗試時間即不重試) → `stopRetryIf` 依 `info.delayMs` 回 `true`;③依期限封頂每次重試之逾時(`capByHints`,於等待之後計算) → `beforeRetry` 回 `{ timeoutMs }`;④有期限時每次重試前再過非同步之 spawn 守門、守門中止 → `beforeRetry` 內 `await` 守門,中止回 `{ stop: true }`(呼叫端依閉包得知為中止);⑤截斷判定(`shape` 為非同步) → `stopRetryIf` 可回 Promise;⑥觀察事件序列之重現(`traceTakeover`、`heldDone`、`stopOnly` 之虛擬呼叫) → 本函數之事件即為同一序列,可刪;⑦每次嘗試之逾時與結果(`cut.note`) → `stopRetryIf` 之 `info.timeoutMs` 與 `result`(最終嘗試之逾時為最後一次 `beforeRetry` 所回者);⑧`done` 之 `reason`: 中止時為 `'stopped'`(其接管修前回 `'exhausted'`;要逐位元相同者於其 `onTrace` 包裝內對應).⑨有驗證且有期限之路徑: 驗證失敗後再呼叫 `execCli` 時,其後之非驗證重試間隔以該次呼叫內之次數計(自 1 起),而其接管以跨驗證輪次之累計次數計(驗證失敗一次後,其後兩次退避由 2d、3d 變 d、2d;外審 sol 第 2 輪 #06)——與其無期限路徑之既有已知差異相同;要逐位元相同者保留此路徑之接管.驗證重試(驗證於其本層、受該次剩餘時間約束)、暫時性錯誤重試、守門與診斷欄位屬其自有功能,不在本條.
- **測試**: `test/execCliRetrySeam.test.mjs`(S1~S5、B1~B3、N1 共 9 案:凍結引數與不帶接收者、於 retry 事件之前判定、`delayMs`／`timeoutMs` 之值、非 true／拋錯／reject／`then` 拋錯皆繼續、maxRetries 0／成功／ENOENT／離開碼 2 不呼叫、Promise 結果等待、`beforeRetry` 於等待之後呼叫〔時間下界〕且逾時實際套用〔真子行程逾時樹殺 `TIMEOUT after 0.8s`〕、13 種回傳之逾時判定、`stop` 中止、非函數忽略).修前紅與變異見 ws835 報告.
- **2026-12-15 ws1215a 補記**: ①`opt.failOnTruncated` 為 true 之截斷失敗(`failReason: 'truncated'`)為確定性失敗,與無法啟動子進程同列「不可重試」(內部 `kNoRetry`),**不進入重試判定——`stopRetryIf`、`beforeRetry` 皆不被呼叫**,`done` 事件之 reason 為 `truncated`(判定順序: `stopped` → `kNoRetry`(`spawn`、`truncated`)→ `enoent` → `code2` → `exhausted`);②兩回調所在之 `opt` 改經 `getOptReader` 只讀自有屬性,回調本身之呼叫次數與引數不變(R-EXEC-OWNOPT-01);③`beforeRetry` 回傳物件之 `stop`、`timeoutMs` 為呼叫端之資料而非 opt,不在只讀自有屬性之範圍.
- **變更紀錄**: 2026-12-03 新訂(ws835).外審 sol #04(`then` getter 使 execCli reject)、#06(接縫不足以涵蓋非同步判斷與重試前之守門)後,同輪由 `retryTimeoutMs`(同步、只給逾時)改為 `beforeRetry`(可等待、可中止),兩回調改經 `callHook`;sol 第 2 輪 #04 後 `stop` 獨立先判.

## R-EXEC-KILLTREE-01 `execProcessKillPid` 於 Linux/macOS 自行列舉程序樹,不經 tree-kill(排程第 487 項①,ws835 2026-12-03)

- **依據**: tree-kill 1.2.2 之 `buildProcessTree` 以 `spawn('ps'|'pgrep')` 列子行程而未監聽 `error`(`node_modules/tree-kill/index.js:90-117`),命令不存在、EMFILE 等即成為未捕捉之 `error` 事件而使呼叫端行程崩潰;離開碼 0 而無輸出時 `allData.match(/\d+/g)` 為 null 而 `forEach` 拋錯(亦未捕捉).修前紅: `test/execProcessKillPidPosix.test.mjs` 於 HEAD 之副本上 `psError` 案之子行程以 `Unhandled 'error' event` 崩潰.Windows 路徑(排程第 681 項,自行 spawn taskkill)不變.
- **規則**:
  1. 非 `win32` 以 `cp.spawn('ps', ['-A', '-o', 'pid=,ppid='], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] })` 一次取得全部程序之父子關係(POSIX 格式,Linux procps 與 macOS 皆支援),`error` 監聽先於存取 stdio.
  2. 解析: 每個非空列須恰為兩個十進位整數,任一列不合、或超過 pid_t 上限即整體無法解析(不以有效之部分當成完整清單);pid 為 0 之列略過(macOS 之 kernel_task)、不成為對象.
  3. 失敗(spawn 同步拋錯、`error` 事件、stdout 串流錯誤、離開碼非 0、輸出逾 16MB、逾時 15 秒〔強制結束 ps〕、無法解析): 仍對 pid 本身發 SIGKILL,其後 reject `pid[N] kill failed: Command failed: ps -A -o pid=,ppid=\n<說明>\n(descendants unknown, only pid N was signalled)`;對 pid 本身亦失敗者改註 `signalling pid N also failed: <訊息>`、pid 已不存在(ESRCH)者改註 `pid N no longer exists`(不謊稱已發出).逾時、超限、stdout 錯誤皆先定案(鎖定原因)再結束 ps,其後之遲到事件(資料、error、close)只被接住.
  4. 成功: 子孫以廣度優先(索引走訪)後反轉,較深之層一律先於較淺之層,最後為 pid 本身;已見過之 pid 不重複、自為其父者略過;發 signal 之對象一律為 1~2147483647 之整數.
  5. `ESRCH` 略過(同修前 tree-kill);其他錯誤不中斷其餘程序,全部送完後以第一個錯誤 reject.callback 只呼叫一次,定案後不再處理其後之資料與 close.
  6. `tree-kill` 自 `package.json` 之 `dependencies` 移除(本套件已無引用;下游無直接引用,盤點見 ws835 報告),打包設定 `toolg/gDistRollup.mjs` 之 globals／external 一併移除.
- **盤點指令**: `Grep 'tree-kill|treeKill'`(src、toolg、test);本庫 `child_process` 站點數由 `test/execProcessKillPid681.test.mjs`(AST 掃描)釘住,`execProcessKillPid.mjs` 為 2 處(taskkill、ps).
- **測試**: `test/execProcessKillPidPosix.test.mjs`(14 案,子行程 `test/tools/killPosixRunner.mjs` 把 `process.platform` 換為 `'linux'` 並以攔截替身取代 `cp.spawn` 與 `process.kill`,任何案例皆不可能真的殺程序): error 事件不崩潰、spawn 同步拋錯不同步拋出、離開碼非 0／零輸出、由深至淺(深度不遞增)、pid 0 不發、部分無法解析／超限／串流錯誤、error 後又 close 只落定一次、懸置逾時(15 秒)、對 pid 本身亦失敗之訊息、兩個錯誤取先遇者、ESRCH、循環;`test/execProcessKillPid681.test.mjs` 之非 Windows 案改斷言 ps 以 spawn＋windowsHide 起、站點數改 2;`test/tools/execArgGuardRunner.mjs` 之 ps 替身改回一列 init.
- **已知限制**: busybox 之 `ps` 不支援 `-A -o`(修前 tree-kill 之 `--ppid` 亦不支援),此時只對 pid 本身發 signal 並 reject;ps 輸出與實際發 signal 之間有時差,其間新生之子孫不在名單內(同修前);`execCli`／`execCliSession` 之逾時樹殺為發出後不等待、3 秒後以 `stuck` 定案(既有設計),ps 懸置時根程序要到 ps 逾時(15 秒)才被 signal,其間 `execCli` 之重試可能已啟動(外審 sol 第 2 輪 #03.1;修前 tree-kill 於 ps 懸置時根本不殺).
- **變更紀錄**: 2026-12-03 新訂(ws835).外審 sol #02、#03 後同輪補: 嚴格解析與 pid 範圍、stdout 串流錯誤、15 秒逾時、定案後不再處理、索引走訪、對 pid 本身亦失敗之訊息;sol 第 2 輪 #03.2、#03.3 後: 先定案再結束 ps、pid 已不存在之訊息、輸出超限之案.
