import chkFsPath from './_chkFsPath.mjs'
import isFileName from './isFileName.mjs'
import safeText from './_safeText.mjs'
import getOptReader from './getOptReader.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'


//SEGMENT_OPT, 路徑之一段之規則(isFileName): 固定套Windows之嚴格規則而不依執行環境, 同一值於各平台之結果相同
let SEGMENT_OPT = Object.freeze({ platform: 'win32', win32Strict: true })


//isWritableFilePath, opt.file之判定(排程第917項, dp916回饋#11): 與寫入類fs函數之入口拒收同一判定(R-FS-PROTECTED-01之isProtectedFilePath: 以'/'或反斜線結尾、最末段為'.'或'..'、空根、磁碟根與'C:'、UNC之\\srv與分享根、\\.\起首之裝置命名空間〔含具名管道〕、\\?\起首而其後非磁碟亦非UNC者〔\\?\GLOBALROOT\…、\\?\Volume{…}\…〕、遠端具名管道), 另須最末段(以'/'與反斜線切分; 僅一段而以磁碟代號'X:'起首者去除之)為單一檔名(isFileName之Windows嚴格規則: 非Windows保留裝置名、無控制字元與<>:"|?*、尾端非點或空白)
function isWritableFilePath(v) {
    if (isProtectedFilePath(v)) {
        return false
    }
    let segs = v.split(/[\\/]/)
    let last = segs[segs.length - 1]
    if (segs.length === 1) {
        last = last.replace(/^[A-Za-z]:/, '')
    }
    return isFileName(last, SEGMENT_OPT)
}


/**
 * 檢查路徑參數或路徑之一段(檔名、資料夾名)，回傳說明字串
 *
 * 基本(各平台皆同)：須為非空字串且不含NUL字元(與fs系函數之路徑檢查同一判定)；不檢查存在與否
 * 預設收純空白字串(如'   '，經path.resolve即成為名稱為空白之資料夾)；opt.nonBlank為true時拒收(trim後為空者，含全形空白、不換行空白、U+FEFF)，訊息'invalid <name>: must be a non-blank string'，先於segment之判定
 * opt.segment為true時另須只指向上層資料夾內之一個項目：不含'/'與反斜線、不為'.'與'..'、不含控制字元(0x00~0x1F，同Windows檔名規則；DEL與C1控制字元不在此列)與<>:"|?*(冒號含磁碟機代號，如'D:')、尾端非點或空白、不為Windows保留裝置名(CON、PRN、AUX、NUL、COM0~COM9、LPT0~LPT9等，大小寫不分，含加副檔名者如'nul.txt')；判定同isFileName(v, { platform: 'win32', win32Strict: true })，固定套Windows之嚴格規則而不依執行環境，同一值於各平台之結果相同
 * opt.file為true時另須為可寫入之檔案路徑(排程第917項，與寫入類fs函數如fsWriteTextAtomic、fsCopyFileSafe之入口拒收同一判定，R-FS-PROTECTED-01)：不以'/'或反斜線結尾、最末段不為'.'或'..'、不為根(空根'\'與'/'、磁碟根'C:\'與'C:'、UNC之\\srv與分享根\\srv\share)、不為\\.\起首之裝置命名空間(含具名管道)、不為\\?\起首而其後非磁碟亦非UNC者(\\?\GLOBALROOT\…、\\?\Volume{…}\…)、不為遠端具名管道\\srv\pipe\…，且最末段(以'/'與反斜線切分；只有一段而以磁碟代號起首者如'C:a.txt'去除磁碟代號)須為單一檔名(同opt.segment之規則：非Windows保留裝置名如nul、con.txt，無控制字元與<>:"|?*，尾端非點或空白)；只依字面判定、不存取檔案系統，不檢查存在與否與權限，於segment之後判定
 * 有效回傳空字串''，無效回傳說明字串，格式依輸入規格V19：'invalid <name>: must …'，不含輸入值(K9)；本函數不拋錯(含name非字串、opt非一般物件或不可讀)
 * 訊息：非字串或空字串為'invalid <name>: must be a non-empty string'；含NUL為'invalid <name>: must not contain a NUL character'；opt.nonBlank為true而為純空白為'invalid <name>: must be a non-blank string'；opt.segment為true而非單一段為'invalid <name>: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)'；opt.file為true而非可寫入之檔案路徑為'invalid <name>: must be a file path'
 * name經淨化(控制字元、零寬與方向控制字元換成?，至多64字元)，非字串或空字串時用'value'
 * opt須為一般物件(V4)，非一般物件或不可讀時視為未給(segment為false)；opt.segment非布林時視為false(opt.debug為true時另輸出警告)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/chkPath.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入路徑或名稱
 * @param {String} [name='value'] 輸入參數名稱(用於訊息)，如'fp'、'opt.fdData'、'name'，預設'value'
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.segment=false] 輸入是否須為路徑之一段(單一檔名或資料夾名)，須為true才生效，預設false
 * @param {Boolean} [opt.nonBlank=false] 輸入是否拒收純空白字串，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {Boolean} [opt.file=false] 輸入是否須為可寫入之檔案路徑(見上)，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {Boolean} [opt.debug=false] 輸入opt之鍵非預期時是否輸出警告，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳說明字串，有效為''
 * @example
 *
 * console.log(chkPath('./data', 'opt.fdData'))
 * // => ''
 *
 * console.log(chkPath('', 'opt.fdData'))
 * // => invalid opt.fdData: must be a non-empty string
 *
 * console.log(chkPath('a\0b', 'fp'))
 * // => invalid fp: must not contain a NUL character
 *
 * console.log(chkPath('   ', 'opt.fdOut'))
 * // =>
 *
 * console.log(chkPath('   ', 'opt.fdOut', { nonBlank: true }))
 * // => invalid opt.fdOut: must be a non-blank string
 *
 * console.log(chkPath('BTCUSDT', 'name', { segment: true }))
 * // => ''
 *
 * console.log(chkPath('../x', 'name', { segment: true }))
 * // => invalid name: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)
 *
 * console.log(chkPath('nul.txt', 'name', { segment: true }))
 * // => invalid name: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)
 *
 */
function chkPath(v, name, opt) {

    //nm
    let nm = safeText(name, 64, 'value')

    //segment, nonBlank
    let rd = getOptReader('wsemi chkPath', opt)
    let segment = rd('segment', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
    let nonBlank = rd('nonBlank', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
    let file = rd('file', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true

    //基本: 非空字串且不含NUL(_chkFsPath之慣例為有效回null, 對外轉為'')
    let msg = chkFsPath(v, nm)
    if (msg !== null) {
        return msg
    }

    //nonBlank, 純空白(trim後為空; 含全形空白U+3000、不換行空白U+00A0、U+FEFF), 先於segment判定(排程第895項B6、第876項)
    if (nonBlank && v.trim() === '') {
        return `invalid ${nm}: must be a non-blank string`
    }

    //segment
    if (segment && !isFileName(v, SEGMENT_OPT)) {
        return `invalid ${nm}: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)`
    }

    //file, 可寫入之檔案路徑(排程第917項), 於segment之後
    if (file && !isWritableFilePath(v)) {
        return `invalid ${nm}: must be a file path`
    }

    return ''
}


export default chkPath
