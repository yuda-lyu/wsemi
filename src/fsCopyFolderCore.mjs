// import path from 'path'
// import fs from 'fs'
import get from 'lodash-es/get.js'
import fsCreateFolderCore, { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import { fsStateErr, isStateErr } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { useSyncOf } from './_readUseSync.mjs'
import { copyByStream } from './_fsStreamDone.mjs'
import { MSG_COPY_SRC_LINK, MSG_COPY_TAR_LINK, dirKind, kindByLstat, chkCopyTree, detachHardLink, copyFileErr, statFollowOrNull, fileId } from './_fsLink.mjs'
import { MSG_COPY_OVERLAP, isOverlap, relNamesInside } from './_fsOverlap.mjs'
import { realUpExist, upCode } from './_fsUpSeg.mjs'
import { entryOf, wantErr } from './_fsSafe.mjs'
import copyAtomic, { ATOMIC_KEY } from './_fsCopyAtomic.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'


//目標之種類不合之訊息(不帶路徑)
let MSG_TAR_KIND = 'invalid fpTar: must be a folder or not exist'


//opt.funSkip之訊息(不帶輸入值)
let MSG_SKIP_TYPE = 'invalid opt.funSkip: must be a function'
let MSG_SKIP_RETURN = 'invalid opt.funSkip: must return a boolean'


//chkSrcFolder, 來源(含各層子資料夾)須為既存之實體資料夾, 否則拋固定訊息之狀態不合(不帶輸入值; R-FS-STATEERR-01), 讀不到狀態者拋原錯誤(R-FS-STATE-01)
function chkSrcFolder(fpSrc, { fs }) {
    let e = entryOf(fpSrc, { fs })
    if (e.kind !== 'dir') {
        throw wantErr(e, 'folder', 'invalid fpSrc: must be an existing folder')
    }
}


//chkRoots, 走訪來源與寫入之前核對來源與目標之種類(同步與非同步共用): 來源見chkSrcFolder; 目標須不存在, 或為資料夾、指向資料夾之連結, 其餘(檔案、特殊項目、懸空或互相指向之連結)拋代碼ENOTDIR, 來源為空資料夾時亦同; 讀不到狀態者拋原錯誤
//  posix之目標於'..'之前有一段不存在或為檔案者(upCode)拋同一訊息: 其狀態亦為ENOENT, 不可當成尚未建立(R-FS-OVERLAP-01規則6)
function chkRoots(fpSrc, fpTar, { fs, path }) {
    chkSrcFolder(fpSrc, { fs })
    let code = upCode(fpTar, { fs, path })
    if (code !== null) {
        throw fsStateErr(MSG_TAR_KIND, code)
    }
    let e = entryOf(fpTar, { fs, followLink: true })
    if (e.kind !== 'none' && e.kind !== 'dir') {
        throw wantErr(e, 'folder', MSG_TAR_KIND)
    }
}


//genSkipper, opt.funSkip之單一解讀(排程第895項B8): 同一相對路徑只呼叫一次(事前走訪之結果沿用到複製階段); 回傳須為true、false、undefined或null(恰為true才排除), 其他值(含Promise、產生器)即拋MSG_SKIP_RETURN(不靜默照常複製)
function genSkipper(funSkip) {
    let cache = new Map()
    return (rel, fp, isFolder) => {
        let r = cache.get(rel)
        if (r === undefined) {
            let v = funSkip(rel, fp, Object.freeze({ isFolder }))
            if (v !== true && v !== false && v !== undefined && v !== null) {
                pmMarkHandled(v)
                throw MSG_SKIP_RETURN
            }
            r = v === true
            cache.set(rel, r)
        }
        return r
    }
}


//chkInside, 目標位於來源之內而有opt.funSkip時: 目標之某一段(自來源起之前綴)被排除即可複製(走訪不進入該子樹, 不會把目標複製進自己); 取不到檔案識別碼(無從在走訪時認出目標)者不放寬
function chkInside(fpSrc, fpTar, { fs, path, join, skipper }) {
    let names = relNamesInside(fpSrc, fpTar, { fs, path })
    if (names === null || fileId(statFollowOrNull(fpSrc, { fs })) === null) {
        return false
    }
    for (let i = 1; i <= names.length; i++) {
        let head = names.slice(0, i)
        let fpHead = join(fpSrc, ...head)
        let kind = kindByLstat(fpHead, { fs }) //isFolder依實際種類(尚不存在者將建為資料夾): 來源內之一般檔不得當成被排除之目標資料夾
        if (skipper(head.join('/'), fpHead, kind === 'dir' || kind === 'none')) {
            return true
        }
    }
    return false
}


//prepareGuard, 目標在來源之內時於複製前建立目標並取其識別碼, 走訪中遇同一資料夾一律不進入(防前綴寫法與實際名稱不一致時遞迴複製進自己)
//  路徑須以與重疊判定及複製相同之組法正規化(含'..'之寫法於POSIX交給mkdir會依連結解析而建到判定以外之處); 建不成(目標為檔案等)即不放行
//  建不成之原因為說明字串或狀態不合(isStateErr: 目標為檔案、連結等)者拋重疊之訊息, 其餘(讀不到狀態、系統錯誤、注入之相依所拋之無code之Error)拋原因本身; 不以error是否為字串判別種類
//  回傳{ tar, id }
function prepareGuard(fpTar, { fs, path }) {
    let tar = typeof get(path, 'resolve') === 'function' ? path.resolve(fpTar) : path.join(fpTar)
    let r = fsCreateFolderCore(tar, { fs, path })
    if (r.error) {
        throw typeof r.error === 'string' || isStateErr(r.error) ? fsStateErr(MSG_COPY_OVERLAP, 'EINVAL') : r.error
    }
    let id = fileId(statFollowOrNull(tar, { fs }))
    if (id === null) {
        throw fsStateErr(MSG_COPY_OVERLAP, 'EINVAL')
    }
    return { tar, id }
}


//isGuarded, 資料夾是否即目標本身
function isGuarded(fp, guard, { fs }) {
    return guard !== null && fileId(statFollowOrNull(fp, { fs })) === guard.id
}


//chkBeforeCopy, 寫入任何項目之前: 來源與目標相同或互相包含拋代碼EINVAL之狀態不合(R-FS-OVERLAP-01; 例外: 有opt.funSkip而目標位於被排除之子樹內, 見chkInside); 走訪全部來源(R-FS-COPY-LINK-01, 被opt.funSkip排除者不查不走入), 來源任一層含連結、寫入目標之對應路徑含連結(fpTar本身不查)亦同; 將覆寫硬連結檔而fs缺unlinkSync回相依訊息(R-FS-HARDLINK-01); 判定與走訪之錯誤照拋
//  回傳{ msg, inside }: msg為相依無效之說明字串, null代表合格; inside為目標位於來源之內(複製前須prepareGuard)
function chkBeforeCopy(fpSrc, fpTar, { fs, path, join, skipper }) {
    let inside = false
    if (isOverlap(fpSrc, fpTar, { fs, path })) {
        if (!(skipper && chkInside(fpSrc, fpTar, { fs, path, join, skipper }))) {
            throw fsStateErr(MSG_COPY_OVERLAP, 'EINVAL')
        }
        inside = true
    }
    let { link, hardLink } = chkCopyTree(fpSrc, fpTar, { fs, join, skip: skipper })
    if (link === 'src') {
        throw fsStateErr(MSG_COPY_SRC_LINK, 'EINVAL')
    }
    if (link === 'tar') {
        throw fsStateErr(MSG_COPY_TAR_LINK, 'EINVAL')
    }
    if (hardLink) {
        return { msg: chkFsDeps({ fs }, { fs: ['unlinkSync'] }), inside }
    }
    return { msg: null, inside }
}


//guardTar, 每次建資料夾與寫檔之前再核對fpTar以下至該項目(chain為其間之目標資料夾)之各段不是連結(含lstat為資料夾而實際位於他處者, R-FS-REALDIR-01): 檢查之值即使用之值, 事前走訪之後目標內才出現之連結(他行程改動)亦拒收
//  guard(目標位於來源之內時)另核對目標根目錄仍為事前取得之同一資料夾: 複製期間被換成指向他處之連結即停, 否則寫入來源內其他位置而遞迴
function guardTar(chain, fp, { fs }, guard = null) {
    if (guard !== null && !isGuarded(guard.tar, guard, { fs })) {
        throw fsStateErr(MSG_COPY_OVERLAP, 'EINVAL')
    }
    if ([...chain, fp].some((v) => kindByLstat(v, { fs }) === 'link')) {
        throw fsStateErr(MSG_COPY_TAR_LINK, 'EINVAL')
    }
}


//isSrcLink, 來源項目為連結(含lstat為資料夾而實際位於他處者); 核對實際位置出錯者拋出原因, 不當成連結(R-FS-STATE-01)
function isSrcLink(current, fp, { fs }) {
    return current.isSymbolicLink() || (current.isDirectory() && dirKind(fp, { fs }) === 'link')
}


//walkSync, 同步走訪複製(遞迴); chain為fpTar以下至本層之目標資料夾, rel為自來源起之相對路徑; at.rel記錄目前處理之項目(出錯時即出錯處, R-FS-DIAG-01規則5)
//  任何錯誤原樣拋出(子資料夾之失敗亦然, 不於各層轉結果物件), 由最外層之單一淨化點處理(R-FS-DIAG-01規則6)
function walkSync(fpSrc, fpTar, { path, fs }, { chain, rel, skipper, guard, at }) {

    //at, 列舉本層之錯誤屬本層
    at.rel = rel

    fs.readdirSync(fpSrc).forEach(function(file) {

        //relName, at, 先於組路徑(注入之path拋錯亦屬本項); 非字串之項目(注入之readdirSync)不先轉字串, 由path之型別檢查先拋錯, 同修前; 其組路徑之錯誤以本層為出錯處(不指向前一項目, 外審B F04)
        let relName = typeof file === 'string' ? (rel === '' ? file : `${rel}/${file}`) : null
        at.rel = relName !== null ? relName : rel

        //fpSrcTemp, fpTarTemp
        let fpSrcTemp = path.resolve(fpSrc, file)
        let fpTarTemp = path.resolve(fpTar, file)
        if (relName === null) {
            relName = rel === '' ? file : `${rel}/${file}`
            at.rel = relName
        }

        //current
        let current = fs.lstatSync(fpSrcTemp)

        //skip, opt.funSkip排除者不複製亦不走入; 目標在來源之內時不進入目標本身
        if (skipper && skipper(relName, fpSrcTemp, current.isDirectory())) {
            return
        }
        if (current.isDirectory() && isGuarded(fpSrcTemp, guard, { fs })) {
            return
        }

        //proc
        if (isSrcLink(current, fpSrcTemp, { fs })) {

            //事前核對之後才出現之來源連結: 不把連結建到目標
            throw fsStateErr(MSG_COPY_SRC_LINK, 'EINVAL')

        }
        else if (current.isDirectory()) {

            guardTar(chain, fpTarTemp, { fs }, guard)

            //createFolderRaw, 目標子資料夾建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01; 原丟棄其{ error }, 空資料夾靜默略過而回成功)
            try {
                createFolderRaw(fpTarTemp, fs)
            }
            catch (err) {
                //check, 建立失敗時下方之來源判定仍先於建立之錯誤(修前丟棄建立之結果後照常判定, 訊息不變)
                chkSrcFolder(fpSrcTemp, { fs })
                throw err
            }

            //check, 子資料夾於事前核對之後不再是資料夾者(他行程改動), 同最外層之訊息
            chkSrcFolder(fpSrcTemp, { fs })

            //walkSync, 子資料夾之複製失敗向上傳遞
            walkSync(fpSrcTemp, fpTarTemp, { path, fs }, { chain: [...chain, fpTarTemp], rel: relName, skipper, guard, at })

        }
        else {

            guardTar(chain, fpTarTemp, { fs }, guard)

            //createFolderRaw, 檔案之上層資料夾
            createFolderRaw(path.dirname(fpTarTemp), fs)

            //目標即來源本身者不寫; 目標為資料夾者拋代碼EISDIR; 硬連結之目標檔先移除再寫
            if (!detachHardLink(fpSrcTemp, fpTarTemp, { fs })) {

                //copyFileSync, 目標為懸空連結者之代碼同非同步(copyFileErr)
                try {
                    fs.copyFileSync(fpSrcTemp, fpTarTemp)
                }
                catch (err) {
                    throw copyFileErr(err, fpTarTemp, { fs })
                }

            }

        }

    })

}


//copyFolderSyncRaw, 同步複製之拋原錯誤模式(內部具名匯出, R-FS-DIAG-01規則6; fsCopyFolderCoreSync與fsCopyFolderSafeCore共用): 先做事前核對再走訪
//  相依無效回傳{ error }(說明字串), 成功回傳null; 其餘(原生錯誤、來源與目標之種類、重疊、連結等狀態不合、funSkip之錯誤)原樣拋出, 不淨化、不出診斷, 由呼叫端之單一淨化點處理; at.rel記錄出錯處(事前核對為'')
//  fs、path須已經相依檢查(statSync、lstatSync、readdirSync、copyFileSync、realpathSync; dirname、resolve), funSkip為函數或null
function copyFolderSyncRaw(fpSrc, fpTar, { path, fs, funSkip }, at) {

    //check, 來源與目標之種類
    chkRoots(fpSrc, fpTar, { fs, path })

    //事前核對, 先於任何寫入
    let skipper = typeof funSkip === 'function' ? genSkipper(funSkip) : null
    let { msg, inside } = chkBeforeCopy(fpSrc, fpTar, { fs, path, join: (...a) => path.resolve(...a), skipper })
    if (msg) {
        return {
            error: msg
        }
    }
    let guard = inside ? prepareGuard(fpTar, { fs, path }) : null

    //walkSync
    walkSync(fpSrc, fpTar, { path, fs }, { chain: [], rel: '', skipper, guard, at })

    return null
}


//fsCopyFolderCoreSync, 經copyFolderSyncRaw複製, 錯誤於此單一淨化點轉結果物件; dctx為入口取得之診斷快照
function fsCopyFolderCoreSync(fpSrc, fpTar, opt, dctx) {

    //path, fs
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')

    //at, 出錯處之相對路徑(事前核對為'')
    let at = { rel: '' }

    //複製資料夾
    try {

        //copyFolderSyncRaw, 置於try內: 注入之fs可拋錯, 於try外即成同步拋錯
        let r = copyFolderSyncRaw(fpSrc, fpTar, { path, fs, funSkip: get(opt, 'funSkip') }, at)
        if (r !== null) {
            return r
        }

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx, at.rel) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fpTar
    }
}


async function fsCopyFolderCoreAsync(fpSrc, fpTar, opt, dctx) {

    //path, fs, atomic
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')
    let atomic = get(opt, 'atomic') === true
    let skipper = null
    let guard = null

    //at, 出錯處之相對路徑(事前核對為'', R-FS-DIAG-01規則5)
    let at = { rel: '' }

    //check, 拋錯時轉為結果物件, 不觸發reject
    try {

        //check, 來源與目標之種類
        chkRoots(fpSrc, fpTar, { fs, path })

        //事前核對, 先於任何寫入
        let funSkip = get(opt, 'funSkip')
        skipper = typeof funSkip === 'function' ? genSkipper(funSkip) : null
        let { msg, inside } = chkBeforeCopy(fpSrc, fpTar, { fs, path, join: (...a) => path.join(...a), skipper })
        if (msg) {
            return {
                error: msg
            }
        }
        if (inside) {
            guard = prepareGuard(fpTar, { fs, path })
        }
    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx, at.rel) //原生錯誤先經診斷出口(R-FS-DIAG-01), 於resolve之前
        })
    }

    //fsCopyFolderCoreAsyncCore, chain為fpTar以下至本層之目標資料夾, rel為自來源起之相對路徑; at.rel記錄目前處理之項目; 任何錯誤原樣拋出, 由下方之單一淨化點處理
    let fsCopyFolderCoreAsyncCore = async (fpSrc, fpTar, chain, rel) => {

        //at, 列舉本層之錯誤屬本層
        at.rel = rel

        //讀取來源資料夾內容
        let entries = fs.readdirSync(fpSrc)
        // console.log('entries', entries)

        for (let entry of entries) {
            // console.log('entry', entry)

            //relName, at, 同同步版(非字串之項目不先轉字串)
            let relName = typeof entry === 'string' ? (rel === '' ? entry : `${rel}/${entry}`) : null
            at.rel = relName !== null ? relName : rel //非字串之項目於組路徑前以本層為出錯處(外審B F04)

            //fpSrcTemp
            let fpSrcTemp = path.join(fpSrc, entry)
            // console.log('fpSrcTemp', fpSrcTemp)

            //fpTarTemp
            let fpTarTemp = path.join(fpTar, entry)
            // console.log('fpTarTemp', fpTarTemp)
            if (relName === null) {
                relName = rel === '' ? entry : `${rel}/${entry}`
                at.rel = relName
            }

            //current
            let current = fs.lstatSync(fpSrcTemp)
            // console.log('current', current)

            //skip, 同同步版
            if (skipper && skipper(relName, fpSrcTemp, current.isDirectory())) {
                continue
            }
            if (current.isDirectory() && isGuarded(fpSrcTemp, guard, { fs })) {
                continue
            }

            //遍歷
            if (isSrcLink(current, fpSrcTemp, { fs })) {

                //事前核對之後才出現之來源連結: 不把連結建到目標
                throw fsStateErr(MSG_COPY_SRC_LINK, 'EINVAL')

            }
            else if (current.isDirectory()) {

                guardTar(chain, fpTarTemp, { fs }, guard)

                //createFolderRaw, 目標子資料夾建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
                createFolderRaw(fpTarTemp, fs)

                //fsCopyFolderCoreAsyncCore, 遞迴複製子資料夾
                await fsCopyFolderCoreAsyncCore(fpSrcTemp, fpTarTemp, [...chain, fpTarTemp], relName)

            }
            else {

                guardTar(chain, fpTarTemp, { fs }, guard)

                //createFolderRaw, 檔案之上層資料夾
                createFolderRaw(path.dirname(fpTarTemp), fs)

                //copyAtomic, 內部呼叫端指定者先寫暫存檔再改名就位(R-FS-SYNC-ATOMIC-01), 目標即來源本身等判定同下
                if (atomic) {
                    await copyAtomic(fpSrcTemp, fpTarTemp, { fs, path })
                    continue
                }

                //目標即來源本身者不寫; 目標為資料夾者拋代碼EISDIR; 硬連結之目標檔先移除再寫
                if (detachHardLink(fpSrcTemp, fpTarTemp, { fs })) {
                    continue
                }

                //copyByStream, 使用串流方式複製檔案, 讀寫兩端皆關閉後才落定(R-FS-STREAM-DONE-01)
                await copyByStream(fpSrcTemp, fpTarTemp, { fs })

            }

        }

    }

    //fsCopyFolderCoreAsyncCore
    let r = null
    await fsCopyFolderCoreAsyncCore(fpSrc, fpTar, [], '')
        .then(() => {
            r = {
                success: 'done: ' + fpTar
            }
        })
        .catch((err) => {
            r = withCause({
                error: toResultErrorDiag(err, dctx, at.rel) //Error或非空字串原樣, 其餘(如串流以null出錯)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01), 於resolve之前
            })
        })

    return r
}


/**
 * 後端nodejs複製資料夾
 *
 * 寫入任何項目之前先以實際路徑(opt.fs.realpathSync.native，未提供native者用realpathSync；目標尚不存在者取其最近之既存上層)判定來源與目標：兩者相同或互相包含(含經連結、大小寫不同寫法等到達)回傳error，其訊息為'invalid fpTar: must not be the same as, inside, or contain fpSrc'(code：'EINVAL')(不帶輸入值)，不寫入任何項目；判定所需之讀取出錯(路徑不存在除外；上層資料夾屬性不可讀者改以實際路徑字串比對)即回傳該錯誤
 * 寫入任何項目之前先走訪全部來源：來源任一層含連結(以opt.fs.lstatSync判定，符號連結、Windows之junction)回傳error，其訊息為'invalid fpSrc: must not contain a link'(code：'EINVAL')；寫入目標之對應路徑(目標資料夾fpTar本身除外)任一段為連結回傳error，其訊息為'invalid copy target: must not be or cross a link inside fpTar'(code：'EINVAL')；兩者皆不寫入任何項目，且不把連結建到目標。複製期間每次建資料夾與寫檔前再核對一次，此時才發現者亦回上述訊息(已寫入之項目保留)。fpTar本身(使用者指定之路徑)為連結者允許；fpSrc本身為連結者視為非資料夾
 * 覆寫既存目標檔之前以dev與ino({ bigint: true })比對來源與目標，兩者為同一檔(不論連結數，含目標經不同路徑到達來源本身者)時不寫入，視為已同步；注入之opt.fs取不到ino(未回傳或為0)者無法判定，照常覆寫；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為不寫入)。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫
 * 覆寫目標內連結數(nlink)大於1之檔案(硬連結)時，先移除該目標路徑再寫入：其他硬連結之內容與屬性不變，該目標檔成為新檔(檔案識別碼、建立時間、權限、擁有者與ACL依新檔，唯讀屬性不保留舊值；原唯讀者亦被取代)
 *
 * Windows上，fpTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面回傳error為說明字串'invalid fpTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fpTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpTar: must not contain a lone surrogate'
 *
 * 非Windows之系統上，fpSrc與fpTar之路徑含'..'者以作業系統實際到達之資料夾為準(連結之後之'..'為其所指處之上層)。'..'之前有一段不存在或為檔案者(如'不存在/../a')作業系統到不了，一律拒收而不建立、寫入、改名或刪除任何項目：來源同不存在者，回傳error，其訊息為'invalid fpSrc: must be an existing folder'(code：'ENOENT')；目標回傳error，其訊息為'invalid fpTar: must be a folder or not exist'(code：'ENOENT'或'ENOTDIR')。目標之上層尚未建立而不含此種'..'者(如'新夾/子夾')照常建立。注入之opt.path未提供sep者不作本段之處理；注入之opt.fs未提供readlinkSync者，連結之後之'..'仍先依字面消去
 *
 * 相對路徑以呼叫當時之工作目錄為準，opt.useSync為false者亦於呼叫當時即轉為絕對路徑；回傳值與訊息仍為所給之字串。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源資料夾路徑字串
 * @param {String} fpTar 輸入目的資料夾路徑字串，須不存在，或為資料夾、指向資料夾之連結；為檔案、特殊項目或指向已不存在處之連結者，於讀取來源之前即回傳error，其訊息為'invalid fpTar: must be a folder or not exist'(code：'ENOTDIR')，來源為空資料夾時亦同
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)；非一般物件時useSync等其他鍵亦不採用(取預設，同步回傳)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、readdirSync、realpathSync(有native者用之；不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤)，useSync為true另需copyFileSync，為false另需createReadStream、createWriteStream(依內容另用mkdirSync；覆寫硬連結檔時另用unlinkSync，事前走訪發現須覆寫硬連結檔而缺少者於寫入前回報)。為false時createReadStream與createWriteStream所回串流須於檔案關閉後發出'close'，或以布林值之closed屬性表示是否已關閉；兩者皆無者無從得知何時關閉，每檔於寫完或出錯後等滿5秒才落定(R-FS-STREAM-DONE-01)。lstatSync亦用於寫入目標之對應路徑，不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤(同Node)，其他錯誤視為無法判定而失敗；覆寫既存目標檔時以第2參數{ bigint: true }取得來源與目標之dev與ino；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值，useSync=false時以Promise resolve，不reject)
 * @param {Object} opt.path 輸入path物件，須提供dirname，useSync為true另需resolve，為false另需join；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing …'
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步函數布林值，須恰為false才改為非同步並回傳Promise(只讀一般物件之自有屬性)，給了而非布林(如'false'、0、null)、讀取拋錯、為繼承鍵，或opt非一般物件(類別實例、陣列、函數)者視為未給取預設true(同步)，預設true
 * @param {Function} [opt.funSkip=null] 輸入排除回呼，格式為(rel, fpSrcItem, { isFolder })=>Boolean：rel為自fpSrc起以'/'串接之相對路徑，fpSrcItem為該來源項目之絕對路徑，isFolder為是否為實體資料夾(連結為false)；回傳恰為true者不複製，資料夾不走入(其下之連結亦不查、不使複製被拒)；回傳須為true、false、undefined或null，其他值(含Promise)即回傳error'invalid opt.funSkip: must return a boolean'，拋錯即以該錯誤回報，不照常複製；同一相對路徑只呼叫一次(事前走訪之結果沿用至複製)，須為只依引數判定之同步函數。給了而非函數回傳error'invalid opt.funSkip: must be a function'。目標位於來源之內而目標路徑之某一段(自來源起之前綴資料夾)被排除時允許複製(走訪不進入該子樹，另以檔案識別碼不進入目標本身；取不到識別碼者仍拒收；目標路徑以與複製相同之組法正規化後建立，建不成資料夾者回重疊訊息；複製期間目標根目錄不再是同一資料夾者即停並回重疊訊息)，目標與來源相同或目標包含來源仍拒收。前綴判定時尚不存在之段以isFolder為true呼叫。預設null
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag)：label為'[wsemi fsCopyFolder] can not copy folder'，detail為{ rel, err }，rel為出錯處自fpSrc起以'/'串接之相對路徑(同opt.funSkip之rel；fpSrc本身之列舉、寫入前之事前核對為'')，err為原錯誤(其path、dest於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限)，不另交絕對路徑)；給予時只交給它而不寫console；每次失敗只呼叫一次，useSync為false者於Promise resolve之前呼叫；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object|Promise} 若useSync=true回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(引數無效者為說明字串，其餘為帶code之Error物件(各代碼見README之代碼表))，若useSync=false則回傳Promise，resolve回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤(同上)，不觸發reject，複製完成與失敗皆於讀寫兩端之檔案關閉後才resolve(R-FS-STREAM-DONE-01)，故可立即改名、刪除所在之資料夾，寫入端於關閉時才回報之錯誤亦為error，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；來源不是資料夾時error之訊息為'invalid fpSrc: must be an existing folder'(code：不存在為'ENOENT'，其他種類為'ENOTDIR')；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；目標子資料夾或檔案之上層資料夾建立失敗即停並回傳該錯誤(如EPERM；路徑為檔案者code為'ENOTDIR')；成功訊息'done: <fpTar>'維持；讀不到路徑之狀態(如無權限、同時開啟之檔案過多)者不當成不存在，error為code等於系統錯誤碼之Error物件，不寫入、不改名、不刪除任何項目；上層路徑之某一段為檔案者code為'ENOTDIR'，'EEXIST'只表示新路徑本身已存在；失敗源自作業系統或Node之原生錯誤者，結果物件另附不可列舉之cause(原錯誤，含路徑，只供程式內使用，不可原樣寫入記錄或回應；其code可與error之code不同，如上層路徑之某一段為檔案者error之code為'ENOTDIR'而cause之code可為'EEXIST')，由本函數自行判定者(引數無效之說明字串、種類不符、路徑已存在之'EEXIST'等)沒有cause：要取原因時，有cause取cause，否則取error
 * @example
 * need test in nodejs.
 *
 * //see fsCopyFolder
 *
 */
function fsCopyFolderCore(fpSrc, fpTar, opt = {}) {

    //dep, opt只判定一次: 非一般物件之opt各鍵視為未給(含useSync、funSkip), 相依鍵與useSync讀取拋錯同未給(R-FS-DEPS-01規則7)
    let dep = fsDepsOpt(opt, ['useSync', 'path', 'fs', ATOMIC_KEY])
    let o = dep.opt

    //dctx, 診斷出口之快照(R-FS-DIAG-01), 入口取一次
    let dctx = fsDiagCtx(o, 'fsCopyFolder', 'copy folder')

    //useSync, 決定失敗時之回傳形式; 須恰為原始布林才採用, 其餘(含不可讀)取預設true(R-SYNC-ASYNC-01)
    let useSync = useSyncOf(dep.useSync, true)

    //path, fs
    let { path, fs } = dep

    //funSkip, 讀取置於try內: getter拋錯轉為結果物件而不同步拋出(useSync=false時以Promise resolve); 不可視為未給(否則應排除者照常複製)
    let funSkip = null
    try {
        funSkip = get(o, 'funSkip')
    }
    catch (err) {
        let rErr = withCause({
            error: toResultErrorDiag(err, dctx, ''), //Error原樣, 其餘轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpSrc, 'fpSrc') || chkFsPath(fpTar, 'fpTar')
    if (msgPath) {
        let rErr = {
            error: msgPath,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立; 同步用copyFileSync與path.resolve, 非同步用串流與path.join(符號連結之readlinkSync、symlinkSync僅遇連結才用, 不列必要)
    let msgDeps = chkFsDeps({ fs, path }, {
        fs: useSync ? ['statSync', 'lstatSync', 'readdirSync', 'copyFileSync', 'realpathSync'] : ['statSync', 'lstatSync', 'readdirSync', 'createReadStream', 'createWriteStream', 'realpathSync'],
        path: useSync ? ['dirname', 'resolve'] : ['dirname', 'join'],
    })
    if (msgDeps) {
        let rErr = {
            error: msgDeps,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fpTar, 'fpTar', { path }, true)
    if (msgName) {
        let rErr = {
            error: msgName,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, opt.funSkip決定哪些項目寫入目標, 給了而非函數即回報(不視為未給: 否則應排除者照常複製)
    if (funSkip !== undefined && funSkip !== null && typeof funSkip !== 'function') {
        let rErr = {
            error: MSG_SKIP_TYPE,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //src, tar, posix之路徑含'..'者先展開為實際位置, 使列舉、判定與組各項目之路徑為同一位置(R-FS-OVERLAP-01規則6); 作業系統到不了者原樣交下, 由chkRoots拒收; 成功訊息仍為所給之路徑
    let src = realUpExist(fpSrc, { fs, path })
    let tar = realUpExist(fpTar, { fs, path })

    //非同步者另於呼叫當時定案為絕對路徑(R-FS-CWD-01), 其後之列舉、開檔與改名只用此值
    if (!useSync) {
        src = fsPathAbs(src, path)
        tar = fsPathAbs(tar, path)
    }

    let asGiven = (r) => {
        if (tar !== fpTar && r.success) {
            r.success = 'done: ' + fpTar
        }
        return r
    }

    let r = ''
    if (useSync) {
        r = asGiven(fsCopyFolderCoreSync(src, tar, { path, fs, funSkip }, dctx))
    }
    else {
        r = fsCopyFolderCoreAsync(src, tar, { path, fs, funSkip, atomic: dep[ATOMIC_KEY] }, dctx)
        if (tar !== fpTar) {
            r = r.then(asGiven)
        }
    }

    return r
}


export { copyFolderSyncRaw }
export default fsCopyFolderCore
