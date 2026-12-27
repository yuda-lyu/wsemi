# 累積經驗(較早之章節)

本檔由 `experience.md` 於 2026-12-26 抽出(只搬移,標題與內容不變),索引見該檔.內文之「本檔」「上節」等為抽出前之說法.

## ws1043b 輪(2026-12-09～10;第 1043 項批 1,結果物件型 fs 函數之診斷出口、建立資料夾之回傳檢查)

- **把「回結果物件」之內部呼叫改成「拋原錯誤」時,先把修前那條路徑之全部前置判定原樣搬過去**:`createFolderRaw` 初版只判「已為資料夾否」即 `mkdirSync`,子集 61 案紅——修前經 `createFolderWith` 時,空字串與無效路徑(上層推導為工作目錄或根而得 `''`)、具名管道皆不建立;「已為資料夾」修前先以 `lstatSync` 判實體資料夾,只注入 `lstatSync` 之 fs 替身下,先以 `statSync`(跟進連結)判定即與修前不同.修法:無效或空路徑、管道略過 → 先實體後跟進連結 → `mkdirSync`.
- **「每次失敗只出一次診斷」靠單一淨化點**:內層(遞迴走訪、建立上層、讀寫之 with 函數)一律拋原錯誤或回未淨化之值,只在最外層之 catch 經 `toResultErrorDiag`;走訪樹之函數把 rel 帶在走訪狀態上,catch 時取當下之 rel,事前核對(重疊、連結走訪、`funSkip` 讀取)之 rel 為 `''`.
- **夾具改變失敗點時,保留原覆蓋另立新案**:目標之上層為檔案之舊夾具,修後失敗點由寫入流移到建立資料夾(ENOTDIR、不開串流),原案所驗之「寫入流 EISDIR 時兩端串流皆關閉」即失去覆蓋;舊案改夾具(目標檔名為既有資料夾)保留串流之覆蓋,新夾具另立一案驗新碼.
- **修前紅以 HEAD 之 src 鏡像跑新測試**:新測試含原始碼掃描與新匯出(`createFolderRaw`)者,鏡像上之紅分「功能紅」「匯出不存在紅」「掃描對修前碼紅」;預設靜默與非原生不出等行為保持類之案修前即綠,報告中分列.
- **審查副本要在變異批次開跑前建**:mutcheck 就地改 src,外審若讀工作樹會讀到變異碼;先以 `git ls-files` 加未追蹤之新檔複製審查副本,差異檔以 HEAD(`git show`)與審查副本產生,不讀批次期間之工作樹.
- **外審要改 src 時,先中止進行中之 mutcheck 並以 `--restore` 回驗**:批次就地改 src,中途改碼即與變異互相覆蓋;以 `taskkill /F /T` 終止後跑 `mutcheck --restore <輸出夾>`(sha256 回驗,本輪 28 檔還原 0 失敗),再以 `diff -rq` 對審查副本確認 src 未殘留變異;批次結果作廢,於最終碼重跑.
- **「先判定、後淨化」各讀一次錯誤之欄位即有兩次讀取之落差**:`code` 為 getter 時判定與淨化可得不同值,含路徑之原錯誤因而進入回傳.出口類之包裝一律「先組回傳值、以回傳是否為新建之物判定是否出口」,欄位只讀一次;同理,opt 之一般物件判定(`getPrototypeOf`)每做一次即多一個可被 Proxy 改答之點,Core 只判定一次,相依與快照出自同一結果.
- **內層把原生錯誤淨化後再拋出,外層之診斷就只剩碼**:不改內層之回傳(結果同修前)而以 WeakMap(淨化所得之 Error → 原錯誤)接回原錯誤,外層經同一淨化點時取出;比改內層為拋原錯誤模式更不易改變修前之結果(改為拋原錯誤會使內層原有之說明字串分支變成原生碼).
- **把「丟棄結果後照常繼續」改為「失敗即拋」時,逐站對照 HEAD 其後之判定**:修前建立失敗被吞後,其後之固定訊息判定(同一目錄項、來源不再是資料夾)照常執行;改為立即拋原錯誤即改變這些情形之回報種類.修法為建立失敗時先跑該判定再拋;以 HEAD 鏡像跑同一案確認預期即修前行為.
- **掃描「結果是否被丟棄」須先越過包裝**:只看呼叫之直接父節點時,`f?.()`、`a && f()`、`a ? f() : 0`、`await f()`、宣告後從未引用之 `let r = f()` 皆被誤判為使用;先往上越過可選鏈、await、邏輯右運算元、條件分支、逗號末項,再判父節點,並以宣告所屬範圍內有無引用判未使用之變數.
- **同一實作換到 N 個呼叫點,逐站以「改回修前」之變異驗接線,不靠抽樣之 mutcheck**:`createFolderRaw` 換入 12 站,測試只在 5 站驗了碼(子資料夾、寫檔、下載),mutcheck 抽樣 150/559 只碰到其中 1 站之 `catch` 才現形;以 `mutcheck --custom` 把各站包成 `try { … } catch (e) {}`(修前之丟棄)逐站跑,7 站存活.補表驅動之各站案(注入之 `mkdirSync` 對須建立之上層首次拋 `EPERM`——其後之原生操作於上層不存在時得 `ENOENT`,兩碼可分;子資料夾之步驟只在首次拋,使修前行為於其下之檔案步驟建成而成功)後 12/12 轉紅.
- **注入替身才走得到之分支,mutcheck 之存活多半是「沒有案走到」而非等價**:`fsCopyFolderCore` 之「非字串目錄項」分支只在注入之 `readdirSync` 回非字串、注入之 `path` 收之時可達,10 項變異(同步 4、非同步 6)全存活;以 `Object(name)`(String 物件)為項目、`path.resolve`/`join` 先轉字串之替身,斷言子層之 `rel` 恰為 `'sub/b.txt'`(原始字串)即全殺.
- **「他行程改動」之競態案要選在「只有該道檢查擋得到」之時點**:目標根被換成連結之既有案於下一個建資料夾之步驟即被擋,檔案步驟之同一檢查(`guardTar` 之 guard)拿掉亦全綠;把換的時點移到「下一個項目是檔案」(以建立目標子資料夾為上膛、走訪到來源之檔案之 `lstatSync` 時換)才鑑別得出.

## ws1043c 輪(2026-12-10;第 1043 項批 2,Safe 6 對與原子寫入 2 對之診斷出口、getDiag 共用出口兩項)

- **改共用出口之行為前,先 Grep 語料與案例表**:`getDiag` 之 console 改為至多一次(B07)前未查 `src/_diagCases.mjs` 之語料,其中 O08、O26 釘住修前之「拋錯後再以 `'(unprintable)'` 寫一次」,至子集首跑才紅;語料、案例表與測試同為釘住行為之處,改行為前一併 Grep 其字面(此例為 `'(unprintable)'` 與 console 之呼叫次數).
- **以展開(`{...o}`)複製 opt 會呼叫其全部 getter**:要驗「每鍵只讀一次」之案,不可在測試或包裝內先展開 opt;以帶計數之存取器直接傳入,斷言各 getter 之呼叫次數.
- **在 `Promise.prototype.then` 之前暫設自有 `constructor: undefined`,即可避開使用端之 `constructor` getter 與 species**:依規格,`SpeciesConstructor` 讀到 `undefined` 即取預設之 `%Promise%`,不再讀 `Symbol.species`;只在 `util.types.isPromise` 確認為原生 Promise 時才定義屬性(不對 thenable、Proxy 寫入),掛上後以原描述子還原(原無者刪除),自有 `constructor` 不可設定或物件不可擴充者放棄.
- **OpenCode 之審查者以 bash 讀檔被自動拒絕即整個工作階段結束**:唯讀提示詞寫「只用 Read/Grep/Glob」仍可能呼叫 bash(本輪 `grep -n` 讀差異檔),結果為 `errorType: 'denied'`;派工加 `continueLoopOnDeny: true`,收回後於事件流查有無拒絕並以金絲雀驗讀檔.
- **有 4 小時上限之輪次,mutcheck 與外審並行時以變異範圍限縮重跑**:審查副本先建(批次就地改 src),外審之修正若改 src,只對改動之行以 `--at` 或 `--rerun` 重跑受影響之變異,不整批作廢.
- **「初值未被讀取」之存取器哨兵,輸出不經 console,且每欄分開驗**:本輪以 `console.error` 印哨兵,`fsDiagOut` T12 中檢查「無多餘 console 輸出」之 4 案抓到哨兵自身之輸出而判 killed;拆開後才知全部讀取皆來自 `join`(檔案之清除會把 `st.join` 傳給 `removeEntry`,只是不用)——「讀取但不使用」之欄改以「被呼叫即印」之函數為哨兵.哨兵另須以正向對照(故意設在會被讀之欄)證 log 收得到,否則「0 次」不算數.
- **外審修正移入後,mutcheck `--rerun` 以「檔|行|列」對應前次變異,行位移者判 gone**:移入會改行號之修正前,先對受影響之存活／逾時者跑完 `--rerun`;來不及者以變異鏡像(`src`、`test` 自未被變異之副本複製,不自正被 mutcheck 改動之 repo 複製)重現同一變異.

## ws1081 輪(2026-12-13;第 1081 項,`getOptReader` 之 `rd.enum`／`rd.strictEnum`／`rd.strictPath`、`check` 非函數拋錯、`iseint` 之 `listenPort`、`fsGetEntryKind`)

- **被廣泛匯入之內部模組(如 `getOptReader`)新增靜態匯入前,先畫匯入閉包**:`rd.strictPath` 經 `_chkPathMsg → _fsLink` 取受保護路徑判定,而 `_fsLink` 之匯入鏈回到 `getClearPathName → getOptReader`,形成循環;Node ESM 只在模組層級使用時才會報錯,故全部測試皆綠,**只有 rollup 打包時之 `Circular dependency` 警告抓到**.處置:把判定獨立成無相依之 `src/_fsProtected.mjs`(逐位元組搬移,原模組改匯入並保留匯出),並加匯入閉包守門測試(`test/getOptReaderEnumPath.test.mjs`: 釘靜態匯入閉包之檔數、無循環、不含重型模組).往後凡被 `getOptReader`、`isnum` 這類基礎函數匯入之共用判定,先以 rollup 打一次該基礎函數之 UMD 看有無循環警告與位元組變化.
- **樹搖會掩蓋「多拉了什麼」**:新增一條匯入後,各打包產物之增量不一(`getOptReader` +8790、`getEnvValue` +8798、`pmKeyMutex` +3475、`fsIsFolder` +3372、`fsDeleteFileSafe` +2860、`chkPath` +1237 位元組);主因是 `isFileName` 取 lodash-es `get`、另拉 `_chkFsPath`／`_winDevName`.測試與 lint 看不到此成本,須在動工時量(已列回饋: `isFileName` 改原生讀 opt 可再省約 5KB).
- **對 HEAD 比 passing 與 pending 之快照,不用 `git archive` 還原**:本專案 `core.autocrlf=true`,工作樹 696 檔為 CRLF、340 檔為混合行尾(`git ls-files --eol` 之 `w/crlf`、`w/mixed`),`git archive` 只給 LF,釘雜湊與讀原始碼之測試(契約案例表雜湊、`lowerFind` 之 `RE_CTL` 字面)於快照一律假紅;依 `w/` 欄補 CRLF 對混合檔無效.正解:`src`、`test` 與 `package.json` 取動工前建立之位元組鏡像(`tmp/<案名>/pre`),其餘已追蹤檔取現工作樹,本輪已改之文件取 `git show HEAD:` 並依現工作樹之行尾轉換,最後建 `node_modules` 之 junction(清除前須先拆連結再回驗目標完好);作法腳本見該輪暫存檔,通則已列回饋.
- **`getOptReader` 之警告以 `parseNumOpt.warnOnce` 於行程內去重**:同一(tag、鍵、訊息)之警告在同一行程只出一次,測試要斷言「會警告」須先 `parseNumOpt.resetWarned()`,且被測值用物件而非字串(字串值之訊息會因去重而被前案吃掉).
- **Windows 之檔案符號連結需開發人員模式**:本機建真實檔案符號連結得 `EPERM`,`fsGetEntryKind` 之「符號連結」案改以記憶體 fs 替身(`test/tools/memPathFs.mjs`)與資料夾 junction 驗,真檔案連結之案刪除(未於本機實跑).
- **新增 `fs*Core` 對外函數時,結構守門測試各有一份登記**:`test/fsDepsFailClosed.test.mjs`(`fs*Core` 之檔數與配對數,本輪 40 檔、71 對)、`test/fsInvalidPath.test.mjs`(無路徑參數者之排除表)、`test/jsdocFixes.test.mjs`、`test/msgV19.test.mjs`;`src/index.mjs` 以 `node toolg/gPackageIndex.mjs` 重產.動工前先 Grep 這四處之「檔數」字面,免全套首跑才紅.
- **三態旗標由唯一呼叫者傳入,以變異驗**:`kindOne` 之第三參數 `st`(`{ failed, err }`)只由 `fsGetEntryKindCore` 傳入,刪除流程(`removeEntry`、`targetKind`)不傳而維持 fail-closed 歸 `'link'`;測試須含「注入之 fs 於第二道核對出錯」兩個走向(公開版回 `{ error }`,刪除流程歸 `'link'`),只測一邊時把旗標接線拿掉之變異會存活.
- **對不可信陣列取快照,不用 `slice`、`concat`、`map`、展開以外取 `constructor` 者**:這些方法新陣列之建構器取自該陣列之 `Symbol.species`,陣列子類可令其回傳不可寫之物件(如 `Object.freeze({})`),使合法清單被拒;改以索引逐一取元素於字面量 `[]`(`L[i] = list[i]`)。外審 B 以此抓到 `rd.enum` 之快照缺口;測試須含「子類之 `species` 回傳凍結物件」與「一般子類」兩案.
- **注入之 fs 回傳「非預期型別」時,不可歸入任一正常結果**:`lstatSync` 回 `null` 與「不存在(以拋出 `ENOENT` 表示)」同值而分不出,`realpathSync` 回 `undefined` 既非「位於原處」亦非「位於他處」;一律視為核對出錯(拋固定訊息之 `TypeError`,公開版回 `{ error }`、刪除流程維持 fail-closed 歸 `'link'`)。測試要含這兩種回傳於目標與上層各一次.
- **結構守門之解析器要自測盲點**:`test/getOptReaderEnumPath.test.mjs` 之匯入閉包守門最初只認單引號 `from '…'`,外審植入 `import "./getOptReader.mjs"` 即漏;改為 `depsOfSource`(單雙引號、`export … from`、多行、裸匯入),並以「匯入解析之盲點自測」逐形釘住;`kindOne` 呼叫站點守門之參數正則 `[^()]*` 對含括號之引數不匹配,改為計「無法解析之呼叫」並斷言為空.
- **Windows 真 fs 之路徑形態實測(2026-12-13,Node 本機)**: `lstatSync` 對 junction 帶尾端 `\` 或 `/` 仍回報連結;`\\?\C:\` 經原生 `realpathSync` 得 `EISDIR`(`fsGetEntryKind` 為 `{ error }`、`fsIsFolder` 為 `false`);`\\?\UNC\localhost\C$` 得 `ENOENT`(`fsExists` 為 `true`、`fsIsFolder` 為 `false`);`C:\` 與 `\\localhost\C$` 為 `'folder'`;具名管道 `\\.\pipe\…` 為 `'other'` 而 `fsExists`、`fsIsFile`、`fsIsFolder` 皆 `false`.POSIX 對帶尾端分隔字元之連結路徑跟進連結(OS 語意,不改).
- **外審修正之「修前紅」不另造 HEAD 鏡像**:以審查副本(即外審時之程式狀態)換入修正後之測試檔跑,得 4 案紅、557 案綠;副本之 `node_modules` 以 junction 連真專案,跑完先拆連結(`rmdirSync` 只移除連結)並回驗真 `node_modules` 完好,再清副本.只加強守門(匯入解析、`index.mjs` 匯出、`fs*Core` 列名、`kindOne` 站點)之測試,於正確之程式上本就綠,其鑑別力靠自測與 mutcheck 證明,不列修前紅.
- **mutcheck 於大範圍改動分群跑**:本輪 436 個變異候選、單次測試約 9 秒(`getOptReader` 組)至 60 秒以上(含 `fsDepsFailClosed.test.mjs` 之 458 案約 19 秒);一次抽樣 200 個即逾單輪預算.作法:依源碼檔分三群(`getOptReader` 組、`iseint` 組、`fs` 組),各群只給對應之 `--test-files`(快速且殺傷力高者排前、慢者殿後)並加 `--bail`、`--test-timeout`,以同一把測試鎖序列執行.
- **mutcheck 抽樣與全量之變異編號會重排**:同一變異於抽樣跑為 M073、於全量跑為 M108;`--rerun` 只認同一次跑之編號,跨次引用存活者須以「檔|行|列|運算子」對照,不以編號.補案後之重跑須明給 `--test-files`(取新舊測試檔之聯集;明給者覆蓋前次所記).
- **等價存活者之證明法(本輪 17 個)**:把被變異之檔連同其匯入閉包複製為「變異副本」(匯入改指副本),以同一組輸入(依軸窮舉或有界隨機)同跑原版與變異版,逐位比對輸出與副作用(讀寫點、呼叫序列);**先植一個已知不等價之變異作負對照**,證明比對工具會判不同(本輪 `_fsProtected` 之一例,負對照於深度 ≤ 6 時看不出差異,需放寬至 7 個字元才判得出);比對以排序後之集合為準(`readdir` 之順序不保證).證明腳本與輸出隨報告交主控,sgud 只記方法.
- **變異擊殺之 `crash-only`**:變異使模組載入即拋錯者(如 `_numRange.mjs` 表之語法形狀被改)被每個測試檔殺死,但只證明「模組載得進」;此類不以擊殺數自誇,另以行為層之案(各 `use` 之邊界值)證明語意被釘住.
