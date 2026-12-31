import { NONE, tryCall, isObjLike, isProxy, ownData, pickList, getCtx, maskStr, maskLine, readLineOpt, normLine, optMode, markDropped } from './_diagKit.mjs'


/**
 * 文字遮罩：把字串中之憑證以***取代，供診斷輸出與對外錯誤值使用
 *
 * 只遮憑證(已知秘密、網址帳密、憑證鍵值對、Bearer，及opt.patterns所宣告者)，不遮本機路徑、主機名稱、埠號等非憑證之內容：這些照原樣輸出(實測：'open /var/app/a.txt on db1:5432 token=abc'得'open /var/app/a.txt on db1:5432 token=***')。路徑不是憑證，去除路徑不在本函數範圍：Node檔案系統錯誤訊息之路徑尾段可於opt.patterns指定具名樣式fsPathTail(診斷輸出專用，見下)，錯誤物件之摘要則改用getDiagBriefErr(只輸出類型與白名單代碼)
 *
 * 規則見sgud/rule/rulebook_diag.md之R-DIAG-01。全部規則在原文上求命中區間、相交者合併後一次取代(不依序取代，故自訂樣式與已知秘密跨界重疊、長短秘密首尾重疊皆無殘留片段)：
 * ①已知秘密(secrets之全部出現處，含彼此重疊者；百分比編碼之十六進位大小寫不分；各秘密另內建其JSON跳脫形JSON.stringify(秘密).slice(1, -1)與再跳脫一次之兩層形(JSON字串內再嵌JSON，如派工之stream-json夾帶工具結果)，使含引號、反斜線、換行之秘密於JSON文字內(含兩層巢狀)仍被遮，三層以上之巢狀不內建(getDiagSecrets之清單原已含一層形，其項各再增兩層，故涵蓋至三層))；②網址帳密scheme://帳密@(帳密含@時取至最後一個@，不跨空白、/、?、#，引號亦屬帳密段；寧可多遮緊湊JSON之片段)；
 * ③憑證鍵值對(鍵名password、passwd、pwd、secret、token、authorization、api-key、x-api-key、__sysToken__、cookie(含set-cookie)不分大小寫，其前後可另有英數、_與-，後接:或=，值可為雙引號、單引號、陣列或無引號，只遮值)與獨立之Bearer憑證，及網址查詢內預簽網址之簽章(sig、signature、X-Amz-Signature、X-Goog-Signature，不分大小寫，只在前一字元為?或&時，只遮值；一般文字之signature: …、sig=…不變)；④opt.patterns所宣告之樣式
 *
 * 憑證鍵名之判定(文字內之鍵與maskDiagCopy、maskDiagErr之物件鍵共用同一份)：名內含上列之字即算，如accessToken、secretKey、secretAccessKey、tokenValue、passwordHash；惟該字之後接個數、上限、種類、期限等說明用字者為一般欄名而不遮(如tokenCount、tokenLimit、passwordPolicy、secretName、tokenType、tokenUrl)，該字只是另一個字之一部分者亦不遮(如tokenize、secretary)；
 * 文字內之鍵名於該字之後至多再接200個字元(英數、_與-)，更長者不視為鍵名；複數之tokens為用量者不遮：其前為max、input、total等字者(maxTokens、input_tokens)不遮，其餘以值判定，值為數量、null或布林者不遮(tokens: 1200)，否則遮(tokens: abc)。未列於此之後接字一律視為憑證(寧可多遮)；含cookie之鍵名一律遮
 * JSON之鍵(有引號)其值為null、布林或數字者，只以加引號之"***"取代該值而保留其後之逗號或括號，結果仍為合法之JSON
 *
 * 憑證鍵值對之值之範圍：引號與中括號前之反斜線不限層數(JSON字串內再嵌JSON，不論幾層)，取至同一層之結束引號或對應之]，值內之引號、反斜線、換行、中括號皆屬該值，未閉合者遮至文字結尾；開引號前之反斜線照留。
 * 文字含終端機色碼(SGR，含已成文字之\u001b[32m、\x1b[32m等與單行化後之?[32m)者，憑證鍵值對與Bearer以去掉色碼後之文字比對：鍵名夾有色碼、值之引號在色碼之內者皆遮，值前後之色碼照留(如'password: \u001b[32mabc\u001b[39m'得'password: \u001b[32m***\u001b[39m')。
 * 無引號之值後未隔空白即接另一欄者(如'{token:abc,password:"x"}')，前者之值遮至下一個空白、引號、;、&、}或]，其內另有憑證鍵者，該鍵之值亦遮(得'{token:***"***"}')。
 * 鍵名含cookie而值無引號者，以;相連之各項為同一個值(值內以雙引號包住之部分可含空白與;)；其中Cookie、Set-Cookie標頭之形(鍵恰為cookie或set-cookie，且值之第一段為「名=值」)遮至所在引號或該列之結尾(值內可有空白、多個Set-Cookie可以逗號合併，寧可多遮)；
 * cookie之值段內另有其他憑證鍵者，該鍵之值亦遮，不因其鍵名已在cookie之值段內而漏出(如'set cookie: none; token: abc'得'set cookie: *** ***')
 *
 * 長度：超過20000字元者先截至「20000＋最長秘密長度＋1024」再遮(跨截點之秘密在窗內被遮)，只輸出原文位置20000之前之內容(起於截點前之遮罩照輸出；以原文位置計，遮後變短亦不輸出截點後之原文)並接…(len=原長)
 *
 * 用於要保存或再處理之資料(存檔、寫入資料庫、送往他處之內容)時，須給opt.maxInput且不小於資料之長度(上限2000000)：未給者只留前20000字元，其後之內容遺失而只有結尾之…(len=原長)可看出；資料可能長於2000000者須自行分段
 *
 * 長度、單行與截長之選項(opt.maxInput、opt.oneline、opt.maxLen；三鍵皆未給或無效時輸出與未有此三鍵前逐位相同)：次序固定為
 * ①maxInput(遮罩前之輸入上限，碼元，不切開代理對而輸入本來就有之孤立代理碼元照留；截去原文者接…(len=原長)，同上段) → ②oneline之壓空白(連續之\s壓成一個空白) → ③oneline之控制字元(Cc、Cf、Zl、Zp各碼位換成?，與maskDiagCtrl為同一實作) → ④遮罩(全部規則於正規化後之文字上求區間、合併、一次取代，同上) → ⑤oneline之trim → ⑥maxLen(以code point計，超過者截斷並接...，不切開代理對，與strTruncate之byCodePoint為同一切分)。
 * 壓空白與換控制字元在遮罩之前，故遮罩所見即輸出所用之字元；已知秘密(含內建之JSON跳脫形)與標籤以同一函數正規化後比對，含換行、連續空白、Tab或控制字元之秘密於單行化後之文字內照遮(文字內之空白寫法與秘密不同時亦遮：正規化後相同即視為同一秘密，多遮不少遮)；
 * 標籤須經正規化而不變(不含連續空白、其他空白字元或格式字元)才原樣輸出，否則以***代之，使單行化之輸出不帶回連續空白。opt.patterns之樣式亦作用於正規化後之文字。
 * 已知秘密經正規化後為純空白者(如'\n\n\n'、' '、'\t'皆成單一空白)於oneline時略過(其標籤一併略過)：留著則正規化後之文字內每個空白皆被當作該秘密而遮('hello a b'成'hello***a***b')，且純空白本身不是可辨識之憑證；同清單之其他秘密照遮，不開oneline者不變(文字內有該空白串者照遮)。純空白秘密之JSON跳脫形(反斜線字樣)正規化後非純空白，行為同不開oneline
 * maxInput之視窗：截點之後供比對用之原文以正規化後之字數計(至少「最長秘密長度＋1024」)，壓空白使之不足時改以「截點加1048576碼元」之視窗重算，仍不足者縮短輸出(fail-closed，使輸出部分皆有足夠之後文，不使跨越大段空白之秘密之前段露出)；
 * 截點前之憑證(網址帳密、鍵值對、已知秘密)之結尾位於截點之後者，輸出該遮罩，不輸出殘段。給maxLen者截斷之提示為其...，不另接…(len=原長)
 * 網址帳密之特例(僅此三鍵生效之路徑；預設路徑之視窗為最長秘密長度＋1024，同其既有行為)：截點之後之視窗內，網址之authority(://之後)掃至視窗尾仍未遇空白、/、?、#而定不了界(其帳密之@在視窗之外)，且其起點在輸出範圍內者，自://之後遮至視窗尾(fail-closed，輸出https://***而非帳密前段)；視窗已含全文者掃至結尾即真實結尾，不遮。scope為'message'之樣式於oneline時，堆疊框架(換行加4空白at )之起點於壓空白之前求得再換算，仍只作用於訊息部分，不吞框架；緊鄰框架之空白連續段(含訊息尾端之空白、CRLF之\r)於壓空白後與框架之換行、縮排併為一個空白，歸框架側而不屬訊息部分(不開oneline者以字串結尾定錨之樣式會把該尾端空白算入訊息，故輸出可差一個收尾之引號，路徑與框架之處置不變)
 * 成本隨輸入長度線性增加(Node v24實測最壞形態，網址帳密密集之文字加51個秘密：20000字元約1ms、200000字元約5ms、2000000字元約54ms；單行化另增壓空白與換控制字元，控制字元密集時2000000字元約30ms)，故maxInput上限為2000000，超過者視為未給(用預設20000，不夾至2000000：夾至上限會使使用端把數量級寫錯時悄悄輸出兩百萬字元)
 *
 * 秘密項可帶標籤：一般物件{ value, label }(兩鍵皆須為自有資料屬性)之項，其value以***以外之label取代(如label為'<session>')；比對規則(JSON跳脫形、百分比編碼大小寫、串流切塊)與字串項相同。標籤只在一個遮罩區段恰為該秘密(同一起迄)且標籤一致時採用，與其他秘密或樣式部分重疊、同值給不同標籤者仍以***取代整段；label須為1至64字元之字串、不含控制字元與行分隔字元、且不含任何秘密(不分大小寫)，否則以***代之(value照遮)。取代後另以已知秘密再比對一次：標籤與相鄰原文拼出秘密時該部分改為***(串流遮罩器另接上已交出之尾段比對)。標籤是呼叫端指定之字樣、原樣輸出，不另經憑證樣式比對，不得以秘密或憑證充當標籤。value非字串之物件項略過(同非字串之原始值)，value或label為存取器者清單視為無法使用(fail-closed)。其他讀秘密清單之函數(getDiag、maskDiagCopy、maskDiagErr)同此
 *
 * secrets可為字串陣列(包裝字串解包，其他原始值與上列以外之物件項略過)或getDiagSecrets之結果(取其detail清單)，無法使用者(可偵測之Proxy、存取器之項、可偵測之Proxy之項、來源無法讀取之getDiagSecrets結果〔含其複製之副本〕、型別不合)回傳***(fail-closed)；
 * s為包裝字串者以原始值處理；清單可用時非字串原樣回傳(本函數只處理文字，物件請用maskDiagCopy或maskDiagErr)，清單無法使用時不論輸入型別皆回傳***；永不拋錯(內部失敗回***)
 *
 * opt.patterns為陣列，每項為具名樣式名稱(pragmaKey、fsPathTail、receivedTail、mdbUrl、mongoHostEcho)或樣式物件{ re, group, when, scope, detailOnly }：
 * re為RegExp(自動加g與d旗標，旗標以內建getter讀取)；group為要遮之群組名或索引(陣列者取第一個有參與比對者，未給為整段)；when(match)為同步判定是否遮(於取得區間之後呼叫，拋錯視為要遮)；
 * scope為'message'者只作用於第一個「換行加4空白at 」之前；detailOnly為true者只用於診斷輸出(路徑類樣式；對外錯誤值之遮罩不用，fsPathTail、receivedTail即是)
 *
 * opt.credPatterns須恰為false才不用內建之憑證樣式(上列②網址帳密、③憑證鍵值對與Bearer)，只遮①已知秘密與④opt.patterns，供不宜以樣式判定之文字(如模型輸出之程式範例含password=字樣)只精確遮罩已登錄之秘密；未給或非false之值皆為預設true(只讀自有資料屬性)
 *
 * 已知限制: 未登錄之秘密只依網址帳密、鍵值對與Bearer之樣式盡力遮罩；鍵值對之鍵名含憑證字即遮(如mytoken=亦遮，cookie:之後為說明文字者亦遮一段)，說明用之一般欄名見上；
 * 標頭之名稱與值分列於陣列者(如['Cookie', 'a=1'])不遮；Cookie標頭之第一段非「名=值」者不視為標頭，其值遇空白即止(以;相連者除外)；opt.oneline為true時換行於遮罩前壓成空白，標頭形之cookie遮至所在引號或全文之結尾；
 * 物件經util.inspect成單引號字串、其內再含JSON且密碼含雙引號者，反斜線之層數不合JSON之算式，仍可能漏出該密碼之後半；
 * 憑證鍵之值為物件之文字(如'{"password":{"value":"x"}}'、'"cookie":{"sid":"x"}')只遮其開頭之{，其內之值照原樣輸出(其內另有憑證鍵者仍遮該鍵之值)：值為物件者請以原物件改用maskDiagCopy，憑證鍵名之值不論型別整體遮罩
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/maskDiagText.test.mjs Github}
 * @memberOf wsemi
 * @param {String} s 輸入字串
 * @param {Array|Object} [secrets=[]] 輸入秘密清單陣列(項可為字串，或帶標籤之{ value, label })，或getDiagSecrets回傳之物件(取detail)，預設[]
 * @param {Object} [opt={}] 輸入設定物件，預設{}；maxInput、oneline、maxLen三鍵僅於opt為一般物件時讀取(陣列、函數、類別實例等視為未給，其上之自有鍵不採用)
 * @param {Array} [opt.patterns=[]] 輸入套件樣式陣列，預設[]
 * @param {Boolean} [opt.credPatterns=true] 輸入是否使用內建之憑證樣式(網址帳密、憑證鍵值對與Bearer)，須恰為false才不用，預設true
 * @param {Integer|String} [opt.maxInput=20000] 輸入遮罩前之輸入長度上限(UTF-16碼元)，須為正整數(有效整數：安全整數；數字字串依輸入參數檢測規格亦可，去頭尾空白後十進位寫法如'4'、'4.0'、'4e0'、'+4'，轉換後須為精確之整數，精度遺失者如'9007199254740993'、小數、'0x4'無效)，上限2000000(含)，超過2000000者視為未給而用預設20000(不夾至2000000)，無效值(0、負數、小數、非數字、其他型別)亦用預設20000，只讀自有資料屬性，預設20000
 * @param {Boolean} [opt.oneline=false] 輸入是否單行化(連續空白類字元壓成一個空白、控制字元與格式字元換成?、遮罩後trim)，須恰為true才生效，預設false
 * @param {Integer|String} [opt.maxLen] 輸入遮罩後(oneline者含trim後)之長度上限(code point)，須為正整數或其十進位數字字串(同maxInput之寫法與精確性)，超過者截斷並接...，未給或無效時不截斷
 * @returns {String} 回傳遮罩後字串，輸入非字串時原樣回傳(清單無法使用時為***)
 * @example
 *
 * console.log(maskDiagText('connect postgres://u1:pw1234@db:5432/a failed', ['pw1234']))
 * // => 'connect postgres://***@db:5432/a failed'
 *
 * console.log(maskDiagText('{"password":"x9","n":1} Bearer abc.def'))
 * // => '{"password":"***","n":1} Bearer ***'
 *
 * console.log(maskDiagText('Cookie: sid=abc123; theme=dark\nHost: h.example'))
 * // => 'Cookie: ***\nHost: h.example'
 *
 * console.log(maskDiagText(`PRAGMA key='k1'`, [], { patterns: ['pragmaKey'] }))
 * // => "PRAGMA key='***'"
 *
 * console.log(maskDiagText('use password=demo with sk-123456', ['sk-123456'], { credPatterns: false }))
 * // => 'use password=demo with ***'
 *
 * console.log(maskDiagText('GET /a?s=abcdef123456 Bearer abcdef123456', [{ value: 'abcdef123456', label: '<session>' }]))
 * // => 'GET /a?s=<session> Bearer <session>'
 *
 * console.log(maskDiagText('  step1\n\tstep2 token=abc\r\n', [], { oneline: true, maxLen: 200, maxInput: 2000 }))
 * // => 'step1 step2 token=***'
 *
 * console.log(maskDiagText('line1\r\n  line2 is secret', ['line1\nline2'], { oneline: true }))
 * // => '*** is secret'
 *
 * console.log(maskDiagText('abcdefghij', [], { maxLen: 4 }))
 * // => 'abcd...'
 *
 */
function maskDiagText(s, secrets, opt) {
    let ctx
    let lo = null //maxInput、oneline、maxLen之讀值(三鍵皆未生效為null, 走maskStr, 輸出同未加此三鍵前)
    try {
        lo = readLineOpt(opt)
        //credPatterns須恰為false才不用內建樣式(②③); 只讀自有資料屬性, 其餘(含未給、非布林)為預設true
        ctx = getCtx(pickList(secrets, 'detail'), opt, optMode(opt), ownData(opt, 'credPatterns') !== false, lo !== null && lo.oneline ? normLine : undefined) //清單無法使用者不論輸入型別皆fail-closed
    }
    catch (err) {
        markDropped(s) //輸入不交出: 原生Promise標記已處理
        return '***'
    }
    if (typeof s !== 'string') {
        if (!isObjLike(s) || isProxy(s)) {
            return s
        }
        let p = tryCall(String.prototype.valueOf, s)
        if (p === NONE) {
            return s
        }
        s = p
    }
    try {
        return lo === null ? maskStr(s, ctx) : maskLine(s, ctx, lo)
    }
    catch (err) {
        return '***'
    }
}


export default maskDiagText
