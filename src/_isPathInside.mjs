import { rootWin32 } from './_fsParentDir.mjs'
import { reNsUnc } from './_fsLink.mjs'


//本檔為內部使用, 不由index匯出: 判斷路徑是否嚴格位於資料夾內, 供fsSyncFolderCore之落點核對(R-FS-SYNC-PATH-01)與對外isPathInside(R-FS-INSIDE-01)


//rootKey, 路徑之根之比較鍵(依注入之path.sep所示平台語意, 同path.win32.parse、path.posix.parse之root): Windows之'/'與反斜線視為相同、不分大小寫(同path.win32.relative之比較), UNC根去尾端分隔字元('\\srv\share'與'\\srv\share\'為同一根)
function rootKey(fp, win32) {
    if (!win32) {
        return fp[0] === '/' ? '/' : ''
    }
    let r = rootWin32(fp).replace(/\//g, '\\').toLowerCase()
    if (r.startsWith('\\\\')) {
        r = r.replace(/\\+$/, '')
    }
    return r
}


//isFullRoot, 比較鍵是否為完整之根: Windows為UNC根(兩個分隔字元起首)或磁碟根('c:\'), posix為'/'; 相對路徑('')、目前磁碟之根('\')、磁碟代號而無分隔字元('c:')皆非完整之根(其實際位置依工作目錄而定)
function isFullRoot(k, win32) {
    if (!win32) {
        return k === '/'
    }
    return k.startsWith('\\\\') || /^[a-z]:\\$/.test(k)
}


//stripLongPrefix, Windows之長路徑前綴(排程第917項, dp916回饋#10): '\\?\C:\…'為'C:\…'、'\\?\UNC\srv\share\…'為'\\srv\share\…'(前綴之分隔字元'/'與反斜線皆認, UNC不分大小寫; 判準同fsRealPathCore之reNsUnc);
//  其他形式(\\?\Volume{…}\…、\\?\GLOBALROOT\…、\\.\起首之裝置命名空間, 以及缺分享名之'\\?\UNC\srv'、伺服器名為空或'.'、'?'者, 排程第1012項)原樣
//  只供對外isPathInside於Windows語意時用(fsSyncFolderCore之落點核對不經此, 其兩側同源); \\?\路徑內之'..'、'/'原為字面, 去前綴後依一般規則解析(含此類字面段之路徑於Windows不可建立)
let reLongDrive = /^[\\/]{2}\?[\\/]([A-Za-z]:[\\/][\s\S]*)$/
function stripLongPrefix(fp) {
    let m = reLongDrive.exec(fp)
    if (m) {
        return m[1]
    }
    return fp.replace(reNsUnc, '\\\\')
}


/**
 * 路徑是否嚴格位於資料夾內(不含資料夾本身)
 *
 * 根之比對: 先以注入之path.resolve解析兩路徑(與relative同一解析基準: 相對路徑依執行行程之工作目錄), 兩者之根皆完整而不同者(另一磁碟機、UNC之伺服器或分享不同、伺服器名寫成磁碟代號形之UNC)為否; 根依path.sep所示之平台語意取得(同path.parse之root)
 * 注入之path未提供resolve者以原字串取根, 只在兩者之根皆完整時比對(相對路徑、目前磁碟之根、磁碟代號而無分隔字元者交relative判定, 同未比對根之前); fsSyncFolderCore之opt.path契約本含resolve
 * 根相同(或不比對)者以注入之path.relative自root起算: 結果為空字串(同一路徑)、'..'、以'..'加path.sep起首(上層或他處)，或為絕對路徑皆為否；僅名稱以'..'起首者('..a'、'...')仍在其內
 * relative回傳非字串、isAbsolute回傳非false者無法證明在其內，回false(預設拒絕)
 *
 * @param {String} root 輸入資料夾之路徑
 * @param {String} fp 輸入目標之路徑
 * @param {Object} opt 輸入設定物件
 * @param {Object} opt.path 輸入path物件，須提供relative、isAbsolute與非空字串sep，選配resolve(供根之比對前解析)
 * @param {Boolean} [opt.includeSelf=false] 輸入同一路徑(relative為空字串)是否視為在內布林值，只有原始true生效，預設false
 * @returns {Boolean} 回傳布林值
 */
function isPathInside(root, fp, { path, includeSelf }) {
    let win32 = path.sep === '\\'
    let resolve = typeof path.resolve === 'function' ? (s) => path.resolve(s) : (s) => s
    let ka = rootKey(resolve(root), win32)
    let kb = rootKey(resolve(fp), win32)
    if (isFullRoot(ka, win32) && isFullRoot(kb, win32) && ka !== kb) {
        return false
    }
    let rel = path.relative(root, fp)
    if (rel === '' && includeSelf === true) {
        return true //同一路徑(根已比對相同)
    }
    if (typeof rel !== 'string' || rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`)) {
        return false
    }
    return path.isAbsolute(rel) === false
}


export { stripLongPrefix }
export default isPathInside
