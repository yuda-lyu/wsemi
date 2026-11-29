import get from 'lodash-es/get.js'
import fsParentDir from './_fsParentDir.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import getTrace from './getTrace.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { isSameFileFollow } from './_fsLink.mjs'
import { codeOf, retryBusy, tmpPathOf, readSafeOpt, targetKind, finish, newState } from './_fsSafe.mjs'


//COPYFILE_EXCL, fs.constants.COPYFILE_EXCL(Node各平台皆為1): 暫存檔以排他建立, 同名項目已存在(含連結、硬連結)即失敗而不經之寫入
let COPYFILE_EXCL = 1


//work, 複製主流程, 成功回傳結果物件, 失敗拋錯(輸入無效回結果物件), 由fsCopyFileSafeCore統一轉為結果物件與收尾
function work(fpSrc, fpTar, opt, st) {

    //opt, 讀取置於try內(由呼叫端包覆): opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出
    let fs = get(opt, 'fs')
    st.fs = fs
    st.trace = getTrace(opt)
    let { retries } = readSafeOpt('fsCopyFileSafe', opt, false)
    st.retries = retries

    //check, fpSrc與fpTar為必須參數, 無效以說明字串回報(不回顯輸入值, R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpSrc, 'fpSrc') || chkFsPath(fpTar, 'fpTar')
    if (msgPath) {
        return { error: msgPath }
    }

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業; unlinkSync供失敗時清除暫存檔
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync', 'copyFileSync', 'renameSync', 'unlinkSync'] })
    if (msgDeps) {
        return { error: msgDeps }
    }

    //check, 來源須為既存之一般檔案(同fsCopyFileCore之訊息; 連結不算檔案)
    if (!fsIsFileCore(fpSrc, { fs })) {
        return { error: 'invalid fpSrc: must be an existing file' }
    }

    //check, 目標即來源本身者不寫(R-FS-SAMEFILE-01規則6, 同fsCopyFileCore)
    if (isSameFileFollow(fpSrc, fpTar, { fs })) {
        st.why = 'same'
        return { success: 'done: ' + fpTar }
    }

    //check, 目標須不存在或為一般檔案(含硬連結: 改名只取代此一目錄項, 其他硬連結維持舊內容); 資料夾、連結(不經連結寫入其指向, 亦不取代連結本身)、特殊項目拒收
    let kind = targetKind(fpTar, { fs, opt })
    if (kind !== 'none' && kind !== 'file') {
        return { error: 'invalid fpTar: must be a file or not exist' }
    }

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(同R-FS-ATOMIC-01規則1: recursive, 已存在之資料夾或指向資料夾之連結不視為錯誤; 沒有要建立之資料夾時為''而不建立)
    let fd = fsParentDir(fpTar, opt)
    if (fd !== '') {
        fs.mkdirSync(fd, { recursive: true })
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
        throw err
    }

    //renameSync, 以暫存檔取代目標檔(取代目錄項, 不就地覆寫), 占用類錯誤重試, 其餘錯誤立即停止; 用盡即失敗, 不退回就地覆寫
    st.why = 'rename'
    retryBusy(() => fs.renameSync(tmp, fpTar), { retries, trace: st.trace, step: 'commit' })
    st.tmp = '' //暫存檔已成為目標檔
    st.why = 'renamed'

    return { success: 'done: ' + fpTar }
}


/**
 * 後端nodejs原子複製檔案(先以排他方式複製至同資料夾之暫存檔，再以rename取代目標檔)，占用類錯誤有上限重試，注入fs版
 *
 * 複製中途中止(行程被終止、當機)時，目標檔不會是複製到一半的半份，仍為原內容或完整新內容(fsCopyFile直接寫入目標檔，中止時會留下半份)；不呼叫fsync，故不保證斷電後之耐久性。以rename取代目標之目錄項而非就地覆寫：目標原為他檔之硬連結者，其他硬連結維持舊內容
 *
 * 目標與來源為同一檔(兩路徑字串相同，或跟進連結後dev與ino相同)時回成功而不寫入(R-FS-SAMEFILE-01，同fsCopyFile)；其餘情形之目標須不存在或為一般檔案，為資料夾、連結(符號連結、junction、掛載點型目錄連結；不經之寫入其指向，亦不取代連結本身)或特殊項目(FIFO、socket、Windows具名管道等)者回傳error說明字串'invalid fpTar: must be a file or not exist'，不寫入
 *
 * Windows下目標檔被任何行程開著(即使只讀，如串流下載、防毒掃描、同步軟體)時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒，如3次300毫秒、14次5250毫秒)；非占用類錯誤立即停止不重試。重試用盡即回傳error，目標維持原內容，不退回就地覆寫(會失去原子性)
 *
 * 任何失敗路徑皆清除本次建立之暫存檔(清除遇占用類錯誤亦重試；仍無法清除者於結果物件附leftovers)，不同步拋錯，一律以結果物件回報。暫存檔名為「目標檔名.行程pid-時間戳base36-隨機4碼.tmp」(同fsWriteTextAtomic，使用端既有之暫存檔過濾仍適用)，若行程於建立暫存檔後、rename前被強制終止，暫存檔會殘留(無從清理)；暫存檔名比目標檔名多約24字，目標檔名極長時暫存檔建立會失敗而回傳error；自動建立之上層資料夾於其後失敗時不移除(同fsWriteTextAtomic)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源檔案路徑非空字串，必須給定，須為既存之一般檔案(以lstatSync判定，連結不算檔案)
 * @param {String} fpTar 輸入目的檔案路徑非空字串，必須給定；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可)；既存之一般檔案被取代
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、mkdirSync、copyFileSync(第3參數為COPYFILE_EXCL即1)、renameSync、unlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(同fsWriteTextAtomicCore)
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次嘗試(含step、n由1起算；step為'commit'即以暫存檔取代目標之rename，'cleanup'即清除暫存檔)，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'leftover'時為暫存檔無法清除(含step為'cleanup'、code)，'done'時為本次呼叫即將回傳(含ok為是否成功、reason：成功為'renamed'(暫存檔已取代目標)或'same'(目標即來源本身而不寫)，失敗為'prepare'(輸入無效、相依缺漏、來源非檔案、目標種類不合、上層資料夾無法建立)、'copy'(複製至暫存檔失敗)、'rename'(非占用類錯誤，或占用類用盡))
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息'done: <fpTar>'(同fsCopyFile)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，如'invalid <參數名>: must be a non-empty string'、'invalid fpSrc: must be an existing file'、'invalid fpTar: must be a file or not exist'，不帶輸入值；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串)；暫存檔無法清除時另帶leftovers為[{ fp, error }](fp為殘留之路徑，error不帶路徑)
 * @example
 * need test in nodejs.
 *
 * //see fsCopyFileSafe
 *
 */
function fsCopyFileSafeCore(fpSrc, fpTar, opt = {}) {
    let st = newState()
    let res = null

    //work, 全部讀取與操作置於同一try內: 注入之fs可拋錯、opt可不可讀, 於try外即成同步拋錯
    try {
        res = work(fpSrc, fpTar, opt, st)
    }
    catch (err) {
        res = {
            error: toResultError(err), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    //finish, 清除尚未取代目標之暫存檔, 通知done
    return finish(res, st)
}


export default fsCopyFileSafeCore
