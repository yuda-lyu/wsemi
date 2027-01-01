import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { spawn } from 'child_process'
import fsEnsureBinsCore from './fsEnsureBinsCore.mjs'
import ensureBinsOpt from './_ensureBinsOpt.mjs'


/**
 * 後端nodejs依清單取得外部執行檔(快取、鏡像、GitHub)並以清單之SHA-256與大小校驗, 回傳各檔之絕對路徑
 *
 * 規格: 外部執行檔之存放下載校驗與離線(制式規格, opensrcOper之dspec), 本函數為其§6之共用實作(規則帳本R-BIN-ENSURE-01)。含外部執行檔之套件只做三件事: ①提供清單(bin/manifest.json, 由toolg/genBinManifest.mjs以fsGetBinManifestEntry依實檔產生); ②呼叫本函數取得路徑後啟動; ③匯出ensureBins()(轉呼叫本函數)。不得另寫下載、快取、鏡像、校驗。首次使用時才下載(不在postinstall下載)。
 *
 * 清單manifest(schema 1)為物件或JSON檔路徑(相對路徑以opt.pkgRoot為基準): { schema: 1, pkg, mode: 'pinned'|'floating', repo: '<owner>/<repo>', commit(40碼小寫十六進位, 釘選模式有path之檔時必填), manifestPath(主幹模式之清單於repo內之路徑, 預設'bin/manifest.json'), files: [...], note, version }。files之每項: name(檔名, 英數與._+-, 不分大小寫不得重複), 來源為path(repo內之相對路徑, 自有檔, 網址為https://raw.githubusercontent.com/<repo>/<commit或master>/<path>)、url(廠商檔: 須為GitHub版本標籤之資產網址https://github.com/<owner>/<repo>/releases/download/<tag>/<檔>, 或GitHub原始檔網址且ref為40碼小寫提交[https://raw.githubusercontent.com/<owner>/<repo>/<commit>/<path>或https://github.com/<owner>/<repo>/raw/<commit>/<path>]; 須https, 不得帶帳密、查詢字串、片段、埠號, releases/latest、分支、標籤之原始檔網址與其他主機皆拒收, 規格M2、F15; parts、檔案組之url同)或parts(分割壓縮檔, 每項{ path或url, sha256, size, name(選填, 預設為path或url之最後一段) }, 須另給assembled: { type: 'zip'或'tgz', sha256, size }為組合後之校驗值, type須同extract.type), sha256(64碼十六進位)與size(位元組數)為該來源檔之校驗值(parts者不給), extract: { type: 'zip'或'tgz'(壓縮檔之類型: zip, 或tgz即tar加gzip如官方預建檔之*.tar.gz), member(壓縮檔內之相對路徑, 可含資料夾如build/Release/canvas.node), sha256, size }為解出之檔之校驗值, note(選填)。不認得之欄位、型別不符、名稱或路徑不合白名單皆為E_MANIFEST。檔案組(規格M6; 頂層bundles, 有bundles時files可省略): [{ name(組名), dir(選填, 組內repo檔所在之repo資料夾), files: [{ path(組內相對路徑), url(選填, 廠商網址; 未給者為repo檔<dir>/<path>), sha256, size }], archives: [{ path、url或parts＋assembled(壓縮檔之來源, 同files之壓縮檔), sha256, size, extract: { type: 'zip'或'tgz', files: [{ path(壓縮檔內之路徑, 即組內路徑, 可含資料夾; 同一壓縮檔可列多個成員, 一次取自同一壓縮檔), sha256, size }] }, note }], note }], files與archives至少一個非空; 組內路徑不分大小寫不得重複, 一檔之路徑不得為另一檔之上層資料夾。files之name與檔案組之name共用結果物件之鍵, 不分大小寫不得重複, 且不得為leftovers、manifest、entries、bundles(不分大小寫, 結果物件之不可列舉屬性名)。
 *
 * 取得順序: ①快取: 位置為<快取>/<sha256>/<name>(內容定址, sha256為最終檔之值, 壓縮檔者為extract之值), 快取資料夾為opt.cacheDir, 否則環境變數W_BIN_CACHE時為<W_BIN_CACHE>/<pkg>, 否則<opt.pkgRoot>/bin-cache; 命中亦校驗大小與SHA-256, 本行程內已校驗且檔案識別(裝置、inode、大小、修改與變更時間)未變者不重複雜湊, 不符者刪除(識別未變才刪)後重新取得。②鏡像: opt.mirror, 否則環境變數W_BIN_MIRROR, 為本地資料夾或http(s)基底網址, 結構為<鏡像>/<pkg>/<sha256>/<name>; 壓縮檔者先找解出之最終檔, 再找壓縮檔(<name>為其path或url之最後一段)或各分割檔; 鏡像之檔不符清單即拒用(不留檔)並續找下一來源。③GitHub或廠商網址(離線時不連)。任何來源皆經fsDownloadFileVerify之暫存檔、校驗、原子更名寫入, 不讀到半檔。檔案組: 位置為<快取>/<組識別>/<path>, 組識別為組內各檔依path排序(字串之碼位順序)後逐行'<sha256>  <path>\n'(同sha256sum之輸出)串接之SHA-256(64碼小寫); 快取命中須組資料夾(非連結)內清單所列之每檔皆為一般檔案且大小與SHA-256符合(只校驗清單所列之檔), 任一檔不符(竄改、缺、非一般檔案)即整組重取: 依序為鏡像之組資料夾<鏡像>/<pkg>/<組識別>/<path>(逐檔; 本地鏡像無組資料夾時略過)、各直接來源檔(鏡像<sha256>/<path之最後一段> → GitHub或廠商網址)、壓縮檔之成員(壓縮檔或各分割: 鏡像 → GitHub或廠商網址, 只解出尚缺之成員, 成員多時分批執行tar, 逐檔校驗), 全部於本次暫存夾內備妥並逐檔校驗後才以一次更名整組原子發布; 不符之舊組於發布時才被替換(移入暫存夾後隨之刪除, 使用中而移不走為E_RENAME), 取得失敗時舊組原樣保留且不回傳; 他方已先發布且整組校驗通過者採用之。
 *
 * 離線: opt.offline, 否則環境變數W_BIN_OFFLINE為1或true時, 只用快取與鏡像, 缺檔時reject E_OFFLINE_MISSING, 訊息列出每個缺檔之名稱與準備方法(連網機器設W_BIN_CACHE為一資料夾後呼叫ensureBins(), 再把該資料夾帶入設為W_BIN_MIRROR), 不帶路徑、網址與雜湊值(V20), 各缺檔之sha256、大小、應放之快取與鏡像完整路徑、來源網址見錯誤物件之missing, 其為[{ name, sha256, size, cachePath, mirrorPath, url, member, archive, parts, reasons, bundle }](bundle於單一檔為null)。檔案組缺任何一檔時列出全組(須整組備妥): 其項之sha256為null、size為全組總大小、cachePath與mirrorPath為組資料夾, bundle為{ id, files: [{ path, sha256, size, missing(本次未取得), cachePath, mirrorPath, url, archive(壓縮檔之索引或-1) }], archives: [{ archive, parts, assembled, members }] }。離線缺檔時不留下本次新建之空資料夾(規則帳本R-BIN-ENSURE-01規則10、20): 只有離線且有鏡像者會建資料夾而須清除(離線且無鏡像者不建任何資料夾, 亦不清除, 不會刪到他程序正在使用之夾); 該檔之<sha256>夾(或檔案組之組資料夾)只在持有該單位之鎖時清除(他程序取得同一單位必先持鎖), 快取資料夾與其上層於reject前只刪空夾, 他程序「建快取資料夾後建其內之夾」遇其被刪(ENOENT)即重建再試, 故先離線試取、缺檔再連網之寫法不會使並行之他程序失敗或不加鎖。
 *
 * 主幹模式(mode為floating): 先取主幹清單(opt.floatingManifestUrl, 否則https://raw.githubusercontent.com/<repo>/master/<manifestPath>, 上限1MB, 時限同opt.stallMs), 同樣檢核schema且須為同一pkg與repo; 成功時其副本存於<快取>/manifest-last.json(紀錄, 不作為校驗依據); 失敗(含離線、無效)時, 有鏡像者先用鏡像之<鏡像>/<pkg>/manifest-last.json(鏡像管理者寫入之主幹清單原文, 信任錨為鏡像管理者; 同樣檢核, 上限1MB, 離線時http鏡像不追隨重導; 規格M5、F5), 無或拒用時用傳入之基準清單; 快取夾之副本只作紀錄, 不作退路(F6)。取得之檔(含解出、組合之檔)與清單不符(E_HASH_MISMATCH、E_SIZE_MISMATCH)、非離線且本次採用之清單亦為主幹模式時重取一次主幹清單再試(規格M5、F7, CDN約5分鐘不同步): raw.githubusercontent.com之CDN快取鍵不含查詢字串且不理會no-cache(2026-10-29實測), 故以https://api.github.com/repos/<repo>/commits/master(Accept: application/vnd.github.sha)解析主幹之提交, 改取該提交之清單, 其無commit之自有檔亦取自該提交; opt.floatingManifestUrl在https://raw.githubusercontent.com/<repo>/master/之下者同樣改取該提交之同一路徑, 其他分支或路徑者重取同一網址(不繞開CDN); 重取失敗時以原錯誤失敗, 重取後仍不符則以其錯誤失敗。主幹清單之信任錨為GitHub主幹(規格M5), 故opt.floatingManifestUrl只能是https://raw.githubusercontent.com/<repo>/之下(同一repo, 可改分支或路徑, 否則E_ARG), 套件之ensureBins不應轉傳使用者之值。
 *
 * 壓縮檔: 於快取夾內本次專用之暫存夾(.work-<pid>-<亂數>)取得壓縮檔(或各分割檔各自校驗後依序組合並校驗assembled), 以tar解出成員(Windows為<SystemRoot>\System32\tar.exe即bsdtar, 其他系統為bsdtar或tar, zip須bsdtar[GNU tar不能解zip], tgz則bsdtar或GNU tar皆可, 格式由tar依內容辨識, 清單之type為宣告壓縮檔之類型[分割檔組合後之暫存檔名依之為assembled.zip或assembled.tgz], 參數皆為暫存夾內之相對路徑, 成員前加--, 只解出清單所列之成員[壓縮檔內其餘項目不解出; 成員路徑如build/Release/canvas.node, 不得含./段, 壓縮檔之項目若帶./前綴, bsdtar仍可比對, GNU tar比對不到而為E_EXTRACT, 故該類壓縮檔須有bsdtar], tgz因無法跳讀, 成員多而分批時每批各自自頭解壓縮), 解出之檔須為一般檔案[符號連結、資料夾、不在壓縮檔內者為E_EXTRACT]且符合extract之大小與SHA-256, 才原子移入快取; 暫存夾於結束時刪除, 刪不掉者(含下載核心刪不掉之暫存檔、主幹清單副本之暫存檔)列於結果之leftovers(不可列舉之屬性; 失敗時為錯誤物件之leftovers; 共用同一次取得者皆得到)。解壓時限同opt.totalMs, 逾時終止後等其結束至多5秒, 仍未結束則保留暫存夾並列入leftovers。解壓失敗為E_EXTRACT; 非Windows之系統沒有bsdtar而改用tar解zip, 或沒有gzip而以GNU tar解tgz致失敗者, 訊息另列出缺少之程式與可安裝之套件(精簡之Linux容器常沒有bsdtar, 如Debian系須安裝libarchive-tools)。
 *
 * 清單與選項之字串一律須為原始字串(包裝物件new String與new Boolean不接受), 檢查之值即使用之值。離線時http(s)鏡像之重導不追隨(視為拒用)。
 *
 * 併發: 同程序內同一最終檔且來源設定相同之併發呼叫共用同一次取得(其onProgress只通知最先呼叫者)。跨程序(及同程序內來源設定不同而不共用者)以快取資料夾內之鎖只取得一次(規則帳本R-BIN-ENSURE-01規則19): 同一快取資料夾內同一取得單位(單一檔之<sha256>/<name>、檔案組之組識別)於快取未命中時取得鎖, 位置為<快取>/.lock-<鍵>(鍵為'f/<sha256>/<name>'或'b/<組識別>'[Windows轉小寫]之SHA-256前32碼), 為資料夾, 內含owner.json記持有者{ v: 1, pid, host, at(起始時刻毫秒), limitMs(持有上限), token }, 先於暫存資料夾寫好紀錄再一次更名放入(建立為原子, 已存在時更名失敗); 持鎖期間下載(含鏡像)、組合分割檔、解壓、校驗、發布, 成功、失敗、例外皆釋放(確認仍為本次之鎖才移走後刪除); 其他程序等候(檢查間隔50毫秒起漸增至1秒), 鎖釋放後重新檢查快取, 命中即用而不再下載, 未命中(持有者失敗)則自行取得; 可接手之鎖: 持有者已不在(本機PID不存在; 持有者與本程序之主機名[環境變數COMPUTERNAME或HOSTNAME]皆可取得且不同時不查PID)、持有逾其紀錄之上限、或紀錄無法解析且逾5秒, 以排他建立之接手標記使同一個鎖只有一個程序接手, 移走後核對確為所判定之鎖才刪除; 上限(持有與等候皆同)依本單位可能之下載次數(有鏡像者每個來源另加1次, 檔案組另加鏡像之組資料夾逐檔各1次)×opt.totalMs、解壓批數×(opt.totalMs＋5秒)與寬裕(opt.totalMs與60秒之小者)推得(opt.totalMs為每次下載之整體上限, 已含opt.maxAttempts之各次嘗試與重試間隔), 等候逾上限(每換一個持有者重新起算)reject E_LOCK_TIMEOUT; 離線且無鏡像者(無來源可取)只等候他方之鎖而不建立; 快取命中不取鎖; 無法建立鎖(快取資料夾不可寫等, 或建立之更名持續遇占用逾10秒)時不加鎖照舊取得; Windows下更名或讀紀錄遇EPERM、EBUSY、EACCES(及EMFILE等讀取錯誤)視為占用而重試, 只有紀錄內容非JSON才算無法解析。鎖之相關暫存名(.lock-<鍵>.new-、.old-、.rel-、.del-)皆在快取資料夾內, 不在<sha256>或組資料夾內, 不會被當成快取內容; 遭強制終止之程序留下之鎖由他程序依上述接手, 本次釋放不了之鎖列於leftovers。持有某單位之鎖時(取得或接手後)清除確定無主之暫存(規則帳本R-BIN-ENSURE-01規則20): 快取資料夾內之.work-<pid>-<亂數>(暫存夾)、manifest-last.json.<pid>.<亂數>.part與該檔之<sha256>夾內本檔之<檔名>.<pid>.<亂數>.part(下載之暫存檔; 同一sha256之他檔名者不動), 其pid不是本程序、不在任何現存之鎖之持有者紀錄內(含他主機之持有者), 且為本次接手之持有者(已不在或逾其上限), 或本機已不存在之行程且修改時間逾本單位之預算(名稱不帶主機, 以時間排除他主機使用中者)才刪; 有清除時通知onTrace之lock-orphan。同一sha256而不同檔名之他單位共用<sha256>夾, 其空夾被清除時, 下載之暫存檔與移入快取遇ENOENT皆重建再試(只多一次請求)。取得預算(即上述之持有與等候上限)可以fsEnsureBinsBudget(manifest, opt)事先算得(同一算式), 供使用端設定首次取得之時限(多個程序並行取得時之最壞給其opt.concurrent為true)。跨程序仍以暫存檔與原子更名保證不讀到半檔, 更名失敗而最終檔已是期望內容視為成功。各檔依清單順序逐一取得。
 *
 * 錯誤: reject帶code之Error: 'E_ARG'(參數)、'E_MANIFEST'(清單, 帶field; 主幹清單與此版套件不符亦屬之: opt.names有名稱不在本次採用之清單, 本次採用者為主幹清單或其鏡像副本[非基準清單], 且該些名稱皆在基準清單內者, 為step 'manifest'、field 'names', 訊息'fsEnsureBins[<pkg>]: the trunk manifest does not match this version of the package: update the package or try again later', 不帶名稱、網址與路徑; 有名稱連基準清單亦無者仍為E_ARG, 兩類並存者取E_ARG, opt.names未給者不受影響, fsEnsureBinsBudget不讀主幹清單而不變)、'E_OFFLINE_MISSING'(離線缺檔, 帶missing)、'E_EXTRACT'(解壓; 於Windows因工作資料夾之路徑過長[逾258字元]而解壓程式無法啟動或進不去解壓夾者, 訊息指出路徑過長並請改用較短之快取資料夾, 該路徑在錯誤之cwd欄位、不進訊息)、'E_RENAME'(移入快取)、'E_LOCK_TIMEOUT'(等候他程序之取得逾上限, step為'lock', 另帶holderPid為持有者之PID或null; 訊息為固定詞彙, 不帶路徑與值), 以及fsDownloadFileVerify之code('E_HTTP'、'E_NETWORK'、'E_TIMEOUT'、'E_TIMEOUT_TOTAL'、'E_SIZE_MISMATCH'、'E_HASH_MISMATCH'、'E_FS'等, 訊息前綴fsEnsureBins[<pkg>] file[<name>] from <github|url>); 皆帶step, 屬某檔者另帶pkg與bin(檔名; 檔案組為組名, 另帶file[組內直接來源檔之錯誤與解出成員之不符為組內路徑; 組之壓縮檔與分割檔之取得錯誤為該壓縮檔或分割檔之檔名; 解壓失敗只在該批只有一個成員時帶其組內路徑], 訊息前綴fsEnsureBins[<pkg>] bundle[<組名>] file[<同file之值>])。訊息與欄位內之網址帳密一律遮蔽(鏡像網址帶帳密者須傳入opt.fetch處理認證, 否則E_ARG)。訊息一律不帶路徑、網址與輸入值(V20): 清單之來源、欄位之值、鏡像與清單網址之值、快取與暫存之路徑、sha256與大小皆不在訊息內(清單欄位以位置如files[0].sha256標示, 實際值與期望值見錯誤物件之expected、actual欄位); Node原生錯誤(如ENOENT、EPERM)與網路錯誤之訊息帶出路徑、網址或主機, 改為固定詞彙加錯誤碼(如'operation failed (code ENOENT)'), cause亦為只含固定詞彙與錯誤碼之Error。安全相關之選項(opt.mirror、opt.offline、opt.fetch、opt.names、opt.floatingManifestUrl與注入之fs、crypto、Readable、pipeline、spawn、path)給了而無效即E_ARG拒絕(fail-closed), 不改用預設(包裝布林new Boolean亦無效); 非安全選項opt.onProgress非預期時視為未給而改用預設；決定寫入目標之opt.cacheDir給了(非undefined與null)而無效(非原始字串、空字串、含NUL字元)即E_ARG(不改走W_BIN_CACHE或預設位置)。錯誤物件另有rejectText(字串, 排程第917項): '[錯誤碼] 訊息'(一行), 不含路徑、網址與sha256, 使用端可直接以之reject(如Promise.reject(err.rejectText)); E_OFFLINE_MISSING者只列缺檔之名稱與固定說明, 詳fsEnsureBinsCore。
 *
 * 環境變數(本函數統一讀取process.env): W_BIN_CACHE(共用快取資料夾)、W_BIN_MIRROR(鏡像)、W_BIN_OFFLINE(1或true為離線; 注入之opt.env給布林或有限數字者取其文字再判, 故true與1亦為離線); 變數名於Windows不分大小寫(注入opt.env為{ ...process.env }展開之物件亦同)、其他平台分大小寫。三者皆先去除首尾空白再判定, 去除後為空者視為未給(命令提示字元之「set W_BIN_CACHE=C:\cache && …」會把&&前之空白納入值); 以選項給的opt.cacheDir與opt.mirror採原值, 不去除首尾空白。
 *
 * 使用端之設定opt.callerOpt(第1188項①, 規則帳本R-BIN-ENSURE-01規則24): 含外部執行檔之套件之ensureBins(opt)把使用者給的opt原樣交來, 即fsEnsureBins('bin/manifest.json', { pkgRoot, callerOpt: opt }), 由本函數一處完成檢核與過濾, 套件端不必自寫展開、刪鍵與無效輸入之處置, 亦不另有公開函數。①callerOpt未給(undefined、null)時與不給此選項完全相同。②為一般物件(原型為Object.prototype或null, 判定同getOptReader)時, 其自有字串鍵屬性(含不可列舉者; 不讀原型鏈上者與Symbol鍵)視同使用者直接給在opt之設定: 每個鍵只讀一次(存取器以callerOpt本身為this), 讀取時點為本函數被呼叫當下; 其中pkgRoot、floatingManifestUrl、callerOpt、path、fs、crypto、Readable、pipeline與spawn九個鍵不讀、不採用(不執行其存取器, 無效值不報錯; 套件根與主幹清單之信任錨只由套件端之opt決定; path與fs決定基準清單之讀取位置與讀取方式, 同屬信任錨; crypto、Readable、pipeline、spawn為同類之Node內建模組注入鍵; 此六者只取外層opt或Node內建)。③同一鍵於opt與callerOpt皆給者以opt為準(opt之值為undefined視為未給而取callerOpt之值; 該鍵於callerOpt之值不被讀取), env亦同, 兩處皆未給者取Node內建; 模組注入鍵(fs、path、crypto、Readable、pipeline、spawn)只取外層opt, callerOpt內者一律不讀取。env取自callerOpt者(opt未給env), 只採其中之W_BIN_CACHE、W_BIN_MIRROR與W_BIN_OFFLINE: 系統資料夾(Windows解壓所用之System32/tar.exe由其組成)與主機名一律取自process.env, callerOpt.env給SystemRoot、windir、COMPUTERNAME等無作用。④callerOpt內某鍵之值無效者, 處置同該鍵直接給在opt(安全相關之鍵E_ARG, 其餘視為未給取預設), 訊息不提及callerOpt。⑤callerOpt為非一般物件(字串、數字、布林含false、函數、陣列、Symbol、類別實例、Map等)或不可讀(已撤銷之Proxy、取鍵或取值之存取器拋錯)時, 本函數reject(fsEnsureBinsBudget為同步拋出)帶code為'E_ARG'、step為'argument'之Error, 訊息恰為'invalid opt: must be a readable object'(不帶'fsEnsureBins: '前綴與輸入值, 因使用者見到的是套件之ensureBins(opt); 無cause), 先於讀取清單、連網與建立資料夾; opt本身不可讀者維持原處置('fsEnsureBins: invalid opt: must be a readable object', 帶cause)。⑥經合併後之設定與直接給在opt者逐項相同: 同程序內併發共用同一次取得之判定(同一最終檔且來源設定相同)以合併後之設定為準, onTrace與onProgress之事件序列、結果與錯誤之欄位亦相同。
 *
 * 破壞性變更(wsemi-run10, 規則帳本sgud/rule/rulebook_breaking_39to44.md第42項): 網址之釘選判定收緊(只收版本標籤之資產網址與40碼提交之原始檔網址); 名稱leftovers、manifest、entries、bundles拒收; 主幹模式於主幹清單取不到時先用鏡像之manifest-last.json, 取得之檔不符時另連api.github.com重取; E_OFFLINE_MISSING之missing各項另有bundle; 結果另有不可列舉之manifest、entries、bundles。
 *
 * Windows上，opt.cacheDir之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject帶code為'E_ARG'之Error，訊息為'invalid opt.cacheDir: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid opt.cacheDir: must not contain a parent folder name with control characters or <>:"|?*'。未給opt.cacheDir而快取資料夾取自環境變數W_BIN_CACHE或opt.pkgRoot者同一判定，訊息指出來源：'invalid W_BIN_CACHE: must not contain …'或'invalid opt.pkgRoot: must not contain …'(不帶其值)；只判定實際採用之來源。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid opt.cacheDir: must not contain a lone surrogate'
 *
 * 非Windows之系統上，opt.pkgRoot、opt.cacheDir、W_BIN_CACHE、鏡像資料夾(opt.mirror、W_BIN_MIRROR)與清單檔之路徑，於連結之後接'..'者(如'link/../a')以作業系統實際到達之位置為準，回傳之路徑亦在其下
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsEnsureBins.test.mjs Github}(檔案組: test/fsEnsureBinsBundle.test.mjs; 主幹模式、網址規則與採用之清單: test/fsEnsureBinsTrunk.test.mjs; 跨程序鎖: test/fsEnsureBinsLock.test.mjs)
 * @memberOf wsemi
 * @param {Object|String} manifest 輸入清單物件(schema 1), 或其JSON檔路徑(相對路徑以opt.pkgRoot為基準)
 * @param {Object} opt 輸入設定物件
 * @param {String} opt.pkgRoot 輸入套件根目錄, 必填
 * @param {Object} [opt.callerOpt=undefined] 輸入使用者給套件之ensureBins(opt)之opt原樣(套件端之opt給pkgRoot與固定之設定, 使用者之設定放此), 未給(undefined、null)與不給相同; 須為一般物件, 其自有字串鍵屬性(不含pkgRoot、floatingManifestUrl、callerOpt、path、fs、crypto、Readable、pipeline、spawn, 外層之opt已給非undefined者以外層為準)視同直接給在opt, 非一般物件或不可讀即E_ARG(訊息恰為'invalid opt: must be a readable object'), 詳見上述「使用端之設定opt.callerOpt」
 * @param {String|Array} [opt.names=null] 輸入只取部分檔之名稱或其陣列, 預設null為全部; 安全相關opt(決定取哪些檔), 給了(非undefined與null)須為非空字串或由非空字串組成之陣列(逐一檢查元素, 稀疏陣列之洞無效), 否則E_ARG(不改用預設); 名稱不在清單內者亦E_ARG(採用主幹清單或其鏡像副本而名稱在基準清單內者為E_MANIFEST, 見錯誤); 空陣列為合法之空資料(不取任何檔, 回傳空結果; 主幹模式亦不取主幹清單、不連網、不寫manifest-last.json)
 * @param {String} [opt.cacheDir] 輸入快取資料夾(其下為<sha256>/<name>), 優先於W_BIN_CACHE, 須為非空字串且不含NUL字元; 未給(undefined、null)時為W_BIN_CACHE之<W_BIN_CACHE>/<pkg>, 否則<opt.pkgRoot>/bin-cache; 決定寫入目標(下載快取之寫入與解壓位置)之鍵, 給了而無效即E_ARG, 不改用預設: 非原始字串(含包裝String)、空字串或只有空白者為'fsEnsureBins: invalid opt.cacheDir: must be a non-empty string', 含NUL字元為'fsEnsureBins: invalid opt.cacheDir: must not contain a NUL character'(不帶輸入值, 先於讀取清單、連網與建立資料夾)
 * @param {String} [opt.mirror=undefined] 輸入鏡像(本地資料夾或http(s)基底網址), 給了即優先於W_BIN_MIRROR(空字串或只有空白者為不使用鏡像); 本地資料夾採原值, 不去除首尾空白, 網址前帶空白者既非網址亦非有意之資料夾, 為E_ARG; http(s)網址先正規化(反斜線、空白、非ASCII字元之編碼), missing之mirrorPath即以正規化後之網址組成而與實際請求者相同; 安全相關opt(決定下載來源), 給了而非字串、或本地資料夾路徑含NUL字元即E_ARG(不改用預設)
 * @param {Boolean} [opt.offline=undefined] 輸入是否離線, 給了即優先於W_BIN_OFFLINE; 安全相關opt(決定是否連網), 給了而非原始布林(含字串'yes'、new Boolean)即E_ARG(不改用預設, 否則離線之意圖會靜默變成連網)
 * @param {Function} [opt.fetch=null] 輸入fetch函數(測試注入或處理認證), 未給時用全域fetch; 安全相關opt(決定如何連網), 給了而非函數即E_ARG(不改用全域fetch)
 * @param {Function} [opt.onProgress=null] 輸入進度通知函數, 非函數視為未給(不通知), 收到{ pkg, step('manifest'、'cache'、'mirror'、'download'、'extract'、'publish'[檔案組整組發布]、'ready'、'cleanup'、'wait'[開始等候他程序持有之鎖, 含pid為持有者之PID或null]), name, ... }, 其拋錯皆忽略
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數, 於內部事件發生當下同步呼叫, 傳入一個凍結之事件物件{ type, ... }, 供測試以事件(而非等待時間)同步與診斷; 與onProgress(給使用者之進度)分開, 不轉傳給內部之下載核心。type與其欄位為: 'manifest'(本次採用之清單已確定, 含source為'base'[釘選模式之傳入清單]、'remote'[取得主幹清單]、'mirror-last'[主幹模式改用鏡像之manifest-last.json]、'baseline'[主幹模式退回傳入之基準清單], 與files為該清單之項數[單一檔與檔案組]; 重取主幹清單後再通知一次), 'mirrorlast'(鏡像之manifest-last.json, 含result為'ok'、'miss'、'rejected'與code), 'refetch'(取得之檔不符而重取主幹清單, 含phase為'start'[code為不符之錯誤碼]、'ok'、'fail'[code為重取失敗之錯誤碼或null]), 'publish'(檔案組整組發布, 含name與result為'placed'、'replaced'[替換不符之舊組]、'exists'[他方已發布且整組校驗通過]), 檔案組之直接來源檔之'mirror'、'download'、'downloaded'之file為組內路徑, 其壓縮檔與分割檔者為該壓縮檔或分割檔之檔名(本地鏡像無組資料夾時'mirror'之file為null), 其'extract'、'extracted'為每批tar各一次, 'trunk'(主幹清單, 含phase為'fetch'[開始取, 時限計時器已建立]、'ok'[取得且檢核通過]、'fail'[失敗, 逾opt.stallMs而放棄者code為'E_TIMEOUT'], 與code為失敗之錯誤碼或null), 'cancel'(已取消主幹清單回應之本體, 含why為'unread'[讀取中途被中止]、'late'[放棄等待後才落定之回應]、'settled'[逾時勝出時已落定而未交出之回應]、'status'[非2xx之回應]), 'last'(主幹清單副本寫入manifest-last.json, 含ok), 'job'(各檔取得之登記, 含name與mode為'new'[新開一次取得]、'join'[共用同程序已在進行之同一次取得, 該次取得之其餘事件只通知最先呼叫者]、'solo'[選項無法序列化而不共用]), 'cache'(快取校驗結果, 含name與hit), 'mirror'(鏡像嘗試, 含name、file與result為'ok'、'miss'、'rejected'), 'offline'(離線缺檔之判定, 含name), 'work'(已建本次專用暫存夾, 含name), 'download'(開始自GitHub或廠商網址下載, 含name與file), 'downloaded'(下載結束, 含name、file、ok與code), 'extract'(開始解壓, 含name), 'kill'(解壓逾opt.totalMs而即將終止解壓程式, 含name), 'extracted'(解壓程式已結束或放棄等待, 含name、result為'exit'、'timeout'、'error', code為離開碼或null, exited為是否確認已結束或null), 'place'(解出檔已移入快取, 含name), 'cleanup'(暫存夾刪除結果, 含name與ok; 刪不掉或因解壓程式未結束而保留者ok為false), 'ready'(該檔已就緒, 含name), 'fail'(該檔失敗[離線缺檔除外], 含name與code), 'tidy'(離線缺檔reject前清除本次新建之空資料夾, 含n為清除個數[含持鎖時已清除之該檔之夾]; 離線且無鏡像者n恆為0), 'settle'(整體結果, 含ok與code; ok為false時code為錯誤碼或null), 'lock-wait'(等候他方持有之跨程序鎖, 含name、phase為'start'[開始等候]、'end'[已取得鎖, 或只等候者之鎖已釋放, hit為其後重新檢查快取之結果]、'timeout'[逾等候上限], hit於start與timeout為null), 'lock-takeover'(接手可接手之鎖, 含name與why為'dead'[持有者已不在]、'expired'[持有逾其上限]、'invalid'[紀錄無法解析]), 'lock-skip'(無法建立鎖而不加鎖照舊取得, 含name與why為'fail'[快取資料夾不可寫等]、'busy'[建立之更名持續遇占用逾10秒]), 'lock-orphan'(持鎖時清除了確定無主之暫存, 含name、work為清除之暫存夾數、part為清除之暫存檔數; 無清除時不通知); 鎖未被他方持有且建立成功時(未等候、未接手)不通知鎖之事件, 取得鎖後重新檢查快取而命中時另通知一次'cache'(hit為true)。事件皆於對應動作之後、resolve或reject之前通知, 回調不帶接收者呼叫, 其拋錯與回傳值皆忽略, 不影響取得, 預設null
 * @param {String} [opt.floatingManifestUrl=null] 輸入主幹模式之清單網址, 須在https://raw.githubusercontent.com/<repo>/之下, 預設由清單之repo與manifestPath組成
 * @param {Integer} [opt.maxAttempts=3] 輸入下載之最多嘗試次數(交fsDownloadFileVerify)，非預期之輸入(0、負數、小數、非數字等)視為未給而改用預設
 * @param {Number} [opt.retryDelayMs=1000] 輸入下載之重試間隔基數毫秒(交fsDownloadFileVerify)，非預期之輸入視為未給而改用預設
 * @param {Number} [opt.stallMs=30000] 輸入下載之停滯毫秒數(交fsDownloadFileVerify)，亦為取主幹清單之上限毫秒數，須為大於0至2147483647(計時器上限)之有效數字，非預期之輸入(0、負數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設，不報錯、不夾至上限
 * @param {Number} [opt.totalMs=600000] 輸入每個檔下載之整體時間上限毫秒數(交fsDownloadFileVerify)，亦為解壓之上限毫秒數，並為跨程序鎖之持有與等候上限之推算基準(見併發)，規則同stallMs
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.stallMs、opt.totalMs、opt.maxAttempts、opt.retryDelayMs為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise, resolve回傳物件{ [name]: 絕對路徑 }(檔案組為其組資料夾), 另有不可列舉之屬性: leftovers(刪不掉之暫存夾[{ name, fp, error }])、manifest(本次採用之清單, 凍結: { source('base'、'remote'、'mirror-last'、'baseline'), url(主幹清單或鏡像之manifest-last.json之位置, 否則null), refetched(是否重取主幹清單), pkg, mode, repo, commit, manifestPath, version, note })、entries(所取各項之清單項{ [name]: 依清單之形式, sha256為小寫 }, 凍結, 供呼叫端知所用版本)、bundles(各檔案組{ [name]: { dir, id, files: { [組內路徑]: 絕對路徑 } } }, 凍結), reject回傳帶code之Error
 * @example
 * //need test in nodejs
 *
 * import fs from 'fs'
 * import http from 'http'
 * import crypto from 'crypto'
 *
 * let test = async () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsEnsureBins'
 *     fsCreateFolder(fdt) //創建任務資料夾(作為套件根目錄)
 *
 *     //本機HTTP服務扮GitHub, 提供repo內之bin/tool.exe
 *     let body = Buffer.from('MZ-tool')
 *     let hits = 0
 *     let server = http.createServer((req, res) => {
 *         hits++
 *         res.writeHead(200, { 'content-length': String(body.length) })
 *         res.end(body)
 *     })
 *     await new Promise((resolve) => {
 *         server.listen(8812, '127.0.0.1', resolve)
 *     })
 *     let fetch = (url, init) => {
 *         return globalThis.fetch(url.replace('https://raw.githubusercontent.com', 'http://127.0.0.1:8812'), init)
 *     }
 *
 *     //清單(實務上為bin/manifest.json)
 *     let manifest = {
 *         schema: 1,
 *         pkg: 'w-example',
 *         mode: 'pinned',
 *         repo: 'yuda-lyu/w-example',
 *         commit: '0123456789abcdef0123456789abcdef01234567',
 *         files: [
 *             { name: 'tool.exe', path: 'bin/tool.exe', sha256: crypto.createHash('sha256').update(body).digest('hex'), size: body.length },
 *         ],
 *     }
 *
 *     //首次: 下載、校驗後放入快取<pkgRoot>/bin-cache/<sha256>/tool.exe
 *     let r1 = await fsEnsureBins(manifest, { pkgRoot: fdt, fetch, mirror: '', offline: false })
 *     ms.push({ name: Object.keys(r1)[0], inCache: r1['tool.exe'].includes('bin-cache'), content: fs.readFileSync(r1['tool.exe'], 'utf8'), hits })
 *
 *     //第二次: 快取命中(校驗), 不連網
 *     let r2 = await fsEnsureBins(manifest, { pkgRoot: fdt, fetch, mirror: '', offline: false })
 *     ms.push({ same: r2['tool.exe'] === r1['tool.exe'], hits })
 *
 *     //離線且快取另放他處(無檔): E_OFFLINE_MISSING, 訊息含檔名、sha256、應放之路徑
 *     await fsEnsureBins(manifest, { pkgRoot: fdt, cacheDir: `${fdt}/other`, mirror: '', offline: true })
 *         .catch((err) => {
 *             console.log(err.message)
 *             ms.push({ code: err.code, name: err.missing[0].name, size: err.missing[0].size })
 *         })
 *
 *     await new Promise((resolve) => {
 *         server.close(resolve)
 *     })
 *     fsDeleteFolder(fdt) //最終階段清除任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // fsEnsureBins[w-example]: offline (W_BIN_OFFLINE or opt.offline), 1 external executable file(s) are not in the cache or the mirror:
 * // - tool.exe: sha256 40f576db36632cf550d7d99bd6599c88a131ba725f46b29a95ae2d5359bb9913, 7 bytes
 * // ...
 * // ms [
 * //   { name: 'tool.exe', inCache: true, content: 'MZ-tool', hits: 1 },
 * //   { same: true, hits: 1 },
 * //   { code: 'E_OFFLINE_MISSING', name: 'tool.exe', size: 7 }
 * // ]
 *
 */
async function fsEnsureBins(manifest, opt = {}) {
    let optIn = null
    try {
        optIn = ensureBinsOpt({ fs, path, crypto, Readable, pipeline, spawn, env: process.env }, opt) //注入鍵(含env)給undefined視為未給取Node內建(V5); null、非函數、缺少方法者仍由Core以E_ARG reject; opt.callerOpt之自有屬性於此併入(外層優先, 第1188項①, 規則帳本R-BIN-ENSURE-01規則24)
    }
    catch (err) {
        //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 交Core由讀取opt失敗之同一出口reject(E_ARG)
        optIn = {
            get fs() {
                throw err
            },
        }
    }
    return fsEnsureBinsCore(manifest, optIn)
}


export default fsEnsureBins
