//execProcessList、execProcessListSync共用之測試輔助(不帶.test., 不被runner抓取): 注入用之PowerShell與ps輸出


//FT, 毫秒時間戳轉FILETIME字串(1601-01-01起之100奈秒數)
let FT = (ms, extra100ns = 0) => String(BigInt(ms) * BigInt(10000) + BigInt('116444736000000000') + BigInt(extra100ns))

//codes, 字串之UTF-16碼元(逗號分隔)
let codes = (s) => Array.from({ length: s.length }, (v, i) => s.charCodeAt(i)).join(',')

//winRow, PowerShell腳本之一列
let winRow = (pid, ppid, ft, ws, cpu100ns, name) => `${pid} ${ppid} ${ft} ${ws} ${cpu100ns} ${codes(name)}`

//winOut, 完整輸出(邊界與筆數); n可覆寫END之筆數
let winOut = (rows, { via = 'api', n = rows.length, eol = '\r\n', begin = true, end = true } = {}) => {
    let ls = []
    if (begin) {
        ls.push(`WSEMI-PROCLIST-BEGIN ${via}`)
    }
    ls.push(...rows)
    if (end) {
        ls.push(`WSEMI-PROCLIST-END ${n}`)
    }
    return ls.join(eol) + eol
}

//ok, 與spawnSync同形之成功結果
let ok = (stdout) => ({ status: 0, stdout, error: null })

//PS_REAL, 實機擷取之procps(Ubuntu系映像, env LC_ALL=C ps -A -o pid=,ppid=,rss=,time=,lstart=,comm=)輸出
let PS_REAL = [
    '      1       0  1868 00:00:00 Fri Dec  4 14:25:07 2026 sh',
    '      7       1  1816 00:00:00 Fri Dec  4 14:25:07 2026 sh',
    '      8       7  1524 00:00:00 Fri Dec  4 14:25:07 2026 sleep',
    '     10       7  3952 00:00:00 Fri Dec  4 14:25:08 2026 ps',
    '',
].join('\n')


export { FT, codes, winRow, winOut, ok, PS_REAL }
