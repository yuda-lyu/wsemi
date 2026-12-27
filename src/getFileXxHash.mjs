import xxhashWasm from 'xxhash-wasm'
import get from 'lodash-es/get.js'
import isblob from './isblob.mjs'
import isfile from './isfile.mjs'
import optVal from './_optVal.mjs'
import readBlobChunks from './_blobChunks.mjs'


//chunkSize: opt類參數, 有效整數且為個數(iseint, use: 'count', 1~2^30, 同fsGetFileXxHashCore), 非預期改用預設64mb
let RULE_CHUNK_SIZE = { fn: 'getFileXxHash', name: 'opt.chunkSize', kind: 'eint', chk: { use: 'count', min: 1, max: 2 ** 30 } }


/**
 * 計算檔案xxHash64值
 *
 * 瀏覽器端輸入檔案Blob或File，可支援大檔
 *
 * 因Node.js亦已支援Blob，可用new Blob([fs.readFileSync(fp)])取得Blob做為輸入
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getFileXxHash.test.mjs Github}
 * @memberOf wsemi
 * @param {Blob|File} inp 輸入檔案Blob或File
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number|String} [opt.chunkSize=64*1024*1024] 輸入切片長度，單位位元，opt類參數(有效整數，1~2^30即1024*1024*1024即1gb，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、0、負數、小數、超過上限、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設64*1024*1024(64mb)，雜湊結果不因chunkSize而不同
 * @param {Boolean} [opt.debug=false] 輸入是否於chunkSize為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，此時若成功則resolve代表檔案HASH值，若失敗則reject：參數無效者為說明字串；讀取內容失敗者(如瀏覽器內使用者選入之檔案其後被刪除或改動，含大小變為0者)為該次讀取之原錯誤物件；讀得之內容不完整者(某段之位元組數不足，或大小為0而仍讀得內容)為Error，其code為'E_SIZE_MISMATCH'，message為'can not read the whole content: the file may have been changed or removed'。不以部分內容或空內容算出雜湊當作成功；真正之空檔照常計算
 * @example
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_getFileXxHash'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     fsWriteText(fp, 'xyz')
 *
 *     let ab = fs.readFileSync(fp)
 *     let bb = new Blob([ab])
 *
 *     let h1 = await getFileXxHash(bb)
 *     console.log('getFileXxHash', h1)
 *     ms.push({ 'getFileXxHash': h1 })
 *
 *     let h2 = await getFileXxHash(bb, { chunkSize: 16 * 1024 * 1024 })
 *     console.log('getFileXxHash(chunkSize=16mb)', h2)
 *     ms.push({ 'getFileXxHash(chunkSize=16mb)': h2 })
 *
 *     let h3 = await getFileXxHash(bb, { chunkSize: 4 * 1024 * 1024 })
 *     console.log('getFileXxHash(chunkSize=4mb)', h3)
 *     ms.push({ 'getFileXxHash(chunkSize=4mb)': h3 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // getFileXxHash feba48465b833ca1
 * // getFileXxHash(chunkSize=16mb) feba48465b833ca1
 * // getFileXxHash(chunkSize=4mb) feba48465b833ca1
 * // ms [
 * //   { getFileXxHash: 'feba48465b833ca1' },
 * //   { 'getFileXxHash(chunkSize=16mb)': 'feba48465b833ca1' },
 * //   { 'getFileXxHash(chunkSize=4mb)': 'feba48465b833ca1' }
 * // ]
 *
 */
async function getFileXxHash(inp, opt = {}) {

    //check
    if (!isblob(inp) && !isfile(inp)) {
        return Promise.reject('invalid inp: must be a Blob or a File')
    }

    //chunkSize, opt類參數(預設64mb), 須為有效整數且為1~2^30, 非預期(含Infinity、0、負數、小數、超過上限)視為未給、改用預設; 0或負數會使切片不前進而不終止
    //  數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let chunkSize = col.take(get(opt, 'chunkSize'), 64 * 1024 * 1024, RULE_CHUNK_SIZE)
    col.flush(opt)

    //hasher
    let { create64 } = await xxhashWasm()
    let hasher = create64() //create32()

    //calc hash, 逐塊讀取, 讀不到或讀不全者reject
    await readBlobChunks(inp, chunkSize, (u8a) => hasher.update(u8a))
    let hash = hasher.digest().toString(16).padStart(16, '0')

    return hash
}


export default getFileXxHash
