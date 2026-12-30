import fsParentDir, { getRule } from './_fsParentDir.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import { opFailedMsg } from './_opFailed.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import genErr from './genErr.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { readLength } from './_arrayLength.mjs'
import { statFollowOrNull, isBrokenLink, isProtectedFilePath } from './_fsLink.mjs'


//LF, 換行字元'\n'之位元組值; UTF-8之多位元組字元不含此值, 故檔尾只看最後一個位元組
let LF = 10


//MSG_KIND, fp既非一般檔案亦非資料夾之固定訊息(詞彙同寫入類各函數, 不帶輸入值)
let MSG_KIND = 'invalid fp: must be a file or not exist'


//MSG_TAIL, 讀不到檔尾之固定訊息
let MSG_TAIL = 'can not read the last byte of the file'


//readLines, 依序取出text之各列, 每個元素只讀一次(檢測之值即寫入之值); 有效回{ lines }, 無效回{ msg }(固定訊息, 陣列者帶第一個不合元素之索引, 不帶輸入值); 不拋錯
//  陣列之length不可信(readLength回null, R-ARRAY-LENGTH-01)、為空或讀取拋錯(已撤銷之Proxy)者同其他無效型別; 元素讀取拋錯者同非字串
//  換行只認'\r'與'\n': U+2028、U+2029不是檔案之列分隔(JSON.stringify亦不跳脫), 照寫
function readLines(text) {
    let chk = (v, name) => {
        if (typeof v !== 'string' || v === '') {
            return `invalid ${name}: must be a non-empty string`
        }
        return /[\r\n]/.test(v) ? `invalid ${name}: must not contain a CR or LF character` : null
    }
    if (typeof text === 'string' && text !== '') {
        let msg = chk(text, 'text')
        return msg !== null ? { msg } : { lines: [text] }
    }
    let n = null
    try {
        n = Array.isArray(text) ? readLength(text) : null
    }
    catch (err) {} //已撤銷之Proxy於Array.isArray即拋錯
    if (n === null || n === 0) {
        return { msg: 'invalid text: must be a non-empty string or a non-empty array of non-empty strings' }
    }
    let lines = []
    for (let i = 0; i < n; i++) {
        let v = null
        try {
            v = text[i]
        }
        catch (err) {}
        let msg = chk(v, `text[${i}]`)
        if (msg !== null) {
            return { msg }
        }
        lines.push(v)
    }
    return { lines }
}


//chkRegular, 附寫之對象須為一般檔案(s為跟進連結之狀態), 否則拋狀態不合(R-FS-STATEERR-01): 資料夾為EISDIR(訊息與代碼同fsWriteText之結果; Windows以'a+'可開啟資料夾, 故自行判定而不靠開檔失敗), 其他(具名管道、裝置等, 檔尾無從判定)為EINVAL
function chkRegular(s) {
    if (s.isDirectory()) {
        throw fsStateErr(opFailedMsg('EISDIR'), 'EISDIR')
    }
    if (!s.isFile()) {
        throw fsStateErr(MSG_KIND, 'EINVAL')
    }
}


//targetOf, 取附寫對象之狀態(跟進連結)而不拋錯, 回傳{ s, bErr, err }: s為狀態, 不存在為null; 讀不到者bErr為true、err為該錯誤(原值, 注入之fs可拋出null故另以布林旗標判定)
function targetOf(fp, { fs }) {
    try {
        return { s: statFollowOrNull(fp, { fs }), bErr: false, err: null }
    }
    catch (err) {
        return { s: null, bErr: true, err }
    }
}


//appendBytes, 以'a+'開檔(不存在則建立, 寫入一律落在檔尾), 檔尾缺換行者連同buf首位元組之換行一併寫入, 否則自buf第2個位元組起寫; 只呼叫一次writeSync
//  讀不到檔尾者不寫; 只寫入一部分者不截斷檔案(截斷可能刪到他方剛附寫之內容)亦不續寫(他方之附寫可能已插入其間)
//  任何情形皆關閉檔案, 關閉之錯誤只在先前無錯誤時拋出
function appendBytes(fp, buf, { fs }) {
    let fd = fs.openSync(fp, 'a+')
    let bErr = false //是否出錯以布林旗標判定, 不以errTemp是否為null判定(注入之fs可拋出null)
    let errTemp = null
    try {
        let s = fs.fstatSync(fd)
        chkRegular(s) //開檔前判定之後才被換成其他種類者於此攔下

        //size, 須為大於等於0之有限數字, 否則檔尾位於何處不明, 不可當成空檔(注入之fs可不提供size)
        let size = s.size
        if (!Number.isFinite(size) || size < 0) {
            throw genErr('E_READ_TAIL', MSG_TAIL)
        }

        //off, 檔案為空或最後一個位元組為換行('\r\n'結尾亦成立)者略過buf首位元組之換行
        let off = 1
        if (size > 0) {
            let last = new Uint8Array(1)
            if (fs.readSync(fd, last, 0, 1, size - 1) !== 1) {
                throw genErr('E_READ_TAIL', MSG_TAIL) //取得大小後檔案被他方截短等, 檔尾不明即不寫
            }
            off = last[0] === LF ? 1 : 0
        }

        let n = buf.length - off
        if (fs.writeSync(fd, buf, off, n, null) !== n) {
            throw genErr('E_WRITE_PARTIAL', 'can not write all of text')
        }
    }
    catch (err) {
        bErr = true
        errTemp = err
    }
    try {
        fs.closeSync(fd)
    }
    catch (err) {
        if (!bErr) {
            bErr = true
            errTemp = err
        }
    }
    if (bErr) {
        throw errTemp
    }
}


/**
 * 後端nodejs於utf-8文字檔之尾端附寫一列或數列
 *
 * 檔尾沒有換行時(前次寫入中斷、或他程式寫入而未加換行)先補換行再附寫，使新增之列不與原最末列相連；補之換行與本次各列為同一次寫入
 *
 * 不提供鎖：多個行程或執行緒同時附寫同一檔時，可能多出空行(兩方皆判定檔尾缺換行)或各列互相交錯，需要互斥者由呼叫端處理
 *
 * 只寫入一部分(磁碟已滿等)時回傳error而不截斷檔案(截斷可能刪到他方剛附寫之內容)，檔案可能留下不完整之最末列；下一次呼叫會先補換行，故其後附寫之各列不受影響，讀取端須能略過不完整之列
 *
 * Windows上fp為指向已不存在處之連結時，於建立上層資料夾與開檔之前回傳code為'ENOENT'之Error物件(否則以附寫方式開檔會於連結所指之處建出空資料夾而後失敗)，不寫入亦不建立任何項目；其他平台經連結建立其指向之檔案(平台依opt.path，未給者依執行平台)
 *
 * Windows上，fp之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fp: must be a file path'，上層資料夾名之訊息為'invalid fp: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fp: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsAppendLineCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串，檔案不存在時自動建立(含不存在之上層資料夾)；為符號連結者附寫至其指向之檔案，為硬連結者就地附寫(各名稱之內容仍一致)
 * @param {String|Array} text 輸入欲附寫之一列文字字串，或各列文字字串陣列(每個元素為一列，全部各列為同一次寫入)，各列之後皆加換行'\n'(固定，不依平台)，呼叫端不需自行加上換行；字串與陣列各元素皆須為非空字串且不含'\r'與'\n'，陣列不可為空，任一不合者整批不寫入，回傳error為說明字串(不帶輸入值，陣列者帶第一個不合元素之索引)：'invalid text: must be a non-empty string or a non-empty array of non-empty strings'、'invalid text[i]: must be a non-empty string'、'invalid text: must not contain a CR or LF character'、'invalid text[i]: must not contain a CR or LF character'，於建立上層資料夾與開檔之前判定；U+2028與U+2029不視為換行，照寫
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、openSync(以'a+'開檔)、fstatSync(所回物件之size須為大於等於0之有限數字，否則視為讀不到檔尾而不寫入)、readSync(讀最後一個位元組)、writeSync(以(fd, Uint8Array, offset, length, null)呼叫一次，須回傳實際寫入之位元組數)、closeSync(上層資料夾不存在時另用mkdirSync，用到時才檢查)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, fstatSync, readSync, writeSync, closeSync'(不帶輸入值)，不建立上層資料夾亦不開檔
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsAppendLine] can not append line'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，不拋錯，提供鍵success代表附寫之檔案路徑字串，提供鍵error代表錯誤訊息：路徑參數須為非空字串且不含NUL字元，無效時為說明字串(如'invalid fp: must be a non-empty string'，不帶輸入值)；fp以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含本機與遠端之Windows具名管道，其檔尾無從判定)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面)不查狀態即為說明字串'invalid fp: must be a file path'；其他路徑實際為具名管道、裝置等非一般檔案者為訊息'invalid fp: must be a file or not exist'、code為'EINVAL'之Error物件，不開啟之；fp為資料夾者為code為EISDIR之Error物件(同fsWriteText)；被占用、無權限、檔尾讀不到或寫入失敗者為Error物件，Node原生錯誤之訊息帶出路徑，改為固定詞彙加錯誤碼'operation failed (code EBUSY)'(保留其code)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得，檔尾讀不到而無原生錯誤者(如取得大小後檔案被截短，或注入之fs未給有效之size)code為'E_READ_TAIL'(不寫入)，只寫入一部分者code為'E_WRITE_PARTIAL'；上層資料夾建立失敗即回傳該錯誤(上層路徑之某一段為檔案者code為'ENOTDIR')；注入之fs拋出非Error之值時為其字串；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsAppendLine
 *
 * //Core須由呼叫端注入fs
 * import fs from 'fs'
 * let r = fsAppendLineCore('./log/a.jsonl', ['{"id":1}', '{"id":2}'], { fs })
 * // r => { success: './log/a.jsonl' }
 *
 */
function fsAppendLineCore(fp, text, opt = {}) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return {
            error: msgFp,
        }
    }

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收; 本機之Windows具名管道亦拒收(與fsWriteTextCore不同: 附寫須讀檔尾, 管道無檔尾可判)
    if (isProtectedFilePath(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //check, text, 先於建立上層資料夾與開檔(V17), 不回顯輸入值(V20)
    let t = readLines(text)
    if (t.msg) {
        return {
            error: t.msg,
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['fs', 'path'])
    let dctx = fsDiagCtx(dep.opt, 'fsAppendLine', 'append line')

    try {

        //fs
        let { fs } = dep

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'openSync', 'fstatSync', 'readSync', 'writeSync', 'closeSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
        let msgName = chkFsWinName(fp, 'fp', dep)
        if (msgName) {
            return {
                error: msgName,
            }
        }

        //buf, 首位元組為換行(檔尾缺換行時才寫出), 其後為各列; 先於建立資料夾與開檔: 編碼失敗(內容過大)時不留下空檔; 不用Buffer(R-FS-BROWSER-01); 以迴圈串接而不經陣列之方法, 寫入之內容即檢測之各列
        let s = '\n'
        for (let i = 0; i < t.lines.length; i++) {
            s += `${t.lines[i]}\n`
        }
        let buf = new TextEncoder().encode(s)

        //tar, 附寫對象之狀態, 先於建立資料夾取得
        let tar = targetOf(fp, { fs })

        //check, 讀不到狀態者拋原錯誤(R-FS-STATE-01); 已存在者須為一般檔案, 先於建立資料夾與開檔(開啟具名管道、裝置本身即有作用)
        if (tar.bErr) {
            throw tar.err
        }
        if (tar.s !== null) {
            chkRegular(tar.s)
        }

        //check, Windows之懸空連結於建立資料夾與開檔之前拒收: 以附寫方式開檔會於連結所指之處建出空資料夾而後失敗; 其他平台依系統經連結建立該檔
        if (tar.s === null && getRule(dep).win32 && isBrokenLink(fp, { fs })) {
            throw fsStateErr(opFailedMsg('ENOENT'), 'ENOENT')
        }

        //createFolderRaw, 依平台推導上層資料夾(R-FS-PARENT-01)並建立, 建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
        createFolderRaw(fsParentDir(fp, dep), fs)

        //appendBytes, 不經detachTarget: 附寫須保留原內容, 硬連結就地附寫(R-FS-HARDLINK-01只適用於覆寫)
        appendBytes(fp, buf, { fs })

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: fp,
    }
}


export default fsAppendLineCore
