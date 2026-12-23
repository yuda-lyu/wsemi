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
