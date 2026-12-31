import get from 'lodash-es/get.js'
import fsRealPathCore from './fsRealPathCore.mjs'


//本檔為內部使用, 不由index匯出: posix路徑內'..'之展開(R-FS-OVERLAP-01規則6)
//  posix之作業系統由左而右逐段解析, 連結之後之'..'為其所指處之上層; path.resolve與path.join則先依字面消去, 兩者位置不同
//  複製、同步、清空、刪除與列舉於列舉用前者、組各項目之路徑用後者, 故於入口先展開, 使判定與其後之全部操作為同一位置


//reUp, 含'..'之一段
let reUp = /(^|\/)\.\.(\/|$)/


//expand, 把p自起首至最後一個'..'為止之部分(head)換成實際位置, 其後各段照寫法接上(最末段為連結者不跟進, 仍指該連結本身), 回傳{ head, real, fp }
//  只在path.sep為'/'且p含'..'時處理, 其餘(含Windows, 其由系統先依字面消去)與無法取得實際位置者回傳null; 不拋錯
//  bExist為true時另須head為作業系統到得了之資料夾: '..'之前有一段不存在(ENOENT)或為檔案(ENOTDIR)者, 作業系統拒絕整個路徑, 而fsRealPathCore對不存在之段逐段退回, 會得出既存之另一資料夾
function expand(p, { fs, path }, bExist) {
    try {
        if (get(path, 'sep') !== '/' || !reUp.test(p)) {
            return null
        }
        let segs = p.split('/')
        let n = segs.lastIndexOf('..') + 1
        let head = segs.slice(0, n).join('/')
        if (bExist && !fs.statSync(head).isDirectory()) {
            return null
        }
        let real = fsRealPathCore(head, { fs, path })
        return real === null ? null : { head, real, fp: path.join(real, ...segs.slice(n)) }
    }
    catch (err) {
        return null
    }
}


//realUp, 展開後之路徑, 不需或無法展開者原樣回傳; 供重疊判定(只判定而不寫入, 路徑可尚不存在)
function realUp(p, { fs, path }) {
    let r = expand(p, { fs, path }, false)
    return r === null ? p : r.fp
}


//upCode, 路徑之'..'之前有一段不存在(回傳'ENOENT')或為檔案(回傳'ENOTDIR'), 即作業系統拒絕整個路徑者; 其餘(不含'..'、到得了、Windows、因權限等讀不到狀態者)回傳null; 不拋錯
//  供複製、同步、改名於寫入之前拒收其目標: 目標之狀態為ENOENT者視為尚未建立而會建立其上層, 不先判定即建立或取代作業系統到不了之位置
function upCode(p, { fs, path }) {
    try {
        if (get(path, 'sep') !== '/' || !reUp.test(p)) {
            return null
        }
        let segs = p.split('/')
        return fs.statSync(segs.slice(0, segs.lastIndexOf('..') + 1).join('/')).isDirectory() ? null : 'ENOTDIR'
    }
    catch (err) {
        let code = get(err, 'code')
        return code === 'ENOENT' || code === 'ENOTDIR' ? code : null
    }
}


//realUpExist, 同realUp, 但'..'之前有一段不存在或為檔案者亦原樣回傳, 由作業系統照其規則拒絕: 供刪除、清空、複製、同步與改名, 不得因展開而讀寫或刪除作業系統到不了之資料夾
function realUpExist(p, { fs, path }) {
    let r = expand(p, { fs, path }, true)
    return r === null ? p : r.fp
}


//realUpDiff, 同realUpExist, 但依字面消去後仍為同一位置者('..'不接在連結之後)原樣回傳: 供把路徑交給使用端之函數(列舉、事件資料夾、暫存檔路徑), 其寫法只在兩者位置不同時才改變
function realUpDiff(p, { fs, path }) {
    let r = expand(p, { fs, path }, true)
    if (r === null) {
        return p
    }
    try {
        return fsRealPathCore(path.resolve(r.head), { fs, path }) === r.real ? p : r.fp
    }
    catch (err) {
        return r.fp
    }
}


export { realUp, realUpExist, realUpDiff, upCode }
export default realUp
