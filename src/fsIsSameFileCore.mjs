import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import readNewKey from './_optNewKey.mjs'
import { rePipe, sameFileOf, sameOfStats, statFollowOrNull, statOrNull } from './_fsLink.mjs'
import { winNameKey } from './_fsParentDir.mjs'


/**
 * 後端nodejs判斷兩路徑是否指向同一個實體檔案，供寫入前確認「寫fpB是否會毀fpA」
 *
 * 判定(R-FS-SAMEFILE-01，與fsCopyFile、fsCopyFolder、fsSyncFolder、fsMergeFiles等之內部同一檔判定為同一份實作)，依序：
 * ①fpA、fpB非字串、空字串或含NUL字元者回傳false
 * ②兩路徑經opt.path.resolve後字串相同者回傳true(不論是否存在、不取狀態；比較為字面相同，大小寫或分隔字元寫法不同者交由③判定)
 * ③任一為Windows具名管道(本機以\\.\pipe\或\\?\pipe\起首；遠端之\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…，其以'/'起首之寫法只於Windows)者回傳false，不取其狀態(取狀態即連上管道並耗用一個連線)
 * ④以{ bigint: true }取兩者之狀態(opt.followLink為true[預設]以statSync跟進連結，比對連結所指之檔，同Node之寫檔與Word皆跟進連結寫入；false以lstatSync，最末段為連結者比對連結本身)：任一不存在(ENOENT、ENOTDIR)回傳false(不存在者不可能被覆寫)；兩者皆存在且dev與ino皆相同回傳true，涵蓋大小寫不同、相對或絕對路徑、8.3短名、UNC管理分享(\\localhost\C$\…)、\\?\前綴、經junction之資料夾與硬連結；dev或ino不同回傳false
 * ⑤無法判定者回傳opt.whenUnknown(預設false)：檔案系統不提供ino(為0或缺)、取狀態拋出ENOENT與ENOTDIR以外之錯誤(如無權限)、opt.path.resolve拋錯或回傳非字串；不拋錯、不回顯路徑，需「判不出即拒」者給{ whenUnknown: true }
 * ⑥opt.missingByPath為true者，④之兩者皆不存在時改依位置判定(供寫入前比對兩個尚未建立之輸出)：各自最近之既存上層(跟進連結)為同一資料夾，且其下各段名稱相同(Windows不分大小寫，其他平台逐字元)者回傳true，否則false；一存在而另一不存在者仍為false。連根皆不存在，或名稱不同而其中一段為懸空連結(寫入會建立於他處)者為無法判定，同⑤。其他平台之檔案系統不分大小寫者(如macOS預設)，只差大小寫之兩名稱仍為false
 * 只比dev與ino：磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時判為同一檔
 * 注意：opt.followLink之預設為true，與fsIsFile、fsIsFolder之opt.followLink(預設false)不同，係依本函數之用途(寫入會跟進連結)而定
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsSameFile.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpA 輸入第一個路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {String} fpB 輸入第二個路徑字串，須為非空字串且不含NUL字元，否則回傳false
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs與path，須由呼叫端注入；只讀一般物件之自有屬性，非一般物件或不可讀時followLink、whenUnknown取預設、fs與path同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'，不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve；缺漏為相依無效，同步拋出Error(訊息為'invalid opt.path: must be an object providing resolve')
 * @param {Boolean} [opt.followLink=true] 輸入是否跟進連結比對布林值，true比對連結所指之檔，false比對連結本身，須為原始布林，非預期之輸入(含'false'、0、包裝物件)視為未給(取預設true)，預設true
 * @param {Boolean} [opt.whenUnknown=false] 輸入無法判定時之回傳布林值，須為原始布林，非預期之輸入視為未給(取預設false)，預設false
 * @param {Boolean} [opt.missingByPath=false] 輸入兩路徑皆尚不存在時是否依位置判定布林值，見⑥；決定判定結果之鍵，給了而非布林、讀取拋錯，或給了此鍵而opt非一般物件者，同步拋出Error('invalid opt.missingByPath: must be a boolean'、'invalid opt: must be a readable object')，為true而opt.path未提供dirname、basename者同步拋出相依無效；未給(undefined、null)預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.followLink、opt.whenUnknown為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，出口為opt.funLog或console.warn，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否為同一檔布林值
 * @example
 * need test in nodejs.
 *
 * //see fsIsSameFile
 *
 */
function fsIsSameFileCore(fpA, fpB, opt = {}) {
    return sameFileWith(fpA, fpB, opt, null)
}


//sameFileWith, fsIsSameFileCore與對外fsIsSameFile共用之單一實作: fixed為對外函數固定之內建{ fs, path }(不讀opt.fs、opt.path), Core為null(取opt.fs、opt.path)
function sameFileWith(fpA, fpB, opt, fixed) {

    //check, 無效路徑回false(R-FS-INVALID-PATH-01), 先於相依檢查
    if (chkFsPath(fpA, 'fpA') !== null || chkFsPath(fpB, 'fpB') !== null) {
        return false
    }

    //fs, path
    let { fs, path } = fixed !== null ? fixed : fsDepsOpt(opt, ['fs', 'path'])

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync'], path: ['resolve'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //followLink, whenUnknown(K3寬鬆: 非預期視為未給, 不拋錯; 只讀一般物件之自有屬性)
    let rd = getOptReader('wsemi fsIsSameFile', opt, { keys: ['followLink', 'whenUnknown'] })
    let followLink = rd('followLink', true, (v) => typeof v === 'boolean', 'a boolean', 'true') !== false
    let whenUnknown = rd('whenUnknown', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //missingByPath, 決定判定結果之鍵: 給了而非布林即拋錯(同isPathInside之opt.byFile); 為true者path另須提供dirname、basename
    let rm = readNewKey(opt, 'missingByPath', (v) => typeof v === 'boolean', 'a boolean')
    if (rm.err !== null) {
        throw new Error(rm.err)
    }
    let missingByPath = rm.v === true
    if (missingByPath) {
        let msgPath = chkFsDeps({ path }, { path: ['resolve', 'dirname', 'basename'] })
        if (msgPath) {
            throw new Error(msgPath)
        }
    }

    //r, 'same'、'diff'、'unknown'; 判定中任何拋錯(注入之path、fs之回傳值不合)皆為無法判定, 不拋錯
    let r = 'unknown'
    try {
        let ra = path.resolve(fpA)
        let rb = path.resolve(fpB)
        if (typeof ra !== 'string' || typeof rb !== 'string') {
            r = 'unknown' //注入之path.resolve回非字串: 無從以路徑字串判定(排程第917項外審)
        }
        else if (ra === rb) {
            r = 'same' //同一路徑字串, 不論是否存在
        }
        else if (rePipe.test(fpA) || rePipe.test(fpB)) {
            r = 'diff' //Windows具名管道不取狀態
        }
        else {
            r = sameFileOf(fpA, fpB, { fs, follow: followLink, strict: false })
            if (r === 'diff' && missingByPath) {
                r = sameMissing(ra, rb, followLink, { fs, path })
            }
        }
    }
    catch (err) {
        r = 'unknown'
    }

    if (r === 'same') {
        return true
    }
    if (r === 'diff') {
        return false
    }
    return whenUnknown
}


//sameMissing, 判為'diff'之兩路徑(已解析)皆尚不存在時之判定(opt.missingByPath): 各自最近之既存上層(跟進連結)為同一資料夾, 且其下各段名稱相同(Windows不分大小寫, 其他平台逐字元)者為'same'; 任一存在者為'diff'
//  名稱不同而其中一段為懸空連結者為'unknown': 寫入會經該連結建立於他處, 名稱比對不足以判為不同
function sameMissing(ra, rb, followLink, { fs, path }) {
    let has = (fp) => (followLink ? statFollowOrNull(fp, { fs }) : statOrNull(fp, { fs })) !== null
    if (has(ra) || has(rb)) {
        return 'diff'
    }
    let a = nearOf(ra, { fs, path })
    let b = nearOf(rb, { fs, path })
    let r = sameOfStats(a.s, b.s)
    if (a.s === null || b.s === null) {
        r = 'unknown' //連根都不存在(如沒有該磁碟), 無識別可比
    }
    if (r !== 'same') {
        return r
    }
    let key = path.sep === '\\' ? winNameKey : (s) => s
    if (a.names.length === b.names.length && a.names.every((s, i) => key(s) === key(b.names[i]))) {
        return 'same'
    }
    return a.dangling || b.dangling ? 'unknown' : 'diff'
}


//nearOf, 尚不存在之路徑p(已解析)之最近既存上層: s為其狀態(跟進連結; 至根皆不存在為null), names為其下各段名稱(由上而下), dangling為其間是否有懸空連結
function nearOf(p, { fs, path }) {
    let names = []
    let dangling = false
    for (let q = p; ;) {
        let s = statFollowOrNull(q, { fs })
        let up = path.dirname(q)
        if (s !== null || up === q) {
            return { s, names, dangling }
        }
        dangling = dangling || statOrNull(q, { fs }) !== null
        names.unshift(path.basename(q))
        q = up
    }
}


export { sameFileWith }
export default fsIsSameFileCore
