import get from 'lodash-es/get.js'
import chkFsDeps from './_chkFsDeps.mjs'
import { dirnameWin32 } from './_fsParentDir.mjs'


//複製、同步與合併之連結、同一檔、硬連結判定, 內部共用不對外(R-FS-SYNC-LINK-01、R-FS-COPY-LINK-01、R-FS-SAMEFILE-01、R-FS-HARDLINK-01); 資料夾內之項目一律以注入之lstatSync(不跟進連結)判定, 單一檔之寫入目標以statSync(跟進連結)判定
//  同一檔判定(sameOfStats、sameFileOf)亦為對外fsIsSameFile(Core)與isPathInside之opt.real之單一實作(排程第917項)


//固定訊息(不帶路徑): 同步與複製各以自己之參數名稱呼
let MSG_SYNC_TAR_LINK = 'invalid sync target: must not be or cross a link inside fdTar'
let MSG_SYNC_SRC_LINK = 'invalid fdSrc: must not contain a link'
let MSG_COPY_TAR_LINK = 'invalid copy target: must not be or cross a link inside fpTar'
let MSG_COPY_SRC_LINK = 'invalid fpSrc: must not contain a link'
//覆寫硬連結目標之際來源已非檔案(同fsCopyFileCore之訊息)
let MSG_COPY_SRC_FILE = 'invalid fpSrc: must be an existing file'


//isMissing, 錯誤代表路徑不存在(ENOENT)或上層不是資料夾(ENOTDIR); 讀取code拋錯者(已撤銷之Proxy等拋出值)為false, 不拋錯
function isMissing(err) {
    let code = null
    try {
        code = get(err, 'code')
    }
    catch (e) {
        return false
    }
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


//realFn, 注入之fs之實際路徑函數: realpathSync.native優先(Windows之掛載點型目錄連結只有native解得出), 無native者realpathSync, 皆無者null
function realFn(fs) {
    let f = get(fs, 'realpathSync')
    if (typeof f !== 'function') {
        return null
    }
    let fn = get(f, 'native')
    return typeof fn === 'function' ? fn : f
}


//trimTailSep, 去除尾端之分隔字元('/'與反斜線): 上層之兩種取法於根之尾端分隔字元不一(dirname回'\\srv\share\'、realpathSync.native對分享根回'\\srv\share'), 比較前兩側皆去除
function trimTailSep(s) {
    let i = s.length
    while (i > 0 && (s[i - 1] === '/' || s[i - 1] === '\\')) {
        i--
    }
    return s.slice(0, i)
}


//nameKey, Windows目錄項名稱之比較鍵: 只轉大寫(不分大小寫, 同fsSplitEntry); 尾端點與空白照字面保留: Node之fs照字面處理('t'與't.'為兩個目錄項), 去除即把指向同層't.'之連結't'判為同名而漏判
function nameKey(s) {
    return s.toUpperCase()
}


//baseWin32, Windows路徑去尾端分隔字元後之最末段
function baseWin32(s) {
    let t = trimTailSep(s)
    let j = t.length
    while (j > 0 && t[j - 1] !== '/' && t[j - 1] !== '\\') {
        j--
    }
    return t.slice(j)
}


//isListedLink, 目錄項於其上層之列舉中是否為連結(Dirent之isSymbolicLink: libuv對全部重解析點皆是, 含lstat回報為資料夾之掛載點型目錄連結); 名稱以nameKey比對, 列舉中找不到(如以8.3短名指定)者為false; fs未提供readdirSync者不核對回false; 列舉拋錯照拋(由呼叫端視為無法證明位於原處)
function isListedLink(fd, name, { fs }) {
    let rd = get(fs, 'readdirSync')
    if (typeof rd !== 'function') {
        return false
    }
    let k = nameKey(name)
    for (let ent of rd.call(fs, fd, { withFileTypes: true })) {
        if (ent && typeof ent.name === 'string' && nameKey(ent.name) === k) {
            return typeof ent.isSymbolicLink === 'function' && ent.isSymbolicLink() === true
        }
    }
    return false
}


//isRedirectDir, lstat判為資料夾之項目是否實際位於他處(第二道, R-FS-REALDIR-01): 其實際位置之上層不等於其上層之實際位置者為true, 上層相同而實際路徑之最末段與名稱不同者另以上層之列舉核對(其Dirent為連結者為true)
//  Windows之掛載點型目錄連結(junction指向磁碟區GUID路徑者)lstat回報為資料夾而非連結, 只有realpathSync.native解出其指向; 指向同一上層資料夾內他項者實際上層相同, 只有最末段不同(規則3)
//  只於實際路徑為Windows形式(磁碟代號或UNC起首)時核對, 以Windows之dirname語意比較(兩側去尾端分隔字元): 此類連結只在Windows出現; posix之實際路徑(以'/'起首, 含於Windows上以posix語意注入之fs)不核對, lstat為資料夾者即實體資料夾
//  最末段之比較: 只不分大小寫(尾端點與空白照字面); 相同者(一般資料夾, 含大小寫不同之寫法)不列舉, 不同者(同層他項之連結, 或以8.3短名指定者)才列舉上層一次
//  名稱(去尾端分隔字元後之最末段)為空、'.'、'..'(根或無法定位之目錄項)者不核對回false; fs未提供realpathSync者無從核對回false(未提供readdirSync者不做列舉之核對); 實際路徑取不到或列舉拋錯者無法證明位於原處, 回true
let reWinReal = /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/
function isRedirectDir(fp, { fs }) {
    let rp = realFn(fs)
    if (rp === null) {
        return false
    }
    let i = fp.length
    while (i > 0 && (fp[i - 1] === '/' || fp[i - 1] === '\\')) {
        i--
    }
    let j = i
    while (j > 0 && fp[j - 1] !== '/' && fp[j - 1] !== '\\') {
        j--
    }
    let name = fp.slice(j, i)
    if (j === 0) {
        name = name.replace(/^[A-Za-z]:/, '') //'C:'、'C:x': 磁碟代號不屬名稱
    }
    if (name === '' || name === '.' || name === '..') {
        return false
    }
    try {
        let real = rp(fp)
        if (typeof real !== 'string' || !reWinReal.test(real)) {
            return false
        }
        let fdParent = dirnameWin32(fp)
        let realParent = rp(fdParent)
        if (typeof realParent !== 'string' || trimTailSep(dirnameWin32(real)) !== trimTailSep(realParent)) {
            return true
        }
        if (nameKey(baseWin32(real)) === nameKey(name)) {
            return false
        }
        return isListedLink(fdParent, name, { fs })
    }
    catch (err) {
        return true
    }
}


//lstatOrFalse, 判定函數(fsIsFileCore、fsIsFolderCore)之lstatSync: 任何錯誤(不存在、上層不是資料夾、無權限等)皆回false, 不拋錯
//  排程第917項(ds916回饋#10): 原於lstatSync拋出不存在以外之錯誤而statSync可取得時照拋lstatSync之錯誤(Node原生錯誤之訊息帶路徑); 判定函數不得以帶路徑之錯誤拋出, 項目本身之種類判不出者依「只認項目本身」之語意為否
function lstatOrFalse(fp, { fs }) {
    try {
        return fs.lstatSync(fp)
    }
    catch (err) {
        return false
    }
}


//statOrFalse, 判定函數於opt.followLink為true時之statSync(跟進連結): 任何錯誤(不存在、懸空連結、無權限等)皆回false, 不拋錯(排程第917項B-1)
function statOrFalse(fp, { fs }) {
    try {
        return fs.statSync(fp)
    }
    catch (err) {
        return false
    }
}


//kindOf, 狀態之種類: 'link'(符號連結、Windows之junction, 及lstat為資料夾而實際位於他處者)、'dir'、'other', 無狀態(不存在)為'none'
function kindOf(s, fp, { fs }) {
    if (s === null) {
        return 'none'
    }
    if (s.isSymbolicLink()) {
        return 'link'
    }
    if (s.isDirectory()) {
        return isRedirectDir(fp, { fs }) ? 'link' : 'dir'
    }
    return 'other'
}


//kindByLstat, 路徑之種類(不跟進連結), 錯誤處置同statOrNull
function kindByLstat(fp, { fs }) {
    return kindOf(statOrNull(fp, { fs }), fp, { fs })
}


//sameOfStats, 兩狀態(以{ bigint: true }取得; 無狀態為null)之同一檔判定之單一實作(R-FS-SAMEFILE-01規則1; 對外fsIsSameFileCore與內部各判定共用): 任一為null(不存在)為'diff'; 任一取不到ino(未回傳或為0)為'unknown'(無法判定); dev與ino皆相同為'same', 否則'diff'
function sameOfStats(a, b) {
    if (a === null || b === null) {
        return 'diff'
    }
    if (!a.ino || !b.ino) {
        return 'unknown'
    }
    return a.ino === b.ino && a.dev === b.dev ? 'same' : 'diff'
}


//isSameFile, 兩狀態(皆非null)是否為同一檔(R-FS-SAMEFILE-01): 經sameOfStats, 取不到ino者無法判定, 視為不同
function isSameFile(a, b) {
    return sameOfStats(a, b) === 'same'
}


//fileId, 狀態之檔案識別鍵(供同一檔之集合比對, 判定同isSameFile), 無狀態或取不到ino回null
function fileId(s) {
    return s !== null && s.ino ? `${s.dev}:${s.ino}` : null
}


//isSameFilePath, 兩路徑目前是否指向同一檔(不跟進最後一段之連結; sameFileOf之follow為false); 任一不存在、取不到ino回false; ENOENT、ENOTDIR以外之錯誤照拋
function isSameFilePath(fpA, fpB, { fs }) {
    return sameFileOf(fpA, fpB, { fs, follow: false, strict: true }) === 'same'
}


//reNsUnc, '\\?\'前綴之UNC路徑('\\?\UNC\伺服器\分享…'; fsRealPathCore與isPathInside之去前綴判準, 單一定義): path.resolve視'\\?\UNC'為根, '..'可消去至分享根之上, 故fsRealPathCore須於解析之前去除前綴為'\\伺服器\分享…'(其'..'止於分享根)
//  伺服器與分享名皆須非空才改寫: 只有伺服器名之'\\srv'會被path.resolve當成目前磁碟之本機路徑(排程第1012項: isPathInside原亦改寫之); 伺服器名'.'、'?'為裝置命名空間, 亦不改寫
let reNsUnc = /^[\\/]{2}\?[\\/]unc[\\/](?![.?](?:[\\/]|$))(?=[^\\/]+[\\/]+[^\\/])/i


//rePipe, Windows具名管道: 不是檔案, 取其狀態會連上管道並耗用一個連線; 本機之\\.\pipe\、\\?\pipe\(reLocalPipe), 遠端之\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…(排程第1012項)
//  以'/'起首之遠端寫法('//srv/pipe/x'、'//?/UNC/srv/pipe/x')只於Windows視為管道(posix之'//data/pipe/x'為一般路徑)
let reLocalPipe = /^[\\/]{2}[.?][\\/]pipe[\\/]/i
let reNsUncPipe = /^[\\/]{2}[.?][\\/]unc[\\/](?![.?](?:[\\/]|$))[^\\/]+[\\/]+pipe[\\/]/i
let reServerPipe = /^[\\/]{2}(?![.?][\\/])[^\\/]+[\\/]+pipe[\\/]/i
let rePipe = {
    test(fp) {
        if (reLocalPipe.test(fp)) {
            return true
        }
        return (reNsUncPipe.test(fp) || reServerPipe.test(fp)) && (fp[0] === '\\' || get(globalThis, 'process.platform') === 'win32')
    },
}


//isProtectedPath, 不得被刪除、移開或取代之路徑(R-FS-PROTECTED-01; 只依字面判定, 不查狀態、不依opt.path: '/'與反斜線兩種分隔字元之解讀取聯集):
//  空根('\'、'/')、磁碟根與磁碟相對之'C:'、'C:\'、'C:.'、'C:..'; UNC之\\srv與\\srv\share(含'/'寫法與尾端分隔字元); \\.\起首之裝置命名空間(含具名管道);
//  \\?\起首者: 其後為磁碟('\\?\C:\…')或UNC('\\?\UNC\srv\share\…')者依其內層路徑判定, 其餘形式(\\?\Volume{…}\…等)一律受保護; 遠端具名管道\\srv\pipe\…; 最末段為'.'或'..'
//  受保護者之絕對寫法(如'.'所在之資料夾以其絕對路徑表示)照常, 字面判定之限制
function isProtectedPath(fp) {
    let t = fp.replace(/[\\/]+$/, '')
    if (t === '' || /^[A-Za-z]:(\.{1,2})?$/.test(t)) {
        return true
    }
    let m = /^[\\/]{2}([.?])[\\/]+([\s\S]*)$/.exec(fp) //後綴含換行等任何字元(.不匹配換行, 原寫法使含換行之裝置路徑落入一般UNC判定而漏判; 774b外審sol R08)
    if (m) {
        if (m[1] === '.') {
            return true
        }
        let rest = m[2]
        if (/^[A-Za-z]:([\\/]|$)/.test(rest)) {
            return isProtectedPath(rest)
        }
        if (/^unc[\\/]/i.test(rest)) {
            let inner = rest.slice(4)
            if (/^[.?][\\/]/.test(inner)) {
                return true //'\\?\UNC\?\…'、'\\?\UNC\.\…': 內層又為命名空間前綴, 非有效之UNC; 不再遞迴(重疊之前綴原可遞迴至堆疊溢位而拋RangeError, 排程第917項外審)
            }
            return isProtectedPath('\\\\' + inner)
        }
        return true
    }
    if (/^[\\/]{2}[^\\/]/.test(t)) {
        let segs = t.slice(2).split(/[\\/]+/)
        if (segs.length <= 2 || segs[1].toLowerCase() === 'pipe') {
            return true
        }
    }
    let last = t.split(/[\\/]/).pop()
    return last === '.' || last === '..'
}


//isProtectedFilePath, 以檔案路徑為輸入而會刪除、覆寫、建立、改名或讀取之函數於入口之拒收判定(R-FS-PROTECTED-01之單一實作; 站點全集見規則帳本): isProtectedPath, 或以'/'或反斜線結尾者
//  Windows之lstat、開檔、讀取與刪除皆把'a.txt/'當成a.txt, posix之'link/'解析至指向處; 只依字面、兩種分隔字元之解讀取聯集(posix名稱以反斜線結尾之檔亦拒收)
//  拒收訊息一律'invalid <參數名>: must be a file path'(不依存在與否、不依opt), 由各站點組出
function isProtectedFilePath(fp) {
    return isProtectedPath(fp) || /[\\/]$/.test(fp)
}


//isLocalPipeOut, 輸出為本機之Windows具名管道(R-FS-PROTECTED-01規則⑧之例外; 原即支援之輸出, 不取狀態而照常寫入; fsMergeFilesCore之輸出、fsWriteTextCore與fsWriteJson、fsBuildWriteStreamText、fsCopyFileCore之目標共用): reLocalPipe(\\.\pipe\、\\?\pipe\)起首, 且其後之管道名稱非空、不以分隔字元結尾、各段不為'.'或'..'(\\.\起首之路徑經Windows正規化, '..'可跳出管道命名空間而指向其他裝置); 遠端具名管道不在此例外(維持受保護)
function isLocalPipeOut(fp) {
    if (!reLocalPipe.test(fp) || /[\\/]$/.test(fp)) {
        return false
    }
    let name = fp.replace(reLocalPipe, '')
    return name !== '' && name.split(/[\\/]/).every((s) => s !== '.' && s !== '..')
}


//rmTree, 遞迴刪除實體資料夾fd(R-FS-REALDIR-01之刪除端; fsDeleteFolderCore、fsDeleteFolderSafeCore、Safe系之清除、fsCleanFolderCore共用之單一實作):
//  ①先走訪fd(不跟進連結): 其內lstat為資料夾而實際位於他處者(Windows之掛載點型目錄連結; 判定同isRedirectDir, 一般資料夾不列舉其上層)以rmdirSync只移除該項目、不進入, 其餘實體資料夾往下走; 檔案、符號連結與lstat為連結之junction留給rmSync(只移除連結本身)
//  ②再以rmSync(recursive, force)刪除, 傳maxRetries 0、retryDelay 0: 重試由呼叫端負責(Node 24之rmSync失敗時即使maxRetries為0仍於內層等待retryDelay, 預設100毫秒)
//  需readdirSync、lstatSync、rmSync與join; rmdirSync用到時才檢查(缺漏拋說明字串, 不進入亦不刪除); realpathSync為選配(無者無從核對, 同isRedirectDir); 列舉與狀態之錯誤照拋, 惟其內之項目或子資料夾於走訪中消失或被換成檔案(ENOENT、ENOTDIR)者略過而交rmSync(force)
//  isRedirectDir取不到實際路徑者視為連結(fail-closed): 對非空之實體資料夾rmdirSync回ENOTEMPTY而失敗, 不會誤刪
function rmTree(fd, { fs, join }) {
    let drop = (d) => {
        let names = []
        try {
            names = fs.readdirSync(d)
        }
        catch (err) {
            if (d !== fd && isMissing(err)) {
                return //子資料夾於走訪中被他方刪除或換成檔案
            }
            throw err
        }
        for (let name of names) {
            if (typeof name !== 'string') {
                continue
            }
            let p = join(d, name)
            let s = statOrNull(p, { fs })
            if (s === null || s.isSymbolicLink() || !s.isDirectory()) {
                continue
            }
            if (!isRedirectDir(p, { fs })) {
                drop(p)
                continue
            }
            let msg = chkFsDeps({ fs }, { fs: ['rmdirSync'] })
            if (msg) {
                throw msg
            }
            fs.rmdirSync(p)
        }
    }
    drop(fd)
    fs.rmSync(fd, { recursive: true, force: true, maxRetries: 0, retryDelay: 0 })
}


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


//sameFileOf, 兩路徑是否指向同一檔之單一實作(R-FS-SAMEFILE-01; 內部isSameFileFollow、isSameFilePath與對外fsIsSameFileCore共用), 回'same'、'diff'或'unknown'(判定見sameOfStats):
//  follow為true以statFollowOrNull(statSync跟進連結; Windows具名管道不取狀態而視為不存在), false以statOrNull(lstatSync, 不跟進最後一段之連結), 皆以{ bigint: true }取得; 依序取fpA、fpB之狀態
//  ENOENT、ENOTDIR以外之錯誤: strict為true者照拋(內部: 判定出錯即失敗, 取fpA出錯即不取fpB), false者記為無法判定而續取另一者, 另一者不存在為'diff'(不存在者不可能被覆寫), 否則'unknown'
function sameFileOf(fpA, fpB, { fs, follow, strict }) {
    let one = (fp) => {
        try {
            return { s: follow ? statFollowOrNull(fp, { fs }) : statOrNull(fp, { fs }, { bigint: true }), bad: false }
        }
        catch (err) {
            if (strict) {
                throw err
            }
            return { s: undefined, bad: true }
        }
    }
    let a = one(fpA)
    let b = one(fpB)
    if (a.s === null || b.s === null) {
        return 'diff'
    }
    if (a.bad || b.bad) {
        return 'unknown'
    }
    return sameOfStats(a.s, b.s)
}


//isSameFileFollow, 讀fpA寫fpB之函數於寫入前之判定(R-FS-SAMEFILE-01): 兩路徑字串相同, 或跟進連結後之dev與ino相同(寫入會跟進連結; sameFileOf之follow為true); 任一不存在(字串相同者除外)或取不到ino回false; ENOENT、ENOTDIR以外之錯誤照拋
function isSameFileFollow(fpA, fpB, { fs }) {
    if (fpA === fpB) {
        return true
    }
    return sameFileOf(fpA, fpB, { fs, follow: true, strict: true }) === 'same'
}


//chkCopyTree, 整份複製寫入前之走訪(組路徑之join與實際複製相同): link為'src'(來源任一層含連結)、'tar'(寫入目標之對應路徑任一段為連結, fdTar本身不查)或''; hardLink為將覆寫之目標檔(與來源同一檔者不寫, 不計)中是否有連結數大於1者
function chkCopyTree(fdSrc, fdTar, { fs, join, skip }) {
    let hardLink = false

    //walk, bTo為對應之目標資料夾是否可能存在項目(不存在或非資料夾者其下沒有項目, 不再判定目標); rel為自fdSrc起以'/'串接之相對路徑, skip(選配, fsCopyFolder之opt.funSkip)為true者不查亦不走入
    let walk = (fdFrom, fdTo, bTo, rel) => {
        for (let name of fs.readdirSync(fdFrom)) {
            let fpFrom = join(fdFrom, name)
            let s = fs.lstatSync(fpFrom)
            let relName = rel === '' ? name : `${rel}/${name}`
            if (skip && skip(relName, fpFrom, s.isDirectory())) {
                continue
            }
            if (kindOf(s, fpFrom, { fs }) === 'link') {
                return 'src'
            }
            let fpTo = join(fdTo, name)
            let sTo = bTo ? statOrNull(fpTo, { fs }) : null
            let kind = kindOf(sTo, fpTo, { fs })
            if (kind === 'link') {
                return 'tar'
            }
            if (s.isDirectory()) {
                let r = walk(fpFrom, fpTo, kind === 'dir', relName)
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

    let link = walk(fdSrc, fdTar, true, '')
    return { link, hardLink }
}


//detachHardLink, 覆寫既存目標檔之前(目標不存在、為資料夾或連結者不處理, 回false):
//  ①目標與來源為同一檔(dev與ino相同; 不論連結數, 含經不同路徑到達者, R-FS-SAMEFILE-01)回傳true: 目標即來源本身, 不得覆寫亦不得移除, 呼叫端不得寫入(視為已同步)
//  ②目標為連結數大於1者先移除該路徑(只移除此一名稱, 其他硬連結之內容與屬性不變, R-FS-HARDLINK-01), 其後之寫入建立新檔
//  拋說明字串者呼叫端不得寫入(寫入即改到其他硬連結): 缺unlinkSync、來源此時已非檔案(為連結者拋來源含連結之訊息); ino、dev以bigint取得(超過2^53之檔案識別碼以Number比較會誤判為相同)
//  目標為Windows具名管道(rePipe)者不取狀態回false(同detachTarget: 取狀態會連上管道並耗用一個連線)
function detachHardLink(fpSrc, fpTar, { fs }) {
    if (rePipe.test(fpTar)) {
        return false
    }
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


//detachTarget, 單一路徑就地覆寫之前(無來源者: fsWriteTextCore、fsMergeFilesCore之輸出; R-FS-HARDLINK-01; 原子寫入家族之退回覆寫已移除):
//  目標為非資料夾、非連結且連結數大於1者先移除該名稱(只移除此一名稱, 其他硬連結之內容與屬性不變), 其後之寫入建立新檔, 回true;
//  不存在、為資料夾或連結(符號連結照舊經之寫入)、連結數為1者不處理回false; Windows具名管道不取狀態回false
//  判定需lstatSync、移除需unlinkSync, 用到時才檢查, 缺漏拋說明字串(呼叫端不得寫入); 判定之ENOENT、ENOTDIR以外之錯誤照拋
function detachTarget(fpTar, { fs }) {
    if (rePipe.test(fpTar)) {
        return false
    }
    let msg = chkFsDeps({ fs }, { fs: ['lstatSync'] })
    if (msg) {
        throw msg
    }
    let t = statOrNull(fpTar, { fs }, { bigint: true })
    if (t === null || t.isDirectory() || t.isSymbolicLink() || !(t.nlink > 1)) {
        return false
    }
    msg = chkFsDeps({ fs }, { fs: ['unlinkSync'] })
    if (msg) {
        throw msg
    }
    fs.unlinkSync(fpTar)
    return true
}


export {
    MSG_SYNC_TAR_LINK,
    MSG_SYNC_SRC_LINK,
    MSG_COPY_TAR_LINK,
    MSG_COPY_SRC_LINK,
    isMissing,
    statOrNull,
    statFollowOrNull,
    rePipe,
    reNsUnc,
    isProtectedPath,
    isProtectedFilePath,
    isLocalPipeOut,
    rmTree,
    lstatOrFalse,
    statOrFalse,
    realFn,
    isRedirectDir,
    kindByLstat,
    fileId,
    sameOfStats,
    sameFileOf,
    isSameFileFollow,
    chkCopyTree,
    detachHardLink,
    detachTarget
}
