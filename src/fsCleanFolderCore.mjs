import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isRedirectDir, isProtectedPath, rmTree } from './_fsLink.mjs'
import { entryOf, wantErr } from './_fsSafe.mjs'
import holdsCwd, { MSG_CWD } from './_fsHoldsCwd.mjs'
import { realUpExist } from './_fsUpSeg.mjs'
import { readKeeps, chkKeepNames, genIsKept } from './_fsKeepNames.mjs'


/**
 * 後端nodejs清空資料夾
 *
 * Windows上不建立名稱以點或半形空白結尾、或為不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)之資料夾(路徑之任一段皆同)，其不存在時回傳error為說明字串'invalid fd: must not contain a name that is reserved on Windows or ends with a dot or space'；任一段含控制字元或<>:"|?*者(磁碟代號、UNC之伺服器名與分享名、\\?\前綴除外)同，訊息為'invalid fd: must not contain a parent folder name with control characters or <>:"|?*'；含孤立代理碼元之路徑(各平台)同，訊息為'invalid fd: must not contain a lone surrogate'；既存者仍可清空。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台
 *
 * 非Windows之系統上，路徑於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準，與其他程式一致
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCleanFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲清空資料夾路徑字串
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs、path，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、readdirSync、rmSync、unlinkSync(逐項刪除，缺其一會使先刪之項目已消失而後項失敗，故先於刪除齊備；資料夾不存在時另用mkdirSync，用到時才檢查；選配realpathSync(有native者用之)供核對資料夾內各資料夾項目之實際位置，lstat為資料夾而實際位於他處者(Windows之掛載點型目錄連結；含其內各層之子資料夾內者)以rmdirSync只移除該項目本身，用到時才檢查rmdirSync)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, readdirSync, rmSync, unlinkSync'(不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供join；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing join'
 * @param {Array} [opt.keeps] 輸入保留不刪之項目名稱字串陣列，只比對資料夾內第1層之名稱(全名，不是樣式)，相符之項目(檔案、連結本身，或資料夾含其內全部)原樣保留，不取其狀態亦不列舉其內；未給(undefined)或空陣列者沒有要保留者，全部清除；清單內而不存在之名稱不算錯。名稱之比對：Windows不分大小寫(foldFileName，平台依opt.path之sep，未提供者依執行平台)，macOS另先轉為NFC，其他平台逐字元；鍵相同而磁碟上為兩項者(如Windows之'k'與U+212A)兩項皆保留。給了而無效者(非陣列、null、空位、非字串或包裝物件、空字串、'.'、'..'、含'/'、反斜線或NUL字元、讀取拋錯)不取預設：回傳error為說明字串'invalid opt.keeps: must be an array of single names without path separators, not '.' or '..''，於Windows語意下(依opt.path之sep，未提供者依執行平台)名稱不可能存在於磁碟者(以點或空白結尾、保留裝置名如'NUL'、含控制字元或<>:"|?*)則為'invalid opt.keeps: must not contain a name that is not allowed on Windows'(皆不帶輸入值)，opt不是一般物件而有此自有鍵者為'invalid opt: must be a readable object'，皆先於路徑之檢查、建立與任何刪除。只讀自有屬性，繼承而來者視為未給(全部清除)；名稱須為列舉所得之名稱，8.3短名不認
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCleanFolder] can not clean folder'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表)；Node原生錯誤(如EPERM)之訊息帶出路徑，改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得)；資料夾不存在時自動建立(建立失敗即回傳該錯誤)；資料夾內之連結(符號連結、junction，含目標已不存在者)只移除連結本身不跟隨；目標存在而不是實體資料夾(檔案、連結等)時不清空並回傳error，其訊息為'invalid fd: must be a folder or not exist'(code：'ENOTDIR')，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；受保護路徑(根'\'與'/'、磁碟根與'C:'、'C:.'、UNC之\\srv與\\srv\share、\\.\與\\?\起首而非磁碟代號、非\\?\UNC之形式(\\.\UNC\…亦受保護)、遠端具名管道、最末段為'.'或'..'；只依字面，'/'與'\'兩種分隔字元之解讀取聯集；同fsDeleteFolderCore)不查狀態即回傳error說明字串'invalid fd: must be a folder or not exist'，不清空亦不建立；資料夾為目前之工作目錄本身或其任一上層者(不論絕對、相對、大小寫、\\?\、8.3短名、網路分享或經連結之寫法，以實際位置與檔案識別判定)回傳error說明字串'invalid fd: must not be the working directory or contain it'，不清空(判定所用之方法與缺少時之行為同fsDeleteFolderCore)；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsCleanFolder
 *
 */
function fsCleanFolderCore(fd, opt = {}) {
    //keeps, 給了而無效者拒絕(R-FS-CLEAN-KEEPS-01), 先於任何狀態之查詢、建立與刪除
    let { err: msgKeeps, names: keeps } = readKeeps(opt)
    if (msgKeeps !== null) {
        return {
            error: msgKeeps,
        }
    }

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fd, 'fd')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //check, 受保護路徑(根、磁碟根、UNC分享根、裝置命名空間、最末段為'.'或'..'等; R-FS-PROTECTED-01, 同fsDeleteFolderCore之判定)不查狀態即拒收: 清空其內容同屬破壞性(路徑由程式組出而為空或'.'時不得清空工作目錄或磁碟根); 不建立、不列舉, 訊息同「不是資料夾」
    if (isProtectedPath(fd)) {
        return {
            error: 'invalid fd: must be a folder or not exist',
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['path', 'fs'])
    let dctx = fsDiagCtx(dep.opt, 'fsCleanFolder', 'clean folder')

    try {

        //path, fs
        let { path, fs } = dep

        //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', 'readdirSync', 'rmSync', 'unlinkSync'], path: ['join'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //check, 保留清單於Windows語意下之名稱(須先取得path), 先於任何狀態之查詢、建立與刪除
        let msgNames = chkKeepNames(keeps, { path })
        if (msgNames !== null) {
            return {
                error: msgNames,
            }
        }

        //fdReal, posix之路徑含'..'者先展開為實際位置(realUpExist, R-FS-OVERLAP-01規則6), 其後之判定與操作皆用之(列舉依作業系統之次序、以path.join組各項目之路徑則先依字面消去, 連結之後接'..'時為不同之資料夾); 成功訊息仍為所給之路徑
        let fdReal = realUpExist(fd, { fs, path })

        //check, 展開後為受保護路徑者同樣拒收
        if (isProtectedPath(fdReal)) {
            return {
                error: 'invalid fd: must be a folder or not exist',
            }
        }

        //check, 狀態只取一次, 讀不到者(ENOENT、ENOTDIR以外之錯誤)不當成不存在(R-FS-STATE-01)
        let e = entryOf(fdReal, { fs })
        if (e.kind === 'none') {

            //fsCreateFolderCore
            let r = fsCreateFolderCore(fdReal, { fs, path }) //若不存在則自動建立, 故先執行; 不得建立之名稱由其判定(R-FS-WINNAME-01), 既存之此類資料夾照常清空

            //check, 建立失敗之結果原樣交出(狀態不合, 如判定後同名檔案出現之'invalid fd: must be a folder or not exist'; 原生錯誤為同訊息同code之Error); 原生錯誤以內層記下之原錯誤出診斷(R-FS-DIAG-01規則6)
            if (r.error) {
                return withCause({
                    error: toResultErrorDiag(r.error, dctx),
                })
            }

            return {
                success: 'done: ' + fd
            }
        }

        //check, 若存在但又不是資料夾, 則一律視為錯誤(代碼ENOTDIR, R-FS-STATEERR-01), 讀不到狀態者為原錯誤
        if (e.kind !== 'dir') {
            throw wantErr(e, 'folder', 'invalid fd: must be a folder or not exist')
        }

        //check, 工作目錄本身或其上層(任何寫法)者拒收(R-FS-PROTECTED-02, 同fsDeleteFolderCore), 先於任何刪除
        if (holdsCwd(fdReal, { fs, path })) {
            return {
                error: MSG_CWD,
            }
        }

        //刪除資料夾內的全部資料夾與檔案, 名稱在opt.keeps者保留(不取狀態, 不列舉其內)
        let isKept = genIsKept(keeps, { path })
        let entries = fs.readdirSync(fdReal)
        for (let entry of entries) {
            if (isKept(entry)) {
                continue
            }
            let curPath = path.join(fdReal, entry)

            //以lstatSync判型別(不跟隨連結): 資料夾經rmTree遞迴刪除, 檔案與連結(符號連結、junction, 含目標已不存在之懸空連結)以unlinkSync只移除本身
            //  原以statSync判型別, statSync會跟隨連結, 懸空連結即拋ENOENT而中止清空, 其後之項目亦未刪
            //  檔案不改用rmSync: Windows下rmSync之錯誤訊息帶\\?\前綴且非ASCII路徑成亂碼(如檔案被占用之EPERM), unlinkSync之訊息正常
            //  lstat為資料夾而實際位於他處者(Windows之掛載點型目錄連結, R-FS-REALDIR-01)只移除該項目本身(rmdirSync, 不進入指向處; unlinkSync對其回EPERM), 不以rmSync遞迴(依Node版本可能進入指向處而刪到基準夾外)
            //  實體資料夾經_fsLink之rmTree(與fsDeleteFolderSafeCore同一實作): 其內深層之此類連結亦先以rmdirSync只移除該項目, 再rmSync
            let st = fs.lstatSync(curPath)
            if (st.isDirectory() && isRedirectDir(curPath, { fs })) {
                let msgRm = chkFsDeps({ fs }, { fs: ['rmdirSync'] })
                if (msgRm) {
                    return {
                        error: msgRm,
                    }
                }
                fs.rmdirSync(curPath)
            }
            else if (st.isDirectory()) {
                rmTree(curPath, { fs, join: (a, b) => path.join(a, b) })
            }
            else {
                fs.unlinkSync(curPath)
            }

        }

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fd
    }
}


export default fsCleanFolderCore
