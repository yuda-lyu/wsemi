import readNewKey from './_optNewKey.mjs'
import foldFileName from './foldFileName.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { getRule } from './_fsParentDir.mjs'


//本檔為內部使用, 不由index匯出: fsCleanFolder(Core)之opt.keeps(R-FS-CLEAN-KEEPS-01)之讀取與比對


//DESC, opt.keeps之有效值
let DESC = `an array of single names without path separators, not '.' or '..'`


//readKeeps, 讀取opt.keeps一次, 回傳{ err, names }: 未給(無此自有鍵或值為undefined)者names為null, 無效者err為固定詞彙之訊息(不帶輸入值), 有效者names為當下之副本
//  刪除類函數之保留清單: 給了而無效者不得視為未給(會刪除原要保留者), null亦然(值為null代表呼叫端自己都不明)
//  各元素只讀一次而檢測之值即使用之值; 空位與分隔字元('/'與反斜線, 不分平台: 名稱內之反斜線多為誤給之Windows路徑)皆無效
function readKeeps(opt) {
    let names = null
    let check = (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        let ts = []
        let n = v.length
        for (let i = 0; i < n; i++) {
            let s = v[i]
            if (typeof s !== 'string' || s === '' || s === '.' || s === '..' || /[\\/\0]/.test(s)) {
                return false
            }
            ts.push(s)
        }
        names = ts
        return true
    }
    let { err } = readNewKey(opt, 'keeps', check, DESC, true)
    return { err, names: err === null ? names : null }
}


//isWin, 是否依Windows語意: 依path之sep, 未提供者依執行平台(getRule於path沒有dirname時不看sep)
function isWin(path) {
    return typeof path.sep === 'string' ? path.sep === '\\' : getRule({ path }).win32
}


//chkKeepNames, Windows語意下檢測names有無不可能存在於磁碟之名稱(尾端為點或空白、保留裝置名、含冒號等字元), 回傳固定詞彙之訊息, 沒有者回傳null
//  此類名稱必為誤給, 視為「不存在而不算錯」會清除原要保留之項目
function chkKeepNames(names, { path }) {
    if (names === null || !isWin(path)) {
        return null
    }
    let rule = { path: { dirname: (p) => p, sep: '\\' } } //chkFsWinName只看有無dirname與sep之值, 平台已由isWin判定
    let bad = names.some((n) => n.includes(':') || chkFsWinName(n, 'opt.keeps', rule) !== null) //冒號另判: 'C:'於字面判定為磁碟代號而不拒收
    return bad ? 'invalid opt.keeps: must not contain a name that is not allowed on Windows' : null
}


//genIsKept, 回傳(name)=>Boolean: name是否在names內; names為null者恆為false
//  比對鍵: Windows語意(依opt.path之sep, 未提供者依執行平台)以foldFileName(不分大小寫); macOS預設之檔案系統不分大小寫亦不分組合形式, 故另先轉為NFC; 其他平台逐字元
//  兩名稱鍵相同而磁碟上為兩項者兩項皆保留(寧可多保留, 不可誤刪)
function genIsKept(names, { path }) {
    if (names === null) {
        return () => false
    }
    let key = (s) => s
    if (isWin(path)) {
        key = foldFileName
    }
    else if (typeof process !== 'undefined' && process.platform === 'darwin') {
        key = (s) => foldFileName(s.normalize('NFC'))
    }
    let ks = new Set(names.map((s) => key(s)))
    return (name) => ks.has(key(name))
}


export { readKeeps, chkKeepNames, genIsKept }
