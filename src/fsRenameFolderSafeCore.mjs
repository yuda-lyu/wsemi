import fsParentDir from './_fsParentDir.mjs'
import { mkdirDeep } from './fsCreateFolderCore.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { MSG_RENAME_OVERLAP, MSG_RENAME_KIND, isOverlap } from './_fsOverlap.mjs'
import { realUpExist, upCode } from './_fsUpSeg.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import { rePipe, isProtectedPath } from './_fsLink.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { trimSep, readCoreOpt, entryOf, wantErr, targetKind, sameEntryId, renameSameEntrySteps, backupPathOf, commitReplaceSteps, runWork, ownedId } from './_fsSafe.mjs'


//固定訊息(不帶路徑): 新路徑已存在而未同意取代(或就位前其間出現實體資料夾, 第805項②)、新路徑之種類不合(同意取代而為檔案、連結、特殊項目; 入口與就位前之重判共用)
let MSG_NEW_EXISTS = 'invalid fdNew: must not already exist'
let MSG_NEW_KIND = MSG_RENAME_KIND


//work, 改名主流程之步驟(產生器, 見runWork), 成功回傳結果物件, 失敗拋錯(輸入無效回結果物件), 由runWork統一轉為結果物件與收尾
function* work(fdOld, fdNew, opt, st, fixed) {

    //opt, 經readCoreOpt(不拋錯; opt非一般物件或不可讀者各鍵視為未給, V4丙; fixed為對外函數固定之{ fs, path }, Core為null)
    let { fs, path, trace, retries, overwrite, backupName, backupErr, useSync, dctx } = readCoreOpt('fsRenameFolderSafe', opt, fixed, true, true, false, true)
    st.useSync = useSync
    st.fs = fs
    st.join = (a, b) => path.resolve(a, b) //清除移開之舊目標時組其內之路徑(path之resolve已列為相依)
    st.trace = trace
    st.retries = retries
    st.dctx = dctx //診斷出口之快照(R-FS-DIAG-01, 與警告同一次讀取)

    //check, fdOld與fdNew為必須參數, 無效以說明字串回報(不回顯輸入值, R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fdOld, 'fdOld') || chkFsPath(fdNew, 'fdNew')
    if (msgPath) {
        return { error: msgPath }
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業; realpathSync供重疊判定, 取代既存目標時另需readdirSync(目標是否為連結之列舉核對)與rmSync(刪除移開之舊目標)
    let msgDeps = chkFsDeps({ fs, path }, {
        fs: overwrite ? ['statSync', 'lstatSync', 'realpathSync', 'mkdirSync', 'renameSync', 'readdirSync', 'rmSync'] : ['statSync', 'lstatSync', 'realpathSync', 'mkdirSync', 'renameSync'],
        path: ['dirname', 'resolve'],
    })
    if (msgDeps) {
        return { error: msgDeps }
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fdNew, 'fdNew', { path }, true)
    if (msgName) {
        return { error: msgName }
    }

    //check, opt.backupName給了而非函數(第1342項②, 取代時才判定)
    if (backupErr) {
        return { error: backupErr }
    }

    //check, 新路徑為Windows具名管道者不取其狀態(會連上管道並耗用一個連線), 依字面拒收, 先於取原路徑之狀態
    let msgTar = overwrite ? MSG_NEW_KIND : MSG_NEW_EXISTS //依字面拒收者(具名管道、受保護路徑)之訊息
    if (rePipe.test(fdNew)) {
        return { error: msgTar }
    }

    //非同步模式之路徑於第一次等待前定案為絕對路徑(R-FS-CWD-01), 成功訊息、受保護路徑之字面判定與交給opt.backupName者(tarGiven)仍以所給之路徑為準
    let tarGiven = trimSep(fdNew, path)
    let msgDone = 'done: ' + fdNew
    if (!useSync) {
        fdOld = fsPathAbs(fdOld, path)
        fdNew = fsPathAbs(fdNew, path)
    }

    //oldId, 原資料夾之識別(dev與ino; 第805項①, 同fsCopyFolderSafeCore之暫存資料夾): 就位(commit)之每次嘗試前比對, 其間被換成連結、他方之資料夾或檔案者不改名而失敗; 取不到為null(不比對: 改名不刪除內容, 同第802項之裁定)
    //  於判定其為實體資料夾之前即記(判定與記錄為兩次lstat: 記錄後才被換掉者, 判定看到換入者而拒收, 或判定之後被換掉而就位前比對不符; 不留「判定之後、記錄之前」之空窗); Windows具名管道不取狀態(同entryOf, 其後即以非資料夾拒收)
    let oldId = rePipe.test(fdOld) ? null : ownedId(fdOld, fs)

    //check, 原路徑須為既存之實體資料夾(同fsRenameFolderCore之訊息與代碼), 讀不到狀態者為原錯誤(R-FS-STATE-01)
    let eOld = entryOf(fdOld, { fs })
    if (eOld.kind !== 'dir') {
        throw wantErr(eOld, 'folder', 'invalid fdOld: must be an existing folder')
    }

    //check, 新舊路徑相同或互相包含拒收(經實際路徑判定, R-FS-OVERLAP-01之判定): 新路徑在原資料夾內者不得先建其上層, 取代時新路徑包含原資料夾者移開即帶走原資料夾
    //  新路徑為原路徑同一目錄項之另一寫法(如Windows之只差大小寫)者不屬重疊, 直接改名(不依opt.overwrite, 不移開舊目標、不呼叫opt.backupName)
    //  posix之路徑含'..'者先展開為實際位置(同fsCopyFolderCore), 其後皆用之; 新路徑之'..'之前有一段不存在或為檔案者拒收(作業系統到不了, 不可當成尚未建立); 成功訊息仍為所給之路徑
    fdOld = realUpExist(fdOld, { fs, path })
    let tarRaw = trimSep(fdNew, path)
    let code = upCode(tarRaw, { fs, path })
    if (code !== null) {
        return { error: fsStateErr(MSG_NEW_KIND, code) }
    }
    let tar = realUpExist(tarRaw, { fs, path })
    if (isOverlap(fdOld, tar, { fs, path })) {
        let id = sameEntryId(fdOld, tar, true, { fs, path })
        if (id === null) {
            return { error: fsStateErr(MSG_RENAME_OVERLAP, 'EINVAL') }
        }
        yield * renameSameEntrySteps(fdOld, tar, true, id, st)
        return { success: msgDone }
    }

    //check, 受保護路徑(R-FS-PROTECTED-01)不取其狀態, 依字面拒收; 位於重疊判定之後; 展開前後之寫法皆判定(所給者最末段為'..'時, 展開後已看不出)
    if (isProtectedPath(tarGiven) || isProtectedPath(tar)) {
        return { error: msgTar }
    }

    //check, 新路徑已存在: 未同意取代者回錯(同fsRenameFolderCore); 同意取代者須為實體資料夾(連結不取代、不經之寫入, 檔案與特殊項目亦拒收: Windows之rename可把資料夾改名蓋掉既存之檔案)
    let kind = targetKind(tar, { fs })
    let tarErr = (k) => (!overwrite || k === 'dir' ? fsStateErr(MSG_NEW_EXISTS, 'EEXIST') : wantErr({ kind: k }, 'folder', MSG_NEW_KIND)) //入口與就位前之重判共用(就位前其間出現之實體資料夾不取代: 未移開者非本次判定之目標)
    if (kind !== 'none' && (!overwrite || kind !== 'dir')) {
        return { error: tarErr(kind) }
    }

    //tarId, 判定為實體資料夾之既存目標之識別(dev與ino; 第793項): 移開後之清除只刪與之相同者(其間被換成他項者不刪), 取不到為null(不刪, fail-closed)
    let tarId = kind === 'dir' ? ownedId(tar, fs) : null

    //bakPath, opt.backupName所命名之移開位置(第1342項②; 取代既存目標時才呼叫, 回傳值先於任何寫入檢查), ''為現行之暫存名
    let bakPath = ''
    if (kind === 'dir' && backupName) {
        let b = backupPathOf(backupName, tar, { fs, path }, tar === tarRaw ? tarGiven : tar)
        if (b.error) {
            return b
        }
        bakPath = b.bak
    }

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(同R-FS-ATOMIC-01規則1)
    let fd = fsParentDir(tar, { path })
    if (fd !== '') {
        mkdirDeep(fd, fs)
    }

    //commit, 原資料夾改名就位(每次嘗試前重判目標之種類〔第805項②〕並比對原資料夾之識別〔第805項①〕, 不符者不就位); 取代既存目標者先移開舊目標, 就位失敗則移回(移回前比對舊目標之識別並重判目標之種類), 成功後刪除舊目標; 原資料夾於任何失敗路徑皆不刪除
    yield * commitReplaceSteps(fdOld, tar, { exists: kind === 'dir', bakPath, expectId: tarId, fromId: oldId, tarErr }, st)

    return { success: msgDone }
}


/**
 * 後端nodejs重新命名資料夾(rename)，占用類錯誤有上限重試，可選擇整份取代既存之目標資料夾，注入fs版
 *
 * 以rename搬移資料夾，故目標不會是搬移一半之資料夾。新路徑已存在時：opt.overwrite非true回傳error，其訊息為'invalid fdNew: must not already exist'(code：'EEXIST')(同fsRenameFolder)；opt.overwrite為true時，新路徑須為實體資料夾(為檔案、連結(符號連結、junction、掛載點型目錄連結)或特殊項目者回傳error，其訊息為'invalid fdNew: must be a folder or not exist'(code：'ENOTDIR'))，依序：舊目標改名移開至同層之暫存名「目標.行程pid-時間戳base36-隨機4碼.tmp」或opt.backupName所命名者(backup)、原資料夾改名就位(commit)、刪除移開之舊目標(cleanup，同fsDeleteFolderSafeCore之刪除：不進入其內之連結(lstat為資料夾之連結先以rmdirSync只移除該項目)，硬連結只移除名稱，ENOTEMPTY亦重試)；commit失敗時把舊目標改名移回(restore)。backup與commit之間約一次rename之時間目標不存在：對已開啟其內檔案之讀取者無影響，對以路徑存取者有短暫空窗(Node無跨平台之目錄交換)
 *
 * 新舊路徑相同或互相包含(含經連結到達；新路徑尚不存在者以其最近之既存上層判定)回傳error，其訊息為'invalid fdNew: must not be the same as, inside, or contain fdOld'(code：'EINVAL')，先於任何寫入(不先建立位於原資料夾內之上層)
 *
 * fdNew為fdOld同一目錄項之另一寫法者(如Windows之只差大小寫、8.3短名改為長名)不屬重疊而直接改名，不依opt.overwrite：須去尾端分隔字元後之最末段字面不同，且兩者之lstatSync({ bigint: true })之dev與非0之ino相同(取不到ino者依前段拒收)。此時不移開舊目標、不呼叫opt.backupName；改名遇占用類錯誤照下段重試，用盡即回傳error，原資料夾不動
 *
 * Windows下資料夾內有檔被其他行程開著時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，backup、commit、restore、cleanup各步皆重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒)；非占用類錯誤(含跨磁碟之EXDEV，不退回複製加刪除)立即停止不重試。重試用盡即回傳error
 *
 * 任何失敗路徑皆不刪除原資料夾，且目標維持原內容；例外：commit失敗而restore失敗或因識別不符、新路徑已被他方放入項目而不移回時，移開之位置之內容留在其暫存名(不刪除)，目標不存在(或為他方放入之項目)；cleanup失敗時新目標已就位而結果為成功；以上兩種情形結果物件另帶leftovers為[{ fp, error }](fp為殘留之路徑，error不帶路徑)
 *
 * 既存之舊目標於判定為實體資料夾時(移開之前)即以lstatSync({ bigint: true })記其dev與ino；cleanup前(每次嘗試)重取比對：已被他方換成另一項目(dev或ino不同，或已非實體資料夾〔被換成連結(含junction)、檔案等〕；含判定之後、移開之前目標被換掉而移開者為他方之資料夾)者不刪除而記入leftovers，訊息'not removed: the folder was replaced by another entry'；取不到識別(lstatSync拋錯、檔案系統不提供ino)者亦不刪除(fail-closed)而記入leftovers，訊息'not removed: the folder identity is unavailable'。restore亦於每次嘗試之rename前(該次attempt事件之後)重取比對：移開之舊目標已被他方換掉者不移回(他方之項目不搬到目標)而記入leftovers，訊息'not restored: the folder was replaced by another entry'(目標維持不存在，error仍為commit之錯誤)；識別取不到者移回時不比對(改名不刪除任何內容)。原資料夾於入口判定其為實體資料夾之前(緊接其前；Windows具名管道路徑不取狀態)亦以lstatSync({ bigint: true })記其dev與ino(判定之後才被換掉者於就位前比對不符，記錄之後、判定之前被換掉者由判定拒收或於就位前比對不符)，commit之每次嘗試之rename前(該次attempt事件之後)重取比對：其間被他方換成連結(含junction)或他方之資料夾、檔案者不改名而回傳error，其訊息為'not committed: the folder was replaced by another entry'(code：'E_REPLACED')(第805項①，同fsCopyFolderSafe之暫存資料夾；他方之項目留在原路徑，取代時舊目標照常移回)；識別取不到者不比對(照常改名)。commit與restore亦於每次嘗試之rename前以lstatSync重判目標之種類(commit時先於識別之比對，restore時後於之；第805項②)：新路徑於入口檢查之後(含舊目標移開之後)被他方放入項目者不就位，error同入口檢查(opt.overwrite非true或放入者為實體資料夾：'invalid fdNew: must not already exist'，未移開者非本次判定之目標而不取代；opt.overwrite為true而放入者為檔案、連結或特殊項目：'invalid fdNew: must be a folder or not exist')，不重試(Windows之rename可把資料夾改名蓋掉既存之檔案，遇資料夾、junction回EPERM，皆不得當成占用而重試)；restore時新路徑已被他方放入項目者不移回(不蓋掉他方之項目)而記入leftovers，訊息'not restored: the target already exists'。比對與重判只縮小、不能消除路徑式操作之競態(比對、重判與改名、刪除之間)
 *
 * 已知限制：取代時目標之實際路徑之最末段與目標名稱不同者(指向同層他項之掛載點型目錄連結，或以8.3短名指定)另以其上層之列舉(readdirSync之Dirent)核對是否為連結(R-FS-REALDIR-01之單一判定，同fsIsFolder)，上層無法列舉者回傳該錯誤，一般資料夾不列舉；最末段為'.'、'..'或為根之既存目標不移開亦不取代；就位前之重判與rename之間新路徑才出現者，Windows回EPERM(重試時重判即以上述種類訊息失敗)，其他平台之rename可取代空資料夾；舊目標之移開(backup)至本次新取之暫存名，不重判該暫存名(名稱含行程pid、時間與隨機碼)；自動建立之上層資料夾於其後失敗時不移除(同fsWriteTextAtomic)
 *
 * Windows上，fdNew之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fdNew: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fdNew: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fdNew: must not contain a lone surrogate'
 *
 * 非Windows之系統上，fdOld與fdNew之路徑含'..'者以作業系統實際到達之資料夾為準(連結之後之'..'為其所指處之上層)。'..'之前有一段不存在或為檔案者(如'不存在/../a')作業系統到不了，一律拒收而不建立、寫入、改名或刪除任何項目：來源同不存在者，回傳error，其訊息為'invalid fdOld: must be an existing folder'(code：'ENOENT')；目標回傳error，其訊息為'invalid fdNew: must be a folder or not exist'(code：'ENOENT'或'ENOTDIR')。目標之上層尚未建立而不含此種'..'者(如'新夾/子夾')照常建立。注入之opt.path未提供sep者不作本段之處理；注入之opt.fs未提供readlinkSync者，連結之後之'..'仍先依字面消去
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFolderSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdOld 輸入資料夾原本路徑非空字串，必須給定，須為既存之實體資料夾
 * @param {String} fdNew 輸入資料夾更名路徑非空字串，必須給定(尾端之分隔字元不影響)；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、realpathSync(有native者用之；不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤)、mkdirSync、renameSync，opt.overwrite為true時另需readdirSync(以上層之列舉核對目標是否為連結)、rmSync；lstatSync(含以第2參數{ bigint: true }呼叫者)須提供dev與非0之ino(同Node)，否則無從確認移開之舊資料夾或暫存項目仍為本次所建立者，不刪除而列入leftovers，成功之結果亦可能帶leftovers；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} opt.path 輸入注入之path模組，必須給定，須提供dirname、resolve；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing dirname, resolve'
 * @param {Boolean} [opt.overwrite=false] 輸入新路徑已存在時是否整份取代布林值，只有原始布林true才啟用('true'、1、new Boolean(true)等皆視為未給)，預設false
 * @param {Function} [opt.backupName=null] 輸入整份取代時移開舊目標之命名函數(fpTarget)=>備份之檔名，opt.overwrite為true且呼叫時新路徑已是實體資料夾者於任何寫入之前呼叫一次，引數為新路徑(尾端之分隔字元去除)；回傳須為檔名(不含路徑分隔字元，依Windows之嚴格檔名規則，不依執行平台)且該名稱之項目不存在，備份置於目標之同一上層資料夾；目標資料夾名為Windows保留裝置名(如prn)而回傳名亦屬保留裝置名且與目標名不同者，備份名前加'_'(如'prn.bak'實際用'_prn.bak')。非函數者回傳error'invalid opt.backupName: must be a function'，回傳非檔名者(含async函數回傳之Promise，其拒絕標記為已處理)'invalid opt.backupName: must return a file name'，名稱已有項目者'invalid opt.backupName: must return the name of a non-existing entry'，皆不改名；函數拋錯者照錯誤回報；未給(null、undefined)者用現行之暫存名；opt.overwrite非true者不呼叫、不檢查。預設null
 * @param {Number} [opt.retries=3] 輸入各步rename與刪除遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久；重試前之等待為同步阻塞(每一步預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準(opt.path須另提供sep，未提供者不轉換)，leftovers之fp為絕對路徑(opt.backupName仍收所給之寫法)；第一次嘗試仍於呼叫當下執行；等待期間(以opt.overwrite取代者，舊目標已移開而新者尚未就位時)目標短暫不存在，同一行程內之其他程式可見
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync、opt.overwrite為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsRenameFolderSafe] can not rename folder'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'backup'(移開舊目標)、'commit'(就位))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'restore'或'cleanup'，不含殘留之路徑；順序同leftovers，就位失敗而移回亦失敗者，移回之一則先於主錯誤)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(含step、n由1起算；step為'backup'(移開舊目標)、'commit'(原資料夾就位)、'restore'(移回舊目標)、'cleanup'(刪除舊目標))，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'leftover'時為無法移回或無法清除(含step為'restore'或'cleanup'、code)，'done'時為本次呼叫即將回傳(含ok為是否成功、reason：成功為'renamed'(目標原不存在)或'replaced'(已取代既存目標)，失敗為'prepare'(輸入無效、相依缺漏、原路徑非資料夾、重疊、目標已存在或種類不合、上層資料夾無法建立)、'backup'(舊目標無法移開)、'rename'(就位失敗〔含原資料夾已被他方換掉、新路徑於其間被他方放入項目〕而舊目標已移回或原不存在)、'restore'(就位失敗而舊目標無法移回、已被他方換掉或新路徑已被他方放入項目而不移回))
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，提供鍵success代表成功訊息'done: <fdNew>'(同fsRenameFolder)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，不帶輸入值；種類不合、已存在、重疊、其間被換掉等為帶code之Error物件(各代碼見README之代碼表)；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串)；有殘留時另帶leftovers為[{ fp, error }]；leftovers各項之error亦為帶code之Error物件(如已被他方換掉為'E_REPLACED'，取不到識別為'E_NO_ID'，目標已被他方放入項目為'EEXIST')；fdNew為受保護路徑(根、磁碟根、最末段為'.'或'..'等)或Windows具名管道者不取其狀態，以目標已存在(opt.overwrite非true)或種類不合之同一訊息之說明字串回傳；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsRenameFolderSafe
 *
 */
function fsRenameFolderSafeCore(fdOld, fdNew, opt = {}) {
    return runCore(fdOld, fdNew, opt, null)
}


//runCore, fsRenameFolderSafeCore與fsRenameFolderSafe之本體(不拋錯; 錯誤轉為結果物件、通知done與opt.useSync之執行皆見runWork; 無暫存資料夾: 原資料夾不刪除): fixed為對外函數固定之{ fs, path }(不讀opt之fs、path; Core為null)
function runCore(fdOld, fdNew, opt, fixed) {
    return runWork(work, fdOld, fdNew, opt, fixed)
}


export { runCore }
export default fsRenameFolderSafeCore
