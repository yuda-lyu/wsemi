//本檔為內部使用, 不由index匯出: 環境變數查找之單一擁有者(getEnvValue與execCliCore之命令解析共用; 排程第895項)
//讀取拋錯(Proxy陷阱、存取器)照拋, 由呼叫端決定: getEnvValue回null, execCliCore維持原本之失敗路徑(解析中止而原樣回傳命令)


//envLookup, 回{ key, value }或null; win32為true時同名不同大小寫並存者取字典序(UTF-16碼元序)第一個(同Node之child_process: 其餘大小寫變體不傳給子行程), 否則只認名稱完全相同之自有可列舉鍵; 值為undefined者視為未設定(回null), keepUndefined為true時回{ key, value: undefined }(getEnvValue之opt.keepUndefined, 排程第917項b輪; execCliCore不給, 照前)
function envLookup(env, name, win32, keepUndefined = false) {
    let k
    if (win32) {
        let up = name.toUpperCase()
        k = Object.keys(env).sort().find((x) => x.toUpperCase() === up)
    }
    else if (Object.prototype.propertyIsEnumerable.call(env, name)) {
        k = name
    }
    if (k === undefined) {
        return null
    }
    let value = env[k]
    return value === undefined && keepUndefined !== true ? null : { key: k, value }
}


export default envLookup
