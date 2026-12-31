import path from 'path'
import fs from 'fs'
import get from 'lodash-es/get.js'
import now2str from './now2str.mjs'
import haskey from './haskey.mjs'
import isbol from './isbol.mjs'
import isstr from './isstr.mjs'
import isestr from './isestr.mjs'
import iseobj from './iseobj.mjs'
import j2o from './_j2oBase.mjs' //不需診斷輸出, 用不含診斷出口之本體(排程第920項子項3)
import o2j from './_o2jBase.mjs'
import fsCreateFolder from './fsCreateFolder.mjs'
import fsIsFolder from './fsIsFolder.mjs'
import fsWatchFolder from './fsWatchFolder.mjs'
import evem from './evem.mjs'
import evEmitCore from './_evEmitCore.mjs'
import getTrace from './getTrace.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import optVal from './_optVal.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { fsErrSan } from './_fsErrMsg.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import getDiag from './getDiag.mjs'
import { getDiagEmit } from './_getDiagEmit.mjs'
import { isMissing, statOrNull, fileId } from './_fsLink.mjs'
import { mkErr } from './_fsRecord.mjs'
import { realUpDiff } from './_fsUpSeg.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { BUSY_CODES, retryBusy, removeEntry, ownedId } from './_fsSafe.mjs'


//timeInterval、timeBinaryInterval: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給chokidar, 其interval／binaryInterval經fs.watchFile須為uint32整數, 小數會使每個檔案回報ERR_OUT_OF_RANGE, 故小數亦屬非預期), 非預期改用預設(100、300)
let RULE_TIME_INTERVAL = { fn: 'fsEvem', name: 'opt.timeInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }
let RULE_TIME_BINARY_INTERVAL = { fn: 'fsEvem', name: 'opt.timeBinaryInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }


//事件名稱即事件檔案之檔名, 須為單一安全檔名: 不得使寫入目標離開事件資料夾, 不得含跨平台不合法之字元, 不得為Windows裝置名稱, 不得因Windows去掉結尾之.與空白而與他名衝突
let reEvNameBadChar = /[<>:"/\\|?*]/
let reEvNameDevice = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
let evNameMaxBytes = 200


//checkEvName, 回傳事件名稱不合法之原因字串(V19之期望描述'must ...', 不帶事件名稱, V20), 合法者回傳空字串
function checkEvName(evName) {
    if (typeof evName !== 'string') {
        return 'must be a string'
    }
    if (evName === '') {
        return 'must not be empty'
    }
    if (Buffer.byteLength(evName, 'utf8') > evNameMaxBytes) {
        return `must not be longer than ${evNameMaxBytes} bytes`
    }
    if (reEvNameBadChar.test(evName) || Array.from(evName).some((c) => c.charCodeAt(0) < 32)) {
        return 'must not contain a path separator, a control character or any of < > : " | ? *'
    }
    if (evName === '.' || evName === '..') {
        return 'must not be . or ..'
    }
    if (/[. ]$/.test(evName)) {
        return 'must not end with . or a space'
    }
    if (reEvNameDevice.test(evName)) {
        return 'must not be a Windows device name'
    }
    return ''
}


/**
 * 後端nodejs跨程序事件發布與訂閱，主要為通過檔案內容變更與監測進行傳遞事件
 *
 * 因使用chokidar，變更至少要3秒才能監測，不適用於頻繁觸發事件之工作
 *
 * 事件名稱即事件檔案在事件資料夾下之檔名，故須為單一安全檔名(非空字串、不超過200位元組、不含路徑分隔字元與<>:"|?*及控制字元、不為.或..、不以.或空白結尾、不為Windows裝置名稱如CON與NUL)，含.之名稱(如'user.login')原樣送達；不分大小寫之檔案系統上大小寫不同之名稱視為同一事件檔案
 *
 * Windows上，opt.fd之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面同步拋出Error，訊息為'invalid opt.fd: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid opt.fd: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid opt.fd: must not contain a lone surrogate'
 *
 * 非Windows之系統上，opt.fd於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準
 *
 * opt.fd之相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，其後讀寫事件檔之位置不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsEvem.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.fd='./_evps'] 輸入建置事件檔案所在資料夾路徑字串，須為非空字串且不含NUL字元；未給(undefined、null)取預設；決定寫入目標之鍵，給了而無效即同步拋出Error，不改用預設：非原始字串(含包裝String、Buffer)或讀取拋錯為'invalid opt.fd: must be a non-empty string'，空字串同，含NUL字元為'invalid opt.fd: must not contain a NUL character'(不帶輸入值)；讀此鍵故opt本身給了而非一般物件(陣列、類別實例、函數、字串等)或不可讀(已撤銷之Proxy)時同步拋出Error('invalid opt: must be a readable object')；皆先於建立資料夾，預設'./_evps'
 * @param {Boolean} [opt.polling=false] 輸入是否使用輪循布林值，代表chokidar的usePolling，預設為false
 * @param {Number|String} [opt.timeInterval=100] 輸入偵測檔案變更間隔時間，opt類參數(有效整數，正整數計時毫秒1~2147483647，須為整數〔交給chokidar〕，數字字串亦可，去頭尾空白後取值)，同時為內部週期輪詢事件資料夾是否存在之週期，與代表chokidar開啟polling時的interval，單位為毫秒ms，非預期之輸入(非有效數字、小數、0、負數、超過2147483647、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不夾至上限、不報錯，預設為100
 * @param {Number|String} [opt.timeBinaryInterval=300] 輸入當polling為true時偵測二進位檔案變更間隔時間，opt類參數(規則同opt.timeInterval)，代表chokidar開啟polling時的binaryInterval，單位為毫秒ms，非預期之輸入視為未給而改用預設，不夾至上限、不報錯，預設為300
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeInterval或opt.timeBinaryInterval為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入診斷是否於console輸出遮罩後之細節，須為true才生效，建立時讀一次，用於內部監看(fsWatchFolder，轉傳)之停止監看錯誤之記錄與其監聽器拋錯之通報，以及本函數自身派發給使用端監聽器時之拋錯通報(同一快照)，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷與警告之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，未給則用console.warn；另建立時讀一次(同一快照)，內部監看(fsWatchFolder，轉傳)之停止監看錯誤之記錄與監聽器拋錯之通報、本函數自身派發給使用端監聽器時之拋錯通報(無error監聽者時)皆以(label, { errType, errCode? }, detail)呼叫而不寫console，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'write'時為emit已寫出事件檔案(含evName為事件名稱，即檔名)，'ready'時為內部監看事件檔案資料夾之watcher已就緒(初始掃描完成，此後寫入之事件檔案才經穩定期後確實被接收；掃描當時2秒內曾寫入之事件檔案待其寫完才派發，可能晚於ready；不轉傳內部fsWatchFolder之事件流)，'fail'時為收取端讀事件檔失敗(已不存在者除外)而即將通報(含fun為'readEvent'、evName；不派發)，'skip'時為監看到檔案事件但略過(含reason為略過原因，'kind'代表事件種類非add與change如資料夾本身之addDir或事件檔之unlink，'content'代表檔案內容無法解析為非空物件；kind為監看事件之種類；evName為由檔名推得之事件名稱)，'emit'時為即將對本程序之監聽器派發一個事件(含evName為事件名稱；不含事件內容)，'clear'時為clear被呼叫(僅首次)；clear後不再通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響事件傳遞，預設null
 * @returns {Object} 回傳事件物件，包含on、emit、clear函數，on可進行監聽指定事件，emit為跨程序發布事件(寫入事件檔案後由各程序之watcher接收再於本地派發)，clear為停止全部監聽(呼叫後不再派發所接收之事件)，並只刪除本實例(本次呼叫所回傳之事件物件)經emit寫入之事件檔(以寫入後所記之dev與ino比對，已被他方換掉或取不到識別者不刪；同一事件名稱之事件檔為各實例共用之同一檔，他實例其後就地覆寫者仍視為本實例寫入而刪除)，事件資料夾只在由本實例建立(建立前不存在)、識別相同且已空時才移除(不遞迴)；opt.fd指向既有資料夾時，其中之其他檔案、他程序或他實例寫入之(他名稱之)事件檔與該資料夾本身皆保留(原遞迴刪除整個事件資料夾)，clear不須輸入、不拋錯(無法刪除者留下且不通報)。事件物件為原生EventEmitter(eventemitter3)。本程序之派發逐一呼叫監聽器(同evEmit之通知型)：某監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值各通報一次：有error監聽者於本程序逐一派發error事件{ fun: 'listener', name, msg, args }(僅本地不寫檔廣播)，無error監聽者則經opt.funLog(給予時只交給它)，否則console.error'[wsemi fsEvem] listener threw'與安全摘要(opt.logDetail為true時輸出遮罩後之細節)；事件名稱為'error'者其監聽器拋錯一律走該診斷出口(不重發error)，故事件名稱請避免使用'error'。emit之事件名稱不合法(見上，如非字串、空字串、含路徑分隔字元、'..')時不寫出任何檔案並同步拋出Error物件(訊息如'invalid evName: must be a string'，不帶事件名稱)，寫入事件檔案失敗(如資料夾無法寫入)時亦同步拋出Error物件(Node原生錯誤之訊息帶出路徑，改為固定詞彙加錯誤碼'operation failed (code EPERM)'，保留其code)，呼叫端須自行try。收取端讀事件檔失敗(無權限、被占用等；事件檔於通知後已不存在者照舊略過)不派發該事件，改於本程序派發error事件{ fun: 'readEvent', name: 事件名稱, msg: Error('failed to read event file') }(不寫檔廣播；訊息不帶路徑與原錯誤之訊息，系統錯誤碼設於code)，無error監聽者則同上經opt.funLog或console.error輸出固定詞彙'[wsemi fsEvem] can not read event file'與安全摘要(R-FS-RECORD-01)；內容無法解析為非空物件者照舊略過(onTrace之skip)
 * @example
 * need test in nodejs.
 *
 * import fsDeleteFolder from './src/fsDeleteFolder.mjs'
 * import fsEvem from './src/fsEvem.mjs'
 *
 * let test = async () => {
 *     return new Promise((resolve, reject) => {
 *         let ms = []
 *
 *         fsDeleteFolder('./_evps')
 *
 *         let ev = fsEvem()
 *
 *         ev.on('conut', (msg) => {
 *             console.log('conut', msg)
 *             ms.push(msg)
 *         })
 *
 *         let n = 0
 *         let t = setInterval(() => {
 *             n++
 *             ev.emit('conut', n)
 *             if (n >= 3) {
 *                 clearTimeout(t)
 *             }
 *         }, 3000)
 *
 *         setTimeout(() => {
 *             ev.clear()
 *             console.log('ms', ms)
 *             resolve(ms)
 *         }, 12000)
 *
 *     })
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // conut 1
 * // conut 2
 * // conut 3
 * // ms [ 1, 2, 3 ]
 *
 */
function fsEvem(opt = {}) {

    //fd, 決定寫入目標(事件檔所在資料夾)之鍵, 為dspec K3之例外(主控裁定, 第784項; R-OPT-WRITE-TARGET-01): 未給(undefined、null)取預設'./_evps', 給了而無效(非原始字串、空字串、含NUL、讀取拋錯)即同步拋錯(V19, 不帶輸入值), 不改用預設; opt本身給了而非一般物件或不可讀亦拋錯(rd.strict, dspec §4 V4丙); 皆先於任何讀寫檔
    let rd = getOptReader('wsemi fsEvem', opt, { keys: ['fd'] })
    let fd = rd.strict('fd', './_evps', (v) => typeof v === 'string', 'a non-empty string')
    let msgFd = chkFsPath(fd, 'opt.fd') || chkFsWinName(fd, 'opt.fd', {}, true) //空字串、含NUL(R-FS-INVALID-PATH-01之訊息), 含Windows上其他程式無法開啟或刪除之名稱(R-FS-WINNAME-01)
    if (msgFd !== null) {
        throw new Error(msgFd)
    }

    //fd, posix之連結後接'..'者先展開為實際位置(R-FS-OVERLAP-01規則6): 建立資料夾依作業系統之次序, 寫檔與監看之路徑(path.resolve)則先依字面消去, 不展開則兩者為不同之資料夾
    //  並於呼叫當時定案為絕對路徑(R-FS-CWD-01): 寫檔與監看皆在其後
    fd = fsPathAbs(realUpDiff(fd, { fs, path }), path)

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

    //keySys
    let keySys = get(opt, 'keySys')
    if (!isestr(keySys)) {
        keySys = '[::pkg_content::]'
    }

    //trace, 觀察回調(opt.onTrace), 未給時為null; 以入口之讀取器取自有屬性後組成物件交給getTrace(其以get讀取, 會讀到繼承鍵; R-TRACE-01), 讀取拋錯視為未給
    let trace = getTrace({ onTrace: rd.read('onTrace') })

    //cleared, 是否已clear: 收取端不再派發事件, trace亦不再通知; 觀察回調可能於其內呼叫clear, 故於其後才判定
    let cleared = false

    //written, 本實例寫入之事件檔(絕對路徑→寫入後之識別鍵dev與ino, 取不到為null): clear只刪除其中識別仍相同者(主控裁定, 第802項④: 原遞迴刪除整個事件資料夾, 指向既有資料夾者連同其中非事件檔一併刪除)
    let written = new Map()

    //fdOwn、fdId, 事件資料夾(建立時之絕對路徑)與其由本實例建立時(建立前不存在)之識別鍵: clear時只在識別相同且已空時移除該夾(rmdirSync只移除空資料夾, 不遞迴); 原已存在或取不到識別者為null(不移除)
    let fdOwn = null //於下方try內解析(解析拋錯時亦經finally警告, 外審sol第2輪#11)
    let fdId = null

    //check, 事件資料夾不存在則建立, 由本實例建立者記其識別
    //optDiag, 診斷之兩鍵(opt.logDetail須===true、opt.funLog須為函數, 其餘視為未給; 建立時讀一次), 轉傳給內部之fsWatchFolder(其停止監看錯誤之記錄與監聽器拋錯之通報), 並為本函數自身派發給使用端監聽器時之拋錯通報(evEmit)所用之同一快照(排程第621項①, R-DIAG-01規則20); 讀取時點同修前(建立事件資料夾之後)
    //flush, opt之讀取皆已完成(最後為pickDiagOpt)後才警告非預期之數值鍵(排程第437項①); 建立資料夾拋錯時亦於finally警告(同修前: 警告不因其後之失敗而遺失)
    //  debug與funLog取自入口之getOptReader(其已讀一次, 不再讀opt)
    let optDiag = null
    try {
        fdOwn = path.resolve(fd)
        if (!fsIsFolder(fd)) {
            fsCreateFolder(fd)
            if (fsIsFolder(fd)) {
                fdId = ownedId(fdOwn, fs)
            }
        }
        optDiag = pickDiagOpt(opt)
    }
    finally {
        col.flush({ debug: rd.debug, funLog: rd.funLog })
    }

    //writeEventFile
    let writeEventFile = (evName, msg) => {
        // console.log('writeEventFile', evName, msg)

        //check, 事件名稱須為單一安全檔名, 不合者不寫出任何檔案
        let why = checkEvName(evName)
        if (why !== '') {
            throw new Error(`invalid evName: ${why}`) //訊息不帶事件名稱(V19、V20)
        }

        //fp, 解析後之位置須恰在事件資料夾下且檔名即事件名稱(上方檢查之保險)
        let fdAbs = path.resolve(fd)
        let fp = path.resolve(fdAbs, evName)
        if (path.dirname(fp) !== fdAbs || path.basename(fp) !== evName) {
            throw new Error('invalid evName: must be a single file name inside the event folder')
        }
        // console.log('watchEmit fp ', fp)

        //check
        if (isstr(msg)) {
            //不用處理
        }
        else {
            msg = o2j(msg)
        }

        //writeFileSync, 原生錯誤之訊息帶出路徑, 改拋固定詞彙加錯誤碼之Error(R-FS-ERRMSG-01)
        try {
            fs.writeFileSync(fp, msg, 'utf8')
        }
        catch (err) {
            throw fsErrSan(err)
        }
        // console.log('writeFileSync', fp, msg)

        //written, 記本實例寫入之事件檔與其識別(每次寫入皆重取: 他方刪除後重建者以本實例最後一次寫入者為準), 供clear只刪除本實例寫入者
        written.set(fp, ownedId(fp, fs))

        //trace
        if (trace && !cleared) {
            trace('write', { evName })
        }

    }

    //optWatch
    let optWatch = {
        polling,
        timeInterval,
        timeBinaryInterval,
        ...optDiag,
        onTrace: null, //本物件之自有鍵, 使內部之fsWatchFolder不採用繼承者(R-TRACE-01)
    }
    if (trace) {
        //僅轉為本函數之ready通知, 不轉傳內部fsWatchFolder之事件流
        optWatch.onTrace = (e) => {
            if (e.type === 'ready' && !cleared) {
                trace('ready', {})
            }
        }
    }

    //report, 收取端讀事件檔失敗之通報: 有error監聽者於本程序逐一派發error事件{ fun: 'readEvent', name: 事件名稱, msg: Error('failed to read event file', 系統錯誤碼設code) }(不經覆寫後之ev.emit, 不寫檔廣播), 無監聽者經getDiag(同一快照之opt.logDetail、opt.funLog)輸出, 二擇一不重複; 通報本身不拋錯
    let report = (evName, err) => {
        if (trace && !cleared) {
            trace('fail', { fun: 'readEvent', evName })
        }
        if (cleared) {
            return
        }
        let e = mkErr('failed to read event file', err)
        try {
            if (ev.listenerCount('error') > 0) {
                evEmitCore(ev, 'error', [{ fun: 'readEvent', name: evName, msg: e }], {
                    tag: 'fsEvem',
                    ...optDiag,
                }, true, getDiagEmit)
                return
            }
            let diag = getDiag(optDiag)
            diag('[wsemi fsEvem] can not read event file', diag.brief(e), () => ({ event: evName, err }), 'error')
        }
        catch (err2) {}
    }

    //evl
    let evl = fsWatchFolder(fd, optWatch)

    //change
    evl.on('change', (msg) => {
        // console.log('fsWatchFolder change', msg.type, msg.fp)

        //check
        if (msg.type !== 'add' && msg.type !== 'change') {
            if (trace && !cleared) {
                trace('skip', { reason: 'kind', kind: msg.type, evName: path.basename(msg.fp) })
            }
            return
        }
        // console.log('msg.type', msg.type)

        //evName, 事件名稱即檔名(含.之名稱原樣, 不去掉最後一段)
        let evName = path.basename(msg.fp)
        // console.log('evName', evName)

        //content, 讀取失敗(已不存在除外: 事件檔於通知後被移除者略過)即通報且不派發(R-FS-RECORD-01, 同fsTaskCp之回報形態); 內容非物件者照舊略過(寫入端就地覆寫, 讀到寫一半之內容者由其後之change送達)
        let content = ''
        let errRead = null
        try {
            content = fs.readFileSync(msg.fp, 'utf8')
        }
        catch (err) {
            if (!isMissing(err)) {
                errRead = err
            }
            content = ''
        }
        if (errRead !== null) {
            report(evName, errRead)
            return
        }
        try {
            content = j2o(content)
        }
        catch (err) {}
        // console.log(evName, content)

        //check
        if (!iseobj(content)) {
            if (trace && !cleared) {
                trace('skip', { reason: 'content', kind: msg.type, evName })
            }
            return
        }

        //emit
        ev.emit(evName, { [keySys]: content })

    })

    //removeOwn, 只刪除本實例寫入之事件檔(識別仍相同之一般檔案; 經_fsSafe之removeEntry: 不跟進連結、占用類重試, 識別取不到或已被他方換掉者不刪; 同一事件名稱之事件檔為各實例共用之同一檔, 他實例其後就地覆寫者識別不變, 仍視為本實例寫入而刪除), 再於事件資料夾由本實例建立且識別相同時嘗試移除該夾(rmdirSync只移除空資料夾: 仍有他方之事件檔或使用端之檔者保留, 不重試ENOTEMPTY); 一律不拋錯(無法刪除者留下且不通報, 同原clear之不回報)
    let removeOwn = () => {
        for (let [fp, id] of written) {
            try {
                removeEntry(fp, { isDir: false, fs, join: null, retries: 3, trace: null, step: 'clear', id, requireId: true })
            }
            catch (err) {}
        }
        written.clear()
        if (fdId === null) {
            return
        }
        try {
            let s = statOrNull(fdOwn, { fs }, { bigint: true })
            if (s !== null && s.isDirectory() && fileId(s) === fdId) {
                retryBusy(() => fs.rmdirSync(fdOwn), { retries: 3, trace: null, step: 'clear', codes: BUSY_CODES }) //ENOTEMPTY不重試: 仍有他方之檔為常態(他實例之事件檔、使用端之檔), 不為之同步等待
                fdId = null //已移除: 其後之clear不再以舊識別移除(他方於原處重建之資料夾, 檔案系統可能重用ino)
            }
        }
        catch (err) {}
    }

    //clear, 停止監看, 並只刪除本實例寫入之事件檔與本實例建立之空事件資料夾(第802項④; 原遞迴刪除整個opt.fd)
    let clear = () => {
        let first = !cleared
        cleared = true
        if (trace && first) {
            trace('clear', {})
        }
        evl.clear()
        removeOwn()
    }

    //ev
    let ev = evem()
    ev.emit = function (evName, msg) { //攔截emit與額外處理
        // console.log('攔截ev.emit', evName, msg)
        let b = false
        if (iseobj(msg)) {
            b = haskey(msg, keySys)
        }
        if (b) {
            // console.log('攔截回call', evName, msg)
            let value = get(msg, keySys, null)
            let pkg = get(value, 'pkg', '')
            let time = get(value, 'time', '')

            //trace, 即將對本程序之監聽器派發
            if (trace && !cleared) {
                trace('emit', { evName: String(evName) })
            }

            //check
            if (cleared) {
                return false
            }

            //本地派發, 事件源於fsWatchFolder之change回呼故監聽器同步拋錯與拒絕須於此攔截; 逐一呼叫本程序之監聽器(不經覆寫後之ev.emit, 否則通報之error會被寫成事件檔而廣播至各程序)
            return evEmitCore(ev, evName, [pkg, time], {
                tag: 'fsEvem',
                ...optDiag, //監聽器拋錯之通報經同一快照之opt.logDetail、opt.funLog
            }, true, getDiagEmit)
        }
        else {
            // console.log('攔截不回call改寫檔', evName, msg)
            writeEventFile(evName, {
                pkg: msg,
                time: now2str(),
            })
        }
    }

    //save
    ev.clear = clear

    return ev
}


export default fsEvem
