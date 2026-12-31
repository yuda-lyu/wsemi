import each from 'lodash-es/each.js'
import optVal from './_optVal.mjs'
import pickOpt from './_pickOpt.mjs'
import parseNumOpt from './_numOpt.mjs'
import { statOrNull, isMissing, isRedirectDir, isListedLink } from './_fsLink.mjs'
import { entryOf, wantErr, GONE_KEY, SKIP_KEY, chkGone } from './_fsSafe.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import chkFsLevelOpt from './_chkFsLevelOpt.mjs'
import { fsErrCode, fsErrSan } from './_fsErrMsg.mjs'
import readExcludeNames from './_fsExcludeNames.mjs'
import { realUpDiff } from './_fsUpSeg.mjs'


//MSG_FD, 根資料夾不是資料夾(入口檢查與列舉前之第二道檢查同訊息, 不帶輸入值)
let MSG_FD = 'invalid fd: must be an existing folder'


//opt.levelLimit: 列舉層數(iseint, use: 'count', min: 1, 上限4294967295)有效才限定層數, 未給或非預期(含null、0、負數、小數、Infinity)改用預設null(不限層數, 窮舉全部)
let RULE_LEVEL_LIMIT = { fn: 'fsTreeFolderCore', name: 'opt.levelLimit', kind: 'eint', chk: { use: 'count', min: 1 }, defDesc: 'null (no limit)' }


//CODES_NOT_DIR, 列舉所得之項目之statSync(跟進連結)得此類錯誤碼者即非資料夾: 已消失或懸空(ENOENT、ENOTDIR)、互相指向之連結(ELOOP); 其餘為取不到狀態
let CODES_NOT_DIR = ['ENOENT', 'ENOTDIR', 'ELOOP']


//linkKindOf, 列舉項目之連結種類(opt.useLinkKind): 'none'非連結、'folder'目錄連結(本函數列出而不走入)、'file'檔案連結、'dangling'懸空連結(指向之目標不存在)
//  判定以lstatSync為準(符號連結、junction); lstat判為資料夾者另以isRedirectDir核對(指向磁碟區GUID路徑之掛載點型junction, lstat回報為資料夾), 實際路徑取不到而判不出者再以上層列舉之Dirent核對;
//  lstatSync取不到者(掛載點型junction之目標刪除後, Windows之lstat拋ENOENT)以上層列舉之Dirent核對, 列舉中不是連結(含項目於列舉後消失)者為'none'
//  stat為statSync(跟進連結)之結果, 取不到者null且statCode為其錯誤碼: ENOENT、ENOTDIR、ELOOP為懸空; 其他錯誤(如EPERM)判不出目標是否存在, 同列舉之分類(isFolder為false)歸'file', useUnknown為true(opt.useLinkKindUnknown)者歸'unknown'
function linkKindOf(fd, item, fp, stat, statCode, { fs, useUnknown }) {
    let listed = () => {
        try {
            return isListedLink(fd, item, { fs })
        }
        catch (err) {
            return false
        }
    }
    let s = null
    try {
        s = fs.lstatSync(fp)
    }
    catch (err) {}
    let isLink = false
    if (s === null) {
        isLink = listed()
    }
    else if (s.isSymbolicLink()) {
        isLink = true
    }
    else if (s.isDirectory()) {
        let st = { failed: false }
        isLink = isRedirectDir(fp, { fs }, st) && (!st.failed || listed())
    }
    if (!isLink) {
        return 'none'
    }
    if (stat) {
        return stat.isDirectory() ? 'folder' : 'file'
    }
    if (CODES_NOT_DIR.includes(statCode)) {
        return 'dangling'
    }
    return useUnknown ? 'unknown' : 'file'
}


/**
 * 後端nodejs列舉指定資料夾下的全部檔案或資料夾
 *
 * 非Windows之系統上，fd於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準，回傳之path為其實際位置下之路徑
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTreeFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串，須為實體資料夾：fd本身為連結(符號連結、junction、掛載點型目錄連結)者不跟進，同步拋出Error(訊息為'invalid fd: must be an existing folder')；要列舉連結所指之資料夾者，先以fsRealPathCore取其真實路徑再傳入，回傳各項之path以該真實路徑起算
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs、path，須由呼叫端注入；本參數原為levelLimit(列舉層數，預設1)，現改為設定物件，遷移期給了而非物件者(含舊寫法之數字如1、4294967295，以及陣列、函數、包裝物件、已撤銷之Proxy)同步拋出Error(訊息為'invalid opt: must be an object'，不帶輸入值；fd無效者先報fd)，undefined、null視為未給，第3個引數有給(非undefined，如舊3參數形之opt)亦同步拋出Error(訊息為'invalid arguments: must be fd and opt only')；其餘非一般物件(類別實例等)、相依非自有屬性或讀取拋錯(getter、Proxy之陷阱)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、readdirSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing …'，不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve、basename；缺漏同opt.fs，同步拋出Error(訊息為'invalid opt.path: must be an object providing resolve, basename')
 * @param {Integer} [opt.levelLimit=null] 輸入列舉層數限制正整數，設定1為列舉資料夾下第一層的檔案或資料夾，須為有效整數且介於1至4294967295(iseint之use:'count'，可為字串型數字)才限定層數；未給或非預期之輸入(含null、0、負數、小數、超過4294967295、Infinity、'0x10'、包裝物件，以及讀取拋錯之存取器或Proxy陷阱)視為未給而改用預設，即不限層數而窮舉全部層級，預設null
 * @param {Array} [opt.excludeNames=null] 輸入排除之資料夾名稱字串陣列：名稱(與readdirSync所列完全相同，區分大小寫)相符之資料夾(含指向資料夾之連結)不列入亦不走入；同名之檔案照列。決定列舉範圍，給了而非非空字串之陣列(或讀取拋錯、給此鍵而opt非一般物件)同步拋出Error('invalid opt.excludeNames: must be an array of non-empty strings'、'invalid opt: must be a readable object')，空陣列為不排除，預設null
 * @param {Boolean} [opt.useLinkKind=false] 輸入是否於每個列舉項目附加連結種類欄位linkKind布林值，只有原始true生效，未給以外之非布林值視為未給(opt.debug為true時警告)，預設false(回傳與不給時逐值相同，項目不含linkKind鍵)；linkKind之值：'none'為非連結(一般檔案與實體資料夾)，'folder'為指向資料夾之目錄連結(Windows之junction、指向磁碟區GUID路徑之掛載點型junction、符號連結；列出而不走入)，'file'為指向非資料夾之檔案連結，'dangling'為指向之目標不存在之懸空連結(含目標已刪除之掛載點型junction)；目標是否存在判不出者(如無權限)歸'file'(同其isFolder為false；opt.useLinkKindUnknown為true者改歸'unknown')；開啟時每個項目另取一次lstatSync，取不到者另讀上層列舉判定
 * @param {Boolean} [opt.useLinkKindUnknown=false] 輸入opt.useLinkKind為true時，「是連結但目標是否存在判不出」(statSync之錯誤碼不是ENOENT、ENOTDIR、ELOOP，如無權限之EPERM)之項目其linkKind是否改報'unknown'布林值，只有原始true生效，未給以外之非布林值視為未給(opt.debug為true時警告)，預設false(歸'file')；useLinkKind未開啟時本參數不作用
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit、opt.useLinkKind或opt.useLinkKindUnknown為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Array} 回傳列舉檔案或資料夾陣列，若fd不是資料夾則同步拋出Error(訊息為'invalid fd: must be an existing folder'，不帶輸入值；不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR')；根資料夾(fd)於入口檢查之後、列舉之前被移除或替換時同樣同步拋出該Error，不回傳空陣列；列舉途中消失之項目：種類尚未得知者不列，已得知為子資料夾而其後消失或不再是資料夾者仍列出該子資料夾而不列其內容，皆不拋錯；有此情形者於回傳前核對清單仍完整：略去之項目其後又出現(如他程式移開後放回，含判定種類之途中)者，同步拋出訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，fd本身已不存在或已不是資料夾者拋出上述fd不是資料夾之Error(code為'ENOENT'或'ENOTDIR')，不回傳不完整之清單；名稱無法以字串還原之項目(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者；Node以U+FFFD代替，以該字串取不到狀態)不是消失而照列，種類依上層之列舉，其為須進入之子資料夾者讀不到內容，每次皆同步拋出訊息為'operation failed (code ENOENT)'之Error；讀不到根資料夾或須進入之子資料夾(因opt.levelLimit、opt.excludeNames而不進入者不計)之狀態、實際位置或內容(如無權限、同時開啟之檔案過多)者同步拋出Error，其訊息為固定詞彙加錯誤碼'operation failed (code EPERM)'(原生錯誤之訊息帶出路徑，不回傳原文；保留其code)，不當成不存在，亦不回傳不完整之清單；逐項取狀態失敗而由上層之列舉仍判不出是否為資料夾者亦同；路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；連結之列法：目錄連結(含junction、掛載點型junction與指向資料夾之符號連結)列為資料夾(isFolder為true)但不走入其內容，指向檔案之連結與懸空連結(指向之目標不存在)列為檔案(isFolder為false)，目標已刪除之掛載點型junction亦同列為檔案；欲區分連結與否者用opt.useLinkKind；讀不到之子項目為fd本身以外者，該Error另有鍵rel為其相對於fd之路徑(各名稱以'/'相接，如'a/b')，可據以指出是哪一個子資料夾
 * @example
 * //need test in nodejs
 *
 * //see fsTreeFolder
 *
 */
function fsTreeFolderCore(fd, opt = {}) {
    let level = 1

    //check, 第2參數之遷移期檢查(R-LEVEL-LIMIT-02): 給了而非物件(舊寫法之levelLimit數字等)即同步拋出Error, fd無效者先報fd, 先於讀取opt之鍵
    let msgOpt = chkFsLevelOpt(fd, opt, arguments[2])
    if (msgOpt) {
        throw new Error(msgOpt)
    }

    //path, fs, 讀取拋錯(存取器、陷阱拋錯)視為未給(K3; 第663項), 缺漏者由下方相依檢查fail-closed(固定訊息, 不轉出呼叫端所拋之文字)
    let { path, fs, [GONE_KEY]: onGone, [SKIP_KEY]: funSkip } = fsDepsOpt(opt, ['path', 'fs', GONE_KEY, SKIP_KEY])

    //fpsGone, 本次列舉所略去之項目; 內部呼叫端未附回調者於回傳前核對(chkGone)
    let fpsGone = []
    let gone = onGone || ((fp) => {
        fpsGone.push(fp)
    })

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFd = chkFsPath(fd, 'fd')
    if (msgFd) {
        throw new Error(msgFd)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', 'readdirSync'], path: ['resolve', 'basename'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //excludeNames, 依資料夾名稱剪枝(排程第895項B9), 給了而無效即拋錯
    let ex = readExcludeNames(opt)
    if (ex.err !== null) {
        throw new Error(ex.err)
    }
    let excluded = ex.names

    //relErr, 讀不到子項目之錯誤err附上其相對於fd之路徑rel(名稱以'/'相接, 不分平台), 供呼叫端指出是哪一個; 根資料夾本身(rel為'')不附; 注入之fs所拋而不可附加者照原樣
    let relErr = (err, rel) => {
        if (rel !== '' && err instanceof Error && Object.isExtensible(err)) {
            err.rel = rel
        }
        return err
    }

    //canEnter, 進入資料夾fdNow之前以一次取狀態判定(R-FS-STATE-01): 實體資料夾為true; 讀不到狀態者拋出該錯誤(固定詞彙加錯誤碼), 不當成空資料夾; 其餘(不存在、檔案、連結、特殊項目)為根資料夾者拋固定訊息之狀態不合, 為子資料夾者false而略過其內容, 其中非連結者(取狀態時為資料夾, 已消失或換成他種)記為略去(連結本不走入, 由呼叫端之連結核對拒收)
    let canEnter = (fdNow, isRoot, rel) => {
        let e = entryOf(fdNow, { fs })
        if (e.kind === 'dir') {
            return true
        }
        if (isRoot || e.kind === 'unknown') {
            throw relErr(fsErrSan(wantErr(e, 'folder', MSG_FD)), rel)
        }
        if (e.kind !== 'link') {
            gone(fdNow)
        }
        return false
    }

    //fd, posix之連結後接'..'者先展開為實際位置(R-FS-OVERLAP-01規則6): 列舉依作業系統之次序, 組各項目之路徑(path.resolve)則先依字面消去, 不展開則回傳之path指到另一資料夾; 其餘寫法不變
    fd = realUpDiff(fd, { fs, path })

    //check
    canEnter(fd, true, '')

    //levelLimit, opt.levelLimit以iseint判定(帳本G17、R-OPT-VAL-01、R-LEVEL-LIMIT-02): 須為有效整數且為個數並大於等於1, 有效則取Number(v)而限定層數, 未給或非預期(含null、0、負數、小數、Infinity、'0x10'、包裝物件)視為未給、改用預設null(不限層數, 窮舉全部; K3)
    //debug警告: 來源為內部呼叫端轉交之opt.optDbg(對外函數之opt), 未轉交者為本函數之opt; 只在非預期時讀一次debug(V11)
    //optDbg、levelLimit讀取拋錯(存取器、陷阱拋錯)視為未給(K3; 第663項)
    let optLv = pickOpt(opt, ['optDbg', 'levelLimit', 'useLinkKind', 'useLinkKindUnknown'], [])
    let optDbg = optLv.optDbg
    //useLinkKind、useLinkKindUnknown, 只有原始true生效; 未給以外之非布林值視為未給(debug時警告)
    let useLinkKind = optLv.useLinkKind === true
    let useLinkKindUnknown = optLv.useLinkKindUnknown === true
    let badBol = ['useLinkKind', 'useLinkKindUnknown'].filter((k) => optLv[k] !== undefined && optLv[k] !== null && typeof optLv[k] !== 'boolean')
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次debug來源之opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let levelLimit = col.take(optLv.levelLimit, null, RULE_LEVEL_LIMIT)
    let dbg = col.flush(optDbg !== undefined ? optDbg : opt, badBol.length > 0)
    if (dbg.debug) {
        for (let k of badBol) {
            parseNumOpt.warnOnce(`fsTreeFolderCore|invalid|opt.${k}`, `[wsemi fsTreeFolderCore] invalid opt.${k}: must be a boolean, using default false`, { fn: 'fsTreeFolderCore', reason: 'invalid', key: `opt.${k}` }, dbg.funLog)
        }
    }

    //statAfter, 取項目fp之狀態或讀取其內容失敗(err)後緊接重取lstatSync: err為不存在或上層不是資料夾者, 回傳其狀態, 仍不存在者null; 其餘(err為他種錯誤, 或重取時出錯而判不出)回傳undefined
    let statAfter = (err, fp) => {
        try {
            return isMissing(err) ? statOrNull(fp, { fs }) : undefined
        }
        catch (e) {
            return undefined
        }
    }

    //entReader, 資料夾fdNow內各項目之Dirent(名稱item)之讀取函數: 每一資料夾至多讀一次; 列舉失敗、未提供Dirent或無該項者為undefined
    let entReader = (fdNow) => {
        let ents = null
        return (item) => {
            if (ents === null) {
                ents = new Map()
                try {
                    each(fs.readdirSync(fdNow, { withFileTypes: true }), (ent) => {
                        ents.set(ent.name, ent)
                    })
                }
                catch (err) {}
            }
            return ents.get(item)
        }
    }

    //isDirOf, 項目(名稱item、路徑fp)取不到statSync之狀態時是否為資料夾: 依lstatSync(已不存在者為否), 亦取不到者依上層之列舉(entOf), 仍判不出者拋出lstatSync之錯誤
    let isDirOf = (item, fp, entOf, rel) => {
        try {
            let s = statOrNull(fp, { fs })
            return s !== null && s.isDirectory()
        }
        catch (err) {
            let ent = entOf(item)
            if (ent === undefined || typeof ent.isDirectory !== 'function') {
                throw relErr(fsErrSan(err), rel)
            }
            return ent.isDirectory()
        }
    }

    //entIs, 項目(名稱item)於上層之列舉(entOf)是否為某種類, name為Dirent之判定方法('isSymbolicLink'、'isDirectory'); 無該項或未提供該方法者為否
    let entIs = (item, entOf, name) => {
        let ent = entOf(item)
        return ent !== undefined && typeof ent[name] === 'function' && ent[name]()
    }

    //rs, 全部層共用之結果陣列: 各層依走訪次序直接加入(不逐層複製, 耗時隨項目數線性)
    let rs = []

    //tree, 列舉資料夾fd之內容加入rs; relFd為fd相對於根資料夾之路徑(根為'')
    function tree(fd, isRoot, relFd) {

        //check, 根資料夾於入口檢查後、列舉前被移除或替換(競態)者同步拋出Error(同入口檢查), 不回傳空陣列偽裝成空資料夾; 子資料夾於列舉途中消失或換成他種者略過其內容(不加入)
        if (!canEnter(fd, isRoot, relFd)) {
            return
        }

        //readdirSync, 原生錯誤(EPERM等)之訊息帶出路徑, 改拋固定詞彙加錯誤碼之Error(R-FS-ERRMSG-01); 子資料夾於進入後、讀取前消失者同上略過
        let items = null
        try {
            items = fs.readdirSync(fd)
        }
        catch (err) {
            if (!isRoot && statAfter(err, fd) === null) {
                gone(fd)
                return
            }
            throw relErr(fsErrSan(err), relFd)
        }

        //entOf
        let entOf = entReader(fd)

        //each
        each(items, function(item) {

            //funSkip, 內部呼叫端指定略過之第1層項目(SKIP_KEY)
            if (isRoot && funSkip && funSkip(item)) {
                return
            }

            //fp
            let fp = path.resolve(fd, item)

            //rel, 相對於根資料夾之路徑
            let rel = isRoot ? item : `${relFd}/${item}`

            //stat
            let stat = null
            let statCode = null
            let isDir = false
            let sAfter //statAfter之結果, 未核對時為undefined
            let isNoName = false //名稱無法以字串還原者(取不到狀態而上層之列舉仍有該名, 不是消失; R-FS-LIST-01規則11)
            try {
                stat = fs.statSync(fp)
            }
            catch (err) {
                statCode = fsErrCode(err)
                isDir = !CODES_NOT_DIR.includes(statCode) && isDirOf(item, fp, entOf, rel)
                sAfter = statAfter(err, fp)
                if (sAfter === null && entOf(item) !== undefined && !entIs(item, entOf, 'isSymbolicLink')) {
                    sAfter = statAfter(err, fp) //上層仍列有該名: 再取一次, 取得者為其間又出現
                    isNoName = sAfter === null
                    isDir = entIs(item, entOf, 'isDirectory')
                }
                if (sAfter) {
                    isDir = sAfter.isDirectory() //消失後又出現者依其狀態
                }
            }
            if (stat) {
                isDir = stat.isDirectory()
            }

            //excludeNames, 名稱相符之資料夾(含指向資料夾之連結)不列入亦不走入
            if (isDir && excluded !== null && excluded.has(item)) {
                return
            }

            //check, 於上層列舉之後消失者記為略去, 含其間又出現者; 懸空之符號連結(lstatSync取得其狀態)與名稱無法以字串還原者不是消失, 照列(後者為資料夾而將進入者由canEnter記為略去, 其內容讀不到)
            if ((sAfter === null && !isNoName) || (sAfter && !sAfter.isSymbolicLink())) {
                gone(fp)
                if (sAfter === null && !entIs(item, entOf, 'isSymbolicLink')) {
                    return //已消失者種類不明(可能原為資料夾), 不列出; 目標已刪除之掛載點型junction於Windows之lstatSync亦為不存在, 照列
                }
            }

            //proc
            if (isDir) {

                //push
                rs.push({
                    isFolder: true,
                    level,
                    path: fp,
                    name: path.basename(fp),
                    ...(useLinkKind ? { linkKind: linkKindOf(fd, item, fp, stat, statCode, { fs, useUnknown: useLinkKindUnknown }) } : {}),
                })

                //tree
                level += 1
                if (levelLimit === null || level <= levelLimit) {
                    tree(fp, false, rel)
                }

                level -= 1

            }
            else {

                //push
                rs.push({
                    isFolder: false,
                    level,
                    path: fp,
                    name: path.basename(fp),
                    ...(useLinkKind ? { linkKind: linkKindOf(fd, item, fp, stat, statCode, { fs, useUnknown: useLinkKindUnknown }) } : {}),
                })

            }

        })
    }

    tree(fd, true, '')

    //check, 有略去者核對清單仍完整(R-FS-LIST-01規則7)
    chkGone(fd, fpsGone, { fs, path })

    return rs
}


export default fsTreeFolderCore
