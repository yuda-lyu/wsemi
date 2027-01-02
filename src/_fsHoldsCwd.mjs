import isPathInsideCore, { stripLongPrefix } from './_isPathInside.mjs'
import { absOf, realOf, isFsFail, sameLayer } from './_pathRealOf.mjs'


//本檔為內部使用, 不由index匯出: 資料夾是否為工作目錄本身或其上層之單一實作(R-FS-PROTECTED-02), 供刪除與清空資料夾之函數(fsDeleteFolderCore、fsCleanFolderCore, 及fsDeleteFolderSafeCore所經之_fsSafe之deleteSafe)於刪除任何項目之前拒收


//MSG_CWD, 固定訊息(不帶輸入值)
let MSG_CWD = 'invalid fd: must not be the working directory or contain it'


//ANY_CWD_KEY, 令fsDeleteFolderCore不作此拒收之鍵, 為模組內之Symbol(使用端無從取得, 不是公開選項): fsSyncFolderCore移除目標多出之資料夾時附上true(目標由同步之規則決定, 失敗以系統錯誤碼回報)
const ANY_CWD_KEY = Symbol('fsAnyCwd')


//hasDeps, 判定所需之方法是否齊全; 注入之fs或path缺者(或讀取拋錯者)無從判定, 維持原行為
function hasDeps(fs, path) {
    return ['resolve', 'dirname', 'basename', 'relative', 'isAbsolute'].every((k) => typeof path[k] === 'function') &&
        typeof path.sep === 'string' && path.sep !== '' &&
        ['statSync', 'lstatSync', 'realpathSync'].every((k) => typeof fs[k] === 'function')
}


//holdsCwd, 既存之資料夾fd是否為工作目錄本身或其上層
function holdsCwd(fd, deps) {
    return holdsDir(fd, '.', deps)
}


//holdsDir, 既存之資料夾fd是否為資料夾dir本身或其上層(holdsCwd之dir為'.'即工作目錄; fsDeleteByRule另以家目錄判定); 不拋錯, 無從判定者為false; 下列以工作目錄說明
//  工作目錄取path.resolve('.'); 兩者各取實際位置(realOf: 跟進junction與符號連結、8.3短名、\\?\前綴), 依序: ①路徑規則(含同一路徑), ②工作目錄之任一層與fd為同一資料夾(dev與ino; 網路分享等實際位置之字串仍不同者)
//  實際位置取不到者以解析後之路徑代之; Windows語意另以解析後之路徑判定(工作目錄經連結進入者, 移除該連結之上層即使其路徑失效)
function holdsDir(fd, dir, { fs, path }) {
    try {
        if (!hasDeps(fs, path)) {
            return false
        }
        let isWin = path.sep === '\\'
        let real = (p) => {
            try {
                return realOf(p, fs, path)
            }
            catch (err) {
                if (isFsFail(err)) {
                    return null
                }
                throw err
            }
        }
        let holds = (a, b) => isPathInsideCore(a, b, { path, includeSelf: true })
        let a = absOf(isWin ? stripLongPrefix(fd) : fd, path.sep, path)
        let c = path.resolve(dir)
        let ra = real(a)
        let rc = real(c)
        if ((isWin || ra === null || rc === null) && holds(a, c)) {
            return true
        }
        let x = ra === null ? a : ra
        let y = rc === null ? c : rc
        return holds(x, y) || sameLayer(x, y, fs, path)
    }
    catch (err) {
        return false
    }
}


export { MSG_CWD, ANY_CWD_KEY, holdsDir }
export default holdsCwd
