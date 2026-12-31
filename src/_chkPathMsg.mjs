import chkFsPath from './_chkFsPath.mjs'
import isFileName from './isFileName.mjs'
import safeText from './_safeText.mjs'
import { isProtectedFilePath } from './_fsProtected.mjs'
import { hasBadWinName, badCharAt, msgWinName, msgFilePath, msgBadParent, msgBadName, msgLone } from './_winNameRule.mjs'


//SEGMENT_OPT, 路徑之一段之規則(isFileName): 固定套Windows之嚴格規則而不依執行環境, 同一值於各平台之結果相同
let SEGMENT_OPT = Object.freeze({ platform: 'win32', win32Strict: true })


//isLastFileName, opt.file之最末段是否為單一檔名; opt.file(排程第917項, dp916回饋#11)與寫入類fs函數之入口拒收同一判定(R-FS-PROTECTED-01之isProtectedFilePath: 以'/'或反斜線結尾、最末段為'.'或'..'、空根、磁碟根與'C:'、UNC之\\srv與分享根、\\.\起首之裝置命名空間〔含具名管道; \\.\<磁碟>:\…依內層路徑判定〕、\\?\與\\.\以'..'退到磁碟或分享根之上者、\\?\起首而其後非磁碟亦非UNC者〔\\?\GLOBALROOT\…、\\?\Volume{…}\…〕、遠端具名管道), 另須最末段(以'/'與反斜線切分; 僅一段而以磁碟代號'X:'起首者去除之)為單一檔名(isFileName之Windows嚴格規則: 非Windows保留裝置名、無控制字元與<>:"|?*、尾端非點或空白)
function isLastFileName(v) {
    let segs = v.split(/[\\/]/)
    let last = segs[segs.length - 1]
    if (segs.length === 1) {
        last = last.replace(/^[A-Za-z]:/, '')
    }
    return isFileName(last, SEGMENT_OPT)
}


//hasBlankSeg, 路徑是否含純空白之段(trim後為空而長度大於0; 第一段先去除磁碟代號'X:'): 實際可建立名稱只有空白之資料夾, 多為組路徑時帶入空白值所致; 空段('a//b'、起首或結尾之分隔字元、UNC之前置雙分隔字元)與首尾帶空白而非全空白之段不在此列
function hasBlankSeg(v) {
    return v.replace(/^[A-Za-z]:/, '').split(/[\\/]/).some((s) => s !== '' && s.trim() === '')
}


//isWin32, opt.winName與opt.file之上層段是否依Windows語意判定: platform為字串者恰為'win32', 否則依執行平台; 取不到process(瀏覽器)者為否, 同寫檔函數未注入path時之判定(_fsParentDir之getRule)
function isWin32(platform) {
    if (typeof platform === 'string') {
        return platform === 'win32'
    }
    try {
        return globalThis.process.platform === 'win32'
    }
    catch (err) {
        return false
    }
}


/**
 * chkPath之單一實作(內部共用不對外; chkPath與getOptReader之rd.strictPath共用, 第1081項⑫)
 *
 * 之所以不放在chkPath.mjs: getOptReader需用本判定而chkPath需用getOptReader讀opt, 放在chkPath內會成為循環匯入; 故由呼叫端傳入已建立之讀取函數rd(getOptReader('wsemi chkPath', opt)之回傳), 本檔不匯入getOptReader; 受保護路徑之判定取自不匯入任何模組之_fsProtected(不取自_fsLink: 其匯入鏈經getClearPathName回到getOptReader, 且會使getOptReader之打包帶入整個_fsLink), getOptReader之靜態匯入閉包由test/getOptReaderEnumPath.test.mjs守門
 *
 * 判定與訊息見chkPath之JSDoc(R-CHKPATH-01); name於此淨化(控制字元、零寬與方向控制字元換成?, 至多nameMax字元, 非字串或空字串時用'value'); 不拋錯
 *
 * @param {*} v 輸入路徑或名稱
 * @param {*} name 輸入參數名稱(用於訊息)
 * @param {Function} rd 輸入getOptReader('wsemi chkPath', opt)之回傳(讀segment、nonBlank、file、winName、platform、wellFormed)
 * @param {Number} [nameMax=64] 輸入參數名稱至多取之字元數, 預設64(chkPath所用); rd.strictPath之名稱已各自截斷, 給較大者
 * @returns {String} 回傳說明字串, 有效為''
 */
function chkPathMsg(v, name, rd, nameMax = 64) {

    //nm
    let nm = safeText(name, nameMax, 'value')

    //segment, nonBlank, file, winName, platform, wellFormed
    let segment = rd('segment', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
    let nonBlank = rd('nonBlank', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
    let file = rd('file', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
    let winName = rd('winName', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true
    let platform = rd('platform', null, (x) => typeof x === 'string', 'a string', 'the current platform')
    let wellFormed = rd('wellFormed', false, (x) => typeof x === 'boolean', 'a boolean', 'false') === true

    //基本: 非空字串且不含NUL(_chkFsPath之慣例為有效回null, 對外轉為'')
    let msg = chkFsPath(v, nm)
    if (msg !== null) {
        return msg
    }

    //lone, wellFormed, 孤立之代理碼元(路徑交給外部程式時無法轉為合法之編碼)
    let lone = wellFormed || file ? msgLone(v, nm) : null
    if (wellFormed && lone !== null) {
        return lone
    }

    //nonBlank, 純空白(trim後為空; 含全形空白U+3000、不換行空白U+00A0、U+FEFF), 先於segment判定(排程第895項B6、第876項)
    if (nonBlank && v.trim() === '') {
        return `invalid ${nm}: must be a non-blank string`
    }

    //nonBlank, 任一段為純空白者('./  '、'a/ /b'、'C:  ')同樣拒收
    if (nonBlank && hasBlankSeg(v)) {
        return `invalid ${nm}: must not contain a blank path segment`
    }

    //segment
    if (segment && !isFileName(v, SEGMENT_OPT)) {
        return `invalid ${nm}: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)`
    }

    //file, 可寫入之檔案路徑(排程第917項), 於segment之後; 次序同寫檔函數之入口: 受保護路徑、孤立之代理碼元(兩者同一判定, R-FS-WINNAME-01規則8)、最末段之名稱
    if (file && isProtectedFilePath(v)) {
        return msgFilePath(nm)
    }
    if (file && lone !== null) {
        return lone
    }
    if (file && !isLastFileName(v)) {
        return msgFilePath(nm)
    }

    //winName, 各段皆不為Windows上其他程式無法開啟或刪除之名稱(與寫檔函數之拒收同一判定與訊息, R-FS-WINNAME-01), 於file之後
    if (winName && isWin32(platform) && hasBadWinName(v)) {
        return msgWinName(nm)
    }

    //file, winName, Windows語意下上層各段不含控制字元與<>:"|?*(此類資料夾無從建立); 其他平台為合法名稱故不判定; 排在最後使原已被拒收者之訊息不變
    //  winName另判定最末段(寫檔函數與建立資料夾之函數皆拒收, 先於上層各段; R-CHKPATH-01規則6): 不知該路徑為檔案或資料夾, 故用不分種類之訊息; 給file者最末段已於上方判定
    if ((file || winName) && isWin32(platform)) {
        let at = badCharAt(v)
        if (winName && at.last) {
            return msgBadName(nm)
        }
        if (at.parent) {
            return msgBadParent(nm)
        }
    }

    return ''
}


export default chkPathMsg
