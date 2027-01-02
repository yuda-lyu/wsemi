import path from 'path'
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
import fsGetFilesInFolderCore from './fsGetFilesInFolderCore.mjs'
import fsGetFilesWithHashInFolder from './fsGetFilesWithHashInFolder.mjs'
import getTrace from './getTrace.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import chkHashType from './_chkHashType.mjs'
import getDiag from './getDiag.mjs'
import toResultError from './_toResultError.mjs'
import { entryOf, wantErr, GONE_KEY, BROKEN_KEY } from './_fsSafe.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import { chkRecordFolder, readRecord, writeRecord } from './_fsRecord.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


//levelLimit: opt類參數, 有效整數且為個數(iseint, use: 'count', min: 1), 非預期(含0、負數、小數、Infinity、'0x10'、包裝物件等)視為未給、改用預設1, 不報錯
let RULE_LEVEL_LIMIT = { fn: 'fsTask', name: 'opt.levelLimit', kind: 'eint', chk: { use: 'count', min: 1 } }

//timeInterval: opt類參數, 有效數字且為大於0之計時毫秒(isenum, use: 'timer', gt: 0; 交給setInterval, 小數直接使用不四捨五入), 非預期(含0、負數、Infinity、超過計時器上限、'0x10'、包裝物件等)視為未給、改用預設60000, 不報錯、不夾至上限
let RULE_TIME_INTERVAL = { fn: 'fsTask', name: 'opt.timeInterval', kind: 'enum', chk: { use: 'timer', gt: 0 } }


/**
 * 後端nodejs偵測指定資料夾下之檔案變化
 *
 * Windows上，opt.fdStorage之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面同步拋出Error，訊息為'invalid opt.fdStorage: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid opt.fdStorage: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid opt.fdStorage: must not contain a lone surrogate'
 *
 * fd與opt.fdStorage之相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，其後各次掃描與讀寫紀錄之位置不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTask.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.levelLimit=1] 輸入列舉層數限制正整數，須為1至4294967295之有效整數(可為數字字串)，設定1為列舉資料夾下第一層的檔案，非預期之輸入(0、負數、小數、Infinity、'0x10'、包裝物件、null等)視為未給而改用預設，不報錯(給Infinity不代表無窮遍歷)，預設1；注意本選項之預設為1(只偵測第一層)，與fsGetFilesWithHashInFolder、fsTreeFolder等列舉函數之opt.levelLimit未給即窮舉全部層級不同(本函數預設維持1)；本函數內部以fsGetFilesWithHashInFolder列舉，並將已解析之層數轉交其opt.levelLimit
 * @param {String} [opt.typeHash='md5'] 輸入計算HASH方法字串，如'md5'、'sha1'、'sha256'，預設'md5'；選項名為typeHash，給opt.type無作用；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為'xxhash64'或crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時同步拋出Error('invalid opt.typeHash: must be \'xxhash64\' or one of crypto.getHashes()'，不帶輸入值)，不改用預設、先於建立紀錄資料夾與啟動計時器
 * @param {String} [opt.fdStorage='./_tkfs'] 輸入紀錄檔儲存資料夾路徑字串，存放紀錄各檔案雜湊之fpHash.json與任務關聯結果之fpResult.json，須為非空字串且不含NUL字元；未給(undefined、null)取預設；決定寫入目標之鍵，給了而無效即同步拋出Error，不改用預設：非原始字串(含包裝String、Buffer)或讀取拋錯為'invalid opt.fdStorage: must be a non-empty string'，空字串同，含NUL字元為'invalid opt.fdStorage: must not contain a NUL character'(不帶輸入值)；讀此鍵故opt本身給了而非一般物件(陣列、類別實例、函數、字串等)或不可讀(已撤銷之Proxy)時同步拋出Error('invalid opt: must be a readable object')；皆於fd之檢查之後、opt之其他鍵(含opt.typeHash)之前，先於建立紀錄資料夾與啟動計時器；有效字串但無法建立或使用為資料夾者(如該路徑或其上層已是檔案、無寫入權限、讀不到狀態，或紀錄檔之位置已有資料夾)同步拋出Error('fsTask: opt.fdStorage can not be created or used as a folder')，原因之錯誤碼設於code(該路徑或其上層為檔案者ENOTDIR、紀錄檔之位置為資料夾者EISDIR)，不靜默(否則紀錄寫不出而每輪重複派發同一檔)，預設'./_tkfs'
 * @param {Number} [opt.timeInterval=60000] 輸入定時器偵測時長數字，單位為毫秒ms，須為大於0至2147483647(計時器上限)之有效數字(可帶小數、數字字串，小數直接使用不四捨五入)，非預期之輸入(0、負數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設，不報錯、不夾至上限，預設60000，為1分鐘
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit、opt.timeInterval為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯與掃描失敗之通報(皆為無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，監聽器拋錯與掃描失敗(紀錄檔之讀寫、被監看資料夾之讀取、懸空連結)之通報(皆為無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)；給予時皆只交給它而不寫console，未給則警告用console.warn、通報用console.error，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'tick'時為定時器到期一次(含busy為上一輪掃描是否仍在進行，為true時本次到期略過)，'skip'時為本輪略過(含reason：'lock'為上一個change之pm尚未settle而本輪不掃描；'no listener'為掃描比對出有變更但change無監聽器而本輪不派發，其前仍有'scan'與'compare'事件)，'scan'時為一輪掃描開始或結束(含phase為'start'或'end'，結束時另含files為掃描到之檔案數、records為紀錄檔之筆數)，'compare'時為新舊比對結果(含add、del、diff、same為各類件數)，'emit'時為即將派發一個change事件(含kind為'add'、'del'或'diff'，fp為檔案路徑字串；本回調內移除change之全部監聽器者，其後接reason為'no listener'之'skip'而該次不派發)，'settle'時為該change之pm已settle而即將據以處理(含kind、fp、ok為任務是否成功)，'record'時為任務成功後紀錄檔fpHash.json已更新(含kind、fp)，'fail'時為一輪掃描因被監看之路徑不是資料夾或讀不到、列舉檔案或計算雜湊失敗而中止(含fun為'readFolder'，每一失敗輪一則)，或略過一個懸空連結(含fun為'readLink'；該輪照常進行)，或紀錄檔fpHash.json讀寫失敗而即將通報(含fun為'readHash'或'writeHash'；讀取失敗者本輪不比對不派發，寫入失敗者不通知record)，'clear'時為已呼叫clear；clear後不再通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響偵測，預設null
 * @returns {Object} 回傳事件物件，建立後即以timeInterval定時偵測，on可進行監聽change事件，clear為停止偵測函數(呼叫後不再派發change與偵測失敗之error事件，進行中之一輪亦然；已派發之change其msg.pm於clear之後才settle者不更新紀錄檔，再次啟動偵測時會再派發同一檔)，另提供setResult與getAndEliminateResult紀錄與取得任務關聯結果。每輪偵測只派發一個變更檔並等待其msg.pm settle後才進行下一個(嚴格順序)，任務失敗(pm被reject)不更新紀錄故下輪會重試同一檔，持續失敗之檔會阻塞其後之檔(既有設計，呼叫端須自行決定重試上限或以resolve略過)。派發前change無監聽器(ev.listenerCount('change')為0)時不派發、不上鎖、不建msg.pm、不更新紀錄檔，下一輪再判：監聽器晚於首次偵測才掛(或once、off之後重掛)者，未派發之變更於其後之輪次以當下之檔案內容派發。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發：change為回覆型，監聽器同步拋錯時中止該次派發之其後監聽器；監聽器同步拋錯或回傳之原生Promise被reject(如async監聽器)時先reject該次msg.pm(視為任務失敗、不更新紀錄檔並解鎖)再通報(監聽器已以尚未落定之Promise回覆msg.pm者reject無效，解鎖依該Promise之落定，永不落定則鎖不解，見evEmit之呼叫端須知6)；其餘事件為通知型(某監聽器出錯，其後者照呼叫)。皆不使行程崩潰、不成unhandledRejection，每個拋出值以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要，路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)。被監看之路徑於一輪開始時即不存在者視為沒有檔案(已記錄之檔派發del)；其本身(連同其內全部檔案)、其內之檔案或子資料夾於該輪偵測途中消失者，該輪對其不派發change，由下一輪決定(仍不存在者派發del，故刪除最多晚一輪通知)；該輪列舉所無而將派發del者，於派發前再列舉一次(不計算雜湊)，此時存在或於此次列舉途中消失者同樣留待下一輪，未記錄之檔於此次列舉時已不在者不派發add，此次列舉失敗者該輪視為失敗；兩次列舉當下皆不在者即派發del，故他程式將檔案移到被監看之資料夾之外再移回者，仍可能先派發del再派發add，兩次列舉皆與改名同時發生而皆讀不到該檔者亦同；名稱無法以字串還原之檔案(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者)不派發change，其他檔案不受影響；其不是資料夾(為檔案、連結等，代碼ENOTDIR)，或其本身、須進入之子資料夾、其內之檔案讀不到者，以error事件回報{ fun: 'readFolder', msg: 帶code之Error }，該輪略過而不派發任何change；同一代碼連續發生時不重複回報，至有一輪成功後才重新計，無error監聽者時以console.error輸出固定詞彙與安全摘要。其內之懸空連結(目標不存在者)略過，不影響其他檔案之派發，並以error事件回報一次{ fun: 'readLink', msg: 帶code為'EINVAL'之Error, fp }(fp為該連結之路徑字串，訊息不帶路徑)，其後不重複，至其消失或變為有效後又懸空者才再回報；無error監聽者時同上輸出(不帶路徑)；變為有效而指向檔案者派發add，原為有效而變為懸空者派發del；目標為已不存在之磁碟區者(Windows之掛載點型目錄連結)視同途中消失，不回報。紀錄檔之讀寫失敗一律回報不靜默(R-FS-RECORD-01，同fsTaskCp)：getResult、setResult、getAndEliminateResult遇fpResult.json讀取失敗(不存在除外，視為無紀錄)同步拋出Error('failed to read task result record')，內容不是JSON物件拋出Error('invalid task result record: must be a JSON object')，寫入失敗拋出Error('failed to write task result record')；掃描時fpHash.json讀取失敗(訊息'failed to read task record'或'invalid task record: must be a JSON object')本輪不比對不派發，任務成功後寫入失敗('failed to write task record')不更新紀錄(下輪再派發同一檔)，兩者皆以error事件回報{ fun: 'readHash'或'writeHash', msg: 上述Error }，無error監聽者時以console.error輸出固定詞彙與安全摘要；訊息皆不帶路徑與原錯誤之訊息，原錯誤為系統錯誤者其代碼設於code；紀錄檔以原子寫入更新，鍵表為無原型物件(鍵照字面取得，不經lodash get之路徑解析)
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
    let msgStorage = chkFsPath(fdStorage, 'opt.fdStorage') || chkFsWinName(fdStorage, 'opt.fdStorage', {}, true) //空字串、含NUL(R-FS-INVALID-PATH-01之訊息), 含Windows上其他程式無法開啟或刪除之名稱(R-FS-WINNAME-01)
    if (msgStorage !== null) {
        throw new Error(msgStorage)
    }

    //fd, fdStorage, 於呼叫當時定案為絕對路徑(R-FS-CWD-01): 每輪掃描與讀寫紀錄皆在其後, 工作目錄改變者不得改為掃描另一處(原有之檔全數視為刪除)或把紀錄寫到他處
    fd = fsPathAbs(fd, path)
    fdStorage = fsPathAbs(fdStorage, path)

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

    //trace, 觀察回調(opt.onTrace), 未給時為null; clear後設為null不再通知; 以入口之讀取器取自有屬性後組成物件交給getTrace(其以get讀取, 會讀到繼承鍵; R-TRACE-01), 讀取拋錯視為未給
    let trace = getTrace({ onTrace: rd.read('onTrace') })

    //cleared, 是否已clear: 進行中之一輪不再通報、派發與寫紀錄(寫紀錄會重建已被使用端刪除之紀錄資料夾); 觀察回調可能於其內呼叫clear, 故於其後才判定
    let cleared = false

    //optDiag, opt.logDetail與opt.funLog之快照(R-DIAG-01規則14): 監聽器拋錯之通報(evEmit)與無error監聽者時之輸出(report)共用
    let optDiag = pickDiagOpt(opt)
    let optEmit = { tag: 'fsTask', ...optDiag }

    //opt之讀取皆已完成, 警告非預期之數值鍵; debug與funLog取自入口之getOptReader(其已讀一次, 不再讀opt)
    col.flush({ debug: rd.debug, funLog: rd.funLog })

    //chkRecordFolder, 紀錄資料夾無法建立或使用時同步拋錯(R-FS-RECORD-01, 同fsTaskCp; C20, 先於啟動計時器): 否則紀錄讀寫皆失敗, 每輪掃描都視為新增而重複派發同一檔(實測6輪派發6次)
    chkRecordFolder(fdStorage, ['fpHash.json', 'fpResult.json'], 'fsTask: opt.fdStorage can not be created or used as a folder')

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

    //LABELS, 各fun於無error監聽者時之輸出文字
    let LABELS = {
        readHash: '[wsemi fsTask] can not read task record',
        writeHash: '[wsemi fsTask] can not write task record',
        readFolder: '[wsemi fsTask] can not read the watched folder',
        readLink: '[wsemi fsTask] skipped a link whose target does not exist',
    }

    //report, 掃描迴圈之失敗之通報(紀錄檔讀寫R-FS-RECORD-01, 同fsTaskCp; 被監看之資料夾R-FS-LIST-01): 有error監聽者以error事件交出{ fun, msg, ...extra }(fun為LABELS之鍵, msg為Error), 無監聽者經getDiag輸出固定詞彙與安全摘要(給了opt.funLog者改交之, 細節只於opt.funLog或opt.logDetail為true, 同監聽器拋錯之通報), 二擇一不重複; 通報本身不拋錯
    //  quiet為true者只通知觀察回調, 不發error事件亦不輸出; extra為error事件另帶之欄位
    let report = (fun, err, quiet = false, extra = {}) => {
        if (trace) {
            trace('fail', { fun })
        }
        if (quiet || cleared) {
            return
        }
        try {
            if (ev.listenerCount('error') > 0) {
                evEmit(ev, 'error', [{ fun, msg: err, ...extra }], optEmit)
                return
            }
            let diag = getDiag(optDiag)
            diag(LABELS[fun], diag.brief(err), () => ({ err }), 'error')
        }
        catch (err2) {}
    }

    //failed, 最近通報之失敗輪之{ code }, null為尚未通報或其後已有成功之一輪; 以物件表示, 故沒有代碼(code為undefined)之第一次失敗仍會通報
    let failed = null

    //reportFolder, 失敗輪之通報(R-FS-LIST-01): 與前一次通報之代碼相同者只通知觀察回調, 免得同一原因每輪重複通報
    let reportFolder = (err) => {
        let msg = toResultError(err)
        let code = get(msg, 'code')
        let quiet = failed !== null && failed.code === code
        failed = { code }
        report('readFolder', msg, quiet)
    }

    //fpsBroken, 已通報之懸空連結
    let fpsBroken = new Set()

    //reportBroken, 被監看之資料夾內之懸空連結(fpsNow為本輪所見者)之通報(R-FS-LIST-01規則12): 逐項以error事件交出{ fun: 'readLink', msg, fp }, 同一項只通報一次, 消失或變為有效後又懸空者再通報; 位置只在fp欄位, 訊息不帶路徑
    let reportBroken = (fpsNow) => {
        let fpsNew = [...fpsNow].filter((fp) => !fpsBroken.has(fp))
        fpsBroken = fpsNow
        for (let fp of fpsNew) {
            report('readLink', fsStateErr('skipped: the target of the link does not exist', 'EINVAL'), false, { fp })
        }
    }

    //isUnder, 路徑fp是否為集合fps之一, 或位於其一之下
    let isUnder = (fp, fps) => {
        for (let p = fp; ; p = path.dirname(p)) {
            if (fps.has(p)) {
                return true
            }
            if (path.dirname(p) === p) {
                return false
            }
        }
    }

    //listNow, 以funList列舉被監看之資料夾: 回傳各檔vs、途中消失而略去之項目fpsGone、不計算雜湊而略過之懸空連結fpsLink與被監看之資料夾本身之情形root('dir'為在, 'none'為列舉之前即不存在, 'away'為列舉或雜湊途中消失), root不為'dir'者vs為空; 不是資料夾、讀不到、列舉或雜湊失敗者拋錯(不得當成沒有檔案: 會派發刪除事件; R-FS-STATE-01)
    let listNow = async (funList) => {
        let fpsGone = new Set()
        let fpsLink = new Set()
        let e = entryOf(fd, { fs })
        if (e.kind === 'none') {
            return { vs: [], fpsGone, fpsLink, root: 'none' }
        }
        if (e.kind !== 'dir') {
            throw wantErr(e, 'folder', 'invalid fd: must be an existing folder')
        }
        try {
            let vs = await funList({
                levelLimit, //已解析之有效整數(預設1), 經opt.levelLimit限定層數
                [GONE_KEY]: (fp) => {
                    fpsGone.add(fp)
                },
                [BROKEN_KEY]: (fp) => {
                    fpsLink.add(fp)
                },
            })
            return { vs, fpsGone, fpsLink, root: 'dir' }
        }
        catch (err) {
            if (entryOf(fd, { fs }).kind === 'none') {
                return { vs: [], fpsGone, fpsLink, root: 'away' }
            }
            throw err
        }
    }

    //calcHash, 被監看之資料夾內各檔之雜湊
    //  列舉或雜湊途中消失而略去之項目及其下者, 沿用前次紀錄kpHashsOld之雜湊(本輪不視為刪除、新增或變更; R-FS-LIST-01規則9): 可能只是暫時不在, 由下一輪之列舉決定
    //  其後仍將判為刪除者, 於同輪再列舉一次(不計算雜湊), 又在或於其途中消失者亦沿用: 讀取資料夾與他程式之改名同時發生時, 讀取之結果可能沒有該檔; 此次列舉失敗者亦拋錯(該輪視為失敗)
    //  不在前次紀錄而該次列舉時已不在者, 同途中消失者不列: 他程式於被監看之資料夾內改名再改回時, 暫時之名稱不通報新增與其後之刪除
    //  被監看之資料夾本身於本輪途中消失者(含首次列舉時在而再列舉時已不在), 前次紀錄全部沿用; 本輪開始時即不存在者為空清單
    //  懸空連結不列(不使整輪失敗, R-FS-LIST-01規則12): 前次紀錄有而再列舉時仍懸空者視為刪除; 本輪所見者於funBroken交出, 被監看之資料夾本身途中消失者不交出
    let calcHash = async (kpHashsOld, funBroken) => {

        //kpHash
        let kpHash = {}
        let r = await listNow((o) => fsGetFilesWithHashInFolder(fd, { ...o, type: typeHash }))
        each(r.vs, (v) => {
            kpHash[v.path] = v.hash
        })

        //carry, 前次紀錄內而此次所無之檔, 符合isKept者沿用前次紀錄; 不在前次紀錄者不列
        let missing = () => Object.keys(kpHashsOld).filter((fp) => !Object.hasOwn(kpHash, fp))
        let carry = (isKept) => {
            for (let fp of missing()) {
                if (isKept(fp)) {
                    kpHash[fp] = kpHashsOld[fp]
                }
            }
        }
        carry((fp) => r.root === 'away' || isUnder(fp, r.fpsGone))

        //isBroken, 本輪計算雜湊時為懸空連結而現在仍是
        let isBroken = (fp) => r.fpsLink.has(fp) && entryOf(fp, { fs, followLink: true }).kind === 'link'

        //刪除事件發出前再列舉一次
        if (missing().length > 0) {
            let r2 = await listNow((o) => fsGetFilesInFolderCore(fd, { ...o, path, fs }))
            let fpsNow = new Set(r2.vs.map((v) => v.path))
            let isAway = r2.root === 'away' || (r2.root === 'none' && r.root === 'dir')
            carry((fp) => isAway || (fpsNow.has(fp) && !isBroken(fp)) || isUnder(fp, r2.fpsGone))
            for (let fp of Object.keys(kpHash)) {
                if (!Object.hasOwn(kpHashsOld, fp) && !fpsNow.has(fp)) {
                    delete kpHash[fp]
                }
            }
        }

        if (r.root !== 'away') {
            funBroken(r.fpsLink)
        }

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

        //kpHashNew, 失敗即通報且本輪不比對不派發; 成功者清除已通報之代碼
        let kpHashNew = null
        try {
            kpHashNew = await calcHash(kpHashsOld, reportBroken)
        }
        catch (err) {
            reportFolder(err)
            return
        }
        if (cleared) {
            return
        }
        failed = null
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

            //check, 上列回呼同步執行使用端程式, 可能移除change監聽器或clear, 故派發前再查一次(此後至evEmit之間不執行使用端程式)
            if (skipNoListener() || cleared) {
                return false
            }

            //lock
            lock = true

            //pm
            let pm = genPm()

            //emit, 於setInterval輪詢之回呼內派發且帶pm
            //  監聽器同步拋錯時須先reject該pm再通報, 否則lock不釋放而使後續change永不派發
            evEmit(ev, 'change', [{ type, fp, fn, hash, pm }], {
                ...optEmit,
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

                    //check
                    if (cleared) {
                        return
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
        cleared = true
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
