import run from './_fsGetFileHashRun.mjs'


/**
 * 後端nodejs計算檔案HASH值之同步版，注入fs版(將於下一版移除，改用fsGetFileHashCore(fp, { ...opt, useSync: true }))
 *
 * 舊名暫留(規格〈同步與非同步模式之統一〉S1)，與fsGetFileHashCore之同步模式共用同一份實作，行為不變：判定與順序同fsGetFileHashCore：路徑檢查、相依檢查、opt.type檢核、須為一般檔案(lstatSync判定，連結不算檔案)，分塊讀取整份檔案(不整份載入記憶體，大小不限)；差異為同步執行、失敗拋Error(非reject)，且不支援'xxhash64'(Node之crypto.getHashes()不含，其wasm須非同步載入)。同步期間整個執行緒不能處理其他事
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileHashSync.test.mjs Github}
 * @memberOf wsemi
 * @deprecated 將於下一版移除，改用fsGetFileHashCore(fp, { ...opt, useSync: true })
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、openSync、readSync、closeSync；缺漏拋Error('invalid opt.fs: must be an object providing …')
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash；缺漏拋Error('invalid opt.crypto: must be an object providing createHash')
 * @param {String} [opt.type='sha512'] 輸入計算HASH方法字串，預設'sha512'；安全相關opt：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串)，否則拋Error('invalid opt.type: must be one of crypto.getHashes()')，不改用預設、先於讀檔
 * @returns {String} 回傳檔案HASH值(16進位字串)
 * @throws {Error} 路徑無效(如'invalid fp: must be a non-empty string'，不帶輸入值)、非檔案('invalid fp: must be an existing file')、Node原生錯誤(固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code)
 * @example
 * need test in nodejs.
 *
 * //see fsGetFileHashSync
 *
 */
function fsGetFileHashSyncCore(fp, opt = {}) {
    return run(fp, opt, true)
}


export default fsGetFileHashSyncCore
