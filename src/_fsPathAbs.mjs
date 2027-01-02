//本檔為內部使用, 不由index匯出: 路徑於呼叫當時定案為絕對路徑(R-FS-CWD-01)
//  串流於下一輪事件才開檔、posix之非同步fs函數於執行緒池輪到時才由系統解析相對路徑, 計時器與事件更晚; 呼叫端於其間切換工作目錄者, 相對路徑會指到另一個項目
//  不匯入任何模組(可由瀏覽器端之函數匯入), path由呼叫端傳入


//RAW, 不轉換之path物件之登記, 見rawPathOf
let RAW = new WeakSet()


//COPY, 各path物件對應之不轉換者, 每個只建一次
let COPY = new WeakMap()


//platformPath, 執行平台之path模組: 供前後端皆可用之函數, 以process.getBuiltinModule取得而不靜態匯入Node內建模組(瀏覽器打包可匯入), 取不到者為null
function platformPath() {
    try {
        return globalThis.process.getBuiltinModule('path')
    }
    catch (err) {
        return null
    }
}


//rawPathOf, 與所給path相同方法之另一物件, 以之呼叫fsPathAbs者一律原樣回傳: 供使用端自給fs而未給path者(虛擬檔案系統沒有工作目錄, 相對路徑為其自己之鍵名)
//  以path物件本身辨識, 使內部函數把path逐層傳下時仍不轉換
function rawPathOf(path) {
    let r = COPY.get(path)
    if (r === undefined) {
        r = { ...path }
        COPY.set(path, r)
        RAW.add(r)
    }
    return r
}


//canPathAbs, 是否得以path轉換: 沒有resolve函數(未給path、只給部分方法)、sep不是'/'或反斜線(不知其平台語意: 於posix逕以resolve轉換會先消去連結之後之'..'而指到另一處)與rawPathOf所建者否; 不拋錯
function canPathAbs(path) {
    try {
        return !RAW.has(path) && typeof path.resolve === 'function' && (path.sep === '/' || path.sep === '\\')
    }
    catch (err) {
        return false
    }
}


//absOf, 供判定實際位置之絕對路徑(排程第917項外審): Windows語意(sep為反斜線)經path.resolve('..'本即依字面消去: Win32之路徑正規化於解析連結之前);
//  posix語意之'..'由檔案系統解析(連結之後之'..'為所指處之上層, 不先以字面消去而改變落點): 絕對路徑原樣, 相對路徑接於工作目錄(path.resolve('.'))之後
function absOf(x, sep, pm) {
    if (sep === '\\') {
        return pm.resolve(x)
    }
    if (pm.isAbsolute(x)) {
        return x
    }
    let c = pm.resolve('.')
    return c.endsWith('/') ? c + x : `${c}/${x}`
}


//reFullWin, Windows之完整路徑: 磁碟代號加分隔字元, 或兩個分隔字元後接兩段名稱(UNC、\\?\、具名管道; 同fsGetAbsPath); 'C:a'、'\a'與沒有分享名之'\\a'仍依目前資料夾或目前磁碟
let reFullWin = /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/])/

//rePipeBs, 以反斜線起首之Windows具名管道寫法(判準同_fsLink之rePipe於各平台皆認者: \\.\pipe\、\\?\pipe\、\\伺服器\pipe\、\\?\UNC\伺服器\pipe\; 本檔不匯入任何模組故另寫): 於posix接上工作目錄後即認不出為管道
let rePipeBs = /^\\[\\/](?:[.?][\\/](?:unc[\\/](?![.?](?:[\\/]|$))[^\\/]+[\\/]+)?|(?![.?][\\/])[^\\/]+[\\/]+)pipe[\\/]/i

//reDotSeg, 含'.'或'..'之段
let reDotSeg = /(?:^|\/)\.\.?(?:\/|$)/


/**
 * 檔案或資料夾路徑轉為呼叫當時之絕對路徑，指向之項目與作業系統於呼叫當時解析原字串者相同
 *
 * 呼叫端須先檢測路徑有效(空字串經path.resolve即為工作目錄)。已為絕對路徑者與Windows具名管道寫法(不分平台)原樣；尾端之分隔字元保留(指定須為資料夾)；posix之路徑含'..'者只接於工作目錄之後而不以字面消去(連結之後之'..'為所指處之上層)。
 * 不能轉換(見canPathAbs)、path之方法拋錯(如posix之工作目錄已被刪除)或未得字串者原樣回傳，由其後之檔案操作回報；不拋錯
 *
 * @param {String} fp 輸入路徑字串
 * @param {Object} path 輸入path物件，須提供resolve與sep
 * @returns {String} 回傳絕對路徑，不能轉換者為原字串
 */
function fsPathAbs(fp, path) {
    if (typeof fp !== 'string' || !canPathAbs(path)) {
        return fp
    }
    try {
        let r = null
        if (path.sep === '/') {
            if (fp.startsWith('/') || rePipeBs.test(fp)) {
                return fp
            }
            let s = fp.replace(/^(?:\.\/+)+/, '')
            r = s === '' || s.endsWith('/') || reDotSeg.test(s) ? absOf(fp, '/', path) : path.resolve(fp)
        }
        else {
            if (reFullWin.test(fp)) {
                return fp
            }
            r = path.resolve(fp)
            if (/[\\/]$/.test(fp) && !/[\\/]$/.test(r)) {
                r += path.sep
            }
        }
        return typeof r === 'string' && r !== '' ? r : fp
    }
    catch (err) {
        return fp
    }
}


export { platformPath, rawPathOf, canPathAbs, absOf }
export default fsPathAbs
