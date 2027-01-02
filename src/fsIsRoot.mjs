import fs from 'fs'
import path from 'path'
import isRootWith from './_fsIsRoot.mjs'


/**
 * 後端nodejs判斷路徑是否為磁碟或網路分享之根，供拒絕以整個磁碟或整個分享為對象之刪除、清空與取代
 *
 * 下列為根，回傳true：
 * ① 磁碟根：'C:\'、'C:/'、'\\?\C:\'、'\\.\C:\'；Linux、macOS為'/'
 * ② 網路分享之根：'\\伺服器\分享'、'//伺服器/分享'，及其前加'\\?\UNC\'、'\\.\UNC\'之寫法，有無尾端分隔字元皆同；只有伺服器名之'\\伺服器'不是分享之根，Node.js視為目前磁碟之資料夾
 * ③ 不帶磁碟代號之磁碟區根：'\\?\Volume{識別碼}\'、'\\?\HarddiskVolume1\'、'\\?\HarddiskVolumeShadowCopy1\'、'\\?\Harddisk0Partition1\'、'\\?\BootPartition\'、'\\?\SystemPartition\'，以及'\\?\GLOBALROOT\Device\HarddiskVolume1\'、'\\?\GLOBALROOT\Device\Harddisk0\Partition1\'；前綴為'\\.\'者、有無尾端分隔字元、大小寫與'/'之寫法皆同，不檢查該磁碟區是否存在
 * ④ 命名空間本身：'\\?\UNC'(各伺服器與分享之上層)、'\\?\GLOBALROOT'(各裝置之上層)，寫法之變化同③。兩者無法當成資料夾列出，列為根是為使以本函數拒絕刪除者一併拒絕
 * ⑤ 經'.'、'..'與重複之分隔字元化簡後為上列者，如'C:\a\..'
 * ⑥ 實際位置為上列者：連結、junction，以及掛載於資料夾之磁碟區；Linux、macOS之掛載點除非就是'/'，否則不是根
 *
 * '\\.\pipe'、'\\.\PhysicalDrive0'、'\\.\NUL'等為裝置而不是資料夾，回傳false；用於拒絕刪除等操作者須另以chkPath(fp, 'fp', { file: true })拒收，其對'\\.\'與'\\?\'起首而不是磁碟代號或網路分享者一律回傳說明字串(亦拒收以分隔字元結尾之路徑，先去除結尾者再檢查)
 *
 * 只有磁碟代號之'C:'為該磁碟之目前資料夾，相對路徑依工作目錄，皆以實際所指判定。寫法依執行平台解讀：Linux、macOS上'C:\'與'\\伺服器\分享'為一般之名稱
 *
 * 非字串、空字串、純空白、含NUL字元、不存在而寫法不是根，以及讀不到實際位置(沒有權限、網路分享無法連線等)者回傳false，不拋錯。false因此不代表「確定不是根」：用於拒絕刪除、清空、取代等操作者，須另以fsGetEntryKind確認讀得到該路徑(結果沒有error)，讀不到者亦拒絕
 *
 * 寫法已是根者不查檔案系統；其餘須查，路徑位於無法連線之伺服器者可能等候數十秒。固定使用內建fs與path
 *
 * opt.onlyText為true時只看寫法(①～⑤)，不呼叫fs之任何函數，不連線，供執行前之檢查使用；相對路徑與'C:'以工作目錄化為絕對路徑後判定。⑥之連結、junction與掛載於資料夾之磁碟區看不出來而回傳false，實際刪除前須再以預設方式判定一次
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsRoot.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.onlyText=false] 輸入是否只看寫法而不查檔案系統(見上)，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {Boolean} [opt.debug=false] 輸入opt之鍵非預期時是否輸出警告，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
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
 *     //只看寫法, 不查檔案系統
 *     console.log(fsIsRoot('/a/..', { onlyText: true }), fsIsRoot('/a', { onlyText: true }))
 *
 * }
 * test()
 * // true
 * // true
 * // false
 * // false
 * // false true
 * // true false
 *
 */
function fsIsRoot(fp, opt) {
    return isRootWith(fp, { fs, path }, opt)
}


export default fsIsRoot
