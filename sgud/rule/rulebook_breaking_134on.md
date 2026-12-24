# 規則帳本(破壞性變更紀錄,第 134 項起)

本檔自 `sgud/rule/rulebook_breaking_111on.md`(約 58KB,第 133 項後封存)之後另開(2026-12-23 wd1493);各項依項號續排,索引見 `sgud/rule/rulebook_breaking.md`.收錄範圍同 `_102on` 檔首.

134.(2026-12-23,wd1493、wd1493b,排程第 1493 項、Gitea #397;晚於 1.9.123)`domDropFiles` 拖曳內容之讀取、`files` 判定與失敗處置,舊 → 新:
   - **讀完整個資料夾(修正)**: 每一層資料夾只取 `readEntries` 之第一批(Chromium 至多 100 個),超過者靜默漏掉 → 重複呼叫至回傳空陣列為止.
   - **`file://` 頁面(修正)**: 資料夾內容讀不到(`entries` 為 `undefined`)、不派發任何失敗事件 → 四個條件(頁面為 `file://`、`isSecureContext === true`、項目具 `getAsFileSystemHandle`、頁面之來源不是不透明來源〔以能否讀取 `localStorage` 判定,只讀取不寫入,無從判定者視為不透明〕)皆成立時改以檔案控制代碼讀取;缺一即走項目讀法,非安全環境與不透明來源一律不呼叫 `getAsFileSystemHandle`(呼叫會使分頁被瀏覽器結束).
   - **`entries` 元素之鍵**: `{ type, path, name, entry, file }` → 增 `handle`;`entry` 與 `handle` 恰一者有值而另一為 `null`: 以項目讀取者為 `entry`,以控制代碼讀取者為 `handle`,最外層檔案改用已取得之 `File` 者不論讀法皆為 `entry`.
   - **`files`(行為變更)**: 類型(MIME)為空者一律略過(當成資料夾) → 以項目之 `isDirectory`／控制代碼之 `kind` 判定資料夾而排除,類型為空之檔案(無副檔名、瀏覽器認不出之副檔名)列入;瀏覽器不提供項目讀法、或檔案類項目與 `dataTransfer.files` 數量不符時沿用舊判定.
   - **讀取失敗(行為變更)**: `console.log` 後仍派發 `getFiles`(交出部分結果) → 資料夾或資料夾內之檔案讀不到時以 `error` 事件通報該錯誤本身,不派發 `getFiles`;本函數不再輸出 console.最外層檔案讀不到(`file()` 或 `getFile()` 失敗、控制代碼被拒)不算失敗,改用 `dataTransfer.files` 內對應之 `File`;檔案類項目與 `dataTransfer.files` 數量不符、或取不到 entry 而無從判定其為檔案者仍為 `error`.
   - **失敗後離場(行為變更)**: 使用端取不到 `cb`,拖曳狀態停在移入 → `error` 派發後本函數自行離場一次(同呼叫 `cb`,100ms 判定後派發 `dropOut`);`getFiles` 監聽器拋錯轉為 `error` 者同;監聽器於拋錯前已呼叫 `cb` 者不重複離場,自行離場之後呼叫該次之 `cb` 無作用.
   - **`entries` 恆為陣列(行為變更)**: 讀取失敗時為 `undefined` → 讀取失敗不派發 `getFiles`,派發者之 `entries` 恆為陣列(拖曳文字、連結時 `files`、`filesTree`、`entries` 皆為空陣列).
   - **限制**: ①不透明來源之頁面(沙箱 iframe、CSP sandbox、`file://` 頁面內之 srcdoc 與 blob iframe)讀不到資料夾:拖入含資料夾時為 `error`,只拖檔案則正常.②`file://` 下以控制代碼讀取資料夾時,瀏覽器會略過部分檔名(如 `*.lnk`、`*.url`、`desktop.ini`、含 `~` 之短檔名)而不報錯,本函數無從得知;需要完整清單者改用 http(s) 頁面.③資料夾內之目錄連結由瀏覽器略過.④只檢查能否取得檔案物件,不檢查內容可否讀取.⑤`file.type` 依讀法與瀏覽器而異,判別類型請用副檔名.
   - **下游影響**: 自有套件之使用者僅 w-component-vue 之 `WDropfiles`(轉發 `files`、`filesTree`、`entries` 與 `error`、呼叫 `cb`、於 `dropOut` 復原外觀),不需修改.

135.(2026-12-23,主控,w-statistic gf1481 之回饋;晚於 1.9.123)`rang` 各點之算法,舊 → 新:
   - **末點(修正)**: 由起點逐點累加間隔,末點帶捨入誤差(隨機起訖與份數 2,000 組中 1,657 組末點不等於 `rEnd`) → 首末兩點即為 `rStart`、`rEnd`;以各點為分組邊界者不再漏掉最大值(w-statistic `bin` 於 30 個隨機值分 30 組時,400 組中 135 組漏計最大值).
   - **中間各點(數值微變)**: 逐點累加 → 兩端加權 `(rStart × (num − i) + rEnd × i) ÷ num`(乘積會溢位者先除再乘),並限於兩端之間;誤差不隨點數增加,對稱之起訖得對稱之各點;`rang(0, 1, 10)` 由 `0.30000000000000004`、`0.7999999999999999` 等改為 `0.3`、`0.8`.
   - **溢位**: 只有間隔本身溢位者(如 `rang(-Number.MAX_VALUE, Number.MAX_VALUE)`)仍回 `[]`;間隔有限、原只因逐點累加之捨入而溢位者(如 `rang(0, Number.MAX_VALUE, 3)`)由 `[]` 改為回有效之各點.點數與無效輸入之回傳不變.
   - **下游影響**: 自有套件之使用者為 w-statistic(`bin`、`histGen` 之分組與曲線取樣)與 w-trade-solve(條件門檻之格點;還原時取至小數 3 位,存檔值不變).

136.(2026-12-23,ws1526,排程第 1526 項、Gitea #402;主控裁定同批;晚於 1.9.124)`fsReadTextCore` 同步讀得之內容不是字串,舊 → 新:
   - **以前**: 注入之 `readFileSync(fp, 'utf8')` 回傳位元組、`undefined`、`null`、Promise 等,皆原樣放在 `success`.
   - **現在**: 回 `{ error: 'invalid opt.fs: must be an object providing readFileSync returning a string' }`;回傳值為 Promise 者先標記已處理,其後之拒絕不成為未處理之 rejection.
   - **使用端要做什麼**: 使 `readFileSync(fp, 'utf8')` 回傳字串;只能非同步讀取者改給 `promises.readFile` 與 `useSync: false`.只用 `fsReadText` 或注入 Node 之 `fs` 者不受影響.

137.(同上輪)`fsReadTextCore` 給了 `useSync: false`,舊 → 新:
   - **以前**: 沒有此選項,給了亦忽略,直接回傳結果物件.
   - **現在**: 回傳 Promise(resolve 同形之結果物件,不 reject),須有 `opt.fs.promises.readFile`.
   - **使用端要做什麼**: 加 `await`,或移除該鍵.

138.(同上輪;R-BLOB-READ-01)`getFileHash`、`getFileBasicHash`、`getFileXxHash` 之輸入已讀不到或已改動,舊 → 新:
   - **以前**: 選入後被刪除或清空而大小成為 0 者,得空內容之雜湊;讀取途中變短者,得已讀部分之雜湊.
   - **現在**: reject 執行環境之原錯誤;讀得長度與應有長度不符者 reject `Error('can not read the whole content: the file may have been changed or removed')`.可讀之檔案(含真正之空檔)雜湊值不變.
   - **使用端要做什麼**: 處理 reject,例如請使用者重新選檔.

139.(同上輪;R-SYNC-ASYNC-01 規則 1〔預設 true〕)`fsCopyFile`、`fsCopyFolder` 及其 Core 之 `opt.useSync` 讀法改同其他函數: 只讀一般物件之自有屬性,恰為原始布林才採用,預設仍為 `true`.有差異之輸入:

   | `useSync` | 以前 | 現在 | 使用端要做什麼 |
   |---|---|---|---|
   | 存取器拋錯(`fsCopyFile`、`fsCopyFolder`) | `{ error }`,未複製 | 視為未給,以同步模式複製 | 不必改,或修正存取器 |
   | opt 非一般物件(類別實例、陣列、函數)而其值為 `false`(同上二者) | 非同步 | 同步,直接回傳結果物件 | opt 改給一般物件 |
   | 不可列舉之自有鍵 `false`(同上二者) | 同步 | 非同步,回傳 Promise | 加 `await`,或移除該鍵 |
   | 自污染之 `Object.prototype` 繼承之 `false`(四個函數) | 非同步 | 不採用,同步 | 於 opt 內明給 |

140.(同上輪)`fsWriteJson` 之 `inp` 其 `toJSON` 回傳 `undefined`、函數或 Symbol,舊 → 新:
   - **以前**: `{ error: 'invalid c: must be a string' }`(內部參數名).
   - **現在**: `{ error: 'invalid inp: must be serializable to JSON' }`;兩版皆不建立資料夾、不寫檔.
   - **使用端要做什麼**: 比對該訊息字面者改用新字面.

141.(同上輪;R-FS-BROWSER-01 規則 2)雜湊類 6 個 Core 之注入 fs 無 `createReadStream` 而有 `openAsBlob`,舊 → 新:
   - **以前**: 讀到檔案時即 reject;不讀檔之呼叫(資料夾內沒有檔案、`fsTreeFolderWithHash` 未給 `opt.forFile`、`levelLimit` 之範圍內只有資料夾)照常 resolve,`opt.type` 可為 `crypto.getHashes()` 之任一名稱.
   - **現在**: 以 Blob 計算而成功,不需 `opt.crypto`;`opt.type` 只收 `md5`、`sha1`、`sha256`、`sha384`、`sha512`(支援之路徑另收 `xxhash64`),其餘(如 `sha224`)reject,不讀檔之呼叫亦然.
   - **使用端要做什麼**: 使用他種演算法者提供 `createReadStream` 與 `crypto`.注入 Node 之 `fs` 者不受影響.

142.(2026-12-23,ws1526,主控實測;修正第 135 項帶入之兩處缺陷;晚於 1.9.124)`rang` 中間各點,舊 → 新:
   - **以前**: ①起訖只差數十個浮點最小單位以內者,後一點可小於前一點,以各點為分組邊界者把同一值算進兩組;②整數起訖而份數與起訖之乘積逾 2^53 者(1.79e15 附近),間隔為整數而各點不是整數.
   - **現在**: ①各點依起訖方向不倒退,容不下各點者相鄰點為相同之值;②起訖、差值、間隔皆為整數且不逾 `Number.MAX_SAFE_INTEGER` 者各點皆為精確之整數(含跨零、自 0 起);③兩端同號且絕對值相差不逾一倍,而起訖不為整數或其與份數之乘積逾 2^53 者,自較近之一端以差值計算,誤差不逾較大端之 1 個最小單位(原加權不逾 3 個);起訖為整數而乘積不逾 2^53 者仍以加權算出,各點為最近之浮點數,與 1.9.124 逐點相同(20 萬組比對).
   - **使用端要做什麼**: 不要以逐位相等比對舊版存下之各點(只有末位可不同);點數、首末兩點、溢位與無效輸入之回傳不變.

143.(2026-12-23,ws1526;晚於 1.9.124)`fsMergeFilesCore` 注入之寫入流以 callback 回報失敗,舊 → 新:
   - **以前**: `write` 回傳 `true` 者只看每片最後一塊之 callback;中間塊之 callback 帶錯誤或 `write` 拋錯時照常 resolve,輸出缺該塊而切片已刪除.末塊只發出 `error` 而不呼叫 callback 者懸置.
   - **現在**: 任一塊失敗即 reject 該錯誤之訊息,保留該切片;該片全部塊之 callback 皆成功才刪除該片,較早之塊晚於末塊才失敗者亦 reject;末塊只發出 `error` 者亦 reject.
   - **使用端要做什麼**: 不必改;原本當成成功者改於 reject 處理.Node 之寫入流失敗時另發出 `error`,不受影響.

144.(2026-12-24;晚於 1.9.125)`getTimeObject` 更名為 `getTimeObj`,舊名移除,舊 → 新:
   - **以前**: `getTimeObject(t, unit)`.
   - **現在**: `getTimeObj(t, unit)`,參數、回傳與失敗形式皆不變.
   - **使用端要做什麼**: 改用新名.深層匯入者改為 `wsemi/src/getTimeObj.mjs`.

145.(2026-12-24;晚於 1.9.125;R-DEP-MAJOR-01 規則 5)`package.json` 之 `engines.node`,舊 → 新:
   - **以前**: `^20.16.0 || >=22.3.0`,低於直接相依 `hucre` 之 `>=24`.
   - **現在**: `>=24`,README 之需求說明與 `package-lock.json` 同;守門 `test/enginesDeps.test.mjs`.
   - **使用端要做什麼**: 以 Node 24 以上執行.

146.(同上輪;R-SYNC-ASYNC-01 規則 9)移除 `execProcessKillPidSync`、`execProcessListSync`、`execProcessPortPidsSync`、`fsGetFileHashSync`、`fsGetFileHashSyncCore`,舊 → 新:
   - **以前**: 前三者失敗回 `false` 或 `null`,`execProcessKillPidSync` 成功回 `true`;後二者失敗即拋錯.
   - **現在**: 無此五名.改用同名(去掉 `Sync`)之函數加 `opt.useSync: true`: 失敗拋 `Error`(`message` 同非同步之 reject 字串),終止行程成功回 `pid[N] killed`;`returnDetail: true` 時查詢或終止失敗仍回明細物件,而 pid、埠或 opt 無效者拋錯.
   - **使用端要做什麼**: 改呼叫並以 `try` 接失敗;以 `=== true`、`=== null` 判斷者改判.

147.(同上輪;R-FS-MERGE-CHK-01)`fsMergeFiles`、`fsMergeFilesCore` 先核對全部切片,舊 → 新:
   - **以前**: 逐片於輪到時才判定.中間一片不存在或不能讀取即 reject,此時前面之切片已刪除、輸出只有前段,重試即失去內容;同一切片重複列出者,輪到第二次時才以不存在失敗;輸出可為切片之資料流(Windows),合併後隨切片一併消失而仍回成功.
   - **現在**: 建立資料夾、開啟輸出與刪除任何切片之前核對全部切片,只報第一個不合者,既有輸出與全部切片皆不變: ①不是既存檔案者 reject `invalid fpsIn[i]: must be an existing file`;②既存而不能開啟讀取者(被他程式獨占、無讀取權限)同句後附系統錯誤碼,如 `… (code EBUSY)`;③與前面切片為同一檔者(同一路徑、只差大小寫、經目錄連結、硬連結)reject `invalid fpsIn[i]: must not repeat another item`.輸出為某檔之資料流者(Windows 語意,最末段含冒號;本機具名管道除外)於入口 reject `invalid fpOut: must be a file or not exist`.尚不存在而即為輸出本身之切片,字串相同者訊息同前,寫法不同者改為①之訊息.`fsMergeFilesCore` 之 `opt.fs` 另須提供 `openSync`、`closeSync`.
   - **使用端要做什麼**: 不要重複列出切片,不要以檔案之資料流為輸出;自備 `opt.fs` 者補兩個方法;補齊或放開切片後可以同一批路徑重試.核對後才失敗者(寫入出錯、切片於其後被刪除或占用)仍須重新取得全部切片.

148.(同上輪;R-NAME-SANITIZE-01)`sanitizeFileName`,舊 → 新:
   - **以前**: 固定取最後一個分隔字元之後(`a/b/`、`a/..` 得 `def`);DEL(U+007F)照留;`opt.def: ''` 視為未給而得 `'unknown'`.
   - **現在**: 取最末有效段(得 `b`、`a`);DEL 換成 `_`;`opt.def` 可為空字串(此時沒有可用名稱即回空字串),帶 DEL 之 `def` 視為未給.
   - **使用端要做什麼**: 給 `def: ''` 者自行判斷空字串.

149.(同上輪;R-CHKPATH-01 規則 2a)`chkPath`、`rd.strictPath` 之 `nonBlank` 與 `fsChkFileTarget` 拒收純空白之段,舊 → 新:
   - **以前**: 只拒整串為純空白者.
   - **現在**: 任一段為純空白者(`'./  '`、`'a/ /b'`、`'C:  '`)亦拒,訊息 `invalid <name>: must not contain a blank path segment`;空段(`a//b`)與首尾帶空白之段不受影響.
   - **使用端要做什麼**: 修正組路徑時帶入之空白值.

150.(同上輪;R-FS-SAFE-01 規則 18)`fsRenameFile`、`fsRenameFolder`、`fsRenameFileSafe`、`fsRenameFolderSafe`(含 Core)只改名稱之大小寫,舊 → 新:
   - **以前**: 於不分大小寫之檔案系統回 `{ error }`(已存在、同一檔、重疊).
   - **現在**: 新路徑為原路徑同一目錄項之另一寫法時改名成功,不論 `opt.overwrite`;另有硬連結之檔案仍拒收.
   - **使用端要做什麼**: 不必改;以該錯誤判斷「名稱已被使用」者自行先比對.

151.(同上輪;R-PROC-KILLSTART-01、R-PORT-PIDS-01 規則 12)外部程序之結果物件與事件加鍵,舊 → 新:
   - **以前**: `execProcessKillPid` 之明細物件無 `mismatch`;`execProcessPortPids` 之 `sources` 各筆、`execProcessPortPids` 與 `execProcessList` 之 `result` 事件無 `errorCode`.
   - **現在**: 皆有該鍵.`mismatch` 於未給 `opt.startMs` 時恆為 `false`;`errorCode` 於 `reason` 為 `'error'` 時為錯誤碼,否則 `null`.
   - **使用端要做什麼**: 以完整相等比對明細或事件者補上該鍵.

152.(同上輪;R-DIAG-01 規則 4)診斷遮罩視 Cookie 為憑證,舊 → 新:
   - **以前**: 拷貝、對外錯誤值與文字皆原樣輸出.
   - **現在**: 物件之鍵名含 `cookie` 者(不分大小寫,含 `set-cookie`、`cookieCount`)值為 `***`,錯誤帶此類鍵者 `maskDiagErr` 由回原物件改為回遮罩後之副本;文字內鍵名以 `cookie` 結尾者遮其值,以分號相連之各組一併遮,標頭形(`Cookie:`、`Set-Cookie:`)遮至所在引號或列尾,說明文字之 `cookie:` 之後多遮一段;其後另有其他憑證鍵者,該鍵之值照舊遮罩.標頭名稱與值分列之陣列(`rawHeaders`)不遮.
   - **使用端要做什麼**: 不以同一物件比對 `maskDiagErr` 之回傳;需於日誌看到之計數改用不含 `cookie` 之鍵名.

153.(同上輪;R-CV-ERR-01)`cvErr` 對非錯誤之物件忽略 `cause`,舊 → 新:
   - **以前**: `{ a: 1, cause: new Error('inner') }` 得 `'inner'`;`{ cause }` 得其文字;`cause` 鏈上有函數者為 `'[Function]'`;`cause` 之 `toJSON` 拋錯者為 `'unknown error'`.
   - **現在**: 分別為 `'{"a":1}'`、`'{}'`、該物件自身之 `message` 或 JSON、去掉 `cause` 之 JSON;`message` 為物件者其最外層 `cause` 亦略去,更深處之同名鍵照列.
   - **使用端要做什麼**: 要把原因傳給呼叫端者,自行放入 `message` 或其他鍵.

154.(同上輪;行為見該函數之 JSDoc)`getErrorMessage` 對函數,舊 → 新:
   - **以前**: 輸出原始碼;函數帶 `message` 與 `cause` 且 `useCause` 為 `true` 者接其 `cause`.
   - **現在**: 自身之非空字串 `message`,否則 `'[Function]'`;`message`、`cause`、`errors` 之項為函數者亦同;函數不看 `cause` 與 `errors`;無法轉 JSON 之陣列亦不再輸出其內函數之原始碼.
   - **使用端要做什麼**: 不以原始碼文字比對.

155.(同上輪;行為見該函數之 JSDoc)`getErrorMessage` 之 `useAggregate` 為 `true`,舊 → 新:
   - **以前**: `message` 為空且無 `cause` 之 `AggregateError` 得空字串;各層 `cause` 為 `AggregateError` 者不列其 `errors`.
   - **現在**: 前者為 `errors` 各項以 `'; '` 相連(不加方括號);後者沿用同一選項,文字變長.`errors` 之某項讀不到者略過該項,整個讀不到者視為空,外層訊息保留.未給 `useAggregate` 者不變.
   - **使用端要做什麼**: 以空字串判斷「無訊息」者改判 `errors`;有長度限制者給 `lengthMessageMax`.

156.(同上輪;行為見該函數之 JSDoc)`getErrorMessage` 之結果取自 `cause` 鏈(給 `useCause` 為 `true`,或最外層訊息為空、沒有 `message`),且鏈上有訊息為空或沒有 `message` 之層,舊 → 新:
   - **以前**: 該層以其後各層之文字代替,同一訊息因而重複(`top <- x <- x`);訊息皆空而互相參照者得空字串.
   - **現在**: 訊息為空之層略過(`top <- x`);外層訊息保留;沒有 `message` 之物件列其自身內容(`top <- {"a":1} <- x`,只有 `cause` 者為 `top <- {} <- x`).未給選項者亦受影響: 訊息為空而 `cause` 為 `{ a: 2, cause: Error('L3') }` 者由 `L3 <- L3` 改為 `{"a":2} <- L3`.超過 `levelCauseMax`(預設 8)層者不再取得更深之訊息.
   - **使用端要做什麼**: 不以逐字相等比對舊輸出.

157.(同上輪;R-DOMALERT-01 D8)`domAlert` 之關閉按鈕改為原生 `button`,舊 → 新:
   - **以前**: 為 `div`,只能用滑鼠關閉;只在滑鼠移入彈窗時顯示.
   - **現在**: 為 `<button type="button" aria-label="Close">`,可由 Tab 到達,Enter 與空白鍵關閉;滑鼠在彈窗內或按鈕取得焦點時顯示.函數介面、回傳值、倒數不變;不自動取得焦點、不以 Esc 關閉,聚焦不暫停倒數.
   - **使用端要做什麼**: 每則顯示中之彈窗多一個 Tab 停駐點;以 `div[id^="alt-"]` 計數者,每則由 2 個變 1 個(只剩容器),期望數須照實際則數重訂;以標籤名找關閉按鈕者改用 `[id^="alt-"]` 或 `button`.鍵盤使用者需較長時間者給較大之 `opt.time`.

158.(同上輪;R-DOM-OPT-01 規則 5)`domFadeIn`、`domFadeOut` 於同一元素上由後呼叫者取代,舊 → 新:
   - **以前**: 前一次於被取代後仍寫入一次,恰走到最後一格者並使後一次停止: 前一次走到最後一格之前 10 毫秒內再呼叫任一方向者停在最後一格之前(約 0.98 或 0.02);元素之 `opacity` 已為前一次之終點而另一方向於 10 毫秒內(或前一次尚在 `opt.delay` 等待中)呼叫者,最終為前一次之結果,前一次之 `delay` 於後一次走完之前即結束者則停在半途;元素未設 `opacity`,先 `domFadeIn(ele)` 再 `domFadeOut(ele, { delay: 3000 })` 者,等待期間隱藏.
   - **現在**: 後呼叫者自呼叫當下即取代前一次,前一次不再改動 `opacity`: 前二者最終為後一次之結果,第三者等待期間維持可見.對照表見規則 5.
   - **使用端要做什麼**: 不必改;原以連續呼叫取得隱藏效果者自行設 `opacity`.

159.(同上輪;R-COLOR-ARG-01 規則 2)`color` 於輸入無效時不再輸出 console,舊 → 新:
   - **以前**: 顏色無法解析、`fmtOutput` 無效時先 `console.log` 一次再拋錯.
   - **現在**: 只拋錯,訊息不變.`interp` 之 `gradient` 無效者不拋錯,仍輸出固定訊息並回傳灰階函數.
   - **使用端要做什麼**: 不必改;依賴該 console 輸出除錯者改看所拋之錯誤.

160.(同上輪;R-BUNDLE-LOWER-01 規則 5)產物 `toolparfor/dist/wpf_evEmit.umd.js` 改用精簡進入點,舊 → 新:
   - **以前**: 同 `evEmit`,`opt.logDetail` 給出遮罩後細節,`opt.funLog` 得 `(label, safe, detail)`.
   - **現在**: `opt.logDetail` 無作用(恆為安全摘要),`opt.funLog` 只得 `(label, safe)`;派發、`funSettle`、`funError`、`funEmit`、`tag`、`error` 事件不變.公開函數 `evEmit` 不變.
   - **使用端要做什麼**: 換入新產物;需要細節者改用 wsemi 本體之 `evEmit`.

161.(同上輪;R-PRNG-01 規則 2 之 a)`genID` 之亂數來源,舊 → 新:
   - **以前**: `Math.random`.
   - **現在**: `globalThis.crypto.getRandomValues`,各字元機率相同;執行環境不提供者拋 `crypto.getRandomValues is not available`,不退回 `Math.random`.長度、字元集、`len` 之規則不變.
   - **使用端要做什麼**: 以 `Math.random` 替身控制 ID 之測試須改寫;測試沙箱未提供 `crypto` 者須補上.

162.(同上輪;R-TIMER-RELEASE-01)`alive` 之資料複製與 `clear` 重入,舊 → 新:
   - **以前**: 資料不可複製者,`leave` 成為未捕捉例外,`get`、`clear` 拋錯;`onTrace` 之 `enter` 回調或資料之存取器內呼叫 `clear` 後,仍派發已由 `clear` 回傳之單元;`get`、`clear` 整批複製,兩單元共用之物件於結果內仍為同一份.
   - **現在**: 該單元之資料為 `null`,其他單元不受影響;已由 `clear` 回傳者不再派發;逐單元複製,各得一份.`leave` 之 `onTrace` 內呼叫 `clear` 者維持派發.
   - **使用端要做什麼**: 資料可能不可複製者,`data` 須容許 `null`.

163.(同上輪;規則見 `rulebook_struct7.md`)`strFindFuzz` 之 `strkey`、`bscore`,舊 → 新:
   - **以前**: 純空白之分數為 `NaN`;其他型別轉字串比對或拋錯;`bscore` 為真值即回分數.
   - **現在**: 純空白同空字串(`true`／`100`);字串與有限數字以外者回 `false`／`0`,不呼叫 `toString`;`bscore` 須恰為 `true`;分數恆為有限數字.
   - **使用端要做什麼**: 以 `1`、`'true'` 等開啟分數者改給 `true`;以物件當關鍵字者先轉字串.

164.(同上輪;R-READABLE-01)`chkReadable` 之 `elements: 'first'`,舊 → 新:
   - **以前**: 單一元素為存取器者略過,回 `''` 而 `isearr` 為 `false`.
   - **現在**: 長度為 1 時直接讀第 0 個元素一次(存取器會被呼叫),拋錯即 `element is unreadable`;單一元素之 Proxy 只有 `getOwnPropertyDescriptor` 陷阱拋錯而 `[0]` 可讀者由不可讀改為可讀.其他長度、`'all'`、`deep` 不變.
   - **使用端要做什麼**: 可刪除自行補讀 `[0]` 之段;釘住舊結果之測試須更新.

165.(同上輪;R-CACHE-EXPIRE-01 規則 9)`cache` 之 `timeFrom: 'start'`,舊 → 新:
   - **以前**: 自過期判定之時刻起算,含掃描與觀察回調之耗時,快取會提早過期.
   - **現在**: 自呼叫 `fun` 之前一刻起算.
   - **使用端要做什麼**: 不必改.

第 145～165 項同輪之新增而未給時不變者(非破壞): `execProcessKillPid` 之 `opt.startMs`;`getOptReader` 之 `ropt.prefix`、`ropt.rejectUnknown`、`rd.assertOpt`、`rd.rest`;`j2o` 之 `opt.maxNodes`.

166.(2026-12-24;晚於 1.9.126;R-FS-STREAM-DONE-01)以串流寫檔者與以串流讀檔計算雜湊者之完成時點,舊 → 新:
   - **以前**: 寫檔者(`useSync: false` 之 `fsCopyFile`、`fsCopyFolder`,`fsSyncFolder` 之複製,`fsMergeFiles`,`fsBuildWriteStreamText` 之 `create`)於資料寫出(`finish`)即落定;計算雜湊者(`fsGetFileBasicHash`、`fsGetFileXxHash`、非同步之 `fsGetFileHash`、`fsGetFolderBasicHash`、`fsGetFilesWithHashInFolder`、`fsTreeFolderWithHash`,及沒有檔案需要複製之 `fsSyncFolder`)於讀畢即落定.此時檔案可能尚未關閉;Windows 上隨即改名或刪除所在之資料夾,偶得 `EPERM`、`EBUSY`.寫完之後於關閉時才回報之錯誤被忽略而回報成功.`fsDownloadFileCore` 以自訂之 `pipeline` 提早落定者,暫存檔可能留下.
   - **現在**: 成功與失敗皆於所讀寫之檔案關閉後才落定,時點略晚;寫檔者於關閉時才回報之錯誤為失敗;失敗時讀寫兩端皆銷毀並等其關閉.`create` 仍先於 `end` 落定,雜湊值、回傳之形狀與訊息不變.注入之 `opt.fs` 其串流(讀寫皆然)既不發出 `close` 亦沒有 `closed` 屬性者,每檔等滿 5000ms 才落定.
   - **使用端要做什麼**: 一般不必改;為避開占用而自加之等待或重試可移除.自製串流(含測試替身)須於 `end`、`destroy` 之後發出 `close`,或以布林值之 `closed` 屬性表示.

167.(同上輪;R-STR-CUT-01)以 UTF-16 碼元計長之截斷不切開代理對,舊 → 新:
   - **以前**: 切點落在一對代理碼元中間時留下半個,例 `strTruncate('ab😀cd', 3)` 為 `'ab\ud83d...'`;`maskDiagText` 之輸入上限(`maxInput`,預設 20000)、`maskDiagCopy`、`getDiagShape` 之鍵名、`getDiag` 與 `genDiagFunLog` 之 label 及 safe 字串則連截點前之孤立高位代理碼元亦丟掉,例 `maskDiagText('a\ud83dbc', [], { maxInput: 2 })` 為 `'a…(len=4)'`.
   - **現在**: 該對整個不取,結果短 1 個碼元、不超過上限,前例為 `'ab...'`;及於 `strTruncate`(未給 `byCodePoint` 者)、`strOneline`、`execCliFailDetail`、`getErrorMessage` 之 `lengthMessageMax`、`maskDiagToken`、`execCliSession` 之 `stderrKeep`、`execCli` 失敗結果之 `stdout`／`stderr`、`evEmit` 之 `opt.tag`、`maskDiagText` 之 `oneline`、`lowerFind`／`lowerFindEq` 訊息內之欄名;輸入本來就有之孤立代理碼元一律照留,後例為 `'a\ud83d…(len=4)'`;`strleft`、`strright`、`strmid` 仍恰取 n 個碼元.
   - **使用端要做什麼**: 不必改;釘住舊文字之測試須更新.

168.(同上輪;R-DIAG-01 規則 7)`getDiagBriefErr`、`getDiag` 之摘要收 `pmTimeout` 之代碼 `TIMEOUT`,舊 → 新:
   - **以前**: `{ errType: 'Error' }`;`(Error)`;`operation failed`;外層為 `TIMEOUT` 而宣告之 `nested` 內有代碼者列內層代碼.
   - **現在**: `{ errType: 'Error', errCode: 'TIMEOUT' }`;`(Error TIMEOUT)`;`operation failed (code TIMEOUT)` 並帶 `code`;逾時之訊息文字仍不輸出;外層錯誤之代碼為 `TIMEOUT` 者,摘要不再顯示內層原因之代碼;自設 `code: 'TIMEOUT'` 之錯誤,其日誌摘要亦多出 `errCode`;`chkFsResult` 對 `error` 之代碼為 `TIMEOUT` 之結果物件,轉拋之 Error 亦帶 `code` `TIMEOUT`(以前沒有 `code`).
   - **使用端要做什麼**: 以整個摘要物件比對逾時之測試,加 `errCode: 'TIMEOUT'`.

169.(同上輪;R-EXEC-OWNOPT-01 規則 4)`execCli`、`execCliJsonFile` 之 `opt.debug`、`opt.funLog` 讀取拋錯,舊 → 新:
   - **以前**: 不執行,回報 `invalid opt: must be a readable object`(`execCli` 為 `opt.debug` 讀取拋錯,或 `opt.debug` 為 `true` 而 `opt.funLog` 讀取拋錯;`execCliJsonFile` 為任一者讀取拋錯,`opt.funLog` 不論 `opt.debug` 為何).
   - **現在**: 視為未給,照常執行,同 `execCliSession`、`execCliJsonRpc`、`execProcess`;`opt.debug` 為 `true` 而 `opt.funLog` 讀取拋錯者,警告改經 `console.warn` 輸出;其他鍵讀取拋錯者不變.
   - **使用端要做什麼**: 不必改.

170.(同上輪;行為見該函數之 JSDoc)`getErrorMessage` 對訊息為空、取不到 `cause` 之文字而有 `errors` 之錯誤(Node 連線之主機名有多個位址而皆連不上時即為此形),舊 → 新:
   - **以前**: 未給 `useAggregate` 者得空字串;給 `useCause` 為 `true` 者,`cause` 鏈上此形之層略過.
   - **現在**: 不論 `useAggregate`,皆得 `errors` 各項以 `'; '` 相連之文字(格式同第 155 項;至多 `levelCauseMax` 項,預設 8,各項自身之 `errors` 不再展開),例 `connect ECONNREFUSED ::1:9; connect ECONNREFUSED 127.0.0.1:9`;`cause` 鏈上此形之層亦列出.外層訊息為空或沒有 `message` 者,`cause` 鏈一律展開,其中此形之層同樣列出,例 `{ code: 'X', cause: <此形之錯誤> }` 由該物件之 JSON 變為 `errors` 各項,`new Error('', { cause: <訊息為 A 而其 cause 為此形者> })` 由 `A` 變為 `A <- …`.訊息非空者(未給 `useCause`)、沒有 `message` 且其 `cause` 鏈上沒有此形之錯誤者與 `cvErr` 之結果不變.
   - **使用端要做什麼**: 以空字串判斷「無訊息」者,改為亦會得到文字;釘住空字串或自訂代替詞之測試須更新;自行讀 `errors` 以補文字者可移除;有長度限制者給 `lengthMessageMax`.

第 166～170 項同輪之新增(非破壞): `fsAppendLine`、`fsAppendLineCore`、`mdTable`、`mdQuote`、`mdCode`、`mdCodeBlock`、`mdGetSections`.
