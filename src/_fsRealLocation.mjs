import get from 'lodash-es/get.js'
import { isMissing } from './_fsLink.mjs'


//本檔為內部使用, 不由index匯出: 路徑之實際位置(含尚未存在者取最近之既存上層)之單一實作, 供_fsOverlap(資料夾複製與同步之重疊判定, R-FS-OVERLAP-01)與fsRealPathCore共用(排程第920項b輪自_fsOverlap抽出, 行為不變)


//realLocation, 路徑之實際位置: 依實際操作所用之組法(path.resolve, 非同步複製之path未提供者用path.join)正規化後, 自本身往上找第一個可解析者(realpathSync.native, 無native者realpathSync); 回{ real, whole, at }, whole為本身即可解析, at為該可解析者之正規化路徑(本身或其上層, 供接回其餘段); 各層皆不存在回null; ENOENT、ENOTDIR以外之錯誤照拋
function realLocation(fp, { fs, path }) {
    let resolveReal = (p) => (typeof get(fs, 'realpathSync.native') === 'function' ? fs.realpathSync.native(p) : fs.realpathSync(p))
    let cur = typeof get(path, 'resolve') === 'function' ? path.resolve(fp) : path.join(fp)
    let whole = true
    while (true) {
        try {
            return { real: resolveReal(cur), whole, at: cur }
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


export { realLocation }
