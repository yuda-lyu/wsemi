import xxhashWasm from 'xxhash-wasm'
import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import fsErrMsg from './_fsErrMsg.mjs'
import optVal from './_optVal.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { isBlobFs, openBlob } from './_fsBlob.mjs'
import getFileXxHash from './getFileXxHash.mjs'


//chunkSize: opt類參數, 有效整數且為個數(iseint, use: 'count', 1~2^30), 非預期改用預設64mb
//  下限: 0時串流不讀任何資料即end而得空內容之雜湊(偽成功), 負數與小數則createReadStream拋highWaterMark錯誤
//  上限2^30(1gb, 同Node之Readable.read(n)之上限1GiB): Node 24實測highWaterMark為2^31時只發open即永久懸置, 2^32時不讀資料即end而得空內容之雜湊(偽成功), 2^53以上(含Infinity)則reject RangeError
let RULE_CHUNK_SIZE = { fn: 'fsGetFileXxHashCore', name: 'opt.chunkSize', kind: 'eint', chk: { use: 'count', min: 1, max: 2 ** 30 } }


/**
 * 後端nodejs計算檔案xxHash64值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileXxHashCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync(讀取串流之createReadStream於用到時才檢查；沒有createReadStream而有openAsBlob者(如瀏覽器內以使用者選入之File為內容之fs)改以openAsBlob所得之Blob分塊計算，雜湊值相同)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing statSync, lstatSync'(不帶輸入值)
 * @param {Number|String} [opt.chunkSize=64*1024*1024] 輸入切片長度，單位位元，opt類參數(有效整數，1~2^30即1024*1024*1024即1gb，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、0、負數、小數、超過上限、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設64*1024*1024(64mb)
 * @param {Boolean} [opt.debug=false] 輸入是否於chunkSize為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳檔案HASH值，reject回傳錯誤訊息字串，路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是檔案時reject說明字串'invalid fp: must be an existing file'；Node原生錯誤(讀檔失敗等)之訊息帶出路徑，改為固定詞彙加錯誤碼'operation failed (code ENOENT)'
 * @example
 * need test in nodejs.
 *
 * //see fsGetFileXxHash
 *
 */
async function fsGetFileXxHashCore(fp, opt = {}) {

    //pm
    let pm = genPm()

    //stream無法被try catch, 此處是攔截stream以外錯誤; 讀取opt與前置檢查亦置於try內(opt之一般鍵之getter可拋錯, 注入之fs之lstatSync可拋出任意值, 於async函數內未捕捉即以Error物件reject)
    try {

        //fs
        let dep = fsDepsOpt(opt, ['fs'])
        let fs = dep.fs
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //chunkSize, opt類參數(預設64mb), 須為有效整數且為1~2^30, 非預期(含Infinity、0、負數、小數、超過上限)視為未給、改用預設
        //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
        let col = optVal.defer()
        let chunkSize = col.take(get(opt, 'chunkSize'), 64 * 1024 * 1024, RULE_CHUNK_SIZE)
        col.flush(opt)

        //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
        let msgFp = chkFsPath(fp, 'fp')
        if (msgFp) {
            pm.reject(msgFp)
            return pm
        }

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷, 以說明字串reject(不帶輸入值)
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync'] })
        if (msgDeps) {
            pm.reject(msgDeps)
            return pm
        }

        //check
        if (!fsIsFileCore(fp, { fs })) {
            pm.reject('invalid fp: must be an existing file')
            return pm
        }

        //注入之fs沒有createReadStream而有openAsBlob者以Blob計算(見_fsBlob)
        if (isBlobFs(fs)) {
            pm.resolve(await getFileXxHash(await openBlob(fp, fs), { chunkSize }))
            return pm
        }

        //hasher
        let { create64 } = await xxhashWasm()
        let hasher = create64()

        //calc hash
        let stream = fs.createReadStream(fp, { highWaterMark: chunkSize })

        //fail, 監聽器內出錯(注入之fs所產串流之data可為非Buffer之值使hasher.update拋錯): 轉字串reject並銷毀串流, 監聽器內未保護之呼叫拋錯即成未捕捉例外且pm不settle
        let fail = (err) => {
            pm.reject(fsErrMsg(err))
            try {
                stream.destroy()
            }
            catch (e) {}
        }

        stream.on('data', (chunk) => {
            try {
                hasher.update(chunk)
            }
            catch (err) {
                fail(err)
            }
        })
        stream.on('end', () => {
            try {
                let hash = hasher.digest().toString(16).padStart(16, '0')
                pm.resolve(hash)
            }
            catch (err) {
                fail(err)
            }
        })
        stream.on('error', (err) => {
            pm.reject(fsErrMsg(err)) //與fsGetFileBasicHashCore一致, 串流以任意值(含null、undefined)出錯皆轉字串; 原生錯誤改固定詞彙加錯誤碼(不帶路徑)
        })

    }
    catch (err) {
        pm.reject(fsErrMsg(err)) //注入之fs與第三方wasm載入可拋出任意值
    }

    return pm
}


export default fsGetFileXxHashCore
