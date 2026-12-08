import get from 'lodash-es/get.js'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import isPathInsideCore, { stripLongPrefix } from './_isPathInside.mjs'
import readNewKey from './_optNewKey.mjs'
import { realFn, isMissing, statFollowOrNull, sameOfStats, rePipe } from './_fsLink.mjs'


//platformPath, 執行平台之path模組: 呼叫時以process.getBuiltinModule取得(Node 20.16、22.3起), 不於模組頂層匯入Node內建模組(瀏覽器打包之使用端可靜態匯入本檔); 取不到(瀏覽器、較舊之Node)者為null
function platformPath() {
    try {
        let p = globalThis.process
        let gb = p !== null && typeof p === 'object' ? p.getBuiltinModule : undefined
        if (typeof gb !== 'function') {
            return null
        }
        let m = gb.call(p, 'path')
        return isPathModule(m) ? m : null
    }
    catch (err) {
        return null
    }
}


//MSG_NO_PATH, 未給可用之opt.path且執行環境取不到path(瀏覽器、Node 20.16與22.3以前)時之固定訊息(V19, 詞彙同R-FS-DEPS-01之'must be an object providing …', 不帶輸入值)
let MSG_NO_PATH = 'invalid opt.path: must be an object providing relative, isAbsolute, sep'


//MSG_PATH_THROW, path之方法(relative、isAbsolute、resolve)於判定中拋錯時之固定訊息(V19, 不帶輸入值與原錯誤之訊息): 無從判定, 拋錯(fail-closed, 主控裁定, 第802項⑤: 原回false, 對「在內則拒絕」之用法等同放行; 與第754項之取不到path一致)
let MSG_PATH_THROW = 'invalid opt.path: must be an object whose methods do not throw'


//isPathModule, 是否提供relative、isAbsolute函數與非空字串sep
function isPathModule(p) {
    return Boolean(p) && typeof p.relative === 'function' && typeof p.isAbsolute === 'function' && typeof p.sep === 'string' && p.sep !== ''
}


//MSG_REAL_PATH, opt.real為true時所用之path須另提供resolve、dirname、basename(V19, 不帶輸入值)
let MSG_REAL_PATH = 'invalid opt.path: must be an object providing relative, isAbsolute, sep, resolve, dirname, basename'


//MSG_REAL_FAIL, opt.real為true而實體位置取不到(realpathSync、statSync拋出不存在以外之錯誤, 如無權限)時之固定訊息(fail-closed, 不帶輸入值與原錯誤之訊息)
let MSG_REAL_FAIL = 'invalid opt.real: must be used with paths whose real location can be read'


//FS_FAIL, 實體位置之fs操作失敗之內部標記(與path之方法拋錯分開回報)
let FS_FAIL = {}


//platformFs, 執行平台之fs: 呼叫時以process.getBuiltinModule取得(同platformPath, 不於模組頂層匯入), 取不到者為undefined(交chkFsDeps回報)
function platformFs() {
    try {
        return globalThis.process.getBuiltinModule('fs')
    }
    catch (err) {
        return undefined
    }
}


//realOf, 絕對路徑p之實體路徑(opt.real): 最長之既存上層經realpathSync.native(無native者realpathSync; 跟進junction與符號連結、8.3短名轉長名、去除\\?\前綴)解析, 其後不存在之各段以path.resolve接上; 至根皆不存在者為path.resolve(p); realpath拋出不存在(ENOENT、ENOTDIR)以外之錯誤為FS_FAIL
//  p為Windows具名管道者原樣(不取實際路徑: 開啟管道即占用其連線, 同R-FS-ENTRY-01; 排程第917項外審)
//  realpath回不存在而該項目存在(lstatSync可取得, 如懸空之符號連結或junction)者為FS_FAIL: 其指向處不存在而寫入會經連結建立於他處, 無從判定落點(fail-closed; 不當成不存在之名稱接回原處, 排程第917項外審)
function realOf(p, fs, pm) {
    if (rePipe.test(p)) {
        return p
    }
    let rp = realFn(fs)
    let tail = []
    let cur = p
    for (;;) {
        let r = null
        try {
            r = rp(cur)
        }
        catch (err) {
            if (!isMissing(err)) {
                throw FS_FAIL
            }
        }
        if (typeof r === 'string') {
            return pm.resolve(r, ...tail)
        }
        if (entryExists(cur, fs)) {
            throw FS_FAIL
        }
        let up = pm.dirname(cur)
        if (up === cur) {
            return pm.resolve(p)
        }
        tail.unshift(pm.basename(cur))
        cur = up
    }
}


//entryExists, 項目本身(不跟進連結, lstatSync)是否存在: 不存在(ENOENT、ENOTDIR)為false, 其他錯誤為FS_FAIL
function entryExists(fp, fs) {
    try {
        fs.lstatSync(fp)
        return true
    }
    catch (err) {
        if (isMissing(err)) {
            return false
        }
        throw FS_FAIL
    }
}


//idOf, 路徑之狀態(statSync跟進連結, { bigint: true }; 經statFollowOrNull: 不存在與Windows具名管道為null), 其他錯誤為FS_FAIL
function idOf(fp, fs) {
    try {
        return statFollowOrNull(fp, { fs })
    }
    catch (err) {
        throw FS_FAIL
    }
}


//insideById, 以身分判定(opt.real之第二道, 共用R-FS-SAMEFILE-01之sameOfStats): 基準夾ra既存時, 自rb(includeSelf)或其上層起逐層往上至根, 既存且與ra之dev、ino相同者即在內; 涵蓋實體路徑之字串仍不同者(UNC管理分享\\localhost\C$\…與磁碟路徑等); 取不到ino者不相同
function insideById(ra, rb, includeSelf, fs, pm) {
    let sa = idOf(ra, fs)
    if (sa === null) {
        return false
    }
    let q = rb
    if (!includeSelf) {
        q = pm.dirname(rb)
        if (q === rb) {
            return false //rb為根, 無上層
        }
    }
    for (;;) {
        let s = idOf(q, fs)
        if (s !== null && sameOfStats(sa, s) === 'same') {
            return true
        }
        let up = pm.dirname(q)
        if (up === q) {
            return false
        }
        q = up
    }
}


/**
 * 判斷路徑是否嚴格位於基準資料夾內(預設不含基準資料夾本身，opt.includeSelf為true時含)
 *
 * 根之比對：先以path.resolve解析兩路徑(與path.relative同一解析基準：相對路徑依執行行程之工作目錄)，解析後兩者之根皆完整而不同者一律為false：Windows之另一磁碟機、UNC之伺服器或分享不同(含伺服器名寫成磁碟代號形者，如'\\\\C:\\x')皆為不同之根；根依path之平台語意取得(同path.parse之root)，Windows之'/'與反斜線、大小寫、UNC根之尾端分隔字元不影響根之比對。相對路徑與絕對路徑混用者依解析後之位置判定(如工作目錄下之'./a'與其絕對路徑同根)。注入之path未提供resolve者以原字串取根，只在兩者之根皆完整時比對。根相同者以path.relative自基準資料夾起算分段判定(不以字串前綴比對)：結果為空字串(同一路徑)、'..'、以'..'加path.sep起首(上層或他處)，或為絕對路徑皆為false；只有名稱以'..'起首者(如'..a'、'...')仍在其內。只判斷路徑字串，不存取檔案系統：不解析符號連結、junction、8.3短名，亦不檢查是否存在
 *
 * Windows語意(所用path之sep為反斜線)者，先去除長路徑前綴(排程第917項)：'\\?\C:\…'視同'C:\…'、'\\?\UNC\srv\share\…'視同'\\srv\share\…'(前綴之分隔字元'/'與反斜線皆認)；其他\\?\形式(\\?\Volume{…}\…、\\?\GLOBALROOT\…、缺分享名之'\\?\UNC\srv'與伺服器名為空或'.'、'?'者)與\\.\起首之裝置命名空間原樣(與磁碟路徑為不同之根)
 *
 * opt.real為true時改依實體位置判定(存取檔案系統)：兩路徑轉為絕對路徑後(Windows語意經path.resolve，'..'依字面消去，同Win32之路徑正規化；posix語意之'..'不先以字面消去，由檔案系統解析：連結之後之'..'為所指處之上層)，各取最長之既存上層之實際路徑(realpathSync.native，跟進junction與符號連結、8.3短名轉長名)再接上其後不存在之各段，以上述字串規則判定；不在內者另以身分判定：基準資料夾既存時，自路徑(includeSelf為true)或其上層起逐層往上，既存且與基準資料夾之dev、ino(以{ bigint: true }取得，跟進連結)相同者即在內(涵蓋UNC管理分享\\localhost\C$\…與磁碟路徑等實際路徑字串仍不同之寫法；取不到ino者不相同)。Windows具名管道(\\.\pipe\…，及遠端之\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…)不取實際路徑(開啟即占用其連線)，原樣以字串判定。需fs之statSync、realpathSync、lstatSync(opt.fs，未給者於呼叫時以process.getBuiltinModule取執行平台之fs)，缺者同步拋出Error('invalid opt.fs: must be an object providing statSync, realpathSync, lstatSync')；所用之path須另提供resolve、dirname、basename，缺者同步拋出Error('invalid opt.path: must be an object providing relative, isAbsolute, sep, resolve, dirname, basename')；realpathSync、statSync、lstatSync拋出不存在(ENOENT、ENOTDIR)以外之錯誤(如無權限)者，或路徑之某段為懸空連結(項目存在而realpathSync回不存在：寫入會經連結建立於他處)者無從判定，同步拋出Error('invalid opt.real: must be used with paths whose real location can be read')(fail-closed，不帶輸入值)
 *
 * 不於模組頂層匯入Node內建模組：未給opt.path時於呼叫時以process.getBuiltinModule取執行平台之path(Node 20.16、22.3起)；取不到(瀏覽器、較舊之Node)且未給可用之opt.path者無從判定，同步拋出Error('invalid opt.path: must be an object providing relative, isAbsolute, sep')(fail-closed：原回傳false，對「在內則拒絕」之用法等同放行)，須給opt.path(如打包之path-browserify)；所用之path之方法(relative、isAbsolute、resolve)於判定中拋錯者同樣無從判定，同步拋出Error('invalid opt.path: must be an object whose methods do not throw')(fail-closed：原回傳false)。於Node端呼叫者亦宜給opt.path(如{ path }、path.win32、path.posix)，以固定平台語意且不依賴執行環境是否提供process.getBuiltinModule
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isPathInside.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdBase 輸入基準資料夾路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {String} fp 輸入欲判斷之路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} [opt.path] 輸入path實作，可給path.win32或path.posix以指定平台語意(sep為反斜線者依Windows之根、其餘依posix之根)，須提供relative、isAbsolute函數與非空字串sep，選配resolve(供根之比對前解析，Node之path皆有)；未給或不合者使用執行平台之path，執行平台之path亦取不到者(瀏覽器、Node 20.16與22.3以前)同步拋出Error('invalid opt.path: must be an object providing relative, isAbsolute, sep')
 * @param {Boolean} [opt.includeSelf=false] 輸入同一路徑(path.relative為空字串：Windows語意不分大小寫、尾端分隔字元不計)是否視為在內布林值；此鍵決定判定結果，給了而非布林(含'true'、1、包裝物件)、讀取拋錯，或給了此鍵而opt非一般物件者，同步拋出Error('invalid opt.includeSelf: must be a boolean'、'invalid opt: must be a readable object')，不視為未給；未給(undefined、null)預設false
 * @param {Boolean} [opt.real=false] 輸入是否依實體位置判定布林值(跟進junction與符號連結、8.3短名、身分比對，見上；存取檔案系統)，規則同opt.includeSelf：給了而非布林、讀取拋錯，或給了此鍵而opt非一般物件者同步拋出Error('invalid opt.real: must be a boolean'、'invalid opt: must be a readable object')；未給(undefined、null)預設false(只判斷路徑字串)
 * @param {Object} [opt.fs] 輸入fs實作，僅opt.real為true時使用，須提供statSync、realpathSync(有realpathSync.native者用之)、lstatSync；未給者使用執行平台之fs(呼叫時以process.getBuiltinModule取得)
 * @returns {Boolean} 回傳判斷布林值；兩路徑無效(非字串、空字串、含NUL)時回傳false；無從判定時同步拋出Error(不回傳false，fail-closed)：環境不支援(未給可用之opt.path且取不到執行平台之path)為'invalid opt.path: must be an object providing relative, isAbsolute, sep'，path之方法(relative、isAbsolute、resolve)於判定中拋錯為'invalid opt.path: must be an object whose methods do not throw'(不帶輸入值與原錯誤之訊息；原回傳false)
 * @example
 * need test in nodejs.
 *
 * import path from 'path'
 *
 * console.log(isPathInside('C:\\base', 'C:\\base\\a.txt', { path: path.win32 }))
 * // => true
 *
 * console.log(isPathInside('C:\\base', 'C:\\base', { path: path.win32 }))
 * // => false
 *
 * console.log(isPathInside('C:\\base', 'c:\\Base\\', { path: path.win32, includeSelf: true }))
 * // => true
 *
 * console.log(isPathInside('C:\\base', 'C:\\base\\..a', { path: path.win32 }))
 * // => true
 *
 * console.log(isPathInside('C:\\base', 'C:\\base\\..\\x', { path: path.win32 }))
 * // => false
 *
 * console.log(isPathInside('C:\\base', 'D:\\base\\a', { path: path.win32 }))
 * // => false
 *
 * console.log(isPathInside('/base', '/base/sub/a', { path: path.posix }))
 * // => true
 *
 * console.log(isPathInside('/base', '/base2/a', { path: path.posix }))
 * // => false
 *
 * console.log(isPathInside('C:\\x', '\\\\C:\\x\\y', { path: path.win32 }))
 * // => false (UNC之根'\\\\C:\\x\\'與磁碟根'C:\\'不同)
 *
 * console.log(isPathInside('./base', path.resolve('base', 'a'), { path }))
 * // => true (相對路徑依工作目錄解析後比對)
 *
 */
function isPathInside(fdBase, fp, opt = {}) {

    //check, 路徑須為非空字串且不含NUL(R-FS-INVALID-PATH-01), 無效即false
    if (chkFsPath(fdBase, 'fdBase') !== null || chkFsPath(fp, 'fp') !== null) {
        return false
    }

    //includeSelf(排程第895項B2): 決定判定結果之鍵, 給了而非布林即拋錯(不視為未給: 'true'若視為false, 「同一路徑即拒」之用法等同放行)
    let rs = readNewKey(opt, 'includeSelf', (v) => typeof v === 'boolean', 'a boolean')
    if (rs.err !== null) {
        throw new Error(rs.err)
    }
    let includeSelf = rs.v === true

    //real(排程第917項, dp916回饋#10): 以實體位置判定, 決定判定結果之鍵, 同includeSelf給了而非布林即拋錯
    let rr = readNewKey(opt, 'real', (v) => typeof v === 'boolean', 'a boolean')
    if (rr.err !== null) {
        throw new Error(rr.err)
    }
    let real = rr.v === true

    //pm, 注入之path須提供relative、isAbsolute與非空字串sep, 不合或讀取拋錯者用執行平台之path(呼叫時取得); 皆無者無從判定, 拋錯(fail-closed, 主控裁定, 第754項: 原回false, 對「在內則拒絕」之用法為放行)
    let pm = null
    try {
        let p = get(opt, 'path')
        if (isPathModule(p)) {
            pm = p
        }
    }
    catch (err) {}
    if (pm === null) {
        pm = platformPath()
    }
    if (pm === null) {
        throw new Error(MSG_NO_PATH)
    }

    //sep, 讀取一次並沿用; 讀取拋錯(注入之path之getter)者拋固定訊息, 不帶原錯誤(排程第917項外審)
    let sep = ''
    try {
        sep = pm.sep
    }
    catch (err) {
        throw new Error(MSG_PATH_THROW)
    }

    //a, b, Windows語意(sep為反斜線)者先去除長路徑前綴\\?\(排程第917項: '\\?\C:\x'與'C:\x'同根)
    let a = fdBase
    let b = fp
    if (sep === '\\') {
        a = stripLongPrefix(a)
        b = stripLongPrefix(b)
    }

    //isPathInsideCore, path之方法拋錯者無從判定(在內與在外皆無法證明), 拋固定訊息之錯誤(fail-closed, 第802項⑤; 不回false: 對「在內則拒絕」之用法為放行)
    if (!real) {
        try {
            return isPathInsideCore(a, b, { path: pm, includeSelf })
        }
        catch (err) {
            throw new Error(MSG_PATH_THROW)
        }
    }

    //real, 依實體位置判定: 需fs(statSync、realpathSync、lstatSync; opt.fs或執行平台之fs)與path之resolve、dirname、basename, 缺者拋錯(fail-closed); 方法之讀取拋錯(getter)者拋MSG_PATH_THROW
    let fs = null
    try {
        fs = get(opt, 'fs')
    }
    catch (err) {}
    if (fs === undefined || fs === null) {
        fs = platformFs()
    }
    let msgFs = chkFsDeps({ fs }, { fs: ['statSync', 'realpathSync', 'lstatSync'] })
    if (msgFs) {
        throw new Error(msgFs)
    }
    let okReal = false
    try {
        okReal = typeof pm.resolve === 'function' && typeof pm.dirname === 'function' && typeof pm.basename === 'function'
    }
    catch (err) {
        throw new Error(MSG_PATH_THROW)
    }
    if (!okReal) {
        throw new Error(MSG_REAL_PATH)
    }

    //abs, 實體位置判定所用之絕對路徑(排程第917項外審): Windows語意(sep為反斜線)經path.resolve('..'本即依字面消去: Win32之路徑正規化於解析連結之前);
    //  posix語意之'..'由檔案系統解析(連結之後之'..'為所指處之上層, 不先以字面消去而改變落點): 絕對路徑原樣, 相對路徑接於工作目錄(path.resolve('.'))之後
    let abs = (x) => {
        if (sep === '\\') {
            return pm.resolve(x)
        }
        if (pm.isAbsolute(x)) {
            return x
        }
        let c = pm.resolve('.')
        return c.endsWith('/') ? c + x : `${c}/${x}`
    }

    //①兩者之實體路徑(realOf)以字串規則判定, ②不在內者再以身分判定(insideById); fs失敗為MSG_REAL_FAIL, path之方法拋錯為MSG_PATH_THROW
    try {
        let ra = realOf(abs(a), fs, pm)
        let rb = realOf(abs(b), fs, pm)
        if (isPathInsideCore(ra, rb, { path: pm, includeSelf })) {
            return true
        }
        return insideById(ra, rb, includeSelf, fs, pm)
    }
    catch (err) {
        throw new Error(err === FS_FAIL ? MSG_REAL_FAIL : MSG_PATH_THROW)
    }
}


export default isPathInside
