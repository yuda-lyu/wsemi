import fs from 'fs'
import path from 'path'
import genPm from './genPm.mjs'
import { fsErrRej } from './_toResultError.mjs'
import { fsPlainErr, fsStateErr } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'
import { watchClose, waitClose } from './_fsStreamDone.mjs'
import fsPathAbs from './_fsPathAbs.mjs'


/**
 * 使用stream寫入utf8文字至檔案
 *
 * Windows上，create之fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject代碼為'EINVAL'之Error，訊息為'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * 寫入速度快於磁碟者，尚未寫出之內容累積於記憶體：每段寫入之前先等drain()落定，待寫之內容即不超過上限加最後一次寫入之內容：
 * ```
 * for (let get of parts) {
 *     let c = await get() //組成此段, 其間前一段同時寫出
 *     await w.drain()
 *     w.write(c)
 * }
 * ```
 * 於write回傳false之後立即等候者，待寫之內容同樣受限，但組成下一段與寫出前一段不能同時進行；磁碟較慢而每段須時間組成者，於寫入之前才等候較快
 *
 * 串流失敗時drain()亦落定，且早於create之Promise拒絕：要於失敗時提早離開迴圈者，於create之Promise之catch記下失敗，並於drain()之後再讓出一次事件圈(如setImmediate)才查看；未提早離開者，其後之write不寫入，失敗仍由create之Promise得知
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsBuildWriteStreamText.test.mjs Github}
 * @memberOf wsemi
 * @returns {Object} 回傳函數物件，提供create、write、drain、end函數：
 * create(fp)創建stream，fp為檔案路徑字串，回傳Promise，全部寫完且檔案已關閉(close)時resolve，故落定後可立即改名、刪除該檔或其所在之資料夾；失敗時一律reject帶code之Error，不同步拋出：①fp無效者code為'EINVAL'，訊息為說明字串(如'invalid fp: must be a non-empty string')，不開檔；fp以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集)亦同，訊息為'invalid fp: must be a file path'；本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首，其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')照常開啟 ②開檔、寫入或關閉失敗者由code得知原因(R-FS-STATEERR-01；已開檔者於檔案關閉後才reject；訊息為'operation failed (code ENOENT)'，不帶路徑)：不建立上層資料夾，上層不存在或為檔案者code為'ENOENT'，fp為資料夾或指向資料夾之連結者為'EISDIR'。該Promise已標記為已處理(呼叫端未接時不成為未處理之rejection，await者仍收到reject)
 * write(c)寫入字串與換行，c為字串(預設為行)，須於create後呼叫(未create即呼叫則同步拋錯)；回傳布林值：待寫之內容未達上限(Node之stream之highWaterMark)為true，已達上限為false(內容仍已收下，不必重寫)，create已失敗者不寫入而為true。end()之後不可再write：回傳true而不寫入，其時create之Promise尚未落定者以code為'ERR_STREAM_WRITE_AFTER_END'之Error reject，先前已收下而未寫出之內容可能遺失
 * drain()等待寫之內容寫出，回傳Promise，不reject：不須等候者(自上次全部寫出後未曾有write回傳false，或未create、已失敗、已end)立即resolve；須等候者於內容全部寫出後resolve，其間失敗、關閉或呼叫end()者亦resolve。宜於每次write之前呼叫(見上)；失敗時早於create之Promise拒絕而resolve，寫入是否成功由create之Promise得知
 * end()結束stream，回傳Promise，於stream關閉(close)後resolve，未create或stream已關閉(如開檔失敗)時直接resolve
 * @example
 * need test in nodejs.
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsBuildWriteStreamText'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/${fn}`
 *
 *     let bdw = fsBuildWriteStreamText()
 *
 *     let pm = bdw.create(fp)
 *     ms.push({ 'create': '' })
 *
 *     let failed = false
 *     pm.catch(() => {
 *         failed = true
 *     })
 *
 *     let parts = [async () => 'abc', async () => '中文']
 *     for (let get of parts) {
 *         let c = await get() //組成此段, 其間前一段同時寫出
 *         await bdw.drain()
 *         await new Promise((resolve) => setImmediate(resolve)) //讓出一次事件圈, 才看得到失敗
 *         if (failed) {
 *             break
 *         }
 *         bdw.write(c)
 *         ms.push({ 'write': c })
 *     }
 *     bdw.end()
 *
 *     await pm //失敗者於此拋出
 *
 *     let c = fs.readFileSync(fp, 'utf8')
 *     ms.push({ 'readFileSync': c })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 * // ms [
 * //   { create: '' },
 * //   { write: 'abc' },
 * //   { write: '中文' },
 * //   { readFileSync: 'abc\n中文\n' }
 * // ]
 *
 */
function fsBuildWriteStreamText() {

    //stream
    let stream = null

    //waiters, 目前串流之drain()等候者之resolve; 每次create各一份, 前一串流之事件不使後一串流之等候者提早落定
    let waiters = []

    //failed, 已呼叫create而串流失敗(createWriteStream同步拋錯或派發error), 之後write不動作
    let failed = false

    //create
    let create = (fp) => {

        //pm
        let pm = genPm()
        pm.catch(() => {}) //先標記已處理: 依範例流程(create→write→end→await pm)於await pm之前失敗(同步失敗即reject)或呼叫端未接時, 無此空catch即成為unhandledRejection(無處理器時行程以離開碼1結束); await pm者仍收到rejection

        //failed, waiters
        failed = false
        let ws = []
        waiters = ws

        //rejectFs, 檔案系統之失敗: 恆為Error(createWriteStream拋出或派發之值非Error者以其文字建立)
        let rejectFs = (err) => {
            let v = fsErrRej(err)
            pm.reject(typeof v === 'string' ? fsPlainErr(v) : v)
        }

        //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01), 以reject回報(不同步拋出)
        //  受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不開檔即拒收(createWriteStream以'w'截斷, Windows把'a.txt/'當成a.txt); 本機之Windows具名管道(isLocalPipeOut)照常開啟
        let msgFp = chkFsPath(fp, 'fp')
        if (!msgFp && isProtectedFilePath(fp) && !isLocalPipeOut(fp)) {
            msgFp = 'invalid fp: must be a file path'
        }

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 不開檔即依字面拒收(R-FS-WINNAME-01)
        if (!msgFp) {
            msgFp = chkFsWinName(fp, 'fp')
        }
        if (msgFp) {
            stream = null //無開啟中之串流, end直接resolve
            failed = true
            pm.reject(fsStateErr(msgFp, 'EINVAL'))
            return pm
        }

        //createWriteStream, 同步拋錯(無效路徑已於上方檢查, 此處為其他原因)時轉為reject
        //  串流於下一輪事件才開檔, 故以呼叫create當時之絕對路徑開啟(R-FS-CWD-01)
        try {
            stream = watchClose(fs.createWriteStream(fsPathAbs(fp, path), { flags: 'w', encoding: 'utf8' }))
        }
        catch (err) {
            stream = null //無開啟中之串流, end直接resolve
            failed = true
            rejectFs(err)
            return pm
        }

        //flush, drain()之等候者全部落定: 內容已全部寫出, 或不會再有drain事件(已end、出錯、關閉)
        let flush = () => {
            ws.splice(0).forEach((f) => f())
        }
        for (let ev of ['drain', 'finish', 'error', 'close']) {
            stream.on(ev, flush)
        }

        //settle, 寫完或失敗後, 檔案已關閉才落定(R-FS-STREAM-DONE-01); 於此先掛close之監聽, 使本Promise仍先於end()者落定
        let errEnd = null //{ err }
        let bDone = false
        let settle = () => {
            if (errEnd !== null) {
                rejectFs(errEnd.err)
            }
            else if (bDone) {
                pm.resolve()
            }
        }
        stream.on('close', settle)

        //finish
        stream.on('finish', () => {
            bDone = true
            waitClose(stream).then(settle)
        })

        //error
        stream.on('error', (err) => {
            failed = true
            if (errEnd === null) {
                errEnd = { err } //與fs系其他函數一致: Node原生錯誤為帶code之Error, 訊息為固定詞彙加錯誤碼(不帶路徑, V20)
            }
            waitClose(stream).then(settle)
        })

        return pm
    }

    //write
    let write = (c) => {

        //check, 已呼叫create而失敗者不動作(原於同步失敗後對null拋TypeError, 遮蔽根因且使呼叫端跳過await pm); 未呼叫create即write仍對null同步拋TypeError(須於create後呼叫)
        if (failed) {
            return true
        }

        //已end或已銷毀者, Node之write不回true(依版本為false或錯誤物件; 錯誤另由error事件回報), 但不須等候故為true
        return stream.write(c + '\n') === true || !stream.writableNeedDrain
    }

    //drain
    let drain = () => new Promise((resolve) => {
        if (stream !== null && stream.writableNeedDrain) {
            waiters.push(resolve)
        }
        else {
            resolve()
        }
    })

    //end
    let end = () => {
        let pmm = genPm()

        //check, 未create或串流已關閉(如開檔失敗後已自行destroy並派發close)時close不會再派發, 原為永久懸置(未create時同步拋錯)
        if (stream === null || stream.closed) {
            pmm.resolve()
            return pmm
        }

        stream.on('close', () => {
            //close事件才代表檔案可刪除
            pmm.resolve()
        })
        stream.end() //發出flush與close
        return pmm
    }

    //r
    let r = {
        create,
        write,
        drain,
        end,
    }

    return r
}


export default fsBuildWriteStreamText
