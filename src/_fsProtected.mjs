//受保護路徑之字面判定, 內部共用不對外(R-FS-PROTECTED-01之單一實作; 自_fsLink移出而由_fsLink再匯出, 第1081項⑫: getOptReader之rd.strictPath經_chkPathMsg用isProtectedFilePath, 而_fsLink之匯入鏈經getClearPathName回到getOptReader, 留在_fsLink內會成循環匯入並使getOptReader之打包帶入整個_fsLink; 本檔不匯入任何模組)


//isProtectedPath, 不得被刪除、移開或取代之路徑(R-FS-PROTECTED-01; 只依字面判定, 不查狀態、不依opt.path: '/'與反斜線兩種分隔字元之解讀取聯集):
//  空根('\'、'/')、磁碟根與磁碟相對之'C:'、'C:\'、'C:.'、'C:..'; UNC之\\srv與\\srv\share(含'/'寫法與尾端分隔字元); \\.\起首之裝置命名空間(含具名管道);
//  \\?\起首者: 其後為磁碟('\\?\C:\…')或UNC('\\?\UNC\srv\share\…')者依其內層路徑判定, 其餘形式(\\?\Volume{…}\…等)一律受保護; 遠端具名管道\\srv\pipe\…; 最末段為'.'或'..'
//  受保護者之絕對寫法(如'.'所在之資料夾以其絕對路徑表示)照常, 字面判定之限制
function isProtectedPath(fp) {
    let t = fp.replace(/[\\/]+$/, '')
    if (t === '' || /^[A-Za-z]:(\.{1,2})?$/.test(t)) {
        return true
    }
    let m = /^[\\/]{2}([.?])[\\/]+([\s\S]*)$/.exec(fp) //後綴含換行等任何字元(.不匹配換行, 原寫法使含換行之裝置路徑落入一般UNC判定而漏判; 774b外審sol R08)
    if (m) {
        if (m[1] === '.') {
            return true
        }
        let rest = m[2]
        if (/^[A-Za-z]:([\\/]|$)/.test(rest)) {
            return isProtectedPath(rest)
        }
        if (/^unc[\\/]/i.test(rest)) {
            let inner = rest.slice(4)
            if (/^[.?][\\/]/.test(inner)) {
                return true //'\\?\UNC\?\…'、'\\?\UNC\.\…': 內層又為命名空間前綴, 非有效之UNC; 不再遞迴(重疊之前綴原可遞迴至堆疊溢位而拋RangeError, 排程第917項外審)
            }
            return isProtectedPath('\\\\' + inner)
        }
        return true
    }
    if (/^[\\/]{2}[^\\/]/.test(t)) {
        let segs = t.slice(2).split(/[\\/]+/)
        if (segs.length <= 2 || segs[1].toLowerCase() === 'pipe') {
            return true
        }
    }
    let last = t.split(/[\\/]/).pop()
    return last === '.' || last === '..'
}


//isProtectedFilePath, 以檔案路徑為輸入而會刪除、覆寫、建立、改名或讀取之函數於入口之拒收判定(R-FS-PROTECTED-01之單一實作; 站點全集見規則帳本): isProtectedPath, 或以'/'或反斜線結尾者
//  Windows之lstat、開檔、讀取與刪除皆把'a.txt/'當成a.txt, posix之'link/'解析至指向處; 只依字面、兩種分隔字元之解讀取聯集(posix名稱以反斜線結尾之檔亦拒收)
//  拒收訊息一律'invalid <參數名>: must be a file path'(不依存在與否、不依opt), 由各站點組出
function isProtectedFilePath(fp) {
    return isProtectedPath(fp) || /[\\/]$/.test(fp)
}


export { isProtectedPath, isProtectedFilePath }
