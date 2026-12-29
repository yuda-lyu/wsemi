import get from 'lodash-es/get.js'
import fsRealPathCore from './fsRealPathCore.mjs'


//本檔為內部使用, 不由index匯出: posix路徑內'..'之展開(R-FS-OVERLAP-01規則6)
//  posix之作業系統由左而右逐段解析, 連結之後之'..'為其所指處之上層; path.resolve與path.join則先依字面消去, 兩者位置不同
//  複製與同步於列舉用前者、組各項目之路徑用後者, 故於入口先展開, 使判定與其後之全部操作為同一位置


//reUp, 含'..'之一段
let reUp = /(^|\/)\.\.(\/|$)/


//realUp, 把p自起首至最後一個'..'為止之部分換成實際位置, 其後各段照寫法接上(最末段為連結者不跟進, 仍指該連結本身)
//  只在path.sep為'/'且p含'..'時處理, 其餘(含Windows, 其由系統先依字面消去)與無法取得實際位置者原樣回傳; 不拋錯
function realUp(p, { fs, path }) {
    try {
        if (get(path, 'sep') !== '/' || !reUp.test(p)) {
            return p
        }
        let segs = p.split('/')
        let n = segs.lastIndexOf('..') + 1
        let real = fsRealPathCore(segs.slice(0, n).join('/'), { fs, path })
        return real === null ? p : path.join(real, ...segs.slice(n))
    }
    catch (err) {
        return p
    }
}


export { realUp }
export default realUp
