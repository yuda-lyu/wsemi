import fs from 'fs'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import { tmpPathWith } from './_tmpPath.mjs'


/**
 * 後端nodejs產生暫存檔路徑，可另以排他建立空檔預留
 *
 * 檔名為「prefix + pid + '.' + 8碼英數亂數 + '.' + 副檔名」(無副檔名者不含最末之點)，如'report.xlsx.12345.aB3dE9kQ.part'：
 * 1. prefix(opt.prefix)截短至150個UTF-8位元組(依碼位自頭保留，不拆代理對，不切斷多位元組字元；不依字素，組合字元序列可能被拆開)，故檔名合計不超過一段之上限255位元組，供以目標檔名為prefix者(長檔名)使用
 * 2. pid為process.pid，供事後辨識殘留之暫存檔之擁有者行程
 * 3. 亂數取自crypto.randomBytes(拒絕取樣，無模偏差)，8碼英數約47.6位元
 * 位置：opt.posix為false(預設)時為本機路徑，資料夾為opt.fd(未給為os.tmpdir())，回傳經path.resolve之絕對路徑(相對之opt.fd以呼叫當下之工作目錄解析；非Windows之系統上opt.fd於連結之後接'..'者，以作業系統實際到達之資料夾為準)；opt.posix為true時為遠端(如FTP、SFTP伺服器)之posix路徑，以path.posix.join組合opt.fd與檔名(opt.fd必給，不解析為本機路徑，不碰本機檔案系統)
 * 預留：opt.reserve為true(僅本機)時以fs.openSync(路徑, 'wx')排他建立空檔後關閉，遇同名(EEXIST)換名重試，至多5次；資料夾須已存在(不自動建立)；因會建檔，opt.fd含孤立之代理碼元(各平台)，或於Windows含控制字元或<>:"|?*之段(磁碟代號、UNC之伺服器名與分享名、\\?\前綴除外)者同步拋出Error，訊息同fsWriteText而參數名為opt.fd(未預留者不查，只組路徑)；預留之檔由呼叫端用畢自行刪除。未預留者只產生路徑而不建檔，唯一性依亂數(與pid)，供交由其他程式寫出者使用
 * 失敗：ext給了而無效、opt.fd給了而無效(非字串、空字串、含NUL，寫入目標之鍵給了而無效即拒)、opt非一般物件(因讀寫入目標之鍵)、opt.posix為true而未給opt.fd或同時opt.reserve為true，皆同步拋出Error(訊息不帶輸入值)；預留時之檔案系統錯誤同步拋出Error，訊息為'operation failed (code 錯誤碼)'(不帶路徑)，code為該錯誤碼(如EACCES、ENOENT，5次皆同名為EEXIST)
 * 瀏覽器端不支援(依賴fs、path、os、crypto)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/genTmpFilePath.test.mjs Github}
 * @memberOf wsemi
 * @param {String} [ext=''] 輸入副檔名字串，可帶一個開頭之點(如'png'或'.png')，須為以點分隔之英數、底線、減號段(如'tar.gz')且至多32字元；未給(undefined、null、'')為無副檔名，給了而無效同步拋出Error(訊息為'invalid ext: must be a file extension of letters, digits, _ or - parts separated by dots, at most 32 characters')
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，給了而非一般物件同步拋出Error('invalid opt: must be a readable object')，預設{}
 * @param {String} [opt.prefix=''] 輸入檔名前綴字串，不可含路徑分隔字元('/'、'\')、Windows檔名禁用字元('<>:"|?*'，不分平台)、控制字元(含NUL、DEL)與孤立之代理碼元，亦不可使組成之檔名成為Windows保留裝置名(如'con.')，皆不分平台；超過150個UTF-8位元組者截短；不合者視為未給(整個前綴略去，不淨化；opt.debug為true時輸出警告)，以外來之檔名為前綴者請先經sanitizeFileName，預設''
 * @param {String} [opt.fd=os.tmpdir()] 輸入資料夾字串，須為非空字串且不含NUL，給了而無效同步拋出Error('invalid opt.fd: must be a non-empty string without NUL')；本機時未給為os.tmpdir()，opt.posix為true時必給
 * @param {Boolean} [opt.posix=false] 輸入是否產生遠端posix路徑布林值，須恰為true才生效，非預期之輸入視為未給，預設false
 * @param {Boolean} [opt.reserve=false] 輸入是否以排他建立空檔預留布林值(僅本機)，須恰為true才生效，非預期之輸入視為未給，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.prefix、opt.posix、opt.reserve為非預期之輸入而改用預設時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳暫存檔路徑
 * @example
 * need test in nodejs.
 *
 * let fp = genTmpFilePath('png', { prefix: 'shot-' })
 * console.log(fp)
 * // => C:\Users\...\AppData\Local\Temp\shot-12345.aB3dE9kQ.png (os.tmpdir()下之絕對路徑)
 *
 * let fpRemote = genTmpFilePath('part', { fd: '/upload/2026', prefix: 'report.xlsx.', posix: true })
 * console.log(fpRemote)
 * // => /upload/2026/report.xlsx.12345.Xy7pQ2mZ.part
 *
 * let fpReserved = genTmpFilePath('.json', { fd: './_tmp', reserve: true })
 * console.log(fsIsFile(fpReserved))
 * // => true (已建立之空檔, 用畢自行刪除)
 * fsDeleteFile(fpReserved)
 *
 */
function genTmpFilePath(ext, opt = {}) {
    return tmpPathWith(ext, opt, { fs, path, os, randomBytes: crypto.randomBytes, pid: process.pid })
}


export default genTmpFilePath
