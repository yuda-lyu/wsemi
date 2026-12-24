# 規則帳本(依使用端收斂需求以 opt 擴充既有函數)

2026-12-04 ws895(排程第 895 項,併第 890 項與第 876 項之 `chkPath` 純空白)新增.使用者 2026-12-04 指示:使用端以 wsemi 函數為主、參數檢測與轉換優先用 wsemi,須擴充者以 opt 擴充;主控依收錄原則收 17 組(皆為既有函數之 opt 擴充或同族新成員).

## R-OPT-EXT-01 既有函數加 opt: 不給新鍵之呼叫,回傳值、訊息、事件與時序逐位不變

- 規則:
  1. 新鍵未給(`undefined`、`null`)時走原路徑;新鍵之讀取不得改變既有鍵之讀取與判定.
  2. **一般之鍵**(只影響呈現或效能)依 K3:非預期視為未給、改用預設,`opt.debug` 時經 `getOptReader` 警告;讀一般物件之自有屬性(`getOptReader`;外部程序 13 函數之全部鍵之只讀自有屬性與逐鍵之汙染測試見 R-EXEC-OWNOPT-01,`rulebook_execopt.md`).
  3. **決定判定結果、列舉或寫入範圍、寫入內容之鍵**(`isPathInside.includeSelf`、`fsGetFilesInFolder.excludeNames`、`fsCopyFolder.funSkip`、`fsCopyFileSafe.expected`、`execProcessKillPid.startMs`〔2026-12-24;`null` 亦為給了而無效,`readNewKey` 之 `rejectNull`,R-PROC-KILLSTART-01〕)給了而無效即走該函數之失敗通道,不視為未給;以內部 `_optNewKey`(`readNewKey`)讀:呼叫端沒給該自有鍵時一律視為未給(使既有呼叫行為不變,含不可讀之 opt),給了才要求 opt 為一般物件.`funSkip` 沿用 `fsCopyFolderCore` 之讀法(`get`),非函數回 `{ error }`.
  4. 回呼之回傳值決定寫入內容者(`funSkip`)只收 `true`／`false`／`undefined`／`null`,其他(含 Promise)即失敗,不當作「不排除」.
  5. **時限類新鍵**(`waitFun.timeoutMs`、`pmKeyMutex` 之 `waitMs`):除計時器外,接受非同步結果或開始下一次工作之前另以單調時鐘(內部 `_nowMono`)比對期限——事件迴圈被同步佔住時計時器晚於微任務執行.計時器建立後,其後任何拋錯路徑須清除之.「等候」上限只在確有排隊(前面有人)時以期限否決,同步完成之 `fun` 結果不因期限否決.新增計時器之函數須有觀察回調(R-TRACE-01),放棄、結束各有事件.
  6. **驗證類新鍵**(`fsCopyFileSafe.expected`)之比對緊接 rename(`commitTmp` 之 `chk`,每次嘗試),不在更早之時點.
  7. **新鍵使定案路徑增加者**(`execCli.exitGraceMs`):各定案路徑(含逾時之強制定案)皆收尾同一組資源.
  8. 同步起子指令之逾時用 `killSignal: 'SIGKILL'`(`spawnSync` 逾時後仍等子指令退出).
  9. 讀使用者給的名稱陣列以索引取元素,不經迭代器(`_fsExcludeNames`).
- 站點全集(2026-12-04):

| # | 函數 | 新增 | 類別 | 測試 |
|---|---|---|---|---|
| B1 | `strTruncate` | `ellipsis`、`inclusive`、`from`、`byCodePoint` | 一般 | `test/strTruncate.test.mjs` |
| B2 | `isPathInside` | `includeSelf` | 嚴格 | `test/isPathInside.test.mjs` |
| B3 | `getOptReader` | `rd.num`、`rd.warn`、`ropt.known` | 讀取介面 | `test/getOptReader.test.mjs` |
| B4 | `execCli` | `keepFailOutput`、`exitGraceMs`、結果之 `truncated`(只於有丟棄時帶);2026-12-15 ws1215a 增 `failOnTruncated`(預設 `false`,須恰為 `true`;給了才改變結果)與**失敗結果之 `failReason`／`errorCode`**(R-EXEC-REASON-01;加法鍵,為本規則「不給新鍵逐位不變」之**明定例外**: 失敗結果恆多 `failReason` 一鍵,成功結果不變,`error` 文字等既有欄位不變,破壞性變更第 127 項) | 一般 | `test/execCli.test.mjs`、`test/execCliFailReason.test.mjs` |
| B5 | `execProcessKillPid` | `returnDetail`、`timeout`;2026-12-24 增 `startMs`(嚴格;明細恆多 `mismatch` 一鍵,為本規則「不給新鍵逐位不變」之例外) | 一般(pid 仍 fail-closed) | `test/execProcessKillPid.test.mjs`、`test/execProcessKillPidUseSync.test.mjs`、`test/execProcessKillPidStartMs.test.mjs`;共用部分在 `src/_execKillKit.mjs`、`src/_execKillVerify.mjs` |
| B6 | `chkPath` | `nonBlank` | 一般(同 `segment`) | `test/chkPath.test.mjs` |
| B7 | `fsGetFileHash`／`Core` | `useSync`(原為 `fsGetFileHashSync`／`Core`,2026-12-24 移除;同步不支援 `xxhash64`) | `type` 為安全相關 opt(R-HASH-TYPE-01) | `test/fsGetFileHashUseSync.test.mjs` |
| B8 | `fsCopyFolder`／`Core` | `funSkip` | 嚴格 | `test/fsCopyFolder.test.mjs`;重疊例外見 R-FS-OVERLAP-01 |
| B9 | `fsGetFilesInFolder`／`Core`、`fsTreeFolderCore` | `excludeNames` | 嚴格 | `test/fsGetFilesInFolder.test.mjs` |
| B10 | `fsCopyFileSafe`／`Core` | `expected`(Core 另 `crypto`) | 嚴格 | `test/fsCopyFileSafe.test.mjs`(R-FS-SAFE-01) |
| B11 | `maskDiagText`、`genDiagStreamMasker`(及共用清單之 `getDiag`、`maskDiagCopy`、`maskDiagErr`) | 秘密項 `{ value, label }` | 見 R-DIAG-01 規則 24 | `test/maskDiagText.test.mjs` |
| B12 | `htmlEncode` | `onlySymbols` | 一般(非 `true` 即全部轉換,轉得較多) | `test/htmlEncode.test.mjs` |
| B13 | `waitFun` | `timeoutMs`;`onTrace` 之 `reject` reason `'timeout'` | 一般 | `test/waitFun.test.mjs` |
| B14 | 新 `buildOutputValidator`(`execCli` 改用) | `min:` 收嚴為 `iseint` count(使用者 2026-11-02) | 破壞性第 111 項 | `test/buildOutputValidator.test.mjs` |
| B15 | 新 `getEnvValue`(win32 之大小寫變體取字典序第一個,同 Node 傳給子行程者;2026-12-04 ws895b 起 `execCliCore` 之命令解析共用 `src/_envLookup.mjs`,第 112 項)、`pmKeyMutex`(`onTrace` 見 R-TRACE-01) | `run(key, fn, { waitMs })` | 一般 | `test/getEnvValue.test.mjs`、`test/pmKeyMutex.test.mjs` |
| B16 | `getFileType` | 表尾加 `css`、`js`、`mjs`、`cjs`、`map`、`webmanifest` | R-FILETYPE-01 | `test/getFileType.test.mjs` |
| B17 | `getClearPathName` | `sep: '/'`(全庫無等價函數,2026-12-04 Grep) | 一般 | `test/getClearPathName.test.mjs` |
| B18 | `maskDiagText` | `maxInput`、`oneline`、`maxLen`(2026-12-15 ws1215b,排程第 1161 項③、第 1184 項①;三鍵皆未給或無效時輸出逐位不變) | 一般(無效用預設,K3;`maxInput` 超過上限 2000000 視為未給而用預設 20000,不夾取〔ws1215c 第 8 項 a〕) | 見 R-DIAG-01 規則 26;`test/maskDiagTextLine.test.mjs` |
| B19 | `getDiagBriefErr` | `format: 'error'`(新增列舉值;`text`、`object` 與無效值之處置不變;2026-12-15 ws1215b,排程第 1184 項③) | 一般(無效值回 `object`) | 見 R-DIAG-01 規則 27;`test/getDiagBriefErrError.test.mjs` |

- 不收: 內部分行器 `_makeLineEmitter` 之匯出(單一使用端,D-B6;主控裁定歸使用端自留).
- 盤點指令: Grep `排程第895項` 於 `src/`、`test/`.
