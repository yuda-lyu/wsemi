# 累積經驗(2026-11-26 至 2026-11-30)

本檔 2026-12-01(ws801)自 `sgud/exp/experience.md` 抽出(依全域技能 role-writer-sgud 之過長即整理): 2026-11-26 至 2026-11-30(ws745c)之 17 節,節號與標題不變、內容逐字搬移;較新之經驗與全部抽出檔之索引見 `sgud/exp/experience.md`.

## 輸入不可讀之固定詞彙、判型改內部槽之連鎖、複審抓到之快照漏洞(2026-11-26,ws492k,排程第 492 項第 10 批)

- **訊息改固定詞彙不等於消除外露**: 把 `catch` 內之 `${e.code}: ${msg}` 改成固定字串後,獨立複審另找到三條路徑仍把呼叫端所拋之文字帶出——①快照只複製參照,args 元素或 env 值之 `toString` 拋錯留到 spawn 時才由 node 原樣拋出;②`obj2u8arr` 自己之合併步驟 catch 仍 `errToStr(err)`;③`execCliJsonFile` 之 `JSON parse failed: ${原生訊息}` 帶絕對路徑與內容片段.作法:快照時即轉字串(`String(v)`,Symbol 原樣交 node 以免靜默改變失敗行為),轉換拋錯以標記錯誤(WeakMap 記固定訊息,不用 `instanceof`:已撤銷之 Proxy 於 catch 內 `instanceof` 會再拋)回報;改一個站點後,同函數家族之其餘 catch 與出口逐一核對.
- **偽造標籤之類陣列物件作快照來源要有上限**: `isarr` 仍以標籤判型,`{ length: 1e9, [Symbol.toStringTag]: 'Array' }` 通過後逐元素讀取會耗盡記憶體;`snapArgs` 設個數上限 1e6(命令列長度遠先受限),並以「首元素存取器計數為 0」斷言上限先於讀取(只斷言錯誤訊息時,移除上限之變異會因記憶體耗盡被 try 吞掉而存活).
- **判型改內部槽後,以「偽造標籤之 Proxy」觸發防禦性 catch 之測試全部不可達**: `ab2u8arr`、`u8arr2obj`、`obj2u8arr` 之夾具原以 `Proxy(ArrayBuffer)` 並於 `get` 陷阱回標籤通過 `isab`,改內部槽後被固定訊息拒絕(陷阱計數 0).改以真實例加自有存取器(`Object.defineProperty(u8a, 'buffer', { get() { throw v } })`)或暫換全域 `Uint8Array` 為 Proxy(只對首引數為 ArrayBuffer 者拋出,其餘 `Reflect.construct`),斷言於還原全域之後才做.
- **`chkReadable.ownKeys` 有界**: 型別陣列、DataView、String 包裝物件之索引鍵為虛擬,`Reflect.ownKeys` 會一次配置全部索引字串;以 `ArrayBuffer.isView` 與 `String.prototype.valueOf` 內部槽判定後不列舉(原型鏈上亦同);Proxy 包裝者無從先行得知大小,照常經陷阱.證明「不列舉」不實際耗盡記憶體: 載入前換掉 `Reflect.ownKeys` 為記錄者(`import('…?x=n')` 載入新實例),斷言未以該物件呼叫.沿原型鏈之讀取量含 `Object.prototype` 之 12 個自有鍵,`maxReads` 測試須用 `Object.create(null)` 之物件.
- **下游盤點之結論決定「停於該函數」**: 依任務書先盤下游再改;子代理(只給契約,不給結論)讀出 `isarr`(標籤讀取拋錯之陣列 Proxy 判 `false` 為 w-orm-* 寫入守門所依賴)與 `isobj`(偽造 `'Object'` 標籤者於 w-serv-orm 仍被掃描)有依賴現行語意者,故本批只改 `isnull`／`isundefined`／`isbigint`／`isab`／`isu8arr`／`isu16arr`;`Proxy(ArrayBuffer)` 舊判 `true` 為唯一意外之連帶(內部槽不認 Proxy).
- **轉型函數 opt 取快照**: `_pickOpt(opt, keys)` 每鍵讀一次、拋錯視為未給,`debug`／`funLog` 以快照上之惰性存取器讀取(不改變「只有非預期輸入才讀 debug」之時序);測試以「業務鍵全有效時 `debug` getter 讀取數為 0」鎖定.另以小腳本把惡意值逐位置餵入全部同類函數,一次得 36 個 opt 讀取類同形缺陷(另 10 個為必須參數依設計拋錯;列待裁示,不擴大本批).
- **變異腳本**: 錨點用單行字串(多行錨點遇縮排與換行差異即 `ANCHOR-FAIL`);改完碼後重跑全部變異;等價變異逐項寫理由(條件式賦值對 `get(…, 預設)` 無差別).`git status`／`diff` 對 CRLF 工作樹之警告無害.

## 位置參數改 opt 之遷移期防護、對外函數只讀必要之鍵、內部呼叫端之變異缺口(2026-11-26,t667,排程第 667 項)

- **遷移期防護要看「舊簽章全部之位置」而非只看被改之那一個**: 舊 `(fd, levelLimit, opt)` 改為 `(fd, opt)` 後,第 2 參數非物件即拋錯只攔得下數字寫法;舊寫法 `fn(fd, null, { type })` 之第 2 參數為 `null`／`undefined` 視為未給,第 3 參數(舊 opt)被靜默忽略.故一併要求第 3 個引數有給即報錯(訊息 `invalid arguments: must be fd and opt only`);簽章不增參數,以 `arguments[2]` 取得——`test/jsdocFixes.test.mjs` 全庫斷言 `@param` 頂層名稱與簽名一致,多一個具名參數就得在對外 JSDoc 宣告一個不該存在之參數.檢測順序固定 fd → 第 2 參數 → 第 3 個引數,各以一案鎖定.
- **對外函數須自行檢測,不把原值交 Core 代報**: 草案之作法是第 2 參數非物件時把原值原樣交 Core 報錯;一旦對外函數另重組傳給 Core 之物件(只取必要之鍵),原值不會到達 Core,且第 3 個引數 Core 也看不到.故 5 個對外函數與 5 個 Core 各自呼叫 `chkFsLevelOpt(fd, opt, arguments[2])`,每處以變異(拿掉檢查、不檢第 3 個引數)各驗一次.
- **對外函數以 `{ ...opt, path, fs }` 展開整個 opt 有三個副作用**(獨立複審抓到): ①讀走全部鍵,含 `debug` 存取器(有效值時應為 0 次);②使用者自帶之內部鍵 `optDbg` 被帶入,可控制警告出口;③只展開自有鍵,類別實例之原型上存取器 `levelLimit` 漏掉而變窮舉全部,與 Core 直呼不一致.改為 `{ path, fs, levelLimit: get(opt, 'levelLimit'), optDbg: opt }`(屬性讀取一次,opt 本身作 `optDbg` 惰性轉交);`get` 對 `null` 回 `undefined`,免得 `opt.levelLimit` 於 `opt = null` 時拋 TypeError.`*WithHash*` 兩個仍以 `mergeInject` 展開(既有寫法,至多讀一次).
- **內部呼叫端之變異常在既有測試下存活**: `fsSyncFolderCore` 對來源端與目標端各列舉一次,既有測試只讓目標端為空,把目標端改限 1 層之變異存活;補「目標端深層檔內容相異被覆蓋、深層多出檔被移除」一案後才被擊殺.凡成對之呼叫站點,各植一變異.
- **預設由 1 層改窮舉之函數,以「深於第 1 層之夾具＋逐層相異之名稱」測**: 夾具檔名含層級(`f1`～`f5`),期望名單由夾具資料表以 `level <= lv` 過濾產生,並在案內斷言「窮舉全部與第 1 層之結果相異」(鑑別力前提),免得夾具退化後預設改回 1 層仍綠.
- **`toolfp` 之 bundle 對物件之第 2 參數視為無效層數而取 1 層**: 現行(修前原始碼所建)bundle 遇 `fn(fd, { levelLimit: 2 })` 仍只列第 1 層(忽略 opt),換新 bundle 前下游改寫為 opt 寫法不會報錯但層數被忽略;新 bundle 於鏡像根以 `toolfp/gDistRollup.mjs` 同一設定建置後實探,`arguments[2]` 經壓縮仍有效(數字第 2 參數拋 `invalid opt: must be an object`、`fn(fd, null, {})` 拋 `invalid arguments: must be fd and opt only`).
- **修前紅與變異皆於 `./tmp/` 之鏡像根跑**: 修前基準以 `git ls-files -z -- src test package.json | tar --null -T - -cf - | tar -xf - -C <鏡像>` 自工作樹取原位元組(CRLF 工作樹不用 `git archive`),`quiet-run --lock --cwd <鏡像> --log <路徑>` 以鏡像根為工作目錄(相依由上層 `node_modules` 解析,不建連結);新測試 89 案於修前版 1 passing／88 failing(唯一綠者為「Core 缺注入相依仍報錯」之行為保持案).帶 CR 之差異附件以 `git apply -p1` 於 CRLF 工作樹可乾淨套用;Edit 工具之多行錨點會保持 CRLF.

## 使用端草案之核實與 `opt` 擴充:空表頭欄位保留 `keepEmptyHeader`(2026-11-26,t670,排程第 670 項,Gitea #221)

- **草案之套用與換行**: 附件差異帶 CR(src、test 為 CRLF),`patch -p1 --binary --dry-run` 於工作樹乾跑成功後才套用;同一差異內 `test/tools/buildXlsx.mjs` 與 `sgud/rule/*.md` 之工作樹為 LF,各檔照其原換行.**判換行一律 `git ls-files --eol`(`w/crlf`、`w/lf`)**,本輪誤以 `grep -c $'\r$'` 判,同一檔兩次呼叫得 634 與 0(`$'\r$'` 引號展開於此 Bash 下不穩),改以 `tr -cd '\r' < 檔 | wc -c` 對照 `tr -cd '\n'` 位元組數才定論;`core.autocrlf=true` 使 `git show HEAD:檔` 為 LF 之 blob,與工作樹不逐位相同,修前基準勿以它與工作樹 `cmp`.
- **成因核實而非採信**: hucre 讀合併儲存格,範圍內非左上角之儲存格為 `null`(`sheet.merges` 另載範圍,本函數未用),與未合併之空白表頭無異,故 `to_ltdt` 之「`null` 表頭即跳過」把被合併之欄整欄丟棄;改用 hucre 之同一提交(`697311c68`,2026-08-17,version 1.8.73)之前,`git show 697311c68^:src/getDataFromExcelFileU8Arr.mjs` 可見 ltdt 以 `sheet_to_json(ws)` 預設選項讀取,`__EMPTY` 系命名即來自該預設;本庫已無 xlsx,SheetJS 對重複表頭之後綴行為(`a_1`、`a_1_1`)只能引使用端之提報,未重現.
- **資料列比表頭列寬時之語意**(獨立複審指出、補案): hucre 回稠密矩形,表頭列補 `null`,故超出表頭列之欄位亦為空表頭;`false` 時整欄丟棄(修改前即如此)、`true` 時命名保留.規則 6 與 JSDoc 皆已載明,不另開例外.
- **新增案之鑑別力來源**: 使用端草案 15 案外補 6 案——無空表頭時為無作用(含真實表頭恰為 `__EMPTY`)、無列或只有表頭列之分頁、12 欄空白表頭跨兩位數序號且真實表頭占 `__EMPTY_10`、資料列比表頭列寬、碰撞只對同一分頁之真實表頭、不改寫呼叫端 opt(凍結物件);變異「碰撞檢查只做前 4 個序號」只有跨兩位數序號案擊殺(草案之碰撞案序號皆小於 4);變異「碰撞集合跨分頁共用」於同行程內因前案污染而被其他案擊殺,仍補「同一分頁」專案使鑑別不依賴案之順序.改前舊測試檔只擊殺「預設改 true」「一律命名」兩項,其餘變異皆存活,證明新增案確為補洞.
- **合成資料須各欄逐筆相異**(複審指出): 草案之跨欄夾具有一欄三列皆 `'-'`、且兩欄之數值重疊(1.5、3),改為逐欄逐列相異之通用字詞(`id`/`span`/`val`,值 `r1`、`10`、`a1`、`1.5`、`7` 等),領域用詞(孔號、深度)亦一併去除.
- **變異腳本須防同步無窮迴圈**: 命名函數之 `do…while (used.has(k))` 遇「命名恒為 `__EMPTY`」之變異而真實表頭已有 `__EMPTY` 時進入同步無窮迴圈,mocha `--timeout` 不能中斷,整批靠 `spawnSync` 之行程逾時(本輪設 180 秒)收掉,判定為逾時而非擊殺、耗 3 分鐘;改為同時拆除迴圈條件(`while (false)`)後變異可終止,新測試擊殺 12 案.凡把迴圈條件改恒真之變異都須如此設計,逾時獨立判為未判定、不當擊殺.
- **名稱格式與序號易錯處**: `n === 0 ? '__EMPTY' : \`__EMPTY_${n}\``,首個無序號;序號只增不減、被真實表頭占用者跳過而不回補;期望值以字面寫死,不以同一算式產生(否則算式錯時期望亦錯).

## 修正輪 wsr1:夏令空窗之判斷、遮罩之 JSON 跳脫形、內建 undici 之代碼、預覽拷貝、帳本與經驗檔整理(2026-11-27,主控任務 20261127030143,排程第 428、650、621、647、599 項)

- **先核實「是否已做」再動手**: 6 項中 3 項之一部已於前輪落地——第 621 項①②(twsm2)、`istimeTZ`／`istimemsTZ` 之有效偏移(ws430c)、`getltdtkeys` 之字串列(ws430b)、`strCompareForVersion`／`getClearPathName` 之包裝物件(現況即符合 S1／P1).以 `git log -S <字串>` 找落地之提交,`git archive <提交>^ src | tar -x -C ./tmp/<夾>` 取其前一版,把現行測試檔複製進該鏡像根跑(相依由上層 `node_modules` 解析)即得修前紅;已落地者之報告寫「核實＋重現修前紅」而不重做.
- **Git Bash 之 `TZ=America/New_York node …` 不生效**(印出仍為系統時區,`TZ=UTC` 生效,無訊息);多時區一律由 node 父行程以 `spawnSync(..., { env: { ...process.env, TZ } })` 起子行程,子行程回報 `Intl` 之時區由父行程斷言.
- **「本機時間往返」之類別比投訴寬**: 投訴點名 4 個 `istime*`,同一機制另見於 `isday`(Pacific/Apia 2011-12-30 整日跳過)、轉換函數(判斷改對後若仍以本機時間解析,空窗內轉出差 1 小時或轉成次日)、`getTimeRange`、`day2cht`、`domShowInputDatatime`;判斷與轉換須同批改.`ismonth` 之往返不跨月(跳過只前移至同月之後日),改後結果不變,其變異為等價——以「新舊差分 0」＋該數學理由為證,不補不存在之案.
- **差分工具**: 子行程於 7 時區對修前副本與現行碼餵同一批輸入(結構化欄位含越界值、6 萬筆亂數、畸形寫法、9 種時區後綴),每時區印「修後結果之雜湊」「新舊不同之數」「其中修前非失敗者之數」;判準為修後雜湊各時區相同(與環境時區無關)、UTC 0 差、其餘差異全為修前失敗.差異清單只印前 400 筆時,計數須在子行程內對全部差異算(首版在父行程對截斷清單算,數字偏少).
- **測試之鑑別前提**: 多時區矩陣另加一案「各空窗輸入於其時區以本機時間建立後欄位改變(確為不存在)、於 UTC 則否」——時區資料或輸入寫錯時矩陣會全綠而無意義.
- **遮罩之夾具不可觸發另一道機制**: JSON 夾具用 `{ apiKey: s }` 時,內建之憑證鍵值樣式已把值遮掉,修前只紅 1 案;改中性鍵名 `memo` 後修前紅 4 案.
- **代碼清單以執行中之 Node 核對**: npm 之 `undici` 套件(7.24.8)與 Node 內建者(24.22.1 之 7.30.1)不同版;內建者之原始碼只能經 `process.binding('natives')['internal/deps/undici/undici']` 讀出(eslint `n/no-deprecated-api`,行內停用並註明).`ERR_SSL_PROTOCOL_ERROR` 在 Node 之 OpenSSL 訊息中找不到對應之 reason(二進位內之 'protocol error' 屬 QUIC 與 C runtime errno),為 Chromium 之網路錯誤名,列需裁示.
- **真瀏覽器先實證再改**: `domDragPreview` 三項疑點中 canvas、select 屬實(拷貝為 `[0,0,0,0]`、select 回第 0 項),radio 不屬實(拷貝原即移除 name)——只改屬實者;共用函數抽為 `src/_domCloneFix.mjs` 時以腳本切出原段並與新檔逐行 diff,確認只有參數化與註解之差.
- **子代理盤點可修正帳本之粗分類**: R-EVEM-RAW-01 帳本原把 5 個 DOM 模組統稱「DOM 事件回呼內之派發」,逐站判定才發現 `domDetect` 之延後路徑、`domDropFiles` 之 100ms 計時器與 Promise 鏈、`domDrag` 之 microtask 路徑皆非 DOM 回呼;判定入帳、修正列待裁示(屬另一輪之範圍).
- **工作樹 CRLF、index LF**: 以 Write 寫之檔為 LF(git 提示下次觸碰改 CRLF),批次改檔腳本須依原檔換行(讀入轉 LF、比對、寫回時還原),錨點恰命中 1 次否則中止.
- **驗證數字(最終碼)**: 全套 `npm test` 34057 passing／8 pending／0 failing(約 2 分;前輪 34024＋本輪新增 33 案);`npm pack` 發布包解開於 `./tmp` 以其根為工作目錄(`node_modules` 以目錄連接點指向本庫,跑後拆除並回驗目標完好)同 34057／8／0;變異 21 項 20 擊殺、1 等價(M04 `ismonth`);eslint 改動與新增之 36 個 `.mjs` 0 error;自派 sonnet 唯讀獨立複審 1 次(無高嚴重度;守門掃描器之彙整模組／獨立套件／require 類盲點、孤立代理碼元案、舊版 Node 誤紅、未收代碼之說明已修;`getTimeBetween` 之本機加減列已知缺口).

## 第 663 項批 11 與 A 輪需裁示 ①②⑤(wsr2,2026-11-27;主控任務 20261127030143)

- **同類掃描不可以名稱篩選**: ws492k 之探針以函數名稱樣式篩選(`time2*`、`u8arr2*`…)而漏掃 `timems2*`、`timemsTZ2*`、`timeTZ2*`、`u16arr2*`、`pb642obj`、`aes2str` 等 26 個同機制函數(派工列 36 個,實為 62 個);改以「讀取形狀」盤點: `Grep "get\(opt, 'returnWithStateAndMsg'" src/` 得 58 檔,並把「讀此鍵之檔必匯入 `_pickOpt`」寫成 AST 守門,新增之同家族函數自動入表.
- **快照不覆寫 `opt`**: 62 檔之快照取名 `optSnap` 而不覆寫 `opt`,因轉傳給下游(`mat2ltdt`→`_keysmat2ltdtCore`、`timeTZ2expire`→`timemsTZ2expire`)與診斷出口(`diagIfAsked(opt, …)`、`pickDiagOpt(opt)`)須讀原 opt 之 `logDetail`／`funLog`;覆寫會使這些鍵靜默遺失而測試仍綠(無鑑別),故以變異 `X13`(診斷出口改用快照)驗證.讀取時機亦須保持(`strTruncate` 之 `funWithMsg` 只在字串超長時才讀).
- **轉傳給第三方者要看其讀法**: `he` 之 `encode`／`decode` 以 `Object.hasOwn(options, key)` 讀 opt,已撤銷之 Proxy 即拋;快照須只含 `he` 之可用鍵且只取自有鍵(`pickOpt` 第 4 參數 `onlyOwn`),否則繼承鍵會由被忽略變為被採用(行為改變).
- **惡意值夾具之目標物件可能含可讀之鍵**: `hostileValues` 之部分值(`partialProxy({ a: 1 }, …)`)目標含鍵 `a`,以 `a` 為測試鍵會讀到 1 而非未給;oracle 測試改用夾具中不存在之鍵.「讀取拋錯之 opt ≡ 未給 opt」之 oracle 以同函數同引數不帶 opt 之結果為準;有隨機鹽之函數(`str2aes`、`obj2pb64`)比對解密後之明文.
- **首跑全套才現形者可先 Grep 預判**: 改 state 模式訊息後,首輪全套 12 failing 全為釘住舊訊息(R-CODEC-ERR-01 之 2 於 `ab2u8arr`／`str2obj`／`stru8arr2obj`／`u8arr2obj`)與舊行為(`domDetect`「監聽器拋錯自計時器 task 拋出」);改動前先 Grep 測試目錄內之舊訊息字面與「拋錯不中斷」類斷言可省一輪.
- **「catch 內再讀呼叫端之值」亦會外拋**: `stru8arr2obj`、`str2obj` 之 catch 內以 `err instanceof SyntaxError` 分類,呼叫端拋出之 Proxy(`getPrototypeOf` 陷阱拋錯或已撤銷)使 `instanceof` 自己拋錯而外拋,修前即存在,由獨立複審以惡意值實測發現;分類須包 try.同一審查另實證 `err.toString()` 站點(`u8arr2ab`、`u8arr2bs`、`u8arr2blob` 等讀呼叫端型別陣列者)亦可帶出所拋之文字,列待裁示.
- **R-EVEM-RAW-01 判準改以「有無人承接」**: Promise `.then` 之回呼內派發而鏈尾有 `.catch` 且「監聽器拋錯轉為事件」為文件化契約者(`domDropFiles` `getFiles`)不套;`.catch` 之處理函數內、`Promise.resolve().then`、計時器內無人承接者套;同一函數之 DOM 事件路徑與計時器／microtask 路徑以旗標(`domDetect.post` 之 `deferred`、`domDrag.deliver` 之 `safe`)區分,既有測試鎖定之外拋行為不改.A 輪稱「`scheduleTeardown` 內 `kpDgs.delete` 被跳過」不成立: 群組無成員時 `deliver` 無實例可派發,實際只有 `checkSourceLater` 會派發.
- **Node 代碼之實證**: `process.binding('natives')` 可讀內建 errors、undici、crypto／tls 之原始碼,41/42 個代碼可靜態核對;OpenSSL 之原因碼(`ERR_SSL_WRONG_VERSION_NUMBER`)只於握手時動態產生,須以真實連線核對——`node:https` 之 `request` 之 `error.code` 為 `EPROTO`,內建 `fetch` 之 `cause.code` 才是 `ERR_SSL_WRONG_VERSION_NUMBER`.
- **單節大檔之拆法**: `rulebook_diag.md`(單節 R-DIAG-01,52.7KB)依規則類型拆三檔,三檔皆以相同之 `## R-DIAG-01 …` 標題起(節號與標題不變),列表型之規則於續檔以「- 規則(續,規則 1~12 見 …)」接續;驗證用多重集合比對,缺 0、新增僅標頭與說明.CRLF 檔之行尾依來源檔(`state_dom與資料.md` 為 CRLF,新檔同).
- **公開函數之收錄評估以使用端語意分群**: 盤點下游 10 個自寫之取鍵函數,只有「拋錯視為未給」(w-gis、w-ftp、w-dwdata-ftp)語意相同;w-orm-*、w-fft、w-trade-adaptivess 為「拋錯即報錯」(fail-closed),不併入;`getOptReader` 之 `check` 非函數取 fail-closed 以與 w-dwdata-ftp 原實作(呼叫非函數即拋而被攔)一致,不另創語意.
- **驗證數字(最終碼)**: 全套 `npm test` 34245 passing／8 pending／0 failing(約 2 分;A 輪 34057,+188 案);`npm pack` 發布包解開目錄(`node_modules` 以目錄連接點指向本庫,跑後拆除並回驗目標完好)同 34245／8／0;變異 53 項 52 被殺、1 等價(`X21`);新測試連跑 20 次皆綠;eslint 改動與新增之檔 0 新增;private-guard CLEAN;自派 sonnet 唯讀複審 1 次.

## wsr3 輪(2026-11-27;第 675、676、678、681 項)

- **本機時區機制之驗法**: ①多時區矩陣一律由父行程以 `env.TZ` 起子行程,並於子行程內以 `Intl.DateTimeFormat().resolvedOptions().timeZone` 斷言時區生效;②期望值手寫且**各時區皆同**(牆鐘時間字串與時區無關),另加「前提案」——各空窗輸入於其時區確不存在(以本機時間建立後欄位改變)、重疊輸入出現兩次(建立之時刻加 1 小時後欄位仍同),於 UTC 皆否;③空窗之時區集: New_York、London、Sydney(春秋皆有)、Sao_Paulo(午夜起跳)、Apia 與 Kiritimati(整日跳過)、Taipei(1979 夏令)、Cairo(夏令於 00:00 起跳之日,影響「N 天前」);④全時區窮舉可於**同一行程以 `process.env.TZ = zone` 逐一切換**(Node 24 於 Windows 實測生效,419 個 IANA 時區 × 200 年 × 12 月 × 5 增量約 500 萬次約 40 秒),免起 419 個子行程;⑤窮舉比對 dayjs 時,oracle 若為裸 dayjs 會被其年份 0～99 之 1900 對映誤導,須用 `_dayjs.mjs` 之包裝;dayjs 對年份 0 之月差有一例(`0000-02-29`→`0004-02-29` 得 47 個月)與日曆算術不同,以日曆算術為正.
- **逐站故障注入(R-CATCH-TEXT-01)之技巧**: 「於內建函數之**第一次呼叫**拋出一次,之後轉交原函數」比「一律拋出」好: 一律拋出會連診斷路徑(`getDiag`、遮罩)一併打壞,使 `funLog` 與 `logDetail` 無從斷言;全域類別(`Uint16Array`)以 `Proxy` 之 `construct` 陷阱拋一次,`instanceof` 與屬性不變;分離之 buffer(`structuredClone(buf, { transfer })`)為不必改任何全域之自然觸發;catch 內只呼叫已自帶 try 之函數者(`obj2b64`、`cint` 等)無內建函數可觸發,改以 src 之鏡像複本(`test/_tmp/<案>/<站>/src`)把其相依模組換為「呼叫即拋」之替身,測畢刪除.以「讀取形狀」盤點(AST 掃描 catch 內轉出文字)而非以名稱樣式找,掃描檔數須印出並 > 400.
- **ESM 具名匯入不隨 `cp.spawn = …` 之替換更新**: 被測模組以 `import { spawn } from 'child_process'` 取用時,測試對 `cp.spawn` 屬性之替換不生效(具名綁定於首次載入 `child_process` 時定型),替身未安裝而跑到**真實**之 `taskkill /pid 424242`(Windows 之 pid 恆為 4 之倍數,該 pid 不可能存在,故無害,但屬險).改法: 被測模組以 `cp.spawn(…)` 屬性取用(同 `execProcess`)、替身載入後呼叫 `module.syncBuiltinESMExports()`、並以「替身未安裝即拋錯」守門;涉及殺程序或發布之攔截替身一律先驗證已安裝再呼叫被測函數.
- **Windows 視窗閃現之實測法**(第 681 項): 閃現僅數十毫秒,前後比對(`Get-Process | Where-Object MainWindowHandle -ne 0`)漏掉(兩側皆 0),須以 `EnumWindows` 每 1 ms 輪詢新出現之可見視窗(類別、標題、擁有者行程);launcher 以 `CreateNoWindow` 起(免量測工具自身之視窗雜訊),其再起之 worker 為 `detached: true, windowsHide: true`(無主控台);**被殺之目標行程亦須 detached**,否則隨 launcher 之 job object 結束,worker 屆時得「找不到處理程序」(失敗路徑,非成功路徑);PowerShell 5.1 之 `.ps1` 含非 ASCII(中文註解)而無 BOM 時被當 ANSI 解析,`param()` 綁定靜默失敗,腳本一律 ASCII;PowerShell 工具內以變數存路徑再 `Test-Path $變數` 有時得 null,改用字面路徑.預設終端機為 Windows Terminal 時閃現者為 `CASCADIA_HOSTING_WINDOW_CLASS`＋`PseudoConsoleWindow`(OpenConsole).
- **`spawn` 提前返回(EMFILE、ENFILE)**: Node 不建 stdio,`child.stderr` 為 null,且 `error` 事件已排入下一個 tick;須先掛 `error` 監聽再判 `child.stderr`(本庫 `execProcess`、`execCli`、`_execPortPids` 皆如此),獨立複審以替身實證本輪初版漏了.
- **遮罩器變體成本評估之取捨**: 變體只增不減,新增之變體須量(變體數、建立時間、遮罩時間、不含秘密之文字是否逐位相同);清單三份形式總長逾 `LEN_RE_TOTAL`(65536)後改走逐一比對而變慢 17 倍(300 個 75 字元特殊秘密),採「寧慢勿漏」;JSDoc 須寫明內建之層數上限(兩層,`getDiagSecrets` 清單涵蓋至三層),避免被讀成「任意嵌套皆遮」.
- **驗證數字**: 見該輪報告(全套、發布包配置、變異 28 項、複審).

## ws719 輪(2026-11-29;排程第 719 項,`fsSyncFolder` 之路徑處理)

- **以注入之 `path` 與記憶體 fs 驗另一平台之語意**: `test/tools/memPathFs.mjs` 收 `path.posix`／`path.win32`,記錄寫入與刪除之絕對路徑;另以 `listExtra` 讓某資料夾首次列舉回傳平台上不可能之名稱(只回一次,免解析回自身時無窮遞迴).記憶體讀取串流須讓資料與結束分兩次送出(`Readable.from([buf])`): 雜湊函數於第 2 次 `readable` 取得 `null` 才結算,自寫 `read()` 內同時 `push(buf)`、`push(null)` 會使雜湊永不 settle,各案靜默耗到逾時.
- **字首替換會改寫同層字首相同之路徑**: 相對路徑以 `v.path.replace(根, '')` 組成,同層之 `<根>2/x` 被抹成 `2/x`,整合案多半打不到「只比字串前綴」之錯;故落點判斷抽成單一函數(`_isPathInside`)另以表列案鎖住同層、同一路徑、上層、`..` 起首之合法名稱、另一磁碟機、大小寫.
- **核對清單與平台之變異需專案**: 「只核對新增而漏變更項」「只在一個平台核對」「核對用另一種組法之字串」三種錯,初版 46 案全綠(唯讀複審以自寫執行器找出);各需一個只有它抓得到之案(兩端同鍵之變更項、posix 語意之本身路徑、解析與串接結果不同之名稱).
- **「與前版一致」以隨機樹對拍**: 同一批記憶體 fs 樹餵 `git show HEAD:` 之舊版與新版,比結果、操作序列與最終內容;先以三種故意改壞之變體確認抓得到.對拍中另見之既有行為(來源有空資料夾時再次同步恆 `true`)須自性質檢查中分出,否則被誤判為本輪回歸.

## ws719b 輪(2026-11-29;排程第 719 項接續,資料夾同步與連結)

- **Windows 上之連結測試**: `fs.symlinkSync(指向, 路徑, 'junction')` 不需權限,`lstatSync` 回 `isSymbolicLink() === true`(`isDirectory()` 為 `false`),`statSync` 跟進;`'dir'`、`'file'` 與未指定型別之符號連結需開發人員模式或系統管理員,否則 `EPERM`.非 Windows 上型別參數被忽略,同一測試即建符號連結.要驗「有建立權限之環境」之行為,注入 `{ ...fs, symlinkSync: (to, fp) => fs.symlinkSync(to, fp, 'junction') }`.
- **含連結之沙盒清除**: 以 `lstat` 走訪(不跟進)找出全部連結,逐一只移除連結本身並回驗指向仍在,確認無連結後才遞迴刪除(`test/tools/linkSandbox.mjs`).
- **列舉之後才出現之狀態**: 以注入之 `path.relative`(列舉完成後第一個呼叫點)置換資料夾,可決定性地重現「列舉與刪寫之間目標改變」之情境,不必靠時序.
- **假 fs 要能區分「不跟進」與「跟進」**: 記憶體 fs 之 `lstat` 與 `stat` 若為同一函數,檢查端改用 `statSync` 之錯測不到;另 posix 語意下上層為檔案時回 `ENOTDIR`(Windows 回 `ENOENT`),兩者都要有案.
- **斷言「先於任何刪寫」**: 讓排在判定對象之前、必然會被執行之刪除項目存在(如排序在前之多出資料夾),否則中途失敗之舊行為與入口拒收之新行為結果相同,修前紅不出現;「刪除之目標」與「寫入之目標」要各有一案(只有寫入越界時,亦斷言多出項目仍在),否則分兩段核對之錯測不到.
- **事前走訪不等於實際操作**: 邊做邊列舉之複製,本身即可改變後續列舉之內容(來源與目標重疊),事前走訪核對不到;核對須同時放在使用點(包裝傳給下層之 `fs`,於寫檔與建資料夾前核對),下層公開函數不必改.
- **記憶體 fs 之列舉須排序**: 實體檔案系統之列舉依名稱排序,記憶體版依插入序時,依「先處理哪一個」成立之情境在兩者結果不同.

## ws722 輪(2026-11-29;排程第 721、722 項,連結／硬連結與上層資料夾推導)

- **硬連結之實測(Windows、Node 24.22.1)**: `fs.linkSync` 不需權限;`copyFileSync` 與寫入串流覆寫硬連結檔會改到全部名稱;唯讀屬性屬於檔案(非名稱),覆寫唯讀回 `EPERM` 而 `unlinkSync` 可移除其一名稱且另一名稱仍唯讀;目標與來源為同一檔時之結果依寫入方式而異,一律先以 `dev`、`ino` 判定(R-FS-SAMEFILE-01).`lstatSync(…, { bigint: true })` 之 `ino` 超過 2^53,以 Number 比較會把相鄰之不同檔判為同一檔.
- **移除硬連結目標之後才失敗的情形要先擋**: 「來源已非檔案」回頭交給後續複製回報時,寫入串流已先開檔,仍改到其他硬連結;硬連結目標只能「移除後寫入」或「不寫入」.
- **上層資料夾推導不可只換成 `dirname`**: 與舊字串推導之差異集中在根與非法名稱: 對 Windows 磁碟根呼叫 `mkdirSync(recursive)` 回 `EPERM`(舊版 `'C:/f'` 因推得 `'C:'` 而成功);末段以冒號結尾之路徑依 `dirname` 會先建出上層,原子寫入之暫存檔名成為替代資料流而留下 0 位元組檔.以新舊隨機對拍(成分含冒號、`..`、磁碟代號、混用分隔字元)才看得出.
- **記憶體 fs 對拍要含工作目錄**: 記憶體 fs 以行程工作目錄解析相對路徑,未把該目錄列為既有資料夾時,舊版因「建上層」順手建出而新版不建,產生假差異.
- **走訪次數影響只回傳一次之假列舉**: 為來源連結另做一次走訪,會吃掉測試用「首次列舉才回傳之名稱」,且走訪與列舉之間留有時間差;改為列舉後逐項判定(判定之清單即據以刪寫之清單)同時解決兩者.
- **覆蓋同名之複製核對**: 只核對「該項目本身」之變異要靠「上層在寫入期間被換成連結」之案才抓得到(以 `lstatSync` 對下一個來源項目之呼叫作觸發點,前一檔寫完後置換).

## ws722b 輪(2026-11-29;排程第 721、722 項接續,同一檔保護與磁碟根)

- **同一檔判定不可掛在硬連結分支下**: 自身與經上層連結到達之同一檔連結數為 1,只在 `nlink > 1` 時比對即漏掉;判定放在每個寫檔站點之前與刪除清單定案之前,事前走訪(決定是否需要 `unlinkSync`)亦排除同一檔,否則缺該方法之注入 fs 被誤拒.
- **刪除側保護須含祖先資料夾並反映到回傳值**: 只保留該項目而照刪其上層資料夾等於沒保護;「是否同步」以過濾後之清單計.記憶體 fs 須給資料夾 `ino` 才測得到,無 `ino` 者沿原行為另以一案釘住.
- **磁碟根之實機驗證**: `subst` 虛擬磁碟之根呼叫 `mkdirSync` 不回錯(它實為資料夾),不能代表實體磁碟根;以「對根拋 `EPERM` 之注入 `mkdirSync`＋實體寫入」驗,判定根之正則不可匹配裸 `X:`.
- **以呼叫次數觸發之競態測試會隨走訪步驟漂移**: 事前走訪多一次 `lstatSync(…, { bigint: true })`,原以第一次呼叫觸發之置換提早發生;改以第 N 次觸發並按分支給 N.
- **探測寫入類函數先設上限**: 夾具探測未設行程逾時與寫入量上限時,一次異常之呼叫即寫出大量資料(發現後中止、清除並回驗磁碟空間);探測腳本一律先設逾時,背景化之指令立即查看.
- **「略過不寫」要連回傳值一起定**: 寫檔端略過同一檔後,事前依列舉算好之「是否同步」仍為 `true`(再同步永不回 `false`);回傳值改在操作之後依實際略過數計.刪除側保護使原本會被刪掉重建之另一大小寫名稱保留下來,寫入時落到同一檔——保護刪除之後,寫入端之同一檔判定才是唯一防線,需一案專門抓「忽略判定結果」之變異(只拿掉整個呼叫之變異抓不出這個缺口).
- **假識別碼要避開記憶體 fs 自身之編號**: `memPathFs` 之 `ino` 自 1 遞增,測試中以小整數偽造同一檔會與資料夾或他檔撞號,案例假紅.
- **記憶體 fs 不模擬「磁碟機不存在」**: 其遞迴建夾會連根建出,混用分隔字元之對拍因此出現「舊成功新失敗」;以本機不存在之磁碟代號在實體 fs 重跑即可判定為假差異.
- **當機後接續**: 先逐檔核對改動檔(非空、無 NUL、換行不混、語法)與基準複本對版控之一致,再清暫存夾;未入版控之基準複本(本輪動工前之原始碼)是修前紅與對拍之依據,清理時保留.

## ws722c 輪(2026-11-29;排程第 721、722 項收尾,來源與目標重疊、單一檔複製與合併之同一檔)

- **重疊判定要與寫入同一組路徑組法**: 判定用原字串而寫入用 `path.join` 收合時,含 `..` 之路徑可判定在外而寫在內;判定先以 `path.resolve`(無者 `join`)正規化,尚不存在者取最近之既存上層.上層屬性不可讀(`EPERM`、`EACCES`)時只比實際路徑字串,否則不重疊之合法呼叫被拒.
- **尚不存在之輸出即切片**: 事前以字串比對漏相對路徑、連續分隔字元、`.` 段與大小寫;在輸出之上層建立之後、開啟輸出之前比目錄項(上層同一且名稱相同)即涵蓋.Windows 名稱比對用 `toUpperCase`(`toLowerCase` 依詞尾產生不同字母).
- **防禦性之第二次判定不得把合法流程中斷**: 逐片再判定時 `stat` 輸出可能因目錄權限回 `EPERM`,若拋出,前面之切片已刪;判定出錯視為無法判定.
- **取狀態不是無副作用**: Windows 具名管道之 `statSync` 會連上管道、耗用一個連線,寫入端因此失敗或資料到不了第一個連線.
- **必要方法新增時**: 記憶體 fs 工具要跟著提供;依賴「舊版缺方法仍成功」之測試會整批轉紅,逐案改期望.
- **事前新增之通用拒收使舊情境不可達**: 重疊拒收後,原以巢狀情境測第二道保護之案要改用「識別碼相同而路徑不同」(同一資料夾之他處掛載)之情境,否則第二道之變異存活.
- **上限守門要實證有掛上**: 記憶體 fs 加了寫入上限函數卻漏掛呼叫點,舊版與改壞版遞迴寫入自身時照樣不止;以一個改壞版觸發守門為證.背景指令停止後,子行程樹可能仍在跑並持有測試鎖,停後須查鎖持有者 PID 並終止回驗.

## ws725 輪(2026-11-29;排程第 725、728、731 項,任務紀錄之讀寫回報、判定函數之項目種類、掛載點型目錄連結、單一路徑寫入)

- **掛載點型目錄連結之建立與實測**: 以 `fs.symlinkSync('\\?\Volume{GUID}\<去磁碟代號之絕對路徑>', 連結, 'junction')` 建立(不需系統管理員;GUID 以 `mountvol <磁碟>:\ /L` 取得,`test/tools/linkSandbox.mjs` 之 `makeMountLink`);指向處放本測試夾具,經之寫刪只動夾具.Node 24 之 `lstatSync` 為資料夾非連結、與指向處同 `ino`,只有 `realpathSync.native` 解得出(JS 版 `realpathSync` 回字面路徑),`readdirSync` 之 Dirent 為連結,`unlinkSync` 回 `EPERM`、`rmdirSync` 只移除連結.**以 lstat 走訪之連結清單抓不到它**(`linkSandbox` 已改用 Dirent).指向磁碟區根之連結只可做唯讀判定.
- **傳 `\\?\` 起首之字串不經 Git Bash 之引數**: 以 Bash 單引號傳給 node 之 `'\\?\Volume{…}\'` 到 node 時少一個反斜線,建出之連結為懸空(目標成為目前磁碟根下之 `?\Volume…`)而 lstat 回報為連結,險些據此誤判「Node 會把它當連結」;改在腳本內以 `String.raw` 寫(`String.raw` 之末尾反斜線會跳脫反引號,須另接 `'\\'`).判定前先印出實際字串.
- **lstat 為主之判定改動會打到替身**: 混用實體 fs 與假 `lstatSync` 之替身(假資料夾不在磁碟上)遇第二道之 `realpathSync` 即判為非資料夾;只提供 `isDirectory`／`isSymbolicLink` 而無 `isFile` 之假狀態使 `isFile()` 判定拋錯;只讓 `statSync` 依狀態拋 `ENOENT` 而 `lstatSync` 恆回物件者,存在判定改 lstat 後即錯.修替身而非放寬實作(各案逐一對照其模擬之實體情形).依「先判資料夾(statSync)起」觸發之測試鉤子,判定改 lstat 後要改鉤 `lstatSync`.
- **第二道之平台判定看實際路徑之形式**: 以 `opt.path` 或 `process.platform` 決定是否核對,posix 語意之記憶體 fs 於 Windows 主機上被以 Windows 之 dirname 解析含反斜線之名稱而誤判;改為「實際路徑為磁碟代號或 UNC 起首才核對」,與注入之 path 無關.
- **嚴格讀取要配原子寫入**: 讀取失敗改為回報後,寫入端之就地覆寫(截斷後寫)使讀取端偶讀到空檔而誤報;紀錄檔改經 `fsWriteTextAtomic`.
- **前置檢查之 lstat 錯誤契約**: 判定 Core 吞掉 `lstatSync` 之非「不存在」錯誤,會使 30 餘案「前置檢查拋錯須回報」轉紅;以「`statSync` 亦拋錯才回 false、否則照拋」重現前版之結果.拋出值為已撤銷之 Proxy 時,讀其 `code` 即拋,`isMissing` 須包 try.
- **變異之耗時**: 偵測端(監看檔案)測試之變異每項約 1 分鐘(變異使事件等不到而等到防懸置上限),55 項約 10 分鐘;純函數與記憶體 fs 組每項數秒.

## ws725b 輪(2026-11-29;ws725 之收尾,主控裁定 `fsTask`／`fsEvem` 之讀寫回報與 `fsWriteText`／`fsMergeFiles` 之硬連結目標)

- **接續輪之修前基準**: 無檢查點提交時,修前鏡像取「現行 src 覆上本輪改動檔之 HEAD 版」;前提是本輪改動之檔於前一輪未改(以 `git diff --stat HEAD -- <檔>` 與前一輪報告核對),共用之內部檔只多出未被舊檔使用之匯出.
- **讓事件檔「無法讀取」之實體作法**: Windows 以 `icacls <檔> /deny <使用者>:(RD)` 只拒讀取資料(不拒讀取屬性,監看之 stat 照常),寫出事件檔後同步執行(監看之回呼尚未執行,無競態),清除前 `/remove:d` 還原;其他平台 `chmod 000`.使取代失敗(原子寫入之更名)用 Windows 之唯讀屬性.
- **無來源之寫入站點**: 單一路徑就地覆寫(`writeFileSync`、輸出之 `createWriteStream`、原子寫入之退回覆寫)共用 `_fsLink.detachTarget`;原子寫入之正常路徑以更名取代目錄項,本即不改到其他硬連結(以對照案鎖住).經 `fsWriteTextCore` 寫檔之 `fsWriteJson` 一併受影響,盤下游時要含它.
- **嚴格讀取之代價要寫明**: 紀錄檔內容損毀原被視為無紀錄而自癒(重派全部並覆寫),改為回報後每輪皆報且不派發,須呼叫端處理;寫入破壞性變更紀錄.

## ws741 輪(2026-11-29;排程第 741 項,原子複製與改名之 4 個新函數)

- **掛載點型目錄連結指向同層者,`isRedirectDir` 判不出**: 測試以 `makeMountLink(同層之 outside, m)` 建目標,首跑時被判為實體資料夾而被整份取代(R-FS-REALDIR-01 規則 3 之已知缺口在「取代」時即成實害).取代類操作對目標本身另以上層列舉之 Dirent(`isSymbolicLink`)核對.寫連結類測試時,連結之指向刻意放在同層與他層各一,才測得到此缺口.
- **依觀察回調之步驟注入失敗**: `attempt` 事件帶 `step` 與 `n`,替身 fs 依當前步驟決定拋什麼碼(`test/tools/fsSafeKit.mjs` 之 `mkRig`),backup／commit／restore／cleanup 之每一步失敗皆可單獨重現,不必猜呼叫次序;計數斷言須限定 `step`(失敗後之清除亦有 `attempt`).
- **真實占用之放開時點**: 被測函數以 `Atomics.wait` 同步阻塞,事件迴圈不跑;於第一個 `retry` 事件內同步寫旗標檔,持檔子行程自行輪詢旗標後關檔,不以延時同步.
- **測試以 `path.join` 組 `..` 會被正規化**: 要傳原樣之 `'.'`／`'..'` 末段須以字串串接(首次寫成 `path.join(d, 'p', 'q', '..')` 實際傳入 `p`,被正常取代而誤判).
- **變異找出冗餘之防線**: `tmpPathOf` 與 Core 各去一次尾端分隔,拿掉任一者變異皆存活;刪去冗餘之一處後,另一處之變異才有鑑別力.
- **Node 無法匯入 `src/index.mjs`**(含瀏覽器用之 css 相依,`ERR_UNKNOWN_FILE_EXTENSION`): 對拍匯出時改以文字比對 `export { default as X } from './X.mjs'` 列.

## ws741b 輪(2026-11-30;第 741 項之裁定〔單一實作、`opt.debug`〕與第 742 項)

- **改經 `getOptReader` 前先 Grep 既有測試之「讀取拋錯」案**: `getOptReader` 把存取器拋錯視為未給,而 `fsWriteTextAtomicCore` 之既有測試釘住「`retries`、`fallbackOverwrite` 之存取器拋錯回 `{ error }`」;改為先以 `get` 讀原值(拋錯照舊),再把值放進檢視物件(`_fsSafe` 之 `optView`,其 `debug`、`funLog` 為安全讀取之存取器)交 `getOptReader` 檢測、取預設與警告——既有斷言不改而全綠.
- **共用之重試迴圈要保留呼叫端之事件形狀**: `retryBusy` 未給 `step` 時不輸出該欄位;以凍結事件做 `deepStrictEqual` 之既有測試即守住此點(變異「恆帶 step」使之轉紅).
- **包裝 `getOptReader` 時不要再包一層 try**: 其讀鍵(`readKey`)本即把存取器拋錯視為未給;檢視物件之存取器內另包 try 為冗餘,「改為拋出」之變異因而存活,刪去冗餘後變異改植於他處.
- **「工作目錄在他槽」之重現**: 以 `subst W: <本庫上層>` 使本庫出現在 `W:\wsemi`,以 `quiet-run --cwd W:/wsemi` 跑原測試即重現(用畢 `subst W: /D` 並回驗);不需複製整個 repo.`path.win32.resolve('/f')` 依真實工作目錄之磁碟,記憶體 fs 之夾具須含該磁碟根.

## ws745 輪(2026-11-30;第 745、747 項)

- **`realpathSync.native` 對 UNC 分享根不帶尾端分隔字元**: `realpathSync.native('\\\\localhost\\C$\\')` 回 `\\localhost\C$`,而 `path.win32.dirname('\\\\localhost\\C$\\Windows')` 回 `\\localhost\C$\`;以兩者逐字比較上層者,分享根下一層之實體資料夾被誤判.比較上層前兩側皆去尾端分隔字元(磁碟根 `C:\` 兩側一致,不受影響).UNC 之實測只用本機回送之系統管理分享、唯讀.
- **Node 之 fs 照字面處理尾端點與尾端空白,比對名稱不得自行去除**(ws745b 更正): Node 24 之 `mkdirSync`、`symlinkSync`、`readdirSync`、`lstat`、`realpath` 對 `t.`、`t ` 皆照字面(建得出與 `t` 並存之兩個目錄項;`<夾>\\m.` 於只有 `m` 時為 `ENOENT`).ws745 首版之比較鍵去尾端點與空白,使「連結 `t` → 同層 `t.`」之兩鍵相同而不列舉、清空時清掉他項(使用端實測;本庫 `probe-dot` 於 ws745 工作樹重現四種配置皆清掉他項).比較鍵只轉大寫;實體資料夾之大小寫寫法相同鍵即止,不列舉.
- **測試名稱只差尾端字元之情境時,以 Node 實際建立**: `fs.mkdirSync('<夾>\\t.')` 可建,`makeMountLink`(GUID 路徑)可指向之;測試先以 `readdirSync` 斷言兩個目錄項並存(前提),避免平台正規化時測試誤以為有測到.
- **鏡像根之修前紅: 測試內以工作目錄取 `src` 者會讀到工作樹之新碼**: 靜態匯入圖之測試寫成 `path.resolve('src', …)`,複製到基準副本跑時讀的仍是工作樹之 `src`,於基準副本照綠;改以 `new URL('../src/…', import.meta.url)` 定位後才紅.跑修前紅時,未轉紅之案先查是否讀到了工作樹.
- **對拍 Safe 系須遮暫存名**: 暫存名含 pid、時間與亂數,記憶體 fs 之操作紀錄逐次不同;只遮 `.<數字>-<base36>-<1~4碼>.tmp` 一形,並以新對新跑兩次校準(差異 0)後才採信新舊之比較.記憶體 fs 之夾具要寫清楚連結指向是否同層(本輪首版之「他層」掛載點其實與指向處同層,出現之差異實為預期之改變).
- **同一判定一般化時以變異證明呼叫端已改用**: 把 Safe 系之 `isListedLink` 併入 `isRedirectDir` 後,「拿掉同層列舉之補判」之變異同時使 Safe 系既有之掛載點型目標案轉紅,即為 Safe 系經同一判定之證據;只看新測試轉紅不足以證明舊之局部補判已移除.
- **「一般資料夾不多列舉」以注入之計數 fs 斷言**: 新列舉一律以 `{ withFileTypes: true }` 呼叫,既有之走訪皆不帶該選項,計數該選項之呼叫次數即可區分;Safe 系原每次列舉,此斷言於修前即紅.
- **本機未開發人員模式時不能建符號連結**(`symlinkSync` 之 `'dir'`／`'file'` 回 `EPERM`,junction 可建): 實體 fs 之對拍只含 junction 與掛載點型連結,符號連結(資料夾、檔案、懸空)改以記憶體 fs 兩語意對拍.

## ws745c 輪(2026-11-30;修 1.9.88 之 `isPathInside` 根比對)

- **比對路徑之根前先以同一解析基準解析**: `path.relative` 本即先 resolve 兩側;另加之「根比對」若取未解析字串之根,相對路徑(`''`)、`\x`(`\`)、`C:x`(`C:`)與絕對路徑之根必不同,混用者一律被判為外(1.9.88 之缺陷,使用端之發布閘門以相對路徑之測試重現).取根前以注入之 `path.resolve` 解析,且只在兩者之根皆完整時判不同.
- **「混用相對與絕對」以 `isAbsolute` 判定**: `\x` 在 Windows 之 `isAbsolute` 為 `true`(目前磁碟之根);以「原字串之根是否完整」分類會把 `\` 對 UNC 之真正不同根誤歸為混用.對拍工具之分類須先對已知案核對.
- **下游影響之盤點不能只看 `src/` 之呼叫式**: ws745 之盤點判「下游 24 行皆以絕對路徑呼叫」,但下游函數之參數來自其呼叫端(含其測試),相對路徑仍會傳入;行為改變之盤點應以下游之測試(發布閘門)實跑為準,至少把「下游函數之對外參數可能為何」列入判斷.
- **有 `resolve` 時,分隔字元與 UNC 根尾端之正規化為冗餘**: 解析後 Windows 之根已統一為反斜線且 UNC 根帶尾端分隔;拿掉兩處正規化之變異只在「注入之 path 無 `resolve`」之分支可觀察,須為該分支另備案(本輪補 2 案後才殺).
