// import fs from 'fs'
import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import isestr from './isestr.mjs'
import fsParentDir from './_fsParentDir.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import fsErrMsg, { fsErrMsgNet } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'
import { tmpPathOf } from './_fsSafe.mjs'


/**
 * 後端nodejs下載網址成為檔案
 *
 * 下載內容先寫入與fpOut同資料夾之暫存檔，傳輸完成後才改名為fpOut，故中途失敗時fpOut不會殘留截斷檔。暫存檔名每次唯一(`<fpOut>.<pid>-<時間>-<亂數>.tmp`，同fsCopyFileSafe)，以排他方式(flags 'wx')建立：同名項目已存在(連結、他檔之硬連結、資料夾)即失敗而reject，不經之寫到他檔(R-FS-HARDLINK-01)，亦不刪除之。回應帶content-length且未經內容編碼與分塊傳輸時，改名前核對暫存檔大小。任何失敗(非2xx回應、連線被拒、下載中途斷線、大小不符、寫檔錯誤)皆reject字串`failed to download: 原因`，只清除本次建立之暫存檔(非2xx回應、開檔失敗等尚未建立者不刪除任何檔；訊息不帶網址與檔案路徑，原因為回應狀態、大小核對結果，或Node原生錯誤之固定詞彙加錯誤碼如'operation failed (code ENOENT)'、網路錯誤之'TypeError: fetch failed (code ECONNREFUSED)')；輸入檢查不通過(urlIn、fpOut非有效字串、未給opt.pipeline)時reject說明字串。同一fpOut之並行下載各用各的暫存檔，一方失敗不刪除他方之暫存檔，最後完成改名者為fpOut之內容。已知限制：行程中途被終止時暫存檔留下(唯一名，其後之下載不會取代或清除之；原固定名'<fpOut>.download'之殘留亦不再被移除)；暫存名之最末段超過255位元組者截短fpOut之檔名部分(R-FS-SAFE-01，尾段完整保留)，上層資料夾之路徑長度仍受系統限制；opt.pipeline須為stream/promises之pipeline(全部串流結束後才settle)，自訂之pipeline於寫入流開檔前即settle者，其後才開出之暫存檔不被清除；注入之createWriteStream所回之寫入流不提供on(或不發open事件)者，以pipeline完成判定已建立，pipeline失敗時其暫存檔留下；「本次已建立」以開檔事件判定、不比對檔案識別，開檔後暫存名被他方換掉者失敗時仍會被刪除(路徑式操作之競態)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDownloadFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} urlIn 輸入下載網址字串，須為非空字串、可解析之http或https網址且不帶帳密(user:password@)；不合者reject說明字串'invalid urlIn: must be a non-empty string'、'invalid urlIn: must be a valid http or https url'、'invalid urlIn: must not contain credentials'(不帶輸入值)，先於fetch與寫檔
 * @param {String} fpOut 輸入儲存檔案路徑字串，須為非空字串且不含NUL字元(非字串含包裝String物件皆無效)；不合者reject說明字串'invalid fpOut: must be a non-empty string'或'invalid fpOut: must not contain a NUL character'(不帶輸入值，與路徑不存在分開)，先於fetch與寫檔；須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即reject說明字串'invalid fpOut: must be a file path'(不依存在與否)，先於讀取opt、建立資料夾與fetch
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入fs，Core不自行匯入須由呼叫端注入，須提供statSync、lstatSync、createWriteStream、renameSync(資料夾之mkdirSync於用到時才檢查；失敗時以unlinkSync清除本次建立之暫存檔，缺漏或失敗者留下暫存檔)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, createWriteStream, renameSync'(不帶輸入值，先於建立資料夾、fetch與寫檔)
 * @param {Function} opt.Readable 輸入stream之Readable，須提供fromWeb；缺漏同opt.fs，reject說明字串'invalid opt.Readable: must be an object providing fromWeb'
 * @param {Function} opt.pipeline 輸入stream/promises之pipeline，須為函數；缺漏同opt.fs，reject說明字串'invalid opt.pipeline: must be a function'
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導fpOut之上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @returns {Promise} 回傳Promise，resolve回傳下載後檔案路徑，reject回傳錯誤訊息字串
 * @example
 * //need test in nodejs
 *
 * //see fsDownloadFile
 *
 */
async function fsDownloadFileCore(urlIn, fpOut, opt = {}) {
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

    let fs = null
    let Readable = null
    let pipeline = null

    //讀取opt置於try內: opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出, 於async函數內未捕捉即以Error物件reject; 非下載失敗, 依通則轉字串; 必須參數(urlIn、fpOut)之檢查先於讀取opt(opt之getter拋錯不得蓋過之)
    try {

        //fs
        fs = get(opt, 'fs')

        //Readable
        Readable = get(opt, 'Readable')

        //pipeline
        pipeline = get(opt, 'pipeline')

    }
    catch (err) {
        return Promise.reject(fsErrMsg(err))
    }

    //check, 注入之fs、Readable、pipeline缺漏為相依無效(R-FS-DEPS-01), 先於建立資料夾、fetch與寫檔, 以說明字串reject(不帶輸入值)
    let msgDeps = chkFsDeps({ fs, Readable, pipeline }, {
        fs: ['statSync', 'lstatSync', 'createWriteStream', 'renameSync'],
        Readable: ['fromWeb'],
        pipeline: 'function',
    })
    if (msgDeps) {
        return Promise.reject(msgDeps)
    }

    //check, 注入之fs之lstatSync可拋出任意值, 於此轉字串reject(原以原值reject); 注入之path.dirname拋出者同
    try {

        //fdOut, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fdOut = fsParentDir(fpOut, opt)

        if (!fsIsFolderCore(fdOut, { fs })) {
            fsCreateFolderCore(fdOut, { fs })
        }
    }
    catch (err) {
        return Promise.reject(`failed to download: ${fsErrMsgNet(err)}`)
    }

    //fpTemp, 先寫暫存檔, 成功才改名為正式檔名, 中斷時正式檔名不存在, 下次自然重新下載
    //  暫存檔名每次唯一(_fsSafe之tmpPathOf: '<fpOut>.<pid>-<時間>-<亂數>.tmp', 同Safe系): 原為固定名'<fpOut>.download', 同一fpOut之另一下載進行中時, 本次之失敗(含非2xx回應)會刪除其暫存檔(c774)
    let fpTemp = tmpPathOf(fpOut)

    //created, 本次是否已建立暫存檔: 失敗時只清除本次建立者(未建立者, 如非2xx回應、開檔失敗, 不刪除任何檔)
    let created = false

    //pm
    let pm = genPm()

    //fail, 清除本次建立之暫存檔並以帶脈絡之訊息reject
    let fail = (reason) => {
        if (created) {
            try {
                fs.unlinkSync(fpTemp)
            }
            catch (err) {}
        }
        pm.reject(`failed to download: ${reason}`)
    }

    //攔截錯誤, 串流錯誤由pipeline轉為reject, 故與fetch、寫檔、改名之錯誤走同一個catch
    try {

        //fetch
        let res = await fetch(urlIn)
        if (!res.ok) {
            //取消body以釋放連線, 失敗不影響結果
            try {
                await res.body.cancel()
            }
            catch (err) {}
            fail(`status[${res.status}] ${res.statusText}`)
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
        let rs = Readable.fromWeb(res.body)
        let ws = fs.createWriteStream(fpTemp, { flags: 'wx' })
        if (ws && typeof ws.on === 'function') { //注入之寫入流無on者(只交給注入之pipeline消費)照舊可用, 以pipeline完成為已建立(774b外審sol R01)
            ws.on('open', () => {
                created = true
            })
        }

        //pipeline, 讀取端與寫入端任一錯誤皆reject並銷毀兩端串流
        //  不用pipe, 因pipe不會把來源錯誤傳給目的端, 下載中途斷線時來源之error事件無人監聽, 呼叫端未掛uncaughtException即崩潰, 掛了則Promise永久pending
        await pipeline(rs, ws)
        created = true

        //check size
        if (sizeExpected !== null) {
            let size = fs.statSync(fpTemp).size
            if (size !== sizeExpected) {
                fail(`size mismatch, content-length[${sizeExpected}] received[${size}]`)
                return pm
            }
        }

        //rename, 既有fpOut會被取代
        fs.renameSync(fpTemp, fpOut)

        pm.resolve(fpOut)
    }
    catch (err) {
        fail(fsErrMsgNet(err))
    }

    return pm
}


export default fsDownloadFileCore
