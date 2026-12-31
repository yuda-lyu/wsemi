import fs from 'fs'
import path from 'path'
import isRootWith from './_fsIsRoot.mjs'


/**
 * 後端nodejs判斷路徑是否為磁碟或網路分享之根，供拒絕以整個磁碟或整個分享為對象之刪除、清空與取代
 *
 * 下列為根，回傳true：
 * ① 磁碟根：'C:\'、'C:/'、'\\?\C:\'、'\\.\C:\'；Linux、macOS為'/'
 * ② 網路分享之根：'\\伺服器\分享'、'//伺服器/分享'，及其前加'\\?\UNC\'、'\\.\UNC\'之寫法，有無尾端分隔字元皆同；只有伺服器名之'\\伺服器'不是分享之根，Node.js視為目前磁碟之資料夾
 * ③ 不帶磁碟代號之磁碟區根：'\\?\Volume{識別碼}\'、'\\?\GLOBALROOT\Device\HarddiskVolume1\'
 * ④ 經'.'、'..'與重複之分隔字元化簡後為上列者，如'C:\a\..'
 * ⑤ 實際位置為上列者：連結、junction，以及掛載於資料夾之磁碟區；Linux、macOS之掛載點除非就是'/'，否則不是根
 *
 * 只有磁碟代號之'C:'為該磁碟之目前資料夾，相對路徑依工作目錄，皆以實際所指判定。寫法依執行平台解讀：Linux、macOS上'C:\'與'\\伺服器\分享'為一般之名稱
 *
 * 非字串、空字串、純空白、含NUL字元、不存在而寫法不是根，以及讀不到實際位置(沒有權限、網路分享無法連線等)者回傳false，不拋錯。false因此不代表「確定不是根」：用於拒絕刪除、清空、取代等操作者，須另以fsGetEntryKind確認讀得到該路徑(結果沒有error)，讀不到者亦拒絕
 *
 * 寫法已是根者不查檔案系統；其餘須查，路徑位於無法連線之伺服器者可能等候數十秒。固定使用內建fs與path
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsRoot.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @returns {Boolean} 回傳是否為根布林值
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     console.log(fsIsRoot(path.parse(process.cwd()).root))
 *
 *     console.log(fsIsRoot('/a/..'))
 *
 *     console.log(fsIsRoot('./'))
 *
 *     console.log(fsIsRoot(''))
 *
 *     //拒絕以根為對象之刪除: 讀不到狀態者一併拒絕
 *     let canDelete = (fd) => !fsGetEntryKind(fd).error && !fsIsRoot(fd)
 *     console.log(canDelete('/'), canDelete('./_test_fsIsRoot'))
 *
 * }
 * test()
 * // true
 * // true
 * // false
 * // false
 * // false true
 *
 */
function fsIsRoot(fp) {
    return isRootWith(fp, { fs, path })
}


export default fsIsRoot
