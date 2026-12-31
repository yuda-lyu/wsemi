import run from './_fsGetFileHashRun.mjs'


/**
 * 後端nodejs計算檔案HASH值，opt.useSync為true時改為同步計算(回傳雜湊字串，失敗拋Error)
 *
 * 同步模式期間整個執行緒不能處理其他事(含計時器與I/O回調)，一般情況用非同步；僅供行程之exit、signal處理器等不可非同步之處使用。同步模式不支援'xxhash64'(Node之crypto.getHashes()不含，其wasm須非同步載入)，指定時拋Error，不默默改用非同步
 *
 * 給了opt.path(提供resolve)者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；未給者照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync(非同步模式讀取串流之createReadStream於用到時才檢查；沒有createReadStream而有openAsBlob者(如瀏覽器內以使用者選入之File為內容之fs)改以openAsBlob所得之Blob分塊計算，雜湊值相同且不需opt.crypto；useSync為true另須提供openSync、readSync、closeSync)；串流關閉之表示方式同fsGetFileBasicHashCore('close'事件或closed屬性)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject(同步模式為拋Error)說明字串'invalid opt.fs: must be an object providing statSync, lstatSync'(同步模式之方法清單另含openSync、readSync、closeSync；不帶輸入值)
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash(opt.type為'xxhash64'、或非同步模式之opt.fs以openAsBlob計算時不需要)；缺漏同opt.fs，reject(同步模式為拋Error)說明字串'invalid opt.crypto: must be an object providing createHash'
 * @param {Boolean} [opt.useSync=false] 輸入是否同步計算布林值，須恰為true才同步(只讀自有屬性)，給了而非布林(如'true'、1、null)或讀取拋錯者視為未給取預設false(非同步)，預設false
 * @param {String} [opt.type='sha512'] 輸入計算HASH方法字串，預設'sha512'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為'xxhash64'(同步模式不支援)或crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be \'xxhash64\' or one of crypto.getHashes()'(同步模式為拋Error，訊息為'invalid opt.type: must be one of crypto.getHashes()')(不帶輸入值)，不改用預設、先於讀檔(入口檢查)；以openAsBlob計算者之允許集合為'md5'、'sha1'、'sha256'、'sha384'、'sha512'、'xxhash64'，無效時reject說明字串'invalid opt.type: must be one of …'(列出該集合)
 * @param {Number|String} [opt.chunkSize=64*1024*1024] 輸入計算HASH方法字串為'xxhash64'時，使用切片長度，單位位元，opt類參數(有效整數，1~2^30即1024*1024*1024即1gb，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、0、負數、小數、超過上限、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設64*1024*1024(64mb)；同步模式不使用
 * @param {Boolean} [opt.debug=false] 輸入是否於chunkSize為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn，預設null
 * @param {Object} [opt.path] 選配之path物件，只用於把相對路徑轉為絕對路徑(須提供resolve，另讀sep)，見上；未給或不提供resolve者不轉換
 * @returns {Promise|String} 非同步模式(預設)回傳Promise，以createReadStream讀取者成功與失敗皆於檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該檔案或其所在之資料夾，resolve回傳檔案HASH值，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如檔案不存在為'ENOENT'；R-FS-STATEERR-01)；opt.useSync為true時回傳檔案HASH值(16進位字串)，失敗一律拋Error，其message與code同非同步之拒絕值(引數無效者沒有code，message即非同步之說明字串；例外：opt.type無效者之訊息只列crypto.getHashes()，不列同步模式不支援之'xxhash64'；opt.fs缺漏者之訊息另列同步模式所需之openSync、readSync、closeSync)。路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是檔案(連結不算檔案)時reject訊息為'invalid fp: must be an existing file'之Error，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目(裝置、具名管道等)為'EINVAL'；讀不到路徑之狀態(如無權限、開啟之檔案過多)者不當成不存在，不開啟檔案，與讀檔失敗同為訊息'operation failed (code EPERM)'而code為該系統錯誤碼之Error(R-FS-STATE-01，不帶路徑)
 * @throws {Error} 僅opt.useSync為true時：路徑無效、非檔案、相依缺漏、opt.type無效(含'xxhash64')、讀檔失敗
 * @example
 * need test in nodejs.
 *
 * //see fsGetFileHash
 *
 * //Core須由呼叫端注入fs與crypto; 非同步(預設)與同步模式之值相同
 * import fs from 'fs'
 * import crypto from 'crypto'
 * let h1 = await fsGetFileHashCore('./a.txt', { fs, crypto, type: 'sha256' })
 * let h2 = fsGetFileHashCore('./a.txt', { fs, crypto, type: 'sha256', useSync: true })
 * // h1 === h2
 *
 */
function fsGetFileHashCore(fp, opt = {}) {
    return run(fp, opt)
}


export default fsGetFileHashCore
