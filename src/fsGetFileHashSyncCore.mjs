import get from 'lodash-es/get.js'
import fsIsFileCore from './fsIsFileCore.mjs'
import { fsErrSan } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import chkHashType from './_chkHashType.mjs'


//CHUNK, 每次讀取之位元組數: 分塊更新雜湊, 大檔不整份載入記憶體
let CHUNK = 1024 * 1024


/**
 * 後端nodejs計算檔案HASH值之同步版，注入fs版
 *
 * 判定與順序同fsGetFileHashCore：路徑檢查、相依檢查、opt.type檢核、須為一般檔案(lstatSync判定，連結不算檔案)，分塊讀取整份檔案(不整份載入記憶體，大小不限)；差異為同步執行、失敗拋Error(非reject)，且不支援'xxhash64'(Node之crypto.getHashes()不含，其wasm須非同步載入；需該演算法者用fsGetFileHash)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileHashSync.test.mjs Github}
 * @memberOf wsemi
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

    //check, 路徑須為非空字串(R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        throw new Error(msgFp)
    }

    let fs = null
    let crypto = null
    let type = null
    try {
        let dep = fsDepsOpt(opt, ['fs', 'crypto'])
        fs = dep.fs
        crypto = dep.crypto
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)
        type = get(opt, 'type')
    }
    catch (err) {
        throw fsErrSan(err)
    }

    //check, 相依(R-FS-DEPS-01)
    let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'openSync', 'readSync', 'closeSync'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 先於讀檔; 允許集合為注入之crypto.getHashes()(不含xxhash64)
    let msgType = chkHashType(type, { crypto })
    if (msgType) {
        throw new Error(msgType)
    }
    if (type === undefined || type === null) {
        type = 'sha512'
    }
    let msgCrypto = chkFsDeps({ crypto }, { crypto: ['createHash'] })
    if (msgCrypto) {
        throw new Error(msgCrypto)
    }

    //check, 只認一般檔案本身(同非同步版)
    let isFile = false
    try {
        isFile = fsIsFileCore(fp, { fs })
    }
    catch (err) {
        throw fsErrSan(err)
    }
    if (!isFile) {
        throw new Error('invalid fp: must be an existing file')
    }

    //hash, 分塊讀取
    let fd = null
    let r = ''
    try {
        let hash = crypto.createHash(type)
        fd = fs.openSync(fp, 'r')
        let buf = new Uint8Array(CHUNK)
        for (;;) {
            let n = fs.readSync(fd, buf, 0, CHUNK, null)
            if (n === 0) {
                break
            }
            if (!(n > 0 && n <= CHUNK)) {
                throw new Error('invalid opt.fs: must be an object providing readSync returning the number of bytes read')
            }
            hash.update(buf.subarray(0, n))
        }
        r = hash.digest('hex')
    }
    catch (err) {
        throw fsErrSan(err)
    }
    finally {
        if (fd !== null) {
            try {
                fs.closeSync(fd)
            }
            catch (err) {}
        }
    }

    return r
}


export default fsGetFileHashSyncCore
