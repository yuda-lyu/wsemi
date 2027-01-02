import getOptReader from './_getOptReaderBase.mjs'
import { platformPath } from './_fsPathAbs.mjs'


//reFullWin, Windows之完整路徑: 磁碟代號加分隔字元, 或兩個分隔字元後接兩段名稱(\\主機\分享、\\?\…、\\.\…); 'C:a'、'\a'與沒有分享名之'\\a'仍依目前資料夾或目前磁碟
let reFullWin = /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/])/


//cwdPosix, posix之目前工作目錄(實體路徑), 取不到(如資料夾已被刪除)回null
//  不用process.cwd(): Node於主執行緒快取其值, 工作目錄被改名或刪除後仍回舊值, 接出之路徑與系統解析原字串者不同
function cwdPosix() {
    try {
        return globalThis.process.getBuiltinModule('fs').realpathSync.native('.')
    }
    catch (err) {
        return null
    }
}


/**
 * 後端nodejs將路徑於呼叫當下轉為絕對路徑，指向之項目與作業系統於呼叫當下解析原字串者相同
 *
 * 用於把路徑交給非同步作業之前定案(期間工作目錄改變者仍指向原項目)。不讀檔案系統之項目、不檢查是否存在，永不拋錯。
 *
 * 轉法：
 * 1. Windows之完整路徑(磁碟代號加分隔字元如'C:\a'、'C:/a'，或兩個分隔字元後接兩段名稱之'\\host\share'、'\\?\…')原樣回傳，不改分隔字元、不消去'..'
 * 2. Windows其餘者('a'、'..\a'、'C:a'、'\a'，及沒有分享名之'\\a')以path.resolve依目前資料夾解析(系統本即依字面消去'..')，尾端之分隔字元保留
 * 3. Linux、macOS之絕對路徑原樣回傳
 * 4. Linux、macOS之相對路徑接於工作目錄之後(不正規化)：'..'保留，由系統依連結所指之實際位置往上；工作目錄為'/'時不產生起首之'//'
 * 5. 非字串、空字串、只有空白者原樣回傳(呼叫端自行檢測；無效輸入不得變成工作目錄)
 * 6. 工作目錄取不到(如Linux之工作目錄已被刪除)者原樣回傳，由其後之檔案操作回報；瀏覽器等沒有path模組之環境原樣回傳
 *
 * 轉換後字面可能已改變，寫檔函數依字面拒收者即不再生效：Windows上'tags.json/.'成為'…\tags.json'、'\\a'(沒有分享名)成為目前磁碟根之檔案'C:\a'。要寫檔者先以原字串經fsChkFileTarget判定，通過後才轉換，見範例
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetAbsPath.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，預設{}
 * @param {String} [opt.cwd=null] 輸入相對路徑所接之基準資料夾，須為絕對路徑(Windows須為完整路徑, '\a'與'C:a'不算)且不含NUL字元；未給或無效者視為未給而用目前工作目錄(opt.debug為true時對無效值輸出警告)。Windows上'C:a'之磁碟與基準資料夾不同者依該磁碟之目前資料夾(同系統之解析)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告之出口函數，未給則console.warn，預設null
 * @returns {*} 回傳絕對路徑字串；不轉換者回傳原輸入值
 * @example
 * need test in nodejs.
 *
 * console.log(fsGetAbsPath('./a/b.txt'))
 * // => (於C:\work執行) C:\work\a\b.txt ; (於/work執行) /work/./a/b.txt
 *
 * console.log(fsGetAbsPath('b.txt', { cwd: '/srv/data' }))
 * // => (Linux) /srv/data/b.txt
 *
 * console.log(fsGetAbsPath(''))
 * // => ''
 *
 * //要寫檔者: 先以原字串判定, 再轉為絕對路徑
 * let toTarget = (fp) => {
 *     let msg = fsChkFileTarget(fp, 'fp') //可寫入為''
 *     return msg === '' ? { success: fsGetAbsPath(fp) } : { error: msg }
 * }
 * console.log(toTarget('./tags.json').success)
 * // => (於C:\work執行) C:\work\tags.json ; (於/work執行) /work/./tags.json
 * console.log(toTarget('./tags.json/.').error, fsGetAbsPath('./tags.json/.'))
 * // => (於C:\work執行) invalid fp: must be a file path C:\work\tags.json ; (於/work執行) invalid fp: must be a file path /work/./tags.json/.
 *
 */
function fsGetAbsPath(fp, opt = {}) {

    //check, 非字串、空字串、只有空白者原樣回傳
    if (typeof fp !== 'string' || fp.trim() === '') {
        return fp
    }

    try {

        //path
        let path = platformPath()
        if (path === null) {
            return fp
        }
        let win32 = path.sep === '\\'

        //已為絕對路徑者原樣回傳, 不讀opt
        if (win32 ? reFullWin.test(fp) : fp.startsWith('/')) {
            return fp
        }

        //base, 基準資料夾, 無效者為null(用目前工作目錄)
        let rd = getOptReader('wsemi fsGetAbsPath', opt, { keys: ['cwd'] })
        let base = rd('cwd', null, (v) => typeof v === 'string' && v.indexOf('\u0000') < 0 && (win32 ? reFullWin.test(v) : v.startsWith('/')), 'an absolute path', 'the current working folder')

        if (win32) {
            let r = base !== null ? path.resolve(base, fp) : path.resolve(fp)
            if (/[\\/]$/.test(fp) && !/[\\/]$/.test(r)) {
                r += path.sep
            }
            return r
        }
        let cwd = base !== null ? base : cwdPosix()
        if (cwd === null) {
            return fp
        }
        return cwd.endsWith('/') ? `${cwd}${fp}` : `${cwd}/${fp}`
    }
    catch (err) {
        return fp
    }
}


export default fsGetAbsPath
