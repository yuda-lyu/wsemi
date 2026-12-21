import fs from 'fs'
import crypto from 'crypto'
import fsGetFileHashSyncCore from './fsGetFileHashSyncCore.mjs'
import { fsErrSan } from './_fsErrMsg.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs計算檔案HASH值之同步版(將於下一版移除，改用fsGetFileHash(fp, { ...opt, useSync: true }))，供行程之exit、signal處理器等不可非同步之處使用，非同步版見fsGetFileHash
 *
 * 舊名暫留(規格〈同步與非同步模式之統一〉S1)，與fsGetFileHash之同步模式共用同一份實作，行為不變。連結與大檔之政策同fsGetFileHash：只認一般檔案本身(連結不算檔案)，分塊讀取整份檔案(大小不限)；差異為同步執行(期間阻塞事件迴圈)、失敗拋Error(非reject)、不支援'xxhash64'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileHashSync.test.mjs Github}
 * @memberOf wsemi
 * @deprecated 將於下一版移除，改用fsGetFileHash(fp, { ...opt, useSync: true })
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.type='sha512'] 輸入計算HASH方法字串，預設'sha512'；安全相關opt：未給取預設，給了須為crypto.getHashes()之成員，否則拋Error('invalid opt.type: must be one of crypto.getHashes()')
 * @returns {String} 回傳檔案HASH值(16進位字串)
 * @throws {Error} 路徑無效、非檔案('invalid fp: must be an existing file')、opt不可讀、Node原生錯誤(固定詞彙加錯誤碼'operation failed (code EPERM)'，保留code)
 * @example
 * need test in nodejs.
 *
 * let fdt = './_test_fsGetFileHashSync'
 * fsCreateFolder(fdt)
 * fs.writeFileSync(`${fdt}/a.txt`, 'xyz', 'utf8')
 * console.log(fsGetFileHashSync(`${fdt}/a.txt`, { type: 'sha256' }))
 * // => 3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282
 * fsDeleteFolder(fdt)
 *
 */
function fsGetFileHashSync(fp, opt = {}) {
    let o = null
    try {
        o = mergeInject({ fs, crypto }, opt) //opt.fs、opt.crypto給undefined視為未給取Node內建(V5), 同fsGetFileHash
    }
    catch (err) {
        throw fsErrSan(err) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)
    }
    return fsGetFileHashSyncCore(fp, o)
}


export default fsGetFileHashSync
