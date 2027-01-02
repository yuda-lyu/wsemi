import isestr from './isestr.mjs'


//execSysRoot, Windows系統資料夾(環境變數SystemRoot)之單一出處; getWinSysExeBase, 系統程式絕對路徑之單一實作; 內部共用不對外(R-EXEC-ABSPATH-01; 對外為getWinSysExe)
//  用途: 起Windows內建程式(taskkill、netstat、powershell)時以此組絕對路徑, 不依PATH與工作目錄搜尋: Windows以裸名起程式時先搜父行程之工作目錄與PATH, 同名檔案(如cwd或PATH前段之taskkill.exe)會取代系統程式而被執行
//  讀取時點: 每次呼叫當下讀process.env.SystemRoot(不於載入時快取; 呼叫端要「同一次查詢用同一值」者於入口呼叫一次後沿用)
//  有效: 非空字串且為絕對之Windows路徑(磁碟機代號開頭如'C:\Windows'、'C:/Windows', 或UNC開頭如'\\srv\win'); 相對路徑(如'.'、'Windows')會使組出之程式路徑隨工作目錄而變, 與裸名同樣可被同名檔案取代, 故視為無效
//  無效(未設、空字串、非字串、相對路徑)退回'C:\Windows'(非Windows平台之測試以假platform走Windows分支時SystemRoot未設, 同此)
//  不使用injected env: fsEnsureBinsCore之tar路徑讀呼叫端注入之env(含SystemRoot/SYSTEMROOT/windir別名, 為其安全相關之選項), 與本函數讀process.env之語意不同, 故不共用
//  本檔不做I/O、不檢查資料夾是否存在(組出之路徑不存在時由spawn之ENOENT回報)
let DEF = 'C:\\Windows'
let WIN_ABS = /^(?:[A-Za-z]:[\\/]|\\\\[^\\/])/


/**
 * 取得Windows系統資料夾路徑(內部共用不對外)
 *
 * @returns {String} 回傳SystemRoot之絕對路徑字串，無效時為'C:\\Windows'；不拋錯
 */
function execSysRoot() {
    let v = process.env.SystemRoot
    return isestr(v) && WIN_ABS.test(v) ? v : DEF
}


//COM, 於System32內副檔名為.com之系統程式(其餘未帶副檔名者為.exe)
let COM = ['chcp', 'diskcomp', 'diskcopy', 'format', 'mode', 'more', 'tree']


/**
 * 組成Windows系統程式之絕對路徑(內部共用不對外)，不判平台、不檢查檔案是否存在、不拋錯
 *
 * @param {String} name 輸入程式名稱字串，可不帶副檔名(不分大小寫)，由呼叫端保證為不含路徑之有效名稱
 * @param {String} [sysRoot=execSysRoot()] 輸入系統資料夾絕對路徑字串，同一次查詢須用同一值者由呼叫端給入
 * @returns {String} 回傳程式之絕對路徑字串
 */
function getWinSysExeBase(name, sysRoot = execSysRoot()) {
    let base = name.toLowerCase().replace(/\.exe$/, '')
    let dir = base === 'powershell' ? '\\WindowsPowerShell\\v1.0' : '' //Windows PowerShell(5.1)不在System32根層
    let ext = /\.[a-z0-9]+$/i.test(name) ? '' : (COM.includes(base) ? '.com' : '.exe')
    return `${sysRoot}\\System32${dir}\\${name}${ext}`
}


export { getWinSysExeBase }
export default execSysRoot
