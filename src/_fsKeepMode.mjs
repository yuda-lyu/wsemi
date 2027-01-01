import { statOrNull, fileId } from './_fsLink.mjs'


//本檔為內部使用, 不由index匯出
//以暫存檔改名取代既有一般檔者, 沿用原檔之權限位元(R-FS-ATOMIC-05之單一擁有者): 原子寫入家族(_fsWriteAtomic)與下載就位(fsDownloadFileCore、fsDownloadFileVerifyCore)共用


//CODES_BROKEN, 取連結所指之狀態得此類錯誤碼者為懸空(ENOENT、ENOTDIR)或互相指向(ELOOP)之連結: 沒有可沿用之檔
let CODES_BROKEN = ['ENOENT', 'ENOTDIR', 'ELOOP']


//followOrNull, 跟進連結之狀態; 不存在、懸空與互相指向之連結為null, 其他錯誤照拋
function followOrNull(fp, fs) {
    try {
        return fs.statSync(fp)
    }
    catch (err) {
        if (err !== null && err !== undefined && CODES_BROKEN.includes(err.code)) {
            return null
        }
        throw err
    }
}


//modeToKeep, 取代既有一般檔時沿用之權限位元(0o000~0o777; setuid、setgid、sticky不沿用), 供暫存檔以之建立(R-FS-ATOMIC-05): 只於非Windows語意(Windows之mode只反映唯讀屬性, 維持現行; 依path.sep判定, 未給path者依執行平台);
//  目標不存在、不是一般檔或狀態未給mode(注入之fs)者為null(新檔維持預設); 讀不到狀態者拋原錯誤(R-FS-STATE-01): 不得因讀不到而改以預設之較寬權限寫入
//  followLink為true者, 目標為連結時以所指之檔為準(就位取代連結本身者用: 原本經該路徑讀到之檔之權限不得放寬), 懸空與互相指向者為null
function modeToKeep(tar, { fs, path, followLink = false }) {
    let sep = path ? path.sep : undefined
    if (typeof sep === 'string' ? sep === '\\' : typeof process !== 'undefined' && process.platform === 'win32') {
        return null
    }
    let s = followLink ? followOrNull(tar, fs) : statOrNull(tar, { fs })
    if (s === null || typeof s.mode !== 'number' || !s.isFile()) { //先看mode: 注入之fs之狀態可能只有所需之方法
        return null
    }
    return s.mode & 0o777
}


//setFdMode, 以本次排他建立之檔之描述子設定權限位元(補回建立時被umask拿掉者): 描述子為本次所開, 不經路徑故不會改到他檔; 設不了(不支援、注入之fs未提供fchmodSync)者維持建立時之權限
function setFdMode(fd, mode, fs) {
    try {
        fs.fchmodSync(fd, mode)
    }
    catch (err) {}
}


//applyMode, 建立暫存檔時被umask拿掉之權限位元補回, 使之恰為mode(R-FS-ATOMIC-05): 建立即帶mode(只會較窄, 不先寬後窄), 此處只在少了位元時經描述子設定;
//  以O_NOFOLLOW開啟且只改本次建立者(描述子之識別同id, 且只有一個名稱), 暫存名被換成連結或他檔之硬連結者不改到他檔; 狀態以描述子取得, 不另對暫存名取狀態;
//  設不了(檔案系統不支援、開啟失敗、注入之fs未提供constants、openSync、fstatSync、fchmodSync、closeSync)照常寫入, 權限維持建立時者; 沿用之權限不含擁有者讀寫位元而被umask拿掉位元者(非root開啟不了)亦同
//  modeNow為暫存檔現有之權限位元(供選擇開啟方式), 預設同mode
function applyMode(tmp, mode, id, fs, modeNow = mode) {
    if (id === null || typeof fs.closeSync !== 'function') { //無識別者認不出是否本次建立者; 不能關閉者不開啟
        return
    }
    try {
        let c = fs.constants
        let fd = fs.openSync(tmp, c.O_NOFOLLOW | ((modeNow & 0o400) !== 0 ? c.O_RDONLY : c.O_WRONLY))
        try {
            let t = fs.fstatSync(fd, { bigint: true })
            if (fileId(t) === id && Number(t.nlink) === 1 && (Number(t.mode) & 0o777) !== mode) {
                fs.fchmodSync(fd, mode)
            }
        }
        finally {
            fs.closeSync(fd)
        }
    }
    catch (err) {}
}


export {
    modeToKeep,
    setFdMode,
    applyMode
}
