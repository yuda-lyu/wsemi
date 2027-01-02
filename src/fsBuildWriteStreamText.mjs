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
import readNewKey from './_optNewKey.mjs'
import { resolveTar } from './_fsWriteAtomic.mjs'
import { modeToKeep, setFdMode } from './_fsKeepMode.mjs'
import { newState, tmpPathOf, ownedId, commitTmpAsync, removeOwnedAsync } from './_fsSafe.mjs'


//MSG_KIND, opt.atomic為true時目標之種類不合(資料夾、連結、特殊項目)之訊息, 同原子寫入家族
let MSG_KIND = 'invalid fp: must be a file or not exist'


//prepAtomic, opt.atomic為true者於開檔前之判定與準備(R-FS-WRITE-ATOMIC-STREAM-01), 回傳{ tar, mode, st }: tar為目標之絕對路徑, mode為沿用之權限位元(R-FS-ATOMIC-05, 沒有者為null), st為就位與清除之狀態(st.tmp為同夾暫存檔); 目標名稱、種類不合或讀不到狀態者拋錯
//  st.retries為預設次數, 等待以計時器(不阻塞)
function prepAtomic(fp) {
    let rt = resolveTar(fp, 'fp', { fs, path, followLink: false })
    if (rt.error) {
        throw typeof rt.error === 'string' ? fsStateErr(rt.error, 'EINVAL') : rt.error
    }
    let tar = fsPathAbs(rt.tar, path)
    let st = newState()
    st.fs = fs
    st.tmp = tmpPathOf(tar)
    return { tar, mode: modeToKeep(tar, { fs, path }), st }
}


//settleAtomic, 暫存檔關閉後之收尾: 沒有錯誤(err為null, 否則為{ err })者改名就位, 就位失敗或已有錯誤者清除暫存檔(只刪本次建立者); 回傳Promise, resolve錯誤({ err })或null, 不reject
//  opened為false者未曾建立暫存檔(開檔失敗), 不清除(同名項目為他方所有)
async function settleAtomic({ tar, st, opened }, err) {
    if (err === null) {
        try {
            await commitTmpAsync(st.tmp, tar, st, MSG_KIND)
        }
        catch (e) {
            err = { err: e }
        }
    }
    if (err !== null && opened) {
        await removeOwnedAsync(st.tmp, false, st, st.tmpId)
    }
    return err
}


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
 * @param {Object} [opt={}] 輸入設定物件，於呼叫當下讀取一次，不可讀、不是物件或沒有自有之atomic鍵者視為未給；有自有之atomic鍵而不是一般物件者(陣列、類別實例)create()以'invalid opt: must be a readable object'拒絕，預設{}
 * @param {Boolean} [opt.atomic=false] 輸入是否寫於同一資料夾之暫存檔、正常結束才以改名取代目標布林值，預設false(直接寫入目標，開檔即清空既有內容)；未給、null與false相同；給了而不是布林值或讀取拋錯者create()以code為'EINVAL'之Error reject，訊息為'invalid opt.atomic: must be a boolean'，不開檔(不改為直接覆寫)。true者：
 * ①寫入期間目標維持原內容(原不存在者仍不存在)；開檔、寫入、關閉或就位失敗，或呼叫destroy()者，目標維持原內容並清除暫存檔
 * ②目標為既有檔案者整份取代，非Windows平台沿用其權限位元；為資料夾者以'EISDIR'、為連結(不分所指)或特殊項目者以'EINVAL' reject，訊息皆為'invalid fp: must be a file or not exist'，且於開檔前即拒收(預設模式會跟隨檔案符號連結寫入，兩者不同)；本機之Windows具名管道不能改名取代，以'invalid fp: must be a file path'拒收
 * ③就位時目標被其他程式占用者最多重試3次(合計約0.3秒，以計時器等待，不阻塞)，仍失敗者以其代碼(如'EPERM') reject；Windows上目標為唯讀者亦同，其他平台之唯讀目標會被取代
 * ④不建立上層資料夾；同時以同一目標寫入者各用各的暫存檔，後就位者為準；行程於結束前被強制終止者會留下暫存檔(名稱為「目標檔名.行程pid-時間戳base36-隨機4碼.tmp」，可刪除)，目標不受影響
 * @returns {Object} 回傳函數物件，提供create、write、drain、end函數，opt.atomic為true者另提供destroy函數：
 * create(fp)創建stream，fp為檔案路徑字串，可重複呼叫，其後之write、drain、end、destroy皆對最近一次者(前一次須先end()，不必等其落定：各次各自落定，互不影響)；回傳Promise，全部寫完且檔案已關閉(close)時resolve，故落定後可立即改名、刪除該檔或其所在之資料夾；失敗時一律reject帶code之Error，不同步拋出：①fp無效者code為'EINVAL'，訊息為說明字串(如'invalid fp: must be a non-empty string')，不開檔；fp以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集)亦同，訊息為'invalid fp: must be a file path'；本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首，其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')照常開啟 ②開檔、寫入或關閉失敗者由code得知原因(R-FS-STATEERR-01；已開檔者於檔案關閉後才reject；訊息為'operation failed (code ENOENT)'，不帶路徑)：不建立上層資料夾，上層不存在或為檔案者code為'ENOENT'，fp為資料夾或指向資料夾之連結者為'EISDIR'。該Promise已標記為已處理(呼叫端未接時不成為未處理之rejection，await者仍收到reject)
 * write(c)寫入字串與換行，c為字串(預設為行)，須於create後呼叫(未create即呼叫則同步拋錯)；回傳布林值：待寫之內容未達上限(Node之stream之highWaterMark)為true，已達上限為false(內容仍已收下，不必重寫)，create已失敗者不寫入而為true。end()之後不可再write：回傳true而不寫入，其時create之Promise尚未落定者以code為'ERR_STREAM_WRITE_AFTER_END'之Error reject，先前已收下而未寫出之內容可能遺失(opt.atomic為true而已開始就位者不在此限：create照常完成，該次內容不寫入)
 * drain()等待寫之內容寫出，回傳Promise，不reject：不須等候者(自上次全部寫出後未曾有write回傳false，或未create、已失敗、已end)立即resolve；須等候者於內容全部寫出後resolve，其間失敗、關閉或呼叫end()者亦resolve。宜於每次write之前呼叫(見上)；失敗時早於create之Promise拒絕而resolve，寫入是否成功由create之Promise得知
 * end()結束stream，回傳Promise，於stream關閉(close)後resolve，未create或stream已關閉(如開檔失敗)時直接resolve；opt.atomic為true者於就位或清除暫存檔之後才resolve，是否成功由create之Promise得知
 * destroy()放棄寫入，只於opt.atomic為true時提供：不就位並清除暫存檔，create之Promise以code為'ABORT_ERR'之Error reject(訊息為'aborted by destroy'；開檔、寫入或關閉於落定前亦失敗者同此，不回報其代碼)；回傳Promise，於清除後resolve，不reject，可重複呼叫。供組成內容之程式自行拋錯時使用；未create、已落定或已開始就位者不動作，其後之write不寫入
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
 * let testAtomic = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsBuildWriteStreamText'
 *     fsCreateFolder(fdt)
 *     let fp = `${fdt}/t2.txt`
 *     fs.writeFileSync(fp, 'old', 'utf8')
 *
 *     let w1 = fsBuildWriteStreamText({ atomic: true })
 *     let pm1 = w1.create(fp)
 *     w1.write('half')
 *     await w1.destroy() //放棄寫入
 *     await pm1.catch((err) => ms.push({ 'destroy': err.code }))
 *     ms.push({ 'kept': fs.readFileSync(fp, 'utf8') })
 *
 *     let w2 = fsBuildWriteStreamText({ atomic: true })
 *     let pm2 = w2.create(fp)
 *     w2.write('new')
 *     w2.end()
 *     await pm2 //已就位
 *     ms.push({ 'replaced': fs.readFileSync(fp, 'utf8') })
 *     ms.push({ 'files': fs.readdirSync(fdt) }) //不留暫存檔
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await testAtomic()
 * // ms [
 * //   { destroy: 'ABORT_ERR' },
 * //   { kept: 'old' },
 * //   { replaced: 'new\n' },
 * //   { files: [ 't2.txt' ] }
 * // ]
 *
 */
function fsBuildWriteStreamText(opt = {}) {

    //atomic, 於呼叫當下讀取一次; 給了而無效者不得改為直接覆寫原檔, 由create以reject回報
    let { err: msgAtomic, v: atomic = false } = readNewKey(opt, 'atomic', (v) => typeof v === 'boolean', 'a boolean')

    //cur, 最近一次create之狀態, 每次create各有一份, 各監聽函數只讀寫自己那一份: 前一次較晚才失敗或關閉者不影響後一次, 後一次亦不影響前一次之落定
    //  stream: 串流, 未create或未能建立者為null
    //  failed: 已失敗(createWriteStream同步拋錯或派發error)或已放棄, 之後write不動作
    //  waiters: drain()等候者之resolve
    //  job: 原子寫入, prepAtomic之回傳另含opened(暫存檔是否已由本次建立)、abort(destroy()之{ err }, 未呼叫者為null)與pmDone(就位或清除完成後resolve); 未給opt.atomic或開檔前即失敗者為null
    let newCur = () => ({ stream: null, failed: false, waiters: [], job: null })
    let cur = newCur()

    //create
    let create = (fp) => {

        //pm
        let pm = genPm()
        pm.catch(() => {}) //先標記已處理: 依範例流程(create→write→end→await pm)於await pm之前失敗(同步失敗即reject)或呼叫端未接時, 無此空catch即成為unhandledRejection(無處理器時行程以離開碼1結束); await pm者仍收到rejection

        //me, 本次之狀態
        let me = newCur()
        cur = me

        //rejectFs, 檔案系統之失敗: 恆為Error(createWriteStream拋出或派發之值非Error者以其文字建立)
        let rejectFs = (err) => {
            let v = fsErrRej(err)
            pm.reject(typeof v === 'string' ? fsPlainErr(v) : v)
        }

        //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01), 以reject回報(不同步拋出)
        //  受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不開檔即拒收(createWriteStream以'w'截斷, Windows把'a.txt/'當成a.txt); 本機之Windows具名管道(isLocalPipeOut)照常開啟
        //  opt.atomic為true者之管道不能以改名取代, 同受保護路徑拒收
        let msgFp = msgAtomic !== null ? msgAtomic : chkFsPath(fp, 'fp')
        if (!msgFp && isProtectedFilePath(fp) && (atomic || !isLocalPipeOut(fp))) {
            msgFp = 'invalid fp: must be a file path'
        }

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 不開檔即依字面拒收(R-FS-WINNAME-01)
        if (!msgFp) {
            msgFp = chkFsWinName(fp, 'fp')
        }
        if (msgFp) {
            me.failed = true //無開啟中之串流, end直接resolve
            pm.reject(fsStateErr(msgFp, 'EINVAL'))
            return pm
        }

        //createWriteStream, 同步拋錯(無效路徑已於上方檢查, 此處為其他原因)時轉為reject
        //  串流於下一輪事件才開檔, 故以呼叫create當時之絕對路徑開啟(R-FS-CWD-01)
        //  opt.atomic為true者以排他方式('wx')建立同夾之暫存檔, 權限位元於建立時即帶入(只會較窄)
        let jb = null
        let s = null
        try {
            if (atomic) {
                jb = prepAtomic(fp)
            }
            let fpOpen = jb === null ? fsPathAbs(fp, path) : jb.st.tmp
            let oOpen = { flags: jb === null ? 'w' : 'wx', encoding: 'utf8' }
            if (jb !== null && jb.mode !== null) {
                oOpen.mode = jb.mode
            }
            s = watchClose(fs.createWriteStream(fpOpen, oOpen))
        }
        catch (err) {
            me.failed = true //無開啟中之串流, end直接resolve
            rejectFs(err)
            return pm
        }
        me.stream = s

        //job, 暫存檔建立後即記其識別, 供就位與清除前比對(他方換掉者不就位亦不刪); 建立時被umask拿掉之權限位元以描述子補回
        if (jb !== null) {
            jb.opened = false
            jb.abort = null
            jb.pmDone = genPm()
            me.job = jb
            s.on('open', (fd) => {
                jb.opened = true
                jb.st.tmpId = ownedId(jb.st.tmp, fs)
                if (jb.mode !== null) {
                    setFdMode(fd, jb.mode, fs)
                }
            })
        }

        //flush, drain()之等候者全部落定: 內容已全部寫出, 或不會再有drain事件(已end、出錯、關閉)
        let flush = () => {
            me.waiters.splice(0).forEach((f) => f())
        }
        for (let ev of ['drain', 'finish', 'error', 'close']) {
            s.on(ev, flush)
        }

        //settle, 寫完或失敗後, 檔案已關閉才落定(R-FS-STREAM-DONE-01); 於此先掛close之監聽, 使本Promise仍先於end()者落定
        //  opt.atomic為true者另於就位(或清除暫存檔)之後才落定; 就位開始後才發生之錯誤不再影響結果; 已呼叫destroy()者一律以放棄回報, 其前後之開檔、寫入、關閉錯誤不取代之
        let errEnd = null //{ err }
        let bDone = false
        let bSettling = false
        let settle = () => {
            if (jb !== null) {
                if (!bSettling && (errEnd !== null || bDone)) {
                    bSettling = true
                    settleAtomic(jb, jb.abort !== null ? jb.abort : errEnd).then((err) => {
                        if (err !== null) {
                            me.failed = true
                            rejectFs(err.err)
                        }
                        else {
                            pm.resolve()
                        }
                        jb.pmDone.resolve()
                    })
                }
                return
            }
            if (errEnd !== null) {
                rejectFs(errEnd.err)
            }
            else if (bDone) {
                pm.resolve()
            }
        }
        s.on('close', settle)

        //finish
        s.on('finish', () => {
            bDone = true
            waitClose(s).then(settle)
        })

        //error
        s.on('error', (err) => {
            me.failed = true
            if (errEnd === null) {
                errEnd = { err } //與fs系其他函數一致: Node原生錯誤為帶code之Error, 訊息為固定詞彙加錯誤碼(不帶路徑, V20)
            }
            waitClose(s).then(settle)
        })

        return pm
    }

    //write
    let write = (c) => {

        //check, 已呼叫create而失敗者不動作(原於同步失敗後對null拋TypeError, 遮蔽根因且使呼叫端跳過await pm); 未呼叫create即write仍對null同步拋TypeError(須於create後呼叫)
        let { stream, failed } = cur
        if (failed) {
            return true
        }

        //已end或已銷毀者, Node之write不回true(依版本為false或錯誤物件; 錯誤另由error事件回報), 但不須等候故為true
        return stream.write(c + '\n') === true || !stream.writableNeedDrain
    }

    //drain
    let drain = () => new Promise((resolve) => {
        let { stream, waiters } = cur
        if (stream !== null && stream.writableNeedDrain) {
            waiters.push(resolve)
        }
        else {
            resolve()
        }
    })

    //end
    let end = () => {
        let { stream, failed, job } = cur

        //opt.atomic為true者於就位或清除完成後才resolve: 只關閉暫存檔時目標尚為原內容
        if (job !== null) {
            if (!failed) {
                stream.end()
            }
            return job.pmDone
        }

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

    //destroy, 放棄寫入, 只於給了opt.atomic(true或無效值)時提供: 未採暫存檔者原檔於開檔時即已截斷, 無從放棄
    if (atomic || msgAtomic !== null) {
        r.destroy = () => {
            let { stream, job } = cur
            if (job === null) {
                let pmm = genPm()
                pmm.resolve()
                return pmm
            }
            if (job.abort === null) { //重複呼叫者不重複掛監聽
                let err = fsStateErr('aborted by destroy', 'ABORT_ERR')
                let stop = () => {
                    stream.destroy(err) //已關閉者(就位中、已落定)不動作
                }
                cur.failed = true
                job.abort = { err } //已寫完而檔案尚在關閉者, 串流不再派發error, 由settle於就位前查看
                if (job.opened) {
                    stop()
                }
                else {
                    stream.once('open', stop) //開檔中者待其開啟才銷毀, 使暫存檔之識別已記下而得以清除; 開檔失敗者由error事件落定
                }
            }
            return job.pmDone
        }
    }

    return r
}


export default fsBuildWriteStreamText
