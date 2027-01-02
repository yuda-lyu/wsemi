# 狀態:較早之歷輪紀錄(1.9.131～1.9.134)

本檔由 `sgud/state/state.md` 抽出(只搬移、未改寫),依原順序由新到舊;現況以 `state.md` 與規則帳本為準,各段內「待辦」「未提交」「進行中」等字樣為該輪當時之狀態.

### ws2063(2026-12-31;接 1.9.133,晚於 1.9.133 之版本起生效):

- **已做**(新公開函數): `fsIsRoot`(是否為磁碟根、分享根,含連結所指;`src/_fsIsRoot.mjs`,R-FS-ROOT-01)、`arrLength`(可用於走訪之長度;R-ARRAY-LENGTH-01)、`foldFileName`(不分大小寫比對檔名;R-NAME-FOLD-01).
- **已做**(檔案): `fsChkFileTarget` 於 Linux、macOS 對重複分隔字元與 `..` 之判定同實際寫入(R-FS-TARGET-01 規則 10);`fsRenameFolder` 同 Safe 版拒收到不了之新路徑(R-FS-OVERLAP-01 規則 6);紀錄檔略過開頭 1 個 BOM(R-FS-RECORD-01);`winName` 另判最末段之字元(R-CHKPATH-01 規則 6).
- **已做**(資料、佇列、選項): `queue` 迴圈式派發,大量積壓不再停住(R-QUEUE-YIELD-01 規則 6);陣列長度以屬性描述核對(R-ARRAY-LENGTH-01);`rejectUnknown` 指出第一個未宣告之鍵(R-OPT-READER-01 規則 22);`downloadExcelFileFromData` 夾有無效列者回 `error`;`cloneData`、`getltdtkeys` 較快而結果不變.
- **已做**(瀏覽器): `domDetect` 之 `emitHide`(R-DOM-DETECT-HIDE-01);`domConvertToPic` 之 `background`(R-DOMPIC-01 規則 5).
- **破壞性變更**: 第 256～260 項(`rulebook_breaking_211on.md`).
- **已知缺口**: `fsIsRoot` 讀不到實際位置時回 `false`,用於拒絕破壞性操作者須另以 `fsGetEntryKind` 確認讀得到;`foldFileName` 與 NTFS 之大小寫表不完全相同(判為相同而磁碟為兩檔者,種類見其 JSDoc);未給 `opt.atomic` 之 `fsChkFileTarget` 對最末段之懸空連結仍拒收;`domDetect` 之 `hide` 須由元件庫之指令轉交才用得到(#465);`cloneData` 對帶有自有 `Symbol.toStringTag` 屬性之 `Map`、`Set` 會拋錯(#469,既有).
- **最近一次驗證**: 2026-12-31,Windows 全套 42,975 通過、0 紅、34 略過;eslint 只有既有之 1 條;Linux 受影響之 96 檔 6,046 通過、231 略過,紅案只有環境限制之 2 檔(缺 Linux 版 rollup、沒有瀏覽器);機械變異 489 項,存活者皆已補案或附等價之理由;下游 6 個套件試跑受影響之測試檔,20 紅皆為訊息之全等比對(#466、#470).

### ws1708(2026-12-31;接 1.9.132,晚於 1.9.132 之版本起生效):

- **已做**(Linux): 全套測試於 Linux 可跑;路徑含「連結/..」者於列舉、清空、暫存路徑、`fsEvem`、`fsWatchFolder`、`fsWatchFile`、`fsEnsureBins` 之套件根與快取夾以作業系統實際到達之位置為準,`..` 之前有一段不存在或為檔案者,複製、同步、改名(Safe)、清空與刪除一律不執行(`src/_fsUpSeg.mjs`,R-FS-OVERLAP-01 規則 6);工作目錄為檔案、行程名稱 `MainThread`、呼叫位置之判定(第 245、247、248 項).
- **已做**(外部程序): 強制落定後子程序才結束者通知 `exit`(`execProcess`、`execCli`、`execCliSession` 與經它們之函數;`src/_execExitTrace.mjs`,R-EXEC-EXIT-01);`execProcess` 之 `opt.useTmpFolder`(`src/_execTmpFolder.mjs`,R-EXEC-TMPFOLDER-01).
- **已做**(名稱、診斷、鍵): `sanitizeFileName` 之 `maxBytes` 與依使用者所見之字切開(`src/_graphemes.mjs`,R-NAME-SANITIZE-01 規則 8、9);`diag.with` 與 `getDiagSecrets` 之形狀、所列之鍵之型別與 `diag.with` 之其他鍵(R-DIAG-01 規則 13);外來鍵名 `__proto__`(R-KEYMAP-01);`W_BIN_OFFLINE` 給布林、數字(R-BIN-ENSURE-01 規則 27).
- **已做**(markdown): `mdTable` 之包住之網址與 `marked` 第 18 版之三種寫法(R-MD-TABLE-01 規則 4、6);`mdGetSections` 之縮排程式碼(R-MD-SECTION-01 規則 4).
- **破壞性變更**: 第 239～255 項(`rulebook_breaking_211on.md`).
- **Linux 執行全套之條件**: README〈On Linux〉;已驗證之環境為 Debian 12 之 Node.js 24,完整映像(另裝 `ps`、`lsof`、`bsdtar`、無瀏覽器)與精簡映像(三者皆無)各一.缺外部程式之案以 `test/tools/sysProgs.mjs` 之 `needProgs` 略過並印出原因.無法於無瀏覽器或 Windows 版 `node_modules` 之環境執行者 12 檔: `cloneData`、`cloneDataUses`、`evEmitUmd`、`getUserAgentUmd`、`domAlertBrowser`、`domConvertToPic`、`domDragPreviewBrowser`、`isAbortSignalBrowser`、`pmQueueYield`、`domDropFilesBrowser`、`domPickAndViewBrowser`、`genFspObjBrowser`.
- **已知缺口**: 自行注入之 `opt.fs` 沒有 `readlinkSync`、`opt.path` 沒有 `sep` 者亦同,沒有訊息(#459);`getDiagSecrets` 不遮蔽放在其他鍵名之秘密與陣列內之物件(R-DIAG-01 規則 13).
- **最近一次驗證**: 2026-12-31,Windows 全套 42,861 通過、0 紅、33 略過;eslint 只有既有之 1 條;Linux 全套(完整映像,746 檔)42,343 通過、415 略過,紅案除環境限制之 12 檔外只有 `test/fsCopyFolder.test.mjs` 1 檔 2 案(前提與規則 6 相反),改後重跑該檔為綠;機械變異 430 項,存活者皆已補案或附等價之理由(`src/execProcess.mjs`、`src/_execTmpFolder.mjs` 各抽 40 項);下游 8 個套件跑完全部單元測試(w-zip、w-dwdata-hub、w-dwload-dlp、w-manage-ai、w-dispatch-ai、w-serv-broadcast、w-conver-core、w-data-scheduler),只有 w-data-scheduler 1 紅,以 1.9.132 單跑同樣為紅(#461).

### ws1973(2026-12-30;接 1.9.131,晚於 1.9.131 之版本起生效):

- **已做**(檔案): 寫檔與建立資料夾類函數、`chkPath` 之 `file` 於入口拒收孤立代理碼元與 Windows 不允許之字元(R-FS-WINNAME-01 規則 8);`fsBuildWriteStreamText` 之 `write` 回布林、`drain()`、`create` 一律以 Error reject(R-FS-WRITE-DRAIN-01).
- **已做**(轉換): base64 四函數不經 crypto-js(`src/_b64.mjs`,R-B64-CALC-01);`j2o` 之 `opt.useUnsafeIntText`(R-JSON-INT-01);`debounce` 只保留最後一筆與計數.
- **已做**(選項與外部程序): 內部各檔改用不含路徑判定之 `src/_getOptReaderBase.mjs`(R-OPT-READER-BASE-01);`fsEvem`、`fsTask`、`pmKeyMutex` 只取自有之 `onTrace`;`execCliJsonFile` 之 `failReason`;`chcp` 以絕對路徑起.
- **破壞性變更**: 第 233～238 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `b64Core`、`j2oUnsafeInt`、`getTraceOwn`、`domAlertBrowser` 各 `.test.mjs`.
- **已裁定**(主控,2026-12-30): 公開 `getOptReader` 之產物大小維持現況(#440);他領域之 `Uint8Array` 改為得正確之 base64(#439,已改);`fsBuildReadStreamText` 之背壓與停止另立一輪(#438).
- **待下游配合**: 三個套件之 `throw r.error` 會拋出字串(#441).
- **最近一次驗證**: 2026-12-30,全套 42,700 通過、0 紅、25 略過;eslint 對 src、test 只有 HEAD 既有之 index.mjs 檔尾換行 1 條;下游 9 個套件試跑,2 紅皆為 1.9.131 即有(各該套件之測試須更新).

### wc1966(2026-12-30;接 1.9.130,晚於 1.9.130 之版本起生效):

- **已做**(佇列): `pmQueue` 之作業間讓出不經計時器,取出不搬移、派發不複製;`queue` 之 `opt.useSnapshot`(R-QUEUE-YIELD-01,`rulebook_queue.md`).
- **已做**(檔案): 上層資料夾名稱之檢測、`chkPath` 之 `opt.wellFormed`、`chkFsResult` 之 `reason`、`fsChkFileTarget` 之 `atomic`、`followLink`、`createParent`、`returnDetail`、原子寫入之 `opt.mtime`、`fsReadJson` 之 `state: 'invalid'`.
- **已做**(外部程序與前端): `opt.signal`、字碼頁對照表與 `codeCmd: 'ansi'`、工作目錄過長之訊息(R-EXEC-ABORT-01、R-EXEC-CODEPAGE-01,`rulebook_execabort.md`);`src` 不用 lookbehind(R-FRONT-SYNTAX-01).
- **破壞性變更**: 第 226～232 項(`rulebook_breaking_211on.md`).
- **測試檔**: 新增 `pmQueueYield`、`execAbort`、`_execProcessCodePage`、`fsChkFileTargetAtomic`、`fsWriteAtomicMtime`、`frontSyntax` 各 `.test.mjs`.
- **寫檔類函數於 Windows 拒收檔名含冒號者**: 已由 ws1973 完成(回饋 #427、#435).`chkFsResult` 之 `reason` 維持列為破壞性變更(第 229 項).
- **待下游配合**: 三個轉檔套件之 `codeCmd` 改 `'ansi'`(回饋 #428,主控已採納);`w-data-syncer` 之連結案(R-WATCH-ROOT-LINK-01,1.9.130 起).
- **已知限制**: 字碼頁未於 437、1252 之系統實測(以替身與系統之轉碼檔核對);`fsChkFileTarget` 檢測後路徑再被換成連結者不在保證之內.
- **最近一次驗證**: 2026-12-30,全套 42,591 通過、0 紅、25 略過;eslint 對 src、test 只有 HEAD 既有之 index.mjs 檔尾換行 1 條;下游 w-orm-reladb、w-orm-mdb、w-data-syncer、w-web-sso、w-runq-ws、w-threejs-vue、w-dwload-file 所跑之檔皆 0 紅.
