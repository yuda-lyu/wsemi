import { realPathWith } from './fsRealPathCore.mjs'
import { statFollowOrNull, sameOfStats } from './_fsLink.mjs'
import { segsOf } from './_winNameRule.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//本檔為內部使用, 不由index匯出: 路徑是否為磁碟或網路分享之根之單一實作(R-FS-ROOT-01), 對外為fsIsRoot; fs與path由呼叫端傳入(測試以替身給予, 不對真正之根或網路位址操作)
//  根之切分用_winNameRule之segsOf(與寫檔函數之名稱判定同一份), 實際位置用fsRealPath之realPathWith
//  刪除與改名類函數之入口拒收(_fsProtected之isProtectedPath)只依字面且範圍較廣(另含'C:'、'\\伺服器'、裝置路徑、最末段為'.'或'..'), 用途為拒收而不是判定根, 故不改用本檔


//reVolume, 不帶磁碟代號之磁碟區根, 皆以'\\?\'或'\\.\'起首: 'Volume{識別碼}'、'HarddiskVolume1'與其陰影複製'HarddiskVolumeShadowCopy1'、'Harddisk0Partition1'、開機磁碟區'BootPartition'、系統磁碟區'SystemPartition', 及前三種裝置於'GLOBALROOT\Device\'下之寫法
//  分割區編號0為整個磁碟之裝置(同'PhysicalDrive0'), 不是資料夾, 不列入
//reSpace, 命名空間本身: '\\?\UNC'(各伺服器與分享之上層)、'\\?\GLOBALROOT'(各裝置之上層)
let reVolume = /^\\\\[?.]\\(?:Volume\{[^\\]*\}|(?:GLOBALROOT\\Device\\)?HarddiskVolume[^\\]*|(?:GLOBALROOT\\Device\\Harddisk\d+\\|Harddisk\d+)Partition[1-9]\d*|(?:Boot|System)Partition)\\?$/i
let reSpace = /^\\\\[?.]\\(?:UNC|GLOBALROOT)\\?$/i


//isRootText, 絕對路徑p(已由path.resolve化簡)之寫法是否為根: posix為'/', Windows為去除命名空間前綴、磁碟代號、UNC之伺服器名與分享名後沒有任何一段者, 或磁碟區之根、命名空間本身
function isRootText(p, path) {
    return path.sep === '\\' ? segsOf(p, true).length === 0 || reVolume.test(p) || reSpace.test(p) : p === '/'
}


//isMountedRoot, 實際位置real(寫法不是根)是否為掛載於他處之根: 與所在之根為同一資料夾(posix之bind掛載), 或於Windows與其上層不在同一磁碟區(磁碟區掛載於資料夾而無磁碟代號, 實際位置仍為該資料夾)
//  posix不比對上層: 其掛載點甚多(如/home), 不是根
function isMountedRoot(real, { fs, path }) {
    let statOf = (p) => statFollowOrNull(p, { fs })
    let s = statOf(real)
    if (s === null) {
        return false
    }
    if (path.sep !== '\\') {
        return sameOfStats(s, statOf('/')) === 'same'
    }
    let up = statOf(path.dirname(real))
    return up !== null && s.dev !== up.dev
}


/**
 * 路徑是否為磁碟或網路分享之根，內部共用不對外，判定見fsIsRoot；不拋錯
 *
 * 先只看寫法(不查檔案系統)，不是根者才取實際位置；opt.onlyText為true時只看寫法，不呼叫fs之任何函數
 *
 * @param {*} fp 輸入路徑
 * @param {Object} dep 輸入{ fs, path }：fs須提供realpathSync、lstatSync、readlinkSync、statSync，path須提供resolve、dirname、basename、join與sep
 * @param {Object} [opt] 輸入設定物件，同fsIsRoot之opt，未給者不建立讀取器
 * @returns {Boolean} 回傳是否為根布林值
 */
function isRootWith(fp, { fs, path }, opt) {
    if (typeof fp !== 'string' || fp.trim() === '' || fp.includes('\u0000')) {
        return false
    }
    let onlyText = opt !== undefined && getOptReader('wsemi fsIsRoot', opt).bol('onlyText', false)
    try {
        let bText = isRootText(path.resolve(fp), path)
        if (bText || onlyText) {
            return bText
        }
        let real = realPathWith(fp, {}, { fs, path })
        return real !== null && (isRootText(path.resolve(real), path) || isMountedRoot(real, { fs, path }))
    }
    catch (err) {
        return false //讀不到狀態
    }
}


export default isRootWith
