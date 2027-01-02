import fsParentDir from './_fsParentDir.mjs'
import { mkdirDeep } from './fsCreateFolderCore.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import { statOrNull, fileId, isProtectedFilePath } from './_fsLink.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { BUSY_CODES, codeOnce, busySteps, readCoreOpt, entryOf, wantErr, targetKind, followTarget, FOLLOW_FS, FOLLOW_PATH, sameEntryId, renameSameEntrySteps, backupPathOf, commitReplaceSteps, runWork } from './_fsSafe.mjs'


//固定訊息(不帶路徑): 新路徑已存在而未同意取代(或覆蓋退路就位前其間出現一般檔案)、新路徑之種類不合(入口與就位前之重判共用); nm為訊息所用之參數名稱(opt.nameNew, 預設'fpNew')
let msgNewExistsOf = (nm) => `invalid ${nm}: must not already exist`
let msgNewKindOf = (nm) => `invalid ${nm}: must be a file or not exist`


//isFileTarget, 覆蓋退路移開前重判目標仍為一般檔案(改名蓋掉資料夾亦回EPERM, 不得移開資料夾); 取不到狀態者為否(照原錯誤回報)
function isFileTarget(fp, fs) {
    try {
        return targetKind(fp, { fs }) === 'file'
    }
    catch (err) {
        return false
    }
}


//work, 改名主流程之步驟(產生器, 見runWork), 成功回傳結果物件, 失敗拋錯(輸入無效回結果物件), 由runWork統一轉為結果物件與收尾
function* work(fpOld, fpNew, opt, st, fixed) {

    //opt, 經readCoreOpt(不拋錯; opt非一般物件或不可讀者各鍵視為未給, V4丙; fixed為對外函數固定之{ fs, path }, Core為null)
    let { fs, path, trace, retries, overwrite, useBackupFallback, backupFallbackCodes, backupName, backupErr, useSync, dctx, followLink, nameOld, nameNew } = readCoreOpt('fsRenameFileSafe', opt, fixed, true, true, false, true, true, { nameOld: 'fpOld', nameNew: 'fpNew' })
    let follow = overwrite && followLink //目標為連結即已存在, 未同意取代者不解析(照既有回已存在)
    st.useSync = useSync
    st.fs = fs
    st.trace = trace
    st.retries = retries
    st.dctx = dctx //診斷出口之快照(R-FS-DIAG-01, 與警告同一次讀取)

    //check, fpOld與fpNew為必須參數, 無效以說明字串回報(不回顯輸入值, R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpOld, nameOld) || chkFsPath(fpNew, nameNew)
    if (msgPath) {
        return { error: msgPath }
    }

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 於全部路徑之有效性檢查之後、相依檢查與任何查詢、建立資料夾之前; 訊息不依opt.overwrite(原fpNew以分隔字元結尾者經targetKind判為不存在而先建上層資料夾, Windows之rename把'a.txt/'當成a.txt)
    if (isProtectedFilePath(fpOld)) {
        return { error: `invalid ${nameOld}: must be a file path` }
    }
    if (isProtectedFilePath(fpNew)) {
        return { error: `invalid ${nameNew}: must be a file path` }
    }

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業; 開啟覆蓋退路而取代既存目標時另需unlinkSync(刪除移開之舊目標), 跟進連結者另需解析連結之方法與path
    let needFs = ['statSync', 'lstatSync', 'mkdirSync', 'renameSync', ...(overwrite && useBackupFallback ? ['unlinkSync'] : []), ...(follow ? FOLLOW_FS : [])]
    let msgDeps = chkFsDeps({ fs, path }, follow ? { fs: needFs, path: FOLLOW_PATH } : { fs: needFs })
    if (msgDeps) {
        return { error: msgDeps }
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fpNew, nameNew, { path })
    if (msgName) {
        return { error: msgName }
    }

    //check, opt.backupName給了而非函數(第1342項②, 取代時才判定)
    if (backupErr) {
        return { error: backupErr }
    }

    //非同步模式之路徑於第一次等待前定案為絕對路徑(R-FS-CWD-01), 成功訊息與交給opt.backupName者維持所給之路徑
    let fpGiven = fpNew
    let msgDone = 'done: ' + fpNew
    if (!useSync) {
        fpOld = fsPathAbs(fpOld, path)
        fpNew = fsPathAbs(fpNew, path)
    }

    //check, 原路徑須為既存之一般檔案(同fsRenameFileCore之訊息與代碼; 連結不算檔案), 讀不到狀態者為原錯誤(R-FS-STATE-01)
    let eOld = entryOf(fpOld, { fs })
    if (eOld.kind !== 'file') {
        throw wantErr(eOld, 'file', `invalid ${nameOld}: must be an existing file`)
    }

    //tar, 實際就位之位置: 跟進連結而fpNew為連結者為其所指之位置(連結本身保留, 同_fsWriteAtomic), 其餘即fpNew; 解不出者(循環等)照連結拒收
    let tar = fpNew
    if (follow) {
        tar = followTarget(fpNew, { fs, path })
        if (tar === null) {
            return { error: wantErr({ kind: 'link' }, 'file', msgNewKindOf(nameNew)) }
        }
        let msgTar = chkFsWinName(tar, nameNew, { path })
        if (msgTar) {
            return { error: msgTar }
        }
    }

    //check, 新路徑已存在: 未同意取代者回錯(同fsRenameFileCore); 同意取代者須為一般檔案(含他檔之硬連結: 改名只取代此一目錄項, 其他硬連結維持舊內容), 且不可與原路徑為同一檔(同一路徑、或其硬連結: 各平台之rename結果不同)
    let kind = targetKind(tar, { fs })
    let idOld = null //原檔與既存目標之識別(覆蓋退路就位、移回與清除前比對)
    let idTar = null
    let bakPath = '' //opt.backupName所命名之移開位置, ''為現行之暫存名
    if (kind !== 'none') {

        //ss, 原檔與既存目標之狀態, 同一目錄項、同一檔判定與清除前比對用同一次取得之值(檢查之值即使用之值: 其後換入之他方檔案不當成移開之舊目標而刪除)
        let ss = null
        if (overwrite && kind === 'file') {
            ss = [fpOld, tar].map((p) => statOrNull(p, { fs }, { bigint: true }))
            idOld = fileId(ss[0])
            idTar = fileId(ss[1])
        }

        //id, 新路徑為原路徑同一目錄項之另一寫法(如Windows之只差大小寫)者直接改名(不依opt.overwrite, 不呼叫opt.backupName、不走覆蓋退路); 經連結解出者不屬改名寫法, 照下方之同一檔拒收
        let id = kind === 'file' && tar === fpNew ? sameEntryId(fpOld, fpNew, false, { fs, path }, ss) : null
        if (id !== null) {
            yield * renameSameEntrySteps(fpOld, fpNew, false, id, st)
            return { success: msgDone }
        }

        if (!overwrite) {
            return { error: fsStateErr(msgNewExistsOf(nameNew), 'EEXIST') }
        }
        if (kind !== 'file') {
            return { error: wantErr({ kind }, 'file', msgNewKindOf(nameNew)) }
        }
        if (idOld !== null && idOld === idTar) {
            return { error: fsStateErr(`invalid ${nameNew}: must not be the same file as ${nameOld}`, 'EINVAL') }
        }
        if (backupName) {
            let b = backupPathOf(backupName, tar, { fs, path }, tar === fpNew ? fpGiven : tar) //先於任何寫入檢查回傳值(直接改名成功而不用到亦同)
            if (b.error) {
                return b
            }
            bakPath = b.bak
        }
    }

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(同R-FS-ATOMIC-01規則1)
    let fd = fsParentDir(tar, { path })
    if (fd !== '') {
        mkdirDeep(fd, fs)
    }

    //renameSync, 占用類錯誤重試, 其餘錯誤(含跨磁碟之EXDEV)立即停止; 用盡即失敗, 原檔不動
    st.why = 'rename'
    try {
        yield * busySteps(() => {
            //非同步模式於重試之等待期間, 同一行程內之其他程式可建立目標, 未同意取代者每次嘗試重判; 同步模式不讓出(他行程之競態見JSDoc之已知限制)
            if (!useSync && !overwrite && targetKind(tar, { fs }) !== 'none') {
                throw fsStateErr(msgNewExistsOf(nameNew), 'EEXIST')
            }
            fs.renameSync(fpOld, tar)
        }, { retries, trace: st.trace, step: 'commit' })
        st.why = 'renamed'
    }
    catch (err) {
        //覆蓋退路(第1342項①, 只有opt.useBackupFallback為true才走; 未開啟者照原錯誤回報, 目標全程存在): 取代既存之目標檔而重試用盡且為占用類者(Windows上目標被以一般方式開著〔共用刪除〕或唯讀時rename回EPERM, 重試無用), 移開目標→原檔就位→刪除移開者, 就位失敗即移回(同fsRenameFolderSafeCore之commitReplace)
        //  opt.backupFallbackCodes之錯誤碼亦走退路(只擴大不取代占用類; 非占用類不經重試即到此); kind為'file'即已同意取代(未同意者入口已回錯); 目標於其間換成他種項目者不移開
        let code = codeOnce(err)
        if (!(useBackupFallback && kind === 'file' && (BUSY_CODES.includes(code) || backupFallbackCodes.includes(code)) && isFileTarget(tar, fs))) {
            throw err
        }
        yield * commitReplaceSteps(fpOld, tar, { isDir: false, exists: true, bakPath, expectId: idTar, fromId: idOld, tarErr: (k) => (k === 'file' ? fsStateErr(msgNewExistsOf(nameNew), 'EEXIST') : wantErr({ kind: k }, 'file', msgNewKindOf(nameNew))) }, st)
    }

    return { success: msgDone }
}


/**
 * 後端nodejs重新命名檔案(rename)，占用類錯誤有上限重試，可選擇取代既存之目標檔，注入fs版
 *
 * 以rename搬移目錄項，故不會出現半份之目標檔；opt.overwrite為true時以rename取代既存之目標檔(取代目錄項而非就地覆寫：目標原為他檔之硬連結者，其他硬連結維持舊內容)
 *
 * fpNew已存在時：opt.overwrite非true回傳error，其訊息為'invalid fpNew: must not already exist'(code：'EEXIST')(同fsRenameFile)；opt.overwrite為true時，fpNew須為一般檔案，為資料夾、連結(符號連結、junction、掛載點型目錄連結；不取代連結本身亦不經之寫入)或特殊項目者回傳error，其訊息為'invalid fpNew: must be a file or not exist'(code：資料夾為'EISDIR'，連結與特殊項目為'EINVAL')，與fpOld為同一檔(dev與ino相同：同一路徑、或其硬連結)者回傳error，其訊息為'invalid fpNew: must not be the same file as fpOld'(code：'EINVAL')，皆不改名
 *
 * fpNew為fpOld同一目錄項之另一寫法者(如Windows之只差大小寫、8.3短名改為長名)直接改名，不依opt.overwrite：須最末段字面不同，兩者之lstatSync({ bigint: true })之dev與非0之ino相同，且硬連結數為1(大於1者可能是另一名稱之硬連結，分不出即依前段拒收；取不到ino者亦同)。此時不移開舊目標、不走覆蓋退路、不呼叫opt.backupName；改名遇占用類錯誤照下段重試，用盡即回傳error，原檔不動
 *
 * Windows下目標檔或原檔被其他行程以不允許更名之方式開著時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒)；非占用類錯誤(含跨磁碟之EXDEV，不退回複製加刪除)立即停止不重試。重試用盡即回傳error，原檔與目標檔皆不動(下述覆蓋退路開啟者除外)
 *
 * 覆蓋退路(預設關閉，只有opt.useBackupFallback為原始布林true才走；關閉時以rename原子取代，目標全程存在，重試用盡即回傳error)：opt.overwrite為true、呼叫時fpNew已是一般檔案、重試用盡且為占用類錯誤(Windows上目標被其他行程以一般方式〔允許刪除共用〕開著、或目標為唯讀時，rename回EPERM而重試無用；或錯誤碼在opt.backupFallbackCodes內)、且目標仍為一般檔案者，依序：目標改名移開至同層之暫存名「目標.行程pid-時間戳base36-隨機4碼.tmp」(或opt.backupName所命名者，backup)、原檔改名就位(commit)、刪除移開之舊目標(cleanup)；commit失敗時把舊目標改名移回(restore)。同fsRenameFolderSafeCore之取代機制，各步皆重試至多opt.retries次。backup與commit之間約一次rename之時間目標不存在。目標被以不允許更名之方式開著(獨占)者backup即失敗，兩檔皆不動
 *
 * 覆蓋退路之任何失敗路徑皆不遺失目標：backup失敗時兩檔皆不動；commit失敗時舊目標移回原名；移回失敗、或因識別不符、新路徑已被他方放入項目而不移回時，舊目標留在移開之位置(不刪除)，結果物件之leftovers記其路徑；cleanup失敗時新內容已就位而結果為成功，舊目標留在移開之位置，結果物件之leftovers記其路徑。移開之舊目標於清除與移回前比對判定種類時所記之dev與ino，原檔於就位前亦比對，已被他方換掉者不刪除、不移回、不就位(訊息'not committed: the file was replaced by another entry'、'not restored: the file was replaced by another entry'；清除時不刪者記入leftovers，訊息'not removed: the temporary file was replaced by another entry'，取不到識別者'not removed: the temporary file identity is unavailable')；就位前與移回前另重判目標之種類，目標於其間被他方放入項目者不就位、不移回(移回者記'not restored: the target already exists')
 *
 * 已知限制：檢查fpNew不存在之後、rename之前被他方建立之檔，rename依作業系統直接取代(Node無排他之rename，同fsRenameFile)；有其他硬連結之檔案只改大小寫者以已存在或同一檔拒收；自動建立之上層資料夾於其後失敗時不移除(同fsWriteTextAtomic)
 *
 * Windows上，fpNew之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpNew: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpNew: must be a file path'，上層資料夾名之訊息為'invalid fpNew: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpNew: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpOld 輸入檔案原本路徑非空字串，必須給定，須為既存之一般檔案(以lstatSync判定，連結不算檔案)
 * @param {String} fpNew 輸入檔案更名路徑非空字串，必須給定；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、mkdirSync、renameSync，opt.overwrite與opt.useBackupFallback皆為true時另需unlinkSync(刪除覆蓋退路移開之舊目標)；lstatSync(含以第2參數{ bigint: true }呼叫者)須提供dev、非0之ino與nlink(同Node)，否則無從判定新舊路徑是否為同一檔或同一目錄項，亦無從確認移開之舊目標仍為本次所移開者，不刪除而列入leftovers，成功之結果亦可能帶leftovers；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(同fsWriteTextAtomicCore)
 * @param {Boolean} [opt.overwrite=false] 輸入fpNew已存在時是否取代布林值，只有原始布林true才啟用('true'、1、new Boolean(true)等皆視為未給)，預設false
 * @param {Boolean} [opt.followLink=false] 輸入fpNew為連結時是否取代其所指之檔布林值，只有原始布林true才生效，僅於opt.overwrite為true時有作用，預設false(連結一律回傳error)；生效時連結本身保留，fpOld改名至其所指之位置，success仍以所給之fpNew呈現：①所指尚不存在(懸空)者即改名至該位置；②連結循環、解析途中無權限者回傳error，其訊息為'invalid fpNew: must be a file or not exist'(code：'EINVAL')；③所指為資料夾者同訊息(code：'EISDIR')；④所指即fpOld者回傳error，其訊息為'invalid fpNew: must not be the same file as fpOld'(code：'EINVAL')；⑤所指與fpOld不在同一磁碟區者同一般改名(錯誤碼EXDEV，不退回複製)；連結於呼叫之初解析一次；fpOld為連結者不受本鍵影響(仍回傳error)；此時opt.fs須另提供realpathSync、readlinkSync，opt.path須提供resolve、dirname、basename、join
 * @param {String} [opt.nameOld='fpOld'] 輸入訊息內fpOld之參數名稱，供使用端以自己之參數名回報，不影響判定；淨化同chkPath(控制字元、零寬與方向控制字元換成?，至多64字元)，非非空字串者視為未給，預設'fpOld'
 * @param {String} [opt.nameNew='fpNew'] 輸入訊息內fpNew之參數名稱，同opt.nameOld，預設'fpNew'
 * @param {Boolean} [opt.useBackupFallback=false] 輸入是否開啟覆蓋退路布林值(目標移開→原檔就位→刪除移開者，見上述覆蓋退路)，只有原始布林true才開啟('true'、1、new Boolean(true)等皆視為未給)，僅於opt.overwrite為true時有作用，預設false(維持rename之原子取代：目標全程存在，重試用盡即回傳error，原檔與目標檔皆不動)
 * @param {Array} [opt.backupFallbackCodes=[]] 輸入覆蓋退路另容許之錯誤碼非空字串陣列(如['EEXIST'])：rename失敗之錯誤碼屬占用類(EPERM、EBUSY、EACCES)或在此清單內者才走覆蓋退路(其餘條件不變)；清單內之非占用類錯誤不重試即走退路。只擴大不取代占用類，僅於opt.useBackupFallback開啟時有作用；陣列於入口取副本；非陣列或含非非空字串元素者視為未給(opt.debug為true時警告)，預設[]
 * @param {Function} [opt.backupName=null] 輸入覆蓋退路移開舊目標時之命名函數(fpTarget)=>備份之檔名，opt.overwrite與opt.useBackupFallback皆為true且呼叫時fpNew已是一般檔案者於任何寫入之前呼叫一次(直接改名成功而未用到亦同)，引數為fpNew；回傳須為檔名(不含路徑分隔字元，依Windows之嚴格檔名規則，不依執行平台)且該名稱之項目不存在，備份置於fpNew之同一上層資料夾；目標之檔名為Windows保留裝置名(如con.zip、aux)而回傳名亦屬保留裝置名且與目標名不同者，備份名前加'_'(如'con.zip.bak'實際用'_con.zip.bak')。非函數者回傳error'invalid opt.backupName: must be a function'，回傳非檔名者(含async函數回傳之Promise，其拒絕標記為已處理)'invalid opt.backupName: must return a file name'，名稱已有項目者'invalid opt.backupName: must return the name of a non-existing entry'，皆不改名；函數拋錯者照錯誤回報；未給(null、undefined)者用現行之暫存名；opt.overwrite或opt.useBackupFallback非true者不呼叫、不檢查(給了亦忽略)。預設null
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久；重試前之等待為同步阻塞(預設之3次合計約0.3秒)，主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試(以其shouldRetry判定回傳之error)，或給opt.useSync為false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，預設true；給了而不是布林值或讀取拋錯者視為未給(opt.debug為true時警告一次)。true者直接回傳結果物件，重試前之等待阻塞主執行緒；false者回傳Promise，resolve與同步模式相同之結果物件(任何失敗皆不reject)，重試前之等待使用計時器而不阻塞，次數、間隔與事件皆同。false者opt於呼叫當下讀取完畢，相對路徑以呼叫當時之工作目錄為準(opt.path須提供resolve與sep，未提供者不轉換)，leftovers之fp為絕對路徑(opt.backupName仍收所給之寫法)；第一次嘗試仍於呼叫當下執行；等待期間(以opt.useBackupFallback移開舊檔而新者尚未就位時)目標短暫不存在，同一行程內之其他程式可見
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.useSync、opt.overwrite、opt.followLink、opt.useBackupFallback、opt.backupFallbackCodes為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：失敗時(Node原生錯誤被改為固定詞彙時，不需opt.debug)以(label, { errType, errCode }, detail)呼叫(同getDiag；funLog帶noDetail===true者只以(label, { errType, errCode })呼叫)：label為'[wsemi fsRenameFileSafe] can not rename file'，detail為{ step, err }，step為失敗之步驟('prepare'(入口之判定、上層資料夾之建立)、'backup'(覆蓋退路移開舊目標)、'commit'(改名、覆蓋退路就位))，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；結果物件之leftovers每一項(其error為Node原生錯誤被改為固定詞彙者)另各呼叫一次，detail為{ step, err }(step為'restore'或'cleanup'，不含殘留之路徑；順序同leftovers，就位失敗而移回亦失敗者，移回之一則先於主錯誤)；opt.debug之警告以(msg, { fn, reason, key })呼叫(第2引數帶reason者為警告、帶errType者為診斷)；給予時皆只交給它而不寫console，未給則診斷不輸出(opt.logDetail為true者除外)、警告寫console.warn；每次失敗只呼叫一次，於檔案作業與清除完成、結果物件定稿之後(回傳前)依序呼叫，其副作用不影響同次之結果；回傳值不受其拋錯或回傳之Promise影響；與opt.logDetail、opt.debug於入口同一次讀取(每鍵只讀一次，警告與診斷共用)，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之診斷細節布林值(經getDiag之出口，label與detail同opt.funLog之診斷)，須為true才生效(給了opt.funLog者只交給opt.funLog)，入口取快照，預設false(未給opt.funLog時靜默)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(含step、n由1起算；step為'commit'(改名、覆蓋退路就位)、'backup'(移開舊目標)、'restore'(移回舊目標)、'cleanup'(刪除舊目標))，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'leftover'時為無法移回或無法清除(含step為'restore'或'cleanup'、code)，'done'時為本次呼叫即將回傳(含ok為是否成功、reason：成功為'renamed'(直接改名)或'replaced'(經覆蓋退路取代既存目標)，失敗為'prepare'(輸入無效、相依缺漏、原檔非檔案、目標已存在或種類不合、上層資料夾無法建立)、'backup'(舊目標無法移開)、'rename'(非占用類錯誤、占用類用盡，或覆蓋退路就位失敗而舊目標已移回)、'restore'(覆蓋退路就位失敗而舊目標無法移回))
 * @returns {Object|Promise} 回傳結果物件(opt.useSync為false者回傳Promise，resolve同一結果物件，不reject)，提供鍵success代表成功訊息'done: <fpNew>'(同fsRenameFile)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，如'invalid <參數名>: must be a non-empty string'，不帶輸入值；種類不合、已存在、同一檔、其間被換掉等為帶code之Error物件(各代碼見README之代碼表)；fpOld、fpNew以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集)不查狀態即為'invalid fpOld: must be a file path'或'invalid fpNew: must be a file path'(依fpOld、fpNew序；不依存在與否、不依opt.overwrite；於路徑之有效性檢查之後、相依檢查與建立資料夾之前)；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串)；有殘留時另帶leftovers為[{ fp, error }](fp為殘留之路徑，error不帶路徑)；leftovers各項之error亦為帶code之Error物件(如已被他方換掉為'E_REPLACED'，取不到識別為'E_NO_ID'，目標已被他方放入項目為'EEXIST')；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsRenameFileSafe
 *
 */
function fsRenameFileSafeCore(fpOld, fpNew, opt = {}) {
    return runCore(fpOld, fpNew, opt, null)
}


//runCore, fsRenameFileSafeCore與fsRenameFileSafe之本體(不拋錯; 錯誤轉為結果物件、通知done與opt.useSync之執行皆見runWork): fixed為對外函數固定之{ fs, path }(不讀opt之fs、path; Core為null)
function runCore(fpOld, fpNew, opt, fixed) {
    return runWork(work, fpOld, fpNew, opt, fixed)
}


export { runCore }
export default fsRenameFileSafeCore
