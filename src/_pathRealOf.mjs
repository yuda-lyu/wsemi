import isPathInsideCore from './_isPathInside.mjs'
import { rePipe, realFn, isMissing, statFollowOrNull, sameOfStats } from './_fsLink.mjs'
import { fsErrCode } from './_fsErrMsg.mjs'


//本檔為內部使用, 不由index匯出: 路徑之實際位置與依實際位置之「位於資料夾內」判定之單一實作, 供對外isPathInside之opt.real(R-FS-INSIDE-01)與fsIsPathOverlap(R-FS-PATHOVERLAP-01)共用(排程第1461項自isPathInside抽出, 行為不變)
//  不於模組頂層匯入Node內建模組(本檔在isPathInside之匯入圖上, 瀏覽器打包之使用端可靜態匯入); fs與path(pm)由呼叫端傳入


//FS_FAIL, 實體位置之fs操作失敗之內部標記(與path之方法拋錯分開回報)之登記; 以WeakSet辨識: 拋出值為原始值或已撤銷之Proxy時亦不拋錯、不誤認
let FS_FAIL = new WeakSet()


//fsFail, 建立內部標記{ err, code, fp }: fp為取不到狀態之路徑(只由idOf給, 供呼叫端判斷是哪一方), err為fs所拋之原錯誤(懸空連結者沒有原錯誤, 為null), code為可供對外之錯誤碼(原錯誤之系統錯誤碼, 懸空連結為'EINVAL', 無系統錯誤碼者為null)
function fsFail(err, code, fp = null) {
    let e = { err, code, fp }
    FS_FAIL.add(e)
    return e
}


//isFsFail, 捕捉之值是否為fsFail所建之標記: 呼叫端以之辨識後拋自己之固定訊息(可取其code), 其餘為path之方法拋錯
function isFsFail(e) {
    return FS_FAIL.has(e)
}


//absOf, 實體位置判定所用之絕對路徑(排程第917項外審): Windows語意(sep為反斜線)經path.resolve('..'本即依字面消去: Win32之路徑正規化於解析連結之前);
//  posix語意之'..'由檔案系統解析(連結之後之'..'為所指處之上層, 不先以字面消去而改變落點): 絕對路徑原樣, 相對路徑接於工作目錄(path.resolve('.'))之後
function absOf(x, sep, pm) {
    if (sep === '\\') {
        return pm.resolve(x)
    }
    if (pm.isAbsolute(x)) {
        return x
    }
    let c = pm.resolve('.')
    return c.endsWith('/') ? c + x : `${c}/${x}`
}


//realOf, 絕對路徑p之實體路徑: 最長之既存上層經realpathSync.native(無native者realpathSync; 跟進junction與符號連結、8.3短名轉長名、去除\\?\前綴)解析, 其後不存在之各段以path.resolve接上; 至根皆不存在者為path.resolve(p); realpath拋出不存在(ENOENT、ENOTDIR)以外之錯誤為fsFail(帶原錯誤與其錯誤碼)
//  p為Windows具名管道者原樣(不取實際路徑: 開啟管道即占用其連線, 同R-FS-ENTRY-01; 排程第917項外審)
//  realpath回不存在而該項目存在(lstatSync可取得, 如懸空之符號連結或junction)者為fsFail(code為'EINVAL'): 其指向處不存在而寫入會經連結建立於他處, 無從判定落點(fail-closed; 不當成不存在之名稱接回原處, 排程第917項外審)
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
                throw fsFail(err, fsErrCode(err))
            }
        }
        if (typeof r === 'string') {
            return pm.resolve(r, ...tail)
        }
        if (entryExists(cur, fs)) {
            throw fsFail(null, 'EINVAL')
        }
        let up = pm.dirname(cur)
        if (up === cur) {
            return pm.resolve(p)
        }
        tail.unshift(pm.basename(cur))
        cur = up
    }
}


//entryExists, 項目本身(不跟進連結, lstatSync)是否存在: 不存在(ENOENT、ENOTDIR)為false, 其他錯誤為fsFail(帶原錯誤與其錯誤碼)
function entryExists(fp, fs) {
    try {
        fs.lstatSync(fp)
        return true
    }
    catch (err) {
        if (isMissing(err)) {
            return false
        }
        throw fsFail(err, fsErrCode(err))
    }
}


//idOf, 路徑之狀態(statSync跟進連結, { bigint: true }; 經statFollowOrNull: 不存在與Windows具名管道為null), 其他錯誤為fsFail(帶原錯誤與其錯誤碼)
function idOf(fp, fs) {
    try {
        return statFollowOrNull(fp, { fs })
    }
    catch (err) {
        throw fsFail(err, fsErrCode(err), fp)
    }
}


//insideById, 以身分判定(共用R-FS-SAMEFILE-01之sameOfStats): 基準夾ra既存時, 自rb(includeSelf)或其上層起逐層往上至根, 既存且與ra之dev、ino相同者即在內; 涵蓋實體路徑之字串仍不同者(UNC管理分享\\localhost\C$\…與磁碟路徑等); 取不到ino者不相同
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


//RE_UP_END, 路徑之末段是否為'..'(posix語意; Windows語意之路徑已由absOf消去)
const RE_UP_END = /(?:^|\/)\.\.$/


//sameLayer, 絕對路徑b之任一層(本身起逐層往上至根)是否與a為同一檔案或資料夾(dev與ino, 跟進連結; sameOfStats): 供isPathInside之opt.byFile與刪除類之工作目錄判定(_fsHoldsCwd)
//  與insideById不同處: 含本身; 取不到識別之層(不存在、任何fs錯誤、具名管道、無ino)略過而續判其上層, 不拋出fs之錯誤; a取不到識別者為false; path之方法拋錯照拋
//  posix語意之'..'依實際位置(其前一段所指之資料夾之上層): 末段為'..'者之上層為再接一個'/..', 至與本身相同(根)為止; 不得以dirname去掉'..'而回到其前一段, 否則/b/../x會經過/b而被當成在/b之內. 取不到識別者改以字面消去'..'後續判
function sameLayer(a, b, fs, pm) {
    let one = (p) => {
        try {
            return statFollowOrNull(p, { fs })
        }
        catch (err) {
            return null
        }
    }
    let sa = one(a)
    if (sa === null) {
        return false
    }
    for (let q = b; ;) {
        let s = one(q)
        if (sameOfStats(sa, s) === 'same') {
            return true
        }
        let up = ''
        if (!RE_UP_END.test(q)) {
            up = pm.dirname(q)
        }
        else if (s === null) {
            up = pm.resolve(q)
        }
        else {
            up = `${q}/..`
            let u = one(up)
            if (u === null || sameOfStats(s, u) !== 'diff') {
                return false
            }
        }
        if (up === q) {
            return false
        }
        q = up
    }
}


//insideReal, 兩實體路徑(realOf之結果)之判定: ①字串規則(_isPathInside), ②不在內者再以身分判定(insideById)
function insideReal(ra, rb, includeSelf, fs, pm) {
    if (isPathInsideCore(ra, rb, { path: pm, includeSelf })) {
        return true
    }
    return insideById(ra, rb, includeSelf, fs, pm)
}


export {
    isFsFail,
    absOf,
    realOf,
    sameLayer,
    insideReal
}
