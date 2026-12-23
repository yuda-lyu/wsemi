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
