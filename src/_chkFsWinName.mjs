import { getRule, rootWin32 } from './_fsParentDir.mjs'
import { reLocalPipe } from './_fsLink.mjs'
import isWinDevName from './_winDevName.mjs'


//本檔為內部使用, 不由index匯出: 將建立之檔案或資料夾之路徑是否含Windows上其他程式無法開啟或刪除之名稱(R-FS-WINNAME-01之單一實作)
//  Node以'\\?\'寫法呼叫系統, 'a.'、'a '、'NUL'等皆建得出同名之項目, 而檔案總管、命令列與多數程式則去除尾端之點與空白, 或指到裝置, 因而開不了也刪不掉
//  不匯入fs、path等Node內建模組(前後端共用之函數亦可匯入)


//rePrefix, 命名空間前綴'\\?\'、'\\.\'(分隔字元'/'亦可); rePrefixUnc, 其後之'UNC\'
let rePrefix = /^[\\/]{2}([.?])[\\/]+/
let rePrefixUnc = /^unc[\\/]+/i


//segsOf, 路徑之各段名稱: 去除命名空間前綴、磁碟代號、UNC之伺服器名與分享名(根之判定同path.win32.parse, 見_fsParentDir之rootWin32), 以兩種分隔字元分段並去除空段, 再只看字面消去'.'與'..'
//  '..'與其前一段皆去除, 其前沒有名稱者(根以上、相對路徑之開頭)只去除'..'本身(不是名稱, 去除或保留皆不影響判定); '\\?\'起首者不消去(各段照字面判定)
function segsOf(fp) {
    let m = rePrefix.exec(fp)
    let t = fp
    if (m !== null) {
        t = t.slice(m[0].length).replace(rePrefixUnc, '\\\\') //'\\?\UNC\伺服器\分享'還原為'\\伺服器\分享'
    }
    let root = rootWin32(t)
    let segs = t.slice(root.length).split(/[\\/]/).filter((s) => s !== '')
    if (m !== null && m[1] === '?') {
        return segs
    }
    let rs = []
    for (let s of segs) {
        if (s === '..') {
            rs.pop()
        }
        else if (s !== '.') {
            rs.push(s)
        }
    }
    return rs
}


//isBadSeg, 單一段是否為不得建立之名稱: 取第一個冒號之前之部分(其後為NTFS之資料流名稱); 以點或半形空白結尾(含整段為空白、'...')者, 或保留裝置名而不含點者('con.txt'等含副檔名者其他程式可正常開啟與刪除, 允許); 空字串、'.'、'..'不判定
function isBadSeg(seg) {
    let i = seg.indexOf(':')
    let s = i < 0 ? seg : seg.slice(0, i)
    if (s === '' || s === '.' || s === '..') {
        return false
    }
    let c = s[s.length - 1]
    return c === '.' || c === ' ' || (!s.includes('.') && isWinDevName(s))
}


//isWin32, 是否依Windows語意判定(getRule); opt.path之sep讀取拋錯者視為未給而依執行平台, 不拋錯(呼叫端有於try外判定者)
function isWin32(opt) {
    try {
        return getRule(opt).win32
    }
    catch (err) {
        return getRule({}).win32
    }
}


/**
 * 檢核將建立之檔案或資料夾之路徑，內部共用不對外(R-FS-WINNAME-01)
 *
 * 只於Windows語意(依opt.path之sep，未給者依執行平台，同fsParentDir)判定：路徑任一段以點或半形空白結尾，或為不含副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1、LPT1、CONIN$等，不分大小寫)者回傳說明字串；其他平台一律回傳null。本機具名管道('\\.\pipe\'、'\\?\pipe\'起首)整條不判定。只看字面，不查該項目是否存在
 *
 * 只供建立或寫入之目標；讀取、刪除、改名與複製之來源不得使用(既有之此類項目須能讀出、改名與刪除)
 *
 * @param {String} fp 輸入路徑字串(呼叫端已檢核為非空字串)
 * @param {String} name 輸入參數名稱字串，如'fp'、'opt.fdStorage'
 * @param {Object} [opt={}] 輸入設定物件，只讀path鍵(提供dirname函數者依其sep判定平台)
 * @returns {String|null} 回傳說明字串(不帶輸入值)，合格為null
 */
function chkFsWinName(fp, name, opt = {}) {
    if (!isWin32(opt) || reLocalPipe.test(fp)) {
        return null
    }
    return segsOf(fp).some(isBadSeg) ? `invalid ${name}: must not contain a name that is reserved on Windows or ends with a dot or space` : null
}


export default chkFsWinName
