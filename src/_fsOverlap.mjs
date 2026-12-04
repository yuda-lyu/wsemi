import get from 'lodash-es/get.js'
import { isMissing, statFollowOrNull, fileId } from './_fsLink.mjs'


//資料夾複製與同步之來源與目標重疊判定, 內部共用不對外(R-FS-OVERLAP-01): 以實際路徑判定兩者相同或一方位於另一方之內


//固定訊息(不帶路徑): 同步與複製各以自己之參數名稱呼
let MSG_SYNC_OVERLAP = 'invalid fdTar: must not be the same as, inside, or contain fdSrc'
let MSG_COPY_OVERLAP = 'invalid fpTar: must not be the same as, inside, or contain fpSrc'


//realLocation, 路徑之實際位置: 依實際操作所用之組法(path.resolve, 非同步複製之path未提供者用path.join)正規化後, 自本身往上找第一個可解析者(realpathSync.native, 無native者realpathSync); 回{ real, whole }, whole為本身即可解析; 各層皆不存在回null; ENOENT、ENOTDIR以外之錯誤照拋
function realLocation(fp, { fs, path }) {
    let resolveReal = (p) => (typeof get(fs, 'realpathSync.native') === 'function' ? fs.realpathSync.native(p) : fs.realpathSync(p))
    let cur = typeof get(path, 'resolve') === 'function' ? path.resolve(fp) : path.join(fp)
    let whole = true
    while (true) {
        try {
            return { real: resolveReal(cur), whole }
        }
        catch (err) {
            if (!isMissing(err)) {
                throw err
            }
        }
        let up = path.dirname(cur)
        if (up === cur) {
            return null
        }
        cur = up
        whole = false
    }
}


//idOf, 路徑之檔案識別鍵; 屬性不可讀(EPERM、EACCES, 如上層資料夾之權限)者視為取不到, 只以實際路徑字串比對
function idOf(fp, { fs }) {
    try {
        return fileId(statFollowOrNull(fp, { fs }))
    }
    catch (err) {
        let code = get(err, 'code')
        if (code === 'EPERM' || code === 'EACCES') {
            return null
        }
        throw err
    }
}


//holds, 實際位置outer是否即inner或inner之上層: inner逐層往上, 與outer字串相同或為同一檔(dev、ino; 涵蓋大小寫等不同寫法與同一資料夾之他處掛載)即是
function holds(outer, inner, { fs, path }) {
    let id = idOf(outer, { fs })
    let cur = inner
    while (true) {
        if (cur === outer || (id !== null && idOf(cur, { fs }) === id)) {
            return true
        }
        let up = path.dirname(cur)
        if (up === cur) {
            return false
        }
        cur = up
    }
}


//isOverlap, 來源資料夾與目標是否相同或互相包含: 目標(尚不存在者取其最近之既存上層)即來源或在其內, 或既存之目標包含來源
function isOverlap(fdSrc, fdTar, { fs, path }) {
    let s = realLocation(fdSrc, { fs, path })
    let t = realLocation(fdTar, { fs, path })
    if (s === null || t === null) {
        return false
    }
    if (s.whole && holds(s.real, t.real, { fs, path })) {
        return true
    }
    return t.whole && holds(t.real, s.real, { fs, path })
}


//relNamesInside, 目標嚴格位於來源之內時, 回自來源起至目標之各段名稱(既存部分依實際位置, 尚不存在之尾段依給定之寫法); 相同、目標包含來源、不在其內、無法取得(path無basename、來源不存在)回null
//  供fsCopyFolder之opt.funSkip判定「目標位於被排除之子樹內」(排程第895項B8)
function relNamesInside(fdSrc, fdTar, { fs, path }) {
    if (typeof get(path, 'basename') !== 'function') {
        return null
    }
    let s = realLocation(fdSrc, { fs, path })
    let t = realLocation(fdTar, { fs, path })
    if (s === null || t === null || !s.whole || (t.whole && holds(t.real, s.real, { fs, path }))) {
        return null
    }

    //既存部分: 自目標之最近既存實際位置往上至來源
    let id = idOf(s.real, { fs })
    let names = []
    let cur = t.real
    for (;;) {
        if (cur === s.real || (id !== null && idOf(cur, { fs }) === id)) {
            break
        }
        let up = path.dirname(cur)
        if (up === cur) {
            return null
        }
        names.unshift(path.basename(cur))
        cur = up
    }

    //尚不存在之尾段
    if (!t.whole) {
        let tail = []
        let abs = typeof get(path, 'resolve') === 'function' ? path.resolve(fdTar) : path.join(fdTar)
        while (statFollowOrNull(abs, { fs }) === null) {
            let up = path.dirname(abs)
            if (up === abs) {
                return null
            }
            tail.unshift(path.basename(abs))
            abs = up
        }
        names.push(...tail)
    }

    return names.length > 0 ? names : null
}


export {
    MSG_SYNC_OVERLAP,
    MSG_COPY_OVERLAP,
    isOverlap,
    relNamesInside
}
