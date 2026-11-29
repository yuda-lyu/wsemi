import get from 'lodash-es/get.js'
import fsParentDir from './_fsParentDir.mjs'
import getTrace from './getTrace.mjs'
import getOptReader from './getOptReader.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { detachTarget } from './_fsLink.mjs'
import { BUSY_CODES, codeOf, retryBusy, tmpPathOf, readRetries, readBool, optView } from './_fsSafe.mjs'


//占用類錯誤碼(Windows下防毒、同步軟體或編輯器開著目標檔時, rename會暫時被占用)、重試間隔、暫存檔名與retries之讀取, 單一擁有者為_fsSafe(與fs之Safe系共用, R-FS-ATOMIC-01規則2、R-FS-SAFE-01)


//work, 寫入主流程, 成功回傳結果物件, 失敗拋錯(含輸入無效), 由fsWriteTextAtomicCore統一轉為結果物件
//  st為共享狀態: fs與trace供收尾使用, tmp為尚未取代目標檔之暫存檔路徑(空字串代表無須清除), why為trace('done')之reason
function work(fp, c, opt, st) {

    //opt, 讀取置於try內(由呼叫端包覆): opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出; retries與fallbackOverwrite之讀取拋錯同樣回報error(既有契約), 其值之檢測、預設與opt.debug之警告經getOptReader
    let fs = get(opt, 'fs')
    st.fs = fs
    st.trace = getTrace(opt)
    let trace = st.trace
    let retriesRaw = get(opt, 'retries', null)
    let fallbackOverwriteRaw = get(opt, 'fallbackOverwrite', null)

    //check, fp與c為必須參數, 無效以說明字串回報(不回顯輸入值)
    st.why = 'prepare'
    let msgFp = chkFsPath(fp, 'fp') //非字串、空字串、含NUL(R-FS-INVALID-PATH-01)
    if (msgFp) {
        return { error: msgFp }
    }
    if (typeof c !== 'string') {
        return { error: 'invalid c: must be a string' }
    }

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業, 以說明字串回報(不帶輸入值)
    let msgDeps = chkFsDeps({ fs }, { fs: ['mkdirSync', 'writeFileSync', 'renameSync', 'unlinkSync'] })
    if (msgDeps) {
        return { error: msgDeps }
    }

    //retries, fallbackOverwrite, 非預期輸入視為未給(K3; 經getOptReader, opt.debug為true時另輸出固定詞彙之警告, 不含輸入值); fallbackOverwrite只收原始布林true: 此旗標會放棄原子性, 不收new Boolean(false)等包裝物件
    let rd = getOptReader('wsemi fsWriteTextAtomic', optView(opt, { retries: retriesRaw, fallbackOverwrite: fallbackOverwriteRaw }))
    let retries = readRetries(rd)
    let fallbackOverwrite = readBool(rd, 'fallbackOverwrite')

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(recursive: 已存在之資料夾或指向資料夾之連結不視為錯誤; 沒有要建立之資料夾(純檔名即本進程工作目錄、UNC根)時為''而不建立), 失敗即回報建立之錯誤
    st.why = 'prepare'
    let fd = fsParentDir(fp, opt)
    if (fd !== '') {
        fs.mkdirSync(fd, { recursive: true })
    }

    //tmp, 與目標檔同資料夾(暫存名之格式見_fsSafe之tmpPathOf)
    let tmp = tmpPathOf(fp)
    st.tmp = tmp

    //writeFileSync, 寫入暫存檔, 失敗拋錯(暫存檔由呼叫端清除)
    st.why = 'write'
    fs.writeFileSync(tmp, c, 'utf8')

    //renameSync, 占用類錯誤重試, 其餘錯誤立即停止(retryBusy, 未給step: 事件為{ n }、{ n, ms, code})
    st.why = 'rename'
    let errLast = null
    try {
        retryBusy(() => fs.renameSync(tmp, fp), { retries, trace })
        st.tmp = '' //暫存檔已成為目標檔
        st.why = 'renamed'
        return { success: fp }
    }
    catch (err) {
        errLast = err
    }
    let bBusy = BUSY_CODES.includes(codeOf(errLast))

    //fallback, 僅限占用類錯誤且呼叫端同意: 退回直接覆寫目標檔(非原子)
    if (bBusy && fallbackOverwrite) {
        if (trace) {
            trace('fallback', { code: codeOf(errLast) })
        }
        st.why = 'fallback'
        detachTarget(fp, { fs }) //就地覆寫: 目標為他檔之硬連結者先移除該名稱再寫(R-FS-HARDLINK-01); 正常路徑之renameSync取代目錄項, 本即不改到其他名稱
        fs.writeFileSync(fp, c, 'utf8')
        st.why = 'overwritten'
        return { success: fp, overwritten: true }
    }

    throw errLast
}


/**
 * 後端nodejs原子寫入utf-8文字至檔案(暫存檔加rename)，注入fs版
 *
 * 先寫入同資料夾之暫存檔，再以rename取代目標檔，故寫入中途中止(行程被終止、當機)時，目標檔不會是寫到一半的半份，仍為原內容或完整新內容。適用於狀態檔、真理檔；不呼叫fsync，故不保證斷電後之耐久性
 *
 * Windows下目標檔被防毒、同步軟體或編輯器占用時rename會失敗(錯誤碼EPERM、EBUSY、EACCES，稱占用類)，此時重試至多opt.retries次，間隔依序為50、100、150…毫秒(同步阻塞等待)；非占用類錯誤立即停止不重試。重試用盡後：opt.fallbackOverwrite為true且最後錯誤為占用類時，退回直接覆寫目標檔(非原子，適用於可由真理重建之投影檔)，結果物件帶overwritten為true供呼叫端記錄警告；否則回傳error(適用於真理檔：退回非原子覆寫會失去中止不留半份之保證，寧可本次不寫)
 *
 * 任何失敗路徑皆清除暫存檔，且不同步拋錯，一律以結果物件回報；暫存檔名為「目標檔名.行程pid-時間戳base36-隨機4碼.tmp」，與目標檔同資料夾，若行程於寫入暫存檔後、rename前被強制終止，暫存檔會殘留(無從清理)；暫存檔名比目標檔名多約24字，目標檔名極長(接近檔案系統上限約255字元)時暫存檔建立會失敗而回傳error
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteTextAtomicCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱非空字串，必須給定；上層資料夾不存在時自動建立
 * @param {String} c 輸入檔案內容utf-8字串，必須給定(空字串為有效內容)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組(需提供mkdirSync、writeFileSync、renameSync、unlinkSync，供測試與替身)，必須給定
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入視為未給，預設3；讀取拋錯(存取器)時回傳error
 * @param {Boolean} [opt.fallbackOverwrite=false] 輸入重試用盡且最後錯誤為占用類時，是否退回直接覆寫目標檔，只有原始布林true才啟用(此旗標放棄原子性，故不收'true'、1、new Boolean(true)等)，其餘視為未給，預設false；讀取拋錯(存取器)時回傳error；退回覆寫時目標為他檔之硬連結(連結數大於1)者先移除該名稱再寫入新檔(R-FS-HARDLINK-01；判定用lstatSync、移除用unlinkSync，lstatSync用到時才檢查，缺者回傳error而不寫入)，正常路徑之更名本即取代目錄項而不改到其他硬連結
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.fallbackOverwrite為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值，如'[wsemi fsWriteTextAtomic] invalid opt.retries: must be a non-negative integer, using default 3')，出口為opt.funLog或console.warn，同一行程只警告一次，讀取拋錯視為未給，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，僅opt.debug為true時讀取，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，回調拋錯與回傳值皆忽略，預設null。type為'attempt'時為即將進行第n次rename嘗試(含n，由1起算)，'retry'時為rename遇占用類錯誤而即將同步等待ms毫秒後進行第n次嘗試(含n、ms、code：n由2起算，ms即實際間隔，code為上次錯誤碼字串)，'fallback'時為重試用盡而即將退回直接覆寫(含code)，'done'時為本次呼叫即將回傳(含ok為是否成功、reason：成功為'renamed'(rename成功)或'overwritten'(退回覆寫成功)，失敗為'prepare'(輸入無效或上層資料夾無法建立)、'write'(暫存檔寫入失敗)、'rename'(非占用類錯誤，或占用類用盡且未退回覆寫)、'fallback'(退回覆寫失敗))
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串(同fsWriteText)，退回直接覆寫成功時另帶overwritten為true；提供鍵error代表錯誤訊息(輸入無效時為說明字串，其餘為寫檔或rename之Error物件，注入之fs拋出非Error之值時為其字串)
 * @example
 * need test in nodejs.
 *
 * //see fsWriteTextAtomic
 *
 */
function fsWriteTextAtomicCore(fp, c, opt = {}) {
    let st = { fs: null, trace: null, tmp: '', why: '' }
    let res = null

    //work, 全部讀取與操作置於同一try內: 注入之fs可拋錯、opt可不可讀, 於try外即成同步拋錯
    try {
        res = work(fp, c, opt, st)
    }
    catch (err) {
        res = {
            error: toResultError(err), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    //清除尚未取代目標檔之暫存檔(任何失敗路徑), 失敗不拋錯
    if (st.tmp !== '') {
        try {
            st.fs.unlinkSync(st.tmp)
        }
        catch (e) {}
    }

    //done
    if (st.trace) {
        let ok = res.error === undefined
        st.trace('done', { ok, reason: st.why })
    }

    return res
}


export default fsWriteTextAtomicCore
