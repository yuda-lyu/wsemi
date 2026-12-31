import path from 'path'
import fs from 'fs'
import fsGetFileXxHashCore from './fsGetFileXxHashCore.mjs'
import { fsErrRej } from './_toResultError.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs計算檔案xxHash64值
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileXxHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.chunkSize=64*1024*1024] 輸入切片長度數字，單位位元，上限2^30(1024*1024*1024，1gb)，非正整數(0、負數、小數、非數字)或超過上限時使用預設值，預設64*1024*1024(64mb)
 * @returns {Promise} 回傳Promise，成功與失敗皆於檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該檔案或其所在之資料夾，resolve回傳檔案HASH值，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如檔案不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是檔案(連結不算檔案)時reject訊息為'invalid fp: must be an existing file'之Error，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目(裝置、具名管道等)為'EINVAL'；讀不到路徑之狀態(如無權限、開啟之檔案過多)者不當成不存在，不開啟檔案，與讀檔失敗同為訊息'operation failed (code EPERM)'而code為該系統錯誤碼之Error(R-FS-STATE-01，不帶路徑)；opt.fs給undefined視為未給而取Node內建fs
 * @example
 * need test in nodejs.
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsGetFileXxHash'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/abc/${fn}`
 *
 *     fsWriteText(fp, 'xyz')
 *
 *     let h1 = await fsGetFileXxHash(fp)
 *     console.log('fsGetFileXxHash(64mb)', h1)
 *     ms.push({ 'fsGetFileXxHash(64mb)': h1 })
 *
 *     let h2 = await fsGetFileXxHash(fp, { chunkSize: 16 * 1024 * 1024 })
 *     console.log('fsGetFileXxHash(16mb)', h2)
 *     ms.push({ 'fsGetFileXxHash(16mb)': h2 })
 *
 *     let h3 = await fsGetFileXxHash(fp, { chunkSize: 4 * 1024 * 1024 })
 *     console.log('fsGetFileXxHash(4mb)', h3)
 *     ms.push({ 'fsGetFileXxHash(4mb)': h3 })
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
 * // fsGetFileXxHash(64mb) feba48465b833ca1
 * // fsGetFileXxHash(16mb) feba48465b833ca1
 * // fsGetFileXxHash(4mb) feba48465b833ca1
 * // ms [
 * //   { 'fsGetFileXxHash(64mb)': 'feba48465b833ca1' },
 * //   { 'fsGetFileXxHash(16mb)': 'feba48465b833ca1' },
 * //   { 'fsGetFileXxHash(4mb)': 'feba48465b833ca1' }
 * // ]
 *
 */
function fsGetFileXxHash(fp, opt = {}) {
    try {
        return fsGetFileXxHashCore(fp, mergeInject({ path, fs }, opt)) //opt.path、opt.fs給undefined視為未給取Node內建(V5)
    }
    catch (err) {
        return Promise.reject(fsErrRej(err)) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 本函數非async, 於try外即成同步拋錯; 拋出者為Node原生錯誤時改固定詞彙加錯誤碼並保留code(W-23), 沒有code之Error原樣
    }
}


export default fsGetFileXxHash
