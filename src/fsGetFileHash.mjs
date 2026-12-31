import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsGetFileHashCore from './fsGetFileHashCore.mjs'
import { fsErrSan } from './_fsErrMsg.mjs'
import { fsErrRej } from './_toResultError.mjs'
import mergeInject from './_mergeInject.mjs'
import readUseSync, { omitUseSync } from './_readUseSync.mjs'


/**
 * 後端nodejs計算檔案HASH值，opt.useSync為true時改為同步計算(回傳雜湊字串，失敗拋Error)
 *
 * 同步模式期間整個執行緒不能處理其他事(含計時器與I/O回調)，一般情況用非同步；僅供行程之exit、signal處理器等不可非同步之處使用。同步模式不支援'xxhash64'(Node之crypto.getHashes()不含，其wasm須非同步載入)，指定時拋Error，不默默改用非同步
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useSync=false] 輸入是否同步計算布林值，須恰為true才同步，給了而非布林(如'true'、1、null)或讀取拋錯者視為未給取預設false(非同步)，預設false
 * @param {String} [opt.type='sha512'] 輸入計算HASH方法字串，預設'sha512'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為'xxhash64'(同步模式不支援)或crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be \'xxhash64\' or one of crypto.getHashes()'(同步模式為拋Error，訊息為'invalid opt.type: must be one of crypto.getHashes()')(不帶輸入值)，不改用預設、先於讀檔
 * @param {Number} [opt.chunkSize=64*1024*1024] 輸入計算HASH方法字串為'xxhash64'時，使用切片長度數字，單位位元，上限2^30(1024*1024*1024，1gb)，非正整數(0、負數、小數、非數字)或超過上限時使用預設值，預設64*1024*1024(64mb)；同步模式不使用
 * @returns {Promise|String} 非同步模式(預設)回傳Promise，成功與失敗皆於檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該檔案或其所在之資料夾，resolve回傳檔案HASH值，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如檔案不存在為'ENOENT'；R-FS-STATEERR-01)；opt.useSync為true時回傳檔案HASH值(16進位字串)，失敗一律拋Error，其message與code同非同步之拒絕值(引數無效者沒有code，message即非同步之說明字串；例外：opt.type無效者之訊息只列crypto.getHashes()，不列同步模式不支援之'xxhash64'；opt.fs缺漏者之訊息另列同步模式所需之openSync、readSync、closeSync)。路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是檔案(連結不算檔案)時reject訊息為'invalid fp: must be an existing file'之Error，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目(裝置、具名管道等)為'EINVAL'；讀不到路徑之狀態(如無權限、開啟之檔案過多)者不當成不存在，不開啟檔案，與讀檔失敗同為訊息'operation failed (code EPERM)'而code為該系統錯誤碼之Error(R-FS-STATE-01，不帶路徑)；opt.fs、opt.crypto給undefined視為未給而取Node內建
 * @throws {Error} 僅opt.useSync為true時：路徑無效、非檔案、opt不可讀、opt.type無效(含'xxhash64')、讀檔失敗
 * @example
 * need test in nodejs.
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsGetFileHash'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     fsWriteText(fp, 'xyz')
 *
 *     let h1 = await fsGetFileHash(fp)
 *     console.log('fsGetFileHash(sha512)', h1)
 *     ms.push({ 'fsGetFileHash(sha512)': h1 })
 *
 *     let h2 = await fsGetFileHash(fp, { type: 'sha256' })
 *     console.log('fsGetFileHash(sha256)', h2)
 *     ms.push({ 'fsGetFileHash(sha256)': h2 })
 *
 *     let h3 = await fsGetFileHash(fp, { type: 'xxhash64' })
 *     console.log('fsGetFileHash(xxhash64)', h3)
 *     ms.push({ 'fsGetFileHash(xxhash64)': h3 })
 *
 *     let h4 = await fsGetFileHash(fp, { type: 'xxhash64', chunkSize: 16 * 1024 * 1024 })
 *     console.log('fsGetFileHash(xxhash64,chunkSize=16mb)', h4)
 *     ms.push({ 'fsGetFileHash(xxhash64,chunkSize=16mb)': h4 })
 *
 *     let h5 = await fsGetFileHash(fp, { type: 'xxhash64', chunkSize: 4 * 1024 * 1024 })
 *     console.log('fsGetFileHash(xxhash64,chunkSize=4mb)', h5)
 *     ms.push({ 'fsGetFileHash(xxhash64,chunkSize=4mb)': h5 })
 *
 *     //同步模式(期間整個執行緒不能處理其他事; 不支援xxhash64), 值同非同步
 *     let h6 = fsGetFileHash(fp, { type: 'sha256', useSync: true })
 *     console.log('fsGetFileHash(sha256,useSync)', h6)
 *     ms.push({ 'fsGetFileHash(sha256,useSync)': h6 })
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
 * // fsGetFileHash(sha512) 4a3ed8147e37876adc8f76328e5abcc1b470e6acfc18efea0135f983604953a58e183c1a6086e91ba3e821d926f5fdeb37761c7ca0328a963f5e92870675b728
 * // fsGetFileHash(sha256) 3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282
 * // fsGetFileHash(xxhash64) feba48465b833ca1
 * // fsGetFileHash(xxhash64,chunkSize=16mb) feba48465b833ca1
 * // fsGetFileHash(xxhash64,chunkSize=4mb) feba48465b833ca1
 * // fsGetFileHash(sha256,useSync) 3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282
 * // ms [
 * //   {
 * //     'fsGetFileHash(sha512)': '4a3ed8147e37876adc8f76328e5abcc1b470e6acfc18efea0135f983604953a58e183c1a6086e91ba3e821d926f5fdeb37761c7ca0328a963f5e92870675b728'
 * //   },
 * //   {
 * //     'fsGetFileHash(sha256)': '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282'
 * //   },
 * //   { 'fsGetFileHash(xxhash64)': 'feba48465b833ca1' },
 * //   { 'fsGetFileHash(xxhash64,chunkSize=16mb)': 'feba48465b833ca1' },
 * //   { 'fsGetFileHash(xxhash64,chunkSize=4mb)': 'feba48465b833ca1' },
 * //   {
 * //     'fsGetFileHash(sha256,useSync)': '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282'
 * //   }
 * // ]
 *
 */
function fsGetFileHash(fp, opt = {}) {

    //sync, 模式依opt.useSync(只讀一般物件之自有屬性且須恰為true; 非布林、不可讀者取預設false即非同步, S2), 只讀一次
    let sync = readUseSync(opt)
    let o = null
    try {
        o = mergeInject({ path, fs, crypto }, omitUseSync(opt)) //opt.path、opt.fs、opt.crypto給undefined視為未給取Node內建(V5); useSync已讀過, 展開時剔除(其存取器拋錯不使整個失敗)
        o.useSync = sync //Core之模式即此值
    }
    catch (err) {
        //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 本函數非async, 於try外即成同步拋錯; 拋出者為Node原生錯誤時改固定詞彙加錯誤碼(W-23)
        //同步模式拋Error, 非同步模式reject帶code之Error(沒有code之Error原樣, 非Error之值轉字串)
        if (sync) {
            throw fsErrSan(err)
        }
        return Promise.reject(fsErrRej(err))
    }
    try {
        return fsGetFileHashCore(fp, o)
    }
    catch (err) {
        if (sync) {
            throw err
        }
        return Promise.reject(fsErrRej(err)) //Core不應同步拋錯, 防禦
    }
}


export default fsGetFileHash
