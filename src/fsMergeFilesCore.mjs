import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import isearr from './isearr.mjs'
import isestr from './isestr.mjs'
import isErr from './isErr.mjs'
import fsParentDir, { fsPathKey } from './_fsParentDir.mjs'
import getFileName from './getFileName.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import fsDeleteFileCore from './fsDeleteFileCore.mjs'
import { fsErrCode, fsPlainErr, fsStateErr } from './_fsErrMsg.mjs'
import { fsErrRej } from './_toResultError.mjs'
import { entryOf, wantErr } from './_fsSafe.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs, { canPathAbs } from './_fsPathAbs.mjs'
import { readLength } from './_arrayLength.mjs'
import { statFollowOrNull, fileId, isSameFileFollow, detachTarget, isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'
import { watchClose, waitClose, destroyStream } from './_fsStreamDone.mjs'


let MSG_MERGE_SAME = 'invalid fpOut: must not be the same file as any of fpsIn'
let MSG_MERGE_OUT = 'invalid fpOut: must be a file path'


//msgPart, 切片不是既存檔案之固定訊息
let msgPart = (i) => `invalid fpsIn[${i}]: must be an existing file`


//partErr, 切片讀不到狀態或不能開啟之錯誤: 固定訊息後附系統錯誤碼且帶該code; 沒有錯誤碼者(注入之fs所拋)為固定訊息之說明字串(fsPlainErr, 經fsErrRej), 不編造代碼
function partErr(i, err) {
    let code = fsErrCode(err)
    return code === null ? fsPlainErr(msgPart(i)) : fsStateErr(`${msgPart(i)} (code ${code})`, code)
}


//chkPartKind, 核對一切片為既存檔案(連結不算檔案), 不合者拋錯: 讀不到狀態者不當成不存在(R-FS-STATE-01)
//  以本次實際使用之值再判一次路徑之有效性與受保護路徑、以分隔字元結尾者(入口已判, 元素為getter而前後之值不同者於此攔下), 先於查狀態; 拒收訊息同入口(R-FS-PROTECTED-01, c774)
function chkPartKind(fp, i, { fs }) {
    let msg = chkFsPath(fp, `fpsIn[${i}]`)
    if (!msg && isProtectedFilePath(fp)) {
        msg = `invalid fpsIn[${i}]: must be a file path`
    }
    if (msg) {
        throw fsPlainErr(msg)
    }
    let ent = entryOf(fp, { fs })
    if (ent.kind === 'unknown') {
        throw partErr(i, ent.err)
    }
    if (ent.kind !== 'file') {
        throw wantErr(ent, 'file', msgPart(i))
    }
}


//chkParts, 依序核對各切片(皆已為既存檔案, 見chkPartKind)彼此不為同一檔且能開啟讀取, 不合者拋第一個之錯誤: 併入一片即刪除該片, 途中才發現不合者已無法還原, 故於建立上層資料夾與開啟輸出之前核對全部切片(R-FS-MERGE-CHK-01)
//  取識別時讀不到狀態者拋原錯誤(對外為'operation failed (code X)'); 種類核對之後才消失者為不存在
//  同一檔: 路徑字串相同, 或dev與ino相同(fileId, 判定同R-FS-SAMEFILE-01; 含只差大小寫之寫法、經目錄連結與硬連結); 任一者取不到ino時只差大小寫者於Windows語意亦視為同一檔(無從分辨, 不放行)
//  以Set、Map比對, 每片只取一次狀態, 不兩兩比對
//  能否讀取: 以唯讀開啟後隨即關閉(不讀內容); 開啟失敗(被他程式獨占、無讀取權限等)者同「不是既存檔案」之句, 後附系統錯誤碼
function chkParts(fpsIn, { fs }, optPath) {
    let ids = new Set()
    let names = new Set()
    let keys = new Map() //比較鍵 → 以此鍵出現之切片是否皆取得識別
    for (let i = 0; i < fpsIn.length; i++) {
        let fp = fpsIn[i]
        let s = statFollowOrNull(fp, { fs })
        if (s === null) {
            throw fsStateErr(msgPart(i), 'ENOENT')
        }
        let id = fileId(s)
        let key = fsPathKey(fp, optPath)
        let sameKey = keys.has(key) && (id === null || keys.get(key) === false)
        if (names.has(fp) || sameKey || (id !== null && ids.has(id))) {
            throw fsStateErr(`invalid fpsIn[${i}]: must not repeat another item`, 'EINVAL')
        }
        try {
            fs.closeSync(fs.openSync(fp, 'r'))
        }
        catch (err) {
            throw partErr(i, err)
        }
        ids.add(id)
        names.add(fp)
        keys.set(key, id !== null && keys.get(key) !== false)
    }
}


/**
 * 後端nodejs合併多檔案
 *
 * 開啟輸出與刪除任何切片之前核對輸出與各切片：任一切片與輸出為同一檔(兩路徑字串相同，或跟進連結後以dev與ino({ bigint: true })相同)即reject訊息為'invalid fpOut: must not be the same file as any of fpsIn'、code為'EINVAL'之Error(不帶輸入值)，不建立輸出、不刪除任何切片；合併途中某切片於讀取前判定即輸出本身者亦同訊息中止(已併入輸出者保留於輸出；此處之判定出錯視為無法判定)。注入之opt.fs之statSync對不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤(同Node)，事前核對之其他錯誤即reject帶該code之Error；取不到ino(未回傳或為0)者只能判定字串相同之情形(切片彼此另含Windows只差大小寫者)；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為拒收，切片彼此之比對亦同)；Windows具名管道不取狀態。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而拒收
 *
 * 建立輸出之上層資料夾與開啟輸出之前，核對全部切片(R-FS-MERGE-CHK-01)，不合者reject帶code之Error：先逐一判定種類，不是既存檔案者訊息為'invalid fpsIn[i]: must be an existing file'，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目為'EINVAL'；讀不到切片之狀態(如無權限、開啟之檔案過多)者不當成不存在，訊息後附系統錯誤碼，如'invalid fpsIn[i]: must be an existing file (code EPERM)'，code即該碼(R-FS-STATE-01)；全部切片皆為既存檔案後，才核對與輸出是否為同一檔(見上段)，其後依序核對：與前面之切片為同一檔(路徑相同、只差大小寫、經目錄連結或硬連結而實際為同一檔)者訊息為'invalid fpsIn[i]: must not repeat another item'(i為後出現者)、code為'EINVAL'；不能開啟讀取(被他程式獨占、無讀取權限等；以唯讀開啟後隨即關閉，不讀內容)者訊息後附系統錯誤碼，如'invalid fpsIn[i]: must be an existing file (code EBUSY)'，code即該碼；只報第一個不合者，此時不建立資料夾、不開啟輸出(既有輸出之內容不變)、不刪除任何切片，補齊或放開後可以同一批路徑重試
 *
 * 核對通過後各切片依序併入，併入一片即刪除該片：途中失敗(寫入出錯，核對之後切片才被他方刪除、占用，或切片能開啟而內容讀不到，如他程式鎖住其中一段)時，已併入之切片已刪除而不還原，輸出為不完整之內容；以同一批路徑重試會因切片不存在而reject，須重新取得全部切片再合併。切片已併入而刪除失敗者，合併結果已完整，仍為成功，該切片留在原處
 *
 * 輸出為某檔之資料流者(只於Windows語意，路徑最末段含冒號，如'a.txt:s'；磁碟代號不計，如'C:a.txt'不屬之)reject說明字串'invalid fpOut: must be a file path'，不查狀態、不開啟任何檔、不刪除任何切片：資料流附屬於該檔，該檔若為切片，合併後刪除切片即連同輸出一併消失；輸出為本機之Windows具名管道者不在此限
 *
 * Windows上，fpOut之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject說明字串'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpOut: must be a file path'，上層資料夾名之訊息為'invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpOut: must not contain a lone surrogate'
 *
 * 給了opt.path(提供resolve)者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；未給者照原字串交給opt.fs；回傳值與訊息仍為所給之字串。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsMergeFiles.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} fpsIn 輸入合併前各切片檔案路徑陣列；陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示者視同非陣列(reject 'invalid fpsIn: must be a non-empty array'；Proxy另以ownKeys隱藏索引鍵者無從偵測)
 * @param {String} fpOut 輸入合併後檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、openSync與closeSync(事前核對各切片能否讀取，openSync(fp, 'r')之回傳值原樣交closeSync，不能開啟者須拋錯)、createReadStream、createWriteStream、unlinkSync(合併後刪除切片；輸出已存在且為他檔之硬連結(連結數大於1)時亦以之先移除輸出此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)，輸出為符號連結者照舊經之寫入其指向；資料夾不存在時另用mkdirSync，用到時才檢查)；自製串流者，createReadStream(fp)之回傳值須可用for await逐塊讀取，createWriteStream(fp)之回傳值須提供on(監聽'error'、'finish'與'close')、write(chunk, callback)(每次皆須於該塊寫完或失敗時呼叫callback；回傳非true時等該塊寫完才讀下一塊，不需drain事件)、end()(全部寫完後發出'finish')、destroy()，end與destroy皆於檔案關閉後發出'close'，或以布林值之closed屬性表示是否已關閉(兩者皆無者無從得知何時關閉，於寫完或出錯後等滿5秒才落定；讀取流提供on者亦同)；寫入流失敗時須發出'error'或以錯誤呼叫callback，自行destroy()而不帶錯誤亦不呼叫callback者無從得知，本函數不會結束；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, closeSync, createReadStream, createWriteStream, unlinkSync'(不帶輸入值，先於建立資料夾、開啟輸出檔與刪除任何切片)
 * @param {String} [opt.fnOut=getFileName(fpOut)] 輸入合併後檔案名稱字串，僅回傳時會使用，預設getFileName(fpOut)
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導fpOut之上層資料夾，並依其sep決定是否為Windows語意；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @returns {Promise} 回傳Promise，合併完成與失敗皆於輸出與切片之檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除輸出或其所在之資料夾，輸出於關閉時才回報錯誤者亦為失敗，resolve回傳合併後物件，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如切片不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fpsIn須為非空陣列，否則reject說明字串'invalid fpsIn: must be a non-empty array'；切片不是既存檔案、與輸出或前面之切片為同一檔、讀不到狀態、不能開啟讀取時reject帶code之Error(訊息與code見上，i為索引，不帶路徑)；受保護路徑(根'\'與'/'、磁碟根與'C:'、'C:.'、UNC之\\srv與\\srv\share、\\.\與\\?\起首而非磁碟代號、非\\?\UNC之形式(\\.\UNC\…亦受保護)(含具名管道)、遠端具名管道、最末段為'.'或'..'；R-FS-PROTECTED-01)與以分隔字元('/'或'\')結尾之路徑(Windows之開檔、讀取與刪除把'a.txt/'當成a.txt；同fsDeleteFileCore之判定，只依字面，'/'與'\'兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)：切片者reject說明字串'invalid fpsIn[i]: must be a file path'，輸出者reject說明字串'invalid fpOut: must be a file path'(不依存在與否；檔案路徑不以'/'、'\'結尾，不為根、磁碟根、UNC分享根、\\.\裝置，最末段不為'.'或'..'；皆不帶輸入值；輸出為本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首，其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')者不在此限，照常寫入；\\.\NUL、\\.\COM1等其他裝置路徑拒收)，於路徑之有效性檢查之後、不查狀態即拒收，先於讀取opt、建立資料夾、開啟輸出與刪除任何切片；輸出為某檔之資料流者(Windows語意)reject說明字串'invalid fpOut: must be a file or not exist'；讀不到輸出之狀態、建立上層資料夾失敗(上層路徑中有一段是檔案者code為'ENOTDIR')、讀寫失敗(輸出為資料夾或指向資料夾之連結者為'EISDIR'，磁碟已滿為'ENOSPC')時reject訊息為'operation failed (code ENOSPC)'而帶該code之Error(不帶路徑)
 * @example
 * //need test in nodejs
 *
 * //see fsMergeFiles
 *
 */
async function fsMergeFilesCore(fpsIn, fpOut, opt = {}) {

    //check fpsIn, 引數無效以說明字串reject; 其餘出口之拒絕值一律經fsErrRej(R-FS-STATEERR-01): 狀態不合與系統錯誤為帶code之Error, 注入之fs可拋出或使寫入流以非Error之值(null、無原型物件、已撤銷之Proxy)出錯者轉字串, 保證不拋錯
    //check fpOut與fpsIn各項, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    //  於開檔與刪除任何切片之前檢查, 否則逐片處理到無效項才發現時, 前面之切片已被合併並刪除; 訊息只帶索引不帶值
    //  讀取陣列與元素(isearr亦會讀取元素)置於try內: 元素為getter(或陣列為已撤銷之Proxy)而拋出時, 其拒絕值同其他出口
    let isArr = false
    let msgPath = null
    let parts = [] //入口所讀之各元素, 供下方之受保護判定與轉絕對路徑(每個元素於入口只讀一次, 同原)
    try {
        isArr = isearr(fpsIn)
        //陣列Proxy謊報length者視同非陣列(R-ARRAY-LENGTH-01): 原NaN即輸出空檔並成功, 少報即只合併前段並刪除該段切片; 此處讀得0者亦同(isearr讀得非0)
        if (isArr && Array.isArray(fpsIn)) {
            let n = readLength(fpsIn)
            if (n === null || n === 0) {
                isArr = false
            }
        }
        if (isArr) {
            msgPath = chkFsPath(fpOut, 'fpOut')
            for (let i = 0; msgPath === null && i < fpsIn.length; i++) {
                let fp = fpsIn[i]
                parts.push(fp)
                msgPath = chkFsPath(fp, `fpsIn[${i}]`)
            }

            //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath, 與fsDeleteFileCore同一判定)不查狀態即拒收, 先於讀取opt、建立資料夾、開啟輸出與刪除任何切片(fail-closed)
            //  Windows之開檔、讀取與刪除皆把'a.txt/'當成a.txt: 輸出原寫入去除分隔字元後之檔; 切片原合併後由fsDeleteFileCore拒刪而留下(ws765d)
            //  置於全部路徑之有效性檢查之後: 原已無效之輸入沿原訊息; 只依字面, 兩種分隔字元之解讀取聯集(posix名稱以反斜線結尾者亦拒收)
            //  拒收訊息'invalid <參數名>: must be a file path'(不依存在與否; c774起與各寫入類函數之入口一致, 原為種類句)
            //  輸出為本機之Windows具名管道(isLocalPipeOut)者不在此限: 原即支援之輸出(R-FS-SAMEFILE-01規則3, 不取狀態而照常寫入), 不是檔案系統上之檔; 遠端具名管道、其他裝置(\\.\NUL、\\.\COM1等)與名稱含'.'或'..'段之管道路徑等其餘受保護路徑照拒
            if (msgPath === null && isProtectedFilePath(fpOut) && !isLocalPipeOut(fpOut)) {
                msgPath = MSG_MERGE_OUT
            }
            for (let i = 0; msgPath === null && i < parts.length; i++) {
                if (isProtectedFilePath(parts[i])) {
                    msgPath = `invalid fpsIn[${i}]: must be a file path`
                }
            }
        }
    }
    catch (err) {
        return Promise.reject(fsErrRej(err))
    }
    if (!isArr) {
        return Promise.reject('invalid fpsIn: must be a non-empty array')
    }
    if (msgPath) {
        return Promise.reject(msgPath)
    }

    //pm
    let pm = genPm()
    pm.catch(() => {}) //寫入流之error監聽會於逐片await期間(本函數尚未return pm, 無人持有pm)即reject, 無此空catch即成為unhandledRejection; 呼叫端持有之async外層promise會adopt此rejection, 呼叫端未接時仍會被回報, 不會吞錯

    //streamWrite, errWrite, pmWrite
    //寫入流之error監聽須於建立後立即掛上, 不可等到全部切片pipe完才掛: 開檔失敗(EISDIR/EACCES/EPERM/ENOENT)或寫入中出錯(ENOSPC)之error事件
    //會在逐片await期間發出, 無人監聽即成為uncaughtException(於worker內即為崩潰), 且該片之promise永不settle使呼叫端永久懸置
    //pmWrite供等待背壓時競速: 寫入流出錯後該chunk之write callback未必觸發(如注入之寫入流), 無競速即懸置
    let streamWrite = null
    let errWrite = null
    let bErrWrite = false //寫入流是否已出錯, 不以errWrite是否為null判定(注入之fs所產寫入流可以null出錯)
    let pmWrite = genPm()
    pmWrite.catch(() => {}) //write於兩片之間(無人race時)出錯, pmWrite之reject會成為unhandledRejection, 故先掛空catch標記已處理; 實際處置在下方error監聽與迴圈頂端之bErrWrite檢查

    //streamRead, 併入中之切片之讀取流
    let streamRead = null

    //end, 讀寫兩端皆關閉後才落定(R-FS-STREAM-DONE-01), 只執行一次: 有錯誤(errEnd, 拒絕值; 含等待期間寫入流才出錯者)即reject, 否則resolve r
    let errEnd = null
    let bEnd = false
    let end = (r) => {
        if (bEnd) {
            return
        }
        bEnd = true
        Promise.all([waitClose(streamRead), waitClose(streamWrite)])
            .then(() => {
                if (errEnd !== null) {
                    pm.reject(errEnd)
                }
                else {
                    pm.resolve(r)
                }
            })
    }

    //fail, 失敗之拒絕值以最先者為準(fsErrRej恆不回null); 銷毀讀寫兩端以釋放fd: throw路徑(如切片缺失)之寫入流已成功開檔, 不destroy則fd殘留至程序結束; 已出錯之寫入流destroy為無害重複
    let fail = (err) => {
        if (errEnd === null) {
            errEnd = fsErrRej(err)
        }
        destroyStream(streamRead)
        destroyStream(streamWrite)
        end()
    }

    //攔截錯誤, 注意stream是非同步故try catch是無法攔截的, 須各自監聽read與write串流的error事件處理, 此處是攔截串流以外的錯誤
    try {

        //fs, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let { fs } = fsDepsOpt(opt, ['fs'])

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於建立資料夾、開啟(截斷)輸出檔與刪除任何切片, 以說明字串reject(不帶輸入值); 缺切片讀取串流或切片刪除方法者, 否則輸出檔已被截空或切片未被刪除仍回成功
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'openSync', 'closeSync', 'createReadStream', 'createWriteStream', 'unlinkSync'] })
        if (msgDeps) {
            return Promise.reject(msgDeps)
        }

        //getFileName
        let fnOut = get(opt, 'fnOut', '')
        if (!isestr(fnOut)) {
            fnOut = getFileName(fpOut)
        }

        //optPath, 選配之path只認自有屬性(R-FS-DEPS-01規則7), 平台語意之判定與下方推導上層資料夾共用
        let optPath = fsDepsOpt(opt, ['path'])

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01); 含輸出為某檔之資料流者(Windows語意之最末段含冒號; R-FS-MERGE-CHK-01規則7): 輸出若為切片之資料流, 併入後刪除該片即連同輸出一併消失而仍回成功
        let msgName = chkFsWinName(fpOut, 'fpOut', optPath)
        if (msgName) {
            return Promise.reject(msgName)
        }

        //fps, fpTo, 各切片與輸出於呼叫當時定案為絕對路徑(R-FS-CWD-01), 其後之核對、開檔與刪除只用此值: 開檔晚於核對, 其間工作目錄改變者會寫入或刪除另一處之同名檔案
        //  各切片取入口所讀之值; 沒有給path而不能轉換者仍讀原陣列
        let fps = canPathAbs(optPath.path) ? parts.map((fp) => fsPathAbs(fp, optPath.path)) : fpsIn
        let fpTo = fsPathAbs(fpOut, optPath.path)

        //check, 全部切片皆為既存檔案(R-FS-MERGE-CHK-01), 先於其他核對: 切片不存在與「與輸出同一檔」「切片重複」並存者先報不存在
        for (let i = 0; i < fps.length; i++) {
            chkPartKind(fps[i], i, { fs })
        }

        //check, 輸出與任一切片為同一檔者, 於建立資料夾、開啟(截空)輸出與刪除任何切片之前拒收(R-FS-SAMEFILE-01); 判定之讀取錯誤由下方catch回報其碼
        //  經fpsIn之some: 帶Symbol.toStringTag之偽陣列物件無此方法, 於此拒收而不建立輸出、不刪切片(R-ARRAY-LENGTH-01)
        if (fpsIn.some((fp, i) => isSameFileFollow(fps[i], fpTo, { fs }))) {
            throw fsStateErr(MSG_MERGE_SAME, 'EINVAL')
        }

        //check, 全部切片彼此不為同一檔且能開啟讀取(R-FS-MERGE-CHK-01), 先於建立上層資料夾、開啟(截空)輸出與刪除任何切片; 通過者切片皆已存在, 與輸出為同一目錄項者已由上方判出
        chkParts(fps, { fs }, optPath)

        //fdOut, 依平台推導上層資料夾(R-FS-PARENT-01); 注入之path.dirname拋出者由下方catch回報
        let fdOut = fsParentDir(fpTo, optPath)

        //createFolderRaw, 上層資料夾建立失敗即拋原錯誤, 經下方之catch回報其碼(R-FS-MKDIR-CHK-01; 原丟棄建立之結果, 誤報為其後開檔之ENOENT); 置於try內: 注入之fs之lstatSync可拋出任意值, 於try外即以原值reject
        createFolderRaw(fdOut, fs)

        //detachTarget, 輸出已存在且為他檔之硬連結者先移除該名稱再寫(R-FS-HARDLINK-01; 與切片同一檔者已於上方拒收), 其他名稱之內容不變; 符號連結照舊經之寫入
        detachTarget(fpTo, { fs })

        //streamWrite
        streamWrite = watchClose(fs.createWriteStream(fpTo))

        //error, 若有error則不會觸發finish
        streamWrite.on('error', (err) => {
            // console.log(`merge filename[${filename}] err`, err)
            bErrWrite = true
            errWrite = err
            pmWrite.reject(err)
            fail(err)
        })

        //finish, end之後檔案未必完成寫入會有時間差, 得要監聽finish才能確定寫入檔案完成, 其後待檔案關閉才回報完成
        streamWrite.on('finish', () => {
            // console.log(`merge filename[${filename}] end`)

            //r
            let r = {
                filename: fnOut,
                path: fpOut,
            }
            // let s = fs.statSync(fpOut)
            // console.log('s.size', s.size)

            //end
            end(r)

        })

        // pathUploadTemp, packageId, chunkTotal, filename,

        for (let i = 0; i < fps.length; i++) {

            //check, 寫入流已出錯則不再處理後續切片
            if (bErrWrite) {
                throw errWrite
            }

            //fpIn
            let fpIn = fps[i]
            // console.log('fpIn', fpIn)

            //check, 事前核對之後才消失(他方刪除)、讀不到狀態或元素之值已變者於此攔下(核對之後才被占用者於下方讀取時失敗)
            chkPartKind(fpIn, i, { fs })

            //check, 本片即輸出本身者中止(事前核對未能判定之別名, 如不分大小寫之非Windows檔案系統上另一大小寫之寫法, 或事後成為輸出之別名): 邊讀邊寫無止境增長, 讀畢又刪除輸出; 此處判定出錯(如輸出建立後屬性不可讀)視為無法判定而照常合併
            let bSelf = false
            try {
                bSelf = isSameFileFollow(fpIn, fpTo, { fs })
            }
            catch (err) {}
            if (bSelf) {
                throw fsStateErr(MSG_MERGE_SAME, 'EINVAL')
            }

            //使用readFileSync會忽略背壓, 若寫入相對慢就會儲存至記憶體, 導致記憶體超量使用, 得要偵測與控制背壓
            // //chunkData
            // let chunkData = fs.readFileSync(fpIn)
            // //write
            // streamWrite.write(chunkData)
            // //fsDeleteFileCore
            // fsDeleteFileCore(fpIn)

            //transfer, 逐chunk讀取並寫入, 以本片全部chunk之write callback作為「本片已完整寫入」之屏障, 確認無誤後才刪除切片
            //不用pipe+read'end'刪切片: read之end只代表資料已交給寫入流之緩衝, 寫入是否成功要等write callback(真實ENOSPC為非同步回報),
            //小切片會end先於error到達而把資料未寫成功之切片誤刪; 零長度write亦不可當屏障(Writable會直接短路回呼不進佇列)
            let transfer = async () => {

                //streamRead, for await之下read出錯會直接拋出, 中途throw亦會自動destroy
                streamRead = watchClose(fs.createReadStream(fpIn))
                // console.log('fpIn',fpIn)

                //pmAll, 本片至今各chunk之write callback皆成功
                let pmAll = Promise.resolve()

                for await (let chunk of streamRead) {

                    //check, 寫入流已出錯則中止本片
                    if (bErrWrite) {
                        throw errWrite
                    }

                    //write, 注入之寫入流不保證callback依序觸發, 較早之chunk可晚於最後一個才失敗, 故各chunk皆須等到
                    let needDrain = false
                    let pmw = new Promise((resolve, reject) => {
                        needDrain = streamWrite.write(chunk, (err) => {
                            if (err) {
                                reject(isErr(streamWrite.errored) ? streamWrite.errored : err) //Node之寫入流已被中止或destroy(err)者, 其後write之callback得ERR_STREAM_DESTROYED, 真正之原因在errored
                            }
                            else {
                                resolve()
                            }
                        }) !== true
                    })
                    pmAll = Promise.all([pmAll, pmw]).then(() => {}) //不留各chunk之結果, 大檔不累積
                    pmAll.catch((err) => { //於此接住而不待迴圈結束: 任一塊之callback帶錯誤或write拋錯即視同寫入流出錯, 不得續寫而當成功; 亦避免成為unhandledRejection
                        if (!bErrWrite) {
                            bErrWrite = true
                            errWrite = err
                        }
                        pmWrite.reject(err)
                    })

                    //背壓, write回傳非true時等待本chunk寫完(其write callback)才讀下一個; 須與pmWrite競速, 否則寫入流出錯而callback不觸發者懸置
                    //  不用drain事件: 於write內同步發出drain、或write不回傳布林之寫入流皆不致懸置, 亦不需once, 出錯後不留監聽器
                    if (needDrain) {
                        await Promise.race([pmw, pmWrite])
                    }

                }

                //屏障, 等待本片全部write完成(出錯即拋出); 同背壓須與pmWrite競速, 只發出error而不觸發callback者不致懸置
                await Promise.race([pmAll, pmWrite])
                if (bErrWrite) {
                    throw errWrite
                }

                //fsDeleteFileCore, 本片確認寫入成功後才刪除
                fsDeleteFileCore(fpIn, { fs })

            }
            await transfer()

        }

        //end
        streamWrite.end()

    }
    catch (err) {

        fail(err)
    }

    return pm
}


export default fsMergeFilesCore
