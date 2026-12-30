import { getRule } from './_fsParentDir.mjs'
import { hasBadWinName, msgWinName, msgLone, msgBadChar } from './_winNameRule.mjs'


//本檔為內部使用, 不由index匯出: 將建立之檔案或資料夾之路徑能否如字面建立(R-FS-WINNAME-01; 字面判定與訊息之單一實作為_winNameRule, 本檔加上平台之判定): 孤立之代理碼元、Windows上其他程式無法開啟或刪除之名稱、Windows不允許於名稱之字元
//  Node以'\\?\'寫法呼叫系統, 'a.'、'a '、'NUL'等皆建得出同名之項目, 而檔案總管、命令列與多數程式則去除尾端之點與空白, 或指到裝置, 因而開不了也刪不掉
//  不匯入fs、path等Node內建模組(前後端共用之函數亦可匯入)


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
 * 依序判定，不合者回傳說明字串：
 * 一、各平台：含孤立之代理碼元(系統以U+FFFD取代，兩個不同之路徑可落在同一檔)
 * 二、Windows語意(依opt.path之sep，未給者依執行平台，同fsParentDir)：路徑任一段以點或半形空白結尾，或為不含副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1、LPT1、CONIN$等，不分大小寫)
 * 三、Windows語意：路徑任一段含控制字元或<>:"|?*(磁碟代號、UNC之伺服器名與分享名、'\\?\'前綴除外)
 * 本機具名管道('\\.\pipe\'、'\\?\pipe\'起首)只判定第一項。只看字面，不查該項目是否存在
 *
 * 只供建立或寫入之目標；讀取、刪除、改名與複製之來源不得使用(既有之此類項目須能讀出、改名與刪除)
 *
 * @param {String} fp 輸入路徑字串(呼叫端已檢核為非空字串)
 * @param {String} name 輸入參數名稱字串，如'fp'、'opt.fdStorage'
 * @param {Object} [opt={}] 輸入設定物件，只讀path鍵(提供dirname函數者依其sep判定平台)
 * @param {Boolean} [isFolder=false] 輸入路徑是否為資料夾布林值，只影響最末段含不允許之字元者之訊息(見msgBadChar)，預設false
 * @returns {String|null} 回傳說明字串(不帶輸入值)，合格為null
 */
function chkFsWinName(fp, name, opt = {}, isFolder = false) {
    let lone = msgLone(fp, name)
    if (lone !== null || !isWin32(opt)) {
        return lone
    }
    return hasBadWinName(fp) ? msgWinName(name) : msgBadChar(fp, name, isFolder)
}


export default chkFsWinName
