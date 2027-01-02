# 規則帳本(DOM 與下載函數之輸入檢測)

本檔記 2026-11-18(ws492e,排程第 492 項第 4 批:DOM 與下載)新增之規則.規格為主控 dspec〈輸入參數之檢測機制〉§11〈DOM 函數解除「先不動」(W-17)〉〈domAlert 之樣式 opt(W-14)〉、§5.1(失敗通道)、§5.3 C18、K2、K3、K4、V17、V19、V20、P1、P3、Q3-c.全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉;破壞性變更見 `sgud/rule/rulebook_breaking_71on.md` 第 72 項;現況見 `sgud/state/state_dom與資料.md` 最前節.

## R-DOM-ARG-01 DOM 函數之輸入檢測通則:改畫面者拋錯、查詢者回空、回 Promise 者 reject,皆固定訊息、不帶值、先於任何改動

### 規則

1. **會改動畫面、觸發事件、掛載監聽者**:輸入無效即**同步拋 `Error`**,訊息為固定字串、格式 `invalid <名稱>: must be <種類描述>`(V19)、**不含輸入值**(V20),且**先於任何改動**(不改屬性與樣式、不建元素、不起計時器、不掛監聽、不建 evem;V17).多個參數皆無效時依簽章順序先報前者.
2. **查詢類**(同 `domIsFocused`):輸入無效不拋錯、不輸出 console、不帶值,回 `false`／`null`／空陣列 `[]`;選擇器語法錯誤、無 `document`(非瀏覽器環境)亦同,不外洩原生 `SyntaxError`(其訊息含選擇器全文).
3. **回傳 Promise 者**(`domShowInputDatatime`、`files2data`、`domShowImages`):不同步拋,以固定字串 reject(§5.1);reject 值維持各函數既有之字串型式.
4. **數值檢測通過即轉型再使用**(Q3-c、K4):座標、`left`／`top`、`amount`／`w1`／`w2`、`delay`／`opacityIni` 皆以 `isenum` 判定、`cdbl`／`Number` 轉換,不以未轉型之原值使用;每個鍵或參數只讀一次.
5. **包裝物件**(`new String` 等)依 §3.4 S1 視為無效者,本批以 `typeof` 判原始值(`domFind`／`domFinds`／`domTriggerEvent`／`domAlert` 樣式 opt 與 `type`／`domScroll*` 列舉鍵／`domCompareText` 與 `domRenderMarkdownMind` 之字串參數);`isestr`／`isstr` 系之包裝物件政策屬 W-20 另批,本批沿用其現行判定(`downloadFileFrom*` 之 `fileName`、`domSetAttr`)並於測試註明.

### 站點全集(本表 19 函數;`domAlert`、`domScroll*`、`domFade*` 見 R-DOM-OPT-01,`downloadFileFrom*`、`downloadExcelFileFromData` 見 R-DL-ARG-01,`color` 見 R-COLOR-ARG-01;本批共 30 函數)

| 函數 | 類別 | 無效輸入之處置(訊息皆不帶值) | 測試 |
|---|---|---|---|
| `domFind(query)` | 查詢 | `query` 非非空原始字串、語法錯誤、無 document → `null`,不呼叫原生 API | `test/domFind.test.mjs` |
| `domFinds(query)` | 查詢 | 同上 → `[]` | `test/domFinds.test.mjs` |
| `domElementsFromPoint(x, y)` | 查詢 | 座標非有效數字 → `[]`,不呼叫原生 API(原生會把 `null`／`''`／`true`／`[]` 轉成 0 或 1);通過者 `cdbl` | `test/domElementsFromPoint.test.mjs` |
| `domRemove(inp)` | 改畫面(回布林) | 已脫離 DOM 之元素、無效輸入、無效選擇器、無符合 → `false`;至少移除一個 → `true` | `test/domRemove.test.mjs` |
| `domCancelEvent(e)` | 事件(回布林) | `e` 假值、不可取消、呼叫過程拋錯 → `false`;完成 → `true`;不再回訊息字串(P5) | `test/domCancelEvent.test.mjs` |
| `domSetAttr(ele, attr, val)` | 改畫面 | `val === ''` 為合法值(布林屬性),回 `''`;其餘維持回 `null` | `test/domSetAttr.test.mjs` |
| `domTriggerEvent(ele, eventName)` | 觸發事件 | `invalid ele: must be an element`;`invalid eventName: must be a non-empty string`(原生會把 `undefined` 轉 `'undefined'` 照常派發) | `test/domTriggerEvent.test.mjs` |
| `domTooltip(ele, content, option)` | 改畫面 | `invalid ele: must be an element`;`content` 給了而非字串 `invalid content: must be a string`(`undefined`／`null`／`''` 用 `ele.innerHTML`) | `test/domTooltip.test.mjs` |
| `domDropFiles(ele, opt)` | 掛監聽 | `invalid ele: must be an element`,先於 `getTrace`;拖曳內容非檔案者 `files`、`filesTree`、`entries` 回 `[]` 照常派發 `getFiles`;資料夾或其內之檔案讀不到時以 `error` 事件通報、不派發 `getFiles` 並自行離場,最外層檔案讀不到時改用 `dataTransfer.files` 內對應之 `File`;`getAsFileSystemHandle` 只於四個條件皆成立時呼叫(`canUseHandle`;非安全環境與不透明來源不呼叫) | `test/domDropFiles.test.mjs`、`test/domDropFilesBrowser.test.mjs` |
| `domDragBarAndScroll(panel, bar, opt)` | 掛監聽 | `invalid panel: must be an element`、`invalid bar: must be an element`,先於讀 `opt`(原 panel 無效於掛載時拋原生 TypeError、bar 無效靜默通過至每次按下 panel 才拋) | `test/domDragBarAndScroll.test.mjs` |
| `domShowInputDatatime(time, opt)` | Promise | `opt.eleRef` 與 `document.activeElement` 皆非元素、或無 `parentNode` → reject `invalid opt.eleRef: must be an element, or document.activeElement must be an element`,先於移除前次輸入框;原「無參考元素時改接 body」之分支實質不可用(其後之 `eleRef.addEventListener` 對 `null` 拋錯)而移除 | `test/domShowInputDatatime.test.mjs` |
| `files2data(files)` | Promise | `invalid files: must be an array of File`;`invalid files[i]: must be a File`(含 Blob、`null`、空洞,i 為第一個無效索引,每元素只讀一次);讀取失敗 `can not convert files to base64`;空陣列合法 | `test/files2data.test.mjs` |
| `domShowImages(eleImg, eleGroup, opt)` | Promise | `invalid eleImg: must be an element`;`eleGroup` 非元素 → 視為未給(單圖,K3,不 reject);元素但無 `img` → `invalid eleGroup: must contain at least one img element` | `test/domShowImages.test.mjs` |
| `domRipple(ele, event, opt)` | 改畫面 | `ele` 非元素 → 不動作(維持,2026-11-02 先不動);`event` 非物件或 `clientX`／`clientY` 非有效數字 → `invalid event: must be an event object with valid clientX and clientY`,先於改寫 `ele.style`(原改寫後才拋原生 TypeError 或寫入 `NaNpx`);兩者皆無效時 `ele` 優先 | `test/domRipple.test.mjs` |
| `domRenderMarkdownMind(ele, markdown, opt)` | 改畫面 | 同步拋 `invalid ele: must be an element`、`invalid markdown: must be a string`(空字串合法)、`invalid markmap: must be loaded as a global object with Transformer and Markmap`;檢測序 ele、markdown、markmap,先於清空 `ele.innerHTML`(原 ele 無效回被 reject 之 Promise 而成功回同步物件,P1) | `test/domRenderMarkdownMind.test.mjs` |
| `domCompareText(ele, title, strOld, strNew, opt)` | 改畫面 | 同步拋 `invalid ele: must be an element`、`invalid strOld: must be a string`、`invalid strNew: must be a string`(取代 `Promise.reject('invalid ele')`) | `test/domCompareText.test.mjs` |
| `bodyLog(...args)` | 改畫面(C18) | 無 `document` 或取不到 `body` 元素 → 不動作、不拋錯(W-03;原 `ReferenceError`／`TypeError`) | `test/bodyLog.test.mjs` |
| `domGetFileAccept(kind)` | 查詢 | 行為不改,JSDoc 補寫:非字串亦非有效陣列 → `'*'`(K3);字串或有效陣列無符合 → `''` | `test/domGetFileAccept.test.mjs` |
| `domGetFiles(ele, sizeMbLimit)` | 查詢 | 超限之 `errs[i]` 為固定字串 `invalid files[i]: must be <= sizeMbLimit`(不含大小與上限值,V20 ②);`@returns` 更正為物件 `{ files, errs }` | `test/domGetFiles.test.mjs`、`test/optValG7dom.test.mjs` |

## R-DOM-OPT-01 opt 逐鍵檢測:非預期視為未給、改用預設,不夾限、不直通未知鍵

### 規則

1. **`domAlert` 四個樣式字串 opt**(`textColor`／`backgroundColor`／`borderColor`／`shadowStyle`;W-14,縮限 2026-11-12 D6 之「行為不改」):只認**原始字串**,`null`、非字串、包裝物件、讀取拋錯 → 該欄 JSDoc 預設(`#000`、`#fff`、`#ebeef5`、`0 2px 12px 0 rgba(0,0,0,.1)`);**空字串為合法值,表示不要該樣式**(輸出 `color:;` 等,由瀏覽器處理);字串去分號後直接放入樣式(D6 安全說明維持:不可傳未經檢查之外部文字).`opt.type` 只認內建圖標之**自有鍵**(`success`／`warning`／`error`／`infor`／`cancel`,`infor`、`cancel` 原已可用而未載入 JSDoc,現補載),不經原型鏈判定(原 `haskey` 以 `in` 判定,`'toString'` 等使 icon 變函數而被插入函數原始碼).
2. **`domScrollIntoView`／`domScrollTo`**(W-05):`opt` 逐鍵檢測、不直通未知鍵給原生 API.`behavior` ∈ `auto`／`instant`／`smooth`,非預期改預設 `smooth`(原 `undefined` 會覆蓋預設而瞬間捲動,`null`／非法列舉字串使原生拋 `TypeError`);`block`／`inline` ∈ `start`／`center`／`end`／`nearest`,非預期不傳(由瀏覽器用其預設);`left`／`top`(`domScrollTo`)須為有效數字(`isenum`＋`cdbl`),非預期不傳(原生會把 `NaN` 轉成 0 而使該軸歸零).單一擁有者 `src/_scrollOpt.mjs`(內部模組不匯出):每鍵只讀一次、讀取拋錯視為未給.
3. **`domFadeIn`／`domFadeOut`**(Q1-h):`opt.delay` 以 `isenum`(`use: 'timer'`,0~2147483647,可帶小數、數字字串)、`opt.opacityIni` 以 `isenum`(`use: 'ratio'`,0~1)判定,非預期改預設(`delay` 0;`opacityIni` In 為 0、Out 為 1),**不夾限**(原 `cdbl` 使 `null`／`'abc'`／包裝物件變 0,Out 之預設 1 因而變全透明起算而無動畫;`Infinity` 夾為 `MAX_VALUE`;超出 0~1 夾限);JSDoc 原稱 `delay` 為整數,實為計時毫秒(可帶小數).`opt.debug === true` 時固定詞彙警告(`optVal` 單一擁有者).
4. **`domShowImages.eleGroup`**:帶預設值之位置參數視同 opt 鍵(K2/K3),見 R-DOM-ARG-01.
5. **`domFadeIn`／`domFadeOut` 以元素之標記 `dom-fade-tag` 判定是否仍為最新之一次**(2026-12-24):每格先讀標記,與本次不符(同一元素上另有後起者)即 `clearInterval` 並**返回**,不得再寫 `opacity`、不得移除標記.故同一元素上後呼叫者自呼叫當下即取代前一次(前一次尚在 `opt.delay` 等待中者、後呼叫者自身有 `opt.delay` 者皆然),前一次不再改動 `opacity`.原只停止計時而未返回,前一次於被取代後仍寫入一次,且恰走到最後一格者會把後起者之標記刪掉,後起者於下一格即停.結果有差異之情形(實測,`duration` 為預設 500 毫秒):

   | 情形 | 以前 | 現在 |
   |---|---|---|
   | 前一次走到最後一格之前 10 毫秒內(由 0 或 1 起算而無 `delay` 者為其後約 501～510 毫秒)再呼叫任一方向 | 停在最後一格之前(約 0.98 或 0.02) | 走完後一次 |
   | ①元素之 `opacity` 已為前一次之終點(淡入為 1、淡出為 0),而另一方向於 10 毫秒內呼叫,或於前一次尚在 `opt.delay` 等待中時呼叫: 前一次之 `delay` 於後一次走完之後才結束者 | 最終為前一次之結果 | 最終為後一次之結果 |
   | 同①,而前一次之 `delay` 於後一次走完之前即結束者 | 停在半途(半透明;`delay` 100～400 毫秒者為 0.8～0.2) | 最終為後一次之結果 |
   | ②元素未設 `opacity`,先 `domFadeIn(ele)` 再 `domFadeOut(ele, { delay: 3000 })` | 等待期間為 0(隱藏),到時由 1 淡出 | 等待期間不變(可見),到時由 1 淡出 |

### 測試

`test/domAlert.test.mjs`〈domAlert 樣式字串opt與type(W-14)〉(4 鍵 × 12 種非預期值 ＋ 空字串／去分號／getter 拋錯 ＋ type 5 個自有鍵與 16 種非預期值)、`test/domScrollIntoView.test.mjs`、`test/domScrollTo.test.mjs`、`test/domFadeIn.test.mjs`、`test/domFadeOut.test.mjs`(含交給 `setTimeout` 之引數之觀察:假計時器對負數與超出上限者一律改 1 毫秒而使序列相同,須以包裝觀察引數本身才能抓出夾限／直傳之變異).規則 5:兩檔各 5 案(標記被換後不再寫入且計時器已停;前一次開始後 495~515 毫秒、及元素之 `opacity` 已為前一次之終點時 0~12 毫秒,逐毫秒起另一方向,靜止後須為後一次之終點;前一次尚在 `opt.delay` 等待中;後一次等待期間不改動 `opacity`),另由 `test/domAlert.test.mjs` 之 D8 案經 ✕ 驗證.

## R-DL-ARG-01 下載族:同一通道,輸入無效即同步拋固定訊息,先於環境檢查

### 規則

1. `downloadFileFromB64`、`downloadFileFromBlob`、`downloadFileFromText`、`downloadFileFromU8Arr` **同一通道**(V16 同層一致;`U8Arr`、`Text` 原為 `console.log` 後 return,屬同族一併改):`fileName` 非非空字串 `invalid fileName: must be a non-empty string`;`b64` 非非空字串 `invalid b64: must be a non-empty string`;`blob` 非 Blob(File 亦為 Blob)`invalid blob: must be a Blob`;`ccont` 非字串(空字串合法)`invalid ccont: must be a string`;`u8a` 非 Uint8Array `invalid u8a: must be a Uint8Array`.檢測順序為簽章順序,**先於環境檢查**:無 `window` 時有效輸入維持 `console.log('no window')` 後 return(不拋錯),無效輸入照拋(結果不隨環境而異).
2. `downloadFileFromText.withBOM` 為帶預設值之位置參數:非布林視為未給、改用預設 `true` 並照常下載(原整個下載被放棄).
3. `downloadExcelFileFromData`(async,Excel 類既有 `{ error }` 通道維持):`invalid fileName: must be a non-empty string`、`invalid fileName: must not contain a NUL character`(R-FS-INVALID-PATH-01)、`invalid data: must be an array`;寫檔失敗 resolve `{ error: 'operation failed (code <錯誤碼>)' }`(`_fsErrMsg` 單一擁有者,不含路徑;原含 NUL 之檔名與寫檔失敗以 Node 原生錯誤 reject 而回顯路徑);不再 `console.log` 帶出 `fileName` 與整份 `data`(V20).
4. 與派工書「下載類以固定訊息 reject」字面之差異:四個 `downloadFileFrom*` 為同步無回傳值之函數,依 §5.1「同步且有副作用者同步 throw」採同步拋(改回 Promise 會使輸出型別改變〔P1〕,且既有呼叫端不 await 而產生未處理之 rejection);見 state 之待裁示.

### 測試

`test/downloadFileFromB64.test.mjs`、`test/downloadFileFromBlob.test.mjs`、`test/downloadFileFromText.test.mjs`、`test/downloadFileFromU8Arr.test.mjs`(共用載具 `test/tools/domArgKit.mjs` 之 `mkDownloadEnv`)、`test/downloadExcelFileFromData.test.mjs`.

## R-COLOR-ARG-01 `color` 之必須參數與訊息

### 規則

1. `amount`(`modSaturate`／`modLighten`／`modBrighten`／`modHue`)與 `w1`、`w2`(`mix`)為必須參數,須為 0~1(含端點)之有效數字(`isenum`,數字字串可),通過後 `cdbl` 轉數字再使用,否則拋 `invalid amount: must be a number from 0 to 1`、`invalid w1: …`、`invalid w2: …`(原無檢測:`undefined`／`'abc'`／`NaN` 得 `rgb(NaN, NaN, NaN)`、數字字串以 `+=` 串接、`null` 被當 0;`w2` 誤報 `w1`).單一擁有者 `toRatio`.
2. 顏色參數無效之訊息與 console 不回顯輸入(V20;原 `console.log('color=', color)`、`can not parse color: <字串>`、`can not parse color: <整個物件之 JSON>`):`invalid color: must be a string or an object`、`invalid color: must be a valid color`.**無效時只拋錯,不另輸出 console**(2026-12-24;原解析失敗與 `fmtOutput` 無效各先 `console.log` 一次再拋,呼叫端以 try/catch 判斷字串是否為顏色時留下無用輸出;R-DIAG-01 規則 20 之通道規則:已由拋錯告知者不重複輸出).唯一例外為 `interp` 之 `gradient` 無效:不拋錯而回傳灰階函數,其 `console.log` 之固定訊息為唯一提示,保留.
3. 其餘訊息改 V19 格式:`invalid num: must be an integer`(原 `num is not an integer`)、`invalid fmtOutput: must be one of the output formats`(合併原 `fmtOutput is not a string` 與 `invalid fmtOutput`;**只認 `kpCv` 自有鍵**,原 `kpCv[fmtOutput]` 對 `'constructor'` 等為真).
4. `toHsv`、`toHsva` 之第 2 引數 `opt.useRound`(布林,預設 `true`,輸出不變)為 `false` 時 `h`、`s`、`v` 不取整(`a` 仍 3 位),供須再轉回原色者使用;單一擁有者 `getUseRound`、`hsva2Obj`.無效值視為未給(K3;`opt.debug` 為 `true` 時警告).以兩者為 `fmtOutput` 時 `kpCv` 只給 `rgba`,恆為取整.其餘輸出函數不提供此鍵.
5. `interp` 內部自算之權重經 `mixCore`(不檢測、維持原輸出):重複之漸變鍵使 `r0 === r1` 時權重為 `NaN`,維持得 `'rgba(NaN, NaN, NaN, NaN)'` 而不拋錯(不屬本批改動).
6. **顏色字串須整串符合一種寫法**(晚於 1.9.136;破壞性變更第 273 項): 十六進位為 `#` 後接 2(灰階)、3、6、8 個十六進位數字;函數寫法為名稱(`rgb`、`hsl`、`hsv`,可帶 `a`)後接一組成對之括號,或以空白隔開而不加括號,分量以逗號或空白分隔,恰 3 或 4 個,不得有空分量;百分號只在分量結尾一個.不符者依規則 2 拋 `invalid color: must be a valid color`.單一擁有者 `strIsHex`、`strFnArgs`、`strExtract4`、`strCvFromPercent`.
7. **`isColor(c)`**(2027-01-02,wl2135b,晚於 1.9.137;只新增成員,非破壞): 回傳 `c` 是否可解析之布林值,不拋錯、不輸出 console.有效範圍以 `toRgba(parseColor(c))` 是否拋錯為準,**不另寫判定規則**,規則 2、6 改變時隨之改變.字串與 `{r,g,b}`、`{h,s,l}`、`{h,s,v}` 物件(含類別實例)各值有效者為 `true`;`''`、`null`、數字、陣列、`{}`、包裝物件、讀取即拋錯之物件、已撤銷之 Proxy 為 `false`.只表示本函數能解析,不等於瀏覽器能用(`'burntsienna'` 為 `true`,`'currentColor'` 為 `false`);只收字串者寫 `isestr(c) && oc.isColor(c)`.

### 測試

規則 7: `test/colorIsColor.test.mjs`(41 案: 37 種輸入逐一與 `toRgba` 是否拋錯相同且 console 0 次、900 種分量組合、單獨取出使用、不更動輸入).

`test/color.test.mjs`〈color 輸入檢測(ws492e)〉(4 函數 × 24 種無效 amount、`mix` 之 w1／w2 各 24 種、數字字串等同數字、無效顏色與無效 `fmtOutput` 只拋錯而 console 0 次〔log、info、warn、error、debug〕、訊息不含輸入值與其 getter 所拋之文字、`interp` 之漸層內含無效色者 0 次而 `gradient` 無效者恰 1 次、26 個轉換方法之無效顏色同訊息、〈color useRound〉(預設與 `true` 同取整、`false` 往返 0 不符而取整者有不符、無效值 8 種、`opt.debug` 之警告、`fmtOutput` 不受影響、`opt` 一讀即拋錯)、`fmtOutput` 8 種、`num`、`interp` 重複鍵);既有 `invalidInputQ1`、`isenumCallersCalc`、`objIterG3Runner` 之舊訊息斷言依新訊息更新.

## 已知限制與未納入(2026-11-18)

- **P3 主次參數處置不一**:`domRipple` 之 `ele` 無效仍不動作(2026-11-02 先不動),`event` 無效拋錯;待下一輪統一 C18「元素不存在」通道時一併定.
- **未納入本批**:`importResources`(C13,Promise 與流程)、`getFileAccept.groupBy`(E5)、`getFileHash`／`getFileBasicHash`／`getFileXxHash` 之 `console.log('inp', inp)`(E2,ws492d 待裁示第 3 項)、`domDetect`／`domDrag` 之 `console.log` 帶值(N-C,批 5)、`domIsClientXYIn`／`domIsFocused`／`domElementsFromPoint` 之 `console.log(err)`(輸出原生錯誤物件而非輸入值,維持).
- 包裝物件(W-20):`isestr`／`isstr` 系之行為不在本批.
- 真實瀏覽器語義(選擇器解析、事件派送、捲動、下載、FileReader、viewer.js、tippy、markmap 之渲染)非單元測試所能驗證;`domFind`／`domFinds`／`domElementsFromPoint`／`domRemove`／`domSetAttr`／`domCancelEvent`／`domTriggerEvent`／`domScrollTo`／`domScrollIntoView`／`domRipple`／`domFadeIn`／`domFadeOut`／`domGetFiles`／`files2data`／`bodyLog`／`domAlert`／`downloadFileFromB64`／`Blob`／`Text`／`U8Arr`,及 `domDropFiles`／`domShowInputDatatime`／`domDragBarAndScroll` 之無效輸入,已以真 Chromium 對修前修後並排實測(見 `sgud/state/state_dom與下載輸入檢測.md`);`domTooltip`／`domShowImages`／`domCompareText`／`domRenderMarkdownMind` 與上述三者之有效路徑只以假 DOM 與替身驗證.
