//Windows子程序工作目錄過長之單一判定(R-EXEC-FAIL-01規則18), 供_execSpawnError(execProcess、execCli、execCliSession)與fsEnsureBinsCore共用
//  Windows以過長之工作目錄起子程序時回ENOENT, 與「找不到可執行檔」同碼而訊息指向執行檔, 故須另行判定


//CWD_MAX, 工作目錄之長度上限(字元): MAX_PATH 260扣除結尾之反斜線與NUL; 2026-12-29與2026-12-30實測258可、259起ENOENT; tar.exe進入解壓夾之上限亦同
let CWD_MAX = 258


//isWinCwdLong, 工作目錄(非空字串)是否長於上限; 只看長度不讀檔, 是否為Windows由呼叫端先判定; path由呼叫端給(只用其resolve): 本檔不匯入Node內建模組, 供fs*Core使用
//  以「整理前」之長度計: Windows不先消去結尾分隔符號、.與.., 實測解析後250字元而含..致全長306字元者仍為ENOENT; 相對路徑以目前工作目錄接上後計
//  \foo與C:foo一類只差磁碟代號或目前目錄者, 以path.resolve之結果補足, 故取兩者較長者
function isWinCwdLong(cwd, path) {
    let n = cwd.length
    if (!/^([A-Za-z]:)?[\\/]/.test(cwd)) {
        let base = path.resolve('')
        n += base.length + (/[\\/]$/.test(base) ? 0 : 1)
    }
    return Math.max(n, path.resolve(cwd).length) > CWD_MAX
}


export { CWD_MAX, isWinCwdLong }
