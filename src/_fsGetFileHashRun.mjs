import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import isPlainObj from './isPlainObj.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import fsGetFileBasicHashCore from './fsGetFileBasicHashCore.mjs'
import fsGetFileXxHashCore from './fsGetFileXxHashCore.mjs'
import fsErrMsg, { fsErrSan } from './_fsErrMsg.mjs'
import optVal from './_optVal.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import chkHashType from './_chkHashType.mjs'
import readUseSync from './_readUseSync.mjs'


//本檔為內部使用, 不由index匯出: fsGetFileHashCore與fsGetFileHashSyncCore共用之單一實作(規格〈同步與非同步模式之統一〉S8)
//  參數檢測(路徑、相依、opt.type、一般檔案)只有一份(prep), 兩種模式只差: 相依所需之fs方法(同步須另有openSync等)、同步不支援'xxhash64'、失敗之呈現(非同步reject字串, 同步拋Error)、讀取檔案之方式(串流或同步分塊)


//hasOwn
let hasOwn = Object.prototype.hasOwnProperty


//CHUNK, 同步模式每次讀取之位元組數: 分塊更新雜湊, 大檔不整份載入記憶體
let CHUNK = 1024 * 1024


//chunkSize: opt類參數, 有效整數且為個數(iseint, use: 'count', 1~2^30, 同fsGetFileXxHashCore), 非預期改用預設64mb; 於此即判定並改用預設, 傳給fsGetFileXxHashCore者為解析後之值(只非同步模式用)
let RULE_CHUNK_SIZE = { fn: 'fsGetFileHashCore', name: 'opt.chunkSize', kind: 'eint', chk: { use: 'count', min: 1, max: 2 ** 30 } }


//FS_METHODS, 相依檢查所需之fs方法(讀取串流之createReadStream於非同步模式用到時才檢查)
let FS_METHODS_ASYNC = ['statSync', 'lstatSync']
let FS_METHODS_SYNC = ['statSync', 'lstatSync', 'openSync', 'readSync', 'closeSync']


//omitUseSync, 回傳不含opt.useSync之opt淺複本(供呼叫端展開合併前使用): useSync之存取器可拋錯(S2: 視為未給, 不得因它而整個失敗), 且模式已由readUseSync讀取過一次, 不重複讀取; 其餘可列舉之自有鍵(含存取器與Symbol鍵)原樣帶過(其讀取之處置維持呼叫端既有行為); 非一般物件或無useSync自有鍵者原樣回傳, 不拋錯
function omitUseSync(opt) {
    try {
        if (isPlainObj(opt) && hasOwn.call(opt, 'useSync')) {
            let o = {}
            for (let k of Reflect.ownKeys(opt)) {
                if (k !== 'useSync') {
                    let d = Object.getOwnPropertyDescriptor(opt, k)
                    if (d && d.enumerable) {
                        Object.defineProperty(o, k, d)
                    }
                }
            }
            return o
        }
    }
    catch (err) {}
    return opt
}


//prep, 兩種模式共用之參數檢測, 不拋錯; 回傳{ ok: false, msg }(說明字串)、{ ok: false, caught: true, e }(捕捉之錯誤值, 呈現依模式)或{ ok: true, fs, crypto, type, chunkSize }
function prep(fp, opt, sync) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return { ok: false, msg: msgFp }
    }

    //讀取opt與check, opt之一般鍵之getter可拋錯與注入之fs之lstatSync拋錯須於此攔截
    let fs = null
    let crypto = null
    let type = ''
    let chunkSize = 0
    let isFile = false
    try {

        //fs, crypto
        let dep = fsDepsOpt(opt, ['fs', 'crypto'])
        fs = dep.fs
        crypto = dep.crypto
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //type, 未給(undefined、null)取預設, 給了須通過檢核(安全相關opt, 無效即拒絕不改用預設, 見下)
        type = get(opt, 'type')

        //chunkSize, 只非同步模式讀(同步不支援xxhash64, 不用切片長度), opt類參數(預設64mb), 須為有效整數且為1~2^30, 非預期(含Infinity、0、負數、小數、超過上限)視為未給、改用預設
        //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
        if (!sync) {
            let col = optVal.defer()
            chunkSize = col.take(get(opt, 'chunkSize'), 64 * 1024 * 1024, RULE_CHUNK_SIZE)
            col.flush(opt)
        }

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷(不帶輸入值); crypto僅非xxhash64時需要
        let msgDeps = chkFsDeps({ fs }, { fs: sync ? FS_METHODS_SYNC : FS_METHODS_ASYNC })
        if (msgDeps) {
            return { ok: false, msg: msgDeps }
        }

        //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 先於讀檔; 允許集合為注入之crypto.getHashes(), 非同步另含'xxhash64'(同步不支援: 其wasm須非同步載入, Node之crypto.getHashes()不含)
        let msgType = chkHashType(type, sync ? { crypto } : { crypto, xx: true })
        if (msgType) {
            return { ok: false, msg: msgType }
        }
        if (type === undefined || type === null) {
            type = 'sha512'
        }

        //check, 非xxhash64之路徑需用crypto.createHash: 相依缺漏先於讀檔(含判斷檔案是否存在)回報, 與fsGetFileBasicHashCore同訊息同順序(R-FS-DEPS-01); xxhash64不經crypto, 不檢查
        if (type !== 'xxhash64') {
            let msgCrypto = chkFsDeps({ crypto }, { crypto: ['createHash'] })
            if (msgCrypto) {
                return { ok: false, msg: msgCrypto }
            }
        }

        //check, 只認一般檔案本身(連結不算檔案)
        isFile = fsIsFileCore(fp, { fs })

    }
    catch (err) {
        return { ok: false, caught: true, e: err }
    }
    if (!isFile) {
        return { ok: false, msg: 'invalid fp: must be an existing file' }
    }

    return { ok: true, fs, crypto, type, chunkSize }
}


//hashSync, 同步分塊讀取整份檔案並計算雜湊(不整份載入記憶體, 大小不限), 失敗拋Error(Node原生錯誤改固定詞彙並保留code)
function hashSync(fs, crypto, type, fp) {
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


/**
 * 計算檔案HASH值之單一實作，內部共用不對外
 *
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} opt 輸入設定物件(注入fs與crypto等)
 * @param {Boolean|null} forceSync 輸入true為強制同步(不讀opt.useSync，供舊名之同步Core)，其餘由opt.useSync決定(只讀自有屬性，須恰為true才同步)
 * @returns {Promise|String} 同步模式回傳雜湊字串或拋Error；非同步模式回傳Promise，resolve雜湊字串，reject說明字串
 */
function run(fp, opt, forceSync) {
    let sync = forceSync === true ? true : readUseSync(opt)
    let p = prep(fp, opt, sync)

    //同步: 失敗拋Error(message同非同步reject之字串; 捕捉之Node原生錯誤保留code)
    if (sync) {
        if (!p.ok) {
            throw p.caught ? fsErrSan(p.e) : new Error(p.msg)
        }
        return hashSync(p.fs, p.crypto, p.type, fp)
    }

    //非同步
    if (!p.ok) {
        let pm = genPm()
        pm.reject(p.caught ? fsErrMsg(p.e) : p.msg)
        return pm
    }
    if (p.type === 'xxhash64') {
        return fsGetFileXxHashCore(fp, { fs: p.fs, chunkSize: p.chunkSize })
    }
    return fsGetFileBasicHashCore(fp, { fs: p.fs, crypto: p.crypto, type: p.type })
}


export { omitUseSync }
export default run
