import get from 'lodash-es/get.js'
import chkFsDeps from './_chkFsDeps.mjs'


//複製、同步與合併之連結、同一檔、硬連結判定, 內部共用不對外(R-FS-SYNC-LINK-01、R-FS-COPY-LINK-01、R-FS-SAMEFILE-01、R-FS-HARDLINK-01); 資料夾內之項目一律以注入之lstatSync(不跟進連結)判定, 單一檔之寫入目標以statSync(跟進連結)判定


//固定訊息(不帶路徑): 同步與複製各以自己之參數名稱呼
let MSG_SYNC_TAR_LINK = 'invalid sync target: must not be or cross a link inside fdTar'
let MSG_SYNC_SRC_LINK = 'invalid fdSrc: must not contain a link'
let MSG_COPY_TAR_LINK = 'invalid copy target: must not be or cross a link inside fpTar'
let MSG_COPY_SRC_LINK = 'invalid fpSrc: must not contain a link'
//覆寫硬連結目標之際來源已非檔案(同fsCopyFileCore之訊息)
let MSG_COPY_SRC_FILE = 'invalid fpSrc: must be an existing file'


//isMissing, 錯誤代表路徑不存在(ENOENT)或上層不是資料夾(ENOTDIR)
function isMissing(err) {
    let code = get(err, 'code')
    return code === 'ENOENT' || code === 'ENOTDIR'
}


//statOrNull, 以注入之lstatSync取得狀態; 不存在(ENOENT)或上層不是資料夾(ENOTDIR)回null; 其他錯誤照拋(無法判定即不放行)
function statOrNull(fp, { fs }, ...args) {
    try {
        return fs.lstatSync(fp, ...args)
    }
    catch (err) {
        if (isMissing(err)) {
            return null
        }
        throw err
    }
}


//kindOf, 狀態之種類: 'link'(符號連結、Windows之junction)、'dir'、'other', 無狀態(不存在)為'none'
function kindOf(s) {
    if (s === null) {
        return 'none'
    }
    if (s.isSymbolicLink()) {
        return 'link'
    }
    return s.isDirectory() ? 'dir' : 'other'
}


//kindByLstat, 路徑之種類(不跟進連結), 錯誤處置同statOrNull
function kindByLstat(fp, { fs }) {
    return kindOf(statOrNull(fp, { fs }))
}


//isSameFile, 兩狀態(以{ bigint: true }取得)是否為同一檔(R-FS-SAMEFILE-01): dev與ino相同; 取不到ino(未回傳或為0)者無法判定, 視為不同
function isSameFile(a, b) {
    return Boolean(a.ino) && a.ino === b.ino && a.dev === b.dev
}


//fileId, 狀態之檔案識別鍵(供同一檔之集合比對, 判定同isSameFile), 無狀態或取不到ino回null
function fileId(s) {
    return s !== null && s.ino ? `${s.dev}:${s.ino}` : null
}


//isSameFilePath, 兩路徑目前是否指向同一檔(不跟進最後一段之連結); 任一不存在回false
function isSameFilePath(fpA, fpB, { fs }) {
    let a = statOrNull(fpA, { fs }, { bigint: true })
    let b = statOrNull(fpB, { fs }, { bigint: true })
    return a !== null && b !== null && isSameFile(a, b)
}


//rePipe, Windows具名管道: 不是檔案, 取其狀態會連上管道並耗用一個連線
let rePipe = /^[\\/]{2}[.?][\\/]pipe[\\/]/i


//statFollowOrNull, 以注入之statSync(跟進連結)取得{ bigint: true }之狀態; 不存在(ENOENT)或上層不是資料夾(ENOTDIR)回null, Windows具名管道不取狀態回null; 其他錯誤照拋
function statFollowOrNull(fp, { fs }) {
    if (rePipe.test(fp)) {
        return null
    }
    try {
        return fs.statSync(fp, { bigint: true }) || null
    }
    catch (err) {
        if (isMissing(err)) {
            return null
        }
        throw err
    }
}


//isSameFileFollow, 讀fpA寫fpB之函數於寫入前之判定(R-FS-SAMEFILE-01): 兩路徑字串相同, 或跟進連結後之dev與ino相同(寫入會跟進連結); 任一不存在(字串相同者除外)或取不到ino回false
function isSameFileFollow(fpA, fpB, { fs }) {
    if (fpA === fpB) {
        return true
    }
    let a = statFollowOrNull(fpA, { fs })
    let b = statFollowOrNull(fpB, { fs })
    return a !== null && b !== null && isSameFile(a, b)
}


//chkCopyTree, 整份複製寫入前之走訪(組路徑之join與實際複製相同): link為'src'(來源任一層含連結)、'tar'(寫入目標之對應路徑任一段為連結, fdTar本身不查)或''; hardLink為將覆寫之目標檔(與來源同一檔者不寫, 不計)中是否有連結數大於1者
function chkCopyTree(fdSrc, fdTar, { fs, join }) {
    let hardLink = false

    //walk, bTo為對應之目標資料夾是否可能存在項目(不存在或非資料夾者其下沒有項目, 不再判定目標)
    let walk = (fdFrom, fdTo, bTo) => {
        for (let name of fs.readdirSync(fdFrom)) {
            let fpFrom = join(fdFrom, name)
            let s = fs.lstatSync(fpFrom)
            if (s.isSymbolicLink()) {
                return 'src'
            }
            let fpTo = join(fdTo, name)
            let sTo = bTo ? statOrNull(fpTo, { fs }) : null
            let kind = kindOf(sTo)
            if (kind === 'link') {
                return 'tar'
            }
            if (s.isDirectory()) {
                let r = walk(fpFrom, fpTo, kind === 'dir')
                if (r !== '') {
                    return r
                }
            }
            else if (kind === 'other' && sTo.nlink > 1 && !isSameFilePath(fpFrom, fpTo, { fs })) {
                hardLink = true
            }
        }
        return ''
    }

    let link = walk(fdSrc, fdTar, true)
    return { link, hardLink }
}


//detachHardLink, 覆寫既存目標檔之前(目標不存在、為資料夾或連結者不處理, 回false):
//  ①目標與來源為同一檔(dev與ino相同; 不論連結數, 含經不同路徑到達者, R-FS-SAMEFILE-01)回傳true: 目標即來源本身, 不得覆寫亦不得移除, 呼叫端不得寫入(視為已同步)
//  ②目標為連結數大於1者先移除該路徑(只移除此一名稱, 其他硬連結之內容與屬性不變, R-FS-HARDLINK-01), 其後之寫入建立新檔
//  拋說明字串者呼叫端不得寫入(寫入即改到其他硬連結): 缺unlinkSync、來源此時已非檔案(為連結者拋來源含連結之訊息); ino、dev以bigint取得(超過2^53之檔案識別碼以Number比較會誤判為相同)
function detachHardLink(fpSrc, fpTar, { fs }) {
    let t = statOrNull(fpTar, { fs }, { bigint: true })
    if (t === null || t.isDirectory() || t.isSymbolicLink()) {
        return false
    }
    let s = statOrNull(fpSrc, { fs }, { bigint: true })
    if (s !== null && isSameFile(t, s)) {
        return true
    }
    if (!(t.nlink > 1)) {
        return false
    }
    if (s === null) {
        s = fs.lstatSync(fpSrc, { bigint: true }) //來源此時不存在: 拋出原錯誤, 不移除目標
    }
    if (s.isSymbolicLink()) {
        throw MSG_COPY_SRC_LINK
    }
    if (s.isDirectory()) {
        throw MSG_COPY_SRC_FILE
    }
    let msg = chkFsDeps({ fs }, { fs: ['unlinkSync'] })
    if (msg) {
        throw msg
    }
    fs.unlinkSync(fpTar)
    return false
}


export {
    MSG_SYNC_TAR_LINK,
    MSG_SYNC_SRC_LINK,
    MSG_COPY_TAR_LINK,
    MSG_COPY_SRC_LINK,
    isMissing,
    statOrNull,
    statFollowOrNull,
    kindByLstat,
    fileId,
    isSameFileFollow,
    chkCopyTree,
    detachHardLink
}
