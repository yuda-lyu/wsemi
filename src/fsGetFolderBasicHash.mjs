import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsGetFolderBasicHashCore from './fsGetFolderBasicHashCore.mjs'
import { fsErrRej } from './_toResultError.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs計算資料夾HASH值
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFolderBasicHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串；非Windows之系統上，fd於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾計算
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.type='md5'] 輸入計算HASH方法字串，預設'md5'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設、先於列舉與讀檔(資料夾無檔案時亦檢查)
 * @returns {Promise} 回傳Promise，成功與失敗皆於所讀檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該資料夾，resolve回傳資料夾HASH值，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如資料夾不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是資料夾時reject訊息為'invalid fd: must be an existing folder'之Error，不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR'；讀不到該資料夾、須進入之子資料夾或其內之檔案(如無權限、被其他程式獨占、同時開啟之檔案過多)者，reject訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(不帶路徑)，不當成不存在，亦不以不完整之清單為結果；列舉途中消失之項目：種類尚未得知者不列，已得知為子資料夾者只不列其內容，列舉後、計算前消失之檔案(含隨其資料夾消失者)亦略去，皆不reject；有略去者於回傳前核對清單仍完整：略去之項目其後又出現(如他程式移開後放回)者，reject訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，該資料夾本身已不存在或已不是資料夾者reject上述不是資料夾之Error(code為'ENOENT'或'ENOTDIR')；計算途中於該資料夾內改名之檔案，新舊名稱可能皆未納入計算(舊名已消失，新名不在先前之列舉內)；指向檔案之連結列為檔案，其雜湊以所指檔案之內容計算，懸空或互相指向之連結無從計算，reject訊息為'invalid fp: must be an existing file'、code為'EINVAL'之Error；名稱無法以字串還原之檔案，或須進入之子資料夾(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者；Node以U+FFFD代替，以該字串開啟不到)，每次皆reject訊息為'operation failed (code ENOENT)'之Error，須先改名；opt.path、opt.fs、opt.crypto給undefined視為未給而取Node內建；讀不到之子項目為fd本身以外者，reject之Error另有鍵rel為其相對於fd之路徑(各名稱以'/'相接，如'a/b')，可據以指出是哪一個子資料夾
 * @example
 * need test in nodejs.
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsGetFolderBasicHash'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fp
 *
 *     fp = `${fdt}/abc/t1.txt`
 *     fsWriteText(fp, 'abc-t1')
 *
 *     fp = `${fdt}/def/xyz/t2.txt`
 *     fsWriteText(fp, 'def-xyz-t2')
 *
 *     let h1 = await fsGetFolderBasicHash(fdt)
 *     console.log('fsGetFolderBasicHash(md5)', h1)
 *     ms.push({ 'fsGetFolderBasicHash(md5)': h1 })
 *
 *     let h2 = await fsGetFolderBasicHash(fdt, { type: 'sha256' })
 *     console.log('fsGetFolderBasicHash(sha256)', h2)
 *     ms.push({ 'fsGetFolderBasicHash(sha256)': h2 })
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
 * // fsGetFolderBasicHash(md5) 45d11ad27b97bc3bb664260189ec0dcc|ac8cf7366d7adf0743d6561133d404b3
 * // fsGetFolderBasicHash(sha256) 2cc76b7a715d35c3b8f2d2585b144907883ea9167d230afbee4c4a5ab0634152|bf2fa34249f4dbbd72b3a754b56f4beb9b8dede8b64e21ce8b83696e6febb8bb
 * // ms [
 * //   {
 * //     'fsGetFolderBasicHash(md5)': '45d11ad27b97bc3bb664260189ec0dcc|ac8cf7366d7adf0743d6561133d404b3'
 * //   },
 * //   {
 * //     'fsGetFolderBasicHash(sha256)': '2cc76b7a715d35c3b8f2d2585b144907883ea9167d230afbee4c4a5ab0634152|bf2fa34249f4dbbd72b3a754b56f4beb9b8dede8b64e21ce8b83696e6febb8bb'
 * //   }
 * // ]
 *
 */
function fsGetFolderBasicHash(fd, opt = {}) {
    try {
        return fsGetFolderBasicHashCore(fd, mergeInject({ path, fs, crypto }, opt)) //opt.path、opt.fs、opt.crypto給undefined視為未給取Node內建(V5)
    }
    catch (err) {
        return Promise.reject(fsErrRej(err)) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 本函數非async, 於try外即成同步拋錯; 拋出者為Node原生錯誤時改固定詞彙加錯誤碼並保留code(W-23), 沒有code之Error原樣
    }
}


export default fsGetFolderBasicHash
