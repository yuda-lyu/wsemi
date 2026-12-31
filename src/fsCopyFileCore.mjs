import get from 'lodash-es/get.js'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { useSyncOf } from './_readUseSync.mjs'
import { copyByStream } from './_fsStreamDone.mjs'
import { isSameFileFollow, detachHardLink, copyFileErr, isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'
import { entryOf, wantErr } from './_fsSafe.mjs'
import copyAtomic, { ATOMIC_KEY } from './_fsCopyAtomic.mjs'


//chkBefore, 寫入之前之核對(同步與非同步共用), 回傳是否須寫入: 來源須為一般檔案(R-FS-STATEERR-01; 讀不到狀態者拋原錯誤, R-FS-STATE-01); 目標即來源本身者不寫而回false(R-FS-SAMEFILE-01: 開檔即截空目標)
//  目標為資料夾或指向資料夾之連結者拋代碼EISDIR; 為他檔之硬連結(連結數大於1)者先移除該名稱再寫(R-FS-HARDLINK-01), 其他名稱之內容不變
//  atomic為true者(內部之ATOMIC_KEY)目標之判定由copyAtomic為之, 不先移除目標
function chkBefore(fpSrc, fpTar, { fs }, atomic = false) {
    let e = entryOf(fpSrc, { fs })
    if (e.kind !== 'file') {
        throw wantErr(e, 'file', 'invalid fpSrc: must be an existing file')
    }
    return !isSameFileFollow(fpSrc, fpTar, { fs }) && (atomic || !detachHardLink(fpSrc, fpTar, { fs }))
}


function fsCopyFileCoreSync(fpSrc, fpTar, opt, dctx) {

    //path, fs
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')

    //複製檔案
    try {

        //check, 置於try內: 注入之fs可拋錯, 於try外即成同步拋錯
        if (chkBefore(fpSrc, fpTar, { fs })) {

            //createFolderRaw, 目的資料夾建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
            createFolderRaw(path.dirname(fpTar), fs)

            //copyFileSync, 目標為懸空連結者之代碼同非同步(copyFileErr)
            try {
                fs.copyFileSync(fpSrc, fpTar)
            }
            catch (err) {
                throw copyFileErr(err, fpTar, { fs })
            }

        }

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx, '') //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fpTar
    }
}


async function fsCopyFileCoreAsync(fpSrc, fpTar, opt, dctx) {

    //path, fs, atomic
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')
    let atomic = get(opt, 'atomic') === true

    //fsCopyFileCoreAsyncCore
    let fsCopyFileCoreAsyncCore = async (fpSrc, fpTar) => {

        //check, 置於async內: 注入之fs拋錯時轉為結果物件, 不觸發reject
        if (!chkBefore(fpSrc, fpTar, { fs }, atomic)) {
            return
        }

        //createFolderRaw, 目的資料夾建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
        createFolderRaw(path.dirname(fpTar), fs)

        //copyAtomic, 內部呼叫端指定者先寫暫存檔再改名就位(R-FS-SYNC-ATOMIC-01)
        if (atomic) {
            await copyAtomic(fpSrc, fpTar, { fs, path })
            return
        }

        //copyByStream, 使用串流方式複製檔案, 讀寫兩端皆關閉後才落定(R-FS-STREAM-DONE-01)
        await copyByStream(fpSrc, fpTar, { fs })

    }

    //fsCopyFileCoreAsyncCore, 兩路徑於呼叫當時定案為絕對路徑(R-FS-CWD-01): 串流於其後才開檔; 成功訊息仍為所給之路徑
    let r = null
    await fsCopyFileCoreAsyncCore(fsPathAbs(fpSrc, path), fsPathAbs(fpTar, path))
        .then(() => {
            r = {
                success: 'done: ' + fpTar
            }
        })
        .catch((err) => {
            r = withCause({
                error: toResultErrorDiag(err, dctx, '') //Error或非空字串原樣, 其餘(如串流以null出錯)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01), 於resolve之前
            })
        })

    return r
}


/**
 * 後端nodejs複製檔案
 *
 * 目標與來源為同一檔(兩路徑字串相同，或跟進連結後以dev與ino({ bigint: true })相同；含目標經連結、硬連結或其他寫法到達來源者)時回成功而不寫入；注入之opt.fs之statSync對不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤(同Node)，判定之其他錯誤即回該錯誤；取不到ino(未回傳或為0)者只能判定字串相同之情形，其餘照常覆寫；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為不寫入)；Windows具名管道不取狀態。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫
 *
 * 目標已存在且為他檔之硬連結(lstatSync之nlink大於1，非連結、非資料夾，與來源非同一檔)時，先移除目標此一名稱(unlinkSync，用到時才檢查)再寫入新檔(R-FS-HARDLINK-01)：其他硬連結之內容與屬性不變，目標成為新檔(識別碼、建立時間、權限、唯讀屬性為新檔者)；缺unlinkSync回傳error說明字串'invalid opt.fs: must be an object providing unlinkSync'而不寫入。目標本身為符號連結者照舊經連結寫入其指向(目標為呼叫端給定之路徑)
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpTar: must be a file path'，上層資料夾名之訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * opt.useSync為false而opt.path提供resolve者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；回傳值與訊息仍為所給之字串。同步模式於返回前即完成，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源檔案路徑字串，須為一般檔案：來源本身為連結(符號連結，不論其所指為何)者不跟進，回傳error，其訊息為'invalid fpSrc: must be an existing file'(code：不存在為'ENOENT'，資料夾為'EISDIR'，連結與特殊項目為'EINVAL')；要複製連結所指之檔案者，先以fsRealPathCore取其真實路徑再傳入
 * @param {String} fpTar 輸入目的檔案路徑字串；為資料夾或指向資料夾之連結者回傳error，其訊息為'operation failed (code EISDIR)'(code：'EISDIR')，不寫入；為指向已不存在處之連結者，Windows為code為'ENOENT'之Error物件，其他平台經連結建立其指向之檔案
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)；非一般物件時useSync等其他鍵亦不採用(取預設，同步回傳)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync，useSync為true另需copyFileSync，為false另需createReadStream、createWriteStream(目的資料夾不存在時另用mkdirSync，用到時才檢查)；為false時createReadStream與createWriteStream所回串流須於檔案關閉後發出'close'，或以布林值之closed屬性表示是否已關閉；兩者皆無者無從得知何時關閉，每檔於寫完或出錯後等滿5秒才落定(R-FS-STREAM-DONE-01)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值，useSync=false時以Promise resolve，不reject)
 * @param {Object} opt.path 輸入path物件，須提供dirname；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing dirname'
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步函數布林值，須恰為false才改為非同步並回傳Promise(只讀一般物件之自有屬性)，給了而非布林(如'false'、0、null)、讀取拋錯、為繼承鍵，或opt非一般物件(類別實例、陣列、函數)者視為未給取預設true(同步)，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCopyFile] can not copy file'，detail為{ rel, err }(同fsCopyFolder)，rel恆為''，err為原錯誤，其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次，useSync為false者於Promise resolve之前呼叫；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object|Promise} 若useSync=true回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，若useSync=false則回傳Promise，resolve回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(同上)，不觸發reject，複製完成與失敗皆於讀寫兩端之檔案關閉後才resolve(R-FS-STREAM-DONE-01)，故可立即改名、刪除所在之資料夾，寫入端於關閉時才回報之錯誤亦為error，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fpSrc、fpTar須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含遠端具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fpSrc: must be a file path'或'invalid fpTar: must be a file path'(依fpSrc、fpTar序；不依存在與否)，於路徑之有效性檢查之後、相依檢查與任何讀寫之前判定，失敗通道同上；fpTar為本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首，其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')者照常寫入；來源不是檔案時error之訊息為'invalid fpSrc: must be an existing file'(code：不存在為'ENOENT'，資料夾為'EISDIR'，連結與特殊項目為'EINVAL')；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；目的資料夾建立失敗即回傳該錯誤(如EPERM)；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；成功訊息'done: <fpTar>'維持；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsCopyFile
 *
 */
function fsCopyFileCore(fpSrc, fpTar, opt = {}) {

    //dep, opt只判定一次: 非一般物件之opt各鍵視為未給(含useSync), 相依鍵與useSync讀取拋錯同未給(R-FS-DEPS-01規則7)
    let dep = fsDepsOpt(opt, ['useSync', 'path', 'fs', ATOMIC_KEY])
    let o = dep.opt

    //dctx, 診斷出口之快照(R-FS-DIAG-01), 入口取一次
    let dctx = fsDiagCtx(o, 'fsCopyFile', 'copy file')

    //useSync, 決定失敗時之回傳形式; 須恰為原始布林才採用, 其餘(含不可讀)取預設true(R-SYNC-ASYNC-01)
    let useSync = useSyncOf(dep.useSync, true)

    //path, fs
    let { path, fs } = dep

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpSrc, 'fpSrc') || chkFsPath(fpTar, 'fpTar')

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 於全部路徑之有效性檢查之後、相依檢查與任何讀寫之前(Windows之開檔把'a.txt/'當成a.txt); 失敗通道同上(useSync先讀)
    //  目標為本機之Windows具名管道(isLocalPipeOut)者不在此限: 原即可寫入之輸出(不取狀態), 不是檔案系統上之檔(同fsMergeFilesCore之輸出); 來源之管道原即非檔案而拒收, 改得此訊息
    if (!msgPath && isProtectedFilePath(fpSrc)) {
        msgPath = 'invalid fpSrc: must be a file path'
    }
    if (!msgPath && isProtectedFilePath(fpTar) && !isLocalPipeOut(fpTar)) {
        msgPath = 'invalid fpTar: must be a file path'
    }
    if (msgPath) {
        let rErr = {
            error: msgPath,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立; 同步用copyFileSync, 非同步用串流
    let msgDeps = chkFsDeps({ fs, path }, {
        fs: useSync ? ['statSync', 'lstatSync', 'copyFileSync'] : ['statSync', 'lstatSync', 'createReadStream', 'createWriteStream'],
        path: ['dirname'],
    })
    if (msgDeps) {
        let rErr = {
            error: msgDeps,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fpTar, 'fpTar', { path })
    if (msgName) {
        let rErr = {
            error: msgName,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    let r = ''
    if (useSync) {
        r = fsCopyFileCoreSync(fpSrc, fpTar, { path, fs }, dctx)
    }
    else {
        r = fsCopyFileCoreAsync(fpSrc, fpTar, { path, fs, atomic: dep[ATOMIC_KEY] }, dctx)
    }

    return r
}


export default fsCopyFileCore
