//本檔為內部使用, 不由index匯出: Windows保留裝置名之判定, 供isFileName(opt.win32Strict)與sanitizeFileName共用同一份(排程第1005項, ws920c自isFileName抽出, 判定不變)


//reDev, Windows之保留裝置名(大小寫不分; 含COM0、LPT0與上標數字¹²³、CONIN$、CONOUT$)
let reDev = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\xB9\xB2\xB3]|lpt[0-9\xB9\xB2\xB3])$/i


//isWinDevName, 比對名稱第一個點之前、去尾端半形空格後之部分, 故'nul.txt'、'CON .x'亦屬之
//  尾端空格以迴圈去除: 正則/ +$/對「大量空格後接其他字元」之名稱為平方時間(16萬字元約8秒)
function isWinDevName(name) {
    let i = name.indexOf('.')
    let n = i < 0 ? name.length : i
    while (n > 0 && name[n - 1] === ' ') {
        n--
    }
    return reDev.test(name.slice(0, n))
}


export default isWinDevName
