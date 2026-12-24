import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import size from 'lodash-es/size.js'
import strleft from './strleft.mjs'
import strdelleft from './strdelleft.mjs'
import ltdtDiffByKey from './ltdtDiffByKey.mjs'
import pmSeries from './pmSeries.mjs'
import fsCopyFileCore from './fsCopyFileCore.mjs'
import fsDeleteFileCore from './fsDeleteFileCore.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsCopyFolderCore from './fsCopyFolderCore.mjs'
import fsDeleteFolderCore from './fsDeleteFolderCore.mjs'
import fsTreeFolderCore from './fsTreeFolderCore.mjs'
import fsTreeFolderWithHashCore from './fsTreeFolderWithHashCore.mjs'
import fsGetFileBasicHashCore from './fsGetFileBasicHashCore.mjs'
import fsErrMsg from './_fsErrMsg.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import chkHashType from './_chkHashType.mjs'
import isPathInside from './_isPathInside.mjs'
import { MSG_SYNC_TAR_LINK, MSG_SYNC_SRC_LINK, MSG_COPY_TAR_LINK, MSG_COPY_SRC_LINK, statOrNull, kindByLstat, fileId, detachHardLink } from './_fsLink.mjs'
import { MSG_SYNC_OVERLAP, MSG_COPY_OVERLAP, isOverlap } from './_fsOverlap.mjs'


//MSG_FD, fsTreeFolderCore與fsTreeFolderWithHashCore於資料夾不是資料夾(含列舉前被移除或替換)時之訊息, 轉為本函數之參數名
let MSG_FD = 'invalid fd: must be an existing folder'


/**
 * 後端nodejs針對新舊資料夾進行差異同步
 *
 * 比對之相對路徑僅於opt.path.sep為反斜線(Windows)時把反斜線換成'/'；其他平台之反斜線為合法之檔名字元，照原樣比對、刪除與寫入
 * 任何刪除與寫入之前先以實際路徑(opt.fs.realpathSync.native，未提供native者用realpathSync；目標尚不存在者取其最近之既存上層)判定來源與目標：兩者相同或互相包含(含經連結、大小寫不同寫法等到達)即reject說明字串'invalid fdTar: must not be the same as, inside, or contain fdSrc'(不帶輸入值)；判定所需之讀取出錯(路徑不存在除外；上層資料夾屬性不可讀者改以實際路徑字串比對)即reject該錯誤
 * 目標資料夾存在而做差異同步時，將刪除與寫入之路徑字串須嚴格位於目標資料夾內(以opt.path.relative核對，不得為目標資料夾本身、其外或另一磁碟機)，任一不合即reject說明字串'invalid sync target: must be strictly inside fdTar'(不帶輸入值)，此次不做任何刪除與寫入
 * 寫入與刪除不經過目標資料夾內之連結：本次要刪除與寫入之各目標路徑，自目標資料夾之下一段起以opt.fs.lstatSync逐段判定，任一段(含目標本身)為連結(符號連結、Windows之junction)即reject說明字串'invalid sync target: must not be or cross a link inside fdTar'(不帶輸入值)，此次不做任何刪除與寫入；目標資料夾本身(使用者指定之路徑)為連結者允許，不在判定範圍
 * 目標不是資料夾(不存在、為檔案或本身為連結)時整份複製(不刪除目標多出之項目)：寫入前先走訪來源，來源任一層含連結即reject說明字串'invalid fdSrc: must not contain a link'，寫入目標之對應路徑(目標資料夾本身除外)含連結即reject同上之目標訊息，皆不做任何寫入；複製期間每次建資料夾與寫檔前再判定一次且不建立任何連結，此時才發現者亦reject(已寫入目標內之項目保留)
 * 差異同步亦拒收含連結之來源：列舉來源後、雜湊與任何刪除寫入之前逐項判定，任一層含連結即reject同上之來源訊息
 * 目標端之檔案連結沿列舉雜湊之既有行為reject
 * 同一檔(以dev與ino比對，{ bigint: true })：覆寫既存目標檔之前，目標與來源為同一檔(不論連結數，含經不同路徑到達者)時不寫入，視為已同步(兩分支皆然)；差異同步列為多出而要刪除之目標項目，與來源資料夾本身或來源任一項目為同一檔者(含來源檔之硬連結)，及目標內含有該等項目之資料夾皆不刪除；差異同步不寫入之檔與不刪除之項目皆不計入回傳之是否同步(整份複製分支成功即回true)；注入之opt.fs取不到ino(未回傳或為0)者無法判定，照常寫入與刪除；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為不寫入、不刪除)。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫、不刪
 * 覆寫目標內連結數(nlink)大於1之檔案(硬連結)時，先移除該目標路徑再寫入：其他硬連結之內容與屬性不變，該目標檔成為新檔(檔案識別碼、建立時間、權限、擁有者與ACL依新檔，唯讀屬性不保留舊值；原唯讀者亦被取代)
 * 連結之判定以opt.fs.lstatSync之isSymbolicLink()為準，判定回非'ENOENT'、'ENOTDIR'之錯誤即reject
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsSyncFolderCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdSrc 輸入來源資料夾字串
 * @param {String} fdTar 輸入目標資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、mkdirSync、readdirSync、createReadStream、createWriteStream、unlinkSync、rmSync、realpathSync(有native者用之；不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤)(刪除目標多出之項目先於複製，故須於第一個刪除或複製之前齊備)；串流關閉之表示方式同fsCopyFolderCore('close'事件或closed屬性)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值，先於任何複製與刪除)
 * @param {Object} opt.path 輸入path物件，須提供resolve、dirname、join、basename、relative、isAbsolute與非空字串sep；缺漏同opt.fs，reject說明字串'invalid opt.path: must be an object providing …'
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash；缺漏同opt.fs，reject說明字串'invalid opt.crypto: must be an object providing createHash'
 * @param {String} [opt.type='md5'] 輸入計算HASH方法字串，預設'md5'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設；入口檢查先於任何複製與刪除，且目標資料夾不存在而整份複製(不經雜湊)時亦檢查，同一函數所有路徑一致
 * @returns {Promise} 回傳Promise，resolve回傳是否有進行同步的布林值，成功與失敗皆於所讀寫之檔案關閉後才落定(R-FS-STREAM-DONE-01；沒有檔案需要複製者亦同)，故可立即改名、刪除目標資料夾，reject回傳錯誤訊息字串(含複製失敗，與刪除目標內多出之檔案或資料夾失敗；Node原生錯誤之訊息帶出路徑，改為固定詞彙加錯誤碼'operation failed (code ENOENT)')，路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；來源不是資料夾時reject說明字串'invalid fdSrc: must be an existing folder'；差異同步於前置檢查之後、列舉之前，來源或目標資料夾被移除或替換(列舉內之第二道檢查失敗)時，分別reject說明字串'invalid fdSrc: must be an existing folder'、'invalid fdTar: must be an existing folder'，此次不做任何刪除與寫入(排程第982項；原以空清單續行，來源者刪除目標內全部項目)；列舉來源或目標時子資料夾之取狀態失敗而非不存在(如EPERM)者，reject固定詞彙加錯誤碼(如'operation failed (code EPERM)')，此次不做任何刪除與寫入(排程第920項外審；原當成空資料夾，來源者刪除目標內之對應項目)，子資料夾已不存在者照舊視為已消失；以上保證及於決定刪除與寫入之列舉，刪除目標內多出之資料夾時會再讀取該資料夾，該讀取失敗時先前已刪除之項目不復原
 * @example
 * //need test in nodejs
 *
 * //see fsSyncFolder
 *
 */
async function fsSyncFolderCore(fdSrc, fdTar, opt = {}) {
    try {

        //path, fs, crypto, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let dep = fsDepsOpt(opt, ['path', 'fs', 'crypto'])
        let { path, fs, crypto } = dep
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //type, 未給(undefined、null)取預設, 給了須通過檢核(安全相關opt, 無效即拒絕不改用預設, 見core)
        let type = get(opt, 'type')

        return await core(fdSrc, fdTar, { path, fs, crypto, type })
    }
    catch (err) {
        //opt不可讀之Error、前置檢查與複製失敗之字串、fsTreeFolderCore之readdirSync(EPERM等)Error、注入之fs拋出之任意值, 一律轉字串; 已為字串者原樣; 原生錯誤改固定詞彙加錯誤碼(不帶路徑)
        return Promise.reject(fsErrMsg(err))
    }
}


//resultFailed, 複製(fsCopyFolderCore、fsCopyFileCore)與刪除(fsDeleteFolderCore、fsDeleteFileCore)之結果物件帶error鍵即失敗; 以鍵判定而不以error值之真假判定(error值可為null等非字串之值)
function resultFailed(rc) {
    return Object.prototype.hasOwnProperty.call(rc, 'error')
}


//crossesLink, 差異同步之連結核對: 各目標路徑自root(目標資料夾, 本身不查)之下一段起逐段判定, 任一段(含目標本身)為連結即回true; 遇不存在或非資料夾即止(其下沒有項目); 同一路徑只查一次
function crossesLink(root, fps, { path, fs }) {
    let kinds = new Map()
    for (let fp of fps) {
        let cur = root
        for (let seg of path.relative(root, fp).split(path.sep)) {
            cur = path.join(cur, seg)
            if (!kinds.has(cur)) {
                kinds.set(cur, kindByLstat(cur, { fs })) //含lstat為資料夾而實際位於他處者(R-FS-REALDIR-01, 於_fsLink之kindOf)
            }
            let kind = kinds.get(cur)
            if (kind === 'link') {
                return true
            }
            if (kind !== 'dir') {
                break
            }
        }
    }
    return false
}


//keptOfSource, 差異同步刪除前之同一檔保護(R-FS-SAMEFILE-01): 回傳要刪除之目標路徑中不得刪除者——與來源資料夾本身或其任一項目為同一檔(dev與ino相同)者, 及目標資料夾內含有該等項目之各層資料夾(來源與目標重疊, 或目標內有來源檔之硬連結時)
function keptOfSource(fdSrc, fpsSrc, fpsDel, fdTarAbs, { path, fs }) {
    let ids = new Set()
    ids.add(fileId(fs.statSync(fdSrc, { bigint: true }))) //來源資料夾本身(跟進連結取其實際資料夾)
    for (let fp of fpsSrc) {
        ids.add(fileId(statOrNull(fp, { fs }, { bigint: true })))
    }
    ids.delete(null)
    let kept = new Set()
    for (let fp of fpsDel) {
        if (!ids.has(fileId(statOrNull(fp, { fs }, { bigint: true })))) {
            continue
        }
        let cur = fp
        while (cur !== fdTarAbs && !kept.has(cur)) {
            kept.add(cur)
            let up = path.dirname(cur)
            if (up === cur) {
                break
            }
            cur = up
        }
    }
    return kept
}


//copyMsgToSync, 複製端(fsCopyFolderCore、detachHardLink)之連結拒收訊息改以本函數之參數名稱呼, 其他錯誤依fsErrMsg
function copyMsgToSync(err) {
    if (err === MSG_COPY_SRC_LINK) {
        return MSG_SYNC_SRC_LINK
    }
    if (err === MSG_COPY_TAR_LINK) {
        return MSG_SYNC_TAR_LINK
    }
    if (err === MSG_COPY_OVERLAP) {
        return MSG_SYNC_OVERLAP
    }
    return fsErrMsg(err)
}


//core, 差異同步; 任何失敗由fsSyncFolderCore統一轉字串reject
async function core(fdSrc, fdTar, { path, fs, crypto, type }) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fdSrc, 'fdSrc') || chkFsPath(fdTar, 'fdTar')
    if (msgPath) {
        return Promise.reject(msgPath)
    }

    //check, 注入之fs、path、crypto缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷、複製與刪除, 以說明字串reject(不帶輸入值)
    let msgDeps = chkFsDeps({ fs, path, crypto }, {
        fs: ['statSync', 'lstatSync', 'mkdirSync', 'readdirSync', 'createReadStream', 'createWriteStream', 'unlinkSync', 'rmSync', 'realpathSync'], //多步驟破壞性Core: 刪除目標多出之項目先於複製, 方法須於第一個破壞性動作前齊備
        path: ['resolve', 'dirname', 'join', 'basename', 'relative', 'isAbsolute', 'sep:string'],
        crypto: ['createHash'],
    })
    if (msgDeps) {
        return Promise.reject(msgDeps)
    }

    //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 先於任何複製與刪除, 且置於「目標不存在而整份複製」分支之前(該分支不經雜湊, 同一無效type不得有時拒絕有時成功); 允許集合為注入之crypto.getHashes()
    let msgType = chkHashType(type, { crypto })
    if (msgType) {
        return Promise.reject(msgType)
    }
    if (type === undefined || type === null) {
        type = 'md5'
    }

    //check
    if (!fsIsFolderCore(fdSrc, { fs })) {
        return Promise.reject('invalid fdSrc: must be an existing folder')
    }

    //check, 來源與目標相同或互相包含(以實際路徑判定)即拒收(R-FS-OVERLAP-01), 先於任何刪除與寫入
    if (isOverlap(fdSrc, fdTar, { fs, path })) {
        return Promise.reject(MSG_SYNC_OVERLAP)
    }

    //b
    let b = false

    //check
    if (!fsIsFolderCore(fdTar, { fs })) {
        //整份複製, 連結與硬連結之核對由fsCopyFolderCore於任何寫入前為之(R-FS-SYNC-LINK-01、R-FS-COPY-LINK-01、R-FS-HARDLINK-01), 拒收訊息改以本函數之參數名稱呼
        let rc = await fsCopyFolderCore(fdSrc, fdTar, { path, fs, useSync: false })
        if (resultFailed(rc)) {
            //原丟棄結果物件而恆回true(目標為既有檔案、上層為檔案等複製失敗時偽成功)
            return Promise.reject(copyMsgToSync(rc.error))
        }
        b = true
        return b
    }

    //dlm, ndlm
    let dlm = path.sep
    let ndlm = path.sep.length

    //cv
    let cv = (v, fpRep) => {
        let ftype = v.isFolder ? 'folder' : 'file'
        let rpath = v.path.replace(fpRep, '')
        if (strleft(rpath, ndlm) === dlm) {
            rpath = strdelleft(rpath, ndlm)
        }
        //僅分隔字元為反斜線(Windows)時換成'/'; 其他平台之反斜線為合法之檔名字元, 照原樣比對與操作(R-FS-SYNC-PATH-01)
        if (dlm === '\\') {
            rpath = rpath.replaceAll('\\', '/')
        }
        let vv = {
            id: `${ftype}|${rpath}`, //可能檔名與資料夾名相同, 故須給予ftype做區分
            isFolder: v.isFolder,
            name: v.name,
            rpath,
            hash: v.hash,
        }
        return vv
    }

    //cvs
    let cvs = (vs, fpRep) => {
        vs = map(vs, (v) => {
            return cv(v, fpRep)
        })
        return vs
    }

    //vfpsSrc, 列舉來源全部層級(不給opt.levelLimit即窮舉全部, R-LEVEL-LIMIT-02)後先核對各項目不是連結(R-FS-SYNC-LINK-01), 於雜湊、刪除與寫入之前拒收, 與整份複製一致: 目錄連結不被進入而呈現為空資料夾, 目標同名資料夾內之檔案會被視為多出而刪除; 核對之清單即據以刪寫之清單
    //來源於前置檢查後、列舉前被移除或替換者, fsTreeFolderCore拋出而不回傳空陣列(排程第982項; 原以空陣列續行而刪除目標內全部項目), 改以本函數之參數名reject, 不做任何刪除與寫入
    //子資料夾之取狀態失敗而非不存在(EPERM等)者亦拋出(strictSub, 外審sol #01; 原當成空資料夾而刪除目標內之對應項目), 以固定詞彙加錯誤碼reject, 不做任何刪除與寫入
    let vfpsSrc = null
    try {
        vfpsSrc = fsTreeFolderCore(fdSrc, { path, fs, strictSub: true })
    }
    catch (err) {
        if (fsErrMsg(err) === MSG_FD) {
            return Promise.reject('invalid fdSrc: must be an existing folder')
        }
        throw err
    }
    if (vfpsSrc.some((v) => kindByLstat(v.path, { fs }) === 'link')) { //含lstat為資料夾而實際位於他處者(R-FS-REALDIR-01, 於_fsLink之kindOf)
        return Promise.reject(MSG_SYNC_SRC_LINK)
    }
    vfpsSrc = await pmSeries(vfpsSrc, async(v) => {
        v.hash = v.isFolder ? '' : await fsGetFileBasicHashCore(v.path, { fs, crypto, type })
        return v
    })
    let fpsSrc = map(vfpsSrc, (v) => v.path) //供刪除前之同一檔保護
    vfpsSrc = cvs(vfpsSrc, path.resolve(fdSrc))
    // console.log('vfpsSrc', vfpsSrc)

    //vfpsTar
    //目標於前置檢查後、列舉前被移除或替換者同上reject(以本函數之參數名), 不做任何刪除與寫入(排程第982項; 原以空陣列續行而整份寫入)
    let vfpsTar = null
    try {
        vfpsTar = await fsTreeFolderWithHashCore(fdTar, { path, fs, crypto, type, forFile: true, forFolder: false, strictSub: true })
    }
    catch (err) {
        if (fsErrMsg(err) === MSG_FD) {
            return Promise.reject('invalid fdTar: must be an existing folder')
        }
        throw err
    }
    vfpsTar = cvs(vfpsTar, path.resolve(fdTar))
    // console.log('vfpsTar', vfpsTar)

    //ltdtDiffByKey
    let r = ltdtDiffByKey(vfpsTar, vfpsSrc, 'id', { withInfor: false })
    // console.log('ltdtDiffByKey', r)
    //   del: [ {...} ],
    //   add: [ {...} ],
    //   same: [ {...} ],
    //   diff: [ {...} ],

    //vsDel, vsCopy, 將刪除(目標多出之資料夾與檔案)與寫入(新增、變更之檔案)之項目, 附上目標路徑
    let addFpTar = (vs) => map(vs, (v) => {
        return { ...v, fpTar: path.resolve(fdTar, v.rpath) }
    })
    let vsDel = addFpTar(r.del)
    let vsCopy = addFpTar([...r.add, ...r.diff].filter((v) => !v.isFolder))

    //落點核對(R-FS-SYNC-PATH-01), 目標路徑須嚴格位於fdTar內, 任一不合即reject固定訊息(不帶路徑), 全部核對先於任何刪除與寫入; 其後以核對過之同一路徑操作
    let fdTarAbs = path.resolve(fdTar)
    let fpTars = map([...vsDel, ...vsCopy], (v) => v.fpTar)
    if (fpTars.some((fp) => !isPathInside(fdTarAbs, fp, { path }))) {
        return Promise.reject('invalid sync target: must be strictly inside fdTar')
    }

    //連結核對(R-FS-SYNC-LINK-01), 目標資料夾內之連結使刪除與寫入落到目標資料夾外, 全部核對先於任何刪除與寫入
    if (crossesLink(fdTarAbs, fpTars, { path, fs })) {
        return Promise.reject(MSG_SYNC_TAR_LINK)
    }

    //同一檔保護(R-FS-SAMEFILE-01), 列為多出而與來源為同一檔之項目及含有它們之資料夾不刪除(視為已同步), 全部判定先於任何刪除
    if (size(vsDel) > 0) {
        let kept = keptOfSource(fdSrc, fpsSrc, map(vsDel, (v) => v.fpTar), fdTarAbs, { path, fs })
        vsDel = vsDel.filter((v) => !kept.has(v.fpTar))
    }

    //先針對fdTar內刪除已消失之資料夾
    await pmSeries(vsDel, async(v) => {
        if (v.isFolder) {
            let fpTar = v.fpTar
            // console.log('del folder', fpTar)
            let rd = fsDeleteFolderCore(fpTar, { fs, path }) //path.join供其rmTree走訪(R-FS-REALDIR-01)
            if (resultFailed(rd)) {
                //原丟棄結果物件, 刪除失敗(被占用、無權限等)仍回true而目標殘留多出之資料夾
                return Promise.reject(fsErrMsg(rd.error))
            }
        }
    })

    //再針對fdTar內刪除已消失之檔案, 已於前階段隨資料夾刪除者fsDeleteFileCore回success(目標不存在仍算刪除成功), 不致誤報
    await pmSeries(vsDel, async(v) => {
        if (!v.isFolder) {
            let fpTar = v.fpTar
            // console.log('del file', fpTar)
            let rd = fsDeleteFileCore(fpTar, { fs })
            if (resultFailed(rd)) {
                //原丟棄結果物件, 刪除失敗(被占用、無權限等)仍回true而目標殘留多出之檔案
                return Promise.reject(fsErrMsg(rd.error))
            }
        }
    })

    //再針對fdSrc內新增或變更的檔案進行複製過去fdTar
    let nSame = 0 //目標即來源本身而不寫之檔數
    await pmSeries(vsCopy, async(v) => {
        let fpSrc = path.resolve(fdSrc, v.rpath)
        let fpTar = v.fpTar
        // console.log('copy file', fpSrc, fpTar)
        //目標即來源本身者不寫(R-FS-SAMEFILE-01), 硬連結之目標檔先移除再寫(R-FS-HARDLINK-01)
        let bSame = false
        try {
            bSame = detachHardLink(fpSrc, fpTar, { fs })
        }
        catch (err) {
            return Promise.reject(copyMsgToSync(toResultError(err)))
        }
        if (bSame) {
            nSame++
            return
        }
        let rc = await fsCopyFileCore(fpSrc, fpTar, { path, fs, useSync: false })
        if (resultFailed(rc)) {
            //原丟棄結果物件, 複製失敗仍回true
            return Promise.reject(fsErrMsg(rc.error))
        }
    })

    //b, 有任一刪除, 新增或變更, 代表有進行同步; 目標即來源本身而不寫之檔視為已同步, 不計入(R-FS-SAMEFILE-01)
    b = size(vsDel) > 0 || size(r.add) + size(r.diff) > nSame

    return b
}


export default fsSyncFolderCore
