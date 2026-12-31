import fs from 'fs'
import path from 'path'
import chokidar from 'chokidar'
import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import fsIsFile from './fsIsFile.mjs'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'
import chkFsPath from './_chkFsPath.mjs'
import toResultError from './_toResultError.mjs'
import getDiag from './getDiag.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import genWatchHold from './_watchHold.mjs'
import { realUpDiff } from './_fsUpSeg.mjs'
import fsPathAbs from './_fsPathAbs.mjs'


//timeInterval、timeBinaryInterval: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給chokidar, 其interval／binaryInterval經fs.watchFile須為uint32整數, 小數會使每個檔案回報ERR_OUT_OF_RANGE, 故小數亦屬非預期), 非預期改用預設(100、300)
let RULE_TIME_INTERVAL = { fn: 'fsWatchFile', name: 'opt.timeInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }
let RULE_TIME_BINARY_INTERVAL = { fn: 'fsWatchFile', name: 'opt.timeBinaryInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }


/**
 * 後端nodejs基於chokidar提供偵測檔案內容變更或出現或消失事件
 *
 * 因使用chokidar，變更至少要3秒才能監測，不適用於頻繁觸發事件之工作
 *
 * 監看路徑與各事件之規則(同fsWatchFolder)：
 * ① 監看路徑尚不存在或不是檔案者持續等候，出現後才開始監看(add)。為連結者監看其所指之檔案，事件之fp為所給之路徑；懸空或指向資料夾之連結視同不存在。非Windows之系統上，監看路徑於連結之後接'..'者(如'link/../a.txt')監看作業系統實際到達之檔案，事件之fp為該檔之絕對路徑；開始監看後連結改指而到達另一檔者，派發原檔之unlink後改看該檔
 * ② 監看開始時已存在之檔派發add；修改時間距當時不足2秒者可能仍在寫入，待連續2秒大小與修改時間皆不變才派發，持續寫入者於停止寫入後才派發，其間被刪除者不派發。其後之新增與變更亦於寫入穩定(約2秒)後才派發
 *
 * 停止監看(clear)時chokidar之unwatch同步拋錯或close被reject，記錄經getDiag(opt)之出口(R-DIAG-01規則14、20)：預設以console.error只輸出固定詞彙之label'[wsemi fsWatchFile] can not unwatch'或'[wsemi fsWatchFile] can not close watcher'與安全摘要{ errType, errCode }(不輸出錯誤本體、堆疊與路徑)；
 * opt.logDetail為true時改輸出遮罩後之細節；opt.funLog為函數時只交給它而不寫console；opt於建立時取快照。
 * 監聽器拋錯之通報同此出口(經evEmit，opt.logDetail、opt.funLog與上同一快照)：有error監聽者時以error事件交給它(程式化通道，不經診斷出口)，否則預設console.error'[wsemi fsWatchFile] listener threw'與安全摘要，opt.logDetail為true時輸出遮罩後之細節，opt.funLog為函數時只交給它
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，監看之檔案不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWatchFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入偵測檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.polling=false] 輸入是否使用輪循布林值，代表chokidar的usePolling，預設為false
 * @param {Number|String} [opt.timeInterval=100] 輸入偵測檔案變更間隔時間，opt類參數(有效整數，正整數計時毫秒1~2147483647，須為整數〔交給chokidar〕，數字字串亦可，去頭尾空白後取值)，同時為週期輪詢監看檔案是否存在之週期，與代表chokidar開啟polling時的interval，單位為毫秒ms，非預期之輸入(非有效數字、小數、0、負數、超過2147483647、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不夾至上限、不報錯，預設為100
 * @param {Number|String} [opt.timeBinaryInterval=300] 輸入當polling為true時偵測二進位檔案變更間隔時間，opt類參數(規則同opt.timeInterval)，代表chokidar開啟polling時的binaryInterval，單位為毫秒ms，非預期之輸入視為未給而改用預設，不夾至上限、不報錯，預設為300
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeInterval或opt.timeBinaryInterval為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節(停止監看錯誤、監聽器拋錯之通報)，須為true才生效，同getDiag，建立時取快照，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數，格式為(label, safe, detail)=>{}：停止監看錯誤之記錄與監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)，opt.debug之警告以(msg, { fn, reason, key })呼叫；給予時皆只交給它而不寫console，未給則記錄寫console.error、警告寫console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'tick'時為每次週期輪詢(每timeInterval一次；含watching為是否已有watcher，exists為監看路徑目前是否為檔案(連結依其所指)，已有watcher時不查故為null)，'watch'時為chokidar之watcher剛建立，'ready'時為chokidar初始掃描完成(其時檔案仍可能為'hold'而尚未派發add)，'hold'時為初次掃描所得之檔可能仍在寫入而暫不派發其add(含fp為絕對路徑，見②)，'emit'時為即將對change監聽器派發一個事件(含kind為事件種類即change事件之type如add、change、unlink，fp為path.resolve後之路徑字串)，'error'時為chokidar之watcher自身出錯(含fun為'watcher'，錯誤物件不傳出，請由error事件取得)，'unwatch'時為unWatch被呼叫且watcher尚存在(開始關閉；關閉完成前重複呼叫會重複通知)，'closed'時為watcher.close()已完成且watcher已設為null，'clear'時為clear被呼叫(僅首次)；clear後僅會再通知unwatch與closed(資源釋放之回報)，其餘事件不再通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響監看，預設null
 * @returns {Object} 回傳事件物件，包含on、clear函數，on可進行監聽change、error事件，clear為停止全部監聽(呼叫後不再派發監看之事件)，不須輸入。chokidar之watcher自身出錯(如無權限EPERM、EACCES)以error事件回報{ fun: 'watcher', msg }。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，監聽error時請先以fun欄位分流，路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @example
 * need test in nodejs.
 *
 * import getFileName from './src/getFileName.mjs'
 * import fsDeleteFile from './src/fsDeleteFile.mjs'
 * import fsRenameFile from './src/fsRenameFile.mjs'
 * import fsWatchFile from './src/fsWatchFile.mjs'
 *
 * let test = async () => {
 *     return new Promise((resolve, reject) => {
 *         let ms = []
 *
 *         let fp = './_test_fsWatchFile.txt'
 *
 *         fsDeleteFile(fp)
 *
 *         let ev = fsWatchFile(fp)
 *         ev.on('change', (msg) => {
 *             console.log(msg.type, getFileName(msg.fp))
 *             ms.push({ type: msg.type, fp: getFileName(msg.fp) })
 *         })
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(fp, 'abc', 'utf8')
 *         }, 1)
 *
 *         setTimeout(() => {
 *             fsRenameFile(fp, fp + '.tmp')
 *         }, 3000)
 *
 *         setTimeout(() => {
 *             fsRenameFile(fp + '.tmp', fp)
 *         }, 6000)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(fp, 'def', 'utf8')
 *         }, 9000)
 *
 *         setTimeout(() => {
 *             fsDeleteFile(fp)
 *         }, 12000)
 *
 *         setTimeout(() => {
 *             ev.clear()
 *             console.log('ms', ms)
 *             resolve(ms)
 *         }, 15000)
 *
 *     })
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // add _test_fsWatchFile.txt
 * // unlink _test_fsWatchFile.txt
 * // add _test_fsWatchFile.txt
 * // change _test_fsWatchFile.txt
 * // unlink _test_fsWatchFile.txt
 * // ms [
 * //   { type: 'add', fp: '_test_fsWatchFile.txt' },
 * //   { type: 'unlink', fp: '_test_fsWatchFile.txt' },
 * //   { type: 'add', fp: '_test_fsWatchFile.txt' },
 * //   { type: 'change', fp: '_test_fsWatchFile.txt' },
 * //   { type: 'unlink', fp: '_test_fsWatchFile.txt' }
 * // ]
 *
 */
function fsWatchFile(fp, opt = {}) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        throw new Error(msgFp)
    }

    //fp, 於呼叫當時定案為絕對路徑(R-FS-CWD-01): 是否存在之輪詢與建立監看皆在其後
    fp = fsPathAbs(fp, path)

    //polling
    let polling = get(opt, 'polling')
    if (!isbol(polling)) {
        polling = false
    }

    //timeInterval, opt類參數(預設100), 須為有效數字且為正數計時毫秒(0<值<=2147483647, 可帶小數), 非預期(含Infinity、超過上限)視為未給、改用預設, 不夾至上限
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let timeInterval = col.take(get(opt, 'timeInterval'), 100, RULE_TIME_INTERVAL)

    //timeBinaryInterval, opt類參數(預設300), 同timeInterval
    let timeBinaryInterval = col.take(get(opt, 'timeBinaryInterval'), 300, RULE_TIME_BINARY_INTERVAL)

    //ev
    let ev = evem() //change事件於chokidar回呼內派發, 監聽器出錯不得殺行程, 故派發處以evEmit攔截

    //fpSpe
    let fpSpe = fp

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

    //lastType, 最近一次派發之事件種類(尚無為null); moved, 監看路徑是否已到達另一檔而正停止原watcher
    let lastType = null
    let moved = false

    //send, 派發一個change事件
    let send = (type, fp, stats) => {
        if (trace && !cleared) {
            trace('emit', { kind: type, fp })
        }
        if (cleared) {
            return
        }
        lastType = type
        evEmit(ev, 'change', [{ type, fp, stats }], { tag: 'fsWatchFile', ...optDiag })
    }

    //holds, 初次掃描所得而可能尚未寫完之檔, 待其寫完才派發其add(R-WATCH-WRITE-01)
    let holds = genWatchHold({
        onHold: (fp) => {
            if (trace && !cleared) {
                trace('hold', { fp })
            }
        },
        onAdd: (fp, stats) => send('add', fp, stats),
    })

    //timer
    let watcher = null
    let t = setInterval(() => {

        //check
        if (watcher !== null) {
            if (trace) {
                trace('tick', { watching: true, exists: null }) //已有watcher時不查檔案是否存在
            }

            //check, 監看路徑於連結之後接'..'(posix)而連結已改指, 到達另一檔者: watcher仍監看原位置, 故視同原檔消失, 停止後由其後之輪詢改看該檔; 其餘寫法之realUpDiff恆回所給之fp而不成立
            if (!moved && !cleared && realUpDiff(fp, { fs, path }) !== fpSpe && fsIsFile(fp, { followLink: true })) {
                moved = true
                if (lastType !== null && lastType !== 'unlink') { //原檔之add尚未派發(待其寫完)或已派發unlink者, 不另派發
                    send('unlink', path.resolve(fpSpe))
                }
                if (!cleared) {
                    unWatch()
                }
            }

            return
        }

        //exists, 為連結者依其所指(R-WATCH-ROOT-LINK-01; chokidar亦跟進連結); 用所給之fp, 其依作業系統之次序解析
        let exists = fsIsFile(fp, { followLink: true })
        let ready = false
        if (trace) {
            trace('tick', { watching: false, exists })
        }

        //check
        if (!exists || cleared) {
            return
        }

        //fpSpe, posix之連結後接'..'者展開為實際位置(R-FS-OVERLAP-01規則6), 因chokidar先依字面消去, 不展開則監看另一檔案; 其餘寫法原樣. 連結可於呼叫本函數之後才出現, 故於此時判定
        fpSpe = realUpDiff(fp, { fs, path })
        moved = false

        //watcher
        watcher = chokidar.watch(fpSpe, {
            // persistent: true,
            // ignoreInitial: false,
            usePolling: polling,
            pollingInterval: timeInterval, //chokidar 6起更名(舊名interval保留別名)
            pollingBinaryInterval: timeBinaryInterval, //chokidar 6起更名(舊名binaryInterval保留別名)
            awaitWriteFinish: true, //須比較多延遲偵測檔案是否變更完成, 但對於連鎖驅動比較保險
            // depth: undefined,
        })

        //on
        watcher
            .on('all', (type, fp, stats) => {
                // console.log(type, fp, stats)
                //type=add,change,unlink
                //注意當刪除監聽的fp後再新增同名檔案, 或更名監聽的fp再更名回同名檔案, 會觸發type='change'而不是'add'

                //fp
                fp = path.resolve(fp)

                //step, 初次掃描所得之檔可能尚未寫完者暫不派發
                type = holds.step(type, fp, stats, ready)
                if (type === null) {
                    return
                }

                //send
                send(type, fp, stats)

            })
            .on('error', (err) => {
                //chokidar之FSWatcher為nodejs原生EventEmitter, 其對非ENOENT/ENOTDIR之錯誤(如EPERM、EACCES)會emit('error'), 無監聽者即throw殺行程, 故轉為ev之error事件
                if (trace && !cleared) {
                    trace('error', { fun: 'watcher' })
                }
                if (cleared) {
                    return
                }
                evEmit(ev, 'error', [{ fun: 'watcher', msg: toResultError(err) }], { tag: 'fsWatchFile', ...optDiag })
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
            diag('[wsemi fsWatchFile] can not unwatch', diag.brief(err), () => err, 'error')
        }
        watcher.close()
            // .then(() => {})
            .catch((err) => {
                diag('[wsemi fsWatchFile] can not close watcher', diag.brief(err), () => err, 'error')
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

export default fsWatchFile
