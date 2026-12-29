//execProcess之exec模式把陣列型args之一個元素轉為指令列文字, 使其與spawn、execFile模式之一個參數同義, 獨立成模組以便指定平台做單元測試(內部共用不對外, R-EXEC-QUOTE-01)
//  已含雙引號者視為呼叫端自行處理而原樣回傳(兩平台相同)
//  Windows(cmd.exe): 含空白或下列字元者以雙引號包住, 空字串為""; 引號前之反斜線會使該引號成為參數之內容, 故尾端連續之反斜線加倍
//    清單以真實cmd.exe逐一ASCII符號實測: &、|、<、>、^ 使執行檔收到之參數改變, 另有 ,、;、= 使批次檔把一個參數拆成兩個; ( ) 於指令群組內為語法; %名稱%於引號內仍會展開而擋不住, 包住只使展開後之內容不再被拆開或當成指令
//    換行於引號內仍結束整條指令, 包住無效, 由execProcess於啟動前拒絕(hasLineBreak)
//  其他平台(sh): 只含安全字元者原樣, 其餘(含換行)以單引號包住, 單引號內沒有任何特殊字元; 內容之單引號寫成'\''


//reWin, Windows須加引號之字元
let reWin = /[\s&|<>^()%,;=]/


//rePosixSafe, sh不需加引號之字元(全部皆屬之且非空)
let rePosixSafe = /^[A-Za-z0-9_@%+=:,./-]+$/


//quoteShellArg, 輸入原始字串與平台字串, 回傳指令列文字
function quoteShellArg(s, platform = process.platform) {
    if (s.includes('"')) {
        return s
    }
    if (platform === 'win32') {
        if (s !== '' && !reWin.test(s)) {
            return s
        }
        return `"${s.replace(/\\+$/, '$&$&')}"`
    }
    if (rePosixSafe.test(s)) {
        return s
    }
    return `'${s.replace(/'/g, `'\\''`)}'`
}


//hasLineBreak, 是否含cmd.exe無法表示之換行(LF使其後整段不執行, CR會被去除); 其他平台可置於引號內故恆為false
function hasLineBreak(s, platform = process.platform) {
    return platform === 'win32' && /[\r\n]/.test(s)
}


export { hasLineBreak }
export default quoteShellArg
