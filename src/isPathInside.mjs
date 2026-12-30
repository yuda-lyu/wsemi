import get from 'lodash-es/get.js'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import isPathInsideCore, { stripLongPrefix } from './_isPathInside.mjs'
import { isFsFail, absOf, realOf, sameLayer, insideReal } from './_pathRealOf.mjs'
import readNewKey from './_optNewKey.mjs'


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


//platformFs, 執行平台之fs: 呼叫時以process.getBuiltinModule取得(同platformPath, 不於模組頂層匯入), 取不到者為undefined(交chkFsDeps回報)
function platformFs() {
    try {
        return globalThis.process.getBuiltinModule('fs')
    }
    catch (err) {
        return undefined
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
 * @param {Boolean} [opt.byFile=false] 輸入是否另以檔案識別判定布林值(存取檔案系統)：true者，路徑之任一層(含本身，不論opt.includeSelf)與基準資料夾為同一檔案或資料夾(dev與ino相同，跟進連結)時亦為在內，涵蓋8.3短名、網路分享與磁碟路徑等字串不同之寫法；不存在或取不到識別之層略過，由路徑比對判定，不因此拋錯。懸空連結(所指之處不存在)取不到識別，故依連結本身所在之位置判定，不看其所指(只看路徑者亦同；opt.real為true時則拋錯)；posix語意之「連結/..」為連結所指處之上層，故其下不存在之項目亦依該實際位置判定。基準資料夾位於路徑之下者不在此列。路徑經連結進入基準資料夾之下層者，須並用opt.real。規則同opt.includeSelf：給了而非布林、讀取拋錯，或給了此鍵而opt非一般物件者同步拋出Error('invalid opt.byFile: must be a boolean'、'invalid opt: must be a readable object')；所需之fs(statSync)或path之方法缺漏者，拋錯同opt.real；未給(undefined、null)預設false
 * @param {Object} [opt.fs] 輸入fs實作，僅opt.real或opt.byFile為true時使用，須提供statSync，opt.real為true者另須realpathSync(有realpathSync.native者用之)、lstatSync；未給者使用執行平台之fs(呼叫時以process.getBuiltinModule取得)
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

    //byFile: 路徑之任一層與基準夾為同一檔案或資料夾者亦為在內, 決定判定結果之鍵, 同includeSelf給了而非布林即拋錯
    let rb = readNewKey(opt, 'byFile', (v) => typeof v === 'boolean', 'a boolean')
    if (rb.err !== null) {
        throw new Error(rb.err)
    }
    let byFile = rb.v === true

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
    if (!real && !byFile) {
        try {
            return isPathInsideCore(a, b, { path: pm, includeSelf })
        }
        catch (err) {
            throw new Error(MSG_PATH_THROW)
        }
    }

    //real、byFile, 須取檔案狀態: 需fs(real為statSync、realpathSync、lstatSync, 只給byFile者為statSync; opt.fs或執行平台之fs)與path之resolve、dirname、basename, 缺者拋錯(fail-closed); 方法之讀取拋錯(getter)者拋MSG_PATH_THROW
    let fs = null
    try {
        fs = get(opt, 'fs')
    }
    catch (err) {}
    if (fs === undefined || fs === null) {
        fs = platformFs()
    }
    let msgFs = chkFsDeps({ fs }, { fs: real ? ['statSync', 'realpathSync', 'lstatSync'] : ['statSync'] })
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

    //real: 兩者轉絕對路徑(absOf)後取實體路徑(realOf), 再以insideReal判定(①字串規則, ②不在內者身分判定), 單一實作見_pathRealOf(與fsIsPathOverlap共用); fs失敗為MSG_REAL_FAIL, path之方法拋錯為MSG_PATH_THROW
    //byFile: 上述(未給real者為路徑比對)判為不在內者, 再逐層以身分判定(sameLayer, 含本身; 取不到識別之層略過)
    try {
        let pa = absOf(a, sep, pm)
        let pb = absOf(b, sep, pm)
        if (real) {
            pa = realOf(pa, fs, pm)
            pb = realOf(pb, fs, pm)
        }
        let inside = real ? insideReal(pa, pb, includeSelf, fs, pm) : isPathInsideCore(a, b, { path: pm, includeSelf })
        return inside || (byFile && sameLayer(pa, pb, fs, pm))
    }
    catch (err) {
        throw new Error(isFsFail(err) ? MSG_REAL_FAIL : MSG_PATH_THROW)
    }
}


export default isPathInside
