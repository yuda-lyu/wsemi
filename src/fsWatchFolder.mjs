import fs from 'fs'
import path from 'path'
import chokidar from 'chokidar'
import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import isestr from './isestr.mjs'
import fsIsFolder from './fsIsFolder.mjs'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'
import chkFsPath from './_chkFsPath.mjs'
import toResultError from './_toResultError.mjs'
import getDiag from './getDiag.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import { isMissing, statFollowOrNull, sameOfStats } from './_fsLink.mjs'
import { realUpDiff } from './_fsUpSeg.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import genWatchHold from './_watchHold.mjs'


//reAtomic, chokidar未輪詢時固定略過之路徑樣式(編輯器之暫存檔; 同其原始碼之DOT_RE): 監看路徑本身符合者, chokidar不發任何事件亦不報錯, 故改由本函數只對其內之項目套用(R-WATCH-ROOT-NAME-01)
let reAtomic = /\..*\.(sw[px])$|~$|\.subl.*\.tmp/

//timeInterval、timeBinaryInterval: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給chokidar, 其interval／binaryInterval經fs.watchFile須為uint32整數, 小數屬非預期; timeInterval亦交給setInterval), 非預期改用預設(100、300), 比照fsWatchFile
let RULE_TIME_INTERVAL = { fn: 'fsWatchFolder', name: 'opt.timeInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }
let RULE_TIME_BINARY_INTERVAL = { fn: 'fsWatchFolder', name: 'opt.timeBinaryInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }


/**
 * 後端nodejs基於chokidar提供偵測資料夾內檔案變更或出現或消失事件
 *
 * 因使用chokidar，變更至少要3秒才能監測，不適用於頻繁觸發事件之工作
 *
 * 監看路徑與各事件之規則：
 * ① 監看路徑尚不存在或不是資料夾者持續等候，出現後才開始監看(addDir)。為連結(符號連結、junction)者監看其所指之資料夾，事件之fp以所給之路徑起算；懸空或指向檔案之連結視同不存在。非Windows之系統上，監看路徑於連結之後接'..'者(如'link/../a')監看作業系統實際到達之資料夾，事件之fp以該資料夾之絕對路徑起算；開始監看後連結改指而到達他處者，視同②之連結改指
 * ② 監看路徑本身消失(刪除、更名、連結改指他處)時派發其unlinkDir並停止監看，其內各項目不保證逐一派發unlink，收到即應視為全部移除；其後同名之資料夾出現者重新監看，其內現有之項目重新派發addDir、add。更名或整個替換發生於兩次輪詢(opt.timeInterval)之間者同樣處理；Linux上新資料夾沿用同一inode編號者無法由此得知，由chokidar自行偵測
 * ③ 初次掃描(監看開始時)已存在之檔派發add；修改時間距當時不足2秒者可能仍在寫入，待連續2秒大小與修改時間皆不變才派發，持續寫入者於停止寫入後才派發。初次掃描之後新增或變更之檔亦於寫入穩定(約2秒)後才派發
 * ④ 監看之資料夾或其內之子資料夾無權列舉者以error事件通報，其餘項目照常監看；子資料夾者事件另有鍵fp為該子資料夾之絕對路徑。通報後恢復權限者不會自動補掃，須重新監看。有無通報與初次掃描是否完成(opt.onTrace之ready)無關
 * ⑤ opt.polling為false時，chokidar固定略過編輯器之暫存檔(名稱以'~'結尾、如'.a.txt.swp'與'.swx'結尾者、路徑含'.subl'其後有'.tmp'者)，不派發其事件；監看路徑本身之名稱符合者仍照常監看，只略過其內符合之項目，惟此時於0.1秒內先刪除再以同名建立之檔派發為unlink與add，而非change
 *
 * 停止監看(clear)時chokidar之unwatch同步拋錯或close被reject，記錄經getDiag(opt)之出口(R-DIAG-01規則14、20)：預設以console.error只輸出固定詞彙之label'[wsemi fsWatchFolder] can not unwatch'或'[wsemi fsWatchFolder] can not close watcher'與安全摘要{ errType, errCode }(不輸出錯誤本體、堆疊與路徑)；
 * opt.logDetail為true時改輸出遮罩後之細節；opt.funLog為函數時只交給它而不寫console；opt於建立時取快照。
 * 監聽器拋錯之通報同此出口(經evEmit，opt.logDetail、opt.funLog與上同一快照)：有error監聽者時以error事件交給它(程式化通道，不經診斷出口)，否則預設console.error'[wsemi fsWatchFolder] listener threw'與安全摘要，opt.logDetail為true時輸出遮罩後之細節，opt.funLog為函數時只交給它
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，監看之資料夾不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWatchFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入偵測資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.polling=false] 輸入是否使用輪循布林值，代表chokidar的usePolling，預設為false
 * @param {Integer} [opt.timeInterval=100] 輸入當polling為true時偵測檔案變更間隔時間整數，代表chokidar開啟polling時的interval，單位為毫秒ms，預設為100；亦為週期輪詢監看路徑是否仍為資料夾之間隔；須為1至2147483647之有效整數(數字字串亦可)，非預期(0、負數、小數、Infinity、超過2147483647、'0x10'、包裝物件、非數字等)視為未給而改用預設100，不報錯、不夾至上限
 * @param {Integer} [opt.timeBinaryInterval=300] 輸入當polling為true時偵測二進位檔案變更間隔時間整數，代表chokidar開啟polling時的binaryInterval，單位為毫秒ms，預設為300；須為1至2147483647之有效整數(數字字串亦可)，非預期(0、負數、小數、Infinity、超過2147483647、'0x10'、包裝物件、非數字等)視為未給而改用預設300，不報錯
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeInterval或opt.timeBinaryInterval為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數同一行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節(停止監看錯誤、監聽器拋錯之通報)，須為true才生效，同getDiag，建立時取快照，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數，格式為(label, safe, detail)=>{}：停止監看錯誤之記錄與監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)，opt.debug之警告以(msg, { fn, reason, key })呼叫；給予時皆只交給它而不寫console，未給則記錄寫console.error、警告寫console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'tick'時為每次週期輪詢(每timeInterval一次；含watching為是否已有watcher、exists為監看路徑目前是否為資料夾)，'watch'時為chokidar之watcher剛建立，'ready'時為chokidar初始掃描完成(其時仍可能有'hold'之檔尚未派發add)，'hold'時為初次掃描所得之檔可能仍在寫入而暫不派發其add(含fp為絕對路徑，見③)，'emit'時為即將對change監聽器派發一個事件(含kind為事件種類即change事件之type如add、change、unlink、addDir、unlinkDir，fp為path.resolve後之路徑字串，src為事件來源，'watcher'代表chokidar偵測到、'timer'代表週期輪詢發現監看資料夾已消失或已換成另一個資料夾而合成之unlinkDir)，'error'時為chokidar之watcher自身出錯(含fun為'watcher'，錯誤物件不傳出，請由error事件取得)，'unwatch'時為unWatch被呼叫且watcher尚存在(開始關閉；關閉完成前重複呼叫會重複通知)，'closed'時為watcher.close()已完成且watcher已設為null(可再次建立watcher)，'clear'時為clear被呼叫(僅首次)；clear後僅會再通知unwatch與closed(資源釋放之回報)，其餘事件不再通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響監看，預設null
 * @returns {Object} 回傳事件物件，包含on、clear函數，on可進行監聽change、error事件，clear為停止全部監聽(呼叫後不再派發監看之事件)，不須輸入。chokidar之watcher自身出錯(如監看之資料夾無權限EPERM、EACCES)以error事件回報{ fun: 'watcher', msg }，其內之子資料夾無權列舉者另有鍵fp。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，監聽error時請先以fun欄位分流，路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @example
 * need test in nodejs.
 *
 * import getFileName from './src/getFileName.mjs'
 * import fsDeleteFile from './src/fsDeleteFile.mjs'
 * import fsRenameFile from './src/fsRenameFile.mjs'
 * import fsCreateFolder from './src/fsCreateFolder.mjs'
 * import fsDeleteFolder from './src/fsDeleteFolder.mjs'
 * import fsRenameFolder from './src/fsRenameFolder.mjs'
 * import fsWatchFolder from './src/fsWatchFolder.mjs'
 *
 * let test = async () => {
 *     return new Promise((resolve, reject) => {
 *         let ms = []
 *
 *         let fp = './_test_fsWatchFolder'
 *
 *         fsDeleteFolder(fp)
 *
 *         let ev = fsWatchFolder(fp)
 *         ev.on('change', (msg) => {
 *             console.log(msg.type, getFileName(msg.fp))
 *             ms.push({ type: msg.type, fp: getFileName(msg.fp) })
 *         })
 *
 *         setTimeout(() => {
 *             fsCreateFolder(fp)
 *         }, 1)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(`${fp}/abc.txt`, 'abc', 'utf8')
 *         }, 3000)
 *
 *         setTimeout(() => {
 *             fsRenameFile(`${fp}/abc.txt`, `${fp}/abc.txt` + '.tmp')
 *         }, 6000)
 *
 *         setTimeout(() => {
 *             fsRenameFile(`${fp}/abc.txt` + '.tmp', `${fp}/abc.txt`)
 *         }, 9000)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(`${fp}/abc.txt`, 'def', 'utf8')
 *         }, 12000)
 *
 *         setTimeout(() => {
 *             fsCreateFolder(`${fp}/test-fd`)
 *         }, 15000)
 *
 *         setTimeout(() => {
 *             fsRenameFolder(`${fp}/test-fd`, `${fp}/test-fd` + '-tmp')
 *         }, 18000)
 *
 *         setTimeout(() => {
 *             fsRenameFolder(`${fp}/test-fd` + '-tmp', `${fp}/test-fd`)
 *         }, 21000)
 *
 *         setTimeout(() => {
 *             fsDeleteFile(`${fp}/abc.txt`)
 *         }, 24000)
 *
 *         setTimeout(() => {
 *             fsDeleteFolder(`${fp}/test-fd`)
 *         }, 27000)
 *
 *         setTimeout(() => {
 *             fsDeleteFolder(fp)
 *         }, 30000)
 *
 *         setTimeout(() => {
 *             ev.clear()
 *             console.log('ms', ms)
 *             resolve(ms)
 *         }, 33000)
 *
 *     })
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // addDir _test_fsWatchFolder
 * // add abc.txt
 * // unlink abc.txt
 * // add abc.txt.tmp
 * // unlink abc.txt.tmp
 * // add abc.txt
 * // change abc.txt
 * // addDir test-fd
 * // unlinkDir test-fd
 * // addDir test-fd-tmp
 * // unlinkDir test-fd-tmp
 * // addDir test-fd
 * // unlink abc.txt
 * // unlinkDir test-fd
 * // unlinkDir _test_fsWatchFolder
 * // ms [
 * //   { type: 'addDir', fp: '_test_fsWatchFolder' },
 * //   { type: 'add', fp: 'abc.txt' },
 * //   { type: 'unlink', fp: 'abc.txt' },
 * //   { type: 'add', fp: 'abc.txt.tmp' },
 * //   { type: 'unlink', fp: 'abc.txt.tmp' },
 * //   { type: 'add', fp: 'abc.txt' },
 * //   { type: 'change', fp: 'abc.txt' },
 * //   { type: 'addDir', fp: 'test-fd' },
 * //   { type: 'unlinkDir', fp: 'test-fd' },
 * //   { type: 'addDir', fp: 'test-fd-tmp' },
 * //   { type: 'unlinkDir', fp: 'test-fd-tmp' },
 * //   { type: 'addDir', fp: 'test-fd' },
 * //   { type: 'unlink', fp: 'abc.txt' },
 * //   { type: 'unlinkDir', fp: 'test-fd' },
 * //   { type: 'unlinkDir', fp: '_test_fsWatchFolder' }
 * // ]
 *
 */
function fsWatchFolder(fd, opt = {}) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFd = chkFsPath(fd, 'fd')
    if (msgFd) {
        throw new Error(msgFd)
    }

    //fd, 於呼叫當時定案為絕對路徑(R-FS-CWD-01): 是否存在之輪詢與建立監看皆在其後
    fd = fsPathAbs(fd, path)

    //polling
    let polling = get(opt, 'polling')
    if (!isbol(polling)) {
        polling = false
    }

    //timeInterval, 有效則取Number(v), 非預期(含Infinity、超出計時器上限、小數)改用預設, 不夾至上限
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let timeInterval = col.take(get(opt, 'timeInterval'), 100, RULE_TIME_INTERVAL)

    //timeBinaryInterval, 同timeInterval
    let timeBinaryInterval = col.take(get(opt, 'timeBinaryInterval'), 300, RULE_TIME_BINARY_INTERVAL)

    //ev
    let ev = evem() //change事件於chokidar回呼或setInterval內派發, 監聽器出錯不得殺行程, 故派發處以evEmit攔截

    //fpSpe
    let fpSpe = fd

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //optDiag, opt.logDetail、opt.funLog之快照(各讀一次; 停止監看錯誤之診斷與監聽器拋錯之通報〔evEmit〕共用, R-DIAG-01規則14、20)
    let optDiag = pickDiagOpt(opt)

    //opt之讀取皆已完成(最後為pickDiagOpt), 至多讀一次debug
    col.flush(opt)

    //diag, 診斷輸出出口(停止監看錯誤不原樣console輸出; 永不拋錯)
    let diag = getDiag(optDiag)

    //cleared, 是否已clear: 不再派發事件與建立監看, trace亦不再通知(unwatch、closed除外); 觀察回調可能於其內呼叫clear, 故於其後才判定
    let cleared = false

    //rootGone, 被監看之資料夾本身消失之unlinkDir是否已派發: 輪詢(timer)與chokidar皆可能偵測到該次消失, 而unWatch為延後(setTimeout 1ms)且close為非同步(watcher於其完成後才置null),
    //  期間下一次輪詢(輪詢回呼內耗時超過timeInterval時, 其到期時刻早於延後之unWatch而先執行)或chokidar之unlinkDir會重複派發, 故一次消失只派發一次, 建立新watcher時歸零
    let rootGone = false

    //fdr, 監看路徑之絕對路徑
    let fdr = path.resolve(fpSpe)

    //setRoot, 建立watcher時重新決定fpSpe與fdr: posix之連結後接'..'者展開為實際位置(R-FS-OVERLAP-01規則6), 因chokidar與path.resolve先依字面消去, 不展開則監看另一資料夾; 其餘寫法原樣
    //  連結可於呼叫本函數之後才出現或改指他處, 故每次建立皆重判; 存在與更換之判定(fsIsFolder、getStRoot)一律用所給之fd, 其依作業系統之次序解析
    let setRoot = () => {
        let fp = realUpDiff(fd, { fs, path })
        if (fp !== fpSpe) {
            fpSpe = fp
            fdr = path.resolve(fp)
        }
    }

    //stRoot, 建立watcher當下監看路徑所指資料夾之狀態, 供輪詢判定是否已換成另一個資料夾(R-WATCH-ROOT-REPLACE-01)
    let stRoot = null
    let getStRoot = () => {
        try {
            return statFollowOrNull(fd, { fs })
        }
        catch (err) {
            return null
        }
    }

    //isReplaced, 監看路徑是否已換成另一個資料夾: 任一狀態取不到或無檔案識別碼者無法判定, 不視為已更換
    //  連結之後接'..'者(posix)另比對實際位置: 同一資料夾隨其上層搬走而連結改指者, 識別碼相同, 但交給chokidar之路徑已不存在; 其餘寫法之realUpDiff恆回所給之fd而不成立
    let isReplaced = () => {
        if (realUpDiff(fd, { fs, path }) !== fpSpe) {
            return true
        }
        let st = getStRoot()
        return stRoot !== null && st !== null && sameOfStats(stRoot, st) === 'diff'
    }

    //send, 派發一個change事件
    let send = (type, fp, stats, src) => {
        if (trace && !cleared) {
            trace('emit', { kind: type, fp, src })
        }
        if (cleared) {
            return
        }
        evEmit(ev, 'change', [{ type, fp, stats }], { tag: 'fsWatchFolder', ...optDiag })
    }

    //sendError, 派發watcher之error事件, fp為無法列舉之子資料夾(只由本函數偵測者才有)
    let sendError = (err, fp = null) => {
        if (trace && !cleared) {
            trace('error', { fun: 'watcher' })
        }
        if (cleared) {
            return
        }
        let e = { fun: 'watcher', msg: toResultError(err) }
        if (fp !== null) {
            e.fp = fp
        }
        evEmit(ev, 'error', [e], { tag: 'fsWatchFolder', ...optDiag })
    }

    //holds, 初次掃描所得而可能尚未寫完之檔, 待其寫完才派發其add(R-WATCH-WRITE-01)
    let holds = genWatchHold({
        onHold: (fp) => {
            if (trace && !cleared) {
                trace('hold', { fp })
            }
        },
        onAdd: (fp, stats) => send('add', fp, stats, 'watcher'),
    })

    //chkDir, 子資料夾無權列舉者chokidar不通報(R-WATCH-DENIED-01), 故於其addDir後另以開啟該夾判定; 依序逐一開啟, 不同時占用大量檔案代碼
    //  errFds: chokidar已自行通報無法列舉之資料夾(部分平台), 不重複派發; 本函數已通報者, 其後chokidar對同一夾之通報略過一次
    let errFds = new Set()
    let ownFds = new Set()
    let pmDir = Promise.resolve()
    let chkDir = (fp) => {
        let w = watcher
        pmDir = pmDir.then(async () => {
            if (cleared || w !== watcher) {
                return
            }
            try {
                let d = await fs.promises.opendir(fp)
                await d.close()
            }
            catch (err) {
                if (isMissing(err) || w !== watcher || errFds.has(fp)) {
                    return
                }
                ownFds.add(fp)
                sendError(err, fp)
            }
        })
    }

    //getOptSkip, 監看路徑本身符合reAtomic者(未輪詢時): 關閉chokidar之atomic而自行對其內之項目套用同一樣式. 判定對象為交給chokidar之路徑(同chokidar)
    let getOptSkip = () => {
        if (polling || !reAtomic.test(path.normalize(fpSpe).replace(/[\\/]+$/, ''))) {
            return {}
        }
        return {
            atomic: false,
            ignored: (p) => {
                let r = path.relative(fdr, path.resolve(p))
                return r !== '..' && !r.startsWith(`..${path.sep}`) && reAtomic.test(r)
            },
        }
    }

    //timer
    let watcher = null
    let t = setInterval(() => {

        //exists, 每次輪詢皆查一次監看路徑是否為資料夾, 為連結者依其所指(R-WATCH-ROOT-LINK-01; chokidar亦跟進連結)
        let exists = fsIsFolder(fd, { followLink: true })
        if (trace) {
            trace('tick', { watching: watcher !== null, exists })
        }

        //check
        if (cleared) {
            return
        }
        if (watcher !== null) {

            //check, 若watcher已成功監聽fd, 但更名fd時會無法觸發; 於兩次輪詢之間被更名或移除而又出現同名之資料夾者, watcher仍監看舊資料夾, 視同消失後再出現
            if (!rootGone && (!exists || isReplaced())) {
                rootGone = true //一次消失只派發一次, 見rootGone
                holds.dropAll()

                //因監聽觸發狀態不能unWatch, 故要延遲呼叫

                //send, 資料夾已消失無法stat, stats比照chokidar之unlinkDir給undefined(原碼誤將fs.fstatSync函數本身塞入)
                send('unlinkDir', fdr, undefined, 'timer')
                if (cleared) {
                    return
                }

                setTimeout(() => {
                    unWatch()
                }, 1)
            }

            return
        }

        //check
        if (!exists) {
            return
        }

        //rootGone、stRoot, 新watcher之生命週期重新計算; 狀態須於建立watcher之前取得, 其後才更換者由下一次輪詢得知
        rootGone = false
        stRoot = getStRoot()
        setRoot() //於取狀態之後: 其間連結改指他處者, 下一次輪詢即判定為已更換
        errFds.clear()
        ownFds.clear()
        let ready = false

        //watcher
        watcher = chokidar.watch(fpSpe, {
            // persistent: true,
            // ignoreInitial: false,
            usePolling: polling,
            pollingInterval: timeInterval, //chokidar 6起更名(舊名interval保留別名)
            pollingBinaryInterval: timeBinaryInterval, //chokidar 6起更名(舊名binaryInterval保留別名)
            awaitWriteFinish: true, //須比較多延遲偵測檔案是否變更完成, 但對於連鎖驅動比較保險
            // depth: undefined,
            ...getOptSkip(),
        })

        //on
        watcher
            .on('all', (type, fp, stats) => {
                // console.log(type, fp, stats)
                //type=add,unlink,change,addDir,unlinkDir
                //注意當unlinkDir原本監聽的fd後, 就不會再觸發變更事件, 故外層用timer重新偵測

                //fp
                fp = path.resolve(fp)

                //isRoot, 是否為被監看之資料夾本身之unlinkDir; 該次消失已由輪詢派發則不重複派發, 否則標記為已派發(見rootGone)
                let isRoot = type === 'unlinkDir' && fdr === fp
                if (isRoot) {
                    if (rootGone) {
                        return
                    }
                    rootGone = true
                    holds.dropAll()
                }

                //check, 本身已消失之後, 舊watcher所得之新增與變更不派發: 同名資料夾再出現者由新watcher重新通知, 否則重複
                if (rootGone && (type === 'add' || type === 'addDir' || type === 'change')) {
                    return
                }

                //step, 初次掃描所得之檔可能尚未寫完者暫不派發
                type = holds.step(type, fp, stats, ready)
                if (type === null) {
                    return
                }

                //send
                send(type, fp, stats, 'watcher')
                if (cleared) {
                    return
                }

                //chkDir, 監看之資料夾本身無權列舉者chokidar已通報
                if (type === 'addDir' && fp !== fdr) {
                    chkDir(fp)
                }

                //check
                if (isRoot) {
                    //因監聽觸發狀態不能unWatch, 故要延遲呼叫
                    setTimeout(() => {
                        unWatch()
                    }, 1)
                }

            })
            .on('error', (err) => {
                //chokidar之FSWatcher為nodejs原生EventEmitter, 其對非ENOENT/ENOTDIR之錯誤(如EPERM、EACCES)會emit('error'), 無監聽者即throw殺行程, 故轉為ev之error事件
                let fp = get(err, 'path')
                if (isestr(fp)) {
                    fp = path.resolve(fp)
                    if (ownFds.delete(fp)) {
                        return //本函數已通報該夾, 見chkDir
                    }
                    errFds.add(fp)
                }
                sendError(err)
            })
            .on('ready', () => {
                ready = true
                if (trace && !cleared) {
                    trace('ready', {})
                }
            })
        if (trace) {
            trace('watch', {})
        }

    }, timeInterval)

    //unWatch
    let unWatch = () => {
        // console.log('call unWatch')
        if (watcher === null) {
            return
        }
        holds.dropAll()
        if (trace) {
            trace('unwatch', {})
        }
        try {
            watcher.unwatch(fpSpe)
        }
        catch (err) {
            diag('[wsemi fsWatchFolder] can not unwatch', diag.brief(err), () => err, 'error')
        }
        watcher.close()
            // .then(() => {})
            .catch((err) => {
                diag('[wsemi fsWatchFolder] can not close watcher', diag.brief(err), () => err, 'error')
            })
            .finally(() => {
                watcher = null
                // console.log('watcher=null')
                if (trace) {
                    trace('closed', {})
                }
            })
    }

    //clear
    let clear = () => {
        let first = !cleared
        cleared = true
        if (trace && first) {
            trace('clear', {})
        }
        unWatch()
        clearInterval(t)
    }

    //save
    ev.clear = clear

    return ev
}

export default fsWatchFolder
