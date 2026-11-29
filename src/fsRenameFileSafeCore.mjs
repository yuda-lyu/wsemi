import get from 'lodash-es/get.js'
import fsParentDir from './_fsParentDir.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import getTrace from './getTrace.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { statOrNull, fileId } from './_fsLink.mjs'
import { retryBusy, readSafeOpt, targetKind, finish, newState } from './_fsSafe.mjs'


//work, 改名主流程, 成功回傳結果物件, 失敗拋錯(輸入無效回結果物件), 由fsRenameFileSafeCore統一轉為結果物件與收尾
function work(fpOld, fpNew, opt, st) {

    //opt, 讀取置於try內(由呼叫端包覆): opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出
    let fs = get(opt, 'fs')
    st.fs = fs
    st.trace = getTrace(opt)
    let { retries, overwrite } = readSafeOpt('fsRenameFileSafe', opt, true)
    st.retries = retries

    //check, fpOld與fpNew為必須參數, 無效以說明字串回報(不回顯輸入值, R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpOld, 'fpOld') || chkFsPath(fpNew, 'fpNew')
    if (msgPath) {
        return { error: msgPath }
    }

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'mkdirSync', 'renameSync'] })
    if (msgDeps) {
        return { error: msgDeps }
    }

    //check, 原路徑須為既存之一般檔案(同fsRenameFileCore之訊息; 連結不算檔案)
    if (!fsIsFileCore(fpOld, { fs })) {
        return { error: 'invalid fpOld: must be an existing file' }
    }

    //check, 新路徑已存在: 未同意取代者回錯(同fsRenameFileCore); 同意取代者須為一般檔案(含他檔之硬連結: 改名只取代此一目錄項, 其他硬連結維持舊內容), 且不可與原路徑為同一檔(同一目錄項之其他寫法、或其硬連結: 各平台之rename結果不同)
    let kind = targetKind(fpNew, { fs, opt })
    if (kind !== 'none') {
        if (!overwrite) {
            return { error: 'invalid fpNew: must not already exist' }
        }
        if (kind !== 'file') {
            return { error: 'invalid fpNew: must be a file or not exist' }
        }
        let idOld = fileId(statOrNull(fpOld, { fs }, { bigint: true }))
        if (idOld !== null && idOld === fileId(statOrNull(fpNew, { fs }, { bigint: true }))) {
            return { error: 'invalid fpNew: must not be the same file as fpOld' }
        }
    }

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(同R-FS-ATOMIC-01規則1)
    let fd = fsParentDir(fpNew, opt)
    if (fd !== '') {
        fs.mkdirSync(fd, { recursive: true })
    }

    //renameSync, 占用類錯誤重試, 其餘錯誤(含跨磁碟之EXDEV)立即停止; 用盡即失敗, 原檔不動
    st.why = 'rename'
    retryBusy(() => fs.renameSync(fpOld, fpNew), { retries, trace: st.trace, step: 'commit' })
    st.why = 'renamed'

    return { success: 'done: ' + fpNew }
}


/**
 * 後端nodejs重新命名檔案(rename)，占用類錯誤有上限重試，可選擇取代既存之目標檔，注入fs版
 *
 * 以rename搬移目錄項，故不會出現半份之目標檔；opt.overwrite為true時以rename取代既存之目標檔(取代目錄項而非就地覆寫：目標原為他檔之硬連結者，其他硬連結維持舊內容)
 *
 * fpNew已存在時：opt.overwrite非true回傳error說明字串'invalid fpNew: must not already exist'(同fsRenameFile)；opt.overwrite為true時，fpNew須為一般檔案，為資料夾、連結(符號連結、junction、掛載點型目錄連結；不取代連結本身亦不經之寫入)或特殊項目者回傳'invalid fpNew: must be a file or not exist'，與fpOld為同一檔(dev與ino相同：同一目錄項之其他寫法如Windows之大小寫不同、或其硬連結)者回傳'invalid fpNew: must not be the same file as fpOld'，皆不改名
 *
 * Windows下目標檔或原檔被其他行程以不允許更名之方式開著時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，第n次重試前等待50*n毫秒(同步阻塞等待，r次重試合計25*r*(r+1)毫秒)；非占用類錯誤(含跨磁碟之EXDEV，不退回複製加刪除)立即停止不重試。重試用盡即回傳error，原檔與目標檔皆不動
 *
 * 已知限制：檢查fpNew不存在之後、rename之前被他方建立之檔，rename依作業系統直接取代(Node無排他之rename，同fsRenameFile)；只改大小寫之改名(Windows)以同一檔拒收(fsRenameFile以已存在拒收)；自動建立之上層資料夾於其後失敗時不移除(同fsWriteTextAtomic)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRenameFileSafe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpOld 輸入檔案原本路徑非空字串，必須給定，須為既存之一般檔案(以lstatSync判定，連結不算檔案)
 * @param {String} fpNew 輸入檔案更名路徑非空字串，必須給定；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供statSync、lstatSync、mkdirSync、renameSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(同fsWriteTextAtomicCore)
 * @param {Boolean} [opt.overwrite=false] 輸入fpNew已存在時是否取代布林值，只有原始布林true才啟用('true'、1、new Boolean(true)等皆視為未給)，預設false
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；無上限，過大之值會同步阻塞很久
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.overwrite為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次rename嘗試(含step為'commit'、n由1起算)，'retry'時為遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含step、n由2起算、ms、code為上次錯誤碼字串)，'done'時為本次呼叫即將回傳(含ok為是否成功、reason：成功為'renamed'，失敗為'prepare'(輸入無效、相依缺漏、原檔非檔案、目標已存在或種類不合、上層資料夾無法建立)、'rename'(非占用類錯誤，或占用類用盡))
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息'done: <fpNew>'(同fsRenameFile)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，如'invalid <參數名>: must be a non-empty string'、'invalid fpOld: must be an existing file'，不帶輸入值；Node原生錯誤改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code，R-FS-ERRMSG-01；注入之fs拋出非Error之值時為其字串)
 * @example
 * need test in nodejs.
 *
 * //see fsRenameFileSafe
 *
 */
function fsRenameFileSafeCore(fpOld, fpNew, opt = {}) {
    let st = newState()
    let res = null

    //work, 全部讀取與操作置於同一try內: 注入之fs可拋錯、opt可不可讀, 於try外即成同步拋錯
    try {
        res = work(fpOld, fpNew, opt, st)
    }
    catch (err) {
        res = {
            error: toResultError(err), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    //finish, 通知done
    return finish(res, st)
}


export default fsRenameFileSafeCore
