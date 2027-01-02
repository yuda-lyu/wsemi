import getOptReaderBase, { NAME_MAX, KEY_MAX } from './_getOptReaderBase.mjs'
import chkPathMsg from './_chkPathMsg.mjs'
import { platformPath } from './_fsPathAbs.mjs'


//MSG_ABS_SEGMENT, MSG_ABS_PATH, spec.abs之程式誤用(同check、list之誤用, 於呼叫當下拋錯而不論該鍵有無給): 單一檔名或資料夾名不是路徑, 轉為絕對路徑無意義; 執行環境沒有path模組(瀏覽器)
let MSG_ABS_SEGMENT = 'invalid spec.abs: must not be used with spec.segment'
let MSG_ABS_PATH = 'invalid spec.abs: must be used where the path module of Node.js is available'


//addStrictPath, 於讀取函數rd加上rd.strictPath; 其餘之讀取見_getOptReaderBase(分開之理由見該檔)
function addStrictPath(rd, { nm, names, nameOf, strictRead }) {

    //strictPath, 嚴格版之路徑讀取(K3例外之路徑鍵; 第1081項⑫, 規則18): 拋錯之條件經strictRead(opt非一般物件、key非字串、未給取def, 與rd.strict同一份), 給了即以chkPath之單一實作(_chkPathMsg)判定, 訊息為其V19字串; spec之各旗標讀一次(getOptReader('wsemi chkPath', spec), 與chkPath同一讀法: 非一般物件視為{}); 本讀取不警告
    //  spec.abs為true者以原字串判定後, 回傳該次呼叫當下之工作目錄所定之絕對路徑(R-FS-CWD-01); path.resolve拋錯(posix之工作目錄已被刪除)者視為無效而拋錯, 不交出相對路徑
    rd.strictPath = (key, def, spec) => {
        let rs = null
        let nMax = names.has(key) ? NAME_MAX : Math.max(KEY_MAX, nm.length + 61) //未給name者整串至多64字元(同chkPath), 較長之name不使鍵名被截去
        let getRs = () => {
            if (rs === null) {
                rs = getOptReaderBase('wsemi chkPath', spec)
            }
            return rs
        }
        let flag = (k) => spec !== undefined && getRs()(k, false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
        let abs = flag('abs')
        if (abs && flag('segment')) {
            throw new Error(MSG_ABS_SEGMENT)
        }
        let path = abs ? platformPath() : null
        if (abs && !path) {
            throw new Error(MSG_ABS_PATH)
        }
        let msgOf = (v, n) => chkPathMsg(v, n, getRs(), nMax)
        let fpAbs = null
        let check = (x) => { //strictRead於key為字串時才呼叫check
            if (msgOf(x, nameOf(key)) !== '') {
                return false
            }
            if (abs) {
                fpAbs = path.resolve(x) //拋錯者strictRead視為無效
            }
            return true
        }
        let failMsg = (n, e) => msgOf(e.s === 'given' ? e.v : undefined, n) || `invalid ${n}: must be an absolute path when the working folder can not be read` //讀取拋錯者以undefined判定, 得'must be a non-empty string'; 路徑有效而仍無效者為path.resolve拋錯
        let v = strictRead(key, def, check, () => 'a non-empty string', failMsg)
        return fpAbs === null ? v : fpAbs
    }

}


/**
 * 取得opt之讀取函數: opt須為一般物件、只讀其自有屬性且每鍵只取一次、讀取拋錯與非預期之輸入視為未給而改用預設(寬鬆)，或以rd.strict遇無效即拋錯(嚴格，K3例外之鍵)、opt.debug為true時另輸出警告(輸入參數之檢測機制K3、V4、V5、V11、K9)
 *
 * 供套件於入口讀其opt：getOptReader(例外為ropt.removed所列之鍵給了或讀取拋錯，見規則20；ropt.rejectUnknown為true而opt含未宣告之鍵、opt非一般物件，或rejectUnknown與其known為程式誤用，見規則22；ropt.nested為程式誤用，見規則27；皆於建立時同步拋錯)與其回傳之rd.read、rd.status、rd.bol、rd.int、rd.num、rd.warn永不拋錯；rd、rd.enum與rd.arr對「輸入之鍵」永不拋錯(無效取預設)，但呼叫端之程式誤用於呼叫當下同步拋錯(check非函數見規則4，list非非空陣列見規則15，spec見規則25；寬鬆之各讀取以rd.REQUIRED作def者見規則35，rd.bol、rd.int、rd.num亦同)；rd.strict、rd.strictInt、rd.strictNum、rd.strictEnum、rd.strictPath、rd.strictArr、rd.strictBol、rd.strictFun與rd.strictObj於「輸入之鍵」無效時拋錯(K3例外之鍵：安全相關、影響下單數量、決定資料口徑、寫入目標、刪除時機或可重現性)，rd.strictRaw只於讀不到時拋錯而不檢測種類(規則29)；rd.assertOpt於opt本身給了而非一般物件時拋錯(規則23)；rd.rest除omit為程式誤用者外不拋錯(規則24)，rd.pick除keys為程式誤用者外不拋錯(規則33)。
 *
 * 讀取器留存讀過之值(規則2)，故於每次呼叫之入口各建一個，不存於模組或實例而跨次計算共用：opt其後被改寫者，共用之讀取器仍給舊值，並使所讀之物件無法釋放。
 * 規則:
 * 1. opt本身(V4，使用者2026-11-30裁示丙)：undefined、null為未給(rd.opt為'absent')；須為一般物件(原型為Object.prototype或null，含他realm之原生Object原型；不讀Symbol.toStringTag，判定同isPlainObj)，此時rd.opt為'object'；給了而非一般物件(陣列、函數〔含已撤銷之函數Proxy，typeof即為function而不經陷阱〕、數字、字串、布林、類別實例、Map等)為'invalid'，判型即拋錯(已撤銷之Proxy、getPrototypeOf陷阱拋錯)為'unreadable'；'invalid'與'unreadable'時一般之鍵全部視為未給(取預設，不警告；opt.debug亦讀不到而為false)，rd.strict即拋'invalid opt: must be a readable object'
 * 2. 只讀一般物件之自有屬性(含不可列舉者；不讀繼承鍵；鍵須為字串，Symbol等非字串之鍵為程式誤用而視為未給)：每鍵只取一次描述子(Object.getOwnPropertyDescriptor；Proxy只觸發getOwnPropertyDescriptor陷阱，get與ownKeys陷阱不被諮詢)，資料屬性取其值，存取器以opt為this呼叫getter一次；結果快取，rd、rd.strict、rd.read、rd.status、rd.int共用同一份(同鍵不再重讀)；值為undefined或null為未給(rd.status為'absent'，rd.read照回其值)；取描述子或getter拋錯為讀取拋錯(rd.status為'unreadable')
 * 3. 讀取時點：opt.debug於本函數呼叫時讀(opt.funLog只於debug為true時才讀)；第3參數之keys(鍵名陣列，選配)之各鍵於本函數呼叫時依序預讀(快照於入口：其後opt被改寫不影響這些鍵)，順序為keys之各鍵、debug、funLog(已讀者不重讀)；未列於keys之鍵於首次存取時讀
 * 4. rd(key, def, check, desc, defDesc)寬鬆：未給取def；給了之值須通過check(回傳恰為true)才原樣回傳(檢測之值即使用之值，不轉換)；check拋錯、回傳非true(含回傳Promise，其rejection標記為已處理)，以及讀取拋錯，皆視為非預期而取def；check非函數(漏給或給錯，程式誤用)於呼叫當下同步拋Error('invalid check: must be a function')(第1081項④；不論opt為何種狀態、不論該鍵是否給了，先於其餘之判定；原為視為非預期而取def，屬破壞性變更，不留相容)；key非字串(Symbol等，程式誤用)視為未給
 * 5. rd.strict(key, def, check, desc)嚴格：check非函數同規則4拋Error('invalid check: must be a function')，先於以下各項；opt為'invalid'或'unreadable'時拋Error('invalid opt: must be a readable object')；key非字串拋Error('invalid opt.?: must be <desc>')；未給取def；讀取拋錯或未通過check(同規則4)拋Error('invalid opt.<key>: must be <desc>')；訊息只含程式常數(key、desc)，不含傳入之值(K9)，不警告
 * 6. rd.int(key, def, spec, desc)整數類執行參數：以iseint(v, spec)判定(數字或數字字串，spec為iseint之範圍設定)，有效者轉為數值後回傳(字串去頭尾空白後以Number取值，同iseint判定所用之值，-0為0)，未給、無效或讀取拋錯原樣回傳def(debug時警告同規則7，預設值描述於def為數字、布林、bigint、null、undefined時為String(def)，其餘種類不給defDesc而以', using the default'結尾)
 * 7. opt.debug須恰為true才輸出警告(非布林或'true'視為false)：rd、rd.int遇非預期之輸入(未通過check或讀取拋錯)另輸出一則警告，格式為'[tag] invalid opt.key: must be desc, using default defDesc'(defDesc須為非空字串才採用；未給或非非空字串時結尾為', using the default'，第1081項①，原為', using default the default')，只含程式常數(tag、key、desc、defDesc)，不含傳入之值(K9)；出口為opt.funLog(函數，以(msg, { fn, reason, key })呼叫，fn為tag，reason為'invalid'(未通過check)或'unreadable'(讀取拋錯)，其拋錯與回傳之rejection皆忽略)，未給則console.warn；同一tag、同一key每個行程只警告一次(去重表與wsemi內部之opt警告共用，上限256筆)
 * 8. 警告之訊息與去重不含輸入值，故不需經getDiag之遮罩
 * 9. rd與rd.strict對通過檢測之值原樣回傳(陣列、物件以參照回傳，不複製)：陣列型之鍵要使用「檢測當下之副本」者(檢測之後陣列被改寫、元素為存取器或經Proxy而每次讀取可能不同)用rd.arr或rd.strictArr(規則25)
 * 10. rd.strictInt(key, def, spec, desc)嚴格版之整數讀取(K3例外之整數鍵，如決定刪除時機、資料口徑或可重現性之整數)：判定同規則6(iseint(v, spec)，spec為iseint之範圍設定如{ use, min, max })，拋錯之條件與訊息同規則5(opt為'invalid'或'unreadable'拋'invalid opt: must be a readable object'；key非字串拋'invalid opt.?: must be <desc>'；讀取拋錯或未通過判定拋'invalid opt.<key>: must be <desc>'；訊息不含傳入之值，本讀取不警告〔spec帶debug而其界值無效時, iseint對spec之提示照常〕)；未給(undefined、null)原樣回傳def；有效者轉為數值後回傳(同規則6，-0為0)。rd.int之行為不變(無效一律取預設、不拋錯)
 * 11. rd.num(key, def, spec, desc)非整數數值類執行參數(對稱rd.int)：以isenum(v, spec)判定(有效數字，字串型數字亦可；spec為isenum之範圍設定，如{ use, min, max, gt, lt }，未給spec即任意有限數)，有效者以Number轉為數值後回傳(檢測之值即使用之值，-0為0)，未給、無效或讀取拋錯原樣回傳def(寬鬆，debug時警告同規則7，預設值描述規則同rd.int)
 * 12. rd.warn(key, desc, defDesc, lead)呼叫端之自訂警告(跨鍵或結構內容之檢查用；lead見規則26)：僅debug為true時輸出，出口與rd之警告相同(funLog或console.warn)，格式為'[tag] invalid opt.key: must be desc, using default defDesc'，未給defDesc(非非空字串)則結尾為', ignored'；funLog收到之資訊為{ fn: tag, reason: 'invalid', key }；同一tag、key、desc、defDesc每個行程只警告一次(與rd之警告共用去重表)；key、desc、defDesc為呼叫端之程式常數，不應含輸入值；永不拋錯、回傳undefined
 * 13. ropt.known(宣告過之鍵名字串陣列)有給且debug為true時，於本函數呼叫時對opt之其餘自有可列舉字串鍵逐一提示'[tag] invalid opt.<鍵>: unknown option, ignored'(鍵名非短識別字者為'[tag] invalid opt: unknown option, ignored')；debug與funLog視為宣告過；至多提示1024個未宣告鍵(known本身亦至多取1024個)；只列鍵名、不讀其值、不呼叫存取器；funLog收到之reason為'unknown'；未給known則不提示(轉傳整份opt之函數多出之鍵屬常態，V7)
 * 14. rd.strictNum(key, def, spec, desc)嚴格版之非整數數值讀取(K3例外之數值鍵，如影響下單數量或資料口徑之比例、門檻)：判定同規則11(isenum(v, spec))，拋錯之條件與訊息同規則5(opt為'invalid'或'unreadable'拋'invalid opt: must be a readable object'；key非字串拋'invalid opt.?: must be <desc>'；讀取拋錯或未通過判定拋'invalid opt.<key>: must be <desc>'；訊息不含傳入之值，本讀取不警告〔spec帶debug而其界值無效時, isenum對spec之提示照常〕)；未給(undefined、null)原樣回傳def(def為null時維持null)；有效者以Number轉為數值後回傳(-0為0)。rd.num之行為不變(無效一律取預設、不拋錯)
 * 15. 列舉類(rd.enum、rd.strictEnum，第1081項⑦)之共同規則：list須為非空陣列(Array.isArray為true且length大於0；元素預期為原始值，以===比對，故NaN不等於任何輸入，物件元素僅同一參照才相等)，否則於呼叫當下同步拋Error('invalid list: must be a non-empty array')，不論opt為何種狀態、不論該鍵是否給了，先於其餘之判定；已撤銷之Proxy等讀取拋錯者同；list於呼叫時複製一份快照，其後呼叫端改寫list不影響該次讀取。desc為非空字串才採用(淨化同規則7，至多200字元)，否則自動組為one of 'a', 'b'：元素依序以逗號加空格相接；字串元素加單引號(內容至多32字元，超過者截為32字元並加...，控制字元與零寬字元換成?，空字串為'')，number、bigint、boolean以String轉(超過32字元者同截為32字元並加...，bigint可為任意長)，null為null，undefined為undefined，其餘(symbol、物件、函數)為?；整串至多200字元，放不下時於最後一個放得下之元素後加', ...'結尾(至少呈現第1個元素)。def不要求在list內(可為null表未設)
 * 16. rd.enum(key, def, list, desc)寬鬆之列舉讀取：未給(undefined、null)取def；給了且等於list之某元素(===)原樣回傳；給了而不在list，以及讀取拋錯，取def並於debug時警告同規則7(desc同規則15；defDesc由def自動組：字串以規則15之元素寫法加單引號，數字、布林、bigint、null、undefined以String轉，其餘種類以', using the default'結尾)；opt為'invalid'或'unreadable'時一般之鍵視為未給而取def(同rd)；除list誤用(規則15)外永不拋錯
 * 17. rd.strictEnum(key, def, list, desc)嚴格版之列舉讀取(K3例外之鍵)：list誤用同規則15拋錯，先於其餘；其餘拋錯之條件與訊息同規則5(經rd.strict，不另寫一份)：opt為'invalid'或'unreadable'拋Error('invalid opt: must be a readable object')；key非字串拋Error('invalid opt.?: must be <desc>')；未給(undefined、null)原樣回傳def(不檢測，def不要求在list內)；給了而不在list或讀取拋錯拋Error('invalid opt.<key>: must be <desc>')，訊息不含傳入之值，不警告。例：invalid opt.mode: must be one of 'a', 'b'
 * 18. rd.strictPath(key, def, spec)嚴格版之路徑讀取(K3例外之路徑鍵：寫入目標、資料夾、檔案路徑，第1081項⑫)：spec為chkPath之opt(segment、nonBlank、file、winName、platform、wellFormed，意義同chkPath；非一般物件視為{}，不拋錯)；拋錯之條件經rd.strict(不另寫一份)：opt為'invalid'或'unreadable'拋Error('invalid opt: must be a readable object')；key非字串拋Error('invalid opt.?: must be a non-empty string')；未給(undefined、null)原樣回傳def(不檢查def)；給了則以chkPath(v, 'opt.<key>', spec)判定(名稱見規則19、32，key經淨化，至多64字元)：回''原樣回傳(不轉換、不trim；spec另給abs為true者見下)，否則拋Error(chkPath之說明字串)，如'invalid opt.fdData: must be a non-empty string'、'invalid opt.fdData: must not contain a NUL character'、'invalid opt.name: must be a single file or folder name (...)'、'invalid opt.fp: must be a file path'(V19，不含傳入之值)；讀取拋錯者拋chkPath(undefined, 'opt.<key>', spec)之說明字串(同'invalid opt.<key>: must be a non-empty string')；本讀取不警告(spec之debug與funLog為chkPath之設定，spec之鍵非預期時之警告其tag為'wsemi chkPath')。給了''(空字串)即拋錯，要把''視為未給者不適用本函數(另以rd.strict自訂check)；不提供寬鬆版rd.path。
 * spec.abs(布林，須恰為true，預設false)：供其後有等待、計時器、事件或子行程才用到該路徑者，於入口即定案。給了且有效者回傳path.resolve後之絕對路徑(呼叫rd.strictPath當下之工作目錄，執行平台之path；'.'、'..'與結尾之分隔字元依path.resolve處置，故posix之「連結/..」以字面消去)，檢測與訊息仍以原字串；未給者仍原樣回傳def(不轉換，def為相對路徑而須定案者由呼叫端自行path.resolve)；
 * path.resolve拋錯(posix之工作目錄已被刪除)者拋Error('invalid opt.<key>: must be an absolute path when the working folder can not be read')。與segment為true同給，或執行環境無path模組(瀏覽器)，為程式誤用：於呼叫當下拋Error('invalid spec.abs: must not be used with spec.segment')、Error('invalid spec.abs: must be used where the path module of Node.js is available')，不論該鍵有無給
 * 19. ropt.name(訊息中代表設定物件之名稱，預設'opt')：上列規則訊息中之'opt'一律改為name，含嚴格讀取之'invalid <name>.<key>: …'、'invalid <name>.?: …'、'invalid <name>: must be a readable object'，警告之'[tag] invalid <name>.<key>: …'與未宣告鍵之'<name>.<鍵>'／'<name>'，以及rd.strictPath；呼叫端之設定不是opt本身時用之(如設定檔之區段'cfg.claims'，訊息即'invalid cfg.claims.staleMs: …')。讀法同keys、known(一般物件之自有資料屬性，存取器不呼叫，讀取拋錯不拋)；非非空字串者用'opt'；控制字元與零寬字元換成?，至多200字元(可放入檔名等較長之名稱，超過者只取前200字元；rd.strictPath之訊息其鍵名至多60字元)；建立時讀一次。未給或給'opt'者訊息與警告之去重識別皆與原本相同；不同name之同tag、同鍵之警告各自成立(各警告一次)；funLog收到之資訊({ fn, reason, key })不因name改變。不提供逐次呼叫之改名：一個讀取器對應一個設定物件，多個區段各建一個讀取器(見範例)
 * 20. ropt.removed(已移除或改名之鍵，給了即拒，輸入參數之檢測機制V6)：{ <已移除之鍵>: '<改用之說明>' }(程式常數)；於建立讀取器時依removed宣告之順序(自有可列舉字串鍵之順序)逐鍵判定，該鍵給了(非undefined、null，false與0亦算給了)或讀取拋錯(存取器、已撤銷之Proxy之陷阱)即同步拋Error('invalid <name>.<key>: removed, use <說明>')，說明為空字串、非字串或未給者為'invalid <name>.<key>: removed'；多個鍵同時給了拋第一個；該鍵未給不拋；opt非一般物件或不可讀(rd.opt為'invalid'、'unreadable')時各鍵視為未給，不因removed拋錯；每鍵只取一次描述子、只讀自有屬性(同規則2，與keys共用快取，故同一鍵於keys與removed並列亦只讀一次)，讀取時點於debug與funLog之後、任何警告(含規則13之未宣告鍵提示)之前，故opt.debug為true時亦先拋錯；已移除之鍵於known並用時不列為未宣告之鍵(值為undefined、null者亦然)。removed須為一般物件之自有資料屬性且其值為一般物件，其說明須為該鍵之自有資料屬性，非字串者視為空字串；removed本身非一般物件、不可讀者視為未給，各鍵至多取1024個，皆不拋錯(比照keys、known、name之讀法)。訊息只含程式常數(鍵名、說明，不含傳入之值)，控制字元與零寬字元換成?，鍵名至多64字元，說明至多200字元；本規則屬拒絕而非取預設(已移除之鍵給了不改用預設，因其值已不被讀取，靜默忽略會使使用端誤以為仍生效)，不讀取「決定刪除、接管或寫入範圍」之鍵；未給removed時行為與本規則新增前逐位相同
 * 21. ropt.prefix(拋錯訊息之前綴，常為函數名)：凡因輸入而拋之訊息一律改為'<prefix>: <原訊息>'，含rd.strict與其衍生之strictInt、strictNum、strictEnum、strictPath，以及removed(規則20)、rejectUnknown(規則22)、assertOpt(規則23)與rest所帶存取器(規則24)之訊息，如'killPort: invalid opt.port: must be an integer from 1 to 65535'；程式誤用之訊息(invalid check、invalid list、invalid rejectUnknown、invalid known、invalid omit)與警告(已有[tag])不加。讀法同ropt.name(一般物件之自有資料屬性；非字串、空字串、存取器、讀取拋錯視為未給；控制字元與零寬字元換成?，至多64字元；建立時讀一次)；未給時訊息與本規則新增前逐位相同
 * 22. ropt.rejectUnknown(拒收未宣告之鍵，預設false)：為true時於建立讀取器時檢查opt之自有可列舉字串鍵，有不在宣告清單者即同步拋Error('invalid <name>: must only have keys a, b')(所列為known之鍵名，以逗號加空格相接，經淨化；合計逾1000字元者只列放得下之完整鍵名，其後註明尚餘幾個，如'a, b and 3 more')；第一個未宣告之鍵為32字元以內之識別字(判定同規則13之警告)者，於訊息末尾指出，如'invalid opt: must only have keys a, b (unknown key: zz)'，否則不指出。宣告清單為known加debug、funLog與removed之鍵(同規則13)。只列鍵名、不讀值、不呼叫存取器，故值為undefined之未宣告鍵亦拒(拼錯之鍵不因值未給而放行)；不可列舉鍵、Symbol鍵與繼承鍵不檢查；鍵之列舉拋錯者同樣拋此訊息；opt未給(undefined、null)通過；opt為'invalid'或'unreadable'拋Error('invalid <name>: must be a readable object')。時點為removed檢查之後、任何警告之前。程式誤用者於建立當下同步拋錯，先於以上各項且不論opt為何：ropt有rejectUnknown此自有鍵而讀不出布林(非布林、以存取器給出、ropt本身非一般物件；值為undefined、null視為未給)拋Error('invalid rejectUnknown: must be a boolean')；為true而known非陣列、讀取拋錯或無任何非空字串拋Error('invalid known: must be an array with at least one non-empty string when rejectUnknown is true')；此時known不套用規則13之1024個上限
 * 23. rd.assertOpt()要求opt本身可用：opt為'absent'或'object'回傳rd(同一參照，可於建立時串接：getOptReader(tag, opt).assertOpt())，為'invalid'或'unreadable'拋Error('invalid <name>: must be a readable object')(與rd.strict遇此opt之訊息同一份)；不讀任何鍵。供只以寬鬆讀取或rd.read讀鍵、而opt本身給錯仍須拒絕之函數使用；只讀一般鍵之函數不需呼叫(規則1，視為未給)
 * 24. rd.rest(omit)取得轉交下層之設定物件：回傳新建之一般物件，含opt之自有可列舉字串鍵(列舉於呼叫當下)去掉omit(鍵名字串陣列)所列者，鍵數不設上限；值取自與其他讀取共用之快照(每鍵只讀原opt一次)，為原參照而不複製；值為undefined、null者照帶；debug與funLog照帶(不要者列入omit)；不可列舉鍵、Symbol鍵與繼承鍵不帶；鍵名'__proto__'以自有屬性寫入，不改原型。讀取拋錯之鍵不略過，帶為會拋錯之自有可列舉存取器(拋Error('invalid <name>.<key>: must be a readable value')，不含原錯誤之文字)，使轉交後之結果與直接傳入opt相同：下層以本函數讀取者，一般之鍵取預設，嚴格之鍵照拒；故含此類鍵時，直接展開({ ...rd.rest() })、Object.assign或序列化會拋此錯，要略過或改寫之鍵須列入omit。opt非一般物件、未給、不可讀，或鍵之列舉拋錯者回{}：其中opt給了而非一般物件、不可讀或列舉拋錯者與直接傳入opt不同，下層之嚴格鍵會得預設而非拒絕，故下層有嚴格鍵(寫入目標、刪除時機等)者先呼叫rd.assertOpt()(規則23)拒絕非一般物件與不可讀者；只有鍵之列舉拋錯(ownKeys或getOwnPropertyDescriptor陷阱拋錯之Proxy)而其餘可讀者assertOpt不拒，仍得{}；omit為undefined、null不去除任何鍵，其非字串之元素略過，給了而非陣列(含已撤銷之Proxy)為程式誤用，於呼叫當下同步拋Error('invalid omit: must be an array')
 * 25. 陣列類(rd.arr、rd.strictArr)：rd.arr(key, def, spec, desc, defDesc)寬鬆，未給取def，無效(含任一元素不合)整個取def並於debug時警告；rd.strictArr(key, def, spec, desc)嚴格，未給取def，其餘拋錯之條件同規則5。有效者回傳檢測當下所取之副本(新陣列；依索引逐一讀取並檢測，每個元素只讀一次，故檢測之值即使用之值，其後呼叫端改寫原陣列不影響；遇第一個不合者即停)，元素本身不複製；def原樣回傳、不檢測。須為真陣列(Array.isArray為true，他領域之陣列亦收)且長度可信，類陣列、Set、偽造標籤者、已撤銷之Proxy、元素讀取拋錯者皆不合；稀疏之格為undefined(只取自有之索引，不取原型上之同名索引)。spec(程式常數，未給為不逐元素檢測、個數不限)：check為逐元素之檢測函數(v)=>布林值(恰為true才通過，拋錯與回傳Promise同規則4)，desc為元素之種類描述，min為最少個數(預設0)，min只看個數而不看元素內容，['']、[null]、[{}]皆算1個，與isearr視其為無效不同，由isearr改用者另以check排除空元素(見範例)；max為最多個數(預設不限；個數超過即不合，此時不讀取任何元素，供限制外來輸入之讀取量)，take為只讀取並回傳前幾個元素(預設全部；其後之元素不讀取、不檢測、不收入副本，min與max仍以整個陣列之長度計)，只用到固定個數者給之，未給者讀取之時間與記憶體與長度成正比(稀疏陣列亦同)。訊息：元素不合者指到第一個不合者之序號'invalid <name>.<key>[<序號>]: must be <spec.desc>'(desc與spec.desc皆未給者為'a valid value'；只給desc者不帶序號，以desc描述)，其餘(非陣列、個數不足或超過、元素讀取拋錯)為'invalid <name>.<key>: must be <desc>'，desc未給者自動組為'an array'，有min、max者為'an array with at least <min> elements and at most <max> elements'(只列有給者)；皆不含傳入之值；警告之去重與funLog之key不含序號，defDesc未給者之處置同規則6。spec為程式誤用者於呼叫當下同步拋錯，不論opt為何種狀態、不論該鍵是否給了：spec給了而非一般物件拋Error('invalid spec: must be a readable object')，check給了而非函數拋Error('invalid check: must be a function')，min、max、take非非負整數拋Error('invalid min: must be a non-negative integer')(名稱各為min、max、take)
 * 26. rd.warn之lead(訊息開頭之字，預設'invalid')：用於不是「給錯」之提示，如沒有給而建議給者以'missing'得'[tag] missing opt.key: must be desc, ignored'；非空字串才採用，淨化同規則7、至多32字元；為'invalid'以外者另計去重，funLog收到之reason為該字；未給者訊息、去重與reason皆同規則12
 * 27. ropt.nested(本設定物件為巢狀者，預設false)：為true時不讀opt之debug、funLog(rd.debug為false、rd.funLog為null，本讀取器不警告)，二鍵視為一般之鍵：rejectUnknown為true時須列於known，否則同未宣告之鍵一併拒收。用於opt之某鍵其值亦為設定物件者(提示之開關只在最外層，寫在內層者不會生效，應拒收而不靜默忽略)。ropt有此自有鍵而讀不出布林者為程式誤用，拋Error('invalid nested: must be a boolean')，條件同規則22之rejectUnknown
 * 28. ropt.warned(告知之去重範圍，呼叫端所給之Set)：本讀取器之全部警告(規則7、12、13、26)以該Set去重，不與整個行程共用之去重表互通，使同一頁之多個元件實例各告知一次(各實例各持一個Set，每次讀取都傳同一個)；該Set由本函數寫入識別字串，其他用途勿共用，已有256個元素者不再警告；須為一般物件之自有資料屬性且為真Set，其餘視為未給(以整個行程計)，不拋錯；getOptReader.resetWarned()不清除之
 * 29. rd.strictRaw(key)嚴格取原值：不檢測而原樣回傳快照之值(未給者為undefined，自有之null照回null，同rd.read)；讀取拋錯者拋Error('invalid <name>.<key>: must be a readable value')，opt為'invalid'或'unreadable'、key非字串者之拋錯同規則5；訊息不含原錯誤之文字，不警告。與rd.read之差異只在讀不到時：rd.read回undefined，與未給分不出來(須另以rd.status分辨)。供決定範圍、寫入目標或篩選條件而種類由呼叫端自行檢測之鍵使用，免得讀不到之條件被當成沒有給而放寬範圍
 * 30. rd.strictBol(key, def)、rd.strictFun(key, def)、rd.strictObj(key, def)嚴格讀取布林、函數、一般物件：等同rd.strict加上該種類之判定與描述，拋錯之條件與訊息同規則5，描述依序為'a boolean'、'a function'、'a readable object'；布林只收true與false(不收'true'等字串)，函數為typeof為'function'者，一般物件之判定同規則1之opt(陣列、函數、類別實例、Map等不收)；有效者原樣回傳(物件為原參照)，未給原樣回傳def(不檢測)
 * 31. rd.enum與rd.strictEnum之說明文字只於須輸出警告或拋錯時才組成：逐筆資料皆讀一次之處可直接使用，仍以固定之list常數傳入(每次呼叫複製一份，規則15)
 * 32. ropt.names(各鍵於訊息中之完整名稱，預設無)：{ <鍵>: '<完整名稱>' }(程式常數)；所列之鍵其訊息中之'<name>.<key>'整個改為該名稱，不加鍵名，含各種嚴格讀取、警告、removed與rest、pick所帶存取器之訊息。用於沒有所屬物件之單一值(命令列引數、陣列之元素、函數之參數)：把該值包成{ v }即可用全部之嚴格讀取，如getOptReader(tag, { v: argv[2] }, { names: { v: '--port' } }).strictInt('v', 8080, { use: 'port' }, 'a port number')，無效即拋'invalid --port: must be a port number'；值為undefined、null者仍為未給而取def，不可為空者另以rd.status('v')判定。讀法與個數上限同removed；非非空字串者視為未給；控制字元與零寬字元換成?，至多200字元；不同名稱之同tag、同鍵之警告各自成立，funLog收到之key仍為鍵名
 * 33. rd.pick(keys)依鍵表取快照：回傳新建之一般物件，含opt之自有屬性中列於keys(鍵名字串陣列)者，不論可否列舉，次序同keys；值取自與其他讀取共用之快照(每鍵只讀原opt一次)，為原參照而不複製，於新物件皆為可列舉；opt沒有之鍵不帶，值為undefined、null者照帶，debug與funLog亦須列入keys才帶；讀取拋錯之鍵帶為會拋錯之自有可列舉存取器(同規則24)。與rd.rest之差異：rest以列舉取鍵，不可列舉之鍵與「鍵之列舉即拋錯」之opt取不到；要把整份設定交給一個以上之函數、或於await之後才用到者，以pick列出全部之鍵。opt非一般物件、未給、不可讀者回{}，須拒絕給錯者先呼叫rd.assertOpt()；keys之非字串元素略過，非陣列(含未給、已撤銷之Proxy)為程式誤用，於呼叫當下同步拋Error('invalid keys: must be an array')
 * 34. rd.bol(key, def)寬鬆之布林讀取(rd.strictBol之寬鬆版)：等同rd(key, def, isbol, 'a boolean', String(def))；布林只收true與false(不收'true'等字串)，有效者原樣回傳；未給(undefined、null)取def而不警告；給了而非布林，以及讀取拋錯，取def並於debug時警告(規則7，結尾為', using default <String(def)>'，即實際採用之值)；opt為'invalid'或'unreadable'時一般之鍵視為未給而取def(同rd)
 * 35. rd.REQUIRED(必須之鍵)：作為嚴格讀取(rd.strict、rd.strictInt、rd.strictNum、rd.strictEnum、rd.strictPath、rd.strictArr、rd.strictBol、rd.strictFun、rd.strictObj)之def時，未給(鍵不存在、值為undefined或null、opt未給)即拋錯，訊息與給了無效值者同一句('invalid <name>.<key>: must be <desc>'，陣列類不帶序號)，含ropt.name、ropt.names與ropt.prefix；給了有效值、給了無效值、讀取拋錯、opt非一般物件者同其他def。免於未給時取得null再自行拋同一訊息。寬鬆讀取(rd、rd.bol、rd.int、rd.num、rd.enum、rd.arr)以之作def為程式誤用(無效時會把標記當成值交回)，於呼叫當下拋Error('invalid def: must not be rd.REQUIRED except with rd.strict, rd.strictInt and the other strict readers')，不論opt為何種狀態、不論該鍵是否給了。為Symbol，各讀取器為同一個值，只供作def，不是某個鍵之值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getOptReader.test.mjs Github}
 * @memberOf wsemi
 * @param {String} tag 輸入警告訊息之前綴字串(常為'套件名 函數名')，非空字串才採用且至多取前64字元，否則用'opt'
 * @param {Object} [opt] 輸入呼叫端之設定物件，須為一般物件，讀其自有屬性debug與funLog，未給或非一般物件時各鍵視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @param {Object} [ropt={}] 輸入讀取設定物件(程式常數)，預設{}
 * @param {Array} [ropt.keys=[]] 輸入於本函數呼叫時依序預讀之鍵名字串陣列(至多1024個，非字串之元素略過)，預設[]
 * @param {Array} [ropt.known=null] 輸入宣告過之鍵名字串陣列，有給且debug為true時對opt之其餘鍵提示(規則13)，預設null代表不提示
 * @param {String} [ropt.name='opt'] 輸入訊息中代表設定物件之名稱字串，非非空字串者用'opt'，至多200字元(規則19)，預設'opt'
 * @param {Object} [ropt.names=null] 輸入各鍵於訊息中之完整名稱物件{ <鍵>: '<完整名稱>' }(程式常數)，用於沒有所屬物件之單一值(規則32)，預設null代表皆用'<name>.<key>'
 * @param {Object} [ropt.removed=null] 輸入已移除或改名之鍵物件{ <已移除之鍵>: '<改用之說明>' }(程式常數)，該鍵給了(非undefined、null)或讀取拋錯即於建立讀取器時同步拋錯'invalid <name>.<key>: removed, use <說明>'(規則20)，預設null代表無
 * @param {String} [ropt.prefix=''] 輸入因輸入而拋之訊息之前綴字串(常為函數名)，訊息為'<prefix>: <原訊息>'，非非空字串者視為未給，至多64字元(規則21)，預設''代表不加
 * @param {Boolean} [ropt.rejectUnknown=false] 輸入是否於opt含known以外之鍵時於建立讀取器時同步拋錯布林值，為true時須另給known，給了而讀不出布林者拋錯(規則22)，預設false
 * @param {Boolean} [ropt.nested=false] 輸入opt是否為巢狀之設定物件布林值，為true時不讀其debug與funLog，rejectUnknown時二鍵亦拒收(規則27)，預設false
 * @param {Set} [ropt.warned=undefined] 輸入告知之去重表Set，給了則警告於該Set內各告知一次(規則28)，預設undefined代表整個行程各告知一次
 * @returns {Function} 回傳讀取函數rd(key, def, check, desc, defDesc)：key為鍵名字串，def為未給或非預期時回傳之預設值，check為檢測函數(v)=>布林值(回傳須恰為true才算有效；非函數於呼叫當下拋錯，規則4)，desc為種類描述字串(如'a boolean')，defDesc為預設值描述字串(如'false')；rd帶有屬性rd.strict(key, def, check, desc)(嚴格讀取，規則5)、rd.int(key, def, spec, desc)(整數類，規則6)、rd.strictInt(key, def, spec, desc)(嚴格版之整數讀取，規則10)、rd.num(key, def, spec, desc)(非整數數值類，規則11)、rd.strictNum(key, def, spec, desc)(嚴格版之非整數數值讀取，規則14)、rd.enum(key, def, list, desc)(列舉類，規則15、16)、rd.strictEnum(key, def, list, desc)(嚴格版之列舉讀取，規則15、17)、rd.strictPath(key, def, spec)(嚴格版之路徑讀取，規則18)、rd.arr(key, def, spec, desc, defDesc)(陣列類，規則25)、rd.strictArr(key, def, spec, desc)(嚴格版之陣列讀取，規則25)、rd.strictBol(key, def)、rd.strictFun(key, def)、rd.strictObj(key, def)(嚴格讀取布林、函數、一般物件，規則30)、rd.warn(key, desc, defDesc, lead)(自訂警告，規則12、26)、rd.assertOpt()(opt本身給了而非一般物件即拋錯，否則回傳rd，規則23)、rd.rest(omit)(取得轉交下層之設定物件，規則24)、rd.pick(keys)(依鍵表取快照，規則33)、rd.status(key)(回傳'absent'、'given'或'unreadable'，opt非一般物件時一律'absent')、rd.read(key)(快照之原值，不檢測不警告，讀取拋錯為undefined，供轉傳之鍵使用)、rd.strictRaw(key)(快照之原值，不檢測，讀不到即拋錯，規則29)、rd.REQUIRED(作為嚴格讀取之def，未給即拋錯，規則35)、rd.opt(opt本身之狀態字串'absent'、'object'、'invalid'或'unreadable')、rd.debug(布林值)與rd.funLog(函數或null，僅debug為true時才有值，供轉傳給下層函數之呼叫端沿用而不再讀opt)；另有getOptReader.resetWarned()重設已警告之紀錄，僅供測試使用
 * @example
 *
 * let isbol = (v) => typeof v === 'boolean'
 * let isstr = (v) => typeof v === 'string'
 *
 * let rd = getOptReader('w-demo run', { useCache: 'yes', name: 'abc', debug: true })
 * console.log(rd('useCache', false, isbol, 'a boolean', 'false'))
 * // => false (console.warn: [w-demo run] invalid opt.useCache: must be a boolean, using default false)
 * console.log(rd('name', '', isstr, 'a string', "''"))
 * // => abc
 * console.log(rd('none', 5, isbol, 'a boolean', '5'))
 * // => 5
 * console.log(rd.read('name'), rd.status('name'), rd.status('none'), rd.opt, rd.debug)
 * // => abc given absent object true
 *
 * //非整數數值類執行參數: 字串型數字轉為數值, 超出範圍取預設
 * let rdf = getOptReader('w-demo run', { ratio: '0.25', max: 120 })
 * console.log(rdf.num('ratio', 0.5, { use: 'ratio' }, 'a number from 0 to 1'), rdf.num('max', 90, { gt: 0, max: 100 }, 'a number greater than 0 and at most 100'))
 * // => 0.25 90
 *
 * //自訂警告與未宣告鍵之提示(debug為true時, 同一出口、每行程一次)
 * let msgs = []
 * let rdw = getOptReader('w-demo run', { notes: {}, nmae: 'x', debug: true, funLog: (msg) => msgs.push(msg) }, { known: ['notes', 'name'] })
 * rdw.warn('notes', 'a non-empty object', 'built-in notes')
 * rdw.warn('notes', 'a non-empty object', 'built-in notes')
 * console.log(msgs)
 * // => [
 * //   '[w-demo run] invalid opt.nmae: unknown option, ignored',
 * //   '[w-demo run] invalid opt.notes: must be a non-empty object, using default built-in notes'
 * // ]
 *
 * //整數類執行參數: 數字字串轉為數值, 無效取預設
 * let rdi = getOptReader('w-demo run', { limit: '20', gap: -1 })
 * console.log(rdi.int('limit', 100, { min: 1, max: 1000 }, 'an integer from 1 to 1000'), rdi.int('gap', 0, { min: 0 }, 'a non-negative integer'))
 * // => 20 0
 *
 * //嚴格讀取(K3例外之鍵): 未給取預設, 給了而無效即拋錯
 * let rds = getOptReader('w-demo run', { fdData: '' })
 * try {
 *     rds.strict('fdData', './data', (v) => typeof v === 'string' && v !== '', 'a non-empty string')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.fdData: must be a non-empty string
 *
 * //嚴格版之整數讀取(K3例外之整數鍵): 有效者轉為數值, 未給取預設, 給了而無效即拋錯
 * let rdn = getOptReader('w-demo run', { keep: '30', seed: 1.5 })
 * console.log(rdn.strictInt('keep', 0, { min: 0 }, 'a non-negative integer'), rdn.strictInt('gap', 5, { min: 0 }, 'a non-negative integer'))
 * // => 30 5
 * try {
 *     rdn.strictInt('seed', null, {}, 'a safe integer')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.seed: must be a safe integer
 *
 * //嚴格版之非整數數值讀取(K3例外之數值鍵): 數字字串轉為數值, 未給原樣回傳預設(含null), 給了而無效即拋錯
 * let rdm = getOptReader('w-demo run', { ratio: '0.25', fee: -1 })
 * console.log(rdm.strictNum('ratio', 0.5, { use: 'ratio' }, 'a number from 0 to 1'), rdm.strictNum('gap', null, { min: 0 }, 'a non-negative number'))
 * // => 0.25 null
 * try {
 *     rdm.strictNum('fee', 0, { min: 0 }, 'a non-negative number')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.fee: must be a non-negative number
 *
 * //列舉類(第1081項⑦): 寬鬆版無效取預設(debug時警告, desc省略時自動組), 嚴格版無效即拋錯(不含傳入之值)
 * let rde = getOptReader('w-demo run', { mode: 'x', unit: 'hr', level: 'z', debug: true, funLog: (msg) => console.log(msg) })
 * console.log(rde.enum('mode', 'day', ['day', 'hr']), rde.enum('unit', 'day', ['day', 'hr']), rde.enum('none', null, ['day', 'hr']))
 * // => (funLog) [w-demo run] invalid opt.mode: must be one of 'day', 'hr', using default 'day'
 * // => day hr null
 * try {
 *     rde.strictEnum('level', 'low', ['low', 'high'])
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.level: must be one of 'low', 'high'
 *
 * //路徑類(第1081項⑫): 給了即以chkPath判定, 無效拋chkPath之說明字串(不含傳入之值), 未給原樣回傳預設; ''為無效
 * let rdq = getOptReader('w-demo run', { fdData: '', name: 'a/b' })
 * console.log(rdq.strictPath('fdOut', './out'))
 * // => ./out
 * try {
 *     rdq.strictPath('fdData', './data')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.fdData: must be a non-empty string
 * try {
 *     rdq.strictPath('name', 'x.json', { segment: true })
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.name: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)
 *
 * //opt非一般物件(陣列、函數、類別實例)或不可讀(已撤銷之Proxy): 一般之鍵視為未給, 嚴格讀取拋錯
 * let p = Proxy.revocable({}, {})
 * p.revoke()
 * let rdp = getOptReader('w-demo run', p.proxy)
 * console.log(rdp('useCache', false, isbol, 'a boolean', 'false'), rdp.opt)
 * // => false unreadable
 * try {
 *     rdp.strict('fdData', './data', (v) => typeof v === 'string' && v !== '', 'a non-empty string')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt: must be a readable object
 *
 * //呼叫端之設定不是opt本身時以ropt.name指定訊息中之名稱(規則19), 多個區段各建一個讀取器
 * let isobj = (v) => typeof v === 'object' && !Array.isArray(v)
 * let rdc = getOptReader('w-demo run', { claims: { staleMs: 'x' } }, { name: 'cfg' })
 * let claims = rdc.strict('claims', {}, isobj, 'a readable object')
 * let rdcl = getOptReader('w-demo run', claims, { name: 'cfg.claims' })
 * try {
 *     rdcl.strictInt('staleMs', 1000, { min: 0 }, 'a non-negative integer')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid cfg.claims.staleMs: must be a non-negative integer
 *
 * //已移除或改名之鍵(規則20): 給了即於建立讀取器時同步拋錯, 訊息指出改用之說明; 未給(含undefined、null)不拋
 * try {
 *     getOptReader('w-demo run', { fdTools: './bin' }, { removed: { fdTools: 'env W_BIN_CACHE', old: 'opt.next' } })
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.fdTools: removed, use env W_BIN_CACHE
 * console.log(typeof getOptReader('w-demo run', { next: 1 }, { removed: { fdTools: 'env W_BIN_CACHE', old: 'opt.next' } }))
 * // => function
 *
 * //拋錯訊息加前綴(規則21)與拒收未宣告之鍵(規則22)
 * try {
 *     getOptReader('w-demo run', { prot: 8080 }, { prefix: 'killPort', known: ['port', 'signal'], rejectUnknown: true })
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => killPort: invalid opt: must only have keys port, signal (unknown key: prot)
 *
 * //opt本身給錯即拒(規則23), 未給者照常回傳讀取器
 * try {
 *     getOptReader('w-demo run', ['a']).assertOpt()
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt: must be a readable object
 * console.log(getOptReader('w-demo run', undefined).assertOpt().opt)
 * // => absent
 *
 * //去掉自己之鍵後轉交下層(規則24)
 * let rdt = getOptReader('w-demo run', { fdOut: './out', timeout: 5000, headers: { a: 1 } })
 * console.log(rdt.strictPath('fdOut', './d'), rdt.rest(['fdOut']))
 * // => ./out { timeout: 5000, headers: { a: 1 } }
 *
 * //陣列類(規則25): 回傳檢測當下之副本; 寬鬆版任一元素不合即整個取預設, 嚴格版拋錯並指到序號
 * let spName = { check: (v) => typeof v === 'string' && v !== '', desc: 'a non-empty string' }
 * let src = ['a', 'b']
 * let rda = getOptReader('w-demo run', { names: src, tags: ['x', ''], ids: [] })
 * let names = rda.arr('names', [], spName, 'an array of non-empty strings', '[]')
 * src.push('')
 * console.log(names, rda.arr('tags', ['t'], spName, 'an array of non-empty strings', "['t']"), rda.strictArr('none', [], spName, 'an array of non-empty strings'))
 * // => [ 'a', 'b' ] [ 't' ] []
 * try {
 *     rda.strictArr('tags', [], spName, 'an array of non-empty strings')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.tags[1]: must be a non-empty string
 * try {
 *     rda.strictArr('ids', [], { min: 1 }, 'a non-empty array')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.ids: must be a non-empty array
 *
 * //由isearr改用者(規則25): min只看個數, 空元素須以check排除
 * let rde = getOptReader('w-demo run', { fonts: [''] })
 * console.log(rde.arr('fonts', ['Arial'], { min: 1 }), rde.arr('fonts', ['Arial'], { min: 1, check: (v) => typeof v === 'string' && v !== '' }))
 * // => [ '' ] [ 'Arial' ]
 *
 * //沒有給而建議給之提示(規則26), 去重範圍由呼叫端給(規則28): 兩個實例各告知一次
 * let tips = []
 * for (let warned of [new Set(), new Set()]) {
 *     for (let i = 0; i < 2; i++) {
 *         let rdk = getOptReader('w-demo run', { debug: true, funLog: (msg) => tips.push(msg) }, { warned })
 *         if (rdk.status('keyItem') === 'absent') {
 *             rdk.warn('keyItem', 'a unique key of each item', 'the item index', 'missing')
 *         }
 *     }
 * }
 * console.log(tips)
 * // => [
 * //   '[w-demo run] missing opt.keyItem: must be a unique key of each item, using default the item index',
 * //   '[w-demo run] missing opt.keyItem: must be a unique key of each item, using default the item index'
 * // ]
 *
 * //巢狀之設定物件(規則27): 內層之debug、funLog不生效, 故拒收
 * try {
 *     getOptReader('w-demo run', { max: 3, debug: true }, { name: 'opt.retry', known: ['max'], rejectUnknown: true, nested: true })
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid opt.retry: must only have keys max (unknown key: debug)
 *
 * //嚴格讀取布林、函數、一般物件(規則30), 與陣列之個數上限(規則25)
 * let rdy = getOptReader('w-demo run', { force: 'true', filter: { id: 1 }, ids: [1, 2, 3] })
 * console.log(rdy.strictObj('filter', null), rdy.strictFun('onDone', null))
 * // => { id: 1 } null
 * for (let f of [() => rdy.strictBol('force', false), () => rdy.strictArr('ids', [], { max: 2 })]) {
 *     try {
 *         f()
 *     }
 *     catch (err) {
 *         console.log(err.message)
 *     }
 * }
 * // => invalid opt.force: must be a boolean
 * // => invalid opt.ids: must be an array with at most 2 elements
 *
 * //沒有所屬物件之單一值(規則32): 訊息之名稱為所給之完整名稱
 * try {
 *     getOptReader('w-demo cli', { v: '80a' }, { names: { v: '--port' } }).strictInt('v', 8080, { use: 'port' }, 'an integer from 1 to 65535')
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid --port: must be an integer from 1 to 65535
 *
 * //依鍵表取快照(規則33): 不可列舉之鍵亦取得, 沒有之鍵不帶
 * let hid = Object.defineProperty({ a: 1 }, 'b', { value: 2 })
 * let rdk2 = getOptReader('w-demo run', hid)
 * console.log(rdk2.rest(), rdk2.pick(['a', 'b', 'c']))
 * // => { a: 1 } { a: 1, b: 2 }
 *
 * //必須之鍵(規則35): 沒有給與給了無效值者拋同一訊息
 * for (let o of [{}, { url: '', num: 0 }]) {
 *     let rdq = getOptReader('w-demo run', o)
 *     for (let f of [() => rdq.strict('url', rdq.REQUIRED, (v) => typeof v === 'string' && v !== '', 'a non-empty string'), () => rdq.strictInt('num', rdq.REQUIRED, { min: 1 }, 'a positive integer')]) {
 *         try {
 *             f()
 *         }
 *         catch (err) {
 *             console.log(err.message)
 *         }
 *     }
 * }
 * // => invalid opt.url: must be a non-empty string
 * // => invalid opt.num: must be a positive integer
 * // => invalid opt.url: must be a non-empty string
 * // => invalid opt.num: must be a positive integer
 *
 */
function getOptReader(tag, opt, ropt) {
    return getOptReaderBase(tag, opt, ropt, addStrictPath)
}


//resetWarned, 重設已警告之紀錄(供測試; 與wsemi內部之opt警告共用去重表)
getOptReader.resetWarned = getOptReaderBase.resetWarned


export default getOptReader
