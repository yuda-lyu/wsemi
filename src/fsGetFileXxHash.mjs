import fs from 'fs'
import fsGetFileXxHashCore from './fsGetFileXxHashCore.mjs'
import fsErrMsg from './_fsErrMsg.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs計算檔案xxHash64值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileXxHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.chunkSize=64*1024*1024] 輸入切片長度數字，單位位元，上限2^30(1024*1024*1024，1gb)，非正整數(0、負數、小數、非數字)或超過上限時使用預設值，預設64*1024*1024(64mb)
 * @returns {Promise} 回傳Promise，成功與失敗皆於檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該檔案或其所在之資料夾，resolve回傳檔案HASH值，reject回傳錯誤訊息字串，路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是檔案時reject說明字串'invalid fp: must be an existing file'；Node原生錯誤(讀檔失敗等)之訊息帶出路徑，改為固定詞彙加錯誤碼'operation failed (code ENOENT)'；opt.fs給undefined視為未給而取Node內建fs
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
        return fsGetFileXxHashCore(fp, mergeInject({ fs }, opt)) //opt.fs給undefined視為未給取Node內建fs(V5)
    }
    catch (err) {
        return Promise.reject(fsErrMsg(err)) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 本函數非async, 於try外即成同步拋錯; 拋出者為Node原生錯誤時改固定詞彙加錯誤碼(W-23)
    }
}


export default fsGetFileXxHash
