import { readExpected, depsOfExpected, verifyExpected } from './_fsExpected.mjs'
import fsParentDir from './_fsParentDir.mjs'
import { mkdirDeep } from './fsCreateFolderCore.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isSameFileFollow, isProtectedFilePath } from './_fsLink.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { codeOf, tmpPathOf, readCoreOpt, entryOf, wantErr, targetKind, commitTmpSteps, runWork, ownedId } from './_fsSafe.mjs'


//COPYFILE_EXCL, fs.constants.COPYFILE_EXCL(Node各平台皆為1): 暫存檔以排他建立, 同名項目已存在(含連結、硬連結)即失敗而不經之寫入
let COPYFILE_EXCL = 1


//固定訊息(不帶路徑): 目標之種類不合(入口與就位前之重判共用)
let MSG_TAR_KIND = 'invalid fpTar: must be a file or not exist'


//work, 複製主流程之步驟(產生器, 見runWork), 成功回傳結果物件, 失敗拋錯(輸入無效回結果物件), 由runWork統一轉為結果物件與收尾
function* work(fpSrc, fpTar, opt, st, fixed) {

    //opt, 經readCoreOpt(不拋錯; opt非一般物件或不可讀者各鍵視為未給, V4丙; fixed為對外函數固定之{ fs, path }, Core為null)
    let { fs, path, trace, retries, useSync, dctx } = readCoreOpt('fsCopyFileSafe', opt, fixed, false)
    st.useSync = useSync
    st.fs = fs
    st.trace = trace
    st.retries = retries
    st.dctx = dctx //診斷出口之快照(R-FS-DIAG-01, 與警告同一次讀取)

    //check, fpSrc與fpTar為必須參數, 無效以說明字串回報(不回顯輸入值, R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpSrc, 'fpSrc') || chkFsPath(fpTar, 'fpTar')
    if (msgPath) {
        return { error: msgPath }
    }

    //expected, 就位前驗證(排程第895項B10), 給了而無效即回報(先於任何檔案作業)
    let ex = readExpected(opt)
    if (ex.err !== null) {
        return { error: ex.err }
    }
    let expected = ex.expected
    let crypto = null
    if (expected !== null) {
        crypto = fixed ? fixed.crypto : fsDepsOpt(opt, ['crypto']).crypto
    }

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 於全部路徑之有效性檢查之後、相依檢查與任何查詢、建立資料夾之前(原fpTar以分隔字元結尾者經targetKind判為不存在而先建上層資料夾才失敗; Windows之開檔把'a.txt/'當成a.txt)
    if (isProtectedFilePath(fpSrc)) {
        return { error: 'invalid fpSrc: must be a file path' }
    }
    if (isProtectedFilePath(fpTar)) {
        return { error: 'invalid fpTar: must be a file path' }
    }

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業; unlinkSync供失敗時清除暫存檔; opt.expected.sha256另需讀檔方法與crypto
    let dx = depsOfExpected(expected)
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync', 'copyFileSync', 'renameSync', 'unlinkSync', ...dx.fs] })
    if (!msgDeps && dx.crypto.length > 0) {
        msgDeps = chkFsDeps({ crypto }, { crypto: dx.crypto })
    }
    if (msgDeps) {
        return { error: msgDeps }
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fpTar, 'fpTar', { path })
    if (msgName) {
        return { error: msgName }
    }

    //非同步模式之路徑於第一次等待前定案為絕對路徑(R-FS-CWD-01), 成功訊息維持所給之路徑
    let msgDone = 'done: ' + fpTar
    if (!useSync) {
        fpSrc = fsPathAbs(fpSrc, path)
        fpTar = fsPathAbs(fpTar, path)
    }

    //check, 來源須為既存之一般檔案(同fsCopyFileCore之訊息與代碼; 連結不算檔案), 讀不到狀態者為原錯誤(R-FS-STATE-01)
    let eSrc = entryOf(fpSrc, { fs })
    if (eSrc.kind !== 'file') {
        throw wantErr(eSrc, 'file', 'invalid fpSrc: must be an existing file')
    }

    //check, 目標即來源本身者不寫(R-FS-SAMEFILE-01規則6, 同fsCopyFileCore); 有opt.expected者仍驗該檔(回成功即代表目標內容符合預期)
    if (isSameFileFollow(fpSrc, fpTar, { fs })) {
        if (expected !== null) {
            st.why = 'verify'
            let errSame = verifyExpected(fpSrc, expected, { fs, crypto })
            if (errSame !== null) {
                return { error: errSame }
            }
        }
        st.why = 'same'
        return { success: msgDone }
    }

    //check, 目標須不存在或為一般檔案(含硬連結: 改名只取代此一目錄項, 其他硬連結維持舊內容); 資料夾、連結(不經連結寫入其指向, 亦不取代連結本身)、特殊項目拒收
    let kind = targetKind(fpTar, { fs })
    if (kind !== 'none' && kind !== 'file') {
        return { error: wantErr({ kind }, 'file', MSG_TAR_KIND) }
    }

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(同R-FS-ATOMIC-01規則1: recursive, 已存在之資料夾或指向資料夾之連結不視為錯誤; 沒有要建立之資料夾時為''而不建立)
    let fd = fsParentDir(fpTar, { path })
    if (fd !== '') {
        mkdirDeep(fd, fs)
    }

    //copyFileSync, 先以排他方式複製至與目標同資料夾之暫存檔; 失敗時暫存檔(寫一半者)由收尾清除, 同名項目已存在(EEXIST, 非本次建立)者不清除
    let tmp = tmpPathOf(fpTar)
    st.why = 'copy'
    st.tmp = tmp
    try {
        fs.copyFileSync(fpSrc, tmp, COPYFILE_EXCL)
    }
    catch (err) {
        if (codeOf(err) === 'EEXIST') {
            st.tmp = ''
        }
        else {
            st.tmpId = ownedId(tmp, fs) //複製中途失敗(本次排他建立之暫存檔已存在而內容未完成)者亦於失敗當下記其識別, 供清除前比對(第802項③, 同原子寫入家族)
        }
        throw err
    }
    st.tmpId = ownedId(tmp, fs) //清除前比對, 已被他方換掉者不刪、取不到者亦不刪(記入leftovers; 同原子寫入家族, 第802項③)

    //verify, 就位前以opt.expected驗證暫存檔(每次改名嘗試中緊接rename之前), 不符即不改名(目標維持原內容), 暫存檔由收尾清除
    let chkContent = null
    if (expected !== null) {
        chkContent = () => {
            let errVerify = verifyExpected(tmp, expected, { fs, crypto })
            if (errVerify !== null) {
                st.why = 'verify'
                throw errVerify
            }
        }
    }

    //commit, 以暫存檔改名取代目標檔(取代目錄項, 不就地覆寫; commitTmpSteps: 每次嘗試前重判目標種類與暫存檔之識別, 同原子寫入家族), 占用類錯誤重試, 其餘錯誤立即停止; 用盡即失敗, 不退回就地覆寫
    st.why = 'rename'
    yield * commitTmpSteps(tmp, fpTar, st, MSG_TAR_KIND, chkContent)
    st.tmp = '' //暫存檔已成為目標檔
    st.why = 'renamed'

    return { success: msgDone }
}


/**
 * 後端nodejs原子複製檔案(先以排他方式複製至同資料夾之暫存檔，再以rename取代目標檔)，占用類錯誤有上限重試，注入fs版
 *
 * 複製中途中止(行程被終止、當機)時，目標檔不會是複製到一半的半份，仍為原內容或完整新內容(fsCopyFile直接寫入目標檔，中止時會留下半份)；不呼叫fsync，故不保證斷電後之耐久性。以rename取代目標之目錄項而非就地覆寫：目標原為他檔之硬連結者，其他硬連結維持舊內容
 *
 * 目標與來源為同一檔(兩路徑字串相同，或跟進連結後dev與ino相同)時回成功而不寫入(R-FS-SAMEFILE-01，同fsCopyFile)；其餘情形之目標須不存在或為一般檔案，為資料夾、連結(符號連結、junction、掛載點型目錄連結；不經之寫入其指向，亦不取代連結本身)或特殊項目(FIFO、socket等)者回傳error，其訊息為'invalid fpTar: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')，不寫入(Windows具名管道等裝置路徑於入口即以'invalid fpTar: must be a file path'拒收，見@returns)
 *
 * Windows下目標檔被任何行程開著(即使只讀，如串流下載、防毒掃描、同步軟體)時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒、14次5250毫秒)；非占用類錯誤立即停止不重試。重試用盡即回傳error，目標維持原內容，不退回就地覆寫(會失去原子性)
 *
 * 建立暫存檔後以lstatSync({ bigint: true })記其dev與ino；每次rename嘗試前(該次attempt事件之後)重判目標種類與暫存檔之識別(同fsWriteTextAtomicCore)：目標已變為資料夾、連結或特殊項目者回傳error，其訊息為'invalid fpTar: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')且不重試，暫存檔已被他方換掉者不就位而回傳error，其訊息為'not committed: the temporary file was replaced by another entry'(code：'E_REPLACED')
 *
 * 任何失敗路徑皆清除本次建立之暫存檔(清除遇占用類錯誤亦重試；已被他方換掉者(dev或ino不同，或已非一般檔案〔被換成資料夾、連結(含junction)等〕)不刪而記入leftovers，訊息'not removed: the temporary file was replaced by another entry'；複製中途失敗者於失敗當下記其識別後同樣比對；取不到識別(lstatSync拋錯、檔案系統不提供ino)者不刪除(fail-closed)而記入leftovers，訊息'not removed: the temporary file identity is unavailable'；仍無法清除者於結果物件附leftovers)，不同步拋錯，一律以結果物件回報。暫存檔名為「目標檔名.行程pid-時間戳base36-隨機4碼.tmp」(同fsWriteTextAtomic，使用端既有之暫存檔過濾仍適用)，若行程於建立暫存檔後、rename前被強制終止，暫存檔會殘留(無從清理)；暫存檔名比目標檔名多約24字，目標檔名極長時暫存檔建立會失敗而回傳error；自動建立之上層資料夾於其後失敗時不移除(同fsWriteTextAtomic)
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpTar: must be a file path'，上層資料夾名之訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源檔案路徑非空字串，必須給定，須為既存之一般檔案(以lstatSync判定，連結不算檔案)
 * @param {String} fpTar 輸入目的檔案路徑非空字串，必須給定；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可)；既存之一般檔案被取代
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、mkdirSync、copyFileSync(第3參數為COPYFILE_EXCL即1)、renameSync、unlinkSync；lstatSync(含以第2參數{ bigint: true }呼叫者)須提供dev與非0之ino(同Node)，否則失敗時無從確認暫存檔仍為本次所建立者，不刪除而列入leftovers；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(同fsWriteTextAtomicCore)
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Object} [opt.expected=null] 輸入就位前之驗證內容{ sha256, size }：sha256為64字元16進位字串(不分大小寫)、size為位元組數非負整數(數字字串亦可)，至少一者，不得含其他鍵。複製至暫存檔後、每次改名嘗試中緊接rename之前比對(sha256以分塊讀取計算；占用類重試者每次重新比對)，不符即不改名、清除暫存檔並回傳error，其訊息為'verification failed: size differs from opt.expected.size'(code：'E_SIZE_MISMATCH')或'verification failed: sha256 differs from opt.expected.sha256'(code：'E_HASH_MISMATCH')，不帶值，目標維持原內容；目標即來源本身而不寫者亦比對該檔。決定寫入內容，給了而無效即回傳error說明字串'invalid opt.expected: must be an object with sha256 (64 hex characters) and/or size (a non-negative integer)'，不視為未給、不動任何檔案；預設null(不驗證)
 * @param {Object} [opt.crypto] 輸入注入之crypto模組，僅opt.expected.sha256需要(須提供createHash)，sha256另需opt.fs提供openSync、readSync、closeSync
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準(opt.path須提供resolve與sep，未提供者不轉換)，leftovers之fp為絕對路徑；複製至暫存檔與第一次就位仍於呼叫當下以同步呼叫執行，大檔者會阻塞
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsCopyFileSafe] can not copy file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'verify'(目標即來源本身時以opt.expected驗證之讀檔)、'copy'(複製至暫存檔)、'commit'(就位，含就位前以opt.expected驗證暫存檔之讀檔))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'cleanup'，不含殘留之路徑；順序同leftovers)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(含step、n由1起算；step為'commit'即以暫存檔取代目標之rename，'cleanup'即清除暫存檔)，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'leftover'時為暫存檔無法清除(含step為'cleanup'、code)，'done'時為本次呼叫即將回傳(含ok為是否成功、reason：成功為'renamed'(暫存檔已取代目標)或'same'(目標即來源本身而不寫)，失敗為'prepare'(輸入無效、相依缺漏、來源非檔案、目標種類不合、上層資料夾無法建立)、'copy'(複製至暫存檔失敗)、'verify'(opt.expected比對不符或讀取失敗)、'rename'(非占用類錯誤，或占用類用盡))
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，提供鍵success代表成功訊息'done: <fpTar>'(同fsCopyFile)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，如'invalid <參數名>: must be a non-empty string'，不帶輸入值；來源與目標之種類不合、內容驗證不符、暫存檔被換掉等為帶code之Error物件(各代碼見README之代碼表)；fpSrc、fpTar以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集)不查狀態即為'invalid fpSrc: must be a file path'或'invalid fpTar: must be a file path'(依fpSrc、fpTar序；不依存在與否；於路徑之有效性檢查之後、相依檢查與建立資料夾之前)；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串)；暫存檔無法清除時另帶leftovers為[{ fp, error }](fp為殘留之路徑，error不帶路徑)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsCopyFileSafe
 *
 */
function fsCopyFileSafeCore(fpSrc, fpTar, opt = {}) {
    return runCore(fpSrc, fpTar, opt, null)
}


//runCore, fsCopyFileSafeCore與fsCopyFileSafe之本體(不拋錯; 錯誤轉為結果物件、清除尚未取代目標之暫存檔、通知done與opt.useSync之執行皆見runWork): fixed為對外函數固定之{ fs, path }(不讀opt之fs、path; Core為null)
function runCore(fpSrc, fpTar, opt, fixed) {
    return runWork(work, fpSrc, fpTar, opt, fixed)
}


export { runCore }
export default fsCopyFileSafeCore
