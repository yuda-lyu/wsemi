// import fs from 'fs'
import genPm from './genPm.mjs'
import pm2resolve from './pm2resolve.mjs'
import isestr from './isestr.mjs'
import fsParentDir from './_fsParentDir.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsErrCode, fsErrMsgNet, fsStateErr, isStateErr } from './_fsErrMsg.mjs'
import { fsErrRej } from './_toResultError.mjs'
import { opFailedMsg } from './_opFailed.mjs'
import { CODES } from './_diagCodes.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import optVal from './_optVal.mjs'
import { modeToKeep, setFdMode } from './_fsKeepMode.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'
import { entryOf, tmpPathOf } from './_fsSafe.mjs'
import { watchClose, waitClose, destroyStream } from './_fsStreamDone.mjs'


//totalMs: opt類參數, 有效數字且為大於0之計時毫秒(同fsDownloadFileVerifyCore), 非預期者視為未給(沒有整體時限), 不報錯、不夾至上限
let RULE_TOTAL_MS = { fn: 'fsDownloadFile', name: 'opt.totalMs', kind: 'enum', chk: { use: 'timer', gt: 0 } }


//genLimit, 整體時限: ms為null者沒有時限(guard原樣交回, signal為undefined)
//  guard包住請求期間之每個等待(fetch、pipeline), 逾時即以E_TIMEOUT_TOTAL落定, 不依賴被等待者是否響應signal; stop於傳輸完成或已出錯時呼叫, 其後之逾時不得取代先發生之結果
function genLimit(ms) {
    if (ms === null) {
        return { signal: undefined, err: () => null, guard: (pm) => pm, stop: () => {} }
    }
    let ac = new AbortController()
    let err = null
    let timer = null
    let pmLimit = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            err = fsStateErr('failed to download: the total time budget (opt.totalMs) is used up', 'E_TIMEOUT_TOTAL')
            reject(err)
            ac.abort(err)
        }, ms)
    })
    pmLimit.catch(() => {}) //逾時當下可沒有等待者(兩個等待之間)
    return {
        signal: ac.signal,
        err: () => err,
        guard: (pm) => Promise.race([pm, pmLimit]),
        stop: () => {
            clearTimeout(timer)
        },
    }
}


//cancelBody, 取消回應本體以釋放連線: 不等其完成(取消可遲遲不落定, 不得因此延後回報), 失敗(含沒有本體者)不影響結果
function cancelBody(res) {
    pm2resolve(() => res.body.cancel())()
}


//chkTarget, 核對下載目標(跟進連結), 不合者拋錯: 資料夾與指向資料夾之連結為EISDIR, 特殊項目為EINVAL, 讀不到狀態者拋原錯誤(R-FS-STATE-01); 不存在、檔案、懸空或互相指向之連結者續行(改名取代連結本身, 其結果由系統決定)
function chkTarget(fpOut, { fs }) {
    let ent = entryOf(fpOut, { fs, followLink: true })
    if (ent.kind === 'unknown') {
        throw ent.err
    }
    if (ent.kind === 'dir' || ent.kind === 'other') {
        let code = ent.kind === 'dir' ? 'EISDIR' : 'EINVAL'
        throw fsStateErr(opFailedMsg(code), code)
    }
}


//rejBeforeFetch, 送出請求之前失敗之拒絕值(R-FS-STATEERR-01): 相依無效與非Error之值為說明字串, 其餘為Error, 帶其系統錯誤碼; 沒有系統錯誤碼者(注入之相依所拋)不設code
function rejBeforeFetch(err) {
    let msg = `failed to download: ${fsErrMsgNet(err)}`
    if (typeof fsErrRej(err) === 'string') {
        return msg
    }
    let code = isStateErr(err) ? err.code : fsErrCode(err)
    return code === null ? new Error(msg) : fsStateErr(msg, code)
}


//downloadFile, 下載之完整流程; fixed為對外函數fsDownloadFile固定之{ fs, Readable, pipeline, path }(不讀opt之同名鍵), Core為null(取自opt)
async function downloadFile(urlIn, fpOut, opt, fixed) {
    //check urlIn, 網址(S4): 須為非空字串、可解析之http或https網址、不帶帳密(使用全域fetch無法安全處理帳密, 與fsDownloadFileVerifyCore一致); 與其他失敗一致以字串reject, 訊息依V19且不帶輸入值(V20)
    if (typeof urlIn !== 'string' || urlIn.trim() === '') {
        return Promise.reject(`invalid urlIn: must be a non-empty string`)
    }
    let u = null
    try {
        u = new URL(urlIn)
    }
    catch (err) {
        return Promise.reject(`invalid urlIn: must be a valid http or https url`)
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return Promise.reject(`invalid urlIn: must be a valid http or https url`)
    }
    if (u.username !== '' || u.password !== '') {
        return Promise.reject(`invalid urlIn: must not contain credentials`)
    }

    //check fpOut, 路徑須為非空字串且不含NUL(R-FS-INVALID-PATH-01; 非字串含包裝String物件皆無效), 先於fetch與寫檔
    let msgFpOut = chkFsPath(fpOut, 'fpOut')

    //check fpOut, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 先於讀取opt、建立資料夾與fetch(原以分隔字元結尾者先建資料夾、下載完才於改名失敗; Windows之改名把'a.txt/'當成a.txt)
    if (!msgFpOut && isProtectedFilePath(fpOut)) {
        msgFpOut = 'invalid fpOut: must be a file path'
    }
    if (msgFpOut) {
        return Promise.reject(msgFpOut)
    }

    //fs, Readable, pipeline, 非一般物件之opt各鍵視為未給, 讀取拋錯同未給(R-FS-DEPS-01規則7); 必須參數(urlIn、fpOut)之檢查先於讀取opt
    let { fs, Readable, pipeline } = fsDepsOpt(fixed === null ? opt : fixed, ['fs', 'Readable', 'pipeline'])

    //check, 注入之fs、Readable、pipeline缺漏為相依無效(R-FS-DEPS-01), 先於建立資料夾、fetch與寫檔, 以說明字串reject(不帶輸入值)
    let msgDeps = chkFsDeps({ fs, Readable, pipeline }, {
        fs: ['statSync', 'lstatSync', 'createWriteStream', 'renameSync'],
        Readable: ['fromWeb'],
        pipeline: 'function',
    })
    if (msgDeps) {
        return Promise.reject(msgDeps)
    }

    //optPath, 選配之path, 供平台語意與推導上層資料夾
    let optPath = fsDepsOpt(fixed === null ? opt : fixed, ['path'])

    //totalMs, 整體時限, 未給或非預期者為null(沒有整體時限); 其後至多讀一次opt.debug
    let rd = fsDepsOpt(opt, ['totalMs'])
    let col = optVal.defer()
    let totalMs = col.take(rd.totalMs, null, RULE_TOTAL_MS)
    col.flush(rd.opt)

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態、建立與送出請求之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fpOut, 'fpOut', optPath)
    if (msgName) {
        return Promise.reject(msgName)
    }

    //fpTo, 於呼叫當時定案為絕對路徑(R-FS-CWD-01), 其後之核對、開檔與改名只用此值; 成功時回傳者仍為所給之字串
    let fpTo = fsPathAbs(fpOut, optPath.path)

    //check, 送出請求之前之失敗(目標不合、讀不到狀態、上層建立失敗, 注入之fs與path.dirname所拋之任意值)皆於此回報
    try {

        //chkTarget, 先於建立上層資料夾與送出請求(原下載完成後才於改名失敗)
        chkTarget(fpTo, { fs })

        //fdOut, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fdOut = fsParentDir(fpTo, optPath)

        //createFolderRaw, 上層資料夾建立失敗即拋原錯誤, 經下方之catch回報其碼(R-FS-MKDIR-CHK-01; 原丟棄建立之結果, 誤報為其後開檔之ENOENT)
        createFolderRaw(fdOut, fs)
    }
    catch (err) {
        return Promise.reject(rejBeforeFetch(err))
    }

    //fpTemp, 先寫暫存檔, 成功才改名為正式檔名, 中斷時正式檔名不存在, 下次自然重新下載
    //  暫存檔名每次唯一(_fsSafe之tmpPathOf: '<fpOut>.<pid>-<時間>-<亂數>.tmp', 同Safe系): 原為固定名'<fpOut>.download', 同一fpOut之另一下載進行中時, 本次之失敗(含非2xx回應)會刪除其暫存檔(c774)
    let fpTemp = tmpPathOf(fpTo)

    //created, 本次是否已建立暫存檔: 失敗時只清除本次建立者(未建立者, 如非2xx回應、開檔失敗, 不刪除任何檔)
    let created = false

    //mode, 取代既有檔時沿用之權限位元(R-FS-ATOMIC-05), 無者為null
    let mode = null

    //pmFetch, res, 請求與其回應(逾時後才到之回應須取消其本體)
    let pmFetch = null
    let res = null

    //rs, 回應本體之讀取流
    let rs = null

    //ws, 暫存檔之寫入流; bErrWs、errWs, 其是否出錯與錯誤(可為null等任意值)
    let ws = null
    let bErrWs = false
    let errWs = null

    //pm
    let pm = genPm()

    //failBy, 清除本次建立之暫存檔並以所給之Error reject
    let failBy = (err) => {
        if (created) {
            try {
                fs.unlinkSync(fpTemp)
            }
            catch (e) {}
        }
        pm.reject(err)
    }

    //fail, 同failBy, 以帶脈絡之訊息與code組成Error
    let fail = (reason, code) => {
        failBy(fsStateErr(`failed to download: ${reason}`, code))
    }

    //limit, 整體時限, 自送出請求起算
    let limit = genLimit(totalMs)

    //攔截錯誤, 串流錯誤由pipeline轉為reject, 故與fetch、寫檔、改名之錯誤走同一個catch
    try {

        //fetch
        pmFetch = limit.signal === undefined ? fetch(urlIn) : fetch(urlIn, { signal: limit.signal })
        res = await limit.guard(pmFetch)

        //check, 狀態碼非2xx, 或沒有回應本體(204、205; 沒有內容可寫, 不以空檔取代既有之fpOut)
        if (!res.ok || res.body === null) {
            cancelBody(res)
            fail(`status[${res.status}] ${res.statusText}`, 'E_HTTP')
            return pm
        }

        //sizeExpected, 回應帶content-length且未經內容編碼與分塊傳輸時, 傳輸完核對大小
        //  content-encoding(gzip等)時fetch自動解壓而標頭為壓縮後大小, transfer-encoding存在時依RFC須忽略content-length, 兩者皆不核對否則誤判為截斷
        let sizeExpected = null
        let cl = res.headers.get('content-length')
        let ce = res.headers.get('content-encoding')
        let te = res.headers.get('transfer-encoding')
        if (isestr(cl) && /^\d+$/.test(cl.trim()) && (!isestr(ce) || ce.trim().toLowerCase() === 'identity') && !isestr(te)) {
            sizeExpected = Number(cl.trim())
        }

        //rs, ws, 暫存檔以排他方式建立(flags 'wx'): 同名項目已存在(含連結、他檔之硬連結、資料夾)即失敗(EEXIST等)而不經之寫入(R-FS-HARDLINK-01), 亦非本次建立而不清除
        //  寫入流開檔成功(open事件)即本次已建立; 不發open事件之注入fs以pipeline完成為已建立
        rs = Readable.fromWeb(res.body)
        mode = modeToKeep(fpTo, { fs, path: optPath.path, followLink: true }) //於建立暫存檔之前取得; 讀不到狀態者拋原錯誤(不得以預設之較寬權限就位)
        ws = watchClose(fs.createWriteStream(fpTemp, mode === null ? { flags: 'wx' } : { flags: 'wx', mode })) //建立即帶權限位元, 不先寬後窄
        if (ws && typeof ws.on === 'function') { //注入之寫入流無on者(只交給注入之pipeline消費)照舊可用, 以pipeline完成為已建立(774b外審sol R01)
            ws.on('open', (fd) => {
                created = true
                if (mode !== null) {
                    setFdMode(fd, mode, fs) //補回建立時被umask拿掉之位元
                }
            })
            ws.on('error', (err) => { //pipeline落定之後才出錯(如關閉時回報之寫入失敗)者, 無此監聽即成未捕捉例外
                if (!bErrWs) {
                    bErrWs = true
                    errWs = err
                }
            })
        }

        //pipeline, 讀取端與寫入端任一錯誤皆reject並銷毀兩端串流
        //  不用pipe, 因pipe不會把來源錯誤傳給目的端, 下載中途斷線時來源之error事件無人監聽, 呼叫端未掛uncaughtException即崩潰, 掛了則Promise永久pending
        await limit.guard(limit.signal === undefined ? pipeline(rs, ws) : pipeline(rs, ws, { signal: limit.signal }))
        limit.stop()
        created = true

        //waitClose, 暫存檔關閉後才核對、改名與回報完成(R-FS-STREAM-DONE-01): stream/promises之pipeline對不發出close之寫入流於finish即resolve
        await waitClose(ws)
        if (bErrWs) {
            throw errWs
        }

        //check size
        if (sizeExpected !== null) {
            let size = fs.statSync(fpTemp).size
            if (size !== sizeExpected) {
                fail(`size mismatch, content-length[${sizeExpected}] received[${size}]`, 'E_SIZE_MISMATCH')
                return pm
            }
        }

        //rename, 既有fpOut會被取代
        fs.renameSync(fpTemp, fpTo)

        pm.resolve(fpOut)
    }
    catch (err) {

        //errLimit, 已逾整體時限者以之為準(其後各端之錯誤為中止所致); 先停止計時, 清除期間之逾時不得取代先發生之錯誤
        let errLimit = limit.err()
        limit.stop()

        //逾時後才到之回應(fetch不響應中止者), 取消其本體
        if (errLimit !== null && res === null && pmFetch !== null) {
            pm2resolve(() => pmFetch)().then((r) => {
                if (r.state === 'success') {
                    cancelBody(r.msg)
                }
            })
        }

        //destroyStream, waitClose, 銷毀兩端(開檔同步拋錯、自訂之pipeline提早settle者其尚未銷毀), 暫存檔關閉後才清除與回報失敗: 尚未開檔者亦待其開檔後關閉, 使其後才建出之暫存檔仍被清除
        destroyStream(rs)
        destroyStream(ws)
        await waitClose(ws)

        //逾整體時限
        if (errLimit !== null) {
            failBy(errLimit)
            return pm
        }

        //code, 錯誤本身之系統錯誤碼(CODES.SYS); 其餘皆為E_NETWORK: 只在其cause者(fetch failed)、沒有者, 與Node之ERR_*(如連線中斷之ERR_STREAM_PREMATURE_CLOSE)
        let code = fsErrCode(err)
        fail(fsErrMsgNet(err), CODES.SYS.includes(code) ? code : 'E_NETWORK')
    }
    finally {
        limit.stop()
    }

    return pm
}


/**
 * 後端nodejs下載網址成為檔案
 *
 * 下載內容先寫入與fpOut同資料夾之暫存檔，傳輸完成且暫存檔關閉後才改名為fpOut(失敗者亦於暫存檔關閉後才清除並reject；R-FS-STREAM-DONE-01)，故中途失敗時fpOut不會殘留截斷檔。暫存檔名每次唯一(`<fpOut>.<pid>-<時間>-<亂數>.tmp`，同fsCopyFileSafe)，以排他方式(flags 'wx')建立：同名項目已存在(連結、他檔之硬連結、資料夾)即失敗而reject，不經之寫到他檔(R-FS-HARDLINK-01)，亦不刪除之。回應帶content-length且未經內容編碼與分塊傳輸時，改名前核對暫存檔大小。任何失敗(非2xx回應、連線被拒、下載中途斷線、大小不符、寫檔錯誤)皆reject訊息為`failed to download: 原因`之Error，由code得知原因(見〈回傳〉)，只清除本次建立之暫存檔(非2xx回應、開檔失敗等尚未建立者不刪除任何檔；訊息不帶網址與檔案路徑，原因為回應狀態、大小核對結果，或Node原生錯誤之固定詞彙加錯誤碼如'operation failed (code ENOENT)'、網路錯誤之'TypeError: fetch failed (code ECONNREFUSED)')；輸入檢查不通過(urlIn、fpOut非有效字串、未給opt.pipeline)時reject說明字串。同一fpOut之並行下載各用各的暫存檔，一方失敗不刪除他方之暫存檔，最後完成改名者為fpOut之內容。已知限制：行程中途被終止時暫存檔留下(唯一名，其後之下載不會取代或清除之；原固定名'<fpOut>.download'之殘留亦不再被移除)；暫存名之最末段超過255位元組者截短fpOut之檔名部分(R-FS-SAFE-01，尾段完整保留)，上層資料夾之路徑長度仍受系統限制；opt.pipeline須為stream/promises之pipeline(全部串流結束後才settle)，自訂之pipeline提早settle者，亦待寫入流關閉後才核對大小或清除暫存檔；注入之createWriteStream所回之寫入流不提供on(或不發open事件)者，以pipeline完成判定已建立，pipeline失敗時其暫存檔留下；「本次已建立」以開檔事件判定、不比對檔案識別，開檔後暫存名被他方換掉者失敗時仍會被刪除(路徑式操作之競態)
 *
 * fpOut為資料夾或指向資料夾之連結時，於建立上層資料夾與送出請求之前即失敗，code為'EISDIR'；為特殊項目(裝置等)者為'EINVAL'。讀不到fpOut之狀態(如無權限、開啟之檔案過多)者不當成不存在，亦於送出請求之前失敗，code為該系統錯誤碼(R-FS-STATE-01)，不寫入、不改名、不刪除任何檔。須建立上層資料夾而上層路徑中有一段是檔案者code為'ENOTDIR'
 *
 * 未給opt.totalMs者沒有整體時限(同fsDownloadFile)：伺服器不回應或持續緩慢傳送時，只受fetch自身之逾時限制。給了者自送出請求起算，涵蓋等待回應、傳輸與寫入暫存檔，逾時即中止請求並以code為'E_TIMEOUT_TOTAL'之Error reject(不等fetch或pipeline響應中止)，既有之fpOut不變；傳輸完成後之核對大小與改名不計入。另需[連續沒收到資料]之上限、重試或雜湊核對者改用fsDownloadFileVerifyCore(opt.stallMs、opt.totalMs；須給期望之sha256)
 *
 * 取代既有檔時保留其權限位元(R-FS-ATOMIC-05，只於非Windows；setuid、setgid、sticky不沿用)：fpOut為連結者以所指之檔為準；fpOut不存在、為懸空連結，或注入之fs取不到mode者依系統預設。權限於暫存檔建立時即帶上，不先寬後窄；檔案系統不支援設定權限者照常下載。擁有者與其他屬性不沿用
 *
 * Windows上，fpOut之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject說明字串'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpOut: must be a file path'，上層資料夾名之訊息為'invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpOut: must not contain a lone surrogate'
 *
 * 給了opt.path(提供resolve)者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；未給者照原字串交給opt.fs；回傳值與訊息仍為所給之字串。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDownloadFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} urlIn 輸入下載網址字串，須為非空字串、可解析之http或https網址且不帶帳密(user:password@)；不合者reject說明字串'invalid urlIn: must be a non-empty string'、'invalid urlIn: must be a valid http or https url'、'invalid urlIn: must not contain credentials'(不帶輸入值)，先於fetch與寫檔
 * @param {String} fpOut 輸入儲存檔案路徑字串，須為非空字串且不含NUL字元(非字串含包裝String物件皆無效)；不合者reject說明字串'invalid fpOut: must be a non-empty string'或'invalid fpOut: must not contain a NUL character'(不帶輸入值，與路徑不存在分開)，先於fetch與寫檔；須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即reject說明字串'invalid fpOut: must be a file path'(不依存在與否)，先於讀取opt、建立資料夾與fetch
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs，Core不自行匯入須由呼叫端注入，須提供statSync、lstatSync、createWriteStream、renameSync(資料夾之mkdirSync於用到時才檢查；失敗時以unlinkSync清除本次建立之暫存檔，缺漏或失敗者留下暫存檔)；createWriteStream所回串流須於檔案關閉後發出'close'，或以布林值之closed屬性表示是否已關閉，提供on而兩者皆無者等滿5秒才落定；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, createWriteStream, renameSync'(不帶輸入值，先於建立資料夾、fetch與寫檔)
 * @param {Function} opt.Readable 輸入stream之Readable，須提供fromWeb；缺漏同opt.fs，reject說明字串'invalid opt.Readable: must be an object providing fromWeb'
 * @param {Function} opt.pipeline 輸入stream/promises之pipeline，須為函數；缺漏同opt.fs，reject說明字串'invalid opt.pipeline: must be a function'
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導fpOut之上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Number} [opt.totalMs=null] 輸入整體時限毫秒數，有效數字且大於0至2147483647(計時器上限)(可帶小數、數字字串)，非預期之輸入(0、負數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給，不報錯，預設null代表沒有整體時限
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.totalMs為非預期之輸入而視為未給時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳下載後檔案路徑，引數無效與相依無效時reject字串，其餘reject帶code之Error(R-FS-STATEERR-01)：錯誤本身帶系統錯誤碼者code為該碼(如磁碟已滿為'ENOSPC')，非2xx回應與沒有回應本體之2xx回應(如204、205；不寫入空檔，既有之fpOut不變)為'E_HTTP'，收到之大小與content-length不符為'E_SIZE_MISMATCH'，opt.totalMs用盡為'E_TIMEOUT_TOTAL'，其餘連線或傳輸失敗為'E_NETWORK'(如'TypeError: fetch failed (code ECONNREFUSED)'，原因之錯誤碼只在訊息內；含只帶'ERR_'起首等非系統錯誤碼者)；送出請求之前由注入之相依拋出而沒有系統錯誤碼之Error，其拒絕值不設code
 * @example
 * //need test in nodejs
 *
 * //see fsDownloadFile
 *
 */
async function fsDownloadFileCore(urlIn, fpOut, opt = {}) {
    return downloadFile(urlIn, fpOut, opt, null)
}


export { downloadFile }
export default fsDownloadFileCore
