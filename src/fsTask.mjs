import fs from 'fs'
import crypto from 'crypto'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import cloneDeep from 'lodash-es/cloneDeep.js'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import genPm from './genPm.mjs'
import isarr from './isarr.mjs'
import optVal from './_optVal.mjs'
import sep from './sep.mjs'
import getFileName from './getFileName.mjs'
import ltdtDiffByKey from './ltdtDiffByKey.mjs'
import fsIsFolder from './fsIsFolder.mjs'
import fsCreateFolder from './fsCreateFolder.mjs'
import fsGetFilesWithHashInFolder from './fsGetFilesWithHashInFolder.mjs'
import getTrace from './getTrace.mjs'
import getOptReader from './getOptReader.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkHashType from './_chkHashType.mjs'
import getDiag from './getDiag.mjs'
import { readRecord, writeRecord } from './_fsRecord.mjs'


//levelLimit: opt類參數, 有效整數且為個數(iseint, use: 'count', min: 1), 非預期(含0、負數、小數、Infinity、'0x10'、包裝物件等)視為未給、改用預設1, 不報錯
let RULE_LEVEL_LIMIT = { fn: 'fsTask', name: 'opt.levelLimit', kind: 'eint', chk: { use: 'count', min: 1 } }

//timeInterval: opt類參數, 有效數字且為大於0之計時毫秒(isenum, use: 'timer', gt: 0; 交給setInterval, 小數直接使用不四捨五入), 非預期(含0、負數、Infinity、超過計時器上限、'0x10'、包裝物件等)視為未給、改用預設60000, 不報錯、不夾至上限
let RULE_TIME_INTERVAL = { fn: 'fsTask', name: 'opt.timeInterval', kind: 'enum', chk: { use: 'timer', gt: 0 } }


/**
 * 後端nodejs偵測指定資料夾下之檔案變化
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTask.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.levelLimit=1] 輸入列舉層數限制正整數，須為1至4294967295之有效整數(可為數字字串)，設定1為列舉資料夾下第一層的檔案，非預期之輸入(0、負數、小數、Infinity、'0x10'、包裝物件、null等)視為未給而改用預設，不報錯(給Infinity不代表無窮遍歷)，預設1；注意本選項之預設為1(只偵測第一層)，與fsGetFilesWithHashInFolder、fsTreeFolder等列舉函數之opt.levelLimit未給即窮舉全部層級不同(本函數預設維持1)；本函數內部以fsGetFilesWithHashInFolder列舉，並將已解析之層數轉交其opt.levelLimit
 * @param {String} [opt.typeHash='md5'] 輸入計算HASH方法字串，如'md5'、'sha1'、'sha256'，預設'md5'；選項名為typeHash，給opt.type無作用；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為'xxhash64'或crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時同步拋出Error('invalid opt.typeHash: must be \'xxhash64\' or one of crypto.getHashes()'，不帶輸入值)，不改用預設、先於建立紀錄資料夾與啟動計時器
 * @param {String} [opt.fdStorage='./_tkfs'] 輸入紀錄檔儲存資料夾路徑字串，存放紀錄各檔案雜湊之fpHash.json與任務關聯結果之fpResult.json，須為非空字串且不含NUL字元；未給(undefined、null)取預設；決定寫入目標之鍵，給了而無效即同步拋出Error，不改用預設：非原始字串(含包裝String、Buffer)或讀取拋錯為'invalid opt.fdStorage: must be a non-empty string'，空字串同，含NUL字元為'invalid opt.fdStorage: must not contain a NUL character'(不帶輸入值)；讀此鍵故opt本身給了而非一般物件(陣列、類別實例、函數、字串等)或不可讀(已撤銷之Proxy)時同步拋出Error('invalid opt: must be a readable object')；皆於fd之檢查之後、opt之其他鍵(含opt.typeHash)之前，先於建立紀錄資料夾與啟動計時器；有效字串但無法建立或使用為資料夾者(如該路徑已是檔案、無寫入權限)同步拋出Error('fsTask: opt.fdStorage can not be created or used as a folder')，不靜默(否則紀錄寫不出而每輪重複派發同一檔)，預設'./_tkfs'
 * @param {Number} [opt.timeInterval=60000] 輸入定時器偵測時長數字，單位為毫秒ms，須為大於0至2147483647(計時器上限)之有效數字(可帶小數、數字字串，小數直接使用不四捨五入)，非預期之輸入(0、負數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設，不報錯、不夾至上限，預設60000，為1分鐘
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit、opt.timeInterval為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'tick'時為定時器到期一次(含busy為上一輪掃描是否仍在進行，為true時本次到期略過)，'skip'時為本輪略過(含reason：'lock'為上一個change之pm尚未settle而本輪不掃描；'no listener'為掃描比對出有變更但change無監聽器而本輪不派發，其前仍有'scan'與'compare'事件)，'scan'時為一輪掃描開始或結束(含phase為'start'或'end'，結束時另含files為掃描到之檔案數、records為紀錄檔之筆數)，'compare'時為新舊比對結果(含add、del、diff、same為各類件數)，'emit'時為即將派發一個change事件(含kind為'add'、'del'或'diff'，fp為檔案路徑字串；本回調內移除change之全部監聽器者，其後接reason為'no listener'之'skip'而該次不派發)，'settle'時為該change之pm已settle而即將據以處理(含kind、fp、ok為任務是否成功)，'record'時為任務成功後紀錄檔fpHash.json已更新(含kind、fp)，'fail'時為一輪掃描因列舉檔案或計算雜湊失敗而中止，或紀錄檔fpHash.json讀寫失敗而即將通報(後者含fun為'readHash'或'writeHash'；讀取失敗者本輪不比對不派發，寫入失敗者不通知record)，'clear'時為已呼叫clear；clear後不再通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響偵測，預設null
 * @returns {Object} 回傳事件物件，建立後即以timeInterval定時偵測，on可進行監聽change事件，clear為停止偵測函數，另提供setResult與getAndEliminateResult紀錄與取得任務關聯結果。每輪偵測只派發一個變更檔並等待其msg.pm settle後才進行下一個(嚴格順序)，任務失敗(pm被reject)不更新紀錄故下輪會重試同一檔，持續失敗之檔會阻塞其後之檔(既有設計，呼叫端須自行決定重試上限或以resolve略過)。派發前change無監聽器(ev.listenerCount('change')為0)時不派發、不上鎖、不建msg.pm、不更新紀錄檔，下一輪再判：監聽器晚於首次偵測才掛(或once、off之後重掛)者，未派發之變更於其後之輪次以當下之檔案內容派發。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發：change為回覆型，監聽器同步拋錯時中止該次派發之其後監聽器；監聽器同步拋錯或回傳之原生Promise被reject(如async監聽器)時先reject該次msg.pm(視為任務失敗、不更新紀錄檔並解鎖)再通報(監聽器已以尚未落定之Promise回覆msg.pm者reject無效，解鎖依該Promise之落定，永不落定則鎖不解，見evEmit之呼叫端須知6)；其餘事件為通知型(某監聽器出錯，其後者照呼叫)。皆不使行程崩潰、不成unhandledRejection，每個拋出值以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要，路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)。紀錄檔之讀寫失敗一律回報不靜默(R-FS-RECORD-01，同fsTaskCp)：getResult、setResult、getAndEliminateResult遇fpResult.json讀取失敗(不存在除外，視為無紀錄)同步拋出Error('failed to read task result record')，內容不是JSON物件拋出Error('invalid task result record: must be a JSON object')，寫入失敗拋出Error('failed to write task result record')；掃描時fpHash.json讀取失敗(訊息'failed to read task record'或'invalid task record: must be a JSON object')本輪不比對不派發，任務成功後寫入失敗('failed to write task record')不更新紀錄(下輪再派發同一檔)，兩者皆以error事件回報{ fun: 'readHash'或'writeHash', msg: 上述Error }，無error監聽者時以console.error輸出固定詞彙與安全摘要；訊息皆不帶路徑與原錯誤之訊息，原錯誤為系統錯誤者其代碼設於code；紀錄檔以原子寫入更新，鍵表為無原型物件(鍵照字面取得，不經lodash get之路徑解析)
 * @example
 * //need test in nodejs
 *
 * import fsDeleteFile from './src/fsDeleteFile.mjs'
 * import fsCreateFolder from './src/fsCreateFolder.mjs'
 * import fsDeleteFolder from './src/fsDeleteFolder.mjs'
 * import fsTask from './src/fsTask.mjs'
 *
 * let test = async () => {
 *     return new Promise((resolve, reject) => {
 *         let ms = []
 *
 *         let fpc = './_tkfs'
 *         fsDeleteFolder(fpc) //預先清除fsTask持久化數據資料夾
 *
 *         let fpt = './_test_fsTask'
 *         fsDeleteFolder(fpt) //預先清除任務資料夾
 *
 *         let fpr = './_test_fsTask_result'
 *         fsCreateFolder(fpr) //創建結果資料夾
 *
 *         let ev = fsTask(fpt, { timeInterval: 500 })
 *         ev.on('change', (msg) => {
 *             console.log(msg.type, msg.fn)
 *
 *             //content
 *             let c = ''
 *             try {
 *                 c = fs.readFileSync(msg.fp, 'utf8')
 *             }
 *             catch (err) {}
 *
 *             if (msg.fn === 'abc.txt') {
 *                 //僅針對abc.txt任務
 *
 *                 if (msg.type === 'add' || msg.type === 'diff') {
 *                     //針對新增或變更任務
 *
 *                     console.log(`task[${msg.fn}]`, `content[${c}]`, 'calculating')
 *                     ms.push({ type: msg.type, fp: msg.fn, content: c, mode: 'calculating' })
 *
 *                     //模擬計算延遲
 *                     setTimeout(() => {
 *
 *                         //模擬計算完儲存結果
 *                         fs.writeFileSync(`${fpr}/res1.json`, 'res1', 'utf8')
 *                         fs.writeFileSync(`${fpr}/res2.json`, 'res2', 'utf8')
 *
 *                         //使用setResult紀錄完成分析後之關聯結果檔
 *                         ev.setResult(msg.fp, msg.hash, [
 *                             {
 *                                 type: 'file',
 *                                 path: `${fpr}/res1.json`,
 *                             },
 *                             {
 *                                 type: 'file',
 *                                 path: `${fpr}/res2.json`,
 *                             },
 *                         ])
 *
 *                         console.log(`task[${msg.fn}]`, `content[${c}]`, 'save-result')
 *                         ms.push({ type: msg.type, fp: msg.fn, content: c, mode: 'save-result' })
 *
 *                         msg.pm.resolve()
 *                     }, 2000)
 *
 *                 }
 *                 else { //msg.type === 'del'
 *                     //針對任務刪除
 *
 *                     console.log(`task[${msg.fn}]`, 'remove-task')
 *                     ms.push({ type: msg.type, fp: msg.fn, mode: 'remove-task' })
 *
 *                     //刪除任務時, 自動刪除關聯結果檔
 *                     let rrs = ev.getAndEliminateResult(msg.fp, msg.hash)
 *                     // console.log('rrs', rrs)
 *                     for (let k = 0; k < rrs.length; k++) {
 *                         fsDeleteFile(rrs[k].path)
 *                     }
 *
 *                     console.log(`task[${msg.fn}]`, 'remove-result')
 *                     ms.push({ type: msg.type, fp: msg.fn, mode: 'remove-result' })
 *
 *                     msg.pm.resolve()
 *                 }
 *
 *             }
 *             else {
 *                 //針對其他任務
 *
 *                 console.log(`task[${msg.fn}]`, `content[${c}]`, 'skip')
 *                 ms.push({ type: msg.type, fp: msg.fn, content: c, mode: 'skip' })
 *                 msg.pm.resolve()
 *             }
 *
 *         })
 *
 *         setTimeout(() => {
 *             fsCreateFolder(fpt)
 *         }, 1)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(`${fpt}/abc.txt`, 'abc', 'utf8')
 *         }, 3000)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(`${fpt}/abc.txt`, 'mnop', 'utf8')
 *             fs.writeFileSync(`${fpt}/def.txt`, 'def', 'utf8')
 *         }, 6000)
 *
 *         setTimeout(() => {
 *             fsDeleteFile(`${fpt}/abc.txt`)
 *         }, 9000)
 *
 *         setTimeout(() => {
 *             fsDeleteFolder(fpt) //最終階段清除任務資料夾
 *         }, 12000)
 *
 *         setTimeout(() => {
 *             ev.clear() //結束後中止ev
 *             fsDeleteFolder(fpc) //結束後清除fsTask持久化數據資料夾
 *             fsDeleteFolder(fpr) //結束後清除結果資料夾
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
 * // add abc.txt
 * // task[abc.txt] content[abc] calculating
 * // task[abc.txt] content[abc] save-result
 * // add def.txt
 * // task[def.txt] content[def] skip
 * // diff abc.txt
 * // task[abc.txt] content[mnop] calculating
 * // task[abc.txt] content[mnop] save-result
 * // del abc.txt
 * // task[abc.txt] remove-task
 * // task[abc.txt] remove-result
 * // del def.txt
 * // task[def.txt] content[] skip
 * // ms [
 * //   { type: 'add', fp: 'abc.txt', content: 'abc', mode: 'calculating' },
 * //   { type: 'add', fp: 'abc.txt', content: 'abc', mode: 'save-result' },
 * //   { type: 'add', fp: 'def.txt', content: 'def', mode: 'skip' },
 * //   { type: 'diff', fp: 'abc.txt', content: 'mnop', mode: 'calculating' },
 * //   { type: 'diff', fp: 'abc.txt', content: 'mnop', mode: 'save-result' },
 * //   { type: 'del', fp: 'abc.txt', mode: 'remove-task' },
 * //   { type: 'del', fp: 'abc.txt', mode: 'remove-result' },
 * //   { type: 'del', fp: 'def.txt', content: '', mode: 'skip' }
 * // ]
 *
 */
function fsTask(fd, opt = {}) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFd = chkFsPath(fd, 'fd')
    if (msgFd) {
        throw new Error(msgFd)
    }

    //fdStorage, 決定寫入目標(紀錄檔所在資料夾)之鍵, 為dspec K3之例外(主控裁定, 第784項; R-OPT-WRITE-TARGET-01): 未給(undefined、null)取預設'./_tkfs', 給了而無效(非原始字串、空字串、含NUL、讀取拋錯)即同步拋錯(V19, 不帶輸入值), 不改用預設; opt本身給了而非一般物件或不可讀亦拋錯(rd.strict, dspec §4 V4丙); 先於讀取其他鍵(opt本身之判定先於lodash get之讀取)、建立紀錄資料夾與啟動計時器
    let rd = getOptReader('wsemi fsTask', opt, { keys: ['fdStorage'] })
    let fdStorage = rd.strict('fdStorage', './_tkfs', (v) => typeof v === 'string', 'a non-empty string')
    let msgStorage = chkFsPath(fdStorage, 'opt.fdStorage') //空字串、含NUL(R-FS-INVALID-PATH-01之訊息)
    if (msgStorage !== null) {
        throw new Error(msgStorage)
    }

    //typeHash, 雜湊演算法(安全相關opt, W-08): 未給(undefined、null)取預設'md5', 給了而無效即同步拋錯(C20, 先於建立紀錄資料夾與啟動計時器), 不改用預設; 允許集合為'xxhash64'與crypto.getHashes()
    let typeHash = get(opt, 'typeHash')
    let msgType = chkHashType(typeHash, { crypto, xx: true, name: 'opt.typeHash' })
    if (msgType) {
        throw new Error(msgType)
    }
    if (typeHash === undefined || typeHash === null) {
        typeHash = 'md5'
    }

    //levelLimit, 有效則取Number(v), 非預期(含0、負數、小數、Infinity、'0x10'、包裝物件、null)改用預設1
    //  數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let levelLimit = col.take(get(opt, 'levelLimit', null), 1, RULE_LEVEL_LIMIT)

    //timeInterval, 有效則取Number(v)(小數直接使用, 不四捨五入), 非預期(含0、負數、Infinity、超過計時器上限、'0x10'、包裝物件)改用預設1min, 不夾至上限
    let timeInterval = col.take(get(opt, 'timeInterval', null), 60 * 1000, RULE_TIME_INTERVAL)

    //trace, 觀察回調(opt.onTrace), 未給時為null; clear後設為null不再通知
    let trace = getTrace(opt)

    //opt之讀取皆已完成, 警告非預期之數值鍵; debug與funLog取自入口之getOptReader(其已讀一次, 不再讀opt)
    col.flush({ debug: rd.debug, funLog: rd.funLog })

    //fsCreateFolder, 紀錄資料夾無法建立或使用時同步拋錯(C20, 先於啟動計時器): 否則紀錄讀寫皆靜默失敗, 每輪掃描都視為新增而重複派發同一檔(實測6輪派發6次)
    //  可用判定: 該路徑經stat(跟隨連結)為資料夾(指向資料夾之符號連結、junction雖使fsCreateFolder回{ error }, 仍可正常讀寫, 不拒), 且紀錄檔位置(fpHash.json、fpResult.json)若已存在須為一般檔案(已是資料夾者永遠寫不進)
    fsCreateFolder(fdStorage)
    let storageOk = true
    try {
        storageOk = fs.statSync(fdStorage).isDirectory()
        for (let fn of ['fpHash.json', 'fpResult.json']) {
            if (storageOk && fs.existsSync(`${fdStorage}/${fn}`) && !fs.statSync(`${fdStorage}/${fn}`).isFile()) {
                storageOk = false
            }
        }
    }
    catch (err) {
        storageOk = false
    }
    if (!storageOk) {
        throw new Error('fsTask: opt.fdStorage can not be created or used as a folder')
    }

    //ev
    let ev = evem() //change事件於setInterval定時輪詢之回呼內派發且參數帶pm, 監聽器出錯不得殺行程或使lock懸置, 故派發處以evEmit攔截並先reject pm

    //lock
    let lock = false

    //fpHash, fpResult
    let fpHash = `${fdStorage}/fpHash.json`
    // let fpState = `${fdStorage}/fpState.json`
    let fpResult = `${fdStorage}/fpResult.json`

    //readObHash, 讀取失敗(不存在除外, 視為無紀錄)與內容非JSON物件皆拋出固定訊息之Error(R-FS-RECORD-01, 同fsTaskCp); 回傳無原型物件
    let readObHash = () => {
        return readRecord(fpHash, 'task record')
    }

    //writeObHash, 原子寫入, 失敗拋出固定訊息之Error(R-FS-RECORD-01)
    let writeObHash = (r) => {
        writeRecord(fpHash, r, 'task record')
    }

    //report, 掃描迴圈之紀錄檔讀寫失敗之通報(R-FS-RECORD-01, 同fsTaskCp): 有error監聽者以error事件交出{ fun, msg }(fun為'readHash'或'writeHash', msg為固定訊息之Error), 無監聽者經getDiag輸出固定詞彙與安全摘要(本函數之opt.funLog為警告輸出, 格式不同, 不轉用), 二擇一不重複; 通報本身不拋錯
    let report = (fun, err) => {
        if (trace) {
            trace('fail', { fun })
        }
        try {
            if (ev.listenerCount('error') > 0) {
                evEmit(ev, 'error', [{ fun, msg: err }], { tag: 'fsTask' })
                return
            }
            let diag = getDiag({})
            diag(`[wsemi fsTask] can not ${fun === 'readHash' ? 'read' : 'write'} task record`, diag.brief(err), () => ({ err }), 'error')
        }
        catch (err2) {}
    }

    //calcHash
    let calcHash = async () => {

        //kpHash
        let kpHash = {}

        //check
        if (!fsIsFolder(fd)) {
            return kpHash
        }

        //fsGetFilesWithHashInFolder
        let fps = await fsGetFilesWithHashInFolder(fd, { levelLimit, type: typeHash }) //levelLimit為已解析之有效整數(預設1), 經opt.levelLimit限定層數
        // console.log('fps', fps)

        //push
        each(fps, (v) => {
            kpHash[v.path] = v.hash
        })

        return kpHash
    }

    //skipNoListener, change有監聽器回傳false; 無監聽器則通知skip並回傳true
    let skipNoListener = () => {
        if (ev.listenerCount('change') > 0) {
            return false
        }
        if (trace) {
            trace('skip', { reason: 'no listener' })
        }
        return true
    }

    //compareHashAndEmitOne
    let compareHashAndEmitOne = async () => {

        //check
        if (lock === true) {
            // console.log('locking')
            if (trace) {
                trace('skip', { reason: 'lock' })
            }
            return
        }

        //trace
        if (trace) {
            trace('scan', { phase: 'start' })
        }

        //kpHashsOld, 讀取失敗即通報且本輪不比對不派發(否則以空紀錄比對而各檔照列為新增)
        let kpHashsOld = null
        try {
            kpHashsOld = readObHash()
        }
        catch (err) {
            report('readHash', err)
            return
        }

        //kpHashNew
        let kpHashNew = await calcHash()
        // console.log('kpHashNew', kpHashNew)

        //trace
        if (trace) {
            trace('scan', { phase: 'end', files: Object.keys(kpHashNew).length, records: Object.keys(kpHashsOld).length })
        }

        //hsOld, 紀錄檔為檔案來源, 只依自有可列舉鍵迭代(length視為一般鍵; lodash map會把含非負整數length之物件當類陣列, R-OBJ-ITER-01)
        let hsOld = Object.keys(kpHashsOld).map((path) => {
            return { path, hash: kpHashsOld[path] }
        })
        // console.log('hsOld', hsOld)

        //hsNew
        let hsNew = Object.keys(kpHashNew).map((path) => {
            return { path, hash: kpHashNew[path] }
        })
        // console.log('hsNew', hsNew)

        //rd
        let rd = ltdtDiffByKey(hsOld, hsNew, 'path')
        // console.log('rd.infor', rd.infor)

        //trace
        if (trace) {
            trace('compare', { add: rd.add.length, del: rd.del.length, diff: rd.diff.length, same: rd.same.length })
        }

        //emit
        each(rd.infor, (v, k) => {

            //check, 未變更則跳出
            if (v === 'same') {
                return true //跳出換下一個
            }

            // //check, 刪除監聽檔案時清除state
            // if (v === 'del') {
            //     setObState(k, 'none')
            // }

            // //states
            // let state = _getObState(k)
            // console.log('state', state)

            //hashOld
            let hashOld = get(kpHashsOld, k, '')
            // console.log(v, 'hashOld', hashOld)

            //hashNew
            let hashNew = get(kpHashNew, k, '')
            // console.log(v, 'hashNew', hashNew)

            //hash
            let hash = ''
            if (v === 'del') {
                hash = hashOld
            }
            else {
                hash = hashNew
            }

            // //result
            // let result = getObResult(k, hashNew)

            // //check, 若有結果則跳出
            // if (result === 'yes') {
            //     return true //跳出換下一個
            // }

            //type, fp, fn
            let type = v
            let fp = k
            let fn = getFileName(k)

            //check, change無監聽器時msg.pm無人能settle, 若照常上鎖則鎖永不解; 故不上鎖、不建pm、不更新紀錄檔, 下一輪再判(監聽器晚掛或once用完後重掛者, 變更不遺失)
            if (skipNoListener()) {
                return false //跳出, 本輪不派發
            }

            //trace, 於派發前通知(監聽器同步拋錯時仍已通知)
            if (trace) {
                trace('emit', { kind: type, fp })
            }

            //check, 上列回呼同步執行使用端程式, 可能移除change監聽器, 故派發前再查一次(此後至evEmit之間不執行使用端程式)
            if (skipNoListener()) {
                return false
            }

            //lock
            lock = true

            //pm
            let pm = genPm()

            //emit, 於setInterval輪詢之回呼內派發且帶pm
            //  監聽器同步拋錯時須先reject該pm再通報, 否則lock不釋放而使後續change永不派發
            evEmit(ev, 'change', [{ type, fp, fn, hash, pm }], {
                tag: 'fsTask',
                funSettle: (err) => {
                    pm.reject(err)
                },
            })

            //wait
            pm
                .then(() => {

                    //trace
                    if (trace) {
                        trace('settle', { kind: type, fp, ok: true })
                    }

                    //kpHashsModify
                    let kpHashsModify = cloneDeep(kpHashsOld)

                    //update
                    kpHashsModify[fp] = kpHashNew[fp]

                    //writeObHash, 紀錄寫不出即通報且不通知record(下輪會再派發同一檔)
                    try {
                        writeObHash(kpHashsModify)
                    }
                    catch (err) {
                        report('writeHash', err)
                        return
                    }

                    //trace
                    if (trace) {
                        trace('record', { kind: type, fp })
                    }

                })
                .catch(() => {
                    //任務失敗(呼叫端reject pm, 或監聽器出錯時evEmit之funSettle reject pm), 不更新紀錄檔; 無此catch則reject會成為unhandledRejection

                    //trace
                    if (trace) {
                        trace('settle', { kind: type, fp, ok: false })
                    }

                })
                .finally(() => {

                    //unlock
                    lock = false

                })

            return false //跳出
        })

    }

    // //readObState
    // let readObState = () => {
    //     let r = {} //儲存格式為物件
    //     try {
    //         let j = fs.readFileSync(fpState, 'utf8')
    //         r = j2o(j)
    //     }
    //     catch (err) {}
    //     return r
    // }

    // //writeObState
    // let writeObState = (r = {}) => {
    //     try {
    //         let j = o2j(r)
    //         fs.writeFileSync(fpState, j, 'utf8')
    //     }
    //     catch (err) {}
    // }

    // //getObKpState, 基於指定任務hs與已儲存狀態kpStateOld, 回傳各任務狀態kpStateNow
    // let getObKpState = (kpHash) => {

    //     //kpStateOld
    //     let kpStateOld = readObState()
    //     // console.log('kpStateOld', kpStateOld)

    //     //kpStateNow, 當前任務狀態
    //     let kpStateNow = {}
    //     each(kpHash, (_, path) => {
    //         // console.log('h', h)

    //         //state
    //         let state = get(kpStateOld, path, '')
    //         if (state !== 'doing' && state !== 'finish') {
    //             state = 'none'
    //         }
    //         // console.log('state', state)

    //         //update
    //         kpStateNow[path] = state

    //     })
    //     // console.log('kpStateNow', kpStateNow)

    //     return kpStateNow
    // }

    // //getObState, 基於已儲存狀態kpState, 取得fp(絕對檔名或檔名)之狀態
    // let getObState = (fp) => {

    //     //readObState
    //     let kpState = readObState()
    //     // console.log('kpState', kpState)

    //     //check fp
    //     if (haskey(kpState, fp)) {
    //         let state = get(kpState, fp, 'none')
    //         return state
    //     }

    //     //check fn
    //     if (true) {
    //         let state = 'none'
    //         each(kpState, (_state, _fp) => {
    //             let _fn = getFileName(_fp)
    //             if (fp === _fn) { //輸入fp實際是fn
    //                 state = _state
    //                 return false //跳出
    //             }
    //         })
    //         return state
    //     }

    // }

    // //setObState, 針對絕對檔名fp變更儲存狀態
    // let setObState = (fp, state) => {

    //     //check
    //     if (state !== 'none' && state !== 'doing' && state !== 'finish') {
    //         throw new Error(`state[${state}] must be one of ['none', 'doing', 'finish']`)
    //     }

    //     //readObState
    //     let kpState = readObState()
    //     // console.log('kpState', kpState)

    //     //update
    //     kpState[fp] = state

    //     //writeObState
    //     writeObState(kpState)

    // }

    // //compareState
    // let compareState = () => {
    // }

    // //writeObState
    // writeObState({}) //一啟動就清空fpState

    //readObResult, 讀寫失敗同步拋出固定訊息之Error(R-FS-RECORD-01, 同fsTaskCp): getResult、setResult、getAndEliminateResult之呼叫端收到拋錯; 回傳無原型物件
    let readObResult = () => {
        return readRecord(fpResult, 'task result record')
    }

    //writeObResult, 原子寫入
    let writeObResult = (r) => {
        writeRecord(fpResult, r, 'task result record')
    }

    //ownOr, 只取自有鍵(鍵含'.'者不經lodash get之路徑解析)
    let ownOr = (kp, key, def) => {
        return Object.prototype.hasOwnProperty.call(kp, key) ? kp[key] : def
    }

    //getObResult
    let getObResult = (fp, hash) => {

        //key
        let key = `${fp}|${hash}`

        //readObResult
        let kpResult = readObResult()
        // console.log('kpResult', kpResult)

        //result
        let result = ownOr(kpResult, key, [])
        // console.log(key, 'result', result)

        //check
        if (!isarr(result)) {
            console.log('result for the key is not an array') //固定詞彙, 不帶key(含檔案路徑與雜湊, V20)
        }

        return result
    }

    //eliminateObResult
    let eliminateObResult = (kpResult, fp) => {
        let kp = Object.create(null) //無原型物件(R-FS-RECORD-01)
        for (let key of Object.keys(kpResult)) { //紀錄檔為檔案來源, 只依自有可列舉鍵迭代(R-OBJ-ITER-01)
            let rs = kpResult[key]
            let s = sep(key, '|')
            let _fp = get(s, 0, '')
            // let _hash = get(s, 1, '')
            if (_fp !== fp) {
                kp[key] = rs
            }
        }
        return kp
    }

    //getAndEliminateObResult
    let getAndEliminateObResult = (fp, hash) => {

        //key
        let key = `${fp}|${hash}`

        //readObResult
        let kpResult = readObResult()
        // console.log('kpResult', kpResult)

        //result
        let result = ownOr(kpResult, key, [])
        // console.log(key, 'result', result)

        //check
        if (!isarr(result)) {
            console.log('result for the key is not an array') //固定詞彙, 不帶key(含檔案路徑與雜湊, V20)
        }

        //eliminateObResult
        kpResult = eliminateObResult(kpResult, fp)
        // console.log('kpResult(modify)', kpResult)

        //writeObResult
        writeObResult(kpResult)

        return result
    }

    //setObResult
    let setObResult = (fp, hash, result) => {

        //check
        if (!isarr(result)) {
            console.log(`result is not an array, default to []`)
            result = []
        }

        //key
        let key = `${fp}|${hash}`

        //readObResult
        let kpResult = readObResult()
        // console.log('kpResult', kpResult)

        //update
        kpResult[key] = result
        // console.log('kpResult(modify)', kpResult)

        //writeObResult
        writeObResult(kpResult)

    }

    //timer, 以busy防止掃描重疊: lock於await calcHash之後才取得, 掃描慢於timeInterval時多輪會同時通過lock檢查而對同一檔重複派工(實測300檔×50KB、20ms下同一檔於pm未settle期間被派工4次)
    let busy = false
    let t = setInterval(() => {

        //trace
        if (trace) {
            trace('tick', { busy })
        }

        //check
        if (busy) {
            return
        }
        busy = true

        //compareHashAndEmitOne
        compareHashAndEmitOne()
            .catch(() => {
                if (trace) {
                    trace('fail', {})
                }
            })
            .finally(() => {
                busy = false
            })

    }, timeInterval)

    //clear
    let clear = () => {
        clearInterval(t)
        if (trace) {
            trace('clear', {})
            trace = null //釋放後不再通知
        }
    }

    //save
    // ev.getState = getObState
    // ev.setState = setObState
    ev.getResult = getObResult
    ev.getAndEliminateResult = getAndEliminateObResult
    ev.setResult = setObResult
    ev.clear = clear

    return ev
}


export default fsTask
