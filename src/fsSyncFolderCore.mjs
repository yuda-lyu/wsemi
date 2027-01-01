import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import size from 'lodash-es/size.js'
import strleft from './strleft.mjs'
import strdelleft from './strdelleft.mjs'
import ltdtDiffByKey from './ltdtDiffByKey.mjs'
import pmSeries from './pmSeries.mjs'
import delay from './delay.mjs'
import fsCopyFileCore from './fsCopyFileCore.mjs'
import fsDeleteFileCore from './fsDeleteFileCore.mjs'
import fsCopyFolderCore from './fsCopyFolderCore.mjs'
import fsDeleteFolderCore from './fsDeleteFolderCore.mjs'
import fsTreeFolderCore from './fsTreeFolderCore.mjs'
import fsTreeFolderWithHashCore from './fsTreeFolderWithHashCore.mjs'
import fsGetFileBasicHashCore from './fsGetFileBasicHashCore.mjs'
import { fsStateErr, isStateErr } from './_fsErrMsg.mjs'
import { fsErrRej } from './_toResultError.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import { entryOf, wantErr, GONE_KEY, SKIP_KEY, LINK_KEY, goneErr, listedReader, codeOf } from './_fsSafe.mjs'
import { ATOMIC_KEY } from './_fsCopyAtomic.mjs'
import { ANY_CWD_KEY } from './_fsHoldsCwd.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import chkHashType from './_chkHashType.mjs'
import isPathInside from './_isPathInside.mjs'
import { MSG_SYNC_TAR_LINK, MSG_SYNC_SRC_LINK, MSG_COPY_TAR_LINK, MSG_COPY_SRC_LINK, MSG_COPY_SRC_FILE, isMissing, statOrNull, kindByLstat, fileId, copyTarOf } from './_fsLink.mjs'
import { winNameKey } from './_fsParentDir.mjs'
import { MSG_SYNC_OVERLAP, MSG_COPY_OVERLAP, isOverlap } from './_fsOverlap.mjs'
import { realUpExist, upCode } from './_fsUpSeg.mjs'


//MSG_FD, fsTreeFolderCore與fsTreeFolderWithHashCore於資料夾不是資料夾(含列舉前被移除或替換)時之訊息, 轉為本函數之參數名
let MSG_FD = 'invalid fd: must be an existing folder'


//MSG_SRC_CHANGED, 來源於同步途中變動(將刪除之項目於刪除前之重新列舉中又在, 或將計算雜湊或複製之檔案已不在、已不是檔案)
let MSG_SRC_CHANGED = 'invalid fdSrc: must not change during the sync'


//N_RELIST、MAX_RELIST、MS_RELIST, 刪除前重新列舉來源須有之有效次數(連同首次列舉共3次)、至多次數(途中有項目消失之一次不算數)與每次之前所等待之毫秒(R-FS-LIST-01規則8)
let N_RELIST = 2
let MAX_RELIST = 5
let MS_RELIST = 30


/**
 * 後端nodejs針對新舊資料夾進行差異同步
 *
 * 比對之相對路徑僅於opt.path.sep為反斜線(Windows)時把反斜線換成'/'；其他平台之反斜線為合法之檔名字元，照原樣比對、刪除與寫入
 * 任何刪除與寫入之前先以實際路徑(opt.fs.realpathSync.native，未提供native者用realpathSync；目標尚不存在者取其最近之既存上層)判定來源與目標：兩者相同或互相包含(含經連結、大小寫不同寫法等到達)即reject訊息為'invalid fdTar: must not be the same as, inside, or contain fdSrc'之Error(code為'EINVAL'，不帶輸入值)；判定所需之讀取出錯(路徑不存在除外；上層資料夾屬性不可讀者改以實際路徑字串比對)即reject該錯誤
 * 目標資料夾存在而做差異同步時，將刪除與寫入之路徑字串須嚴格位於目標資料夾內(以opt.path.relative核對，不得為目標資料夾本身、其外或另一磁碟機)，任一不合即reject訊息為'invalid sync target: must be strictly inside fdTar'之Error(code為'EINVAL'，不帶輸入值)，此次不做任何刪除與寫入
 * 寫入與刪除不經過目標資料夾內之連結：本次要刪除與寫入之各目標路徑，自目標資料夾之下一段起以opt.fs.lstatSync逐段判定，任一段(含目標本身)為連結(符號連結、Windows之junction)即reject訊息為'invalid sync target: must not be or cross a link inside fdTar'之Error(code為'EINVAL'，不帶輸入值)，此次不做任何刪除與寫入；目標資料夾本身(使用者指定之路徑)為連結者允許，不在判定範圍
 * 目標為既存之檔案、特殊項目或懸空之連結者，於讀取來源之前即reject訊息為'invalid fdTar: must be a folder or not exist'之Error(code為'ENOTDIR')，來源為空資料夾時亦同
 *
 * 目標不存在或本身為指向資料夾之連結時整份複製(不刪除目標多出之項目)：寫入前先走訪來源，來源任一層含連結即reject訊息為'invalid fdSrc: must not contain a link'之Error(code為'EINVAL')，寫入目標之對應路徑(目標資料夾本身除外)含連結即reject同上之目標訊息，皆不做任何寫入；複製期間每次建資料夾與寫檔前再判定一次且不建立任何連結，此時才發現者亦reject(已寫入目標內之項目保留)
 * 差異同步亦拒收含連結之來源：列舉來源後、雜湊與任何刪除寫入之前逐項判定，任一層含連結即reject同上之來源訊息
 * 目標端之檔案連結沿列舉雜湊之既有行為reject
 * 同一檔(以dev與ino比對，{ bigint: true })：覆寫既存目標檔之前，目標與來源為同一檔(不論連結數，含經不同路徑到達者)時不寫入，視為已同步(兩分支皆然)；差異同步列為多出而要刪除之目標項目，與來源資料夾本身或來源任一項目為同一檔者(含來源檔之硬連結)，及目標內含有該等項目之資料夾皆不刪除；差異同步不寫入之檔與不刪除之項目皆不計入回傳之是否同步(整份複製分支成功即回true)；注入之opt.fs取不到ino(未回傳或為0)者無法判定，照常寫入與刪除；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為不寫入、不刪除)。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫、不刪
 * 寫入之每一檔(整份複製與差異同步皆然)先寫至與目標檔同資料夾之暫存檔(名稱以'.tmp'結尾，不與來源同層之項目同名)，讀寫兩端皆關閉後才改名取代目標檔：來源開不起來、讀到一半失敗或途中消失者，該目標檔之前次內容逐位元組不變，暫存檔清除並reject。故寫入之目標檔一律成為新檔(檔案識別碼、建立時間、權限、擁有者與ACL依新檔)，不保留原目標檔者；目標檔原為硬連結(連結數大於1)者，其他硬連結之內容與屬性不變，原唯讀者亦被取代；連結數為1之唯讀目標檔於Windows不能取代而reject
 * 目標檔被其他程式開啟而不能改名者(Windows之EPERM、EBUSY、EACCES)，重試至多3次，第n次重試前等待50*n毫秒(不阻塞事件迴圈)，仍失敗即reject，不改為直接覆寫；已完成之刪除與寫入不復原
 * 程式被強制終止而留下之暫存檔，於下一次差異同步時當成目標多出之項目移除；整份複製(目標不存在或本身為連結者)不移除目標多出之項目，故不清除
 * 連結之判定以opt.fs.lstatSync之isSymbolicLink()為準，判定回非'ENOENT'、'ENOTDIR'之錯誤即reject
 *
 * Windows上，fdTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject說明字串'invalid fdTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fdTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fdTar: must not contain a lone surrogate'
 *
 * 非Windows之系統上，fdSrc與fdTar之路徑含'..'者以作業系統實際到達之資料夾為準(連結之後之'..'為其所指處之上層)。'..'之前有一段不存在或為檔案者(如'不存在/../a')作業系統到不了，一律拒收而不建立、寫入、改名或刪除任何項目：來源同不存在者，reject之訊息為'invalid fdSrc: must be an existing folder'(code：'ENOENT')；目標reject之訊息為'invalid fdTar: must be a folder or not exist'(code：'ENOENT'或'ENOTDIR')。目標之上層尚未建立而不含此種'..'者(如'新夾/子夾')照常建立。注入之opt.fs未提供readlinkSync者，連結之後之'..'仍先依字面消去
 *
 * 相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsSyncFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdSrc 輸入來源資料夾字串
 * @param {String} fdTar 輸入目標資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、mkdirSync、readdirSync、createReadStream、createWriteStream、renameSync(暫存檔之就位)、unlinkSync、rmSync、realpathSync(有native者用之；不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤)(刪除目標多出之項目先於複製，故須於第一個刪除或複製之前齊備)；串流關閉之表示方式同fsCopyFolderCore('close'事件或closed屬性)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值，先於任何複製與刪除)
 * @param {Object} opt.path 輸入path物件，須提供resolve、dirname、join、basename、relative、isAbsolute與非空字串sep；缺漏同opt.fs，reject說明字串'invalid opt.path: must be an object providing …'
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash；缺漏同opt.fs，reject說明字串'invalid opt.crypto: must be an object providing createHash'
 * @param {String} [opt.type='md5'] 輸入計算HASH方法字串，預設'md5'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設；入口檢查先於任何複製與刪除，且目標資料夾不存在而整份複製(不經雜湊)時亦檢查，同一函數所有路徑一致
 * @param {Array} [opt.keepNames=[]] 輸入差異同步時不刪除之名稱字串陣列，預設[]：目標資料夾第1層中名稱在此清單內而來源沒有同名項目者(資料夾含其內全部項目)不刪除，亦不列舉其內容；來源有同名者照常同步；名稱之比對依opt.path.sep(反斜線者為Windows，不分大小寫；其他逐字元)；各元素須為單一段名稱(非空字串，不含路徑分隔字元與NUL字元，不為'.'或'..')，給了而非字串陣列或任一元素不合即reject說明字串(如'invalid opt.keepNames[0]: must be a single name without path separators, not '.' or '..''，不帶輸入值)，先於任何刪除與寫入，整份複製時亦檢查
 * @returns {Promise} 回傳Promise，resolve回傳是否有進行同步的布林值，成功與失敗皆於所讀寫之檔案關閉後才落定(R-FS-STREAM-DONE-01；沒有檔案需要複製者亦同)，故可立即改名、刪除目標資料夾，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如來源資料夾不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；來源不是資料夾時reject訊息為'invalid fdSrc: must be an existing folder'之Error，不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR'；讀不到來源或目標之狀態、列舉或讀檔失敗(如無權限、同時開啟之檔案過多)，與複製失敗、刪除目標內多出之檔案或資料夾失敗者，reject訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(不帶路徑)，讀不到者不當成不存在；差異同步於前置檢查之後、列舉之前，來源或目標資料夾被移除或替換(列舉內之第二道檢查失敗)時，分別reject訊息為'invalid fdSrc: must be an existing folder'、'invalid fdTar: must be an existing folder'之Error(code同上依當時之種類)，此次不做任何刪除與寫入；列舉來源或目標時須進入之子資料夾讀不到(如EPERM)者，此次亦不做任何刪除與寫入(當成空資料夾者會刪除目標內之對應項目)，來源之項目於列舉途中消失者，reject訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，來源之檔案於計算雜湊途中消失或換成資料夾者，reject訊息為'invalid fdSrc: must not change during the sync'、code為'ENOENT'或'EISDIR'之Error，皆不視同來源沒有，此次不做任何刪除與寫入；目標內有多出之項目將刪除時，於刪除之前再列舉來源兩次(連同首次共三次，每次之前等待30毫秒，不計算雜湊)，任一次見到將刪除之項目(如他程式移開後放回；首次列舉所無而只差大小寫者亦同)即reject訊息為'invalid fdSrc: must not change during the sync'、code為'EBUSY'之Error，將刪除之項目或其上下層於重新列舉途中消失者reject訊息為'operation failed (code ENOENT)'之Error；其他項目於重新列舉途中消失者，該次不算數而再列舉，重新列舉合計至多5次，有效者仍不足兩次即reject訊息為'operation failed (code ENOENT)'之Error；將寫入之檔案於最後一次重新列舉時已不在來源內者，reject訊息為'invalid fdSrc: must not change during the sync'、code為'ENOENT'之Error；以上皆不做任何刪除與寫入，可稍後再試；三次列舉時皆不在來源內者視為來源已刪除，故他程式反覆以「先刪除再重建」存檔者仍可能於每次列舉時都不在而使目標內之對應項目被刪除，重要資料夾之同步應避開寫入中之時段；同步之內容以首次列舉為準，其後才新增於來源者由下一次同步處理；複製途中來源之檔案消失或換成他種者，code依其當時之種類(消失為'ENOENT'，資料夾為'EISDIR')，訊息同為'invalid fdSrc: must not change during the sync'，惟於核對種類之後、開啟檔案之前才發生者為'operation failed (code ENOENT)'、'operation failed (code EISDIR)'，此時已完成之刪除與寫入不復原；來源有名稱無法以字串還原之項目(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者)，或差異同步時目標有此類項目者，每次皆reject code為'ENOENT'之Error，不做任何刪除與寫入，須先改名；目標內途中消失之項目略過，其後依來源重新寫入；以上保證及於決定刪除與寫入之列舉，刪除目標內多出之資料夾時會再讀取該資料夾，該讀取失敗時先前已刪除之項目不復原；列舉來源或目標而讀不到其內之子資料夾者，reject之Error另有鍵rel為該子資料夾相對於來源或目標資料夾之路徑(以'/'相接；不分來源與目標)
 * @example
 * //need test in nodejs
 *
 * //see fsSyncFolder
 *
 */
async function fsSyncFolderCore(fdSrc, fdTar, opt = {}) {
    try {

        //path, fs, crypto, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let dep = fsDepsOpt(opt, ['path', 'fs', 'crypto'])
        let { path, fs, crypto } = dep
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //type, 未給(undefined、null)取預設, 給了須通過檢核(安全相關opt, 無效即拒絕不改用預設, 見core)
        let type = get(opt, 'type')

        //rd, 讀opt.keepNames(入口取快照, 不讀debug、funLog)
        let rd = getOptReader('wsemi fsSyncFolder', opt, { keys: ['keepNames'], nested: true })

        return await core(fdSrc, fdTar, { path, fs, crypto, type, rd })
    }
    catch (err) {
        //前置檢查之說明字串原樣; 狀態不合、讀不到狀態與系統錯誤(列舉、讀檔、複製、刪除)為帶code之Error, 其餘(opt不可讀之Error、注入之fs拋出之任意值)同結果物件之error(R-FS-STATEERR-01); 原生錯誤改固定詞彙加錯誤碼(不帶路徑)
        return Promise.reject(fsErrRej(err))
    }
}


//resultFailed, 複製(fsCopyFolderCore、fsCopyFileCore)與刪除(fsDeleteFolderCore、fsDeleteFileCore)之結果物件帶error鍵即失敗; 以鍵判定而不以error值之真假判定(error值可為null等非字串之值)
function resultFailed(rc) {
    return Object.prototype.hasOwnProperty.call(rc, 'error')
}


//crossesLink, 差異同步之連結核對: 各目標路徑自root(目標資料夾, 本身不查)之下一段起逐段判定, 任一段(含目標本身)為連結即回true; 遇不存在或非資料夾即止(其下沒有項目); 同一路徑只查一次
function crossesLink(root, fps, { path, fs }) {
    let kinds = new Map()
    for (let fp of fps) {
        let cur = root
        for (let seg of path.relative(root, fp).split(path.sep)) {
            cur = path.join(cur, seg)
            if (!kinds.has(cur)) {
                kinds.set(cur, kindByLstat(cur, { fs })) //含lstat為資料夾而實際位於他處者(R-FS-REALDIR-01, 於_fsLink之kindOf)
            }
            let kind = kinds.get(cur)
            if (kind === 'link') {
                return true
            }
            if (kind !== 'dir') {
                break
            }
        }
    }
    return false
}


//keptOfSource, 差異同步刪除前之同一檔保護(R-FS-SAMEFILE-01): 回傳要刪除之目標路徑中不得刪除者——與來源資料夾本身或其任一項目為同一檔(dev與ino相同)者, 及目標資料夾內含有該等項目之各層資料夾(來源與目標重疊, 或目標內有來源檔之硬連結時)
function keptOfSource(fdSrc, fpsSrc, fpsDel, fdTarAbs, { path, fs }) {
    let ids = new Set()
    ids.add(fileId(fs.statSync(fdSrc, { bigint: true }))) //來源資料夾本身(跟進連結取其實際資料夾)
    for (let fp of fpsSrc) {
        ids.add(fileId(statOrNull(fp, { fs }, { bigint: true })))
    }
    ids.delete(null)
    let kept = new Set()
    for (let fp of fpsDel) {
        if (!ids.has(fileId(statOrNull(fp, { fs }, { bigint: true })))) {
            continue
        }
        let cur = fp
        while (cur !== fdTarAbs && !kept.has(cur)) {
            kept.add(cur)
            let up = path.dirname(cur)
            if (up === cur) {
                break
            }
            cur = up
        }
    }
    return kept
}


//COPY_TO_SYNC, 複製端(fsCopyFolderCore、fsCopyFileCore、detachHardLink)以其參數名稱呼之訊息 → 本函數之訊息
let COPY_TO_SYNC = new Map([
    [MSG_COPY_SRC_LINK, MSG_SYNC_SRC_LINK],
    [MSG_COPY_TAR_LINK, MSG_SYNC_TAR_LINK],
    [MSG_COPY_OVERLAP, MSG_SYNC_OVERLAP],
    [MSG_COPY_SRC_FILE, MSG_SRC_CHANGED],
    ['invalid fpSrc: must be an existing folder', 'invalid fdSrc: must be an existing folder'],
    ['invalid fpTar: must be a folder or not exist', 'invalid fdTar: must be a folder or not exist'],
])


//copyErrToSync, 複製端之錯誤改以本函數之參數名稱呼: 狀態不合而訊息列於對照表者換訊息而保留其代碼, 其餘原樣交出
function copyErrToSync(err) {
    let msg = isStateErr(err) ? COPY_TO_SYNC.get(err.message) : undefined
    return msg === undefined ? err : fsStateErr(msg, err.code)
}


//listErr, 列舉來源或目標之錯誤: 資料夾於前置檢查後被移除或替換者(MSG_FD之狀態不合)改以本函數之參數名稱name稱呼而保留其代碼, 其餘原樣交出
function listErr(err, name) {
    return isStateErr(err) && err.message === MSG_FD ? fsStateErr(`invalid ${name}: must be an existing folder`, err.code) : err
}


//treeSrc, 列舉來源全部層級(不給opt.levelLimit即窮舉全部, R-LEVEL-LIMIT-02), 途中消失之項目以其路徑呼叫onGone(可於其內拋錯而中止); 雜湊前與刪除前之列舉共用
function treeSrc(fdSrc, onGone, { path, fs }) {
    try {
        return fsTreeFolderCore(fdSrc, { path, fs, [GONE_KEY]: onGone })
    }
    catch (err) {
        throw listErr(err, 'fdSrc')
    }
}


//srcHashErr, 計算來源檔案之雜湊失敗之錯誤: 該檔已消失(ENOENT、ENOTDIR)、換成資料夾(EISDIR)或換成他種者, 以本函數之參數名稱呼而保留其代碼(同copyErrToSync), 其餘原樣交出
function srcHashErr(err) {
    let code = isMissing(err) ? 'ENOENT' : codeOf(err)
    return isStateErr(err) || code === 'ENOENT' || code === 'EISDIR' ? fsStateErr(MSG_SRC_CHANGED, code) : err
}


//chkSrcAgain, 刪除前重新列舉來源(R-FS-LIST-01規則8), 將刪除之項目vsDel不得在來源內: 首次列舉(各項之識別鍵為idsSrc)時暫時不在(他程式移開後放回, 或先刪除再重建)而列為多出者, 任一次列舉見到(種類同, 相對路徑同或只差大小寫)即拋出'EBUSY'; 首次已有者為只差大小寫之改名, 不計
//  以列舉所得之名稱比對而不逐項取狀態: 不分大小寫之檔案系統上, 只差大小寫之改名(來源a.txt、目標A.txt)以A.txt取狀態亦為存在
//  列舉途中消失之項目, 等於、包含或位於將刪除之項目者判不出其是否仍在, 以同首次列舉之形式拋出'ENOENT'; 與將刪除之項目無關者, 該次不算數而再列舉(消失者可能即為將改名成該項目之暫存檔), 至多MAX_RELIST次而有效者仍不足時同上失敗
//  將寫入之檔案vsCopy於最後一次有效之列舉須仍在來源內, 否則於刪除之前即失敗: 刪除先於寫入, 其後才發現者目標之舊項目已刪(如只差大小寫之改名)而無從補寫
async function chkSrcAgain(vsDel, vsCopy, idsSrc, listAgain) {
    let fold = (s) => s.toLowerCase()
    let idsDel = new Set(map(vsDel, (v) => fold(v.id)))
    let rpsDel = [...new Set(map(vsDel, (v) => fold(v.rpath)))]
    let isRelated = (rp) => rpsDel.some((p) => p === rp || p.startsWith(`${rp}/`) || rp.startsWith(`${p}/`))
    let n = 0 //有效之次數
    let idsNow = null //最後一次有效之列舉
    for (let i = 0; i < MAX_RELIST && n < N_RELIST; i++) {
        await delay(MS_RELIST)
        let { vs, vsGone } = listAgain()
        if (vs.some((v) => !idsSrc.has(v.id) && idsDel.has(fold(v.id)))) {
            throw fsStateErr(MSG_SRC_CHANGED, 'EBUSY')
        }
        if (vsGone.some((v) => isRelated(fold(v.rpath)))) {
            throw goneErr()
        }
        if (size(vsGone) === 0) {
            n++
            idsNow = new Set(map(vs, 'id'))
        }
    }
    if (n < N_RELIST) {
        throw goneErr()
    }
    if (vsCopy.some((v) => !idsNow.has(v.id))) {
        throw fsStateErr(MSG_SRC_CHANGED, 'ENOENT')
    }
}


//readKeepNames, 讀opt.keepNames, 回傳函數(namesSrc)=>(name)=>Boolean: namesSrc為來源第1層之名稱, 目標第1層之name在清單內而來源沒有同名者為true; 未給或空陣列者恆為false; 無效者拋錯(rd.strictArr)
//  元素須為單一段名稱: 分隔字元依path.sep(Windows之'/'與反斜線皆是; 其他平台之反斜線為合法之檔名字元); 名稱於Windows不分大小寫比對(winNameKey), 其他平台逐字元
function readKeepNames(rd, path) {
    let isWin = path.sep === '\\'
    let reSep = isWin ? /[\\/\0]/ : /[/\0]/
    let fold = isWin ? winNameKey : (s) => s
    let names = rd.strictArr('keepNames', [], {
        check: (s) => typeof s === 'string' && s !== '' && s !== '.' && s !== '..' && !reSep.test(s),
        desc: `a single name without path separators, not '.' or '..'`,
    }, 'an array of names')
    let keep = new Set(map(names, fold))
    return (namesSrc) => {
        let src = new Set(map(namesSrc, fold))
        return (name) => typeof name === 'string' && keep.has(fold(name)) && !src.has(fold(name))
    }
}


//core, 差異同步; 任何失敗由fsSyncFolderCore統一轉為reject之值
async function core(fdSrc, fdTar, { path, fs, crypto, type, rd }) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fdSrc, 'fdSrc') || chkFsPath(fdTar, 'fdTar')
    if (msgPath) {
        return Promise.reject(msgPath)
    }

    //check, 注入之fs、path、crypto缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷、複製與刪除, 以說明字串reject(不帶輸入值)
    let msgDeps = chkFsDeps({ fs, path, crypto }, {
        fs: ['statSync', 'lstatSync', 'mkdirSync', 'readdirSync', 'createReadStream', 'createWriteStream', 'renameSync', 'unlinkSync', 'rmSync', 'realpathSync'], //多步驟破壞性Core: 刪除目標多出之項目先於複製, 方法須於第一個破壞性動作前齊備
        path: ['resolve', 'dirname', 'join', 'basename', 'relative', 'isAbsolute', 'sep:string'],
        crypto: ['createHash'],
    })
    if (msgDeps) {
        return Promise.reject(msgDeps)
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fdTar, 'fdTar', { path }, true)
    if (msgName) {
        return Promise.reject(msgName)
    }

    //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 先於任何複製與刪除, 且置於「目標不存在而整份複製」分支之前(該分支不經雜湊, 同一無效type不得有時拒絕有時成功); 允許集合為注入之crypto.getHashes()
    let msgType = chkHashType(type, { crypto })
    if (msgType) {
        return Promise.reject(msgType)
    }
    if (type === undefined || type === null) {
        type = 'md5'
    }

    //isKept, 決定刪除範圍之opt, 給了而無效即拒絕(不視為未給: 否則應保留者被刪除), 整份複製(不刪除)時亦檢查
    let isKept = null
    try {
        isKept = readKeepNames(rd, path)
    }
    catch (err) {
        return Promise.reject(err.message) //rd.strictArr之固定詞彙
    }

    //fdSrc, fdTar, posix之路徑含'..'者先展開為實際位置, 使列舉、判定、複製與刪除為同一位置(R-FS-OVERLAP-01規則6); 作業系統到不了者原樣, 由下方拒收
    let tarCode = upCode(fdTar, { fs, path })
    //  並於呼叫當時定案為絕對路徑(R-FS-CWD-01): 雜湊、重新列舉與寫入之前皆有等待, 其間工作目錄改變者不得改為比對、刪除或寫入另一處之同名資料夾
    fdSrc = fsPathAbs(realUpExist(fdSrc, { fs, path }), path)
    fdTar = fsPathAbs(realUpExist(fdTar, { fs, path }), path)

    //check, 讀不到狀態者拋出該錯誤, 不當成不存在(R-FS-STATE-01)
    let eSrc = entryOf(fdSrc, { fs })
    if (eSrc.kind !== 'dir') {
        throw wantErr(eSrc, 'folder', 'invalid fdSrc: must be an existing folder')
    }

    //check, 目標之'..'之前有一段不存在或為檔案者(作業系統到不了), 不可當成尚未建立
    if (tarCode !== null) {
        throw fsStateErr('invalid fdTar: must be a folder or not exist', tarCode)
    }

    //check, 目標須為資料夾、指向資料夾之連結或不存在, 先於重疊判定與列舉(同fsCopyFolderCore; 來源為空資料夾者亦拒收)
    let eTar = entryOf(fdTar, { fs })
    let eTarTo = eTar.kind === 'link' ? entryOf(fdTar, { fs, followLink: true }) : eTar
    if (eTarTo.kind !== 'dir' && eTarTo.kind !== 'none') {
        throw wantErr(eTarTo, 'folder', 'invalid fdTar: must be a folder or not exist')
    }

    //check, 來源與目標相同或互相包含(以實際路徑判定)即拒收(R-FS-OVERLAP-01), 先於任何刪除與寫入
    if (isOverlap(fdSrc, fdTar, { fs, path })) {
        throw fsStateErr(MSG_SYNC_OVERLAP, 'EINVAL')
    }

    //b
    let b = false

    //check, 目標不存在或本身為連結
    if (eTar.kind !== 'dir') {
        //整份複製, 連結與硬連結之核對由fsCopyFolderCore於任何寫入前為之(R-FS-SYNC-LINK-01、R-FS-COPY-LINK-01、R-FS-HARDLINK-01), 拒收訊息改以本函數之參數名稱呼
        //ATOMIC_KEY, 各檔先寫暫存檔再改名就位(R-FS-SYNC-ATOMIC-01): 目標為連結者其內之既有檔會被取代
        let rc = await fsCopyFolderCore(fdSrc, fdTar, { path, fs, useSync: false, [ATOMIC_KEY]: true })
        if (resultFailed(rc)) {
            //原丟棄結果物件而恆回true(上層為檔案等複製失敗時偽成功)
            throw copyErrToSync(rc.error)
        }
        b = true
        return b
    }

    //dlm, ndlm
    let dlm = path.sep
    let ndlm = path.sep.length

    //cv
    let cv = (v, fpRep) => {
        let ftype = v.isFolder ? 'folder' : 'file'
        let rpath = v.path.replace(fpRep, '')
        if (strleft(rpath, ndlm) === dlm) {
            rpath = strdelleft(rpath, ndlm)
        }
        //僅分隔字元為反斜線(Windows)時換成'/'; 其他平台之反斜線為合法之檔名字元, 照原樣比對與操作(R-FS-SYNC-PATH-01)
        if (dlm === '\\') {
            rpath = rpath.replaceAll('\\', '/')
        }
        let vv = {
            id: `${ftype}|${rpath}`, //可能檔名與資料夾名相同, 故須給予ftype做區分
            isFolder: v.isFolder,
            name: v.name,
            rpath,
            hash: v.hash,
        }
        return vv
    }

    //cvs
    let cvs = (vs, fpRep) => {
        vs = map(vs, (v) => {
            return cv(v, fpRep)
        })
        return vs
    }

    //vfpsSrc, 列舉來源(treeSrc)後先核對各項目不是連結(R-FS-SYNC-LINK-01), 於雜湊、刪除與寫入之前拒收, 與整份複製一致: 目錄連結不被進入而呈現為空資料夾, 目標同名資料夾內之檔案會被視為多出而刪除; 核對之清單即據以刪寫之清單
    //來源於前置檢查後、列舉前被移除或替換者, fsTreeFolderCore拋出而不回傳空陣列(以空陣列續行會刪除目標內全部項目), 改以本函數之參數名reject, 不做任何刪除與寫入
    //子資料夾讀不到(EPERM等)者亦拋出(R-FS-LIST-01; 當成空資料夾者會刪除目標內之對應項目), 以固定詞彙加錯誤碼reject, 不做任何刪除與寫入
    //途中消失之項目不得略過(略過者視同來源沒有, 會刪除目標內之對應項目), 拋出'ENOENT'
    let vfpsSrc = treeSrc(fdSrc, () => {
        throw goneErr()
    }, { path, fs })
    if (vfpsSrc.some((v) => kindByLstat(v.path, { fs }) === 'link')) { //含lstat為資料夾而實際位於他處者(R-FS-REALDIR-01, 於_fsLink之kindOf)
        throw fsStateErr(MSG_SYNC_SRC_LINK, 'EINVAL')
    }
    //列舉後、計算前消失之檔案不得視同來源沒有
    await pmSeries(vfpsSrc, async(v) => {
        try {
            v.hash = v.isFolder ? '' : await fsGetFileBasicHashCore(v.path, { fs, crypto, type })
        }
        catch (err) {
            throw srcHashErr(err)
        }
    })
    let fpsSrc = map(vfpsSrc, (v) => v.path) //供刪除前之同一檔保護
    vfpsSrc = cvs(vfpsSrc, path.resolve(fdSrc))
    // console.log('vfpsSrc', vfpsSrc)

    //isSkip, 目標第1層中名稱在opt.keepNames而來源沒有同名者: 不列舉、不計算雜湊、不刪除(其內之檔案使用中而讀不到者, 或含連結者, 皆不影響本次同步); 來源有同名者照常同步
    let isSkip = isKept(map(vfpsSrc, (v) => v.rpath.split('/')[0]))

    //vfpsTar
    //目標於前置檢查後、列舉前被移除或替換者同上reject(以本函數之參數名), 不做任何刪除與寫入(以空陣列續行會整份寫入)
    //目標內途中消失之項目略過(不經回傳前之核對), 其後依新增處理而重新寫入; 名稱無法以字串還原者(R-FS-LIST-01規則11)不是消失而刪不掉亦比對不了, 拋出'ENOENT'
    let vfpsTar = null
    let fpsGoneTar = []
    try {
        vfpsTar = await fsTreeFolderWithHashCore(fdTar, {
            path,
            fs,
            crypto,
            type,
            forFile: true,
            forFolder: false,
            [GONE_KEY]: (fp) => {
                fpsGoneTar.push(fp)
            },
            [SKIP_KEY]: isSkip,
            [LINK_KEY]: false, //目標內之檔案連結不跟進: 整次拒絕(內容恰相同者亦然)
        })
    }
    catch (err) {
        throw listErr(err, 'fdTar')
    }
    let isListed = listedReader({ fs, path })
    if (fpsGoneTar.some((fp) => entryOf(fp, { fs }).kind === 'none' && isListed(fp))) {
        throw goneErr()
    }
    vfpsTar = cvs(vfpsTar, path.resolve(fdTar))
    // console.log('vfpsTar', vfpsTar)

    //ltdtDiffByKey
    let r = ltdtDiffByKey(vfpsTar, vfpsSrc, 'id', { withInfor: false })
    // console.log('ltdtDiffByKey', r)
    //   del: [ {...} ],
    //   add: [ {...} ],
    //   same: [ {...} ],
    //   diff: [ {...} ],

    //vsDel, vsCopy, 將刪除(目標多出之資料夾與檔案)與寫入(新增、變更之檔案)之項目, 附上目標路徑
    let addFpTar = (vs) => map(vs, (v) => {
        return { ...v, fpTar: path.resolve(fdTar, v.rpath) }
    })
    let vsDel = addFpTar(r.del)
    let vsCopy = addFpTar([...r.add, ...r.diff].filter((v) => !v.isFolder))

    //落點核對(R-FS-SYNC-PATH-01), 目標路徑須嚴格位於fdTar內, 任一不合即reject固定訊息(不帶路徑), 全部核對先於任何刪除與寫入; 其後以核對過之同一路徑操作
    let fdTarAbs = path.resolve(fdTar)
    let fpTars = map([...vsDel, ...vsCopy], (v) => v.fpTar)
    if (fpTars.some((fp) => !isPathInside(fdTarAbs, fp, { path }))) {
        throw fsStateErr('invalid sync target: must be strictly inside fdTar', 'EINVAL')
    }

    //同一檔保護(R-FS-SAMEFILE-01), 列為多出而與來源為同一檔之項目及含有它們之資料夾不刪除(視為已同步), 全部判定先於任何刪除
    if (size(vsDel) > 0) {
        let kept = keptOfSource(fdSrc, fpsSrc, map(vsDel, (v) => v.fpTar), fdTarAbs, { path, fs })
        vsDel = vsDel.filter((v) => !kept.has(v.fpTar))
    }

    //刪除前重新列舉來源(R-FS-LIST-01規則8), 不計算雜湊, 只有項目將刪除時才為之; 不符即reject, 不做任何刪除與寫入
    if (size(vsDel) > 0) {
        await chkSrcAgain(vsDel, vsCopy, new Set(map(vfpsSrc, 'id')), () => {
            let fpsGone = []
            let vs = treeSrc(fdSrc, (fp) => {
                fpsGone.push({ path: fp })
            }, { path, fs })
            return { vs: cvs(vs, path.resolve(fdSrc)), vsGone: cvs(fpsGone, path.resolve(fdSrc)) }
        })
    }

    //連結核對(R-FS-SYNC-LINK-01), 目標資料夾內之連結使刪除與寫入落到目標資料夾外, 全部核對先於任何刪除與寫入; 置於重新列舉(含等待)之後, 使核對與刪除之間隔最短
    if (crossesLink(fdTarAbs, fpTars, { path, fs })) {
        throw fsStateErr(MSG_SYNC_TAR_LINK, 'EINVAL')
    }

    //先針對fdTar內刪除已消失之資料夾
    await pmSeries(vsDel, async(v) => {
        if (v.isFolder) {
            let fpTar = v.fpTar
            // console.log('del folder', fpTar)
            let rd = fsDeleteFolderCore(fpTar, { fs, path, [ANY_CWD_KEY]: true }) //path.join供其rmTree走訪(R-FS-REALDIR-01)
            if (resultFailed(rd)) {
                //原丟棄結果物件, 刪除失敗(被占用、無權限等)仍回true而目標殘留多出之資料夾
                throw rd.error
            }
        }
    })

    //再針對fdTar內刪除已消失之檔案, 已於前階段隨資料夾刪除者fsDeleteFileCore回success(目標不存在仍算刪除成功), 不致誤報
    await pmSeries(vsDel, async(v) => {
        if (!v.isFolder) {
            let fpTar = v.fpTar
            // console.log('del file', fpTar)
            let rd = fsDeleteFileCore(fpTar, { fs })
            if (resultFailed(rd)) {
                //原丟棄結果物件, 刪除失敗(被占用、無權限等)仍回true而目標殘留多出之檔案
                throw rd.error
            }
        }
    })

    //再針對fdSrc內新增或變更的檔案進行複製過去fdTar
    let nSame = 0 //目標即來源本身而不寫之檔數
    await pmSeries(vsCopy, async(v) => {
        let fpSrc = path.resolve(fdSrc, v.rpath)
        let fpTar = v.fpTar
        // console.log('copy file', fpSrc, fpTar)
        //目標即來源本身者不寫(R-FS-SAMEFILE-01)
        let bSame = false
        try {
            bSame = copyTarOf(fpSrc, fpTar, { fs }).same
        }
        catch (err) {
            throw copyErrToSync(err)
        }
        if (bSame) {
            nSame++
            return
        }
        //ATOMIC_KEY, 先寫暫存檔再改名就位(R-FS-SYNC-ATOMIC-01), 失敗時該目標檔之前次內容不變
        let rc = await fsCopyFileCore(fpSrc, fpTar, { path, fs, useSync: false, [ATOMIC_KEY]: true })
        if (resultFailed(rc)) {
            //原丟棄結果物件, 複製失敗仍回true
            throw copyErrToSync(rc.error)
        }
    })

    //b, 有任一刪除, 新增或變更, 代表有進行同步; 目標即來源本身而不寫之檔視為已同步, 不計入(R-FS-SAMEFILE-01)
    b = size(vsDel) > 0 || size(r.add) + size(r.diff) > nSame

    return b
}


export default fsSyncFolderCore
