# 規則帳本: 重試與退避、程序存活與清單、環境變數查找(排程第 907 項併第 903 項,2026-12-04 ws907 新增)

## R-PM-RETRY-01 `pmRetry`: 判定以回呼注入,不帶領域語意

收錄依據: 判準 1(4 個下游套件各自實作重試＋退避)與判準 3;使用者 2026-12-04 裁示收錄.`execCli`、`fsDownloadFileVerify` 之內建重試**不改用**(其重試與守門、逐次逾時、雜湊驗證交纏,改用即改變行為).

規則:

1. `fun(n)`(n 由 1 起)之回傳／resolve 與拋錯／reject 一律交 `shouldRetry(r, n)`,`r` 為 `{ status: 'fulfilled', value }` 或 `{ status: 'rejected', reason }`(同 `Promise.allSettled`),每次交回調者新建(回調改寫不影響其他回調與回傳).
2. 回傳(或 resolve)**恰為 `true`** 才重試;僅在尚有剩餘嘗試次數時呼叫.最後一次之值原樣 resolve、原因原樣 reject(不包裝).
3. 預設: `maxAttempts` 3(正整數;非預期含 `Infinity` 視為未給)、`shouldRetry` 只在 `rejected` 時、`delayMs` 為 `min(1000*n, 15000)`(同 `execCli` 之間隔規則).`delayMs` 收數值(固定間隔)或 `(n) => ms`;函數回傳非有效毫秒(`isenum` `use:'timer'`)時該次用預設退避.
4. 述詞、`delayMs` 拋錯或 reject(兩者皆可回 Promise,一併等待),以及等待本身之拋錯,即停止並以該錯誤 reject(`settle` 之 `by` 為 `error`);述詞回傳 generator 物件以固定訊息 reject;已撤銷之函數 Proxy 改固定訊息(R-CALLBACK-01 規則 5、6).`onRetry` 屬觀察回調:拋錯與拒絕忽略、不等待(R-CALLBACK-01 規則 1).
5. `fun` 非函數 reject 固定字串 `'invalid fun: must be a function'`,不呼叫任何回調(R-PM-ARG-01 ②).
6. `opt.onTrace`: `attempt`、`result`、`wait`、`settle`(`by`: `stop`／`max`／`error`／`invalid`),每次呼叫恰一次 `settle`(R-TRACE-01).

- 盤點指令: `git grep -n -E "pmRetry" -- src test`
- 測試: `test/pmRetry.test.mjs`(假時鐘推進＋事件同步);`npx mocha --no-parallel test/pmRetry.test.mjs --timeout 60000`.
- 已知限制: 不另設逾時(`fun` 永不落定則不落定,需限時者於 `fun` 內用 `pmTimeout`);等待期間不提供中斷;一個重試預算(多種重試各有獨立次數者須自行以回調記帳).

## R-PROC-ALIVE-01 `isPidAlive`: ESRCH 才算不存活

規則(主控 2026-12-04 裁定):

1. `process.kill(pid, 0)`:成功為 `true`;`ESRCH` 為 `false`;`EPERM` 與其他任何錯誤為 `true`(用於鎖之過期判定時不誤判為已死);無 `process.kill`(瀏覽器)亦 `true`.
2. `pid` 須為 1～2147483647 之整數(同 `execProcessKillPid`,`_execKillKit` 之 `PID_CHK`,數字字串亦可);無效回 `false` 且**不探測**(`kill(0,0)`、負值作用於行程群組).判斷函數,永不拋錯.
3. 單一擁有者: `fsEnsureBinsCore` 之鎖存活判定改經本函數(`pidAlive`);鎖紀錄之超過 `pid_t` 上限者仍視為存活(結果同修前).

- 盤點指令: `git grep -n -E "process\.kill\(|kill\.call\(" -- src`(只允許 `isPidAlive.mjs` 之探測,與 `_execKillKit.mjs` 之送訊號)
- 測試: `test/isPidAlive.test.mjs`、`test/fsEnsureBinsLock.test.mjs`(超過上限之紀錄值).
- 已知限制: PID 回收時無從分辨身分(需身分者用 `execProcessList` 之 `startMs`;要終止者以 `execProcessKillPid` 之 `opt.startMs` 核對,R-PROC-KILLSTART-01);POSIX 之殭屍行程視為存在;Windows 之非 4 倍數值被系統視為相鄰行程(實測 `pid+1`、`pid+2` 回成功、`5` 回 `EPERM`).

## R-PROC-LIST-01 `execProcessList`: 不以部分清單代替失敗

規則:

1. 欄位固定 `{ pid, ppid, name, startMs, memBytes, cpuMs }`,**不提供命令列**(命令列可能含憑證);依 `pid` 由小到大;未提供之起始時間為 `null`.
2. Windows: PowerShell(`windowsHide`、不經 shell、`-EncodedCommand`)一次取得;優先 `NtQuerySystemInformation`(Reflection.Emit 定義,不編譯 C#),自我核對(本行程之列、映像名、起始時間、CPU 與工作集量級)不符、受限語言模式、32 位元 PowerShell 一律退回 `Get-CimInstance Win32_Process`;映像名以 UTF-16 碼元輸出(純 ASCII,受限語言模式可用).
3. 其他平台: `env LC_ALL=C.UTF-8 TZ=UTC0 ps -A -o pid= -o ppid= -o rss= -o time= -o lstart= -o comm=`(UTF-8 使非 ASCII 行程名不被印成 `?`;UTC 使 `lstart` 無夏令重複時段之歧義,解析時以 GMT 讀;逐欄 `-o`).CIM 查詢只取所需屬性(`-Property`),不向 WMI 要 `CommandLine`.
4. 失敗(無法啟動、逾時、離開碼非 0、缺邊界、筆數不符、任一列不合、空清單)非同步模式 reject 字串 `'process list query failed: <src> <原因>'`,同步模式(`opt.useSync: true`)拋 `Error`,`message` 同該字串(R-SYNC-ASYNC-01);**絕不回部分清單或空陣列**.
5. 預設逾時 30000 毫秒(CIM 於高負載下可達數十秒).事件 `run`／`result`(含 `via` 與 `errorCode`)／`settle`;`errorCode` 之規則同 R-PORT-PIDS-01 規則 12.
6. (2026-12-31,ws1708,晚於 1.9.132)Linux 之 `comm` 為主執行緒之名稱,Node 24 起設為 `MainThread`;`name` 為此值者改取 `/proc/<pid>/exe` 所指執行檔之檔名(`_execProcList.mjs` 之 `mainThreadNames`),讀不到者(他人之行程、已結束)原樣.其他名稱不讀 `/proc`.

- 單一擁有者: `src/_execProcList.mjs`(指令、解析、判定、事件);執行函數沿用 `_execPortPids` 之 `runCmd`／`runCmdSync`.
- 測試: `test/execProcessList.test.mjs`、`test/execProcessListUseSync.test.mjs`(注入輸出;procps 實機輸出夾具;本機實跑只讀、只對本測試所起之子行程送訊號;API 與 CIM 兩路徑比對,另含受限語言模式與 32 位元 PowerShell 之退回),工具 `test/tools/procListKit.mjs`.
- 已知限制: BusyBox `ps`(Alpine 精簡映像)不支援 `lstart`,查詢即失敗;Linux 之 `comm` 至多 15 字元(核心執行緒除外);Linux 之 `lstart` 可比實際起始早近 2 秒(procps 以取整秒之開機時刻換算後再取整秒;2026-12-21 於 Ubuntu 24.04 實測早 671～1634 毫秒),以 `startMs` 判父子先後須留此容許值;macOS 之 `comm` 可能是自訂 `argv[0]` 或 `(名稱)`;ps 路徑之完整性依離開碼與逐列解析(無尾標筆數);procps 設有 `LIBPROC_HIDE_KERNEL` 者不列核心執行緒(使用者之系統設定,不覆蓋);ps 之時間欄只到秒;Windows 之 `ppid` 於父行程結束後仍留著(判父子須併用 `startMs`);32 位元 Windows 一律走 CIM(未實測於真 32 位元系統,64 位元系統上之 32 位元 PowerShell 已實測).

## R-PROC-KILLSTART-01 終止查得之 PID 前核對起始時刻: `execProcessKillPid` 之 `opt.startMs`

- **依據**(2026-12-24): 由查得 PID 至終止之間,該行程可能已結束而 PID 由作業系統配給他行程(Windows 尤快),只憑 PID 終止即誤殺.使用端各自「再查一次再殺」仍有空隙,且各寫一份.
- **規則**:
  1. **選配**: 未給或 `undefined` 者指令、結果、事件皆同前(明細物件恆多 `mismatch: false`).給了即先核對該 PID 目前行程之起始時刻,相符才終止;值取自 `execProcessList` 之 `startMs`,換算同一組.
  2. **給了但無效即拒絕**(不視為未給): 須為原始數字之非負安全整數,否則 `invalid opt.startMs: must be a non-negative integer`,先於任何子指令,不依 `opt.returnDetail`,於 pid 檢查之後;`null` 亦拒絕: `execProcessList` 以 `null` 表示不明,視為未給等於未核對即終止(為「`null` 視同未給」慣例之例外,讀取經 `_optNewKey` 之 `rejectNull`).`opt` 非一般物件而帶此鍵者 `invalid opt: must be a readable object`.
  3. **不為相符即不終止任何行程**(不起 `taskkill`、不發 signal).結果欄位(`returnDetail`;未給者 `ok` 為 `false` 即以 `msg` 失敗),兩種模式相同:

     | 核對結果 | 平台 | `ok` | `code` | `notFound` | `mismatch` | `timedOut` | `msg`(接於 `pid[N] kill failed: `) |
     |---|---|---|---|---|---|---|---|
     | 相符 | 兩者 | 同未給 | 同未給 | 同未給 | `false` | 同未給 | 同未給 |
     | 不符 | 兩者 | `false` | `null` | `false` | `true` | `false` | `start time does not match opt.startMs` |
     | 查不到起始時刻(無法啟動、逾時〔Windows 非同步見規則 6〕、輸出無法解析、無權限) | 兩者 | `false` | `null` | `false` | `false` | 是否因逾時 | `can not verify the start time` |
     | 行程已不存在 | Windows | `false` | `128` | `true` | `false` | `false` | `process not found` |
     | 行程已不存在 | 其他 | `true` | `null` | `true` | `false` | `false` | 整個 `msg` 為 `''` |

  4. **Windows 以單一 PowerShell 子指令核對並終止**: 先開啟該行程之控制代碼(`Process.Handle`)再比對起始時刻,於持有期間起 `taskkill`;持有期間 PID 不會重用,故核對者與終止者為同一行程.腳本結尾仍引用 `Process` 物件,使控制代碼存活至 `taskkill` 結束.`powershell.exe` 與 `taskkill.exe` 皆為絕對路徑(R-EXEC-ABSPATH-01);腳本只用受限語言模式亦允許之語法.
  5. **其他平台**以一次含起始時刻之 `ps`(同 `execProcessList` 之指令與解析)同時取得父子關係與起始時刻,核對後發 signal;精度為秒,同一秒內重用之 PID 分不出,核對與發 signal 之間仍有極短之空隙.
  6. **時限**: 未給 `opt.timeout` 時核對以 30000 毫秒為限(`execProcessList` 單次查詢之預設,`_execKillVerify.TIMEOUT_VERIFY`),非同步模式之 Windows 於相符後之終止照舊不限,同步模式之 Windows 為整個子指令;有給者核對與終止共用.已得知不符或已不存在而後逾時者,以得知之結果為準.
     **非同步模式之 Windows,到期當下尚未得知核對結果者不即以「查不到」定案**(2026-12-24): 事件迴圈正被占用時,計時器先於已緩衝之 stdout 被處理,子指令可能已核對相符並已終止該行程.先結束子指令,等其 `close`(至多 1000 毫秒,`_execKillVerify.TIMEOUT_DRAIN`;到期再經一次輪詢階段)讀完已輸出之內容才定案: 讀到相符者 `timedOut` 為 `true`、`msg` 含 `killer command timed out`、`verify` 之 `state` 為 `match`(即使已輸出離開碼,同同步模式之逾時);讀到不符、已不存在者依該結果;讀不到者才是查不到.結束子指令時之 `error` 事件不改變原因.
  7. **事件** `verify`{pid, state}: 於 `start` 之後至多一次,`state` 為 `match`、`mismatch`、`gone`、`unknown`.
- **單一擁有者**: `src/_execKillVerify.mjs`(兩個時限、子指令、判讀、失敗訊息),兩種模式之原語(`execProcessKillPid.mjs`、`_execKillSync.mjs`)共用;流程、事件與明細在 `_execKillFlow.mjs`.不併入 `_execKillKit.mjs`: 該檔為 `isPidAlive`、`fsEnsureBinsCore` 所用,屬可於瀏覽器執行之 `fs*Core` 匯入閉包,不得引用 `child_process`、`fs`(`test/genFspObj.test.mjs` 封鎖內建模組之案守門).
- **盤點指令**: Grep `src/` 之 `_execKillVerify`: 匯入者 3(`_execKillFlow`、`_execKillSync`、`execProcessKillPid`).
- **測試**: `test/execProcessKillPidStartMs.test.mjs`(欄位表 × 三種平台值 × 兩種模式 × `returnDetail` 有無;無效值;時限〔含計時器先到而各種結果後到,由 `close` 或上限定案,及以真實子行程占用事件迴圈之重現〕;子指令內容;真實行程之差 1 毫秒不終止、相符終止、結束後為已不存在;除真實案外全部為只記錄之替身).指令: `npx mocha --no-parallel test/execProcessKillPidStartMs.test.mjs test/execProcessKillPid.test.mjs test/execProcessKillPidUseSync.test.mjs --timeout 180000`.
- **已知限制**: 其他平台只以替身驗,未於實機執行;Linux 之 `lstart` 由開機時刻換算,兩次查詢之間系統時鐘經校正者可能差 1 秒而判為不符(推測,未實測;結果為不終止);PowerShell 啟動約 0.5～3 秒,`opt.timeout` 過短者一律為查不到.

## R-ENV-CASE-01 讀注入之環境變數物件依平台決定鍵名是否分大小寫

規則: 讀「呼叫端傳入或 `{ ...process.env }` 展開之環境變數物件」之站點,其鍵名判定依平台(Windows 不分大小寫、其他平台只認原名),查找經 `getEnvValue` 或其核心 `_envLookup`;直接讀原生 `process.env` 者不在此限(Windows 之 `process.env` 本即不分大小寫).安全相關之鍵讀取拋錯須 fail-closed.`fsEnsureBinsCore` 之 `envStr` 原名先直接取值(含繼承與不可列舉屬性,每鍵只讀一次),僅 Windows 且無原名之自有可列舉鍵時才查大小寫變體.

站點全集(2026-12-04;盤點指令 `git grep -n -E "process\.env|opt\.env|envLookup\(|get\(env," -- src`):

| 站點 | 讀取之鍵 | 處置 |
|---|---|---|
| `fsEnsureBinsCore.mjs` `envStr`(`fsEnsureBins`、`fsEnsureBinsBudget` 同經) | `W_BIN_CACHE`、`W_BIN_MIRROR`、`W_BIN_OFFLINE`、`SystemRoot`／`SYSTEMROOT`／`windir`、`COMPUTERNAME`／`HOSTNAME` | 已套(本輪;原名先取值,原名之自有鍵不存在時才查變體) |
| `execCliCore.mjs` 批次檔解析(`envGet`) | `PATH`、`NoDefaultCurrentDirectoryInExePath` | 已套(ws895b,R-EXEC-FAIL-01 規則 6) |
| `execCliCore.mjs` `buildSpawnEnv` | 併入時去除大小寫不同之同名鍵 | 已套(既有) |
| `execCliCore.mjs`(`comspec`)、`_execPortPids.mjs`、`_execProcList.mjs`(`SystemRoot`) | 原生 `process.env` | 刻意不套(原生物件) |
| `fsEnsureBins.mjs`、`fsEnsureBinsBudget.mjs`、`execCliCore.mjs` `whereList` 之呼叫 | 原樣轉傳 `process.env` | 不讀值 |
| `_execSnap.mjs` `snapEnv` | 逐鍵複製,不查找 | 不屬本規則 |

- 測試: `test/fsEnsureBins.test.mjs`(排程第 903 項之 5 案,含假平台 `linux`、原名只讀一次).
- **值為 `undefined` 之鍵(2026-12-07 ws917b,排程第 912 項)**: 相符之鍵之值為 `undefined` 者,`_envLookup` 預設視為未設定(回 `null`;Node 傳子行程時略過該鍵,win32 下同名之其他大小寫變體亦不傳——鍵存在即排除他種寫法);`getEnvValue` 之 `opt.keepUndefined: true`(經 `rd`,非布林視為未給、debug 時警告)改回 `{ key, value: undefined }`,供合併環境物件之呼叫端分辨「鍵在而值為 `undefined`」與「無此鍵」.`_envLookup(env, name, win32, keepUndefined = false)` 之第 4 參數只由 `getEnvValue` 傳入;其他呼叫者(`execCliCore` 之 `envGet`、`fsEnsureBinsCore` 之 `envStr`)不傳,行為不變.測試: `test/getEnvValue.test.mjs` 之「opt.keepUndefined」(兩平台、預設與非布林、debug 警告;修前紅 2 案).`opt.keepUndefined` 於查找 `env` 之前讀取(各函數先讀完 opt 之通例);opt 為 Proxy 而其陷阱於此時改寫 `env` 者,結果依改寫後之 `env`(外審 ws917b-sol#7 記下,不改:存取器與 Proxy 之副作用不在 opt 之契約內).

## R-EXEC-POSIX-01 `execProcess` 之 `mode: 'exec'` 於 Linux、macOS 須如實回報離開碼

- **原缺陷**(2026-12-29 以 Linux 容器實測): 指令列尾端一律加 `& exit`.`cmd.exe` 之 `&` 為依序執行,`sh` 之 `&` 為轉至背景執行,故離開碼恆為 0: 指令失敗、被信號結束、找不到程式皆 resolve.
- **規則**: 尾端只於 `process.platform === 'win32'` 時加;其他平台之指令列原樣交給 shell.離開碼非 0 者 reject,與 `spawn`、`fork` 兩模式相同.被信號結束者為 shell 所給之離開碼(`SIGKILL` 為 137、`SIGTERM` 為 143),找不到程式者為 127.指令含管線者以最後一段之離開碼為準(shell 之規則).
- **站點**: `src/execProcess.mjs` 之 `ctail`.盤點指令: Grep `src/` 之 `& exit`(1 處).新增以字串組成指令列者須先確認兩種 shell 之語意相同.
- **測試**: `test/execProcessExecTail.test.mjs`(離開碼 0、非 0、信號、找不到程式、管線;Windows 之指令列不變).於 Linux 容器另跑一次: 於 Windows 只驗得到指令列之組成.
- 破壞性變更第 213 項.

## 變更紀錄

- 2026-12-29 wb1930(晚於 1.9.129): 增 R-EXEC-POSIX-01.

- 2026-12-24: R-PROC-KILLSTART-01 規則 6: 非同步模式之 Windows 到期而未得知核對結果者,讀完子指令已輸出之內容才定案.
- 2026-12-24: 新增 R-PROC-KILLSTART-01(`execProcessKillPid` 之 `opt.startMs`、明細之 `mismatch`、事件 `verify`);R-PROC-LIST-01 之 `result` 事件增 `errorCode`;移除舊名 `execProcessListSync`(R-SYNC-ASYNC-01 規則 9).
- 2026-12-04(ws907): 新增本檔(R-PM-RETRY-01、R-PROC-ALIVE-01、R-PROC-LIST-01、R-ENV-CASE-01);`fsEnsureBinsCore` 之存活判定改經 `isPidAlive`、環境變數改依平台查找(破壞性變更第 113 項).
