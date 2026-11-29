import { rootWin32 } from './_fsParentDir.mjs'


//本檔為內部使用, 不由index匯出: 判斷路徑是否嚴格位於資料夾內, 供fsSyncFolderCore之落點核對(R-FS-SYNC-PATH-01)與對外isPathInside(R-FS-INSIDE-01)


//rootKey, 路徑之根之比較鍵(依注入之path.sep所示平台語意, 同path.win32.parse、path.posix.parse之root): Windows之'/'與反斜線視為相同、不分大小寫(同path.win32.relative之比較), UNC根去尾端分隔字元('\\srv\share'與'\\srv\share\'為同一根); 磁碟代號之有無分隔字元('C:'為該磁碟之目前資料夾, 'C:\'為磁碟根)、相對路徑('')與絕對路徑皆為不同之根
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


/**
 * 路徑是否嚴格位於資料夾內(不含資料夾本身)
 *
 * 兩路徑之根不同者(另一磁碟機、UNC之伺服器或分享不同、相對路徑對絕對路徑、磁碟代號之有無分隔字元)為否: 根依path.sep所示之平台語意取得(同path.parse之root)
 * 根相同者以注入之path.relative自root起算: 結果為空字串(同一路徑)、'..'、以'..'加path.sep起首(上層或他處)，或為絕對路徑皆為否；僅名稱以'..'起首者('..a'、'...')仍在其內
 * relative回傳非字串、isAbsolute回傳非false者無法證明在其內，回false(預設拒絕)
 *
 * @param {String} root 輸入資料夾之絕對路徑
 * @param {String} fp 輸入目標之絕對路徑
 * @param {Object} opt 輸入設定物件
 * @param {Object} opt.path 輸入path物件，須提供relative、isAbsolute與非空字串sep
 * @returns {Boolean} 回傳布林值
 */
function isPathInside(root, fp, { path }) {
    let win32 = path.sep === '\\'
    if (rootKey(root, win32) !== rootKey(fp, win32)) {
        return false
    }
    let rel = path.relative(root, fp)
    if (typeof rel !== 'string' || rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`)) {
        return false
    }
    return path.isAbsolute(rel) === false
}


export default isPathInside
