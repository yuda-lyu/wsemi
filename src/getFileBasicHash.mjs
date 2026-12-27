import {
    // createAdler32(): Promise<IHasher>
    // createBLAKE2b(bits?: number, key?: IDataType): Promise<IHasher> // default is 512 bits
    // createBLAKE2s(bits?: number, key?: IDataType): Promise<IHasher> // default is 256 bits
    // createBLAKE3(bits?: number, key?: IDataType): Promise<IHasher> // default is 256 bits
    // createCRC32(polynomial?: number): Promise<IHasher> // default polynomial is 0xedb88320, for CRC32C use 0x82f63b78
    // createCRC64(polynomial?: number): Promise<IHasher> // default polynomial is 'c96c5795d7870f42' (ECMA)
    // createKeccak(bits?: 224 | 256 | 384 | 512): Promise<IHasher> // default is 512 bits
    // createMD4(): Promise<IHasher>
    createMD5, //createMD5(): Promise<IHasher>
    // createRIPEMD160(): Promise<IHasher>
    createSHA1, //createSHA1(): Promise<IHasher>
    // createSHA224(): Promise<IHasher>
    createSHA256, //createSHA256(): Promise<IHasher>
    createSHA384, //// createSHA384(): Promise<IHasher>
    createSHA512 //createSHA512(): Promise<IHasher>
    // createSHA3(bits?: 224 | 256 | 384 | 512): Promise<IHasher> // default is 512 bits
    // createSM3(): Promise<IHasher>
    // createWhirlpool(): Promise<IHasher>
    // createXXHash32(seed: number): Promise<IHasher>
    // createXXHash64(seedLow: number, seedHigh: number): Promise<IHasher>
    // createXXHash3(seedLow: number, seedHigh: number): Promise<IHasher>
    // createXXHash128(seedLow: number, seedHigh: number): Promise<IHasher>
    // createHMAC(hashFunction: Promise<IHasher>, key: IDataType): Promise<IHasher>
} from 'hash-wasm'
import get from 'lodash-es/get.js'
import isblob from './isblob.mjs'
import isfile from './isfile.mjs'
import optVal from './_optVal.mjs'
import chkHashType from './_chkHashType.mjs'
import readBlobChunks from './_blobChunks.mjs'


//chunkSize: opt類參數, 有效整數且為個數(iseint, use: 'count', 1~2^30, 同fsGetFileHashCore), 非預期改用預設64mb
let RULE_CHUNK_SIZE = { fn: 'getFileBasicHash', name: 'opt.chunkSize', kind: 'eint', chk: { use: 'count', min: 1, max: 2 ** 30 } }


/**
 * 計算檔案HASH值
 *
 * 瀏覽器端輸入檔案Blob或File，可支援大檔
 *
 * 因Node.js亦已支援Blob，可用new Blob([fs.readFileSync(fp)])取得Blob做為輸入
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getFileHash.test.mjs Github}
 * @memberOf wsemi
 * @param {Blob|File} inp 輸入檔案Blob或File
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.type='sha512'] 輸入計算HASH方法字串，預設'sha512'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為'MD5'、'SHA-1'、'SHA-256'、'SHA-384'、'SHA-512'、'md5'、'sha1'、'sha256'、'sha384'、'sha512'之一(原始字串，包裝物件、數字、空字串、原型鏈名稱如'constructor'皆無效)，無效時reject說明字串'invalid opt.type: must be one of ...'(不帶輸入值)，不改用預設
 * @param {Number|String} [opt.chunkSize=64*1024*1024] 輸入計算時使用之切片長度，單位位元，opt類參數(有效整數，1~2^30即1024*1024*1024即1gb，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、0、負數、小數、超過上限、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設64*1024*1024(64mb)，雜湊結果不因chunkSize而不同
 * @param {Boolean} [opt.debug=false] 輸入是否於chunkSize為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，此時若成功則resolve代表檔案HASH值，若失敗則reject：參數無效者為說明字串；讀取內容失敗者(如瀏覽器內使用者選入之檔案其後被刪除或改動，含大小變為0者)為該次讀取之原錯誤物件；讀得之內容不完整者(某段之位元組數不足，或大小為0而仍讀得內容)為Error，其code為'E_SIZE_MISMATCH'，message為'can not read the whole content: the file may have been changed or removed'。不以部分內容或空內容算出雜湊當作成功；真正之空檔照常計算
 * @example
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_getFileBasicHash'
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
 *     let h1 = await getFileBasicHash(bb)
 *     console.log('getFileBasicHash(sha512)', h1)
 *     ms.push({ 'getFileBasicHash(sha512)': h1 })
 *
 *     let h2 = await getFileBasicHash(bb, { type: 'sha256' })
 *     console.log('getFileBasicHash(sha256)', h2)
 *     ms.push({ 'getFileBasicHash(sha256)': h2 })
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
 * // getFileBasicHash(sha512) 4a3ed8147e37876adc8f76328e5abcc1b470e6acfc18efea0135f983604953a58e183c1a6086e91ba3e821d926f5fdeb37761c7ca0328a963f5e92870675b728
 * // getFileBasicHash(sha256) 3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282
 * // ms [
 * //   {
 * //     'getFileBasicHash(sha512)': '4a3ed8147e37876adc8f76328e5abcc1b470e6acfc18efea0135f983604953a58e183c1a6086e91ba3e821d926f5fdeb37761c7ca0328a963f5e92870675b728'
 * //   },
 * //   {
 * //     'getFileBasicHash(sha256)': '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282'
 * //   }
 * // ]
 *
 */
async function getFileBasicHash(inp, opt = {}) {

    //瀏覽器crypto.subtle.digest是只支援一次性記憶體計算, 又只能非同步async計算, 故採用hash-wasm計算可支援超大檔

    //check
    if (!isblob(inp) && !isfile(inp)) {
        return Promise.reject('invalid inp: must be a Blob or a File')
    }

    //type, 未給(undefined、null)取預設, 給了須通過檢核(安全相關opt, 無效即拒絕不改用預設, 見下)
    let type = get(opt, 'type')

    //chunkSize, opt類參數(預設64mb), 須為有效整數且為1~2^30, 非預期(含Infinity、0、負數、小數、超過上限)視為未給、改用預設; 0或負數會使切片不前進而不終止
    //  數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let chunkSize = col.take(get(opt, 'chunkSize'), 64 * 1024 * 1024, RULE_CHUNK_SIZE)
    col.flush(opt)

    //kp
    let kp = {
        'MD5': createMD5,
        'SHA-1': createSHA1,
        'SHA-256': createSHA256,
        'SHA-384': createSHA384,
        'SHA-512': createSHA512,
        'md5': createMD5,
        'sha1': createSHA1,
        'sha256': createSHA256,
        'sha384': createSHA384,
        'sha512': createSHA512,
    }
    // createMD5, //createMD5(): Promise<IHasher>
    // createSHA1, //createSHA1(): Promise<IHasher>
    // createSHA256, //createSHA256(): Promise<IHasher>
    // createSHA512, //createSHA512(): Promise<IHasher>
    // createSHA3 //createSHA3(bits?: 224 | 256 | 384 | 512): Promise<IHasher> // default is 512 bits

    //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 不改用預設; 成員比對不經物件鍵查找('constructor'、'toString'等原型鏈名稱不被誤判為有效); 訊息不帶輸入值(V20)
    let msgType = chkHashType(type, { list: Object.keys(kp) })
    if (msgType) {
        return Promise.reject(msgType)
    }
    if (type === undefined || type === null) {
        type = 'sha512'
    }

    //funCreate
    let funCreate = get(kp, type)

    //hasher
    let hasher = await funCreate()

    //calc hash, 逐塊讀取, 讀不到或讀不全者reject
    await readBlobChunks(inp, chunkSize, (u8a) => hasher.update(u8a))
    let hashHex = hasher.digest()

    return hashHex
}


export default getFileBasicHash
